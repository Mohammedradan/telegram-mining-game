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

test('the adventure context buttons stay a slim edge rail, never a panel over the scene', () => {
  // الصيغة القديمة: شبكة ثلاثية في كبسولة عريضة — هي التي غطّت المشهد.
  assert.ok(!/grid-template-columns:\s*repeat\(3,\s*42px\)/.test(css),
    'the 3-column context capsule must not come back');
  // الشريط الحالي: عمود واحد بعرض 40px وأزرار 32px.
  assert.match(css, /#adv-scene \.adv-stack\s*\{[^}]*flex-direction:\s*column/);
  assert.match(css, /#adv-scene \.adv-stack\s*\{[^}]*width:\s*40px/);
  assert.match(css, /#adv-scene \.adv-round\s*\{\s*width:\s*32px/);
  // ويبقى قابلاً للتمرير حتى لا يصير زرّ لا يُوصل إليه.
  assert.match(css, /#adv-scene \.adv-stack\s*\{[^}]*overflow-y:\s*auto/);
});

test('the rail is anchored to the edge, so it cannot sit on the middle of the floor', () => {
  assert.match(css, /#adv-scene \.adv-hud--right\s*\{[^}]*inset-inline-end:\s*var\(--adv-right/,
    'the rail hugs the inline-end edge');
});
