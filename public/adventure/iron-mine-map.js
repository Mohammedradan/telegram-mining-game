/* Iron Mine («الطبقة الثانية») — world geometry, authored as data.
 *
 * DEEP SPUR (v2): the crusher gate at x=3400 used to open onto a 120px pocket and a wall
 * — the gate sealed nothing, and the layer ended there. The rock east of it is now a long
 * working arm (3600 -> 9200) with its own drive, a vertical landing, and an iron vault
 * below it. Nothing that shipped before this expansion moved or was renumbered: every
 * v1 platform, ladder, vein, machine, gate and way point keeps its exact id and pixels.
 *
 * `upgrade(snapshot)` maps an older save onto this geometry. It must never guess: if it
 * cannot place a saved player honestly it returns null and the server starts a fresh
 * world rather than dropping the miner inside rock.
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

  const VERSION = 2;
  // The old east wall stood at 3520; the spur runs east of it to 9200.
  const WIDTH = 9200;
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
    // The east wall of v1 (3520..3600) is gone: `gate-iron` is the door now, and the deck
    // continues east into the deep spur (see the expansion block below).
    { x: 0, y: SURFACE, w: 3600, h: 90, kind: 'floor' },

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
    { x: 0, y: VAULT, w: 3600, h: 120, kind: 'floor' },

    // ================= DEEP SPUR — everything below is new rock =================
    // ---- the drive: a long working arm from the crusher gate to the east face ----
    { x: 3600, y: SURFACE, w: 5600, h: 90, kind: 'floor' },
    // upper timber route across the spur (reached by its own ladders)
    // The v1 walkway ends at 3100; this span carries it across the gate line, because the
    // high route is the one path the crusher gate does not block (that is its whole point:
    // a miner who took the ladders can look down at the arm instead of being stopped by it).
    { x: 3100, y: 150, w: 300, h: 16, kind: 'ledge', route: 'upper' },
    { x: 3400, y: 150, w: 220, h: 16, kind: 'ledge', route: 'upper' },
    { x: 3620, y: 150, w: 1200, h: 16, kind: 'ledge', route: 'upper' },
    { x: 4820, y: 150, w: 680, h: 16, kind: 'ledge', route: 'upper' },
    { x: 5500, y: 150, w: 1100, h: 16, kind: 'ledge', route: 'upper' },
    { x: 6600, y: 150, w: 1200, h: 16, kind: 'ledge', route: 'upper' },
    { x: 7800, y: 150, w: 1300, h: 16, kind: 'ledge', route: 'upper' },
    // ledges off the drive (same grammar as the v1 gallery)
    { x: 3760, y: 244, w: 150, h: 18, kind: 'ledge' },
    { x: 4380, y: 232, w: 140, h: 18, kind: 'ledge' },
    { x: 5060, y: 248, w: 160, h: 18, kind: 'ledge' },
    { x: 5860, y: 236, w: 150, h: 18, kind: 'ledge' },
    { x: 6780, y: 246, w: 160, h: 18, kind: 'ledge' },
    { x: 7620, y: 232, w: 180, h: 18, kind: 'ledge' },
    { x: 8480, y: 244, w: 160, h: 18, kind: 'ledge' },
    // ---- the vertical landing: the only way down to the spur vault on foot ----
    // A small real service floor at the vault line, joined by ladders both ways.
    { x: 6000, y: SERVICE, w: 900, h: 90, kind: 'floor' },
    { x: 7100, y: SERVICE, w: 700, h: 90, kind: 'floor' },
    // ---- the spur vault: iron under the drive, one gate away ----
    { x: 3600, y: VAULT, w: 5600, h: 120, kind: 'floor' },
    // ---- the east face: rock that ends the arm, above standing height ----
    { x: 9120, y: 180, w: 80, h: 120, kind: 'wall' },
    { x: 9120, y: 300, w: 80, h: 40, kind: 'wall' },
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
    // ---- deep spur: up to the timber route, and down to the spur vault ----
    { id: 'ladder-spur-a', x: 3720, y: 150, bottom: SURFACE },
    { id: 'ladder-spur-b', x: 4760, y: 150, bottom: SURFACE },
    { id: 'ladder-spur-c', x: 5760, y: 150, bottom: SURFACE },
    { id: 'ladder-spur-d', x: 6940, y: 150, bottom: SURFACE },
    { id: 'ladder-spur-e', x: 8260, y: 150, bottom: SURFACE },
    { id: 'ladder-spur-down-w', x: 6060, y: SERVICE, bottom: VAULT },
    { id: 'ladder-spur-down-e', x: 7640, y: SERVICE, bottom: VAULT },
  ];

  const ROOMS = [
    { id: 'entry', name: 'مدخل الطبقة الحديدية', x: 0, y: 0, w: 1240, h: HEIGHT },
    { id: 'gallery', name: 'معرض الطبقة الحديدية', x: 1370, y: 0, w: 1000, h: HEIGHT },
    { id: 'east', name: 'ممر المكبس', x: 2650, y: 0, w: 950, h: HEIGHT },
    { id: 'workshop', name: 'ساحة الآلات الثقيلة', x: 0, y: 340, w: 2590, h: 600 },
    { id: 'vault', name: 'القبو الحديدي', x: 0, y: 940, w: WIDTH, h: 240 },
    { id: 'cache', name: 'المخبأ الخلفي', x: 3000, y: 236, w: 240, h: 104 },
    // ---- deep spur ----
    { id: 'spur-drive', name: 'ذراع المكبس الطويل', x: 3600, y: 0, w: 2400, h: 1180 },
    { id: 'spur-landing', name: 'مهبط الذراع', x: 6000, y: 0, w: 1800, h: 1180 },
    { id: 'spur-face', name: 'واجهة الذراع', x: 7800, y: 0, w: 1400, h: 1180 },
    { id: 'spur-vault', name: 'قبو الذراع', x: 3600, y: 940, w: 5600, h: 240 },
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
    // ---- deep spur: the arm is worked for iron, with a little gold behind the last door ----
    { id: 'spur-shelf-crew', ore: 'iron', x: 4560, y: SURFACE, hardness: 4, amount: 80, tool: 'pickaxe', route: 'spur-drive', crewOnly: true },
    { id: 'spur-iron-1', ore: 'iron', x: 3960, y: SURFACE, hardness: 5, amount: 14, tool: 'pickaxe', route: 'spur-drive' },
    { id: 'spur-iron-2', ore: 'iron', x: 5300, y: SURFACE, hardness: 5, amount: 12, tool: 'pickaxe', route: 'spur-drive' },
    { id: 'spur-iron-3', ore: 'iron', x: 6580, y: SURFACE, hardness: 6, amount: 14, tool: 'pickaxe', route: 'spur-landing' },
    { id: 'spur-gold-1', ore: 'gold', x: 8060, y: SURFACE, hardness: 8, amount: 8, tool: 'drill', route: 'spur-face', requires: 'gate-spur' },
    { id: 'spur-shelf-deep', ore: 'iron', x: 6120, y: VAULT, hardness: 6, amount: 90, tool: 'pickaxe', route: 'spur-vault', crewOnly: true },
    { id: 'spur-iron-deep', ore: 'iron', x: 7420, y: VAULT, hardness: 7, amount: 16, tool: 'pickaxe', route: 'spur-vault', requires: 'gate-spur-vault' },
    { id: 'spur-crystal-deep', ore: 'crystal', x: 8600, y: VAULT, hardness: 9, amount: 6, tool: 'drill', route: 'spur-vault', requires: 'gate-spur-vault' },
  ];

  // Machines on the service deck: press -> conveyor -> cart -> warehouse.
  // `press-1` is the crusher of the layer-two story; it rides the shared drill kind until
  // Phase 6 art direction gives it its own sprite.
  const MACHINES = [
    { id: 'press-1', kind: 'drill', label: 'المكبس الساحق', x: 1230, y: SERVICE, w: 104, h: 96, energy: 6, rateTicks: 240, buffer: 6 },
    { id: 'conveyor-1', kind: 'conveyor', label: 'السير الحديدي', x: 1350, y: SERVICE - 34, w: 620, h: 34, energy: 1, rateTicks: 60, capacity: 8 },
    { id: 'cart-1', kind: 'cart', label: 'عربة الخامات', x: 1980, y: SERVICE - 46, w: 88, h: 46, capacity: 8 },
    { id: 'warehouse-1', kind: 'warehouse', label: 'مخزن الحديد', x: 2230, y: SERVICE, w: 150, h: 110, capacity: 280 },
    // ---- deep spur: the second line lives on the spur landing, fed by its own shelf ----
    // The rules drive exactly one line (by kind), so the stone line above stays the one the
    // simulation runs; these are the deep arm's own machinery and its own silo.
    { id: 'spur-press', kind: 'drill', label: 'مكبس الذراع', x: 6160, y: SERVICE, w: 104, h: 96, energy: 6, rateTicks: 280, buffer: 6 },
    { id: 'spur-conveyor', kind: 'conveyor', label: 'سير الذراع', x: 6280, y: SERVICE - 34, w: 620, h: 34, energy: 1, rateTicks: 60, capacity: 8 },
    { id: 'spur-cart', kind: 'cart', label: 'عربة الذراع', x: 6960, y: SERVICE - 46, w: 88, h: 46, capacity: 8 },
    { id: 'spur-warehouse', kind: 'warehouse', label: 'مخزن الذراع', x: 7380, y: SERVICE, w: 150, h: 110, capacity: 320 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    { id: 'site-mine-a', x: 2060, y: SURFACE, task: 'mine', deposit: 'shelf-crew-iron', label: 'رفّ الحديد الشرقي' },
    { id: 'site-haul-a', x: 1920, y: SERVICE, task: 'haul', deposit: 'vein-iron-3', label: 'نقل الحديد إلى العربة' },
    { id: 'site-operator', x: 1276, y: SERVICE, task: 'operate', machine: 'press-1', label: 'تشغيل المكبس' },
    { id: 'site-repair-press', x: 1302, y: SERVICE, task: 'repair', machine: 'press-1', label: 'ورشة صيانة المكبس' },
    // ---- deep spur: work the spur shelf and its own press ----
    { id: 'site-spur-mine', x: 4560, y: SURFACE, task: 'mine', deposit: 'spur-shelf-crew', label: 'رفّ الذراع الشرقي' },
    { id: 'site-spur-haul', x: 6280, y: SERVICE, task: 'haul', deposit: 'spur-iron-deep', label: 'نقل خام الذراع' },
    { id: 'site-spur-operator', x: 6206, y: SERVICE, task: 'operate', machine: 'spur-press', label: 'تشغيل مكبس الذراع' },
    { id: 'site-spur-repair', x: 6232, y: SERVICE, task: 'repair', machine: 'spur-press', label: 'ورشة صيانة الذراع' },
    { id: 'site-spur-deep', x: 6120, y: VAULT, task: 'mine', deposit: 'spur-shelf-deep', spawnHome: Object.freeze({ x: 1300, y: SURFACE }), label: 'التنقيب في قبو الذراع', requires: 'gate-spur-vault' },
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
    // ---- deep spur: the arm is gated by what has been dug, never by a client flag ----
    // Face door: the far east of the arm, where the gold spur starts (12 iron).
    { id: 'gate-spur', name: 'بوابة واجهة الذراع', x: 7960, y: SURFACE - 180, w: 24, h: 180, requires: { counter: 'iron', min: 12 } },
    // Vault door on the landing: the deep iron shelf and the crystal at the bottom (10 delivered).
    // NOTE: a gate hangs from above and its BOTTOM edge is the floor it seals — so the vault
    // door is anchored to the vault line, not to the service deck 300px above it. (Anchoring
    // it to the deck made a gate in mid-air that a miner walked straight under.)
    { id: 'gate-spur-vault', name: 'بوابة قبو الذراع', x: 7020, y: VAULT - 300, w: 24, h: 300, requires: { counter: 'delivered', min: 10 } },
  ];

  const CHECKPOINTS = [
    { id: 'entry', name: 'نقطة البداية', x: 120, y: SURFACE, room: 'entry', radius: 80 },
    // Base of the lift on the service deck — the first safe stop past the surface.
    { id: 'press-base', name: 'ساحة المكبس', x: 1305, y: SERVICE, room: 'workshop', radius: 70 },
    // West end of the vault, at the foot of ladder-vault-w. Reachable once gate-deep opens.
    { id: 'vault-w', name: 'القبو الغربي', x: 300, y: VAULT, room: 'vault', radius: 70 },
    // Eastern spur, past the gate: the reward stretch with the gold vein.
    { id: 'east-depot', name: 'مستودع المخزن', x: 2870, y: SURFACE, room: 'east', radius: 70 },
    // ---- deep spur: one way point per leg of the arm ----
    { id: 'spur-entry', name: 'مدخل الذراع', x: 3680, y: SURFACE, room: 'spur-drive', radius: 80 },
    { id: 'spur-mid', name: 'منتصف الذراع', x: 5200, y: SURFACE, room: 'spur-drive', radius: 90 },
    { id: 'spur-landing', name: 'مهبط الذراع', x: 6400, y: SURFACE, room: 'spur-landing', radius: 90 },
    { id: 'spur-vault-w', name: 'قبو الذراع الغربي', x: 6060, y: VAULT, room: 'spur-vault', radius: 80 },
    { id: 'spur-face', name: 'واجهة الذراع', x: 7900, y: SURFACE, room: 'spur-face', radius: 90 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء العربة' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2305, y: SERVICE, label: 'لوحة المخزن' },
    { id: 'press-panel', kind: 'machine', x: 1278, y: SERVICE, label: 'لوحة المكبس' },
    // ---- deep spur ----
    { id: 'spur-warehouse-panel', kind: 'warehouse', x: 7455, y: SERVICE, label: 'لوحة مخزن الذراع' },
    { id: 'spur-press-panel', kind: 'machine', x: 6208, y: SERVICE, label: 'لوحة مكبس الذراع' },
    { id: 'spur-deep-panel', kind: 'warehouse', x: 6120, y: VAULT, label: 'لوحة قبو الذراع' },
  ];

  const SECRETS = [
    { id: 'cache-press', name: 'المخبأ الخلفي', x: 3050, y: 236, label: 'شقّ خلف دعامات المكبس', radius: 90 },
    { id: 'cache-west', name: 'صندوق الصاروخات', x: 480, y: 150, label: 'نسيه عمّال الطبقة الأولى', radius: 80 },
    { id: 'map-vault', name: 'خريطة القبو', x: 640, y: VAULT, label: 'لوحة الطبقة الحديدية', radius: 90 },
    // ---- deep spur: discovery only, never ore ----
    { id: 'spur-cache-bridge', name: 'صندوق العوارض', x: 4380, y: 232, label: 'بين عوارض الذراع', radius: 80 },
    { id: 'spur-cache-plaque', name: 'لوحة المكبس الأول', x: 5500, y: 150, label: 'على عارضة الذراع العليا', radius: 80 },
    { id: 'spur-cache-lamp', name: 'مصباح المهبط', x: 8260, y: 150, label: 'نسيه عامل الواجهة', radius: 80 },
    { id: 'spur-cache-map', name: 'خريطة الذراع', x: 6060, y: VAULT, label: 'منقوشة على صخر القبو', radius: 90 },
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

  /**
   * Map legacy saves onto this geometry (see the header: never guess).
   *
   * v1 -> v2 only *added* rock east of 3520 and removed the wall there, so every v1 position
   * is still valid ground. The one thing that changed meaning is the far east: a player who
   * was standing past the gate in v1 was standing in a 120px pocket that is now the mouth of
   * a much longer arm — that position is still open deck, so it is kept as-is.
   *
   * Returns a snapshot the current map can hydrate, or null when it cannot be placed
   * honestly. The caller must treat null as "no usable save".
   */
  function upgrade(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return null;
    if (snapshot.mapId !== undefined && snapshot.mapId !== MAP.id) return null;
    const version = Number(snapshot.mapVersion);
    if (!Number.isFinite(version) || version < 1) return null;
    // Already current: hand it back untouched (hydrate does the clamping).
    if (version === VERSION) return snapshot;
    if (version > VERSION) return null;   // written by a newer world than this one
    const player = snapshot.player && typeof snapshot.player === 'object' ? snapshot.player : null;
    if (player) {
      const x = Number(player.x);
      // A body 24px wide: anything that does not fit on this map cannot be placed at all.
      if (!Number.isFinite(x) || x < 0 || x > WIDTH - 24) return null;
      const feet = Number(player.y) + 40;
      if (!Number.isFinite(feet)) return null;
      // Keep the save only if its feet are on a floor this map still declares.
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
    upgrade,
  });
});
