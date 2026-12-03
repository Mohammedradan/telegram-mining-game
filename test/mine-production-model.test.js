// نموذج خط الإنتاج (public/mine-production.js): حسابات صرفة بلا خادم — التطبيع والمعدلات
// والوصلات والتآكل والخبرة والحدود. نفس عتاد اختبارات نماذج الطاقم والآلات.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MP = require('../public/mine-production');

const AT = 1_800_000_000_000;
const MIN = 60 * 1000;

const machine = (id, type, over = {}) => ({ id, type, serial: 1, level: 1, condition: 100, lastRunAt: AT, ...over });
const worker = (id, role, over = {}) => ({ id, role, name: id, level: 1, xp: 0, zone: null, machine: null, produced: 0, ...over });
// طوابع مستحقة بدقة: كل وصلة تأخرت «دورات» كاملة عن الساعة الحالية
const due = (collect, transport, process) => ({ collectAt: AT - collect * MP.COLLECT_INTERVAL_MS, transportAt: AT - transport * MP.TRANSPORT_INTERVAL_MS, processAt: AT - process * MP.PROCESS_INTERVAL_MS });

test('normalizeProd: hostile input never throws and never yields negative or fractional stock', () => {
  const fresh = MP.normalizeProd(null, AT);
  assert.deepEqual(fresh.pit, {});
  assert.equal(fresh.collectAt, AT, 'timestamps default to the normalization time');
  assert.equal(fresh.seq, 0);
  const hostile = MP.normalizeProd({
    pit: { copper: '12.7', iron: -5, '': 9, gold: Number.NaN, crystal: 1e12 },
    staging: 'nope', store: [], ingots: null,
    collectAt: -100, transportAt: 'x', processAt: AT + 5,
    seq: '3.9',
  }, AT);
  assert.equal(hostile.pit.copper, 12, 'fractional stock floors');
  assert.equal(hostile.pit.iron, undefined, 'negative stock is dropped');
  assert.equal(hostile.pit.gold, undefined, 'NaN is dropped');
  assert.equal(hostile.pit.crystal, 1e9, 'stock clamps to the sane maximum');
  assert.deepEqual(hostile.staging, {}, 'a non-object stock normalizes empty');
  assert.equal(hostile.collectAt, AT, 'a negative stamp falls back to the normalization time');
  assert.equal(hostile.transportAt, AT, 'a string stamp falls back');
  assert.equal(hostile.processAt, AT + 5, 'a valid stamp survives');
  assert.equal(hostile.seq, 3);
  assert.doesNotThrow(() => MP.normalizeProd(undefined, undefined));
  assert.ok(MP.normalizeProd(undefined, undefined).collectAt > 0, 'a missing time defaults to now');
});

test('linkRates: baseline flows, machine levels add, broken machines and strangers do not', () => {
  const fleet = [
    machine('c1', 'cart'), machine('c2', 'cart', { level: 3 }),
    machine('v1', 'conveyor', { condition: MP.WEAR_BREAK }), // معطلة: خارج الحساب
    machine('e1', 'elevator', { level: 2 }),
    machine('p1', 'processor'), machine('x1', 'drill'), // الاستخراج ليس وصلة سلسلة
  ];
  const rates = MP.linkRates(fleet, { transport: 4, process: 2 });
  assert.equal(rates.collect, 4 + 1 + 3, 'cart levels add; the broken conveyor is out');
  assert.equal(rates.transport, 3 + 2 + 4, 'elevator level + transporter staff');
  assert.equal(rates.process, 1 + 1 + 2, 'processor level + processor staff');
  const empty = MP.linkRates(null, null);
  assert.equal(empty.collect, 4);
  assert.equal(empty.transport, 3, 'the free hand-cart baseline keeps the line moving');
  assert.equal(empty.process, 1);
});

test('storeCap: the warehouse grows only with sound chain machines', () => {
  assert.equal(MP.storeCap([]), MP.STORE_BASE_CAP);
  assert.equal(MP.storeCap([machine('c1', 'cart', { level: 2 }), machine('e1', 'elevator')]), MP.STORE_BASE_CAP + 3 * MP.STORE_CAP_PER_LEVEL);
  assert.equal(MP.storeCap([machine('c1', 'cart', { condition: MP.WEAR_BREAK }), machine('d1', 'drill')]), MP.STORE_BASE_CAP, 'broken chain staff and extractors do not expand storage');
});

test('settleChain: one call walks the whole line as far as time and stock allow', () => {
  const fleet = [machine('c1', 'cart'), machine('e1', 'elevator'), machine('p1', 'processor')];
  const prod = MP.normalizeProd({ pit: { copper: 10 }, ...due(2, 2, 2) }, AT);
  const res = MP.settleChain(prod, fleet, [], AT, { oreOrder: ['copper'], wearOf: () => 3 });
  // غياب 12/22/32 دقيقة: جمع دورتان (5×2=10) → نقل دورتان (4×2=8) → معالجة دورتان (2×2=4 خام → سبائكان)
  assert.deepEqual(res.cycles, { collect: 2, transport: 2, process: 2 });
  assert.equal(res.moved.collect, 10, 'collect took everything in the pit');
  assert.equal(res.moved.transport, 8, 'transport moved two cycles worth');
  assert.equal(res.refined, 4, 'four ingots from eight raw');
  assert.deepEqual(res.prod.staging, { copper: 2 }, 'the rest waits on the platform');
  assert.deepEqual(res.prod.store, {}, 'the warehouse was smelted dry');
  assert.deepEqual(res.prod.ingots, { copper: 4 });
  assert.equal(res.changed, true);
});

test('settleChain: the backlog cap bounds a long absence and cycles are consumed even when dry', () => {
  const prod = MP.normalizeProd({ pit: { copper: 500 }, ...due(20, 20, 20) }, AT);
  const res = MP.settleChain(prod, [], [], AT, { oreOrder: ['copper'], wearOf: () => 3 });
  assert.deepEqual(res.cycles, { collect: MP.MAX_CHAIN_CYCLES, transport: MP.MAX_CHAIN_CYCLES, process: MP.MAX_CHAIN_CYCLES }, 'the absence is capped per link');
  assert.equal(res.moved.collect, 4 * MP.MAX_CHAIN_CYCLES, 'collect never outruns baseline rate × cap');
  // جفاف: لا حمولة ولا تغيّر مخزني، لكن الدورات استُهلكت
  const dry = MP.settleChain(MP.normalizeProd({ ...due(3, 3, 3) }, AT), [], [], AT, { oreOrder: ['copper'], wearOf: () => 3 });
  assert.deepEqual(dry.cycles, { collect: 3, transport: 3, process: 3 }, 'completed cycles are consumed');
  assert.equal(dry.moved.collect, 0);
  assert.equal(dry.changed, true, 'consuming timers is a state change');
  // لا شيء مستحق: انتظار واضح
  const fresh = MP.settleChain(MP.normalizeProd({ pit: { copper: 5 } }, AT), [], [], AT, { oreOrder: ['copper'] });
  assert.equal(fresh.changed, false);
  assert.ok(fresh.dueSeconds > 0 && fresh.dueSeconds <= MP.COLLECT_INTERVAL_MS / 1000);
});

test('settleChain: the warehouse cap bounds transport and the smelting ratio bounds refining', () => {
  const fleet = [machine('c1', 'cart', { level: 10 }), machine('e1', 'elevator', { level: 10 })];
  const cap = MP.storeCap(fleet);
  const prod = MP.normalizeProd({ staging: { copper: 1000 }, store: { copper: cap }, ...due(0, 1, 0) }, AT);
  const res = MP.settleChain(prod, fleet, [], AT, { oreOrder: ['copper'], wearOf: () => 3 });
  assert.equal(res.moved.transport, 0, 'a full warehouse takes nothing');
  assert.equal(res.fleet.find((m) => m.id === 'e1').condition, 100, 'a link that moved nothing never wears');
  // المعالجة: 2 خام لكل سبائك — دورتان على 5 خامات = سبائكان والفردي يبقى
  const proc = MP.normalizeProd({ store: { copper: 5 }, ...due(0, 0, 2) }, AT);
  const refined = MP.settleChain(proc, [], [], AT, { oreOrder: ['copper'], wearOf: () => 3 });
  assert.equal(refined.refined, 2, 'five raw smelt to two ingots over two cycles');
  assert.deepEqual(refined.prod.store, { copper: 1 }, 'the odd raw stays');
  assert.deepEqual(refined.prod.ingots, { copper: 2 });
});

test('settleChain: chain machines wear only when their link moved, mechanics shave wear and can restore', () => {
  const wearOf = (type) => (type === 'cart' ? 3 : 5);
  const fleet = [machine('c1', 'cart'), machine('v1', 'conveyor'), machine('e1', 'elevator')];
  // جمع مستحق وحده (2 دورة): العربة والسير يتآكلان؛ المصعد (وصلته لم تستحق) لا
  const prod = MP.normalizeProd({ pit: { copper: 40 }, ...due(2, 0, 0) }, AT);
  const res = MP.settleChain(prod, fleet, [], AT, { oreOrder: ['copper'], wearOf });
  assert.equal(res.moved.collect, 12, 'two cycles at rate 6');
  assert.equal(res.fleet.find((m) => m.id === 'c1').condition, 100 - 2 * 3, 'two collecting cycles wore the cart');
  assert.equal(res.fleet.find((m) => m.id === 'v1').condition, 100 - 2 * 5, 'the conveyor wears at its own rate');
  assert.equal(res.fleet.find((m) => m.id === 'e1').condition, 100, 'an idle link never wears its machines');
  // ميكانيكي مستوى 4 على العربة: تآكل 3 → 1، وإصلاح min(2,4)=2 → صافي -1... repairing keeps it near pristine
  const repaired = MP.settleChain(
    MP.normalizeProd({ pit: { copper: 40 }, ...due(2, 0, 0) }, AT),
    [machine('c1', 'cart')], [worker('me1', 'mechanic', { machine: 'c1', level: 4 })], AT,
    { oreOrder: ['copper'], wearOf, mechSumOf: (id) => (id === 'c1' ? 4 : 0) },
  );
  // wear = max(1, 3 - floor(4/2)) = 1، repair = min(1+1, 4) = 2 → صافي +1/دورة مقيّد بـ 100
  assert.equal(repaired.fleet[0].condition, 100, 'a strong mechanic keeps the cart pristine');
  // ميكانيكي مستوى 1: تآكل 3 (نصف المستوى لا يخفض)، إصلاح 1 → صافي -2/دورة
  const thin = MP.settleChain(
    MP.normalizeProd({ pit: { copper: 40 }, ...due(2, 0, 0) }, AT),
    [machine('c1', 'cart')], [worker('me1', 'mechanic', { machine: 'c1', level: 1 })], AT,
    { oreOrder: ['copper'], wearOf, mechSumOf: (id) => (id === 'c1' ? 1 : 0) },
  );
  assert.equal(thin.fleet[0].condition, 96, 'a lone mechanic only slows the fall');
});

test('settleChain: chain staff earn xp from the cycles their link ran, and level up on the crew curve', () => {
  const fleet = [machine('e1', 'elevator'), machine('p1', 'processor')];
  const crew = [worker('tr1', 'transporter'), worker('pr1', 'processor'), worker('me1', 'mechanic', { machine: 'p1' })];
  const prod = MP.normalizeProd({ pit: { copper: 60 }, ...due(6, 6, 6) }, AT);
  const res = MP.settleChain(prod, fleet, crew, AT, {
    oreOrder: ['copper'], wearOf: () => 3, skillOf: () => 1,
    mechSumOf: (id) => (id === 'p1' ? 1 : 0),
  });
  const byId = Object.fromEntries(res.workers.map((w) => [w.id, w]));
  assert.ok(res.cycles.transport >= 1 && res.cycles.process >= 1, 'both links ran with cargo');
  assert.equal(byId.tr1.xp, 2 * res.cycles.transport, 'the transporter earns per hauled cycle');
  assert.equal(byId.pr1.xp, 2 * res.cycles.process, 'the processor earns per refined cycle');
  assert.equal(byId.me1.xp, 2 * res.cycles.process, 'the mechanic earns through the machine of that link');
  assert.equal(byId.tr1.level, 1);
  // منحنى الخبرة: 25×المستوى — خبرة متراكمة ترقّي فعلاً
  const leveled = MP.settleChain(
    MP.normalizeProd({ pit: { copper: 900 }, ...due(6, 6, 6) }, AT),
    fleet, [worker('tr2', 'transporter', { xp: 24 })], AT,
    { oreOrder: ['copper'], wearOf: () => 3, skillOf: () => 1 },
  );
  const grown = leveled.workers.find((w) => w.id === 'tr2');
  assert.ok(grown.level >= 2, 'enough chain xp crosses the first threshold');
});

test('settleChain is pure and deterministic: inputs never mutate, ore order decides the split', () => {
  const fleet = [machine('c1', 'cart')];
  const prod = MP.normalizeProd({ pit: { copper: 6, iron: 4 }, ...due(1, 0, 0) }, AT);
  const snapshot = JSON.stringify({ prod, fleet });
  const res = MP.settleChain(prod, fleet, [], AT, { oreOrder: ['iron', 'copper'], wearOf: () => 3 });
  assert.equal(JSON.stringify({ prod, fleet }), snapshot, 'the inputs came back untouched');
  // دورة جمع واحدة بمعدل 5: الحديد الأول في الترتيب يُسرَّب أولاً (4) ثم نحاس (1)
  assert.deepEqual(res.byOre.collected, { iron: 4, copper: 1 });
  assert.deepEqual(res.prod.pit, { copper: 5 }, 'the rest stays in the pit');
  const again = MP.settleChain(prod, fleet, [], AT, { oreOrder: ['iron', 'copper'], wearOf: () => 3 });
  assert.deepEqual(again.byOre.collected, res.byOre.collected, 'the same input settles the same way');
});

test('chainView: totals, caps, link pulses and sale/shipping flags for the panel', () => {
  const fleet = [machine('c1', 'cart', { level: 2 })];
  const prod = MP.normalizeProd({ pit: { copper: 3 }, store: { iron: 10 }, ingots: { copper: 2 } }, AT);
  const view = MP.chainView(prod, fleet, [], AT, { prices: { copper: 2, iron: 4 }, staff: { transport: 1 } });
  assert.deepEqual(view.totals, { pit: 3, staging: 0, store: 10, ingots: 2 });
  assert.equal(view.cap.store, MP.STORE_BASE_CAP + 2 * MP.STORE_CAP_PER_LEVEL);
  assert.equal(view.links.length, 3);
  assert.equal(view.rates.collect, 6, 'cart level 2 over the baseline');
  assert.equal(view.rates.transport, 4, 'baseline + transporter staff');
  assert.equal(view.ingotPrices.copper, 2 * MP.INGOT_MULTIPLIER, 'the ingot trades at three times the raw price');
  assert.equal(view.ingotValueTotal, 12);
  assert.equal(view.sellable, true);
  assert.equal(view.shippable, true);
  const empty = MP.chainView(null, [], [], AT, { prices: {} });
  assert.equal(empty.sellable, false);
  assert.equal(empty.shippable, false);
  assert.equal(empty.ingotValueTotal, 0);
});

test('ingotValue and chainXpFor are plain arithmetic guards', () => {
  assert.equal(MP.ingotValue(2), 6);
  assert.equal(MP.ingotValue(-5), 0, 'a nonsense price never pays negative');
  assert.equal(MP.chainXpFor(1, 3), 6);
  assert.equal(MP.chainXpFor(1.05, 2), 4, 'skill scales the gain');
  assert.equal(MP.chainXpFor(0, -3), 0, 'no xp from nothing');
});