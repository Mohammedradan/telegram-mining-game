// The renderer's contract: it must paint a full frame from state alone, never mutate the
// simulation, cull off-screen work, and degrade to a drawable cave when art cannot load.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Renderer = require('../public/adventure/adventure-renderer');
const R = require('../public/adventure/stone-mine-rules');
const M = require('../public/adventure/stone-mine-map');

/** A canvas 2D context stand-in that records what was asked of it. */
function fakeContext() {
  const ops = {};
  const target = {};
  const ctx = new Proxy(target, {
    get(state, key) {
      if (key === 'canvas') return { width: 800, height: 450 };
      if (key === 'measureText') return () => ({ width: 120 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (typeof key === 'string' && !(key in state)) return (...args) => { ops[key] = (ops[key] || 0) + 1; return args; };
      return state[key];
    },
    set(state, key, value) { state[key] = value; return true; },
  });
  return { ctx, ops };
}

function frame(overrides) {
  return Object.assign({
    state: R.freshState(),
    map: M,
    camera: { x: 600, y: 200 },
    view: { w: 800, h: 450 },
    assets: { get: () => null, load() {}, progress: 0, ready: false },
    backdrop: null,
    quality: 'high',
    reduced: false,
    time: 1234,
    prompt: null,
  }, overrides);
}

test('a frame is painted and balanced (every save is restored)', () => {
  const { ctx, ops } = fakeContext();
  Renderer.draw(ctx, frame());
  assert.ok(ops.clearRect >= 1, 'the frame starts clean');
  assert.ok(ops.fillRect > 20, 'floors, ore and machines are painted');
  assert.equal(ops.save, ops.restore, 'the transform stack is balanced');
  assert.ok(ops.translate >= 1, 'the world is drawn through the camera');
});

test('drawing never mutates the simulation', () => {
  const state = R.freshState();
  const before = JSON.stringify(R.snapshotOf(state));
  const { ctx } = fakeContext();
  Renderer.draw(ctx, frame({ state }));
  Renderer.draw(ctx, frame({ state, reduced: true, quality: 'low' }));
  Renderer.draw(ctx, frame({ state, prompt: { x: 900, y: 280, glyph: '⛏' } }));
  assert.equal(JSON.stringify(R.snapshotOf(state)), before, 'rendering is read-only');
});

test('off-screen work is culled', () => {
  const near = fakeContext();
  Renderer.draw(near.ctx, frame({ camera: { x: 700, y: 200 } }));
  const far = fakeContext();
  Renderer.draw(far.ctx, frame({ camera: { x: 3000, y: 900 } }));
  // Both paint the same floor and cave, but the far camera has fewer world objects in view.
  assert.ok(far.ops.fillRect > 0);
  assert.notEqual(near.ops.fillRect, far.ops.fillRect, 'culling changes how much is drawn');
});

test('missing art degrades to vectors instead of throwing', () => {
  const { ctx, ops } = fakeContext();
  assert.doesNotThrow(() => Renderer.draw(ctx, frame({ assets: { get: () => null, load() {}, progress: 0, ready: false } })));
  assert.ok(ops.fill > 0, 'the vector fallback still draws the miner and the veins');

  const withArt = fakeContext();
  const sprite = { width: 1104, height: 800 };
  assert.doesNotThrow(() => Renderer.draw(withArt.ctx, frame({
    assets: { get: () => sprite, load() {}, progress: 1, ready: true },
  })));
});

test('reduced motion and low quality remove ambient motion, not gameplay cues', () => {
  const full = fakeContext();
  Renderer.draw(full.ctx, frame());
  const calm = fakeContext();
  Renderer.draw(calm.ctx, frame({ reduced: true, quality: 'low' }));
  assert.ok(calm.ops.arc > 0, 'the vein pips and machine status lights are still drawn');
  assert.ok(calm.ops.fillRect > 0);
  // The vignette/lamp pass is the expensive ambient work; it must not run on low quality.
  assert.ok(full.ops.fillRect >= calm.ops.fillRect);
});

test('the world renders at every supported viewport without throwing', () => {
  const viewports = [[320, 568], [360, 640], [390, 844], [640, 360], [844, 390], [1280, 800], [1920, 1080]];
  for (const [w, h] of viewports) {
    const { ctx, ops } = fakeContext();
    assert.doesNotThrow(() => Renderer.draw(ctx, frame({ view: { w, h }, camera: { x: 0, y: 0 } })), `${w}x${h} must render`);
    assert.equal(ops.save, ops.restore, `${w}x${h} leaves a balanced stack`);
  }
});

test('the renderer knows the sprite sheets the game actually ships', () => {
  // Guards against a rename that would silently blank the miner.
  for (const [, src] of Object.entries(Renderer.ASSET)) {
    assert.match(src, /^\/assets\/cave\//, `${src} must live in the cave asset folder`);
  }
  assert.equal(Object.keys(Renderer.HERO_POSE).length, 6, 'the hero sheet has six poses');
  // 3 columns x 2 rows: every pose must address a real cell.
  for (const [col, row] of Object.values(Renderer.HERO_POSE)) {
    assert.ok(col >= 0 && col < 3, 'hero column in range');
    assert.ok(row >= 0 && row < 2, 'hero row in range');
  }
});

test('shaft markers paint as open air, not as slabs of rock', () => {
  // `lift-shaft` and `drop-shaft` are drawing markers with no collision body. They once fell
  // through drawPlatform's final branch and painted a 130x140 block of rock strata straight
  // across the shaft mouth, underneath the lift cabin — the player boarded the lift through
  // a wall of stone. Rock strata is recognisable by its 3px lit top edge.
  const shafts = M.MAP.platforms.filter((p) => p.kind === 'lift-shaft' || p.kind === 'drop-shaft');
  assert.ok(shafts.length >= 2, 'the map ships both shaft markers');

  for (const shaft of shafts) {
    const { ctx, ops } = fakeContext();
    const fills = [];
    const grad = () => ({ addColorStop() {} });
    const probe = new Proxy({}, {
      get(_t, key) {
        if (key === 'canvas') return { width: 1400, height: 800 };
        if (key === 'measureText') return () => ({ width: 80 });
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return grad;
        return (...args) => { if (key === 'fillRect') fills.push(args); };
      },
      set() { return true; },
    });
    // Frame *this* shaft: the map is 3400 wide and the renderer culls off-screen work,
    // so a fixed camera would only ever see the lift and call the drop-shaft missing.
    Renderer.draw(probe, frame({
      view: { w: 600, h: 700 },
      camera: { x: shaft.x - 200, y: Math.max(0, shaft.y - 200) },
    }));

    const atMouth = fills.filter((a) => a[0] === shaft.x && a[1] === shaft.y);
    assert.equal(atMouth.length, 1, `${shaft.kind} must paint one opening, got ${atMouth.length}`);
    assert.equal(atMouth[0][3], shaft.h, 'the opening fills the marker height');
    const rockStrip = atMouth.filter((a) => a[3] === 3);
    assert.equal(rockStrip.length, 0, `${shaft.kind} mouth must not carry the rock top-edge strip`);

    // The build around the opening must still be drawn, or it reads as a hole in the map.
    const rim = fills.filter((a) => a[3] === 6 && a[2] === shaft.w + 10);
    assert.equal(rim.length, 1, `${shaft.kind} needs a steel lip above the opening`);
    assert.equal(ops.save, ops.restore);
  }
});

// ---------- Phase 3: ambient life — particles, role tools, foreground depth ----------

function cameraOn(spec, pad = 220) {
  return { x: spec.x - pad, y: Math.max(0, spec.y - spec.h - pad) };
}

test('machine ambience follows the authoritative status: working sparks, broken smoke, off silence', () => {
  const state = R.freshState();
  const drillSpec = M.MAP.machines.find((m) => m.kind === 'drill');
  const convSpec = M.MAP.machines.find((m) => m.kind === 'conveyor');
  const view = { w: 800, h: 600 };

  const drillOff = fakeContext();
  Renderer.draw(drillOff.ctx, frame({ state, camera: cameraOn(drillSpec), view }));
  state.machines[drillSpec.id].status = 'working';
  const drillOn = fakeContext();
  Renderer.draw(drillOn.ctx, frame({ state, camera: cameraOn(drillSpec), view }));
  assert.ok(drillOn.ops.stroke > drillOff.ops.stroke, 'a working drill throws spark strokes');
  assert.ok(drillOn.ops.arc > drillOff.ops.arc, 'a working drill puffs dust arcs');

  state.machines[drillSpec.id].status = 'off';
  state.machines[drillSpec.id].broken = true;
  state.machines[drillSpec.id].status = 'broken';
  const drillBroken = fakeContext();
  Renderer.draw(drillBroken.ctx, frame({ state, camera: cameraOn(drillSpec), view }));
  assert.ok(drillBroken.ops.arc >= drillOff.ops.arc + 3, 'a broken machine emits smoke puffs');

  // The conveyor only drifts motes while its belt actually runs.
  const convOff = fakeContext();
  Renderer.draw(convOff.ctx, frame({ state: R.freshState(), camera: cameraOn(convSpec), view }));
  const convState = R.freshState();
  convState.machines[convSpec.id].status = 'working';
  const convOn = fakeContext();
  Renderer.draw(convOn.ctx, frame({ state: convState, camera: cameraOn(convSpec), view }));
  assert.ok(convOn.ops.arc > convOff.ops.arc, 'a running conveyor sheds dust motes');
});

test('low quality and reduced motion silence the particle pass but keep the machines', () => {
  const state = R.freshState();
  const drillSpec = M.MAP.machines.find((m) => m.kind === 'drill');
  state.machines[drillSpec.id].status = 'working';
  const view = { w: 800, h: 600 };
  const fx = fakeContext();
  Renderer.draw(fx.ctx, frame({ state, camera: cameraOn(drillSpec), view }));
  const calm = fakeContext();
  Renderer.draw(calm.ctx, frame({ state, camera: cameraOn(drillSpec), view, quality: 'low', reduced: true }));
  assert.ok(fx.ops.arc > calm.ops.arc, 'particles are ambient work that low quality skips');
  assert.ok(calm.ops.fillRect > 0, 'the machine body itself still paints');
});

test('crew workers wear their role: tint band plus a tool glyph while working', () => {
  const state = R.freshState();
  const view = { w: 900, h: 600 };
  const crewIds = Object.keys(state.crew);
  assert.ok(crewIds.length >= 4, 'the map ships a full crew');
  // Park the camera on the crew spawn cluster.
  const xs = crewIds.map((id) => state.crew[id].x);
  const cam = { x: Math.min(...xs) - 120, y: Math.max(0, Math.min(...crewIds.map((id) => state.crew[id].y)) - 160) };

  const idle = fakeContext();
  Renderer.draw(idle.ctx, frame({ state, camera: cam, view }));
  for (const id of crewIds) { state.crew[id].status = 'working'; state.crew[id].role = ['miner', 'hauler', 'operator', 'mechanic'][crewIds.indexOf(id) % 4]; }
  const working = fakeContext();
  Renderer.draw(working.ctx, frame({ state, camera: cam, view }));
  assert.ok(working.ops.fillRect > idle.ops.fillRect, 'working tools paint extra marks');
  assert.ok(working.ops.arc >= idle.ops.arc, 'status rings stay colour-coded per role state');

  // Every supported role renders without throwing, including an unknown fallback.
  for (const role of ['miner', 'hauler', 'operator', 'mechanic', 'unknown-role']) {
    const probe = R.freshState();
    probe.crew[crewIds[0]].status = 'working';
    probe.crew[crewIds[0]].role = role;
    assert.doesNotThrow(() => Renderer.draw(fakeContext().ctx, frame({ state: probe, camera: cam, view })));
  }
});

test('the foreground lip and vignette are screen-space depth, skipped on low quality', () => {
  const view = { w: 800, h: 600 };
  const high = fakeContext();
  Renderer.draw(high.ctx, frame({ view }));
  const low = fakeContext();
  Renderer.draw(low.ctx, frame({ view, quality: 'low' }));
  // The foreground silhouette is a run of lineTo teeth plus fills; low quality skips it.
  assert.ok(high.ops.lineTo > low.ops.lineTo, 'the foreground lip paints extra silhouette geometry at high quality');
  assert.ok(high.ops.fillRect >= low.ops.fillRect, 'the vignette and lip rim add screen-space fills');
});
