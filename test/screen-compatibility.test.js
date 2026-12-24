'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

test('viewport meta enables viewport-fit=cover so env(safe-area-inset-*) works on notched devices', () => {
  const html = read('public', 'index.html');
  assert.match(html, /<meta\s+name="viewport"\s+content="[^"]*\bviewport-fit=cover\b/);
  // وجود البصمة هو ما يعنيه الاختبار؛ وأنها رُفعت عند تغيّر المحتوى يضمنه
  // scripts/check-asset-versions.cjs (وهو في npm run build و test/asset-versions.test.js).
  for (const file of ['adventure/adventure.css', 'deep-dig.css', 'guide.css', 'platform.css', 'game-showcase-arena.css']) {
    const esc = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(html, new RegExp(`href="/${esc}\\?v=\\d+`), `${file} is linked with a cache-busting version`);
  }
});

test('all modified stylesheets have balanced braces', () => {
  const files = [
    'public/index.html',
    'public/app-shell.css',
    'public/adventure/adventure.css',
    'public/station.css',
    'public/deep-dig.css',
    'public/guide.css',
    'public/platform.css',
    'public/ui-redesign.css',
    'public/mine-expedition.css',
    'public/platform-layout.css',
    'public/game-showcase.css',
    'public/game-showcase-live.css',
    'public/game-showcase-arena.css',
  ];
  for (const rel of files) {
    if (!rel.endsWith('.css')) continue;
    const text = read(rel);
    const cleaned = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
    const opens = (cleaned.match(/\{/g) || []).length;
    const closes = (cleaned.match(/\}/g) || []).length;
    assert.equal(opens, closes, `${rel} must have balanced braces (${opens} vs ${closes})`);
  }
});

test('adventure mine adapts safely across notched landscape, narrow 320px portrait, short screens and tablets', () => {
  const adv = read('public', 'adventure', 'adventure.css');
  assert.match(adv, /--adv-left:\s*max\(8px,\s*env\(safe-area-inset-left,\s*0px\)\)/);
  assert.match(adv, /--adv-right:\s*max\(8px,\s*env\(safe-area-inset-right,\s*0px\)\)/);
  assert.match(adv, /\.adv-hud--top\s*\{[^}]*left:\s*var\(--adv-left\);[^}]*right:\s*var\(--adv-right\);/s);
  // الهاتف: الشريط العلوي شبكة صفّين (هوية+أدوات / موارد) — لا صفّ واحد يُقصّ الأسماء.
  assert.match(adv, /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?\.adv-hud--top\s*\{[^}]*grid-template-areas:/);
  // ارتفاع الشريط متغيّر واحد لكل ما يجلس تحته؛ لا رقم سحري مكرّر في كل كتلة.
  assert.match(adv, /\.adv-scene\s*\{[^}]*--adv-topbar-h:\s*92px;/);
  assert.match(adv, /\.adv-hud--left\s*\{[^}]*inset-block-start:\s*calc\(var\(--adv-top\)\s*\+\s*var\(--adv-topbar-h\)\);/);
  assert.match(adv, /\.adv-hud--right\s*\{[^}]*inset-block-start:\s*calc\(var\(--adv-top\)\s*\+\s*var\(--adv-topbar-h\)\);/);
  // في الأفق القصير يصغر المتغيّر نفسه، فلا يحتاج أي لوح إلى رقم بديل.
  assert.match(adv, /@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*560px\)\s*\{[\s\S]*?\.adv-scene\s*\{\s*--adv-topbar-h:\s*52px;/);
  // ولا تمرير عمودي داخل بطاقة المهمة على الهواتف الضيقة (كانت تقصّ الخطوات بلا داعٍ).
  assert.match(adv, /@media\s*\(max-width:\s*460px\)\s*\{[\s\S]*?\.adv-hud--left\s*\{[^}]*max-height:\s*none;/);
  assert.match(adv, /@media\s*\(max-width:\s*360px\)\s*\{[\s\S]*?\.adv-ctrl-grid\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);\s*\}/);
});

test('station, deep-dig, guide, workshop and mines overlays preserve safe-areas and short-landscape layouts', () => {
  const station = read('public', 'station.css');
  const dig = read('public', 'deep-dig.css');
  const guide = read('public', 'guide.css');
  const platform = read('public', 'platform.css');

  assert.match(station, /@media\s*\(max-width:\s*520px\)\s*and\s*\(orientation:\s*portrait\)[\s\S]*?#station-view \.station-controls\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(dig, /\.dd-hud\s*\{[^}]*env\(safe-area-inset-left,\s*0px\)/s);
  assert.match(dig, /@media\s*\(max-width:\s*360px\)[\s\S]*?\.dd-pad\s*\{[^}]*width:\s*88px;\s*height:\s*88px;/);
  assert.match(dig, /@media\s*\(max-width:\s*360px\)[\s\S]*?\.dd-rope\s*\{[^}]*min-width:\s*88px;/);
  assert.match(dig, /@media\s*\(max-height:\s*560px\)[\s\S]*?\.dd-pad\s*\{[^}]*env\(safe-area-inset-bottom,\s*0px\)/);
  assert.match(guide, /@media\s*\(max-height:\s*480px\),\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*520px\)/);
  assert.match(guide, /\.gd-body\s*\{[^}]*env\(safe-area-inset-bottom,\s*0px\)/s);
  assert.match(platform, /@media\(max-height:480px\),\(orientation:landscape\) and \(max-height:520px\)\{[\s\S]*?\.ws-card\{[^}]*overflow-y:auto\}/);
  assert.match(platform, /\.mines-top\{[^}]*env\(safe-area-inset-top,0px\)/);
});

test('cave hub, arena showdown and app shell apply safe-area insets and 320px compact fixes without losing precedence', () => {
  const shell = read('public', 'app-shell.css');
  const redesign = read('public', 'ui-redesign.css');
  const expedition = read('public', 'mine-expedition.css');
  const showcase = read('public', 'game-showcase.css');
  const live = read('public', 'game-showcase-live.css');
  const arena = read('public', 'game-showcase-arena.css');

  assert.match(shell, /body\.duel-live #tab-arena > #arena-pad\s*\{[^}]*env\(safe-area-inset-left,\s*0px\)/s);
  assert.match(redesign, /@media\s*\(max-width:\s*360px\)\s*and\s*\(max-height:\s*620px\)[\s\S]*?\.bottom-nav button\s*\{\s*min-height:\s*46px\s*!important;/);
  const compact320Index = expedition.lastIndexOf('@media (max-width: 340px) and (orientation: portrait)');
  const mobileFlowIndex = expedition.lastIndexOf('/* Mobile cave flow');
  assert.ok(compact320Index > mobileFlowIndex, '320px portrait cave node spacing override comes after the generic <=520px flow block');
  assert.match(showcase, /#platform-scene\.scene-lobby #platform-goals\s*\{[^}]*left:\s*max\(10px,\s*env\(safe-area-inset-left,\s*0px\)\)\s*!important;/s);
  assert.match(live, /#platform-scene\.scene-live \.mine-controls\s*\{[^}]*env\(safe-area-inset-left,\s*0px\)/s);
  assert.match(arena, /@media\s*\(max-width:\s*380px\)\s*\{[\s\S]*?#tab-arena \.ar-showdown-profile/);
});

test('arena showdown, cave mining, adventure world, and secondary panels avoid mobile portrait and short-landscape overlaps', () => {
  const arena = read('public', 'game-showcase-arena.css');
  const expedition = read('public', 'mine-expedition.css');
  const adv = read('public', 'adventure', 'adventure.css');
  const redesign = read('public', 'ui-redesign.css');
  const platform = read('public', 'platform.css');
  const showcase = read('public', 'game-showcase.css');
  const layout = read('public', 'platform-layout.css');

  // Arena: bottom-nav grid, arena-more stage preservation, header/x-bar clearance, ar-log z-index, and compact duel/landscape rules
  assert.match(arena, /body\.arena-live:not\(\.duel-live\)\s+\.bottom-nav\s*\{[\s\S]*?display:\s*grid\s*!important;/);
  assert.match(arena, /body\.arena-live:not\(\.arena-more\)\s+#tab-arena:not\(\.arena-fighting\)\s+\.arena-stage/);
  assert.match(arena, /body\.arena-live\.arena-more\s+#tab-arena:not\(\.arena-fighting\)\s+\.arena-stage\s*\{[\s\S]*?flex:\s*0\s+0\s+auto\s*!important;/);
  assert.match(arena, /body\.arena-live:not\(\.arena-more\)\s+#tab-arena\s+\.ar-showdown-header\s*\{[\s\S]*?top:\s*max\(46px,/);
  assert.match(arena, /#tab-arena\s+\.ar-log\s*\{[\s\S]*?z-index:\s*28\s*!important;/);
  assert.match(arena, /@media\s*\(max-width:\s*430px\)\s*\{[\s\S]*?body\.duel-live:not\(\.pad-stick\)\s+\.arena-pad/);

  // Cave mining: portrait flow ordering (HUD -> energy -> nodes -> area -> actions -> nav) and short-landscape padding
  assert.match(expedition, /body\.ck-cave\s+#ck-stage\s+\.ck-actions\s*\{[\s\S]*?position:\s*relative\s*!important;[\s\S]*?order:\s*3\s*!important;/);
  assert.match(expedition, /body\.ck-cave\s+#energy-container\s*\{[\s\S]*?top:\s*calc\(48px\s*\+\s*env\(safe-area-inset-top,\s*0px\)\)\s*!important;/);
  assert.match(expedition, /@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*520px\)\s*\{[\s\S]*?body\.ck-cave\s+#ck-stage\s*\{[\s\S]*?padding:\s*calc\(50px\s*\+\s*env\(safe-area-inset-top,\s*0px\)\)/);

  // Adventure world: status toast clears left/right HUD on <=460px portrait and royal cards scroll cleanly
  assert.match(adv, /\.adv-royal-card\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(adv, /@media\s*\(max-width:\s*460px\)\s*\{[\s\S]*?\.adv-status\s*\{[\s\S]*?inset-block-start:\s*auto;[\s\S]*?inset-block-end:\s*calc\(var\(--adv-bottom\)\s*\+\s*150px\);/);
  // التحكم السفلي لا يخرج عن الشاشة على أضيق هاتف، ويجلس فوق شريط التنقل لا تحته.
  assert.match(adv, /\.adv-hud--bottom\s*\{[^}]*max-width:\s*calc\(100vw\s*-\s*10px\);/);
  assert.match(adv, /@media\s*\(max-width:\s*360px\)\s*\{[\s\S]*?\.adv-pad\s*\{\s*width:\s*104px;\s*height:\s*46px;/);

  // Secondary tabs, workshop, summary, coach, and control settings modal
  assert.match(redesign, /#tab-friends\.active,\s*#play-panel-social\.active\s*\{[\s\S]*?justify-content:\s*flex-start\s*!important;[\s\S]*?overflow-y:\s*auto\s*!important;/);
  assert.match(platform, /\.coach-card\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(showcase, /#platform-scene\.scene-lobby\s+#platform-summary:not\(\[hidden\]\)\s*\{[\s\S]*?bottom:\s*100px\s*!important;/);
  assert.match(layout, /\.ctl-modal-card\s*\{\s*max-height:\s*88dvh;/);
});
