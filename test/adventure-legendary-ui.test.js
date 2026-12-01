'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const MapModule = require('../public/adventure/legendary-mine-map');
const Rules = require('../public/adventure/legendary-mine-rules');
const Shared = require('../public/adventure/stone-mine-rules');
const PlatformRules = require('../public/platform-rules');
const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const scene = fs.readFileSync(path.join(root, 'public/adventure/adventure-scene.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'public/adventure/adventure-renderer.js'), 'utf8');
const hostStart = page.indexOf('// ===== عوالم المغامرة (الحجر + الحديد + الذهب + البلور + الحمم + الأسطورة) =====');
const hostEnd = page.indexOf('// المرشد (عرض فقط)', hostStart);
const host = page.slice(hostStart, hostEnd);

test('Legendary uses the shared deterministic engine with its own guardian map and mission', () => {
  assert.equal(Rules.freshState().mapId, 'legendary-mine');
  assert.equal(Rules.freshState().mission.id, 'legendary-1');
  assert.deepEqual(Rules.MINE_TICKS, Shared.create(PlatformRules, MapModule).MINE_TICKS);
});

test('Legendary scripts load before the scene, and its picker control is wired', () => {
  const tags = [
    '<script src="/adventure/legendary-mine-map.js',
    '<script src="/adventure/legendary-mine-rules.js',
    '<script src="/adventure/adventure-scene.js',
  ].map((tag) => page.indexOf(tag));
  assert.ok(tags.every((index) => index >= 0));
  assert.deepEqual(tags, [...tags].sort((a, b) => a - b));
  assert.match(page, /id="adv-world-legendary"[^>]*disabled/);
  assert.match(scene, /bind\('adv-world-legendary', 'click'/);
  assert.match(host, /endpoint: 'legendary'/);
});

test('Legendary unlock is derived from the server-stored Lava mission', () => {
  assert.match(host, /post\(legendary, 'state', \{\}\)/);
  assert.match(host, /payload\.unlocked === true/);
  assert.match(host, /id === 'legendary' && !\(await refreshLegendaryAccess\(\)\)/);
  assert.match(host, /target\.id === 'legendary' && !\(await refreshLegendaryAccess\(\)\)/);
  assert.doesNotMatch(host, /localStorage.*(?:legendary|unlock)|(?:legendary|unlock).*localStorage/);
});

test('Guardian art, weak-point feedback and pulse warnings use persisted encounter state', () => {
  assert.match(renderer, /function drawGuardianEncounter/);
  assert.match(renderer, /spec\.hazardType === 'guardian'/);
  assert.match(scene, /guardian_defeated/);
  assert.match(scene, /نبضة الحارس/);
  assert.equal(MapModule.MAP.rockfall.guardian.requiredMachines, 2);
});
