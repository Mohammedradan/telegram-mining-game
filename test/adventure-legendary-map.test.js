'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MapModule = require('../public/adventure/legendary-mine-map');
const StoneRules = require('../public/adventure/stone-mine-rules');
const Rules = StoneRules.create(require('../public/platform-rules'), MapModule);
const { MAP } = MapModule;

test('Legendary is a distinct endgame map with three decks, archive logistics and a guardian chamber', () => {
  assert.equal(MAP.id, 'legendary-mine');
  assert.equal(MAP.mission.id, 'legendary-1');
  assert.equal(MAP.width, 11800);          // Phase 7: the star arm extended the endgame east
  assert.equal(MAP.height, 1480);
  assert.deepEqual(Object.values(MAP.levels), [400, 820, 1240]);
  assert.notEqual(MAP.width, require('../public/adventure/lava-mine-map').MAP.width);
  assert.ok(Object.isFrozen(MAP) && Object.isFrozen(MAP.rockfall) && Object.isFrozen(MAP.rockfall.guardian));
  assert.equal(MAP.rockfall.hazardType, 'guardian');
  assert.equal(MAP.rockfall.guardian.requiredMachines, 2);
  assert.equal(MAP.tuning.deliveryOre, 'crystal');
});

test('archive passages and vertical routes are collision-backed and connected', () => {
  const closed = MapModule.collisionFor(MAP, []);
  for (const gate of MAP.gates) assert.ok(closed.solids.some((solid) => solid.gate === gate.id));
  const upper = MAP.platforms.filter((platform) => platform.kind === 'ledge' && platform.route === 'upper').sort((a, b) => a.x - b.x);
  let reach = upper[0].x;
  for (const span of upper) {
    assert.ok(span.x <= reach + 1, `upper catwalk gap at ${span.x}`);
    reach = Math.max(reach, span.x + span.w);
  }
  assert.ok(reach > 4800);
  for (const ladder of MAP.ladders) {
    assert.ok(Object.values(MAP.levels).includes(ladder.bottom));
    assert.ok(MAP.platforms.some((platform) => platform.y === ladder.y && ladder.x >= platform.x && ladder.x <= platform.x + platform.w));
  }
});

test('the archive gate requires logistics, a repaired cutter and two coordinated workers', () => {
  for (const counters of [
    { teamAssigned: 1, machineRepaired: 1, delivered: 8 },
    { teamAssigned: 2, machineRepaired: 0, delivered: 8 },
    { teamAssigned: 2, machineRepaired: 1, delivered: 7 },
  ]) {
    const blocked = Rules.freshState();
    Object.assign(blocked.mission.counters, counters);
    Rules.step(blocked, 0);
    assert.equal(blocked.openGates.includes('gate-archive'), false, `gate should reject ${JSON.stringify(counters)}`);
  }
  const s = Rules.freshState();
  s.mission.counters.teamAssigned = 2;
  s.mission.counters.machineRepaired = 1;
  s.mission.counters.delivered = 8;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-archive'));
  assert.equal(s.script.rockfall.fired, false, 'guardian encounter waits until the scripted repair is recorded');
});

test('worker coordination records two distinct concurrent assignments', () => {
  const s = Rules.freshState();
  const first = Rules.assignWorker(s, 'worker-1', 'site-mine-a');
  const second = Rules.assignWorker(s, 'worker-2', 'site-haul-a');
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(s.mission.counters.teamAssigned, 2);
});

test('the resonance seizure, repair and paired machinery unlock a pulse-hazard guardian fight', () => {
  const s = Rules.freshState();
  s.mission.counters.crystal = 5;
  s.mission.counters.teamAssigned = 2;
  s.mission.counters.delivered = 8;
  s.bag.crystal = 7;
  Rules.step(s, 0);
  assert.equal(s.script.seize.fired, true);
  assert.equal(s.script.rockfall.fired, false);
  assert.equal(s.machines['drill-1'].broken, true);

  const repair = Rules.applyCommand(s, { type: 'machine', machineId: 'drill-1', action: 'repair' });
  assert.equal(repair.ok, true);
  assert.equal(s.mission.counters.machineRepaired, 1);
  Rules.applyCommand(s, { type: 'machine', machineId: 'drill-1', action: 'start' });
  Rules.applyCommand(s, { type: 'machine', machineId: 'conveyor-1', action: 'start' });
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-archive'));
  assert.equal(s.script.rockfall.fired, true);

  const target = MAP.rockfall.rubble;
  s.player.x = target.x - s.player.w / 2 - 40;
  s.player.y = target.y - s.player.h;
  s.player.grounded = true;
  Rules.applyCommand(s, { type: 'machine', machineId: 'conveyor-1', action: 'stop' });
  assert.equal(Rules.rockfallInReach(s), null, 'one running machine cannot suppress the guardian shield');
  Rules.applyCommand(s, { type: 'machine', machineId: 'conveyor-1', action: 'start' });
  assert.ok(Rules.rockfallInReach(s));
  assert.equal(Rules.applyCommand(s, { type: 'mine_start', tick: s.tick }).ok, true);
  assert.equal(s.player.mining.rockfall, true);
  let defeated = false;
  for (let i = 0; i < target.hp * target.ticksPerHit + 4; i++) {
    Rules.step(s, Rules.INPUT.MINE);
    defeated ||= s.lastEvents.some((event) => event.type === 'guardian_defeated');
  }
  assert.equal(s.script.rockfall.resolved, true);
  assert.equal(s.mission.counters.guardianDefeated, 1);
  assert.equal(s.stats.guardiansDefeated, 1);
  assert.equal(defeated, true);
  assert.ok(s.openGates.includes('gate-core'));
  assert.equal(s.mission.completed, true);
  assert.equal(Rules.hydrate(Rules.snapshotOf(s)).mission.completed, true);
});
