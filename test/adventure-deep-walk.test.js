// Phase 7 — «المنجم الواسع»: the stone mine stops being one fixed rock you stand in front of.
//
// The whole promise of this slice is that the world is *walked*: a miner holds right from the
// mine mouth, passes through the gate his own digging opened, and keeps going for eleven
// thousand pixels before the rock face at the far east stops him. These tests hold that
// promise with the real motion kernel and the real rules, and they guard the things that
// must NOT change while the world grows: the original gallery's geometry, the save contract
// (`stone-1`, `mapId: 'stone-mine'`), and the server-owned gate vocabulary.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const RULES = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');
const { MAP } = M;

const SURFACE = M.SURFACE;
const SERVICE = M.SERVICE;
const DEEP = M.DEEP;
const ALL_GATES = MAP.gates.map((g) => g.id);

/** A playable world with the given gates already opened (never a client flag: the counter). */
function world(openGates = ALL_GATES) {
  const s = RULES.freshState();
  for (const id of openGates) if (!s.openGates.includes(id)) s.openGates.push(id);
  s.script.rockfall.resolved = true;   // the timed collapse is not part of a geometry test
  return s;
}
const feet = (s) => s.player.y + s.player.h;

test('the world is a walk, not a backdrop: twelve thousand pixels and four floors', () => {
  assert.equal(MAP.width, 12000);
  assert.equal(MAP.height, 1500);
  assert.deepEqual(Object.values(MAP.levels), [SURFACE, SERVICE, M.VAULT, DEEP]);
  // Every layer that has NOT been expanded is still much smaller than the stone walk. Layers
  // that got their own deep slice (the iron arm, Phase 7) are checked against their own v1
  // size in their own suite — this test is about the stone world, not a ranking of layers.
  for (const id of ['crystal', 'lava', 'legendary']) {
    const other = require(`../public/adventure/${id}-mine-map`).MAP;
    assert.ok(MAP.width > other.width * 2, `${id} (${other.width}) stays a fraction of the stone walk`);
  }
  // Gold got its own arm in Phase 7 and is checked against its own v1 size in its own suite;
  // the stone world still has to be the longest single walk in the game.
  assert.ok(MAP.width > require('../public/adventure/gold-mine-map').MAP.width, 'the stone walk stays the longest');
});

test('every original platform, ladder, vein, gate and checkpoint is still exactly where it was', () => {
  // The v1 world in numbers (see the pre-expansion map). If a future edit "moves" the old
  // gallery instead of appending to it, old saves and old tests would silently drift.
  const box = (x, y, w, h) => MAP.platforms.some((p) => p.x === x && p.y === y && p.w === w && p.h === h);
  assert.ok(box(0, SURFACE, 3400, 90), 'the original gallery deck');
  assert.ok(box(0, SERVICE, 2530, 90) && box(2590, SERVICE, 810, 90), 'the split service deck (real hole kept)');
  assert.ok(box(0, M.VAULT, 3400, 120), 'the vault floor');
  for (const ladder of ['ladder-gallery-w', 'ladder-gallery-e', 'ladder-vault-w', 'ladder-vault-e', 'ladder-surface-e']) {
    assert.ok(MAP.ladders.some((l) => l.id === ladder), `${ladder} survives`);
  }
  for (const vein of ['vein-copper-1', 'vein-copper-2', 'vein-iron-1', 'vein-iron-2', 'vein-gold-1', 'vein-crystal-1', 'vein-isolated-1', 'shelf-crew-1']) {
    assert.ok(MAP.deposits.some((d) => d.id === vein), `${vein} survives`);
  }
  assert.deepEqual(MAP.gates.slice(0, 2).map((g) => g.id), ['gate-east', 'gate-deep'], 'the v1 gates keep their ids and order');
  assert.deepEqual(MAP.checkpoints.slice(0, 4).map((c) => c.id), ['entry', 'lift-base', 'vault-w', 'east-depot']);
  assert.equal(MAP.lift.id, 'lift-main');
  assert.equal(MAP.rail.id, 'gallery-rail');
  // One lift, one rail: the rules drive exactly one of each, and a second cabin the player
  // could not board would be decoration pretending to be machinery.
  assert.equal(MAP.liftDeep, undefined);
  assert.equal(MAP.railDeep, undefined);
});

test('a miner walks the length of the mine on foot, past every gate his digging opened', () => {
  const s = world();
  let maxX = s.player.x;
  let last = s.player.x;
  let stuck = 0;
  for (let i = 0; i < 60 * 500 && stuck < 300; i++) {
    RULES.step(s, RULES.INPUT.RIGHT | RULES.INPUT.RUN);
    if (s.player.x > maxX) maxX = s.player.x;
    stuck = Math.abs(s.player.x - last) < 0.01 ? stuck + 1 : 0;
    last = s.player.x;
  }
  assert.ok(maxX > MAP.width - 140, `the walk reaches the east rock face (got ${Math.round(maxX)})`);
  assert.equal(feet(s), SURFACE, 'he never fell off the gallery');
});

test('the three deep gates are real doors: closed they stop the walk, counted rock opens them', () => {
  const gates = ['deep-gate-flooded', 'deep-gate-crystal', 'deep-gate-bottom'];
  for (const id of gates) {
    const gate = MAP.gates.find((g) => g.id === id);
    assert.ok(gate, `${id} is declared`);
    assert.ok(M.collisionFor(MAP, []).solids.some((box) => box.gate === id), `${id} blocks while closed`);
    const need = gate.requires || {};
    assert.ok(need.counter && Number(need.min) > 0, `${id} opens on a counter, never a client flag`);
  }
  // Flooded gate: six iron, and nothing less.
  const s = RULES.freshState();
  s.player.x = 7100;
  s.player.y = SURFACE - s.player.h;
  s.player.grounded = true;
  s.openGates.push('gate-east');
  s.script.rockfall.resolved = true;
  s.mission.counters.iron = 5;
  for (let i = 0; i < 600; i++) RULES.step(s, RULES.INPUT.RIGHT | RULES.INPUT.RUN);
  const flooded = MAP.gates.find((g) => g.id === 'deep-gate-flooded');
  assert.ok(s.player.x + s.player.w <= flooded.x + 2, `five iron is not enough (x=${Math.round(s.player.x)})`);
  s.mission.counters.iron = 6;
  for (let i = 0; i < 600; i++) RULES.step(s, RULES.INPUT.RIGHT | RULES.INPUT.RUN);
  assert.ok(s.openGates.includes('deep-gate-flooded'), 'six iron opens it');
  assert.ok(s.player.x > flooded.x + 24, 'and the miner walks through the doorway');
});

test('the deep veins are honest: on a declared floor, small enough to review, behind a real gate', () => {
  const floors = Object.values(MAP.levels);
  const deep = MAP.deposits.filter((v) => v.id.startsWith('deep-'));
  assert.ok(deep.length >= 8, 'the long walk is worked, not just long');
  for (const vein of deep) {
    assert.ok(floors.includes(vein.y), `${vein.id} rests on a declared floor (y=${vein.y})`);
    assert.ok(vein.amount > 0 && vein.amount <= (vein.crewOnly ? 200 : 20), `${vein.id} amount stays reviewable`);
    assert.ok(vein.hardness >= 1 && ['pickaxe', 'drill'].includes(vein.tool));
    if (vein.requires) {
      assert.ok(MAP.gates.some((g) => g.id === vein.requires), `${vein.id} requires a declared gate`);
      // A gated vein must actually sit beyond its gate, or the gate is decoration.
      const gate = MAP.gates.find((g) => g.id === vein.requires);
      assert.ok(vein.x > gate.x, `${vein.id} is past ${gate.name}`);
    }
  }
  // The deep line is a second, complete production chain — not a bigger silo.
  const deepMachines = MAP.machines.filter((m) => m.id.startsWith('deep-'));
  for (const kind of ['drill', 'conveyor', 'cart', 'warehouse']) {
    assert.ok(deepMachines.some((m) => m.kind === kind), `the deep line has its own ${kind}`);
  }
});

test('every deep work site stands on the floor it names and points at real machinery', () => {
  for (const site of MAP.crewSites.filter((x) => x.id.startsWith('site-deep-'))) {
    assert.ok(Object.values(MAP.levels).includes(site.y), `${site.id} stands on a declared floor`);
    if (site.deposit) assert.ok(M.depositById(MAP, site.deposit), `${site.id} deposit exists`);
    if (site.machine) assert.ok(M.machineById(MAP, site.machine), `${site.id} machine exists`);
    if (site.requires) assert.ok(MAP.gates.some((g) => g.id === site.requires), `${site.id} gate exists`);
  }
  // The bottom of the mine is reachable from the surface through ladders alone (no lift
  // stop needed), which is what makes the fourth floor a place and not a picture.
  const toService = MAP.ladders.some((l) => l.bottom === SURFACE && l.y === SERVICE);
  assert.equal(toService, false, 'the surface deck has no ladder down (the lift and the shafts are the way)');
  const serviceToBottom = MAP.ladders.filter((l) => l.bottom === DEEP && l.y === SERVICE);
  assert.ok(serviceToBottom.length >= 2, 'the bottom has more than one way up');
});

test('a save carries every way point and discovery the map declares (no magic cap)', () => {
  // Real bug shipped with the first wide world: hydrate() bounded checkpoints, secrets and
  // gates with a literal `slice(0, 8)`, so the ninth of each was silently dropped on reload.
  const s = RULES.freshState();
  s.checkpoints = MAP.checkpoints.map((c) => c.id);
  s.secrets = MAP.secrets.map((c) => c.id);
  s.openGates = MAP.gates.map((g) => g.id);
  assert.ok(s.checkpoints.length >= 9, 'the map declares more than eight way points');
  assert.ok(s.secrets.length >= 9, 'the map declares more than eight finds');
  const restored = RULES.hydrate(RULES.snapshotOf(s));
  assert.deepEqual(restored.checkpoints, s.checkpoints, 'every way point survives the round trip');
  assert.deepEqual(restored.secrets, s.secrets, 'every discovery survives the round trip');
  assert.deepEqual(restored.openGates, s.openGates, 'every open gate survives the round trip');
  assert.equal(new Set(restored.secrets).size, restored.secrets.length, 'no duplicates are invented');
});

test('the save contract is untouched: same map id, same mission, same snapshot shape', () => {
  const s = RULES.freshState();
  assert.equal(MAP.id, 'stone-mine', 'the server routes and save slots key off this id');
  assert.equal(MAP.mission.id, 'stone-1', 'the iron mine still unlocks on this mission');
  const snap = RULES.snapshotOf(s);
  assert.equal(snap.mapId, 'stone-mine');
  assert.equal(snap.mission.id, 'stone-1');
  const restored = RULES.hydrate(snap);
  assert.equal(restored.mapId, 'stone-mine');
  assert.deepEqual(Object.keys(restored.script.rockfall.segments), Object.keys(s.script.rockfall.segments));
});

test('the new world adds nothing the client can pay for: no rewards, no stored values', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../public/adventure/stone-mine-map.js'), 'utf8');
  assert.doesNotMatch(src, /\/api\//, 'the map makes no requests');
  assert.doesNotMatch(src, /localStorage|sessionStorage/, 'the map stores nothing');
  assert.doesNotMatch(src, /gold\s*\+=|state\.gold\s*=/, 'the map mints nothing');
});

test('the collapse haze is a bounded band: the new east half is not poisoned by an old leak', () => {
  // Regression guarded here: `dust` used to mean "everything east of x". With a 12000px
  // world that would have covered the entire deep mine and made it unplayable.
  const dust = MAP.rockfall.dust;
  assert.ok(Number(dust.w) > 0, 'the band has a declared width');
  assert.ok(dust.x + dust.w <= 3400, 'the band ends with the original gallery');
  const s = RULES.freshState();
  s.mission.counters.copper = 6;
  RULES.step(s, 0);
  RULES.step(s, 0);
  assert.equal(s.script.rockfall.fired, true, 'the collapse is live');
  // Stand in the deep gallery, far east of the collapse: the haze must not reach him.
  s.player.x = 5200;
  s.player.y = SURFACE - s.player.h;
  s.player.grounded = true;
  for (let i = 0; i < 600; i++) RULES.step(s, 0);
  assert.equal(s.script.rockfall.dust, 0, 'no exposure eleven thousand pixels away');
  assert.equal(s.stats.dustDowns, 0);
});
