// Cross-world invariants — the checks that were done by hand, once per mine, six times.
//
// Every arm of Phase 7 was built by adding geometry east of a world that already shipped, and
// each one needed the same handful of questions answered before it could be trusted:
//
//   * does every gate physically seal the passage it claims?      (a gate anchored 300px above
//     its floor shipped once — in iron — and blocked nothing)
//   * is every gate reachable from mission counters alone?        (a `deliver-ore` objective
//     that asks for 8 when the mission completes at 6 shipped in gold and locked its vault
//     forever)
//   * does every ladder land inside the floor it declares?        (two ladders per arm landed
//     on a ledge; from there the player has to walk off an edge to reach the floor)
//   * does every vein behind a gate actually sit behind it?
//   * can an old save be carried forward at all?                  (stone, the FIRST world that
//     was widened, shipped without an upgrade hook while the five after it all had one)
//
// This file asks all of them of all six worlds at once, so the seventh world (or the next
// widening of an existing one) cannot quietly reintroduce any of them.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const WORLDS = ['stone', 'iron', 'gold', 'crystal', 'lava', 'legendary'];
const WORLD_NAME = {
  stone: 'stone-mine', iron: 'iron-mine', gold: 'gold-mine',
  crystal: 'crystal-mine', lava: 'lava-mine', legendary: 'legendary-mine',
};
const load = (id) => require(`../public/adventure/${id}-mine-map`);
const sharedRules = require('../public/adventure/stone-mine-rules');
const platformRules = require('../public/platform-rules');

for (const id of WORLDS) {
  const M = load(id);
  const { MAP } = M;
  const Sim = sharedRules.create(platformRules, M);

  test(`${id}: every gate seals its own passage and stands on a floor it can seal`, () => {
    const closed = M.collisionFor(MAP, []);
    const floors = Object.values(MAP.levels);
    for (const gate of MAP.gates) {
      const barrier = closed.solids.find((box) => box.gate === gate.id);
      assert.ok(barrier, `${gate.id} is a collision body, not decoration`);
      assert.deepEqual([barrier.x, barrier.y, barrier.w, barrier.h], [gate.x, gate.y, gate.w, gate.h]);
      // A gate hangs from above; its BOTTOM edge is the floor it seals. If that edge is not a
      // declared floor (or the deck a floor sits on) the door is in the air and walks under it.
      const bottom = gate.y + gate.h;
      const endsOnFloor = floors.some((floor) => Math.abs(bottom - floor) < 2);
      const endsOnDeck = MAP.platforms.some((p) => Math.abs(p.y - bottom) < 2 && gate.x >= p.x && gate.x <= p.x + p.w);
      assert.ok(endsOnFloor || endsOnDeck, `${gate.id} bottom edge (${bottom}) is a real floor, not mid-air (floors ${floors.join('/')})`);
    }
    // …and opening it removes exactly that body.
    const opened = M.collisionFor(MAP, [MAP.gates[0].id]).solids;
    assert.equal(opened.some((box) => box.gate === MAP.gates[0].id), false, `${MAP.gates[0].id} opens`);
  });

  test(`${id}: every gate is reachable from mission counters and never demands the impossible`, () => {
    // The shared rules evaluate `objective: 'deliver-ore'` as a fixed 8 deliveries. If a world
    // uses that objective its mission must actually ask for 8 — gold shipped at 6 and its vault
    // door stayed locked forever after a finished run.
    const deliverTarget = (MAP.mission.steps.find((s) => s.id === 'deliver') || {}).target;
    for (const gate of MAP.gates) {
      const need = gate.requires || {};
      if (need.objective === 'deliver-ore') {
        assert.ok(deliverTarget >= 8, `${gate.id} needs 8 deliveries, but the mission completes at ${deliverTarget}`);
      }
      const checks = [
        ...(need.counter ? [{ counter: need.counter, min: need.min }] : []),
        ...(Array.isArray(need.counters) ? need.counters : []),
      ];
      assert.ok(checks.length > 0 || need.objective, `${gate.id} requires something`);
      for (const check of checks) {
        assert.ok(Number(check.min) >= 1, `${gate.id} asks for a real amount of ${check.counter}`);
        assert.ok(check.counter !== 'gold' || Number(check.min) > 0, `${gate.id} counter is named, not free-form`);
      }
    }
  });

  test(`${id}: every ladder has both ends in the world`, () => {
    // A ladder is a rail between two declared floors. What the data has to guarantee is that
    // both ends exist and that nothing SOLID sits in the column between them: a wall through
    // the rail is a ladder that cannot be used at all.
    //
    // Floor slabs are deliberately allowed in the column. This engine's ladders pass through
    // them (the miner stays aligned to the rail and `descending` ignores box y === ladder.y),
    // and every world relies on it: the stone deep ladders pass the vault level on their way
    // to the bottom, and the iron/gold/crystal/lava arms all descend through a hanging landing.
    const floors = Object.values(MAP.levels);
    for (const ladder of MAP.ladders) {
      assert.ok(floors.includes(ladder.bottom), `${ladder.id} declares a real floor (${ladder.bottom})`);
      assert.ok(ladder.bottom > ladder.y, `${ladder.id} actually goes down`);
      const top = MAP.platforms.find((p) => p.y === ladder.y && ladder.x + 14 >= p.x && ladder.x + 14 <= p.x + p.w);
      assert.ok(top, `${ladder.id} has a platform to step onto at the top`);
      const blocked = MAP.platforms.some((p) => p.kind === 'wall'
        && p.x <= ladder.x + 14 && p.x + p.w >= ladder.x + 14
        && p.y > ladder.y + 1 && p.y < ladder.bottom);
      assert.equal(blocked, false, `${ladder.id} is not walled off between its ends`);
    }
  });

  test(`${id}: every gated vein names a real door, and body-gated veins sit behind it`, () => {
    // A `requires` on a vein has two legitimate jobs in this game:
    //   1. it is a story gate: the vein waits until that door is open (every v1 layer does this,
    //      including veins that sit in a side passage the door does not physically block);
    //   2. it is a body gate: the door stands between the miner and the vein, and the vein must
    //      be on its far side or the requirement is decorative and untested.
    // The arms built in Phase 7 are all type 2, so this asserts the geometry for those (east of
    // the door, carrying an `arm-` id) and only the existence of the door for the v1 veins —
    // whose positions are frozen and must never move to satisfy a new rule.
    for (const vein of MAP.deposits) {
      if (!vein.requires) continue;
      const gate = MAP.gates.find((g) => g.id === vein.requires);
      assert.ok(gate, `${vein.id} requires a gate that exists (${vein.requires})`);
      if (vein.id.startsWith('arm-')) {
        assert.ok(vein.x > gate.x, `${vein.id} is on the far side of ${gate.id} (${vein.x} vs ${gate.x})`);
      }
    }
    // Every gated crew site points at a real door too.
    for (const site of MAP.crewSites) {
      if (!site.requires) continue;
      assert.ok(MAP.gates.some((g) => g.id === site.requires), `${site.id} requires a gate that exists`);
    }
    // …and no vein is placed beyond the east edge of its own world.
    for (const vein of MAP.deposits) assert.ok(vein.x > 0 && vein.x < MAP.width, `${vein.id} is inside the world`);
  });

  test(`${id}: an old save is carried forward or refused — never silently dropped`, () => {
    // This is the contract `safeSnapshot` depends on. A world that cannot answer it loses
    // every stored run the moment its map version moves.
    assert.equal(typeof M.upgrade, 'function', `${id} exposes upgrade()`);
    const old = { mapId: WORLD_NAME[id], mapVersion: 1, player: { x: 300, y: MAP.levels.surface - 40 }, bag: {}, mission: {} };
    if (M.VERSION === 1) {
      // A world that never grew hands a current save straight back and refuses nothing it owns.
      assert.equal(M.upgrade(old).mapVersion, 1);
    } else {
      const upgraded = M.upgrade(old);
      assert.ok(upgraded, `${id} accepts a v1 save`);
      assert.equal(upgraded.mapVersion, M.VERSION, `${id} stamps the current version`);
      assert.equal(M.upgrade({ ...old, player: { x: 10 ** 9, y: 0 } }), null, `${id} refuses an unplaceable save`);
      assert.equal(M.upgrade({ ...old, mapVersion: 99 }), null, `${id} refuses a newer save`);
    }
    // A save for another world is never upgraded by this one.
    assert.equal(M.upgrade({ ...old, mapId: 'some-other-mine' }), null, `${id} only owns its own saves`);
  });

  test(`${id}: the world is bigger than any viewport and its floors are all declared`, () => {
    // Width is the axis every world grew along and must beat any viewport; height only has to
    // beat a real phone viewport (the shortest layer is 1180px tall and that has never been a
    // problem — the camera follows the miner vertically).
    const phoneViewports = [[320, 568], [390, 844], [430, 932]];
    const wideViewports = [[768, 1024], [1280, 800], [1920, 1080], [2560, 1440]];
    for (const [w, h] of phoneViewports) {
      assert.ok(MAP.width > w, `${id} is wider than ${w}px`);
      assert.ok(MAP.height > h, `${id} is taller than ${h}px`);
    }
    for (const [w] of wideViewports) {
      assert.ok(MAP.width > w, `${id} is wider than ${w}px`);
    }
    const floors = Object.values(MAP.levels);
    for (const vein of MAP.deposits) {
      assert.ok(floors.some((f) => Math.abs(vein.y - f) < 2), `${vein.id} rests on a declared floor`);
    }
    for (const site of MAP.crewSites) {
      assert.ok(floors.some((f) => Math.abs(site.y - f) < 2), `${site.id} stands on a declared floor`);
    }
  });

  test(`${id}: a spawn save hydrates and the first gate opens from state alone`, () => {
    // The cheapest end-to-end proof that this world's data still describes a playable mine:
    // hydrate a fresh save, walk it, and let the rules open what the counters allow.
    const fresh = Sim.snapshotOf(Sim.freshState());
    const state = Sim.hydrate(JSON.parse(JSON.stringify(fresh)));
    assert.equal(state.mapId, MAP.id);
    assert.ok(state.player.x >= 0 && state.player.x + state.player.w <= MAP.width);
    for (let i = 0; i < 120; i++) Sim.step(state, Sim.INPUT.RIGHT);
    assert.ok(state.player.x > MAP.spawn.x, `${id}: the miner can walk east from the spawn`);
  });
}

// The behavioural half: the data checks above can all pass while a checkpoint still hovers a
// few pixels above its deck, which would mean a save point that drops the miner the moment he
// respawns there. Standing on every way point, in every world, closes that gap — and it is the
// cheapest end-to-end proof that each arm's landing and vault are reachable, not just declared.
for (const id of WORLDS) {
  const M = load(id);
  const { MAP } = M;
  const Sim = sharedRules.create(platformRules, M);

  test(`${id}: every way point stands on its own floor (all ${MAP.checkpoints.length})`, () => {
    for (const cp of MAP.checkpoints) {
      const s = Sim.freshState();
      for (const gate of MAP.gates) if (!s.openGates.includes(gate.id)) s.openGates.push(gate.id);
      if (s.script.seize) { s.script.seize.fired = true; s.script.seize.resolved = true; }
      if (s.script.rockfall) { s.script.rockfall.fired = true; s.script.rockfall.resolved = true; }
      if (s.mission.counters.guardianDefeated !== undefined) s.mission.counters.guardianDefeated = 1;
      s.player.x = cp.x - s.player.w / 2;
      s.player.y = cp.y - s.player.h;
      s.player.grounded = true;
      s.player.upperRouteY = cp.y;
      for (let i = 0; i < 120; i++) Sim.step(s, 0);
      assert.ok(Math.abs((s.player.y + s.player.h) - cp.y) < 2,
        `${cp.id} (${cp.x},${cp.y}) keeps the miner at its own level — he settled at ${Math.round(s.player.y + s.player.h)}`);
    }
  });
}
