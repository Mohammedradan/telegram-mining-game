/* Iron Mine («الطبقة الثانية») — world geometry, authored as data.
 *
 * Same grammar as the Stone Mine by charter (entry, gallery, workshops deck, sealed vault,
 * one gate on the iron quota and one on the delivery quota), but with its own geometry,
 * heavier machinery tuning and a crusher-seize incident of its own — not a recolored map.
 * Coordinates are WORLD PIXELS with y growing downward; nothing depends on a viewport.
 *
 * Division of authority mirrors the stone world exactly: this module is pure data + pure
 * queries; the server owns every resource value. Unlike the stone mine there is NO collapse
 * beat here — the iron mine's incident is the crusher seize (see TUNING.incident).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.IronMineMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const WIDTH = 3600;
  const HEIGHT = 1180;
  const SURFACE = 340;
  const SERVICE = 640;
  const VAULT = 940;

  // ---- The layer-two flavor: heavier machines, thinner spares, costlier copper line. ----
  const TUNING = Object.freeze({
    mineTicks: Object.freeze({ iron: 30 }),   // iron resists the pick a little longer
    deliveryOre: 'iron',                       // the crusher line carts iron, not copper
    drillWearLimit: 480,                      // ~2.25x faster wear than the stone drill
    machineWearLimit: 1440,
    mechanicRepairTicks: 240,                 // 4s once the mechanic arrives
    sparePartsStart: 2,                       // the manifest arrives with two spares, not three
    craftPartCopper: 3,                       // the copper line is the wrong altitude of ore
    incident: Object.freeze({
      id: 'seize-press-1',
      machineId: 'press-1',
      title: 'المكبس انحشر',
      detail: 'ارتطم المكبس بخامة صلبة وتوقف الرتل. أصلح المكبس ليعود خط الإنتاج.',
      ore: 'iron',
      afterOre: 4,                            // only once the miner has put iron in the bag
    }),
  });

  const PLATFORMS = [
    // ---- gallery (surface): ONE continuous deck, end to end ----
    { x: 0, y: SURFACE, w: WIDTH, h: 90, kind: 'floor' },
    // East end wall: starts above standing height so it can never be used as a step.
    { x: 3520, y: 180, w: 80, h: 120, kind: 'wall' },
    { x: 3520, y: 300, w: 80, h: 40, kind: 'wall' },

    // ---- shafts: drawing markers only, never solids ----
    { x: 1240, y: 200, w: 130, h: 140, kind: 'lift-shaft' },
    { x: 2610, y: 200, w: 60, h: 140, kind: 'drop-shaft' },

    // ---- gallery ledges (optional exploration) ----
    { x: 260, y: 250, w: 150, h: 18, kind: 'ledge' },
    { x: 540, y: 236, w: 120, h: 18, kind: 'ledge' },
    { x: 1560, y: 244, w: 140, h: 18, kind: 'ledge' },
    { x: 2080, y: 230, w: 140, h: 18, kind: 'ledge' },
    { x: 2470, y: 246, w: 120, h: 18, kind: 'ledge' },
    { x: 2950, y: 238, w: 150, h: 18, kind: 'ledge' },

    // ---- upper timber walkway: one continuous route, 240 → 3100 ----
    { x: 240, y: 150, w: 640, h: 16, kind: 'ledge', route: 'upper' },
    { x: 1380, y: 150, w: 560, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2620, y: 150, w: 480, h: 16, kind: 'ledge', route: 'upper' },
    { x: 820, y: 150, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    { x: 1880, y: 150, w: 740, h: 16, kind: 'ledge', route: 'upper' },

    // ---- lower service deck: the 60px gap at 2590..2650 is a real hole down to the vault ----
    { x: 0, y: SERVICE, w: 2590, h: 90, kind: 'floor' },
    { x: 2650, y: SERVICE, w: 950, h: 90, kind: 'floor' },

    // ---- vault level ----
    { x: 0, y: VAULT, w: WIDTH, h: 120, kind: 'floor' },
  ];

  const LIFT = {
    id: 'lift-main',
    x: 1240,
    w: 130,
    h: 18,
    speed: 118,
    stops: [SURFACE, SERVICE, VAULT],
    start: SURFACE,
  };

  const RAIL = {
    id: 'gallery-rail',
    x: 150,
    w: 3250,
    y: SURFACE,
    stops: [170, 1560, 3470],
    start: 170,
    speed: 260,
  };

  const LADDERS = [
    { id: 'ladder-gallery-w', x: 430, y: 150, bottom: SURFACE },
    { id: 'ladder-gallery-e', x: 1550, y: 150, bottom: SURFACE },
    { id: 'ladder-vault-w', x: 300, y: SERVICE, bottom: VAULT },
    { id: 'ladder-vault-e', x: 2450, y: SERVICE, bottom: VAULT },
    { id: 'ladder-surface-e', x: 3050, y: 150, bottom: SURFACE },
  ];

  const ROOMS = [
    { id: 'entry', name: 'مدخل الطبقة الحديدية', x: 0, y: 0, w: 1240, h: HEIGHT },
    { id: 'gallery', name: 'معرض الطبقة الحديدية', x: 1370, y: 0, w: 1000, h: HEIGHT },
    { id: 'east', name: 'ممر المكبس', x: 2650, y: 0, w: 950, h: HEIGHT },
    { id: 'workshop', name: 'ساحة الآلات الثقيلة', x: 0, y: 340, w: 2590, h: 600 },
    { id: 'vault', name: 'القبو الحديدي', x: 0, y: 940, w: WIDTH, h: 240 },
    { id: 'cache', name: 'المخبأ الخلفي', x: 3000, y: 236, w: 240, h: 104 },
  ];

  // Ore veins: iron is the spine of the layer; the eastern spur pays gold once the gate opens.
  const DEPOSITS = [
    // A worker-only shelf: low grade, large reserve, feeding the machines rather than the bag.
    { id: 'shelf-crew-iron', ore: 'iron', x: 2060, y: SURFACE, hardness: 4, amount: 70, tool: 'pickaxe', route: 'gallery', crewOnly: true },
    { id: 'vein-iron-1', ore: 'iron', x: 660,  y: SURFACE, hardness: 4, amount: 14, tool: 'pickaxe', route: 'gallery' },
    { id: 'vein-iron-2', ore: 'iron', x: 1500, y: SURFACE, hardness: 4, amount: 12, tool: 'pickaxe', route: 'gallery' },
    { id: 'vein-iron-3', ore: 'iron', x: 1130, y: SERVICE, hardness: 5, amount: 14, tool: 'pickaxe', route: 'service' },
    { id: 'vein-gold-1', ore: 'gold', x: 3340, y: SURFACE, hardness: 7, amount: 8,  tool: 'drill',   route: 'east',  requires: 'gate-iron' },
    { id: 'vein-crystal-1',ore: 'crystal',x: 1900, y: SERVICE, hardness: 8, amount: 6,  tool: 'drill',   route: 'service', requires: 'gate-deep' },
  ];

  // Machines on the service deck: press -> conveyor -> cart -> warehouse.
  // `press-1` is the crusher of the layer-two story; it rides the shared drill kind until
  // Phase 6 art direction gives it its own sprite.
  const MACHINES = [
    { id: 'press-1', kind: 'drill', label: 'المكبس الساحق', x: 1230, y: SERVICE, w: 104, h: 96, energy: 6, rateTicks: 240, buffer: 6 },
    { id: 'conveyor-1', kind: 'conveyor', label: 'السير الحديدي', x: 1350, y: SERVICE - 34, w: 620, h: 34, energy: 1, rateTicks: 60, capacity: 8 },
    { id: 'cart-1', kind: 'cart', label: 'عربة الخامات', x: 1980, y: SERVICE - 46, w: 88, h: 46, capacity: 8 },
    { id: 'warehouse-1', kind: 'warehouse', label: 'مخزن الحديد', x: 2230, y: SERVICE, w: 150, h: 110, capacity: 280 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    { id: 'site-mine-a', x: 2060, y: SURFACE, task: 'mine', deposit: 'shelf-crew-iron', label: 'رفّ الحديد الشرقي' },
    { id: 'site-haul-a', x: 1920, y: SERVICE, task: 'haul', deposit: 'vein-iron-3', label: 'نقل الحديد إلى العربة' },
    { id: 'site-operator', x: 1276, y: SERVICE, task: 'operate', machine: 'press-1', label: 'تشغيل المكبس' },
    { id: 'site-repair-press', x: 1302, y: SERVICE, task: 'repair', machine: 'press-1', label: 'ورشة صيانة المكبس' },
  ];

  const ROBOT_DOCK = { id: 'robot-dock', x: 2038, y: SERVICE, w: 96, h: 78, label: 'رصيف الروبوتات' };

  const ROBOTS = [
    { id: 'robot-1', kind: 'drill-assist', label: 'روبوت الحفر', allowed: Object.freeze(['mine']), home: Object.freeze({ x: 2048, y: SERVICE }), radius: 950 },
    { id: 'robot-2', kind: 'hauler', label: 'روبوت النقل', allowed: Object.freeze(['haul']), home: Object.freeze({ x: 2078, y: SERVICE }), radius: 950 },
    { id: 'robot-3', kind: 'mechanic-bot', label: 'روبوت الصيانة', allowed: Object.freeze(['repair']), home: Object.freeze({ x: 2108, y: SERVICE }), radius: 950 },
  ];

  // Sealed passages: the iron quota opens the eastern spur; the delivery quota opens the vault.
  const GATES = [
    { id: 'gate-iron', name: 'بوابة ممر المكبس', x: 3400, y: 180, w: 24, h: 160, requires: { counter: 'iron', min: 8 } },
    { id: 'gate-deep', name: 'بوابة القبو الحديدي', x: 2520, y: SERVICE - 300, w: 24, h: 300, requires: { objective: 'deliver-ore' } },
  ];

  const CHECKPOINTS = [
    { id: 'entry', name: 'نقطة البداية', x: 120, y: SURFACE, room: 'entry', radius: 80 },
    // Base of the lift on the service deck — the first safe stop past the surface.
    { id: 'press-base', name: 'ساحة المكبس', x: 1305, y: SERVICE, room: 'workshop', radius: 70 },
    // West end of the vault, at the foot of ladder-vault-w. Reachable once gate-deep opens.
    { id: 'vault-w', name: 'القبو الغربي', x: 300, y: VAULT, room: 'vault', radius: 70 },
    // Eastern spur, past the gate: the reward stretch with the gold vein.
    { id: 'east-depot', name: 'مستودع المخزن', x: 2870, y: SURFACE, room: 'east', radius: 70 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء العربة' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2305, y: SERVICE, label: 'لوحة المخزن' },
    { id: 'press-panel', kind: 'machine', x: 1278, y: SERVICE, label: 'لوحة المكبس' },
  ];

  const SECRETS = [
    { id: 'cache-press', name: 'المخبأ الخلفي', x: 3050, y: 236, label: 'شقّ خلف دعامات المكبس', radius: 90 },
    { id: 'cache-west', name: 'صندوق الصاروخات', x: 480, y: 150, label: 'نسيه عمّال الطبقة الأولى', radius: 80 },
    { id: 'map-vault', name: 'خريطة القبو', x: 640, y: VAULT, label: 'لوحة الطبقة الحديدية', radius: 90 },
  ];

  const MISSION = {
    id: 'iron-1',
    title: 'ثاني حمولة',
    steps: [
      { id: 'mine', label: 'استخرج 8 حديد من العروق', counter: 'iron', target: 8 },
      { id: 'assign', label: 'كلّف عاملًا بالمكبس أو بالنقل', counter: 'assigned', target: 1 },
      { id: 'machine', label: 'شغّل المكبس والسير الناقل', counter: 'machinesOn', target: 2 },
      { id: 'deliver', label: 'سلّم 8 خامات حديد إلى المخزن', counter: 'delivered', target: 8 },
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
      id: 'iron-mine',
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
    id: 'iron-mine',
    version: VERSION,
    name: 'منجم الحديد',
    subtitle: 'الطبقة الثانية',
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
