/* Stone Mine world geometry, authored as data.
 *
 * DEEP EXPANSION (v2): the old east wall used to end the world at 3320 and the whole
 * mine was one 3400px gallery you stood in front of. The world now continues east of it:
 * the east gate is the door into a long walk (the flooded gallery), a second lift plaza,
 * a drowned half with a crystal cave, and a bottom level under all of it. Nothing that
 * shipped before this expansion moved: every platform, ladder, vein, machine, gate,
 * checkpoint and secret keeps its exact coordinates, and only new geometry was appended.
 * The one replacement is the barrier itself — the gate now *is* the east wall.
 *
 * Coordinates are WORLD PIXELS with y growing downward; the origin is the top-left
 * of the mine, not of the screen. Nothing here depends on a viewport: the renderer
 * and the camera both read this object and know nothing about CSS.
 *
 * Layout follows the approved reference: a horizontal gallery with a lower service
 * deck (machinery and conveyor), an upper timber walkway reached by ladders, a
 * passenger lift joining all three levels, a vault that opens on a mission gate,
 * and one optional discovery chamber behind a cracked wall.
 *
 * This module is pure data + pure queries. It never mutates its own definition and
 * never touches the economy: the server owns every resource value.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StoneMineMap = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 2;
  // Deep expansion: a walkable mine, not a backdrop. The first 3400px are the original
  // gallery; everything east of it is new rock.
  const WIDTH = 12000;
  const HEIGHT = 1500;
  const SURFACE = 340;   // gallery floor: feet stand here
  const SERVICE = 640;   // lower deck floor: machinery and conveyor
  const VAULT = 940;     // deepest floor of the old gallery: the sealed vault
  const DEEP = 1240;     // bottom level under the new half (reachable by lift or ladder)

  // Solid collision boxes. "floor" boxes are full solids; "ledge" boxes are one-way
  // (land on top, jump through from below); "shaft" boxes are drawing markers only.
  //
  // Geometry note (a real bug was fixed here): both shafts used to carry a solid box from
  // y=200 down to the deck, nominally a "header". Because the box was flush with the floor
  // it behaved as a wall across the whole shaft: the lift could not be boarded and the east
  // gallery was sealed. Shafts are now open air. Vertical travel is the lift plus five
  // ladders, and the one true hole — the service-deck gap at 2530..2590 — is a real fall
  // to the vault, not a decoration.
  const PLATFORMS = [
    // ---- gallery (surface): ONE continuous deck, end to end ----
    // (Splitting the deck into boxes around the lift dock left 8px seams where a walker
    // had no support; the dock is handled by levelOf() instead, see below.)
    { x: 0, y: SURFACE, w: 3400, h: 90, kind: 'floor' },
    // The east end wall of v1 used to stand here (3320..3400) and it is gone: that rock is
    // the doorway now. `gate-east` at 3300 is the only thing that ever seals this gallery,
    // and past it the deck keeps going east (see the deep expansion below).

    // ---- shafts: drawing markers only, never solids ----
    // Both shafts used to carry a solid "header" box flush with the floor. Because it sat
    // at floor level it behaved as a wall straight across the shaft: the lift could not be
    // boarded and the east gallery was sealed off. A shaft is open air.
    { x: 1240, y: 200, w: 130, h: 140, kind: 'lift-shaft' },
    { x: 2530, y: 200, w: 60, h: 140, kind: 'drop-shaft' },

    // ---- gallery ledges (optional exploration) ----
    { x: 300, y: 250, w: 150, h: 18, kind: 'ledge' },
    { x: 620, y: 232, w: 120, h: 18, kind: 'ledge' },
    { x: 1620, y: 246, w: 150, h: 18, kind: 'ledge' },
    { x: 2020, y: 232, w: 140, h: 18, kind: 'ledge' },
    { x: 2410, y: 244, w: 120, h: 18, kind: 'ledge' },
    { x: 2860, y: 236, w: 150, h: 18, kind: 'ledge' },

    // ---- upper timber walkway: reached only by ladders ----
    { x: 180, y: 150, w: 700, h: 16, kind: 'ledge', route: 'upper' },
    { x: 1500, y: 150, w: 560, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2760, y: 150, w: 420, h: 16, kind: 'ledge', route: 'upper' },
    // Slice C — the walkway becomes one continuous high route end to end (two timber
    // bridges over the shaft and the crane zone). Walking it is the mine's best seat.
    { x: 880, y: 150, w: 620, h: 16, kind: 'ledge', route: 'upper' },
    { x: 2060, y: 150, w: 700, h: 16, kind: 'ledge', route: 'upper' },

    // ---- lower service deck: the 60px gap at 2530 is a real hole down to the vault ----
    { x: 0, y: SERVICE, w: 2530, h: 90, kind: 'floor' },
    { x: 2590, y: SERVICE, w: 810, h: 90, kind: 'floor' },

    // ---- vault level ----
    { x: 0, y: VAULT, w: 3400, h: 120, kind: 'floor' },

    // ================= DEEP EXPANSION — everything below is new rock =================
    // The old east wall (3320..3400) is gone: the east gate at 3300 is the only thing that
    // seals the gallery, and past it the deck keeps going. Walking it is the point.
    // ---- the long gallery: the old deck continues past the gate, straight into the
    //      new rock (no seam, no step: a miner walks through the open gate and keeps going).
    { x: 3400, y: SURFACE, w: 3600, h: 90, kind: 'floor' },
    { x: 7000, y: SURFACE, w: 300, h: 90, kind: 'floor' },
    // upper timber route across the new gallery, reached only by the new ladders
    { x: 3180, y: 150, w: 420, h: 16, kind: 'ledge', route: 'upper' },
    { x: 3600, y: 150, w: 880, h: 16, kind: 'ledge', route: 'upper' },
    { x: 4480, y: 150, w: 700, h: 16, kind: 'ledge', route: 'upper' },
    { x: 5180, y: 150, w: 740, h: 16, kind: 'ledge', route: 'upper' },
    { x: 5920, y: 150, w: 1000, h: 16, kind: 'ledge', route: 'upper' },
    // gallery ledges (optional exploration, same grammar as the original six)
    { x: 3980, y: 238, w: 150, h: 18, kind: 'ledge' },
    { x: 4540, y: 226, w: 140, h: 18, kind: 'ledge' },
    { x: 5220, y: 244, w: 160, h: 18, kind: 'ledge' },
    { x: 5980, y: 232, w: 150, h: 18, kind: 'ledge' },
    { x: 6620, y: 246, w: 150, h: 18, kind: 'ledge' },
    // service deck continues under the new gallery (machinery, conveyor, second plaza)
    // Stops at 7890, where the drowned deck below takes over: these two spans used to overlap
    // across 7300..7890, so one floor carried two different 90px bodies in the same place.
    { x: 3400, y: SERVICE, w: 3890, h: 90, kind: 'floor' },
    // the deep hall's ceiling opening: open air, a drawing marker, never a solid
    { x: 6320, y: 200, w: 130, h: 140, kind: 'drop-shaft' },

    // ---- drowned gallery: 7300 -> 12000, the east half of the walk ----
    { x: 7300, y: SURFACE, w: 4700, h: 90, kind: 'floor' },
    { x: 6920, y: 150, w: 1280, h: 16, kind: 'ledge', route: 'upper' },
    { x: 8200, y: 150, w: 960, h: 16, kind: 'ledge', route: 'upper' },
    { x: 9160, y: 150, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 10060, y: 150, w: 900, h: 16, kind: 'ledge', route: 'upper' },
    { x: 10960, y: 150, w: 940, h: 16, kind: 'ledge', route: 'upper' },
    { x: 7660, y: 238, w: 150, h: 18, kind: 'ledge' },
    { x: 8360, y: 228, w: 140, h: 18, kind: 'ledge' },
    { x: 9080, y: 248, w: 160, h: 18, kind: 'ledge' },
    { x: 9860, y: 232, w: 150, h: 18, kind: 'ledge' },
    { x: 10640, y: 246, w: 160, h: 18, kind: 'ledge' },
    { x: 11400, y: 236, w: 180, h: 18, kind: 'ledge' },
    // drowned service deck (broken twice by real falls, like the original one)
    { x: 7300, y: SERVICE, w: 1900, h: 90, kind: 'floor' },
    { x: 9260, y: SERVICE, w: 2740, h: 90, kind: 'floor' },
    { x: 8280, y: 200, w: 60, h: 140, kind: 'drop-shaft' },
    // the bottom level: under both halves of the new mine
    { x: 3400, y: DEEP, w: 8600, h: 140, kind: 'floor' },
    // vault level of the new half (a gallery above the bottom, under the flooded deck)
    { x: 7300, y: VAULT, w: 4700, h: 120, kind: 'floor' },

    // ---- east end: the rock face that ends the world ----
    { x: 11900, y: 180, w: 100, h: 120, kind: 'wall' },
    { x: 11900, y: 300, w: 100, h: 40, kind: 'wall' },
  ];

  // The lift column occupies x 1240..1370 on every level. Its stops are the three
  // floors; the cabin floor is a platform while docked (the lift rules own that).
  const LIFT = {
    id: 'lift-main',
    x: 1240,
    w: 130,
    h: 18,
    speed: 118,
    stops: [SURFACE, SERVICE, VAULT],
    start: SURFACE,
  };

  // Passenger cart rail on the gallery deck — the horizontal counterpart of the lift.
  // Three stops: the entrance, the lift plaza (east of the cabin, doorway stays clear),
  // and the eastern end before the sealed gate. The cart is a flatbed the miner stands
  // on; it has no cargo duty of its own (the ore cart owns that).
  // ---- Phase 4 Slice B: the east-gallery collapse («انهيار المعرض») ----
  // Scripted beat, deterministic like the drill seize: once the east gate opens (6 copper)
  // the gallery ceiling gives way and a scout goes down behind a rubble plug. The rubble is
  // a real world body (blocks the gallery until mined through) and the dust beyond it is a
  // real hazard (lingering exposure overcomes the miner). One incident at a time: while the
  // seize is unresolved, the collapse waits.
  //
  // The plug is a FACE, not a single box: `segments` describes each block of rock
  // (position, size and how many hits it takes). `rubble` stays as the face's envelope so
  // every existing reader — the renderer's dust zone, the worker's position, the tests —
  // keeps a stable identity. A segment at 0 hp is gone; the passage opens when the last
  // one falls. Adding a segment is a data edit, not a rule edit.
  const ROCKFALL = {
    id: 'rockfall-1',
    title: 'انهيار صخري',
    // Envelope = the whole face (segment spans are inside it, never past it).
    rubble: { x: 3010, y: SURFACE, w: 94, h: 96, hp: 4, ticksPerHit: 20 },
    // Four blocks, four swings: the pooled hp stays 4 (the face's total is what the old
    // plug's was), so every existing rule, save and test reads the same number as before.
    segments: [
      { id: 'plug-west', x: 3010, y: SURFACE, w: 24, h: 96, hp: 1, ticksPerHit: 20 },
      { id: 'plug-mid-w', x: 3034, y: SURFACE, w: 24, h: 96, hp: 1, ticksPerHit: 20 },
      { id: 'plug-mid-e', x: 3058, y: SURFACE, w: 24, h: 96, hp: 1, ticksPerHit: 20 },
      { id: 'plug-east', x: 3082, y: SURFACE, w: 22, h: 96, hp: 1, ticksPerHit: 20 },
    ],
    // The dust line is a BAND, not "everything east of x": with a 12000px world, a one-sided
    // zone would have poisoned the whole new usable half. `w` is bounded and the rules clamp
    // exposure to it (the original 2880..3400 stretch plus the collapse itself).
    dust: { x: 2880, w: 520, grace: 240, decay: 3 },   // exposure ticks (4s at 60Hz) tolerated while pending
    worker: { id: 'stranded-scout', name: 'فواز', x: 3120, y: SURFACE },
  };

  const RAIL = {
    id: 'gallery-rail',
    x: 140,
    w: 3100,
    y: SURFACE,
    stops: [160, 1500, 3230],
    start: 160,
    speed: 240,          // px/s — quicker than running, never a teleport
  };

  // Ladder rails. x is the rail's left edge; the shared motion kernel aligns the
  // player's centre to rail.x + 14, and the climb ends at `y` (the ledge top).
  const LADDERS = [
    { id: 'ladder-gallery-w', x: 470, y: 150, bottom: SURFACE },
    { id: 'ladder-gallery-e', x: 1720, y: 150, bottom: SURFACE },
    { id: 'ladder-vault-w', x: 240, y: SERVICE, bottom: VAULT },
    { id: 'ladder-vault-e', x: 2400, y: SERVICE, bottom: VAULT },
    { id: 'ladder-surface-e', x: 2990, y: 150, bottom: SURFACE },
    // ---- deep expansion ----
    { id: 'ladder-deep-a', x: 3900, y: 150, bottom: SURFACE },
    { id: 'ladder-deep-b', x: 4700, y: 150, bottom: SURFACE },
    { id: 'ladder-deep-c', x: 5500, y: 150, bottom: SURFACE },
    { id: 'ladder-deep-d', x: 6600, y: 150, bottom: SURFACE },
    { id: 'ladder-deep-e', x: 7550, y: 150, bottom: SURFACE },
    { id: 'ladder-deep-f', x: 8800, y: 150, bottom: SURFACE },
    { id: 'ladder-deep-g', x: 10300, y: 150, bottom: SURFACE },
    { id: 'ladder-deep-h', x: 11400, y: 150, bottom: SURFACE },
    // vertical connections between the new floors (service <-> vault <-> bottom)
    { id: 'ladder-deep-service-w', x: 4100, y: SERVICE, bottom: DEEP },
    { id: 'ladder-deep-service-e', x: 7600, y: SERVICE, bottom: DEEP },
    { id: 'ladder-deep-service-f', x: 9500, y: SERVICE, bottom: DEEP },

    { id: 'ladder-deep-vault-w', x: 7400, y: VAULT, bottom: DEEP },
    { id: 'ladder-deep-vault-e', x: 11500, y: VAULT, bottom: DEEP },
  ];

  const ROOMS = [
    { id: 'entry', name: 'مدخل المنجم', x: 0, y: 0, w: 1240, h: HEIGHT },
    { id: 'gallery', name: 'معرض التعدين', x: 1370, y: 0, w: 960, h: HEIGHT },
    { id: 'east', name: 'الممر الشرقي', x: 2590, y: 0, w: 810, h: 740 },
    { id: 'workshop', name: 'سطح الآلات', x: 0, y: 340, w: 2530, h: 600 },
    { id: 'vault', name: 'القبو المسدود', x: 0, y: 940, w: 2560, h: 240 },
    { id: 'sanctuary', name: 'منجم العزلة', x: 2560, y: 740, w: 840, h: 440 },
    { id: 'cache', name: 'المخبأ الجانبي', x: 3080, y: 236, w: 240, h: 104 },
    // ---- deep expansion ----
    { id: 'deep-gallery', name: 'المعرض الطويل', x: 3700, y: 0, w: 3600, h: DEEP },
    { id: 'deep-plaza', name: 'ساحة المصعد العميق', x: 6300, y: 0, w: 700, h: DEEP },
    { id: 'flooded', name: 'المعرض المغمور', x: 7300, y: 0, w: 2100, h: DEEP },
    { id: 'crystal-cave', name: 'كهف البلور', x: 9400, y: 0, w: 2600, h: DEEP },
    { id: 'bottom', name: 'قاع المنجم', x: 3700, y: DEEP, w: 8300, h: 260 },
  ];

  // Ore veins: fixed identities, world positions and server-side amounts.
  // `amount` is the *server ceiling* for a full vein; the client never sends it.
  // `y` is the vein's base (it sits on the floor at that height).
  const DEPOSITS = [
    // A worker-only shelf: low grade, large reserve, no reward ceiling to farm because it
    // feeds the machines rather than the player's bag.
    { id: 'shelf-crew-1', ore: 'copper', x: 2130, y: SURFACE, hardness: 2, amount: 60, tool: 'pickaxe', route: 'gallery', crewOnly: true },
    { id: 'vein-copper-1', ore: 'copper', x: 900,  y: SURFACE, hardness: 3, amount: 12, tool: 'pickaxe', route: 'gallery' },
    { id: 'vein-copper-2', ore: 'copper', x: 1560, y: SURFACE, hardness: 3, amount: 14, tool: 'pickaxe', route: 'gallery' },
    { id: 'vein-iron-1',   ore: 'iron',   x: 2260, y: SURFACE, hardness: 5, amount: 10, tool: 'pickaxe', route: 'gallery' },
    { id: 'vein-iron-2',   ore: 'iron',   x: 1120, y: SERVICE, hardness: 5, amount: 12, tool: 'pickaxe', route: 'service' },
    { id: 'vein-gold-1',   ore: 'gold',   x: 3100, y: SURFACE, hardness: 7, amount: 8,  tool: 'drill',   route: 'east',  requires: 'gate-east' },
    { id: 'vein-crystal-1',ore: 'crystal',x: 1860, y: SERVICE, hardness: 8, amount: 6,  tool: 'drill',   route: 'service', requires: 'gate-deep' },
    // Deep secluded chamber at the eastern end of the vault: accessible to the miner, crew, and drill robot.
    { id: 'shelf-isolated-1', ore: 'gold', x: 2740, y: VAULT, hardness: 6, amount: 140, tool: 'pickaxe', route: 'sanctuary', crewOnly: true, sanctuary: true },
    { id: 'vein-isolated-1',  ore: 'gold', x: 2940, y: VAULT, hardness: 6, amount: 18,  tool: 'pickaxe', route: 'sanctuary', sanctuary: true },
    // ---- deep expansion: the walk is what makes these veins worth the trip ----
    // Crew shelves (machines, not the bag) and player veins with real spacing between them.
    { id: 'deep-shelf-w', ore: 'copper', x: 4380, y: SURFACE, hardness: 2, amount: 90, tool: 'pickaxe', route: 'deep-gallery', crewOnly: true },
    { id: 'deep-shelf-e', ore: 'iron', x: 10380, y: SURFACE, hardness: 3, amount: 90, tool: 'pickaxe', route: 'crystal-cave', crewOnly: true },
    { id: 'deep-copper-1', ore: 'copper', x: 3900, y: SURFACE, hardness: 3, amount: 14, tool: 'pickaxe', route: 'deep-gallery' },
    { id: 'deep-copper-2', ore: 'copper', x: 4980, y: SURFACE, hardness: 3, amount: 14, tool: 'pickaxe', route: 'deep-gallery' },
    { id: 'deep-iron-1', ore: 'iron', x: 5620, y: SURFACE, hardness: 5, amount: 12, tool: 'pickaxe', route: 'deep-gallery' },
    { id: 'deep-iron-2', ore: 'iron', x: 6900, y: SURFACE, hardness: 5, amount: 12, tool: 'pickaxe', route: 'deep-plaza' },
    { id: 'deep-gold-1', ore: 'gold', x: 6200, y: SERVICE, hardness: 6, amount: 10, tool: 'drill', route: 'deep-plaza' },
    { id: 'deep-gold-2', ore: 'gold', x: 7900, y: SURFACE, hardness: 7, amount: 8, tool: 'drill', route: 'flooded', requires: 'deep-gate-flooded' },
    { id: 'deep-crystal-1', ore: 'crystal', x: 9500, y: SURFACE, hardness: 8, amount: 6, tool: 'drill', route: 'crystal-cave', requires: 'deep-gate-flooded' },
    { id: 'deep-crystal-2', ore: 'crystal', x: 11280, y: SURFACE, hardness: 8, amount: 7, tool: 'drill', route: 'crystal-cave', requires: 'deep-gate-crystal' },
    // The bottom: the deepest, cheapest-to-stand-at ore in the world, behind the last gate.
    { id: 'deep-gold-3', ore: 'gold', x: 8600, y: DEEP, hardness: 9, amount: 16, tool: 'drill', route: 'bottom', requires: 'deep-gate-bottom' },
    { id: 'deep-crystal-3', ore: 'crystal', x: 11480, y: DEEP, hardness: 9, amount: 16, tool: 'drill', route: 'bottom', requires: 'deep-gate-bottom' },
  ];

  // Machines on the service deck: the approved production chain
  // deposit -> drill -> conveyor -> cart -> warehouse.
  const MACHINES = [
    { id: 'drill-1', kind: 'drill', x: 1180, y: SERVICE, w: 96, h: 84, energy: 4, rateTicks: 240, buffer: 6 },
    { id: 'conveyor-1', kind: 'conveyor', x: 1290, y: SERVICE - 34, w: 620, h: 34, energy: 1, rateTicks: 60, capacity: 8 },
    { id: 'cart-1', kind: 'cart', x: 1930, y: SERVICE - 46, w: 88, h: 46, capacity: 8 },
    { id: 'warehouse-1', kind: 'warehouse', x: 2180, y: SERVICE, w: 150, h: 110, capacity: 240 },
    // ---- deep expansion: a second line, fed by the deep shelves ----
    { id: 'deep-drill-1', kind: 'drill', x: 6040, y: SERVICE, w: 96, h: 84, energy: 5, rateTicks: 260, buffer: 6 },
    { id: 'deep-conveyor-1', kind: 'conveyor', x: 6160, y: SERVICE - 34, w: 2600, h: 34, energy: 1, rateTicks: 60, capacity: 10 },
    { id: 'deep-cart-1', kind: 'cart', x: 8900, y: SERVICE - 46, w: 88, h: 46, capacity: 10 },
    { id: 'deep-warehouse-1', kind: 'warehouse', x: 10100, y: SERVICE, w: 170, h: 110, capacity: 480 },
  ];

  // Where a worker can stand and what they may be sent to do.
  const CREW_SITES = [
    // The crew works the low-grade shelf on the solid east block, not the player's main
    // gallery veins: a dispatched worker must never consume the vein the player is mining.
    { id: 'site-mine-a', x: 2130, y: SURFACE, task: 'mine', deposit: 'shelf-crew-1', label: 'رفّ الخام الشرقي' },
    { id: 'site-haul-a', x: 1880, y: SERVICE, task: 'haul', deposit: 'vein-iron-2', label: 'نقل الخام إلى العربة' },
    { id: 'site-operator', x: 1226, y: SERVICE, task: 'operate', machine: 'drill-1', label: 'تشغيل الحفارة' },
    { id: 'site-repair-drill', x: 1252, y: SERVICE, task: 'repair', machine: 'drill-1', label: 'ورشة صيانة الحفارة' },
    { id: 'site-isolated-mine', x: 2740, y: VAULT, task: 'mine', deposit: 'shelf-isolated-1', spawnHome: Object.freeze({ x: 1180, y: SURFACE }), label: 'التنقيب في منجم العزلة' },
    // ---- deep expansion ----
    { id: 'site-deep-mine-w', x: 4380, y: SURFACE, task: 'mine', deposit: 'deep-shelf-w', label: 'رفّ الخام الغربي' },
    { id: 'site-deep-mine-e', x: 10380, y: SURFACE, task: 'mine', deposit: 'deep-shelf-e', label: 'رفّ الخام الشرقي' },
    { id: 'site-deep-haul-a', x: 6180, y: SERVICE, task: 'haul', deposit: 'deep-gold-1', label: 'نقل خام المسار العميق' },
    { id: 'site-deep-operator', x: 6086, y: SERVICE, task: 'operate', machine: 'deep-drill-1', label: 'تشغيل حفارة الأعماق' },
    { id: 'site-deep-repair', x: 6112, y: SERVICE, task: 'repair', machine: 'deep-drill-1', label: 'صيانة حفارة الأعماق' },
    { id: 'site-deep-bottom', x: 8600, y: DEEP, task: 'mine', deposit: 'deep-gold-3', spawnHome: Object.freeze({ x: 6400, y: SURFACE }), label: 'التنقيب في القاع', requires: 'deep-gate-bottom' },
  ];

  // Robot dock: the charging and maintenance bay on the service deck, in the free slot
  // between the cart stop and the warehouse. Robots charge here (battery) and are
  // serviced here; the pad plate doubles as a charging pole in the renderer.
  // Placed within reach of every service site by design (assignment enforces radius).
  const ROBOT_DOCK = { id: 'robot-dock', x: 2028, y: SERVICE, w: 96, h: 78, label: 'رصيف الروبوتات' };
  // A second pad out east, so the deep robots have a home that is not the old deck.
  const ROBOT_DOCK_DEEP = { id: 'robot-dock-deep', x: 9410, y: SERVICE, w: 96, h: 78, label: 'رصيف روبوتات الأعماق' };

  // Robot roster. Each robot is bound to one allowed job; assignment enforces it.
  // `home` is where it charges; `radius` is the maximum distance from home to a site
  // it may be assigned to (level adds +140px per level above 1). Battery and wear are
  // simulation state (server-owned).
  const ROBOTS = [
    { id: 'robot-1', kind: 'drill-assist', label: 'روبوت الحفر', allowed: Object.freeze(['mine']), home: Object.freeze({ x: 2038, y: SERVICE }), radius: 900 },
    { id: 'robot-2', kind: 'hauler', label: 'روبوت النقل', allowed: Object.freeze(['haul']), home: Object.freeze({ x: 2068, y: SERVICE }), radius: 900 },
    { id: 'robot-3', kind: 'mechanic-bot', label: 'روبوت الصيانة', allowed: Object.freeze(['repair']), home: Object.freeze({ x: 2098, y: SERVICE }), radius: 900 },
    // Phase 7 note: the deep half deliberately ships NO extra robots. A wider mine must
    // not become free extra labour — the same three units serve it, and their radius keeps
    // them (and their cost) exactly where they were.
  ];

  // Sealed passages: world objects that block movement until the gate opens.
  const GATES = [
    { id: 'gate-east', name: 'بوابة الممر الشرقي', x: 3300, y: 180, w: 24, h: 160, requires: { objective: 'mine-copper' } },
    { id: 'gate-deep', name: 'بوابة القبو', x: 2460, y: SERVICE - 300, w: 24, h: 300, requires: { objective: 'deliver-ore' } },
    // ---- deep expansion: the walk is gated by what the miner has already dug ----
    // The old east gate is now the door to the whole new world (mine-copper, unchanged).
    // These three sit further along it, each on a counter the server already keeps, so no
    // new server field and no client flag can open them.
    { id: 'deep-gate-flooded', name: 'بوابة المعرض المغمور', x: 7260, y: SURFACE - 180, w: 24, h: 180, requires: { counter: 'iron', min: 6 } },
    { id: 'deep-gate-crystal', name: 'بوابة كهف البلور', x: 9380, y: SURFACE - 180, w: 24, h: 180, requires: { counter: 'crystal', min: 5 } },
    { id: 'deep-gate-bottom', name: 'بوابة القاع', x: 6200, y: DEEP - 260, w: 24, h: 260, requires: { counter: 'delivered', min: 12 } },
  ];

  // Checkpoint markers. `entry` is the old single save; the rest are way points a returning
  // miner resumes from. Activation is proximity (like secrets) and rides the same
  // server-validated snapshot, so progress is account-scoped. No rewards, no commands.
  const CHECKPOINTS = [
    { id: 'entry', name: 'نقطة البداية', x: 120, y: SURFACE, room: 'entry', radius: 80 },
    // Base of the lift on the service deck — the first safe stop past the surface.
    { id: 'lift-base', name: 'ساحة المصعد', x: 1305, y: SERVICE, room: 'workshop', radius: 70 },
    // West end of the vault, at the foot of ladder-vault-w. Reachable once gate-deep opens.
    { id: 'vault-w', name: 'القبو الغربي', x: 240, y: VAULT, room: 'vault', radius: 70 },
    // East gallery, before the dust line: a safe return point for the rescue chain.
    { id: 'east-depot', name: 'مستودع الممر الشرقي', x: 2660, y: SURFACE, room: 'east', radius: 70 },
    // ---- deep expansion: one way point per leg of the new walk ----
    { id: 'deep-gallery', name: 'منتصف المعرض الطويل', x: 5200, y: SURFACE, room: 'deep-gallery', radius: 90 },
    { id: 'deep-plaza', name: 'ساحة المصعد العميق', x: 6385, y: SURFACE, room: 'deep-plaza', radius: 90 },
    { id: 'flooded-line', name: 'خط الغرق', x: 7390, y: SURFACE, room: 'flooded', radius: 90 },
    { id: 'crystal-cave', name: 'مدخل كهف البلور', x: 9460, y: SURFACE, room: 'crystal-cave', radius: 90 },
    { id: 'bottom-w', name: 'قاع المنجم الغربي', x: 6300, y: DEEP, room: 'bottom', radius: 90 },
  ];

  const INTERACTABLES = [
    { id: 'lift-call', kind: 'lift', x: LIFT.x + LIFT.w / 2, y: SURFACE, label: 'نداء المصعد' },
    { id: 'cart-call', kind: 'cart', x: RAIL.stops[1], y: SURFACE, label: 'نداء العربة' },
    { id: 'warehouse-panel', kind: 'warehouse', x: 2255, y: SERVICE, label: 'لوحة المخزن' },
    { id: 'drill-panel', kind: 'machine', x: 1228, y: SERVICE, label: 'لوحة الحفارة' },
    // ---- deep expansion ----
    { id: 'deep-drill-panel', kind: 'machine', x: 6088, y: SERVICE, label: 'لوحة حفارة الأعماق' },
    { id: 'deep-warehouse-panel', kind: 'warehouse', x: 10185, y: SERVICE, label: 'لوحة مخزن الأعماق' },
  ];

  // Optional discoveries: found by walking up to them and pressing interact. They grant
  // no resources; they record a discovery flag the server persists.
  const SECRETS = [
    { id: 'cache-side', name: 'المخبأ الجانبي', x: 3170, y: 236, label: 'شقّ في الجدار الشرقي', radius: 90 },
    // Slice C — three new finds along the new high route and down in the vault.
    { id: 'cache-west', name: 'صندوق العوارض', x: 500, y: 150, label: 'بين العوارض القديمة', radius: 80 },
    { id: 'cache-east', name: 'كيس الحبال', x: 2970, y: 150, label: 'نسيه عمّال السقف', radius: 80 },
    { id: 'map-vault', name: 'خريطة المنجم', x: 620, y: VAULT, label: 'لوحة القبو المفقودة', radius: 90 },
    // ---- deep expansion: rewards are discovery only, never ore ----
    { id: 'deep-cache-bridge', name: 'صندوق الجسر', x: 3980, y: 238, label: 'بين عوارض الجسر الخشبي', radius: 80 },
    { id: 'deep-cache-plaque', name: 'لوحة الفريق الأول', x: 5920, y: 150, label: 'على عارضة الممر العلوي', radius: 80 },
    { id: 'deep-cache-well', name: 'بئر المسّاحين', x: 7550, y: 150, label: 'بئر قديم خلف السلم', radius: 90 },
    { id: 'deep-cache-water', name: 'صندوق الغوّاص', x: 10640, y: 246, label: 'غارق في المعرض المغمور', radius: 90 },
    { id: 'deep-cache-vein', name: 'خريطة العرق الأعمق', x: 11480, y: DEEP - 60, label: 'منقوشة على صخر القاع', radius: 90 },
  ];

  const MISSION = {
    id: 'stone-1',
    title: 'أول حمولة',
    steps: [
      { id: 'mine', label: 'استخرج 6 نحاس من العروق', counter: 'copper', target: 6 },
      { id: 'assign', label: 'كلّف عاملًا بمهمة في المنجم', counter: 'assigned', target: 1 },
      { id: 'machine', label: 'شغّل الحفارة والسير الناقل', counter: 'machinesOn', target: 2 },
      { id: 'deliver', label: 'سلّم 8 خامات إلى المخزن', counter: 'delivered', target: 8 },
    ],
  };

  const SPAWN = { x: CHECKPOINTS[0].x, y: SURFACE };

  const all = (list, id) => list.find((item) => item.id === id) || null;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  /**
   * Carry a save forward when this world grows (Phase 7: 5000 -> 12000, the deep floors).
   *
   * The stone layer is the FIRST world that was widened, and it shipped without this hook:
   * `safeSnapshot` refuses a snapshot whose `mapVersion` it does not recognise unless the map
   * can place it, so a v1 save would have been dropped on deploy while the five later worlds
   * all kept theirs. Every world now answers the same question the same way.
   *
   * Returns a snapshot this geometry can hydrate, or null when the save cannot be placed
   * honestly — the server then starts a genuinely new session instead of dropping progress.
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
  // Veins are *targets*, not walls. An earlier version registered every un-mined vein as a
  // 36x40 solid, which let a single vein seal a gallery: the miner could not walk past the
  // rock they were about to mine. Mining reach is checked by `depositInReach`, so the vein
  // does not need to be a collision body at all.
  function collisionFor(map, openGates) {
    const open = new Set(openGates || []);
    // `kind` is carried through on purpose: the tests and the renderer both need to tell
    // a wall from a floor, and the shared motion kernel ignores unknown fields.
    // 'shaft' is a visual marker (open air with a lit rim), never a solid.
    // `route` is carried through on floors as well: the shared motion kernel treats
    // `route:'upper'` geometry as the persistent-support band, and the surface floor must
    // not be one — otherwise a miner standing on a crossing ledge is pinned there forever.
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
      id: 'stone-mine',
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
    id: 'stone-mine',
    version: VERSION,
    name: 'المنجم الحجري',
    subtitle: 'الطبقة الأولى',
    width: WIDTH,
    height: HEIGHT,
    levels: Object.freeze({ surface: SURFACE, service: SERVICE, vault: VAULT, deep: DEEP }),
    spawn: Object.freeze(SPAWN),
    platforms: Object.freeze(PLATFORMS.map(Object.freeze)),
    ladders: Object.freeze(LADDERS.map(Object.freeze)),
    lift: Object.freeze(LIFT),
    rail: Object.freeze(RAIL),
    // Phase 7 deliberately ships ONE lift and ONE rail: the rules drive exactly one of
    // each, and a second decorative cabin that could not be boarded would be a lie. The
    // deep half is crossed on foot and by the tested ladders below.
    rockfall: Object.freeze(ROCKFALL),
    rooms: Object.freeze(ROOMS.map(Object.freeze)),
    deposits: Object.freeze(DEPOSITS.map(Object.freeze)),
    machines: Object.freeze(MACHINES.map(Object.freeze)),
    crewSites: Object.freeze(CREW_SITES.map(Object.freeze)),
    robots: Object.freeze(ROBOTS),
    robotDock: Object.freeze(ROBOT_DOCK),
    robotDockDeep: Object.freeze(ROBOT_DOCK_DEEP),
    gates: Object.freeze(GATES.map(Object.freeze)),
    checkpoints: Object.freeze(CHECKPOINTS.map(Object.freeze)),
    interactables: Object.freeze(INTERACTABLES.map(Object.freeze)),
    secrets: Object.freeze(SECRETS.map(Object.freeze)),
    mission: Object.freeze(MISSION),
  });

  return Object.freeze({
    VERSION, WIDTH, HEIGHT, SURFACE, SERVICE, VAULT, DEEP,
    MAP, upgrade, collisionFor, levelFor, depositInReach, interactableInReach, secretInReach,
    roomAt, gateById, depositById, machineById, siteById, clamp,
  });
});
