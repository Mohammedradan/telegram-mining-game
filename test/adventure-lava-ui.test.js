'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const MapModule = require('../public/adventure/lava-mine-map');
const Rules = require('../public/adventure/lava-mine-rules');
const Shared = require('../public/adventure/stone-mine-rules');
const PlatformRules = require('../public/platform-rules');
const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const scene = fs.readFileSync(path.join(root, 'public/adventure/adventure-scene.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'public/adventure/adventure-renderer.js'), 'utf8');
const hostStart = page.indexOf('// ===== عوالم المغامرة (الحجر + الحديد + الذهب + البلور + الحمم + الأسطورة) =====');
const hostEnd = page.indexOf('// المرشد (عرض فقط)', hostStart);
const host = page.slice(hostStart, hostEnd);

test('Lava uses the shared deterministic engine and its own map/misson identity', () => {
  assert.equal(Rules.freshState().mapId, 'lava-mine');
  assert.equal(Rules.freshState().mission.id, 'lava-1');
  assert.deepEqual(Rules.MINE_TICKS, Shared.create(PlatformRules, MapModule).MINE_TICKS);
});

test('Lava map and rules load before the scene; picker button is wired', () => {
  const tags = [
    '<script src="/adventure/lava-mine-map.js',
    '<script src="/adventure/lava-mine-rules.js',
    '<script src="/adventure/adventure-scene.js',
  ].map((tag) => page.indexOf(tag));
  assert.ok(tags.every((index) => index >= 0));
  assert.deepEqual(tags, [...tags].sort((a, b) => a - b));
  assert.match(page, /id="adv-world-lava"[^>]*disabled/);
  assert.match(scene, /bind\('adv-world-lava', 'click'/);
  assert.match(host, /endpoint: 'lava'/);
});

test('Lava unlock comes from the server-stored Crystal mission; client flags cannot bypass it', () => {
  assert.match(host, /post\(lava, 'state', \{\}\)/);
  assert.match(host, /payload\.unlocked === true/);
  assert.match(host, /id === 'lava' && !\(await refreshLavaAccess\(\)\)/);
  assert.match(host, /target\.id === 'lava' && !\(await refreshLavaAccess\(\)\)/);
  assert.doesNotMatch(host, /localStorage.*(?:lava|unlock)|(?:lava|unlock).*localStorage/);
});

test('Steam rescue artwork and warnings are driven by persisted hazard state', () => {
  assert.match(renderer, /function drawSteamRescue/);
  assert.match(renderer, /spec\.hazardType === 'steam'/);
  assert.match(scene, /أوقف الحفارة فورًا/);
  assert.match(scene, /أُغلق صمام الطوارئ/);
  assert.equal(MapModule.MAP.rockfall.hazardType, 'steam');
});
