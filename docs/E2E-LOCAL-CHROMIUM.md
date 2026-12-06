# تشغيل اختبارات المتصفح (E2E) محلياً بلا Chromium نظامي

> لماذا هذا الملف: في بيئات الحاويات بلا متصفح مثبّت كان `npm run test:visual` و`test:clicker` وبقية
> مجموعات E2E **غير قابلة للتشغيل**، فتُرك التحقق البصري لـCI وحده. هذا يوثّق طريقاً مُجرَّباً لتشغيلها
> محلياً — والطريق نفسه كشف عيبين لم يكن أي اختبار وحدة يلتقطهما.

## 1) جلب متصفح محمول

```bash
npm install --no-save --ignore-scripts @sparticuz/chromium
node --input-type=module -e "import c from '@sparticuz/chromium'; console.log(await c.executablePath())"
# → /tmp/chromium
```

الملف يأتي ناقص مكتبات (glibc خاص بـAmazon Linux). فكّ حزمة المكتبات المرفقة:

```bash
node -e "const {brotliDecompressSync}=require('zlib'),fs=require('fs');
fs.writeFileSync('/tmp/al2023.tar', brotliDecompressSync(fs.readFileSync('node_modules/@sparticuz/chromium/bin/al2023.tar.br')))"
mkdir -p /tmp/al2023lib && tar -xf /tmp/al2023.tar -C /tmp/al2023lib
LD_LIBRARY_PATH=/tmp/al2023lib/lib /tmp/chromium --version   # Chromium 158…
```

## 2) التشغيل

```bash
npm start &                       # أو: node server.js  (منفذ 3000)
export CHROMIUM_PATH=/tmp/chromium
export LD_LIBRARY_PATH=/tmp/al2023lib/lib
export BROWSER_GPU=0              # ← المهم: انظر أدناه
npm run test:visual
```

كل سكربتات E2E تأخذ معاملات التشغيل من `scripts/chromium-launch.cjs` (مصدر واحد بدل تكرارها 14 مرة).

## 3) لماذا `BROWSER_GPU=0`

الافتراضي هو مستطيل SwiftShader البرمجي (`--use-gl=angle --use-angle=swiftshader`)، وهو **لازم** لاختبارات
تقرأ بكسلات الكانفاس وتتوقّع مشهداً مرسوماً فعلاً. لكن في حاوية بلا `/dev/dri` كان `page.screenshot()`
يعلّق حتى المهلة (30 ثانية) لكل لقطة:

```
page.screenshot: Timeout 30000ms exceeded.
Call log: - taking page screenshot - waiting for fonts to load... - fonts loaded
```

`--disable-gpu` يتجاوز ذلك: اللقطة صارت ~130ms بدل 9400ms، وأربع مقاسات تُنجَز في 24 ثانية.
الثمن: تعطيل WebGL — لذلك يبقى الافتراضي كما هو (CI عنده GPU برمجي عامل) والتبديل صريح بمتغيّر بيئة.

## 4) ما تحقّق فعلياً بهذا الطريق (2026-12-06)

| المجموعة | النتيجة |
|---|---|
| `test:visual` (4 مقاسات) | ✅ مشهد مرسوم 2294–6534 لوناً، لا قصّ، لا تجاوز، الساحة كاملة |
| `test:clicker` | ✅ 133 ثانية — بما فيها محاسبة الضربات و`test:clicker` الذي كشف عيب الصخرة |
| `test:browser` · `test:coach` · `test:deepdive` | ✅ |
| `test:guide` · `test:classic` · `test:quests` | ✅ |
| `test:bosses` · `test:iron` · `test:gold` · `test:crystal` · `test:prestige` | ✅ |

> ملاحظة: المجموعات التي تُقلع خادمها بنفسها (`test:iron|gold|crystal`) تعيد استخدام `data/game.db`
> المحلي؛ استخدم قاعدة مؤقتة (`DATABASE_PATH=/tmp/e2e.db`) إن أردت تشغيلاً معزولاً.
