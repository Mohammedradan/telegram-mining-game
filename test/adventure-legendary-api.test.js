'use strict';
// Legendary API integration: the unlock is derived only from the stored Lava mission.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const LavaRules = require('../public/adventure/lava-mine-rules');
const LegendaryRules = require('../public/adventure/legendary-mine-rules');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-legendary-'));
const file = path.join(dir, 'game.db');
const port = 3368;
const tag = `${process.pid}_${Date.now()}`;
const guest = (name) => `leg_${tag}_${name}`;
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
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/legendary/${route}`, {
    method: 'POST', headers: headers(name), body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
async function seedCompletedLava(name) {
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId(name));
    assert.ok(row, 'authenticated read created the account');
    const sync = JSON.parse(row.sync_json || '{}');
    const lava = LavaRules.freshState();
    lava.mission.completed = true;
    lava.status = 'won';
    sync.adventureLava = { snapshot: LavaRules.snapshotOf(lava) };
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

test('Legendary route requires authentication', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/legendary/start`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(response.status, 401);
});

test('Legendary stays locked without server-stored Lava-1 completion, even if its own save is forged', async () => {
  const state = await post('locked', 'state');
  assert.equal(state.status, 200);
  assert.equal(state.body.unlocked, false);
  assert.match(state.body.unlockReason, /إيقاف ثوران الممر/);
  assert.equal(state.body.snapshot, null);

  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId('locked'));
    const sync = JSON.parse(row.sync_json || '{}');
    sync.adventureLegendary = { snapshot: LegendaryRules.snapshotOf(LegendaryRules.freshState()), sessionId: 'forged-legendary' };
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId('locked'));
  } finally { db.close(); }
  assert.equal((await post('locked', 'start')).status, 403);
  assert.equal((await post('locked', 'state')).body.snapshot, null);
});

test('completed stored Lava-1 opens a separate Legendary save and its state resumes', async () => {
  const initial = await post('open', 'state');
  assert.equal(initial.body.unlocked, false);
  await seedCompletedLava('open');
  const unlocked = await post('open', 'state');
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.unlocked, true);
  const start = await post('open', 'start');
  assert.equal(start.status, 200);
  assert.equal(start.body.snapshot.mapId, 'legendary-mine');
  assert.equal(start.body.snapshot.mission.id, 'legendary-1');
  const resumed = await post('open', 'start');
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.resumed, true);
  assert.equal(resumed.body.session.id, start.body.session.id);
});

// ------------------------------------------------ Phase 7: the arm grew, saves did not break
// The endgame world went 5000 -> 11800px. Before `MapModule.upgrade` existed, `safeSnapshot`
// dropped any snapshot whose mapVersion differed — wiping a finished endgame run on deploy.
// These cases pin the contract at the HTTP edge, not only inside the map.
async function plantLegendarySave(name, snapshot) {
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId(name));
    const sync = JSON.parse(row.sync_json || '{}');
    sync.adventureLegendary = {
      sessionId: 'arm-session', startedAt: Date.now(), seq: 0,
      lastDigest: null, lastReceipt: null, snapshot,
      oreDay: new Date().toISOString().slice(0, 10), oreCollected: 0,
    };
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId(name));
  } finally { db.close(); }
}

test('a legendary save written against the old 5000px world is carried forward, not discarded', async () => {
  await post('armkeep', 'state');   // first authenticated call creates the user row
  await seedCompletedLava('armkeep');
  const first = await post('armkeep', 'start');
  assert.equal(first.status, 200);
  await plantLegendarySave('armkeep', {
    ...first.body.snapshot,
    mapVersion: 1,
    player: { x: 4600, y: 360, facing: 1, grounded: true },
    bag: { crystal: 3 },
  });
  const resumed = await post('armkeep', 'state');
  assert.equal(resumed.status, 200);
  assert.ok(resumed.body.snapshot, 'the save is still there');
  assert.equal(resumed.body.snapshot.mapId, 'legendary-mine');
  assert.equal(resumed.body.snapshot.mapVersion, require('../public/adventure/legendary-mine-map').VERSION);
  assert.equal(resumed.body.snapshot.bag.crystal, 3, 'the ore in the bag survived the upgrade');
  assert.ok(Math.abs(resumed.body.snapshot.player.x - 4600) < 2, 'and the miner was not moved');
});

test('a legendary save that cannot be placed on the new map is refused rather than guessed at', async () => {
  await post('armbroken', 'state');
  await seedCompletedLava('armbroken');
  const first = await post('armbroken', 'start');
  await plantLegendarySave('armbroken', { ...first.body.snapshot, mapVersion: 1, player: { x: 999999, y: 300 } });
  const state = await post('armbroken', 'state');
  assert.equal(state.status, 200);
  assert.equal(state.body.snapshot, null, 'an unplaceable save yields no snapshot');
  const started = await post('armbroken', 'start');
  assert.equal(started.status, 200);
  assert.equal(started.body.resumed, false, 'the world starts fresh instead of teleporting the miner');
});
