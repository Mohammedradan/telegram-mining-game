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


