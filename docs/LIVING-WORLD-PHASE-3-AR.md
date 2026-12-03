# عالم المنجم الحي — تقرير المرحلة 3: العمال القابلون للتوظيف (هوية/دور/مستوى/إنتاج)

**التاريخ:** 2026-12-03 · **الفرع:** `arena/15134150-telegram-mining-game` · **الأساس:** `b463067` (main، بعد الدمج #135 — المرحلة 2)
**رأس الفرع البرمجي قبل التقرير:** `c5b1634` · **رأس الفرع عند الدمج** (مع هذا التقرير) هو الـSHA المعتمد — يُذكر في الرسالة الختامية.
**الـPR:** [#136](https://github.com/Mohammedradan/telegram-mining-game/pull/136)

---

## 1) ما تم فحصه

- **نمط الخادم-المرجعي القائم** `mine-machinery-api.js` (وردية الآلات): نفس العقدة — الخادم وحده يحسب التكاليف
  ويخصم الذهب ويضيف الخام، والسقف اليومي المضاد لصيد الخمول (120 للآلات) أصبح مرجعاً لسقف العمال (60).
- **سجل العمليات** في `server.js`: `OP_TYPES`، `parseOpsRequest` (قائمة حقبة بيضاء — تطلبت تمرير `zone`)،
  `applyOpLocally` في العميل، ودفتر `ledger` kinds القائمة (`hire_worker`/`assign_worker`/`mine_workers_production` أضيفت).
- **مسار الاعتماد الحالة**: `mergeServerState`/`adoptServerState`/`flushOps` في `public/index.html`، وأن `mineWorkers`
  في `/api/me` **جذر الرد لا داخل `state`** (سبب عطل CI — البند 2 أدناه).
- **زينة العمّال في المشهد الحي**: `CREW_MAX={bot:5,rig:2}` في `public/mine-hub-world.js` وعتبات العرض
  `.mhw-worker-a/b/c` (1/2/4 عمال) في `public/mine-hub-scene.js` — كانت مرتبطة بعدّادات bot/rig التزيينية فقط.
- **هوية الضيوف في E2E**: البادئة `guest_` من `authenticate`، ومسار الإهداء `?ref=ref_<id>` يضيف 1000 ذهب
  للمدعوّ — استُخدم لتمويل التوظيف حتمياً في اختبار المتصفح.
- **البيئة**: Chromium غير قابل للتثبيت محلياً (CDN محجوب) — فحوص المتصفح تُحقَّق في CI على رأس الـPR فقط.

## 2) ما تم تنفيذه (مصنّف بصريح)

**منفَّذ ومختبَر:**
1. **نموذج نقي مشترك** `public/mine-workers.js` (UMD — خادم ومتصفح): 5 أدوار مجمّدة (معدّن 2 خام/دورة،
   ناقل 1، ميكانيكي 1، مشغّل آلات 2، معالج 3) بأسعار توظيف ونمو `hireBase·growth^count`، هوية ثابتة اشتقاقاً
   من البذرة (16 اسماً عربياً — لا تتغير الشخصية بين الجلسات)، `speedOf=1+(lvl−1)·0.15`، `skillOf=1+(lvl−1)·0.05`،
   `xpForNext=25·lvl`، `MAX_WORKERS=8`، `MAX_LEVEL=10`، إنتاج كل 5 دقائق، سقف يومي مشترك 60،
   `MAX_CLAIM_INTERVALS=8` (40 دقيقة غياب قابلة للاسترداد — منع التخزين).
2. **الخادم مرجع وحيد**: `server.js` — عمليتا `hire_worker {item:<roleId>}` و`assign_worker {id, zone}` في مسار
   العمليات (السعر والخصم والحد الأقصى والقفل تُحسب من النموذج لا من العميل)، `mine-workers-api.js` —
   `GET /api/mine-workers/status` و`POST /api/mine-workers/claim` (200 بإنتاج مستحق أو 409 مع `waitSeconds`)،
   `ensureSync/freshSync` تطبّع `sync.workers`، و`mineWorkersSnapshot()` مشتركة بين `/api/me` و`/api/ops`
   ليعتمد العميل الطاقم المؤكد في كل اعتماد حالة.
3. **لوحة الطاقم** `public/mine-crew-panel.js`: توظيف/إسناد تفاؤلي (`applyOpLocally`+`enqueueOp`)،
   استلام إنتاج عبر REST، صفوف ببطاقة XP وحالة (راحة/يعمل/منطقي) وإسناد لمنجم، شارة توظيف
   `#crew-hire-badge`، و`noteCrewResults` surfaced لرفض الخادم (`max`/`insufficient`/`locked`) مع إعادة سحب.
4. **المشهد الحي يتبع الطاقم**: عمال المنطقة المسندة (`crewWorkers`) يحلّون محل زينة bot/rig التزيينية
   (0..5 في المشهد)؛ وسلسلة احتياط null-safe: `assignedCrew > 0 ? count : null` في `index.html`،
   وحارس null/undefined في `deriveWorldState` و`setHubCrew` — لأن `Number(null)===0` كان يُسكت الطاقم القديم.
5. **E2E حتمي** `scripts/test-clicker-browser.cjs` قسم `crewPanel`: ضيف ثانٍ يهدى 1000 ذهب للرئيس،
   توظيف مشغّل (320) عبر المسار نفسه الذي يستخدمه اللاعب، `settle`+`pull`، ثم assertions على العداد
   `1/8` والصفوف وأزرار الأدوار الخمسة والحالة «راحة»، فإسناد المنطقة فالحضور في المشهد.

**جزئياً (كما هو مخطط له في المراحل القادمة):**
- الإنتاج خام فقط (لا معالجة/تسويق) — سلسلة الإنتاج الكاملة دور كل حلقة فيها المرحلة 5.
- الإسناد بالمنجم (zone) بصري/اقتصادي مبدئي؛ توزيع الأدوار على حلقات الإنتاج الحقيقية المرحلة 4–5.

**غير منفَّذ (عمداً في هذه المرحلة):**
- لا تغيير في أسعار الحفر قائمة ولا في اقتصاد الذهب الأساسي؛ العمال مصدر خام إضافي بسقف يومي فقط.
- لم يُلغَ أي اختبار ولم تُخفَّف أي توقعات قائمة.

## 3) الملفات المتغيرة

| الملف | التغيير |
| --- | --- |
| `public/mine-workers.js` | **جديد** (185 سطراً): النموذج النقي UMD — أدوار/هوية/أسعار/سرعة/مهارة/XP/إنتاج/تطبيع |
| `mine-workers-api.js` | **جديد** (113): `mountMineWorkers` — status + claim (استحقاق زمني + سقف يومي + ledger) |
| `public/mine-crew-panel.js` | **جديد** (261): لوحة الطاقم — توظيف/إسناد/استلام/شارة/رفض-الخادم، TDZ-safe init |
| `server.js` | `OP_TYPES` عمليتان جديدتان، تمرير `zone` في `parseOpsRequest`، تطبيع `sync.workers`، `mineWorkersSnapshot` في `/api/me` و`/api/ops`، تركيب REST |
| `public/index.html` | شريط `#adv-btn-crew`+الشارة، overlay اللوحة، سكربتا النموذج واللوحة، حالتا `hire_worker`/`assign_worker` في `applyOpLocally`، `mergeServerState(state, mineWorkers)` يسري الطاقم الخادمي، `crewWorkers`/`setHubCrew` احتياط null |
| `public/clicker.css` | block `.ck-crew-*` (37 سطراً): اللوحة/الصفوف/أشرطة XP/الأزرار |
| `public/dig-site.js` | حارس null في `setHubCrew` (0 صريح يظل نافذًا) |
| `public/mine-hub-world.js` | `deriveWorldState` يقرأ `crew.workers` أولاً مع احتياط bot/rig عند null/undefined |
| `scripts/test-clicker-browser.cjs` | قسم `crewPanel` كامل (60 سطراً): تمويل إهداء → توظيف → إسناد → assertions |
| `test/mine-workers-model.test.js` | **جديد** (8 اختبارات): أدوار/هوية ثابتة/أسعار/حدود/تطبيع/إنتاج |
| `test/mine-workers-api.test.js` | **جديد** (9 اختبارات): status/claim/409/sقف يومي/ledger/أمان التسعير |
| `test/economy.test.js` | +4 اختبارات عمال على خادم حقيقي (port 3223): توظيف يخصم، إنتاج يضيف، سقف يومي، إسناد |
| `test/mine-hub-world.test.js` | +1 اختبار انحدار: null/undefined/0 للطاقم الحي |
| `test/mine-hub-integration.test.js` | تحديث regex فحص `setHubCrew` |
| `docs/LIVING-WORLD-PHASE-3-AR.md` | هذا التقرير |

المجموع: **15 ملفاً، ‏+1259/−16** قبل هذا التقرير.

## 4) الأنظمة العاملة بعد هذه المرحلة

- **اقتصاد العمال**: الذهب يُخصم خادمية فقط (سعر متصاعد `hireBase·growth^count`)، الخام يُستحق زمنياً
  (كل 5 دقائق/عامل، سقف 60/يوم، استرداد ≤40 دقيقة) — لا ثقة بمخرجات العميل إطلاقاً.
- **الهوية**: كل عامل ثابت الاشتقاق (اسم/دور/مستوى/XP) — لا يتبدل بين الجلسات؛ `normalizeWorker/normalizeRoster`
  يطيح بالقيم الشاذة بدل كسرها.
- **الإسناد**: worker ↔ zone (مناجم `PlatformRules.MINES`) عبر op معتمد؛ اللوحة تعرض الحالة
  (راحة/يعمل) وتعيد السحب عند رفض الخادم.
- **المشهد الحي**: الطاقم المسند يظهر كعمال حقيقيين (عتبات 1/2/4) بدل الزينة القديمة، والطاقم القديم
  (bot/rig) يعمل احتياطاً عندما لا يوجد طاقم معيّن — بلا صفر كاذب (`Number(null)` حارس).
- **المزامنة**: `mineWorkers` تسري في كل اعتماد حالة (`/api/me` و`/api/ops`)؛ العمليات غير المؤكدة
  يبقى تطبيقها التفاؤلي فوقها حتى التأكيد (نفس نمط بقية العمليات).

## 5) الاختبارات التي شُغّلت والنتائج

- `node --test test/mine-workers-model.test.js test/mine-workers-api.test.js` → **17/17 ناجح**.
- **`npm test` الكامل → 1291 اختباراً: 1290 ناجحاً، 0 فاشل، 1 متخطى** (أساس المرحلة 2 كان 1269/1268/0/1 — صافي **+22** اختباراً جديداً: 8 نموذج + 9 API + 4 اقتصاد + 1 انحدار مشهد).
- `npm run build` → ناجح (96 JS، 68 inline script، 103 أصل محلي، 14 صورة stylesheet).
- `node --check` على الملفات الخمسة المتغيرة → سليمة.
- **CI (Chromium E2E)**: قسم `crewPanel` الجديد — **أخضر على رأس `c5b1634`** (run‏ 47156838257: Build and test ‏SUCCESS ‏17m8s + Devin Review ‏SUCCESS). لم يُشغَّل محلياً (لا Chromium) ولم يُدَّع نجاحه قبل CI.

### ملاحظات إصلاح CI (4 commits فوق الميزة)
1. `4f4deeb` — احتياط الطاقم null (كان مصفوفة `workers` فارغة ⇒ `crewWorkers=0` يُسكت زينة bot/rig ⇒ timeout عند سطر 887 في `hubWorld`) + حالات التفاؤل + `mineWorkersSnapshot` في رد الـops + تمويل E2E بالإهداء + init آمن TDZ لبيئات VM.
2. `a927bf3` — `mineWorkers` جذر الرد لا داخل `state`: `mergeServerState(srv, mineWorkers)`.
3. `c5b1634` — `rules()` كان يعيد `PlatformRules` بدل `MineWorkers` ⇒ انهيار `MW.roleById` في العرض.

## 6) بطاقة الحالة (SHA · PR · CI · الدمج)

| الحقل | القيمة |
| --- | --- |
| **فرع العمل** | `arena/15134150-telegram-mining-game` (من `b463067` من main) |
| **SHA الميزة** | `cfa5824` — وإصلاحات CI ‏`4f4deeb`، ‏`a927bf3`، ‏`c5b1634` |
| **رأس الفرع عند الدمج** | commit هذا التقرير (يُذكر في الرسالة الختامية) |
| **الـPR** | [#136 — feat(living-world): Phase 3](https://github.com/Mohammedradan/telegram-mining-game/pull/136) |
| **CI** | ✅ أخضر على `c5b1634` (run‏ 47156838257) — سيفحص رأس الفرع مع التقرير قبل الدمج |
| **الدمج/النشر** | `gh pr merge 136 --merge` بعد خضوع الرأس (مع التقرير) لفحوص CI؛ لا نشر منفصل في هذا المستودع |

## 7) ما تبقّى (المراحل القادمة)

- **المرحلة 4 — الآلات**: شراء/ترقية/صيانة للحفارات والسير والعربات والمعالجات فوق `mine-machinery-api` القائم،
  مع ربط أدوار العمال (ميكانيكي/مشغّل) بآلاتهم.
- **المرحلة 5 — الاقتصاد والإنتاج**: سلسلة استخلاص→جمع→نقل→تخزين→معالجة خادمية-المرجعية؛ دور كل حلقة
  بدقة (`day` في لقطة `/api/me` يبقى فارغاً حتى أول مطالبة — مقصود، ليس عطلاً).
- **المرحلة 6 — المناجم المترابطة**: خريطة وانتقال بين المناجم الستة (تبني على مسار overland القائم وعلى إسناد zone).
- **المرحلة 7 — إعادة تصميم الواجهة**: تخطيطات portrait/landscape حقيقية (320×568 … 1280×800).
- **المرحلة 8 — الصقل**: أمن، أداء، E2E شامل، تحقق نهائي على Telegram + متصفح.