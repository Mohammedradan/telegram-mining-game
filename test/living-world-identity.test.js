'use strict';
// العالم الحي: هوية العمال وحالة الساحة ومرحلة السلسلة — كلها من الحالة الحقيقية، لا مؤقتات.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const HW = require('../public/mine-hub-world.js');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');

test('figures: working crew first, role order, level desc, capped at 3, hostile-safe', () => {
  const plan = HW.deriveWorldState({
    crew: {
      workers: 5,
      roster: [
        { role: 'mechanic', level: 2, status: 'idle' },
        { role: 'miner', level: 1, status: 'working' },
        { role: 'miner', level: 5, status: 'working' },
        { role: 'processor', level: 3, status: 'working' },
        { role: 'transporter', level: 4, status: 'working' },
        { role: 'unknown-role', level: 9, status: 'working' },
        null, 'junk', { role: 'miner', level: 'bad', status: 'sleeping' },
      ],
    },
  });
  assert.equal(plan.figures.length, 3, 'at most three figures are drawn');
  assert.equal(plan.figures[0].role, 'miner');
  assert.equal(plan.figures[0].level, 5, 'higher level miner first among working miners');
  assert.equal(plan.figures[0].status, 'working');
  assert.ok(plan.figures.every((f) => f.status === 'working'), 'idle mechanic is pushed out by working crew');
  assert.ok(plan.figures.every((f) => HW.FIGURE_ROLES.includes(f.role)), 'unknown roles never reach the scene');
  // determinism
  const again = HW.deriveWorldState({ crew: { workers: 5, roster: [{ role: 'miner', level: 1, status: 'working' }] } });
  assert.deepEqual(again.figures, HW.deriveWorldState({ crew: { workers: 5, roster: [{ role: 'miner', level: 1, status: 'working' }] } }).figures);
  // empty roster stays empty (legacy count still drives visibility via crew.workers)
  assert.deepEqual(HW.deriveWorldState({ crew: { workers: 2 } }).figures, []);
  assert.deepEqual(HW.deriveWorldState({ crew: { roster: 'nope' } }).figures, []);
});

test('fleetDetail + chain: broken stops sparks and raises smoke; chain stage follows real stock', () => {
  const broken = HW.deriveWorldState({
    machinery: { drill: true, conveyor: true, worker: true },
    crew: { machines: 2, fleetDetail: { working: 1, broken: 1 }, chain: { pit: 0, staging: 0, store: 5, ingots: 0 } },
  });
  assert.deepEqual(broken.fleetDetail, { working: 1, broken: 1, hasBroken: true });
  assert.equal(broken.fx.sparks, false, 'a broken machine kills the sparks even with a full shift');
  assert.equal(broken.fx.smoke, true, 'broken machine raises smoke from real state');
  assert.equal(broken.chain.stage, 'store');
  assert.equal(broken.chain.active, true);

  const healthy = HW.deriveWorldState({
    machinery: { drill: true, conveyor: true, worker: true },
    crew: { machines: 2, fleetDetail: { working: 2, broken: 0 }, chain: { pit: 3, staging: 0, store: 0, ingots: 2 } },
  });
  assert.equal(healthy.fx.sparks, true, 'working fleet sparks without the old shift switches');
  assert.equal(healthy.fx.smoke, false);
  assert.equal(healthy.chain.stage, 'ingots', 'ingots outrank pit');

  const empty = HW.deriveWorldState({ crew: {} });
  assert.equal(empty.chain.stage, 'empty');
  assert.equal(empty.chain.active, false);
  assert.equal(empty.fleetDetail.hasBroken, false);
  // hostile chain numbers never produce NaN
  const junk = HW.deriveWorldState({ crew: { chain: { pit: NaN, store: 'x' }, fleetDetail: { working: NaN, broken: -3 } } });
  assert.equal(junk.chain.stage, 'empty');
  assert.equal(junk.fleetDetail.working, 0);
  assert.equal(junk.fleetDetail.broken, 0);
});

test('scene maps figures/fleet/chain onto datasets (fake DOM)', () => {
  const Scene = require('../public/mine-hub-scene.js');
  const mkEl = () => ({
    tagName: 'DIV', className: '', innerHTML: '', dataset: {}, attrs: {}, removed: false,
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'data-live') this.dataset.live = v; },
    getAttribute(k) { return this.attrs[k] || null; },
    insertBefore() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    appendChild() {}, remove() { this.removed = true; },
  });
  const host = mkEl();
  const doc = { createElement: () => mkEl(), getElementById: () => host };
  const scene = Scene.create({ document: doc });
  scene.mount(host);
  const plan = HW.deriveWorldState({
    crew: {
      workers: 2, machines: 1,
      roster: [
        { role: 'miner', level: 7, status: 'working' },
        { role: 'mechanic', level: 2, status: 'idle' },
      ],
      fleetDetail: { working: 1, broken: 1 },
      chain: { pit: 0, staging: 2, store: 0, ingots: 0 },
    },
  });
  assert.equal(scene.update(plan), true);
  const snap = scene.snapshot();
  assert.equal(snap.rolea, 'miner');
  assert.equal(snap.statusa, 'working');
  assert.equal(snap.levela, '7');
  assert.equal(snap.statusb, 'idle', 'second figure rests while the first works');
  assert.equal(snap.fleetWorking, '1');
  assert.equal(snap.fleetBroken, '1');
  assert.equal(snap.chain, 'staging');
  assert.equal(snap.fxSmoke, '1');
  // شخصية خاملة وحدها (بلا مؤسَّدين) تُعرض أيضاً: الظهور يتبع الشخصيات لا عدّاد الوردية
  const onlyIdle = HW.deriveWorldState({ crew: { workers: 0, roster: [{ role: 'mechanic', level: 3, status: 'idle' }] } });
  scene.update(onlyIdle);
  assert.equal(scene.snapshot().workers, '1', 'an idle figure is still drawn from the real roster');
  assert.equal(scene.snapshot().statusa, 'idle');
  // legacy count-only feed still animates (working default) so old saves do not freeze
  const legacy = HW.deriveWorldState({ crew: { bot: 2 } });
  scene.update(legacy);
  assert.equal(scene.snapshot().statusa, 'working', 'legacy bot count keeps working figures');
});

test('arena showcase ships no fake players or fixed rewards', () => {
  const html = read('public', 'index.html');
  for (const fake of ['LegendMiner', 'MineKing', 'PowerPlayer', 'GoldMaster', 'RadanGamer']) {
    assert.ok(!html.includes(fake), `no fake player ${fake} in the page`);
  }
  assert.ok(!html.includes('3,250'), 'no fixed leaderboard score in the page');
  assert.match(html, /id="ar-showcase-reward">—<\/strong>/, 'reward starts empty and is filled from the server');
  assert.match(html, /جارٍ تحميل سجل الساحة/, 'leaders start in a loading state, not fake rows');
  assert.ok(!html.includes("includes('Radan')"), 'no hardcoded active-player name');
  assert.ok(!html.includes('flagSvgs'), 'no invented country flags by rank');
});

test('hub CSS ties motion to status/broken/chain, never to a bare timer', () => {
  const css = read('public', 'mine-hub-scene.css');
  assert.match(css, /\[data-movea="1"\] \.mhw-worker-a,/, 'working figures walk while their route says moving');
  assert.match(css, /\[data-statusa="idle"\] \.mhw-worker-a b, .*\{ animation: none; transform: rotate\(8deg\);/, 'idle figures stop swinging');
  assert.match(css, /\[data-fleet-broken="1"\] \.mhw-drill-rig b[\s\S]{0,400}\{ animation: none; filter: grayscale/, 'broken drill stops');
  assert.match(css, /\[data-fx-smoke="1"\] \.mhw-steam-a \{ animation: mhw-steam/, 'smoke comes from the broken flag');
  assert.match(css, /@keyframes mhw-worker-walk/, 'walk is transform-only');
  // كل دور يقف عند محطته الحقيقية في المشهد (الناقل عند السير، المعالج عند المخزن…)
  for (const role of ['transporter', 'processor', 'operator', 'mechanic']) {
    assert.match(css, new RegExp(`\\[data-rolea="${role}"\\] \\.mhw-worker-a,`), `${role} has a real workstation`);
  }
  // reduced motion still kills the new walk
  assert.match(css, /\[data-motion="off"\] \* \{ animation: none !important; transition: none !important; \}/, 'motion-off freezes the walk too');
});

test('rock visual strength follows the real click power (display only)', () => {
  const DS = require('../public/dig-site.js');
  assert.equal(DS.miningPower(), 1, 'default power is one swing = one hit');
  assert.equal(DS.miningPower(7), 7);
  assert.equal(DS.miningPower(0), 1, 'zero/negative can never soften the rock');
  assert.equal(DS.miningPower('junk'), 1);
  assert.equal(DS.miningPower(1e9), DS.CFG.ROCK_HP, 'a huge power breaks the rock in one hit, never more');
  // a rock with 12 hp now needs two hits at power 6 instead of twelve
  const rock = DS.createRock({}, 12);
  assert.equal(DS.hitRock(rock, DS.miningPower(6)).broken, false);
  assert.equal(DS.hitRock(rock, DS.miningPower(6)).broken, true);
  const html = read('public', 'index.html');
  assert.match(html, /power: \(\) => state\.clickPower/, 'the page feeds the confirmed click power into the dig site');
  // the economy file must not gain a second source of truth for the rock
  assert.ok(!/state\./.test(read('public', 'dig-site.js')), 'dig-site never reads game state directly');
});

test('every stylesheet is balanced — a truncated keyframes block would silently kill the walk', () => {
  const dir = path.join(__dirname, '..', 'public');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.css'));
  assert.ok(files.length >= 20, 'all stylesheets are scanned');
  for (const file of files) {
    const css = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${file}: unbalanced braces`);
  }
  // the walk keyframes added by this phase must be closed, not left open at EOF
  const hub = read('public', 'mine-hub-scene.css');
  assert.match(hub, /@keyframes mhw-worker-walk \{ 0% \{ transform: translateX\(0\); \} 100% \{ transform: translateX\(14px\); \} \}/);
});

test('work routes: each role walks between its two real stations, idle stands still', () => {
  const plan = HW.deriveWorldState({
    crew: {
      workers: 3, machines: 1,
      roster: [
        { role: 'miner', level: 4, status: 'working' },
        { role: 'transporter', level: 2, status: 'working' },
        { role: 'mechanic', level: 1, status: 'idle' },
      ],
      chain: { pit: 6 },
    },
  });
  assert.deepEqual(plan.routes[0], { from: 'face', to: 'conveyor', moving: true, carries: true }, 'miner carries pit ore to the belt');
  assert.deepEqual(plan.routes[1], { from: 'conveyor', to: 'storage', moving: true, carries: false }, 'belt has nothing to carry to storage yet');
  assert.equal(plan.routes[2].moving, false, 'an idle mechanic does not stroll around');
  // الحمولة تتبع مرحلة السلسلة الحقيقية: حين يمتلئ المخزن يبدأ الناقل بالحمل
  const later = HW.deriveWorldState({
    crew: { roster: [{ role: 'transporter', level: 2, status: 'working' }], chain: { store: 4 } },
  });
  assert.equal(later.routes[0].carries, true, 'transporter loads once the store has ore');
  assert.equal(later.routes[0].from, 'conveyor');
  // الحالة الخاملة وعطل الساحة يوقفان المسار (لا حركة بلا عمل)
  const broken = HW.deriveWorldState({
    machinery: { drill: false, conveyor: false, worker: false },
    crew: { roster: [{ role: 'miner', level: 2, status: 'idle' }], chain: {} },
  });
  assert.equal(broken.routes[0].moving, false);
  // دور غير معروف لا يرمي استثناءً
  assert.equal(HW.workerRoute('ghost', 'working', 'pit').moving, false);
  assert.equal(HW.workerRoute(null, 'working', 'pit').from, 'face');
});

test('scene maps routes onto move/carry/post datasets and CSS gates the walk on them', () => {
  const Scene = require('../public/mine-hub-scene.js');
  const mkEl = () => ({
    tagName: 'DIV', className: '', innerHTML: '', dataset: {}, attrs: {},
    setAttribute() {}, getAttribute() { return null; }, insertBefore() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, appendChild() {}, remove() {},
  });
  const host = mkEl();
  const scene = Scene.create({ document: { createElement: () => mkEl(), getElementById: () => host } });
  scene.mount(host);
  const plan = HW.deriveWorldState({
    crew: { workers: 2, roster: [{ role: 'miner', level: 3, status: 'working' }, { role: 'mechanic', level: 2, status: 'idle' }], chain: { pit: 2 } },
  });
  scene.update(plan);
  const snap = scene.snapshot();
  assert.equal(snap.movea, '1'); assert.equal(snap.carrya, '1'); assert.equal(snap.posta, 'face');
  assert.equal(snap.moveb, '0'); assert.equal(snap.carryb, '0');
  const css = read('public', 'mine-hub-scene.css');
  assert.match(css, /\[data-movea="1"\] \.mhw-worker-a,[\s\S]{0,160}animation: mhw-worker-walk/, 'the walk runs only when the route says moving');
  assert.match(css, /\[data-carrya="1"\] \.mhw-worker-a u,[\s\S]{0,220}linear-gradient/, 'a carried load is drawn from the real carry flag');
  assert.ok(!/\[data-statusa="working"\] \.mhw-worker-a,/.test(css), 'the old status-only walk (which moved idle bodies) is gone');
});
