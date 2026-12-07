// The Iron Mine endpoint: authentication, the stone-mission unlock gate (server-owned),
// session semantics and the shared accounting rules over HTTP. The gate reads the user's
// stored stone snapshot — never a client flag — so the test seeds that snapshot directly
// into the database the spawned server uses.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const StoneRules = require('../public/adventure/stone-mine-rules');
const IronRules = require('../public/adventure/iron-mine-rules');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-iron-'));
const file = path.join(dir, 'game.db');
const port = 3362;
const url = process.env.TEST_DATABASE_URL || '';
const tag = `${process.pid}_${Date.now()}`;
const guest = (name) => `irn_${tag}_${name}`;
const userId = (name) => `guest_${guest(name)}`;
const headers = (name) => ({ 'X-Guest-Id': guest(name), 'Content-Type': 'application/json' });
let child;

async function launch() {
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env, PORT: String(port), NODE_ENV: 'development', BOT_TOKEN: '',
      BOT_MODE: 'polling', DATABASE_URL: url, DATABASE_FILE: file,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (b) => { output += b; });
  child.stderr.on('data', (b) => { output += b; });
  for (let i = 0; i < 150; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return; } catch (_) { /* not up yet */ }
    if (child.exitCode !== null) throw new Error(output);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(output || 'server did not start');
}

async function post(name, route, body = {}) {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/iron/${route}`, {
    method: 'POST', headers: headers(name), body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function postStone(name, route, body = {}) {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/mine/${route}`, {
    method: 'POST', headers: headers(name), body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/**
 * Write an adventure session into the user's sync_json (as the server stores it).
 * Two backends exist in CI and both must work: the default temp SQLite file, and
 * TEST_DATABASE_URL (PostgreSQL). Whichever the spawned server is using gets the write.
 */
async function seedSession(name, stateKey, session) {
  const dbUrl = process.env.TEST_DATABASE_URL;
  if (dbUrl) {
    const { Client } = require('pg');
    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    try {
      const { rows } = await client.query('SELECT sync_json FROM users WHERE id = $1', [userId(name)]);
      assert.ok(rows[0], 'the user row exists after the first authenticated call');
      const sync = typeof rows[0].sync_json === 'string' ? JSON.parse(rows[0].sync_json) : (rows[0].sync_json || {});
      sync[stateKey] = session;
      await client.query('UPDATE users SET sync_json = $1 WHERE id = $2', [JSON.stringify(sync), userId(name)]);
    } finally {
      await client.end();
    }
    return;
  }
  const db = require('better-sqlite3')(file, { fileMustExist: true });
  try {
    const row = db.prepare('SELECT sync_json FROM users WHERE id = ?').get(userId(name));
    assert.ok(row, 'the user row exists after the first authenticated call');
    const sync = JSON.parse(row.sync_json || '{}');
    sync[stateKey] = session;
    db.prepare('UPDATE users SET sync_json = ? WHERE id = ?').run(JSON.stringify(sync), userId(name));
  } finally {
    db.close();
  }
}

const seededSession = (sessionId, snapshot) => ({
  sessionId,
  startedAt: Date.now(),
  seq: 0,
  lastDigest: null,
  lastReceipt: null,
  snapshot,
  oreDay: new Date().toISOString().slice(0, 10),
  oreCollected: 0,
});

const completedStoneSession = () => {
  const s = StoneRules.freshState();
  s.mission.counters = { copper: 8, iron: 0, gold: 0, crystal: 0, assigned: 1, machinesOn: 2, delivered: 8 };
  s.mission.completed = true;
  s.status = 'won';
  return seededSession('seeded-stone', StoneRules.snapshotOf(s));
};

before(launch);
after(() => { try { child.kill('SIGKILL'); } catch (_) {} });

test('the iron endpoint requires authentication', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/iron/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(response.status, 401);
});

test('iron state exposes the server-owned lock and start is refused until stone-1 is complete', async () => {
  const lockedState = await post('locked', 'state');
  assert.equal(lockedState.status, 200);
  assert.equal(lockedState.body.unlocked, false);
  assert.match(lockedState.body.unlockReason, /أول حمولة/);
  assert.equal(lockedState.body.snapshot, null);

  // Even a stale or forged live Iron session in storage must not bypass the gate on resume.
  await seedSession('locked', 'adventureIron', seededSession('seeded-iron', IronRules.snapshotOf(IronRules.freshState())));
  const refused = await post('locked', 'start');
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /أول حمولة/);
  const checkpoint = await post('locked', 'checkpoint', {
    id: 'seeded-iron', seq: 1, ops: [{ t: 'i', mask: IronRules.INPUT.RIGHT, ticks: 1 }],
  });
  assert.equal(checkpoint.status, 403, 'a stale Iron session cannot keep moving behind the lock');
  const collect = await post('locked', 'collect', { id: 'seeded-iron', seq: 1 });
  assert.equal(collect.status, 403, 'a stale Iron session cannot collect behind the lock');
  // No iron session may be exposed behind the refusal.
  const state = await post('locked', 'state');
  assert.equal(state.body.unlocked, false);
  assert.equal(state.body.session, null);
  assert.equal(state.body.snapshot, null);
});

test('iron opens once the stored stone snapshot shows the mission complete', async () => {
  // The first authenticated call creates the user row.
  const locked = await post('hero', 'state');
  assert.equal(locked.body.unlocked, false);
  await seedSession('hero', 'adventureMine', completedStoneSession());
  const opened = await post('hero', 'state');
  assert.equal(opened.body.unlocked, true);
  const started = await post('hero', 'start');
  assert.equal(started.status, 200);
  assert.equal(started.body.snapshot.mapId, 'iron-mine');
  assert.equal(started.body.snapshot.mission.id, 'iron-1');
  assert.equal(started.body.resumed, false);
  // A second start resumes instead of forging a new world.
  const resumed = await post('hero', 'start');
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.resumed, true);
  assert.equal(resumed.body.session.id, started.body.session.id);
});

test('iron progress persists server-side across a simulated revisit', async () => {
  const first = await post('hero', 'start');
  const seq = first.body.session.seq + 1;
  const saved = await post('hero', 'checkpoint', {
    id: first.body.session.id,
    seq,
    ops: [{ t: 'i', mask: 2, ticks: 30 }],   // walk right, like a player would
  });
  assert.equal(saved.status, 200);
  assert.ok(saved.body.snapshot.player.x > 120, 'the walk was applied and stored');
  // "Close the game": state with no live session still restores the checkpoint.
  // (Sessions last an hour; restart=true is the explicit fresh-world act, so we only read.)
  const state = await post('hero', 'state');
  assert.equal(state.body.snapshot.mapId, 'iron-mine');
  assert.ok(state.body.snapshot.player.x >= saved.body.snapshot.player.x);

  // The iron checkpoint is stored under adventureIron; the completed Stone Mine is still
  // its own snapshot and is not replaced by the currently active layer.
  const stone = await postStone('hero', 'state');
  assert.equal(stone.body.snapshot.mapId, 'stone-mine');
  assert.equal(stone.body.snapshot.mission.id, 'stone-1');
  assert.equal(stone.body.snapshot.mission.completed, true);
});

test('iron collect on an empty silo is refused; the shared seq rules hold', async () => {
  const first = await post('hero', 'start');
  const collect = await post('hero', 'collect', { id: first.body.session.id, seq: 1 });
  assert.equal(collect.status, 409, 'an empty silo pays nothing');
  const gap = await post('hero', 'checkpoint', { id: first.body.session.id, seq: 99, ops: [] });
  assert.equal(gap.status, 409, 'seq gaps are refused');
});

test('a foreign session id is refused on the iron endpoint too', async () => {
  // A live stone session id is not an iron session id.
  const stone = await fetch(`http://127.0.0.1:${port}/api/adventure/mine/state`, {
    method: 'POST', headers: headers('hero'), body: '{}',
  });
  const stoneBody = await stone.json();
  const ironSession = await post('hero', 'start');
  const mixed = await post('hero', 'checkpoint', {
    id: stoneBody.session ? stoneBody.session.id : 'nope',
    seq: ironSession.body.session.seq + 1,
    ops: [],
  });
  assert.equal(mixed.status, 409);
});

test('forged iron ops are refused before they reach the simulation', async () => {
  const first = await post('hero', 'start');
  const forged = await post('hero', 'checkpoint', {
    id: first.body.session.id,
    seq: first.body.session.seq + 1,
    ops: [{ t: 'i', mask: 0x8000, ticks: 10 }],   // CALL_LIFT bit is not in MASK
  });
  assert.equal(forged.status, 400);
});

// ------------------------------------------------ Phase 7: the world grew, saves did not break
// `safeSnapshot` used to refuse any snapshot whose mapVersion differed from the live map.
// The iron arm moved that map from 3600px to 9200px, so that rule would have wiped every
// real player's iron progress on deploy. The server now asks the map to carry it forward.
test('a save written against the old 3600px iron map is carried forward, not discarded', async () => {
  await post('hero', 'state');   // first authenticated call creates the user row
  const current = await post('hero', 'start');
  const old = {
    ...current.body.snapshot,
    mapVersion: 1,
    player: { x: 3340, y: 300, facing: 1, grounded: true },
    bag: { iron: 6 },
  };
  await seedSession('hero', 'adventureIron', {
    sessionId: 'legacy-arm-session',
    startedAt: Date.now(),
    seq: 0,
    lastDigest: null,
    lastReceipt: null,
    snapshot: old,
    oreDay: new Date().toISOString().slice(0, 10),
    oreCollected: 0,
  });
  const resumed = await post('hero', 'state');
  assert.equal(resumed.status, 200);
  assert.ok(resumed.body.snapshot, 'the save is still there');
  assert.equal(resumed.body.snapshot.mapId, 'iron-mine');
  assert.equal(resumed.body.snapshot.mapVersion, require('../public/adventure/iron-mine-map').VERSION);
  assert.equal(resumed.body.snapshot.bag.iron, 6, 'the ore in the bag survived the upgrade');
  assert.ok(Math.abs(resumed.body.snapshot.player.x - 3340) < 2, 'and the miner was not moved');
});

test('a save that cannot be placed on the new map is refused rather than guessed at', async () => {
  await post('hero', 'state');
  const current = await post('hero', 'start');
  await seedSession('hero', 'adventureIron', {
    sessionId: 'broken-arm-session',
    startedAt: Date.now(),
    seq: 0,
    lastDigest: null,
    lastReceipt: null,
    snapshot: { ...current.body.snapshot, mapVersion: 1, player: { x: 999999, y: 300 } },
    oreDay: new Date().toISOString().slice(0, 10),
    oreCollected: 0,
  });
  const state = await post('hero', 'state');
  assert.equal(state.status, 200);
  assert.equal(state.body.snapshot, null, 'an unplaceable save yields no snapshot');
  const started = await post('hero', 'start');
  assert.equal(started.status, 200);
  assert.equal(started.body.resumed, false, 'the world starts fresh instead of teleporting the miner');
});
