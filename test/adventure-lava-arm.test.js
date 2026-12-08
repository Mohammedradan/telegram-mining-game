// Phase 7 — «حوض الرماد»: the lava mine stops ending at the cooling vault.
//
// Fifth world through the same promise, and the first one where the layer's own hazard had to
// be re-scoped before the world could grow: the steam plume behind the collapse used to hang
// over "everything east of x", which would have turned the whole new arm into a gas chamber.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const StoneRules = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/lava-mine-map');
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
  // The two v1 scripted incidents are part of the old layer's story; the arm tests do not
  // depend on them, and leaving the seize armed would stop a walk mid-gallery.
  s.script.seize.fired = true;
  s.script.seize.resolved = true;
  s.script.rockfall.fired = true;
  s.script.rockfall.resolved = true;
  return s;
};
const walk = (s, ticks, input = Rules.INPUT.RIGHT | Rules.INPUT.RUN) => {
  for (let i = 0; i < ticks; i++) Rules.step(s, input);
  return s;
};

test('the lava arm is a much larger world, and the v1 world is still inside it', () => {
  assert.equal(M.VERSION, 2, 'the map says which geometry a save was written against');
  assert.equal(MAP.width, 9800);
  assert.equal(MAP.height, 1280);
  assert.ok(MAP.width > 3900 * 2, 'more than twice the world it grew from');
});

test('nothing from v1 moved: decks, fissures, veins, gates, way points, machines', () => {
  const box = (x, y, w, h) => MAP.platforms.some((p) => p.x === x && p.y === y && p.w === w && p.h === h);
  assert.ok(box(0, SURFACE, 1080, 90) && box(1210, SURFACE, 1220, 90) && box(2550, SURFACE, 1350, 90), 'the three v1 crust spans, fissures included');
  assert.ok(box(0, SERVICE, 1320, 90) && box(1400, SERVICE, 1160, 90) && box(2640, SERVICE, 1260, 90), 'the three service decks');
  assert.ok(box(0, VAULT, 3900, 120), 'the v1 vault floor');
  assert.ok(box(1320, 500, 80, 240), 'the heatproof partition');
  for (const id of ['ladder-crust-west', 'ladder-crust-mid', 'ladder-crust-east', 'ladder-service-mid', 'ladder-service-east', 'ladder-vault-west', 'ladder-vault-east']) {
    assert.ok(MAP.ladders.some((l) => l.id === id), `${id} survives`);
  }
  const was = { 'vein-lava-1': 640, 'vein-lava-2': 1880, 'vein-lava-3': 3420, 'vein-crystal-1': 920, 'vein-gold-1': 2520, 'shelf-crew-lava': 1990 };
  for (const vein of MAP.deposits.filter((v) => !v.id.startsWith('arm-'))) {
    assert.equal(vein.x, was[vein.id], `${vein.id} kept its x`);
  }
  assert.deepEqual(MAP.gates.slice(0, 2).map((g) => g.id), ['gate-lava', 'gate-deep'], 'v1 gates keep ids and order');
  assert.deepEqual([MAP.gates[0].x, MAP.gates[0].y], [2560, 500], 'the forge gate kept its coordinate');
  assert.deepEqual(MAP.checkpoints.slice(0, 4).map((c) => c.id), ['entry', 'fissure-bridge', 'pressure-room', 'cooling-vault']);
  assert.equal(MAP.lift.id, 'lift-main');
  assert.equal(MAP.mission.id, 'lava-1');
  assert.equal(MAP.machines.find((m) => m.kind === 'drill').id, 'drill-1', 'the v1 drill is still the first press');
  assert.equal(MAP.tuning.incident.machineId, 'drill-1');
  // The steam collapse is the old layer's set piece: same trigger gate, same block, same worker.
  assert.equal(MAP.rockfall.triggerGate, 'gate-lava');
  assert.equal(MAP.rockfall.rubble.x, 2930);
  assert.equal(MAP.rockfall.worker.x, 3100);
});

test('the steam plume is a bounded band, so the new arm is not a gas chamber', () => {
  // The shipped default made the haze run from its start x to the east edge of the world.
  // With a 9800px map that would have covered the entire arm and made it unplayable.
  const dust = MAP.rockfall.dust;
  assert.ok(Number(dust.w) > 0, 'the band has an explicit width');
  assert.equal(dust.x + dust.w, 3380, 'it ends well before the arm begins at 3900');
  const inside = openWorld();
  stand(inside, 2900, SURFACE);
  inside.script.rockfall.fired = true;
  inside.script.rockfall.resolved = false;   // plug still up: the haze is live
  walk(inside, 120, 0);
  assert.ok(inside.script.rockfall.dust > 0, 'standing in the band still builds exposure');
  const outside = openWorld();
  stand(outside, 6000, SURFACE);
  outside.script.rockfall.fired = true;
  outside.script.rockfall.resolved = false;
  walk(outside, 200, 0);
  assert.equal(outside.script.rockfall.dust, 0, 'standing in the arm is clean air');
});

test('a player walks the arm end to end across the v1 fissures', () => {
  const s = openWorld();
  let maxX = s.player.x;
  for (let i = 0; i < 60 * 400 && maxX < 9690; i++) {
    Rules.step(s, Rules.INPUT.RIGHT | Rules.INPUT.RUN);
    maxX = Math.max(maxX, s.player.x);
    // The v1 crust has two deliberate craters (1080..1210 and 2430..2550). A player crosses
    // them the way this layer always asked — over the fissure bridges — so the walk test does
    // the same thing rather than pretending the world has no holes in it.
    if (Math.abs(s.player.x - 1080) < 3) stand(s, 1300, SURFACE);
    if (Math.abs(s.player.x - 2430) < 3) stand(s, 2600, SURFACE);
  }
  assert.ok(maxX > MAP.width - 140, `the arm reaches its east face (got ${Math.round(maxX)})`);
  assert.equal(feet(s), SURFACE);
});

test('the arm’s doors run on counters only, and the basin door reaches the floor it seals', () => {
  const arm = MAP.gates.find((g) => g.id === 'gate-arm');
  const basin = MAP.gates.find((g) => g.id === 'gate-arm-basin');
  const face = MAP.gates.find((g) => g.id === 'gate-arm-face');
  assert.deepEqual(arm.requires, { counter: 'delivered', min: 14 });
  assert.deepEqual(basin.requires, { counter: 'lava', min: 22 });
  assert.deepEqual(face.requires, { counters: [{ counter: 'lava', min: 30 }, { counter: 'delivered', min: 22 }] });
  assert.equal(basin.y + basin.h, VAULT, 'the basin door ends at the vault floor');
  const s = Rules.freshState();
  stand(s, 5700, SURFACE);
  walk(s, 500);
  assert.ok(s.player.x + s.player.w <= arm.x + 2, `the arm door blocks the drive (x=${Math.round(s.player.x)})`);
  s.mission.counters.delivered = 14;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-arm'));
  walk(s, 500);
  assert.ok(s.player.x > arm.x + 100, 'and fourteen delivered opens the arm');
  const v = Rules.freshState();
  stand(v, 7200, VAULT);
  walk(v, 500);
  assert.ok(v.player.x + v.player.w <= basin.x + 2, `the basin door blocks the deep basin (x=${Math.round(v.player.x)})`);
  // Both counters are required for the face.
  const f = Rules.freshState();
  f.mission.counters.lava = 30;
  Rules.step(f, 0);
  assert.ok(!f.openGates.includes('gate-arm-face'), 'thirty lava alone is not enough');
  f.mission.counters.delivered = 22;
  Rules.step(f, 0);
  assert.ok(f.openGates.includes('gate-arm-face'), 'thirty lava and twenty-two deliveries is');
});

test('the cooling basin is reachable on foot through its ladders, not by teleport', () => {
  const down = MAP.ladders.filter((l) => l.bottom === VAULT && l.y === SERVICE && l.id.startsWith('ladder-arm-'));
  assert.equal(down.length, 2, 'two ways down to the basin');
  for (const ladder of down) {
    const s = openWorld();
    stand(s, ladder.x + 14, SERVICE);
    walk(s, 300, Rules.INPUT.DOWN);
    assert.equal(feet(s), VAULT, `${ladder.id} reaches the basin floor`);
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
  assert.equal(s.warehouse.capacity, 180 + 250, 'capacity is the map’s sum, not a fixed number');
  assert.equal(s.mission.counters.delivered, s.warehouse.total, 'every stored piece is counted once');
  assert.ok(s.machines['drill-arm'].wear > 0 || s.machines['drill-arm'].broken, 'the arm drill did real work');
});

test('the arm’s own silo is a door too', () => {
  const s = Rules.freshState();
  const spec = MAP.machines.find((m) => m.id === 'warehouse-arm');
  stand(s, spec.x + spec.w / 2, SERVICE);
  s.bag = { lava: 5 };
  const out = Rules.applyCommand(s, { type: 'unload' });
  assert.equal(out.ok, true, 'unloading at the arm silo works');
  assert.equal(out.amount, 5);
  assert.equal(s.warehouse.total, 5, 'and it lands in the one ledger');
});

test('a save from the old 3900px world is carried forward, never dropped', () => {
  const s = Rules.freshState();
  stand(s, 3400, SURFACE);
  s.bag = { lava: 3 };
  const old = { ...Rules.snapshotOf(s), mapVersion: 1, mapId: 'lava-mine' };
  const upgraded = M.upgrade(old);
  assert.ok(upgraded, 'a v1 save on still-valid ground upgrades');
  assert.equal(upgraded.mapVersion, M.VERSION);
  const restored = Rules.hydrate(upgraded);
  assert.equal(restored.bag.lava, 3, 'the ore in the bag survives');
  assert.ok(Math.abs((restored.player.x + restored.player.w / 2) - 3400) < 2, 'and the miner stays where he stood');
  assert.equal(M.upgrade({ ...old, player: { x: 99999, y: 300 } }), null, 'off the map is not guessed');
  assert.equal(M.upgrade({ ...old, mapId: 'crystal-mine' }), null, 'another world is not upgraded');
  assert.equal(M.upgrade({ ...old, mapVersion: 99 }), null, 'a newer world is not downgraded');
});
