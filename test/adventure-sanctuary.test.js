// Regression tests for the deep isolated fixed mine chamber («منجم العزلة») inside Stone Mine:
// map geometry, miner reachability & mining, cross-floor crew routing without false vertical
// drops on upper-only ladders, robot reach & mining, backward-compatible save hydration,
// canvas rendering, and crew sheet assignment UI.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../public/adventure/stone-mine-map');
const R = require('../public/adventure/stone-mine-rules');
const Renderer = require('../public/adventure/adventure-renderer');
const Camera = require('../public/adventure/adventure-camera');
const Scene = require('../public/adventure/adventure-scene');

const MAP = M.MAP;

test('isolated sanctuary chamber exists on the vault floor with fixed deposits and crew site', () => {
  const sanctuary = MAP.rooms.find((r) => r.id === 'sanctuary');
  assert.ok(sanctuary, 'sanctuary room is declared');
  assert.equal(sanctuary.name, 'منجم العزلة');
  assert.equal(M.roomAt(MAP, 2760, M.VAULT).id, 'sanctuary');
  assert.equal(M.roomAt(MAP, 2760, M.SURFACE).id, 'east');

  const vein = M.depositById(MAP, 'vein-isolated-1');
  const shelf = M.depositById(MAP, 'shelf-isolated-1');
  assert.ok(vein && !vein.crewOnly && vein.ore === 'gold' && vein.y === M.VAULT);
  assert.ok(shelf && shelf.crewOnly && shelf.ore === 'gold' && shelf.y === M.VAULT);

  const site = M.siteById(MAP, 'site-isolated-mine');
  assert.ok(site && site.task === 'mine' && site.deposit === 'shelf-isolated-1');
  assert.equal(site.y, M.VAULT);

  const robot1 = MAP.robots.find((r) => r.id === 'robot-1');
  assert.ok(robot1, 'robot-1 exists');
  assert.ok(
    Math.hypot(site.x - robot1.home.x, site.y - robot1.home.y) <= robot1.radius,
    'site-isolated-mine is within robot-1 base operating radius'
  );
});

test('miner can descend into the sanctuary chamber and mine vein-isolated-1 directly', () => {
  const s = R.freshState();
  const site = M.siteById(MAP, 'site-isolated-mine');
  const vein = M.depositById(MAP, 'vein-isolated-1');
  // Place player at the sanctuary floor near the isolated gold vein.
  s.player.x = vein.x - 16;
  s.player.y = M.VAULT - s.player.h;
  s.player.grounded = true;

  // Attempting to mine the crewOnly shelf returns 'crew-only', never awarding ore to the player.
  const nearShelf = { ...s.player, x: site.x - 12 };
  assert.equal(M.depositInReach(MAP, nearShelf).id, 'shelf-isolated-1');
  const crewOnlyAttempt = R.applyCommand({ ...s, player: nearShelf }, { type: 'mine_start' });
  assert.deepEqual(crewOnlyAttempt, { ok: false, reason: 'crew-only' });

  assert.equal(M.depositInReach(MAP, s.player).id, 'vein-isolated-1');

  const start = R.applyCommand(s, { type: 'mine_start' });
  assert.equal(start.ok, true);
  assert.equal(s.player.mining.depositId, 'vein-isolated-1');

  for (let i = 0; i < (R.MINE_TICKS.gold || 72) + 2; i++) R.step(s, 0);
  assert.equal(s.bag.gold, 1, 'mining vein-isolated-1 awards real gold to the miner bag');
  assert.equal(s.deposits['vein-isolated-1'].mined, 1);
  assert.equal(s.deposits['vein-isolated-1'].remaining, vein.amount - 1);
});

test('crew worker routes cleanly across decks (never diving down upper ladders) to mine the isolated sanctuary', () => {
  const s = R.freshState();
  const worker = s.crew['worker-5'];
  assert.ok(worker, 'worker-5 spawns for site-isolated-mine');
  assert.equal(worker.y, M.SURFACE, 'worker-5 starts on the surface gallery');

  // Position worker-5 east of ladder-gallery-e (x=1720, spanning 150..340 only) to verify it
  // walks past 1720 to lift-main (x=1305) rather than trying to descend through solid floor.
  worker.x = 2070;
  worker.y = M.SURFACE;

  const res = R.applyCommand(s, { type: 'assign_worker', workerId: 'worker-5', siteId: 'site-isolated-mine' });
  assert.equal(res.ok, true);
  assert.equal(worker.status, 'walking');

  // Walk past x=1720 and confirm worker stays at SURFACE while west of lift-main.
  for (let i = 0; i < 300; i++) R.step(s, 0);
  assert.ok(worker.x < 1700, `worker passed upper-only ladder cleanly (x=${worker.x})`);
  assert.equal(worker.y, M.SURFACE, 'worker did not drop through floor at upper ladder x=1720');
  assert.notEqual(worker.status, 'blocked');

  // Run enough ticks for lift descent (600px) + walk to x=2740 + one full crew mining cycle.
  for (let i = 0; i < 2400; i++) R.step(s, 0);
  assert.equal(worker.status, 'working', 'worker-5 reached the sanctuary chamber and is mining');
  assert.equal(worker.y, M.VAULT);
  assert.ok(Math.abs(worker.x - 2740) <= 1);
  assert.ok(s.deposits['shelf-isolated-1'].mined >= 1, 'worker-5 mined from shelf-isolated-1');
  assert.ok(s.machines['drill-1'].buffer >= 1, 'sanctuary crew production feeds the drill buffer');
});

test('robot-1 descends from service deck into the isolated sanctuary and mines shelf-isolated-1', () => {
  const s = R.freshState();
  const assign = R.applyCommand(s, { type: 'assign_robot', robotId: 'robot-1', siteId: 'site-isolated-mine' });
  assert.equal(assign.ok, true);

  for (let i = 0; i < 1600; i++) R.step(s, 0);
  const robot = s.robots['robot-1'];
  assert.equal(robot.status, 'working');
  assert.equal(robot.y, M.VAULT);
  assert.ok(Math.abs(robot.x - 2740) <= 2);
  assert.ok(s.deposits['shelf-isolated-1'].mined >= 1, 'robot-1 mined from shelf-isolated-1');
  assert.ok(s.machines['drill-1'].buffer >= 1);

  // Also test the upper-ladder return fix: robot returning from SURFACE east of x=1720 must
  // walk all the way to lift-main (1305) rather than dropping through solid rock at x=1720.
  R.applyCommand(s, { type: 'recall_robot', robotId: 'robot-1' });
  robot.x = 2070;
  robot.y = M.SURFACE;
  robot.target = { x: 2038, y: M.SERVICE };
  robot.status = 'moving';
  robot.returning = true;
  for (let i = 0; i < 300; i++) R.step(s, 0);
  assert.ok(robot.x < 1700, `returning robot crossed x=1720 without diving (x=${robot.x})`);
  assert.equal(robot.y, M.SURFACE);
});

test('legacy stone-mine snapshots hydrate seamlessly with the new sanctuary deposits and worker-5', () => {
  const legacy = R.snapshotOf(R.freshState());
  delete legacy.deposits['shelf-isolated-1'];
  delete legacy.deposits['vein-isolated-1'];
  delete legacy.crew['worker-5'];
  legacy.tick = 420;
  legacy.bag.copper = 3;

  const hydrated = R.hydrate(legacy);
  assert.equal(hydrated.tick, 420);
  assert.equal(hydrated.bag.copper, 3);
  assert.equal(hydrated.deposits['vein-isolated-1'].remaining, 18);
  assert.equal(hydrated.deposits['shelf-isolated-1'].remaining, 140);
  assert.equal(hydrated.crew['worker-5'].status, 'idle');
  assert.equal(hydrated.crew['worker-5'].y, M.SURFACE);
});

test('renderer draws the sanctuary chamber label without mutating state', () => {
  const texts = [];
  const state = R.freshState();
  const before = JSON.stringify(R.snapshotOf(state));
  const ctx = new Proxy({}, {
    get(_t, key) {
      if (key === 'canvas') return { width: 800, height: 450 };
      if (key === 'measureText') return () => ({ width: 100 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (key === 'fillText') return (txt) => texts.push(txt);
      if (typeof key === 'string') return () => {};
      return undefined;
    },
    set() { return true; },
  });
  Renderer.draw(ctx, {
    state,
    map: M,
    camera: { x: 2560, y: 740 },
    view: { w: 800, h: 450 },
    assets: { get: () => null, load() {}, progress: 0, ready: false },
    backdrop: null,
    quality: 'high',
    reduced: false,
    time: 1000,
    prompt: null,
  });
  assert.ok(texts.includes('منجم العزلة'), 'sanctuary header plaque is rendered in world coordinates');
  assert.equal(JSON.stringify(R.snapshotOf(state)), before);
});

test('crew sheet UI lists worker-5 and allows dispatching to site-isolated-mine', () => {
  const registry = new Map();
  const nodes = new Map();
  const ctx = new Proxy({}, {
    get(_t, key) {
      if (key === 'canvas') return { width: 390, height: 700 };
      if (key === 'measureText') return () => ({ width: 80 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      return typeof key === 'string' ? () => {} : undefined;
    },
    set() { return true; },
  });
  function makeNode(id) {
    const node = {
      id,
      hidden: false,
      disabled: false,
      dataset: {},
      style: {},
      textContent: '',
      children: [],
      classList: { add() {}, remove() {}, toggle() {} },
      append(...items) {
        for (const item of items) {
          node.children.push(item);
          if (item && item.id) nodes.set(item.id, item);
        }
      },
      setAttribute(k, v) { node[k] = v; },
      getAttribute(k) { return node[k] === undefined ? null : node[k]; },
      focus() {},
      removeAttribute(k) { delete node[k]; },
      addEventListener(type, fn) {
        const key = node.id + ':' + type;
        if (!registry.has(key)) registry.set(key, []);
        registry.get(key).push(fn);
      },
      removeEventListener() {},
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ width: 390, height: 700, left: 0, top: 0 }),
      getContext: () => ctx,
    };
    return node;
  }
  const doc = {
    hidden: false,
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, makeNode(id));
      return nodes.get(id);
    },
    createElement: (tag) => makeNode(tag),
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    document: doc,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {},
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    devicePixelRatio: 2,
    innerWidth: 390,
    innerHeight: 700,
    performance: { now: () => 0 },
  };
  const fire = (id, type) => {
    const fns = registry.get(`${id}:${type}`) || [];
    assert.ok(fns.length > 0, `expected listener on ${id}:${type}`);
    fns[fns.length - 1]({ preventDefault() {} });
  };
  const scene = Scene.create({ doc, win, rules: R, map: M, camera: Camera, renderer: Renderer });
  scene.show();
  fire('adv-start', 'click');
  fire('adv-btn-assign', 'click');

  const workerRow = nodes.get('adv-crew-row-worker-5');
  assert.ok(workerRow, 'worker-5 row rendered');
  assert.match(workerRow.children[1].textContent, /منقّب العزلة/);

  fire('adv-crew-row-worker-5', 'click');
  const siteBtn = nodes.get('adv-site-row-site-isolated-mine');
  assert.ok(siteBtn && !siteBtn.disabled, 'site-isolated-mine is enabled for worker-5');
  fire('adv-site-row-site-isolated-mine', 'click');

  assert.equal(scene.state.crew['worker-5'].site, 'site-isolated-mine');
  assert.equal(scene.state.crew['worker-5'].status, 'walking');
  scene.destroy();
});
