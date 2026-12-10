const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const AppShell = require('../public/app-shell.js');

function mockWindow({ innerHeight = 600, visualHeight = 0, stableHeight = 0 } = {}) {
  const listeners = new Map();
  const viewportListeners = new Map();
  const timers = [];
  const style = new Map();
  const win = {
    innerHeight,
    visualViewport: {
      height: visualHeight,
      addEventListener: (name, fn) => viewportListeners.set(name, fn),
    },
    Telegram: { WebApp: { viewportStableHeight: stableHeight } },
    document: { documentElement: { style: { setProperty: (name, value) => style.set(name, value) } } },
    addEventListener: (name, fn) => listeners.set(name, fn),
    setTimeout: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
  };
  return { win, listeners, viewportListeners, timers, style };
}

test('prefers live visualViewport height and updates the app-height CSS variable', () => {
  const env = mockWindow({ innerHeight: 720, visualHeight: 438, stableHeight: 810 });
  const shell = AppShell.install(env.win);
  assert.equal(shell.syncAppHeight(), 438);
  assert.equal(env.style.get('--app-height'), '438px');
});

test('falls back to Telegram stable height when live viewport measurements are unavailable', () => {
  const env = mockWindow({ innerHeight: 0, visualHeight: 0, stableHeight: 512 });
  const shell = AppShell.install(env.win);
  assert.equal(shell.syncAppHeight(), 512);
  assert.equal(env.style.get('--app-height'), '512px');
});

test('registers resize, orientation and visual viewport listeners and refreshes on each', () => {
  const env = mockWindow({ innerHeight: 600, visualHeight: 600 });
  const shell = AppShell.install(env.win);
  assert.ok(env.listeners.has('resize'));
  assert.ok(env.listeners.has('orientationchange'));
  assert.ok(env.viewportListeners.has('resize'));

  env.win.visualViewport.height = 430;
  env.listeners.get('resize')();
  assert.equal(env.style.get('--app-height'), '430px');

  env.win.visualViewport.height = 390;
  env.viewportListeners.get('resize')();
  assert.equal(env.style.get('--app-height'), '390px');

  env.win.visualViewport.height = 360;
  env.listeners.get('orientationchange')();
  assert.equal(env.timers[0].delay, 160);
  env.timers[0].fn();
  assert.equal(env.style.get('--app-height'), '360px');
});

test('index loads the extracted helper before the main game bootstrap', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const helperTag = (html.match(/<script src="\/app-shell\.js\?v=\d+"><\/script>/) || [])[0];
  const helperAt = html.indexOf(helperTag);
  const mainAt = html.search(/<script>\r?\n {4}\/\/ --- State Management ---/);
  assert.ok(helperAt >= 0, 'app-shell.js is included');
  assert.ok(mainAt > helperAt, 'app-shell.js loads before the inline game bootstrap');
  const main = html.slice(mainAt, html.indexOf('</script>', mainAt));
  assert.match(main, /window\.AppShell\?\.syncAppHeight\(\)/);
  assert.doesNotMatch(main, /const setAppHeight|const syncAppHeight/);
});
