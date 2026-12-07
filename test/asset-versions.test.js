'use strict';
// حارس بصمات الأصول: يمنع تكرار عيبين وقعا فعلاً — تعديل ملف بلا رفع ?v= (فيبقى
// الهاتف على الكود القديم)، وتثبيت رقم بصمة في اختبار (فيتعطّل كل تحديث للأصول).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
const ledger = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'asset-versions.json'), 'utf8'));

test('every ?v= asset in the page has a ledger entry (the guard cannot be bypassed by adding a script)', () => {
  const refs = [...html.matchAll(/(?:src|href)="(\/[^"?]+)\?v=(\d+)"/g)]
    .map((m) => m[1]).filter((u) => !u.startsWith('/assets/'));
  assert.ok(refs.length > 80, `the page references its assets (${refs.length})`);
  const missing = refs.filter((u) => !ledger[u]);
  assert.deepEqual(missing, [], `assets without a ledger entry: ${missing.join(', ')} — run npm run assets:update`);
});

test('the ledger matches the real files: any content change carries a bumped version', () => {
  assert.doesNotThrow(() => {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'check-asset-versions.cjs')], { cwd: root, stdio: 'pipe' });
  }, 'npm run assets:check must pass — a changed file needs a bumped ?v= / `npm run assets:update`');
});

test('no test pins an exact asset version (bumping an asset must not break the suite)', () => {
  const offenders = [];
  for (const f of fs.readdirSync(path.join(root, 'test'))) {
    if (!f.endsWith('.test.js')) continue;
    const lines = fs.readFileSync(path.join(root, 'test', f), 'utf8').split('\n');
    lines.forEach((line, i) => {
      const ctx = line.trim();
      if (!/\\?v=\d/.test(line)) return;
      if (ctx.startsWith('//') || ctx.startsWith('*')) return;                  // تعليق
      // صور /assets تُحرس باختباراتها الخاصة (اسم ملف فعلي لا بصمة إصدار)
      if (/(\\?\/)?assets(\\?\/)/.test(line)) return;
      // HTML مصطنع داخل الاختبار (يختبر محلِّلاً لا الصفحة) — ليس ادّعاءً عن index.html
      if (/=\s*['"`]<(script|link)/.test(line)) return;
      // الادّعاءات الحقيقية عن الصفحة: assert على html/page أو indexOf/search
      if (!/assert\.(match|ok|equal)|indexOf|search\(/.test(line)) return;
      offenders.push(`${f}:${i + 1}: ${ctx.slice(0, 130)}`);
    });
  }
  assert.deepEqual(offenders, [], `pinned asset versions found (accept a version or newer):\n${offenders.join('\n')}`);
});
