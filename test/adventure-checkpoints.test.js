// Phase 4 — multi-checkpoint saves ("account-scoped checkpoint progression").
// Checkpoints arm by proximity (no command, no reward) and ride the same server-validated
// snapshot as secrets — so resume order is activation order, entry first.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');

const CP = (id) => M.MAP.checkpoints.find((c) => c.id === id);
const placeAt = (s, cp) => {
  s.player.x = cp.x - s.player.w / 2;
  s.player.y = cp.y - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.player.upperRouteY = null;
};
const settle = (s, ticks = 6) => { for (let i = 0; i < ticks; i++) Sim.step(s, 0); };

test('the mine ships the original four checkpoints plus one way point per deep leg', () => {
  // Phase 7 keeps the original four first (ids and order unchanged: an old save restores
  // exactly where it did) and appends the deep walk's way points after them.
  assert.deepEqual(M.MAP.checkpoints.slice(0, 4).map((c) => c.id), ['entry', 'lift-base', 'vault-w', 'east-depot']);
  assert.deepEqual(M.MAP.checkpoints.map((c) => c.id), [
    'entry', 'lift-base', 'vault-w', 'east-depot',
    'deep-gallery', 'deep-plaza', 'flooded-line', 'crystal-cave', 'bottom-w',
  ]);
  assert.equal(M.MAP.checkpoints[0].id, 'entry', 'entry stays first');
  // Every way point sits on a real floor and inside the world.
  for (const cp of M.MAP.checkpoints) {
    assert.ok(Object.values(M.MAP.levels).includes(cp.y), `${cp.id} stands on a declared floor`);
    assert.ok(cp.x > 0 && cp.x < M.MAP.width, `${cp.id} is inside the world`);
  }
  // The east way point must sit before the dust line or a dust death would respawn inside it.
  assert.ok(CP('east-depot').x < M.MAP.rockfall.dust.x, 'east-depot is upstream of the dust line');
});

test('a fresh world resumes at the mine mouth and arms nothing by itself', () => {
  const s = Sim.freshState();
  assert.deepEqual(s.checkpoints, ['entry']);
  Sim.respawn(s);
  assert.equal(s.player.x, CP('entry').x, 'left edge at the marker, like fresh spawn');
});

test('walking through a checkpoint arms it and persists through the snapshot', () => {
  const s = Sim.freshState();
  placeAt(s, CP('lift-base'));
  settle(s);
  assert.deepEqual(s.checkpoints, ['entry', 'lift-base']);
  const restored = Sim.hydrate(Sim.snapshotOf(s));
  assert.deepEqual(restored.checkpoints, ['entry', 'lift-base']);
});

test('a checkpoint on another level does not arm from above', () => {
  const s = Sim.freshState();
  s.player.x = CP('lift-base').x - s.player.w / 2;
  s.player.y = 150 - s.player.h;    // the upper walkway, directly overhead
  s.player.vx = 0;
  s.player.vy = 0;
  settle(s);
  assert.deepEqual(s.checkpoints, ['entry'], 'vertical distance disarms the switch');
});

test('activation order is resume order; the most recent armed checkpoint wins', () => {
  const s = Sim.freshState();
  placeAt(s, CP('lift-base'));
  settle(s);
  placeAt(s, CP('vault-w'));
  settle(s);
  assert.deepEqual(s.checkpoints, ['entry', 'lift-base', 'vault-w']);
  Sim.respawn(s);
  assert.ok(Math.abs(s.player.x - CP('vault-w').x) < 0.01);
  assert.ok(Math.abs(s.player.y + s.player.h - M.VAULT) < 0.01);
});

test('a dust death respawns at the last armed checkpoint, not the mine mouth', () => {
  const s = Sim.freshState();
  placeAt(s, CP('lift-base'));
  settle(s);
  // Arm the east way point too, then strand the miner deep inside the dust line.
  placeAt(s, CP('east-depot'));
  settle(s);
  s.player.x = 3000;
  s.player.y = M.SURFACE - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.script.rockfall = { fired: true, resolved: false, at: s.tick, hp: M.MAP.rockfall.rubble.hp, dust: M.MAP.rockfall.dust.grace - 1, warned: true };
  Sim.step(s, 0);
  const event = s.lastEvents.find((e) => e.type === 'respawn');
  assert.ok(event, 'dust death emitted a respawn');
  assert.equal(event.checkpoint, 'east-depot');
  assert.ok(Math.abs(s.player.x - CP('east-depot').x) < 0.01);
});

test('hydrate drops forged checkpoint ids, keeps known ones and always keeps entry', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  snap.checkpoints = ['lift-base', 'cheat-spawn', 'vault-w', 'user-made-camp'];
  const restored = Sim.hydrate(snap);
  assert.deepEqual(restored.checkpoints, ['entry', 'lift-base', 'vault-w']);
  // Duplicates collapse.
  const dup = Sim.snapshotOf(Sim.freshState());
  dup.checkpoints = ['lift-base', 'lift-base', 'vault-w'];
  assert.deepEqual(Sim.hydrate(dup).checkpoints, ['entry', 'lift-base', 'vault-w']);
});

test('a legacy snapshot without checkpoints resumes at the entry exactly as before', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  delete snap.checkpoints;
  const restored = Sim.hydrate(snap);
  assert.deepEqual(restored.checkpoints, ['entry']);
  Sim.respawn(restored);
  assert.equal(restored.player.x, CP('entry').x);
});

test('arming a checkpoint emits checkpoint_reached exactly once', () => {
  const s = Sim.freshState();
  placeAt(s, CP('vault-w'));
  const seen = [];
  for (let i = 0; i < 4; i++) {
    Sim.step(s, 0);
    seen.push(...s.lastEvents.filter((e) => e.type === 'checkpoint_reached'));
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].id, 'vault-w');
});
