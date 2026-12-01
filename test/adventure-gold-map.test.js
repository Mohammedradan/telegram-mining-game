// Geometry and world-data tests for the Gold Mine («الطبقة الثالثة»), mirroring the Iron
// Mine's contract: everything is bigger than the viewport, collision is explicit data,
// gates seal passages, ladders connect floors, and every required target is reachable.
// Plus the gold-specific charter: hungrier machinery tuning and a crusher-seize beat.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MapModule = require('../public/adventure/gold-mine-map');
const Stone = require('../public/adventure/stone-mine-rules');
const Gold = Stone.create(require('../public/platform-rules'), MapModule);

const { MAP } = MapModule;

test('the world is larger than every supported viewport on both axes', () => {
  const viewports = [[320, 568], [360, 640], [390, 844], [640, 360], [844, 390], [1280, 800], [1920, 1080]];
  for (const [w, h] of viewports) {
    assert.ok(MAP.width > w, `world ${MAP.width} must be wider than ${w}`);
    assert.ok(MAP.height > h, `world ${MAP.height} must be taller than ${h}`);
  }
  assert.ok(MAP.width >= 320 * 6, 'the gallery should span several phone screens');
});

test('the map declares three distinct floors and a frozen, unique dataset', () => {
  assert.equal(MAP.levels.surface, MapModule.SURFACE);
  assert.equal(MAP.levels.service, MapModule.SERVICE);
  assert.equal(MAP.levels.vault, MapModule.VAULT);
  assert.equal(new Set(Object.values(MAP.levels)).size, 3);
  assert.equal(new Set(MAP.deposits.map((v) => v.id)).size, MAP.deposits.length);
  assert.ok(Object.isFrozen(MAP) && Object.isFrozen(MAP.platforms[0]) && Object.isFrozen(MAP.mission));
});

test('collision exposes solids and one-way ledges separately; gates seal the passages', () => {
  const { solids, ledges } = MapModule.collisionFor(MAP, []);
  assert.ok(solids.length > 5 && ledges.length > 5);
  assert.ok(solids.every((box) => [box.x, box.y, box.w, box.h].every(Number.isFinite)));
  assert.ok(ledges.every((box) => [box.x, box.y, box.w, box.h].every(Number.isFinite)));
  for (const gate of MAP.gates) {
    const closed = solids.find((box) => box.gate === gate.id);
    assert.ok(closed, `${gate.id} must block movement while closed`);
    assert.equal(closed.x, gate.x);
  }
  const open = MapModule.collisionFor(MAP, MAP.gates.map((g) => g.id)).solids;
  assert.equal(open.filter((box) => box.gate).length, 0);
  // The upper route is one continuous walk across the shaft and the crane zone.
  const spans = MAP.platforms.filter((b) => b.kind === 'ledge' && b.route === 'upper').sort((a, b) => a.x - b.x);
  let reach = spans[0].x;
  for (const box of spans) {
    assert.ok(box.x <= reach + 1, `a gap in the upper route before x=${box.x}`);
    reach = Math.max(reach, box.x + box.w);
  }
});

test('every ladder connects a floor to a walkable ledge above it', () => {
  for (const ladder of MAP.ladders) {
    const top = MAP.platforms.find((box) => box.y === ladder.y && ladder.x + 14 >= box.x && ladder.x + 14 <= box.x + box.w);
    const bottom = Object.values(MAP.levels).some((floor) => floor === ladder.bottom);
    assert.ok(top, `${ladder.id} must end at a platform at y=${ladder.y}`);
    assert.ok(bottom, `${ladder.id} must start on a declared floor`);
    assert.ok(ladder.bottom > ladder.y, `${ladder.id} climbs upward`);
  }
});

test('gold veins rest on floors and carry reviewable amounts; machinery chain is complete', () => {
  const floors = Object.values(MAP.levels);
  for (const vein of MAP.deposits) {
    assert.ok(vein.x > 40 && vein.x < MAP.width - 40);
    assert.ok(floors.includes(vein.y), `${vein.id} rests on a floor`);
    assert.ok(vein.amount > 0 && vein.amount <= (vein.crewOnly ? 200 : 20));
    assert.ok(['pickaxe', 'drill'].includes(vein.tool));
  }
  const kinds = MAP.machines.map((m) => m.kind);
  for (const required of ['drill', 'conveyor', 'cart', 'warehouse']) assert.ok(kinds.includes(required));
  assert.ok(MAP.machines.find((m) => m.kind === 'warehouse').capacity >= 100);
  assert.equal(MAP.machines.find((m) => m.kind === 'drill').id, 'crusher-1', 'the gold incident targets the crusher');
});

test('crew work sites reference existing deposits and machines', () => {
  for (const site of MAP.crewSites) {
    if (site.deposit) assert.ok(MapModule.depositById(MAP, site.deposit));
    if (site.machine) assert.ok(MapModule.machineById(MAP, site.machine));
    assert.ok(['mine', 'haul', 'operate', 'repair'].includes(site.task));
  }
});

test('gates open on their own counters: gold quota opens the spur, deliveries open the vault', () => {
  const s = Gold.freshState();
  assert.deepEqual(s.openGates, []);
  s.mission.counters.gold = 6;
  Gold.step(s, 0);
  assert.deepEqual(s.openGates, ['gate-gold']);
  // The vault gate is the delivery quota; it stays shut behind 8 deliveries.
  assert.ok(!s.openGates.includes('gate-deep'));
  s.mission.counters.delivered = 8;
  Gold.step(s, 0);
  assert.deepEqual(s.openGates.sort(), ['gate-deep', 'gate-gold']);
});

test('a miner walks from the entrance to the first gold vein', () => {
  const s = Gold.freshState();
  let ticks = 0;
  while (s.player.x + s.player.w / 2 < 700 && ticks < 3000) {
    Gold.step(s, Gold.INPUT.RIGHT | Gold.INPUT.RUN);
    ticks++;
  }
  assert.ok(s.player.x + s.player.w / 2 >= 700, `walked to the vein (x=${(s.player.x + s.player.w / 2).toFixed(0)})`);
});

test('the crusher seizes on gold in the bag — iron does not', () => {
  const s = Gold.freshState();
  s.bag.iron = 12;
  Gold.step(s, 0);
  assert.equal(s.script.seize.fired, false, 'a bag of iron cannot trip a gold incident');
  s.bag.gold = 3;
  Gold.step(s, 0);
  assert.equal(s.script.seize.fired, true);
  assert.equal(s.machines['crusher-1'].broken, true);
  assert.equal(s.machines['crusher-1'].reason, 'seized');
  const kinds = s.lastEvents.map((e) => e.type);
  assert.ok(kinds.includes('incident') && kinds.includes('machine_broke'));
  // And the beat is one-way.
  const repaired = Gold.applyCommand(s, { type: 'machine', machineId: 'crusher-1', action: 'repair' });
  assert.equal(repaired.ok, true);
  assert.equal(s.script.seize.resolved, true);
  s.bag.gold = 12;
  for (let i = 0; i < 5; i++) Gold.step(s, 0);
  assert.equal(s.script.seize.fired, true, 'the incident never re-fires');
});

test('the hungrier machinery wears out at its tuned limit, not the stone default', () => {
  const s = Gold.freshState();
  s.script.seize.fired = true;                 // raw wear, not the scripted beat
  Gold.applyCommand(s, { type: 'machine', machineId: 'crusher-1', action: 'start' });
  for (let i = 0; i < 360; i++) Gold.step(s, 0);
  assert.equal(s.machines['crusher-1'].broken, true, 'at 360 the crusher has seized');
  assert.ok(s.machines['crusher-1'].wear <= 360 + 1, 'it broke at the tuned limit, not at 720');
});

test('gold ships with no collapse beat: no rubble, no dust, no rockfall state', () => {
  const s = Gold.freshState();
  assert.equal(s.script.rockfall, null);
  for (let i = 0; i < 120; i++) Gold.step(s, Gold.INPUT.MINE);   // nothing to swing at
  assert.equal(s.script.rockfall, null);
  const snap = Gold.snapshotOf(s);
  assert.equal(snap.script.rockfall, null);
  const restored = Gold.hydrate(snap);
  assert.equal(restored.script.rockfall, null);
});

test('gold keeps its own manifest: 1 spare part, not the iron 2', () => {
  const s = Gold.freshState();
  assert.equal(s.parts, 1);
});

test('snapshot round-trips and persistence drops forged zone ids', () => {
  const s = Gold.freshState();
  s.player.x = 1560;
  const snap = Gold.snapshotOf(s);
  assert.equal(snap.mapId, 'gold-mine');
  const restored = Gold.hydrate(snap);
  assert.equal(restored.mapId, 'gold-mine');
  assert.equal(restored.mission.id, 'gold-1');
  // The server pins mapId and version; an iron snapshot is not a gold save.
  const ironSnap = require('../public/adventure/iron-mine-rules').snapshotOf(require('../public/adventure/iron-mine-rules').freshState());
  assert.notEqual(ironSnap.mapId, snap.mapId);
  const api = require('../adventure-api');
  assert.equal(api.iron.safeSnapshot(ironSnap).mapId, 'iron-mine');
  assert.equal(api.gold.safeSnapshot(ironSnap), null, 'the gold endpoint refuses an iron save');
  assert.equal(api.iron.safeSnapshot(snap), null, 'the iron endpoint refuses a gold save');
  assert.equal(api.gold.safeSnapshot(snap).mapId, 'gold-mine');
});

test('the gold checkpoints are armed by proximity and resume from the last armed', () => {
  const s = Gold.freshState();
  const crusher = MAP.checkpoints.find((c) => c.id === 'crusher-base');
  s.player.x = crusher.x - s.player.w / 2;
  s.player.y = crusher.y - s.player.h;
  s.player.grounded = true;
  for (let i = 0; i < 6; i++) Gold.step(s, 0);
  assert.ok(s.checkpoints.includes('crusher-base'));
  Gold.respawn(s);
  assert.equal(s.player.x, crusher.x);
});

test('completing the gold mission wins the world', () => {
  const s = Gold.freshState();
  s.mission.counters = { copper: 0, iron: 0, gold: 6, crystal: 0, assigned: 1, machinesOn: 2, delivered: 6 };
  Gold.step(s, 0);
  assert.equal(s.mission.completed, true);
  assert.equal(s.status, 'won');
  const kinds = s.lastEvents.map((e) => e.type);
  assert.ok(kinds.includes('mission_complete'));
});
