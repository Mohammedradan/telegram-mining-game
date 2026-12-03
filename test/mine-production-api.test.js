// خط الإنتاج REST (mine-production-api.js): خادم حقيقي زائفاً (store/app وهميان وساعة قابلة للتحريك) —
// نفس عتاد test/mine-machines-api.test.js. الحراسة: النبضات والمخزون والتآكل قرارات الخادم وحده،
// والتراكم محدود، والسقف يقيّد النقل، وآلات السلسلة المعطلة خارج الحساب.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MP = require('../public/mine-production');
const MM = require('../public/mine-machines');
const MW = require('../public/mine-workers');
const { mountMineProduction } = require('../mine-production-api');

const AT = 1_800_000_000_000;

function harness({ machines = [], workers = [], prod } = {}) {
  let clock = AT;
  const routes = new Map();
  const ledger = [];
  const user = {
    id: 'chain-player', name: 'Miner',
    state: { gold: 0, ores: {}, equipment: {}, mines: { wins: [0, 0, 0, 0, 0, 0] } },
    sync: {
      machineFleet: MM.normalizeFleet(machines, AT),
      workers: MW.normalizeRoster(workers, AT, 6),
      ...(prod === undefined ? {} : { prod }),
    },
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
  mountMineProduction({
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

const machine = (id, type, over = {}) => ({ ...MM.createMachine({ id, type, serial: 1, at: AT }), ...over });
const worker = (id, role, over = {}) => ({ ...MW.createWorker({ id, role, seed: id.length, at: AT }), ...over });
const due = (collect, transport, process) => ({
  collectAt: AT - collect * MP.COLLECT_INTERVAL_MS,
  transportAt: AT - transport * MP.TRANSPORT_INTERVAL_MS,
  processAt: AT - process * MP.PROCESS_INTERVAL_MS,
});

test('status of a fresh chain: empty stock, baseline rates, base warehouse', async () => {
  const h = harness();
  const status = await h.call('GET', '/api/mine-production/status');
  assert.equal(status.status, 200);
  const chain = status.body.chain;
  assert.deepEqual(chain.totals, { pit: 0, staging: 0, store: 0, ingots: 0 });
  assert.equal(chain.cap.store, MP.STORE_BASE_CAP);
  assert.deepEqual(chain.rates, { collect: 4, transport: 3, process: 1 });
  assert.equal(chain.links.length, 3);
  assert.equal(chain.sellable, false);
  assert.equal(chain.shippable, false);
  assert.equal(chain.ingotValueTotal, 0);
});

test('the first claim initializes the chain clock and says extraction has not started', async () => {
  const h = harness();
  const claim = await h.call('POST', '/api/mine-production/claim');
  assert.equal(claim.status, 409);
  assert.match(claim.body.error, /لم يبدأ/);
  assert.ok(h.user.sync.prod, 'the chain clock was initialized and persisted');
});

test('a seeded pit walks the whole line in one claim and lets the chain settle', async () => {
  const h = harness({
    machines: [machine('c1', 'cart'), machine('e1', 'elevator'), machine('p1', 'processor')],
    prod: { pit: { copper: 10 }, ...due(2, 2, 2) },
  });
  const claim = await h.call('POST', '/api/mine-production/claim');
  assert.equal(claim.status, 200);
  assert.deepEqual(claim.body.cycles, { collect: 2, transport: 2, process: 2 });
  assert.equal(claim.body.moved.collect, 10);
  assert.equal(claim.body.moved.transport, 8);
  assert.equal(claim.body.refined, 4);
  assert.deepEqual(claim.body.byOre.refined, { copper: 4 });
  assert.equal(h.user.sync.prod.ingots.copper, 4);
  assert.equal(h.user.sync.prod.seq, 1, 'the chain ledger sequence advanced');
  assert.equal(h.ledger.length, 1);
  assert.equal(h.ledger[0].session, 'mine-production:chain');
  assert.equal(h.ledger[0].kind, 'mine_production');
  assert.equal(h.ledger[0].goldDelta, 0, 'the chain moves stock, never mints gold');
  const status = await h.call('GET', '/api/mine-production/status');
  assert.equal(status.body.chain.sellable, true);
  assert.equal(status.body.chain.ingotValueTotal, 4 * 2 * MP.INGOT_MULTIPLIER);
});

test('nothing due is refused with a wait, and a fresh chain does not leap', async () => {
  const h = harness({ prod: { pit: { copper: 6 }, ...due(0, 0, 0) } });
  const claim = await h.call('POST', '/api/mine-production/claim');
  assert.equal(claim.status, 409);
  assert.match(claim.body.error, /لم تكتمل/);
  assert.ok(claim.body.waitSeconds > 0 && claim.body.waitSeconds <= MP.COLLECT_INTERVAL_MS / 1000);
  h.advance(MP.COLLECT_INTERVAL_MS - 1000);
  const nearly = await h.call('POST', '/api/mine-production/claim');
  assert.equal(nearly.status, 409, 'a second early is not a cycle');
  h.advance(1000);
  const due0 = await h.call('POST', '/api/mine-production/claim');
  assert.equal(due0.status, 200);
  assert.deepEqual(due0.body.cycles.collect, 1);
  assert.equal(due0.body.moved.collect, 4, 'the baseline hand-cart collects');
});

test('a long absence is capped per link — no storage exploit', async () => {
  const h = harness({
    machines: [machine('c1', 'cart', { level: 5 })],
    prod: { pit: { copper: 100000 }, ...due(40, 40, 40) },
  });
  const claim = await h.call('POST', '/api/mine-production/claim');
  assert.equal(claim.status, 200);
  assert.deepEqual(claim.body.cycles, { collect: MP.MAX_CHAIN_CYCLES, transport: MP.MAX_CHAIN_CYCLES, process: MP.MAX_CHAIN_CYCLES });
  assert.ok(claim.body.moved.collect <= (4 + 5) * MP.MAX_CHAIN_CYCLES, 'the capped backlog bounds the payout');
});

test('a full warehouse stops the transport link but not the collect pulse', async () => {
  const fleet = [machine('c1', 'cart'), machine('e1', 'elevator')];
  const cap = MP.storeCap(fleet);
  const h = harness({ machines: fleet, prod: { pit: { copper: 30 }, staging: { copper: 30 }, store: { copper: cap }, ...due(3, 3, 0) } });
  const claim = await h.call('POST', '/api/mine-production/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.moved.collect, 15, 'collect still runs at rate 5 over the capped backlog');
  assert.equal(claim.body.moved.transport, 0, 'a full warehouse takes nothing');
  assert.equal(h.user.sync.prod.staging.copper, 30 + 15, 'the surplus waits on the platform');
});

test('broken chain machines leave the rates, wear nothing and shrink the warehouse', async () => {
  const fleet = [machine('c1', 'cart'), machine('v1', 'conveyor', { condition: MP.WEAR_BREAK })];
  const h = harness({ machines: fleet, prod: { pit: { copper: 100 }, ...due(2, 0, 0) } });
  const status = await h.call('GET', '/api/mine-production/status');
  assert.equal(status.body.chain.rates.collect, 4 + 1, 'only the sound cart adds');
  assert.equal(status.body.chain.cap.store, MP.STORE_BASE_CAP + 25, 'the broken conveyor does not expand storage');
  const claim = await h.call('POST', '/api/mine-production/claim');
  assert.equal(claim.status, 200);
  assert.equal(claim.body.moved.collect, 10, 'rate 5 over two cycles, capped by the pit');
  const byId = Object.fromEntries(h.user.sync.machineFleet.map((m) => [m.id, m]));
  assert.equal(byId.c1.condition, 94, 'the working cart wore two cycles');
  assert.equal(byId.v1.condition, MP.WEAR_BREAK, 'the broken conveyor wore nothing');
});

test('staff rates and mechanic upkeep come from the server roster, never from the client', async () => {
  const crew = [worker('tr1', 'transporter', { level: 2 }), worker('pr1', 'processor'), worker('me1', 'mechanic', { machine: 'e1' })];
  const h = harness({
    machines: [machine('c1', 'cart'), machine('e1', 'elevator'), machine('p1', 'processor')],
    workers: crew,
    prod: { pit: { copper: 200 }, staging: { copper: 200 }, store: { copper: 200 }, ...due(3, 3, 3) },
  });
  const status = await h.call('GET', '/api/mine-production/status');
  // ناقل مستوى 2: yield = round(1×1.15) = 1 → النقل 3+1+1=5؛ معالج مستوى 1: yield 3 → المعالجة 1+1+3=5
  assert.equal(status.body.chain.rates.transport, 5);
  assert.equal(status.body.chain.rates.process, 5);
  const claim = await h.call('POST', '/api/mine-production/claim');
  assert.equal(claim.status, 200);
  const byId = Object.fromEntries(h.user.sync.machineFleet.map((m) => [m.id, m]));
  // الميكانيكي المرتبط بالمصعد: تآكل 4 → 3 (نصف مستويين)، إصلاح min(4,1)=1 → صافي -2/دورة…
  // لكن الميكانيكي من مستوى 1: repair = min(wear+1, levels) = min(4,1) = 1 → صافي -3/دورة…
  // ثلاث دورات: 100 - 3×3 = 91
  assert.equal(byId.e1.condition, 91, 'a lone mechanic on a level-1 link only slows the fall');
  const roster = Object.fromEntries(h.user.sync.workers.map((w) => [w.id, w]));
  assert.ok(roster.tr1.xp > 0 && roster.pr1.xp > 0, 'chain staff earned xp from the cycles');
});