/* Crystal Mine («متاهة البلور») — world geometry, authored as data.
 *
 * A navigation-puzzle layer rather than a recolor: separated service decks, a branching
 * prism maze, two sealed passages, three discoverable chambers and robot-only-rich
 * scouting shelves. The crystal quota unlocks the prism route; the delivery objective
 * opens the echo vault. Coordinates are world pixels and all authority remains server-side.
 *
 * Phase 7 (world-progression): the echo vault used to be the last box on the map. Past it
 * the world now continues into «ممر الصدى المديد» — a long refracting arm with its own line
 * and its own deep chamber, walked on foot through gates only the server opens. Nothing
 * that shipped before it moved: the width only grew, and the old east wall came down.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrystalMineMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 2;
  const WIDTH = 10400;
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
    // The v1 deck stops at its old edge (4200) and the arm floor takes over from there.
    { x: 0, y: SURFACE, w: 4200, h: 90, kind: 'floor' },
    // (the v1 east wall at 4120 is gone — the arm takes over from here; the new face is far east)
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
    { x: 0, y: VAULT, w: 4200, h: 120, kind: 'floor' },
    // Pillars and walls make the maze legible and require route choice, not just recoloring.
    { x: 1320, y: 470, w: 80, h: 230, kind: 'wall' },
    { x: 1780, y: 880, w: 90, h: 160, kind: 'wall' },

    // ==== Phase 7: «ممر الصدى المديد» — the eastern refracting arm ====
    // The drive: one long floor from the old edge to the new face.
    { x: 4200, y: SURFACE, w: 6200, h: 90, kind: 'floor' },
    // east face wall: starts above standing height so it can never be used as a step
    { x: 10320, y: 180, w: 80, h: 180, kind: 'wall' },
    // upper timber route across the arm, and the span that carries the v1 walkway over the gate
    { x: 3960, y: 170, w: 240, h: 16, kind: 'ledge', route: 'upper' },
    { x: 4200, y: 170, w: 200, h: 16, kind: 'ledge', route: 'upper' },
    { x: 4400, y: 170, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 5300, y: 170, w: 1000, h: 16, kind: 'ledge', route: 'upper' },
    { x: 6300, y: 170, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 7200, y: 170, w: 1100, h: 16, kind: 'ledge', route: 'upper' },
    { x: 8300, y: 170, w: 1000, h: 16, kind: 'ledge', route: 'upper' },
    { x: 9300, y: 170, w: 1100, h: 16, kind: 'ledge', route: 'upper' },
    // ledges off the drive (same grammar as the v1 gallery)
    { x: 4440, y: 250, w: 160, h: 18, kind: 'ledge' },
    { x: 5120, y: 238, w: 140, h: 18, kind: 'ledge' },
    { x: 5860, y: 252, w: 150, h: 18, kind: 'ledge' },
    { x: 6640, y: 242, w: 140, h: 18, kind: 'ledge' },
    { x: 7480, y: 250, w: 160, h: 18, kind: 'ledge' },
    { x: 8560, y: 240, w: 150, h: 18, kind: 'ledge' },
    // a hanging landing over the arm chamber, and the chamber floor under it
    { x: 6800, y: SERVICE, w: 900, h: 90, kind: 'floor' },
    { x: 4200, y: VAULT, w: 6200, h: 120, kind: 'floor' },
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
    w: 9900,
    y: SURFACE,
    stops: [180, 2020, 4000, 5600, 9700],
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
    // the arm's own ways up to the timber route
    { id: 'ladder-arm-a', x: 4380, y: 170, bottom: SURFACE },
    { id: 'ladder-arm-b', x: 5480, y: 170, bottom: SURFACE },
    { id: 'ladder-arm-c', x: 6480, y: 170, bottom: SURFACE },
    { id: 'ladder-arm-d', x: 7380, y: 170, bottom: SURFACE },
    { id: 'ladder-arm-e', x: 8480, y: 170, bottom: SURFACE },
    // down to the arm chamber from the hanging landing (both ends of it)
    { id: 'ladder-arm-down-w', x: 6860, y: SERVICE, bottom: VAULT },
    { id: 'ladder-arm-down-e', x: 7540, y: SERVICE, bottom: VAULT },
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
    { id: 'arm', name: 'ممر الصدى المديد', x: 4200, y: 0, w: 4000, h: HEIGHT },
    { id: 'arm-face', name: 'واجهة الصدى', x: 8200, y: 0, w: 2200, h: HEIGHT },
    { id: 'arm-chamber', name: 'حجرة الأصداء العميقة', x: 4200, y: VAULT, w: 6200, h: 280 },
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
    // ---- the arm: crystal is still the spine, iron the secondary line, gold the deep reward ----
    { id: 'arm-shelf-scout', ore: 'crystal', x: 5600, y: SURFACE, hardness: 8, amount: 60, tool: 'drill', route: 'arm', crewOnly: true },
    { id: 'arm-crystal-1', ore: 'crystal', x: 4600, y: SURFACE, hardness: 8, amount: 10, tool: 'pickaxe', route: 'arm' },
    { id: 'arm-crystal-2', ore: 'crystal', x: 6100, y: SURFACE, hardness: 9, amount: 9, tool: 'drill', route: 'arm', requires: 'gate-arm' },
    { id: 'arm-iron-1', ore: 'iron', x: 6900, y: SURFACE, hardness: 5, amount: 12, tool: 'pickaxe', route: 'arm', requires: 'gate-arm' },
    { id: 'arm-crystal-3', ore: 'crystal', x: 9500, y: SURFACE, hardness: 9, amount: 8, tool: 'drill', route: 'arm-face', requires: 'gate-arm-face' },
    { id: 'arm-shelf-deep', ore: 'crystal', x: 7000, y: VAULT, hardness: 8, amount: 70, tool: 'drill', route: 'arm-chamber', crewOnly: true },
    { id: 'arm-crystal-deep', ore: 'crystal', x: 8100, y: VAULT, hardness: 9, amount: 9, tool: 'drill', route: 'arm-chamber', requires: 'gate-arm-chamber' },
    { id: 'arm-gold-deep', ore: 'gold', x: 9000, y: VAULT, hardness: 9, amount: 6, tool: 'drill', route: 'arm-chamber', requires: 'gate-arm-chamber' },
  ];

  // Machines on the service deck: prism cutter -> conveyor -> sample cart -> archive.
  // The cutter uses the shared drill kind until Phase 6 art direction provides a sprite.
  const MACHINES = [
    { id: 'cutter-1', kind: 'drill', label: 'قاطع البلور', x: 1420, y: SERVICE, w: 104, h: 96, energy: 9, rateTicks: 310, buffer: 4 },
    { id: 'conveyor-1', kind: 'conveyor', label: 'ناقل المنشور', x: 1540, y: SERVICE - 34, w: 520, h: 34, energy: 2, rateTicks: 84, capacity: 6 },
    { id: 'cart-1', kind: 'cart', label: 'عربة العينات', x: 2070, y: SERVICE - 46, w: 88, h: 46, capacity: 6 },
    { id: 'warehouse-1', kind: 'warehouse', label: 'أرشيف البلور', x: 2240, y: SERVICE, w: 150, h: 110, capacity: 160 },
    // ---- the arm's own line: a second cutter -> conveyor -> cart -> archive ----
    { id: 'cutter-arm', kind: 'drill', label: 'قاطع الممر', x: 6960, y: SERVICE, w: 104, h: 96, energy: 10, rateTicks: 330, buffer: 4 },
    { id: 'conveyor-arm', kind: 'conveyor', label: 'ناقل الممر', x: 7080, y: SERVICE - 34, w: 560, h: 34, energy: 2, rateTicks: 88, capacity: 6 },
    { id: 'cart-arm', kind: 'cart', label: 'عربة الممر', x: 7700, y: SERVICE - 46, w: 88, h: 46, capacity: 6 },
    { id: 'warehouse-arm', kind: 'warehouse', label: 'أرشيف الممر', x: 7840, y: SERVICE, w: 150, h: 110, capacity: 240 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    { id: 'site-scout-a', x: 2140, y: SURFACE, task: 'mine', deposit: 'shelf-scout-crystal', label: 'استطلاع رف البلور' },
    { id: 'site-haul-a', x: 1990, y: SERVICE, task: 'haul', deposit: 'vein-crystal-2', label: 'نقل العيّنات' },
    { id: 'site-operator', x: 1466, y: SERVICE, task: 'operate', machine: 'cutter-1', label: 'تشغيل القاطع' },
    { id: 'site-repair-cutter', x: 1490, y: SERVICE, task: 'repair', machine: 'cutter-1', label: 'صيانة القاطع' },
    { id: 'site-arm-scout', x: 5600, y: SURFACE, task: 'mine', deposit: 'arm-shelf-scout', label: 'استطلاع رف الممر' },
    { id: 'site-arm-haul', x: 7420, y: SERVICE, task: 'haul', deposit: 'arm-shelf-deep', label: 'نقل عينات الممر' },
    { id: 'site-arm-operator', x: 7006, y: SERVICE, task: 'operate', machine: 'cutter-arm', label: 'تشغيل قاطع الممر' },
    { id: 'site-arm-repair', x: 7032, y: SERVICE, task: 'repair', machine: 'cutter-arm', label: 'صيانة قاطع الممر' },
    { id: 'site-arm-deep', x: 7000, y: VAULT, task: 'mine', deposit: 'arm-shelf-deep', label: 'رفّ الحجرة العميمة', requires: 'gate-arm-chamber' },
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
    // `deliver-ore` is a fixed 8 deliveries in the shared rules, which happens to be exactly
    // what crystal-1 asks for — kept as-is, and the test below pins the two together so a
    // later mission change cannot silently lock this door forever.
    { id: 'gate-deep', name: 'باب حجرة الصدى', x: 3210, y: 470, w: 80, h: 230, requires: { objective: 'deliver-ore' } },
    // The arm's doors: counters only, never a client flag.
    { id: 'gate-arm', name: 'بوابة ممر الصدى', x: 5960, y: 180, w: 24, h: 180, requires: { counter: 'delivered', min: 14 } },
    // A gate hangs from above: its BOTTOM edge is the floor it seals, so the chamber door is
    // anchored to the vault line rather than to the landing 340px above it.
    { id: 'gate-arm-chamber', name: 'بوابة الحجرة العميقة', x: 7860, y: VAULT - 300, w: 24, h: 300, requires: { counter: 'crystal', min: 22 } },
    { id: 'gate-arm-face', name: 'بوابة واجهة الصدى', x: 9100, y: 180, w: 24, h: 180, requires: { counters: [{ counter: 'crystal', min: 30 }, { counter: 'delivered', min: 22 }] } },
  ];

  const CHECKPOINTS = [
    { id: 'entry', name: 'نقطة الدخول', x: 120, y: SURFACE, room: 'entry', radius: 80 },
    { id: 'prism-bridge', name: 'جسر الانكسار', x: 1880, y: SURFACE, room: 'gallery', radius: 70 },
    { id: 'scout-station', name: 'محطة الاستطلاع', x: 1465, y: SERVICE, room: 'service', radius: 70 },
    { id: 'echo-vault', name: 'حجرة الصدى', x: 3500, y: VAULT, room: 'vault', radius: 70 },
    { id: 'arm-entry', name: 'مدخل الممر', x: 4300, y: SURFACE, room: 'arm', radius: 70 },
    { id: 'arm-mid', name: 'منتصف الصدى', x: 5400, y: SURFACE, room: 'arm', radius: 70 },
    { id: 'arm-landing', name: 'مهبط الممر', x: 7200, y: SERVICE, room: 'arm', radius: 70 },
    { id: 'arm-chamber-w', name: 'حجرة الأصداء الغربية', x: 6860, y: VAULT, room: 'arm-chamber', radius: 70 },
    { id: 'arm-face', name: 'واجهة الصدى', x: 9600, y: SURFACE, room: 'arm-face', radius: 70 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء العربة' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2365, y: SERVICE, label: 'لوحة المخزن' },
    { id: 'cutter-panel', kind: 'machine', x: 1460, y: SERVICE, label: 'لوحة قاطع البلور' },
    { id: 'arm-warehouse-panel', kind: 'warehouse', x: 7915, y: SERVICE, label: 'لوحة أرشيف الممر' },
    { id: 'arm-cutter-panel', kind: 'machine', x: 7008, y: SERVICE, label: 'لوحة قاطع الممر' },
    { id: 'arm-deep-panel', kind: 'machine', x: 7000, y: VAULT, label: 'لوحة الحجرة العميقة' },
  ];

  const SECRETS = [
    { id: 'cache-silent', name: 'الخزانة الصامتة', x: 890, y: 890, label: 'إشارة ضعيفة خلف الجدار الغربي', radius: 76 },
    { id: 'cache-reflection', name: 'مكتبة الانعكاس', x: 3740, y: 890, label: 'توقيع ضوئي خلف ممر الصدى', radius: 76 },
    { id: 'cache-core', name: 'قلب المنشور', x: 2760, y: VAULT, label: 'غرفة مخفية في قلب المتاهة', radius: 88 },
    { id: 'arm-cache-prism', name: 'منشور مكسور', x: 4440, y: 250, label: 'بلورة مشقوقة على حافة الجسر', radius: 90 },
    { id: 'arm-cache-lamp', name: 'قنديل الصدى', x: 6640, y: 242, label: 'قنديل يردّ صدى خافتاً', radius: 80 },
    { id: 'arm-cache-rail', name: 'وصلة السكة', x: 9700, y: SURFACE, label: 'وصلة سكة تحت الغبار', radius: 90 },
    { id: 'arm-cache-echo', name: 'لوحة الأصداء', x: 7600, y: VAULT, label: 'لوحة تُعيد كل صوت مرتين', radius: 90 },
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

  /**
   * Carry a save forward when this world grows (Phase 7: 4200 -> 10400, the echo arm).
   *
   * Returns a snapshot this geometry can hydrate, or null when the save cannot be placed
   * honestly. Null means "no usable save" — the server then starts a genuinely new session
   * instead of dropping real progress without telling anyone.
   */
  function upgrade(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return null;
    if (snapshot.mapId !== undefined && snapshot.mapId !== MAP.id) return null;
    const version = Number(snapshot.mapVersion);
    if (!Number.isFinite(version) || version < 1) return null;
    if (version === VERSION) return snapshot;
    if (version > VERSION) return null;          // written by a newer world than this one
    const player = snapshot.player && typeof snapshot.player === 'object' ? snapshot.player : null;
    if (player) {
      const x = Number(player.x);
      // A body 24px wide: anything that does not fit on this map cannot be placed at all.
      if (!Number.isFinite(x) || x < 0 || x > WIDTH - 24) return null;
      const feet = Number(player.y) + 40;
      if (!Number.isFinite(feet)) return null;
      // Keep the save only if its feet stand on a floor this map still declares.
      const levels = Object.values(MAP.levels);
      if (!levels.some((floor) => Math.abs(feet - floor) < 60)) return null;
    }
    return { ...snapshot, mapVersion: VERSION };
  }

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
    MAP, upgrade, collisionFor, levelFor, depositInReach, interactableInReach, secretInReach,
    roomAt, gateById, depositById, machineById, siteById, clamp,
  });
});
