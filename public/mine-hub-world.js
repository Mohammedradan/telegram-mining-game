/* بنية عالم المنجم الحي (المرحلة 1): نموذج صافٍ يصف مقطع المنجم الرأسي
   (سطح ← ممر علوي ← منطقة استخراج ← بئر عميقة) وثيمات المناجم الستة،
   وقواعد اشتقاق «خطة العرض» من حالة اللاعب الفعلية.
   لا اقتصاد هنا ولا خادم ولا حفظ: الأرقام والتOKENS البصرية فقط،
   والخادم يبقى المرجع الوحيد للذهب والطاقة والخامات. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MineHubWorld = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // نفس سقف الطاقم الظاهر في clicker-fx.js (CREW_MAX): ما يزيد يُختصر في الشارة «+N» هناك
  const CREW_MAX = Object.freeze({ bot: 5, rig: 2 });
  // ساحة الآلات (المرحلة 4): ما يزيد عن 3 آلات عاملة يُختصر في المشهد (عتادات CSS ثلاث)
  const FLEET_MAX = 3;
  // العالم الحي (هوية العمال): المشهد يعرض 3 شخصيات كحد أقصى — الباقي يبقى في اللوحة
  const FIGURE_MAX = 3;
  const FIGURE_ROLES = Object.freeze(['miner', 'transporter', 'mechanic', 'operator', 'processor']);
  const FIGURE_ROLE_ORDER = Object.freeze({ miner: 0, transporter: 1, processor: 2, operator: 3, mechanic: 4 });

  // المقطع الرأسي الثابت لمنجم المركز. depthFraction نسبة عمق المستوى إلى عمق المنجم الحالي
  // (لكل منجم عمقه الخاص: 120م ← 1500م)، فيبقى الترميز صحيحاً عند التنقل بين المناجم.
  // floor في منطق الحركة (mine-world.js) يقابل مستويين فقط: upper/lower — والبئر العميقة
  // طبقة استكشاف معتمّة تُفتح في مرحلة لاحقة بنظام خادمي (لا تُشتق من العميل أبداً).
  const LEVELS = Object.freeze([
    Object.freeze({ id: 'surface', label: 'مدخل المنجم', kind: 'surface', depthFraction: 0,
      zones: Object.freeze(['portal', 'headframe', 'yard-rail', 'sign']) }),
    Object.freeze({ id: 'upper', label: 'الممر العلوي', kind: 'gallery', depthFraction: 0.4,
      zones: Object.freeze(['catwalk', 'rails', 'lamps', 'workstation']) }),
    Object.freeze({ id: 'main', label: 'منطقة الاستخراج', kind: 'extraction', depthFraction: 1,
      zones: Object.freeze(['face', 'rails', 'drill', 'cart', 'conveyor', 'storage']) }),
    Object.freeze({ id: 'deep', label: 'البئر العميقة', kind: 'deep', depthFraction: 1.6,
      zones: Object.freeze(['shaft', 'survey']) }),
  ]);
  const LEVEL_IDS = Object.freeze(LEVELS.map((l) => l.id));

  // مناجم افتراضية مطابقة لـ mine-world.js (تُستبدل بالتمرير الفعلي عند توفره ليبقى مصدر واحد للحقيقة)
  const DEFAULT_MINES = Object.freeze([
    Object.freeze({ id: 'stone', name: 'المنجم الحجري', ore: 'حجر ونحاس', depth: 120 }),
    Object.freeze({ id: 'iron', name: 'منجم الحديد', ore: 'حديد', depth: 260 }),
    Object.freeze({ id: 'gold', name: 'منجم الذهب', ore: 'ذهب', depth: 480 }),
    Object.freeze({ id: 'crystal', name: 'كهوف البلور', ore: 'بلورات', depth: 720 }),
    Object.freeze({ id: 'lava', name: 'منجم الحمم', ore: 'خام ناري', depth: 980 }),
    Object.freeze({ id: 'legendary', name: 'المنجم الأسطوري', ore: 'خام أسطوري', depth: 1500 }),
  ]);

  // رموز لونية لكل منجم (هوية MineQuest البصرية): صخر/عروق/توهج/مصباح/خطر/ أعماق
  const THEMES = Object.freeze({
    stone: Object.freeze({ rock: '#4a4258', rockDark: '#2b2637', vein: '#c98f4e', glow: '#ffb85c', lamp: '#ffd98a', hazard: '#e0574a', deep: '#151126' }),
    iron: Object.freeze({ rock: '#525e6c', rockDark: '#313a45', vein: '#c8d4de', glow: '#9fc4e0', lamp: '#ffe9b0', hazard: '#e08a3a', deep: '#121821' }),
    gold: Object.freeze({ rock: '#5a4a33', rockDark: '#362c1d', vein: '#ffd75e', glow: '#ffc93c', lamp: '#ffe08a', hazard: '#e0574a', deep: '#1c1408' }),
    crystal: Object.freeze({ rock: '#33475c', rockDark: '#1e2b3c', vein: '#67e8f9', glow: '#54d8ff', lamp: '#bfefff', hazard: '#7aa5ff', deep: '#0a1423' }),
    lava: Object.freeze({ rock: '#4a2c26', rockDark: '#2b1613', vein: '#ff7a3c', glow: '#ff5b2b', lamp: '#ffc46a', hazard: '#ff3b1f', deep: '#200a06' }),
    legendary: Object.freeze({ rock: '#3d2c5c', rockDark: '#231738', vein: '#c28cff', glow: '#a86aff', lamp: '#e6c9ff', hazard: '#ff5bd0', deep: '#140b27' }),
  });
  const THEME_IDS = Object.freeze(Object.keys(THEMES));

  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const int = (v, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
  // mine-world.js يخزّن الأعماق نصاً مثل '120 م': نقبل الرقم أو النص ونستخرج أول عدد
  const depthNum = (v, d = 0) => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const n = parseInt(String(v == null ? '' : v), 10);
    return Number.isFinite(n) ? n : d;
  };
  // راية منطقية متسامحة: true/رقم>0/نص غير فارغ ≠ '0' تعني «مفعّل»
  function flagOn(v) {
    if (v === true) return true;
    if (v === false || v == null) return false;
    if (typeof v === 'number') return v > 0;
    const s = String(v).trim();
    if (s === '' || s === '0' || s.toLowerCase() === 'false') return false;
    const n = Number(s);
    return Number.isFinite(n) ? n > 0 : true;
  }

  function themeFor(mineId) {
    return THEMES[String(mineId || '')] || THEMES.stone;
  }

  function levelById(id) {
    return LEVELS.find((l) => l.id === id) || null;
  }

  // عمق المستوى بالأمتار داخل منجم معيّن (تقريب لأقرب 5 أمتار عدا السطح)
  function depthOf(mine, levelId) {
    const level = levelById(levelId);
    const depth = Math.max(0, depthNum(mine && mine.depth, 0));
    if (!level || level.depthFraction === 0) return 0;
    return Math.round((depth * level.depthFraction) / 5) * 5;
  }

  function depthLabel(mine, levelId) {
    return depthOf(mine, levelId) + ' م';
  }

  function normalizeMines(list) {
    const src = Array.isArray(list) && list.length ? list : DEFAULT_MINES;
    return src.map((m, i) => {
      const fallback = DEFAULT_MINES[clamp(i, 0, DEFAULT_MINES.length - 1)];
      const id = String((m && m.id) || fallback.id);
      return {
        id: THEME_IDS.indexOf(id) >= 0 ? id : fallback.id,
        name: String((m && m.name) || fallback.name),
        ore: String((m && m.ore) || fallback.ore),
        depth: Math.max(0, depthNum(m && m.depth, fallback.depth)),
      };
    });
  }

  // هوية العمال المرئيين: من قائمة الطاقم الحقيقي (role/level/status) — لا أسماء هنا
  // (المشهد 12px لا يقرأ اسماً)؛ الدور واللون والحالة والمستوى هي الهوية البصرية.
  // آمن ضد أي مدخل معادٍ: الدور المجهول يُسقط، والحالة غير working تُعامل idle.
  function normalizeFigures(roster) {
    const rows = Array.isArray(roster) ? roster : [];
    const out = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const role = String(row.role || '').toLowerCase();
      if (FIGURE_ROLES.indexOf(role) < 0) continue;
      const level = clamp(int(row.level, 1), 1, 10);
      const status = row.status === 'working' ? 'working' : 'idle';
      out.push({ role, level, status });
    }
    // حتمي: العاملون أولاً، ثم ترتيب الدور، ثم المستوى الأعلى — نفس المدخل ⇒ نفس الشخصيات
    out.sort((a, b) => {
      const wa = a.status === 'working' ? 0 : 1, wb = b.status === 'working' ? 0 : 1;
      if (wa !== wb) return wa - wb;
      const ra = FIGURE_ROLE_ORDER[a.role], rb = FIGURE_ROLE_ORDER[b.role];
      if (ra !== rb) return ra - rb;
      return b.level - a.level;
    });
    return out.slice(0, FIGURE_MAX).map((f) => Object.freeze(f));
  }

  // ===== مسار العمل (المرحلة 6): كل دور يمشي بين محطتين حقيقيتين في المشهد =====
  // المسار مشتق من **موضع محطة الدور** في الخريطة البصرية، لا من مؤقت: العامل يجمع في محطته
  // ثم يسلّم عند المحطة التالية في السلسلة (المعدّن→السير، الناقل→المخزن، المعالج→السبائك…).
  // الحالة الخاملة تلغي الحركة تماماً، والعطل يوقف المسار لأن الساحة لا تنتج.
  const STATIONS = Object.freeze({
    miner: Object.freeze({ from: 'face', to: 'conveyor' }),
    transporter: Object.freeze({ from: 'conveyor', to: 'storage' }),
    processor: Object.freeze({ from: 'storage', to: 'ingots' }),
    operator: Object.freeze({ from: 'drill', to: 'face' }),
    mechanic: Object.freeze({ from: 'drill', to: 'conveyor' }),
  });

  // مسار عامل واحد: direction=1 يعني «في طريقه إلى المحطة التالية»، 0 يعني يعمل في مكانه.
  // stage السلسلة يحدد هل هناك حمولة تنتقل فعلاً؛ وغياب الحمولة يبقي العامل في محطته.
  function workerRoute(role, status, chainStage) {
    const st = STATIONS[String(role || '')] || null;
    if (!st) return Object.freeze({ from: 'face', to: 'face', moving: false, carries: false });
    const working = status === 'working';
    const loaded = chainStage && chainStage !== 'empty' && chainStage !== 'unknown';
    // يحمل حمولة حين يكون دوره في الجهة التي تسبق المرحلة الحالية للسلسلة
    const carries = working && loaded && (
      (role === 'miner' && (chainStage === 'pit' || chainStage === 'staging')) ||
      (role === 'transporter' && (chainStage === 'staging' || chainStage === 'store')) ||
      (role === 'processor' && chainStage === 'store')
    );
    return Object.freeze({ from: st.from, to: st.to, moving: working, carries });
  }

  // تفاصيل الساحة: عاملة/معطلة — العطل يوقف الشرر ويُظهر الدخان (حالة حقيقية لا مؤقت)
  function normalizeFleetDetail(detail, fallbackWorking) {
    const src = detail && typeof detail === 'object' ? detail : {};
    const working = Number.isFinite(Number(src.working)) ? clamp(Math.max(0, Math.floor(Number(src.working))), 0, 6) : clamp(int(fallbackWorking, 0), 0, 6);
    const broken = Number.isFinite(Number(src.broken)) ? clamp(Math.max(0, Math.floor(Number(src.broken))), 0, 6) : 0;
    return { working, broken, hasBroken: broken > 0 };
  }

  // مرحلة خط الإنتاج من المخزون الحقيقي: أين الخام الآن؟ (pit→staging→store→ingots)
  function normalizeChain(chain) {
    const src = chain && typeof chain === 'object' ? chain : {};
    const total = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);
    const pit = total(src.pit), staging = total(src.staging), store = total(src.store), ingots = total(src.ingots);
    const active = pit + staging + store + ingots > 0;
    const stage = ingots > 0 ? 'ingots' : store > 0 ? 'store' : staging > 0 ? 'staging' : pit > 0 ? 'pit' : 'empty';
    return { pit, staging, store, ingots, active, stage };
  }

  // حالة مستوى العرض: active حيث يقف اللاعب الآن، visible الباقي، locked للبئر العميقة
  function levelState(level, input) {
    if (level.kind === 'deep') return 'locked';
    if (input.mode === 'overland') return level.id === 'surface' ? 'active' : 'visible';
    if (level.kind === 'gallery') return input.floor === 'upper' ? 'active' : 'visible';
    if (level.kind === 'extraction') return input.floor === 'lower' ? 'active' : 'visible';
    return 'visible'; // surface
  }

  /* اشتقاق خطة العرض من الحالة الفعلية. كل المدخلات اختيارية وآمنة ضد أي قيمة معادية؛
     الإخراج مجمّد وحتمي (نفس المدخل ⇒ نفس الخطة) ليمكن اختبار العرض دون متصفح. */
  function deriveWorldState(input) {
    const src = input && typeof input === 'object' ? input : {};
    const mines = normalizeMines(src.mines);
    const mineIndex = clamp(int(src.mineIndex, 0), 0, mines.length - 1);
    const mine = mines[mineIndex];
    const floor = src.floor === 'upper' ? 'upper' : 'lower';
    const mode = src.mode === 'overland' ? 'overland' : 'mine';
    const breaks = clamp(int(src.breaks, 0), 0, 3);
    const machinery = src.machinery && typeof src.machinery === 'object' ? src.machinery : {};
    const owned = src.crew && typeof src.crew === 'object' ? src.crew : (src.owned && typeof src.owned === 'object' ? src.owned : {});

    const machines = {
      drill: !!machinery.drill,
      conveyor: !!machinery.conveyor,
      worker: !!machinery.worker,
    };
    machines.shiftActive = machines.drill && machines.conveyor && machines.worker;

    // طاقم حقيقي (المرحلة 3): عمال مؤسَّدون من لوحة الطاقم يتقدمون على عدّادات bot/rig القديمة.
    // null/undefined يعني «لا طاقم حقيقي» فيرجع للعدادات القديمة — Number(null)===0 لا يخدعنا
    const crewRaw = src.crew ? src.crew.workers : undefined;
    const realWorkers = crewRaw !== null && crewRaw !== undefined && Number.isFinite(Number(crewRaw)) ? Math.max(0, Math.floor(Number(crewRaw))) : null;
    const crew = {
      workers: realWorkers === null ? clamp(int(owned.bot, owned.workers || 0), 0, CREW_MAX.bot) : realWorkers,
      rigs: clamp(int(owned.rig, 0), 0, CREW_MAX.rig),
      robot: flagOn(owned.robot),
    };
    // ساحة الآلات (المرحلة 4): آلات عاملة تشعل عتاد المشهد تدريجياً (1=الحفارة، 2=السير، 3=التخزين).
    // لا عدّاد قديم يعوّضها: null/undefined = «لا ساحة بعد» → 0 (عتادات الوردية القديمة يقيدها machinery وحدها)
    const fleetRaw = src.crew ? src.crew.machines : undefined;
    const fleet = fleetRaw !== null && fleetRaw !== undefined && Number.isFinite(Number(fleetRaw)) ? clamp(Math.max(0, Math.floor(Number(fleetRaw))), 0, FLEET_MAX) : 0;

    const quality = src.quality === 'low' ? 'low' : 'high';
    const motion = !src.reducedMotion;

    // العالم الحي: هوية العمال + حالة الساحة + مرحلة السلسلة — حقول جديدة لا تمسّ crew/fleet القديمة
    const crewSrc = src.crew && typeof src.crew === 'object' ? src.crew : {};
    const figures = normalizeFigures(crewSrc.roster);
    const fleetDetail = normalizeFleetDetail(crewSrc.fleetDetail || crewSrc.machinesDetail, fleet);
    const chain = normalizeChain(crewSrc.chain);

    // مسار كل شخصية معروضة (من الدور والحالة ومرحلة السلسلة الحقيقية)
    const routes = Object.freeze(figures.map((f) => workerRoute(f.role, f.status, chain.stage)));

    const levels = Object.freeze(LEVELS.map((level) => Object.freeze({
      id: level.id,
      label: level.label,
      kind: level.kind,
      state: levelState(level, { floor, mode }),
      depth: depthLabel(mine, level.id),
      depthMeters: depthOf(mine, level.id),
    })));

    // ميزانية المؤثرات: مرتبطة بالحالة الحقيقية — الشرر للحفارة العاملة فقط، والدخان للآلة المعطلة،
    // والعربة للسير العامل. الجودة المنخفضة/بلا حركة تكتم الكل (لا مؤثرات بلا حالة).
    const drillWorking = machines.shiftActive || fleetDetail.working > 0;
    const fx = {
      dust: quality === 'high' && motion && mode === 'mine',
      sparks: quality === 'high' && motion && drillWorking && !fleetDetail.hasBroken,
      steam: quality === 'high' && motion && mode === 'mine',
      smoke: quality === 'high' && motion && fleetDetail.hasBroken && mode === 'mine',
      cart: quality !== 'low' && motion && machines.conveyor && mode === 'mine',
    };

    return Object.freeze({
      mineIndex,
      mine: Object.freeze(mine),
      theme: Object.freeze(themeFor(mine.id)),
      floor, mode, breaks,
      machines: Object.freeze(machines),
      crew: Object.freeze(crew),
      fleet,
      figures: Object.freeze(figures),
      routes,
      fleetDetail: Object.freeze(fleetDetail),
      chain: Object.freeze(chain),
      quality, motion,
      levels,
      fx: Object.freeze(fx),
    });
  }

  return Object.freeze({
    CREW_MAX, FLEET_MAX, FIGURE_MAX, FIGURE_ROLES, STATIONS, workerRoute, LEVELS, LEVEL_IDS, DEFAULT_MINES, THEMES, THEME_IDS,
    themeFor, levelById, depthOf, depthLabel, normalizeMines, normalizeFigures, normalizeFleetDetail, normalizeChain, levelState, deriveWorldState,
  });
});
