'use strict';
// عطلان وقعا فعلاً في شاشة المغامرة (لقطات اللاعب، 656×~420 أفقي):
//   1) زر «مخزن الموارد» استدعى #i-chest وهي غير موجودة في مكتبة الرموز، فظهر
//      مربعاً فارغاً — رابط ميت لا يشتكي منه أحد لأن <use> يفشل بصمت.
//   2) حزمة أزرار السياق اليمنى كانت شبكة ٣ أعمدة في كبسولة عائمة، فابتلعت نحو
//      ربع المشهد فوق الطوابق. القاعدة الآن شريط عمودي رفيع على الحافة.
// هذا الملف يمنع عودة أي منهما.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public', 'tabs-redesign.css'), 'utf8');

test('every <use href="#..."> in the page resolves to a real <symbol>', () => {
  const defs = new Set([...html.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]));
  const used = [...new Set([...html.matchAll(/href="#([a-z][a-z0-9-]*)"/g)].map((m) => m[1]))];
  assert.ok(used.length >= 30, `the page uses its sprite (${used.length} ids)`);
  const missing = used.filter((id) => !defs.has(id));
  assert.deepEqual(missing, [], `dead <use> references render as invisible holes: ${missing.join(', ')}`);
});

test('the adventure context rail stays a slim edge strip, never a panel over the scene', () => {
  // الصيغة القديمة: شبكة ثلاثية/كبسولة عريضة — هي التي غطّت المشهد.
  assert.ok(!/grid-template-columns:\s*repeat\(3,\s*42px\)/.test(css),
    'the 3-column context capsule must not come back');
  // القاعدة الحالية في adventure.css: الشريط محصور بسقف عرض متغيّر، وملتصق بالحافة.
  const adv = fs.readFileSync(path.join(root, 'public', 'adventure', 'adventure.css'), 'utf8');
  assert.match(adv, /\.adv-stack\s*\{[^}]*max-width:\s*var\(--adv-side-cap\)/s,
    'the strip is capped by the shared side cap instead of a fixed pixel panel');
  assert.match(adv, /\.adv-scene\s*\{[^}]*--adv-side-cap:\s*min\(46vw,\s*176px\)/s,
    'the cap itself stays phone-sized');
  assert.match(adv, /\.adv-hud--right\s*\{[^}]*inset-inline-end:\s*var\(--adv-right\)/s,
    'the rail hugs the inline-end edge');
  // ولا ورقة أخرى تفرض على الشريط مقاساً متعارضاً بـ !important (عطل وقع فعلاً: ظهر
  // الشريط على الحافة الأخرى في RTL بنفس محاذاة زر المهمة).
  assert.ok(!/#adv-scene \.adv-stack\s*\{[^}]*!important/.test(css),
    'no other stylesheet pins the rail with !important');
});

test('the rail only shows commands the player can use right now; the rest live in the manage sheet', () => {
  const scene = fs.readFileSync(path.join(root, 'public', 'adventure', 'adventure-scene.js'), 'utf8');
  assert.match(scene, /const rail = \{[^}]*'adv-btn-machine':\s*Boolean\(ctx\.machine\)/s);
  assert.match(scene, /'adv-btn-lift':\s*Boolean\(ctx\.atLift\)/);
  assert.match(scene, /'adv-btn-inspect':\s*Boolean\(ctx\.secret\)/);
  assert.match(scene, /el\.style\.display = want/, 'inactive commands are hidden, not merely greyed');
  // كل زر إداري قديم باقٍ بنفس المعرّف داخل لوحة «إدارة المنجم».
  const manageIdx = html.indexOf('id="adv-manage-sheet"');
  const manageEnd = html.indexOf('id="adv-missions-sheet"');
  assert.ok(manageIdx > 0 && manageEnd > manageIdx, 'the manage sheet exists before the missions sheet');
  const manage = html.slice(manageIdx, manageEnd);
  for (const id of ['adv-btn-control', 'adv-btn-assign', 'adv-btn-crew', 'adv-btn-yard', 'adv-btn-chain', 'adv-btn-map', 'adv-worlds', 'adv-world-current']) {
    assert.ok(manage.includes(`id="${id}"`), `${id} stays reachable in the manage sheet`);
  }
  // مدخلان للشريط نفسه (#adv-menu المختصر و#adv-manage الكامل) — كلاهما يفتح لوحة واحدة،
  // لأنهما يقرآن نفس الأزرار. لوحة ثانية متشابهة (adv-menu-sheet) كانت ازدواجاً حُذف.
  for (const btn of ['adv-menu', 'adv-manage']) {
    assert.equal(html.split(`id="${btn}"`).length - 1, 1, `${btn} exists exactly once`);
    assert.ok(html.includes(`aria-controls="adv-manage-sheet"`), `${btn} points at the single manage sheet`);
  }
  assert.equal(html.split('id="adv-manage-sheet"').length - 1, 1, 'one manage sheet, not two');
  assert.equal(html.split('adv-menu-sheet').length - 1, 0, 'the duplicate menu sheet is gone');
  assert.equal(html.split('id="adv-missions"').length - 1, 1, 'adv-missions exists exactly once');
  assert.ok(html.includes('aria-controls="adv-missions-sheet"'), 'the mission chip opens its sheet');
  // ولا تكرار لمعرّف واحد في الصفحة (يبقى JS يشير إليه بـ getElementById).
  for (const id of ['adv-btn-control', 'adv-btn-crew', 'adv-sound', 'adv-open']) {
    const count = html.split(`id="${id}"`).length - 1;
    assert.equal(count, 1, `${id} must be unique (found ${count})`);
  }
});
