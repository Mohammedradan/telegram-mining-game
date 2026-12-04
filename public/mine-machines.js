/* آلات المنجم الحي (المرحلة 4): نموذج نقي مشترك بين الخادم والمتصفح — ثمانية أنواع آلات
   تُشترى بالذهب وتُرقّى بالمستويات وتُصان من التآكل، والإنتاج يسري على الخادم وحده.
   هذا الملف حسابات فقط: لا DOM ولا شبكة ولا تخزين ولا اقتصاد — الخادم وحده يخصم الذهب
   ويضيف الخام (نفس عقدة mine-workers.js وmine-machinery-api.js). الأسعار والتآكل والسقوف
   تُحسب من هنا ولا تُقبل من العميل أبداً.

   ملاحظة توازن موثقة: كل آلة إنتاج دورها كل 6 دقائق بخام النوع مضروباً في قوة المستوى
   وكفاءة الحالة (condition/100)، والسقف اليومي المشترك 90 بين كل آلات الساحة — سقف مضاد
   لصيد الخمول كما في العمال (60) ووردية الآلات (120). التآكل يُستهلك مع الدورات المنفَّذة،
   وحالة ≤ 20 تعطّل الآلة (توقف إنتاج حتى الصيانة)، والعطل يصفّر مؤقّت الاستحقاق.
   المرحلة 5: ثلاث آلات استخراج فقط (مثقّب/حفّارة/منصة حفر) تدفع خاماً لحفرة خط الإنتاج؛
   والخمس الباقية (عربة/سير/مصعد/مهرس/معالج) آلات سلسلة تساهم بمستواها في نبض وصلتها
   (انظر public/mine-production.js) وتُصان من التآكل كما هي. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MineMachines = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_MACHINES = 6;                 // حد ساحة الآلات
  const MAX_LEVEL = 10;                   // سقف مستوى الآلة
  const MACHINE_INTERVAL_MS = 6 * 60 * 1000;  // إنتاج كل 6 دقائق لكل آلة
  const MACHINE_DAILY_CAP = 90;           // سقف خام يومي مشترك لكل الساحة
  const MAX_CLAIM_INTERVALS = 6;          // 36 دقيقة غياب قابلة للاسترداد كحد أقصى (منع التخزين)
  const WEAR_BREAK = 20;                  // حالة ≤ هذا الحد = معطلة (توقف إنتاج حتى الصيانة)

  // المرحلة 5 — موقع كل نوع في سلسلة الإنتاج: ثلاث آلات استخراج (تدفع خاماً لحفرة الخط)،
  // وخمس آلات سلسلة لا تستخرج بل تسرّع وصلات الخط (تُساهم بمستواها في نبض وصلتها)
  const TYPE_LINK = Object.freeze({
    drill: 'extract', excavator: 'extract', rig: 'extract',
    cart: 'collect', conveyor: 'collect',
    elevator: 'transport',
    crusher: 'process', processor: 'process',
  });
  const typeLink = (typeId) => TYPE_LINK[String(typeId || '').toLowerCase()] || null;
  const isProducer = (typeId) => typeLink(typeId) === 'extract';

  // الأنواع الثمانية: الاستخراج والحفر والهدم والنقل والرفع والمعالجة. baseYield = خام/دورة مستوى 1 بحالة 100.
  const MACHINES = Object.freeze([
    Object.freeze({ id: 'drill', name: 'مثقّب', icon: 'i-drill', baseYield: 3, buyBase: 400, growth: 1.55, wear: 4, desc: 'يثقب الصخر من جبهة الاستخراج' }),
    Object.freeze({ id: 'excavator', name: 'حفّارة', icon: 'i-excavator', baseYield: 4, buyBase: 550, growth: 1.6, wear: 5, desc: 'يقشط العروق الواسعة بأرضاب فولاذية' }),
    Object.freeze({ id: 'rig', name: 'منصة حفر', icon: 'i-rig', baseYield: 5, buyBase: 700, growth: 1.65, wear: 5, desc: 'حفر عميق بإنتاج ثابت لا كلّف' }),
    Object.freeze({ id: 'crusher', name: 'مهرس', icon: 'i-crusher', baseYield: 4, buyBase: 500, growth: 1.6, wear: 6, desc: 'يسحق الصخور الخشنة إلى خام ناعم' }),
    Object.freeze({ id: 'conveyor', name: 'سير ناقل', icon: 'i-conveyor', baseYield: 2, buyBase: 300, growth: 1.5, wear: 3, desc: 'ينقل الخام إلى التخزين بلا توقف' }),
    Object.freeze({ id: 'cart', name: 'عربة خام', icon: 'i-cart', baseYield: 2, buyBase: 250, growth: 1.45, wear: 3, desc: 'يجرّ الحمولة من الوجه إلى المنصة' }),
    Object.freeze({ id: 'elevator', name: 'مصعد', icon: 'i-elevator', baseYield: 3, buyBase: 450, growth: 1.55, wear: 4, desc: 'يرفع الحمولة بين طوابق المنجم' }),
    Object.freeze({ id: 'processor', name: 'معالج', icon: 'i-flame', baseYield: 6, buyBase: 900, growth: 1.75, wear: 7, desc: 'يصهر الخام ويجهّزه للتسويق' }),
  ]);

  const int = (v, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function machineById(id) {
    const key = String(id || '').toLowerCase();
    return MACHINES.find((m) => m.id === key) || null;
  }

  function dayKey(at) { return new Date(Number(at) || 0).toISOString().slice(0, 10); }

  function sanitizeId(v) { return String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32); }

  // سعر الشراء: تصاعدي حسب عدد نفس النوع في الساحة؛ 0 إذا اكتملت الساحة أو النوع مجهول
  function buyCost(typeId, fleet) {
    const type = machineById(typeId);
    const list = Array.isArray(fleet) ? fleet : [];
    if (!type || list.length >= MAX_MACHINES) return 0;
    const owned = list.filter((m) => m && m.type === type.id).length;
    return Math.min(1e9, Math.round(type.buyBase * Math.pow(type.growth, owned)));
  }

  // قوة المستوى: خام الدوران تتضاعف مع الترقيات (مستوى 10 = ×2.8)
  const powerOf = (level) => 1 + (clamp(int(level, 1), 1, MAX_LEVEL) - 1) * 0.2;

  // كفاءة الحالة: التآكل يخفض الإنتاج خطياً، وحالة ≤ حد العطل = توقف تام
  const efficiencyOf = (condition) => {
    const c = clamp(int(condition, 0), 0, 100);
    return c <= WEAR_BREAK ? 0 : c / 100;
  };

  // خام دورة واحدة عند حالة محددة (لا يُعدَّل السجل) — الأساس الذي تحاسب به runCycles كل دورة
  function yieldAt(type, level, condition) {
    const t = typeof type === 'string' ? machineById(type) : type;
    if (!t) return 0;
    const eff = efficiencyOf(condition);
    if (eff <= 0) return 0;
    return Math.max(1, Math.round(t.baseYield * powerOf(level) * eff));
  }

  // الإنتاج الحالي للآلة كما هي (حالتها الفعلية)
  const yieldOf = (machine) => (machine ? yieldAt(machine.type, machine.level, machine.condition) : 0);

  // تكلفة الترقية من المستوى الحالي؛ 0 عند السقف أو النوع المجهول
  function upgradeCost(machine) {
    const type = machine && machineById(machine.type);
    if (!type) return 0;
    const level = clamp(int(machine.level, 1), 1, MAX_LEVEL);
    if (level >= MAX_LEVEL) return 0;
    return Math.min(1e9, Math.round(type.buyBase * 0.5 * Math.pow(1.8, level - 1)));
  }

  // تكلفة الصيانة الكاملة (حالة → 100)؛ 0 إذا كانت الآلة بحالة ممتازة
  function serviceCost(machine) {
    const type = machine && machineById(machine.type);
    if (!type) return 0;
    const condition = clamp(int(machine.condition, 0), 0, 100);
    if (condition >= 100) return 0;
    return Math.min(1e9, Math.ceil((100 - condition) * Math.max(1, Math.round(type.wear / 2))));
  }

  function createMachine(input = {}) {
    const type = machineById(input.type);
    if (!type) return null;
    const id = sanitizeId(input.id);
    if (!id) return null;
    const at = Number.isFinite(Number(input.at)) && Number(input.at) > 0 ? Math.floor(Number(input.at)) : Date.now();
    return {
      id, type: type.id,
      serial: Math.max(0, int(input.serial, 0)),
      level: 1, condition: 100,
      boughtAt: at, lastRunAt: at,
      claimSeq: 0, produced: 0,
    };
  }

  // تطبيع متسامح لسجل قاعدة البيانات: النوع المجهول يُسقط (لا نخترع آلة)، وما دون ذلك يُصحَّح
  function normalizeMachine(value, at = 0) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const type = machineById(value.type);
    if (!type) return null;
    const id = sanitizeId(value.id);
    if (!id) return null;
    const stamp = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : at);
    return {
      id, type: type.id,
      serial: Math.max(0, int(value.serial, 0)),
      level: clamp(int(value.level, 1), 1, MAX_LEVEL),
      condition: clamp(int(value.condition, 100), 0, 100),
      boughtAt: stamp(value.boughtAt),
      lastRunAt: stamp(value.lastRunAt),
      claimSeq: Math.max(0, int(value.claimSeq, 0)),
      produced: Math.max(0, int(value.produced, 0)),
    };
  }

  function normalizeFleet(list, at = 0) {
    const rows = Array.isArray(list) ? list : [];
    const seen = new Set(); const out = [];
    for (const row of rows) {
      const m = normalizeMachine(row, at);
      if (!m || seen.has(m.id)) continue;
      seen.add(m.id); out.push(m);
      if (out.length >= MAX_MACHINES) break;
    }
    return out;
  }

  // محاكاة دورات: كل دورة تُحاسب بكفاءتها اللحظية (التآكل يخفض الخام دورة بعد دورة)،
  // والآلة تتوقف عن الإنتاج لحظة بلوغ حالة العطل. ran = عدد الدورات المنفَّذة فعلياً.
  // opts (المرحلة 5، اختيارية): boost = مضاعف إنتاج مشغّلي الآلات (≥1)، وwearDelta = صافي
  // التآكل بالدورة بعد صيانة الميكانيكي (افتراضياً -type.wear؛ قيمة موجبة = تصليح تدريجي)
  function runCycles(machine, intervals, opts = {}) {
    const base = normalizeMachine(machine);
    if (!base) return { ore: 0, ran: 0, condition: 0, broken: false };
    const n = Math.max(0, int(intervals, 0));
    if (base.condition <= WEAR_BREAK) return { ore: 0, ran: 0, condition: base.condition, broken: true };
    if (n < 1) return { ore: 0, ran: 0, condition: base.condition, broken: false };
    const type = machineById(base.type);
    const boost = Math.max(1, Number(opts.boost) || 1);
    const wearDelta = opts.wearDelta === undefined ? -type.wear : Math.max(-100, Number(opts.wearDelta) || 0);
    let ore = 0; let ran = 0;
    let condition = base.condition;
    for (let k = 0; k < n; k++) {
      if (condition <= WEAR_BREAK) break;
      // الخام الخام (بلا تقريب) × التعزيز ثم التقريب مرة واحدة — التقريب المزدوج تضخّم التعزيز
      const raw = type.baseYield * powerOf(base.level) * ((condition <= WEAR_BREAK ? 0 : condition) / 100);
      ore += Math.max(1, Math.round(raw * boost));
      ran = k + 1;
      condition += wearDelta;
    }
    condition = Math.max(0, Math.min(100, condition));
    return { ore, ran, condition, broken: condition <= WEAR_BREAK };
  }

  // إنتاج آلة: خام + استهلاك تآكل الدورات المنفَّذة (نسخة جديدة — السجل الأصلي لا يُعدَّل).
  // condition اختيارية (المرحلة 5): حين يحسب runCycles صافياً بالتآكل/الصيانة يُمرر صريحاً
  function applyProduction(machine, ore, ran, condition) {
    const base = normalizeMachine(machine);
    if (!base) return null;
    const type = machineById(base.type);
    const amount = Math.max(0, int(ore, 0));
    const cycles = Math.max(0, int(ran, 0));
    const explicit = Number.isFinite(Number(condition)) && Number(condition) >= 0;
    const nextCondition = explicit
      ? clamp(int(condition, 0), 0, 100)
      : (type ? Math.max(0, base.condition - cycles * type.wear) : base.condition);
    return { ...base, produced: base.produced + amount, condition: nextCondition };
  }

  function machineView(machine, at = 0) {
    const m = normalizeMachine(machine, Number(at) || 0);
    if (!m) return null;
    const type = machineById(m.type);
    const eff = efficiencyOf(m.condition);
    const status = m.condition <= WEAR_BREAK ? 'broken' : 'working';
    const elapsed = Math.max(0, (Number(at) || 0) - m.lastRunAt);
    const waitMs = Math.max(0, MACHINE_INTERVAL_MS - elapsed);
    const link = typeLink(m.type);
    return {
      id: m.id, type: m.type, typeName: type ? type.name : m.type, icon: type ? type.icon : 'i-gear',
      serial: m.serial, level: m.level, power: +powerOf(m.level).toFixed(2),
      condition: m.condition, efficiency: +eff.toFixed(2), yield: yieldOf(m),
      status, produced: m.produced,
      // المرحلة 5: موقع الآلة في السلسلة — 'extract' تنتج خاماً، وغير ذلك تسرّع وصلة خط
      link, producer: link === 'extract',
      upgradeCost: upgradeCost(m), serviceCost: serviceCost(m),
      nextOreInSeconds: status === 'working' && link === 'extract' ? Math.ceil(waitMs / 1000) : 0,
    };
  }

  // عرض الساحة كاملة: الآلات + التسعير الحالي + السقف اليومي + أقرب استلام (لجدولة العميل)
  function fleetView(fleet, at = 0, ctx = {}) {
    const now = Number(at) || 0;
    const machines = normalizeFleet(fleet, now);
    const count = machines.length;
    const gold = Math.max(0, int(ctx.gold, 0));
    const buy = MACHINES.map((type) => {
      const cost = buyCost(type.id, machines);
      return { id: type.id, name: type.name, icon: type.icon, desc: type.desc, cost, affordable: count < MAX_MACHINES && gold >= cost, maxed: count >= MAX_MACHINES };
    });
    const views = machines.map((m) => machineView(m, now)).filter(Boolean);
    const broken = views.filter((v) => v.status === 'broken').length;
    const waits = views.filter((v) => v.status !== 'broken' && v.producer).map((v) => v.nextOreInSeconds).filter((n) => n > 0);
    return {
      count, max: MAX_MACHINES,
      daily: { day: typeof ctx.day === 'string' ? ctx.day : '', produced: Math.max(0, int(ctx.producedToday, 0)), cap: MACHINE_DAILY_CAP },
      buy, machines: views, broken,
      nextClaimInSeconds: waits.length ? Math.min.apply(null, waits) : 0,
    };
  }

  return Object.freeze({
    MAX_MACHINES, MAX_LEVEL, MACHINE_INTERVAL_MS, MACHINE_DAILY_CAP, MAX_CLAIM_INTERVALS, WEAR_BREAK,
    MACHINES, TYPE_LINK, typeLink, isProducer,
    machineById, dayKey, buyCost, powerOf, efficiencyOf, yieldAt, yieldOf, upgradeCost, serviceCost,
    createMachine, normalizeMachine, normalizeFleet, runCycles, applyProduction, machineView, fleetView,
  });
});