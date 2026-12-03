// نموذج خريطة المناجم (public/mine-map.js): حسابات صرفة بلا خادم — التطبيع والتدرج وانطلاق
// القوافل والوصول الكسول والعرض. نفس عتاد اختبارات نماذج المراحل السابقة.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MM = require('../public/mine-map');

const AT = 1_800_000_000_000;

test('constants: the journey, the ladder and the cap are frozen numbers', () => {
  assert.equal(MM.MINES.length, 6);
  assert.equal(MM.TRAVEL_HOP_MS, 180000, 'three minutes per hop on the mountain road');
  assert.equal(MM.LEVEL_STEP, 5);
  assert.equal(MM.MAX_LEVEL, 6);
  assert.equal(MM.LEVEL_BONUS_PCT, 4);
});

test('normalizeMap: hostile input never throws and never leaves the chain mid-air', () => {
  const fresh = MM.normalizeMap(null, AT);
  assert.deepEqual(fresh, { base: 0, travel: null }, 'a fresh player stands at the stone mine');
  const hostile = MM.normalizeMap({
    base: '3.9', travel: { from: 'x', to: 2, departsAt: 'y', arrivesAt: AT + 1 },
  }, AT);
  assert.equal(hostile.base, 3, 'a fractional base floors');
  assert.equal(hostile.travel, null, 'a travel with a nonsense origin is dropped');
  const outOfRange = MM.normalizeMap({ base: 99, travel: { from: 0, to: 9, departsAt: AT, arrivesAt: AT + 5 } }, AT);
  assert.equal(outOfRange.base, 0, 'a zone outside the map falls back to the stone mine');
  assert.equal(outOfRange.travel, null);
  const same = MM.normalizeMap({ travel: { from: 2, to: 2, departsAt: AT, arrivesAt: AT + 9 } }, AT);
  assert.equal(same.travel, null, 'a journey from a mine to itself is not a journey');
  const backwards = MM.normalizeMap({ travel: { from: 0, to: 1, departsAt: AT, arrivesAt: AT } }, AT);
  assert.equal(backwards.travel, null, 'an arrival not after departure is dropped');
  assert.doesNotThrow(() => MM.normalizeMap([], undefined));
});

test('mineLevel: wins climb the ladder in steps of five and stop at the cap', () => {
  assert.equal(MM.mineLevel(0), 1);
  assert.equal(MM.mineLevel(4), 1);
  assert.equal(MM.mineLevel(5), 2);
  assert.equal(MM.mineLevel(24), 5);
  assert.equal(MM.mineLevel(25), 6);
  assert.equal(MM.mineLevel(1000), 6, 'the ladder stops at the cap');
  assert.equal(MM.mineLevel(-7), 1, 'negative wins never demote below level 1');
  assert.equal(MM.mineLevel('3'), 1, 'string wins floor like numbers');
});

test('levelBonusPct and levelBoost: +4% per level above the first, capped at +20%', () => {
  assert.equal(MM.levelBonusPct(1), 0);
  assert.equal(MM.levelBonusPct(2), 4);
  assert.equal(MM.levelBonusPct(6), 20);
  assert.equal(MM.levelBonusPct(9), 20, 'the bonus clamps to the cap');
  assert.equal(MM.levelBoost(1), 1);
  assert.equal(MM.levelBoost(6), 1.2);
  assert.equal(MM.levelBoost(0), 1, 'a nonsense level gives no bonus');
});

test('travelMs: the road is linear — distance in hops times three minutes', () => {
  assert.equal(MM.travelMs(0, 1), MM.TRAVEL_HOP_MS);
  assert.equal(MM.travelMs(0, 5), 5 * MM.TRAVEL_HOP_MS, 'stone to legend crosses five hops');
  assert.equal(MM.travelMs(5, 2), 3 * MM.TRAVEL_HOP_MS, 'direction never matters');
  assert.equal(MM.travelMs(2, 2), 0);
  assert.equal(MM.travelMs(0, 9), 0, 'a zone outside the map never moves');
  assert.equal(MM.travelMinutes(0, 2), 6);
});

test('startTravel: validation order and the four refusal reasons', () => {
  const unlocked = [true, true, false, false, false, false];
  const ok = MM.startTravel({ base: 0, travel: null }, 2, AT, { unlocked });
  assert.equal(ok.ok, false);
  assert.equal(ok.reason, 'locked', 'an unopened mine refuses the caravan');
  const unlockedAll = [true, true, true, true, true, true];
  const good = MM.startTravel(null, 3, AT, { unlocked: unlockedAll });
  assert.equal(good.ok, true);
  assert.equal(good.map.travel.from, 0);
  assert.equal(good.map.travel.to, 3);
  assert.equal(good.map.travel.departsAt, AT);
  assert.equal(good.map.travel.arrivesAt, AT + 3 * MM.TRAVEL_HOP_MS);
  assert.equal(good.minutes, 9);
  assert.equal(good.map.base, 0, 'departure does not move the base');
  const here = MM.startTravel({ base: 1, travel: null }, 1, AT, { unlocked: unlockedAll });
  assert.equal(here.reason, 'here');
  const traveling = MM.startTravel(good.map, 5, AT + 1000, { unlocked: unlockedAll });
  assert.equal(traveling.reason, 'traveling', 'a second caravan never leaves while the first is on the road');
  const invalid = MM.startTravel(null, 9, AT, { unlocked: unlockedAll });
  assert.equal(invalid.reason, 'invalid');
  const nan = MM.startTravel(null, 'x', AT, { unlocked: unlockedAll });
  assert.equal(nan.reason, 'invalid', 'a string destination that is not a number is invalid');
  const noCtx = MM.startTravel(null, 1, AT);
  assert.equal(noCtx.ok, true, 'without unlock data the server decides elsewhere — the model only travels');
});

test('settleArrival: the base moves exactly at arrival, lazily and purely', () => {
  const map = { base: 0, travel: { from: 0, to: 2, departsAt: AT, arrivesAt: AT + 2 * MM.TRAVEL_HOP_MS } };
  const early = MM.settleArrival(map, AT + 1000);
  assert.equal(early.arrived, false);
  assert.equal(early.map.base, 0);
  assert.equal(early.waitSeconds, Math.ceil((2 * MM.TRAVEL_HOP_MS - 1000) / 1000));
  const exact = MM.settleArrival(map, AT + 2 * MM.TRAVEL_HOP_MS);
  assert.equal(exact.arrived, true, 'arrival is due exactly at arrivesAt');
  assert.equal(exact.map.base, 2);
  assert.equal(exact.map.travel, null);
  const late = MM.settleArrival(map, AT + 10 * MM.TRAVEL_HOP_MS);
  assert.equal(late.map.base, 2, 'a late settle lands the same way — no backlog of arrivals');
  const idle = MM.settleArrival({ base: 1, travel: null }, AT);
  assert.equal(idle.arrived, false);
  assert.equal(idle.map.base, 1);
  assert.equal(idle.waitSeconds, 0);
});

test('mapView: the panel reads base, ladder, crew and the journey in one shot', () => {
  const mines = [
    { id: 'stone', name: 'A', blurb: 'b', tier: { common: 'copper' } },
    { id: 'iron', name: 'B', blurb: '', tier: { common: 'copper' } },
    { id: 'gold', name: 'C', blurb: '', tier: { common: 'iron' } },
    { id: 'crystal', name: 'D', tier: { common: 'gold' } },
    { id: 'lava', name: 'E', tier: { common: 'crystal' } },
    { id: 'legend', name: 'F', tier: { common: 'crystal' } },
  ];
  const statuses = mines.map((_m, z) => ({ unlocked: z < 2, needs: z < 2 ? [] : [{ kind: 'win', ok: false }] }));
  const view = MM.mapView({
    mines, statuses, at: AT,
    wins: [7, 0, 0, 0, 0, 0],
    workers: [{ zone: 0 }, { zone: 0 }, { zone: 1 }, { zone: null }],
    map: { base: 0, travel: null },
  });
  assert.equal(view.base, 0);
  assert.equal(view.baseName, 'A');
  assert.equal(view.baseOre, 'copper');
  assert.equal(view.level, 2, 'seven wins at the base put it on level 2');
  assert.equal(view.levelBonusPct, 4);
  assert.equal(view.levelBoost, 1.04);
  assert.equal(view.assigned, 3, 'the unassigned worker is not counted');
  assert.equal(view.mines.length, 6);
  assert.equal(view.mines[0].crew, 2);
  assert.equal(view.mines[1].crew, 1);
  assert.equal(view.mines[3].crew, 0);
  assert.equal(view.mines[0].isBase, true);
  assert.equal(view.mines[2].unlocked, false);
  assert.equal(view.mines[0].needs.length, 0);
  assert.equal(view.traveling, null);
  // أثناء السفر: القافلة ظاهرة والعد التنازلي من زمن الخادم
  const moving = MM.mapView({
    mines, statuses, at: AT, wins: [0, 0, 0, 0, 0, 0], workers: [],
    map: { base: 0, travel: { from: 0, to: 1, departsAt: AT - 60000, arrivesAt: AT + 120000 } },
  });
  assert.equal(moving.traveling.to, 1);
  assert.equal(moving.traveling.minutes, 3);
  assert.equal(moving.traveling.arrivesInSeconds, 120);
});

test('mapView is pure: inputs never mutate and a missing table falls back to the six mines', () => {
  const map = { base: 0, travel: { from: 0, to: 1, departsAt: AT, arrivesAt: AT + MM.TRAVEL_HOP_MS } };
  const snapshot = JSON.stringify(map);
  const view = MM.mapView({ at: AT, map });
  assert.equal(JSON.stringify(map), snapshot, 'the map came back untouched');
  assert.equal(view.mines.length, 6);
  assert.equal(view.mines[0].unlocked, false, 'without statuses nothing is open');
  assert.equal(view.base, 0, 'the view never settles a journey by itself');
});