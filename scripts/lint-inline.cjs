#!/usr/bin/env node
/**
 * L2 من تدقيق 2026-12-03: فحص السكربتات المضمّنة داخل public/index.html.
 *
 * ESLint لا يرى ملفات HTML، وسكربت index.html الرئيسي أكبر ملفات المشروع.
 * نستخرج كل <script> بلا src ونفحصها مدموجة في مصدر واحد (بنمط check-build):
 * الكتل تتشارك النطاق العام تماماً كما في المتصفح، ثم نعيد تعيين أسطر النتائج
 * إلى مواضعها الأصلية في ملف HTML.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ESLint } = require('eslint');

const ROOT = path.join(__dirname, '..');
const HTML = path.join(ROOT, 'public', 'index.html');
const VIRTUAL = 'public/__inline_index__.js'; // يطابق قاعدة public/**/*.js في الإعداد

const html = fs.readFileSync(HTML, 'utf8');
const blocks = [];
const openTag = /<script\b([^>]*)>/gi;
let m;
while ((m = openTag.exec(html))) {
  const attrs = m[1] || '';
  if (/\bsrc\s*=/i.test(attrs)) continue; // ملف خارجي — يُفحص كملف عادي
  if (/\btype\s*=/i.test(attrs) && !/\btype\s*=\s*["']?(?:text\/javascript|module)["']?\s*$/i.test(attrs)) continue; // JSON-LD وما شابه
  const close = /<\/script\s*>/i.exec(html.slice(m.index + m[0].length));
  if (!close) continue;
  const start = m.index + m[0].length;
  const end = start + close.index;
  const code = html.slice(start, end);
  if (!code.trim()) continue;
  const before = html.slice(0, start);
  const lineOfCodeStart = before.split('\n').length;
  const lastNl = before.lastIndexOf('\n');
  const colOffset = start - (lastNl + 1); // أعمدة تسبق الشيفرة على سطر الوسم نفسه
  blocks.push({ code, lineOfCodeStart, colOffset });
  openTag.lastIndex = end;
}

(async () => {
  if (!blocks.length) {
    console.log('lint-inline: لا توجد سكربتات مضمّنة في public/index.html');
    return;
  }
  // دمج الكتل في مصدر واحد + جدول تحويل (سطر في المصدر → سطر في HTML)
  const joinedLines = [];
  const ranges = []; // { from, to, htmlStart, colOffset } — أسطر المصدر 1-based شاملة
  for (const b of blocks) {
    const codeLines = b.code.split('\n');
    const from = joinedLines.length + 1;
    joinedLines.push(...codeLines);
    ranges.push({ from, to: joinedLines.length, htmlStart: b.lineOfCodeStart, colOffset: b.colOffset });
  }
  const toHtml = (line, column) => {
    const r = ranges.find((x) => line >= x.from && line <= x.to) || ranges[ranges.length - 1];
    const htmlLine = r.htmlStart + (line - r.from);
    const htmlCol = line === r.from ? column + r.colOffset : column;
    return { line: htmlLine, column: htmlCol };
  };

  const eslint = new ESLint({ cwd: ROOT });
  const [res] = await eslint.lintText(joinedLines.join('\n'), { filePath: VIRTUAL });
  res.filePath = HTML;
  for (const msg of res.messages) {
    const at = toHtml(msg.line, msg.column);
    msg.line = at.line;
    msg.column = at.column;
    if (msg.endLine) msg.endLine = toHtml(msg.endLine, msg.endColumn || msg.column).line;
  }
  const formatter = await eslint.loadFormatter('stylish');
  const out = await formatter.format([res]);
  if (out.trim()) console.log(out);
  console.log(`lint-inline: ${blocks.length} كتلة مضمّنة — ${res.errorCount} خطأ، ${res.warningCount} تحذير`);
  process.exitCode = res.errorCount ? 1 : 0;
})().catch((err) => {
  console.error('lint-inline: فشل', err);
  process.exitCode = 1;
});
