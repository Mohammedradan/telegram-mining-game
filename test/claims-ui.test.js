'use strict';
// M1 من تدقيق 2026-12-03: نواة acceptClaim الموحّدة خلف claimMission/claimQuest/claimWeeklyMission.
// الشريحة تُستخرج من الصفحة نفسها (الشيفرة المرسَلة لا نسخة منها) — نفس نهج quests-ui؛
// دوال الرسم تُستبدل بعد التقييم كي نراقب استدعائها دون DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

const from = html.indexOf('    function claimMission(key) {');
const to = html.indexOf('    async function claimDaily() {');
assert.ok(from > 0 && to > from, 'the claim code was found in the page');
// creditGold تُعرَّف خارج الشريحة (قسم إدارة الحالة) — نُحقن مصدرها الحقيقي كي تبقى السلسلة تُختبر كما هي
const credit = (html.match(/function creditGold\(amount\) \{[\s\S]{0,160}?\}/) || [])[0];
assert.ok(credit, 'creditGold must stay in index.html');
const SOURCE = credit + '\n' + html.slice(from, to);
assert.match(SOURCE, /function acceptClaim\(/, 'the shared core lives inside the extracted slice');
assert.match(SOURCE, /creditGold\(item\.gold\)/, 'the claim credits through the shared creditGold');

const plain = (arr) => arr.map((x) => ({ ...x })); // كائنات الـVM تملك prototype مختلفاً

function sandbox({ serverMode = true } = {}) {
  const calls = { ops: [], haptic: [], renders: [], updateUI: 0, save: 0 };
  const profile = {
    missions: { items: [{ key: 'buy', done: true, claimed: false, gold: 150 }], bonus: { ready: false, claimed: false, gold: 300 } },
    quests: { items: [{ id: 'q1', done: true, claimed: false, gold: 50 }], claimedCount: 0 },
    weeklyMissions: { items: [{ key: 'mine', done: true, claimed: false, gold: 200 }], bonus: { ready: true, claimed: false, gold: 400 } },
  };
  const ctx = {
    serverMode, profile, state: { gold: 1000, totalEarned: 1000 },
    haptic: (k) => calls.haptic.push(k), enqueueOp: (op) => calls.ops.push(op),
    updateUI: () => { calls.updateUI++; }, save: () => { calls.save++; },
    document: { getElementById: () => null },
  };
  vm.createContext(ctx);
  vm.runInContext(SOURCE, ctx);
  // بعد تقييم الشريحة: نُعيد تعيين الرسم لنصيّر الاستدعاء ملاحَظاً (البحث عن المعرّف يتم عند النداء)
  ctx.renderMissions = () => calls.renders.push('missions');
  ctx.renderQuests = () => calls.renders.push('quests');
  ctx.renderWeeklyMissions = () => calls.renders.push('weekly');
  ctx.claimMission = vm.runInContext('claimMission', ctx);
  ctx.claimQuest = vm.runInContext('claimQuest', ctx);
  ctx.claimWeeklyMission = vm.runInContext('claimWeeklyMission', ctx);
  return { ctx, calls, profile };
}

test('claimMission: the shared core — gold, one op, haptic, render, updateUI, save', () => {
  const { ctx, calls } = sandbox();
  ctx.claimMission('buy');
  assert.equal(ctx.state.gold, 1150, 'optimistic gold');
  assert.equal(ctx.state.totalEarned, 1150);
  assert.deepEqual(plain(calls.ops), [{ type: 'mission', key: 'buy', expected: 150 }]);
  assert.deepEqual(calls.haptic, ['success']);
  assert.deepEqual(calls.renders, ['missions']);
  assert.equal(calls.updateUI, 1);
  assert.equal(calls.save, 1);

  ctx.claimMission('buy');            // already claimed
  ctx.claimMission('bonus');          // ready=false
  ctx.claimMission('ghost');          // unknown key
  assert.equal(calls.ops.length, 1, 'refusals send nothing');
  assert.deepEqual(calls.haptic, ['success', 'error', 'error', 'error']);
  assert.equal(ctx.state.gold, 1150, 'refusals never move gold');
});

test('claimWeeklyMission: same core with the weekly op — and a ready bonus consumes ready', () => {
  const { ctx, calls, profile } = sandbox();
  ctx.claimWeeklyMission('mine');
  assert.equal(ctx.state.gold, 1200);
  assert.deepEqual(plain(calls.ops), [{ type: 'weekly_mission', key: 'mine', expected: 200 }]);
  assert.deepEqual(calls.renders, ['weekly']);

  ctx.claimWeeklyMission('bonus');    // fixture: bonus.ready = true
  assert.equal(profile.weeklyMissions.bonus.claimed, true);
  assert.equal(profile.weeklyMissions.bonus.ready, false, 'the bonus flag is consumed');
  assert.equal(calls.ops.length, 2);
  assert.equal(ctx.state.gold, 1600, '200 + 400');
});

test('claimQuest: the shared core plus the quests claimedCount tally', () => {
  const { ctx, calls, profile } = sandbox();
  ctx.claimQuest('q1');
  assert.equal(ctx.state.gold, 1050);
  assert.equal(profile.quests.claimedCount, 1, 'only a real claim tallies');
  assert.deepEqual(plain(calls.ops), [{ type: 'quest', id: 'q1', expected: 50 }]);
  assert.deepEqual(calls.renders, ['quests']);

  ctx.claimQuest('q1');               // already claimed
  ctx.claimQuest('no_such_quest');
  assert.equal(calls.ops.length, 1, 'refusals send nothing');
  assert.equal(profile.quests.claimedCount, 1);
  assert.equal(calls.haptic.filter((h) => h === 'error').length, 2);
});

test('offline: every claim refuses before touching state', () => {
  const { ctx, calls } = sandbox({ serverMode: false });
  ctx.claimMission('buy');
  ctx.claimQuest('q1');
  ctx.claimWeeklyMission('mine');
  assert.equal(ctx.state.gold, 1000, 'no optimistic gold without the server');
  assert.equal(calls.ops.length, 0);
  assert.deepEqual(calls.haptic, ['error', 'error', 'error']);
  assert.deepEqual(calls.renders, []);
});
