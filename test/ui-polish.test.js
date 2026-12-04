// M3/M4 من تدقيق 2026-12-03: تنبيه عابر موحّد بدل alert() الأصلي، كوتش dialog حقيقي،
// وحلقة expedition الـ2Hz تتبع تبويب المنجم. اختبارات مصدرية (نمط data-retention).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const expedition = fs.readFileSync(path.join(__dirname, '..', 'public', 'mine-expedition.js'), 'utf8');
const station = fs.readFileSync(path.join(__dirname, '..', 'public', 'station-ui.js'), 'utf8');
const platformCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'platform.css'), 'utf8');

test('M3: لا يبقى أي alert() في index.html — المسار كله عبر showToast', () => {
  assert.ok(!/\balert\s*\(/.test(html), 'index.html must not call alert() anymore');
  assert.match(html, /function showToast\(/, 'showToast is defined');
  assert.match(html, /window\.showToast = showToast/, 'exposed for station-ui.js');
  assert.match(html, /id="app-toast"[^>]*role="status"[^>]*aria-live="polite"[^>]*hidden/, 'toast node exists and starts hidden');
  // station-ui يمرّ عبر showToast مع احتياطي للنافذة الأصلية
  assert.match(station, /window\.showToast/, 'station-ui uses the unified toast');
});

test('M3: تنبيه التوست له أنماط ثابتة في platform.css', () => {
  assert.match(platformCss, /\.app-toast\{[^}]*position:fixed/, 'toast is a fixed layer');
  assert.match(platformCss, /\.app-toast\{[^}]*pointer-events:none/, 'toast never blocks clicks');
});

test('M3: كوتش أول مرة dialog حقيقي بـ aria-modal=true', () => {
  assert.match(html, /id="platform-coach"[^>]*role="dialog"[^>]*aria-modal="true"/, 'coach declares modality it visually enforces');
});

test('M4: لا استدعاء مكرر لـupdateArenaUI داخل switchTab', () => {
  assert.ok(!html.includes("if (tabId === 'arena') updateArenaUI();"), 'the duplicate guard line is gone');
  // السقف الوحيد: داخل كتلة if (tabId === 'arena') { ... }
  assert.match(html, /if \(tabId === 'arena'\) \{\s*\n\s*updateArenaUI\(\); syncArenaMode\(\); renderArenaIntent\(\);/, 'single arena update on entry');
});

test('M4: حلقة expedition تُدار عبر onTab وتتوقف خارج المنجم', () => {
  assert.match(expedition, /api\.onTab = \(tabId\)/, 'module exposes onTab');
  assert.match(expedition, /root\.clearInterval\(loopTimer\)/, 'loop can be stopped');
  assert.match(expedition, /if \(!miningTabActive\(\)\) stopLoop\(\);/, 'paused on boot when the default tab is not mining');
  assert.match(html, /window\.MiningExpedition\?\.onTab\?\.\(tabId\)/, 'switchTab drives the loop');
});
