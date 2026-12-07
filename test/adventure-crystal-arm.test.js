// Phase 7 — «ممر الصدى المديد»: the crystal mine stops ending at its echo vault door.
//
// Fourth world through the same layer-two promise. A miner who has five crystals walks past
// the prism gate into a 6200px refracting arm with its own cutter line, a hanging landing and
// a deep echo chamber under it — and everything the v1 layer was is still checked here to be
// exactly where it stood, because the arm is an addition, not a rebuild.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const StoneRules = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/crystal-mine-map');
const Rules = StoneRules.create(require('../public/platform-rules'), M);
const { MAP } = M;

const SURFACE = M.SURFACE;
const SERVICE = M.SERVICE;
const VAULT = M.VAULT;
const feet = (s) => s.player.y + s.player.h;
const stand = (s, x, floor) => {
  s.player.x = x - s.player.w / 2;
  s.player.y = floor - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.player.upperRouteY = floor;
  return s;
};
const openWorld = () => {
  const s = Rules.freshState();
  for (const gate of MAP.gates) if (!s.openGates.includes(gate.id)) s.openGates.push(gate.id);
  return s;
};
const walk = (s, ticks, input = Rules.INPUT.RIGHT | Rules.INPUT.RUN) => {
  for (let i = 0; i < ticks; i++) Rules.step(s, input);
  return s;
};

test('the crystal arm is a much larger world, and the v1 world is still inside it', () => {
  assert.equal(M.VERSION, 2, 'the map says which geometry a save was written against');
  assert.equal(MAP.width, 10400);
  assert.equal(MAP.height, 1320);
  assert.ok(MAP.width > 4200 * 2, 'more than twice the world it grew from');
  for (const [w, h] of [[320, 568], [390, 844], [1280, 800], [1920, 1080]]) {
    assert.ok(MAP.width > w * 4, `wider than ${w}`);
    assert.ok(MAP.height > h);
  }
});

test('nothing from v1 moved: platforms, ladders, veins, gates, way points, machines', () => {
  const box = (x, y, w, h) => MAP.platforms.some((p) => p.x === x && p.y === y && p.w === w && p.h === h);
  assert.ok(box(0, SURFACE, 4200, 90), 'the v1 gallery deck');
  assert.ok(box(0, SERVICE, 1400, 90) && box(1400, SERVICE, 1810, 90) && box(3290, SERVICE, 910, 90), 'the three separated maze decks');
  assert.ok(box(0, VAULT, 4200, 120), 'the v1 vault floor');
  assert.ok(box(1320, 470, 80, 230) && box(1780, 880, 90, 160), 'the maze pillars');
  assert.ok(box(1400, 220, 150, 140), 'the lift shaft marker');
  for (const id of ['ladder-gallery-west', 'ladder-gallery-mid', 'ladder-gallery-east', 'ladder-service-mid', 'ladder-service-east', 'ladder-vault-west', 'ladder-vault-east']) {
    assert.ok(MAP.ladders.some((l) => l.id === id), `${id} survives`);
  }
  for (const id of ['vein-crystal-1', 'vein-crystal-2', 'vein-crystal-3', 'vein-iron-1', 'vein-gold-1', 'shelf-scout-crystal']) {
    assert.ok(MAP.deposits.some((v) => v.id === id), `${id} survives`);
  }
  const was = { 'vein-crystal-1': 660, 'vein-crystal-2': 1840, 'vein-crystal-3': 3700, 'vein-iron-1': 1060, 'vein-gold-1': 2760, 'shelf-scout-crystal': 2140 };
  for (const vein of MAP.deposits.filter((v) => !v.id.startsWith('arm-'))) {
    assert.equal(vein.x, was[vein.id], `${vein.id} kept its x`);
  }
  assert.deepEqual(MAP.gates.slice(0, 2).map((g) => g.id), ['gate-crystal', 'gate-deep'], 'v1 gates keep ids and order');
  assert.deepEqual([MAP.gates[0].x, MAP.gates[0].y], [2520, 470], 'the prism gate kept its coordinate');
  assert.deepEqual(MAP.checkpoints.slice(0, 4).map((c) => c.id), ['entry', 'prism-bridge', 'scout-station', 'echo-vault']);
  assert.equal(MAP.lift.id, 'lift-main');
  assert.equal(MAP.rail.id, 'gallery-rail');
  assert.equal(MAP.mission.id, 'crystal-1');
  assert.equal(MAP.machines.find((m) => m.kind === 'drill').id, 'cutter-1', 'the v1 cutter is still the first press');
  assert.equal(MAP.tuning.incident.machineId, 'cutter-1');
});

test('a miner walks the whole arm on foot and is stopped by the rock face, not a wall of glass', () => {
  const s = openWorld();
  let maxX = s.player.x;
  let last = s.player.x;
  let stuck = 0;
  for (let i = 0; i < 60 * 600 && stuck < 400; i++) {
    Rules.step(s, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
    if (s.player.x > maxX) maxX = s.player.x;
    stuck = Math.abs(s.player.x - last) < 0.01 ? stuck + 1 : 0;
    last = s.player.x;
  }
  assert.ok(maxX > MAP.width - 140, `the arm reaches its east face (got ${Math.round(maxX)})`);
  assert.equal(feet(s), SURFACE, 'he walked the drive without falling off it');
});

test('every v1 promise still holds: the prism gate opens on five crystals', () => {
  const gate = MAP.gates.find((g) => g.id === 'gate-crystal');
  const s = Rules.freshState();
  s.mission.counters.crystal = 4;
  Rules.step(s, 0);
  assert.ok(!s.openGates.includes('gate-crystal'), 'four is not enough');
  s.mission.counters.crystal = 5;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-crystal'), 'five opens the prism route');
  assert.equal(gate.requires.min, 5);
});

test('the echo-vault door still opens exactly when the mission says it should', () => {
  // gate-deep uses the shared `deliver-ore` objective, which is a fixed 8 deliveries. That is
  // crystal-1's own delivery target — this test pins the two together so a mission change
  // cannot quietly leave the vault locked forever (the gold layer shipped with that bug).
  const gate = MAP.gates.find((g) => g.id === 'gate-deep');
  const deliverStep = MAP.mission.steps.find((st) => st.id === 'deliver');
  assert.equal(gate.requires.objective, 'deliver-ore');
  assert.equal(deliverStep.target, 8, 'the objective is 8, so the mission must ask for 8');
  const s = Rules.freshState();
  s.mission.counters.delivered = 7;
  Rules.step(s, 0);
  assert.ok(!s.openGates.includes('gate-deep'), 'seven deliveries is not enough');
  s.mission.counters.delivered = 8;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-deep'), 'the mission quota opens the vault');
});

test('the arm’s doors run on counters only, and the chamber door reaches the floor it seals', () => {
  const arm = MAP.gates.find((g) => g.id === 'gate-arm');
  const chamber = MAP.gates.find((g) => g.id === 'gate-arm-chamber');
  const face = MAP.gates.find((g) => g.id === 'gate-arm-face');
  assert.deepEqual(arm.requires, { counter: 'delivered', min: 14 });
  assert.deepEqual(chamber.requires, { counter: 'crystal', min: 22 });
  assert.deepEqual(face.requires, { counters: [{ counter: 'crystal', min: 30 }, { counter: 'delivered', min: 22 }] });
  assert.equal(chamber.y + chamber.h, VAULT, 'the chamber door ends at the vault floor');
  const s = openWorld();
  stand(s, 5800, SURFACE);
  s.openGates.length = 0;            // only what the counters can open
  walk(s, 500);
  assert.ok(s.player.x + s.player.w <= arm.x + 2, `the arm door blocks the drive (x=${Math.round(s.player.x)})`);
  s.mission.counters.delivered = 14;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-arm'));
  walk(s, 500);
  assert.ok(s.player.x > arm.x + 100, 'and fourteen delivered opens the arm');
  // The face door needs BOTH counters — one alone must not open it.
  const f = openWorld();
  f.openGates.length = 0;
  f.mission.counters.crystal = 30;
  Rules.step(f, 0);
  assert.ok(!f.openGates.includes('gate-arm-face'), 'thirty crystals alone is not enough');
  f.mission.counters.delivered = 22;
  Rules.step(f, 0);
  assert.ok(f.openGates.includes('gate-arm-face'), 'thirty crystals and twenty-two deliveries is');
});

test('the deep chamber is reachable on foot through its ladders, not by teleport', () => {
  const down = MAP.ladders.filter((l) => l.bottom === VAULT && l.y === SERVICE && l.id.startsWith('ladder-arm-'));
  assert.equal(down.length, 2, 'two ways down to the deep chamber');
  for (const ladder of down) {
    const s = openWorld();
    stand(s, ladder.x + 14, SERVICE);
    walk(s, 300, Rules.INPUT.DOWN);
    assert.equal(feet(s), VAULT, `${ladder.id} reaches the chamber floor`);
    walk(s, 300, Rules.INPUT.UP);
    assert.equal(feet(s), SERVICE, `${ladder.id} climbs back out`);
  }
  // and the chamber door really seals it
  const s = openWorld();
  stand(s, 7700, VAULT);
  s.openGates.length = 0;
  walk(s, 500);
  const door = MAP.gates.find((g) => g.id === 'gate-arm-chamber');
  assert.ok(s.player.x + s.player.w <= door.x + 2, `the chamber door blocks the deep vault (x=${Math.round(s.player.x)})`);
});

test('the arm is worked, not just long: veins, crew sites and a second full line', () => {
  const floors = Object.values(MAP.levels);
  const armVeins = MAP.deposits.filter((v) => v.id.startsWith('arm-'));
  assert.ok(armVeins.length >= 7, 'the arm carries its own ore');
  for (const vein of armVeins) {
    assert.ok(floors.includes(vein.y), `${vein.id} rests on a declared floor`);
    assert.ok(vein.amount > 0 && vein.amount <= (vein.crewOnly ? 200 : 20), `${vein.id} amount stays reviewable`);
    if (vein.requires) {
      const gate = MAP.gates.find((g) => g.id === vein.requires);
      assert.ok(gate, `${vein.id} requires a declared gate`);
      assert.ok(vein.x > gate.x - 40, `${vein.id} sits behind its gate`);
    }
  }
  for (const id of ['cutter-arm', 'conveyor-arm', 'cart-arm', 'warehouse-arm']) {
    assert.ok(MAP.machines.some((m) => m.id === id), `${id} exists`);
  }
  for (const site of MAP.crewSites.filter((x) => x.id.startsWith('site-arm-'))) {
    assert.ok(floors.includes(site.y), `${site.id} stands on a declared floor`);
    if (site.deposit) assert.ok(M.depositById(MAP, site.deposit), `${site.id} deposit exists`);
    if (site.machine) assert.ok(M.machineById(MAP, site.machine), `${site.id} machine exists`);
    if (site.requires) assert.ok(MAP.gates.some((g) => g.id === site.requires), `${site.id} gate exists`);
  }
});

test('both production lines really run: two chains, one silo, one delivery counter', () => {
  const s = Rules.freshState();
  const ids = ['cutter-1', 'conveyor-1', 'cart-1', 'warehouse-1', 'cutter-arm', 'conveyor-arm', 'cart-arm', 'warehouse-arm'];
  for (const id of ids) assert.equal(Rules.applyCommand(s, { type: 'machine', machineId: id, action: 'start' }).ok, true, `${id} starts`);
  for (let i = 0; i < 60 * 120; i++) Rules.step(s, 0);
  const silos = Object.values(s.machines).filter((m) => m.kind === 'warehouse');
  assert.equal(silos.length, 2);
  assert.equal(silos[0], s.warehouse, 'the primary silo is the ledger');
  assert.ok(s.warehouse.total > 0, 'the lines delivered ore to the one silo');
  assert.equal(silos[1].total, 0, 'the second silo never keeps its own total');
  assert.equal(s.warehouse.capacity, 160 + 240, 'capacity is the map’s sum, not a fixed number');
  assert.equal(s.mission.counters.delivered, s.warehouse.total, 'every stored piece is counted once');
  assert.ok(s.machines['cutter-arm'].wear > 0 || s.machines['cutter-arm'].broken, 'the arm cutter did real work');
});

test('the arm’s own archive is a silo door too', () => {
  const s = Rules.freshState();
  const spec = MAP.machines.find((m) => m.id === 'warehouse-arm');
  stand(s, spec.x + spec.w / 2, SERVICE);
  s.bag = { crystal: 4 };
  const out = Rules.applyCommand(s, { type: 'unload' });
  assert.equal(out.ok, true, 'unloading at the arm archive works');
  assert.equal(out.amount, 4);
  assert.equal(s.warehouse.total, 4, 'and it lands in the one ledger');
});

test('a save from the old 4200px world is carried forward, never dropped', () => {
  const s = Rules.freshState();
  stand(s, 3700, SURFACE);
  s.bag = { crystal: 3 };
  const old = { ...Rules.snapshotOf(s), mapVersion: 1, mapId: 'crystal-mine' };
  const upgraded = M.upgrade(old);
  assert.ok(upgraded, 'a v1 save on still-valid ground upgrades');
  assert.equal(upgraded.mapVersion, M.VERSION);
  const restored = Rules.hydrate(upgraded);
  assert.equal(restored.bag.crystal, 3, 'the ore in the bag survives');
  assert.ok(Math.abs((restored.player.x + restored.player.w / 2) - 3700) < 2, 'and the miner stays where he stood');
  // The old east vault way point sat at 3500 on the vault floor; it must still hydrate.
  assert.ok(M.upgrade({ ...old, player: { x: 3500, y: VAULT - 40 } }), 'the deep v1 vault still places');
  assert.equal(M.upgrade({ ...old, player: { x: 99999, y: 300 } }), null, 'off the map is not guessed');
  assert.equal(M.upgrade({ ...old, mapId: 'gold-mine' }), null, 'another world is not upgraded');
  assert.equal(M.upgrade({ ...old, mapVersion: 99 }), null, 'a newer world is not downgraded');
});
