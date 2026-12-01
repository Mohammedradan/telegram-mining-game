'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const GoldMap = require('../public/adventure/gold-mine-map');
const GoldRules = require('../public/adventure/gold-mine-rules');
const SharedRules = require('../public/adventure/stone-mine-rules');
const PlatformRules = require('../public/platform-rules');

const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const scene = fs.readFileSync(path.join(root, 'public/adventure/adventure-scene.js'), 'utf8');
const hostStart = page.indexOf('// ===== عوالم المغامرة (الحجر + الحديد + الذهب + البلور + الحمم + الأسطورة) =====');
const hostEnd = page.indexOf('// المرشد (عرض فقط)', hostStart);
const host = page.slice(hostStart, hostEnd);

test('GoldMineRules is the shared deterministic engine instantiated with the gold map', () => {
  const independentlyBuilt = SharedRules.create(PlatformRules, GoldMap);
  assert.deepEqual(GoldRules.MINE_TICKS, independentlyBuilt.MINE_TICKS);
  assert.equal(GoldRules.CRAFT_PART_COPPER, independentlyBuilt.CRAFT_PART_COPPER);
  assert.equal(GoldRules.SPARE_PARTS_START, independentlyBuilt.SPARE_PARTS_START);
  assert.equal(GoldRules.freshState().mapId, 'gold-mine');
  assert.equal(GoldRules.freshState().mission.id, 'gold-1');
});

test('the mining screen loads all three maps and rules before the shared scene controller', () => {
  const tags = [
    '<script src="/adventure/stone-mine-map.js',
    '<script src="/adventure/iron-mine-map.js',
    '<script src="/adventure/gold-mine-map.js',
    '<script src="/adventure/stone-mine-rules.js',
    '<script src="/adventure/iron-mine-rules.js',
    '<script src="/adventure/gold-mine-rules.js',
    '<script src="/adventure/adventure-scene.js',
  ].map((tag) => page.indexOf(tag));
  assert.ok(tags.every((index) => index >= 0), 'all map/rules/controller scripts are present');
  assert.deepEqual(tags, tags.slice().sort((a, b) => a - b), 'maps and rules load before the scene controller');
  assert.match(page, /id="adv-world-gold"[^>]*disabled/);
  assert.match(page, /id="adv-overlay-worlds"[^>]*aria-controls="adv-world-sheet"/);
  assert.match(page, /id="adv-worlds"[^>]*aria-controls="adv-world-sheet"/);
});

test('Gold availability and switching use the authenticated server state, never a local unlock flag', () => {
  assert.match(host, /post\(gold, 'state', \{\}\)/);
  assert.match(host, /payload\.unlocked === true/);
  assert.match(host, /id === 'gold' && !\(await refreshGoldAccess\(\)\)/);
  assert.match(host, /endpoint: 'gold'/);
  assert.doesNotMatch(host, /localStorage.*(?:gold|unlock)|(?:gold|unlock).*localStorage/);
  assert.match(scene, /rules: overrides\.rules \|\| root\.StoneMineRules/);
  assert.match(scene, /map: overrides\.map \|\| root\.StoneMineMap/);
});

test('Gold Mine labels, mission checklist, and machine telemetry are map-driven', () => {
  assert.match(scene, /const mission = map\.MAP\.mission/);
  assert.match(scene, /mission\.steps \|\| \[\]/);
  assert.match(scene, /mission\.title \|\| 'مهمة المنجم'/);
  assert.match(scene, /machineStateOfKind\('drill'\)/);
  assert.match(scene, /machineStateOfKind\('conveyor'\)/);
});
