// Phase 7 — «ذراع المكبس»: the iron mine stops ending 120px past its crusher gate.
//
// The layer-two promise after this slice: a miner who has dug eight iron walks through the
// gate he opened and keeps walking — 9200px of world, a working arm with its own line, a
// vertical landing, and an iron vault under it that is sealed until he has delivered.
//
// These tests use the real rules engine and the real motion kernel. They also guard the two
// things that must survive a world growing: the save contract (old saves are carried forward
// by `upgrade`, never silently dropped) and the fact that every v1 coordinate is untouched.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const StoneRules = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/iron-mine-map');
const Rules = StoneRules.create(require('../public/platform-rules'), M);
const { MAP } = M;

const SURFACE = M.SURFACE;
const SERVICE = M.SERVICE;
const VAULT = M.VAULT;
const ALL_GATES = MAP.gates.map((g) => g.id);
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
  for (const id of ALL_GATES) if (!s.openGates.includes(id)) s.openGates.push(id);
  return s;
};

test('the iron arm is a much larger world, and every layer before it stays smaller', () => {
  assert.equal(M.VERSION, 2, 'the map says which geometry a save was written against');
  assert.equal(MAP.width, 9200);
  assert.equal(MAP.height, 1180);
  assert.ok(MAP.width > 3600 * 2, 'the arm is longer than the whole v1 layer');
  for (const [w, h] of [[320, 568], [390, 844], [1280, 800], [1920, 1080]]) {
    assert.ok(MAP.width > w * 4, `wider than ${w}`);
    assert.ok(MAP.height > h);
  }
});

test('nothing from v1 moved: platforms, ladders, veins, gates, way points, machines', () => {
  const box = (x, y, w, h) => MAP.platforms.some((p) => p.x === x && p.y === y && p.w === w && p.h === h);
  assert.ok(box(0, SURFACE, 3600, 90), 'the v1 gallery deck');
  assert.ok(box(0, SERVICE, 2590, 90) && box(2650, SERVICE, 950, 90), 'the split service deck (the real hole kept)');
  assert.ok(box(0, VAULT, 3600, 120), 'the v1 vault floor');
  assert.ok(box(1240, 200, 130, 140), 'the lift shaft marker');
  for (const id of ['ladder-gallery-w', 'ladder-gallery-e', 'ladder-vault-w', 'ladder-vault-e', 'ladder-surface-e']) {
    assert.ok(MAP.ladders.some((l) => l.id === id), `${id} survives`);
  }
  for (const id of ['vein-iron-1', 'vein-iron-2', 'vein-iron-3', 'vein-gold-1', 'vein-crystal-1', 'shelf-crew-iron']) {
    assert.ok(MAP.deposits.some((v) => v.id === id), `${id} survives`);
  }
  assert.deepEqual(MAP.gates.slice(0, 2).map((g) => g.id), ['gate-iron', 'gate-deep'], 'v1 gates keep ids and order');
  assert.deepEqual(MAP.checkpoints.slice(0, 4).map((c) => c.id), ['entry', 'press-base', 'vault-w', 'east-depot']);
  assert.equal(MAP.lift.id, 'lift-main');
  assert.equal(MAP.rail.id, 'gallery-rail');
  assert.equal(MAP.mission.id, 'iron-1', 'the gold layer still unlocks on this mission');
  assert.equal(MAP.machines.find((m) => m.kind === 'drill').id, 'press-1', 'the v1 crusher is still the first press');
});

test('a miner walks the whole arm on foot and is stopped by the rock face, not a wall of glass', () => {
  const s = openWorld();
  let maxX = s.player.x;
  let last = s.player.x;
  let stuck = 0;
  for (let i = 0; i < 60 * 400 && stuck < 300; i++) {
    Rules.step(s, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
    if (s.player.x > maxX) maxX = s.player.x;
    stuck = Math.abs(s.player.x - last) < 0.01 ? stuck + 1 : 0;
    last = s.player.x;
  }
  assert.ok(maxX > MAP.width - 120, `the arm reaches its east face (got ${Math.round(maxX)})`);
  assert.equal(feet(s), SURFACE, 'he walked the drive without falling off it');
});

test('the crusher gate is now a real door: it blocks a walker while closed and opens on eight iron', () => {
  const gate = MAP.gates.find((g) => g.id === 'gate-iron');
  const closed = Rules.freshState();
  stand(closed, 3300, SURFACE);
  for (let i = 0; i < 400; i++) Rules.step(closed, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
  assert.ok(closed.player.x + closed.player.w <= gate.x + 2, `the sealed gate stops him (x=${Math.round(closed.player.x)})`);
  assert.ok(!closed.openGates.includes('gate-iron'), 'and it is still locked');
  closed.mission.counters.iron = 8;
  Rules.step(closed, 0);
  assert.ok(closed.openGates.includes('gate-iron'), 'eight iron opens it');
  for (let i = 0; i < 400; i++) Rules.step(closed, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
  assert.ok(closed.player.x > gate.x + 100, `and the miner walks into the arm (x=${Math.round(closed.player.x)})`);
});

test('the arm has its own gates on its own counters — never a client flag', () => {
  const face = MAP.gates.find((g) => g.id === 'gate-spur');
  const vault = MAP.gates.find((g) => g.id === 'gate-spur-vault');
  assert.deepEqual(face.requires, { counter: 'iron', min: 12 });
  assert.deepEqual(vault.requires, { counter: 'delivered', min: 10 });
  // The vault door must reach the floor it claims to seal (a gate anchored to the deck above
  // it hangs in mid-air and a miner walks straight under it — that bug shipped once here).
  assert.equal(vault.y + vault.h, VAULT, 'the vault door ends at the vault floor');
  const s = Rules.freshState();
  stand(s, 6900, VAULT);
  for (let i = 0; i < 400; i++) Rules.step(s, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
  assert.ok(s.player.x + s.player.w <= vault.x + 2, `the vault door blocks the deep vault (x=${Math.round(s.player.x)})`);
  s.mission.counters.delivered = 10;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-spur-vault'));
  for (let i = 0; i < 400; i++) Rules.step(s, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
  assert.ok(s.player.x > vault.x + 100, 'and the deep vault opens up');
});

test('the spur vault is reachable on foot through ladders, not just by teleport', () => {
  const down = MAP.ladders.filter((l) => l.bottom === VAULT && l.y === SERVICE && l.id.startsWith('ladder-spur'));
  assert.equal(down.length, 2, 'two ways down to the arm vault');
  for (const ladder of down) {
    const s = openWorld();
    stand(s, ladder.x + 14, SERVICE);
    for (let i = 0; i < 300; i++) Rules.step(s, Rules.INPUT.DOWN);
    assert.equal(feet(s), VAULT, `${ladder.id} reaches the vault floor`);
    for (let i = 0; i < 300; i++) Rules.step(s, Rules.INPUT.UP);
    assert.equal(feet(s), SERVICE, `${ladder.id} climbs back out`);
  }
});

test('the arm is worked, not just long: veins, crew sites and a second full line', () => {
  const floors = Object.values(MAP.levels);
  const spur = MAP.deposits.filter((v) => v.id.startsWith('spur-'));
  assert.ok(spur.length >= 6, 'the arm carries its own ore');
  for (const vein of spur) {
    assert.ok(floors.includes(vein.y), `${vein.id} rests on a declared floor`);
    assert.ok(vein.amount > 0 && vein.amount <= (vein.crewOnly ? 200 : 20), `${vein.id} amount stays reviewable`);
    if (vein.requires) {
      const gate = MAP.gates.find((g) => g.id === vein.requires);
      assert.ok(gate, `${vein.id} requires a declared gate`);
      assert.ok(vein.x > gate.x - 40, `${vein.id} sits behind its gate`);
    }
  }
  for (const id of ['spur-press', 'spur-conveyor', 'spur-cart', 'spur-warehouse']) {
    assert.ok(MAP.machines.some((m) => m.id === id), `${id} exists`);
  }
  for (const site of MAP.crewSites.filter((x) => x.id.startsWith('site-spur-'))) {
    assert.ok(floors.includes(site.y), `${site.id} stands on a declared floor`);
    if (site.deposit) assert.ok(M.depositById(MAP, site.deposit), `${site.id} deposit exists`);
    if (site.machine) assert.ok(M.machineById(MAP, site.machine), `${site.id} machine exists`);
  }
});

test('both production lines really run: two chains, one silo, one delivery counter', () => {
  const s = Rules.freshState();
  const ids = ['press-1', 'conveyor-1', 'cart-1', 'warehouse-1', 'spur-press', 'spur-conveyor', 'spur-cart', 'spur-warehouse'];
  for (const id of ids) assert.equal(Rules.applyCommand(s, { type: 'machine', machineId: id, action: 'start' }).ok, true, `${id} starts`);
  // Long enough for both lines to put ore in the silo and for the wear limits to bite.
  for (let i = 0; i < 60 * 120; i++) Rules.step(s, 0);
  const silos = Object.values(s.machines).filter((m) => m.kind === 'warehouse');
  assert.equal(silos.length, 2);
  assert.equal(silos[0], s.warehouse, 'the primary silo is the ledger');
  assert.ok(s.warehouse.total > 0, 'the lines delivered ore to the one silo');
  assert.ok(silos[1].total === 0, 'the second silo never keeps its own total');
  assert.equal(s.mission.counters.delivered, s.warehouse.total, 'every stored piece is counted once');
  // The second line is not a decoration: it wore its own parts down.
  assert.ok(s.machines['spur-press'].wear > 0 || s.machines['spur-press'].broken, 'the arm press did real work');
});

test('the arm’s own warehouse is a silo door too', () => {
  const s = Rules.freshState();
  const spec = MAP.machines.find((m) => m.id === 'spur-warehouse');
  stand(s, spec.x + spec.w / 2, SERVICE);
  s.bag = { iron: 5 };
  const out = Rules.applyCommand(s, { type: 'unload' });
  assert.equal(out.ok, true, 'unloading at the arm silo works');
  assert.equal(out.amount, 5);
  assert.equal(s.warehouse.total, 5, 'and it lands in the one ledger');
});

test('a save from the old 3600px world is carried forward, never dropped', () => {
  const s = Rules.freshState();
  stand(s, 3340, SURFACE);
  s.bag = { iron: 7 };
  const old = { ...Rules.snapshotOf(s), mapVersion: 1, mapId: 'iron-mine' };
  const upgraded = M.upgrade(old);
  assert.ok(upgraded, 'a v1 save on still-valid ground upgrades');
  assert.equal(upgraded.mapVersion, M.VERSION);
  const restored = Rules.hydrate(upgraded);
  assert.equal(restored.bag.iron, 7, 'the ore in the bag survives');
  assert.ok(Math.abs((restored.player.x + restored.player.w / 2) - 3340) < 2, 'and the miner stays where he stood');
  // A save that cannot be placed honestly is refused rather than guessed at.
  assert.equal(M.upgrade({ ...old, player: { x: 99999, y: 300 } }), null, 'off the map is not guessed');
  assert.equal(M.upgrade({ ...old, mapId: 'stone-mine' }), null, 'another world is not upgraded');
  assert.equal(M.upgrade({ ...old, mapVersion: 99 }), null, 'a newer world is not downgraded');
});
