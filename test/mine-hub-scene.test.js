// مشهد عالم المنجم الحي (public/mine-hub-scene.js): يُختبر على DOM وهمي صغير وبمؤقتات محقونة.
// القاعدة التي تحرسها هذه الاختبارات: الملف عرضٌ وحركة فقط — لا اقتصاد ولا خادم ولا تخزين،
// وبميزانية عناصر محدودة لهواتف منخفضة الإمكانيات، وكل حالة تتعطل بأمان بلا استثناءات.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const HS = require('../public/mine-hub-scene.js');
const HW = require('../public/mine-hub-world.js');

// ---------- DOM وهمي ----------
function makeEnv() {
  const timers = [];
  let timerSeq = 0;
  const signs = ['surface', 'upper', 'main', 'deep'].map((id) => ({
    attrs: { 'data-depth-for': id }, textContent: 'old',
    getAttribute(k) { return this.attrs[k] || null; },
  }));
  const mkEl = () => {
    const el = {
      tagName: 'DIV', className: '', innerHTML: '', dataset: {}, attrs: {}, removed: false, children: [],
      setAttribute(k, v) { this.attrs[k] = v; if (k === 'data-live') this.dataset.live = v; },
      querySelectorAll(sel) { return sel === '[data-depth-for]' ? signs : []; },
      remove() { this.removed = true; },
    };
    return el;
  };
  const container = {
    children: [], firstChild: null, mountedScene: null,
    insertBefore(el, ref) {
      this.children.unshift(el);
      this.firstChild = this.children[0];
      if (el.className === 'mhw-scene') this.mountedScene = el;
      return el;
    },
    querySelector(sel) { return sel === '.mhw-scene' ? this.mountedScene : null; },
  };
  const doc = {
    createElement: () => mkEl(),
    getElementById: () => null,
  };
  const env = {
    doc, container, signs, timers,
    options: {
      document: doc,
      setTimeout(fn, ms) { const id = ++timerSeq; timers.push({ id, fn, ms }); return id; },
      clearTimeout(id) { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    },
    // يشغّل المؤقتات المستحقة بالترتيب الزمني (يحاكي مرور الوقت دون انتظار حقيقي)
    runTimers(maxMs = 100000) {
      let ran = 0;
      const sorted = [...timers].sort((a, b) => a.ms - b.ms);
      for (const t of sorted) { if (t.ms <= maxMs && timers.includes(t)) { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); t.fn(); ran++; } }
      return ran;
    },
    pending(ms) { return timers.filter((t) => t.ms <= ms).length; },
  };
  return env;
}

test('create without a document degrades to no-ops instead of throwing', () => {
  const scene = HS.create({ document: null });
  assert.equal(scene.mounted, false);
  assert.equal(scene.mount(null), null);
  assert.equal(scene.update(null), false);
  assert.equal(scene.pulse('break'), false);
  assert.equal(scene.setLive(true), false);
  assert.equal(scene.snapshot(), null);
  assert.equal(scene.dispose(), true, 'disposing an unmounted scene is harmless');
});

test('mount inserts exactly one scene layer as the first child and stamps its identity', () => {
  const env = makeEnv();
  const scene = HS.create(env.options);
  const el = scene.mount(env.container);
  assert.ok(el, 'the layer is created');
  assert.equal(scene.mounted, true);
  assert.equal(el.className, 'mhw-scene');
  assert.equal(el.attrs['aria-hidden'], 'true', 'the scene is decoration for assistive tech');
  assert.equal(el.dataset.live, '1', 'it starts live; the game pauses it when the tab hides');
  assert.equal(env.container.firstChild, el, 'it sits behind the machinery set and the miner');
  assert.equal(scene.mount(env.container), null, 'a second mount is refused');
  assert.equal(scene.snapshot().live, '1');
});

test('the template paints every world layer with a bounded element budget', () => {
  const t = HS.template();
  for (const cls of ['mhw-sky', 'mhw-mountain', 'mhw-portal', 'mhw-headframe', 'mhw-yard-rail', 'mhw-cart-yard',
    'mhw-strata-a', 'mhw-strata-b', 'mhw-level-upper', 'mhw-level-main', 'mhw-level-deep',
    'mhw-tunnel-wall', 'mhw-lamp', 'mhw-rail', 'mhw-ladder', 'mhw-depth-sign',
    'mhw-face', 'mhw-face-recess', 'mhw-face-vein', 'mhw-face-beam',
    'mhw-cart-run', 'mhw-drill-rig', 'mhw-conveyor', 'mhw-storage',
    'mhw-shaft', 'mhw-cage', 'mhw-worker', 'mhw-robot', 'mhw-steam', 'mhw-dust', 'mhw-vignette']) {
    assert.ok(t.includes(cls), `the template paints .${cls}`);
  }
  const tags = (t.match(/<[a-z]/g) || []).length;
  assert.ok(tags > 20 && tags <= 95, `the element budget stays phone-friendly (${tags} elements, only ~20 of them animate)`);
  assert.doesNotMatch(t, /<(script|img|canvas|iframe|video|audio)\b/i, 'pure CSS art: no images, no extra canvases, no media');
  assert.doesNotMatch(t, /\son[a-z]+\s*=/i, 'no inline event handlers');
  assert.equal(HS.template(), t, 'the template is a stable string');
});

test('update maps a derived plan onto the scene datasets and the depth signs', () => {
  const env = makeEnv();
  const scene = HS.create(env.options);
  scene.mount(env.container);
  const plan = HW.deriveWorldState({
    mineIndex: 3, floor: 'upper', mode: 'mine', breaks: 2,
    machinery: { drill: true, conveyor: true, worker: true },
    crew: { bot: 5, rig: 2, robot: 1 }, quality: 'high', reducedMotion: false,
  });
  assert.equal(scene.update(plan), true);
  const snap = scene.snapshot();
  assert.equal(snap.mine, 'crystal');
  assert.equal(snap.floor, 'upper');
  assert.equal(snap.cage, 'upper', 'the cage waits at the floor the miner actually works');
  assert.equal(snap.mode, 'mine');
  assert.equal(snap.quality, 'high');
  assert.equal(snap.motion, 'on');
  assert.equal(snap.drill, 'on');
  assert.equal(snap.conveyor, 'on');
  assert.equal(snap.worker, 'assigned');
  assert.equal(snap.shift, 'on');
  assert.equal(snap.workers, '5');
  assert.equal(snap.robot, '1');
  assert.equal(snap.fxDust, '1');
  assert.equal(snap.fxSparks, '1');
  assert.equal(snap.fxCart, '1');
  const texts = env.signs.map((s) => s.textContent);
  assert.ok(texts[0].startsWith('مدخل المنجم'), 'the surface sign names the entrance');
  assert.ok(texts[2].includes('720 م'), `the extraction sign carries the crystal mine depth (${texts[2]})`);
  assert.ok(texts[3].includes('البئر العميقة'), 'the deep shaft sign stays');
  // جودة منخفضة وتقلييل حركة ينعكسان كما هي
  scene.update(HW.deriveWorldState({ mineIndex: 0, quality: 'low', reducedMotion: true }));
  assert.equal(scene.snapshot().quality, 'low');
  assert.equal(scene.snapshot().motion, 'off');
  assert.equal(scene.snapshot().cage, 'lower', 'back at the extraction floor the cage rides down with the plan');
  assert.equal(scene.snapshot().fxDust, '0');
  assert.equal(scene.snapshot().fxSparks, '0');
  assert.equal(scene.snapshot().drill, 'off', 'machine truth resets with the plan');
  // مدخلات معادية لا تكسر الطبقة
  assert.equal(scene.update(null), false);
  assert.doesNotThrow(() => scene.update({ levels: 'nope', machines: 5, crew: null }));
  assert.equal(scene.snapshot().mine, 'stone', 'a junk plan falls back to safe defaults');
});

test('pulse replays the break flash and never leaks timers', () => {
  const env = makeEnv();
  const scene = HS.create(env.options);
  scene.mount(env.container);
  assert.equal(scene.pulse('break'), true);
  assert.equal(scene.snapshot().pulse, '', 'the attribute clears first so the CSS animation restarts');
  assert.equal(env.pending(30), 1, 'one timer is armed for the retrigger');
  env.runTimers(30);
  assert.equal(scene.snapshot().pulse, 'break');
  assert.equal(env.pending(HS.PULSE_BREAK_MS + 10), 1, 'a clear timer is armed');
  env.runTimers(HS.PULSE_BREAK_MS + 10);
  assert.equal(scene.snapshot().pulse, '', 'the flash clears itself');
  assert.equal(env.timers.length, 0, 'no timer leaks after the flash');
  // نبضتان متتاليتان: المؤقت القديم يُلغى ولا يبقى إلا واحد
  scene.pulse('break');
  scene.pulse('arrival');
  assert.equal(env.timers.length, 1);
  env.runTimers(30);
  assert.equal(scene.snapshot().pulse, 'arrival');
  scene.pulse('climb');
  env.runTimers(30);
  assert.equal(scene.snapshot().pulse, 'climb', 'a floor change pulses the shaft like any other event');
  scene.dispose();
  assert.equal(env.timers.length, 0, 'disposing cancels pending flash timers');
});

test('setLive pauses and resumes the whole scene, and dispose cleans up', () => {
  const env = makeEnv();
  const scene = HS.create(env.options);
  scene.mount(env.container);
  assert.equal(scene.setLive(false), true);
  assert.equal(scene.snapshot().live, '0');
  assert.equal(scene.setLive(true), true);
  assert.equal(scene.snapshot().live, '1');
  // المرحلة 2: وسم البئر المشغول — السلم أو المصعد، وأي قيمة أخرى تطفئه
  assert.equal(scene.setClimb('ladder'), true);
  assert.deepEqual([scene.snapshot().climbing, scene.snapshot().shaft], ['1', 'ladder']);
  assert.equal(scene.setClimb('lift'), true);
  assert.deepEqual([scene.snapshot().climbing, scene.snapshot().shaft], ['1', 'lift']);
  assert.equal(scene.setClimb('nonsense'), true);
  assert.deepEqual([scene.snapshot().climbing, scene.snapshot().shaft], ['0', ''], 'an unknown shaft clears the highlight');
  assert.equal(scene.dispose(), true);
  assert.equal(scene.mounted, false);
  assert.equal(env.container.mountedScene.removed, true, 'the layer is detached from the page');
  assert.equal(scene.snapshot(), null);
  assert.equal(scene.update(HW.deriveWorldState({})), false, 'operations after dispose are no-ops');
  assert.equal(scene.pulse('break'), false);
  assert.equal(scene.setLive(true), false);
  assert.equal(scene.setClimb('lift'), false);
});

test('the scene and the world model stay display-only: no network, no storage, no economy hooks', () => {
  for (const file of ['public/mine-hub-scene.js', 'public/mine-hub-world.js']) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    for (const banned of [/\bfetch\b/, /XMLHttpRequest/, /\bWebSocket\b/, /sendBeacon/, /localStorage/, /sessionStorage/, /\/api\//, /handleMine/, /buyUpgrade/, /setInterval/, /\bMineWorld\b/]) {
      assert.doesNotMatch(code, banned, `${file} must not reference ${banned}`);
    }
  }
  // dig-site يبقى القناة الوحيدة: يمرر الحالة الحقيقية إلى الخطة ولا شيء غير ذلك
  const dig = read('public', 'dig-site.js');
  assert.match(dig, /MineHubWorld\.deriveWorldState\(/);
  assert.match(dig, /hubScene\.update\(plan\)/);
});
