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

// العيب الذي وقع فعلاً في المرحلة 7: رُفع ?v= في index.html لأربعة عوالم ونُسي
// `assets:update`، فبقي السجل يعلن نسخاً قديمة والفحص يقول «كل البصمات محدَّثة» — رقم بلا معنى.
// هذا الاختبار يبني عالماً مصغّراً (صفحة + ملف + سجل) ويشغّل الحارس الحقيقي عليه.
test('the guard catches a page bump that was never recorded in the ledger', () => {
  const os = require('node:os');
  const crypto = require('node:crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asset-guard-'));
  const write = (rel, body) => {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
    return file;
  };
  const hash = (body) => crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
  const guard = write('scripts/check-asset-versions.cjs', fs.readFileSync(path.join(root, 'scripts', 'check-asset-versions.cjs')));
  const page = (v) => write('public/index.html', `<script src="/a.js?v=${v}"></script>\n`);

  const run = () => {
    try {
      execFileSync(process.execPath, [guard], { cwd: dir, stdio: 'pipe' });
      return { ok: true, out: '' };
    } catch (err) {
      return { ok: false, out: String(err.stderr || '') + String(err.stdout || '') };
    }
  };
  const ledger = (v, body) => write('scripts/asset-versions.json', JSON.stringify({ '/a.js': { v, hash: hash(body) } }) + '\n');

  // 1) محتوى جديد + بصمة مرفوعة في الصفحة + سجل لم يُحدَّث  ⇒ يجب أن يفشل (كان يمرّ)
  write('public/a.js', 'body-v2\n');
  page(2);
  ledger(1, 'body-v1\n');
  const hole = run();
  assert.ok(!hole.ok, 'a page bump with a stale ledger must fail the guard');
  assert.match(hole.out, /assets:update/);

  // 2) نفس الحالة بعد `--update` ⇒ يمرّ
  execFileSync(process.execPath, [guard, '--update'], { cwd: dir, stdio: 'pipe' });
  assert.ok(run().ok, 'after recording the bump the guard passes');

  // 3) محتوى تغيّر دون رفع البصمة ⇒ يفشل (العيب الأصلي: هاتف يبقى على الكود القديم)
  write('public/a.js', 'body-v3\n');
  assert.ok(!run().ok, 'changed content with a pinned version must fail');

  // 4) رفع بصمة بلا تغيير محتوى ⇒ مقبول، لكن بعد --update فقط
  page(3);
  assert.ok(!run().ok, 'an unrecorded version change fails until assets:update');
  execFileSync(process.execPath, [guard, '--update'], { cwd: dir, stdio: 'pipe' });
  assert.ok(run().ok, 'tests are allowed to bump an asset without touching it');

  fs.rmSync(dir, { recursive: true, force: true });
});
