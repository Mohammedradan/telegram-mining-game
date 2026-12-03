// إنتاج عمال المنجم (mine-workers-api.js): خادم حقيقي زائفاً (store/app وهميان وساعة قابلة للتحريك) —
// نفس عتاد test/mine-machinery-api.test.js. الحراسة: الوقت والخام والسقف واليومية قرارات الخادم وحده،
// والإسناد المقفل لا ينتج، والتكرار لا يزد، والاستهلاك يُحفظ حتى عند بلوغ السقف.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../public/platform-rules');
const MW = require('../public/mine-workers');
const { mountMineWorkers, WORKER_INTERVAL_MS, WORKER_DAILY_CAP, MAX_CLAIM_INTERVALS } = require('../mine-workers-api');

const AT = 1_800_000_000_000;
const DAY = new Date(AT).toISOString().slice(0, 10);

function harness({ gold = 0, workers = [] } = {}) {
  let clock = AT;
  const routes = new Map();
  const ledger = [];
  const user = {
    id: 'crew-player', name: 'Miner',
    state: { gold, ores: {}, equipment: {}, mines: { wins: [0, 0, 0, 0, 0, 0] } },
    sync: { workers: MW.normalizeRoster(workers, AT, Rules.MINES.length), workersDay: '', workersProduced: 0 },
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
  mountMineWorkers({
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

const miner = (id, over = {}) => MW.createWorker({ id, role: 'miner', seed: id.length, at: AT, ...over });

test('status shows an empty crew, real prices and the zone unlock map', async () => {
  const h = harness({ gold: 300 });
  const status = await h.call('GET', '/api/mine-workers/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.roster.count, 0);
  assert.equal(status.body.roster.max, MW.MAX_WORKERS);
  assert.equal(status.body.roster.workers.length, 0);
  const minerHire = status.body.roster.hire.find((entry) => entry.id === 'miner');
  assert.equal(minerHire.cost, MW.hireCost('miner', 0));
  assert.equal(minerHire.affordable, true, '300 gold covers the first miner');
  assert.equal(status.body.roster.hire.find((entry) => entry.id === 'processor').affordable, false);
  assert.equal(status.body.zones.length, Rules.MINES.length);
  assert.equal(status.body.zones[0].unlocked, true);
  assert.equal(status.body.zones[5].unlocked, false, 'the legendary depths stay locked');
});

test('claiming without an assigned crew is refused cleanly', async () => {
  const h = harness();
  const claim = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(claim.status, 409);
  assert.match(claim.body.error, /مكلّفون/);
});

test('production is server-timed, ledgered once per worker and lands in the pit', async () => {
  const w = miner('w-one'); w.zone = 0; w.lastWorkAt = AT;
  const h = harness({ workers: [w] });
  const early = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(early.status, 409, 'a fresh worker has no completed cycle yet');
  assert.ok(early.body.waitSeconds > 0 && early.body.waitSeconds <= WORKER_INTERVAL_MS / 1000);
  h.advance(WORKER_INTERVAL_MS * 3);
  const claim = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.produced, 6, 'a level-1 miner yields 2 per completed 5-minute cycle');
  assert.equal(claim.body.entries[0].ore, Rules.MINES[0].tier.common);
  // المرحلة 5: خام الاستخراج يصبّ في حفرة خط الإنتاج — لا في المحفظة
  const ore = Rules.MINES[0].tier.common;
  assert.equal(h.user.sync.prod.pit[ore], 6);
  assert.equal(Object.keys(h.user.state.ores).length, 0, 'the wallet stays untouched by extraction');
  assert.equal(h.ledger.length, 1);
  assert.equal(h.ledger[0].session, 'mine-workers:w-one');
  assert.equal(h.ledger[0].seq, 1);
  assert.equal(h.ledger[0].kind, 'mine_workers_production');
  assert.equal(h.ledger[0].detail.to, 'pit');
  assert.equal(h.ledger[0].goldDelta, 0, 'workers produce ore, never gold directly');
  assert.equal(h.user.sync.workers[0].claimSeq, 1);
  assert.equal(h.user.sync.workers[0].lastWorkAt, AT + WORKER_INTERVAL_MS * 3, 'the completed cycles were consumed');
  const again = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(again.status, 409, 'nothing is stored for later');
});

test('the daily cap limits everyone, consumes the cycles and says so', async () => {
  const w = miner('w-cap'); w.zone = 0;
  const h = harness({ workers: [w] });
  h.user.sync.workersDay = DAY;
  h.user.sync.workersProduced = WORKER_DAILY_CAP - 1;
  h.advance(WORKER_INTERVAL_MS);
  const claim = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.produced, 1, 'only the remaining room is paid');
  assert.equal(claim.body.daily.produced, WORKER_DAILY_CAP);
  assert.equal(h.user.sync.workers[0].lastWorkAt, AT + WORKER_INTERVAL_MS, 'even the unused cycles are consumed');
  h.advance(WORKER_INTERVAL_MS * 2);
  const blocked = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /سقف/);
  assert.equal(blocked.body.daily.produced, WORKER_DAILY_CAP);
  assert.equal(h.user.sync.workers[0].lastWorkAt, AT + WORKER_INTERVAL_MS * 3, 'the blocked claim persisted its consumption');
});

test('an assignment to a locked mine produces nothing and is reported as locked', async () => {
  const w = miner('w-locked'); w.zone = 5;
  const h = harness({ workers: [w] });
  h.advance(WORKER_INTERVAL_MS * 2);
  const claim = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(claim.status, 409);
  assert.match(claim.body.error, /مقفلة/);
  assert.equal(Object.keys(h.user.state.ores).length, 0, 'a locked assignment pays nothing');
  const status = await h.call('GET', '/api/mine-workers/status');
  assert.equal(status.body.roster.workers[0].status, 'locked');
});

test('work levels workers up: skill-weighted xp, thresholds and the level-10 cap', async () => {
  const w = miner('w-grow'); w.zone = 0;
  const h = harness({ workers: [w] });
  h.advance(WORKER_INTERVAL_MS * MAX_CLAIM_INTERVALS);
  const first = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(first.body.produced, MAX_CLAIM_INTERVALS * 2, 'one claim never exceeds the absence cap');
  h.advance(WORKER_INTERVAL_MS * MAX_CLAIM_INTERVALS);
  const second = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(second.body.produced, MAX_CLAIM_INTERVALS * 2);
  const grown = h.user.sync.workers[0];
  const totalOre = second.body.produced + first.body.produced;
  assert.ok(grown.produced === totalOre, `produced counts (${grown.produced})`);
  assert.equal(grown.level, 2, '32 ore at skill 1.0 cross the 25-xp first threshold');
  assert.equal(grown.xp, totalOre - MW.xpForNext(1));
  assert.equal(second.body.entries[0].leveled, true);
});

test('miners claim together while chain staff produce nothing individually', async () => {
  const a = miner('w-a'); a.zone = 0;
  const b = miner('w-c'); b.zone = 0;
  const carrier = MW.createWorker({ id: 'w-b', role: 'transporter', seed: 2, at: AT }); carrier.zone = 0;
  const h = harness({ workers: [a, carrier] });
  h.advance(WORKER_INTERVAL_MS * 2);
  const claim = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.produced, 2 * MW.yieldOf(a), 'only the miner pays an individual claim');
  assert.equal(h.ledger.length, 1);
  assert.deepEqual(h.ledger.map((entry) => entry.session), ['mine-workers:w-a']);
  assert.equal(h.user.sync.prod.pit[Rules.MINES[0].tier.common], 2 * MW.yieldOf(a));
  // ناقل ثانٍ لا يغيّر المطالبة الفردية — أثره على خط النقل (mine-production-api)
  h.user.sync.workers = MW.normalizeRoster([...h.user.sync.workers, b], AT, Rules.MINES.length);
  h.advance(WORKER_INTERVAL_MS);
  const pair = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(pair.status, 200);
  // a: دورة واحدة منذ مطالبتها الأولى؛ b: انضممت منذ التوظيف (3 دورات حتى الساعة الحالية)
  assert.equal(pair.body.produced, 1 * MW.yieldOf(a) + 3 * MW.yieldOf(b), 'the returning miner pays one cycle and the newcomer three');
  assert.deepEqual(h.ledger.map((entry) => entry.session), ['mine-workers:w-a', 'mine-workers:w-a', 'mine-workers:w-c']);
  assert.deepEqual(h.ledger.map((entry) => entry.seq), [1, 2, 1], 'each worker session is independent and monotonic');
});

test('corrupt roster rows are normalized away instead of crashing the claim', async () => {
  const good = miner('w-good'); good.zone = 0;
  const h = harness({ workers: [good] });
  h.user.sync.workers.push({ id: 'w-junk', role: 'wizard' }, null, 'x', { ...good, id: 'w-good' });
  h.advance(WORKER_INTERVAL_MS);
  const claim = await h.call('POST', '/api/mine-workers/claim');
  assert.equal(claim.status, 200);
  assert.equal(h.user.sync.workers.length, 1, 'the stored roster was rebuilt clean');
  assert.equal(h.user.sync.workers[0].id, 'w-good');
});

test('the status roster tracks assignments, prices and the next claim window', async () => {
  const w = miner('w-view'); w.zone = 0; w.lastWorkAt = AT - 60_000;
  const h = harness({ gold: 1000, workers: [w] });
  const status = await h.call('GET', '/api/mine-workers/status');
  const view = status.body.roster;
  assert.equal(view.count, 1);
  assert.equal(view.workers[0].status, 'working');
  assert.equal(view.workers[0].name, w.name, 'the identity persisted with the record');
  assert.equal(view.workers[0].roleName, 'معدّن');
  assert.ok(view.workers[0].nextOreInSeconds > 0 && view.workers[0].nextOreInSeconds <= 300);
  assert.equal(view.nextClaimInSeconds, view.workers[0].nextOreInSeconds, 'the client schedules from the earliest worker');
  assert.equal(view.hire.find((entry) => entry.id === 'miner').cost, MW.hireCost('miner', 1), 'prices escalate with the roster');
  h.advance(WORKER_INTERVAL_MS);
  const later = await h.call('GET', '/api/mine-workers/status');
  assert.equal(later.body.roster.workers[0].nextOreInSeconds, 0, 'after a full cycle the worker is ready to claim');
});
