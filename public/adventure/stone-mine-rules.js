/* Deterministic Stone Mine simulation. Same inputs → same output, on the browser and
 * on the server, so the server can replay what the client claims and never trust a
 * client-supplied quantity.
 *
 * Division of authority:
 *  - Movement uses the shared motion kernel (PlatformRules.motion), so gravity,
 *    collision, ladders and the passenger lift are one implementation.
 *  - This module owns deposits, the crew, the machines, cargo and the mission.
 *  - The server owns every resource value: it runs `applyCommand` itself and stores
 *    the resulting snapshot. The client only ever displays a snapshot.
 *
 * A command is { type, ...args } and is validated against the authoritative state.
 * Rejected commands are reported, never silently applied.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../platform-rules'), require('./stone-mine-map'));
  } else {
    root.StoneMineRules = factory(root.PlatformRules, root.StoneMineMap);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function factory(R, MapModule) {
  'use strict';

  if (!R || !R.motion) throw new Error('StoneMineRules requires PlatformRules (motion kernel)');
  if (!MapModule) throw new Error('StoneMineRules requires StoneMineMap');

  const VERSION = 1;
  const FPS = 60;
  const DT = 1 / FPS;
  const MAX_TICKS = FPS * 60 * 45;          // one session never exceeds 45 minutes
  const MAX_COMMANDS_PER_CHECKPOINT = 400;
  const { MAP, levelFor } = MapModule;
  // A zone module may carry tuning data; anything absent falls back to the stone defaults.
  // The stone map ships no TUNING, so its behavior stays byte-identical.
  const TUNING = (MAP.tuning && typeof MAP.tuning === 'object') ? MAP.tuning : {};
  // Zones may rename their machines (the iron press is not a stone drill to itself).
  // Resolution is by kind, so behavior for the stone world is identical.
  const byKind = (kind) => MAP.machines.find((m) => m.kind === kind) || null;
  const CRUSHER_ID = (byKind('drill') || {}).id || 'drill-1';
  const CONVEYOR_ID = (byKind('conveyor') || {}).id || 'conveyor-1';
  const CART_ID = (byKind('cart') || {}).id || 'cart-1';
  const WAREHOUSE_ID = (byKind('warehouse') || {}).id || 'warehouse-1';
  const ORE_TYPES = Object.freeze(['copper', 'iron', 'gold', 'crystal', 'lava']);
  const DELIVERY_ORE = ORE_TYPES.includes(TUNING.deliveryOre) ? TUNING.deliveryOre : 'copper';
  const crusherSpec = byKind('drill') || { id: CRUSHER_ID, kind: 'drill', buffer: 6, energy: 4, rateTicks: 240 };
  /**
   * Production LINES, in map order. A world with one of each kind has exactly one line and
   * behaves exactly as before. A world that declares a second drill/conveyor/cart is not
   * declaring decoration: those machines run the same chain, feed the same silo, and wear
   * out the same way. (Before this, a second line could be switched on, drew its sprite,
   * and moved nothing — the "second production line" was a lie the renderer told.)
   */
  const LINES = (() => {
    // One line = drill + conveyor + cart. Extra machines of a kind join the line to their
    // LEFT on the same deck (x order), which is how a second chain is drawn on a map:
    // press -> belt -> cart, repeated further east. A kind with no partner is skipped
    // rather than invented.
    const byX = (a, b) => a.x - b.x;
    const drills = MAP.machines.filter((m) => m.kind === 'drill').sort(byX);
    const conveyors = MAP.machines.filter((m) => m.kind === 'conveyor').sort(byX);
    const carts = MAP.machines.filter((m) => m.kind === 'cart').sort(byX);
    return drills.map((drill, index) => ({
      drillId: drill.id,
      drillSpec: drill,
      conveyorId: conveyors[index] ? conveyors[index].id : null,
      conveyorSpec: conveyors[index] || null,
      cartId: carts[index] ? carts[index].id : null,
      cartSpec: carts[index] || null,
    })).filter((line) => line.conveyorId && line.cartId);
  })();

  // Input bits mirror the platform kernel so one key map serves both.
  const INPUT = Object.freeze({ LEFT: 1, RIGHT: 2, JUMP: 4, MINE: 8, INTERACT: 32, UP: 1024, DOWN: 2048, RUN: 4096, CALL_LIFT: 8192 });
  const MASK = INPUT.LEFT | INPUT.RIGHT | INPUT.JUMP | INPUT.MINE | INPUT.INTERACT | INPUT.UP | INPUT.DOWN | INPUT.RUN | INPUT.CALL_LIFT;

  const REACH = 48;                          // world px: pickaxe reach to a vein
  const PICKUP_REACH = 40;
  const BAG_CAPACITY = 24;                   // ore pieces the miner can carry
  const CARRY_CAPACITY = 8;                  // ore per cart load
  const MINE_TICKS = Object.freeze({ copper: 18, iron: 26, gold: 34, crystal: 42, ...(TUNING.mineTicks && typeof TUNING.mineTicks === 'object' ? TUNING.mineTicks : {}) });
  const CREW_SPEED = 92;                     // world px per second
  const MACHINE_ENERGY_CAP = 100;
  const MACHINE_ENERGY_REGEN = 0.35;         // per tick, when not working
  // Wear is the only thing that can break a machine, and it is deterministic: it accrues
  // one point per working tick, so the server can replay exactly the same break at exactly
  // the same tick and a modified client cannot dodge or fabricate it.
  const WEAR_PER_TICK = 1;
  // Sized against the real duty cycle, not the theoretical one: the drill spends part of
  // its life `blocked` on energy (the cap is 100 and the cost is per tick), and wear only
  // accrues while actually working. A limit of 1500 was unreachable in one sitting, so the
  // repair loop the incident exists to teach never came up. 720 working ticks is ~12s.
  const DRILL_WEAR_LIMIT = Number.isFinite(Number(TUNING.drillWearLimit)) ? Math.max(60, Math.trunc(Number(TUNING.drillWearLimit))) : 720;
  const MACHINE_WEAR_LIMIT = Number.isFinite(Number(TUNING.machineWearLimit)) ? Math.max(120, Math.trunc(Number(TUNING.machineWearLimit))) : 2160;           // conveyor / cart / warehouse: three times the drill
  const SPARE_PARTS_START = Number.isFinite(Number(TUNING.sparePartsStart)) ? Math.max(0, Math.trunc(Number(TUNING.sparePartsStart))) : 3;
  const SPARE_PARTS_CAP = 12;
  const REPAIR_PARTS_COST = 1;
  const CRAFT_PART_COPPER = Number.isFinite(Number(TUNING.craftPartCopper)) ? Math.max(1, Math.trunc(Number(TUNING.craftPartCopper))) : 2;   // ore -> 1 spare part
  const MECHANIC_REPAIR_TICKS = Number.isFinite(Number(TUNING.mechanicRepairTicks)) ? Math.max(30, Math.trunc(Number(TUNING.mechanicRepairTicks))) : 180;   // 3s once the mechanic arrives at the machine
  const CREW_MINE_TICKS = 180;               // one shelf-vein piece every 3s
  const CREW_HAUL_TICKS = 150;               // one piece into the cart every 2.5s
  const ROBOT_BATTERY_MAX = 100;
  const ROBOT_WORK_DRAIN = 0.05;             // battery per working tick (movement is free)
  const ROBOT_CHARGE_RATE = 1.4;             // battery per tick while docked and charging
  const ROBOT_LOW_BATTERY = 15;              // at/below this the robot aborts and rolls home
  const ROBOT_WEAR_LIMIT = 1800;             // one-way deterministic wear, like machines
  const ROBOT_REPAIR_RADIUS = 120;           // the miner services a downed robot at arm's reach
  const ROBOT_SPEED = 92;                    // same gait as the crew
  const ROBOT_LEVEL_MAX = 5;                 // level 1..5, derived from accrued work
  const ROBOT_LEVEL_TICKS = 900;             // one level per 15s of wall-clock work
  const ROBOT_RADIUS_PER_LEVEL = 140;        // +140px assignment radius per level above 1
  // Workshop recipes. Every route costs ~4 ore units of the tier it consumes, so there is
  // no arbitrage — the copper line is just the cheapest source, not a different price.
  // `output` is spare parts; the cap is enforced against the whole batch.
  const CRAFT_RECIPES = Object.freeze([
    Object.freeze({ id: 'part-copper', label: 'قطعة نحاسية', inputs: Object.freeze({ copper: 2 }), output: 1, inputsLabel: '٢ نحاس' }),
    Object.freeze({ id: 'part-iron', label: 'قطعة حديدية', inputs: Object.freeze({ iron: 2 }), output: 1, inputsLabel: '٢ حديد' }),
    Object.freeze({ id: 'part-gold', label: 'قطعة ذهبية', inputs: Object.freeze({ gold: 1 }), output: 2, inputsLabel: '١ ذهب' }),
  ]);
  const craftRecipeById = (id) => CRAFT_RECIPES.find((recipe) => recipe.id === id) || null;
  // The colliery's scripted repair beat. "رافعة معطّلة" is a deliberate first-draft set
  // piece, not a random failure: the drill seizes once the player has mined enough copper
  // to care, teaching the repair loop before the mission asks for machines.
  const tuningIncident = (TUNING.incident && typeof TUNING.incident === 'object') ? TUNING.incident : {};
  const INCIDENT = Object.freeze({
    id: typeof tuningIncident.id === 'string' ? tuningIncident.id : 'seize-1',
    machineId: typeof tuningIncident.machineId === 'string' ? tuningIncident.machineId : 'drill-1',
    title: typeof tuningIncident.title === 'string' ? tuningIncident.title : 'الحفارة تعطّلت',
    detail: typeof tuningIncident.detail === 'string' ? tuningIncident.detail : 'توقّف الحفر واهتزّت الأرض. أصلح الحفارة ليعود خط الإنتاج.',
    ore: ['copper', 'iron', 'gold', 'crystal', 'lava'].includes(tuningIncident.ore) ? tuningIncident.ore : 'copper',
    afterOre: Number.isFinite(Number(tuningIncident.afterOre)) ? Math.max(1, Math.trunc(Number(tuningIncident.afterOre))) : 3,
  });

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  const int = (value, fallback = 0) => Math.floor(num(value, fallback));

  const wearLimitOf = (machine) => (machine && machine.kind === 'drill' ? DRILL_WEAR_LIMIT : MACHINE_WEAR_LIMIT);
  const durabilityPct = (machine) => {
    if (!machine) return 0;
    if (machine.broken) return 0;
    const limit = wearLimitOf(machine);
    return clamp(Math.round(((limit - (machine.wear || 0)) / limit) * 100), 0, 100);
  };

  /** Mine-wide power telemetry derived deterministically from authoritative machine states. */
  function powerStats(s) {
    const machines = Object.values((s && s.machines) || {});
    let totalEnergy = 0;
    let totalCap = 0;
    let drawPerSec = 0;
    let workingCount = 0;
    let brokenCount = 0;
    for (const m of machines) {
      const spec = MAP.machines.find((x) => x.id === m.id);
      if (spec && spec.energy) {
        totalEnergy += clamp(num(m.energy, MACHINE_ENERGY_CAP), 0, MACHINE_ENERGY_CAP);
        totalCap += MACHINE_ENERGY_CAP;
        if (m.status === 'working') drawPerSec += Number(spec.energy) || 0;
      }
      if (m.status === 'working') workingCount += 1;
      if (m.broken) brokenCount += 1;
    }
    const percent = totalCap > 0 ? clamp(Math.round((totalEnergy / totalCap) * 100), 0, 100) : 100;
    return { percent, drawPerSec, workingCount, brokenCount };
  }

  // ---------------------------------------------------------------- state

  /**
   * The one drainable silo. Maps may declare more than one warehouse (`kind: 'warehouse'`);
   * the first is the ledger the player unloads into and collects from, and every other silo
   * adds only its capacity. Two totals would mean two collect paths and a way to be paid
   * twice for the same ore, so there is exactly one `total`.
   */
  function siloOf(machinesById) {
    const primary = MAP.machines.find((m) => m.kind === 'warehouse');
    const store = primary ? machinesById[primary.id] : null;
    if (!store) return undefined;
    // Both numbers come from the MAP spec, never from the live machine: calling this twice
    // (freshState then hydrate) must produce the same capacity, not double it.
    const extra = MAP.machines
      .filter((m) => m.kind === 'warehouse' && m.id !== primary.id)
      .reduce((sum, m) => sum + Math.max(0, Math.trunc(Number(m.capacity) || 0)), 0);
    store.capacity = Math.max(0, Math.trunc(Number(primary.capacity) || 0)) + extra;
    return store;
  }

  function freshState() {
    const machines = {};
    for (const machine of MAP.machines) {
      machines[machine.id] = {
        id: machine.id,
        kind: machine.kind,
        // Capacity is a map property, copied in so rules never read it from a snapshot.
        capacity: Number(machine.capacity) || 0,
        // The warehouse keeps its inventory on the machine itself: one object, one
        // truth. (A parallel `warehouse` field silently diverged from it.)
        ...(machine.kind === 'warehouse' ? { stored: {}, total: 0 } : {}),
        status: 'off',            // off | starting | working | blocked | broken
        energy: MACHINE_ENERGY_CAP,
        progress: 0,
        buffer: 0,                // ore waiting at this machine's input
        cargo: 0,                 // ore inside the conveyor/cart
        broken: false,
        // Wear is persisted so a reload cannot launder a half-worn drill back to new.
        wear: 0,
        reason: null,
      };
    }
    const deposits = {};
    for (const vein of MAP.deposits) {
      deposits[vein.id] = { id: vein.id, remaining: vein.amount, mined: 0, state: 'intact' };
    }
    const crew = {};
    const CREW_ROLES = ['miner', 'hauler', 'operator', 'mechanic'];
    MAP.crewSites.forEach((site, index) => {
      const spawnX = site.spawnHome && Number.isFinite(site.spawnHome.x) ? site.spawnHome.x : site.x - 60;
      const spawnY = site.spawnHome && Number.isFinite(site.spawnHome.y) ? site.spawnHome.y : site.y;
      crew[`worker-${index + 1}`] = {
        id: `worker-${index + 1}`,
        role: CREW_ROLES[index] || 'miner',
        status: 'idle',           // idle | walking | working | blocked | returning
        x: spawnX,
        y: spawnY,
        site: null,
        target: null,
        task: null,
        progress: 0,
        reason: null,
      };
    });
    const robots = {};
    for (const spec of MAP.robots) {
      robots[spec.id] = {
        id: spec.id,
        kind: spec.kind,          // drill-assist | hauler | mechanic-bot — one allowed job each
        status: 'idle',           // idle | assigned | moving | working | charging | maintenance | blocked
        x: spec.home.x,
        y: spec.home.y,
        site: null,
        task: null,
        target: null,
        returning: false,         // walking home to charge, not to a work site
        progress: 0,
        battery: ROBOT_BATTERY_MAX,
        wear: 0,
        work: 0,                  // accrued working ticks — level is derived from this
        reason: null,
      };
    }
    const missionCounters = { copper: 0, iron: 0, gold: 0, crystal: 0, assigned: 0, machinesOn: 0, delivered: 0 };
    for (const step of MAP.mission.steps || []) {
      if (step && typeof step.counter === 'string' && !(step.counter in missionCounters)) missionCounters[step.counter] = 0;
    }
    return {
      version: VERSION,
      mapId: MAP.id,
      mapVersion: MapModule.VERSION,
      tick: 0,
      lastMask: 0,
      status: 'playing',
      // Veins are interaction targets, never collision bodies: a vein that blocked walking
      // could seal the only gallery route past it. Kept as an empty list because the shared
      // motion kernel and the renderer both read `s.rocks`; `hp` is reserved for cave-ins.
      rocks: [],
      player: spawnPlayer(),
      bag: {},                    // ore carried by the miner
      parts: SPARE_PARTS_START,   // authoritative spare-parts inventory for repairs
      // Same combined capacity hydrate() computes: one drainable silo, never two totals.
      warehouse: siloOf(machines),
      deposits,
      machines,
      crew,
      robots,
      lift: { y: MAP.lift.start, target: MAP.lift.start, direction: 1, riders: 0 },
      cart: { x: MAP.rail.start, target: MAP.rail.start, direction: 1, riders: 0 },
      openGates: [],
      secrets: [],
      checkpoints: ['entry'],
      mission: { id: MAP.mission.id, counters: missionCounters, completed: false, claimed: false },
      stats: { mined: 0, commands: 0, rejected: 0, repairs: 0, craftedParts: 0, rescues: 0, dustDowns: 0 },
      // Scripted beats. `fired` is one-way: an incident never re-fires for this world.
      // NOTE: this is `script`, not `events` — `s.events` is the motion kernel's per-tick
      // output list and is cleared at the top of every step. Storing state there (an earlier
      // version kept deliveries in it) makes it vanish on the next tick.
      script: {
        seize: { fired: false, resolved: false, at: 0 },
        // Zones without a collapse beat (iron) carry null here; every reader guards on it.
        rockfall: MAP.rockfall ? {
          fired: false, resolved: false, at: 0,
          hp: faceTotalHp(),
          // Per-segment remaining hits: the wall is data, so a map can add blocks freely.
          segments: Object.fromEntries(FACE.map((seg) => [seg.id, seg.hp])),
          dust: 0, warned: false,
          ...(MAP.rockfall.hazardType === 'steam' ? { shutdown: false } : {}),
        } : null,
      },
      lastEvents: [],
    };
  }

  function spawnPlayer() {
    return {
      x: MAP.spawn.x,
      y: MAP.spawn.y - 40,
      w: 24,
      h: 40,
      // The shared kernel reads a few fields that the platform round sets up. They are
      // unused in the mine (no combat, no guard meter) but must exist for one physics
      // implementation rather than a second copy.
      hearts: 1,
      guard: { active: false, blocks: 0, timer: 0, stamina: 0, maxStamina: 0, regen: 0, broken: 0 },
      vx: 0,
      vy: 0,
      speed: 210,
      jumpSpeed: -450,
      grounded: true,
      facing: 1,
      coyote: 6,
      jumpBuffer: 0,
      upperRouteY: null,
      pose: 'idle',
      mining: null,           // { depositId, ticks }
      carrying: 0,
    };
  }

  /** Rebuild from a server snapshot without trusting its shape. */
  function hydrate(snapshot) {
    const base = freshState();
    if (!snapshot || typeof snapshot !== 'object' || snapshot.mapVersion !== MapModule.VERSION) return base;
    const out = { ...base };
    out.tick = clamp(int(snapshot.tick), 0, MAX_TICKS);
    out.status = snapshot.status === 'won' || snapshot.status === 'closed' ? snapshot.status : 'playing';
    if (snapshot.player && typeof snapshot.player === 'object') {
      const p = snapshot.player;
      out.player = {
        ...base.player,
        x: clamp(num(p.x, base.player.x), 0, MAP.width),
        y: clamp(num(p.y, base.player.y), 0, MAP.height),
        facing: p.facing === -1 ? -1 : 1,
        grounded: p.grounded !== false,
        upperRouteY: Number.isFinite(Number(p.upperRouteY)) ? Number(p.upperRouteY) : null,
      };
    }
    for (const key of Object.keys(base.deposits)) {
      const saved = snapshot.deposits && snapshot.deposits[key];
      if (!saved) continue;
      const max = MAP.deposits.find((v) => v.id === key).amount;
      out.deposits[key].remaining = clamp(int(saved.remaining), 0, max);
      out.deposits[key].mined = clamp(int(saved.mined), 0, max);
      out.deposits[key].state = out.deposits[key].remaining === 0 ? 'depleted' : out.deposits[key].mined > 0 ? 'cracked' : 'intact';
    }
    for (const key of Object.keys(base.machines)) {
      const saved = snapshot.machines && snapshot.machines[key];
      if (!saved) continue;
      const m = out.machines[key];
      // `m` is a fresh machine from freshState(), so its capacity already comes from the
      // map. The snapshot never widens it, and nothing here may overwrite it.
      m.status = ['off', 'starting', 'working', 'blocked', 'broken'].includes(saved.status) ? saved.status : 'off';
      m.energy = clamp(num(saved.energy, MACHINE_ENERGY_CAP), 0, MACHINE_ENERGY_CAP);
      m.progress = clamp(int(saved.progress), 0, 10_000);
      m.buffer = clamp(int(saved.buffer), 0, 1_000);
      m.cargo = clamp(int(saved.cargo), 0, 1_000);
      m.broken = saved.broken === true;
      m.wear = clamp(int(saved.wear), 0, 100_000);
      m.reason = typeof saved.reason === 'string' ? saved.reason.slice(0, 40) : null;
    }
    for (const key of Object.keys(base.crew)) {
      const saved = snapshot.crew && snapshot.crew[key];
      if (!saved) continue;
      const w = out.crew[key];
      w.status = ['idle', 'walking', 'working', 'blocked', 'returning'].includes(saved.status) ? saved.status : 'idle';
      w.x = clamp(num(saved.x, w.x), 0, MAP.width);
      w.y = clamp(num(saved.y, w.y), 0, MAP.height);
      w.site = typeof saved.site === 'string' ? saved.site.slice(0, 32) : null;
      w.task = typeof saved.task === 'string' && ['mine', 'haul', 'operate', 'repair'].includes(saved.task) ? saved.task : null;
      w.target = w.site && MapModule.siteById(MAP, w.site)
        ? { x: MapModule.siteById(MAP, w.site).x, y: MapModule.siteById(MAP, w.site).y }
        : null;
      w.progress = clamp(int(saved.progress), 0, 10_000);
      w.reason = typeof saved.reason === 'string' ? saved.reason.slice(0, 40) : null;
    }
    for (const key of Object.keys(base.robots)) {
      const saved = snapshot.robots && snapshot.robots[key];
      if (!saved) continue;   // a save from before robots existed: fresh units roll out
      const spec = MAP.robots.find((r) => r.id === key);
      const w = out.robots[key];
      w.status = ['idle', 'assigned', 'moving', 'working', 'charging', 'maintenance', 'blocked'].includes(saved.status) ? saved.status : 'idle';
      w.x = clamp(num(saved.x, w.x), 0, MAP.width);
      w.y = clamp(num(saved.y, w.y), 0, MAP.height);
      w.site = typeof saved.site === 'string' ? saved.site.slice(0, 32) : null;
      w.task = typeof saved.task === 'string' && ['mine', 'haul', 'repair'].includes(saved.task) ? saved.task : null;
      w.returning = saved.returning === true;
      // A site is kept only if it exists and is in this robot's allowed jobs; otherwise
      // the unit resets to idle instead of carrying a forged assignment across reloads.
      const site = w.site && MapModule.siteById(MAP, w.site);
      const siteAllowed = site && spec && Array.isArray(spec.allowed) && spec.allowed.includes(site.task);
      if (w.returning) {
        // A unit summoned home mid-shift restores its trip home, not a work target.
        w.site = null;
        w.task = null;
        if (spec) w.target = { x: spec.home.x, y: spec.home.y };
        if (w.status !== 'maintenance' && w.status !== 'charging') w.status = 'moving';
      } else if (!siteAllowed) {
        w.site = null;
        w.task = null;
        w.target = null;
        if (w.status !== 'maintenance' && w.status !== 'charging') w.status = 'idle';
      } else {
        w.target = { x: site.x, y: site.y };
      }
      w.progress = clamp(int(saved.progress), 0, 10_000);
      w.battery = clamp(num(saved.battery, ROBOT_BATTERY_MAX), 0, ROBOT_BATTERY_MAX);
      w.wear = clamp(int(saved.wear), 0, 100_000);
      w.work = clamp(int(saved.work), 0, 1_000_000);
      w.reason = typeof saved.reason === 'string' ? saved.reason.slice(0, 40) : null;
    }
    out.rocks = [];   // see freshState: veins are not solids
    out.bag = {};
    for (const ore of ORE_TYPES) out.bag[ore] = clamp(int(snapshot.bag && snapshot.bag[ore]), 0, BAG_CAPACITY);
    out.player.carrying = Object.values(out.bag).reduce((a, b) => a + b, 0);
    out.parts = snapshot.parts === undefined ? SPARE_PARTS_START : clamp(int(snapshot.parts, SPARE_PARTS_START), 0, SPARE_PARTS_CAP);
    // Capacity comes from the map, never from the snapshot: a client cannot widen it.
    const store = siloOf(out.machines);
    out.warehouse = store;
    store.stored = {};
    for (const ore of ORE_TYPES) store.stored[ore] = clamp(int(snapshot.warehouse && snapshot.warehouse.stored && snapshot.warehouse.stored[ore]), 0, store.capacity);
    store.total = Object.values(store.stored).reduce((a, b) => a + b, 0);
    out.lift.y = MAP.lift.stops.includes(num(snapshot.lift && snapshot.lift.y, MAP.lift.start)) ? num(snapshot.lift && snapshot.lift.y) : MAP.lift.start;
    out.lift.target = out.lift.y;
    // The cart parks at the nearest stop on hydrate (a save mid-ride re-parks instead of
    // teleporting to the entrance — the lift keeps the exact stop, the cart snaps to one).
    const savedCartX = num(snapshot.cart && snapshot.cart.x, MAP.rail.start);
    out.cart.x = MAP.rail.stops.reduce((best, stop) => (Math.abs(savedCartX - stop) < Math.abs(savedCartX - best) ? stop : best), MAP.rail.stops[0]);
    out.cart.target = out.cart.x;
    out.cart.direction = snapshot.cart && snapshot.cart.direction === -1 ? -1 : 1;
    out.cart.riders = 0;
    // Bounds come from the MAP, never from a magic number: a world may add gates, finds and
    // way points, and a save must carry all of them. (A hard `slice(0, 8)` here silently
    // dropped the 9th checkpoint and the 9th discovery once the map grew past eight.)
    out.openGates = Array.isArray(snapshot.openGates)
      ? snapshot.openGates.filter((id) => MAP.gates.some((g) => g.id === id)).slice(0, MAP.gates.length)
      : [];
    const seenSecret = new Set();
    out.secrets = Array.isArray(snapshot.secrets) ? snapshot.secrets.filter((id) => {
      if (seenSecret.has(id) || !MAP.secrets.some((s) => s.id === id)) return false;
      seenSecret.add(id);
      return true;
    }).slice(0, MAP.secrets.length) : [];
    // Checkpoints ride the same path: unknown ids are dropped, 'entry' is always present
    // so a legacy save resumes at the mine mouth exactly as before.
    const seenCp = new Set();
    out.checkpoints = Array.isArray(snapshot.checkpoints) ? snapshot.checkpoints.filter((id) => {
      if (seenCp.has(id) || !MAP.checkpoints.some((c) => c.id === id)) return false;
      seenCp.add(id);
      return true;
    }).slice(0, MAP.checkpoints.length) : [];
    if (!seenCp.has('entry')) out.checkpoints.unshift('entry');
    if (snapshot.mission && typeof snapshot.mission === 'object') {
      for (const key of Object.keys(out.mission.counters)) out.mission.counters[key] = clamp(int(snapshot.mission.counters && snapshot.mission.counters[key]), 0, 1_000_000);
      out.mission.completed = snapshot.mission.completed === true;
      out.mission.claimed = snapshot.mission.claimed === true;
    }
    // Scripted beats restore too: a reload mid-incident must not re-arm the seize (that
    // would fire a second time at a different tick and desync the server's replay).
    const seen = snapshot.script && snapshot.script.seize;
    if (seen && typeof seen === 'object') {
      out.script.seize.fired = seen.fired === true;
      out.script.seize.resolved = seen.resolved === true;
      out.script.seize.at = clamp(int(seen.at), 0, 10_000_000);
    }
    // The collapse restores too: hp and dust exposure must survive a reload exactly, or a
    // replayed op log lands the rescue on a different tick than the live session.
    const seenRockfall = MAP.rockfall && snapshot.script && snapshot.script.rockfall;
    if (seenRockfall && typeof seenRockfall === 'object') {
      out.script.rockfall.fired = seenRockfall.fired === true;
      out.script.rockfall.resolved = seenRockfall.resolved === true;
      out.script.rockfall.at = clamp(int(seenRockfall.at), 0, 10_000_000);
      // Per-segment restore first, then the pool is rebuilt from the segments: a forged or
      // stale `hp` can never disagree with the wall the solver actually hits.
      const savedSegments = seenRockfall.segments && typeof seenRockfall.segments === 'object' ? seenRockfall.segments : null;
      for (const seg of FACE) {
        const raw = savedSegments ? savedSegments[seg.id] : clamp(int(seenRockfall.hp, faceTotalHp()), 0, seg.hp);
        out.script.rockfall.segments[seg.id] = clamp(int(raw, seg.hp), 0, seg.hp);
      }
      out.script.rockfall.hp = clamp(
        savedSegments ? Object.values(out.script.rockfall.segments).reduce((a, b) => a + b, 0) : int(seenRockfall.hp, faceTotalHp()),
        0, faceTotalHp(),
      );
      out.script.rockfall.dust = clamp(int(seenRockfall.dust), 0, MAP.rockfall.dust.grace);
      out.script.rockfall.warned = seenRockfall.warned === true;
      if (MAP.rockfall.hazardType === 'steam') out.script.rockfall.shutdown = seenRockfall.shutdown === true;
    }
    return out;
  }

  /** The only shape the server stores and the client renders. */
  function snapshotOf(s) {
    return {
      version: VERSION,
      mapId: s.mapId,
      mapVersion: s.mapVersion,
      tick: s.tick,
      status: s.status,
      player: { x: Math.round(s.player.x), y: Math.round(s.player.y), facing: s.player.facing, grounded: s.player.grounded, upperRouteY: s.player.upperRouteY },
      bag: { ...s.bag },
      parts: clamp(int(s.parts, 0), 0, SPARE_PARTS_CAP),
      warehouse: { stored: { ...s.warehouse.stored }, total: s.warehouse.total, capacity: s.warehouse.capacity },
      deposits: Object.fromEntries(Object.entries(s.deposits).map(([id, d]) => [id, { remaining: d.remaining, mined: d.mined, state: d.state }])),
      machines: Object.fromEntries(Object.entries(s.machines).map(([id, m]) => [id, { status: m.status, energy: Math.round(m.energy), progress: m.progress, buffer: m.buffer, cargo: m.cargo, broken: m.broken, wear: Math.round(m.wear || 0), reason: m.reason }])),
      crew: Object.fromEntries(Object.entries(s.crew).map(([id, w]) => [id, { status: w.status, x: Math.round(w.x), y: Math.round(w.y), site: w.site, task: w.task, progress: w.progress, reason: w.reason }])),
      robots: Object.fromEntries(Object.entries(s.robots).map(([id, w]) => [id, { status: w.status, x: Math.round(w.x), y: Math.round(w.y), site: w.site, task: w.task, progress: w.progress, returning: w.returning === true, battery: Math.round(w.battery), wear: Math.round(w.wear || 0), work: clamp(int(w.work), 0, 1_000_000), reason: w.reason }])),
      lift: { y: s.lift.y, target: s.lift.target },
      cart: { x: Math.round(s.cart.x), target: s.cart.target, direction: s.cart.direction },
      openGates: [...s.openGates],
      secrets: [...s.secrets],
      checkpoints: Array.isArray(s.checkpoints) ? [...s.checkpoints] : ['entry'],
      mission: { id: s.mission.id, counters: { ...s.mission.counters }, completed: s.mission.completed, claimed: s.mission.claimed },
      script: {
        seize: { fired: !!s.script?.seize?.fired, resolved: !!s.script?.seize?.resolved, at: s.script?.seize?.at || 0 },
        rockfall: MAP.rockfall && s.script && s.script.rockfall ? {
          fired: !!s.script.rockfall.fired, resolved: !!s.script.rockfall.resolved,
          at: s.script.rockfall.at || 0,
          hp: clamp(int(s.script.rockfall.hp, faceTotalHp()), 0, faceTotalHp()),
          segments: Object.fromEntries(FACE.map((seg) => [seg.id, clamp(int(s.script.rockfall.segments && s.script.rockfall.segments[seg.id], seg.hp), 0, seg.hp)])),
          dust: clamp(int(s.script.rockfall.dust), 0, MAP.rockfall.dust.grace),
          warned: !!s.script.rockfall.warned,
          ...(MAP.rockfall.hazardType === 'steam' ? { shutdown: s.script.rockfall.shutdown === true } : {}),
        } : null,
      },
      stats: { ...s.stats },
    };
  }

  // ---------------------------------------------------------------- movement

  /** Build the level object the motion kernel needs (lift platform included). */
  function levelOf(s) {
    const level = levelFor(MAP, s.openGates);
    // The deck is continuous, and the cabin is where the miner stands while it moves. A
    // docked cabin needs no platform of its own (the deck is already there) — adding one
    // used to mean *removing* deck geometry, and an over-broad filter once deleted the whole
    // 2530px service deck. The cabin is added only while it is in motion.
    //
    // Cabin geometry, and why it is a rising body rather than a floor:
    //  • the deck runs continuously through the shaft, so boarding is "stand in the doorway
    //    and call the lift" — there is no gap to fall into and no lip to step over;
    //  • while the cabin rises it *is* the floor, and it carries the rider itself (see
    //    stepLift/stepPlayer), so the cabin body must sit above `lift.y` by real height.
    //    An earlier version drew it at the deck line, so a rider read as "off the cabin" the
    //    moment it moved one pixel and the lift left without them.
    const docked = s.lift.y === s.lift.target;
    const cabin = docked
      // Docked: a zero-height marker at the deck line. The deck itself is the floor, so the
      // miner simply walks into the doorway; the marker only tells the renderer where to
      // draw the open cabin and tells `callLift` that this is a ride.
      ? { x: MAP.lift.x, y: s.lift.y, w: MAP.lift.w, h: 0, route: 'upper', lift: true }
      : { x: MAP.lift.x, y: s.lift.y - 74, w: MAP.lift.w, h: 74, kind: 'lift', lift: true };
    // A zero-height docked marker keeps `collisionFor` shape-stable without ever blocking a
    // walk through the doorway; the moving body is a real platform for the rider.
    const platforms = level.platforms.concat([cabin]);
    // The rubble plug: a real body blocking the gallery while the collapse is pending.
    // It clears only when it is mined through — never by walking, never by reloading.
    const rf = s.script && s.script.rockfall;
    if (MAP.rockfall && rf && rf.fired && !rf.resolved) {
      // One body per standing segment: the wall is mined open block by block instead of
      // vanishing all at once, so the doorway widens exactly as fast as the work.
      for (const seg of faceSegmentsOf(s)) {
        if (seg.hp <= 0) continue;
        platforms.push({ x: seg.x, y: seg.y - seg.h, w: seg.w, h: seg.h, kind: 'rubble', rockfall: true, segment: seg.id });
      }
    }
    // `downMask` is what teaches the shared kernel how to climb *down* a ladder. It was
    // never set here, so every ladder in the mine was one-way. Task requirement: ladders
    // go both ways.
    return { ...level, downMask: INPUT.DOWN, platforms };
  }

  /**
   * The walkable surface of the cabin is the deck line `lift.y`: the deck runs continuously
   * through the shaft, the controller has no step-up, and a raised sill turned the lift into
   * a body the miner could not enter. Kept as a named constant because the renderer and the
   * tests both need to know the cabin's floor height.
   */
  const CABIN_DECK = 0;

  function onLift(s) {
    const p = s.player;
    // While the cabin moves, the rider is pinned to it by stepLift(), so the tolerance only
    // has to distinguish "in the cabin" from "on the deck beside it". While docked it is a
    // boarding test, and a generous tolerance is desirable there.
    const riding = s.lift.riders > 0 && s.lift.y !== s.lift.target;
    const tolerance = riding ? 24 : 1.5;
    return p.grounded && Math.abs((p.y + p.h) - s.lift.y) < tolerance &&
      p.x + p.w > MAP.lift.x + 2 && p.x < MAP.lift.x + MAP.lift.w - 2;
  }

  /** A rider is someone standing on the cabin floor while it is docked or moving. */
  function syncRider(s) {
    const p = s.player;
    const riding = onLift(s);
    s.lift.riders = riding ? 1 : 0;
    return riding;
  }

  function syncCartRider(s) {
    const riding = onCart(s);
    s.cart.riders = riding ? 1 : 0;
    return riding;
  }

  function stepLift(s) {
    const lift = s.lift;
    if (lift.y === lift.target) return;
    const rider = s.lift.riders > 0;
    const delta = Math.sign(lift.target - lift.y) * Math.min(MAP.lift.speed * DT, Math.abs(lift.target - lift.y));
    lift.y = Math.round((lift.y + delta) * 100) / 100;
    if (Math.abs(lift.y - lift.target) < 0.01) lift.y = lift.target;
    if (rider) {
      // The cabin is the authoritative mover: the rider keeps their feet on its cabin floor
      // even when the cabin's speed exceeds a single gravity step. The feet follow the cabin
      // top (not the old `lift.y`, which is the deck the cabin floor sits on) so the rider
      // rises and falls with the cabin.
      s.player.y = lift.y - s.player.h;
      s.player.vy = 0;
      s.player.grounded = true;
      s.player.upperRouteY = lift.y;
    }
    if (lift.y === lift.target) {
      if (rider) s.lift.riders = 0;
      s.lastEvents.push({ type: 'lift_arrive', y: lift.y });
    }
  }

  function callLift(s) {
    const p = s.player;
    const feet = p.y + p.h;
    // Inside the cabin the miner stands CABIN_DECK above the deck line, so the stop they are
    // at is the cabin's own stop, not the deck their feet are closest to.
    const inside = onLift(s);
    const here = inside ? MAP.lift.stops.find((stop) => Math.abs(stop - s.lift.y) < 6)
      : MAP.lift.stops.find((stop) => Math.abs(stop - feet) < 6);
    if (here === undefined) return { ok: false, reason: 'no-stop' };
    // Inside the cabin: ride to the next stop in the requested direction.
    if (inside) {
      const index = MAP.lift.stops.indexOf(s.lift.y);
      if (index === -1) return { ok: false, reason: 'no-target' };   // never reroute a moving cabin
      s.lift.riders = 1;
      const next = MAP.lift.stops[index + s.lift.direction];
      if (next === undefined) {
        s.lift.direction = -s.lift.direction;
        const back = MAP.lift.stops[index + s.lift.direction];
        if (back === undefined) return { ok: false, reason: 'no-target' };
        s.lift.target = back;
      } else {
        s.lift.target = next;
      }
      return { ok: true, action: 'ride', target: s.lift.target };
    }
    // On a landing: call the cabin here.
    if (Math.abs(s.lift.y - here) < 0.5) return { ok: false, reason: 'already-here' };
    s.lift.target = here;
    return { ok: true, action: 'call', target: s.lift.target };
  }

  // ------------------------------------------------------------- the rideable cart
  //
  // The horizontal twin of the lift: a flatbed rail cart on the gallery deck with three
  // stops (entrance / lift plaza / east end). Same contract as the cabin — the vehicle is
  // the authoritative mover, the rider is pinned to it while it runs, boarding is
  // "walk onto the flatbed and press the cart button", and the ride ping-pongs at the
  // terminals. No cargo duty of its own: the ore cart owns the logistics.

  function onCart(s) {
    const p = s.player;
    // Boarding test, exactly like the cabin's doorway: feet on the deck line and the
    // centre over the flatbed. While the cart moves the rider is pinned (stepCart owns
    // the x), so the test stays true for the whole ride.
    const feet = p.y + p.h;
    const onDeck = p.grounded && Math.abs(feet - MAP.rail.y) < 8;
    return onDeck && Math.abs((p.x + p.w / 2) - s.cart.x) < 44;
  }

  function stepCart(s) {
    const cart = s.cart;
    if (cart.x === cart.target) return;
    const rider = cart.riders > 0;
    const delta = Math.sign(cart.target - cart.x) * Math.min(MAP.rail.speed * DT, Math.abs(cart.target - cart.x));
    cart.x = Math.round((cart.x + delta) * 100) / 100;
    if (Math.abs(cart.x - cart.target) < 0.01) cart.x = cart.target;
    if (rider) {
      // The flatbed owns the rider's horizontal motion, mirroring stepLift's vertical pin.
      s.player.x = cart.x - s.player.w / 2;
      s.player.vx = 0;
      s.player.vy = 0;
      s.player.grounded = true;
      s.player.upperRouteY = MAP.rail.y;
    }
    if (cart.x === cart.target) {
      if (rider) cart.riders = 0;
      s.lastEvents.push({ type: 'cart_arrive', x: cart.x });
    }
  }

  function callCart(s) {
    const p = s.player;
    const center = p.x + p.w / 2;
    const feet = p.y + p.h;
    const onDeck = p.grounded && Math.abs(feet - MAP.rail.y) < 8;
    const inside = onCart(s);
    const here = onDeck ? MAP.rail.stops.find((stop) => Math.abs(stop - center) < 52) : undefined;
    if (here === undefined && !inside) return { ok: false, reason: 'no-stop' };
    // On the flatbed: ride to the next stop in the current direction; ping-pong at the ends.
    if (inside) {
      const index = MAP.rail.stops.indexOf(s.cart.x);
      if (index === -1) return { ok: false, reason: 'no-target' };   // never reroute mid-ride
      s.cart.riders = 1;
      const next = MAP.rail.stops[index + s.cart.direction];
      if (next === undefined) {
        s.cart.direction = -s.cart.direction;
        const back = MAP.rail.stops[index + s.cart.direction];
        if (back === undefined) return { ok: false, reason: 'no-target' };
        s.cart.target = back;
      } else {
        s.cart.target = next;
      }
      return { ok: true, action: 'ride', target: s.cart.target };
    }
    // At a stop: call the cart here (a no-op reject if it is already parked at this stop).
    if (Math.abs(s.cart.x - here) < 0.5) return { ok: false, reason: 'already-here' };
    s.cart.target = here;
    return { ok: true, action: 'call', target: s.cart.target };
  }

  function updateCameraFacing(s, mask) {
    const dir = Number(Boolean(mask & INPUT.RIGHT)) - Number(Boolean(mask & INPUT.LEFT));
    if (dir) s.player.facing = dir;
    return dir;
  }

  function stepPlayer(s, mask) {
    const p = s.player;
    const level = levelOf(s);
    const liftBoard = onLift(s);
    s.lift.riders = liftBoard ? 1 : 0;
    const cartBoard = onCart(s);
    s.cart.riders = cartBoard ? 1 : 0;

    // A rider cannot jump. Steering on a *moving* cabin belongs to the cabin; on a docked
    // one, walking is normal movement — otherwise the miner who boards at the surface is
    // pinned in place forever. `onLift` is deliberately generous (a boarding test), so the
    // decision to walk is made here, not there. The flatbed plays by the same rules.
    const cartLock = cartBoard && s.cart.x !== s.cart.target;
    const rideLock = (liftBoard && s.lift.y !== s.lift.target) || cartLock;
    const walking = (mask & (INPUT.LEFT | INPUT.RIGHT)) !== 0;
    const effective = rideLock ? (mask & ~(INPUT.LEFT | INPUT.RIGHT | INPUT.JUMP | INPUT.UP | INPUT.DOWN)) : mask;
    const steering = !rideLock && ((!liftBoard && !cartBoard) || walking);
    const direction = steering ? updateCameraFacing(s, mask) : 0;

    if (rideLock) {
      // The vehicle owns the miner's motion; the character controller would only
      // fight it (gravity pulled the rider out of a climbing cabin, one pixel per tick, and
      // the generous boarding test then lost them entirely).
      s.player.vx = 0;
      s.player.vy = 0;
      s.player.grounded = true;
      updateCameraFacing(s, 0);
      return;
    }

    R.motion.updateJumpWindow(s, effective);
    const running = Boolean(effective & INPUT.RUN);
    // A miner mid-swing plants their feet: mining is a place-bound action, so moving is
    // what cancels it — and the cancel must happen before an early piece is produced.
    // No input means no horizontal motion. Keeping the old velocity here made the miner
    // glide on forever after a key release (nothing else in the sim ever decayed `vx`),
    // so releasing a direction did not actually stop the player.
    p.vx = (direction && !p.mining) ? direction * p.speed * (running ? 1.35 : 0.62) : 0;
    if (!liftBoard) R.motion.applyJump(s);
    R.motion.moveActor(s, effective, level);

    if (p.y > MAP.height + 120) respawn(s);
    if (p.x < 4 && p.vx < 0) p.x = 4;
  }

  // -------------------------------------------------- the rockfall rescue beat
  //
  // The east gallery is the tour's end: the gold vein and the cache sit behind the
  // collapse line. One scripted beat, ordered after the drill seize: while the seize is
  // unresolved the collapse waits its turn ("one incident at a time"). Everything here is
  // a pure function of state, so a replayed op log lands the rescue on the same tick.

  // ------------------------------------------------ the dig face (variable rock)
  //
  // The collapse used to be ONE box with one hp pool. It is now a face made of segments
  // (`MAP.rockfall.segments`); each segment takes its own hits and disappears when it is
  // done, so the wall visibly opens block by block. The rules stay byte-for-byte
  // replayable: the live hp of each segment lives in `s.script.rockfall.segments`, and the
  // pooled `hp` is always the sum — so every older reader (renderer, dust, tests) keeps a
  // number that means exactly what it used to.
  const FACE = (MAP.rockfall && Array.isArray(MAP.rockfall.segments) && MAP.rockfall.segments.length)
    ? MAP.rockfall.segments
    : (MAP.rockfall ? [{ id: 'plug', ...MAP.rockfall.rubble }] : []);

  function faceTotalHp() {
    return FACE.reduce((sum, seg) => sum + Math.max(0, Number(seg.hp) || 0), 0);
  }

  /** Live segments, left to right, with their remaining hp (0 = fallen away). */
  function faceSegmentsOf(s) {
    const live = s.script && s.script.rockfall && s.script.rockfall.segments;
    return FACE.map((seg) => {
      const hp = live && Number.isFinite(live[seg.id]) ? live[seg.id] : seg.hp;
      return { ...seg, hp: Math.max(0, Math.min(seg.hp, hp)) };
    });
  }

  /**
   * The segment the miner's swing lands on.
   *
   * Reach is measured against the FACE, not against each block: the miner stands in front
   * of the wall, and which block his pickaxe lands on is decided by distance. Measuring per
   * block would have made him walk into the hole after every hit — the opposite of what a
   * wall of rock does — and it would have changed the reach of the old single-plug beat.
   */
  function faceInReach(s) {
    if (!FACE.length) return null;
    const p = s.player;
    const feet = p.y + p.h;
    const center = p.x + p.w / 2;
    const rub = MAP.rockfall.rubble;
    if (Math.abs(feet - rub.y) > 8) return null;
    if (Math.abs(center - (rub.x + rub.w / 2)) > REACH + rub.w / 2 + 8) return null;
    let best = null;
    for (const seg of faceSegmentsOf(s)) {
      if (seg.hp <= 0) continue;
      const distance = Math.abs(center - (seg.x + seg.w / 2));
      if (!best || distance < best.distance) best = { seg, distance };
    }
    return best ? best.seg : null;
  }

  function rockfallPending(s) {
    if (!MAP.rockfall) return false;
    const r = s.script && s.script.rockfall;
    return !!r && r.fired && !r.resolved;
  }

  function guardianMachinesReady(s) {
    if (MAP.rockfall?.hazardType !== 'guardian') return true;
    const required = Math.max(1, int(MAP.rockfall.guardian && MAP.rockfall.guardian.requiredMachines, 1));
    return Object.values(s.machines).filter((machine) => machine.status === 'working').length >= required;
  }

  /**
   * The event target, when the miner stands close enough on the deck line to interact.
   * With a face it returns the concrete segment being struck (which is what the renderer
   * chips); its x/w still lie inside the envelope every older caller expects.
   */
  function rockfallInReach(s) {
    if (!rockfallPending(s) || !guardianMachinesReady(s)) return null;
    const seg = faceInReach(s);
    if (seg) return seg;
    // A face mined flat reports the envelope, never null: the beat must still resolve.
    const rub = MAP.rockfall.rubble;
    const p = s.player;
    const feet = p.y + p.h;
    if (Math.abs(feet - rub.y) > 8) return null;
    const center = p.x + p.w / 2;
    return Math.abs(center - (rub.x + rub.w / 2)) <= REACH + rub.w / 2 + 8 ? rub : null;
  }

  function doRockfallMining(s) {
    if (!MAP.rockfall) { s.player.mining = null; return; }
    const p = s.player;
    if (!rockfallPending(s) || !guardianMachinesReady(s)) { p.mining = null; return; }
    // Each swing is bound to one segment (p.mining.segmentId). If that block is already
    // down, the miner switches to the next standing one without leaving the wall.
    const target = faceInReach(s);
    if (!target && p.mining.segmentId) { p.mining.segmentId = null; p.mining.ticks = 0; }
    if (!target) { p.mining = null; return; }
    if (p.mining.segmentId !== target.id) { p.mining.segmentId = target.id; p.mining.ticks = 0; }
    p.mining.ticks += 1;
    if (p.mining.ticks < target.ticksPerHit) return;
    p.mining.ticks = 0;
    const before = s.script.rockfall.hp;
    s.script.rockfall.segments[target.id] = Math.max(0, (target.hp || 0) - 1);
    // The pooled hp is the face's total — recomputed, never decremented blindly, so it can
    // not drift from the segments across a reload or a replayed op log.
    s.script.rockfall.hp = Math.max(0, Math.min(before - 1, Object.values(s.script.rockfall.segments).reduce((a, b) => a + b, 0)));
    if (s.script.rockfall.segments[target.id] === 0) {
      s.lastEvents.push({ type: 'rubble_segment_down', id: target.id, x: target.x + target.w / 2, y: target.y, hp: s.script.rockfall.hp });
    }
    if (s.script.rockfall.hp > 0) { s.lastEvents.push({ type: 'rubble_chip', hp: s.script.rockfall.hp, segment: target.id }); return; }
    // The event target is resolved deterministically: clear the rescue obstruction or defeat the guardian.
    s.script.rockfall.resolved = true;
    s.script.rockfall.dust = 0;
    if (MAP.rockfall.hazardType === 'guardian') {
      s.stats.guardiansDefeated = (s.stats.guardiansDefeated || 0) + 1;
      if (MAP.mission.steps.some((step) => step.counter === 'guardianDefeated')) s.mission.counters.guardianDefeated = 1;
      s.lastEvents.push({ type: 'guardian_defeated', id: MAP.rockfall.id, name: MAP.rockfall.guardian.name });
    } else {
      s.stats.rescues = (s.stats.rescues || 0) + 1;
      if (MAP.mission.steps.some((step) => step.counter === 'rescued')) s.mission.counters.rescued = 1;
      s.lastEvents.push({ type: 'rescue_done', id: MAP.rockfall.id, name: MAP.rockfall.worker.name });
    }
  }

  // The dust is the hazard the collapse leaves behind: lingering inside the line while the
  // plug is up overcomes the miner. Exposure accrues per tick on the deck and decays faster
  // than it builds outside, so stepping out is always a valid answer. Crossing half the
  // budget earns one fair warning — the overtake must never come as a surprise.
  function stepDust(s) {
    if (!MAP.rockfall) return;
    const rockfall = s.script && s.script.rockfall;
    if (!rockfallPending(s)) { if (rockfall && rockfall.dust) { rockfall.dust = 0; rockfall.warned = false; } return; }
    if (MAP.rockfall.hazardType === 'steam' && rockfall.shutdown) {
      rockfall.dust = Math.max(0, rockfall.dust - MAP.rockfall.dust.decay * 2);
      if (rockfall.dust === 0) rockfall.warned = false;
      return;
    }
    const p = s.player;
    const feet = p.y + p.h;
    // Bounded band: the haze hangs over the collapse and a little west of it, not over the
    // eleven thousand pixels of newly walkable gallery east of it.
    const bandEnd = MAP.rockfall.dust.x + (Number(MAP.rockfall.dust.w) || (MAP.width - MAP.rockfall.dust.x));
    const inside = p.grounded && Math.abs(feet - MAP.levels.surface) < 8 &&
      (p.x + p.w / 2) >= MAP.rockfall.dust.x && (p.x + p.w / 2) <= bandEnd;
    if (inside) {
      rockfall.dust += 1;
      if (!rockfall.warned && rockfall.dust >= MAP.rockfall.dust.grace / 2) {
        rockfall.warned = true;
        s.lastEvents.push({ type: 'dust_warning', id: MAP.rockfall.id });
      }
    } else {
      rockfall.dust = Math.max(0, rockfall.dust - MAP.rockfall.dust.decay);
      if (rockfall.dust === 0 && rockfall.warned) rockfall.warned = false;
    }
    if (rockfall.dust >= MAP.rockfall.dust.grace) {
      rockfall.dust = 0;
      s.stats.dustDowns = (s.stats.dustDowns || 0) + 1;
      s.lastEvents.push({ type: 'dust_overcome', id: MAP.rockfall.id });
      respawn(s);
    }
  }

  // Checkpoints arm themselves by proximity, like secrets — no command, no reward, and the
  // order of activation IS the resume order (entry first, then wherever the miner has been).
  function evaluateCheckpoints(s) {
    if (!Array.isArray(s.checkpoints)) s.checkpoints = ['entry'];
    const p = s.player;
    const feet = p.y + p.h;
    const center = p.x + p.w / 2;
    for (const cp of MAP.checkpoints) {
      if (s.checkpoints.includes(cp.id)) continue;
      if (Math.abs(feet - cp.y) > 10) continue;
      if (Math.abs(center - cp.x) > (cp.radius || 70)) continue;
      s.checkpoints.push(cp.id);
      s.lastEvents.push({ type: 'checkpoint_reached', id: cp.id, name: cp.name });
    }
  }

  function respawn(s) {
    const p = s.player;
    // Resume from the most recently reached checkpoint; a legacy or half-forged state
    // without one falls back to the mine mouth.
    const lastId = Array.isArray(s.checkpoints) && s.checkpoints.length ? s.checkpoints[s.checkpoints.length - 1] : 'entry';
    const home = MAP.checkpoints.find((c) => c.id === lastId) || MAP.checkpoints.find((c) => c.id === 'entry');
    if (home) {
      // Left edge at the marker, exactly like fresh spawn (spawnPlayer) and like the old
      // single-entry respawn — no surprise shift for the legacy case.
      p.x = home.x;
      p.y = home.y - p.h;
    } else {
      p.x = MAP.spawn.x;
      p.y = MAP.spawn.y - p.h;
    }
    p.vx = 0;
    p.vy = 0;
    p.grounded = true;
    p.upperRouteY = null;
    p.mining = null;
    s.lastEvents.push({ type: 'respawn', x: p.x, y: p.y, checkpoint: home ? home.id : 'entry' });
  }

  // ---------------------------------------------------------------- mining

  function bagTotal(s) {
    return Object.values(s.bag).reduce((a, b) => a + b, 0);
  }

  /** Begin (or continue) mining the vein in reach. Server validates this command. */
  function startMining(s) {
    const p = s.player;
    // The plug takes the pickaxe before any vein does — and never cares about the bag:
    // a full sack must not make the mine unrescueable.
    if (rockfallInReach(s)) { p.mining = { rockfall: true, ticks: 0 }; return { ok: true, rockfall: true }; }
    if (bagTotal(s) >= BAG_CAPACITY) return { ok: false, reason: 'bag-full' };
    const vein = MapModule.depositInReach(MAP, p, REACH);
    if (!vein) return { ok: false, reason: 'no-vein' };
    const deposit = s.deposits[vein.id];
    if (!deposit || deposit.remaining <= 0) return { ok: false, reason: 'depleted' };
    if (vein.requires && !s.openGates.includes(vein.requires)) return { ok: false, reason: 'locked' };
    if (vein.crewOnly) return { ok: false, reason: 'crew-only' };
    if (!p.mining || p.mining.depositId !== vein.id) p.mining = { depositId: vein.id, ticks: 0 };
    return { ok: true, depositId: vein.id };
  }

  function cancelMining(s) {
    if (s.player.mining) s.player.mining = null;
  }

  function tickMining(s) {
    const p = s.player;
    if (!p.mining) return;
    if (p.mining.rockfall) { doRockfallMining(s); return; }
    const vein = MAP.deposits.find((v) => v.id === p.mining.depositId);
    const deposit = s.deposits[p.mining.depositId];
    if (!vein || !deposit || deposit.remaining <= 0) { p.mining = null; return; }
    // Walking away cancels the swing: mining is a place-bound action.
    if (MapModule.depositInReach(MAP, p, REACH) !== vein) { p.mining = null; return; }
    p.mining.ticks += 1;
    const needed = MINE_TICKS[vein.ore] || 24;
    if (p.mining.ticks < needed) return;
    p.mining.ticks = 0;
    if (bagTotal(s) >= BAG_CAPACITY) { p.mining = null; s.lastEvents.push({ type: 'bag_full' }); return; }
    // One piece per completed swing, decided here and re-derived by the server.
    deposit.remaining -= 1;
    deposit.mined += 1;
    deposit.state = deposit.remaining === 0 ? 'depleted' : 'cracked';
    s.bag[vein.ore] = (s.bag[vein.ore] || 0) + 1;
    p.carrying = bagTotal(s);
    s.stats.mined += 1;
    s.mission.counters[vein.ore] = (s.mission.counters[vein.ore] || 0) + 1;
    s.lastEvents.push({ type: 'ore_mined', depositId: vein.id, ore: vein.ore, x: vein.x, y: vein.y - 24, amount: 1, remaining: deposit.remaining });
    if (deposit.remaining === 0) {
      s.lastEvents.push({ type: 'vein_depleted', depositId: vein.id, x: vein.x, y: vein.y - 24 });
    }
  }

  // ---------------------------------------------------------------- crew

  function assignWorker(s, workerId, siteId) {
    const worker = s.crew[workerId];
    if (!worker) return { ok: false, reason: 'unknown-worker' };
    const site = MapModule.siteById(MAP, siteId);
    if (!site) return { ok: false, reason: 'unknown-site' };
    if (worker.status === 'working') return { ok: false, reason: 'busy' };
    if (site.requires && !s.openGates.includes(site.requires)) return { ok: false, reason: 'locked' };
    if (site.deposit) {
      const spec = MAP.deposits.find((v) => v.id === site.deposit);
      if (spec && spec.requires && !s.openGates.includes(spec.requires)) return { ok: false, reason: 'locked' };
      const deposit = s.deposits[site.deposit];
      if (!deposit || deposit.remaining <= 0) return { ok: false, reason: 'depleted' };
    }
    if (site.task === 'repair') {
      if (worker.role !== 'mechanic') return { ok: false, reason: 'wrong-role' };
      const targetMachine = site.machine && s.machines[site.machine];
      if (!targetMachine) return { ok: false, reason: 'unknown-machine' };
      if (!targetMachine.broken && (targetMachine.wear || 0) === 0) return { ok: false, reason: 'not-broken' };
      if ((s.parts || 0) < REPAIR_PARTS_COST) return { ok: false, reason: 'no-parts' };
    } else if (site.machine && s.machines[site.machine].broken) {
      return { ok: false, reason: 'machine-broken' };
    }
    worker.site = site.id;
    worker.task = site.task;
    worker.target = { x: site.x, y: site.y };
    worker.status = 'walking';
    worker.progress = 0;
    worker.reason = null;
    s.mission.counters.assigned = 1;
    if (MAP.mission.steps.some((step) => step.counter === 'teamAssigned')) {
      const coordinated = Object.values(s.crew).filter((member) => member.site && member.status !== 'idle').length;
      s.mission.counters.teamAssigned = Math.max(s.mission.counters.teamAssigned || 0, coordinated);
    }
    s.lastEvents.push({ type: 'worker_assigned', workerId, siteId: site.id, task: site.task });
    return { ok: true, workerId, siteId: site.id, task: site.task };
  }

  function recallWorker(s, workerId) {
    const worker = s.crew[workerId];
    if (!worker) return { ok: false, reason: 'unknown-worker' };
    if (worker.status === 'idle') return { ok: true, already: true };
    worker.site = null;
    worker.task = null;
    worker.target = null;
    worker.status = 'returning';
    worker.progress = 0;
    s.lastEvents.push({ type: 'worker_recalled', workerId });
    return { ok: true };
  }

  function crewConnectorAt(x, yA, yB) {
    const lo = Math.min(yA, yB), hi = Math.max(yA, yB);
    if (MAP.lift && x > MAP.lift.x && x < MAP.lift.x + MAP.lift.w) return true;
    return MAP.ladders.some((rail) => Math.abs(x - (rail.x + 14)) < 20 && rail.y <= lo + 1 && rail.bottom >= hi - 1);
  }

  function crewWaypoint(worker) {
    const target = worker.target;
    if (!target) return null;
    if (!worker.site) return target;
    const dy = Math.abs(worker.y - target.y);
    if (dy <= 2) return { x: target.x, y: target.y };
    if (crewConnectorAt(worker.x, worker.y, target.y)) return { x: worker.x, y: target.y };
    const lo = Math.min(worker.y, target.y), hi = Math.max(worker.y, target.y);
    const options = MAP.ladders
      .filter((rail) => rail.y <= lo + 1 && rail.bottom >= hi - 1)
      .map((rail) => rail.x + 14);
    if (MAP.lift && Number.isFinite(MAP.lift.x) && Number.isFinite(MAP.lift.w)) {
      options.push(MAP.lift.x + MAP.lift.w / 2);
    }
    if (!options.length) return target;
    let bestX = options[0];
    let bestD = Math.abs(worker.x - bestX);
    for (const x of options.slice(1)) {
      const d = Math.abs(worker.x - x);
      if (d < bestD) { bestD = d; bestX = x; }
    }
    return { x: bestX, y: worker.y };
  }

  /** Walk the worker along the walking surface, routing cross-floor trips via ladders or the lift shaft. */
  function stepCrew(s) {
    for (const worker of Object.values(s.crew)) {
      if (worker.status !== 'walking' && worker.status !== 'returning') continue;
      const finalTarget = worker.target || { x: worker.x, y: worker.y };
      const target = worker.status === 'walking' ? (crewWaypoint(worker) || finalTarget) : finalTarget;
      const dx = target.x - worker.x;
      const dy = target.y - worker.y;
      const budget = CREW_SPEED * DT;
      if (Math.abs(dx) > 0.5) {
        worker.x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
      } else if (Math.abs(dy) > 0.5) {
        // A worker only changes floor on a ladder rail or inside the lift column.
        const onRail = MAP.ladders.some((rail) => Math.abs(worker.x - (rail.x + 14)) < 20) ||
          (worker.x > MAP.lift.x && worker.x < MAP.lift.x + MAP.lift.w);
        if (!onRail) {
          worker.status = 'blocked';
          worker.reason = 'no-path';
          s.lastEvents.push({ type: 'worker_blocked', workerId: worker.id, reason: 'no-path' });
          continue;
        }
        worker.y += Math.sign(dy) * Math.min(Math.abs(dy), budget);
      } else {
        worker.x = target.x;
        worker.y = target.y;
        const atFinal = Math.abs(worker.x - finalTarget.x) <= 0.5 && Math.abs(worker.y - finalTarget.y) <= 2;
        if (!atFinal) continue;
        worker.x = finalTarget.x;
        worker.y = finalTarget.y;
        if (worker.status === 'returning') {
          worker.status = 'idle';
          worker.target = null;
          s.lastEvents.push({ type: 'worker_idle', workerId: worker.id });
        } else {
          worker.status = 'working';
          s.lastEvents.push({ type: 'worker_working', workerId: worker.id, siteId: worker.site, task: worker.task });
        }
      }
    }
  }

  function stepWorkerProduction(s) {
    for (const worker of Object.values(s.crew)) {
      if (worker.status !== 'working' || !worker.site) continue;
      const site = MapModule.siteById(MAP, worker.site);
      if (!site) continue;
      worker.progress += 1;
      if (worker.task === 'mine' && site.deposit) {
        const deposit = s.deposits[site.deposit];
        if (!deposit || deposit.remaining <= 0) { worker.status = 'blocked'; worker.reason = 'depleted'; continue; }
        if (worker.progress >= CREW_MINE_TICKS) {
          worker.progress = 0;
          deposit.remaining -= 1;
          deposit.mined += 1;
          deposit.state = deposit.remaining === 0 ? 'depleted' : 'cracked';
          s.stats.mined += 1;
          const drill = s.machines[CRUSHER_ID];
          if (drill && drill.buffer < crusherSpec.buffer) drill.buffer += 1;
          s.lastEvents.push({ type: 'worker_ore', workerId: worker.id, ore: MAP.deposits.find((v) => v.id === site.deposit).ore, x: worker.x, y: worker.y - 30 });
        }
      } else if (worker.task === 'haul') {
        const cart = s.machines[CART_ID];
        if (worker.progress >= CREW_HAUL_TICKS && cart && cart.cargo < CARRY_CAPACITY) {
          worker.progress = 0;
          cart.cargo = Math.min(CARRY_CAPACITY, cart.cargo + 1);
          s.lastEvents.push({ type: 'worker_haul', workerId: worker.id, cart: cart.cargo });
        }
      } else if (worker.task === 'operate') {
        // The operator keeps the drill running while it has input and energy.
        const drill = s.machines[CRUSHER_ID];
        if (drill && drill.status === 'broken') { worker.status = 'blocked'; worker.reason = 'machine-broken'; }
      } else if (worker.task === 'repair' && site.machine) {
        const machine = s.machines[site.machine];
        if (!machine || (!machine.broken && (machine.wear || 0) === 0)) {
          worker.status = 'idle';
          worker.site = null;
          worker.task = null;
          worker.target = null;
          worker.progress = 0;
          continue;
        }
        if ((s.parts || 0) < REPAIR_PARTS_COST) {
          worker.status = 'blocked';
          worker.reason = 'no-parts';
          continue;
        }
        if (worker.progress >= MECHANIC_REPAIR_TICKS) {
          worker.progress = 0;
          s.parts = Math.max(0, (s.parts || 0) - REPAIR_PARTS_COST);
          machine.broken = false;
          machine.wear = 0;
          machine.status = 'off';
          machine.reason = null;
          machine.progress = 0;
          s.stats.repairs = (s.stats.repairs || 0) + 1;
          recordMissionRepair(s, site.machine);
          if (s.script && s.script.seize && site.machine === INCIDENT.machineId && s.script.seize.fired) {
            s.script.seize.resolved = true;
          }
          worker.status = 'idle';
          worker.site = null;
          worker.task = null;
          worker.target = null;
          s.lastEvents.push({ type: 'machine_repaired', machineId: site.machine, by: worker.id, parts: s.parts });
        }
      }
    }
  }

  // ---------------------------------------------------------------- robots
  //
  // Three units roll out of the dock: a drill-assist (mine), a hauler (haul) and a
  // mechanic-bot (repair), one allowed job each. Deterministic battery/wear,
  // server-owned like everything else:
  //   - movement is free; *working* drains the battery (0.05/t → ~33s per charge);
  //   - below ROBOT_LOW_BATTERY the unit abandons its slot and rolls home to charge;
  //   - wear accrues one point per working tick; at the limit the unit seizes into
  //     `maintenance` and only the miner's hands (and 1 spare part) bring it back;
  //   - charging only happens at the dock. A down robot never drains further.
  //
  // Unlike the crew, robots route cross-level moves through the nearest vertical
  // connector (ladder rail, or the lift column which spans every floor) — the greedy
  // walk the crew uses would strand them one deck below a surface site.

  const robotSpecOf = (robotId) => MAP.robots.find((r) => r.id === robotId) || null;
  /** Level is derived, never stored: deterministic from the persisted accrued work. */
  function robotLevel(robot) {
    return 1 + Math.min(ROBOT_LEVEL_MAX - 1, Math.floor((robot.work || 0) / ROBOT_LEVEL_TICKS));
  }
  /** Effective operating radius: map base plus the level bonus. */
  function robotRadius(spec, robot) {
    return spec.radius + (robotLevel(robot) - 1) * ROBOT_RADIUS_PER_LEVEL;
  }

  function onVerticalConnector(x) {
    return MAP.ladders.some((rail) => Math.abs(x - (rail.x + 14)) < 20)
      || (x > MAP.lift.x && x < MAP.lift.x + MAP.lift.w);
  }

  /** Immediate waypoint: same floor → the target; at a spanning connector → through it; else → the nearest connector. */
  function robotWaypoint(robot) {
    const target = robot.target;
    if (!target) return null;
    const dy = Math.abs(robot.y - target.y);
    if (dy < 2) return { x: target.x, y: target.y };          // same deck: straight there
    if (crewConnectorAt(robot.x, robot.y, target.y)) return { x: robot.x, y: target.y };  // climb/descend in place
    // Find the nearest connector spanning the gap (ladder) or the lift column.
    const lo = Math.min(robot.y, target.y), hi = Math.max(robot.y, target.y);
    const options = MAP.ladders
      .filter((rail) => rail.y <= lo + 1 && rail.bottom >= hi - 1)
      .map((rail) => rail.x + 14);
    options.push(MAP.lift.x + MAP.lift.w / 2);
    let bestX = options[0];
    let bestD = Math.abs(robot.x - bestX);
    for (const x of options.slice(1)) {
      const d = Math.abs(robot.x - x);
      if (d < bestD) { bestD = d; bestX = x; }
    }
    return { x: bestX, y: robot.y };   // walk to the connector on the current deck
  }

  function assignRobot(s, robotId, siteId) {
    const robot = s.robots[robotId];
    if (!robot) return { ok: false, reason: 'unknown-robot' };
    const site = MapModule.siteById(MAP, siteId);
    if (!site) return { ok: false, reason: 'unknown-site' };
    if (robot.status === 'maintenance') return { ok: false, reason: 'maintenance' };
    if (robot.status !== 'idle') return { ok: false, reason: 'robot-busy' };
    const spec = robotSpecOf(robot.id);
    if (!spec || !spec.allowed.includes(site.task)) return { ok: false, reason: 'wrong-job' };
    if (site.requires && !s.openGates.includes(site.requires)) return { ok: false, reason: 'locked' };
    if (site.deposit) {
      const depSpec = MAP.deposits.find((v) => v.id === site.deposit);
      if (depSpec && depSpec.requires && !s.openGates.includes(depSpec.requires)) return { ok: false, reason: 'locked' };
      const deposit = s.deposits[site.deposit];
      if (!deposit || deposit.remaining <= 0) return { ok: false, reason: 'depleted' };
    }
    const dx = site.x - spec.home.x;
    const dy = site.y - spec.home.y;
    if (Math.hypot(dx, dy) > robotRadius(spec, robot)) return { ok: false, reason: 'out-of-radius' };
    if ((robot.battery || 0) <= ROBOT_LOW_BATTERY) return { ok: false, reason: 'battery-low' };
    robot.site = site.id;
    robot.task = site.task;
    robot.target = { x: site.x, y: site.y };
    robot.returning = false;
    robot.status = 'assigned';
    robot.progress = 0;
    robot.reason = null;
    s.lastEvents.push({ type: 'robot_assigned', robotId, siteId: site.id, task: site.task });
    return { ok: true, robotId, siteId: site.id, task: site.task };
  }

  function recallRobot(s, robotId) {
    const spec = robotSpecOf(robotId);
    const robot = s.robots[robotId];
    if (!robot) return { ok: false, reason: 'unknown-robot' };
    if (robot.status === 'maintenance') return { ok: false, reason: 'maintenance' };
    const home = spec ? spec.home : { x: robot.x, y: robot.y };
    if (Math.hypot(robot.x - home.x, robot.y - home.y) < 2 && (robot.status === 'idle' || robot.status === 'charging')) {
      return { ok: true, already: true };
    }
    robot.site = null;
    robot.task = null;
    robot.target = { x: home.x, y: home.y };
    robot.returning = true;
    robot.status = 'moving';
    robot.progress = 0;
    robot.reason = null;
    s.lastEvents.push({ type: 'robot_recalled', robotId });
    return { ok: true };
  }

  function repairRobot(s, robotId) {
    const robot = s.robots[robotId];
    if (!robot) return { ok: false, reason: 'unknown-robot' };
    const damaged = (robot.wear || 0) > 0 || robot.status === 'maintenance';
    if (!damaged) return { ok: false, reason: 'not-damaged' };
    if ((s.parts || 0) < REPAIR_PARTS_COST) return { ok: false, reason: 'no-parts' };
    const p = s.player;
    const cx = p.x + p.w / 2;
    const feet = p.y + p.h;
    if (Math.hypot(cx - robot.x, feet - robot.y) > ROBOT_REPAIR_RADIUS) return { ok: false, reason: 'not-near' };
    s.parts = Math.max(0, s.parts - REPAIR_PARTS_COST);
    robot.wear = 0;
    robot.site = null;
    robot.task = null;
    robot.target = null;
    robot.returning = false;
    robot.progress = 0;
    robot.status = 'idle';
    robot.reason = null;
    s.stats.repairs = (s.stats.repairs || 0) + 1;
    s.lastEvents.push({ type: 'robot_repaired', robotId, parts: s.parts });
    return { ok: true, robotId, parts: s.parts };
  }

  function stepRobots(s) {
    for (const robot of Object.values(s.robots)) {
      if (robot.status === 'idle') {
        const spec = robotSpecOf(robot.id);
        const home = spec && spec.home;
        if (home && Math.hypot(robot.x - home.x, robot.y - home.y) < 2 && robot.battery < ROBOT_BATTERY_MAX) {
          robot.status = 'charging';
        }
        continue;
      }
      if (robot.status === 'charging') {
        robot.battery = Math.min(ROBOT_BATTERY_MAX, robot.battery + ROBOT_CHARGE_RATE);
        if (robot.battery >= ROBOT_BATTERY_MAX) { robot.status = 'idle'; robot.reason = null; }
        continue;
      }
      if (robot.status === 'assigned') {
        robot.status = 'moving';   // transition and first step happen in the same tick
      }
      if (robot.status === 'moving') {
        const waypoint = robotWaypoint(robot);
        if (!waypoint) { robot.status = 'idle'; continue; }
        const budget = ROBOT_SPEED * DT;
        const dx = waypoint.x - robot.x;
        const dy = waypoint.y - robot.y;
        if (Math.abs(dy) <= 2 && Math.abs(dx) > 0.5) {
          // Same deck: snap the residual sub-pixel (float accumulation never exactly
          // lands y on the floor line) and walk horizontally.
          robot.y = waypoint.y;
          robot.x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
          continue;
        }
        if (Math.abs(dy) > 2 && Math.abs(dx) <= 0.5) {
          // Vertical travel still respects rails: a shaft with no ladder and no lift column blocks.
          if (!onVerticalConnector(robot.x)) {
            robot.status = 'blocked';
            robot.reason = 'no-path';
            s.lastEvents.push({ type: 'robot_blocked', robotId: robot.id, reason: 'no-path' });
            continue;
          }
          robot.y += Math.sign(dy) * Math.min(Math.abs(dy), budget);
          continue;
        }
        // Arrival (horizontal waypoint reached).
        robot.x = waypoint.x;
        robot.y = waypoint.y;
        const target = robot.target;
        // Arrived at a floor-change waypoint: keep walking toward the real target.
        if (target && Math.abs(robot.y - target.y) >= 2 && onVerticalConnector(robot.x)) continue;
        if (robot.returning) {
          robot.returning = false;
          robot.site = null;
          robot.task = null;
          robot.target = null;
          robot.status = robot.battery < ROBOT_BATTERY_MAX ? 'charging' : 'idle';
          s.lastEvents.push({ type: robot.status === 'charging' ? 'robot_charging' : 'robot_idle', robotId: robot.id });
        } else {
          robot.status = 'working';
          robot.reason = null;
          s.lastEvents.push({ type: 'robot_working', robotId: robot.id, siteId: robot.site, task: robot.task });
        }
        continue;
      }
      if (robot.status !== 'working') continue;   // maintenance / blocked: inert

      // Wear first: a unit that hits its limit seizes even mid-shift.
      robot.wear = (robot.wear || 0) + 1;
      if (robot.wear >= ROBOT_WEAR_LIMIT) {
        robot.wear = ROBOT_WEAR_LIMIT;
        robot.status = 'maintenance';
        robot.reason = 'seized';
        robot.progress = 0;
        s.lastEvents.push({ type: 'robot_maintenance', robotId: robot.id, wear: robot.wear });
        continue;
      }
      robot.battery = Math.max(0, robot.battery - ROBOT_WORK_DRAIN);
      if (robot.battery <= ROBOT_LOW_BATTERY) {
        const spec = robotSpecOf(robot.id);
        const home = spec && spec.home;
        robot.site = null;
        robot.task = null;
        robot.progress = 0;
        robot.target = home ? { x: home.x, y: home.y } : { x: robot.x, y: robot.y };
        robot.returning = true;
        robot.status = 'moving';
        s.lastEvents.push({ type: 'robot_low_battery', robotId: robot.id, battery: Math.round(robot.battery) });
        continue;
      }
      const site = robot.site ? MapModule.siteById(MAP, robot.site) : null;
      if (!site) { robot.status = 'idle'; robot.returning = false; continue; }
      robot.progress += 1;
      robot.work = (robot.work || 0) + 1;   // accrued work — level is derived from this
      if (robot.task === 'mine' && site.deposit) {
        const deposit = s.deposits[site.deposit];
        if (!deposit || deposit.remaining <= 0) { robot.status = 'blocked'; robot.reason = 'depleted'; continue; }
        if (robot.progress >= CREW_MINE_TICKS) {
          robot.progress = 0;
          deposit.remaining -= 1;
          deposit.mined += 1;
          deposit.state = deposit.remaining === 0 ? 'depleted' : 'cracked';
          s.stats.mined += 1;
          const scoutedDeposit = MAP.deposits.find((v) => v.id === site.deposit);
          if (scoutedDeposit && scoutedDeposit.crewOnly && MAP.mission.steps.some((step) => step.counter === 'robotScouted') && !s.mission.counters.robotScouted) {
            s.mission.counters.robotScouted = 1;
            s.lastEvents.push({ type: 'robot_scouted', robotId: robot.id, depositId: site.deposit });
          }
          const drill = s.machines[CRUSHER_ID];
          if (drill && drill.buffer < crusherSpec.buffer) drill.buffer += 1;
          s.lastEvents.push({ type: 'robot_ore', robotId: robot.id, ore: MAP.deposits.find((v) => v.id === site.deposit).ore, x: robot.x, y: robot.y - 30 });
        }
      } else if (robot.task === 'haul') {
        const cart = s.machines[CART_ID];
        if (robot.progress >= CREW_HAUL_TICKS && cart && cart.cargo < CARRY_CAPACITY) {
          robot.progress = 0;
          cart.cargo = Math.min(CARRY_CAPACITY, cart.cargo + 1);
          s.lastEvents.push({ type: 'robot_haul', robotId: robot.id, cart: cart.cargo });
        }
      } else if (robot.task === 'repair' && site.machine) {
        const machine = s.machines[site.machine];
        if (!machine || (!machine.broken && (machine.wear || 0) === 0)) {
          robot.status = 'idle';
          robot.site = null;
          robot.task = null;
          robot.target = null;
          robot.progress = 0;
          continue;
        }
        if ((s.parts || 0) < REPAIR_PARTS_COST) { robot.status = 'blocked'; robot.reason = 'no-parts'; continue; }
        if (robot.progress >= MECHANIC_REPAIR_TICKS) {
          robot.progress = 0;
          s.parts = Math.max(0, (s.parts || 0) - REPAIR_PARTS_COST);
          machine.broken = false;
          machine.wear = 0;
          machine.status = 'off';
          machine.reason = null;
          machine.progress = 0;
          s.stats.repairs = (s.stats.repairs || 0) + 1;
          recordMissionRepair(s, site.machine);
          if (s.script && s.script.seize && site.machine === INCIDENT.machineId && s.script.seize.fired) {
            s.script.seize.resolved = true;
          }
          robot.status = 'idle';
          robot.site = null;
          robot.task = null;
          robot.target = null;
          s.lastEvents.push({ type: 'machine_repaired', machineId: site.machine, by: robot.id, parts: s.parts });
        }
      }
    }
  }

  // ---------------------------------------------------------------- machines & spare parts

  /**
   * Workshop crafting. `recipeId` selects one of CRAFT_RECIPES (defaults to the copper
   * line so older clients keep working). Inputs are drawn from the bag first, then the
   * warehouse — the same order the copper recipe always used. An unknown recipe is a
   * rejection, never a silent no-op.
   */
  function craftSparePart(s, recipeId) {
    const recipe = craftRecipeById(recipeId || 'part-copper');
    if (!recipe) return { ok: false, reason: 'unknown-recipe' };
    const current = clamp(int(s.parts, 0), 0, SPARE_PARTS_CAP);
    if (current + recipe.output > SPARE_PARTS_CAP) return { ok: false, reason: 'parts-full' };
    const bag = s.bag || {};
    const stored = (s.warehouse && s.warehouse.stored) || {};
    for (const [ore, count] of Object.entries(recipe.inputs)) {
      const available = Math.max(0, int(bag[ore], 0)) + Math.max(0, int(stored[ore], 0));
      if (available < count) return { ok: false, reason: `no-${ore}` };
    }
    for (const [ore, count] of Object.entries(recipe.inputs)) {
      let need = count;
      const bagHave = Math.max(0, int(bag[ore], 0));
      const fromBag = Math.min(bagHave, need);
      if (fromBag > 0) {
        s.bag[ore] = bagHave - fromBag;
        need -= fromBag;
      }
      if (need > 0) {
        const siloHave = Math.max(0, int(stored[ore], 0));
        s.warehouse.stored[ore] = siloHave - need;
        s.warehouse.total = Math.max(0, int(s.warehouse.total, 0) - need);
      }
    }
    s.player.carrying = bagTotal(s);
    s.parts = current + recipe.output;
    s.stats.craftedParts = (s.stats.craftedParts || 0) + recipe.output;
    s.lastEvents.push({ type: 'part_crafted', recipe: recipe.id, output: recipe.output, parts: s.parts });
    return { ok: true, parts: s.parts, recipe: recipe.id };
  }

  function recordMissionRepair(s, machineId) {
    if (MAP.mission.steps.some((step) => step.counter === 'machineRepaired') &&
        MAP.rockfall && machineId === MAP.rockfall.emergencyMachineId && s.script?.seize?.fired) {
      s.mission.counters.machineRepaired = 1;
    }
  }

  function machineCommand(s, machineId, action) {
    const machine = s.machines[machineId];
    if (!machine) return { ok: false, reason: 'unknown-machine' };
    const wasRunning = machine.status === 'working' || machine.status === 'blocked';
    if (machine.broken && action === 'start') return { ok: false, reason: 'broken' };
    if (action === 'start') {
      if (machine.status === 'working') return { ok: true, already: true };
      machine.status = 'working';
      machine.reason = null;
      machine.progress = 0;
      s.lastEvents.push({ type: 'machine_started', machineId });
    } else if (action === 'stop') {
      machine.status = 'off';
      machine.reason = null;
      machine.progress = 0;
      s.lastEvents.push({ type: 'machine_stopped', machineId });
    } else if (action === 'repair') {
      if (!machine.broken) return { ok: false, reason: 'not-broken' };
      if ((s.parts || 0) < REPAIR_PARTS_COST) return { ok: false, reason: 'no-parts' };
      s.parts = Math.max(0, (s.parts || 0) - REPAIR_PARTS_COST);
      machine.broken = false;
      // A repair is a rebuild, not a patch: the wear gauge resets, or the machine would
      // simply seize again on its next tick and the loop would read as broken.
      machine.wear = 0;
      machine.status = 'off';
      machine.reason = null;
      machine.progress = 0;
      s.stats.repairs = (s.stats.repairs || 0) + 1;
      recordMissionRepair(s, machineId);
      if (s.script && s.script.seize && machineId === INCIDENT.machineId && s.script.seize.fired) {
        s.script.seize.resolved = true;
      }
      s.lastEvents.push({ type: 'machine_repaired', machineId, parts: s.parts });
    } else {
      return { ok: false, reason: 'unknown-action' };
    }
    if (MAP.rockfall && MAP.rockfall.hazardType === 'steam' && machineId === MAP.rockfall.emergencyMachineId) {
      const steam = s.script && s.script.rockfall;
      if (steam && steam.fired && !steam.resolved) {
        if (action === 'stop' && wasRunning && !steam.shutdown) {
          steam.shutdown = true;
          if (MAP.mission.steps.some((step) => step.counter === 'emergencyShutdown')) s.mission.counters.emergencyShutdown = 1;
          s.lastEvents.push({ type: 'emergency_shutdown', id: MAP.rockfall.id, machineId });
        } else if (action === 'start' && steam.shutdown) {
          steam.shutdown = false;
          s.lastEvents.push({ type: 'steam_restart', id: MAP.rockfall.id, machineId });
        }
      }
    }
    s.mission.counters.machinesOn = Object.values(s.machines).filter((m) => m.status === 'working').length;
    if (MAP.mission.steps.some((step) => step.counter === 'activeMachines')) s.mission.counters.activeMachines = s.mission.counters.machinesOn;
    return { ok: true, machineId, status: machine.status, parts: s.parts };
  }

  function stepMachines(s) {
    const warehouse = s.machines[WAREHOUSE_ID];

    for (const machine of Object.values(s.machines)) {
      if (machine.status !== 'working') machine.energy = Math.min(MACHINE_ENERGY_CAP, machine.energy + MACHINE_ENERGY_REGEN);
    }

    // --- wear: one point per working tick, breaks at the limit. Deterministic, so the
    // server replays the identical break tick from the op log alone.
    for (const machine of Object.values(s.machines)) {
      if (machine.broken || machine.status !== 'working') continue;
      machine.wear = (machine.wear || 0) + WEAR_PER_TICK;
      const limit = machine.kind === 'drill' ? DRILL_WEAR_LIMIT : MACHINE_WEAR_LIMIT;
      if (machine.wear >= limit) {
        machine.broken = true;
        machine.status = 'broken';
        machine.reason = 'seized';
        machine.progress = 0;
        s.lastEvents.push({ type: 'machine_broke', machineId: machine.id, wear: machine.wear });
      }
    }

    for (const line of LINES) stepLine(s, line, warehouse);
  }

  /**
   * One production chain: drill -> conveyor -> cart -> the shared silo. Called once per line,
   * so a world with two chains runs both and a world with one behaves exactly as before.
   */
  function stepLine(s, line, warehouse) {
    const drill = s.machines[line.drillId];
    const conveyor = s.machines[line.conveyorId];
    const cart = s.machines[line.cartId];
    if (!drill || !conveyor || !cart) return;
    const drillSpec = line.drillSpec;
    const conveyorSpec = line.conveyorSpec || { capacity: 8, energy: 1, rateTicks: 60 };
    // Costs and event ids are the LINE's, never the first line's: a second chain must not
    // charge the first chain's power or report its own blockage under its neighbour's name.
    const drillId = line.drillId;
    const conveyorId = line.conveyorId;
    const drillCost = drillSpec.energy * DT;
    const conveyorCost = conveyorSpec.energy * DT;

    if (drill.status === 'working') {
      if (drill.energy < drillCost) { drill.status = 'blocked'; drill.reason = 'no-energy'; s.lastEvents.push({ type: 'machine_blocked', machineId: drillId, reason: 'no-energy' }); }
      else if (drill.buffer >= drillSpec.buffer) { drill.status = 'blocked'; drill.reason = 'buffer-full'; s.lastEvents.push({ type: 'machine_blocked', machineId: drillId, reason: 'buffer-full' }); }
      else {
        drill.energy = Math.max(0, drill.energy - drillCost);
        drill.progress += 1;
        if (drill.progress >= drillSpec.rateTicks) { drill.progress = 0; drill.buffer += 1; s.lastEvents.push({ type: 'drill_ore', machineId: drillId, buffer: drill.buffer }); }
      }
    }
    if (drill.status === 'blocked' && drill.reason === 'buffer-full' && drill.buffer < drillSpec.buffer) { drill.status = 'working'; drill.reason = null; }
    if (drill.status === 'blocked' && drill.reason === 'no-energy' && drill.energy > 20) { drill.status = 'working'; drill.reason = null; }

    // Conveyor: only moves cargo that really exists upstream. Backpressure stops it
    // when the cart is full.
    if (conveyor.status === 'working') {
      if (conveyor.energy < conveyorCost) { conveyor.status = 'blocked'; conveyor.reason = 'no-energy'; s.lastEvents.push({ type: 'machine_blocked', machineId: conveyorId, reason: 'no-energy' }); }
      else if (conveyor.cargo >= conveyorSpec.capacity) { conveyor.status = 'blocked'; conveyor.reason = 'conveyor-full'; s.lastEvents.push({ type: 'machine_blocked', machineId: conveyorId, reason: 'conveyor-full' }); }
      else if (cart.cargo >= CARRY_CAPACITY) { conveyor.status = 'blocked'; conveyor.reason = 'cart-full'; s.lastEvents.push({ type: 'machine_blocked', machineId: conveyorId, reason: 'cart-full' }); }
      else {
        conveyor.energy = Math.max(0, conveyor.energy - conveyorCost);
        conveyor.progress += 1;
        if (conveyor.progress >= conveyorSpec.rateTicks) {
          conveyor.progress = 0;
          // Take one piece from the drill buffer if present, otherwise from its own cargo.
          if (drill.buffer > 0) drill.buffer -= 1;
          conveyor.cargo = Math.min(conveyorSpec.capacity, conveyor.cargo + 1);
          s.lastEvents.push({ type: 'conveyor_move', machineId: conveyorId, cargo: conveyor.cargo });
        }
      }
    }
    if (conveyor.status === 'blocked' && cart.cargo < CARRY_CAPACITY && conveyor.energy > 10) { conveyor.status = 'working'; conveyor.reason = null; }

    // The cart is loaded by a running conveyor and drains itself into the warehouse while
    // the warehouse is running. This is the visible chain: belt moves ore, cart carries it,
    // warehouse stores it.
    if (cart.cargo < CARRY_CAPACITY && conveyor.status === 'working' && conveyor.cargo > 0) {
      cart.cargo += 1;
      conveyor.cargo -= 1;
      s.lastEvents.push({ type: 'cart_loaded', machineId: line.cartId, cargo: cart.cargo });
    }
    if (cart.cargo > 0 && warehouse.status === 'working') {
      cart.progress += 1;
      if (cart.progress >= 60) {
        cart.progress = 0;
        // The primary silo is the one ledger: its map capacity plus every other silo's.
        const capacity = Number(s.warehouse && s.warehouse.capacity) || Number(warehouse.capacity) || 0;
        const stored = Number(warehouse.total) || 0;
        const room = Math.max(0, capacity - stored);
        // Every piece is either stored or still on the cart. A blocked warehouse keeps its
        // cargo; it never drops it, and it never reports "full" while it still has room.
        const moved = Math.min(cart.cargo, room);
        if (moved > 0) {
          cart.cargo -= moved;
          const ore = DELIVERY_ORE;   // the cart carries the layer's ore line
          s.warehouse.stored[ore] = (s.warehouse.stored[ore] || 0) + moved;
          s.warehouse.total = stored + moved;
          s.mission.counters.delivered += moved;
          s.lastEvents.push({ type: 'warehouse_delivery', ore, amount: moved, total: s.warehouse.total });
        }
        if (room <= 0) {
          warehouse.status = 'blocked';
          warehouse.reason = 'warehouse-full';
          s.lastEvents.push({ type: 'machine_blocked', machineId: WAREHOUSE_ID, reason: 'warehouse-full' });
        } else if (cart.cargo === 0) {
          cart.progress = 0;
        }
      }
    }
    if (warehouse.status === 'blocked' && warehouse.reason === 'warehouse-full' && (Number(warehouse.total) || 0) < (Number(s.warehouse && s.warehouse.capacity) || Number(warehouse.capacity) || 0)) {
      warehouse.status = 'working';
      warehouse.reason = null;
    }
  }

  /** Unload the miner's bag into the warehouse when standing at its panel. */
  function unloadBag(s) {
    const p = s.player;
    const warehouse = s.machines[WAREHOUSE_ID];
    const spec = byKind('warehouse') || { id: WAREHOUSE_ID, kind: 'warehouse', capacity: 240 };
    if (!warehouse) return { ok: false, reason: 'no-warehouse' };
    const panel = MapModule.interactableInReach(MAP, p, 80);
    if (!panel || panel.kind !== 'warehouse') return { ok: false, reason: 'not-here' };
    const carried = bagTotal(s);
    if (!carried) return { ok: false, reason: 'empty' };
    const capacity = Number.isFinite(Number(warehouse.capacity)) ? Number(warehouse.capacity) : 0;
    const stored = Number.isFinite(Number(warehouse.total)) ? Number(warehouse.total) : 0;
    const room = Math.max(0, capacity - stored);
    if (room <= 0) {
      warehouse.status = 'blocked';
      warehouse.reason = 'warehouse-full';
      return { ok: false, reason: 'warehouse-full' };
    }
    let moved = 0;
    for (const ore of Object.keys(s.bag)) {
      const take = Math.min(s.bag[ore], room - moved);
      if (take <= 0) continue;
      s.bag[ore] -= take;
      s.warehouse.stored[ore] = (s.warehouse.stored[ore] || 0) + take;
      moved += take;
      if (moved >= room) break;
    }
    s.warehouse.total += moved;
    s.mission.counters.delivered += moved;
    p.carrying = bagTotal(s);
    if (warehouse.status === 'blocked' && warehouse.reason === 'warehouse-full') { warehouse.status = 'off'; warehouse.reason = null; }
    s.lastEvents.push({ type: 'bag_unloaded', amount: moved, total: s.warehouse.total });
    return { ok: true, amount: moved, total: s.warehouse.total, capacity: warehouse.capacity };
  }

  // ---------------------------------------------------------------- discoveries & gates

  function inspectSecret(s) {
    const secret = MapModule.secretInReach(MAP, s.player, s.secrets);
    if (!secret) return { ok: false, reason: 'nothing-here' };
    s.secrets.push(secret.id);
    s.lastEvents.push({ type: 'secret_found', id: secret.id });
    return { ok: true, id: secret.id };
  }

  function evaluateGates(s) {
    for (const gate of MAP.gates) {
      if (s.openGates.includes(gate.id)) continue;
      const need = gate.requires || {};
      const counterChecks = [
        ...(need.counter ? [{ counter: need.counter, min: need.min }] : []),
        ...(Array.isArray(need.counters) ? need.counters : []),
      ];
      const countersReady = counterChecks.every((check) =>
        (s.mission.counters[check.counter] || 0) >= (Number(check.min) || 1));
      const objectiveReady = !need.objective || (need.objective === 'mine-copper'
        ? (s.mission.counters.copper || 0) >= 6
        : need.objective === 'deliver-ore'
          ? (s.mission.counters.delivered || 0) >= 8
          : false);
      const ready = (counterChecks.length > 0 || !!need.objective) && countersReady && objectiveReady;
      if (!ready) continue;
      s.openGates.push(gate.id);
      s.lastEvents.push({ type: 'gate_open', id: gate.id, name: gate.name });
    }
  }

  /**
   * Scripted beats. Every branch is a pure function of state, so a replayed op log lands on
   * exactly the same tick — the server never has to trust an event the client reports.
   */
  function evaluateIncidents(s) {
    const seize = s.script && s.script.seize;
    if (!seize || seize.fired) return;
    const ore = (s.bag && s.bag[INCIDENT.ore]) || 0;
    if (ore < INCIDENT.afterOre) return;
    const drill = s.machines[INCIDENT.machineId];
    if (!drill || drill.broken) return;
    seize.fired = true;
    seize.at = s.tick;
    drill.broken = true;
    drill.status = 'broken';
    drill.reason = 'seized';
    drill.progress = 0;
    s.lastEvents.push({ type: 'incident', id: INCIDENT.id, machineId: INCIDENT.machineId, title: INCIDENT.title });
    s.lastEvents.push({ type: 'machine_broke', machineId: INCIDENT.machineId, scripted: true });
  }

  function evaluateRockfall(s) {
    if (!MAP.rockfall) return;
    const rockfall = s.script && s.script.rockfall;
    if (!rockfall || rockfall.fired) return;
    const seize = s.script.seize;
    // One incident at a time: while the drill is down, the collapse waits its turn.
    if (seize && seize.fired && !seize.resolved) return;
    // Special encounters can stage after the scripted drill failure has been repaired,
    // even when their route gate was opened earlier by mining/logistics.
    if ((MAP.rockfall.waitForRepair || MAP.rockfall.hazardType === 'steam') && seize && !seize.resolved) return;
    const triggerGate = MAP.rockfall.triggerGate || 'gate-east';
    if (!s.openGates.includes(triggerGate)) return;
    rockfall.fired = true;
    rockfall.at = s.tick;
    if (MAP.rockfall.hazardType === 'steam') rockfall.shutdown = false;
    rockfall.hp = MAP.rockfall.rubble.hp;
    rockfall.dust = 0;
    const encounterName = MAP.rockfall.guardian?.name || MAP.rockfall.worker?.name || '';
    const encounterSuffix = MAP.rockfall.hazardType === 'guardian' ? ' ظهر' : (encounterName ? ' عالق' : '');
    s.lastEvents.push({ type: 'incident', id: MAP.rockfall.id, title: MAP.rockfall.title + (encounterName ? ' — ' + encounterName + encounterSuffix : '') });
    s.lastEvents.push({ type: 'rockfall', id: MAP.rockfall.id });
  }

  function evaluateMission(s) {
    if (s.mission.completed) return;
    const done = MAP.mission.steps.every((step) => (s.mission.counters[step.counter] || 0) >= step.target);
    if (!done) return;
    s.mission.completed = true;
    s.status = 'won';
    s.lastEvents.push({ type: 'mission_complete', id: s.mission.id });
  }

  // ---------------------------------------------------------------- public step

  /** One fixed tick. `mask` is the input bitfield for this tick. */
  function step(s, mask) {
    if (!s || s.status !== 'playing') return s;
    // `s.events` is the shared motion kernel's output list; it is cleared here and
    // published at the end. It must never be used to hold state (an earlier version kept
    // *deliveries* in it and this reset silently rewound the warehouse every tick).
    const pending = [];
    s.events = pending;
    s.lastEvents = pending;
    s.tick += 1;
    const bits = Number.isInteger(mask) ? mask & MASK : 0;

    stepLift(s);
    stepCart(s);
    syncRider(s);
    syncCartRider(s);
    // A swing is a place-bound action: moving or releasing the mine input abandons it.
    // An idle tick (no input at all) neither starts nor cancels anything, so replaying a
    // command log is not affected by how the idle frames are spaced.
    if (bits) {
      if (s.player.mining) {
        if ((bits & (INPUT.LEFT | INPUT.RIGHT | INPUT.JUMP | INPUT.UP | INPUT.DOWN)) || !(bits & INPUT.MINE)) cancelMining(s);
      } else if (bits & INPUT.MINE) {
        startMining(s); // holding the mine input keeps mining where the player stands
      }
    }
    stepPlayer(s, bits);
    stepDust(s);
    tickMining(s);
    stepCrew(s);
    stepWorkerProduction(s);
    stepRobots(s);
    stepMachines(s);
    if (MAP.mission.steps.some((step) => step.counter === 'activeMachines')) {
      s.mission.counters.activeMachines = Object.values(s.machines).filter((machine) => machine.status === 'working').length;
    }
    evaluateGates(s);
    evaluateIncidents(s);
    evaluateRockfall(s);
    evaluateCheckpoints(s);
    evaluateMission(s);

    s.player.pose = s.player.mining ? 'mine'
      : !s.player.grounded ? (s.player.vy < 0 ? 'jump' : 'fall')
        : (bits & (INPUT.LEFT | INPUT.RIGHT)) ? 'run' : 'idle';
    s.lastEvents = pending;
    return s;
  }

  // ---------------------------------------------------------------- commands

  const COMMANDS = Object.freeze([
    'mine_start', 'mine_stop', 'assign_worker', 'recall_worker',
    'assign_robot', 'recall_robot', 'repair_robot',
    'machine', 'craft_part', 'lift', 'cart', 'unload', 'inspect',
  ]);

  /**
   * Apply one discrete player command. The server calls this during replay with the
   * same command list the client sent, so a forged quantity has nothing to attach to.
   */
  function applyCommand(s, command) {
    if (!s || s.status !== 'playing') return { ok: false, reason: 'ended' };
    s.stats.commands += 1;
    if (!command || typeof command !== 'object' || !COMMANDS.includes(command.type)) {
      s.stats.rejected += 1;
      return { ok: false, reason: 'invalid' };
    }
    let result;
    switch (command.type) {
      case 'mine_start': result = startMining(s); break;
      case 'mine_stop': cancelMining(s); result = { ok: true }; break;
      case 'assign_worker': result = assignWorker(s, String(command.workerId || ''), String(command.siteId || '')); break;
      case 'recall_worker': result = recallWorker(s, String(command.workerId || '')); break;
      case 'assign_robot': result = assignRobot(s, String(command.robotId || ''), String(command.siteId || '')); break;
      case 'recall_robot': result = recallRobot(s, String(command.robotId || '')); break;
      case 'repair_robot': result = repairRobot(s, String(command.robotId || '')); break;
      case 'machine': result = machineCommand(s, String(command.machineId || ''), String(command.action || '')); break;
      case 'craft_part': result = craftSparePart(s, typeof command.recipe === 'string' ? command.recipe : undefined); break;
      case 'lift': result = callLift(s); break;
      case 'cart': result = callCart(s); break;
      case 'unload': result = unloadBag(s); break;
      case 'inspect': result = inspectSecret(s); break;
      default: result = { ok: false, reason: 'invalid' };
    }
    if (!result || !result.ok) {
      s.stats.rejected += 1;
      return result && typeof result === 'object' ? result : { ok: false, reason: 'invalid' };
    }
    return result;
  }

  /**
   * Replay a command log from a starting snapshot. Returns the resulting state and
   * the applied/rejected outcomes, so the server can store exactly what happened.
   * Each command carries the tick at which the player issued it; ticks are clamped
   * and non-decreasing so a forged order cannot rewrite history.
   */
  function replay(snapshot, commands) {
    const s = hydrate(snapshot);
    const list = Array.isArray(commands) ? commands.slice(0, MAX_COMMANDS_PER_CHECKPOINT) : [];
    const applied = [];
    let cursor = s.tick;
    let hold = 0;   // the input still held from the previous command
    for (const command of list) {
      const at = clamp(int(command && command.tick, cursor), cursor, cursor + FPS * 60);
      const gap = Math.min(at - cursor, MAX_TICKS - s.tick);
      for (let i = 0; i < gap; i++) step(s, hold);
      cursor = at;
      if (command && command.type === 'mine_start') hold = INPUT.MINE;
      else if (command && command.type === 'mine_stop') hold = 0;
      const outcome = applyCommand(s, command);
      applied.push({ type: command && command.type, ok: outcome.ok, reason: outcome.reason || null });
      if (s.status !== 'playing') break;
    }
    return { ok: true, state: s, applied, snapshot: snapshotOf(s) };
  }

  return Object.freeze({
    VERSION, FPS, DT, MAX_TICKS, INPUT, MASK, REACH, BAG_CAPACITY, CARRY_CAPACITY, MINE_TICKS,
    BAG_CAPACITY_TOTAL: BAG_CAPACITY, COMMANDS, MAX_COMMANDS_PER_CHECKPOINT,
    DRILL_WEAR_LIMIT, MACHINE_WEAR_LIMIT,
    SPARE_PARTS_START, SPARE_PARTS_CAP, REPAIR_PARTS_COST, CRAFT_PART_COPPER, MECHANIC_REPAIR_TICKS,
    CREW_MINE_TICKS, CREW_HAUL_TICKS, CRAFT_RECIPES,
    ROBOT_BATTERY_MAX, ROBOT_LOW_BATTERY, ROBOT_WEAR_LIMIT, ROBOT_WORK_DRAIN, ROBOT_CHARGE_RATE, ROBOT_REPAIR_RADIUS, ROBOT_SPEED,
    ROBOT_LEVEL_MAX, ROBOT_LEVEL_TICKS, ROBOT_RADIUS_PER_LEVEL,
    freshState, spawnPlayer, hydrate, snapshotOf, step, applyCommand, replay, levelOf,
    onLift, callLift, onCart, callCart, syncCartRider, bagTotal, unloadBag, respawn, machineCommand, assignWorker, recallWorker,
    rockfallPending, rockfallInReach, faceSegmentsOf, faceTotalHp,
    craftSparePart, wearLimitOf, durabilityPct, powerStats,
    create: factory,
    assignRobot, recallRobot, repairRobot, robotWaypoint, robotLevel, robotRadius,
  });
});
