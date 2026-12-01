// Phase 4 Slice B — «انهيار المعرض» (rockfall + rescue). One scripted incident, ordered
// behind the drill seize, fully server-authoritative and deterministic: the east gate opens
// at 6 copper, the ceiling gives way, and a scout stays pinned behind a rubble plug until
// the miner works it through. The dust beyond the line is a real hazard.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');

const RF = M.MAP.rockfall;
const SURFACE = M.SURFACE;

const run = (s, ticks, mask = 0) => { for (let i = 0; i < ticks; i++) Sim.step(s, mask); return s; };
const standAt = (s, x, feet = SURFACE) => {
  s.player.x = x - s.player.w / 2;
  s.player.y = feet - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.player.upperRouteY = feet;
};
const firedOpen = (s) => {
  s.mission.counters.copper = 6;
  // Two ticks: the gate evaluation opens it, and the same pass fires the collapse once the
  // seize is out of the way (a fresh world has an intact drill, so nothing blocks it).
  run(s, 2);
};
const ctx = (s) => ({ rf: s.script.rockfall, events: (s.lastEvents || []).map((e) => e.type) });

test('a fresh mine has no collapse pending and no rubble in the world', () => {
  const s = Sim.freshState();
  assert.deepEqual(s.script.rockfall, { fired: false, resolved: false, at: 0, hp: RF.rubble.hp, dust: 0, warned: false });
  assert.equal(s.stats.rescues, 0);
  assert.equal(s.stats.dustDowns, 0);
  const platforms = Sim.levelOf(s).platforms;
  assert.equal(platforms.some((p) => p.kind === 'rubble'), false, 'no plug before the event fires');
});

test('the collapse fires when the east gate opens, not before', () => {
  const s = Sim.freshState();
  run(s, 3);
  assert.equal(s.script.rockfall.fired, false, 'the gallery holds on its own');
  s.mission.counters.copper = 5;
  run(s, 2);
  assert.equal(s.script.rockfall.fired, false, 'below the gate threshold nothing moves');
  s.mission.counters.copper = 6;
  run(s, 2);
  assert.equal(s.script.rockfall.fired, true);
  assert.ok(s.openGates.includes('gate-east'));
  const platforms = Sim.levelOf(s).platforms;
  assert.equal(platforms.filter((p) => p.kind === 'rubble').length, 1, 'the plug is a real body');
  const rub = platforms.find((p) => p.kind === 'rubble');
  assert.equal(rub.x, RF.rubble.x);
  assert.equal(rub.h, RF.rubble.h);
});

test('one incident at a time: the collapse waits for the seize to be resolved', () => {
  const s = Sim.freshState();
  s.bag = { copper: Sim.BAG_CAPACITY };   // full bag: seize is eligible right away
  s.mission.counters.copper = 6;
  run(s, 2);
  assert.equal(s.script.seize.fired, true, 'the drill seizes first (it is due its turn)');
  assert.equal(s.script.rockfall.fired, false, 'the collapse holds its fire');
  s.script.seize.resolved = true;   // the repair happened elsewhere (covered by the seize tests)
  run(s, 2);
  assert.equal(s.script.rockfall.fired, true, 'only then does the ceiling come down');
});

test('the plug blocks the walk east until it is mined through', () => {
  const s = Sim.freshState();
  firedOpen(s);
  standAt(s, 2900);
  run(s, 120, Sim.INPUT.RIGHT);
  assert.ok(s.player.x + s.player.w <= RF.rubble.x + 1, `the plug is solid (x=${s.player.x.toFixed(0)})`);
  assert.ok(s.player.x > 2700, 'the walk east made real progress up to the wall');
});

test('mining the plug is place-bound, needs no bag space, and frees the scout', () => {
  const s = Sim.freshState();
  firedOpen(s);   // fire first — a full copper bag would fire the seize and defer the collapse
  s.bag = { copper: Sim.BAG_CAPACITY };   // a full bag must not block the rescue
  standAt(s, RF.rubble.x - 40);
  const call = Sim.applyCommand(s, { type: 'mine_start' });
  assert.equal(call.ok, true);
  assert.equal(call.rockfall, true, 'the swing goes into the plug, not a vein');
  // Hold the pickaxe until the plug gives way.
  for (let i = 0; i < 400 && !s.script.rockfall.resolved; i++) Sim.step(s, Sim.INPUT.MINE);
  assert.equal(s.script.rockfall.resolved, true, 'the plug is down');
  assert.equal(s.script.rockfall.dust, 0, 'the dust has settled');
  assert.equal(s.stats.rescues, 1);
  assert.ok(Sim.bagTotal(s) === Sim.BAG_CAPACITY, 'the swing yielded ore, not space');
  const platforms = Sim.levelOf(s).platforms;
  assert.equal(platforms.some((p) => p.kind === 'rubble'), false, 'no phantom wall after the rescue');
});

test('walking away cancels the swing on the plug', () => {
  const s = Sim.freshState();
  firedOpen(s);
  standAt(s, RF.rubble.x - 40);
  Sim.applyCommand(s, { type: 'mine_start' });
  run(s, 10, Sim.INPUT.MINE);
  standAt(s, 2000);   // abandon the site
  run(s, 5, Sim.INPUT.LEFT);
  assert.equal(s.player.mining, null, 'the swing is abandoned when the miner leaves the wall');
});

test('the dust overcomes a miner who lingers — and stepping out recovers', () => {
  const s = Sim.freshState();
  firedOpen(s);
  standAt(s, 3100);   // deep inside the dust line, beyond the plug
  run(s, RF.dust.grace - 30);
  assert.equal(s.stats.dustDowns, 0, 'a short visit is survivable');
  standAt(s, 1200);   // step back into the clean gallery
  run(s, 120);        // decay 3×/tick resets the exposure
  standAt(s, 3100);
  run(s, RF.dust.grace - 30);
  assert.equal(s.stats.dustDowns, 0, 'exposure decayed while outside');
  run(s, 40);
  assert.equal(s.stats.dustDowns, 1, 'a long stay overcomes the miner');
  assert.equal(s.player.x, M.MAP.spawn.x, 'the miner wakes at the entrance');
  assert.equal(s.script.rockfall.resolved, false, 'the plug still stands');
  assert.equal(s.script.rockfall.dust, 0);
});

test('the rescue survives the snapshot round trip', () => {
  const s = Sim.freshState();
  firedOpen(s);
  standAt(s, RF.rubble.x - 40);
  Sim.applyCommand(s, { type: 'mine_start' });
  run(s, RF.rubble.ticksPerHit + 1, Sim.INPUT.MINE);   // one knock off the plug
  run(s, 10, 0);                                       // dust exposure builds a little too (standing in the line? no—west of it)
  const before = s.script.rockfall;
  const snap = Sim.snapshotOf(s);
  assert.equal(snap.script.rockfall.hp, before.hp);
  const restored = Sim.hydrate(snap);
  assert.deepEqual(restored.script.rockfall, snap.script.rockfall);
  assert.equal(restored.stats.rescues || 0, 0);
});

test('a pre-collapse save hydrates with a calm gallery', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  delete snap.script.rockfall;
  const restored = Sim.hydrate(snap);
  assert.deepEqual(restored.script.rockfall, { fired: false, resolved: false, at: 0, hp: RF.rubble.hp, dust: 0, warned: false });
});

test('a forged collapse state is re-clamped on hydrate', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  snap.script.rockfall = { fired: true, resolved: false, at: -5, hp: 99, dust: 10_000 };
  const restored = Sim.hydrate(snap);
  assert.equal(restored.script.rockfall.hp, RF.rubble.hp);
  assert.equal(restored.script.rockfall.dust, RF.dust.grace);
  assert.equal(restored.script.rockfall.at, 0);
});

test('two identical worlds reach the rescue identically (replay determinism)', () => {
  const build = () => {
    const s = Sim.freshState();
    firedOpen(s);
    standAt(s, RF.rubble.x - 40);
    Sim.applyCommand(s, { type: 'mine_start' });
    run(s, 90, Sim.INPUT.MINE);
    return s;
  };
  const a = build();
  const b = build();
  assert.equal(a.script.rockfall.hp, b.script.rockfall.hp);
  assert.equal(a.script.rockfall.dust, b.script.rockfall.dust);
  assert.equal(a.player.x, b.player.x);
  assert.equal(a.player.mining && a.player.mining.ticks, b.player.mining && b.player.mining.ticks);
});

test('resolved stays resolved across a reload — no phantom rubble, no second incident', () => {
  const s = Sim.freshState();
  firedOpen(s);
  standAt(s, RF.rubble.x - 40);
  run(s, 400, Sim.INPUT.MINE);   // plug gives way well inside 400 ticks (4×20)
  assert.equal(s.script.rockfall.resolved, true);
  assert.equal(s.stats.rescues, 1, 'the live world counts the rescue');
  const snap = Sim.snapshotOf(s);
  const restored = Sim.hydrate(snap);
  assert.equal(restored.script.rockfall.resolved, true, 'the beat stays resolved across a reload');
  assert.equal(Sim.levelOf(restored).platforms.some((p) => p.kind === 'rubble'), false);
  run(restored, 10);
  assert.equal(restored.script.rockfall.fired, true, 'a resolved beat never re-fires');
});
