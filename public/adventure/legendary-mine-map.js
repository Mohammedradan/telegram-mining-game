/* Legendary Mine («عرش النجم الساقط») — world geometry, authored as data.
 *
 * An endgame logistics circuit with a multi-worker archive gate, a resonance repair
 * incident and a guardian encounter protected by a pulse corridor. Team coordination
 * and warehouse delivery open the archive; defeating its guardian unlocks the core vault.
 * Coordinates are world pixels and all authority remains server-side.
 *
 * Phase 7 (world-progression): the core vault used to be the last box on the map, and the
 * guardian's resonance haze hung over "everything east of x" by default. Past it the world
 * now continues into «صرح النجم» — the endgame's long arm, three floors deep, walked on foot
 * through gates only the server opens. The haze is an explicit BAND so the arm is clean air.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LegendaryMineMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 2;
  const WIDTH = 11800;
  const HEIGHT = 1480;
  const SURFACE = 400;
  const SERVICE = 820;
  const VAULT = 1240;

  // Dense star-crystal needs a slow cutter; the archive loop rewards coordinated logistics.
  const TUNING = Object.freeze({
    mineTicks: Object.freeze({ crystal: 38 }),    // star-crystal is slow to break
    deliveryOre: 'crystal',                   // the line carries crystal to the archive
    drillWearLimit: 720,                       // resonance wears the cutter quickly
    machineWearLimit: 1500,
    mechanicRepairTicks: 240,                  // about 4.7s once the mechanic arrives
    sparePartsStart: 2,                        // two initial service parts
    craftPartCopper: 4,                        // copper is a lower-layer material
    incident: Object.freeze({
      id: 'resonance-jam-1',
      machineId: 'drill-1',
      title: 'قاطع النواة تعطل',
      detail: 'ارتدّ الرنين في القاطع فتوقف. أوقفه وأصلح ملف الرنين قبل دخول الأرشيف.',
      ore: 'crystal',
      afterOre: 7,                            // two shards are enough to clog the cutter
    }),
  });

  const PLATFORMS = [
    // High star-ore catwalk above the old extraction decks.
    { x: 0, y: SURFACE, w: 1420, h: 90, kind: 'floor' },
    { x: 1510, y: SURFACE, w: 1770, h: 90, kind: 'floor' },
    { x: 3400, y: SURFACE, w: 1600, h: 90, kind: 'floor' },
    // (the v1 east wall at 4780 is gone — the arm takes over from here)

    // ==== Phase 7: «صرح النجم» — the endgame's long arm ====
    // One continuous catwalk: this is the last world, and its floor is a single clean run.
    { x: 5000, y: SURFACE, w: 6800, h: 90, kind: 'floor' },
    // east face wall: starts above standing height so it can never be used as a step
    { x: 11720, y: 220, w: 80, h: 180, kind: 'wall' },
    // the v1 upper route ends at 4860; this span carries it across the seam
    { x: 4860, y: 190, w: 140, h: 16, kind: 'ledge', route: 'upper' },
    { x: 5000, y: 190, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 5900, y: 190, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 6800, y: 190, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 7700, y: 190, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 8600, y: 190, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 9500, y: 190, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 10400, y: 190, w: 1300, h: 16, kind: 'ledge', route: 'upper' },
    // ledges off the arm (same grammar as v1)
    { x: 5340, y: 270, w: 160, h: 18, kind: 'ledge' },
    { x: 6020, y: 258, w: 140, h: 18, kind: 'ledge' },
    { x: 6760, y: 272, w: 150, h: 18, kind: 'ledge' },
    { x: 7540, y: 262, w: 140, h: 18, kind: 'ledge' },
    { x: 8380, y: 270, w: 160, h: 18, kind: 'ledge' },
    { x: 9260, y: 260, w: 150, h: 18, kind: 'ledge' },
    // a hanging landing over the arm vault, and the arm vault floor under it
    { x: 7600, y: SERVICE, w: 900, h: 90, kind: 'floor' },
    { x: 5000, y: VAULT, w: 6800, h: 120, kind: 'floor' },
    { x: 1640, y: 250, w: 150, h: 150, kind: 'lift-shaft' },
    { x: 3860, y: 230, w: 90, h: 170, kind: 'resonance-shaft' },
    { x: 240, y: 190, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    { x: 860, y: 190, w: 720, h: 16, kind: 'ledge', route: 'upper' },
    { x: 1580, y: 190, w: 720, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2300, y: 190, w: 720, h: 16, kind: 'ledge', route: 'upper' },
    { x: 3020, y: 190, w: 720, h: 16, kind: 'ledge', route: 'upper' },
    { x: 3740, y: 190, w: 700, h: 16, kind: 'ledge', route: 'upper' },
    { x: 4440, y: 190, w: 420, h: 16, kind: 'ledge', route: 'upper' },
    // Three service decks form a logistics loop around the guarded archive.
    { x: 0, y: SERVICE, w: 1560, h: 90, kind: 'floor' },
    { x: 1640, y: SERVICE, w: 1880, h: 90, kind: 'floor' },
    { x: 3600, y: SERVICE, w: 1400, h: 90, kind: 'floor' },
    { x: 0, y: 1060, w: 1200, h: 16, kind: 'ledge', route: 'lower' },
    { x: 1320, y: 1060, w: 1280, h: 16, kind: 'ledge', route: 'lower' },
    { x: 2720, y: 1060, w: 1280, h: 16, kind: 'ledge', route: 'lower' },
    { x: 4120, y: 1060, w: 760, h: 16, kind: 'ledge', route: 'lower' },
    { x: 0, y: VAULT, w: 5000, h: 120, kind: 'floor' },
    // Pylon partitions shape the guardian's resonance corridor.
    { x: 3520, y: 560, w: 80, h: 260, kind: 'wall' },
];

  const ROCKFALL = Object.freeze({
    id: 'star-guardian-1',
    title: 'حارس النواة',
    hazardType: 'guardian',
    triggerGate: 'gate-archive',
    waitForRepair: true,
    emergencyMachineId: 'drill-1',
    rubble: Object.freeze({ x: 4220, y: SURFACE, w: 160, h: 124, hp: 8, ticksPerHit: 24 }),
    // A BAND, not "everything east of x". v1's implicit envelope was 3800..5000 (the old east
    // edge of the world); the explicit width keeps that envelope byte-for-byte and stops it at
    // the seam, so the 6800px arm that now continues east is clean air.
    dust: Object.freeze({ x: 3800, w: 1180, grace: 360, decay: 4 }),
    guardian: Object.freeze({ id: 'star-warden', name: 'حارس النجم الساقط', x: 4300, y: SURFACE, requiredMachines: 2 }),
  });

  const LIFT = {
    id: 'lift-main', x: 1640, w: 140, h: 18, speed: 124,
    stops: [SURFACE, SERVICE, VAULT], start: SURFACE,
  };

  const RAIL = {
    id: 'archive-rail', x: 180, w: 11400, y: SURFACE,
    stops: [220, 2480, 4780, 6600, 11200], start: 220, speed: 280,
  };

  const LADDERS = [
    { id: 'ladder-upper-west', x: 520, y: 190, bottom: SURFACE },
    { id: 'ladder-upper-mid', x: 2440, y: 190, bottom: SURFACE },
    { id: 'ladder-upper-east', x: 4240, y: 190, bottom: SURFACE },
    { id: 'ladder-service-west', x: 1210, y: SURFACE, bottom: SERVICE },
    { id: 'ladder-service-mid', x: 2460, y: SURFACE, bottom: SERVICE },
    { id: 'ladder-service-east', x: 4240, y: SURFACE, bottom: SERVICE },
    { id: 'ladder-vault-west', x: 360, y: SERVICE, bottom: VAULT },
    { id: 'ladder-vault-east', x: 4680, y: SERVICE, bottom: VAULT },
    // the arm's own ways up to the catwalk
    { id: 'ladder-arm-a', x: 5300, y: 190, bottom: SURFACE },
    { id: 'ladder-arm-b', x: 6500, y: 190, bottom: SURFACE },
    { id: 'ladder-arm-c', x: 7700, y: 190, bottom: SURFACE },
    { id: 'ladder-arm-d', x: 8900, y: 190, bottom: SURFACE },
    { id: 'ladder-arm-e', x: 10100, y: 190, bottom: SURFACE },
    { id: 'ladder-arm-f', x: 11300, y: 190, bottom: SURFACE },
    // down to the arm vault from the hanging landing
    { id: 'ladder-arm-down-w', x: 7660, y: SERVICE, bottom: VAULT },
    { id: 'ladder-arm-down-e', x: 8340, y: SERVICE, bottom: VAULT },
  ];

  const ROOMS = [
    { id: 'entry', name: 'مدخل المنجم العتيق', x: 0, y: 0, w: 1500, h: HEIGHT },
    { id: 'foundry', name: 'مسبك النجم', x: 1500, y: 0, w: 2100, h: HEIGHT },
    { id: 'archive', name: 'أرشيف الحراس', x: 3600, y: 0, w: 1400, h: HEIGHT },
    { id: 'service', name: 'حلقة الإمداد', x: 0, y: SERVICE, w: WIDTH, h: 400 },
    { id: 'vault', name: 'قبو النواة', x: 0, y: VAULT, w: WIDTH, h: 240 },
    { id: 'observatory', name: 'مرصد الشظايا', x: 800, y: 980, w: 620, h: 260 },
    { id: 'arm', name: 'صرح النجم', x: 5000, y: 0, w: 4000, h: HEIGHT },
    { id: 'arm-face', name: 'واجهة الصرح', x: 9000, y: 0, w: 2800, h: HEIGHT },
    { id: 'arm-vault', name: 'قبو الصرح العميق', x: 5000, y: VAULT, w: 6800, h: 240 },
  ];

  // Crystal feeds the archive line; gold and iron deposits reward detours below the route.
  const DEPOSITS = [
    { id: 'shelf-crew-crystal', ore: 'crystal', x: 2480, y: SURFACE, hardness: 10, amount: 56, tool: 'drill', route: 'foundry', crewOnly: true },
    { id: 'vein-crystal-1', ore: 'crystal', x: 720, y: SURFACE, hardness: 9, amount: 12, tool: 'pickaxe', route: 'entry' },
    { id: 'vein-crystal-2', ore: 'crystal', x: 2460, y: SERVICE, hardness: 10, amount: 16, tool: 'drill', route: 'service' },
    { id: 'vein-crystal-3', ore: 'crystal', x: 4010, y: SERVICE, hardness: 11, amount: 12, tool: 'drill', route: 'archive', requires: 'gate-archive' },
    { id: 'vein-gold-1', ore: 'gold', x: 1120, y: SERVICE, hardness: 9, amount: 8, tool: 'pickaxe', route: 'service' },
    { id: 'vein-iron-1', ore: 'iron', x: 2940, y: VAULT, hardness: 10, amount: 10, tool: 'drill', route: 'vault' },
    // ---- the arm: star-crystal is still the spine, gold the detour, crystal the deep reward ----
    { id: 'arm-shelf-crew', ore: 'crystal', x: 6600, y: SURFACE, hardness: 10, amount: 64, tool: 'drill', route: 'arm', crewOnly: true },
    { id: 'arm-crystal-1', ore: 'crystal', x: 5400, y: SURFACE, hardness: 9, amount: 12, tool: 'pickaxe', route: 'arm' },
    { id: 'arm-crystal-2', ore: 'crystal', x: 7100, y: SURFACE, hardness: 10, amount: 11, tool: 'drill', route: 'arm', requires: 'gate-legend' },
    { id: 'arm-gold-1', ore: 'gold', x: 7900, y: SURFACE, hardness: 9, amount: 10, tool: 'pickaxe', route: 'arm', requires: 'gate-legend' },
    { id: 'arm-crystal-3', ore: 'crystal', x: 11200, y: SURFACE, hardness: 11, amount: 9, tool: 'drill', route: 'arm-face', requires: 'gate-legend-face' },
    { id: 'arm-shelf-deep', ore: 'crystal', x: 8800, y: VAULT, hardness: 10, amount: 72, tool: 'drill', route: 'arm-vault', crewOnly: true, requires: 'gate-legend-vault' },
    { id: 'arm-crystal-deep', ore: 'crystal', x: 8900, y: VAULT, hardness: 11, amount: 10, tool: 'drill', route: 'arm-vault', requires: 'gate-legend-vault' },
    { id: 'arm-gold-deep', ore: 'gold', x: 9600, y: VAULT, hardness: 10, amount: 8, tool: 'drill', route: 'arm-vault', requires: 'gate-legend-vault' },
  ];

  // The star-crystal line runs through cutter, conveyor and cart into the archive warehouse.
  const MACHINES = [
    { id: 'drill-1', kind: 'drill', label: 'قاطع النواة', x: 1510, y: SERVICE, w: 112, h: 104, energy: 9, rateTicks: 300, buffer: 6 },
    { id: 'conveyor-1', kind: 'conveyor', label: 'ناقل الشظايا', x: 1640, y: SERVICE - 34, w: 620, h: 34, energy: 3, rateTicks: 76, capacity: 8 },
    { id: 'cart-1', kind: 'cart', label: 'عربة الأرشيف', x: 2280, y: SERVICE - 46, w: 92, h: 46, capacity: 8 },
    { id: 'warehouse-1', kind: 'warehouse', label: 'مخزن النواة', x: 2540, y: SERVICE, w: 164, h: 116, capacity: 220 },
    // ---- the arm's own line: a second cutter -> conveyor -> cart -> silo ----
    { id: 'drill-arm', kind: 'drill', label: 'قاطع الصرح', x: 8160, y: SERVICE, w: 112, h: 104, energy: 10, rateTicks: 330, buffer: 5 },
    { id: 'conveyor-arm', kind: 'conveyor', label: 'ناقل الصرح', x: 8290, y: SERVICE - 34, w: 520, h: 34, energy: 3, rateTicks: 80, capacity: 7 },
    { id: 'cart-arm', kind: 'cart', label: 'عربة الصرح', x: 8850, y: SERVICE - 46, w: 92, h: 46, capacity: 7 },
    { id: 'warehouse-arm', kind: 'warehouse', label: 'مخزن الصرح', x: 9000, y: SERVICE, w: 164, h: 116, capacity: 250 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    { id: 'site-mine-a', x: 2480, y: SURFACE, task: 'mine', deposit: 'shelf-crew-crystal', label: 'استخراج الشظايا' },
    { id: 'site-haul-a', x: 2360, y: SERVICE, task: 'haul', deposit: 'vein-crystal-2', label: 'نقل شظايا النواة' },
    { id: 'site-operator', x: 1550, y: SERVICE, task: 'operate', machine: 'drill-1', label: 'تشغيل القاطع' },
    { id: 'site-repair-drill', x: 1580, y: SERVICE, task: 'repair', machine: 'drill-1', label: 'صيانة القاطع' },
    { id: 'site-arm-mine', x: 6600, y: SURFACE, task: 'mine', deposit: 'arm-shelf-crew', label: 'استخراج شظايا الصرح' },
    { id: 'site-arm-haul', x: 8580, y: SERVICE, task: 'haul', deposit: 'arm-shelf-deep', label: 'نقل خام الصرح' },
    { id: 'site-arm-operator', x: 8206, y: SERVICE, task: 'operate', machine: 'drill-arm', label: 'تشغيل قاطع الصرح' },
    { id: 'site-arm-repair', x: 8236, y: SERVICE, task: 'repair', machine: 'drill-arm', label: 'صيانة قاطع الصرح' },
    { id: 'site-arm-deep', x: 8800, y: VAULT, task: 'mine', deposit: 'arm-shelf-deep', label: 'رفّ القبو العميق', requires: 'gate-legend-vault' },
  ];

  const ROBOT_DOCK = { id: 'robot-dock', x: 2400, y: SERVICE, w: 104, h: 84, label: 'مرآب الحفارات الآلية' };

  const ROBOTS = [
    { id: 'robot-1', kind: 'drill-assist', label: 'روبوت مسح الشظايا', allowed: Object.freeze(['mine']), home: Object.freeze({ x: 2400, y: SERVICE }), radius: 1500 },
    { id: 'robot-2', kind: 'hauler', label: 'ناقل آلي للأرشيف', allowed: Object.freeze(['haul']), home: Object.freeze({ x: 2440, y: SERVICE }), radius: 1500 },
    { id: 'robot-3', kind: 'mechanic-bot', label: 'روبوت الترميم', allowed: Object.freeze(['repair']), home: Object.freeze({ x: 2480, y: SERVICE }), radius: 1500 },
  ];

  // The archive gate requires both the coordinated team and delivered supplies; the core
  // vault remains sealed until the guardian is defeated.
  const GATES = [
    { id: 'gate-archive', name: 'بوابة الأرشيف النجمي', x: 3540, y: 540, w: 80, h: 280, requires: { counters: [{ counter: 'teamAssigned', min: 2 }, { counter: 'machineRepaired', min: 1 }], objective: 'deliver-ore' } },
    { id: 'gate-core', name: 'باب حجرة النواة', x: 4580, y: 540, w: 100, h: 280, requires: { counter: 'guardianDefeated', min: 1 } },
    // The arm's doors: counters only. This is the last world, so its last door asks for both
    // the ore and the logistics — it is the only gate besides the archive that needs two.
    { id: 'gate-legend', name: 'بوابة صرح النجم', x: 6960, y: 220, w: 24, h: 180, requires: { counter: 'delivered', min: 12 } },
    // A gate hangs from above: its BOTTOM edge is the floor it seals, so the vault door is
    // anchored to the vault line, not to the landing 420px above it.
    { id: 'gate-legend-vault', name: 'بوابة قبو الصرح', x: 8560, y: VAULT - 300, w: 24, h: 300, requires: { counter: 'crystal', min: 24 } },
    { id: 'gate-legend-face', name: 'بوابة واجهة الصرح', x: 10900, y: 220, w: 24, h: 180, requires: { counters: [{ counter: 'crystal', min: 32 }, { counter: 'delivered', min: 20 }] } },
  ];

  const CHECKPOINTS = [
    { id: 'entry', name: 'مدخل المنجم', x: 120, y: SURFACE, room: 'entry', radius: 76 },
    { id: 'foundry-loop', name: 'حلقة المسبك', x: 2460, y: SURFACE, room: 'foundry', radius: 72 },
    { id: 'archive-gate', name: 'بوابة الأرشيف', x: 3660, y: SERVICE, room: 'archive', radius: 76 },
    { id: 'core-vault', name: 'قبو النواة', x: 4720, y: VAULT, room: 'vault', radius: 76 },
    { id: 'arm-entry', name: 'مدخل الصرح', x: 5100, y: SURFACE, room: 'arm', radius: 72 },
    { id: 'arm-mid', name: 'وسط الصرح', x: 6300, y: SURFACE, room: 'arm', radius: 72 },
    { id: 'arm-landing', name: 'مهبط الصرح', x: 8000, y: SERVICE, room: 'arm', radius: 72 },
    { id: 'arm-vault-w', name: 'قبو الصرح الغربي', x: 7660, y: VAULT, room: 'arm-vault', radius: 76 },
    { id: 'arm-face', name: 'واجهة الصرح', x: 11400, y: SURFACE, room: 'arm-face', radius: 72 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء عربة الأرشيف' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2710, y: SERVICE, label: 'لوحة مخزن النواة' },
    { id: 'drill-panel', kind: 'machine', x: 1630, y: SERVICE, label: 'لوحة قاطع النواة' },
    { id: 'arm-warehouse-panel', kind: 'warehouse', x: 9082, y: SERVICE, label: 'لوحة مخزن الصرح' },
    { id: 'arm-drill-panel', kind: 'machine', x: 8216, y: SERVICE, label: 'لوحة قاطع الصرح' },
    { id: 'arm-deep-panel', kind: 'machine', x: 8800, y: VAULT, label: 'لوحة القبو العميق' },
  ];

  const SECRETS = [
    { id: 'cache-observatory', name: 'مرصد المنقبين الأوائل', x: 1120, y: 1060, label: 'سجل مخفي عن الحارس', radius: 86 },
    { id: 'cache-core', name: 'مخزن الشظايا الملكي', x: 4720, y: 1060, label: 'ختم النواة القديمة', radius: 86 },
    { id: 'arm-cache-pylon', name: 'دعامة الصرح', x: 5340, y: 270, label: 'دعامة منقوشة بالنجوم', radius: 90 },
    { id: 'arm-cache-lamp', name: 'قنديل الصرح', x: 7540, y: 262, label: 'قنديل يعمل بالرنين', radius: 80 },
    { id: 'arm-cache-rail', name: 'وصلة السكة', x: 11150, y: SURFACE, label: 'وصلة سكة تحت الغبار النجمي', radius: 90 },
    { id: 'arm-cache-core', name: 'لوحة النواة', x: 9400, y: VAULT, label: 'لوحة تُسجّل أسماء الحرّاس', radius: 90 },
  ];

  const MISSION = {
    id: 'legendary-1',
    title: 'إسكات حارس النجم',
    steps: [
      { id: 'mine', label: 'استخرج 5 شظايا بلورية لتشغيل خط الإمداد', counter: 'crystal', target: 5 },
      { id: 'team', label: 'نسّق عاملين في موقعين مختلفين', counter: 'teamAssigned', target: 2 },
      { id: 'repair', label: 'أصلح قاطع النواة بعد عطل الرنين', counter: 'machineRepaired', target: 1 },
      { id: 'machines', label: 'شغّل قاطعين/آلتين معًا لفتح درع الحارس', counter: 'activeMachines', target: 2 },
      { id: 'deliver', label: 'سلّم 8 شظايا إلى مخزن النواة', counter: 'delivered', target: 8 },
      { id: 'guardian', label: 'اهزم حارس النجم في الممر الأخير', counter: 'guardianDefeated', target: 1 },
    ],
  };

  const SPAWN = { x: CHECKPOINTS[0].x, y: SURFACE };

  const all = (list, id) => list.find((item) => item.id === id) || null;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  /**
   * Carry a save forward when this world grows (Phase 7: 5000 -> 11800, the star arm).
   *
   * Returns a snapshot this geometry can hydrate, or null when the save cannot be placed
   * honestly — the server then starts a genuinely new session rather than dropping real
   * endgame progress without telling anyone.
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
      if (!Number.isFinite(x) || x < 0 || x > WIDTH - 24) return null;
      const feet = Number(player.y) + 40;
      if (!Number.isFinite(feet)) return null;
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
      id: 'legendary-mine',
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
    id: 'legendary-mine',
    version: VERSION,
    name: 'منجم الأسطورة',
    subtitle: 'عرش النجم الساقط',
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
    MAP, upgrade, collisionFor, levelFor, depositInReach, interactableInReach, secretInReach,
    roomAt, gateById, depositById, machineById, siteById, clamp,
  });
});
