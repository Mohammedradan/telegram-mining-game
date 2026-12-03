// إنتاج آلات المنجم (mine-machines-api.js): خادم حقيقي زائفاً (store/app وهميان وساعة قابلة للتحريك) —
// نفس عتاد test/mine-workers-api.test.js. الحراسة: الوقت والتآكل والخام والسقف قرارات الخادم وحده،
// والمعطلة لا تنتج، والعطل يصفّر المؤقّت، والتكرار لا يزد، والاستهلاك يُحفظ حتى عند بلوغ السقف.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MM = require('../public/mine-machines');
const { mountMineMachines, MACHINE_INTERVAL_MS, MACHINE_DAILY_CAP, MAX_CLAIM_INTERVALS, WEAR_BREAK } = require('../mine-machines-api');

const AT = 1_800_000_000_000;
const DAY = new Date(AT).toISOString().slice(0, 10);

function harness({ gold = 0, machines = [], produced = 0 } = {}) {
  let clock = AT;
  const routes = new Map();
  const ledger = [];
  const user = {
    id: 'yard-player', name: 'Miner',
    state: { gold, ores: {}, equipment: {}, mines: { wins: [0, 0, 0, 0, 0, 0] } },
    // machineDay = يوم الساعة: بذور produced يجب ألا تُصفَّر عند أول مطالبة (وإلا فشل اختبار السقف)
    sync: { machineFleet: MM.normalizeFleet(machines, AT), machineDay: new Date(AT).toISOString().slice(0, 10), machineProduced: produced },
    revision: 0, updatedAt: clock,
  };
  const store = {
    async withUsers(_ids, work) { return work(); },
    async putUser() {},
    async appendLedger(_id, entries) { ledger.push(...entries); },
  };
  const app = {
    get(path, ...handlers) { routes.set(`GET ${path}`, handlers.at(-1)); },
    post(path, ...handlers) { routes.set(`POST ${path}`, handlers.at(-1)); },
  };
  const pass = (_req, _res, next) => next && next();
  mountMineMachines({
    app, store, requireAuth: pass, rateLimit: () => pass, asyncRoute: (fn) => fn,
    prepare: async () => user, now: () => clock,
  });
  async function call(method, path, body = {}) {
    let status = 200, payload;
    const req = { player: { id: user.id }, body };
    const res = { status(code) { status = code; return this; }, json(value) { payload = value; return this; } };
    await routes.get(`${method} ${path}`)(req, res);
    return { status, body: payload };
  }
  return { call, user, ledger, advance(ms) { clock += ms; } };
}

const drill = (id, over = {}) => ({ ...MM.createMachine({ id, type: 'drill', serial: 1, at: AT }), ...over });

test('status shows an empty yard with real prices and the daily cap', async () => {
  const h = harness({ gold: 450 });
  const status = await h.call('GET', '/api/mine-machines/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.fleet.count, 0);
  assert.equal(status.body.fleet.max, MM.MAX_MACHINES);
  assert.equal(status.body.fleet.buy.length, MM.MACHINES.length);
  assert.equal(status.body.fleet.buy.find((b) => b.id === 'drill').cost, MM.buyCost('drill', []));
  assert.equal(status.body.fleet.buy.find((b) => b.id === 'drill').affordable, true, '450 gold covers the first drill');
  assert.equal(status.body.fleet.buy.find((b) => b.id === 'processor').affordable, false);
  assert.equal(status.body.daily.cap, MACHINE_DAILY_CAP);
});

test('claiming with an empty yard is refused cleanly', async () => {
  const h = harness();
  const claim = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(claim.status, 409);
  assert.match(claim.body.error, /لا توجد آلات/);
});

test('production is server-timed, wears the machine, and lands in the wallet once per cycle', async () => {
  const h = harness({ machines: [drill('m-one', { lastRunAt: AT })] });
  const early = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(early.status, 409, 'a fresh machine has no completed cycle yet');
  assert.ok(early.body.waitSeconds > 0 && early.body.waitSeconds <= MACHINE_INTERVAL_MS / 1000);
  h.advance(MACHINE_INTERVAL_MS * 3);
  const claim = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.produced, 9, 'three cycles at the drill base yield');
  assert.equal(claim.body.ore, 'copper', 'the yard works the home mine');
  assert.equal(h.user.state.ores.copper, 9);
  assert.equal(h.user.state.gold, 0, 'machines never mint gold');
  assert.equal(claim.body.fleet.machines[0].condition, 88, 'three cycles of wear landed');
  assert.equal(h.ledger.length, 1);
  assert.equal(h.ledger[0].kind, 'mine_machines_production');
  assert.equal(h.ledger[0].detail.amount, 9);
  const again = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(again.status, 409, 'nothing is stored for later claims');
});

test('a worn machine yields less per cycle and breaks inside a long run, resetting its timer', async () => {
  // حالة 25 بتآكل 4: دورتان (25 ثم 21) ثم عطل عند 17 — والمؤقّت يُصفَّر لا أن يُراكم رصيد عطل
  const h = harness({ machines: [drill('m-worn', { condition: 25, lastRunAt: AT })] });
  h.advance(MACHINE_INTERVAL_MS * 5);
  const claim = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.produced, 2, 'the floor yield of two nearly-dead cycles');
  assert.equal(claim.body.entries[0].condition, 17);
  assert.equal(claim.body.entries[0].broken, true);
  assert.equal(claim.body.fleet.machines[0].status, 'broken');
  // بعد العطل: لا إنتاج ولا استحقاق حتى الصيانة (والصيانة عملية خادم في server.js)
  h.advance(MACHINE_INTERVAL_MS * 3);
  const after = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(after.status, 409);
  assert.match(after.body.error, /معطلة/);
  assert.equal(h.user.state.ores.copper, 2, 'the broken machine added nothing more');
});

test('a fully broken yard refuses claims and the daily cap consumes cycles without paying', async () => {
  const dead = [
    { id: 'm-a', type: 'drill', level: 1, condition: WEAR_BREAK, lastRunAt: AT },
    { id: 'm-b', type: 'cart', level: 1, condition: 5, lastRunAt: AT },
  ];
  const h = harness({ machines: dead });
  h.advance(MACHINE_INTERVAL_MS * 4);
  const claim = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(claim.status, 409);
  assert.match(claim.body.error, /معطلة/);
  assert.equal(claim.body.fleet.broken, 2);
  // السقف: 88 مستهلكة اليوم وآلة دريل — دورة واحدة تعطي 3 لكن يبقى مكان اثنان فقط
  const capped = harness({ machines: [drill('m-cap', { lastRunAt: AT })], produced: MACHINE_DAILY_CAP - 2 });
  capped.advance(MACHINE_INTERVAL_MS);
  const partial = await capped.call('POST', '/api/mine-machines/claim');
  assert.equal(partial.status, 200);
  assert.equal(partial.body.produced, 2, 'the cap trims the payout, not the cycle');
  assert.equal(capped.user.sync.machineProduced, MACHINE_DAILY_CAP);
  assert.equal(capped.user.sync.machineFleet[0].condition, 96, 'the consumed cycle still wore the machine');
  const blocked = await capped.call('POST', '/api/mine-machines/claim');
  capped.advance(MACHINE_INTERVAL_MS);
  const blockedLater = await capped.call('POST', '/api/mine-machines/claim');
  assert.equal(blockedLater.status, 409);
  assert.match(blockedLater.body.error, /سقف/);
  assert.equal(capped.user.state.ores.copper, 2, 'no ore beyond the cap, ever');
  void blocked;
});

test('absences are recoverable up to MAX_CLAIM_INTERVALS and no further', async () => {
  const h = harness({ machines: [drill('m-away', { lastRunAt: AT })] });
  h.advance(MACHINE_INTERVAL_MS * (MAX_CLAIM_INTERVALS + 4));
  const claim = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(claim.status, 200);
  // 6 دورات كحد أقصى: 3+3+3+3+3+2 — الدورة السادسة متآكلة (round(3×0.80)=2)، فالاثنان عشر لا الثمانية عشر
  assert.equal(claim.body.produced, 17, 'the backlog is capped — no storage exploit');
  assert.equal(claim.body.fleet.machines[0].condition, 100 - MAX_CLAIM_INTERVALS * 4);
});

test('several machines produce together with per-machine wear and ledger entries', async () => {
  const fleet = [
    drill('m-d', { lastRunAt: AT }),
    { ...MM.createMachine({ id: 'm-c', type: 'conveyor', serial: 2, at: AT }), lastRunAt: AT },
    { ...MM.createMachine({ id: 'm-p', type: 'processor', serial: 3, at: AT }), lastRunAt: AT, condition: 30 },
  ];
  const h = harness({ machines: fleet });
  h.advance(MACHINE_INTERVAL_MS * 2);
  const claim = await h.call('POST', '/api/mine-machines/claim');
  assert.equal(claim.status, 200);
  // دريل 3×2 + سير 2×2 + معالج متآكل (حالة 30: round(6×0.30)=2 ثم 23: round(6×0.23)=1) = 6 + 4 + 3
  assert.equal(claim.body.produced, 6 + 4 + 3);
  assert.equal(h.ledger.length, 3);
  const byId = Object.fromEntries(claim.body.entries.map((e) => [e.id, e]));
  assert.equal(byId['m-d'].amount, 6);
  assert.equal(byId['m-c'].amount, 4);
  assert.equal(byId['m-p'].amount, 3, 'the worn processor yields 2 then the floor of 1');
  assert.equal(byId['m-p'].condition, 16);
  assert.equal(byId['m-p'].broken, true, 'two heavy cycles pushed it past the wear break');
  assert.equal(h.user.state.ores.copper, 13);
});

test('the status view never trusts the client: prices and statuses come from the model only', async () => {
  const h = harness({ gold: 1234, machines: [drill('m-x', { level: 3, condition: 45, lastRunAt: AT })] });
  const status = await h.call('GET', '/api/mine-machines/status');
  const row = status.body.fleet.machines[0];
  assert.equal(row.level, 3);
  assert.equal(row.yield, MM.yieldOf({ type: 'drill', level: 3, condition: 45 }));
  assert.equal(row.upgradeCost, MM.upgradeCost({ type: 'drill', level: 3 }));
  assert.equal(row.serviceCost, MM.serviceCost({ type: 'drill', condition: 45 }));
  assert.equal(status.body.fleet.daily.day, DAY);
  assert.equal(status.body.fleet.daily.produced, 0, 'a fresh day starts at zero');
  // يوم جديد يصفّر العداد الخادمي حتى لو مخزَّن بالأمس
  h.user.sync.machineDay = '2000-01-01';
  h.user.sync.machineProduced = 55;
  h.advance(24 * 60 * 60 * 1000);
  const nextDay = await h.call('GET', '/api/mine-machines/status');
  assert.equal(nextDay.body.fleet.daily.produced, 0);
  assert.equal(nextDay.body.fleet.daily.day, new Date(AT + 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
});