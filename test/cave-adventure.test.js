// مغامرة الكهف (public/cave-adventure.js): قواعد صافية حتمية — صناديق، حرّاس، انهيارات، قلوب، مهام، وخريطة.
// الخادم يقرأ REWARDS من هذا الملف نفسه، فلا يقبل مبلغاً من العميل.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CA = require('../public/cave-adventure');
const MineWorld = require('../public/mine-world');

const seeded = (seed = 7) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const ASPECT = 400 / 300;
const ctx = (miner, over = {}) => ({ miner, rock: { x: 0.68, y: 0.76 }, aspect: ASPECT, mode: 'mine', rng: seeded(3), ...over });
const run = (s, miner, seconds, over = {}) => {
  const events = [];
  for (let t = 0; t < seconds - 1e-9; t += 0.05) events.push(...CA.tick(s, ctx(miner, over), 0.05));
  return events;
};
const types = (events) => events.map((e) => e.type);

test('the reward table covers every chest, guardian and quest exactly once, with whole positive amounts', () => {
  const ids = Object.keys(CA.REWARDS);
  for (const mine of CA.MINES) for (const slot of ['u', 'l', 's']) assert.ok(CA.REWARDS[`chest-${mine.id}-${slot}`], `${mine.id}/${slot}`);
  for (const id of Object.keys(CA.GUARDIANS)) assert.ok(CA.REWARDS[`guardian-${id}`], id);
  for (const q of CA.QUESTS) assert.ok(CA.REWARDS[q.id], q.id);
  assert.equal(ids.length, CA.MINES.length * 3 + Object.keys(CA.GUARDIANS).length + CA.QUESTS.length);
  for (const id of ids) {
    const r = CA.REWARDS[id];
    assert.ok(Number.isInteger(r.gold) && r.gold > 0, `${id} gold`);
    assert.ok(Number.isInteger(r.xp) && r.xp > 0, `${id} xp`);
  }
  assert.ok(Object.isFrozen(CA.REWARDS) && Object.isFrozen(CA.REWARDS['q-first-chest']), 'the table cannot be edited at runtime');
  assert.equal(CA.MINES, MineWorld.MINES, 'the adventure shares the six mines with the traversal model');
  assert.equal(CA.FLOOR_SPLIT, 0.56, 'the gallery line matches the traversal model');
  assert.equal(CA.CFG.ROCK_HP, 12, 'the hits one rock takes are part of the shared rules (the server counts rocks with it)');
});

test('create tolerates hostile saves and serialize round-trips', () => {
  for (const junk of [null, undefined, 5, 'x', [], { chests: 4, guardians: 'no', quests: [], stats: null, hidden: 7, dug: 9 }]) {
    const s = CA.create(junk);
    assert.deepEqual([s.mine, s.hearts, s.stats.rocks, s.stats.chests], [0, CA.CFG.HEARTS, 0, 0]);
    assert.deepEqual(s.chests, {}); assert.deepEqual(s.guardians, {}); assert.deepEqual(s.quests, {});
  }
  const s = CA.create({ chests: { 'chest-stone-u': true, 'chest-stone-s': true, 'chest-nope-u': true, 'chest-gold-l': 1 }, guardians: { gold: true, bogus: true }, quests: { 'q-first-chest': true, 'q-nope': true }, stats: { rocks: 4.9, chests: 1, deepest: 99, shift: -3 }, hidden: { iron: { x: 5, y: -1 }, nope: { x: 1, y: 1 } }, dug: { iron: 7, nope: 3 } });
  assert.deepEqual(s.chests, { 'chest-stone-u': true, 'chest-stone-s': true });
  assert.deepEqual(s.guardians, { gold: true });
  assert.deepEqual(s.quests, { 'q-first-chest': true });
  assert.deepEqual([s.stats.rocks, s.stats.chests, s.stats.surprises, s.stats.deepest, s.stats.shift], [4, 2, 1, 5, 0], 'counters are whole, clamped, and count what was saved');
  assert.deepEqual(s.hidden, { iron: { x: 0.84, y: 0.34 } });
  assert.deepEqual(s.dug, { iron: 7 });
  const again = CA.create(JSON.parse(JSON.stringify(CA.serialize(s))));
  assert.deepEqual(CA.serialize(again), CA.serialize(s));
});

test('chests: two fixed spots per mine, the lower one locked behind a living guardian, a hidden one after three rocks', () => {
  const s = CA.create();
  const lower = CA.chests(s, { x: 0.68, y: 0.76 });
  assert.deepEqual(lower.map((c) => [c.id, c.x, c.y, c.floor, c.opened, c.locked]), [
    ['chest-stone-u', 0.5, 0.45, 'upper', false, false],
    ['chest-stone-l', 0.36, 0.8, 'lower', false, false],
  ]);
  const upper = CA.chests(s, { x: 0.32, y: 0.44 });
  assert.deepEqual(upper.map((c) => [c.id, c.x, c.floor]), [['chest-stone-u', 0.66, 'upper'], ['chest-stone-l', 0.64, 'lower']]);
  for (const rx of [0.2, 0.32, 0.5, 0.68, 0.85]) for (const ry of [0.44, 0.76]) {
    const vault = CA.chests(CA.create(), { x: rx, y: ry }).find((c) => c.id === 'chest-stone-l');
    assert.ok(Math.abs(vault.x - 0.5) >= 0.1, `the vault at ${vault.x} stands beside the guardian lane, not inside it`);
  }
  assert.equal(CA.chests(s, null).length, 2, 'no rock: the default vein decides the layout');

  CA.enterMine(s, 2);
  assert.equal(CA.chests(s, { x: 0.68, y: 0.46 }).find((c) => c.id === 'chest-gold-l').locked, true);
  CA.adoptClaims(s, ['guardian-gold']);
  assert.equal(CA.chests(s, { x: 0.68, y: 0.46 }).find((c) => c.id === 'chest-gold-l').locked, false, 'a defeated guardian unlocks the vault');

  const fresh = CA.create();
  for (let i = 0; i < 2; i++) assert.deepEqual(CA.recordRock(fresh, ctx({ x: 0.3, y: 0.8 })), [], 'nothing hidden yet');
  const ev = CA.recordRock(fresh, ctx({ x: 0.3, y: 0.8 }));
  assert.deepEqual(types(ev), ['surprise', 'quest'], 'the third rock both reveals the chest and settles the rock quest');
  assert.equal(ev[1].id, 'q-three-rocks');
  const spot = fresh.hidden.stone;
  assert.ok(spot.y >= 0.38 && spot.y <= 0.52, 'the hidden chest appears on the gallery, opposite the vein');
  assert.ok(CA.dist(spot, { x: 0.68, y: 0.76 }, ASPECT) >= 0.3, 'and away from the vein');
  assert.ok(Math.abs(spot.x - 0.5) >= 0.18 && Math.abs(spot.x - 0.14) >= 0.1 && Math.abs(spot.x - 0.84) >= 0.1, 'and clear of the gallery chest and both ladders');
  for (let i = 0; i < 40; i++) {
    const p = CA.recordRock(CA.create({ dug: { stone: 2 } }), ctx({ x: 0.3, y: 0.8 }, { rock: { x: i % 2 ? 0.3 : 0.7, y: i % 3 ? 0.78 : 0.44 }, rng: seeded(11 + i) })).find((e) => e.type === 'surprise');
    const fixed = CA.chests(CA.create(), { x: i % 2 ? 0.3 : 0.7, y: i % 3 ? 0.78 : 0.44 });
    const same = p.y < CA.FLOOR_SPLIT ? fixed[0] : fixed[1];
    assert.ok(Math.abs(p.x - same.x) >= 0.2 && Math.abs(p.x - 0.5) >= 0.18, `sample ${i}: the hidden chest never covers a fixed one (${p.x.toFixed(2)},${p.y.toFixed(2)})`);
  }
  const three = CA.chests(fresh, { x: 0.68, y: 0.76 });
  assert.equal(three.length, 3);
  assert.deepEqual([three[2].id, three[2].x, three[2].y], ['chest-stone-s', spot.x, spot.y]);
  assert.deepEqual(CA.recordRock(fresh, ctx({ x: 0.3, y: 0.8 })), [], 'it is revealed once only');
  const same = CA.create(JSON.parse(JSON.stringify(CA.serialize(fresh))));
  assert.deepEqual(same.hidden, fresh.hidden, 'the revealed spot survives a reload');
});

test('opening a chest pays the table amount once, heals a heart and settles the first quest', () => {
  const s = CA.create();
  s.hearts = 1;
  const spot = CA.chestInReach(s, ctx({ x: 0.45, y: 0.8 }));
  assert.equal(spot.id, 'chest-stone-l');
  assert.equal(CA.chestInReach(s, ctx({ x: 0.2, y: 0.8 })), null, 'out of reach');
  const ev = CA.openChest(s, spot);
  assert.deepEqual(ev, [
    { type: 'chest', id: 'chest-stone-l', reward: CA.REWARDS['chest-stone-l'].gold, x: 0.36, y: 0.8 },
    { type: 'quest', id: 'q-first-chest', title: 'أول كنز' },
  ]);
  assert.equal(s.hearts, 2);
  assert.equal(s.stats.chests, 1);
  assert.deepEqual(CA.openChest(s, spot), [], 'an opened chest pays nothing again');
  assert.deepEqual(CA.openChest(s, { id: 'chest-nope-u' }), []);
  assert.deepEqual(CA.openChest(s, null), []);
  assert.equal(CA.chestInReach(s, ctx({ x: 0.45, y: 0.8 })), null);
  assert.equal(CA.currentQuest(s).id, 'q-three-rocks');
  assert.deepEqual(CA.questsView(s).find((q) => q.id === 'q-first-chest'), { id: 'q-first-chest', title: 'أول كنز', text: 'افتح صندوقاً واحداً', progress: 1, target: 1, done: true, gold: 50 });
});

test('guardian: patrols its lane, chases a miner on the lower floor, touches once, then backs off for the immunity window', () => {
  const s = CA.create();
  CA.enterMine(s, 2);
  assert.deepEqual(types(CA.enterMine(s, 2)), ['mine'], 'a known mine settles nothing');
  const g = s.guardian;
  assert.deepEqual([g.mine, g.hp, g.max, g.x], [2, CA.GUARDIANS.gold.hp, CA.GUARDIANS.gold.hp, 0.5]);
  const far = { x: 0.2, y: 0.42 };
  run(s, far, 6);
  assert.ok(g.x >= CA.CFG.GUARDIAN.x0 && g.x <= CA.CFG.GUARDIAN.x1, 'stays in its lane');
  assert.equal(g.mood, 'patrol');
  assert.equal(s.hearts, CA.CFG.HEARTS, 'the gallery is safe');

  const near = { x: 0.3, y: 0.8 };
  const ev = run(s, near, 1.5);
  assert.equal(types(ev).filter((t) => t === 'hurt').length, 1, 'one touch, then immunity');
  assert.equal(ev.find((e) => e.type === 'hurt').source, 'guardian');
  assert.equal(s.hearts, CA.CFG.HEARTS - 1);
  assert.ok(g.mood === 'chase' || g.stun > 0);
  assert.equal(CA.guardianInReach(s, ctx({ x: 0.1, y: 0.8 })), false, 'a miner outside its reach cannot strike');
  run(s, { x: 0.2, y: 0.42 }, 6);
  assert.ok(g.x >= CA.CFG.GUARDIAN.x0 && g.x <= CA.CFG.GUARDIAN.x1, 'and it walks back into its lane once the miner leaves');

  const calm = CA.create();
  CA.enterMine(calm, 2);
  assert.deepEqual(run(calm, { x: 0.5, y: 0.8 }, 5, { calm: true }), [], 'an idle autopilot is never chased or hurt');
});

test('guardian: each strike costs one point, stuns and pushes it back; the last strike pays out and unlocks the vault', () => {
  const s = CA.create();
  CA.enterMine(s, 2);
  const miner = { x: 0.42, y: 0.8 };
  assert.equal(CA.guardianInReach(s, ctx(miner)), true);
  const hits = [];
  while (CA.guardianAlive(s)) {
    const ev = CA.attack(s, ctx(miner));
    hits.push(...ev);
    s.guardian.x = CA.CFG.GUARDIAN.x0 + 0.02;         // يُعاد إلى متناول المعدّن (المطاردة تحرّكه بين الضربات)
  }
  assert.equal(hits.filter((e) => e.type === 'guardian-hit').length, CA.GUARDIANS.gold.hp - 1);
  assert.equal(hits.filter((e) => e.type === 'guardian').length, 1);
  assert.deepEqual(hits.filter((e) => e.type === 'guardian' || e.type === 'quest').map((e) => e.id), ['guardian-gold', 'q-guardian']);
  assert.equal(hits.find((e) => e.type === 'guardian').reward, CA.REWARDS['guardian-gold'].gold);
  assert.equal(s.stats.guardians, 1);
  assert.deepEqual(CA.attack(s, ctx(miner)), [], 'a dead guardian cannot be hit again');
  assert.equal(CA.chests(s, { x: 0.68, y: 0.46 }).find((c) => c.id === 'chest-gold-l').locked, false);
  assert.equal(s.stats.chests, 0, 'the vault still has to be opened');
});

test('rockfall: none in the first mine, then a warning, a fall and a hit or a miss depending on where the miner stands', () => {
  const safe = CA.create();
  assert.deepEqual(run(safe, { x: 0.5, y: 0.8 }, 30), [], 'the first mine has no rockfalls');

  const s = CA.create();
  CA.enterMine(s, 1);
  const miner = { x: 0.5, y: 0.8 };
  const ev = [];
  let guard = 0;
  while (!ev.some((e) => e.type === 'hurt') && guard++ < 2000) ev.push(...CA.tick(s, ctx(miner), 0.05));
  assert.deepEqual(types(ev).slice(0, 2), ['rockfall-warn', 'hurt']);
  assert.equal(ev.find((e) => e.type === 'hurt').source, 'rockfall');
  assert.equal(s.hearts, CA.CFG.HEARTS - 1);
  assert.ok(Math.abs(ev[0].x - miner.x) <= CA.CFG.HAZARD.spread / 2 + 1e-9, 'the warning lands near the miner');

  const dodge = CA.create();
  CA.enterMine(dodge, 1);
  const ev2 = [];
  guard = 0;
  while (!ev2.some((e) => e.type === 'rockfall-miss') && guard++ < 2000) {
    if (dodge.hazard.phase === 'warn') miner.x = dodge.hazard.x > 0.5 ? 0.2 : 0.8;
    ev2.push(...CA.tick(dodge, ctx(miner), 0.05));
  }
  assert.equal(dodge.hearts, CA.CFG.HEARTS, 'stepping out of the shadow avoids the hit');
  assert.equal(dodge.hazard.phase, 'impact');

  const calm = CA.create();
  CA.enterMine(calm, 1);
  assert.deepEqual(run(calm, { x: 0.5, y: 0.8 }, 60, { calm: true }), [], 'no rockfalls while the autopilot drives');
});

test('hearts: three hits faint the miner back to a full bar, a running shift warns longer and heals', () => {
  const s = CA.create();
  CA.enterMine(s, 1);
  const miner = { x: 0.5, y: 0.8 };
  const ev = [];
  let guard = 0;
  while (!ev.some((e) => e.type === 'faint') && guard++ < 4000) ev.push(...CA.tick(s, ctx(miner), 0.05));
  assert.equal(ev.filter((e) => e.type === 'hurt').length, 3, 'standing still costs all three hearts');
  assert.equal(ev.filter((e) => e.type === 'faint').length, 1);
  assert.equal(s.hearts, CA.CFG.HEARTS, 'a faint refills the bar');
  assert.ok(s.invuln > 0);

  const shift = CA.create();
  CA.enterMine(shift, 1);
  const durations = [];
  let current = 0, ticks = 0;
  while (durations.length < 2 && ticks++ < 4000) {
    const before = shift.hazard.phase;
    for (const e of CA.tick(shift, ctx(miner, { shift: true }), 0.05)) if (e.type === 'rockfall-warn') current = 0;
    if (shift.hazard.phase === 'warn') current += 0.05;
    if (before === 'warn' && shift.hazard.phase === 'fall') durations.push(current);
  }
  assert.equal(durations.length, 2);
  assert.ok(durations.every((d) => d > CA.CFG.HAZARD.warn + 0.3), `a running shift stretches the warning (${durations.join(', ')})`);

  const heal = CA.create();
  heal.hearts = 1;
  assert.deepEqual(run(heal, miner, CA.CFG.SHIFT_HEAL + 0.2, { shift: true }), [{ type: 'heal', hearts: 2 }]);
  assert.equal(heal.hearts, 2);
});

test('quests settle in order, the shift quest follows the machines, and the deepest quest follows the lift', () => {
  const s = CA.create();
  assert.equal(CA.currentQuest(s).id, 'q-first-chest');
  assert.deepEqual(CA.recordShift(s, false), []);
  assert.deepEqual(CA.recordShift(s, true).map((e) => e.id), ['q-shift']);
  assert.deepEqual(CA.recordShift(s, true), [], 'one shift is enough');
  const rocks = [];
  for (let i = 0; i < 3; i++) rocks.push(...CA.recordRock(s, ctx({ x: 0.3, y: 0.8 })));
  assert.ok(rocks.some((e) => e.type === 'quest' && e.id === 'q-three-rocks'));
  assert.deepEqual(CA.enterMine(s, 1).filter((e) => e.type === 'quest').map((e) => e.id), ['q-iron']);
  assert.deepEqual(CA.enterMine(s, 2).filter((e) => e.type === 'quest').map((e) => e.id), ['q-gold']);
  assert.equal(s.stats.deepest, 2);
  assert.deepEqual(CA.enterMine(s, 0).filter((e) => e.type === 'quest'), [], 'going back up changes nothing');
  assert.equal(s.stats.deepest, 2);
  const view = CA.questsView(s);
  assert.equal(view.length, CA.QUESTS.length);
  assert.ok(view.every((q) => q.progress <= q.target));
  assert.equal(CA.currentQuest(s).id, 'q-first-chest', 'the first unfinished quest is the one shown');
  CA.openChest(s, CA.chests(s, { x: 0.68, y: 0.76 })[0]);
  assert.equal(CA.currentQuest(s).id, 'q-surprise');
  for (const q of CA.QUESTS) s.quests[q.id] = true;
  assert.equal(CA.currentQuest(s), null);
});

test('adoptClaims trusts the server ledger: flags and counters move, no reward event is produced', () => {
  const s = CA.create();
  CA.adoptClaims(s, ['chest-gold-u', 'chest-stone-s', 'q-guardian', 'chest-nope-u', 'guardian-nope', 'q-nope', 42, null]);
  assert.deepEqual(s.chests, { 'chest-gold-u': true, 'chest-stone-s': true });
  assert.deepEqual(s.guardians, {});
  assert.deepEqual(s.quests, { 'q-guardian': true });
  assert.deepEqual([s.stats.chests, s.stats.surprises, s.stats.guardians, s.stats.deepest], [2, 1, 0, 2]);
  CA.adoptClaims(s, ['chest-gold-u']);
  assert.equal(s.stats.chests, 2, 're-adopting the same ledger is idempotent');
  CA.adoptClaims(s, 'nope');
  CA.enterMine(s, 2);
  assert.equal(CA.chestInReach(s, ctx({ x: 0.34, y: 0.45 }, { rock: { x: 0.68, y: 0.46 } })), null, 'a claimed chest cannot be opened again');
  assert.equal(CA.chestInReach(s, ctx({ x: 0.36, y: 0.8 }, { rock: { x: 0.68, y: 0.46 } })), null, 'the vault behind a living guardian stays shut');
  CA.adoptClaims(s, ['guardian-gold']);
  assert.equal(CA.chestInReach(s, ctx({ x: 0.36, y: 0.8 }, { rock: { x: 0.68, y: 0.46 } })).id, 'chest-gold-l', 'and opens up once the ledger shows the guardian down');
});

test('the map lists six mines with what was found in each', () => {
  const s = CA.create();
  CA.enterMine(s, 3);
  CA.adoptClaims(s, ['chest-stone-u', 'chest-stone-l', 'chest-crystal-u']);
  s.hidden.iron = { x: 0.5, y: 0.45 };
  const map = CA.mapView(s);
  assert.equal(map.length, 6);
  assert.deepEqual(map.map((m) => m.reached), [true, true, true, true, false, false]);
  assert.deepEqual(map.map((m) => m.chests), [2, 0, 0, 1, 0, 0]);
  assert.deepEqual(map.map((m) => m.guardian), [false, false, true, true, true, true]);
  assert.deepEqual(map.map((m) => m.guardianDown), [false, false, false, false, false, false]);
  assert.deepEqual(map.map((m) => m.surprise), [false, true, false, false, false, false]);
  assert.deepEqual(map.map((m) => m.hazard), [false, true, true, true, true, true]);
});

test('snapshot is plain JSON and tick ignores garbage', () => {
  const s = CA.create();
  CA.enterMine(s, 2);
  run(s, { x: 0.5, y: 0.8 }, 2);
  const snap = CA.snapshot(s);
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap);
  assert.equal(snap.guardian.alive, true);
  for (const junk of [0, -1, NaN, undefined]) assert.deepEqual(CA.tick(s, ctx({ x: 0.5, y: 0.8 }), junk), []);
  assert.deepEqual(CA.tick(s, null, 0.05), []);
  assert.deepEqual(CA.tick(s, { aspect: 1 }, 0.05), []);
});
