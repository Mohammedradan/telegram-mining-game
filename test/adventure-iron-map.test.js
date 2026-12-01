// Geometry and world-data tests for the Iron Mine («الطبقة الثانية»), mirroring the Stone
// Mine's contract: everything is bigger than the viewport, collision is explicit data,
// gates seal passages, ladders connect floors, and every required target is reachable.
// Plus the iron-specific charter: heavier machinery tuning and a crusher-seize beat.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MapModule = require('../public/adventure/iron-mine-map');
const Stone = require('../public/adventure/stone-mine-rules');
const Iron = Stone.create(require('../public/platform-rules'), MapModule);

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

test('iron veins rest on floors and carry reviewable amounts; machinery chain is complete', () => {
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
  assert.equal(MAP.machines.find((m) => m.kind === 'drill').id, 'press-1', 'the iron incident targets the press');
});

test('crew work sites reference existing deposits and machines', () => {
  for (const site of MAP.crewSites) {
    if (site.deposit) assert.ok(MapModule.depositById(MAP, site.deposit));
    if (site.machine) assert.ok(MapModule.machineById(MAP, site.machine));
    assert.ok(['mine', 'haul', 'operate', 'repair'].includes(site.task));
  }
});

test('gates open on their own counters: iron quota opens the spur, deliveries open the vault', () => {
  const s = Iron.freshState();
  assert.deepEqual(s.openGates, []);
  s.mission.counters.iron = 8;
  Iron.step(s, 0);
  assert.deepEqual(s.openGates, ['gate-iron']);
  // The vault gate is the delivery quota; it stays shut behind 8 deliveries.
  assert.ok(!s.openGates.includes('gate-deep'));
  s.mission.counters.delivered = 8;
  Iron.step(s, 0);
  assert.deepEqual(s.openGates.sort(), ['gate-deep', 'gate-iron']);
});

test('a miner walks from the entrance to the first iron vein', () => {
  const s = Iron.freshState();
  let ticks = 0;
  while (s.player.x + s.player.w / 2 < 660 && ticks < 3000) {
    Iron.step(s, Iron.INPUT.RIGHT | Iron.INPUT.RUN);
    ticks++;
  }
  assert.ok(s.player.x + s.player.w / 2 >= 660, `walked to the vein (x=${(s.player.x + s.player.w / 2).toFixed(0)})`);
});

test('the crusher seizes on iron in the bag — copper does not', () => {
  const s = Iron.freshState();
  s.bag.copper = 12;
  Iron.step(s, 0);
  assert.equal(s.script.seize.fired, false, 'a bag of copper cannot trip an iron incident');
  s.bag.iron = 4;
  Iron.step(s, 0);
  assert.equal(s.script.seize.fired, true);
  assert.equal(s.machines['press-1'].broken, true);
  assert.equal(s.machines['press-1'].reason, 'seized');
  const kinds = s.lastEvents.map((e) => e.type);
  assert.ok(kinds.includes('incident') && kinds.includes('machine_broke'));
  // And the beat is one-way.
  const repaired = Iron.applyCommand(s, { type: 'machine', machineId: 'press-1', action: 'repair' });
  assert.equal(repaired.ok, true);
  assert.equal(s.script.seize.resolved, true);
  s.bag.iron = 12;
  for (let i = 0; i < 5; i++) Iron.step(s, 0);
  assert.equal(s.script.seize.fired, true, 'the incident never re-fires');
});

test('the heavier machinery wears out at its tuned limit, not the stone default', () => {
  const s = Iron.freshState();
  s.script.seize.fired = true;                 // raw wear, not the scripted beat
  Iron.applyCommand(s, { type: 'machine', machineId: 'press-1', action: 'start' });
  for (let i = 0; i < 480; i++) Iron.step(s, 0);
  assert.equal(s.machines['press-1'].broken, true, 'at 480 the press has seized');
  assert.ok(s.machines['press-1'].wear <= 480 + 1, 'it broke at the tuned limit, not at 720');
});

test('iron ships with no collapse beat: no rubble, no dust, no rockfall state', () => {
  const s = Iron.freshState();
  assert.equal(s.script.rockfall, null);
  for (let i = 0; i < 120; i++) Iron.step(s, Iron.INPUT.MINE);   // nothing to swing at
  assert.equal(s.script.rockfall, null);
  const snap = Iron.snapshotOf(s);
  assert.equal(snap.script.rockfall, null);
  const restored = Iron.hydrate(snap);
  assert.equal(restored.script.rockfall, null);
});

test('iron keeps its own manifest: 2 spare parts, not the stone 3', () => {
  const s = Iron.freshState();
  assert.equal(s.parts, 2);
});

test('snapshot round-trips and persistence drops forged zone ids', () => {
  const s = Iron.freshState();
  s.player.x = 1500;
  const snap = Iron.snapshotOf(s);
  assert.equal(snap.mapId, 'iron-mine');
  const restored = Iron.hydrate(snap);
  assert.equal(restored.mapId, 'iron-mine');
  assert.equal(restored.mission.id, 'iron-1');
  // The server pins mapId and version; a stone snapshot is not an iron save.
  const stoneSnap = require('../public/adventure/stone-mine-rules').snapshotOf(require('../public/adventure/stone-mine-rules').freshState());
  assert.notEqual(stoneSnap.mapId, snap.mapId);
  const api = require('../adventure-api');
  assert.equal(api.stone.safeSnapshot(stoneSnap).mapId, 'stone-mine');
  assert.equal(api.iron.safeSnapshot(stoneSnap), null, 'the iron endpoint refuses a stone save');
  assert.equal(api.stone.safeSnapshot(snap), null, 'the stone endpoint refuses an iron save');
  assert.equal(api.iron.safeSnapshot(snap).mapId, 'iron-mine');
});

test('the iron checkpoints are armed by proximity and resume from the last armed', () => {
  const s = Iron.freshState();
  const press = MAP.checkpoints.find((c) => c.id === 'press-base');
  s.player.x = press.x - s.player.w / 2;
  s.player.y = press.y - s.player.h;
  s.player.grounded = true;
  for (let i = 0; i < 6; i++) Iron.step(s, 0);
  assert.ok(s.checkpoints.includes('press-base'));
  Iron.respawn(s);
  assert.equal(s.player.x, press.x);
});

test('completing the iron mission wins the world', () => {
  const s = Iron.freshState();
  s.mission.counters = { copper: 0, iron: 8, gold: 0, crystal: 0, assigned: 1, machinesOn: 2, delivered: 8 };
  Iron.step(s, 0);
  assert.equal(s.mission.completed, true);
  assert.equal(s.status, 'won');
  const kinds = s.lastEvents.map((e) => e.type);
  assert.ok(kinds.includes('mission_complete'));
});
