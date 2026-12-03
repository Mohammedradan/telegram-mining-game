/* منجم واحد مترابط (المرحلة 5) ← مناجم مترابطة (المرحلة 6): نموذج خريطة صرف بلا اقتصاد —
   القافلة تنتقل بين المناجم المفتوحة، والآلات تعمل في منجم القاعدة (الخادم مصدر الحقيقة).
   UMD مشترك: الخادم (require) والمتصفح (window.MineMap). كل الدوال نقية: لا تخزين ولا شبكة.

   قواعد المرحلة 6:
   - القاعدة (base) منجم واحد من الستة: آلات الساحة تستخرج خامه الشائع (tier.common) وتكسب
     مكافأة مستوى المنجم، والعمال يبقون في مناجمهم المسندة (zone) كما في المراحل السابقة.
   - السفر يستغرق TRAVEL_HOP_MS لكل خطوة (3 دقائق) بلا ذهب: القافلة في الطريق تتوقف فيه الآلات
     (استهلال الساعات عند الوصول — المطالبة أثناء السفر تُرفض برقم الانتظار).
   - الفتح خارج النطاق هنا: الخادم يمرر مصفوفة unlocked من PlatformRules.mineStatus
     (فوز في المنجم السابق + حد معدات) — النموذج لا يعيد اشتقاقها.
   - التدرج: مستوى المنجم = 1 +floor(الفوز/LEVEL_STEP) بحد MAX_LEVEL، وكل مستوى فوق الأول
     يضيف LEVEL_BONUS_PCT% إلى إنتاج آلات القاعدة (تُضرب في خام الدورة قبل تقريبها مرة واحدة). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MineMap = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // الجدول الافتراضي للعرض المستقل — الخادم يمرر PlatformRules.MINES (نفس الترتيب والأسماء)
  const MINES = Object.freeze([
    Object.freeze({ id: 'stone', name: 'المنجم الحجري' }),
    Object.freeze({ id: 'iron', name: 'مناجم الحديد' }),
    Object.freeze({ id: 'gold', name: 'الكهوف الذهبية' }),
    Object.freeze({ id: 'crystal', name: 'أعماق البلّور' }),
    Object.freeze({ id: 'lava', name: 'بحيرة الحمم' }),
    Object.freeze({ id: 'legend', name: 'قلب الأسطورة' }),
  ]);

  const TRAVEL_HOP_MS = 180000;   // 3 دقائق لكل خطوة على درب الجبال
  const LEVEL_STEP = 5;           // فوز لكل مستوى منجم
  const MAX_LEVEL = 6;            // سقف التدرج (+20% كحد أقصى)
  const LEVEL_BONUS_PCT = 4;      // مكافأة إنتاج آلات القاعدة لكل مستوى فوق الأول

  const whole = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const zoneOf = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : null);

  function normalizeMap(input, at = 0) {
    const now = Number(at) || 0;
    const n = MINES.length;
    const src = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
    const base = zoneOf(Math.floor(Number(src.base)), n);
    const out = { base: base === null ? 0 : base, travel: null };
    const t = (src.travel && typeof src.travel === 'object' && !Array.isArray(src.travel)) ? src.travel : null;
    if (t) {
      const from = zoneOf(Math.floor(Number(t.from)), n);
      const to = zoneOf(Math.floor(Number(t.to)), n);
      const departsAt = Number.isFinite(Number(t.departsAt)) ? Number(t.departsAt) : now;
      const arrivesAt = Number.isFinite(Number(t.arrivesAt)) ? Number(t.arrivesAt) : departsAt;
      if (from !== null && to !== null && from !== to && arrivesAt > departsAt) {
        out.travel = { from, to, departsAt, arrivesAt };
      }
    }
    return out;
  }

  // مستوى المنجم من عدد الانتصارات: 0-4 → 1، كل 5 انتصارات مستوى، بحد MAX_LEVEL
  function mineLevel(wins) {
    return Math.min(MAX_LEVEL, 1 + Math.floor(whole(wins) / LEVEL_STEP));
  }
  const levelBonusPct = (level) => LEVEL_BONUS_PCT * (Math.min(MAX_LEVEL, Math.max(1, whole(level))) - 1);
  const levelBoost = (level) => 1 + levelBonusPct(level) / 100;

  // زمن الرحلة: 3 دقائق لكل خطوة بين المنجمين (الدرب خطي: |from − to|)
  function travelMs(from, to) {
    const n = MINES.length;
    const a = zoneOf(Math.floor(Number(from)), n);
    const b = zoneOf(Math.floor(Number(to)), n);
    if (a === null || b === null) return 0;
    return TRAVEL_HOP_MS * Math.abs(b - a);
  }
  const travelMinutes = (from, to) => Math.round(travelMs(from, to) / 60000);

  // انطلاق قافلة: يتحقق من الصلاحية ومن الفتح (ctx.unlocked من الخادم) — لا يلمس الحالة
  // الأسباب: invalid (وجهة خارج النطاق)، traveling (في الطريق)، here (في المنجم نفسه)، locked (مقفل)
  function startTravel(map, target, at = 0, ctx = {}) {
    const now = Number(at) || 0;
    const n = Array.isArray(ctx.mines) && ctx.mines.length ? ctx.mines.length : MINES.length;
    const m = normalizeMap(map, now);
    const raw = Number(target);
    const z = Number.isInteger(raw) ? raw : Math.floor(raw);
    if (!Number.isInteger(z) || z < 0 || z >= n) return { ok: false, reason: 'invalid' };
    if (m.travel) return { ok: false, reason: 'traveling' };
    if (z === m.base) return { ok: false, reason: 'here' };
    const unlocked = Array.isArray(ctx.unlocked) ? ctx.unlocked : null;
    if (unlocked && !unlocked[z]) return { ok: false, reason: 'locked' };
    const ms = travelMs(m.base, z);
    const arrivesAt = now + ms;
    return {
      ok: true, reason: null,
      map: { base: m.base, travel: { from: m.base, to: z, departsAt: now, arrivesAt } },
      from: m.base, to: z, ms, minutes: ms / 60000, arrivesAt,
    };
  }

  // وصول كسول: بعد arrivesAt تنتقل القاعدة وتُمسح القافلة — نداء واحد يخدم كل المطالبات
  function settleArrival(map, at = 0) {
    const now = Number(at) || 0;
    const m = normalizeMap(map, now);
    if (!m.travel) return { map: m, arrived: false, waitSeconds: 0 };
    if (now >= m.travel.arrivesAt) {
      return { map: { base: m.travel.to, travel: null }, arrived: true, waitSeconds: 0 };
    }
    return { map: m, arrived: false, waitSeconds: Math.ceil((m.travel.arrivesAt - now) / 1000) };
  }

  // عرض الخريطة الكاملة للوحة: لكل منجم حالته وطاقمه ومستواه، وللقاعدة مكافأتها — كل الحقول محسوبة
  function mapView(opts = {}) {
    const at = Number(opts.at) || 0;
    const table = Array.isArray(opts.mines) && opts.mines.length ? opts.mines : MINES;
    const n = table.length;
    const m = settleArrival(opts.map, at).map; // العرض يقرأ خريطة مسوّاة الوصول مسبقاً (الخادم يسوّي قبل النداء)
    const statuses = Array.isArray(opts.statuses) ? opts.statuses : [];
    const wins = Array.isArray(opts.wins) ? opts.wins : [];
    const workers = Array.isArray(opts.workers) ? opts.workers : [];
    const mines = table.map((mine, z) => {
      const status = statuses[z] && typeof statuses[z] === 'object' ? statuses[z] : {};
      const level = mineLevel(wins[z]);
      return {
        zone: z, id: String(mine.id || z), name: String(mine.name || ''), blurb: String(mine.blurb || ''),
        ore: mine.tier && mine.tier.common ? String(mine.tier.common) : '',
        unlocked: status.unlocked === true, needs: Array.isArray(status.needs) ? status.needs : [],
        wins: whole(wins[z]), level, levelBonusPct: levelBonusPct(level),
        crew: workers.filter((w) => w && w.zone === z).length,
        isBase: z === m.base,
      };
    });
    const baseLevel = mineLevel(wins[m.base]);
    return {
      base: m.base,
      baseName: String((table[m.base] && table[m.base].name) || ''),
      baseOre: mines[m.base].ore,
      level: baseLevel,
      levelBonusPct: levelBonusPct(baseLevel),
      levelBoost: +levelBoost(baseLevel).toFixed(2),
      traveling: m.travel ? {
        from: m.travel.from, to: m.travel.to,
        minutes: travelMinutes(m.travel.from, m.travel.to),
        arrivesInSeconds: Math.max(0, Math.ceil((m.travel.arrivesAt - at) / 1000)),
      } : null,
      assigned: workers.filter((w) => w && w.zone !== null && w.zone !== undefined).length,
      mines,
    };
  }

  return Object.freeze({
    MINES, TRAVEL_HOP_MS, LEVEL_STEP, MAX_LEVEL, LEVEL_BONUS_PCT,
    normalizeMap, mineLevel, levelBonusPct, levelBoost, travelMs, travelMinutes,
    startTravel, settleArrival, mapView,
  });
});