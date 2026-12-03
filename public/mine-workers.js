/* عمال المنجم الحي (المرحلة 3): نموذج نقي مشترك بين الخادم والمتصفح — هوية/دور/مستوى/سرعة/مهارة/إسناد/إنتاج.
   هذا الملف حسابات فقط: لا DOM ولا شبكة ولا تخزين ولا اقتصاد — الخادم وحده يخصم الذهب ويضيف الخام
   (نفس عقدة mine-machinery-api.js). الأسعار والمحافظ والحدود اليومية تُحسب من هنا ولا تُقبل من العميل أبداً.

   ملاحظة توازن موثقة: الإنتاج الأولي للعمال يسري بمعدّل كل دور (5 دقائق) مع سقف يومي مشترك (60)،
   وهو سقف مضادّ لصيد الخمول كما في وردية الآلات (120). سلسلة الإنتاج الكاملة
   (استخراج→جمع→نقل→تخزين→معالجة) ودور كل دور فيها بدقة هي المرحلة 5. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MineWorkers = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_WORKERS = 8;                 // حد الطاقم الكامل
  const MAX_LEVEL = 10;                  // سقف مستوى العامل
  const WORKER_INTERVAL_MS = 5 * 60 * 1000;  // إنتاج كل 5 دقائق لكل عامل
  const WORKER_DAILY_CAP = 60;           // سقف خام يومي مشترك لكل الطاقم
  const MAX_CLAIM_INTERVALS = 8;         // 40 دقيقة غياب قابلة للاسترداد كحد أقصى (منع التخزين)
  const ZONE_FALLBACK = 6;               // عدد مناطق الافتراضي إن لم يمرره الخادم

  // الأدوار الخمسة: الاستخراج والنقل والصيانة والتشغيل والمعالجة. baseYield = خام/دورة مستوى 1.
  const ROLES = Object.freeze([
    Object.freeze({ id: 'miner', name: 'معدّن', icon: 'i-pickaxe', baseYield: 2, hireBase: 240, growth: 1.6, desc: 'يستخرج الخام من جبهة الاستخراج' }),
    Object.freeze({ id: 'transporter', name: 'ناقل', icon: 'i-cart', baseYield: 1, hireBase: 160, growth: 1.5, desc: 'يجمع الخام وينقله إلى التخزين' }),
    Object.freeze({ id: 'mechanic', name: 'ميكانيكي', icon: 'i-gear', baseYield: 1, hireBase: 200, growth: 1.55, desc: 'يُشغّل الآلات ويحافظ على استمرار الاستخراج' }),
    Object.freeze({ id: 'operator', name: 'مشغّل آلات', icon: 'i-robot', baseYield: 2, hireBase: 320, growth: 1.7, desc: 'يشغّل مناجم الآلات بإنتاج ثابت' }),
    Object.freeze({ id: 'processor', name: 'معالج', icon: 'i-flame', baseYield: 3, hireBase: 480, growth: 1.8, desc: 'يعالج الخام ويجهّزه للتسويق' }),
  ]);

  // أسماء الهوية: ثابتة اشتقاقاً من البذرة حتى لا تتغير الشخصية بين الجلسات (سلامة البيانات عند إعادة الاتصال)
  const NAMES = Object.freeze(['سالم', 'فهد', 'ماجد', 'خالد', 'عمر', 'طارق', 'بدر', 'جاسم', 'صالح', 'نورة', 'ليلى', 'هدى', 'سلمى', 'ريم', 'أروى', 'دانة']);

  const int = (v, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function roleById(id) {
    const key = String(id || '').toLowerCase();
    return ROLES.find((r) => r.id === key) || null;
  }

  function dayKey(at) { return new Date(Number(at) || 0).toISOString().slice(0, 10); }

  // التسعير التصاعدي حسب عدد الموظّفين حالياً (نفس نمط نماء المشتريات القائمة)؛ 0 عند اكتمال الطاقم
  function hireCost(roleId, count) {
    const role = roleById(roleId);
    const hired = Math.max(0, int(count, 0));
    if (!role || hired >= MAX_WORKERS) return 0;
    return Math.min(1e9, Math.round(role.hireBase * Math.pow(role.growth, hired)));
  }

  // السرعتان المشتقتان من المستوى: السرعة تضاعف الخام، والمهارة تضاعف الخبرة المكتسبة من العمل
  const speedOf = (level) => 1 + (clamp(int(level, 1), 1, MAX_LEVEL) - 1) * 0.15;
  const skillOf = (level) => 1 + (clamp(int(level, 1), 1, MAX_LEVEL) - 1) * 0.05;
  const yieldOf = (worker) => {
    const role = worker && roleById(worker.role);
    if (!role) return 0;
    return Math.max(1, Math.round(role.baseYield * speedOf(worker.level)));
  };
  const xpForNext = (level) => 25 * clamp(int(level, 1), 1, MAX_LEVEL);
  const xpGainFor = (worker, ore) => Math.max(0, Math.round(Math.max(0, int(ore, 0)) * skillOf(worker && worker.level)));

  function identityFor(seed) {
    const n = NAMES.length;
    return NAMES[Math.abs(int(seed, 0)) % n];
  }

  function sanitizeId(v) { return String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32); }
  function sanitizeName(v, seed) {
    const name = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 32);
    return name || identityFor(seed);
  }

  function createWorker(input = {}) {
    const role = roleById(input.role);
    if (!role) return null;
    const id = sanitizeId(input.id);
    if (!id) return null;
    const at = Number.isFinite(Number(input.at)) && Number(input.at) > 0 ? Math.floor(Number(input.at)) : Date.now();
    const seed = Math.max(0, int(input.seed, 0));
    return {
      id, role: role.id, seed,
      name: sanitizeName(input.name, seed),
      level: 1, xp: 0,
      zone: null,
      hiredAt: at, lastWorkAt: at,
      claimSeq: 0, produced: 0,
    };
  }

  // تطبيع متسامح لسجل قاعدة البيانات: الدور غير المعروف يُسقط (لا نخترع هوية)، وما دون ذلك يُصحَّح
  function normalizeWorker(value, at = 0, maxZones = ZONE_FALLBACK) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const role = roleById(value.role);
    if (!role) return null;
    const id = sanitizeId(value.id);
    if (!id) return null;
    const seed = Math.max(0, int(value.seed, 0));
    const stamp = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : at);
    const zoneRaw = value.zone === null || value.zone === undefined ? null : Math.floor(Number(value.zone));
    const zone = Number.isInteger(zoneRaw) && zoneRaw >= 0 && zoneRaw < Math.max(1, int(maxZones, ZONE_FALLBACK)) ? zoneRaw : null;
    const level = clamp(int(value.level, 1), 1, MAX_LEVEL);
    return {
      id, role: role.id, seed,
      name: sanitizeName(value.name, seed),
      level,
      xp: Math.max(0, int(value.xp, 0)),
      zone,
      hiredAt: stamp(value.hiredAt),
      lastWorkAt: stamp(value.lastWorkAt),
      claimSeq: Math.max(0, int(value.claimSeq, 0)),
      produced: Math.max(0, int(value.produced, 0)),
    };
  }

  function normalizeRoster(list, at = 0, maxZones = ZONE_FALLBACK) {
    const rows = Array.isArray(list) ? list : [];
    const seen = new Set(); const out = [];
    for (const row of rows) {
      const w = normalizeWorker(row, at, maxZones);
      if (!w || seen.has(w.id)) continue;
      seen.add(w.id); out.push(w);
      if (out.length >= MAX_WORKERS) break;
    }
    return out;
  }

  // إنتاج عامل واحد: خام + خبرة بالمهارة، مع ترقّي المستويات (نسخة جديدة — السجل الأصلي لا يُعدَّل)
  function applyProduction(worker, ore) {
    const base = normalizeWorker(worker);
    if (!base) return null;
    const amount = Math.max(0, int(ore, 0));
    const next = { ...base, produced: base.produced + amount, xp: base.xp + xpGainFor(base, amount) };
    let leveled = false;
    while (next.level < MAX_LEVEL && next.xp >= xpForNext(next.level)) {
      next.xp -= xpForNext(next.level);
      next.level += 1;
      leveled = true;
    }
    return { worker: next, leveled };
  }

  function workerView(worker, at = 0, ctx = {}) {
    const w = normalizeWorker(worker, Number(at) || 0);
    if (!w) return null;
    const role = roleById(w.role);
    const unlocked = Array.isArray(ctx.unlocked) ? ctx.unlocked : null;
    const status = w.zone === null ? 'idle' : (unlocked && !unlocked[w.zone] ? 'locked' : 'working');
    const elapsed = Math.max(0, (Number(at) || 0) - w.lastWorkAt);
    const waitMs = Math.max(0, WORKER_INTERVAL_MS - elapsed);
    return {
      id: w.id, role: w.role, roleName: role ? role.name : w.role, icon: role ? role.icon : 'i-pickaxe', name: w.name,
      level: w.level, xp: w.xp, xpNext: w.level >= MAX_LEVEL ? 0 : xpForNext(w.level),
      speed: +speedOf(w.level).toFixed(2), skill: +skillOf(w.level).toFixed(2), yield: yieldOf(w),
      zone: w.zone, status, produced: w.produced,
      nextOreInSeconds: status === 'working' ? Math.ceil(waitMs / 1000) : 0,
    };
  }

  // عرض اللوحة كاملة: الطاقم + التسعير الحالي + السقف اليومي + أقرب استلام (لجدولة العميل)
  function rosterView(workers, at = 0, ctx = {}) {
    const now = Number(at) || 0;
    const roster = normalizeRoster(workers, now);
    const count = roster.length;
    const gold = Math.max(0, int(ctx.gold, 0));
    const hire = ROLES.map((role) => {
      const cost = hireCost(role.id, count);
      return { id: role.id, name: role.name, icon: role.icon, desc: role.desc, cost, affordable: count < MAX_WORKERS && gold >= cost, maxed: count >= MAX_WORKERS };
    });
    const views = roster.map((w) => workerView(w, now, ctx)).filter(Boolean);
    const waits = views.map((v) => v.nextOreInSeconds).filter((n) => n > 0);
    return {
      count, max: MAX_WORKERS,
      daily: { day: typeof ctx.day === 'string' ? ctx.day : '', produced: Math.max(0, int(ctx.producedToday, 0)), cap: WORKER_DAILY_CAP },
      hire, workers: views,
      nextClaimInSeconds: waits.length ? Math.min.apply(null, waits) : 0,
    };
  }

  return Object.freeze({
    MAX_WORKERS, MAX_LEVEL, WORKER_INTERVAL_MS, WORKER_DAILY_CAP, MAX_CLAIM_INTERVALS,
    ROLES, NAMES,
    roleById, dayKey, hireCost, speedOf, skillOf, yieldOf, xpForNext, xpGainFor, identityFor,
    createWorker, normalizeWorker, normalizeRoster, applyProduction, workerView, rosterView,
  });
});
