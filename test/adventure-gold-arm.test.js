// Phase 7 — «ممر العروق»: the gold mine stops ending at a crystal gate in mid-gallery.
//
// Same layer-two promise, third world: a miner who has six gold walks through the crusher gate
// and keeps walking — 9600px, a working arm with its own crusher line, a vertical landing, and
// an ore vault under it that stays sealed until the gold counter says otherwise.
//
// The v1 crystal gate was the last thing in this world; everything before it is checked here
// to be exactly where it was, because the arm is an addition, not a rebuild.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const StoneRules = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/gold-mine-map');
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

test('the gold arm is a much larger world, and the v1 world is still inside it', () => {
  assert.equal(M.VERSION, 2, 'the map says which geometry a save was written against');
  assert.equal(MAP.width, 9600);
  assert.equal(MAP.height, 1180);
  assert.ok(MAP.width > 3800 * 2, 'more than twice the world it grew from');
  assert.ok(MAP.width < require('../public/adventure/stone-mine-map').MAP.width, 'stone is still the longest walk');
  for (const [w, h] of [[320, 568], [390, 844], [1280, 800], [1920, 1080]]) {
    assert.ok(MAP.width > w * 4, `wider than ${w}`);
    assert.ok(MAP.height > h);
  }
});

test('nothing from v1 moved: platforms, ladders, veins, gates, way points, machines', () => {
  const box = (x, y, w, h) => MAP.platforms.some((p) => p.x === x && p.y === y && p.w === w && p.h === h);
  assert.ok(box(0, SURFACE, 3800, 90), 'the v1 gallery deck');
  assert.ok(box(0, SERVICE, 2650, 90) && box(2710, SERVICE, 1090, 90), 'the split service deck (the real hole kept)');
  assert.ok(box(0, VAULT, 3800, 120), 'the v1 vault floor');
  assert.ok(box(1300, 200, 130, 140), 'the lift shaft marker');
  for (const id of ['ladder-gallery-w', 'ladder-gallery-e', 'ladder-vault-w', 'ladder-vault-e', 'ladder-surface-e']) {
    assert.ok(MAP.ladders.some((l) => l.id === id), `${id} survives`);
  }
  for (const id of ['vein-gold-1', 'vein-gold-2', 'vein-gold-3', 'vein-iron-1', 'vein-crystal-1', 'shelf-crew-gold']) {
    assert.ok(MAP.deposits.some((v) => v.id === id), `${id} survives`);
  }
  const v1 = MAP.deposits.filter((v) => !v.id.startsWith('arm-'));
  for (const vein of v1) {
    const was = { 'vein-gold-1': 700, 'vein-gold-2': 1560, 'vein-iron-1': 1190, 'vein-gold-3': 2010, 'vein-crystal-1': 3520, 'shelf-crew-gold': 2120 };
    assert.equal(vein.x, was[vein.id], `${vein.id} kept its x`);
  }
  assert.deepEqual(MAP.gates.slice(0, 2).map((g) => g.id), ['gate-gold', 'gate-deep'], 'v1 gates keep ids and order');
  assert.equal(MAP.gates[0].x, 3580, 'the crystal gate kept its coordinate');
  assert.deepEqual(MAP.checkpoints.slice(0, 4).map((c) => c.id), ['entry', 'crusher-base', 'vault-w', 'east-depot']);
  assert.equal(MAP.lift.id, 'lift-main');
  assert.equal(MAP.rail.id, 'gallery-rail');
  assert.equal(MAP.mission.id, 'gold-1');
  assert.equal(MAP.machines.find((m) => m.kind === 'drill').id, 'crusher-1', 'the v1 crusher is still the first press');
  assert.equal(MAP.tuning.incident.machineId, 'crusher-1');
});

test('a miner walks the whole arm on foot and is stopped by the rock face, not a wall of glass', () => {
  const s = openWorld();
  let maxX = s.player.x;
  let last = s.player.x;
  let stuck = 0;
  for (let i = 0; i < 60 * 500 && stuck < 300; i++) {
    Rules.step(s, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
    if (s.player.x > maxX) maxX = s.player.x;
    stuck = Math.abs(s.player.x - last) < 0.01 ? stuck + 1 : 0;
    last = s.player.x;
  }
  assert.ok(maxX > MAP.width - 120, `the arm reaches its east face (got ${Math.round(maxX)})`);
  assert.equal(feet(s), SURFACE, 'he walked the drive without falling off it');
});

test('the crystal gate blocks a walker while closed and opens on six gold', () => {
  const gate = MAP.gates.find((g) => g.id === 'gate-gold');
  const closed = Rules.freshState();
  stand(closed, 3400, SURFACE);
  walk(closed, 400);
  assert.ok(closed.player.x + closed.player.w <= gate.x + 2, `the sealed gate stops him (x=${Math.round(closed.player.x)})`);
  closed.mission.counters.gold = 6;
  Rules.step(closed, 0);
  assert.ok(closed.openGates.includes('gate-gold'), 'six gold opens it');
  walk(closed, 400);
  assert.ok(closed.player.x > gate.x + 100, `and he walks into the arm (x=${Math.round(closed.player.x)})`);
});

test('the vault gate opens after the mission, not after a counter the mission never reaches', () => {
  // The shipped bug: `gate-deep` needed objective deliver-ore, a fixed 8 deliveries inside the
  // shared rules, while gold-1 completes at 6 deliveries. A finished mission left the vault shut.
  const gate = MAP.gates.find((g) => g.id === 'gate-deep');
  assert.equal(gate.requires.counter, 'delivered');
  assert.equal(gate.requires.min, 6);
  assert.equal(MAP.mission.steps.find((st) => st.id === 'deliver').target, 6, 'the mission and the door agree');
  const s = Rules.freshState();
  s.mission.counters.delivered = 5;
  Rules.step(s, 0);
  assert.ok(!s.openGates.includes('gate-deep'), 'five deliveries is not enough');
  s.mission.counters.delivered = 6;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-deep'), 'the delivered quota is enough');
});

test('the arm’s doors run on counters only, and the vault door reaches the floor it seals', () => {
  const arm = MAP.gates.find((g) => g.id === 'gate-arm');
  const vault = MAP.gates.find((g) => g.id === 'gate-arm-vault');
  const face = MAP.gates.find((g) => g.id === 'gate-arm-face');
  assert.deepEqual(arm.requires, { counter: 'delivered', min: 12 });
  assert.deepEqual(vault.requires, { counter: 'gold', min: 24 });
  assert.deepEqual(face.requires, { counters: [{ counter: 'gold', min: 30 }, { counter: 'delivered', min: 20 }] });
  assert.equal(vault.y + vault.h, VAULT, 'the vault door ends at the vault floor');
  const s = openWorld();
  stand(s, 5360, SURFACE);
  s.openGates.length = 0;            // only what the counters can open
  walk(s, 400);
  assert.ok(s.player.x + s.player.w <= arm.x + 2, `the arm door blocks the drive (x=${Math.round(s.player.x)})`);
  s.mission.counters.delivered = 12;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-arm'));
  walk(s, 400);
  assert.ok(s.player.x > arm.x + 100, 'and twelve delivered opens the arm');
});

test('the arm vault is reachable on foot through its ladders, not by teleport', () => {
  const down = MAP.ladders.filter((l) => l.bottom === VAULT && l.y === SERVICE && l.id.startsWith('ladder-arm-'));
  assert.equal(down.length, 2, 'two ways down to the arm vault');
  for (const ladder of down) {
    const s = openWorld();
    stand(s, ladder.x + 14, SERVICE);
    walk(s, 300, Rules.INPUT.DOWN);
    assert.equal(feet(s), VAULT, `${ladder.id} reaches the vault floor`);
    walk(s, 300, Rules.INPUT.UP);
    assert.equal(feet(s), SERVICE, `${ladder.id} climbs back out`);
  }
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
  for (const id of ['crusher-arm', 'conveyor-arm', 'cart-arm', 'warehouse-arm']) {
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
  const ids = ['crusher-1', 'conveyor-1', 'cart-1', 'warehouse-1', 'crusher-arm', 'conveyor-arm', 'cart-arm', 'warehouse-arm'];
  for (const id of ids) assert.equal(Rules.applyCommand(s, { type: 'machine', machineId: id, action: 'start' }).ok, true, `${id} starts`);
  for (let i = 0; i < 60 * 120; i++) Rules.step(s, 0);
  const silos = Object.values(s.machines).filter((m) => m.kind === 'warehouse');
  assert.equal(silos.length, 2);
  assert.equal(silos[0], s.warehouse, 'the primary silo is the ledger');
  assert.ok(s.warehouse.total > 0, 'the lines delivered ore to the one silo');
  assert.equal(silos[1].total, 0, 'the second silo never keeps its own total');
  assert.equal(s.warehouse.capacity, 200 + 260, 'capacity is the map’s sum, not a fixed number');
  assert.equal(s.mission.counters.delivered, s.warehouse.total, 'every stored piece is counted once');
  assert.ok(s.machines['crusher-arm'].wear > 0 || s.machines['crusher-arm'].broken, 'the arm crusher did real work');
});

test('the arm’s own warehouse is a silo door too', () => {
  const s = Rules.freshState();
  const spec = MAP.machines.find((m) => m.id === 'warehouse-arm');
  stand(s, spec.x + spec.w / 2, SERVICE);
  s.bag = { gold: 5 };
  const out = Rules.applyCommand(s, { type: 'unload' });
  assert.equal(out.ok, true, 'unloading at the arm silo works');
  assert.equal(out.amount, 5);
  assert.equal(s.warehouse.total, 5, 'and it lands in the one ledger');
});

test('a save from the old 3800px world is carried forward, never dropped', () => {
  const s = Rules.freshState();
  stand(s, 3400, SURFACE);
  s.bag = { gold: 4 };
  const old = { ...Rules.snapshotOf(s), mapVersion: 1, mapId: 'gold-mine' };
  const upgraded = M.upgrade(old);
  assert.ok(upgraded, 'a v1 save on still-valid ground upgrades');
  assert.equal(upgraded.mapVersion, M.VERSION);
  const restored = Rules.hydrate(upgraded);
  assert.equal(restored.bag.gold, 4, 'the ore in the bag survives');
  assert.ok(Math.abs((restored.player.x + restored.player.w / 2) - 3400) < 2, 'and the miner stays where he stood');
  assert.equal(M.upgrade({ ...old, player: { x: 99999, y: 300 } }), null, 'off the map is not guessed');
  assert.equal(M.upgrade({ ...old, mapId: 'iron-mine' }), null, 'another world is not upgraded');
  assert.equal(M.upgrade({ ...old, mapVersion: 99 }), null, 'a newer world is not downgraded');
});
