// معاملات تشغيل Chromium لاختبارات المتصفح — مصدر واحد بدل تكرارها في 14 ملفاً.
// ملاحظة مهمة: بعض البيئات (حاويات بلا GPU حقيقي) تعلّق في `page.screenshot()` عند تفعيل
// مستطيل SwiftShader البرمجي. `--disable-gpu` يتجنّبه هناك ويجعل اللقطة أسرع بمراتب،
// لكنه يعطّل WebGL — والاختبارات التي تقرأ بكسلات الكانفاس تحتاج المسار الأول.
//   BROWSER_GPU=0  ← يفرض المسار السريع (بلا GPU) لمن يريد تشغيل المجموعة كاملة محلياً.
const fs = require('node:fs');

const FAST = process.env.BROWSER_GPU === '0';
const BASE = ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote'];
const GPU = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
module.exports = {
  fast: FAST,
  args: FAST ? [...BASE, '--disable-gpu'] : [...BASE, ...GPU],
  // مسار التنفيذ: CHROMIUM_PATH يسبق البحث المعتاد، ثم حزمة playwright.
  executablePath: () => process.env.CHROMIUM_PATH || ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p)),
};
