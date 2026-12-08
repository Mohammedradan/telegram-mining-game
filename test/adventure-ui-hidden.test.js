// واجهة المغامرة مخفاة من الواجهة فقط (طلب المستخدم): الكود والخادم والبيانات كما هي.
// هذا الاختبار يثبّت الإخفاء في CI حتى لا تعود المغامرة للظهور بالخطأ.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public', 'app-shell.css'), 'utf8');

const tagOf = (id) => {
  const m = new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(html);
  assert.ok(m, `#${id} must exist`);
  return m[0];
};
const hiddenAttr = (tag) => /[\s"]hidden[\s">]/.test(tag);

test('every adventure UI node is marked hidden', () => {
  for (const id of ['play-nav-adventure', 'play-nav-social', 'play-panel-adventure', 'play-panel-social', 'quests-box', 'ws-cta']) {
    assert.match(tagOf(id), /data-adv-hidden/, `#${id} must carry data-adv-hidden`);
  }
  assert.match(html, /<details class="bg-slate-900\/90 border border-amber-800\/40 rounded-xl p-2\.5" open data-adv-hidden>[\s\S]{0,300}?id="adv-upgrades-list"/, 'adventure upgrades box');
  assert.match(html, /<div class="bg-slate-900\/90 border border-slate-800 rounded-xl p-2\.5" data-adv-hidden>[\s\S]{0,300}?id="adv-skins"/, 'cart skins box');
});

test('the missions panel is the default and the adventure panel is folded', () => {
  assert.ok(hiddenAttr(tagOf('play-panel-adventure')), 'adventure panel has the hidden attribute');
  assert.doesNotMatch(tagOf('play-panel-adventure'), /\sactive[\s"]/, 'adventure panel is not active');
  assert.match(tagOf('play-panel-missions'), /class="play-panel active[^"]*"/);
  assert.ok(!hiddenAttr(tagOf('play-panel-missions')), 'missions panel is not hidden');
  assert.match(tagOf('play-nav-missions'), /class="play-subnav-btn active"[^>]*aria-selected="true"/);
  assert.match(tagOf('play-nav-adventure'), /aria-selected="false"/);
});

test('the stylesheet hides the marked nodes and lays the sub-nav out in two columns', () => {
  assert.match(css, /\[data-adv-hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(css, /\.play-subnav\[data-adv-nav\]\s*\{[^}]*repeat\(2/);
  assert.match(html, /<div class="play-subnav[^"]*"[^>]*data-adv-nav/);
});

test('switchPlayPanel redirects the hidden panels to missions', () => {
  const src = /function switchPlayPanel\(panelId\) \{[\s\S]*?\n {4}\}/.exec(html);
  assert.ok(src, 'switchPlayPanel must exist');
  const mk = (id, attrs = {}) => ({
    id, hidden: !!attrs.hidden, attrs: { ...attrs },
    classList: { set: new Set(attrs.active ? ['play-panel', 'active'] : ['play-panel']), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); } },
    hasAttribute: (a) => a in attrs, setAttribute() {},
  });
  const panels = {
    adventure: mk('play-panel-adventure', { 'data-adv-hidden': 1 }),
    missions: mk('play-panel-missions', { active: 1 }),
    customize: mk('play-panel-customize', { hidden: 1 }),
    social: mk('play-panel-social', { 'data-adv-hidden': 1, hidden: 1 }),
  };
  const navs = ['adventure', 'missions', 'customize', 'social'].map((n) => ({
    id: `play-nav-${n}`, attrs: {}, classList: { set: new Set(), toggle(c, on) { on ? this.set.add(c) : this.set.delete(c); } }, setAttribute(k, v) { this.attrs[k] = v; },
  }));
  const document = {
    getElementById: (id) => panels[id.replace('play-panel-', '')] || null,
    querySelectorAll: (sel) => (sel === '.play-panel' ? Object.values(panels) : navs),
  };
  const fn = new Function('document', 'window', 'adv', 'haptic', 'setAdventurePaused', 'resizeAdventureCanvas', 'updateAdvUpgradesUI', 'setTimeout',
    `${src[0]}; return switchPlayPanel;`)(document, { PlatformGame: { pause() {} } }, { running: false, paused: false }, () => {}, () => {}, () => {}, () => {}, () => {});

  for (const hiddenPanel of ['adventure', 'social']) {
    fn(hiddenPanel);
    assert.ok(panels.missions.classList.set.has('active') && !panels.missions.hidden, `${hiddenPanel} → missions active`);
    assert.ok(!panels[hiddenPanel].classList.set.has('active') && panels[hiddenPanel].hidden, `${hiddenPanel} stays hidden`);
  }
  fn('customize');
  assert.ok(panels.customize.classList.set.has('active') && !panels.customize.hidden, 'customize still works');
  assert.ok(!panels.missions.classList.set.has('active') && panels.missions.hidden);
});

test('browser tests can reveal the hidden UI without touching the shipped page', () => {
  const helper = require('../scripts/unhide-adventure-ui.cjs');
  assert.equal(typeof helper.addUnhideAdventureUi, 'function');
  const els = [{ attrs: { 'data-adv-hidden': 1, 'data-adv-nav': 1 }, removeAttribute(a) { delete this.attrs[a]; } }];
  let injected = null, onReady = null, resizes = 0, haptics = 0;
  helper.addUnhideAdventureUi({ addInitScript: (f) => { injected = f; } });
  assert.equal(typeof injected, 'function');
  const node = (id) => ({
    id, hidden: true, attrs: {}, classes: new Set(),
    classList: { add(c) { this.owner.classes.add(c); }, remove(c) { this.owner.classes.delete(c); } },
    setAttribute(k, v) { this.attrs[k] = v; },
  });
  const nodes = {};
  for (const id of ['play-panel-adventure', 'play-panel-missions', 'play-panel-customize', 'play-panel-social', 'play-nav-adventure', 'play-nav-missions', 'play-nav-customize', 'play-nav-social']) {
    nodes[id] = node(id); nodes[id].classList.owner = nodes[id];
  }
  const saved = { document: global.document, window: global.window, switchPlayPanel: global.switchPlayPanel };
  global.document = {
    addEventListener: (ev, cb) => { if (ev === 'DOMContentLoaded') onReady = cb; },
    querySelectorAll: () => els,
    getElementById: (id) => nodes[id] || null,
  };
  global.window = { dispatchEvent: () => { resizes++; } };
  // لو استُدعيت switchPlayPanel (التي تنادي haptic/vibrate) لالتقطها الاختبار
  global.switchPlayPanel = () => { haptics++; };
  try {
    injected();
    onReady();
    assert.deepEqual(els[0].attrs, {}, 'hidden markers removed');
    assert.equal(haptics, 0, 'must not call switchPlayPanel/haptic (vibrate without a user gesture)');
    assert.ok(nodes['play-panel-adventure'].classes.has('active') && !nodes['play-panel-adventure'].hidden, 'adventure restored as the default panel');
    assert.equal(nodes['play-nav-adventure'].attrs['aria-selected'], 'true');
    for (const id of ['play-panel-missions', 'play-panel-customize', 'play-panel-social']) {
      assert.ok(nodes[id].hidden && !nodes[id].classes.has('active'), `${id} stays folded`);
    }
    assert.equal(resizes, 1, 'layout recalculated');
  } finally {
    global.document = saved.document; global.window = saved.window; global.switchPlayPanel = saved.switchPlayPanel;
  }
});
