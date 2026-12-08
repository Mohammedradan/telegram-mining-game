'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MapModule = require('../public/adventure/lava-mine-map');
const StoneRules = require('../public/adventure/stone-mine-rules');
const Rules = StoneRules.create(require('../public/platform-rules'), MapModule);
const { MAP } = MapModule;

test('Lava is a distinct three-level world with fissures, a pressure deck and a cooling vault', () => {
  assert.equal(MAP.id, 'lava-mine');
  assert.equal(MAP.mission.id, 'lava-1');
  assert.deepEqual(Object.values(MAP.levels), [380, 740, 1100]);
  assert.equal(MAP.width, 9800);           // Phase 7: the ash arm extended the world east
  assert.equal(MAP.height, 1280);
  // The v1 crust is physically broken by magma fissures. The arm adds three more spans far
  // east — a different room, and it must not be counted as part of the old crust.
  const floors = MAP.platforms.filter((p) => p.kind === 'floor' && p.y === MapModule.SURFACE && p.x < 3900);
  assert.equal(floors.length, 3, 'the surface is physically broken by magma fissures');
  assert.notEqual(MAP.width, require('../public/adventure/crystal-mine-map').MAP.width);
  assert.ok(Object.isFrozen(MAP) && Object.isFrozen(MAP.rockfall));
});

test('gates are collision-backed and the lava quota opens the foundry route', () => {
  const closed = MapModule.collisionFor(MAP, []);
  for (const gate of MAP.gates) assert.ok(closed.solids.some((box) => box.gate === gate.id), `${gate.id} seals its passage`);
  const s = Rules.freshState();
  s.mission.counters.lava = 4;
  Rules.step(s, 0);
  assert.ok(s.openGates.includes('gate-lava'));
  assert.equal(s.script.rockfall.fired, false, 'the steam rescue waits for the drill incident to be repaired');
  s.script.seize.resolved = true;
  Rules.step(s, 0);
  assert.equal(s.script.rockfall.fired, true);
});

test('the steam plume is a real persisted exposure hazard and emergency shutdown cools it', () => {
  const s = Rules.freshState();
  s.mission.counters.lava = 4;
  s.bag.lava = 6;
  Rules.step(s, 0);
  assert.equal(s.script.seize.fired, true);
  assert.equal(s.script.rockfall.fired, false);
  assert.equal(Rules.applyCommand(s, { type: 'machine', machineId: 'drill-1', action: 'repair' }).ok, true);
  Rules.step(s, 0);
  assert.equal(s.script.rockfall.fired, true);
  s.player.x = 2700;
  s.player.y = MapModule.SURFACE - s.player.h;
  s.player.grounded = true;
  Rules.applyCommand(s, { type: 'machine', machineId: 'drill-1', action: 'stop' });
  assert.equal(s.mission.counters.emergencyShutdown, 0, 'stopping an already idle drill is not an emergency response');
  Rules.applyCommand(s, { type: 'machine', machineId: 'drill-1', action: 'start' });
  for (let i = 0; i < 30; i++) Rules.step(s, 0);
  assert.ok(s.script.rockfall.dust > 0);
  const stop = Rules.applyCommand(s, { type: 'machine', machineId: 'drill-1', action: 'stop' });
  assert.equal(stop.ok, true);
  assert.equal(s.script.rockfall.shutdown, true);
  assert.equal(s.mission.counters.emergencyShutdown, 1);
  for (let i = 0; i < 20; i++) Rules.step(s, 0);
  assert.ok(s.script.rockfall.dust < 30, 'shutdown cools/clears accumulated exposure');
  const saved = Rules.snapshotOf(s);
  assert.equal(saved.script.rockfall.shutdown, true);
  assert.equal(Rules.hydrate(saved).script.rockfall.shutdown, true);
});

test('the repair and rescue chain is deterministic after the pressure incident', () => {
  const s = Rules.freshState();
  s.mission.counters.lava = 4;
  s.bag.lava = 6;
  Rules.step(s, 0);  // gate opens; the threshold triggers the deterministic drill seizure
  assert.equal(s.machines['drill-1'].broken, true);
  assert.equal(s.script.seize.fired, true);
  assert.equal(s.script.rockfall.fired, false, 'steam waits for the failed drill to be repaired');
  const repair = Rules.applyCommand(s, { type: 'machine', machineId: 'drill-1', action: 'repair' });
  assert.equal(repair.ok, true);
  assert.equal(s.mission.counters.machineRepaired, 1);
  assert.equal(s.script.seize.resolved, true);
  Rules.step(s, 0);  // the pressure incident begins after the repair
  assert.equal(s.script.rockfall.fired, true);

  const plug = MAP.rockfall.rubble;
  s.player.x = plug.x - s.player.w / 2 - 40;
  s.player.y = plug.y - s.player.h;
  s.player.grounded = true;
  const begin = Rules.applyCommand(s, { type: 'mine_start', tick: s.tick });
  assert.equal(begin.ok, true);
  assert.equal(s.player.mining.rockfall, true);
  let rescueEventSeen = false;
  for (let i = 0; i < plug.hp * plug.ticksPerHit + 2; i++) {
    Rules.step(s, Rules.INPUT.MINE);
    rescueEventSeen ||= s.lastEvents.some((event) => event.type === 'rescue_done');
  }
  assert.equal(s.script.rockfall.resolved, true);
  assert.equal(s.mission.counters.rescued, 1);
  assert.equal(rescueEventSeen, true);
});

test('Lava ore is delivered by its own production line and survives authoritative snapshots', () => {
  assert.equal(MAP.tuning.deliveryOre, 'lava');
  assert.equal(require('../adventure-api').ORE_TYPES.includes('lava'), true);
  assert.equal(MAP.tuning.incident.machineId, 'drill-1');
  assert.equal(MAP.tuning.incident.ore, 'lava');
  assert.equal(MAP.tuning.incident.afterOre, 6);

  const s = Rules.freshState();
  s.bag.lava = 3;
  s.machines['warehouse-1'].status = 'working';
  s.machines['cart-1'].cargo = 1;
  for (let i = 0; i < 60; i++) Rules.step(s, 0);
  assert.equal(s.warehouse.stored.lava, 1, 'the line stores Lava, not the fallback Copper');
  const restored = Rules.hydrate(Rules.snapshotOf(s));
  assert.equal(restored.bag.lava, 3);
  assert.equal(restored.warehouse.stored.lava, 1);
});

test('Lava mission completion requires shutdown, repair, rescue and the cooling-vault delivery', () => {
  const s = Rules.freshState();
  s.mission.counters = { copper: 0, iron: 0, gold: 0, crystal: 0, lava: 4, assigned: 0, machinesOn: 0, delivered: 8, emergencyShutdown: 1, machineRepaired: 1, rescued: 1 };
  Rules.step(s, 0);
  assert.equal(s.mission.completed, true);
  assert.equal(s.status, 'won');
  assert.equal(Rules.snapshotOf(s).mapId, 'lava-mine');
});
