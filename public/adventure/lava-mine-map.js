/* Lava Mine («البركان المنسي») — world geometry, authored as data.
 *
 * A navigation-puzzle layer rather than a recolor: separated service decks, a branching
 * prism maze, two sealed passages, three discoverable chambers and robot-only-rich
 * scouting shelves. The lava quota unlocks the prism route; the delivery objective
 * opens the echo vault. Coordinates are world pixels and all authority remains server-side.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LavaMineMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const WIDTH = 3900;
  const HEIGHT = 1280;
  const SURFACE = 380;
  const SERVICE = 740;
  const VAULT = 1100;

  // Lava resists the cutter; the branching routes and robot scout sites are the layer mechanic.
  const TUNING = Object.freeze({
    mineTicks: Object.freeze({ lava: 32 }),    // lava resists the pick longer than iron (30)
    deliveryOre: 'lava',                   // the sample line carts lava, not iron
    drillWearLimit: 540,                       // a brittle lava cutter needs frequent service
    machineWearLimit: 1500,
    mechanicRepairTicks: 240,                  // about 4.7s once the mechanic arrives
    sparePartsStart: 2,                        // two initial service parts
    craftPartCopper: 4,                        // copper is a lower-layer material
    incident: Object.freeze({
      id: 'jam-drill-1',
      machineId: 'drill-1',
      title: 'حفارة الحمم تعطلت',
      detail: 'ارتفع ضغط البخار داخل الحفارة فتوقفت. أوقفها، ثم أصلحها قبل متابعة الاستخراج.',
      ore: 'lava',
      afterOre: 6,                            // two shards are enough to clog the cutter
    }),
  });

  const PLATFORMS = [
    // Surface crust broken by magma fissures; narrow bridges are the safe route.
    { x: 0, y: SURFACE, w: 1080, h: 90, kind: 'floor' },
    { x: 1210, y: SURFACE, w: 1220, h: 90, kind: 'floor' },
    { x: 2550, y: SURFACE, w: 1350, h: 90, kind: 'floor' },
    { x: 3780, y: 210, w: 120, h: 170, kind: 'wall' },
    { x: 1460, y: 240, w: 140, h: 140, kind: 'lift-shaft' },
    { x: 2790, y: 220, w: 80, h: 160, kind: 'vent-shaft' },
    { x: 240, y: 180, w: 500, h: 16, kind: 'ledge', route: 'upper' },
    { x: 740, y: 180, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    { x: 1360, y: 180, w: 640, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2000, y: 180, w: 640, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2640, y: 180, w: 650, h: 16, kind: 'ledge', route: 'upper' },
    { x: 3290, y: 180, w: 430, h: 16, kind: 'ledge', route: 'upper' },
    // Service decks are interrupted by a pressure trench and a sealed emergency gate.
    { x: 0, y: SERVICE, w: 1320, h: 90, kind: 'floor' },
    { x: 1400, y: SERVICE, w: 1160, h: 90, kind: 'floor' },
    { x: 2640, y: SERVICE, w: 1260, h: 90, kind: 'floor' },
    { x: 0, y: 960, w: 950, h: 16, kind: 'ledge', route: 'lower' },
    { x: 1060, y: 960, w: 980, h: 16, kind: 'ledge', route: 'lower' },
    { x: 2160, y: 960, w: 1120, h: 16, kind: 'ledge', route: 'lower' },
    { x: 3370, y: 960, w: 500, h: 16, kind: 'ledge', route: 'lower' },
    { x: 0, y: VAULT, w: WIDTH, h: 120, kind: 'floor' },
    // Heatproof partitions channel the steam plume toward the exposed gallery.
    { x: 1320, y: 500, w: 80, h: 240, kind: 'wall' },
  ];


  const ROCKFALL = Object.freeze({
    id: 'steam-break-1',
    title: 'اندفاع بخار',
    hazardType: 'steam',
    triggerGate: 'gate-lava',
    emergencyMachineId: 'drill-1',
    rubble: { x: 2930, y: SURFACE, w: 82, h: 96, hp: 5, ticksPerHit: 22 },
    dust: { x: 2480, grace: 420, decay: 5 },
    worker: { id: 'stranded-cooling-tech', name: 'سالم', x: 3100, y: SURFACE },
  });

  const LIFT = {
    id: 'lift-main',
    x: 1460,
    w: 130,
    h: 18,
    speed: 118,
    stops: [SURFACE, SERVICE, VAULT],
    start: SURFACE,
  };

  const RAIL = {
    id: 'gallery-rail',
    x: 160,
    w: 3600,
    y: SURFACE,
    stops: [180, 1900, 3750],
    start: 180,
    speed: 260,
  };

  const LADDERS = [
    { id: 'ladder-crust-west', x: 460, y: 180, bottom: SURFACE },
    { id: 'ladder-crust-mid', x: 1930, y: 180, bottom: SURFACE },
    { id: 'ladder-crust-east', x: 3420, y: 180, bottom: SURFACE },
    { id: 'ladder-service-mid', x: 1710, y: SURFACE, bottom: SERVICE },
    { id: 'ladder-service-east', x: 3400, y: SURFACE, bottom: SERVICE },
    { id: 'ladder-vault-west', x: 320, y: SERVICE, bottom: VAULT },
    { id: 'ladder-vault-east', x: 3590, y: SERVICE, bottom: VAULT },
  ];

  const ROOMS = [
    { id: 'entry', name: 'مدخل الكهف البركاني', x: 0, y: 0, w: 1400, h: HEIGHT },
    { id: 'fissure', name: 'صدع الحمم', x: 1400, y: 0, w: 1160, h: HEIGHT },
    { id: 'vent', name: 'ممر البخار', x: 2560, y: 0, w: 640, h: HEIGHT },
    { id: 'forge', name: 'مسبك الحمم', x: 3200, y: 0, w: 700, h: HEIGHT },
    { id: 'service', name: 'محطة ضغط الطوارئ', x: 0, y: SERVICE, w: WIDTH, h: 360 },
    { id: 'vault', name: 'حجرة التبريد', x: 0, y: VAULT, w: WIDTH, h: 180 },
    { id: 'shelter', name: 'ملجأ العمال', x: 760, y: 900, w: 420, h: 200 },
  ];

  // Ore veins: lava is the spine of the layer; iron is the secondary line and the
  // eastern spur pays lava once the lava gate opens.
  const DEPOSITS = [
    { id: 'shelf-crew-lava', ore: 'lava', x: 1990, y: SURFACE, hardness: 8, amount: 48, tool: 'drill', route: 'fissure', crewOnly: true },
    { id: 'vein-lava-1', ore: 'lava', x: 640, y: SURFACE, hardness: 7, amount: 10, tool: 'pickaxe', route: 'entry' },
    { id: 'vein-lava-2', ore: 'lava', x: 1880, y: SERVICE, hardness: 8, amount: 12, tool: 'drill', route: 'service' },
    { id: 'vein-lava-3', ore: 'lava', x: 3420, y: SERVICE, hardness: 9, amount: 8, tool: 'drill', route: 'forge', requires: 'gate-lava' },
    { id: 'vein-crystal-1', ore: 'crystal', x: 920, y: SERVICE, hardness: 8, amount: 6, tool: 'pickaxe', route: 'service' },
    { id: 'vein-gold-1', ore: 'gold', x: 2520, y: VAULT, hardness: 9, amount: 5, tool: 'drill', route: 'cooling', requires: 'gate-deep' },
  ];

  // Machines on the service deck: prism cutter -> conveyor -> sample cart -> archive.
  // The cutter uses the shared drill kind until Phase 6 art direction provides a sprite.
  const MACHINES = [
    { id: 'drill-1', kind: 'drill', label: 'حفارة الحمم', x: 1340, y: SERVICE, w: 104, h: 96, energy: 8, rateTicks: 280, buffer: 5 },
    { id: 'conveyor-1', kind: 'conveyor', label: 'السير المقاوم للحرارة', x: 1460, y: SERVICE - 34, w: 510, h: 34, energy: 2, rateTicks: 72, capacity: 6 },
    { id: 'cart-1', kind: 'cart', label: 'عربة الخام الساخن', x: 1980, y: SERVICE - 46, w: 88, h: 46, capacity: 6 },
    { id: 'warehouse-1', kind: 'warehouse', label: 'مخزن التبريد', x: 2200, y: SERVICE, w: 150, h: 110, capacity: 180 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    { id: 'site-mine-a', x: 1990, y: SURFACE, task: 'mine', deposit: 'shelf-crew-lava', label: 'تعدين الرف الآمن' },
    { id: 'site-haul-a', x: 1950, y: SERVICE, task: 'haul', deposit: 'vein-lava-2', label: 'نقل الخام الساخن' },
    { id: 'site-operator', x: 1386, y: SERVICE, task: 'operate', machine: 'drill-1', label: 'تشغيل الحفارة' },
    { id: 'site-repair-drill', x: 1410, y: SERVICE, task: 'repair', machine: 'drill-1', label: 'إصلاح الحفارة' },
  ];

  const ROBOT_DOCK = { id: 'robot-dock', x: 2050, y: SERVICE, w: 96, h: 78, label: 'رصيف الروبوتات' };

  const ROBOTS = [
    { id: 'robot-1', kind: 'drill-assist', label: 'روبوت قياس الحرارة', allowed: Object.freeze(['mine']), home: Object.freeze({ x: 2050, y: SERVICE }), radius: 1200 },
    { id: 'robot-2', kind: 'hauler', label: 'روبوت نقل مقاوم للحرارة', allowed: Object.freeze(['haul']), home: Object.freeze({ x: 2080, y: SERVICE }), radius: 1200 },
    { id: 'robot-3', kind: 'mechanic-bot', label: 'روبوت الصيانة', allowed: Object.freeze(['repair']), home: Object.freeze({ x: 2110, y: SERVICE }), radius: 1200 },
  ];

  // Sealed passages: the lava quota opens the eastern spur; the delivery quota opens the vault.
  const GATES = [
    { id: 'gate-lava', name: 'بوابة مسبك الحمم', x: 2560, y: 500, w: 80, h: 240, requires: { counter: 'lava', min: 4 } },
    { id: 'gate-deep', name: 'باب حجرة التبريد', x: 3140, y: 500, w: 80, h: 240, requires: { objective: 'deliver-ore' } },
  ];

  const CHECKPOINTS = [
    { id: 'entry', name: 'مدخل آمن', x: 120, y: SURFACE, room: 'entry', radius: 76 },
    { id: 'fissure-bridge', name: 'جسر الصدع', x: 1930, y: SURFACE, room: 'fissure', radius: 70 },
    { id: 'pressure-room', name: 'غرفة الضغط', x: 1450, y: SERVICE, room: 'service', radius: 70 },
    { id: 'cooling-vault', name: 'حجرة التبريد', x: 3520, y: VAULT, room: 'vault', radius: 70 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء العربة' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2365, y: SERVICE, label: 'لوحة المخزن' },
    { id: 'drill-panel', kind: 'machine', x: 1460, y: SERVICE, label: 'لوحة قاطع الحمم' },
  ];

  const SECRETS = [
    { id: 'cache-shelter', name: 'ملجأ العمال', x: 930, y: 960, label: 'إشارة استغاثة خلف الصدع الغربي', radius: 80 },
    { id: 'cache-cooling', name: 'مخزن التبريد', x: 3520, y: 960, label: 'لوحة التبريد الاحتياطية', radius: 78 },
  ];

  const MISSION = {
    id: 'lava-1',
    title: 'إيقاف ثوران الممر',
    steps: [
      { id: 'mine', label: 'استخرج 4 خامات حمم لفتح المسبك', counter: 'lava', target: 4 },
      { id: 'shutdown', label: 'أوقف الحفارة لإغلاق صمام الطوارئ', counter: 'emergencyShutdown', target: 1 },
      { id: 'repair', label: 'أصلح الحفارة بعد عطل الضغط', counter: 'machineRepaired', target: 1 },
      { id: 'rescue', label: 'أزل غطاء البخار وأنقذ العامل', counter: 'rescued', target: 1 },
      { id: 'deliver', label: 'سلّم 8 خامات إلى مخزن التبريد', counter: 'delivered', target: 8 },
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
      id: 'lava-mine',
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
    id: 'lava-mine',
    version: VERSION,
    name: 'منجم الحمم',
    subtitle: 'البركان المنسي',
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
    rockfall: Object.freeze(ROCKFALL),
  });

  return Object.freeze({
    VERSION, WIDTH, HEIGHT, SURFACE, SERVICE, VAULT,
    MAP, collisionFor, levelFor, depositInReach, interactableInReach, secretInReach,
    roomAt, gateById, depositById, machineById, siteById, clamp,
  });
});
