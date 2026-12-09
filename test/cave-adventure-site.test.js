// مغامرة الكهف داخل موقع الحفر (public/dig-site.js + public/cave-adventure.js) على DOM وهمي حتمي.
// القاعدة التي تحرسها هذه الاختبارات: الطبقة تُفعَّل بنداء صريح (enableCaveAdventure) فلا تتغير
// سلوكيات اللعب الكلاسيكية، ولا شيء فيها يلمس الاقتصاد — المكافأة تُبلَّغ إلى الصفحة عبر onEvent.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const modulePath = require.resolve('../public/dig-site');
const fresh = () => { delete require.cache[modulePath]; return require(modulePath); };
const seeded = (seed = 21) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const types = (events) => events.map((e) => e.type);
const ids = (events, type) => events.filter((e) => e.type === type).map((e) => e.id);

function makeEnv({ w = 400, h = 300, rng = seeded(21), storage = new Map() } = {}) {
  const calls = { raf: [], fx: [], errors: [] };
  const doc = { handlers: {}, hidden: false };
  const classList = (initial = []) => {
    const set = new Set(initial);
    return { add: (c) => set.add(c), remove: (c) => set.delete(c), toggle: (c, on) => { if (on === undefined ? !set.has(c) : on) set.add(c); else set.delete(c); }, contains: (c) => set.has(c), has: (c) => set.has(c) };
  };
  const mkEl = (id, props = {}) => ({
    id, tagName: 'DIV', style: { setProperty(k, v) { this[k] = v; } }, dataset: {}, hidden: false, children: [], handlers: {}, attrs: {}, captured: [],
    offsetWidth: 0, offsetHeight: 0, clientWidth: 0, clientHeight: 0, classList: classList(),
    addEventListener(type, fn) { this.handlers[type] = fn; }, removeEventListener(type) { delete this.handlers[type]; },
    setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; }, remove() { this.removed = true; },
    setPointerCapture(id2) { this.captured.push(id2); }, animate() { const a = {}; this.animations = (this.animations || 0) + 1; return a; },
    getBoundingClientRect() { return { left: 0, top: 0, width: this.offsetWidth, height: this.offsetHeight }; },
    ...props,
  });
  const el = {
    tab: mkEl('tab-mining', { classList: classList(['active']) }),
    root: mkEl('ck-stage'),
    world: mkEl('ck-world', { clientWidth: w, clientHeight: h, getBoundingClientRect: () => ({ left: 10, top: 100, width: w, height: h }) }),
    miner: mkEl('ck-miner', { offsetWidth: 140, offsetHeight: 152 }),
    rockBtn: mkEl('mine-btn', { tagName: 'BUTTON', offsetWidth: 130, offsetHeight: 117 }),
    ore: mkEl('ck-ore'),
    bob: mkEl('bob'),
    hp: mkEl('ck-rockhp'),
    hpFill: mkEl('hpfill'),
    pad: mkEl('ck-pad', { offsetWidth: 96, offsetHeight: 96, getBoundingClientRect: () => ({ left: 16, top: 400, width: 96, height: 96 }) }),
    stick: mkEl('ck-stick'),
    dig: mkEl('ck-dig', { tagName: 'BUTTON', offsetWidth: 78, offsetHeight: 78 }),
    sheet: mkEl('ck-sheet', { hidden: true }),
  };
  const byId = { 'tab-mining': el.tab, 'ck-stage': el.root, 'ck-world': el.world, 'ck-miner': el.miner, 'mine-btn': el.rockBtn, 'ck-ore': el.ore, 'ck-rockhp': el.hp, 'ck-pad': el.pad, 'ck-stick': el.stick, 'ck-dig': el.dig, 'ck-sheet': el.sheet };
  const bySel = { '#mine-btn .ck-bob': el.bob, '#ck-rockhp i': el.hpFill };
  doc.getElementById = (id) => byId[id] || null;
  doc.querySelector = (sel) => bySel[sel] || null;
  doc.createElement = () => mkEl('made');
  doc.addEventListener = (type, fn) => { (doc.handlers[type] = doc.handlers[type] || []).push(fn); };
  doc.body = mkEl('body');
  const win = { handlers: {} };
  const fxObj = { active: true, burst: (...a) => calls.fx.push(['burst', ...a]), cue: (...a) => calls.fx.push(['cue', ...a]), touched: () => calls.fx.push(['touched']) };
  const saved = {};
  const globals = {
    document: doc, ClickerFX: fxObj,
    localStorage: { getItem(key) { return storage.has(key) ? storage.get(key) : null; }, setItem(key, value) { storage.set(key, String(value)); } },
    requestAnimationFrame: (fn) => { calls.raf.push(fn); return calls.raf.length; }, cancelAnimationFrame: () => {},
    addEventListener: (type, fn) => { (win.handlers[type] = win.handlers[type] || []).push(fn); },
    removeEventListener: (type, fn) => { (win.handlers[type] = (win.handlers[type] || []).filter((f) => f !== fn)); },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    // الأخطاء التي يبتلعها غلاف safe() في المتحكم تظهر هنا: أي استثناء داخل مغامرة الكهف يُفشل الاختبار
    console: { error: (...a) => calls.errors.push(a.join(' ')), warn() {}, log() {}, info() {}, debug() {} },
  };
  const install = () => { for (const [k, v] of Object.entries(globals)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); } };
  const restore = () => { for (const k of Object.keys(globals)) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; } };
  const fire = (target, type, ev) => { const e = { preventDefault() { this.prevented = true; }, ...ev }; for (const fn of target.handlers[type] || []) fn(e); return e; };
  return {
    el, calls, doc, win, install, restore, rng,
    key: (type, code, extra = {}) => fire(doc, type, { code, target: { tagName: 'BODY' }, ...extra }),
  };
}

function withCave(opts, body) {
  const env = makeEnv(opts);
  env.install();
  try {
    const ds = fresh();
    const swings = [], haptics = [], events = [];
    const ok = ds.init({ swing: (x, y) => { swings.push([x, y]); return true; }, haptic: (t) => haptics.push(t), rng: env.rng });
    const enable = (o = {}) => ds.enableCaveAdventure({ onEvent: (ev) => events.push(...ev), ...o });
    let run;
    try { run = body({ env, ds, swings, haptics, events, ok, enable }); }
    catch (err) { err.message += '\nswallowed by the controller: ' + JSON.stringify(env.calls.errors); throw err; }
    assert.deepEqual(env.calls.errors, [], 'the controller swallowed no exception');
    return run;
  } finally { env.restore(); }
}
const layer = (env) => env.el.world.children.find((c) => c.className === 'ck-cave-adventure');
const chest = (env, slot) => layer(env).children.find((c) => c.className === 'ck-chest' && c.dataset.slot === slot);

test('the adventure layer is opt-in: nothing exists before enableCaveAdventure, and enabling builds the HUD, chests and map', () => {
  withCave({}, ({ env, ds, ok, enable, events }) => {
    assert.equal(ok, true);
    assert.equal(ds.inspect().cave, null, 'the classic cave is untouched');
    assert.equal(layer(env), undefined);
    assert.equal(enable({}), true);
    assert.deepEqual(types(events), ['mine'], 'entering the current mine is announced once');
    const view = layer(env);
    assert.ok(view, 'the adventure layer is mounted in the world');
    assert.equal(view.children.filter((c) => c.className === 'ck-chest').length, 3);
    const info = ds.inspect().cave;
    assert.deepEqual([info.mine, info.hearts, info.stats.rocks], [0, 3, 0]);
    assert.equal(info.quest.id, 'q-first-chest');
    assert.equal(info.map.length, 6);
    assert.deepEqual(info.map.map((m) => m.at), ['here', 'locked', 'locked', 'locked', 'locked', 'locked']);
    const hud = view.children.find((c) => c.className === 'ck-cave-hud');
    const hearts = hud.children.find((c) => c.className === 'ck-cave-hearts');
    assert.ok(!hearts.textContent, 'the hearts are drawn shapes, not pictographic text');
    assert.deepEqual(hearts.children.map((c) => c.dataset.on), ['true', 'true', 'true']);
    assert.equal(hud.children.find((c) => c.className === 'ck-cave-quest').children[0].textContent, 'أول كنز');
    assert.deepEqual([chest(env, 'u').hidden, chest(env, 'l').hidden, chest(env, 's').hidden], [false, false, true], 'the hidden chest stays hidden until it is revealed');
    assert.deepEqual([chest(env, 'u').dataset.opened, chest(env, 'l').dataset.locked], ['false', 'false']);
    const map = hud.children.find((c) => c.className === 'ck-cave-map');
    assert.equal(map.children[1].children.length, 6, 'one travel button per mine');
    assert.deepEqual(map.children[1].children.map((b) => b.disabled), [true, true, true, true, true, true], 'only the current mine is reached at first');
  });
});

test('the idle miner never collects: a chest at his feet stays shut until the player drives him', () => {
  withCave({}, ({ ds, swings, events, enable }) => {
    enable();
    events.length = 0;
    // Where a fresh miner stands (0.26, 0.8) is inside the reach of the lower chest of the first mine (0.36, 0.8).
    ds.debug.place({ x: 0.26, y: 0.8 }, { x: 0.68, y: 0.76 });
    ds.debug.step(0.05, 60);
    assert.deepEqual(events.filter((e) => e.type === 'chest' || e.type === 'quest'), [], 'loading the screen or standing there pays nothing');
    assert.equal(ds.inspect().cave.stats.chests, 0);
    assert.equal(swings.length, 0);
    ds.debug.setStick(1, 0);                 // the first thing the player does
    ds.debug.step(0.05, 2);
    ds.debug.setStick(0, 0);
    assert.deepEqual(events.map((e) => [e.type, e.id]), [['chest', 'chest-stone-l'], ['quest', 'q-first-chest']], 'the chest opens on the player\'s first move');
  });
});

test('digging counts as driving: a vault that unlocks under the pick opens without another step', () => {
  withCave({}, ({ ds, events, enable }) => {
    enable();
    ds.debug.setMineProgress(2, 0, 2);
    events.length = 0;
    ds.debug.place({ x: 0.3, y: 0.8 });
    ds.debug.setDig(true);
    let guard = 0;
    while (ds.inspect().cave.guardian.alive && guard++ < 600) ds.debug.step(0.05);
    ds.debug.setDig(false);
    const vault = ds.CaveAdventure.chests(ds.inspect().cave, ds.inspect().rock).find((c) => c.id === 'chest-gold-l');
    ds.debug.place({ x: vault.x, y: vault.y });
    ds.debug.step(0.05, 6);
    assert.ok(events.some((e) => e.type === 'chest' && e.id === 'chest-gold-l'), 'the vault opens once the guardian is down, with no stick input');
  });
});

test('walking up to a chest opens it, reports the reward to the page, and never charges a swing', () => {
  withCave({}, ({ env, ds, swings, haptics, events, enable }) => {
    enable();
    events.length = 0;
    ds.debug.place({ x: 0.2, y: 0.8 }, { x: 0.68, y: 0.76 });
    ds.debug.setStick(1, 0);
    for (let i = 0; i < 60 && !events.length; i++) ds.debug.step(0.05);
    ds.debug.setStick(0, 0);
    ds.debug.step(0.05, 2);
    assert.ok(ds.inspect().miner.x < 0.4, 'he stopped before reaching the vein');
    assert.equal(swings.length, 0, 'the miner only walked to the chest');
    assert.deepEqual(events.map((e) => [e.type, e.id]), [['chest', 'chest-stone-l'], ['quest', 'q-first-chest']]);
    assert.equal(events[0].reward, ds.CaveAdventure.REWARDS['chest-stone-l'].gold);
    assert.equal(chest(env, 'l').dataset.opened, 'true');
    assert.ok(haptics.includes('success'));
    assert.equal(ds.inspect().cave.stats.chests, 1);
    const before = events.length;
    ds.debug.setStick(-1, 0);
    ds.debug.step(0.05, 10);
    ds.debug.setStick(1, 0);
    ds.debug.step(0.05, 30);
    assert.equal(events.length, before, 'an opened chest pays nothing again');
  });
});

test('a chest on the gallery needs a shaft: the miner climbs the ladder and walks along the gallery to it', () => {
  withCave({}, ({ ds, swings, events, enable }) => {
    enable();
    events.length = 0;
    ds.debug.place({ x: 0.3, y: 0.8 }, { x: 0.68, y: 0.76 });
    ds.debug.setStick(-1, -1);                // يمشي إلى السلم (0.14) ويصعد
    ds.debug.step(0.05, 60);
    assert.equal(ds.inspect().mine.floor, 'upper');
    ds.debug.setStick(1, 0);                  // ثم يمشي يميناً على الممر العلوي
    ds.debug.step(0.05, 120);
    assert.ok(events.some((e) => e.type === 'chest' && e.id === 'chest-stone-u'), 'the gallery chest opens on arrival');
    assert.equal(swings.length, 0, 'the vein is on the other floor: nothing is mined on the way');
  });
});

test('guardian: holding dig fights it without charging a swing, a touch costs a heart, the kill pays and unlocks the vault', () => {
  withCave({}, ({ env, ds, swings, haptics, events, enable }) => {
    enable();
    ds.debug.setMineProgress(2, 0, 2);
    events.length = 0;
    assert.equal(ds.inspect().cave.guardian.alive, true);
    assert.equal(ds.inspect().cave.guardian.max, ds.CaveAdventure.GUARDIANS.gold.hp);
    ds.debug.place({ x: 0.3, y: 0.8 });
    ds.debug.setDig(true);
    let guard = 0;
    while (ds.inspect().cave.guardian.alive && guard++ < 600) ds.debug.step(0.05);
    assert.ok(guard < 600, 'the guardian falls');
    assert.equal(swings.length, 0, 'fighting the guardian costs no energy');
    assert.equal(events.filter((e) => e.type === 'guardian-hit').length, ds.CaveAdventure.GUARDIANS.gold.hp - 1);
    assert.deepEqual(ids(events, 'guardian'), ['guardian-gold']);
    assert.equal(events.find((e) => e.type === 'guardian').reward, ds.CaveAdventure.REWARDS['guardian-gold'].gold);
    assert.ok(haptics.includes('success'));
    assert.equal(chest(env, 'l').dataset.locked, 'false', 'the vault is unlocked');
    ds.debug.setDig(false);
    const vault = ds.CaveAdventure.chests(ds.inspect().cave, ds.inspect().rock).find((c) => c.id === 'chest-gold-l');
    ds.debug.place({ x: vault.x, y: vault.y });   // يقف عند الصندوق السفلي نفسه، أينما كان في هذا الطابق
    ds.debug.step(0.05, 6);
    assert.ok(events.some((e) => e.type === 'chest' && e.id === 'chest-gold-l'), 'the vault opens once the guardian is down');
  });
});

test('guardian: its touch costs a heart and stuns the miner for a moment', () => {
  withCave({}, ({ ds, events, enable }) => {
    enable();
    ds.debug.setMineProgress(2, 0, 2);
    events.length = 0;
    ds.debug.place({ x: 0.46, y: 0.8 });
    ds.debug.step(0.05, 2);
    const hurt = events.find((e) => e.type === 'hurt');
    assert.ok(hurt, 'standing next to it hurts');
    assert.equal(hurt.source, 'guardian');
    assert.equal(ds.inspect().cave.hearts, 2);
    assert.ok(ds.inspect().cave.stun > 0, 'and the miner is stunned');
    const x = ds.inspect().miner.x;
    ds.debug.setStick(1, 0);
    ds.debug.step(0.05, 4);
    assert.equal(ds.inspect().miner.x, x, 'a stunned miner does not move');
  });
});

test('rockfall: the iron mine warns, then a miner who stays in the shadow is hurt; the first mine is calm', () => {
  withCave({}, ({ env, ds, swings, events, enable }) => {
    enable();
    ds.debug.place({ x: 0.5, y: 0.8 });
    ds.debug.step(0.05, 400);
    assert.deepEqual(events.filter((e) => e.type.startsWith('rockfall')), [], 'no rockfall in the first mine');
    ds.debug.setMineProgress(1, 0, 1);
    events.length = 0;
    ds.debug.place({ x: 0.2, y: 0.8 });       // بعيداً عن صندوق الطابق السفلي
    let guard = 0;
    while (!events.some((e) => e.type === 'hurt') && guard++ < 2000) ds.debug.step(0.05);
    assert.deepEqual(types(events).slice(0, 2), ['rockfall-warn', 'hurt']);
    assert.equal(events[1].source, 'rockfall');
    assert.equal(ds.inspect().cave.hearts, 2);
    assert.equal(swings.length, 0);
    const shadow = layer(env).children.find((c) => c.className === 'ck-rockfall');
    assert.equal(shadow.hidden, false);
    assert.equal(shadow.dataset.phase, 'impact');
  });
});

test('fainting carries the miner back to the gallery with a full bar and no loss', () => {
  withCave({}, ({ ds, swings, events, enable }) => {
    enable();
    ds.debug.setMineProgress(1, 0, 1);
    events.length = 0;
    ds.debug.place({ x: 0.5, y: 0.8 });
    let guard = 0;
    while (!events.some((e) => e.type === 'faint') && guard++ < 6000) ds.debug.step(0.05);
    const info = ds.inspect();
    assert.equal(info.cave.hearts, 3);
    assert.ok(info.miner.y < 0.56, 'he is back on the gallery');
    assert.equal(info.mine.floor, 'upper');
    assert.equal(info.mine.index, 1, 'in the same mine');
    assert.equal(swings.length, 0);
  });
});

test('three broken rocks open the lift, and travelMine moves between opened mines only', () => {
  withCave({}, ({ env, ds, swings, events, enable }) => {
    enable();
    ds.debug.place({ x: 0.45, y: 0.8 }, { x: 0.68, y: 0.76 });
    ds.debug.setDig(true);
    let guard = 0;
    while (ds.inspect().stats.breaks < 3 && guard++ < 3000) ds.debug.step(0.05);
    ds.debug.setDig(false);
    assert.equal(ds.inspect().stats.breaks, 3);
    assert.equal(swings.length, 3 * ds.CFG.ROCK_HP, 'twelve accepted swings per rock');
    assert.equal(ds.inspect().mine.unlocked, 1, 'the next mine is open');
    assert.ok(events.some((e) => e.type === 'surprise' && e.id === 'chest-stone-s'), 'and the hidden chest appeared');
    assert.equal(chest(env, 's').hidden, false);
    assert.equal(ds.travelMine(2), false, 'a locked mine refuses');
    assert.equal(ds.travelMine(0), false, 'the current mine refuses');
    assert.equal(ds.travelMine(1), true);
    const info = ds.inspect();
    assert.deepEqual([info.mine.index, info.mine.breaks, info.mine.floor, info.mine.unlocked], [1, 0, 'lower', 1]);
    assert.deepEqual([info.rock.x, info.rock.y], [ds.oreSite(1).x, ds.oreSite(1).y]);
    assert.equal(info.cave.mine, 1);
    assert.ok(events.some((e) => e.type === 'quest' && e.id === 'q-iron'));
    assert.deepEqual(info.cave.map.map((m) => m.at), ['open', 'here', 'locked', 'locked', 'locked', 'locked']);
    assert.equal(ds.travelMine(0), true, 'going back up works');
    assert.equal(ds.inspect().mine.index, 0);
  });
});

test('the page can hand over a save and the server ledger: claimed rewards are restored and never paid twice', () => {
  const saved = { chests: { 'chest-stone-l': true }, quests: { 'q-first-chest': true }, stats: { rocks: 2 } };
  withCave({}, ({ ds, swings, events, enable }) => {
    enable({ saved, claimed: ['chest-stone-u', 'guardian-gold', 'q-shift'] });
    const info = ds.inspect().cave;
    assert.deepEqual(info.chests, { 'chest-stone-l': true, 'chest-stone-u': true });
    assert.deepEqual(info.guardians, { gold: true });
    assert.deepEqual(info.quests, { 'q-first-chest': true, 'q-shift': true, 'q-guardian': true }, 'a quest the ledger settles is marked done');
    assert.equal(info.stats.chests, 2);
    assert.equal(events.filter((e) => e.type === 'chest' || e.type === 'guardian').length, 0, 'restoring pays nothing');
    ds.debug.place({ x: 0.4, y: 0.8 }, { x: 0.68, y: 0.76 });
    ds.debug.step(0.05, 20);
    assert.equal(events.filter((e) => e.type === 'chest').length, 0, 'a claimed chest stays shut');
    assert.equal(swings.length, 0);
    assert.equal(ds.adoptCaveClaims(['chest-stone-s']), true);
    assert.equal(ds.inspect().cave.stats.surprises, 1);
    assert.equal(ds.inspect().cave.saved.chests['chest-stone-s'], true, 'the save the page stores carries the ledger');
  });
});

test('running the drill, the conveyor and the hauler together settles the shift quest', () => {
  withCave({}, ({ ds, events, enable }) => {
    enable();
    events.length = 0;
    ds.debug.setMachinery({ drill: true, conveyor: true });
    assert.deepEqual(events, []);
    ds.debug.setMachinery({ worker: true });
    assert.deepEqual(ids(events, 'quest'), ['q-shift']);
    assert.equal(ds.inspect().cave.stats.shift, 1);
  });
});

test('with the adventure on in the first mine the real loop still sleeps when nothing happens', () => {
  withCave({}, ({ env, ds, swings, enable }) => {
    enable();
    ds.debug.place({ x: 0.3, y: 0.8 }, { x: 0.7, y: 0.8 });
    env.key('keydown', 'ArrowRight');
    let ts = 1000, frames = 0;
    while (env.calls.raf.length && frames < 400) { const f = env.calls.raf.shift(); ts += 16.7; f(ts); frames++; if (frames === 120) env.key('keyup', 'ArrowRight'); }
    assert.ok(swings.length >= 4, `he walked to the rock and dug (${swings.length})`);
    assert.ok(frames < 400, 'the loop stopped once nothing was happening');
    assert.equal(env.calls.raf.length, 0, 'no frame is scheduled while idle');
    assert.equal(ds.inspect().cave.hearts, 3);
  });
});

test('a living guardian keeps the loop awake; a defeated one lets it sleep again', () => {
  withCave({}, ({ env, ds, enable }) => {
    enable();
    ds.debug.setMineProgress(2, 0, 2);
    ds.debug.place({ x: 0.3, y: 0.4 });
    let ts = 1000;
    for (let i = 0; i < 150; i++) {
      const f = env.calls.raf.shift(); ts += 16.7; f(ts);
      assert.equal(env.calls.raf.length, 1, 'the guardian patrol keeps exactly one frame scheduled');
    }
    ds.adoptCaveClaims(['guardian-gold']);
    let frames = 0;
    while (env.calls.raf.length && frames++ < 400) { const f = env.calls.raf.shift(); ts += 16.7; f(ts); }
    assert.ok(frames < 400 && env.calls.raf.length === 0, 'nothing keeps it awake once the guardian is down');
  });
});

// ============================== الأنماط والصفحة ==============================
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

test('styles and page wiring: the layer is styled, motion-safe, loaded before the dig site, and still economy-isolated', () => {
  const css = read('public', 'clicker.css'), html = read('public', 'index.html');
  for (const cls of ['.ck-cave-adventure', '.ck-chest', '.ck-guardian', '.ck-rockfall', '.ck-cave-hud', '.ck-cave-hearts', '.ck-cave-heart', '.ck-cave-quest', '.ck-cave-map', '.ck-cave-travel']) assert.ok(css.includes(cls), cls);
  for (const file of ['dig-site.js', 'cave-adventure.js', 'clicker.css']) assert.equal(/\p{Extended_Pictographic}/u.test(read('public', file)), false, `${file} adds no pictographic character to the mining screen`);
  for (const kf of ['@keyframes ck-chest-glow', '@keyframes ck-guardian-idle', '@keyframes ck-boulder-fall', '@keyframes ck-shadow-warn']) assert.ok(css.includes(kf), kf);
  const reduced = css.slice(css.lastIndexOf('@media(prefers-reduced-motion:reduce)'));
  assert.ok(reduced.includes('.ck-guardian') && reduced.includes('.ck-rockfall') && reduced.includes('.ck-chest'), 'the new motion stops for reduced-motion users');
  assert.ok(css.includes('url("/assets/arena-chest-transparent.webp")'), 'the chest art is referenced from the stylesheet');
  assert.ok(html.indexOf('/cave-adventure.js?v=') >= 0 && html.indexOf('/cave-adventure.js?v=') < html.indexOf('/dig-site.js?v='), 'the rules load before the controller');
  assert.ok(html.includes('window.DigSite?.enableCaveAdventure?.('), 'the page switches the layer on');
  assert.ok(html.includes("enqueueOp({ type: 'cave_claim'"), 'rewards are claimed through the sync queue');
  assert.ok(html.includes("|| op.type === 'cave_claim'"), 'and re-applied optimistically like the other rewards');
  assert.match(html, /if \(typeof window !== 'undefined' && Array\.isArray\(data\.caveClaims\) && typeof window\.caveLedger === 'function'\) window\.caveLedger\(data\.caveClaims\);/);
  const code = read('public', 'dig-site.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  assert.equal((code.match(/opts\.swing\(/g) || []).length, 1, 'the adventure added no second swing call site');
  for (const banned of [/\bfetch\b/, /localStorage/, /\/api\//, /\bstate\b/, /\bgold\b/i, /\benergy\b/i]) assert.doesNotMatch(code, banned);
});
