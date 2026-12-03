# عالم المنجم الحي — تقرير المرحلة 4: آلات المنجم (ساحة شراء/ترقية/صيانة/إنتاج)

**التاريخ:** 2026-12-03 · **الفرع:** `arena/55d68700-telegram-mining-game` · **الأساس:** `ba08492` (main، بعد الدمج #136 — المرحلة 3)
**رأس الفرع البرمجي:** `f97b264` (بعد إصلاحَي CI ‎`ff542e0` و`f97b264`) · **الـPR:** [#137](https://github.com/Mohammedradan/telegram-mining-game/pull/137)
**ملاحظة:** نسخة هذا التقرير ضاعت مع إعادة تعيين بيئة العمل قبل الدمج (تعذّر استرجاع ملف التقرير)،
أُعيد بناؤها هنا في المرحلة 5 (PR #138) لتكتمل سلسلة التقارير — مضمونها مطابق لسجل المرحلة.

---

## 1) ما تم فحصه

- **نمط الخادم-المرجعي للعمال** (المرحلة 3): نفس البنية — REST للنبضات (`/api/mine-workers/{status,claim}`)،
  عمليات مزامنة للشراء/الترقية، وسقف يومي مضاد لصيد الخمول (60 للعمال).
- **مسار الخام**: مطالبات العمال كانت تكتب `state.ores` مباشرة، والمستهلك `buy_equip`/`sell_ore` يقرأ منه.
- **زينة المشهد الحي**: `MineHubWorld.deriveWorldState` تعطي `fleet` مقسّمة 0..3 للمشهد، و
  `MineHubScene.update` تشعل CSS `[data-fleet="1|2|3"]` — أسطول الآلات العام سيغذيها.
- **لوحة الطاقم** `mine-crew-panel.js` و`crew-row`/`crew-hire-btn` كقالب بصري للساحة الجديدة.
- **E2E الحتمي**: قسم الطاقم في `scripts/test-clicker-browser.cjs` (ضيف ثانٍ يهدي 1000 ذهب، شراء عبر
  `enqueueOp`+`settle`، قراءات scoped) — نفس العتاد استُخدم لقراءات الساحة.

## 2) ما تم تنفيذه (مصنّف بصريح)

**منفَّذ ومختبَر:**
1. **نموذج نقي مشترك** `public/mine-machines.js` (UMD): كتالوج 8 آلات
   (حفّارة drill 3 · مكشطة excavator 4 · منارة rig 5 · سحقية crusher 4 · سير conveyor 2 · عربة cart 2 ·
   مصعد elevator 3 · معالج processor 6) بأسعار `buyBase·growth^ownedSameType` وترقية
   `buyBase·0.5·1.8^(lvl−1)` وصيانة `ceil((100−cond)·max(1,round(wear/2)))`،
   `powerOf(l)=1+(l−1)·0.2`، كفاءة حالة خطية `efficiencyOf` (≤20 = عطل)، `MAX_MACHINES=6`،
   `MAX_LEVEL=10`، نبض كل 6 دقائق، سقف يومي 90، `MAX_CLAIM_INTERVALS=6`.
2. **الخادم مرجع وحيد**: `mine-machines-api.js` — `GET/POST /api/mine-machines/{status,claim}` (60/30)،
   `sync.machineFleet` في `freshSync/ensureSync`، وعمليات `buy_machine`/`upgrade_machine`/`service_machine`
   في `server.js` (السعر والخصم والحدود حساب خادمي)، ودفتر `machine_production`.
3. **ساحة الآلات** `public/mine-machine-yard.js` + `#yard-overlay`: ثمانية أزرار شراء، صفوف بحالة
   (تعمل/معطلة) وأزرار ترقية/صيانة، شارة `#yard-badge` بعدد الآلات، وسحب REST عند الفتح.
4. **المشهد الحي يتبع الأسطول**: آلة عاملة واحدة ≥ تشعل `data-fleet="1"` واهتزاز برج الحفر
   (`mhw-drill-shake`) — حركة حقيقية مشتقة من `sync.machineFleet` لا من dataset صامت.
5. **E2E حتمي** قسم `machineYard`: شراء دريل (400) عبر المسار الحقيقي، لوحة `1/6`، ثمانية أزرار،
   حالة «تعمل»، ترقية تؤكد الخادم المستوى 2، وإشعال المشهد `data-fleet="1"`.

**تأجيلان معلنان (نُفِّذا في المرحلة 5):**
- ارتباط ميكانيكي/مشغّل بآلة بعينها (حقل `machine` بقي بلا مستهلك فعلي).
- دلالة `machineFleet` عند التبجيل (هل يُصفَّر كـbot/rig أم يبقى رأس مال).

## 3) الملفات المتغيرة

جديدة: `public/mine-machines.js` · `public/mine-machine-yard.js` · `mine-machines-api.js` ·
`test/mine-machines-model.test.js` · `test/mine-machines-api.test.js`.
معدّلة: `server.js` (OP_TYPES + 3 عمليات + `machineFleet`) · `public/index.html` (زر الساحة +
`#yard-overlay` + السكربت + خطاف `noteMachineResults`) · `public/clicker.css` ·
`scripts/test-clicker-browser.cjs` · `test/economy.test.js` · `db.js` (بلا تغيير جوهري).

## 4) الأنظمة العاملة بعد هذه المرحلة

- أسطول آلات حتى 6: شراء/ترقية/صيانة/إنتاج بنبض 6 دقائق وسقف يومي 90، والآلة المعطلة (≤20) تتوقف
  حتى الصيانة.
- الساحة تعكس الأسطول الحي في المشهد، واللوحة تعرض الحالة والخادم يؤكد كل عملية.
- الخام ما زال يقفز إنتاج→محفظة مباشرة (السلسلة الكاملة المرحلة 5).

## 5) الاختبارات التي شُغّلت والنتائج

- `mine-machines-model` و`mine-machines-api` (جديدان) + توسعة `economy.test.js` + E2E المتصفح.
- عند الدمج: **1313 اختباراً — 1312 ناجح / 0 فاشل / 1 متخطى** · البناء: 99 ملف JS، 70 سكربت مضمّن.
- إصلاحا CI على رأس الفرع: `ff542e0` (تصفير الحالة السلبي/الروبوت قبل قسم المحاسبة الدقيقة) و
  `f97b264` (حصر قراءة حالة الساحة في `#yard-list`).

## 6) بطاقة الحالة (SHA · PR · CI · الدمج)

- **PR:** [#137](https://github.com/Mohammedradan/telegram-mining-game/pull/137) — **مدموج** في `main`
  بالدمج `92986dc` (2026-12-03T18:45Z).
- **CI:** `Build and test (Node 22)` نجاح (15د37ث) + `Devin Review` نجاح.
- **النشر:** لا نشر تلقائي خارج الدمج.

## 7) ما تبقّى (نُفِّذ في المرحلة 5)

- الارتباط آلة↔عامل (ميكانيكي/مشغّل) ودلالة `machineFleet` عند التبجيل — أنجزتها المرحلة 5 (PR #138).