// Phase 3 — Slice C: the robot fleet (server-authoritative battery/wear/level/radius,
// deterministic replay). These tests exercise the seams that would let a forged save or
// a malformed client manufacture free labour: assignments outside a unit's job, radius
// arithmetic that trusts the client, batteries that never drain, and repair evidence.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Sim = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');
const { sanitizeCommands } = require('../adventure-api');
const { createStore } = require('../db');

const run = (s, ticks, mask = 0) => { for (let i = 0; i < ticks; i++) Sim.step(s, mask); return s; };
const standAt = (s, x, floor) => {
  s.player.x = x - s.player.w / 2;
  s.player.y = floor - s.player.h;
  s.player.vx = 0;
  s.player.vy = 0;
  s.player.grounded = true;
  s.player.upperRouteY = floor;
};
const teleportRobot = (s, id, x, floor) => {
  s.robots[id].x = x;
  s.robots[id].y = floor;
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-robots-'));
const file = path.join(dir, 'game.db');
const port = 3363;
const url = process.env.TEST_DATABASE_URL || '';
const tag = `${process.pid}_${Date.now()}`;
const guest = (name) => `rc_${tag}_${name}`;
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

/* ------------------------------------------------------------------ rules: roster */

test('a fresh mine fields a three-unit robot roster, docked and charged', () => {
  const s = Sim.freshState();
  const robots = Object.values(s.robots);
  assert.equal(robots.length, 3);
  const byId = Object.fromEntries(robots.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(byId).sort(), ['robot-1', 'robot-2', 'robot-3']);
  for (const spec of M.MAP.robots) {
    assert.equal(byId[spec.id].status, 'idle');
    assert.equal(byId[spec.id].battery, Sim.ROBOT_BATTERY_MAX);
    assert.equal(byId[spec.id].wear, 0);
    assert.equal(byId[spec.id].work, 0);
    assert.equal(byId[spec.id].x, spec.home.x);
    assert.equal(byId[spec.id].y, spec.home.y);
  }
  assert.equal(M.MAP.robotDock.label, 'رصيف الروبوتات');
});

test('an allowed assignment walks the unit to the site and starts work', () => {
  const s = Sim.freshState();
  const site = M.MAP.crewSites.find((x) => x.id === 'site-mine-a');
  const out = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: site.id });
  assert.equal(out.ok, true);
  assert.equal(s.robots['robot-1'].status, 'assigned');
  teleportRobot(s, 'robot-1', site.x, M.SURFACE);
  run(s, 4);
  assert.equal(s.robots['robot-1'].status, 'working');
  const depositBefore = s.deposits[site.deposit].remaining;
  run(s, Sim.CREW_MINE_TICKS + 2);
  assert.equal(s.deposits[site.deposit].remaining, depositBefore - 1, 'the vein yields one piece');
  assert.equal(Sim.bagTotal(s), 0, 'robot ore lands in the machine buffer, not the player bag');
  assert.ok(s.machines['drill-1'].buffer > 0, 'and the drill buffer grows');
  assert.ok(s.robots['robot-1'].work > 0);
  assert.ok(s.robots['robot-1'].battery < Sim.ROBOT_BATTERY_MAX);
});

test('a robot refuses a site outside its allowed job', () => {
  const s = Sim.freshState();
  const haul = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-haul-a' });
  assert.equal(haul.ok, false);
  assert.equal(haul.reason, 'wrong-job');
  const mine = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-2', siteId: 'site-mine-a' });
  assert.equal(mine.ok, false);
  assert.equal(mine.reason, 'wrong-job');
  const mineByRepair = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-3', siteId: 'site-mine-a' });
  assert.equal(mineByRepair.ok, false);
  assert.equal(mineByRepair.reason, 'wrong-job');
  // Nothing moved, nothing was stored.
  assert.equal(s.robots['robot-1'].status, 'idle');
  assert.equal(s.robots['robot-3'].site, null);
});

test('a robot already on a job cannot be assigned again', () => {
  const s = Sim.freshState();
  assert.equal(Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-mine-a' }).ok, true);
  const again = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-mine-a' });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'robot-busy');
});

test('unknown robots and unknown sites are clean rejections', () => {
  const s = Sim.freshState();
  assert.equal(Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-99', siteId: 'site-mine-a' }).reason, 'unknown-robot');
  assert.equal(Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-nowhere' }).reason, 'unknown-site');
  assert.equal(Sim.applyCommand(s, { type: 'recall_robot', robotId: 'robot-99' }).reason, 'unknown-robot');
  assert.equal(Sim.applyCommand(s, { type: 'repair_robot', robotId: 'robot-99' }).reason, 'unknown-robot');
});

test('a robot with a flat battery refuses assignment', () => {
  const s = Sim.freshState();
  s.robots['robot-1'].battery = Sim.ROBOT_LOW_BATTERY;
  const out = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-mine-a' });
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'battery-low');
});

test('working drains the battery; a flat unit aborts home and recharges', () => {
  const s = Sim.freshState();
  const site = M.MAP.crewSites.find((x) => x.id === 'site-mine-a');
  Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: site.id });
  teleportRobot(s, 'robot-1', site.x, M.SURFACE);
  run(s, 4);
  assert.equal(s.robots['robot-1'].status, 'working');
  s.robots['robot-1'].battery = Sim.ROBOT_LOW_BATTERY + Sim.ROBOT_WORK_DRAIN / 2;
  Sim.step(s, 0);
  assert.equal(s.robots['robot-1'].status, 'moving', 'the unit aborted the job');
  assert.equal(s.robots['robot-1'].returning, true);
  assert.equal(s.robots['robot-1'].site, null);
  // Walk it back (through the lift column) and let it charge.
  teleportRobot(s, 'robot-1', M.MAP.lift.x + 20, M.SURFACE);   // on the connector
  s.robots['robot-1'].target = { x: M.MAP.robotDock.x, y: M.SERVICE };
  run(s, 2400);
  assert.equal(s.robots['robot-1'].returning, false);
  assert.ok(['charging', 'idle'].includes(s.robots['robot-1'].status),
    `docked after the walk home (${s.robots['robot-1'].status})`);
  run(s, 400);
  assert.equal(s.robots['robot-1'].battery, Sim.ROBOT_BATTERY_MAX);
  assert.equal(s.robots['robot-1'].status, 'idle');
});

test('a robot that accrues wear seizes into maintenance and stays down', () => {
  const s = Sim.freshState();
  const site = M.MAP.crewSites.find((x) => x.task === 'haul');
  Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-2', siteId: site.id });
  teleportRobot(s, 'robot-2', site.x, M.SERVICE);
  run(s, 4);
  assert.equal(s.robots['robot-2'].status, 'working');
  s.robots['robot-2'].wear = Sim.ROBOT_WEAR_LIMIT - 1;
  s.lastEvents.length = 0;
  Sim.step(s, 0);
  assert.equal(s.robots['robot-2'].status, 'maintenance');
  assert.equal(s.robots['robot-2'].wear, Sim.ROBOT_WEAR_LIMIT);
  assert.ok(s.lastEvents.some((e) => e.type === 'robot_maintenance' && e.robotId === 'robot-2'));
  // Inert while down: no assignment, no repair by walking away.
  const again = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-2', siteId: site.id });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'maintenance');
  assert.equal(Sim.applyCommand(s, { type: 'recall_robot', robotId: 'robot-2' }).reason, 'maintenance');
});

test('repair_robot near the unit consumes one part and clears wear', () => {
  const s = Sim.freshState();
  s.robots['robot-2'].wear = 42;
  const partsBefore = s.parts;
  const repairsBefore = s.stats.repairs;
  standAt(s, s.robots['robot-2'].x, s.robots['robot-2'].y);
  const out = Sim.applyCommand(s, { type: 'repair_robot', robotId: 'robot-2' });
  assert.equal(out.ok, true);
  assert.equal(s.parts, partsBefore - 1);
  assert.equal(s.robots['robot-2'].wear, 0);
  assert.equal(s.robots['robot-2'].status, 'idle');
  assert.equal(s.stats.repairs, repairsBefore + 1);
});

test('repair_robot rejects when far, unhurt, or without parts', () => {
  const s = Sim.freshState();
  s.robots['robot-2'].wear = 10;
  standAt(s, 100, M.SURFACE);   // the factory floor, nowhere near the service deck
  assert.equal(Sim.applyCommand(s, { type: 'repair_robot', robotId: 'robot-2' }).reason, 'not-near');

  const fresh = Sim.freshState();
  standAt(fresh, fresh.robots['robot-2'].x, fresh.robots['robot-2'].y);
  assert.equal(Sim.applyCommand(fresh, { type: 'repair_robot', robotId: 'robot-2' }).reason, 'not-damaged');

  const bare = Sim.freshState();
  bare.robots['robot-2'].wear = 10;
  bare.parts = 0;
  standAt(bare, bare.robots['robot-2'].x, bare.robots['robot-2'].y);
  assert.equal(Sim.applyCommand(bare, { type: 'repair_robot', robotId: 'robot-2' }).reason, 'no-parts');
});

test('recall_robot walks the unit home and stands it down', () => {
  const s = Sim.freshState();
  Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-2', siteId: 'site-haul-a' });
  const back = Sim.applyCommand(s, { type: 'recall_robot', robotId: 'robot-2' });
  assert.equal(back.ok, true);
  assert.equal(s.robots['robot-2'].returning, true);
  assert.equal(s.robots['robot-2'].site, null);
  teleportRobot(s, 'robot-2', M.MAP.robots.find((r) => r.id === 'robot-2').home.x, M.SERVICE);
  run(s, 4);
  assert.equal(s.robots['robot-2'].returning, false);
  assert.ok(['idle', 'charging'].includes(s.robots['robot-2'].status));
});

test('robot level is derived from accrued work and raises the assignment radius', () => {
  assert.equal(Sim.robotLevel({ work: 0 }), 1);
  assert.equal(Sim.robotLevel({ work: Sim.ROBOT_LEVEL_TICKS - 1 }), 1);
  assert.equal(Sim.robotLevel({ work: Sim.ROBOT_LEVEL_TICKS }), 2);
  assert.equal(Sim.robotLevel({ work: Sim.ROBOT_LEVEL_TICKS * 99 }), Sim.ROBOT_LEVEL_MAX);
  assert.equal(Sim.robotRadius({ radius: 900 }, { work: 0 }), 900);
  assert.equal(Sim.robotRadius({ radius: 900 }, { work: Sim.ROBOT_LEVEL_TICKS * 2 }),
    900 + 2 * Sim.ROBOT_RADIUS_PER_LEVEL);
});

test('robots survive the snapshot round trip byte-for-byte', () => {
  const s = Sim.freshState();
  const site = M.MAP.crewSites.find((x) => x.id === 'site-mine-a');
  Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: site.id });
  teleportRobot(s, 'robot-1', site.x, M.SURFACE);
  run(s, 400);   // some work accrues, battery and wear move
  const snap = Sim.snapshotOf(s);
  assert.ok(snap.robots && snap.robots['robot-1'], 'the snapshot carries the fleet');
  const restored = Sim.hydrate(snap);
  const a = restored.robots['robot-1'];
  assert.equal(a.work, snap.robots['robot-1'].work);
  assert.equal(a.battery, Math.round(snap.robots['robot-1'].battery));
  assert.equal(a.wear, snap.robots['robot-1'].wear);
  assert.equal(a.status, snap.robots['robot-1'].status);
  assert.equal(a.site, 'site-mine-a');
  assert.equal(a.task, 'mine');
});

test('a pre-robot save hydrates with a fresh roster, not a broken one', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  delete snap.robots;   // a save written before the fleet existed
  const restored = Sim.hydrate(snap);
  assert.equal(Object.keys(restored.robots).length, 3);
  assert.equal(restored.robots['robot-1'].status, 'idle');
  assert.equal(restored.robots['robot-1'].battery, Sim.ROBOT_BATTERY_MAX);
});

test('a forged cross-job assignment is wiped on hydrate', () => {
  const snap = Sim.snapshotOf(Sim.freshState());
  snap.robots['robot-1'].status = 'working';
  snap.robots['robot-1'].site = 'site-repair-drill';   // the drill-assist may not repair
  snap.robots['robot-1'].task = 'repair';
  const restored = Sim.hydrate(snap);
  assert.equal(restored.robots['robot-1'].status, 'idle');
  assert.equal(restored.robots['robot-1'].site, null);
  assert.equal(restored.robots['robot-1'].task, null);
  assert.equal(restored.robots['robot-1'].target, null);
});

test('the mechanic-bot repairs a seized drill end to end', () => {
  const s = Sim.freshState();
  s.machines['drill-1'].broken = true;
  s.machines['drill-1'].status = 'broken';
  s.machines['drill-1'].wear = 123;
  const partsBefore = s.parts;
  const site = M.MAP.crewSites.find((x) => x.id === 'site-repair-drill');
  assert.ok(M.MAP.robots.find((r) => r.id === 'robot-3').allowed.includes('repair'));
  const out = Sim.applyCommand(s, { type: 'assign_robot', robotId: 'robot-3', siteId: site.id });
  assert.equal(out.ok, true);
  teleportRobot(s, 'robot-3', site.x, M.SERVICE);
  run(s, 4 + Sim.MECHANIC_REPAIR_TICKS + 2);
  assert.equal(s.machines['drill-1'].broken, false, 'the drill is fixed');
  assert.equal(s.machines['drill-1'].wear, 0);
  assert.equal(s.parts, partsBefore - 1, 'one part was consumed exactly once');
  assert.equal(s.robots['robot-3'].status, 'idle', 'the unit stands down after the repair');
});

/* --------------------------------------------------------------- sanitizer seam */

test('the sanitizer passes robot commands and refuses hostile shapes', () => {
  const clean = sanitizeCommands([
    { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-mine-a' },
    { type: 'recall_robot', robotId: 'robot-1' },
    { type: 'repair_robot', robotId: 'robot-1' },
  ]);
  assert.equal(clean.length, 3);
  assert.equal(clean[0].robotId, 'robot-1');
  for (const bad of [
    { type: 'assign_robot', robotId: 'robot-1'.padEnd(33, 'x'), siteId: 'site-mine-a' },
    { type: 'assign_robot', robotId: 42, siteId: 'site-mine-a' },
    { type: 'repair_robot', robotId: { id: 'robot-1' } },
  ]) {
    assert.equal(sanitizeCommands([bad]), null, JSON.stringify(bad));
  }
  // Shape-only validation: a robotId-free batch still passes the door; the simulation rejects it.
  assert.equal(sanitizeCommands([{ type: 'assign_robot', siteId: 'site-mine-a' }])[0].type, 'assign_robot');
});

test('a well-shaped unknown robot reaches the simulation and is rejected there', () => {
  const clean = sanitizeCommands([{ type: 'assign_robot', robotId: 'robot-99', siteId: 'site-mine-a' }]);
  assert.equal(clean[0].robotId, 'robot-99');
  const s = Sim.freshState();
  assert.equal(Sim.applyCommand(s, clean[0]).reason, 'unknown-robot');
});

/* -------------------------------------------------------- HTTP: audit ledger seam */

test('robot control commands land in exactly one adv_mine_ops row', async () => {
  const { body } = await post('rops', 'start');
  const id = body.session.id;
  const saved = await post('rops', 'checkpoint', {
    id,
    seq: 1,
    ops: [
      { t: 'c', command: { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-mine-a', tick: 0 } },
      { t: 'c', command: { type: 'recall_robot', robotId: 'robot-1', tick: 0 } },
      { t: 'c', command: { type: 'assign_robot', robotId: 'robot-2', siteId: 'site-mine-a', tick: 0 } },
    ],
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.applied, 2);
  assert.equal(saved.body.rejected, 1);

  const entries = await store.ledgerFor(`guest_${guest('rops')}`);
  const mineOps = entries.filter((e) => e.kind === 'adv_mine_ops');
  assert.equal(mineOps.length, 1, 'exactly one audit row for the checkpoint');
  assert.deepEqual(
    mineOps[0].detail.commands.map((c) => [c.type, c.ok, c.reason]),
    [
      ['assign_robot', true, null],
      ['recall_robot', true, null],
      ['assign_robot', false, 'wrong-job'],
    ],
  );
  assert.equal(mineOps[0].detail.commands[0].robotId, 'robot-1');
  assert.equal(mineOps[0].detail.commands[0].siteId, 'site-mine-a');
  assert.equal(entries.filter((e) => e.kind === 'adv_mine_rejected').length, 0);
});
