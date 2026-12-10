// تكامل التبديل بين الوضعين (المرحلة 1 + الضابط #10): الوضع المتقدم افتراضي والكلاسيكي
// بديل محفوظ — التبديل يبدّل العرض فقط: لا ops خادمية، لا حالة لاعب، لا إعادة تحميل.
// فحوص على مستوى المصدر بنفس نمط بقية الاختبارات: العقد لا يتغير بإعادة الصياغة.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

const toggleStart = html.indexOf('function toggleMode() {');
const restoreStart = html.indexOf('function restoreMode() {');
const wiringStart = html.indexOf('// ربط أزرار التبديل');
assert.ok(toggleStart > 0 && restoreStart > toggleStart && wiringStart > restoreStart,
  'toggleMode, restoreMode and the button wiring all exist in mountAdventureMine');
const toggleBody = html.slice(toggleStart, restoreStart);
const restoreBody = html.slice(restoreStart, wiringStart);

test('both toggle buttons are wired to the same toggleMode without a reload', () => {
  assert.match(html, /getElementById\('adv-mode-toggle'\)\?\.addEventListener\('click', toggleMode\)/, 'the advanced-scene button toggles the mode');
  assert.match(html, /getElementById\('adv-mode-toggle-classic'\)\?\.addEventListener\('click', toggleMode\)/, 'the classic-scene button toggles back');
  assert.match(html, /<symbol id="i-swap"|<symbol id="i-pickaxe"/, 'the toggles reuse existing sprite icons');
  // لا reload في أي اتجاه: لا location.reload ولا location.href داخل المقطع
  const slice = html.slice(toggleStart, wiringStart + 400);
  assert.doesNotMatch(slice, /location\.(reload|href|assign)/, 'mode switching never reloads the page');
});

test('toggleMode swaps visibility and body classes in both directions only', () => {
  // الكلاسيكي: إخفاء المتقدم + إظهار الكلاسيكي + إدارة الأصناف + إيقاف المشهد
  assert.match(toggleBody, /sceneEl\.hidden = true;\s*classicEl\.hidden = false;/);
  assert.match(toggleBody, /classList\.add\('ck-cave', 'ck-classic-mode'\)/);
  assert.match(toggleBody, /classList\.remove\('ck-adv-mode'\)/);
  assert.match(toggleBody, /currentWorld\(\)\.scene\?\.hide\(\)/, 'the advanced scene pauses when classic takes over');
  // المتقدم: العكس تماماً
  assert.match(toggleBody, /sceneEl\.hidden = false;\s*classicEl\.hidden = true;/);
  assert.match(toggleBody, /classList\.add\('ck-cave', 'ck-adv-mode'\)/);
  assert.match(toggleBody, /classList\.remove\('ck-classic-mode'\)/);
  assert.match(toggleBody, /currentWorld\(\)\.scene\?\.show\(\)/);
  assert.match(toggleBody, /refreshHud\?\.\(\)/, 'the HUD repaints on return');
  // المقطع الحي لا يعلق تحت شاشة كلاسيكية مخفية
  assert.match(toggleBody, /if \(hubViewOpen\) setHubView\(false\)/, 'entering classic closes the hub view');
  // الكلاسيكي يستيقظ عبر خطافه المعتاد
  assert.match(toggleBody, /DigSite\?\.onTab\?\.\('mining'\)/, 'the classic dig site resumes its tab lifecycle');
});

test('toggleMode is display-only: no ops, no fetch, no player state, no economy', () => {
  const code = toggleBody.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  for (const banned of [/\bfetch\b/, /XMLHttpRequest/, /\bWebSocket\b/, /issue\(/, /applyCommand/, /state\.sync/, /state\.gold/, /handleMine/, /localStorage\.getItem/]) {
    assert.doesNotMatch(code, banned, `toggleMode must not reference ${banned} — switching views never touches the simulation`);
  }
});

test('the choice persists under one key in both directions and restores on boot', () => {
  assert.match(toggleBody, /localStorage\.setItem\('minequest\.mine-mode', adv\.classic \? 'classic' : 'advanced'\)/,
    'every toggle writes the current mode');
  assert.match(restoreBody, /localStorage\.getItem\('minequest\.mine-mode'\)/, 'boot reads the saved mode');
  assert.match(restoreBody, /adv\.classic = saved === 'classic'/, 'only the exact classic value selects classic');
  // الاستعادة تطبّق نفس الأصناف والظهور — بلا تشغيل للمشهد (يُستأنف عبر switchTab)
  assert.match(restoreBody, /sceneEl\.hidden = true;[\s\S]*?classList\.add\('ck-cave', 'ck-classic-mode'\)/);
  assert.match(restoreBody, /sceneEl\.hidden = false;[\s\S]*?classList\.add\('ck-cave', 'ck-adv-mode'\)/);
  // وضع غير معروف/تالف يسقط إلى المتقدم (الافتراضي)
  assert.match(restoreBody, /\} catch \(e\) \{\}/, 'a corrupt store cannot break boot');
});

test('defaults ship advanced-first: adv-scene visible, ck-stage hidden, body class adv', () => {
  const sceneTag = html.match(/<div id="adv-scene"[^>]*>/)[0];
  assert.doesNotMatch(sceneTag, /\bhidden\b/, 'adv-scene is not hidden by default');
  assert.match(html, /<div id="ck-stage"[^>]* hidden>/, 'the classic stage ships hidden');
  assert.match(html, /sceneEl\.hidden = false;\s*classicEl\.hidden = true;\s*document\.body\.classList\.add\('ck-cave', 'ck-adv-mode'\)/,
    'the boot path also lands on advanced mode');
});
