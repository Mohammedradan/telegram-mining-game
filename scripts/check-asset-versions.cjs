#!/usr/bin/env node
/**
 * حارس بصمات الأصول (?v=N) — يمنع الصنف الصامت من الأخطاء الذي تكرّر مرتين:
 *   1) تعديل ملف أصل بلا رفع بصمته  ⇒ الهاتف (وService Worker) يبقى على النسخة القديمة.
 *   2) نسيان رقم مثبَّت           ⇒ اختبارات تحرس رقماً لا معنى له.
 *
 * الطريقة: جدول بصمات مُلتزم (scripts/asset-versions.json) يحفظ hash محتوى كل ملف
 * مُصدَّر في index.html. عند تغيّر المحتوى يجب رفع ?v= في الصفحة، ثم الملف يُحدَّث.
 *
 *   node scripts/check-asset-versions.cjs           ← فحص (يفشل عند الانحراف أو البصمة العالقة)
 *   node scripts/check-asset-versions.cjs --update  ← يعتمد الحالة الحالية (يرفض رفع البصمة تلقائياً)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const HTML = path.join(ROOT, 'public', 'index.html');
const LEDGER = path.join(__dirname, 'asset-versions.json');
const update = process.argv.includes('--update');

const html = fs.readFileSync(HTML, 'utf8');
const refs = [...html.matchAll(/(?:src|href)="(\/[^"?]+)\?v=(\d+)"/g)]
  .map((m) => ({ url: m[1], v: Number(m[2]) }))
  .filter((r) => !r.url.startsWith('/assets/'));       // الصور لها بصمة اختبارات منفصلة

const hashOf = (url) => {
  const file = path.join(ROOT, 'public', url);
  if (!fs.existsSync(file)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
};

const current = {};
for (const r of refs) {
  const h = hashOf(r.url);
  if (h) current[r.url] = { v: r.v, hash: h };
}

const prev = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : {};

if (update) {
  // --update لا يمنح عفواً: يرفض أن يختم محتوى تغيّر بلا رفع بصمته، وإلا صار السجل
  // يخفي المشكلة التي وُجد لأجلها (يمكن تجاوزه صراحةً بـ--force عند تصحيح سجل تالف).
  const force = process.argv.includes('--force');
  const sins = Object.entries(current).filter(([url, now]) => {
    const was = prev[url];
    return was && was.hash !== now.hash && now.v <= was.v;
  });
  if (sins.length && !force) {
    for (const [url, now] of sins) console.error(`✖ ${url}: المحتوى تغيّر وبصمته v=${now.v} لم تُرفع — ارفعها أولاً`);
    console.error('\nasset-versions: رُفض التحديث. ارفع ?v= في public/index.html ثم أعد المحاولة.');
    process.exit(1);
  }
  fs.writeFileSync(LEDGER, JSON.stringify(current, null, 2) + '\n');
  console.log(`asset-versions: حُدِّث سجل ${Object.keys(current).length} أصلاً`);
  process.exit(0);
}

const stale = [];        // المحتوى تغيّر و/أو رُفعت البصمة في الصفحة والسجل لم يُحدَّث
const unrecorded = [];   // السجل يعلن نسخة أخرى من الصفحة بالملف نفسه — همّ السجل لا الملف
const bumpedNoFile = []; // رُفعت البصمة والمحتوى لم يتغيّر (بصمة بلا سبب — ليست خطأ لكن تُذكر)
const missing = [];
for (const [url, now] of Object.entries(current)) {
  const was = prev[url];
  if (!was) { missing.push(`${url} (جديد في السجل)`); continue; }
  if (was.hash !== now.hash) {
    // البصمة في الصفحة يجب أن ترتفع فوق المسجَّل. والخطأ الذي وقع فعلاً أكثر من مرة هو رفع
    // ?v= في index.html دون تشغيل `assets:update`، فيبقى السجل يعلن نسخة قديمة إلى الأبد
    // ويصير رقمه بلا معنى — لذلك أي انحراف بين نسخة الصفحة والسجل هنا خطأ أيضاً.
    if (now.v <= was.v) stale.push(`${url}: المحتوى تغيّر (${was.hash} → ${now.hash}) وبصمته ما زالت v=${now.v} ⇒ ارفعها`);
    else stale.push(`${url}: المحتوى تغيّر ورُفعت بصمته إلى v=${now.v} لكن السجل ما زال v=${was.v} ⇒ npm run assets:update`);
  } else if (now.v !== was.v) {
    unrecorded.push(`${url}: v=${was.v} → v=${now.v} بلا تغيير محتوى ⇒ npm run assets:update`);
  }
}
const removed = Object.keys(prev).filter((u) => !current[u]);

if (stale.length || missing.length || unrecorded.length) {
  for (const s of stale) console.error(`✖ ${s}`);
  for (const s of unrecorded) console.error(`✖ ${s}`);
  for (const s of missing) console.error(`✖ ${s}`);
  const n = stale.length + missing.length + unrecorded.length;
  console.error(`\nasset-versions: ${n} مشكلة. ارفع البصمة في public/index.html إن تغيّر المحتوى ثم: npm run assets:update`);
  process.exit(1);
}
for (const s of bumpedNoFile) console.log(`• ${s}`);
for (const u of removed) console.log(`• حُذف من الصفحة: ${u}`);
console.log(`asset-versions: ${Object.keys(current).length} أصلاً — كل البصمات محدَّثة`);
