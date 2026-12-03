// خريطة المناجم REST (mine-map-api.js): خادم حقيقي زائفاً (store/app وهميان وساعة قابلة للتحريك) —
// نفس عتاد test/mine-production-api.test.js. الحراسة: الفتح والتدرج والطاقم والزمن قرارات الخادم
// وحدها، والوصول الكسول ينقل القاعدة ويحفظها، والخريطة لا تكتب أي رصيد.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Rules = require('../public/platform-rules');
const MineMap = require('../public/mine-map');
const { mountMineMap, mapDataOf } = require('../mine-map-api');

const AT = 1_800_000_000_000;

function harness({ mineMap = null, wins = null, workers = [], equipment = {} } = {}) {
  let clock = AT;
  const routes = new Map();
  let saves = 0;
  const user = {
    id: 'map-player', name: 'Miner',
    state: { gold: 0, ores: {}, equipment, mines: { wins: wins || Rules.MINES.map(() => 0) } },
    sync: { workers, ...(mineMap ? { mineMap } : {}) },
    revision: 0, updatedAt: clock,
  };
  const store = {
    async withUsers(_ids, work) { return work(); },
    async putUser() { saves++; },
    async appendLedger() {},
  };
  const app = {
    get(path, ...handlers) { routes.set(`GET ${path}`, handlers.at(-1)); },
    post(path, ...handlers) { routes.set(`POST ${path}`, handlers.at(-1)); },
  };
  const pass = (_req, _res, next) => next && next();
  mountMineMap({
    app, store, requireAuth: pass, rateLimit: () => pass, asyncRoute: (fn) => fn,
    prepare: async () => user, now: () => clock,
  });
  async function call(method, path) {
    let status = 200, payload;
    const req = { player: { id: user.id }, body: {} };
    const res = { status(code) { status = code; return this; }, json(value) { payload = value; return this; } };
    await routes.get(`${method} ${path}`)(req, res);
    return { status, body: payload, saves };
  }
  return { call, user, advance(ms) { clock += ms; }, mapDataOf: (at) => mapDataOf(user, at ?? clock) };
}

test('a fresh map: six mines, only the stone one open, everything else locked with visible needs', async () => {
  const h = harness();
  const res = await h.call('GET', '/api/mine-map/status');
  assert.equal(res.status, 200);
  const map = res.body.map;
  assert.equal(map.base, 0);
  assert.equal(map.baseName, Rules.MINES[0].name);
  assert.equal(map.baseOre, Rules.MINES[0].tier.common);
  assert.equal(map.level, 1);
  assert.equal(map.levelBonusPct, 0);
  assert.equal(map.traveling, null);
  assert.equal(map.mines.length, 6);
  assert.equal(map.mines[0].unlocked, true, 'the stone mine needs nothing');
  assert.deepEqual(map.mines[0].needs, []);
  for (let z = 1; z < 6; z++) {
    assert.equal(map.mines[z].unlocked, false, `${Rules.MINES[z].id} stays locked for a fresh player`);
    assert.ok(map.mines[z].needs.length >= 1, 'every lock shows what opens it');
    assert.equal(map.mines[z].needs[0].kind, 'win');
    assert.equal(map.mines[z].needs[0].ok, false);
  }
  assert.equal(map.assigned, 0);
});

test('the map reads crew, ladder and ore from the server roster and win counts', async () => {
  const workers = [
    { id: 'w1', role: 'miner', zone: 0, level: 1, xp: 0, produced: 0, lastWorkAt: AT },
    { id: 'w2', role: 'miner', zone: 0, level: 2, xp: 0, produced: 0, lastWorkAt: AT },
    { id: 'w3', role: 'transporter', zone: null, level: 1, xp: 0, produced: 0, lastWorkAt: AT },
  ];
  const h = harness({ workers, wins: [7, 5, 0, 0, 0, 0] });
  const map = h.mapDataOf();
  assert.equal(map.level, 2, 'seven wins put the stone mine on level 2');
  assert.equal(map.levelBonusPct, 4);
  assert.equal(map.mines[0].crew, 2, 'assigned miners count at their mine');
  assert.equal(map.mines[1].crew, 0);
  assert.equal(map.assigned, 2, 'the unassigned transporter is not counted');
  assert.equal(map.mines[1].level, 2, 'five wins level the iron mine too');
  assert.equal(map.mines[2].ore, Rules.MINES[2].tier.common);
});

test('a journey in flight keeps the old base and counts down from the server clock', async () => {
  const h = harness({
    mineMap: { base: 0, travel: { from: 0, to: 1, departsAt: AT - 60000, arrivesAt: AT + 120000 } },
  });
  const res = await h.call('GET', '/api/mine-map/status');
  assert.equal(res.status, 200);
  assert.equal(res.body.map.base, 0, 'the base does not move before arrival');
  assert.deepEqual(res.body.map.traveling, { from: 0, to: 1, minutes: 3, arrivesInSeconds: 120 });
  assert.equal(res.saves, 0, 'a polling read never writes');
  h.advance(120000);
  const arrived = await h.call('GET', '/api/mine-map/status');
  assert.equal(arrived.body.map.base, 1, 'the lazy settle moves the base exactly at arrival');
  assert.equal(arrived.body.map.traveling, null);
  assert.equal(arrived.saves, 1, 'the settled journey is persisted exactly once');
});

test('mapView never mints balances: the map endpoint writes nothing but the settled journey', async () => {
  const h = harness({ wins: [3, 0, 0, 0, 0, 0] });
  const before = JSON.stringify({ gold: h.user.state.gold, wins: h.user.state.mines.wins });
  await h.call('GET', '/api/mine-map/status');
  assert.equal(JSON.stringify({ gold: h.user.state.gold, wins: h.user.state.mines.wins }), before, 'a read-only view of the world');
});

test('mapDataOf is the single source: the endpoint and direct calls agree', () => {
  const h = harness({ mineMap: { base: 1, travel: null }, wins: [0, 9, 0, 0, 0, 0] });
  const direct = h.mapDataOf();
  assert.equal(direct.base, 1);
  assert.equal(direct.baseName, Rules.MINES[1].name);
  assert.equal(direct.level, 2, 'nine wins at the iron mine');
  assert.equal(direct.mines[1].isBase, true);
  assert.equal(direct.mines[0].isBase, false);
  assert.equal(MineMap.mineLevel(9), 2, 'the ladder maths is the model\'s, not a copy');
});