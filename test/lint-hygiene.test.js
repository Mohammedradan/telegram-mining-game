'use strict';
// حراس نظافة lint: استثناءات السكربت المضمّن في index.html اسمية ومبرَّرة، لا تعطيل للقاعدة.
// سبب الاستثناء: ESLint لا يرى HTML، فدالة تُستدعى من onclick="…" أو من سكربت متصفح في
// scripts/ تبدو «ميتة». القاعدة نفسها باقية: دالة ميتة حقيقية تُحذَّر (تحقّق يدوي موثّق أدناه).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const config = fs.readFileSync(path.join(root, 'eslint.config.mjs'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');

// الأسماء المستثناة من تحذير «غير مستخدمة» في السكربت المضمّن
const allowMatch = /varsIgnorePattern: '\^\(\?:_\|([^']+)\)\$'/.exec(config);
assert.ok(allowMatch, 'the inline-script allowlist exists in eslint.config.mjs');
const allowed = allowMatch[1].split('|').filter(Boolean);

test('every allowlisted inline name is really referenced from the page or another browser script', () => {
  const scripts = fs.readdirSync(path.join(root, 'public'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(root, 'public', f), 'utf8'))
    .join('\n');
  for (const name of allowed) {
    const ref = new RegExp(`\\b${name}\\b`, 'g');
    const inHtml = (html.match(ref) || []).length;
    const inScripts = (scripts.match(ref) || []).length;
    // تعريف واحد داخل الصفحة + مرجع واحد على الأقل من onclick أو من ملف آخر
    assert.ok(inHtml >= 2 || inScripts >= 1,
      `"${name}" is allowlisted but nothing calls it — remove it from the allowlist`);
  }
});

test('the allowlist stays small and named (no wildcard blanket)', () => {
  assert.ok(allowed.length <= 20, `the allowlist must stay narrow (${allowed.length} names)`);
  for (const name of allowed) {
    assert.match(name, /^[A-Za-z_$][\w$]*$/, `"${name}" is a plain identifier, not a pattern`);
  }
  assert.ok(!config.includes("vars: 'local'"), 'the whole-file blanket that hides real dead code is gone');
});

test('real dead code in the inline script is still reported (the exemption is not a silencer)', async () => {
  // نُشغّل ESLint فعلياً على مصدر فيه دالة ميتة معروفة، بنفس الإعداد الافتراضي للملف الافتراضي
  const { ESLint } = require('eslint');
  const eslint = new ESLint({ cwd: root });
  const [res] = await eslint.lintText(
    "'use strict';\nfunction aGenuinelyDeadFunction() { return 1; }\nconsole.log('x');\n",
    { filePath: 'public/__inline_index__.js' },
  );
  const flagged = res.messages.filter((m) => m.ruleId === 'no-unused-vars').map((m) => m.message);
  assert.ok(flagged.some((m) => m.includes('aGenuinelyDeadFunction')),
    `dead code must still warn (got: ${JSON.stringify(flagged)})`);
});
