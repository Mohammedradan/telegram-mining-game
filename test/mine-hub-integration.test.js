// تكامل عالم المنجم الحي (المرحلة 1): فحوص توصيل على مستوى المصدر بنفس نمط
// test/mine-adventure-route.test.js وtest/mine-expedition.test.js — الترتيب في الصفحة،
// الخطافات في dig-site.js، وحماقات الأداء/الحركة في CSS. لا اقتصاد في أي نقطة.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const html = read('public', 'index.html');
const dig = read('public', 'dig-site.js');
const css = read('public', 'mine-hub-scene.css');

test('page wiring: the world modules load before the dig site and the stylesheet ships with them', () => {
  assert.match(html, /<script src="\/mine-hub-world\.js\?v=\d+"><\/script>/, 'the world model script is referenced with a cache bump');
  assert.match(html, /<script src="\/mine-hub-scene\.js\?v=\d+"><\/script>/, 'the scene renderer script is referenced with a cache bump');
  assert.match(html, /<link rel="stylesheet" href="\/mine-hub-scene\.css\?v=\d+">/, 'the scene stylesheet is referenced with a cache bump');
  assert.ok(html.indexOf('<script src="/mine-hub-world.js') < html.indexOf('<script src="/dig-site.js'), 'the model loads before the dig site can use it');
  assert.ok(html.indexOf('<script src="/mine-hub-scene.js') < html.indexOf('<script src="/dig-site.js'), 'the renderer loads before the dig site can use it');
  assert.ok(html.indexOf('/clicker.css') < html.indexOf('/mine-hub-scene.css') && html.indexOf('/mine-hub-scene.css') < html.indexOf('/adventure/adventure.css'), 'the scene stylesheet ships with the other mining styles');
});

test('page wiring: the crew badge feeds the living scene from the real owned state (display only)', () => {
  assert.match(html, /window\.DigSite\?\.setHubCrew\?\.\(\{ bot: state\.owned && state\.owned\.bot, rig: state\.owned && state\.owned\.rig, robot: state\.equipment && state\.equipment\.robot \}\);/);
  const syncIdx = html.indexOf('window.ClickerFX?.sync({');
  const crewIdx = html.indexOf('setHubCrew');
  assert.ok(syncIdx > 0 && crewIdx > syncIdx, 'the crew feeds arrive with the regular UI refresh');
});

test('dig-site hooks: the scene is built once inside the play field and refreshed from real state only', () => {
  assert.match(dig, /hubScene = buildHubScene\(\);/, 'init builds the hub scene');
  assert.match(dig, /scene\.mount\(els\.world\)/, 'the layer mounts inside #ck-world, behind the machinery set');
  assert.match(dig, /function buildHubScene\(\) \{[\s\S]*?MineHubScene\.create/, 'the renderer comes from the shared module with a guard');
  assert.match(dig, /root\.MineHubWorld\.deriveWorldState\(/, 'the plan is derived through the pure model');
  // كل مصدر تغيّر حقيقي يدفع الخطة: المنجم/الطابق، الآلات، والطاقم
  assert.match(dig, /function updateMineScene\(\)[\s\S]*?pushHub\(\);\s*\}/, 'mine/floor/break changes push the plan');
  assert.match(dig, /function renderMachineryControls\([\s\S]*?pushHub\(\);\s*\}/, 'machine switches push the plan');
  assert.match(dig, /function setHubCrew\(crew\)[\s\S]*?pushHub\(\);/, 'crew changes push the plan');
  // الأحداث البصرية: تحطّم الصخرة ونبضة الوصول
  assert.match(dig, /function breakRock\(\) \{[\s\S]*?hubPulse\('break'\);/, 'a broken rock flashes the extraction face');
  assert.match(dig, /hubPulse\('arrival'\)/, 'arriving at a new cave flashes the entrance lamp');
  // دورة الحياة: الإخفاء/التبويب يوقفان الحركة، والعودة تشغّلها
  assert.match(dig, /function halt\(\) \{[\s\S]*?hubLive\(false\);/, 'halt pauses the scene');
  assert.match(dig, /if \(tabId === 'mining'\) \{ measure\(\); render\('idle'\); hubLive\(/, 're-entering the mining tab resumes the scene');
  assert.match(dig, /visibilitychange[\s\S]*?hubLive\(false\)[\s\S]*?hubLive\(true\)/, 'hiding the document pauses and showing it resumes');
  // التشخيص للاختبارات الخادمية: الحالة ظاهرة في inspect
  assert.match(dig, /hub: hubScene && typeof hubScene\.snapshot === 'function' \? hubScene\.snapshot\(\) : null/, 'inspect exposes the scene snapshot');
  assert.match(dig, /setHubCrew: safe\(setHubCrew\)/, 'setHubCrew is a safe public API');
});

test('dig-site economy isolation survives the hub integration', () => {
  // نفس حماية test/dig-site.test.js: لا منفذ إلى الشبكة أو التخزين أو حالة الصفحة عبر طبقة العالم
  const code = dig.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  for (const banned of [/\bfetch\b/, /XMLHttpRequest/, /\bWebSocket\b/, /localStorage/, /\/api\//, /handleMine/, /\bwindow\./]) {
    assert.doesNotMatch(code, banned, `dig-site.js must not reference ${banned}`);
  }
  // الطبقة الجديدة نفسها لا تلمس الاقتصاد: الخطة تُقرأ فقط
  const hubCode = read('public', 'mine-hub-scene.js');
  assert.doesNotMatch(hubCode, /\bgold\b\s*[+-]=/, 'the scene never mutates a gold-like counter');
  assert.doesNotMatch(hubCode, /\benergy\b/i, 'the scene never touches energy');
});

test('scene CSS: pointer-proof, pausable, reduced-motion safe and themed for all six mines', () => {
  assert.match(css, /\.mhw-scene \{[\s\S]*?pointer-events: none;/, 'the layer never eats taps');
  assert.match(css, /\.mhw-scene\[data-live="0"\] \*, \.mhw-scene\[data-motion="off"\] \* \{ animation: none !important; \}/, 'a hidden or paused scene stops every animation');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'the system reduced-motion preference disables the scene animations');
  assert.match(css, /\.mhw-scene\[data-quality="low"\]/, 'low quality drops the heavy effects');
  for (const mine of ['stone', 'iron', 'gold', 'crystal', 'lava', 'legendary']) {
    assert.match(css, new RegExp(`\\.mhw-scene\\[data-mine="${mine}"\\]`), `theme for the ${mine} mine`);
  }
  // الحركة في المصعد transform فقط (بلا إعادة تخطيط لكل إطار)
  const cage = css.match(/@keyframes mhw-cage \{[\s\S]*?\}\n/);
  assert.ok(cage, 'the cage keyframes exist');
  assert.match(cage[0], /translateY\(var\(--mhw-cage-travel\)\)/, 'the cage rides on transform');
  assert.doesNotMatch(cage[0], /top:/, 'the cage does not animate layout properties');
  // العربة والسير كذلك: حركة transform فقط
  assert.match(css, /@keyframes mhw-cart-run \{[\s\S]*?translateX\(var\(--mhw-cart-travel\)\)/);
  assert.match(css, /@keyframes mhw-belt \{[^}]*translateX/);
});

test('scene CSS: small phones and short fields degrade instead of clipping the play field', () => {
  assert.match(css, /@container \(max-height: 300px\)/, 'short fields hide the deep shaft and dust');
  assert.match(css, /@supports not \(container-type: size\)/, 'an explicit fallback for browsers without container queries');
  assert.match(css, /@media \(max-width: 340px\)/, 'the narrowest phones drop the least important props');
  // لا صور خارجية في ملف المشهد: كل الرسم تدرّجات (أداء أفضل على الهواتف وتحميلات أصغر)
  assert.doesNotMatch(css, /url\(/, 'the scene paints with gradients only — no image downloads');
});
