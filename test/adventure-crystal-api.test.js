// Crystal Mine API integration: gold-owned unlock, isolated save key, replay and validation.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const StoneRules = require('../public/adventure/stone-mine-rules');
const IronRules = require('../public/adventure/iron-mine-rules');
const GoldRules = require('../public/adventure/gold-mine-rules');
const CrystalRules = require('../public/adventure/crystal-mine-rules');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-crystal-'));
const file = path.join(dir, 'game.db');
const port = 3365;
const tag = `${process.pid}_${Date.now()}`;
const guest = (name) => `cry_${tag}_${name}`;
const userId = (name) => `guest_${guest(name)}`;
const headers = (name) => ({ 'X-Guest-Id': guest(name), 'Content-Type': 'application/json' });
let child;

async function launch() {
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', BOT_TOKEN: '', BOT_MODE: 'polling', DATABASE_URL: '', DATABASE_FILE: file },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (b) => { output += b; });
  child.stderr.on('data', (b) => { output += b; });
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return; } catch (_) { /* startup */ }
    if (child.exitCode !== null) throw new Error(output);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(output || 'server did not start');
}
async function post(name, route, body = {}) {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/crystal/${route}`, { method: 'POST', headers: headers(name), body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function postGold(name, route, body = {}) {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/gold/${route}`, { method: 'POST', headers: headers(name), body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
function completedGoldSession() {
  const state = GoldRules.freshState();
  state.mission.counters = { copper: 0, iron: 0, gold: 6, crystal: 0, assigned: 1, machinesOn: 2, delivered: 6 };
  state.mission.completed = true;
  state.status = 'won';
  return { sessionId: 'seeded-gold', startedAt: Date.now(), seq: 0, lastDigest: null, lastReceipt: null, snapshot: GoldRules.snapshotOf(state), oreDay: new Date().toISOString().slice(0, 10), oreCollected: 0 };
}
async function seedGold(name, session) {
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId(name));
    assert.ok(row, 'authenticated read created the account');
    const sync = JSON.parse(row.sync_json || '{}');
    const stone = StoneRules.freshState();
    stone.mission.completed = true;
    stone.status = 'won';
    sync.adventureMine = { snapshot: StoneRules.snapshotOf(stone) };
    const iron = IronRules.freshState();
    iron.mission.completed = true;
    iron.status = 'won';
    sync.adventureIron = { snapshot: IronRules.snapshotOf(iron) };
    sync.adventureGold = session;
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId(name));
  } finally { db.close(); }
}

before(launch);
after(() => { try { child.kill('SIGKILL'); } catch (_) {} });

test('Crystal requires authentication', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/crystal/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(response.status, 401);
});

test('Crystal remains locked without a completed server-stored Gold-1 snapshot', async () => {
  const state = await post('locked', 'state');
  assert.equal(state.status, 200);
  assert.equal(state.body.unlocked, false);
  assert.match(state.body.unlockReason, /حمولة ذهبية/);
  assert.equal(state.body.snapshot, null);
  await seedGold('locked', { snapshot: CrystalRules.snapshotOf(CrystalRules.freshState()), sessionId: 'forged-crystal' });
  const start = await post('locked', 'start');
  assert.equal(start.status, 403);
  const stale = await post('locked', 'checkpoint', { id: 'forged-crystal', seq: 1, ops: [] });
  assert.equal(stale.status, 403);
  assert.equal((await post('locked', 'state')).body.snapshot, null);
});

test('a completed stored Gold-1 opens the Crystal Maze and start resumes the isolated save', async () => {
  assert.equal((await post('scout', 'state')).body.unlocked, false);
  await seedGold('scout', completedGoldSession());
  const access = await post('scout', 'state');
  assert.equal(access.body.unlocked, true);
  const started = await post('scout', 'start');
  assert.equal(started.status, 200);
  assert.equal(started.body.snapshot.mapId, 'crystal-mine');
  assert.equal(started.body.snapshot.mission.id, 'crystal-1');
  assert.equal(started.body.resumed, false);
  const resumed = await post('scout', 'start');
  assert.equal(resumed.body.resumed, true);
  assert.equal(resumed.body.session.id, started.body.session.id);
});

test('Crystal replay persists movement without replacing the Gold completion snapshot', async () => {
  const first = await post('scout', 'start');
  const checkpoint = await post('scout', 'checkpoint', {
    id: first.body.session.id,
    seq: first.body.session.seq + 1,
    ops: [{ t: 'i', mask: 2, ticks: 30 }],
  });
  assert.equal(checkpoint.status, 200);
  assert.ok(checkpoint.body.snapshot.player.x > 120);
  const state = await post('scout', 'state');
  assert.equal(state.body.snapshot.mapId, 'crystal-mine');
  assert.equal(state.body.snapshot.player.x, checkpoint.body.snapshot.player.x);
  const gold = await postGold('scout', 'state');
  assert.equal(gold.body.snapshot.mapId, 'gold-mine');
  assert.equal(gold.body.snapshot.mission.completed, true);
});

test('Crystal sequence gaps and client-invented input flags are rejected', async () => {
  const first = await post('scout', 'start');
  const gap = await post('scout', 'checkpoint', { id: first.body.session.id, seq: 99, ops: [] });
  assert.equal(gap.status, 409);
  const forged = await post('scout', 'checkpoint', {
    id: first.body.session.id,
    seq: first.body.session.seq + 1,
    ops: [{ t: 'i', mask: 0x8000, ticks: 10 }],
  });
  assert.equal(forged.status, 400);
});

// ------------------------------------------------ Phase 7: the arm grew, saves did not break
// The crystal world went 4200 -> 10400px. Before `MapModule.upgrade` existed, `safeSnapshot`
// dropped any snapshot whose mapVersion differed — that would have wiped every player's arm
// progress on deploy. These cases pin the contract at the HTTP edge, not only in the map.
test('a crystal save written against the old 4200px world is carried forward, not discarded', async () => {
  await post('armkeep', 'state');   // first authenticated call creates the user row
  await seedGold('armkeep', completedGoldSession());
  const first = await post('armkeep', 'start');
  assert.equal(first.status, 200);
  const old = {
    ...first.body.snapshot,
    mapVersion: 1,
    player: { x: 3700, y: 320, facing: 1, grounded: true },
    bag: { crystal: 3 },
  };
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId('armkeep'));
    const sync = JSON.parse(row.sync_json || '{}');
    sync.adventureCrystal = {
      sessionId: 'legacy-arm-session', startedAt: Date.now(), seq: 0,
      lastDigest: null, lastReceipt: null, snapshot: old,
      oreDay: new Date().toISOString().slice(0, 10), oreCollected: 0,
    };
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId('armkeep'));
  } finally { db.close(); }
  const resumed = await post('armkeep', 'state');
  assert.equal(resumed.status, 200);
  assert.ok(resumed.body.snapshot, 'the save is still there');
  assert.equal(resumed.body.snapshot.mapId, 'crystal-mine');
  assert.equal(resumed.body.snapshot.mapVersion, require('../public/adventure/crystal-mine-map').VERSION);
  assert.equal(resumed.body.snapshot.bag.crystal, 3, 'the ore in the bag survived the upgrade');
  assert.ok(Math.abs(resumed.body.snapshot.player.x - 3700) < 2, 'and the miner was not moved');
});

test('a crystal save that cannot be placed on the new map is refused rather than guessed at', async () => {
  await post('armbroken', 'state');
  await seedGold('armbroken', completedGoldSession());
  const first = await post('armbroken', 'start');
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId('armbroken'));
    const sync = JSON.parse(row.sync_json || '{}');
    sync.adventureCrystal = {
      sessionId: 'broken-arm-session', startedAt: Date.now(), seq: 0,
      lastDigest: null, lastReceipt: null,
      snapshot: { ...first.body.snapshot, mapVersion: 1, player: { x: 999999, y: 300 } },
      oreDay: new Date().toISOString().slice(0, 10), oreCollected: 0,
    };
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId('armbroken'));
  } finally { db.close(); }
  const state = await post('armbroken', 'state');
  assert.equal(state.status, 200);
  assert.equal(state.body.snapshot, null, 'an unplaceable save yields no snapshot');
  const started = await post('armbroken', 'start');
  assert.equal(started.status, 200);
  assert.equal(started.body.resumed, false, 'the world starts fresh instead of teleporting the miner');
});
