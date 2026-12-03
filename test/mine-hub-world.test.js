// بنية عالم المنجم الحي (public/mine-hub-world.js): النموذج الصافٍ يُختبر بلا DOM.
// القاعدة التي تحرسها هذه الاختبارات: الوحدة وصف وبثيم وقواعد اشتقاق عرض فقط —
// لا اقتصاد ولا خادم ولا حفظ، والخطة حتمية ومجمّدة وآمنة ضد أي مدخل معادٍ.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const HW = require('../public/mine-hub-world.js');
const MineWorld = require('../public/mine-world.js');

test('LEVELS: the hub cross-section is surface + upper gallery + extraction + deep shaft, in that order', () => {
  assert.deepEqual(HW.LEVEL_IDS, ['surface', 'upper', 'main', 'deep']);
  assert.equal(HW.LEVELS.length, 4);
  for (const level of HW.LEVELS) {
    assert.ok(level.id && level.label && level.kind, 'every level has an id, an Arabic label and a kind');
    assert.ok(Number.isFinite(level.depthFraction) && level.depthFraction >= 0 && level.depthFraction <= 2, `${level.id} has a sane depth fraction`);
    assert.ok(Array.isArray(level.zones) && level.zones.length > 0, `${level.id} declares its zones`);
    assert.ok(Object.isFrozen(level) && Object.isFrozen(level.zones), 'levels are frozen');
  }
  assert.equal(HW.levelById('surface').kind, 'surface');
  assert.equal(HW.levelById('deep').kind, 'deep');
  assert.equal(HW.levelById('nope'), null, 'unknown ids resolve to null instead of throwing');
});

test('themes: all six mines have a complete palette and match the mine ids of the movement module', () => {
  assert.deepEqual(HW.THEME_IDS, MineWorld.MINES.map((m) => m.id), 'theme ids are exactly the six playable mines');
  const tokens = ['rock', 'rockDark', 'vein', 'glow', 'lamp', 'hazard', 'deep'];
  for (const id of HW.THEME_IDS) {
    const theme = HW.THEMES[id];
    assert.ok(theme, id);
    for (const token of tokens) assert.match(theme[token], /^#[0-9a-f]{6}$/i, `${id}.${token} is a hex colour`);
  }
  assert.equal(HW.themeFor('lava').hazard, HW.THEMES.lava.hazard);
  assert.equal(HW.themeFor('unknown-mine').rock, HW.THEMES.stone.rock, 'unknown mine ids fall back to the stone palette');
  assert.equal(HW.themeFor(null).rock, HW.THEMES.stone.rock);
});

test('DEFAULT_MINES mirrors the movement module: same ids, names, ores and depths (one source of truth when passed in)', () => {
  assert.equal(HW.DEFAULT_MINES.length, MineWorld.MINES.length);
  MineWorld.MINES.forEach((mine, i) => {
    const def = HW.DEFAULT_MINES[i];
    assert.equal(def.id, mine.id);
    assert.equal(def.name, mine.name);
    assert.equal(def.ore, mine.ore);
    assert.equal(def.depth, parseInt(mine.depth, 10), 'depths match (the movement module stores them as "120 م")');
  });
  // normalizeMines prefers the caller's list and only patches invalid entries
  const normalized = HW.normalizeMines(MineWorld.MINES);
  assert.deepEqual(normalized.map((m) => m.id), MineWorld.MINES.map((m) => m.id));
  assert.deepEqual(normalized.map((m) => m.depth), MineWorld.MINES.map((m) => parseInt(m.depth, 10)), 'string depths are parsed');
  const patched = HW.normalizeMines([{ id: 'gold', depth: -5 }, { id: 'nope' }]);
  assert.equal(patched[0].depth, 0, 'negative depths clamp to zero');
  assert.equal(patched[0].id, 'gold', 'a known id is kept');
  assert.equal(patched[0].name, MineWorld.MINES[0].name, 'missing fields fall back to the default mine at the same slot');
  assert.equal(patched[1].id, 'iron', 'unknown mine ids are replaced by a known theme id');
  assert.ok(HW.THEME_IDS.includes(patched[1].id));
  assert.deepEqual(HW.normalizeMines(null).map((m) => m.id), MineWorld.MINES.map((m) => m.id), 'null falls back to the defaults');
});

test('depths: levels scale with the current mine depth and surface stays at 0', () => {
  const stone = { id: 'stone', depth: 120 };
  assert.equal(HW.depthOf(stone, 'surface'), 0);
  assert.equal(HW.depthOf(stone, 'upper'), 50, '120 × 0.4 = 48 rounded to the nearest 5 metres');
  assert.equal(HW.depthOf(stone, 'main'), 120);
  assert.equal(HW.depthOf(stone, 'deep'), 190, 'the deep shaft sits below the nominal mine depth');
  assert.equal(HW.depthLabel({ depth: 480 }, 'main'), '480 م');
  assert.equal(HW.depthOf(null, 'main'), 0, 'hostile mine input cannot produce NaN depths');
  assert.equal(HW.depthOf({ depth: NaN }, 'upper'), 0);
});

test('deriveWorldState: the plan maps the real game state onto levels, machines, crew and fx', () => {
  const plan = HW.deriveWorldState({
    mineIndex: 2, floor: 'upper', mode: 'mine', breaks: 1,
    machinery: { drill: true, conveyor: true, worker: true },
    crew: { bot: 3, rig: 1, robot: 2 },
    quality: 'high', reducedMotion: false,
  });
  assert.equal(plan.mineIndex, 2);
  assert.equal(plan.mine.id, 'gold');
  assert.equal(plan.theme, HW.THEMES.gold);
  assert.equal(plan.floor, 'upper');
  assert.equal(plan.mode, 'mine');
  assert.equal(plan.breaks, 1);
  assert.deepEqual(plan.machines, { drill: true, conveyor: true, worker: true, shiftActive: true });
  assert.deepEqual(plan.crew, { workers: 3, rigs: 1, robot: true });
  assert.equal(plan.quality, 'high');
  assert.equal(plan.motion, true);
  const byId = Object.fromEntries(plan.levels.map((l) => [l.id, l]));
  assert.equal(byId.upper.state, 'active', 'the floor the miner stands on is the active level');
  assert.equal(byId.main.state, 'visible');
  assert.equal(byId.deep.state, 'locked', 'the deep shaft never opens from client-side input');
  assert.equal(byId.surface.state, 'visible');
  assert.equal(byId.main.depth, '480 م');
  assert.ok(plan.fx.sparks && plan.fx.dust && plan.fx.steam && plan.fx.cart);
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.levels) && Object.isFrozen(plan.machines), 'the plan is immutable for the renderer');
});

test('deriveWorldState: floor, mode and machinery flags drive the level states and fx budget', () => {
  const lower = HW.deriveWorldState({ mineIndex: 0, floor: 'lower' });
  assert.equal(lower.levels.find((l) => l.id === 'main').state, 'active');
  assert.equal(lower.levels.find((l) => l.id === 'upper').state, 'visible');

  const overland = HW.deriveWorldState({ mineIndex: 1, floor: 'upper', mode: 'overland' });
  assert.equal(overland.levels.find((l) => l.id === 'surface').state, 'active', 'outdoors the entrance is the focus');
  assert.equal(overland.levels.find((l) => l.id === 'upper').state, 'visible');
  assert.equal(overland.fx.dust, false, 'no underground dust while travelling the mountain road');
  assert.equal(overland.fx.cart, false);

  const halfShift = HW.deriveWorldState({ machinery: { drill: true, conveyor: true, worker: false } });
  assert.equal(halfShift.machines.shiftActive, false, 'a shift needs all three switches');
  assert.equal(halfShift.fx.sparks, false, 'an idle drill makes no sparks');

  const lowQuality = HW.deriveWorldState({ quality: 'low', machinery: { drill: true, conveyor: true, worker: true } });
  assert.equal(lowQuality.fx.dust, false);
  assert.equal(lowQuality.fx.steam, false);
  assert.equal(lowQuality.fx.sparks, false);
  assert.equal(lowQuality.fx.cart, false, 'low quality drops the cart run too');
  assert.equal(lowQuality.machines.shiftActive, true, 'quality never changes the machine truth');

  const still = HW.deriveWorldState({ reducedMotion: true, machinery: { drill: true, conveyor: true, worker: true } });
  assert.equal(still.motion, false);
  assert.equal(still.fx.dust, false);
  assert.equal(still.fx.steam, false);
  assert.equal(still.fx.sparks, false);
  assert.equal(still.fx.cart, false);
  assert.equal(still.machines.shiftActive, true);
});

test('deriveWorldState: crew counts clamp to the display caps and survive hostile input', () => {
  const huge = HW.deriveWorldState({ crew: { bot: 999, rig: 42, robot: 'yes' } });
  assert.deepEqual(huge.crew, { workers: HW.CREW_MAX.bot, rigs: HW.CREW_MAX.rig, robot: true });
  const junk = HW.deriveWorldState({ crew: { bot: NaN, rig: -3, robot: null } });
  assert.deepEqual(junk.crew, { workers: 0, rigs: 0, robot: false });
  const legacy = HW.deriveWorldState({ owned: { bot: 2, rig: 1 } });
  assert.deepEqual(legacy.crew, { workers: 2, rigs: 1, robot: false }, 'the owned shape is accepted as an alias');
  assert.deepEqual(HW.CREW_MAX, { bot: 5, rig: 2 });
});

test('deriveWorldState: a null real-crew feed falls back to the legacy counts, a real number wins (no Number(null)===0 trap)', () => {
  //null يعني «لا طاقم حقيقي بعد» — يجب ألا يسكت عدّادات bot/rig القديمة (Number(null)===0 خدعة)
  const nullFeed = HW.deriveWorldState({ crew: { bot: 3, rig: 1, robot: 0, workers: null } });
  assert.equal(nullFeed.crew.workers, 3, 'null falls back to the bought bots');
  const undefinedFeed = HW.deriveWorldState({ crew: { bot: 2, workers: undefined } });
  assert.equal(undefinedFeed.crew.workers, 2, 'undefined falls back too');
  const real = HW.deriveWorldState({ crew: { bot: 3, workers: 1 } });
  assert.equal(real.crew.workers, 1, 'an assigned real crew outranks the legacy bot count');
  const zero = HW.deriveWorldState({ crew: { bot: 3, workers: 0 } });
  assert.equal(zero.crew.workers, 0, 'an explicit zero is a real statement and wins');
});

test('deriveWorldState: the machine yard feed is null-safe, clamped to the scene ceiling and never traps Number(null)===0', () => {
  // null/undefined = «لا ساحة بعد» → 0 (لا عدّاد قديم يعوّض الآلات، بخلاف الطاقم)
  assert.equal(HW.deriveWorldState({ crew: { bot: 3, workers: null, machines: null } }).fleet, 0);
  assert.equal(HW.deriveWorldState({ crew: { bot: 3, workers: null, machines: undefined } }).fleet, 0);
  assert.equal(HW.deriveWorldState({}).fleet, 0, 'a missing crew has no fleet');
  assert.equal(HW.deriveWorldState({ crew: 'nope' }).fleet, 0, 'a hostile crew never throws and never yields a fleet');
  // عدد حقيقي يفوز، والصريح صفر قرار حقيقي، وما فوق السقف يُختصر (عتادات CSS ثلاث)
  assert.equal(HW.deriveWorldState({ crew: { machines: 2 } }).fleet, 2);
  assert.equal(HW.deriveWorldState({ crew: { machines: 0 } }).fleet, 0);
  assert.equal(HW.deriveWorldState({ crew: { machines: 9 } }).fleet, HW.FLEET_MAX);
  assert.equal(HW.FLEET_MAX, 3);
  assert.equal(HW.deriveWorldState({ crew: { machines: -4 } }).fleet, 0, 'a negative feed clamps to zero');
  assert.equal(HW.deriveWorldState({ crew: { machines: NaN } }).fleet, 0, 'NaN never reaches the scene');
});

test('deriveWorldState: determinism, freezing and hostile input never throw and never produce NaN', () => {
  const input = { mineIndex: '3', floor: 'UPPER', mode: 'mine', breaks: 7, machinery: { drill: 'yes', conveyor: 0, worker: null }, crew: { bot: 1.7, rig: 'x', robot: 0 }, quality: 'HIGH', reducedMotion: 0 };
  const a = HW.deriveWorldState(input);
  const b = HW.deriveWorldState(JSON.parse(JSON.stringify(input)));
  assert.deepEqual(a, b, 'the same logical input derives the same plan');
  assert.equal(a.mineIndex, 3, 'numeric strings are accepted');
  assert.equal(a.floor, 'lower', 'an unknown floor value falls back to the lower gallery');
  assert.equal(a.breaks, 3, 'breaks clamp to the rockslide gate');
  assert.equal(a.machines.drill, true);
  assert.equal(a.machines.conveyor, false);
  assert.equal(a.crew.workers, 1, 'fractional crew counts floor');
  assert.equal(a.quality, 'high', 'quality is high unless the exact string low is given');
  assert.equal(a.motion, true, 'only a truthy reducedMotion stops motion');

  const empty = HW.deriveWorldState();
  assert.equal(empty.mineIndex, 0);
  assert.equal(empty.floor, 'lower');
  assert.equal(empty.mode, 'mine');
  assert.equal(empty.mine.id, 'stone');
  assert.equal(empty.levels.length, HW.LEVELS.length);

  const hostile = HW.deriveWorldState({ mineIndex: -9, floor: null, mode: 42, breaks: NaN, machinery: null, crew: 'nope', quality: null, reducedMotion: null });
  assert.equal(hostile.mineIndex, 0);
  assert.equal(hostile.breaks, 0);
  assert.equal(hostile.machines.shiftActive, false);
  assert.equal(Number.isFinite(hostile.levels[2].depthMeters), true);
  for (const level of hostile.levels) assert.match(level.depth, /^\d+ م$/);

  const outOfRange = HW.deriveWorldState({ mineIndex: 99 });
  assert.equal(outOfRange.mineIndex, MineWorld.MINES.length - 1, 'mine indexes clamp into range');
  assert.equal(outOfRange.mine.id, 'legendary');

  assert.doesNotThrow(() => HW.deriveWorldState(null));
  assert.equal(HW.deriveWorldState(null).mine.id, 'stone');
});

test('levelState: exported and consistent with the plan (pure function of floor/mode)', () => {
  const upper = HW.LEVELS.find((l) => l.id === 'upper');
  const main = HW.LEVELS.find((l) => l.id === 'main');
  const deep = HW.LEVELS.find((l) => l.id === 'deep');
  assert.equal(HW.levelState(upper, { floor: 'upper', mode: 'mine' }), 'active');
  assert.equal(HW.levelState(upper, { floor: 'lower', mode: 'mine' }), 'visible');
  assert.equal(HW.levelState(main, { floor: 'lower', mode: 'mine' }), 'active');
  assert.equal(HW.levelState(main, { floor: 'upper', mode: 'mine' }), 'visible');
  assert.equal(HW.levelState(deep, { floor: 'lower', mode: 'mine' }), 'locked');
  assert.equal(HW.levelState(HW.LEVELS[0], { floor: 'lower', mode: 'overland' }), 'active');
});
