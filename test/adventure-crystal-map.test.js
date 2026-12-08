'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MapModule = require('../public/adventure/crystal-mine-map');
const Stone = require('../public/adventure/stone-mine-rules');
const Rules = Stone.create(require('../public/platform-rules'), MapModule);
const { MAP } = MapModule;

test('Crystal is a separate world with its own dimensions, floors and frozen maze data', () => {
  assert.equal(MAP.id, 'crystal-mine');
  assert.equal(MAP.mission.id, 'crystal-1');
  assert.equal(MAP.width, 10400);            // Phase 7: the echo arm extended the world east
  assert.equal(MAP.height, 1320);
  assert.deepEqual(Object.values(MAP.levels), [360, 700, 1040]);
  assert.notEqual(MAP.width, require('../public/adventure/gold-mine-map').MAP.width);
  assert.ok(Object.isFrozen(MAP) && Object.isFrozen(MAP.platforms[0]) && Object.isFrozen(MAP.mission));
  assert.equal(new Set(MAP.deposits.map((v) => v.id)).size, MAP.deposits.length);
});

test('maze routes and gates are real collision, and opening a gate clears only its barrier', () => {
  const closed = MapModule.collisionFor(MAP, []);
  assert.ok(closed.solids.length > 5 && closed.ledges.length > 5);
  for (const gate of MAP.gates) {
    const barrier = closed.solids.find((box) => box.gate === gate.id);
    assert.ok(barrier, `${gate.id} physically blocks its passage`);
    assert.deepEqual([barrier.x, barrier.y, barrier.w, barrier.h], [gate.x, gate.y, gate.w, gate.h]);
  }
  const opened = MapModule.collisionFor(MAP, ['gate-crystal']).solids;
  assert.equal(opened.some((box) => box.gate === 'gate-crystal'), false);
  assert.equal(opened.some((box) => box.gate === 'gate-deep'), true);
  // Upper bridge is a continuous route with enough extent for camera navigation.
  const spans = MAP.platforms.filter((box) => box.kind === 'ledge' && box.route === 'upper').sort((a, b) => a.x - b.x);
  let reach = spans[0].x;
  for (const span of spans) {
    assert.ok(span.x <= reach + 1, `upper route gap at ${span.x}`);
    reach = Math.max(reach, span.x + span.w);
  }
  assert.ok(reach > 3900);
});

test('the service route contains deliberate floor breaks and both puzzle gates bridge them', () => {
  // The three v1 maze decks must keep their exact breaks. The arm hangs a fourth deck far east
  // (6800..7700) — it is a different room and must not be mistaken for part of the maze.
  const floors = MAP.platforms.filter((p) => p.y === MapModule.SERVICE && p.kind === 'floor' && p.x < 4200).sort((a, b) => a.x - b.x);
  assert.equal(floors.length, 3);
  const gaps = floors.slice(1).map((f, i) => [floors[i].x + floors[i].w, f.x]);
  assert.deepEqual(gaps, [[1400, 1400], [3210, 3290]]); // first deck transitions through lift, second through gate
  const gate = MAP.gates.find((g) => g.id === 'gate-deep');
  assert.equal(gate.x, 3210);
  assert.equal(gate.w, 80);
  assert.equal(gate.requires.objective, 'deliver-ore');
});

test('ladders start at a declared floor and land on explicit walkable platforms', () => {
  for (const ladder of MAP.ladders) {
    const top = MAP.platforms.find((p) => p.y === ladder.y && ladder.x + 14 >= p.x && ladder.x + 14 <= p.x + p.w);
    assert.ok(top, `${ladder.id} has a platform at the top`);
    assert.ok(Object.values(MAP.levels).includes(ladder.bottom));
    assert.ok(ladder.bottom > ladder.y);
  }
});

test('robot scout has a valid crystal survey site; machines and veins are addressable map data', () => {
  const scout = MAP.robots.find((r) => r.id === 'robot-1');
  assert.ok(scout && scout.allowed.includes('mine'));
  const site = MapModule.siteById(MAP, 'site-scout-a');
  assert.equal(site.task, 'mine');
  assert.equal(site.deposit, 'shelf-scout-crystal');
  assert.equal(MapModule.depositById(MAP, site.deposit).crewOnly, true);
  assert.ok(MapModule.machineById(MAP, 'cutter-1'));
  for (const deposit of MAP.deposits) {
    assert.ok(deposit.amount > 0 && Object.values(MAP.levels).includes(deposit.y));
  }
});

test('five mined crystals open the prism passage while the echo vault stays locked until deliveries', () => {
  const s = Rules.freshState();
  assert.deepEqual(s.openGates, []);
  s.mission.counters.crystal = 5;
  Rules.step(s, 0);
  assert.deepEqual(s.openGates, ['gate-crystal']);
  s.mission.counters.delivered = 7;
  Rules.step(s, 0);
  assert.equal(s.openGates.includes('gate-deep'), false);
  s.mission.counters.delivered = 8;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-deep'));
});

test('hidden chambers require proximity and inspection, persist, and cannot be collected twice', () => {
  const s = Rules.freshState();
  const secret = MAP.secrets.find((item) => item.id === 'cache-silent');
  assert.ok(secret);
  s.player.x = secret.x - s.player.w / 2;
  s.player.y = secret.y - s.player.h;
  assert.equal(MapModule.secretInReach(MAP, s.player, s.secrets).id, secret.id);
  assert.equal(Rules.applyCommand(s, { type: 'inspect', tick: 0 }).ok, true);
  assert.deepEqual(s.secrets, [secret.id]);
  assert.equal(Rules.applyCommand(s, { type: 'inspect', tick: 0 }).ok, false);
  assert.deepEqual(Rules.hydrate(Rules.snapshotOf(s)).secrets, [secret.id]);
});

test('player cannot mine the robot-only survey shelf; robot can be assigned to scout it', () => {
  const s = Rules.freshState();
  const vein = MapModule.depositById(MAP, 'shelf-scout-crystal');
  s.player.x = vein.x - s.player.w / 2;
  s.player.y = vein.y - s.player.h;
  assert.equal(Rules.applyCommand(s, { type: 'mine_start', tick: 0 }).reason, 'crew-only');
  const assignment = Rules.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-scout-a' });
  assert.equal(assignment.ok, true);
  assert.equal(s.robots['robot-1'].site, 'site-scout-a');
  for (let i = 0; i < 2600 && !s.mission.counters.robotScouted; i++) Rules.step(s, 0);
  assert.equal(s.mission.counters.robotScouted, 1, 'the scouting objective increments only after the robot mines the crew-only survey shelf');
  assert.ok(s.lastEvents.some((event) => event.type === 'robot_scouted'));
});

test('the cutter has a crystal-specific incident and crystal-specific machine balance', () => {
  assert.equal(MAP.tuning.incident.id, 'jam-cutter-1');
  assert.equal(MAP.tuning.incident.machineId, 'cutter-1');
  assert.equal(MAP.tuning.mineTicks.crystal, 44);
  assert.equal(MAP.tuning.sparePartsStart, 2);
  const s = Rules.freshState();
  s.bag.crystal = 2;
  Rules.step(s, 0);
  assert.equal(s.machines['cutter-1'].broken, true);
  assert.equal(s.script.seize.fired, true);
});

test('mission completion and snapshot identity are Crystal-specific', () => {
  const s = Rules.freshState();
  s.mission.counters = { copper: 0, iron: 0, gold: 0, crystal: 5, robotScouted: 1, assigned: 1, machinesOn: 2, delivered: 8 };
  Rules.step(s, 0);
  assert.equal(s.mission.completed, true);
  assert.equal(s.status, 'won');
  assert.equal(Rules.snapshotOf(s).mapId, 'crystal-mine');
  assert.equal(Rules.hydrate(Rules.snapshotOf(s)).mission.id, 'crystal-1');
  assert.equal(require('../adventure-api').crystal.safeSnapshot(require('../public/adventure/gold-mine-rules').snapshotOf(require('../public/adventure/gold-mine-rules').freshState())), null);
});
