// نموذج عمال المنجم (public/mine-workers.js): حسابات بحتة تتشاركها الخادم والواجهة —
// الأدوار والهوية والتسعير والتصاعد والمستويات والإنتاج والتطابع المتسامعة. لا DOM ولا شبكة هنا.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MW = require('../public/mine-workers');

const AT = 1_800_000_000_000;

test('the roster defines exactly the five phase-3 roles with stable identities', () => {
  assert.deepEqual(MW.ROLES.map((r) => r.id), ['miner', 'transporter', 'mechanic', 'operator', 'processor']);
  assert.equal(MW.MAX_WORKERS, 8);
  assert.equal(MW.MAX_LEVEL, 10);
  assert.equal(MW.WORKER_INTERVAL_MS, 5 * 60 * 1000);
  assert.equal(MW.WORKER_DAILY_CAP, 60);
  for (const role of MW.ROLES) {
    assert.ok(role.name && role.icon && role.desc, `${role.id} carries display identity`);
    assert.ok(role.baseYield >= 1 && role.hireBase > 0 && role.growth > 1, `${role.id} has a sane economy shape`);
  }
  assert.equal(MW.roleById('Miner').id, 'miner', 'role lookup is case-insensitive');
  assert.equal(MW.roleById('wizard'), null, 'unknown roles do not exist');
});

test('worker identity is deterministic from its seed and never changes between sessions', () => {
  const a = MW.createWorker({ id: 'w-1', role: 'miner', seed: 42, at: AT });
  const b = MW.createWorker({ id: 'w-1', role: 'miner', seed: 42, at: AT + 999 });
  assert.equal(a.name, b.name, 'the same seed always yields the same name');
  assert.ok(MW.NAMES.includes(a.name));
  const c = MW.createWorker({ id: 'w-2', role: 'miner', seed: 43, at: AT });
  assert.notEqual(a.name, c.name, 'different seeds give different workers (pool covers neighbours)');
  assert.equal(a.level, 1); assert.equal(a.xp, 0); assert.equal(a.zone, null);
  assert.equal(a.hiredAt, AT); assert.equal(a.lastWorkAt, AT); assert.equal(a.claimSeq, 0); assert.equal(a.produced, 0);
  assert.equal(MW.createWorker({ id: 'w-3', role: 'wizard', seed: 1, at: AT }), null, 'an unknown role cannot be hired');
  assert.equal(MW.createWorker({ id: '', role: 'miner', seed: 1, at: AT }), null, 'a worker needs an id');
});

test('hire costs escalate with the roster size and stop at the crew cap', () => {
  const first = MW.hireCost('miner', 0);
  assert.equal(first, 240);
  const second = MW.hireCost('miner', 1);
  assert.ok(second > first, 'each hire costs more than the previous');
  assert.equal(second, Math.round(240 * 1.6));
  assert.equal(MW.hireCost('miner', MW.MAX_WORKERS), 0, 'the roster is full: nothing more to buy');
  assert.equal(MW.hireCost('wizard', 0), 0, 'unknown roles have no price');
  assert.equal(MW.hireCost('miner', -3), MW.hireCost('miner', 0), 'a negative count cannot discount');
});

test('speed and skill derive from the level and stay inside the cap', () => {
  assert.equal(MW.speedOf(1), 1);
  assert.ok(MW.speedOf(10) > MW.speedOf(5) && MW.speedOf(5) > MW.speedOf(1));
  assert.equal(MW.speedOf(99), MW.speedOf(MW.MAX_LEVEL), 'levels are clamped');
  assert.ok(MW.skillOf(10) > MW.skillOf(1));
  const miner = { role: 'miner', level: 1 };
  assert.equal(MW.yieldOf(miner), 2, 'a level-1 miner yields his base');
  const veteran = { role: 'miner', level: 10 };
  assert.equal(MW.yieldOf(veteran), Math.round(2 * MW.speedOf(10)), 'yield follows the speed curve');
  assert.ok(MW.yieldOf(veteran) > MW.yieldOf(miner));
  assert.equal(MW.yieldOf({ role: 'wizard', level: 1 }), 0, 'an unknown role yields nothing');
});

test('production applies ore, grants skill-weighted xp and levels the worker up exactly once per threshold', () => {
  const hired = MW.createWorker({ id: 'w-x', role: 'transporter', seed: 7, at: AT });
  const first = MW.applyProduction(hired, 5);
  assert.equal(first.worker.produced, 5);
  assert.equal(first.worker.xp, 5, 'level 1 skill is x1.0');
  assert.equal(first.leveled, false);
  assert.equal(hired.produced, 0, 'the original record is not mutated');
  // xpForNext(1)=25: 25 ore at skill 1.0 cross the first threshold exactly
  let worker = hired; let levels = 0;
  for (let i = 0; i < 5; i++) { const step = MW.applyProduction(worker, 5); worker = step.worker; if (step.leveled) levels++; }
  assert.equal(levels, 1, 'one level-up across 25 xp');
  assert.equal(worker.level, 2);
  assert.equal(worker.xp, 0, 'xp restarts after the threshold');
  // a max-level worker keeps producing but never levels further
  const maxed = { ...MW.createWorker({ id: 'w-m', role: 'processor', seed: 3, at: AT }), level: MW.MAX_LEVEL };
  const done = MW.applyProduction(maxed, 50);
  assert.equal(done.worker.level, MW.MAX_LEVEL);
  assert.equal(done.leveled, false);
  assert.equal(done.worker.produced, maxed.produced + 50);
  assert.equal(MW.applyProduction(null, 5), null, 'junk in, nothing out');
});

test('the roster normalizer tolerates corrupt rows without losing the valid ones', () => {
  const good = MW.createWorker({ id: 'w-ok', role: 'miner', seed: 11, at: AT });
  const rows = [
    good,
    null,
    'junk',
    { id: 'w-bad-role', role: 'wizard' },
    { id: '###', role: 'miner' },
    { ...good, level: 99, xp: -5, zone: 42, lastWorkAt: 'never', claimSeq: -2, produced: 1.7 }, // same id again
    { ...good, id: 'w-dup', name: '   ', seed: 12 },
  ];
  const roster = MW.normalizeRoster(rows, AT);
  assert.equal(roster.length, 2, 'the corrupt rows drop and the duplicate id collapses');
  assert.deepEqual(roster.map((w) => w.id), ['w-ok', 'w-dup']);
  assert.equal(roster[0].level, 1, 'the first record of a duplicated id wins');
  // التصحيح الطليعي لعنصر مفرد
  const fixed = MW.normalizeWorker({ ...good, level: 99, xp: -5, zone: 42, lastWorkAt: 'never', claimSeq: -2, produced: 1.7 }, AT);
  assert.equal(fixed.level, MW.MAX_LEVEL, 'an out-of-range level clamps');
  assert.equal(fixed.xp, 0);
  assert.equal(fixed.zone, null, 'a zone outside the mines does not stick');
  assert.equal(fixed.claimSeq, 0);
  assert.equal(fixed.produced, 1);
  assert.ok(fixed.lastWorkAt >= AT, 'a junk timestamp falls back to the normalize time');
  assert.equal(MW.normalizeRoster('nope').length, 0);
  // a roster longer than the cap is truncated, keeping order
  const many = Array.from({ length: 12 }, (_, i) => MW.createWorker({ id: `w-${i}`, role: 'miner', seed: i, at: AT }));
  assert.equal(MW.normalizeRoster(many, AT).length, MW.MAX_WORKERS);
});

test('views expose everything the workshop UI needs and nothing about the economy internals', () => {
  const w = { ...MW.createWorker({ id: 'w-v', role: 'operator', seed: 5, at: AT - 60_000 }), zone: 0 };
  const ctx = { gold: 500, unlocked: [true, true, false, false, false, false], day: '2026-12-03', producedToday: 12 };
  const view = MW.rosterView([w], AT, ctx);
  assert.equal(view.count, 1);
  assert.equal(view.max, MW.MAX_WORKERS);
  assert.deepEqual(view.daily, { day: '2026-12-03', produced: 12, cap: MW.WORKER_DAILY_CAP });
  const minerHire = view.hire.find((h) => h.id === 'miner');
  assert.equal(minerHire.cost, MW.hireCost('miner', 1), 'the next price follows the current roster size');
  assert.equal(minerHire.affordable, true);
  const worker = view.workers[0];
  // المرحلة 5: المشغّل لا يعمل بمنجم — يعمل بآلة سليمة مرتبط بها (ctx.machines)
  assert.equal(worker.status, 'idle', 'an operator without a machine link rests');
  assert.equal(worker.link, 'machine');
  assert.equal(worker.machine, null);
  assert.equal(worker.nextOreInSeconds, 0, 'only miners carry an individual claim timer');
  assert.equal(worker.roleName, 'مشغّل آلات');
  assert.equal(worker.yield, MW.yieldOf(w));
  const linkedCtx = { ...ctx, machines: [{ id: 'm-1', name: 'مثقّب 1', broken: false }] };
  const linked = MW.rosterView([{ ...w, machine: 'm-1' }], AT, linkedCtx);
  assert.equal(linked.workers[0].status, 'working', 'an operator linked to a sound machine works');
  assert.equal(linked.workers[0].machineName, 'مثقّب 1');
  assert.deepEqual(linked.machineOptions, [{ id: 'm-1', name: 'مثقّب 1', broken: false }]);
  const brokenCtx = { ...ctx, machines: [{ id: 'm-1', name: 'مثقّب 1', broken: true }] };
  const broken = MW.rosterView([{ ...w, machine: 'm-1' }], AT, brokenCtx);
  assert.equal(broken.workers[0].status, 'idle', 'a machine at the wear break is not work');
  // عمالا الخط (ناقل/معالج) على السلسلة من التوظيف — بلا إسناد وبلا مؤقّت فردي
  const carrier = MW.rosterView([MW.createWorker({ id: 'w-c', role: 'transporter', seed: 1, at: AT })], AT, ctx);
  assert.equal(carrier.workers[0].status, 'working');
  assert.equal(carrier.workers[0].link, 'transport');
  assert.equal(carrier.nextClaimInSeconds, 0, 'chain staff never trigger the individual claim window');
  // المعدّن: الإسناد لمنجم مقفل يظهر locked — والحالة السابقة للمشغّل لم تعد تنطبق عليه
  const minerW = { ...MW.createWorker({ id: 'w-m', role: 'miner', seed: 3, at: AT - 60_000 }), zone: 2 };
  const locked = MW.rosterView([minerW], AT, ctx);
  assert.equal(locked.workers[0].status, 'locked', 'a miner assigned to a locked zone shows as locked');
  assert.equal(locked.workers[0].nextOreInSeconds, 0, 'a locked row has no claim window');
  const poor = MW.rosterView([], AT, { gold: 0 });
  assert.ok(poor.hire.every((h) => !h.affordable), 'nobody can afford anything at zero gold');
  const full = MW.rosterView(Array.from({ length: 8 }, (_, i) => MW.createWorker({ id: `f-${i}`, role: 'miner', seed: i, at: AT })), AT, { gold: 1e9 });
  assert.ok(full.hire.every((h) => h.maxed && !h.affordable), 'a full roster is maxed out');
  assert.equal(full.nextClaimInSeconds, 0, 'an all-idle roster has no pending claim');
});

test('the day key is UTC and stable', () => {
  assert.equal(MW.dayKey(AT), new Date(AT).toISOString().slice(0, 10));
  assert.notEqual(MW.dayKey(AT + 86_400_000), MW.dayKey(AT), 'a day later is a different key');
});
