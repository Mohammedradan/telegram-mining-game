// The scene's contract with the host page: `create(deps)` / `init(hooks)` must hand back a
// *live* scene (never the module descriptor), the frame loop must advance the simulation at
// a fixed timestep regardless of frame pacing, input must reach the rules, and the op log
// must describe exactly what the server needs to replay.
//
// This file exists because of two shipped-blocking bugs the other suites could not see:
//   1. the UMD wrappers returned `{create, …}` instead of a scene, so every call on
//      `window.AdvMine.scene` silently no-opped and the world never attached;
//   2. the accumulator compared seconds against milliseconds, so `rules.step` never ran
//      and the mine was frozen even once it did attach.
// Both are invisible to state-level tests; only driving real frames catches them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Scene = require('../public/adventure/adventure-scene');
const R = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');
const IronRules = require('../public/adventure/iron-mine-rules');
const IronMap = require('../public/adventure/iron-mine-map');
const Camera = require('../public/adventure/adventure-camera');
const Renderer = require('../public/adventure/adventure-renderer');

/* ------------------------------------------------------------------ DOM stand-ins */

/** A node that records listeners so tests can fire real events at them. */
function makeNode(id, registry, ctx) {
  const node = {
    id,
    hidden: false,
    dataset: {},
    style: {},
    textContent: '',
    classList: { add() {}, remove() {}, toggle() {} },
    append() {},
    setAttribute(k, v) { node[k] = v; },
    getAttribute(k) { return node[k] === undefined ? null : node[k]; },
    focus() {},
    removeAttribute(k) { delete node[k]; },
    addEventListener(type, fn) {
      const key = node.id + ':' + type;   // read the live id, not the creation-time one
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

/**
 * A browser stand-in with a hand-cranked clock and rAF queue. Frames are only produced when
 * a test asks for them, which makes the simulation's timing assertions exact.
 */
function harness() {
  const drawCalls = { count: 0 };
  const gradient = () => ({ addColorStop() {} });
  const ctx = new Proxy({}, {
    get(_t, key) {
      if (key === 'canvas') return { width: 390, height: 700 };
      if (key === 'measureText') return () => ({ width: 80 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return gradient;
      if (typeof key === 'string') return () => { drawCalls.count++; };
      return undefined;
    },
    set() { return true; },
  });

  const registry = new Map();
  const nodes = new Map();
  const nodeFor = (id) => {
    if (!nodes.has(id)) nodes.set(id, makeNode(id, registry, ctx));
    return nodes.get(id);
  };

  const listeners = new Map();
  const doc = {
    hidden: false,
    getElementById: nodeFor,
    createElement: (tag) => makeNode(tag, registry, ctx),
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
  };

  let clock = 0;
  let pending = null;
  const win = {
    document: doc,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb) => { pending = cb; return 1; },
    cancelAnimationFrame: () => { pending = null; },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    performance: { now: () => clock },
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 2,
    innerWidth: 390,
    innerHeight: 700,
  };

  /** Advance `frames` animation frames at ~60 Hz. Returns how many actually ran. */
  function pump(frames, stepMs = 1000 / 60) {
    let ran = 0;
    for (let i = 0; i < frames; i++) {
      if (!pending) break;
      const cb = pending;
      pending = null;
      clock += stepMs;
      cb(clock);
      ran++;
    }
    return ran;
  }

  /** Fire a listener the scene registered on a node (or on the document). */
  function fire(target, type, event) {
    const bag = target === doc ? listeners.get(type) : registry.get(target.id + ':' + type);
    const fn = (bag || [])[0];
    assert.ok(fn, `no ${type} listener on ${target === doc ? 'document' : target.id}`);
    fn(Object.assign({ preventDefault() {}, target: { tagName: 'CANVAS' } }, event || {}));
  }

  return { doc, win, nodes, nodeFor, registry, listeners, pump, fire, drawCalls };
}

function makeScene(extraHooks) {
  const h = harness();
  const scene = Scene.create(Object.assign({
    doc: h.doc,
    win: h.win,
    rules: R,
    map: M,
    camera: Camera,
    renderer: Renderer,
    hooks: { money: () => '0' },
  }, extraHooks || {}));
  assert.ok(scene, 'create() must return a scene');
  return { scene, h };
}

/** Dismiss the intro overlay through the same handler the player's click would hit. */
function start(h, scene) {
  scene.show();
  h.fire(h.nodeFor('adv-start'), 'click');
}

/* ------------------------------------------------------------------ wrappers */

test('create() returns a live scene, not the module descriptor', () => {
  const { scene } = makeScene();
  for (const method of ['show', 'hide', 'resize', 'resume', 'pause', 'destroy', 'snapshot', 'takeBatch', 'flush']) {
    assert.equal(typeof scene[method], 'function', `scene.${method} must be callable`);
  }
  assert.equal(typeof scene.state, 'object');
  assert.equal(typeof scene.paused, 'boolean');
  assert.equal(scene.create, undefined, 'a scene must not expose the module descriptor');
  scene.destroy();
});

/* ------------------------------------------------------------------ the frame loop */

test('the frame loop steps the world once per tick of real time', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  const ran = h.pump(60);
  assert.equal(ran, 60);
  // The first frame only primes `lastTime`, and the accumulator keeps a sub-tick remainder,
  // so 60 frames land within a tick of 60 — the point is that it tracks *frames*, not zero.
  // (The shipped bug this guards advanced the world by exactly 0 ticks, forever.)
  assert.ok(Math.abs(scene.state.tick - 59) <= 2,
    `60 frames must advance ~60 ticks, got ${scene.state.tick}`);
  scene.destroy();
});

test('the loop keeps pace when frames arrive slowly (accumulator, not frames)', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  // 10 frames of 100 ms = 1 second of wall clock. The step guard caps per-frame work, so
  // the tick count must track elapsed time, not the frame count.
  h.pump(10, 100);
  assert.ok(scene.state.tick > 10, `slow frames must still advance time (got ${scene.state.tick})`);
  scene.destroy();
});

test('a long stall is clamped instead of fast-forwarding the mine', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(4);
  const before = scene.state.tick;
  h.pump(1, 5000);              // five seconds in a single frame (tab was backgrounded)
  const gained = scene.state.tick - before;
  assert.ok(gained <= 8, `one frame must never advance more than the guard allows (got ${gained})`);
  scene.destroy();
});

/* ------------------------------------------------------------------ input → rules → ops */

test('holding a direction moves the player and the op log mirrors the input', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(2);
  const x0 = scene.state.player.x;

  h.fire(h.doc, 'keydown', { code: 'ArrowRight' });
  h.pump(60);
  const x1 = scene.state.player.x;
  assert.ok(x1 > x0, `holding right must move the player east (${x0} -> ${x1})`);

  h.fire(h.doc, 'keyup', { code: 'ArrowRight' });
  const x2 = scene.state.player.x;
  h.pump(30);
  assert.ok(Math.abs(scene.state.player.x - x2) < 1,
    `releasing the key must stop the player (drifted ${(scene.state.player.x - x2).toFixed(2)} px)`);

  const batch = scene.takeBatch();
  assert.ok(batch && batch.ops.length >= 2, 'the op log must record the movement');
  const masks = new Set(batch.ops.map((o) => o.mask));
  assert.ok(masks.has(0), 'the op log must include the idle frames before the input');
  assert.ok(masks.has(R.INPUT.RIGHT), 'the op log must include the right-held frames');
  for (const op of batch.ops) {
    assert.equal(op.t, 'i');
    assert.ok(op.ticks >= 1);
    assert.ok(Number.isInteger(op.mask));
  }
  assert.equal(scene.takeBatch(), null, 'a second take must come back empty');
  scene.destroy();
});

test('the op log coalesces identical input and caps its size', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(200);
  const batch = scene.takeBatch();
  assert.equal(batch.ops.length, 1, '200 idle frames are one op, not 200');
  assert.equal(batch.ops[0].mask, 0);
  assert.ok(Math.abs(batch.ops[0].ticks - 199) <= 2,
    `the op must cover the run (got ${batch.ops[0].ticks} ticks)`);
  scene.destroy();
});

test('flush hands the batch to the host exactly once', () => {
  const seen = [];
  const h = harness();
  const scene = Scene.create({
    doc: h.doc, win: h.win, rules: R, map: M, camera: Camera, renderer: Renderer,
    hooks: { money: () => '0' },
    onBatch: (batch) => { seen.push(batch); },
  });
  start(h, scene);
  h.pump(30);
  scene.flush();
  assert.equal(seen.length, 1, 'flush must deliver one batch');
  assert.ok(seen[0].ops.length >= 1);
  scene.flush();
  assert.equal(seen.length, 1, 'flush with nothing pending must not call back');
  scene.destroy();
});

/* ------------------------------------------------------------------ rendering + lifecycle */

test('the world paints every frame and survives a resize', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(10);
  const first = h.drawCalls.count;
  assert.ok(first > 100, `the scene must paint a real frame (only ${first} canvas calls)`);
  h.pump(10);
  assert.ok(h.drawCalls.count > first, 'painting must continue while running');
  scene.resize();
  h.pump(5);
  assert.ok(scene.state.tick > 0);
  scene.destroy();
});

test('hiding pauses the loop and showing resumes it without losing state', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(30);
  const tick = scene.state.tick;

  scene.hide();
  assert.equal(scene.paused, true);
  h.pump(30);
  assert.equal(scene.state.tick, tick, 'a hidden scene must not advance the world');

  scene.show();
  assert.equal(scene.paused, false);
  h.pump(30);
  assert.ok(scene.state.tick > tick, 'showing must resume the world');
  scene.destroy();
});

test('destroy stops the loop, unbinds input and is safe to call twice', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(10);
  scene.destroy();
  assert.equal(scene.running, false);
  assert.equal(h.pump(10), 0, 'no frames may survive destroy');
  scene.destroy();                 // must not throw
});

test('a scene without a canvas degrades to null instead of throwing', () => {
  const h = harness();
  h.nodeFor = () => null;
  h.doc.getElementById = () => null;
  const scene = Scene.create({ doc: h.doc, win: h.win, rules: R, map: M, camera: Camera, renderer: Renderer });
  assert.equal(scene, null);
});

test('create() refuses to build without its collaborators', () => {
  assert.throws(() => Scene.create({ doc: {}, win: {} }), /requires doc, win and rules/);
});

/* ------------------------------------------------------------------ the repair loop */

test('a machine failure reaches the player and can be fixed from the HUD', () => {
  // The full loop the incident exists to teach: the drill seizes, the player is told, and
  // pressing the machine button repairs it instead of trying (and failing) to start it.
  const { scene, h } = makeScene();
  start(h, scene);

  // Drive the scripted condition through the live scene.
  scene.state.bag.copper = 3;
  h.pump(2);
  const status = h.nodeFor('adv-status');
  assert.equal(scene.state.machines['drill-1'].broken, true, 'the drill seized');
  assert.match(status.textContent, /تعطّلت|عطل/, 'the player is told, not left guessing');

  // The command spacing guard rejects commands in the same tick; let time pass first.
  h.pump(5);
  const result = scene.command('machine', { machineId: 'drill-1', action: 'repair' });
  assert.equal(result.ok, true, 'repair is reachable through the scene command surface');
  assert.equal(scene.state.machines['drill-1'].broken, false);
  assert.equal(scene.state.machines['drill-1'].wear, 0, 'the repair reset the wear gauge');

  h.pump(1);
  assert.equal(status.dataset.tone, 'ok', 'the fix is confirmed positively');

  // The stale "it broke" entry must not re-announce over the confirmation.
  h.pump(40);
  assert.doesNotMatch(status.textContent, /تعطّلت/, 'the incident message does not come back');
  scene.destroy();
});

test('toggleMachine repairs a broken machine instead of asking it to start', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  // Put the miner next to the drill so the machine button targets it.
  const drill = M.MAP.machines.find((m) => m.id === 'drill-1');
  scene.state.player.x = drill.x + drill.w / 2 - scene.state.player.w / 2;
  scene.state.player.y = drill.y - scene.state.player.h;
  scene.state.machines['drill-1'].broken = true;
  scene.state.machines['drill-1'].status = 'broken';
  h.pump(3);

  h.fire(h.nodeFor('adv-btn-machine'), 'click');
  h.pump(2);
  assert.equal(scene.state.machines['drill-1'].broken, false,
    'one press repaired it rather than trying to start a broken machine');
  scene.destroy();
});

test('HUD hooks render real gold/energy/XP and collect button gates on warehouse stock', () => {
  let collected = 0;
  const { scene, h } = makeScene({
    gold: () => '8,250',
    energy: () => '950',
    xpPercent: () => 65,
    levelText: () => 'المستوى 12',
    onCollect: () => { collected += 1; },
  });
  start(h, scene);
  scene.refreshHud();
  assert.equal(h.nodeFor('adv-gold').textContent, '8,250');
  assert.equal(h.nodeFor('adv-energy').textContent, '950');
  assert.equal(h.nodeFor('adv-level').textContent, 'المستوى 12');
  assert.equal(h.nodeFor('adv-xp').textContent, '65%');
  assert.equal(h.nodeFor('adv-btn-collect').dataset.on, 'false');

  // Pressing collect while the warehouse is empty warns locally without hitting the network.
  h.fire(h.nodeFor('adv-btn-collect'), 'click');
  assert.equal(collected, 0);
  assert.match(h.nodeFor('adv-status').textContent, /المخزن فارغ/);

  // Once ore reaches the warehouse, the button lights up and dispatches onCollect.
  scene.state.warehouse.stored.copper = 4;
  scene.state.warehouse.total = 4;
  scene.refreshHud();
  assert.equal(h.nodeFor('adv-btn-collect').dataset.on, 'true');
  h.fire(h.nodeFor('adv-btn-collect'), 'click');
  assert.equal(collected, 1);
  scene.destroy();
});

test('P3-A operational sheets: Control Room, Repair Sheet (craft + dispatch), and Warehouse Sheet reflect live state', () => {
  let shipped = 0;
  const { scene, h } = makeScene({
    budget: () => ({ limit: 80, used: 12, remaining: 68 }),
    onCollect: () => { shipped += 1; },
  });
  start(h, scene);

  // Break the drill and verify Control Room alert + telemetry.
  scene.state.machines['drill-1'].broken = true;
  scene.state.machines['drill-1'].wear = R.DRILL_WEAR_LIMIT;
  scene.refreshHud();
  assert.equal(h.nodeFor('adv-control-badge').hidden, false);

  h.fire(h.nodeFor('adv-btn-control'), 'click');
  assert.equal(h.nodeFor('adv-control-sheet').hidden, false);
  assert.equal(scene.paused, true);
  // Phase 7: the world now carries both production lines, so the Control Room counts
  // every machine and reports the same ratio one broken drill produces.
  assert.match(h.nodeFor('adv-ctrl-machines').textContent, /^\d+\/\d+/);
  {
    const [fine, total] = h.nodeFor('adv-ctrl-machines').textContent.match(/^\d+\/\d+/)[0].split('/').map(Number);
    assert.equal(total, M.MAP.machines.filter((m) => m.kind !== 'warehouse').length,
      'every production machine in the world is counted (the warehouse has its own sheet)');
    assert.equal(total - fine, 1, 'exactly one machine is down');
  }
  assert.equal(h.nodeFor('adv-ctrl-alert').hidden, false);

  // Switch from Control Room to Repair Sheet, craft a spare part, and dispatch the mechanic.
  h.fire(h.nodeFor('adv-ctrl-open-repair'), 'click');
  assert.equal(h.nodeFor('adv-control-sheet').hidden, true);
  assert.equal(h.nodeFor('adv-repair-sheet').hidden, false);
  assert.match(h.nodeFor('adv-repair-durability-pct').textContent, /^0%$/);

  scene.state.parts = 0;
  scene.state.bag.copper = 2;
  scene.state.tick += 20;
  scene.openRepairSheet('drill-1');
  assert.equal(h.nodeFor('adv-craft-part').disabled, false);
  h.fire(h.nodeFor('adv-craft-part'), 'click');
  assert.equal(scene.state.parts, 1);
  assert.equal(scene.state.bag.copper, 0);

  scene.state.tick += 20;
  scene.openRepairSheet('drill-1');
  assert.equal(h.nodeFor('adv-repair-dispatch').disabled, false);
  h.fire(h.nodeFor('adv-repair-dispatch'), 'click');
  assert.equal(scene.state.crew['worker-4'].site, 'site-repair-drill');
  assert.equal(h.nodeFor('adv-repair-sheet').hidden, true);

  // Open Warehouse Sheet, check budget + stored ores, and ship.
  scene.state.warehouse.stored.copper = 6;
  scene.state.warehouse.stored.gold = 2;
  scene.state.warehouse.total = 8;
  h.fire(h.nodeFor('adv-btn-warehouse'), 'click');
  assert.equal(h.nodeFor('adv-warehouse-sheet').hidden, false);
  assert.equal(h.nodeFor('adv-silo-cap-text').textContent, `8 / ${scene.state.warehouse.capacity}`);
  assert.match(h.nodeFor('adv-silo-budget').textContent, /68/);
  assert.equal(h.nodeFor('adv-silo-ship').disabled, false);
  h.fire(h.nodeFor('adv-silo-ship'), 'click');
  assert.equal(shipped, 1);

  scene.destroy();
});



test('P3-B workshop recipes and energy telemetry: buttons bind to live state, alert surfaces no-energy', () => {
  const { scene, h } = makeScene({});
  start(h, scene);

  scene.state.parts = 0;
  scene.state.bag.copper = 0;
  scene.state.warehouse.stored.iron = 2;
  scene.state.warehouse.total = 2;
  scene.state.tick += 20;
  scene.openRepairSheet('drill-1');

  // Affordability is read from bag + silo per recipe, not from a single copper counter.
  assert.equal(h.nodeFor('adv-craft-part').disabled, true, 'no copper anywhere: copper recipe stays closed');
  assert.equal(h.nodeFor('adv-craft-part-iron').disabled, false, 'silo iron covers the iron recipe');
  assert.equal(h.nodeFor('adv-craft-part-gold').disabled, true, 'no gold: gold recipe stays closed');
  assert.match(h.nodeFor('adv-craft-part-iron').textContent, /٢ حديد/);

  h.fire(h.nodeFor('adv-craft-part-iron'), 'click');
  assert.equal(scene.state.parts, 1);
  assert.equal(scene.state.warehouse.stored.iron, 0, 'the silo is charged for the craft');
  assert.equal(scene.state.warehouse.total, 0);

  // The gold line yields two parts and draws from the bag.
  scene.state.bag.gold = 1;
  scene.state.tick += 20;
  scene.openRepairSheet('drill-1');
  assert.equal(h.nodeFor('adv-craft-part-gold').disabled, false);
  h.fire(h.nodeFor('adv-craft-part-gold'), 'click');
  assert.equal(scene.state.parts, 3, 'two gold parts on top of the iron one');
  assert.equal(scene.state.bag.gold, 0);

  // A machine blocked on energy raises the control-room alert with the reason.
  scene.state.machines['conveyor-1'].status = 'blocked';
  scene.state.machines['conveyor-1'].reason = 'no-energy';
  h.fire(h.nodeFor('adv-btn-control'), 'click');
  assert.equal(h.nodeFor('adv-ctrl-alert').hidden, false);
  assert.match(h.nodeFor('adv-ctrl-alert').textContent, /الطاقة/);

  scene.destroy();
});

test('P3-C robots: roster renders, dispatch flows through the sheet, maintenance surfaces', () => {
  const { scene, h } = makeScene({});
  start(h, scene);

  h.fire(h.nodeFor('adv-btn-assign'), 'click');
  assert.equal(h.nodeFor('adv-crew-sheet').hidden, false);

  // The sheet re-renders in place; always click the freshest listener for a row.
  const clickLatest = (key) => {
    const bag = h.registry.get(key) || [];
    assert.ok(bag.length, `expected a listener for ${key}`);
    bag[bag.length - 1]({ preventDefault() {}, target: {} });
  };

  // Robots render alongside the crew and are selectable.
  clickLatest('adv-robot-row-robot-1:click');
  assert.equal(h.nodeFor('adv-robot-actions').hidden, false);

  // The drill-assist takes the mining site; the haul site refused to it.
  clickLatest('adv-site-row-site-mine-a:click');
  assert.equal(scene.state.robots['robot-1'].site, 'site-mine-a');
  assert.equal(scene.state.robots['robot-1'].status, 'assigned');
  assert.equal(h.nodeFor('adv-crew-sheet').hidden, true, 'a successful dispatch closes the sheet');

  // Recall through the same sheet.
  scene.state.tick += 20;
  h.fire(h.nodeFor('adv-btn-assign'), 'click');
  clickLatest('adv-robot-row-robot-1:click');
  h.fire(h.nodeFor('adv-robot-recall'), 'click');
  assert.equal(scene.state.robots['robot-1'].returning, true);

  // A seized robot surfaces a maintenance warning in the control room.
  scene.state.robots['robot-2'].status = 'maintenance';
  h.fire(h.nodeFor('adv-btn-control'), 'click');
  assert.equal(h.nodeFor('adv-ctrl-alert').hidden, false);
  assert.match(h.nodeFor('adv-ctrl-alert').textContent, /روبوت/);

  scene.destroy();
});

test('the shared scene renders the Iron Mine mission and renamed machinery', () => {
  const { scene, h } = makeScene({ rules: IronRules, map: IronMap });
  assert.equal(scene.state.mapId, 'iron-mine');
  assert.equal(scene.state.mission.id, 'iron-1');

  scene.refreshHud();
  assert.equal(h.nodeFor('adv-quest-name').textContent, 'ثاني حمولة');

  scene.openRepairSheet();
  assert.equal(h.nodeFor('adv-repair-machine-name').textContent, 'المكبس الساحق');
  assert.equal(h.nodeFor('adv-repair-parts-count').textContent, '2 / 12 قطع');

  scene.state.machines['press-1'].buffer = 5;
  scene.openWarehouseSheet();
  assert.match(h.nodeFor('adv-silo-transit').textContent, /5 خامة/);
  scene.destroy();
});

test('world picker binds accessible open, close, refresh and mine selection actions', () => {
  const calls = [];
  const { scene, h } = makeScene({
    rules: IronRules,
    map: IronMap,
    renderWorldPicker: () => calls.push('render'),
    onWorldPickerOpen: () => calls.push('open'),
    onSelectMine: (id) => calls.push(id),
  });

  h.fire(h.nodeFor('adv-overlay-worlds'), 'click');
  assert.equal(h.nodeFor('adv-world-sheet').hidden, false);
  assert.equal(h.nodeFor('adv-worlds').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(calls, ['render', 'open']);

  h.fire(h.nodeFor('adv-world-iron'), 'click');
  assert.deepEqual(calls, ['render', 'open', 'iron']);
  h.fire(h.nodeFor('adv-world-close'), 'click');
  assert.equal(h.nodeFor('adv-world-sheet').hidden, true);
  assert.equal(h.nodeFor('adv-worlds').getAttribute('aria-expanded'), 'false');
  scene.destroy();
});

/* ------------------------------------------------------------------ the silo door */

// The bug this guards: `contextOf()` reported the warehouse both as `machine` and as
// `atWarehouse`, and `interact()` tested `machine` first. Pressing E (or the interact pad)
// standing on the silo door therefore opened the machine sheet — start/repair — and the
// bag never emptied. The mission's own step is "deliver 8 ore to the store", so the whole
// first layer stalled while every rules-level test kept passing.
test('pressing interact on the silo door unloads the bag instead of touching the machine', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(2);

  const warehouse = M.MAP.machines.find((m) => m.kind === 'warehouse');
  assert.ok(warehouse, 'the stone map has a warehouse machine');
  // Stand on the silo door with a loaded bag.
  const p = scene.state.player;
  p.x = warehouse.x + warehouse.w / 2 - p.w / 2;
  p.y = warehouse.y - p.h;
  p.grounded = true;
  scene.state.bag = { copper: 6 };
  const before = scene.state.warehouse.total;

  h.fire(h.doc, 'keydown', { code: 'KeyE', repeat: false });
  h.pump(1);

  assert.equal(scene.state.warehouse.total, before + 6, 'the six pieces reached the store');
  assert.deepEqual(scene.state.bag, { copper: 0 }, 'the bag was tipped');
  assert.equal(scene.state.mission.counters.delivered, 6, 'the delivery step counted them');
  scene.destroy();
});

test('the same press away from the door does not unload, and the machine console still works', () => {
  const { scene, h } = makeScene();
  start(h, scene);
  h.pump(2);
  const warehouse = M.MAP.machines.find((m) => m.kind === 'warehouse');
  const p = scene.state.player;
  // Two hundred pixels west of the door: neither the silo nor a machine.
  p.x = warehouse.x - 200;
  p.y = warehouse.y - p.h;
  p.grounded = true;
  scene.state.bag = { copper: 4 };
  h.fire(h.doc, 'keydown', { code: 'KeyE', repeat: false });
  h.pump(1);
  assert.equal(scene.state.warehouse.total, 0, 'nothing was delivered from a distance');
  assert.deepEqual(scene.state.bag, { copper: 4 });

  // …and standing at a real machine still toggles it (the fix must not swallow machines).
  const drill = M.MAP.machines.find((m) => m.kind !== 'warehouse');
  assert.ok(drill, 'the stone map has a drill');
  p.x = drill.x + drill.w / 2 - p.w / 2;
  p.y = drill.y - p.h;
  const machineBefore = JSON.stringify(scene.state.machines[drill.id]);
  h.fire(h.doc, 'keydown', { code: 'KeyE', repeat: false });
  h.pump(2);
  assert.notEqual(JSON.stringify(scene.state.machines[drill.id]), machineBefore,
    'a machine press still reaches the machine');
  scene.destroy();
});
