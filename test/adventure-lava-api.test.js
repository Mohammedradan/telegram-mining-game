'use strict';
// Lava API integration: the unlock is derived only from the stored Crystal mission.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const CrystalRules = require('../public/adventure/crystal-mine-rules');
const LavaRules = require('../public/adventure/lava-mine-rules');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-lava-'));
const file = path.join(dir, 'game.db');
const port = 3367;
const tag = `${process.pid}_${Date.now()}`;
const guest = (name) => `lav_${tag}_${name}`;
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
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/lava/${route}`, {
    method: 'POST', headers: headers(name), body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
async function seedCompletedCrystal(name) {
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId(name));
    assert.ok(row, 'authenticated read created the account');
    const sync = JSON.parse(row.sync_json || '{}');
    const crystal = CrystalRules.freshState();
    crystal.mission.completed = true;
    crystal.status = 'won';
    sync.adventureCrystal = { snapshot: CrystalRules.snapshotOf(crystal) };
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId(name));
  } finally { db.close(); }
}

before(launch);
after(async () => {
  if (child && child.exitCode === null) {
    const done = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await done;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Lava route requires authentication', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/lava/start`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(response.status, 401);
});

test('Lava stays locked without server-stored Crystal-1 completion, even if its own save is forged', async () => {
  const state = await post('locked', 'state');
  assert.equal(state.status, 200);
  assert.equal(state.body.unlocked, false);
  assert.match(state.body.unlockReason, /متاهة البلور/);
  assert.equal(state.body.snapshot, null);

  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId('locked'));
    const sync = JSON.parse(row.sync_json || '{}');
    sync.adventureLava = { snapshot: LavaRules.snapshotOf(LavaRules.freshState()), sessionId: 'forged-lava' };
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId('locked'));
  } finally { db.close(); }
  assert.equal((await post('locked', 'start')).status, 403);
  assert.equal((await post('locked', 'state')).body.snapshot, null);
});

test('completed stored Crystal-1 opens a separate Lava save and its state resumes', async () => {
  const initial = await post('open', 'state');
  assert.equal(initial.body.unlocked, false);
  await seedCompletedCrystal('open');
  const unlocked = await post('open', 'state');
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.unlocked, true);
  const start = await post('open', 'start');
  assert.equal(start.status, 200);
  assert.equal(start.body.snapshot.mapId, 'lava-mine');
  assert.equal(start.body.snapshot.mission.id, 'lava-1');
  const resumed = await post('open', 'start');
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.resumed, true);
  assert.equal(resumed.body.session.id, start.body.session.id);
});

// ------------------------------------------------ Phase 7: the arm grew, saves did not break
// The lava world went 3900 -> 9800px. Before `MapModule.upgrade` existed, `safeSnapshot`
// dropped any snapshot whose mapVersion differed — that would have wiped real progress on
// deploy. These cases pin the contract at the HTTP edge, not only inside the map.
async function plantLavaSave(name, snapshot) {
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId(name));
    const sync = JSON.parse(row.sync_json || '{}');
    sync.adventureLava = {
      sessionId: 'arm-session', startedAt: Date.now(), seq: 0,
      lastDigest: null, lastReceipt: null, snapshot,
      oreDay: new Date().toISOString().slice(0, 10), oreCollected: 0,
    };
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId(name));
  } finally { db.close(); }
}

test('a lava save written against the old 3900px world is carried forward, not discarded', async () => {
  await post('armkeep', 'state');   // first authenticated call creates the user row
  await seedCompletedCrystal('armkeep');
  const first = await post('armkeep', 'start');
  assert.equal(first.status, 200);
  await plantLavaSave('armkeep', {
    ...first.body.snapshot,
    mapVersion: 1,
    player: { x: 3400, y: 360, facing: 1, grounded: true },
    bag: { lava: 3 },
  });
  const resumed = await post('armkeep', 'state');
  assert.equal(resumed.status, 200);
  assert.ok(resumed.body.snapshot, 'the save is still there');
  assert.equal(resumed.body.snapshot.mapId, 'lava-mine');
  assert.equal(resumed.body.snapshot.mapVersion, require('../public/adventure/lava-mine-map').VERSION);
  assert.equal(resumed.body.snapshot.bag.lava, 3, 'the ore in the bag survived the upgrade');
  assert.ok(Math.abs(resumed.body.snapshot.player.x - 3400) < 2, 'and the miner was not moved');
});

test('a lava save that cannot be placed on the new map is refused rather than guessed at', async () => {
  await post('armbroken', 'state');
  await seedCompletedCrystal('armbroken');
  const first = await post('armbroken', 'start');
  await plantLavaSave('armbroken', { ...first.body.snapshot, mapVersion: 1, player: { x: 999999, y: 300 } });
  const state = await post('armbroken', 'state');
  assert.equal(state.status, 200);
  assert.equal(state.body.snapshot, null, 'an unplaceable save yields no snapshot');
  const started = await post('armbroken', 'start');
  assert.equal(started.status, 200);
  assert.equal(started.body.resumed, false, 'the world starts fresh instead of teleporting the miner');
});
