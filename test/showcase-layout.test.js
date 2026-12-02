'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/game-showcase.css'), 'utf8');
const liveCss = fs.readFileSync(path.join(root, 'public/game-showcase-live.css'), 'utf8');

test('the redesigned lobby keeps the mine picker and workshop entry reachable', () => {
  assert.match(html, /id="mine-select"/);
  assert.match(html, /id="open-workshop-overlay"/);
  assert.match(html, /game-showcase\.css\?v=\d+/, 'the showcase stylesheet uses an explicit cache-busting version');
  assert.match(css, /#platform-scene\.scene-lobby \.overlay-row \{[\s\S]*?display: grid !important;/);
  assert.doesNotMatch(css, /#platform-scene\.scene-lobby \.overlay-row,\s*#platform-scene\.scene-lobby \.overlay-mission \{\s*display: none !important;/);
  assert.match(css, /@media \(max-width: 600px\) \{[\s\S]*?#platform-scene\.scene-lobby \.overlay-row \{[\s\S]*?display: flex !important;/);
});

test('a restored paused run keeps goal options clickable without letting the empty panel intercept Resume', () => {
  assert.match(css, /#platform-scene #platform-goals \{\s*pointer-events: none !important;\s*\}/);
  assert.match(css, /#platform-scene #platform-goals \.goal-option \{\s*pointer-events: auto !important;\s*\}/);
});

test('live mobile header keeps utility controls inside the phone viewport', () => {
  assert.match(liveCss, /@media \(max-width: 600px\)[\s\S]*?body #platform-scene\.scene-live \.mine-topbar \{[\s\S]*?height: 44px !important;[\s\S]*?padding: 3px 6px !important;/);
  assert.match(liveCss, /body #platform-scene\.scene-live \.mine-heading-actions button \{[\s\S]*?width: 36px !important;[\s\S]*?height: 36px !important;[\s\S]*?padding: 4px !important;/);
  assert.match(liveCss, /body #platform-scene\.scene-live \.mine-title,\s*body #platform-scene\.scene-live \.mine-economy \{ display: none !important; \}/);
  assert.match(liveCss, /#platform-scene\.scene-live \.adv-topbar-brand \{\s*display: none !important;\s*pointer-events: none !important;/);
});

test('mobile portrait and landscape fixes keep live HUD/controls visible and lobby controls unclipped', () => {
  const arenaCss = fs.readFileSync(path.join(root, 'public/game-showcase-arena.css'), 'utf8');
  assert.doesNotMatch(arenaCss, /#platform-scene\.scene-lobby\s+\.overlay-row/, 'arena stylesheet must not override lobby action rows');
  assert.match(css, /@media \(max-width: 600px\)[\s\S]*#platform-scene\.scene-lobby #platform-goals \{[\s\S]*?bottom: 120px !important;/);
  assert.match(css, /@media \(max-height: 520px\) and \(orientation: landscape\)[\s\S]*#platform-scene\.scene-lobby \.mine-hero-bar \{[\s\S]*?flex-direction: row !important;/);
  assert.match(liveCss, /@media \(max-width: 1023px\), \(max-height: 520px\) and \(orientation: landscape\)[\s\S]*?#platform-scene\.scene-live \.mine-hero-bar \{\s*display: none !important;/);
  assert.match(liveCss, /#platform-scene\.scene-live \.hud-pause \.ui-icon \{\s*display: block !important;/);
  assert.match(liveCss, /#platform-scene\.scene-live \.mine-controls-actions \.action-btn \.ui-icon \{\s*display: block !important;/);
  assert.match(liveCss, /body #platform-scene\.scene-live \.mine-heading-actions #open-guide-top \{\s*position: relative !important;/);
});

test('lobby wrapper removes blank ck-hud space, positions resume cleanly, and preserves landscape hero bar', () => {
  const layoutCss = fs.readFileSync(path.join(root, 'public/platform-layout.css'), 'utf8');
  assert.match(
    layoutCss,
    /body:has\(#tab-play\.active #play-panel-adventure\.active #platform-scene:not\(\[hidden\]\)\) \.ck-hud \{\s*display: none !important;/,
    'empty .ck-hud flex bar is hidden across both lobby and live platform views',
  );
  assert.match(
    css,
    /#platform-scene\.scene-lobby #platform-start,\s*#platform-scene\.scene-lobby #platform-resume,\s*#platform-scene\.scene-lobby \.adv-golden-cta \{\s*position: absolute !important;/,
    'resume CTA shares absolute positioning instead of collapsing at top-left behind guide icon',
  );
  assert.match(
    css,
    /#platform-scene\.scene-lobby:has\(#platform-overlay:not\(\[hidden\]\)\) > \.mine-hero-bar,\s*#platform-scene\.scene-lobby \.mine-hero-bar \{/,
    'landscape lobby hero selector outranks platform-polish overlay hide rule',
  );
});

test('live mobile jump button and status banner keep clean specificity over desktop layout', () => {
  const gameJs = fs.readFileSync(path.join(root, 'public/platform-game.js'), 'utf8');
  assert.match(
    liveCss,
    /#platform-scene\.scene-live \.mine-controls-actions \.action-btn\.jump-btn:not\(\.climb-btn\) \{[\s\S]*?position: relative !important;/,
    'mobile touch grid resets .jump-btn:not(.climb-btn) with >= (1,5,0) specificity',
  );
  assert.match(
    liveCss,
    /@media \(max-width: 600px\)[\s\S]*?#platform-scene\.scene-live \.mine-controls-actions \.action-btn\.jump-btn:not\(\.climb-btn\) \{\s*width: 46px !important;\s*height: 46px !important;/,
    'portrait phone sizing overrides 88px desktop jump dimensions',
  );
  assert.match(
    liveCss,
    /@media \(max-height: 520px\) and \(orientation: landscape\)[\s\S]*?#platform-scene\.scene-live \.mine-controls-actions \.action-btn\.jump-btn:not\(\.climb-btn\) \{\s*width: 40px !important;\s*height: 40px !important;/,
    'landscape phone sizing overrides 88px desktop jump dimensions',
  );
  assert.match(
    liveCss,
    /#platform-scene\.scene-live #platform-status\.mine-status--hint,[\s\S]*?display: none !important;/,
    'desktop keyboard hint banner stays hidden on mobile with >= (2,2,0) specificity',
  );
  assert.match(
    gameJs,
    /skillBtn\.style\.opacity\s*=\s*cd\s*>\s*0\s*\?\s*'0\.56'\s*:\s*'';/,
    'skill button clears inline opacity when ready so --ctl-opacity applies uniformly',
  );
});

test('mobile live stage uses clean cavern artwork and non-overlapping status banner below top HUD', () => {
  const rendererJs = fs.readFileSync(path.join(root, 'public/platform-renderer.js'), 'utf8');
  const gameJs = fs.readFileSync(path.join(root, 'public/platform-game.js'), 'utf8');
  assert.ok(fs.existsSync(path.join(root, 'public/assets/cave-live-clean.jpg')), 'clean cavern backdrop image exists');
  assert.match(liveCss, /@media \(max-width: 1023px\), \(max-height: 520px\) and \(orientation: landscape\)[\s\S]*?#platform-scene\.scene-live \.mine-stage \{[\s\S]*?cave-live-clean\.jpg/,
    'mobile live stage overrides baked-UI showcase artwork with clean cavern backdrop');
  assert.match(rendererJs, /cave-live-clean\.jpg/, 'canvas renderer switches to clean cavern backdrop when mobile HUD is active');
  assert.match(
    liveCss,
    /#platform-scene\.scene-live #platform-status:not\(\.mine-status--hint\) \{[\s\S]*?top: 52px !important;\s*bottom: auto !important;[\s\S]*?white-space: normal !important;\s*overflow: visible !important;\s*text-overflow: clip !important;/,
    'mobile live status toast floats below top HUD and wraps cleanly without ellipsis clipping',
  );
  assert.match(
    liveCss,
    /@media \(max-width: 600px\)[\s\S]*?#platform-scene\.scene-live #platform-status:not\(\.mine-status--hint\) \{[\s\S]*?top: 78px !important;\s*bottom: auto !important;/,
    'portrait live status toast clears both HUD rows and never collides with bottom touch controls',
  );
  assert.match(
    liveCss,
    /@media \(max-height: 520px\) and \(orientation: landscape\)[\s\S]*?#platform-scene\.scene-live #platform-status:not\(\.mine-status--hint\) \{[\s\S]*?top: 46px !important;\s*bottom: auto !important;/,
    'short-landscape live status toast floats below top HUD instead of crowding the joystick and action buttons',
  );
  assert.match(gameJs, /mine-status--fade/, 'transient live status toast auto-fades cleanly during active runs');
  assert.match(gameJs, /if \(!live\) clearStatusFade\(\);/, 'status toast remains visible outside active live play');
});

test('mobile lobby top header, XP bar, and hero strip stay compact without RTL XP reversal or duplicate Guide button', () => {
  assert.match(html, /<span class="lobby-level-badge" dir="ltr">Lv\.12<\/span>/, 'level badge isolates LTR text');
  assert.match(html, /<span class="lobby-xp-text" dir="ltr">520 \/ 800 XP<\/span>/, 'XP progress text isolates LTR order');
  assert.match(css, /\.lobby-xp-text\s*\{[\s\S]*?direction:\s*ltr;\s*unicode-bidi:\s*isolate;/, 'XP text enforces LTR isolation');
  assert.match(css, /#platform-scene\.scene-lobby \.mine-heading-actions #open-guide-top\s*\{\s*display:\s*none !important;\s*\}/,
    'lobby hides duplicate topbar guide button because #open-guide is shown inside the stage');
  assert.match(liveCss, /body #platform-scene\.scene-live \.mine-heading-actions #open-guide-top/,
    'live gameplay retains the topbar guide button once the lobby overlay hides');
  assert.match(
    css,
    /@media \(max-width: 600px\)\s*\{\s*#platform-scene\.scene-lobby\s*\{\s*gap:\s*3px !important;/,
    'mobile portrait lobby reduces vertical stack gap between top bars',
  );
  assert.match(
    css,
    /@media \(max-width: 600px\)[\s\S]*?#platform-scene\.scene-lobby \.mine-heading-actions button\s*\{\s*width:\s*32px !important;\s*height:\s*28px !important;/,
    'mobile portrait lobby topbar actions use compact 32x28 buttons',
  );
  assert.match(
    css,
    /@media \(max-width: 600px\)[\s\S]*?#platform-scene\.scene-lobby \.mine-hero-btn\s*\{[\s\S]*?min-height:\s*36px !important;/,
    'mobile portrait lobby hero cards use compact 36px height',
  );
});

test('mobile live joystick stays translucent over cavern art and scales up comfortably across portrait and landscape', () => {
  assert.match(
    liveCss,
    /#platform-scene\.scene-live \.joystick-base\s*\{[\s\S]*?rgba\(14,\s*34,\s*62,\s*0\.12\),\s*rgba\(7,\s*16,\s*32,\s*0\.22\)/,
    'live joystick base uses translucent glass gradient so the cavern remains visible behind it',
  );
  assert.match(
    liveCss,
    /#platform-scene\.scene-live \.mine-controls \.virtual-joystick\s*\{[\s\S]*?opacity:\s*var\(--ctl-opacity,\s*0\.78\)\s*!important;/,
    'live joystick respects user control opacity setting',
  );
  assert.match(
    liveCss,
    /@media \(max-width: 600px\)[\s\S]*?#platform-scene\.scene-live \.mine-controls \.virtual-joystick\s*\{\s*width:\s*clamp\(98px,\s*26vw,\s*114px\)\s*!important;/,
    'portrait live joystick uses enlarged thumb footprint',
  );
  assert.match(
    liveCss,
    /@media \(max-height: 520px\) and \(orientation: landscape\)[\s\S]*?#platform-scene\.scene-live \.mine-controls \.virtual-joystick\s*\{\s*width:\s*clamp\(94px,\s*25dvh,\s*112px\)\s*!important;/,
    'landscape live joystick uses enlarged thumb footprint',
  );
});




