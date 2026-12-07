'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const createJoystick = require('../public/platform-game-joystick');

function fixture({ canInteract = () => true } = {}) {
  const listeners = new Map();
  const captures = [];
  const rect = { left: 10, top: 20, width: 100, height: 100 };
  const joystick = {
    addEventListener: (name, listener) => listeners.set(name, listener),
    getBoundingClientRect: () => rect,
    setPointerCapture: (pointerId) => captures.push(pointerId),
  };
  const handle = { style: { transform: '' } };
  let unlocks = 0;
  const controller = createJoystick({
    joystick,
    handle,
    canInteract,
    onUnlock: () => { unlocks++; },
  });
  const dispatch = (name, values = {}) => {
    let prevented = 0;
    const event = {
      pointerId: 1,
      clientX: 60,
      clientY: 70,
      preventDefault: () => { prevented++; },
      ...values,
    };
    listeners.get(name)?.(event);
    return prevented;
  };
  return { controller, dispatch, handle, captures, get unlocks() { return unlocks; } };
}

test('clamps the pointer to the joystick radius and normalizes both axes', () => {
  const env = fixture();
  assert.equal(env.controller.bind(), true);
  assert.equal(env.dispatch('pointerdown', { pointerId: 7, clientX: 160, clientY: 70 }), 1);
  assert.deepEqual(env.controller.state(), { active: true, x: 1, y: 0 });
  assert.equal(env.handle.style.transform, 'translate(calc(-50% + 34px), calc(-50% + 0px))');
  assert.deepEqual(env.captures, [7]);
  assert.equal(env.unlocks, 1);
});

test('only the captured pointer can move or release the active joystick', () => {
  const env = fixture();
  env.controller.bind();
  env.dispatch('pointerdown', { pointerId: 4 });
  env.dispatch('pointermove', { pointerId: 9, clientX: 26, clientY: 70 });
  assert.deepEqual(env.controller.state(), { active: true, x: 0, y: 0 });

  env.dispatch('pointermove', { pointerId: 4, clientX: 26, clientY: 70 });
  assert.deepEqual(env.controller.state(), { active: true, x: -1, y: 0 });
  env.dispatch('pointerup', { pointerId: 9 });
  assert.equal(env.controller.state().active, true);

  env.dispatch('pointerup', { pointerId: 4 });
  assert.deepEqual(env.controller.state(), { active: false, x: 0, y: 0 });
});

test('does not capture or unlock when layout editing or the game state blocks input', () => {
  let allowed = false;
  const env = fixture({ canInteract: () => allowed });
  env.controller.bind();
  env.dispatch('pointerdown', { pointerId: 3 });
  assert.deepEqual(env.controller.state(), { active: false, x: 0, y: 0 });
  assert.deepEqual(env.captures, []);
  assert.equal(env.unlocks, 0);

  allowed = true;
  env.dispatch('pointerdown', { pointerId: 3, clientX: 94, clientY: 70 });
  assert.equal(env.controller.state().active, true);
  assert.equal(env.unlocks, 1);
});

test('pointer cancellation, lost capture and explicit reset restore the neutral handle', () => {
  const env = fixture();
  env.controller.bind();
  env.dispatch('pointerdown', { pointerId: 2, clientX: 94, clientY: 70 });
  env.dispatch('pointercancel', { pointerId: 2 });
  assert.deepEqual(env.controller.state(), { active: false, x: 0, y: 0 });
  assert.equal(env.handle.style.transform, 'translate(-50%, -50%)');

  env.dispatch('pointerdown', { pointerId: 5, clientX: 94, clientY: 70 });
  env.dispatch('lostpointercapture', { pointerId: 5 });
  assert.equal(env.controller.state().active, false);

  env.dispatch('pointerdown', { pointerId: 6, clientX: 94, clientY: 70 });
  env.controller.reset();
  assert.deepEqual(env.controller.state(), { active: false, x: 0, y: 0 });
  assert.equal(env.handle.style.transform, 'translate(-50%, -50%)');
});

test('the page loads the joystick module before the game and samples it on fixed steps', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const game = fs.readFileSync(path.join(root, 'public/platform-game.js'), 'utf8');
  const joystickTag = (html.match(/<script defer src="\/platform-game-joystick\.js\?v=\d+">/) || [])[0];
  const gameTag = html.match(/<script(?: defer)? src="\/platform-game\.js\?v=\d+"><\/script>/)?.[0];
  assert.ok(gameTag, 'the platform game script remains cache-versioned');

  assert.ok(html.indexOf(joystickTag) >= 0, 'joystick module is included');
  assert.ok(html.indexOf(gameTag) > html.indexOf(joystickTag), 'joystick module loads before the game');
  assert.match(game, /window\.PlatformGameJoystick\.create\(/);
  assert.match(game, /const stick = joystickController\?\.state\(\)/);
  assert.match(game, /if \(ax < 0\.62\) mask \|= 512/);
  assert.match(game, /joystickController\?\.reset\(\)/);
  assert.doesNotMatch(game, /joystickActive|joystickPointerId|function updateJoystick/);
});
