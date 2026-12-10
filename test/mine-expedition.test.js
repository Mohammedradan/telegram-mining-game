'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Expedition = require('../public/mine-expedition');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'public/mine-expedition.css'), 'utf8');
const stationCss = fs.readFileSync(path.join(root, 'public/station.css'), 'utf8');
const clickerCss = fs.readFileSync(path.join(root, 'public/clicker.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'public/mine-expedition.js'), 'utf8');

const snapshot = (over = {}) => ({
  size: { W: 320, H: 640 },
  miner: { x: 0.5, y: 0.7 },
  mine: {
    index: 0,
    unlocked: 0,
    breaks: 0,
    floor: 'lower',
    transitions: 0,
    definition: { id: 'stone', name: 'المنجم الحجري', depth: '120 م', ore: 'نحاس وحديد' },
  },
  machinery: { drill: false, conveyor: false, worker: false },
  ...over,
});

test('discovery saves are normalized, deduped and tied to known caches', () => {
  const dirty = {
    'Stone!!': ['toolkit', 'toolkit', 'not-a-cache'],
    lava: ['secret', ' secret ', 'missing'],
    broken: 'toolkit',
  };
  const clean = Expedition.normalizeDiscoveries(dirty);
  assert.deepEqual(clean, { stone: ['toolkit'], lava: ['secret'] });
  const once = Expedition.markDiscovery(clean, 'stone', 'secret');
  assert.deepEqual(Expedition.normalizeDiscoveries(once), { stone: ['toolkit', 'secret'], lava: ['secret'] });
  assert.equal(Expedition.discoveryCount(clean, 'stone'), 1);
});

test('objectives describe real progress from DigSite state and saved discoveries', () => {
  const start = Expedition.objectiveSnapshot(snapshot(), {});
  assert.deepEqual(start.map((item) => item.id), ['rocks', 'upper', 'machinery', 'caches', 'next']);
  assert.deepEqual(start.map((item) => item.done), [false, false, false, false, false]);
  assert.equal(start.find((item) => item.id === 'machinery').current, 0);

  const powered = snapshot({
    mine: { index: 1, unlocked: 1, breaks: 3, floor: 'upper', transitions: 1, definition: { id: 'iron' } },
    machinery: { drill: true, conveyor: true, worker: true },
    miner: { x: 0.89, y: 0.63 },
  });
  const discoveries = { iron: ['toolkit', 'secret'] };
  const done = Expedition.objectiveSnapshot(powered, discoveries);
  assert.ok(done.every((item) => item.done), JSON.stringify(done));
  assert.equal(done.find((item) => item.id === 'caches').detail, `2 من ${Expedition.CACHE_DEFS.length} مخابئ`);
});

test('secret cache opens only after enough mining and a server-started machinery shift', () => {
  const toolkit = Expedition.CACHE_DEFS.find((cache) => cache.id === 'toolkit');
  const secret = Expedition.CACHE_DEFS.find((cache) => cache.id === 'secret');
  const beforeBreaks = snapshot();
  assert.equal(Expedition.cacheState(toolkit, beforeBreaks, {}), 'locked');

  const nearToolkit = snapshot({ mine: { ...snapshot().mine, breaks: 1 }, miner: { x: toolkit.x, y: toolkit.y } });
  assert.equal(Expedition.cacheState(toolkit, nearToolkit, {}), 'ready');

  const secretNeedsPower = snapshot({ mine: { ...snapshot().mine, breaks: 2 }, miner: { x: secret.x, y: secret.y }, machinery: { drill: true, conveyor: true, worker: false } });
  assert.equal(Expedition.cacheState(secret, secretNeedsPower, {}), 'needs-power');

  const secretPowered = snapshot({ mine: { ...snapshot().mine, breaks: 2 }, miner: { x: secret.x, y: secret.y }, machinery: { drill: true, conveyor: true, worker: true } });
  assert.equal(Expedition.cacheState(secret, secretPowered, {}), 'ready');
  assert.equal(Expedition.cacheState(secret, secretPowered, { stone: ['secret'] }), 'found');
});

test('each cave places caches in distinct reachable locations and checks the displayed position', () => {
  const toolkit = Expedition.CACHE_DEFS.find((cache) => cache.id === 'toolkit');
  const secret = Expedition.CACHE_DEFS.find((cache) => cache.id === 'secret');
  const layouts = Expedition.CACHE_POSITIONS.map((layout) => `${layout.toolkit.x},${layout.toolkit.y}:${layout.secret.x},${layout.secret.y}`);
  assert.equal(Expedition.CACHE_POSITIONS.length, Expedition.MINES.length);
  assert.equal(new Set(layouts).size, Expedition.MINES.length);
  for (const layout of Expedition.CACHE_POSITIONS) {
    for (const position of Object.values(layout)) {
      assert.ok(position.x >= 0.08 && position.x <= 0.92);
      assert.ok(position.y >= 0.34 && position.y <= 0.88);
    }
  }
  const stonePosition = Expedition.cachePosition(toolkit, 0);
  const ironPosition = Expedition.cachePosition(toolkit, 1);
  assert.notDeepEqual(stonePosition, ironPosition);
  assert.ok(stonePosition.y >= 0.56);
  assert.ok(ironPosition.y >= 0.56);

  const ironSecretPosition = Expedition.cachePosition(secret, 1);
  assert.ok(ironSecretPosition.y >= 0.34 && ironSecretPosition.y < 0.56);
  const ironMine = snapshot({
    miner: ironSecretPosition,
    mine: { ...snapshot().mine, index: 1, breaks: 2, definition: { id: 'iron' } },
    machinery: { drill: true, conveyor: true, worker: true },
  });
  assert.equal(Expedition.cacheState(secret, ironMine, {}), 'ready');
  assert.equal(Expedition.cacheNear(secret, snapshot({
    miner: Expedition.cachePosition(secret, 0),
    mine: { ...snapshot().mine, index: 1, breaks: 2, definition: { id: 'iron' } },
  })), false);
});

test('expanded mining shell is wired, responsive and focusable', () => {
  assert.match(html, /href="\/mine-expedition\.css\?v=\d+"/);
  assert.match(html, /href="\/station\.css\?v=\d+"/);
  assert.match(html, /src="\/mine-expedition\.js\?v=\d+"/);
  const titleStart = html.indexOf('<div class="ck-screen-title">');
  const titleEnd = html.indexOf('</div>', titleStart);
  assert.ok(titleStart >= 0 && titleEnd > titleStart, 'the decorative mining title exists');
  assert.doesNotMatch(html.slice(titleStart, titleEnd + 6), /id="adv-open"/,
    'the adventure entry is not nested in the title hit area');
  assert.match(html, /<button id="adv-open"[^>]*class="ck-adventure-open"/,
    'the adventure entry remains an explicit button');
  assert.match(css, /body\.ck-cave \.ck-screen-title \{ display: none !important; \}/);
  assert.match(css, /\.ck-adventure-open \{[^}]*position: fixed;[^}]*top: max\(0px, env\(safe-area-inset-top, 0px\)\);[^}]*left: max\(8px, env\(safe-area-inset-left, 0px\)\);[^}]*width: 158px;[^}]*height: 44px;/s,
    'the adventure entry has its own safe 44px top-left hit target');
  assert.match(css, /body\.ck-cave \.ck-adventure-open \{ display: flex; \}/,
    'the adventure entry is visible only in the cave hub');
  assert.match(html, /id="i-fullscreen"/);
  assert.equal(html.includes('\\n  <link'), false, 'no literal newline text can leak into the head');
  assert.match(css, /body\.ck-cave\s*\{[^}]*max-width:\s*none/s);
  assert.match(css, /\.ck-fullscreen-toggle/);
  assert.match(css, /body\.ck-mining-focus/);
  // النسخة المبسّطة: شريط الخريطة/الأهداف أُزيل من DOM، وأنماطه القديمة لم تعد تُبنى
  assert.doesNotMatch(script, /ck-expedition-rail'/);
  assert.doesNotMatch(html, /ck-map-panel|ck-goals-panel/);
  assert.match(css, /\.ck-catwalk-upper\s*\{[^}]*left:\s*3%;[^}]*right:\s*48%;[^}]*top:\s*49%;/);
  assert.match(css, /\.ck-catwalk-lower\s*\{[^}]*left:\s*50%;[^}]*right:\s*2%;[^}]*top:\s*64%;/);
  assert.match(css, /\.ck-catwalk-lower::after\s*\{[^}]*height:\s*clamp\(70px,\s*28vh,\s*180px\)/);
  assert.match(css, /@media\s*\(max-width:\s*520px\)/);
  assert.match(css, /body\.ck-cave \.ck-node \{ --ck-node: clamp\(44px, 8vh, 48px\) !important; \}/, 'mobile expedition medals keep at least a 44px touch target');
  assert.match(css, /@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*560px\)/);
  assert.match(css, /@media\s*\(min-width:\s*760px\)/);
  assert.match(css, /data-conveyor="on"\]\s*\.ck-ore-cart/);
  assert.match(css, /data-drill="off"\]\s*\.ck-drill-cart/);
  assert.match(css, /data-secret-open="true"\]\s*\.ck-treasure-vault/);
  assert.match(css, /body\.ck-cave #ck-stage \{[^}]*position: relative;[^}]*display: block;[^}]*flex: 1 1 0;/s,
    'the mining stage is a full-bleed positioning context');
  assert.match(css, /body\.ck-cave #ck-stage \.ck-area \{[^}]*position: absolute;[^}]*inset: 0;/s,
    'the cave art fills the stage without changing the scene dimensions');
  assert.match(css, /body\.ck-cave \.ck-hud \{[^}]*position: fixed;/s,
    'the balance and sound controls stay in the fixed toolbar');
  assert.match(css, /body\.ck-cave #energy-container \{[^}]*position: fixed;/s,
    'energy is a separate fixed HUD panel');
  assert.match(css, /body\.ck-cave \.bottom-nav \{[^}]*position: relative;[^}]*align-self: center;/s,
    'navigation remains in the flow layout for advanced scene compatibility');
  assert.match(css, /body\.ck-cave \.ck-nodes \{[^}]*position: relative;[^}]*z-index: 3;/s,
    'the medals are anchored in the flow layout for advanced scene compatibility');
  const mobileFlow = css.slice(css.lastIndexOf('/* Mobile cave flow'));
  assert.match(mobileFlow, /body\.ck-cave #ck-stage \.ck-nodes \{[^}]*margin-top: calc\(56px \+ env\(safe-area-inset-top, 0px\)\) !important;/s,
    'the medal rail clears the toolbar including the device safe-area inset for classic mode');
  const mobileField = css.slice(css.lastIndexOf('/* Restore a real portrait-phone flex field'));
  assert.match(mobileField, /@media\s*\(max-width:\s*520px\)\s*and\s*\(orientation:\s*portrait\)/);
  assert.match(mobileField, /body\.ck-cave #ck-stage \.ck-area \{[^}]*flex: 1 1 auto !important;[^}]*height: auto !important;[^}]*min-height: 220px !important;/s,
    'the mobile field regains a measurable flex height after leaving absolute positioning');
  assert.match(mobileField, /--rock-w: max\(110px, min\(36vw, 150px\)\) !important;/,
    'the mining target keeps a non-zero touch width on portrait phones');
  assert.match(mobileField, /--miner-h: max\(120px, min\(38vw, 150px\)\) !important;/,
    'the miner keeps a visible portrait-phone height');
});

test('expedition layer grants no economy or server rewards from the client', () => {
  assert.doesNotMatch(script, /\/api\//);
  assert.doesNotMatch(script, /fetch\(/);
  assert.doesNotMatch(script, /gold\s*\+=|ores\[[^\]]+\]\s*\+=/);
  assert.match(script, /لا تمنح ولا تخصم ذهباً/);
});


test('the echo station no longer floats an entry over the mining screen', () => {
  const stationUi = fs.readFileSync(path.join(root, 'public/station-ui.js'), 'utf8');
  // لا يُلحق أي زرّ عائم بـ#ck-stage؛ الزرّ يُنشأ مخفياً وخارج ترتيب التركيز ويُبقى للتشغيل البرمجي فقط
  assert.doesNotMatch(stationUi, /entryHost/, 'nothing is appended to the mining stage any more');
  assert.match(stationUi, /entry\.hidden=true;entry\.tabIndex=-1;/, 'the legacy entry is hidden and unreachable by keyboard');
  assert.match(stationUi, /start,close\}\)/, 'the station stays reachable programmatically for tests and later phases');
  assert.match(css, /\.ck-adventure-open \{[^}]*top: max\(0px, env\(safe-area-inset-top, 0px\)\);[^}]*left: max\(8px, env\(safe-area-inset-left, 0px\)\);/s,
    'the adventure launcher keeps its own top-left hit target');
});


test('echo station controls stay interactive while the classic mining stage is inert', () => {
  assert.match(stationCss, /body\.station-open #ck-stage\s*\{[^}]*pointer-events:\s*none\s*!important;?\s*\}/s,
    'the dimmed classic stage cannot intercept station touches');
  assert.match(stationCss, /body\.station-open #ck-stage \*\s*\{\s*pointer-events:\s*none\s*!important;?\s*\}/,
    'all classic descendants, including the joystick, are inert while the station is open');
  assert.match(stationCss, /body\.station-open #station-view\s*\{[^}]*z-index:\s*140\s*!important;?[^}]*pointer-events:\s*auto\s*!important;?\s*\}/s,
    'the station overlay is above fixed mining controls and opts back into pointer events');
  assert.match(stationCss, /body\.station-open #station-view \*\s*\{\s*pointer-events:\s*auto\s*!important;?\s*\}/,
    'station buttons and canvas controls remain interactive inside the overlay');
  assert.match(html, /href="\/station\.css\?v=\d+"/,
    'the new station interaction rules are not hidden by a cached stylesheet');
});


test('upgrade backdrop stays above fixed mining controls and machine console', () => {
  const sheetRule = clickerCss.match(/\.ck-sheet\s*\{[^}]*\}/s)?.[0];
  assert.ok(sheetRule, 'the upgrade sheet CSS rule exists');
  const sheetZ = Number(sheetRule.match(/z-index:\s*(\d+)/)?.[1]);
  assert.ok(Number.isFinite(sheetZ), 'the upgrade sheet has a numeric stacking level');
  assert.ok(sheetZ > 120, 'upgrade backdrop must cover the machine console layer');
  assert.ok(sheetZ > 46, 'upgrade backdrop must cover the fixed adventure launcher');
  assert.match(html, /href="\/clicker\.css\?v=\d+"/,
    'the stacking fix must be loaded by the current stylesheet version');
});

test('v22 mobile portrait and short-landscape rules declutter the cave field and anchor controls inside #click-area', () => {
  const v22 = css.slice(css.indexOf('/* ===== V22:'));
  assert.ok(v22.length > 0, 'v22 responsive declutter section exists');
  assert.match(v22, /body\.ck-cave #ck-world:has\(> \.mhw-scene\) \.ck-mine-set > \.ck-cave-layer[\s\S]*?opacity:\s*0\s*!important;/,
    'redundant decorative overlays step aside when the live hub scene is mounted');
  assert.match(v22, /@media \(orientation: landscape\) and \(max-height: 560px\)[\s\S]*?body\.ck-cave \.ck-hud \.ck-fullscreen-toggle span \{\s*display: none !important;\s*\}/,
    'short-landscape phones hide the fullscreen text label so it cannot overflow onto the sound button');
  assert.match(v22, /@media \(orientation: landscape\) and \(max-height: 560px\)[\s\S]*?body\.ck-cave #ck-stage \.ck-dig \{[^}]*right: 8px !important;[^}]*bottom: 8px !important;/s,
    'short-landscape phones reset #ck-dig to the field corner instead of inheriting the 286px desktop offset');
  assert.match(v22, /@media \(max-width: 520px\) and \(orientation: portrait\)[\s\S]*?body\.ck-cave #ck-stage \.ck-machine-console \{[^}]*top: 4px !important;[^}]*left: 6px !important;/s,
    'portrait phones keep the machine console anchored in the top-left corner of #ck-world rather than over the miner');
});

