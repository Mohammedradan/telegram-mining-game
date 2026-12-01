/* Gold Mine («الطبقة الثالثة») — world geometry, authored as data.
 *
 * Same grammar as the Stone and Iron mines by charter (entry, gallery, workshops deck,
 * sealed vault, one gate on the gold quota and one on the delivery quota), but with its
 * own geometry, hungrier machinery tuning and a crusher-seize incident of its own —
 * not a recolored map. Coordinates are WORLD PIXELS with y growing downward; nothing
 * depends on a viewport.
 *
 * Division of authority mirrors the other worlds exactly: this module is pure data +
 * pure queries; the server owns every resource value. Like the iron mine there is NO
 * collapse beat here — the gold mine's incident is the crusher seize (see TUNING.incident).
 *
 * The layer-three flavor (WORLD-PROGRESSION: "higher value deposits, energy budgeting
 * and worker scheduling trade-offs"):
 *  - gold is the spine; iron is the secondary line, crystal waits behind the gold gate;
 *  - the crusher draws more energy and runs slower, so the conveyor starves unless the
 *    player staggers the line — energy budgeting is real, not decorative;
 *  - the crew shelf is smaller and the manifest carries a single spare part, so worker
 *    scheduling and part scarcity bite earlier than in the iron layer.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GoldMineMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const WIDTH = 3800;
  const HEIGHT = 1180;
  const SURFACE = 340;
  const SERVICE = 640;
  const VAULT = 940;

  // ---- The layer-three flavor: hungrier machines, thinner spares, costlier copper line. ----
  const TUNING = Object.freeze({
    mineTicks: Object.freeze({ gold: 38 }),    // gold resists the pick longer than iron (30)
    deliveryOre: 'gold',                       // the crusher line carts gold, not iron
    drillWearLimit: 360,                      // gold is hard: ~2x faster wear than the stone drill
    machineWearLimit: 1080,
    mechanicRepairTicks: 300,                 // 5s once the mechanic arrives
    sparePartsStart: 1,                       // the manifest arrives with one spare, not two
    craftPartCopper: 4,                       // the copper line is two layers below this one
    incident: Object.freeze({
      id: 'seize-crusher-1',
      machineId: 'crusher-1',
      title: 'الكسارة انحشرت',
      detail: 'ارتطمت الكسارة بعِرق ذهب صلب وتوقّف الرتل. أصلح الكسارة ليعود خط الإنتاج.',
      ore: 'gold',
      afterOre: 3,                            // gold is precious: three pieces in the bag is enough
    }),
  });

  const PLATFORMS = [
    // ---- gallery (surface): ONE continuous deck, end to end ----
    { x: 0, y: SURFACE, w: WIDTH, h: 90, kind: 'floor' },
    // East end wall: starts above standing height so it can never be used as a step.
    { x: 3720, y: 180, w: 80, h: 120, kind: 'wall' },
    { x: 3720, y: 300, w: 80, h: 40, kind: 'wall' },

    // ---- shafts: drawing markers only, never solids ----
    { x: 1300, y: 200, w: 130, h: 140, kind: 'lift-shaft' },
    { x: 2650, y: 200, w: 60, h: 140, kind: 'drop-shaft' },

    // ---- gallery ledges (optional exploration) ----
    { x: 280, y: 250, w: 150, h: 18, kind: 'ledge' },
    { x: 580, y: 236, w: 120, h: 18, kind: 'ledge' },
    { x: 1640, y: 244, w: 140, h: 18, kind: 'ledge' },
    { x: 2160, y: 230, w: 140, h: 18, kind: 'ledge' },
    { x: 2530, y: 246, w: 120, h: 18, kind: 'ledge' },
    { x: 3030, y: 238, w: 150, h: 18, kind: 'ledge' },

    // ---- upper timber walkway: one continuous route, 260 → 3260 ----
    { x: 260, y: 150, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    { x: 880, y: 150, w: 560, h: 16, kind: 'ledge', route: 'upper' },
    { x: 1440, y: 150, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2060, y: 150, w: 560, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2620, y: 150, w: 640, h: 16, kind: 'ledge', route: 'upper' },

    // ---- lower service deck: the 60px gap at 2650..2710 is a real hole down to the vault ----
    { x: 0, y: SERVICE, w: 2650, h: 90, kind: 'floor' },
    { x: 2710, y: SERVICE, w: 1090, h: 90, kind: 'floor' },

    // ---- vault level ----
    { x: 0, y: VAULT, w: WIDTH, h: 120, kind: 'floor' },
  ];

  const LIFT = {
    id: 'lift-main',
    x: 1300,
    w: 130,
    h: 18,
    speed: 118,
    stops: [SURFACE, SERVICE, VAULT],
    start: SURFACE,
  };

  const RAIL = {
    id: 'gallery-rail',
    x: 160,
    w: 3400,
    y: SURFACE,
    stops: [180, 1620, 3620],
    start: 180,
    speed: 260,
  };

  const LADDERS = [
    { id: 'ladder-gallery-w', x: 460, y: 150, bottom: SURFACE },
    { id: 'ladder-gallery-e', x: 1610, y: 150, bottom: SURFACE },
    { id: 'ladder-vault-w', x: 320, y: SERVICE, bottom: VAULT },
    { id: 'ladder-vault-e', x: 2510, y: SERVICE, bottom: VAULT },
    { id: 'ladder-surface-e', x: 3120, y: 150, bottom: SURFACE },
  ];

  const ROOMS = [
    { id: 'entry', name: 'مدخل الطبقة الذهبية', x: 0, y: 0, w: 1300, h: HEIGHT },
    { id: 'gallery', name: 'معرض الطبقة الذهبية', x: 1430, y: 0, w: 1050, h: HEIGHT },
    { id: 'east', name: 'ممر الكسارة', x: 2710, y: 0, w: 1090, h: HEIGHT },
    { id: 'workshop', name: 'ساحة الكسارات', x: 0, y: 340, w: 2650, h: 600 },
    { id: 'vault', name: 'القبو الذهبي', x: 0, y: 940, w: WIDTH, h: 240 },
    { id: 'cache', name: 'المخبأ الخلفي', x: 3080, y: 236, w: 240, h: 104 },
  ];

  // Ore veins: gold is the spine of the layer; iron is the secondary line and the
  // eastern spur pays crystal once the gold gate opens.
  const DEPOSITS = [
    // A worker-only shelf: high grade, modest reserve, feeding the machines rather than the bag.
    { id: 'shelf-crew-gold', ore: 'gold', x: 2120, y: SURFACE, hardness: 6, amount: 40, tool: 'pickaxe', route: 'gallery', crewOnly: true },
    { id: 'vein-gold-1', ore: 'gold', x: 700,  y: SURFACE, hardness: 6, amount: 10, tool: 'pickaxe', route: 'gallery' },
    { id: 'vein-gold-2', ore: 'gold', x: 1560, y: SURFACE, hardness: 6, amount: 10, tool: 'pickaxe', route: 'gallery' },
    { id: 'vein-iron-1', ore: 'iron', x: 1190, y: SERVICE, hardness: 5, amount: 12, tool: 'pickaxe', route: 'service' },
    { id: 'vein-gold-3', ore: 'gold', x: 2010, y: SERVICE, hardness: 7, amount: 8,  tool: 'drill',   route: 'service' },
    { id: 'vein-crystal-1',ore: 'crystal',x: 3520, y: SURFACE, hardness: 8, amount: 6,  tool: 'drill',   route: 'east',  requires: 'gate-gold' },
  ];

  // Machines on the service deck: crusher -> conveyor -> cart -> warehouse.
  // `crusher-1` is the crusher of the layer-three story; it rides the shared drill kind
  // until Phase 6 art direction gives it its own sprite. Energy draw is higher and the
  // rate slower than the iron press: the line must be staggered, not just switched on.
  const MACHINES = [
    { id: 'crusher-1', kind: 'drill', label: 'الكسارة الذهبية', x: 1290, y: SERVICE, w: 104, h: 96, energy: 8, rateTicks: 300, buffer: 5 },
    { id: 'conveyor-1', kind: 'conveyor', label: 'السير الذهبي', x: 1410, y: SERVICE - 34, w: 620, h: 34, energy: 2, rateTicks: 72, capacity: 8 },
    { id: 'cart-1', kind: 'cart', label: 'عربة الخامات', x: 2040, y: SERVICE - 46, w: 88, h: 46, capacity: 8 },
    { id: 'warehouse-1', kind: 'warehouse', label: 'مخزن الذهب', x: 2290, y: SERVICE, w: 150, h: 110, capacity: 200 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    { id: 'site-mine-a', x: 2120, y: SURFACE, task: 'mine', deposit: 'shelf-crew-gold', label: 'رفّ الذهب الشرقي' },
    { id: 'site-haul-a', x: 1980, y: SERVICE, task: 'haul', deposit: 'vein-iron-1', label: 'نقل الخام إلى العربة' },
    { id: 'site-operator', x: 1336, y: SERVICE, task: 'operate', machine: 'crusher-1', label: 'تشغيل الكسارة' },
    { id: 'site-repair-crusher', x: 1362, y: SERVICE, task: 'repair', machine: 'crusher-1', label: 'ورشة صيانة الكسارة' },
  ];

  const ROBOT_DOCK = { id: 'robot-dock', x: 2098, y: SERVICE, w: 96, h: 78, label: 'رصيف الروبوتات' };

  const ROBOTS = [
    { id: 'robot-1', kind: 'drill-assist', label: 'روبوت الحفر', allowed: Object.freeze(['mine']), home: Object.freeze({ x: 2108, y: SERVICE }), radius: 950 },
    { id: 'robot-2', kind: 'hauler', label: 'روبوت النقل', allowed: Object.freeze(['haul']), home: Object.freeze({ x: 2138, y: SERVICE }), radius: 950 },
    { id: 'robot-3', kind: 'mechanic-bot', label: 'روبوت الصيانة', allowed: Object.freeze(['repair']), home: Object.freeze({ x: 2168, y: SERVICE }), radius: 950 },
  ];

  // Sealed passages: the gold quota opens the eastern spur; the delivery quota opens the vault.
  const GATES = [
    { id: 'gate-gold', name: 'بوابة ممر الكسارة', x: 3580, y: 180, w: 24, h: 160, requires: { counter: 'gold', min: 6 } },
    { id: 'gate-deep', name: 'بوابة القبو الذهبي', x: 2580, y: SERVICE - 300, w: 24, h: 300, requires: { objective: 'deliver-ore' } },
  ];

  const CHECKPOINTS = [
    { id: 'entry', name: 'نقطة البداية', x: 120, y: SURFACE, room: 'entry', radius: 80 },
    // Base of the lift on the service deck — the first safe stop past the surface.
    { id: 'crusher-base', name: 'ساحة الكسارة', x: 1365, y: SERVICE, room: 'workshop', radius: 70 },
    // West end of the vault, at the foot of ladder-vault-w. Reachable once gate-deep opens.
    { id: 'vault-w', name: 'القبو الغربي', x: 320, y: VAULT, room: 'vault', radius: 70 },
    // Eastern spur, past the gate: the reward stretch with the crystal vein.
    { id: 'east-depot', name: 'مستودع المخزن', x: 2930, y: SURFACE, room: 'east', radius: 70 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء العربة' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2365, y: SERVICE, label: 'لوحة المخزن' },
    { id: 'crusher-panel', kind: 'machine', x: 1338, y: SERVICE, label: 'لوحة الكسارة' },
  ];

  const SECRETS = [
    { id: 'cache-crusher', name: 'المخبأ الخلفي', x: 3120, y: 236, label: 'شقّ خلف دعامات الكسارة', radius: 90 },
    { id: 'cache-west', name: 'صندوق الصاروخات', x: 500, y: 150, label: 'نسيه عمّال الطبقة الثانية', radius: 80 },
    { id: 'map-vault', name: 'خريطة القبو', x: 660, y: VAULT, label: 'لوحة الطبقة الذهبية', radius: 90 },
  ];

  const MISSION = {
    id: 'gold-1',
    title: 'حمولة ذهبية',
    steps: [
      { id: 'mine', label: 'استخرج 6 ذهب من العروق', counter: 'gold', target: 6 },
      { id: 'assign', label: 'كلّف عاملًا بالكسارة أو بالنقل', counter: 'assigned', target: 1 },
      { id: 'machine', label: 'شغّل الكسارة والسير الناقل', counter: 'machinesOn', target: 2 },
      { id: 'deliver', label: 'سلّم 6 خامات ذهب إلى المخزن', counter: 'delivered', target: 6 },
    ],
  };

  const SPAWN = { x: CHECKPOINTS[0].x, y: SURFACE };

  const all = (list, id) => list.find((item) => item.id === id) || null;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  /** Solid boxes that block walking, plus one-way ledges the mover lands on. */
  function collisionFor(map, openGates) {
    const open = new Set(openGates || []);
    const solids = PLATFORMS.filter((box) => box.kind === 'floor' || box.kind === 'pit' || box.kind === 'wall')
      .map(({ x, y, w, h, kind, route }) => ({ x, y, w, h, kind, ...(route ? { route } : {}) }));
    const ledges = PLATFORMS.filter((box) => box.kind === 'ledge')
      .map(({ x, y, w, h, route }) => ({ x, y, w, h, ...(route ? { route } : {}) }));
    for (const gate of GATES) {
      if (!open.has(gate.id)) solids.push({ x: gate.x, y: gate.y, w: gate.w, h: gate.h, gate: gate.id });
    }
    return { solids, ledges };
  }

  /** The level object the shared motion kernel expects (platforms + ladders + bounds). */
  function levelFor(map, openGates) {
    const { solids, ledges } = collisionFor(map, openGates);
    return {
      id: 'gold-mine',
      width: WIDTH,
      height: HEIGHT,
      walkableRoutes: true,
      platforms: solids.concat(ledges),
      ladders: LADDERS.map(({ x, y, bottom }) => ({ x, y, bottom })),
    };
  }

  /** Nearest deposit the player may mine from where they stand, or null. */
  function depositInReach(map, player, reach = 46) {
    let best = null;
    for (const vein of DEPOSITS) {
      const cx = player.x + player.w / 2;
      const feet = player.y + player.h;
      const dx = Math.abs(cx - vein.x);
      const dy = Math.abs(feet - vein.y);
      const distance = Math.hypot(dx, dy);
      if (distance <= reach && (!best || distance < best.distance)) best = { vein, distance };
    }
    return best ? best.vein : null;
  }

  /** Nearest interactable (machine panel, lift call, warehouse) within reach. */
  function interactableInReach(map, player, reach = 64) {
    const cx = player.x + player.w / 2;
    const feet = player.y + player.h;
    let best = null;
    for (const item of INTERACTABLES) {
      const distance = Math.hypot(cx - item.x, feet - item.y);
      if (distance <= reach && (!best || distance < best.distance)) best = { ...item, distance };
    }
    return best;
  }

  function secretInReach(map, player, found = []) {
    const cx = player.x + player.w / 2;
    const feet = player.y + player.h;
    for (const secret of SECRETS) {
      if (found.includes(secret.id)) continue;
      if (Math.hypot(cx - secret.x, feet - secret.y) <= secret.radius) return secret;
    }
    return null;
  }

  function roomAt(map, x, y) {
    return ROOMS.find((room) => x >= room.x && x < room.x + room.w && y >= room.y && y < room.y + room.h) || ROOMS[0];
  }

  function gateById(map, id) { return all(GATES, id); }
  function depositById(map, id) { return all(DEPOSITS, id); }
  function machineById(map, id) { return all(MACHINES, id); }
  function siteById(map, id) { return all(CREW_SITES, id); }

  const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const inner of Object.values(value)) deepFreeze(inner);
    }
    return value;
  };

  const MAP = deepFreeze({
    id: 'gold-mine',
    version: VERSION,
    name: 'منجم الذهب',
    subtitle: 'الطبقة الثالثة',
    width: WIDTH,
    height: HEIGHT,
    levels: Object.freeze({ surface: SURFACE, service: SERVICE, vault: VAULT }),
    spawn: Object.freeze(SPAWN),
    platforms: Object.freeze(PLATFORMS.map(Object.freeze)),
    ladders: Object.freeze(LADDERS.map(Object.freeze)),
    lift: Object.freeze(LIFT),
    rail: Object.freeze(RAIL),
    rooms: Object.freeze(ROOMS.map(Object.freeze)),
    deposits: Object.freeze(DEPOSITS.map(Object.freeze)),
    machines: Object.freeze(MACHINES.map(Object.freeze)),
    crewSites: Object.freeze(CREW_SITES.map(Object.freeze)),
    robots: Object.freeze(ROBOTS),
    robotDock: Object.freeze(ROBOT_DOCK),
    gates: Object.freeze(GATES.map(Object.freeze)),
    checkpoints: Object.freeze(CHECKPOINTS.map(Object.freeze)),
    interactables: Object.freeze(INTERACTABLES.map(Object.freeze)),
    secrets: Object.freeze(SECRETS.map(Object.freeze)),
    mission: Object.freeze(MISSION),
    tuning: TUNING,
  });

  return Object.freeze({
    VERSION, WIDTH, HEIGHT, SURFACE, SERVICE, VAULT,
    MAP, collisionFor, levelFor, depositInReach, interactableInReach, secretInReach,
    roomAt, gateById, depositById, machineById, siteById, clamp,
  });
});
