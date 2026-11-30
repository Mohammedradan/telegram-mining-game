// Phase 3 — Slice B: workshop recipes (server-authoritative crafting) and the audit
// trail for production-control commands over HTTP. These tests exercise the seams that
// broke before: commands the simulation implements but the sanitizer refuses, recipes a
// modified client invents, and control actions that change real state without evidence.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('../public/adventure/stone-mine-rules');
const { sanitizeCommands, DAILY_ORE_CAP } = require('../adventure-api');
const { createStore } = require('../db');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-phase3-'));
const file = path.join(dir, 'game.db');
const port = 3362;
const url = process.env.TEST_DATABASE_URL || '';
const tag = `${process.pid}_${Date.now()}`;
const guest = (name) => `p3_${tag}_${name}`;
const headers = (name) => ({ 'X-Guest-Id': guest(name), 'Content-Type': 'application/json' });
let child;
let store;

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
  const response = await fetch(`http://127.0.0.1:${port}/api/adventure/mine/${route}`, {
    method: 'POST', headers: headers(name), body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  await launch();
  const oldFile = process.env.DATABASE_FILE, oldUrl = process.env.DATABASE_URL;
  process.env.DATABASE_FILE = file; process.env.DATABASE_URL = url;
  store = createStore();
  if (oldFile === undefined) delete process.env.DATABASE_FILE; else process.env.DATABASE_FILE = oldFile;
  if (oldUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = oldUrl;
});

after(async () => {
  await store?.close();
  if (child && child.exitCode === null) {
    const done = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await done;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ rules: recipes */

test('the recipe registry is shared, deterministic and exposes the copper legacy path', () => {
  assert.ok(Array.isArray(R.CRAFT_RECIPES) && R.CRAFT_RECIPES.length === 3);
  const copper = R.CRAFT_RECIPES.find((r) => r.id === 'part-copper');
  assert.deepEqual({ ...copper.inputs }, { copper: 2 });
  assert.equal(copper.output, 1);
  assert.equal(R.CRAFT_PART_COPPER, 2, 'the copper cost constant stays for older clients');
  assert.equal(R.CREW_MINE_TICKS, 180);
  assert.equal(R.CREW_HAUL_TICKS, 150);
});

test('craft_part without a recipe is exactly the legacy copper recipe', () => {
  const s = R.freshState();
  s.bag.copper = 2;
  const out = R.applyCommand(s, { type: 'craft_part' });
  assert.equal(out.ok, true);
  assert.equal(out.recipe, 'part-copper');
  assert.equal(s.parts, R.SPARE_PARTS_START + 1);
  assert.equal(s.bag.copper, 0);
});

test('iron and gold recipes consume from the bag first, then the warehouse', () => {
  const s = R.freshState();
  s.bag.iron = 1;
  s.warehouse.stored.iron = 3;
  s.warehouse.total = 3;
  const out = R.applyCommand(s, { type: 'craft_part', recipe: 'part-iron' });
  assert.equal(out.ok, true);
  assert.equal(s.bag.iron, 0, 'bag iron is drawn first');
  assert.equal(s.warehouse.stored.iron, 2, 'the second iron comes from the silo');
  assert.equal(s.warehouse.total, 2);
  assert.equal(s.parts, R.SPARE_PARTS_START + 1);

  const g = R.freshState();
  g.bag.gold = 1;
  const goldOut = R.applyCommand(g, { type: 'craft_part', recipe: 'part-gold' });
  assert.equal(goldOut.ok, true);
  assert.equal(g.bag.gold, 0);
  assert.equal(g.parts, R.SPARE_PARTS_START + 2, 'one gold yields two parts');
});

test('a full parts rack refuses the whole batch; nothing is consumed partially', () => {
  const s = R.freshState();
  s.parts = R.SPARE_PARTS_CAP - 1;
  s.bag.gold = 1;
  const out = R.applyCommand(s, { type: 'craft_part', recipe: 'part-gold' });
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'parts-full');
  assert.equal(s.bag.gold, 1, 'no ore is consumed when the batch does not fit');
  assert.equal(s.parts, R.SPARE_PARTS_CAP - 1);

  s.bag.copper = 2;
  const single = R.applyCommand(s, { type: 'craft_part', recipe: 'part-copper' });
  assert.equal(single.ok, true, 'a batch that fits still crafts');
  assert.equal(s.parts, R.SPARE_PARTS_CAP);
});

test('unknown recipes and missing ores are clean rejections with reasons', () => {
  const s = R.freshState();
  const bogus = R.applyCommand(s, { type: 'craft_part', recipe: 'part-mythril' });
  assert.equal(bogus.ok, false);
  assert.equal(bogus.reason, 'unknown-recipe');
  assert.equal(s.parts, R.SPARE_PARTS_START);

  const noIron = R.applyCommand(s, { type: 'craft_part', recipe: 'part-iron' });
  assert.equal(noIron.ok, false);
  assert.equal(noIron.reason, 'no-iron');

  const noGold = R.applyCommand(s, { type: 'craft_part', recipe: 'part-gold' });
  assert.equal(noGold.ok, false);
  assert.equal(noGold.reason, 'no-gold');
});

test('crafted parts survive the snapshot round trip', () => {
  const s = R.freshState();
  s.bag.copper = 4;
  R.applyCommand(s, { type: 'craft_part' });
  R.applyCommand(s, { type: 'craft_part' });
  const restored = R.hydrate(R.snapshotOf(s));
  assert.equal(restored.parts, s.parts);
  assert.equal(restored.bag.copper, 0);
});

/* --------------------------------------------------------------- sanitizer: recipe */

test('the sanitizer passes well-formed recipes through and refuses hostile ones', () => {
  assert.equal(sanitizeCommands([{ type: 'craft_part', recipe: 'part-iron' }])[0].recipe, 'part-iron');
  assert.equal(sanitizeCommands([{ type: 'craft_part' }])[0].recipe, undefined);
  for (const bad of [
    { type: 'craft_part', recipe: 42 },
    { type: 'craft_part', recipe: 'PART-IRON' },
    { type: 'craft_part', recipe: 'part iron' },
    { type: 'craft_part', recipe: '../../etc/passwd' },
    { type: 'craft_part', recipe: 'a'.repeat(33) },
  ]) {
    assert.equal(sanitizeCommands([bad]), null, JSON.stringify(bad));
  }
  // Well-shaped but invented: the sanitizer lets it through, the simulation rejects it.
  assert.equal(sanitizeCommands([{ type: 'craft_part', recipe: 'part-mythril' }])[0].recipe, 'part-mythril');
});

/* -------------------------------------------------------- HTTP: audit ledger evidence */

test('control commands produce one adv_mine_ops ledger row with full outcomes', async () => {
  const { body } = await post('ops', 'start');
  const id = body.session.id;
  const saved = await post('ops', 'checkpoint', {
    id,
    seq: 1,
    ops: [
      { t: 'c', command: { type: 'machine', machineId: 'drill-1', action: 'start', tick: 0 } },
      { t: 'c', command: { type: 'craft_part', tick: 0 } },          // fails: no copper
      { t: 'c', command: { type: 'assign_worker', workerId: 'worker-1', siteId: 'site-mine-a', tick: 0 } },
    ],
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.applied, 2);
  assert.equal(saved.body.rejected, 1);

  const entries = await store.ledgerFor(`guest_${guest('ops')}`);
  const mineOps = entries.filter((e) => e.kind === 'adv_mine_ops');
  assert.equal(mineOps.length, 1, 'exactly one audit row for the checkpoint');
  assert.equal(mineOps[0].session, `adv-mine:${id}`);
  assert.equal(mineOps[0].seq, 1);
  assert.equal(mineOps[0].goldDelta, 0);
  assert.deepEqual(
    mineOps[0].detail.commands.map((c) => [c.type, c.ok, c.reason]),
    [
      ['machine', true, null],
      ['craft_part', false, 'no-copper'],
      ['assign_worker', true, null],
    ],
  );
  assert.equal(mineOps[0].detail.commands[0].machineId, 'drill-1');
  assert.equal(mineOps[0].detail.commands[0].action, 'start');
  assert.equal(entries.filter((e) => e.kind === 'adv_mine_rejected').length, 0,
    'the control row supersedes the rejection-only row');
});

test('gameplay-only checkpoints write no control audit row', async () => {
  const { body } = await post('walk', 'start');
  const id = body.session.id;
  const saved = await post('walk', 'checkpoint', {
    id,
    seq: 1,
    ops: [{ t: 'i', mask: 0, ticks: 5 }],
  });
  assert.equal(saved.status, 200);
  const entries = await store.ledgerFor(`guest_${guest('walk')}`);
  assert.equal(entries.filter((e) => e.kind === 'adv_mine_ops').length, 0);
  assert.equal(entries.filter((e) => e.kind === 'adv_mine_rejected').length, 0);
});

test('a retried checkpoint does not duplicate audit evidence', async () => {
  const { body } = await post('retry', 'start');
  const id = body.session.id;
  const ops = [{ t: 'c', command: { type: 'machine', machineId: 'drill-1', action: 'start', tick: 0 } }];
  const first = await post('retry', 'checkpoint', { id, seq: 1, ops });
  assert.equal(first.status, 200);
  const replay = await post('retry', 'checkpoint', { id, seq: 1, ops });
  assert.equal(replay.body.duplicate, true);
  const entries = await store.ledgerFor(`guest_${guest('retry')}`);
  assert.equal(entries.filter((e) => e.kind === 'adv_mine_ops').length, 1,
    'the duplicate is recognised before any ledger write');
});

test('a well-shaped invented recipe reaches the simulation and is audited as rejected', async () => {
  const { body } = await post('mythril', 'start');
  const id = body.session.id;
  const saved = await post('mythril', 'checkpoint', {
    id,
    seq: 1,
    ops: [{ t: 'c', command: { type: 'craft_part', recipe: 'part-mythril', tick: 0 } }],
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.rejected, 1);
  const entries = await store.ledgerFor(`guest_${guest('mythril')}`);
  const mineOps = entries.filter((e) => e.kind === 'adv_mine_ops');
  assert.equal(mineOps.length, 1);
  assert.deepEqual(mineOps[0].detail.commands, [
    { type: 'craft_part', ok: false, reason: 'unknown-recipe', recipe: 'part-mythril' },
  ]);
});

test('an over-shaped recipe is refused as a malformed batch (400), auditing nothing', async () => {
  const { body } = await post('shape', 'start');
  const id = body.session.id;
  const bad = await post('shape', 'checkpoint', {
    id,
    seq: 1,
    ops: [{ t: 'c', command: { type: 'craft_part', recipe: 'PART-IRON', tick: 0 } }],
  });
  assert.equal(bad.status, 400);
  const entries = await store.ledgerFor(`guest_${guest('shape')}`);
  assert.equal(entries.length, 0);
});
