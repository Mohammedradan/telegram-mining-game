// نموذج آلات المنجم (public/mine-machines.js): حسابات بحتة تتشاركها الخادم والواجهة —
// الأنواع والتسعير والترقية والتآكل والصيانة والمحاكاة والتطبيع المتسامع. لا DOM ولا شبكة هنا.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MM = require('../public/mine-machines');

const AT = 1_800_000_000_000;

test('the yard defines exactly the eight phase-4 machine types with a sane economy shape', () => {
  assert.deepEqual(MM.MACHINES.map((m) => m.id), ['drill', 'excavator', 'rig', 'crusher', 'conveyor', 'cart', 'elevator', 'processor']);
  assert.equal(MM.MAX_MACHINES, 6);
  assert.equal(MM.MAX_LEVEL, 10);
  assert.equal(MM.MACHINE_INTERVAL_MS, 6 * 60 * 1000);
  assert.equal(MM.MACHINE_DAILY_CAP, 90);
  assert.equal(MM.MAX_CLAIM_INTERVALS, 6);
  assert.equal(MM.WEAR_BREAK, 20);
  for (const type of MM.MACHINES) {
    assert.ok(type.name && type.icon && type.desc, `${type.id} carries display identity`);
    assert.ok(type.baseYield >= 1 && type.buyBase > 0 && type.growth > 1 && type.wear >= 1, `${type.id} has a sane economy shape`);
  }
  assert.equal(MM.machineById('Drill').id, 'drill', 'type lookup is case-insensitive');
  assert.equal(MM.machineById('wizard'), null, 'unknown machines do not exist');
  assert.ok(Object.isFrozen(MM.MACHINES) && Object.isFrozen(MM.MACHINES[0]), 'the type table is frozen');
});

test('buy prices escalate per type and stop at the yard cap', () => {
  const first = MM.buyCost('drill', []);
  assert.equal(first, 400);
  const secondDrill = MM.buyCost('drill', [{ type: 'drill' }]);
  assert.ok(secondDrill > first, 'each drill costs more than the previous');
  assert.equal(secondDrill, Math.round(400 * 1.55));
  assert.equal(MM.buyCost('cart', [{ type: 'drill' }]), 250, 'a different type keeps its own ladder');
  const full = Array.from({ length: MM.MAX_MACHINES }, (_v, i) => ({ type: 'cart', id: `m${i}` }));
  assert.equal(MM.buyCost('drill', full), 0, 'the yard is full: nothing more to buy');
  assert.equal(MM.buyCost('wizard', []), 0, 'unknown types have no price');
  assert.equal(MM.buyCost('drill', null), 400, 'a missing fleet is an empty fleet');
});

test('upgrade costs grow with the level, yield power follows, and both clamp at the cap', () => {
  assert.equal(MM.upgradeCost({ type: 'drill', level: 1 }), 200);
  assert.ok(MM.upgradeCost({ type: 'drill', level: 5 }) > MM.upgradeCost({ type: 'drill', level: 1 }));
  assert.equal(MM.upgradeCost({ type: 'drill', level: MM.MAX_LEVEL }), 0, 'max level: nothing to buy');
  assert.equal(MM.upgradeCost({ type: 'wizard', level: 1 }), 0);
  assert.equal(MM.upgradeCost(null), 0);
  assert.equal(MM.powerOf(1), 1);
  assert.equal(MM.powerOf(10), 2.8, 'a max-level machine runs at 2.8x base yield');
  assert.equal(MM.powerOf(99), MM.powerOf(MM.MAX_LEVEL), 'levels clamp');
  assert.equal(MM.powerOf(0), 1, 'a corrupt level cannot go below base');
});

test('condition drives efficiency linearly and the wear break stops production entirely', () => {
  assert.equal(MM.efficiencyOf(100), 1);
  assert.equal(MM.efficiencyOf(50), 0.5);
  assert.equal(MM.efficiencyOf(MM.WEAR_BREAK), 0, 'at the break the machine is dead still');
  assert.ok(MM.efficiencyOf(MM.WEAR_BREAK + 1) > 0, 'one point above the break still produces');
  assert.equal(MM.efficiencyOf(0), 0);
  assert.equal(MM.yieldAt('drill', 1, 100), 3, 'a fresh level-1 drill yields its base');
  assert.equal(MM.yieldAt('drill', 1, MM.WEAR_BREAK + 1), 1, 'a barely-alive machine still yields at least one');
  assert.equal(MM.yieldAt('drill', 1, MM.WEAR_BREAK), 0, 'a broken drill yields nothing');
  assert.equal(MM.yieldAt('processor', 10, 100), Math.round(6 * 2.8), 'a maxed processor at full condition');
  assert.equal(MM.yieldAt('wizard', 1, 100), 0);
});

test('runCycles simulates wear cycle by cycle and stops at the break', () => {
  const fresh = MM.createMachine({ id: 'm-1', type: 'drill', serial: 1, at: AT });
  const three = MM.runCycles(fresh, 3);
  assert.equal(three.ore, 9, 'three fresh cycles at base yield');
  assert.equal(three.ran, 3);
  assert.equal(three.condition, 88, 'each cycle wears the drill by its wear rate');
  assert.equal(three.broken, false);
  // من حالة 25 بتآكل 4: دورة عند 25 ثم 21 ثم تتوقف عند 17 — دليل التدرج داخل الدورات
  const worn = MM.runCycles({ id: 'm-2', type: 'drill', level: 1, condition: 25, lastRunAt: AT }, 6);
  assert.equal(worn.ran, 2);
  assert.equal(worn.ore, 2, 'each nearly-dead cycle still yields the floor of one');
  assert.equal(worn.condition, 17);
  assert.equal(worn.broken, true, 'the machine crosses the break inside the run');
  // غياب طويل: السقف خارج النموذج (الـAPI يقيّده)، لكن العطل يوقف التراكم دائماً
  const long = MM.runCycles(fresh, 60);
  assert.equal(long.ran, 20, '100 → 20 in steps of 4 is exactly 20 cycles');
  assert.equal(long.condition, MM.WEAR_BREAK);
  assert.equal(long.broken, true);
  // آلة معطلة أصلاً: لا دورات ولا خام
  const dead = MM.runCycles({ id: 'm-3', type: 'drill', level: 1, condition: 5, lastRunAt: AT }, 6);
  assert.equal(dead.ore, 0);
  assert.equal(dead.ran, 0);
  assert.equal(dead.broken, true);
});

test('applyProduction adds ore and wear without mutating the source record', () => {
  const fresh = MM.createMachine({ id: 'm-1', type: 'drill', serial: 1, at: AT });
  const grown = MM.applyProduction(fresh, 9, 3);
  assert.equal(grown.produced, 9);
  assert.equal(grown.condition, 88);
  assert.equal(fresh.produced, 0, 'the source record is untouched');
  assert.equal(fresh.condition, 100);
  assert.equal(MM.applyProduction(fresh, 0, 0).condition, 100, 'zero cycles wear nothing');
  assert.equal(MM.applyProduction(null, 5, 1), null, 'a corrupt machine produces nothing');
});

test('service restores condition for a server-priced gold cost', () => {
  assert.equal(MM.serviceCost({ type: 'drill', condition: 100 }), 0, 'a pristine machine needs nothing');
  assert.equal(MM.serviceCost({ type: 'drill', condition: 50 }), Math.ceil(50 * 2), 'the drill wears at 2 gold per point');
  assert.equal(MM.serviceCost({ type: 'processor', condition: 0 }), 100 * 4, 'the processor wears at 4 gold per point — the priciest to fix');
  assert.equal(MM.serviceCost({ type: 'wizard', condition: 50 }), 0);
  assert.equal(MM.serviceCost(null), 0);
});

test('normalization is forgiving, dedupes, caps the yard, and the fleet view schedules the panel', () => {
  assert.equal(MM.normalizeMachine({ id: 'm-1', type: 'wizard' }, AT), null, 'an unknown type cannot be normalized into existence');
  assert.equal(MM.normalizeMachine({ id: '', type: 'drill' }, AT), null, 'a machine needs an id');
  const dirty = MM.normalizeMachine({ id: 'm 1!', type: 'Drill', level: 99, condition: -5, serial: 'x', boughtAt: 0, lastRunAt: null }, AT);
  assert.equal(dirty.id, 'm1');
  assert.equal(dirty.type, 'drill');
  assert.equal(dirty.level, MM.MAX_LEVEL, 'levels clamp');
  assert.equal(dirty.condition, 0, 'condition clamps to the floor');
  assert.equal(dirty.serial, 0);
  assert.equal(dirty.boughtAt, AT, 'missing stamps fall back to the normalization time');
  assert.equal(dirty.lastRunAt, AT);
  // ساحة متضخمة: تكرار يُسقط وأقصى حد يُحترم
  const bloated = [];
  for (let i = 0; i < 9; i++) bloated.push({ id: `m-${i % 5}`, type: 'cart' });
  const fleet = MM.normalizeFleet(bloated, AT);
  assert.equal(fleet.length, 5, 'duplicate ids collapse and the yard caps at MAX_MACHINES');
  assert.equal(MM.normalizeFleet(null, AT).length, 0);
  // العرض الكامل: تسعير + حالة + يومية + أقرب استلام
  const m = MM.createMachine({ id: 'm-9', type: 'drill', serial: 1, at: AT - MM.MACHINE_INTERVAL_MS });
  const view = MM.fleetView([m], AT, { gold: 500, day: '2026-12-03', producedToday: 7 });
  assert.equal(view.count, 1);
  assert.equal(view.max, MM.MAX_MACHINES);
  assert.equal(view.daily.produced, 7);
  assert.equal(view.daily.cap, MM.MACHINE_DAILY_CAP);
  assert.equal(view.broken, 0);
  assert.equal(view.machines[0].status, 'working');
  assert.equal(view.machines[0].nextOreInSeconds, 0, 'a cycle is due right now');
  assert.equal(view.nextClaimInSeconds, 0);
  const drillRow = view.buy.find((b) => b.id === 'drill');
  assert.equal(drillRow.cost, Math.round(400 * 1.55), 'owning one drill escalates the next one');
  assert.equal(view.buy.find((b) => b.id === 'cart').cost, 250, 'an untouched type keeps its base price');
  assert.equal(drillRow.affordable, false, '500 gold does not cover the escalated drill');
  assert.equal(view.buy.find((b) => b.id === 'cart').affordable, true);
  assert.equal(view.buy.find((b) => b.id === 'processor').affordable, false);
  const poor = MM.fleetView([m], AT, { gold: 0 });
  assert.equal(poor.buy.find((b) => b.id === 'drill').affordable, false);
  // آلة معطلة تظهر broken ولا تُحتسب في جدولة الاستلام
  const deadView = MM.fleetView([{ id: 'm-x', type: 'drill', level: 1, condition: 10, lastRunAt: AT }], AT, { gold: 0 });
  assert.equal(deadView.broken, 1);
  assert.equal(deadView.machines[0].status, 'broken');
  assert.equal(deadView.nextClaimInSeconds, 0, 'a broken yard has nothing scheduled');
});