// Phase 4 Slice C — «المعرض العلوي»: the three dead-end walkways become one continuous
// high route, and the map gains three optional discoveries. Discovery contract is unchanged:
// proximity + inspect, persisted flag, no resources, server-validated.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');

const run = (s, ticks, mask = 0) => { for (let i = 0; i < ticks; i++) Sim.step(s, mask); return s; };
const standAt = (s, x, feet) => {
  s.player.x = x - s.player.w / 2;
  s.player.y = feet - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.player.upperRouteY = feet;
};

const walkways = M.MAP.platforms
  .filter((p) => p.kind === 'ledge' && p.route === 'upper')
  .map((p) => ({ x: p.x, w: p.w }))
  .sort((a, b) => a.x - b.x);

test('the upper walkway is now one continuous timber route', () => {
  // Phase 7: the deep half adds its own spans; the ROUTE is still one continuous plank
  // line from the entrance to the far east of the new rock.
  assert.ok(walkways.length >= 5, 'the original five spans are still there');
  let span = walkways[0].x;
  for (const box of walkways) {
    assert.ok(box.x <= span + 1, `a gap in the high route before x=${box.x}`);
    span = Math.max(span, box.x + box.w);
  }
  assert.ok(span >= M.MAP.width - 200, `the route reaches the eastern walkway end (${span.toFixed(0)})`);
  assert.equal(walkways[0].x, 180, 'the route starts above the entrance');
  // The original five spans still exist, unchanged.
  for (const x of [180, 880, 1500, 2060, 2760]) {
    assert.ok(walkways.some((box) => box.x === x), `the v1 span at ${x} is untouched`);
  }
});

test('a miner can walk the whole high route without touching the floors', () => {
  const s = Sim.freshState();
  s.player.x = 200 - s.player.w / 2;
  s.player.y = 150 - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.player.upperRouteY = null;
  let ticks = 0;
  while (s.player.x + s.player.w / 2 < 3100 && ticks < 2500) {
    Sim.step(s, Sim.INPUT.RIGHT | Sim.INPUT.RUN);
    ticks++;
  }
  assert.ok(s.player.x + s.player.w / 2 >= 3100, `walked the route end to end (x=${(s.player.x + s.player.w / 2).toFixed(0)} in ${ticks} ticks)`);
  assert.ok(Math.abs(s.player.y + s.player.h - 150) < 2, `stayed on the walkway (feet=${(s.player.y + s.player.h).toFixed(0)})`);
});

test('every secret in the map is findable, inspectable and persists', () => {
  assert.ok(M.MAP.secrets.length >= 4, 'cache-side plus the three Slice C finds');
  for (const id of ['cache-side', 'cache-west', 'cache-east', 'map-vault']) {
    assert.ok(M.MAP.secrets.some((sec) => sec.id === id), `the v1 find ${id} is still there`);
  }
  for (const secret of M.MAP.secrets) {
    const s = Sim.freshState();
    standAt(s, secret.x, secret.y);
    // The vault floor expects feet at the vault line; walkway finds stand on the planks.
    const found = Sim.applyCommand(s, { type: 'inspect' });
    assert.equal(found.ok, true, `inspected ${secret.id}`);
    assert.equal(found.id, secret.id);
    assert.deepEqual(s.secrets, [secret.id]);
    // Inspecting again yields nothing new.
    const again = Sim.applyCommand(s, { type: 'inspect' });
    assert.equal(again.ok, false);
    assert.equal(again.reason, 'nothing-here');
    // And the flag survives the snapshot round trip.
    const restored = Sim.hydrate(Sim.snapshotOf(s));
    assert.deepEqual(restored.secrets, [secret.id]);
  }
});

test('the inspect prompt geometry overlaps the find radius', () => {
  // The scene lights the ★ button within 70px; the rules grant the find within the secret's
  // own radius. If a radius ever shrank below the prompt range, a lit button would lie.
  for (const secret of M.MAP.secrets) {
    assert.ok(secret.radius >= 70, `${secret.id} radius (${secret.radius}) covers the prompt range`);
  }
});

test('a forged secret id is wiped on hydrate; known ones survive in order', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  snap.secrets = ['map-vault', 'cheat-cache', 'cache-west', 'cache-side', 'made-up-room'];
  const restored = Sim.hydrate(snap);
  assert.deepEqual(restored.secrets, ['map-vault', 'cache-west', 'cache-side']);
});

test('the Slice C caches sit above the walkway line and the vault find on the floor', () => {
  const byId = Object.fromEntries(M.MAP.secrets.map((s) => [s.id, s]));
  for (const id of ['cache-west', 'cache-east']) {
    assert.equal(byId[id].y, 150, `${id} hovers over the walkway`);
    const onRoute = walkways.some((box) => byId[id].x >= box.x && byId[id].x <= box.x + box.w);
    assert.ok(onRoute, `${id} is above a plank a miner can stand on`);
  }
  assert.equal(byId['map-vault'].y, M.VAULT, 'the vault find rests on the vault floor');
});
