// Phase 7 — «صرح النجم»: the last world stops ending at the core vault.
//
// The endgame layer closes the series: a 6800px arm east of the archive, its own cutter line,
// a hanging landing and a vault under it — and, like the lava layer, one hazard that had to be
// re-scoped before the world could grow: the guardian's resonance haze used to hang over
// "everything east of x", which would have made the whole new arm lethal to stand in.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const StoneRules = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/legendary-mine-map');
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
  s.script.seize.fired = true;
  s.script.seize.resolved = true;
  s.script.rockfall.fired = true;
  s.script.rockfall.resolved = true;
  s.mission.counters.guardianDefeated = 1;
  return s;
};
const walk = (s, ticks, input = Rules.INPUT.RIGHT | Rules.INPUT.RUN) => {
  for (let i = 0; i < ticks; i++) Rules.step(s, input);
  return s;
};

test('the star arm is a much larger world, and the v1 world is still inside it', () => {
  assert.equal(M.VERSION, 2, 'the map says which geometry a save was written against');
  assert.equal(MAP.width, 11800);
  assert.equal(MAP.height, 1480);
  assert.ok(MAP.width > 5000 * 2, 'more than twice the world it grew from');
  assert.ok(MAP.width > require('../public/adventure/crystal-mine-map').MAP.width, 'the endgame is the longest world');
});

test('nothing from v1 moved: decks, veins, gates, way points, machines, the guardian', () => {
  const box = (x, y, w, h) => MAP.platforms.some((p) => p.x === x && p.y === y && p.w === w && p.h === h);
  assert.ok(box(0, SURFACE, 1420, 90) && box(1510, SURFACE, 1770, 90) && box(3400, SURFACE, 1600, 90), 'the three v1 catwalk spans');
  assert.ok(box(0, SERVICE, 1560, 90) && box(1640, SERVICE, 1880, 90) && box(3600, SERVICE, 1400, 90), 'the three service decks');
  assert.ok(box(0, VAULT, 5000, 120), 'the v1 vault floor');
  assert.ok(box(3520, 560, 80, 260), 'the pylon partition');
  for (const id of ['ladder-upper-west', 'ladder-upper-mid', 'ladder-upper-east', 'ladder-service-west', 'ladder-service-mid', 'ladder-service-east', 'ladder-vault-west', 'ladder-vault-east']) {
    assert.ok(MAP.ladders.some((l) => l.id === id), `${id} survives`);
  }
  const was = { 'vein-crystal-1': 720, 'vein-crystal-2': 2460, 'vein-crystal-3': 4010, 'vein-gold-1': 1120, 'vein-iron-1': 2940, 'shelf-crew-crystal': 2480 };
  for (const vein of MAP.deposits.filter((v) => !v.id.startsWith('arm-'))) {
    assert.equal(vein.x, was[vein.id], `${vein.id} kept its x`);
  }
  assert.deepEqual(MAP.gates.slice(0, 2).map((g) => g.id), ['gate-archive', 'gate-core'], 'v1 gates keep ids and order');
  assert.deepEqual([MAP.gates[0].x, MAP.gates[0].y], [3540, 540], 'the archive gate kept its coordinate');
  assert.deepEqual(MAP.gates[0].requires.counters.map((c) => c.counter), ['teamAssigned', 'machineRepaired'], 'the two-worker archive condition is unchanged');
  assert.deepEqual(MAP.checkpoints.slice(0, 4).map((c) => c.id), ['entry', 'foundry-loop', 'archive-gate', 'core-vault']);
  assert.equal(MAP.mission.id, 'legendary-1');
  assert.equal(MAP.machines.find((m) => m.kind === 'drill').id, 'drill-1', 'the v1 cutter is still the first press');
  assert.equal(MAP.tuning.incident.machineId, 'drill-1');
  // The guardian encounter is the layer's set piece and must survive untouched.
  assert.equal(MAP.rockfall.triggerGate, 'gate-archive');
  assert.equal(MAP.rockfall.guardian.id, 'star-warden');
  assert.equal(MAP.rockfall.rubble.x, 4220);
});

test('the guardian haze keeps its v1 envelope exactly, and the arm is clean air', () => {
  // v1's haze had no width, so the rules derived its end as MAP.width - dust.x = 5000: the
  // envelope was 3800..5000. At 11800 that default would have covered 8000px of new world.
  const dust = MAP.rockfall.dust;
  assert.equal(dust.x, 3800, 'same start as v1');
  assert.equal(dust.x + dust.w, 4980, 'and it stops at the old east edge, where the arm begins');
  const inside = openWorld();
  inside.script.rockfall.resolved = false;      // guardian still up: the haze is live
  stand(inside, 4400, SURFACE);
  walk(inside, 120, 0);
  assert.ok(inside.script.rockfall.dust > 0, 'standing in the v1 envelope still builds exposure');
  const outside = openWorld();
  outside.script.rockfall.resolved = false;
  stand(outside, 7000, SURFACE);
  walk(outside, 200, 0);
  assert.equal(outside.script.rockfall.dust, 0, 'standing in the arm is clean air');
});

test('a player walks the arm end to end, on foot, to the east face', () => {
  // Start at the seam (5000) rather than at spawn: the v1 catwalk has two real gaps (1420 and
  // 3280) that this layer has always made the player bridge over the upper route. What this
  // test owns is that the NEW stretch is one continuous run and that the seam does not open
  // a hole where the old world ended and the arm begins.
  // Only the seam at 5000 has to be closed — the two v1 gaps are the layer's own design.
  const seams = MAP.platforms.filter((p) => p.y === SURFACE).sort((a, b) => a.x - b.x);
  const seam = seams.find((p) => p.x === 5000);
  assert.ok(seam, 'the arm starts exactly where the v1 catwalk ended');
  const before = seams.find((p) => p.x + p.w === 5000);
  assert.ok(before, 'and the v1 catwalk still reaches the seam');
  const s = openWorld();
  stand(s, 5000, SURFACE);
  let maxX = s.player.x;
  let last = s.player.x;
  let stuck = 0;
  for (let i = 0; i < 60 * 700 && stuck < 400; i++) {
    Rules.step(s, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
    maxX = Math.max(maxX, s.player.x);
    stuck = Math.abs(s.player.x - last) < 0.01 ? stuck + 1 : 0;
    last = s.player.x;
  }
  assert.ok(maxX > MAP.width - 140, `the arm reaches its east face (got ${Math.round(maxX)})`);
  assert.equal(feet(s), SURFACE, 'he walked the catwalk without falling off it');
});

test('the arm’s doors run on counters only, and the vault door reaches the floor it seals', () => {
  const legend = MAP.gates.find((g) => g.id === 'gate-legend');
  const vault = MAP.gates.find((g) => g.id === 'gate-legend-vault');
  const face = MAP.gates.find((g) => g.id === 'gate-legend-face');
  assert.deepEqual(legend.requires, { counter: 'delivered', min: 12 });
  assert.deepEqual(vault.requires, { counter: 'crystal', min: 24 });
  assert.deepEqual(face.requires, { counters: [{ counter: 'crystal', min: 32 }, { counter: 'delivered', min: 20 }] });
  assert.equal(vault.y + vault.h, VAULT, 'the vault door ends at the vault floor');
  const s = Rules.freshState();
  stand(s, 6700, SURFACE);
  walk(s, 500);
  assert.ok(s.player.x + s.player.w <= legend.x + 2, `the arm door blocks the catwalk (x=${Math.round(s.player.x)})`);
  s.mission.counters.delivered = 12;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-legend'));
  walk(s, 500);
  assert.ok(s.player.x > legend.x + 100, 'and twelve delivered opens the arm');
  const v = Rules.freshState();
  stand(v, 8400, VAULT);
  walk(v, 500);
  assert.ok(v.player.x + v.player.w <= vault.x + 2, `the vault door blocks the deep vault (x=${Math.round(v.player.x)})`);
  // Both counters are required for the face — it is the last door in the game.
  const f = Rules.freshState();
  f.mission.counters.crystal = 32;
  Rules.step(f, 0);
  assert.ok(!f.openGates.includes('gate-legend-face'), 'thirty-two crystals alone is not enough');
  f.mission.counters.delivered = 20;
  Rules.step(f, 0);
  assert.ok(f.openGates.includes('gate-legend-face'), 'both quotas open the last door');
});

test('the deep vault is reachable on foot through its ladders, not by teleport', () => {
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
  for (const id of ['drill-arm', 'conveyor-arm', 'cart-arm', 'warehouse-arm']) {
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
  const ids = ['drill-1', 'conveyor-1', 'cart-1', 'warehouse-1', 'drill-arm', 'conveyor-arm', 'cart-arm', 'warehouse-arm'];
  for (const id of ids) assert.equal(Rules.applyCommand(s, { type: 'machine', machineId: id, action: 'start' }).ok, true, `${id} starts`);
  for (let i = 0; i < 60 * 120; i++) Rules.step(s, 0);
  const silos = Object.values(s.machines).filter((m) => m.kind === 'warehouse');
  assert.equal(silos.length, 2);
  assert.equal(silos[0], s.warehouse, 'the primary silo is the ledger');
  assert.ok(s.warehouse.total > 0, 'the lines delivered ore to the one silo');
  assert.equal(silos[1].total, 0, 'the second silo never keeps its own total');
  assert.equal(s.warehouse.capacity, 220 + 250, 'capacity is the map’s sum, not a fixed number');
  assert.equal(s.mission.counters.delivered, s.warehouse.total, 'every stored piece is counted once');
  assert.ok(s.machines['drill-arm'].wear > 0 || s.machines['drill-arm'].broken, 'the arm cutter did real work');
});

test('the arm’s own silo is a door too', () => {
  const s = Rules.freshState();
  const spec = MAP.machines.find((m) => m.id === 'warehouse-arm');
  stand(s, spec.x + spec.w / 2, SERVICE);
  s.bag = { crystal: 4 };
  const out = Rules.applyCommand(s, { type: 'unload' });
  assert.equal(out.ok, true, 'unloading at the arm silo works');
  assert.equal(out.amount, 4);
  assert.equal(s.warehouse.total, 4, 'and it lands in the one ledger');
});

test('a save from the old 5000px world is carried forward, never dropped', () => {
  const s = Rules.freshState();
  stand(s, 4600, SURFACE);
  s.bag = { crystal: 3 };
  s.mission.counters.guardianDefeated = 1;   // endgame progress must survive too
  const old = { ...Rules.snapshotOf(s), mapVersion: 1, mapId: 'legendary-mine' };
  const upgraded = M.upgrade(old);
  assert.ok(upgraded, 'a v1 save on still-valid ground upgrades');
  assert.equal(upgraded.mapVersion, M.VERSION);
  const restored = Rules.hydrate(upgraded);
  assert.equal(restored.bag.crystal, 3, 'the ore in the bag survives');
  assert.equal(restored.mission.counters.guardianDefeated, 1, 'and so does the guardian kill');
  assert.ok(Math.abs((restored.player.x + restored.player.w / 2) - 4600) < 2, 'and the miner stays where he stood');
  assert.equal(M.upgrade({ ...old, player: { x: 99999, y: 300 } }), null, 'off the map is not guessed');
  assert.equal(M.upgrade({ ...old, mapId: 'lava-mine' }), null, 'another world is not upgraded');
  assert.equal(M.upgrade({ ...old, mapVersion: 99 }), null, 'a newer world is not downgraded');
});
