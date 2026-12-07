'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const createCoach = require('../public/platform-game-coach');

function fixture({ running = false, pending = false, storageError = false, omitStorage = false } = {}) {
  const ids = ['platform-coach', 'coach-step', 'coach-title', 'coach-text', 'coach-next', 'coach-skip'];
  const nodes = Object.fromEntries(ids.map(id => [id, {
    hidden: true,
    textContent: '',
    listeners: {},
    listenerCounts: {},
    addEventListener(name, listener) {
      this.listenerCounts[name] = (this.listenerCounts[name] || 0) + 1;
      this.listeners[name] = listener;
    },
  }]));
  let stored = null;
  const storage = {
    getItem() {
      if (storageError) throw new Error('storage unavailable');
      return stored;
    },
    setItem(_key, value) {
      if (storageError) throw new Error('storage unavailable');
      stored = value;
    },
  };
  const state = { running, pending };
  const coach = createCoach({
    el: id => nodes[id] || null,
    getRunning: () => state.running,
    getPending: () => state.pending,
    ...(omitStorage ? {} : { storage }),
  });
  coach.bind();
  return { coach, nodes, state, get stored() { return stored; } };
}

test('first-run guide advances through all three steps and persists completion', () => {
  const env = fixture();
  assert.equal(env.coach.maybe(), true);
  assert.equal(env.nodes['platform-coach'].hidden, false);
  assert.equal(env.nodes['coach-step'].textContent, '1/3');
  assert.equal(env.nodes['coach-title'].textContent, 'اختر هدفك أولًا');

  env.nodes['coach-next'].listeners.click();
  assert.equal(env.nodes['coach-step'].textContent, '2/3');
  env.nodes['coach-next'].listeners.click();
  assert.equal(env.nodes['coach-step'].textContent, '3/3');
  assert.equal(env.nodes['coach-next'].textContent, 'ابدأ');
  env.nodes['coach-next'].listeners.click();

  assert.equal(env.nodes['platform-coach'].hidden, true);
  assert.equal(env.stored, '1');
  assert.equal(env.coach.maybe(), false);
});

test('skip closes the guide and prevents it from appearing on later visits', () => {
  const env = fixture();
  assert.equal(env.coach.maybe(), true);
  env.nodes['coach-skip'].listeners.click();
  assert.equal(env.nodes['platform-coach'].hidden, true);
  assert.equal(env.stored, '1');
  assert.equal(env.coach.maybe(), false);
});

test('guide stays hidden while a run is active or a result is pending', () => {
  const env = fixture({ running: true });
  assert.equal(env.coach.maybe(), false);
  assert.equal(env.nodes['platform-coach'].hidden, true);
  env.state.running = false;
  env.state.pending = true;
  assert.equal(env.coach.maybe(), false);
  assert.equal(env.nodes['platform-coach'].hidden, true);
  env.state.pending = false;
  assert.equal(env.coach.maybe(), true);
});

test('storage failures fail closed without breaking the game controller', () => {
  const env = fixture({ storageError: true });
  assert.equal(env.coach.maybe(), false);
  assert.equal(env.nodes['platform-coach'].hidden, true);
  assert.doesNotThrow(() => env.coach.close());
});

test('browser global mode falls back to global localStorage when storage option is omitted', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'public/platform-game-coach.js'), 'utf8');
  const map = new Map();
  const ids = ['platform-coach', 'coach-step', 'coach-title', 'coach-text', 'coach-next', 'coach-skip'];
  const nodes = Object.fromEntries(ids.map(id => [id, { hidden: true, textContent: '', addEventListener() {} }]));
  const sandbox = {
    localStorage: {
      getItem: k => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  const coach = sandbox.PlatformGameCoach.create({ el: id => nodes[id] || null });
  coach.bind();
  assert.equal(coach.maybe(), true, 'first-run guide opens when localStorage has no completion flag');
  assert.equal(nodes['platform-coach'].hidden, false);
  coach.close();
  assert.equal(map.get('platform-coach:v1'), '1');
  assert.equal(coach.maybe(), false);
});

test('binding the guide twice does not register duplicate click handlers', () => {
  const env = fixture();
  assert.equal(env.coach.bind(), false);
  assert.equal(env.nodes['coach-next'].listenerCounts.click, 1);
  assert.equal(env.nodes['coach-skip'].listenerCounts.click, 1);
});

test('the guide module loads before the game and replaces the inline onboarding block', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const game = fs.readFileSync(path.join(root, 'public/platform-game.js'), 'utf8');
  const joystickTag = (html.match(/<script defer src="\/platform-game-joystick\.js\?v=\d+">/) || [])[0];
  const coachTag = (html.match(/<script defer src="\/platform-game-coach\.js\?v=\d+">/) || [])[0];
  const gameTag = html.match(/<script(?: defer)? src="\/platform-game\.js\?v=\d+"><\/script>/)?.[0];

  assert.ok(html.indexOf(joystickTag) >= 0, 'joystick module is included');
  assert.ok(html.indexOf(coachTag) > html.indexOf(joystickTag), 'coach module follows the joystick module');
  assert.ok(gameTag && html.indexOf(gameTag) > html.indexOf(coachTag), 'both modules load before the game');
  assert.match(game, /window\.PlatformGameCoach\?\.create\?\./);
  assert.match(game, /coachController\?\.maybe\?\./);
  assert.doesNotMatch(game, /const coachSteps = \[/);
});
