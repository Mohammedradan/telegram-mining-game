'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

test('PWA manifest, service worker, icons, and fullscreen controls are wired cleanly', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));

  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    const filePath = path.join(root, 'public', icon.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(filePath), `manifest icon exists: ${icon.src}`);
  }

  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /id="platform-fullscreen"/);
  assert.match(html, /id="ctl-fullscreen-btn"/);
  assert.match(html, /id="ctl-install-app"/);
  assert.match(html, /<script src="\/pwa\.js\?v=\d+"><\/script>/);

  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)/, 'service worker never intercepts API traffic');
  assert.match(sw, /url\.pathname\.startsWith\('\/ws'\)/, 'service worker never intercepts WebSocket upgrades');
  assert.doesNotMatch(sw, /clients\.claim\s*\(/, 'service worker avoids mid-session clients.claim()');
  assert.match(sw, /request\.mode !== 'navigate' && !SHELL_ASSETS\.includes\(url\.pathname\)/, 'service worker only handles navigations and explicit shell assets');
});

test('AppPwa toggles fullscreen and updates install guidance without crashing in non-PWA browsers', async () => {
  const source = fs.readFileSync(path.join(root, 'public/pwa.js'), 'utf8');
  const nodes = Object.fromEntries(
    ['platform-fullscreen', 'ctl-fullscreen-btn', 'ctl-install-app', 'ctl-install-hint'].map((id) => [id, {
      id,
      disabled: false,
      hidden: false,
      textContent: '',
      attrs: {},
      classes: new Set(),
      listeners: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      querySelector() { return null; },
      classList: {
        add(c) { nodes[id].classes.add(c); },
        remove(c) { nodes[id].classes.delete(c); },
        toggle(c, on) { if (on) nodes[id].classes.add(c); else nodes[id].classes.delete(c); },
      },
    }]),
  );

  let entered = 0;
  let exited = 0;
  let prompted = 0;
  const docListeners = {};
  const winListeners = {};
  const sandbox = {
    navigator: { userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0' },
    matchMedia: () => ({ matches: false }),
    addEventListener(type, fn) { winListeners[type] = fn; },
    document: {
      fullscreenElement: null,
      documentElement: {
        async requestFullscreen() {
          entered += 1;
          sandbox.document.fullscreenElement = sandbox.document.documentElement;
        },
      },
      async exitFullscreen() {
        exited += 1;
        sandbox.document.fullscreenElement = null;
      },
      body: { classList: { toggle() {} } },
      getElementById: (id) => nodes[id] || null,
      addEventListener(type, fn) { docListeners[type] = fn; },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  assert.equal(sandbox.AppPwa.isFullscreen(), false);
  await sandbox.AppPwa.toggleFullscreen();
  assert.equal(entered, 1);
  assert.equal(sandbox.AppPwa.isFullscreen(), true);
  assert.equal(nodes['platform-fullscreen'].attrs['aria-pressed'], 'true');

  await sandbox.AppPwa.toggleFullscreen();
  assert.equal(exited, 1);
  assert.equal(sandbox.AppPwa.isFullscreen(), false);
  assert.equal(nodes['platform-fullscreen'].attrs['aria-pressed'], 'false');

  assert.match(nodes['ctl-install-hint'].textContent, /قائمة المتصفح/, 'shows browser install hint when prompt event is absent');

  let prevented = false;
  winListeners.beforeinstallprompt({
    preventDefault() { prevented = true; },
    async prompt() { prompted += 1; },
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  assert.equal(prevented, true);
  assert.equal(sandbox.AppPwa.canInstall(), true);
  assert.equal(nodes['ctl-install-app'].textContent, 'تثبيت على الهاتف');

  const ok = await sandbox.AppPwa.promptInstall();
  assert.equal(ok, true);
  assert.equal(prompted, 1);
  assert.equal(sandbox.AppPwa.isStandalone(), true);
  assert.equal(nodes['ctl-install-app'].disabled, true);
});
