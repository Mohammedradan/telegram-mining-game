/* Crystal Mine («متاهة البلور») — world geometry, authored as data.
 *
 * A navigation-puzzle layer rather than a recolor: separated service decks, a branching
 * prism maze, two sealed passages, three discoverable chambers and robot-only-rich
 * scouting shelves. The crystal quota unlocks the prism route; the delivery objective
 * opens the echo vault. Coordinates are world pixels and all authority remains server-side.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrystalMineMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const WIDTH = 4200;
  const HEIGHT = 1320;
  const SURFACE = 360;
  const SERVICE = 700;
  const VAULT = 1040;

  // Crystal resists the cutter; the branching routes and robot scout sites are the layer mechanic.
  const TUNING = Object.freeze({
    mineTicks: Object.freeze({ crystal: 44 }),    // crystal resists the pick longer than iron (30)
    deliveryOre: 'crystal',                   // the sample line carts crystal, not iron
    drillWearLimit: 420,                       // a brittle crystal cutter needs frequent service
    machineWearLimit: 1260,
    mechanicRepairTicks: 280,                  // about 4.7s once the mechanic arrives
    sparePartsStart: 2,                        // two initial service parts
    craftPartCopper: 5,                        // copper is a lower-layer material
    incident: Object.freeze({
      id: 'jam-cutter-1',
      machineId: 'cutter-1',
      title: 'قاطع البلور تعطل',
      detail: 'تراكمت شظايا البلور داخل القاطع فتوقف. أصلح القاطع لاستعادة خط العينات.',
      ore: 'crystal',
      afterOre: 2,                            // two shards are enough to clog the cutter
    }),
  });

  const PLATFORMS = [
    // Open crystal gallery; upper bridges connect the navigation puzzle's landmarks.
    { x: 0, y: SURFACE, w: WIDTH, h: 90, kind: 'floor' },
    { x: 4120, y: 180, w: 80, h: 180, kind: 'wall' },
    { x: 1400, y: 220, w: 150, h: 140, kind: 'lift-shaft' },
    { x: 3220, y: 210, w: 90, h: 150, kind: 'drop-shaft' },
    { x: 220, y: 170, w: 520, h: 16, kind: 'ledge', route: 'upper' },
    { x: 740, y: 170, w: 680, h: 16, kind: 'ledge', route: 'upper' },
    { x: 1420, y: 170, w: 580, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2000, y: 170, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2620, y: 170, w: 720, h: 16, kind: 'ledge', route: 'upper' },
    { x: 3340, y: 170, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    // Crystal maze floor: three separated decks, with a guarded route and a narrow gap.
    { x: 0, y: SERVICE, w: 1400, h: 90, kind: 'floor' },
    { x: 1400, y: SERVICE, w: 1810, h: 90, kind: 'floor' },
    { x: 3290, y: SERVICE, w: 910, h: 90, kind: 'floor' },
    { x: 0, y: 890, w: 960, h: 16, kind: 'ledge', route: 'lower' },
    { x: 1040, y: 890, w: 960, h: 16, kind: 'ledge', route: 'lower' },
    { x: 2120, y: 890, w: 1120, h: 16, kind: 'ledge', route: 'lower' },
    { x: 3360, y: 890, w: 620, h: 16, kind: 'ledge', route: 'lower' },
    { x: 0, y: VAULT, w: WIDTH, h: 120, kind: 'floor' },
    // Pillars and walls make the maze legible and require route choice, not just recoloring.
    { x: 1320, y: 470, w: 80, h: 230, kind: 'wall' },
    { x: 1780, y: 880, w: 90, h: 160, kind: 'wall' },
  ];

  const LIFT = {
    id: 'lift-main',
    x: 1400,
    w: 130,
    h: 18,
    speed: 118,
    stops: [SURFACE, SERVICE, VAULT],
    start: SURFACE,
  };

  const RAIL = {
    id: 'gallery-rail',
    x: 160,
    w: 3900,
    y: SURFACE,
    stops: [180, 2020, 4000],
    start: 180,
    speed: 260,
  };

  const LADDERS = [
    { id: 'ladder-gallery-west', x: 420, y: 170, bottom: SURFACE },
    { id: 'ladder-gallery-mid', x: 1880, y: 170, bottom: SURFACE },
    { id: 'ladder-gallery-east', x: 3460, y: 170, bottom: SURFACE },
    { id: 'ladder-service-mid', x: 1700, y: SURFACE, bottom: SERVICE },
    { id: 'ladder-service-east', x: 3500, y: SURFACE, bottom: SERVICE },
    { id: 'ladder-vault-west', x: 300, y: SERVICE, bottom: VAULT },
    { id: 'ladder-vault-east', x: 3880, y: SERVICE, bottom: VAULT },
  ];

  const ROOMS = [
    { id: 'entry', name: 'مدخل متاهة البلور', x: 0, y: 0, w: 1400, h: HEIGHT },
    { id: 'gallery', name: 'جسر الانكسار', x: 1400, y: 0, w: 1200, h: HEIGHT },
    { id: 'maze', name: 'متاهة المنشور', x: 2600, y: 0, w: 950, h: HEIGHT },
    { id: 'east', name: 'ممر الصدى', x: 3550, y: 0, w: 650, h: HEIGHT },
    { id: 'service', name: 'ممرات الاستطلاع', x: 0, y: SERVICE, w: WIDTH, h: 340 },
    { id: 'vault', name: 'حجرة البلور المخفية', x: 0, y: VAULT, w: WIDTH, h: 280 },
    { id: 'hidden-west', name: 'الخزانة الصامتة', x: 650, y: 850, w: 500, h: 190 },
    { id: 'hidden-east', name: 'مكتبة الانعكاس', x: 3480, y: 850, w: 600, h: 190 },
  ];

  // Ore veins: crystal is the spine of the layer; iron is the secondary line and the
  // eastern spur pays crystal once the crystal gate opens.
  const DEPOSITS = [
    { id: 'shelf-scout-crystal', ore: 'crystal', x: 2140, y: SURFACE, hardness: 8, amount: 36, tool: 'drill', route: 'gallery', crewOnly: true },
    { id: 'vein-crystal-1', ore: 'crystal', x: 660, y: SURFACE, hardness: 7, amount: 12, tool: 'pickaxe', route: 'entry' },
    { id: 'vein-crystal-2', ore: 'crystal', x: 1840, y: SERVICE, hardness: 8, amount: 10, tool: 'drill', route: 'maze' },
    { id: 'vein-crystal-3', ore: 'crystal', x: 3700, y: SERVICE, hardness: 9, amount: 8, tool: 'drill', route: 'east', requires: 'gate-crystal' },
    { id: 'vein-iron-1', ore: 'iron', x: 1060, y: SERVICE, hardness: 5, amount: 10, tool: 'pickaxe', route: 'service' },
    { id: 'vein-gold-1', ore: 'gold', x: 2760, y: VAULT, hardness: 8, amount: 6, tool: 'drill', route: 'vault', requires: 'gate-deep' },
  ];

  // Machines on the service deck: prism cutter -> conveyor -> sample cart -> archive.
  // The cutter uses the shared drill kind until Phase 6 art direction provides a sprite.
  const MACHINES = [
    { id: 'cutter-1', kind: 'drill', label: 'قاطع البلور', x: 1420, y: SERVICE, w: 104, h: 96, energy: 9, rateTicks: 310, buffer: 4 },
    { id: 'conveyor-1', kind: 'conveyor', label: 'ناقل المنشور', x: 1540, y: SERVICE - 34, w: 520, h: 34, energy: 2, rateTicks: 84, capacity: 6 },
    { id: 'cart-1', kind: 'cart', label: 'عربة العينات', x: 2070, y: SERVICE - 46, w: 88, h: 46, capacity: 6 },
    { id: 'warehouse-1', kind: 'warehouse', label: 'أرشيف البلور', x: 2240, y: SERVICE, w: 150, h: 110, capacity: 160 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    { id: 'site-scout-a', x: 2140, y: SURFACE, task: 'mine', deposit: 'shelf-scout-crystal', label: 'استطلاع رف البلور' },
    { id: 'site-haul-a', x: 1990, y: SERVICE, task: 'haul', deposit: 'vein-crystal-2', label: 'نقل العيّنات' },
    { id: 'site-operator', x: 1466, y: SERVICE, task: 'operate', machine: 'cutter-1', label: 'تشغيل القاطع' },
    { id: 'site-repair-cutter', x: 1490, y: SERVICE, task: 'repair', machine: 'cutter-1', label: 'صيانة القاطع' },
  ];

  const ROBOT_DOCK = { id: 'robot-dock', x: 2125, y: SERVICE, w: 96, h: 78, label: 'رصيف الروبوتات' };

  const ROBOTS = [
    { id: 'robot-1', kind: 'drill-assist', label: 'كشّاف البلور', allowed: Object.freeze(['mine']), home: Object.freeze({ x: 2135, y: SERVICE }), radius: 1350 },
    { id: 'robot-2', kind: 'hauler', label: 'ناقل العينات', allowed: Object.freeze(['haul']), home: Object.freeze({ x: 2165, y: SERVICE }), radius: 1350 },
    { id: 'robot-3', kind: 'mechanic-bot', label: 'روبوت الصيانة', allowed: Object.freeze(['repair']), home: Object.freeze({ x: 2195, y: SERVICE }), radius: 1350 },
  ];

  // Sealed passages: the crystal quota opens the eastern spur; the delivery quota opens the vault.
  const GATES = [
    { id: 'gate-crystal', name: 'بوابة متاهة المنشور', x: 2520, y: 470, w: 80, h: 230, requires: { counter: 'crystal', min: 5 } },
    { id: 'gate-deep', name: 'باب حجرة الصدى', x: 3210, y: 470, w: 80, h: 230, requires: { objective: 'deliver-ore' } },
  ];

  const CHECKPOINTS = [
    { id: 'entry', name: 'نقطة الدخول', x: 120, y: SURFACE, room: 'entry', radius: 80 },
    { id: 'prism-bridge', name: 'جسر الانكسار', x: 1880, y: SURFACE, room: 'gallery', radius: 70 },
    { id: 'scout-station', name: 'محطة الاستطلاع', x: 1465, y: SERVICE, room: 'service', radius: 70 },
    { id: 'echo-vault', name: 'حجرة الصدى', x: 3500, y: VAULT, room: 'vault', radius: 70 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء العربة' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2365, y: SERVICE, label: 'لوحة المخزن' },
    { id: 'cutter-panel', kind: 'machine', x: 1460, y: SERVICE, label: 'لوحة قاطع البلور' },
  ];

  const SECRETS = [
    { id: 'cache-silent', name: 'الخزانة الصامتة', x: 890, y: 890, label: 'إشارة ضعيفة خلف الجدار الغربي', radius: 76 },
    { id: 'cache-reflection', name: 'مكتبة الانعكاس', x: 3740, y: 890, label: 'توقيع ضوئي خلف ممر الصدى', radius: 76 },
    { id: 'cache-core', name: 'قلب المنشور', x: 2760, y: VAULT, label: 'غرفة مخفية في قلب المتاهة', radius: 88 },
  ];

  const MISSION = {
    id: 'crystal-1',
    title: 'استطلاع متاهة البلور',
    steps: [
      { id: 'mine', label: 'اجمع 5 بلورات لفتح بوابة المنشور', counter: 'crystal', target: 5 },
      { id: 'scout', label: 'أرسل روبوت الكشّاف ليمسح رف البلور', counter: 'robotScouted', target: 1 },
      { id: 'crew', label: 'كلّف عاملًا بنقل العينات', counter: 'assigned', target: 1 },
      { id: 'machine', label: 'شغّل قاطع البلور والناقل', counter: 'machinesOn', target: 2 },
      { id: 'deliver', label: 'سلّم 8 عينات لفتح حجرة الصدى', counter: 'delivered', target: 8 },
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
      id: 'crystal-mine',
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
    id: 'crystal-mine',
    version: VERSION,
    name: 'منجم البلور',
    subtitle: 'متاهة المنشور',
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
