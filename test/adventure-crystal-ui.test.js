'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const MapModule = require('../public/adventure/crystal-mine-map');
const Rules = require('../public/adventure/crystal-mine-rules');
const Shared = require('../public/adventure/stone-mine-rules');
const PlatformRules = require('../public/platform-rules');
const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const scene = fs.readFileSync(path.join(root, 'public/adventure/adventure-scene.js'), 'utf8');
const hostStart = page.indexOf('// ===== عوالم المغامرة (الحجر + الحديد + الذهب + البلور + الحمم + الأسطورة) =====');
const hostEnd = page.indexOf('// المرشد (عرض فقط)', hostStart);
const host = page.slice(hostStart, hostEnd);

test('Crystal rules use the shared deterministic engine with only the Crystal map data', () => {
  const fresh = Rules.freshState();
  assert.equal(fresh.mapId, 'crystal-mine');
  assert.equal(fresh.mission.id, 'crystal-1');
  assert.deepEqual(Rules.MINE_TICKS, Shared.create(PlatformRules, MapModule).MINE_TICKS);
});

test('Crystal scripts load before the scene controller and the picker exposes a locked choice', () => {
  const tags = [
    '<script src="/adventure/stone-mine-map.js',
    '<script src="/adventure/iron-mine-map.js',
    '<script src="/adventure/gold-mine-map.js',
    '<script src="/adventure/crystal-mine-map.js',
    '<script src="/adventure/stone-mine-rules.js',
    '<script src="/adventure/iron-mine-rules.js',
    '<script src="/adventure/gold-mine-rules.js',
    '<script src="/adventure/crystal-mine-rules.js',
    '<script src="/adventure/adventure-scene.js',
  ].map((tag) => page.indexOf(tag));
  assert.ok(tags.every((index) => index >= 0));
  assert.deepEqual(tags, [...tags].sort((a, b) => a - b));
  assert.match(page, /id="adv-world-crystal"[^>]*disabled/);
  assert.match(scene, /bind\('adv-world-crystal', 'click'/);
});

test('Crystal access and switching rely on the authenticated server state, not local storage', () => {
  assert.match(host, /post\(crystal, 'state', \{\}\)/);
  assert.match(host, /payload\.unlocked === true/);
  assert.match(host, /id === 'crystal' && !\(await refreshCrystalAccess\(\)\)/);
  assert.match(host, /target\.id === 'crystal' && !\(await refreshCrystalAccess\(\)\)/);
  assert.match(host, /endpoint: 'crystal'/);
  assert.doesNotMatch(host, /localStorage.*(?:crystal|unlock)|(?:crystal|unlock).*localStorage/);
});

test('Crystal mission labels and room discoveries are sourced from the active map', () => {
  assert.match(scene, /const mission = map\.MAP\.mission/);
  assert.match(scene, /mission\.steps \|\| \[\]/);
  assert.match(scene, /issue\('inspect'\)/);
  // Three v1 chambers plus the four the Phase 7 echo arm added; the point of this check is
  // that the count comes from the active map, not that the map stops growing.
  const v1 = MapModule.MAP.secrets.filter((x) => !x.id.startsWith('arm-'));
  assert.equal(v1.length, 3, 'the three v1 chambers are still declared');
  assert.ok(MapModule.MAP.secrets.length > v1.length, 'the arm adds its own, and the scene reads them all');
});
