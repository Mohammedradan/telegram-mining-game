/* موقع الحفر: المعدّن في مركز الكهف يمشي بعصا تحكم (أو أسهم لوحة المفاتيح) ويحفر الصخرة بالمعول.
   الصخرة لها «صحة» تظهر شقوقها ثم تتفتت وتظهر صخرة جديدة في مكان آخر فيمشي إليها المعدّن.

   ما يلمس الاقتصاد: ضربة واحدة تصيب الصخرة = استدعاء واحد لـopts.swing(x, y) وهو handleMine الأصلي في الصفحة
   (طاقة واحدة + ذهب القوة الحالية + عملية mine تُجمَّع كأي نقرة). هذا الملف لا يقرأ الذهب ولا الطاقة ولا يكتبهما ولا يتصل بالخادم؛
   إيقاع الضربات التلقائية ≤ 4 في الثانية فلا يتجاوز ما تسمح به النقرات اليدوية أصلاً (الخادم يقصّ فوق 20/ث ويراقب الطاقة).
   المس الصخرة مباشرة ما زال يعدّن فوراً كما كان؛ والمعدّن يمشي إليها ويلوّح بالمعول عرضاً.

   النماذج الصافية (stickVector / stepMiner / separate / createSwing / createRock / pickRockSpot / poseFor …) تُختبر في Node بلا DOM.
   إن غاب هذا الملف يبقى المعدّن والصخرة في مكانيهما الافتراضيين من CSS وتبقى النقرة على الصخرة تعدّن. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.DigSite = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  const MineWorld = root.MineWorld || (typeof require === 'function' ? require('./mine-world.js') : null);
  const MineRouteStore = root.MineRouteStore || (typeof require === 'function' ? require('./mine-route-store.js') : null);
  // مغامرة الكهف (صناديق/حرّاس/انهيارات/مهام): تُفعَّل بنداء صريح enableCaveAdventure من الصفحة، فتبقى بلا أثر حتى ذلك الحين
  const CaveAdventure = root.CaveAdventure || (typeof require === 'function' ? require('./cave-adventure.js') : null);

  const CFG = Object.freeze({
    SPEED: 0.6,            // عرض الساحة في الثانية عند دفع العصا كاملاً
    DEPTH_SPEED: 0.55,     // سرعة الحركة نحو الأعماق/الأمام نسبةً إلى الأفقية
    MINER_R: 0.05,         // أنصاف أقطار التصادم بوحدات عرض الساحة
    ROCK_R: 0.08,
    REACH_GAP: 0.05,       // مسافة إضافية يبقى معها المعدّن «قادراً على الوصول»
    DEAD: 0.16,            // منطقة ميتة في مركز العصا
    TOWARD: 0.4,           // اتجاه العصا مع اتجاه الصخرة (جيب التمام) الذي يبدأ الحفر التلقائي
    BAND: Object.freeze({ x0: 0.08, x1: 0.92, y0: 0.34, y1: 0.88 }),       // أين تقف قدما المعدّن (نسبة من الساحة)
    ROCK_BAND: Object.freeze({ x0: 0.2, x1: 0.8, y0: 0.38, y1: 0.8 }),     // أين تظهر الصخرة الجديدة
    RESPAWN_MIN: 0.3,      // أدنى مسافة بين المعدّن والصخرة الجديدة (عرض الساحة)
    SWING: Object.freeze({ windup: 0.09, strike: 0.1, recover: 0.07 }),     // ثوانٍ: رفع ثم ضربة (تقع عند نهاية الرفع) ثم عودة
    ROCK_HP: (CaveAdventure && CaveAdventure.CFG && CaveAdventure.CFG.ROCK_HP) || 12,   // ثابت واحد يتقاسمه الخادم (مهمة كسر الصخور)
    STEP_LEN: 0.085,       // طول الخطوة: يبدّل إطار المشي كلما قطع المعدّن هذه المسافة
    DRY_MS: 700,           // بعد رفض الضربة (بلا طاقة) تتوقف المحاولات التلقائية هذه المدة
    CHEER_MS: 750,
    APPROACH_MS: 1600,     // بعد لمس الصخرة من بعيد يتجه المعدّن إليها هذه المدة
  });

  const ORE_SITES = Object.freeze([
    Object.freeze({ x: 0.68, y: 0.76 }),
    Object.freeze({ x: 0.32, y: 0.74 }),
    Object.freeze({ x: 0.68, y: 0.46 }),
    Object.freeze({ x: 0.32, y: 0.44 }),
    Object.freeze({ x: 0.68, y: 0.74 }),
    Object.freeze({ x: 0.32, y: 0.76 }),
  ]);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const num = (n, d = 0) => { const v = Number(n); return Number.isFinite(v) ? v : d; };
  const oreSite = (index) => ({ ...ORE_SITES[clamp(Math.floor(num(index)), 0, ORE_SITES.length - 1)] });

  // ======================= نماذج صافية =======================

  // العصا: إزاحة الإصبع عن مركز القاعدة → متجه في الدائرة الواحدية. المنطقة الميتة تُعاد قياسها
  // فيبدأ الخرج من 0 عند حافتها ويبلغ 1 عند الحافة الخارجية (حركة ناعمة لا قفزة).
  function stickVector(dx, dy, radius, dead = CFG.DEAD) {
    const r = Math.max(1, num(radius, 1));
    const x = num(dx) / r, y = num(dy) / r;
    const len = Math.hypot(x, y);
    const d = clamp(num(dead, CFG.DEAD), 0, 0.9);
    if (!(len > d)) return { x: 0, y: 0, mag: 0 };
    const m = Math.min(1, len);
    const mag = (m - d) / (1 - d);
    const k = mag / len;
    return { x: x * k, y: y * k, mag };
  }

  // المسافة بوحدات عرض الساحة (الأفقي والعمودي كلٌّ بنسبة من بعده، فيُصحَّح الاستطالة بـaspect = عرض/ارتفاع)
  const dist = (a, b, aspect) => Math.hypot(a.x - b.x, (a.y - b.y) / Math.max(0.2, num(aspect, 1)));

  // خطوة حركة واحدة؛ تعيد المسافة المقطوعة (بوحدات العرض). الأقطار لا تُسرّع (المتجه يُقصّ إلى 1).
  function stepMiner(m, input, dt, aspect, band = CFG.BAND) {
    const ix = num(input && input.x), iy = num(input && input.y);
    const len = Math.hypot(ix, iy);
    if (!(len > 0) || !(num(dt) > 0)) return 0;
    const k = len > 1 ? 1 / len : 1;
    const a = Math.max(0.2, num(aspect, 1));
    const ox = m.x, oy = m.y;
    m.x = clamp(m.x + ix * k * CFG.SPEED * dt, band.x0, band.x1);
    m.y = clamp(m.y + iy * k * CFG.SPEED * CFG.DEPTH_SPEED * dt * a, band.y0, band.y1);
    if (Math.abs(ix) > 0.2) m.face = ix > 0 ? 1 : -1;
    return Math.hypot(m.x - ox, (m.y - oy) / a);
  }

  // المعدّن لا يخترق الصخرة: إن تداخلا يُدفع المعدّن إلى حافتها. يعيد true إن دُفع.
  function separate(m, rock, aspect, minDist = CFG.MINER_R + CFG.ROCK_R) {
    const a = Math.max(0.2, num(aspect, 1));
    let dx = m.x - rock.x, dy = (m.y - rock.y) / a;
    let d = Math.hypot(dx, dy);
    if (d >= minDist) return false;
    if (d < 1e-6) { dx = 1; dy = 0; d = 1; }          // فوقها تماماً: ادفعه يميناً
    const k = minDist / d;
    m.x = rock.x + dx * k;
    m.y = rock.y + dy * k * a;
    return true;
  }

  const reachDistance = () => CFG.MINER_R + CFG.ROCK_R + CFG.REACH_GAP;
  const inReach = (m, rock, aspect, reach = reachDistance()) => dist(m, rock, aspect) <= reach + 1e-9;

  // مدخل العصا الذي يُمشي المعدّن مباشرة نحو الهدف (يُستعمل في الاقتراب التلقائي)
  function dirTo(m, target, aspect) {
    const a = Math.max(0.2, num(aspect, 1));
    const dx = target.x - m.x, dy = (target.y - m.y) / a / CFG.DEPTH_SPEED;
    const len = Math.hypot(dx, dy);
    return len > 1e-9 ? { x: dx / len, y: dy / len } : { x: 0, y: 0 };
  }

  // جيب تمام الزاوية بين اتجاه الحركة الفعلي (مدخل العصا) واتجاه الصخرة: 1 = نحوها تماماً
  function alignment(input, m, rock, aspect) {
    const a = Math.max(0.2, num(aspect, 1));
    const vx = num(input && input.x), vy = num(input && input.y) * CFG.DEPTH_SPEED;
    const tx = rock.x - m.x, ty = (rock.y - m.y) / a;
    const lv = Math.hypot(vx, vy), lt = Math.hypot(tx, ty);
    return lv > 1e-9 && lt > 1e-9 ? (vx * tx + vy * ty) / (lv * lt) : 0;
  }

  // الضربة: رفع ← ضربة (الحدث «hit» عند بدايتها) ← عودة. تعيد أحداثاً 'hit' و'done'. دورة كاملة ≈ 0.26 ث (≈ 3.8 ضربة/ث)
  function createSwing(t = CFG.SWING) {
    let phase = 'idle', clock = 0;
    return {
      get phase() { return phase; },
      start() { if (phase !== 'idle') return false; phase = 'windup'; clock = 0; return true; },
      cancel() { phase = 'idle'; clock = 0; },
      update(dt) {
        const ev = [];
        if (phase === 'idle') return ev;
        clock += Math.max(0, num(dt));
        if (phase === 'windup' && clock >= t.windup) { phase = 'strike'; clock -= t.windup; ev.push('hit'); }
        if (phase === 'strike' && clock >= t.strike) { phase = 'recover'; clock -= t.strike; }
        if (phase === 'recover' && clock >= t.recover) { phase = 'idle'; clock = 0; ev.push('done'); }
        return ev;
      },
    };
  }

  // الصخرة: صحة بصرية فقط (لا علاقة لها بالاقتصاد)؛ مرحلة الشقوق من نسبتها: 0 سليمة، 1 متشققة، 2 توشك على التفتت
  const rockStage = (hp, max) => { const f = max > 0 ? hp / max : 0; return f > 2 / 3 ? 0 : f > 1 / 3 ? 1 : 2; };
  function createRock(spot, hp = CFG.ROCK_HP) { const max = Math.max(1, Math.floor(num(hp, CFG.ROCK_HP))); return { x: num(spot && spot.x, 0.7), y: num(spot && spot.y, 0.78), hp: max, max }; }
  function hitRock(rock, power = 1) {
    rock.hp = Math.max(0, rock.hp - Math.max(0, num(power, 1)));
    return { hp: rock.hp, stage: rockStage(rock.hp, rock.max), broken: rock.hp <= 0 };
  }

  // مكان الصخرة الجديدة: داخل نطاقها، بعيداً عن المعدّن وعن أزرار التحكم (avoid = مستطيلات بنسب الساحة)؛ وإلا فأبعد مرشح، وإلا مرآة المعدّن
  // hardMin: أقل مسافة مقبولة مطلقاً (متناول المعدّن)؛ minDist: المفضّلة. إن تعذّرت المفضّلة يُختار أبعد مرشح مقبول.
  function pickRockSpot(rng, miner, aspect, avoid = [], band = CFG.ROCK_BAND, minDist = CFG.RESPAWN_MIN, hardMin = 0) {
    const r = typeof rng === 'function' ? rng : Math.random;
    const at = { x: num(miner && miner.x, 0.5), y: num(miner && miner.y, 0.75) };
    let best = null;
    for (let i = 0; i < 40; i++) {
      const p = { x: band.x0 + r() * (band.x1 - band.x0), y: band.y0 + r() * (band.y1 - band.y0) };
      const blocked = (avoid || []).some((z) => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1);
      if (blocked) continue;
      const d = dist(p, at, aspect);
      if (d >= minDist) return p;
      if (d >= hardMin && (!best || d > best.d)) best = { p, d };
    }
    return best ? best.p : { x: clamp(1 - at.x, band.x0, band.x1), y: clamp(at.y, band.y0, band.y1) };
  }

  // الحجم بحسب العمق: الأقرب إلى الشاشة (y أكبر) أكبر قليلاً
  const depthScale = (y, band = CFG.BAND) => 0.84 + 0.26 * clamp((num(y) - band.y0) / Math.max(1e-6, band.y1 - band.y0), 0, 1);

  // إطار المعدّن المعروض: ورقة السبرايت فيها idle/walk1/walk2/raise/strike/cheer
  const WALK_CYCLE = Object.freeze(['walk1', 'idle', 'walk2', 'idle']);
  function poseFor(s) {
    if (s && s.cheer) return 'cheer';
    const phase = s && s.phase;
    if (phase === 'windup') return 'raise';
    if (phase === 'strike') return 'strike';
    if (phase === 'recover') return 'idle';
    if (s && s.moving) { const i = Math.floor(num(s.step)); return WALK_CYCLE[((i % 4) + 4) % 4]; }
    return 'idle';
  }

  // ======================= متحكم الواجهة =======================
  const api = { active: false };
  let els = null, opts = null, fx = null;
  let W = 1, H = 1, aspect = 1, rockW = 120, rockH = 108, measured = false;
  // مقاسات تصادم من حجم الرسم الفعلي: تُحسب في measure()؛ القيم الافتراضية هي ثوابت CFG
  let band = CFG.BAND, rockBand = CFG.ROCK_BAND, R = { sep: CFG.MINER_R + CFG.ROCK_R, reach: CFG.MINER_R + CFG.ROCK_R + CFG.REACH_GAP };
  const MAX_DT = 0.1;                              // أبطأ من 10 إطارات/ث لا يُعوَّض بقفزات أكبر (يبقى إيقاع الضربات ≤ ما يسمح به الزمن الحقيقي)
  let clock = 0;                                   // ملّي ثانية متراكمة (حقيقية في الحلقة، افتراضية في step للاختبار)
  const miner = { x: 0.26, y: 0.8, face: 1, step: 0, moving: false };
  let mineWorld = MineWorld ? MineWorld.create() : null;
  let lastLiftFloor = mineWorld ? mineWorld.floor : null;
  let liftMoveTimer = 0;
  const machinery = { drill: false, conveyor: false, worker: false };
  // عالم المنجم الحي (المرحلة 1 — عرض فقط): يُبنى من public/mine-hub-scene.js من واقع الحالة
  // (المنجم/الطابق/الآلات/الطاقم) ولا يقرأ ولا يلمس أي اقتصاد: الذهب والطاقة قرارهما الخادم.
  let hubScene = null;
  const hubCrew = { bot: 0, rig: 0, robot: 0, workers: null, machines: null, roster: null, fleetDetail: null, chain: null };
  let hubQuality = 'high';
  let lastHubMine = -1;
  // المرحلة 2 — التنقل بين الطوابق: الضغط المطوّل على زر الطوابق يقود المعدّن لأقرب سلم/مصعد
  // (نفس مسار MineWorld.step المعتمد)؛ ولا حلقة جديدة: الدفع لطبقة العالم يحدث عند التغيّر فقط.
  let climbHold = false;
  let lastHubClimb = '';
  let routeStore = null;
  // Progress belongs to the route-only store; it never authorizes rewards or server production.
  let routePositionRestored = false, lastRouteSavedProgress = 0;
  function loadMineRoute() {
    if (!MineWorld) return null;
    const saved = routeStore ? routeStore.load(MineWorld.MINES.length - 1) : { index: 0, unlocked: 0, breaks: 0, mode: 'mine', travelDirection: 1, routeProgress: 0 };
    const worldState = MineWorld.create(saved.index);
    worldState.unlocked = saved.unlocked;
    worldState.breaks = saved.breaks;
    worldState.mode = 'mine';                 // الرحلة البرّية المصغّرة أُزيلت: ما من جلسة قديمة تعيد وضع overland بلا مشهد
    worldState.travelDirection = saved.travelDirection;
    worldState.routeProgress = 0;
    return worldState;
  }
  // النسخة المبسّطة: لا رحلة مشي بين المناجم داخل شاشة النقر. MineWorld نموذج التنقّل المعتمد
  // يبقى كاملاً ومختبَراً (test/mine-world.test.js)، لكن أي خروج إلى overland يُلغى فوراً ويبقى المعدّن في كهفه.
  function stepCave(steer, dt) {
    const traversal = MineWorld.step(mineWorld, miner, steer, dt, aspect, band, CFG.SPEED, CFG.DEPTH_SPEED);
    if (mineWorld.mode === 'mine') return traversal;
    const forward = mineWorld.lastExit === 'forward';
    // المخرج صار حائطاً: نُلغي عدّ العبور كي لا يتضخّم سجلّ الرحلة بلمسات متكرّرة على البوابة
    mineWorld.transitions = Math.max(0, Math.floor(num(mineWorld.transitions, 0)) - 1);
    mineWorld.mode = 'mine';
    // نُبقي المعدّن على الممر العلوي نفسه؛ MineWorld.step كان قد أنزله إلى الطابق السفلي
    // حين فتح المخرج، فكان يبدأ المشي داخله في تلك اللقطة ويستدير بعكس اتجاه اللاعب.
    mineWorld.floor = 'upper';
    mineWorld.climbing = false;
    mineWorld.routeProgress = 0;
    mineWorld.lastObstacle = null;
    miner.x = forward ? Math.max(band.x0, band.x1 - 0.08) : Math.min(band.x1, band.x0 + 0.08);
    miner.y = 0.4;
    miner.face = forward ? -1 : 1;
    return { moved: 0, transition: null, climbing: false, ladder: false, lift: false, floor: 'upper', overland: false };
  }
  let initialMinerPlaced = false;
  function placeInitialMinerForPhone() {
    if (initialMinerPlaced || !measured || W > 390 || routePositionRestored || !rock || (mineWorld && mineWorld.mode === 'overland')) return;
    // Keep the established desktop/start position; on narrow phones use the rendered dimensions to avoid a dead gap.
    const minerHalf = 0.5 * Math.max(1, num(els.miner.offsetWidth, W * 0.35)) * depthScale(miner.y) / W;
    const rockHalf = 0.5 * rockW * depthScale(rock.y) / W;
    miner.x = clamp(rock.x - minerHalf - rockHalf - 0.025, band.x0, band.x1);
    miner.face = 1;
    initialMinerPlaced = true;
  }

  function restoreMinePosition() {
    if (routePositionRestored || !measured || !mineWorld || mineWorld.mode !== 'overland') return;
    const direction = mineWorld.travelDirection < 0 ? -1 : 1;
    const p = clamp(num(mineWorld.routeProgress), 0, 1);
    miner.x = direction > 0 ? band.x0 + (band.x1 - band.x0) * p : band.x1 - (band.x1 - band.x0) * p;
    miner.y = 0.8;
    miner.face = direction;
    routePositionRestored = true;
    lastRouteSavedProgress = mineWorld.routeProgress;
  }
  // النسخة المبسّطة: لم تبقَ رحلة برّية مصغّرة، فلا داعي لحفظ تقدّم الطريق.
  // نُثبّت الحالة على «كهف فقط» كي لا يعود اللاعب من جلسة قديمة إلى وضع overland بلا مشهد له.
  function saveMineRoute() {
    if (!mineWorld) return false;
    if (mineWorld.mode !== 'mine') return false;
    return !!(routeStore && MineWorld && routeStore.save(mineWorld, MineWorld.MINES.length - 1));
  }
  // معدات ميدانية مرئية تتحرك داخل الساحة: عربة الحفر تتجه نحو الوريد، والعامل يتبع المعدّن عند تكليفه.
  const fieldRig = { x: 0.2, y: 0.82 };
  const fieldWorker = { x: 0.36, y: 0.82 };
  let rock = null;
  const swing = createSwing();
  let swingMode = 'none';                          // 'econ' ضربة تعدّن، 'show' ضربة استعراضية بعد لمس الصخرة (اقتصادها حُسم باللمس)
  let stick = { x: 0, y: 0, mag: 0 };
  const keys = { l: false, r: false, u: false, d: false };
  let digHeld = false, digKey = false;
  let padPointer = null, digPointer = null;
  let approachUntil = 0, dryUntil = 0, cheerUntil = 0, pendingShow = 0;
  let raf = 0, lastTs = 0, reduced = false;
  // الطيّار الآلي المحيط: حين يخلو اللاعب يتجوّل المعدّن ويصعد/ينزل بين الطابقين (عرض حيّ بلا اقتصاد).
  // يعمل فقط على مسار الحلقة الحقيقية (liveFrame) وحين توجد طبقة مشهد الـhub، فلا يظهر في الاختبارات الحتمية.
  const AMBIENT_IDLE_MS = 2000;                      // مهلة خمول قبل أن يبدأ المعدّن التجوال
  const ambient = { target: null, dwellUntil: 0, deadline: 0, nextClimbAt: 0 };
  let ambientIdleSince = 0, liveFrame = false, sceneBusy = true;
  // الصناديق تُفتح باقتراب اللاعب (عصا/مفاتيح/حفر/لمس الصخرة) لا بمجرّد تحميل الشاشة ولا بتجوال الطيّار الآلي:
  // التجوال عرضٌ حيّ، ومنحُ الذهب بلا فعلٍ من اللاعب يفسد الاقتصاد ويجعل سلوك الشاشة غير حتمي.
  let playerDriven = false;
  const stats = { swings: 0, taps: 0, breaks: 0, refused: 0 };
  let last = { miner: '', rock: '', pose: '', act: '', stage: -1, hp: -1 };
  // مغامرة الكهف: الحالة تُنشأ في enableCaveAdventure فقط (لا أثر على اللعب الكلاسيكي قبلها)
  let cave = null, caveOpts = null, caveEls = null;
  const caveSig = { hearts: '', quest: '', map: '', hint: '' };

  const setVar = (el, k, v) => { if (!el || !el.style) return; if (el.style.setProperty) el.style.setProperty(k, v); else el.style[k] = v; };
  const rngOf = () => (opts && typeof opts.rng === 'function' ? opts.rng : Math.random);
  const haptic = (t) => { try { opts && opts.haptic && opts.haptic(t); } catch (e) { /* لا شيء */ } };
  const stickMag = () => Math.hypot(stick.x + (keys.r ? 1 : 0) - (keys.l ? 1 : 0), stick.y + (keys.d ? 1 : 0) - (keys.u ? 1 : 0));
  const wantsDig = () => digHeld || digKey;

  function tabVisible() { return !!(els && els.tab && els.tab.classList && els.tab.classList.contains('active')); }
  function overlayOpen() {
    const doc = root.document;
    if (!doc || !doc.getElementById) return false;
    const station = doc.getElementById('station-view');
    if (station && station.hidden === false) return true;
    const sheet = els.sheet, ws = doc.getElementById('ws-overlay'), mines = doc.getElementById('mines-overlay'), dive = doc.getElementById('dd-overlay');
    return !!((sheet && sheet.hidden === false) || (ws && ws.hidden === false) || (mines && mines.hidden === false) || (dive && dive.hidden === false));
  }
  const paused = () => !api.active || !tabVisible() || overlayOpen() || !!(root.document && root.document.hidden);

  function measure() {
    if (!els) return;
    W = Math.max(1, num(els.world.clientWidth, 1));
    H = Math.max(1, num(els.world.clientHeight, 1));
    measured = num(els.world.clientWidth) > 0 && num(els.world.clientHeight) > 0;   // التبويب المخفي يقيس صفراً: لا نضع شيئاً حتى يظهر
    aspect = W / H;
    rockW = Math.max(1, num(els.rockBtn.offsetWidth, rockW));
    rockH = Math.max(1, num(els.rockBtn.offsetHeight, rockH));
    // الجسم أضيق من إطار الرسم (والمعول يبرز جانباً): نصف قطر الجسم ≈ 46% من نصف عرض الإطار، والصخرة ≈ 80%
    const minerHalf = 0.5 * Math.max(1, num(els.miner.offsetWidth, W * 0.35)) / W, rockHalf = 0.5 * rockW / W;
    const rm = clamp(minerHalf * 0.46, 0.05, 0.14), rr = clamp(rockHalf * 0.8, 0.07, 0.2);
    R = { sep: rm + rr, reach: rm + rr + CFG.REACH_GAP };
    const mx = clamp(minerHalf * 0.8, CFG.BAND.x0, 0.2);                    // يبقى معظم الجسم داخل الإطار عند الحواف
    band = { x0: mx, x1: 1 - mx, y0: CFG.BAND.y0, y1: CFG.BAND.y1 };
    // موضع الصخرة مرساة لمركزها، لكن transform يضخّم صندوقها حتى 1.10× عند أقصى عمق؛ احسب هذا التضخيم مع هامش بكسلات نسبي كي يبقى كامل الزر داخل الساحة.
    const rx = clamp(rockHalf * 1.1 + 0.025, CFG.ROCK_BAND.x0, 0.45);
    // الصخرة تُرسم من مرساة أسفلها؛ لذلك يجب ألا يكون مركزها قريباً من أعلى الساحة
    // بأقل من ارتفاعها المرئي بعد تحجيم العمق. احسب الحد الأدنى من المقاس الفعلي
    // بدلاً من نسبة ثابتة كانت تسمح للصخرة بالخروج من أعلى الحقل على الهاتف.
    let ry0 = CFG.ROCK_BAND.y0;
    for (let i = 0; i < 4; i++) ry0 = Math.max(ry0, (rockH * depthScale(ry0) + 2) / H);
    rockBand = { x0: rx, x1: 1 - rx, y0: Math.min(ry0, CFG.ROCK_BAND.y1), y1: CFG.ROCK_BAND.y1 };
  }

  function avoidZones() {
    // الزاويتان السفليتان تغطيهما العصا وزر الحفر. مرساة الصخرة عند منتصف قاعدتها، فيُمنع كل موضع يتداخل فيه صندوقها مع التحكم
    // بأكثر من ~10% من عرضه وارتفاعه (الرسم أضيق من صندوقه، فلا يُرى التداخل الصغير ولا يسرق لمسة من مركز الصخرة).
    if (!els || !els.pad || !els.dig) return [];
    const margin = 0.03, halfW = 0.4 * rockW / W, lift = 0.1 * rockH / H;
    const zone = (el, left) => {
      const w = num(el.offsetWidth) / W + margin, h = num(el.offsetHeight) / H + margin;
      return left ? { x0: 0, x1: w + halfW, y0: 1 - h + lift, y1: 2 } : { x0: 1 - w - halfW, x1: 1, y0: 1 - h + lift, y1: 2 };
    };
    return [zone(els.pad, true), zone(els.dig, false)];
  }

  // ---------- العرض ----------
  const px = (v) => v.toFixed(1);
  function place(el, x, y, key, lift = 0) {
    const t = `translate3d(${px(x * W)}px, ${px(y * H)}px, 0) translate(-50%, -100%) scale(${depthScale(y).toFixed(3)})`;
    const sig = `${t}|${lift}`;
    if (last[key] === sig) return;
    last[key] = sig;
    el.style.left = '0';
    el.style.top = '0';
    el.style.transform = t;
    el.style.zIndex = String(Math.round(y * 100) + lift);
  }

  function fieldTargets() {
    const miningMode = !mineWorld || mineWorld.mode !== 'overland';
    const drilling = machinery.drill && miningMode && rock;
    const assigned = machinery.worker && miningMode && rock;
    return {
      rig: drilling
        ? { x: rock.x, y: clamp(rock.y + 0.025, band.y0, band.y1) }
        : { x: clamp(miner.x - miner.face * 0.17, band.x0 + 0.04, band.x1 - 0.04), y: clamp(miner.y + 0.055, band.y0, band.y1) },
      worker: assigned
        ? { x: clamp(rock.x - 0.16, band.x0 + 0.025, band.x1 - 0.025), y: clamp(rock.y + 0.015, band.y0, band.y1) }
        : { x: 0.38, y: 0.82 },
    };
  }

  function positionFieldUnits(dt) {
    if (!els || !measured) return;
    const rig = els.world.querySelector && els.world.querySelector('.ck-mobile-rig');
    const hauler = els.world.querySelector && els.world.querySelector('.ck-mobile-hauler');
    const targets = fieldTargets();
    const targetRigX = targets.rig.x, targetRigY = targets.rig.y;
    const rigEase = clamp(Math.max(0, dt) * (machinery.drill ? 1.5 : 2.2), 0, 1);
    fieldRig.x += (targetRigX - fieldRig.x) * rigEase;
    fieldRig.y += (targetRigY - fieldRig.y) * rigEase;
    if (rig) {
      const label = rig.querySelector('b');
      if (label) label.textContent = machinery.drill ? 'حفّارة متنقلة · تعمل' : 'حفّارة متنقلة';
      rig.dataset.active = machinery.drill ? 'true' : 'false';
      rig.dataset.face = targetRigX < miner.x ? 'left' : 'right';
      place(rig, fieldRig.x, fieldRig.y, 'fieldRig', 4);
    }
    const targetWorkerX = targets.worker.x, targetWorkerY = targets.worker.y;
    const workerEase = clamp(Math.max(0, dt) * (machinery.worker ? 2.8 : 1.1), 0, 1);
    fieldWorker.x += (targetWorkerX - fieldWorker.x) * workerEase;
    fieldWorker.y += (targetWorkerY - fieldWorker.y) * workerEase;
    if (hauler) {
      hauler.dataset.walking = machinery.worker && Math.hypot(targetWorkerX - fieldWorker.x, targetWorkerY - fieldWorker.y) > 0.008 ? 'true' : 'false';
      place(hauler, fieldWorker.x, fieldWorker.y, 'fieldWorker', 6);
    }
  }

  function render(pose) {
    if (!els) return;
    if (measured) {
      // عند الوصول يُرسم المعدّن أمام الصخرة كي لا يختفي نصفه خلفها وهو يضربها
      place(els.miner, miner.x, miner.y, 'miner', rock && inReach(miner, rock, aspect, R.reach) ? 8 : 0);
      if (rock) place(els.rockBtn, rock.x, rock.y, 'rock');
    }
    const act = swing.phase !== 'idle' ? 'swing' : miner.moving ? 'walk' : 'idle';
    if (els.miner.dataset) {
      if (last.pose !== pose) { last.pose = pose; els.miner.dataset.pose = pose; }
      if (last.act !== act) { last.act = act; els.miner.dataset.act = act; }
      const face = miner.face > 0 ? '1' : '-1';
      if (els.miner.dataset.face !== face) els.miner.dataset.face = face;
    }
    // زر الطوابق: يظهر حين تكون الصخرة في طابق آخر، واتجاهه نحو طابق الصخرة (كتابة عند التغيّر فقط)
    if (els.climb) {
      const cds = els.climb.dataset;
      const needFloor = api.active && !paused() && !!mineWorld && mineWorld.mode === 'mine' && !!rock && ((rock.y < 0.56) !== (mineWorld.floor === 'upper'));
      if (cds && els.climb.hidden === needFloor) els.climb.hidden = !needFloor;
      if (cds && needFloor && rock) {
        const dir = rock.y < 0.56 ? 'up' : 'down';
        if (cds.dir !== dir) {
          cds.dir = dir;
          els.climb.textContent = dir === 'up' ? '▲' : '▼';
          if (els.climb.setAttribute) els.climb.setAttribute('aria-label', dir === 'up'
            ? 'اصعد: اضغط مطوّلاً ليصعد المعدّن بالسلم أو المصعد إلى الممر العلوي حيث الصخرة'
            : 'انزل: اضغط مطوّلاً لينزل المعدّن بالسلم أو المصعد إلى طابق الاستخراج حيث الصخرة');
        }
      }
    }
    if (cave) renderCave();
  }

  function paintRock() {
    if (!els || !rock) return;
    const stage = rockStage(rock.hp, rock.max);
    if (last.stage !== stage) { last.stage = stage; if (els.ore && els.ore.dataset) els.ore.dataset.stage = String(stage); }
    if (last.hp !== rock.hp) {
      last.hp = rock.hp;
      if (els.hpFill) els.hpFill.style.width = `${(100 * rock.hp / rock.max).toFixed(1)}%`;
      if (els.hp && els.hp.classList) els.hp.classList.toggle('is-on', rock.hp < rock.max);
    }
  }

  const rockPoint = () => {
    const r = els.world.getBoundingClientRect();
    return { x: num(r.left) + rock.x * W, y: num(r.top) + rock.y * H };
  };
  // نقطة الضربة: جانب الصخرة المواجه للمعدّن (إحداثيات الشاشة، كما تصل إلى handleMine)
  function hitPoint() {
    const p = rockPoint(), s = depthScale(rock.y), side = miner.x <= rock.x ? -1 : 1;
    return { x: p.x + side * rockW * s * 0.2, y: p.y - rockH * s * 0.45 };
  }

  // ---------- منطق الصخرة ----------
  function spawnGhost() {
    const doc = root.document;
    if (!doc || !doc.createElement || !els.world) return;
    try {
      const g = doc.createElement('span');
      g.className = 'ck-ghost';
      g.setAttribute('aria-hidden', 'true');
      g.style.left = '0'; g.style.top = '0';
      g.style.transform = els.rockBtn.style.transform || '';
      g.style.zIndex = els.rockBtn.style.zIndex || '';
      els.world.appendChild(g);
      const a = !reduced && typeof g.animate === 'function' ? g.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '1.28' }], { duration: 380, easing: 'ease-out' }) : null;
      // إخفاء التبويب يُلغي الحركة (cancel لا finish): كلاهما يزيل الشبح، ومؤقّت احتياطي يضمن عدم بقائه
      if (a) a.onfinish = a.oncancel = () => g.remove();
      setTimeout(() => g.remove(), 700);
    } catch (e) { /* زينة */ }
  }

  function popRock() {
    if (reduced || !els.bob || typeof els.bob.animate !== 'function') return;
    try { els.bob.animate([{ scale: '.4', opacity: 0 }, { scale: '1.1', opacity: 1, offset: 0.6 }, { scale: '1', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.2,.9,.3,1.2)' }); } catch (e) { /* زينة */ }
  }

  function pulseLift() {
    hubPulse('climb');                       // قفص المصعد في طبقة العالم ينتقل إلى الطابق الجديد (انتقال CSS ببطاقة)
    if (!els || !els.world || !els.world.querySelector || !root.setTimeout) return;
    const elevator = els.world.querySelector('.ck-lift-shaft');
    if (!elevator || !elevator.dataset) return;
    elevator.dataset.moving = 'true';
    try {
      if (liftMoveTimer && root.clearTimeout) root.clearTimeout(liftMoveTimer);
      liftMoveTimer = root.setTimeout(() => {
        liftMoveTimer = 0;
        if (elevator.dataset) elevator.dataset.moving = 'false';
      }, 1600);
    } catch (e) { /* مؤقّت بيئي فقط */ }
  }

  function updateMineScene() {
    if (!els || !mineWorld || !MineWorld) return;
    const mine = MineWorld.MINES[mineWorld.index];
    const floorChanged = lastLiftFloor !== mineWorld.floor;
    if (floorChanged && lastLiftFloor !== null) pulseLift();
    lastLiftFloor = mineWorld.floor;
    if (els.world.dataset) {
      els.world.dataset.mine = mine.id;
      els.world.dataset.floor = mineWorld.floor;
      els.world.dataset.routeMode = mineWorld.mode;
    }
    if (els.rockBtn) {
      if (els.rockBtn.dataset) {
        els.rockBtn.dataset.mine = mine.id;
        els.rockBtn.dataset.deposit = 'fixed';
      }
      if (els.rockBtn.setAttribute) els.rockBtn.setAttribute('aria-label', `المكمن الرئيسي: ${mine.ore} — ${mine.name}`);
    }
    if (els.root && els.root.dataset) els.root.dataset.routeMode = mineWorld.mode;
    const mineSet = els.world.querySelector ? els.world.querySelector('.ck-mine-set') : null;
    if (mineSet && mineSet.dataset) {
      mineSet.dataset.mine = mine.id;
      mineSet.dataset.floor = mineWorld.floor;
      mineSet.dataset.progress = String(Math.min(3, mineWorld.breaks));
      mineSet.dataset.routeMode = mineWorld.mode;
    }
    const sign = els.world.querySelector ? els.world.querySelector('.ck-depth-sign') : null;
    if (sign) {
      const title = sign.querySelector('b'), meta = sign.querySelector('small');
      if (title) title.textContent = mine.name;
      if (meta) meta.textContent = mine.depth + ' · ' + mine.ore + ' · ' + mineWorld.breaks + '/3';
    }
    const gate = els.world.querySelector ? els.world.querySelector('.ck-exit-gate') : null;
    const routeOpen = MineWorld.canAdvance(mineWorld);
    const finalMine = mineWorld.index === MineWorld.MINES.length - 1;
    if (gate) {
      gate.dataset.open = routeOpen ? 'true' : 'false';
      // النسخة المبسّطة: لا ممر داخلي إلى منجم تالٍ — البوابة المفتوحة تدلّ على «عالم المنجم»؛
      // ومع مغامرة الكهف تدلّ على المصعد في خريطة المناجم
      gate.textContent = finalMine ? 'آخر منجم · العودة يساراً' : routeOpen ? (mineWorld.floor === 'upper' ? (cave ? 'الممر مفتوح · انزل بالمصعد من الخريطة' : 'الممر مفتوح · تابع في عالم المنجم') : 'اصعد إلى الممر العلوي') : 'انهيار صخري · اكسر ' + (3 - mineWorld.breaks) + ' صخور';
    }
    const elevator = els.world.querySelector ? els.world.querySelector('.ck-lift-shaft') : null;
    if (elevator) elevator.dataset.floor = mineWorld.floor;
    const rockslide = els.world.querySelector ? els.world.querySelector('.ck-rockslide') : null;
    if (rockslide) {
      const finalMine = mineWorld.index === MineWorld.MINES.length - 1;
      rockslide.dataset.cleared = MineWorld.canAdvance(mineWorld) ? 'true' : 'false';
      rockslide.dataset.end = finalMine ? 'true' : 'false';
      rockslide.dataset.floor = mineWorld.floor;
      const label = rockslide.querySelector('b');
      if (label) label.textContent = finalMine ? 'نهاية الطريق' : MineWorld.canAdvance(mineWorld) ? 'الممر مفتوح' : `انهيار صخري · ${3 - mineWorld.breaks} صخور متبقية`;
    }
    pushHub();
  }

  function breakRock() {
    stats.breaks++;
    if (mineWorld && MineWorld) {
      MineWorld.recordBreak(mineWorld);
      // مغامرة الكهف: كسر 3 صخور يفتح المصعد إلى المنجم التالي
      if (cave && mineWorld.index < MineWorld.MINES.length - 1 && mineWorld.breaks >= 3) mineWorld.unlocked = Math.max(mineWorld.unlocked, mineWorld.index + 1);
      updateMineScene(); saveMineRoute();
    }
    if (cave && CaveAdventure) emitCave(CaveAdventure.recordRock(cave, caveCtx(false)));
    const p = rockPoint();
    if (!reduced) spawnGhost();           // بلا حركة مخفّضة: لا شبح ثابت يبقى أمام الصخرة الجديدة
    hubPulse('break');                    // نبضة بصرية على جبهة الاستخراج في طبقة العالم (لا اقتصاد)
    if (fx) {
      fx.burst('rock', p.x, p.y - rockH * 0.35, { scale: 6 });
      fx.burst('milestone', p.x, p.y - rockH * 0.35, { scale: 1.1 });
      fx.cue('crumble');
    }
    haptic('medium');
    cheerUntil = clock + CFG.CHEER_MS;
    let spot;
    if (mineWorld && MineWorld && mineWorld.mode === 'mine') spot = oreSite(mineWorld.index);
    else {
      spot = pickRockSpot(rngOf(), miner, aspect, avoidZones(), rockBand, Math.max(CFG.RESPAWN_MIN, R.reach + 0.12), R.reach + 0.02);
      // لا مرشح صالحاً (شاشة ضيقة جداً): الطرف الأبعد من النطاق، كي يضطر المعدّن إلى المشي دائماً
      if (inReach(miner, spot, aspect, R.reach)) spot = { x: miner.x < 0.5 ? rockBand.x1 : rockBand.x0, y: clamp(spot.y, rockBand.y0, rockBand.y1) };
    }
    rock = createRock(spot);
    last.stage = -1; last.hp = -1;
    paintRock();
    render(last.pose || 'idle');          // الصخرة الجديدة في مكانها قبل أن يبدأ ظهورها (لا إطار بالموضع القديم)
    popRock();
    wake();
  }

  function damageRock(n) {
    if (!rock) return;
    const r = hitRock(rock, n);
    paintRock();
    if (r.broken) breakRock();
  }

  // ضربة تعدّن فعلاً: handleMine الأصلي يحسم الطاقة والذهب؛ نصيب الصخرة فقط إن قُبلت
  function economicHit() {
    if (mineWorld && mineWorld.mode === 'overland') return;
    const pt = hitPoint();
    let ok;
    try { ok = !!opts.swing(pt.x, pt.y); } catch (e) { ok = false; }
    if (!ok) { dryUntil = clock + CFG.DRY_MS; stats.refused++; return; }
    stats.swings++;
    // صخرة العرض تُكلِّف دائماً نقطة صحة واحدة: عقد الموقع هو «كل ضربة مقبولة = ضربة واحدة»،
    // وترقية المعول تعني ذهباً وطاقةً أكثر لكل نقرة لا صخرةً تفكك أسرع (انظر §3.2 في تقرير التدقيق).
    damageRock(1);
  }

  // ---------- مغامرة الكهف (تُفعَّل بنداء صريح من الصفحة) ----------
  // كل ما هنا عرضٌ وقواعد صافية: الصناديق والحرّاس والانهيارات لا تلمس الاقتصاد، والمكافأة تُبلَّغ
  // إلى الصفحة عبر caveOpts.onEvent فتطالب بها هي (عملية خادمية موثّقة مرة واحدة).
  const caveCtx = (calm) => ({
    miner, rock, aspect, mode: mineWorld ? mineWorld.mode : 'mine', rng: rngOf(), calm: !!calm,
    shift: machinery.drill && machinery.conveyor && machinery.worker,
  });
  const worldPoint = (x, y) => { const r = els.world.getBoundingClientRect(); return { x: num(r.left) + x * W, y: num(r.top) + y * H }; };
  const burstAt = (kind, x, y, lift, scale) => { if (!fx || !Number.isFinite(x) || !Number.isFinite(y)) return; const p = worldPoint(x, y); fx.burst(kind, p.x, p.y - lift, { scale }); };

  function emitCave(events) {
    if (!events || !events.length) return;
    for (const e of events) {
      if (e.type === 'chest') { cheerUntil = clock + CFG.CHEER_MS; haptic('success'); burstAt('buy', e.x, e.y, 30, 1.2); }
      else if (e.type === 'guardian') { cheerUntil = clock + CFG.CHEER_MS; haptic('success'); burstAt('level', e.x, e.y, 50, 1); }
      else if (e.type === 'guardian-hit') { haptic('light'); burstAt('rock', e.x, e.y, 46, 3); }
      else if (e.type === 'quest') haptic('success');
      else if (e.type === 'surprise') { haptic('medium'); burstAt('milestone', e.x, e.y, 20, 1.1); }
      else if (e.type === 'hurt') { haptic('error'); if (fx) fx.cue('crumble'); }
      else if (e.type === 'rockfall-warn') haptic('warning');
      else if (e.type === 'rockfall-miss') burstAt('rock', e.x, e.y, 8, 4);
      else if (e.type === 'heal') haptic('soft');
      else if (e.type === 'faint') {
        // الإغماء: يعود المعدّن إلى الممر العلوي عند أقرب بئر بقلوب كاملة، بلا خسارة
        resetInput(); swing.cancel(); swingMode = 'none';
        const shaft = Math.abs(miner.x - 0.14) <= Math.abs(miner.x - 0.84) ? 0.14 : 0.84;
        miner.x = shaft; miner.y = 0.4; miner.face = shaft < 0.5 ? 1 : -1;
        if (mineWorld) { mineWorld.floor = 'upper'; mineWorld.climbing = false; }
        updateMineScene();
        haptic('warning');
      }
    }
    if (caveOpts && caveOpts.onEvent) { try { caveOpts.onEvent(events); } catch (err) { /* الصفحة لا تُكسر اللعب */ } }
    renderCave();
    wake();
  }

  // ضربة على الحارس: لا اقتصاد (لا opts.swing) — فقط صحة الحارس ومكافأته عبر الصفحة
  function guardHit() {
    if (!cave || !CaveAdventure) return;
    emitCave(CaveAdventure.attack(cave, caveCtx(false)));
  }

  function buildCaveSet() {
    if (caveEls || !els || !els.world || typeof els.world.appendChild !== 'function' || !root.document || typeof root.document.createElement !== 'function') return;
    const doc = root.document;
    const mk = (tag, cls, parent) => { const el = doc.createElement(tag); el.className = cls; if (parent) parent.appendChild(el); return el; };
    const layer = mk('div', 'ck-cave-adventure', els.world);
    const chests = ['u', 'l', 's'].map((slot) => { const el = mk('div', 'ck-chest', layer); el.dataset.slot = slot; el.setAttribute('aria-hidden', 'true'); return el; });
    const shadow = mk('div', 'ck-rockfall', layer);
    shadow.setAttribute('aria-hidden', 'true');
    const guardian = mk('div', 'ck-guardian', layer);
    guardian.setAttribute('aria-hidden', 'true');
    const guardName = mk('b', 'ck-guardian-name', guardian), guardHp = mk('span', 'ck-guardian-hp', guardian);
    const hud = mk('div', 'ck-cave-hud', layer);
    const hearts = mk('div', 'ck-cave-hearts', hud);
    hearts.setAttribute('role', 'img');
    // القلوب أشكال CSS لا محارف: تبقى الشاشة خالية من الرموز التعبيرية وتظهر alike على كل خط
    const heartPips = [];
    for (let i = 0; i < (CaveAdventure ? CaveAdventure.CFG.HEARTS : 3); i++) heartPips.push(mk('i', 'ck-cave-heart', hearts));
    const quest = mk('div', 'ck-cave-quest', hud);
    quest.setAttribute('aria-live', 'polite');
    const questTitle = mk('b', '', quest), questText = mk('span', '', quest);
    const map = mk('details', 'ck-cave-map', hud);
    const title = mk('summary', 'ck-cave-map-title', map);
    title.textContent = 'خريطة المناجم';
    const list = mk('div', 'ck-cave-map-list', map);
    const travel = (MineWorld ? MineWorld.MINES : []).map((mine, i) => {
      const b = mk('button', 'ck-cave-travel', list);
      b.type = 'button'; b.dataset.caveTravel = String(i); b.textContent = mine.name;
      return b;
    });
    if (typeof map.addEventListener === 'function') map.addEventListener('click', safe((event) => {
      const b = event.target && event.target.closest ? event.target.closest('[data-cave-travel]') : null;
      if (!b || b.disabled) return;
      travelMine(Number(b.dataset.caveTravel));
    }));
    caveEls = { layer, chests, shadow, guardian, guardName, guardHp, hearts, heartPips, quest, questTitle, questText, map, travel };
  }

  function renderCave() {
    if (!cave || !CaveAdventure) return;
    const view = caveEls;
    const spots = CaveAdventure.chests(cave, rock);
    const g = cave.guardian, alive = CaveAdventure.guardianAlive(cave);
    const h = cave.hazard;
    if (view) {
      for (let i = 0; i < view.chests.length; i++) {
        const el = view.chests[i], spot = spots[i];
        if (!spot) { if (el.hidden !== true) el.hidden = true; continue; }
        if (el.hidden !== false) el.hidden = false;
        if (measured) place(el, spot.x, spot.y, 'caveChest' + i, -1);
        const opened = spot.opened ? 'true' : 'false', locked = spot.locked ? 'true' : 'false';
        if (el.dataset.opened !== opened) el.dataset.opened = opened;
        if (el.dataset.locked !== locked) el.dataset.locked = locked;
      }
      if (view.guardian.hidden === alive) view.guardian.hidden = !alive;
      if (alive) {
        if (measured) place(view.guardian, g.x, g.y, 'caveGuardian', 1);
        const mood = g.mood, stun = g.stun > 0 ? 'true' : 'false', face = g.dir > 0 ? '1' : '-1';
        if (view.guardian.dataset.mood !== mood) view.guardian.dataset.mood = mood;
        if (view.guardian.dataset.stun !== stun) view.guardian.dataset.stun = stun;
        if (view.guardian.dataset.face !== face) view.guardian.dataset.face = face;
        const def = CaveAdventure.guardianOf(cave.mine);
        const name = def ? def.name : '';
        if (view.guardName.textContent !== name) view.guardName.textContent = name;
        const pips = '◆'.repeat(g.hp) + '◇'.repeat(Math.max(0, g.max - g.hp));
        if (view.guardHp.textContent !== pips) view.guardHp.textContent = pips;
      }
      const falling = h.phase !== 'idle';
      if (view.shadow.hidden === falling) view.shadow.hidden = !falling;
      if (falling) {
        if (measured) place(view.shadow, h.x, h.y, 'caveHazard', -2);
        if (view.shadow.dataset.phase !== h.phase) view.shadow.dataset.phase = h.phase;
      }
    }
    const heartsKey = String(cave.hearts);
    if (caveSig.hearts !== heartsKey) {
      caveSig.hearts = heartsKey;
      if (view) {
        view.hearts.setAttribute('aria-label', 'القلوب: ' + cave.hearts + ' من ' + CaveAdventure.CFG.HEARTS);
        for (let i = 0; i < view.heartPips.length; i++) view.heartPips[i].dataset.on = i < cave.hearts ? 'true' : 'false';
      }
    }
    const q = CaveAdventure.currentQuest(cave);
    const questText = q ? q.title + ' · ' + q.text + ' · ' + q.progress + '/' + q.target : 'كل المهام مكتملة';
    if (caveSig.quest !== questText) {
      caveSig.quest = questText;
      if (view) {
        view.questTitle.textContent = q ? q.title : 'مغامرة الكهف';
        view.questText.textContent = q ? q.text + ' · ' + q.progress + '/' + q.target : 'استكشفتَ كل الأعماق';
        view.quest.dataset.done = q ? 'false' : 'true';
      }
    }
    // الخريطة: تُعاد كتابتها عند تغيّر المنجم أو فتح ممر أو صندوق أو حارس فقط
    const mapRows = CaveAdventure.mapView(cave);
    const unlocked = mineWorld ? mineWorld.unlocked : 0, here = mineWorld ? mineWorld.index : 0;
    const mapKey = here + '|' + unlocked + '|' + mapRows.map((m) => m.chests + (m.guardianDown ? 'g' : '') + (m.surprise ? 's' : '')).join(',');
    if (caveSig.map !== mapKey) {
      caveSig.map = mapKey;
      if (view) for (let i = 0; i < view.travel.length; i++) {
        const b = view.travel[i], row = mapRows[i];
        if (!row) continue;
        b.disabled = i > unlocked || i === here;
        b.dataset.at = i === here ? 'here' : i <= unlocked ? 'open' : 'locked';
        b.textContent = row.name + ' · ' + row.depth + ' · ' + row.chests + '/3' + (row.guardian ? (row.guardianDown ? ' · حارس مهزوم' : ' · حارس') : '');
      }
    }
  }

  function enableCaveAdventure(options) {
    if (!CaveAdventure) return false;
    const o = options && typeof options === 'object' ? options : {};
    caveOpts = { onEvent: typeof o.onEvent === 'function' ? o.onEvent : null };
    cave = CaveAdventure.create(o.saved);
    if (Array.isArray(o.claimed)) CaveAdventure.adoptClaims(cave, o.claimed);
    buildCaveSet();
    emitCave(CaveAdventure.enterMine(cave, mineWorld ? mineWorld.index : 0));
    return true;
  }
  function adoptCaveClaims(ids) {
    if (!cave || !CaveAdventure) return false;
    CaveAdventure.adoptClaims(cave, ids);
    if (!CaveAdventure.guardianAlive(cave)) Object.assign(cave.guardian, { mine: null, hp: 0, max: 0, stun: 0, mood: 'patrol' });
    renderCave();
    return true;
  }
  function caveMap() {
    if (!cave || !CaveAdventure) return [];
    const unlocked = mineWorld ? mineWorld.unlocked : 0, here = mineWorld ? mineWorld.index : 0;
    return CaveAdventure.mapView(cave).map((row) => ({ ...row, at: row.index === here ? 'here' : row.index <= unlocked ? 'open' : 'locked' }));
  }
  // نزول/صعود بالمصعد إلى منجم مفتوح: يغيّر المنجم الحالي ويعيد الصخرة إلى عرقها الثابت
  function travelMine(index) {
    if (!cave || !CaveAdventure || !mineWorld || !MineWorld) return false;
    const final = MineWorld.MINES.length - 1;
    const target = clamp(Math.floor(num(index)), 0, final);
    if (target === mineWorld.index || target > mineWorld.unlocked) return false;
    resetInput(); swing.cancel(); swingMode = 'none';
    mineWorld.index = target;
    mineWorld.unlocked = Math.max(mineWorld.unlocked, target);
    mineWorld.breaks = 0; mineWorld.floor = 'lower'; mineWorld.climbing = false; mineWorld.mode = 'mine'; mineWorld.routeProgress = 0;
    miner.x = 0.84; miner.y = 0.8; miner.face = -1;
    rock = createRock(oreSite(target));
    last.stage = -1; last.hp = -1; paintRock();
    updateMineScene(); saveMineRoute();
    emitCave(CaveAdventure.enterMine(cave, target));
    if (fx) fx.cue('milestone');
    haptic('success');
    render(last.pose || 'idle');
    return true;
  }

  // ---------- الحلقة ----------
  function resetInput() {
    stick = { x: 0, y: 0, mag: 0 };
    keys.l = keys.r = keys.u = keys.d = false;
    digHeld = false; digKey = false; padPointer = null; digPointer = null;
    climbHold = false;
    pendingShow = 0;
    approachUntil = 0;
    if (els) {
      setVar(els.stick, '--sx', '0px'); setVar(els.stick, '--sy', '0px');
      if (els.dig && els.dig.classList) els.dig.classList.remove('is-down');
      if (els.pad && els.pad.classList) els.pad.classList.remove('is-on');
      if (els.climb && els.climb.classList) els.climb.classList.remove('is-down');
    }
  }

  // توقف كامل (مغادرة التبويب، نافذة مفتوحة، فقدان التركيز): لا مدخلات عالقة ولا ضربة معلّقة تقع لاحقاً
  function halt() {
    resetInput();
    swing.cancel();
    swingMode = 'none';
    miner.moving = false;
    ambient.target = null; ambient.dwellUntil = 0; ambientIdleSince = clock;   // لا هدف قديم عند الاستئناف
    playerDriven = false;                                                      // ولا مكافأة تُدفع بلا فعلٍ جديد من اللاعب
    if (els) render('idle');
    hubLive(false);
  }

  // هدف الطيّار الآلي التالي: تجوال على الطابق الحالي، أو صعود/نزول عبر أقرب بئر (سلم/مصعد)
  function pickAmbientTarget() {
    const wantClimb = clock >= ambient.nextClimbAt || rngOf()() < 0.3;
    if (wantClimb && mineWorld && mineWorld.mode === 'mine') {
      const nearRock = (s) => rock && Math.abs(rock.x - s) < 0.16;
      let shaft = Math.abs(miner.x - 0.14) <= Math.abs(miner.x - 0.84) ? 0.14 : 0.84;
      if (nearRock(shaft) && !nearRock(shaft === 0.14 ? 0.84 : 0.14)) shaft = shaft === 0.14 ? 0.84 : 0.14;
      ambient.nextClimbAt = clock + 9000 + rngOf()() * 8000;   // صعود مجدول كل 9–17 ثانية على الأقل
      return { x: shaft, y: miner.y, climb: true, climbTo: mineWorld.floor === 'upper' ? 'lower' : 'upper' };
    }
    const upper = mineWorld && mineWorld.floor === 'upper';
    const laneMin = upper ? band.y0 : 0.56, laneMax = upper ? 0.56 - 1e-4 : band.y1;
    let x = band.x0 + 0.06 + rngOf()() * Math.max(0.01, band.x1 - band.x0 - 0.12);
    let y = laneMin + 0.03 + rngOf()() * Math.max(0.01, laneMax - laneMin - 0.06);
    if (rock && Math.hypot(x - rock.x, (y - rock.y) / Math.max(0.2, aspect)) < R.sep + 0.06)
      x = clamp(x + (x < rock.x ? -0.16 : 0.16), band.x0 + 0.04, band.x1 - 0.04);
    if (upper) x = clamp(x, band.x0 + 0.08, band.x1 - 0.16);   // بعيداً عن فمي النفق العلوي كي لا يخرج المعدّن في رحلة
    return { x, y };
  }

  // توجيه الطيّار الآلي: يمشي نحو الهدف، وعند الوصول ينتظر قليلاً ثم يختار هدفاً جديداً
  function ambientSteer() {
    if (ambient.target) {
      const t = ambient.target;
      let arrived;
      if (t.climb) {
        if (Math.abs(miner.x - t.x) < 0.035) t.y = t.climbTo === 'upper' ? 0.5 : 0.62;
        arrived = mineWorld.floor === t.climbTo && Math.abs(miner.y - t.y) < 0.04;
      } else {
        arrived = Math.abs(miner.x - t.x) < 0.03 && Math.abs(miner.y - t.y) < 0.03;
      }
      if (arrived || clock > ambient.deadline) {
        ambient.target = null;
        ambient.dwellUntil = clock + 1200 + rngOf()() * 1600;   // وقفة قصيرة قبل الهدف التالي
      }
    }
    if (!ambient.target) {
      if (clock < ambient.dwellUntil) return { x: 0, y: 0 };
      ambient.target = pickAmbientTarget();
      ambient.deadline = clock + 7000;
    }
    return dirTo(miner, ambient.target, aspect);
  }

  function tick(dt) {
    const rk = rock;
    const rockOnFloor = !!rk && (!mineWorld || mineWorld.mode !== 'mine' || (rk.y < 0.56) === (mineWorld.floor === 'upper'));
    const stunned = !!cave && cave.stun > 0;
    let ix = clamp(stick.x + (keys.r ? 1 : 0) - (keys.l ? 1 : 0), -1, 1);
    let iy = clamp(stick.y + (keys.d ? 1 : 0) - (keys.u ? 1 : 0), -1, 1);
    if (stunned) { ix = 0; iy = 0; }                       // بعد الإصابة لا يتحرك المعدّن حتى ينتهي الذهول
    const manual = Math.hypot(ix, iy) > 0.05;
    const dig = wantsDig() && !stunned;
    if (manual || dig || climbHold || clock < approachUntil) playerDriven = true;
    // «مشغول» = اللاعب يتحكم الآن (أو المشهد يعالج ضربة/اقتراباً/احتفالاً): الطيّار الآلي يتنحّى فوراً
    sceneBusy = manual || dig || climbHold || clock < approachUntil || swing.phase !== 'idle' || pendingShow > 0 || clock < cheerUntil || stunned;
    if (sceneBusy) { ambientIdleSince = clock; ambient.target = null; }
    let steer = { x: ix, y: iy };
    // الحارس الحي على طابق الاستخراج: زر الحفر يقود المعدّن إليه أولاً (هو من يحرس الطابق)
    const guard = cave && CaveAdventure && mineWorld && mineWorld.mode === 'mine' && mineWorld.floor === 'lower' && CaveAdventure.guardianAlive(cave) && miner.y >= 0.56 ? cave.guardian : null;
    const guardReach = !!guard && CaveAdventure.guardianInReach(cave, caveCtx(false));
    let calm = false;
    // اقتراب تلقائي: زر الحفر مضغوط (أو لُمست الصخرة من بعيد) والعصا في المنتصف
    if (guard && !manual && !climbHold && (dig || clock < approachUntil)) {
      if (!guardReach) steer = dirTo(miner, guard, aspect);
    } else if ((!mineWorld || mineWorld.mode !== 'overland') && !manual && rk && (!rockOnFloor || !inReach(miner, rk, aspect, R.reach)) && (dig || climbHold || clock < approachUntil)) {
      let target = rk;
      if (mineWorld && mineWorld.mode === 'mine' && (rk.y < 0.56) !== (mineWorld.floor === 'upper')) {
        const shafts = [0.14, 0.84];
        const shaft = shafts.reduce((best, x) => Math.abs(x - miner.x) < Math.abs(best - miner.x) ? x : best, shafts[0]);
        target = Math.abs(miner.x - shaft) > 0.035
          ? { x: shaft, y: miner.y }
          : { x: shaft, y: mineWorld.floor === 'upper' ? 0.6 : 0.52 };
      }
      steer = dirTo(miner, target, aspect);
    }
    // الطيّار الآلي: بعد مهلة خمول، المعدّن يتجوّل ويصعد/ينزل بنفسه (نفس مسار MineWorld.step المعتمد)
    if (!sceneBusy && liveFrame && hubScene && !reduced && mineWorld && mineWorld.mode === 'mine' && clock - ambientIdleSince > AMBIENT_IDLE_MS) {
      steer = ambientSteer();
      calm = true;
      playerDriven = false;   // الطيّار الآلي يتسلّم المشهد: لا صندوق يُفتح حتى يعود اللاعب
    }

    let moved = 0, transitioned = false;
    if (swing.phase === 'idle') {
      const ox = miner.x, oy = miner.y;
      const traversal = mineWorld && MineWorld
        ? stepCave(steer, dt)
        : (stepMiner(miner, steer, dt, aspect, band), { moved: Math.hypot(miner.x - ox, (miner.y - oy) / aspect), transition: null, climbing: false });
      if (mineWorld && traversal.floor && traversal.floor !== lastLiftFloor) updateMineScene();
      // طبقة العالم تعرف أي بئر يشغله المعدّن الآن (سلم/مصعد) — دفع عند التغيّر فقط، بلا حلقة رسم
      const climbKey = traversal.climbing ? (traversal.ladder ? 'ladder' : 'lift') : '';
      if (climbKey !== lastHubClimb) { lastHubClimb = climbKey; hubClimb(climbKey); }
      if (rockOnFloor && !traversal.transition && !traversal.overland) {
        separate(miner, rk, aspect, R.sep);
        if (mineWorld && mineWorld.mode === 'mine') {
          const laneMin = mineWorld.floor === 'upper' ? band.y0 : 0.56;
          const laneMax = mineWorld.floor === 'upper' ? 0.56 - 1e-4 : band.y1;
          miner.y = clamp(miner.y, laneMin, laneMax);
        }
      }
      if (traversal.transition) {
        // Leaving/arriving is a change of continuous terrain, not a timed travel overlay.
        transitioned = true;
        halt();
        if (traversal.transition === 'arrive') {
          rock = createRock(oreSite(mineWorld.index));
          last.stage = -1; last.hp = -1; paintRock();
          if (fx) fx.cue('milestone');
          haptic('success');
        }
        updateMineScene(); saveMineRoute();
      }
      if (els && els.miner && els.miner.dataset) els.miner.dataset.climbing = traversal.climbing ? 'true' : 'false';
      // احسب الحركة بعد فصل التصادم؛ MineWorld.step يحسب الإزاحة قبل أن يمنع
      // الصخرة المعدّن من التقدم، وإلا تظهر دورة مشي وهو عالق مكانه.
      // حدّ تبديل تضاريس الكهف والطريق ليس مسافة حركة إضافية في دورة اللعب.
      moved = traversal.transition ? 0 : Math.hypot(miner.x - ox, (miner.y - oy) / Math.max(0.2, aspect));
      if (Math.abs(miner.x - ox) > 1e-5) miner.face = miner.x > ox ? 1 : -1;
    }
    miner.moving = moved > 1e-5;
    miner.step += moved / CFG.STEP_LEN;
    positionFieldUnits(dt);

    const reach = (!mineWorld || mineWorld.mode !== 'overland') && rockOnFloor && inReach(miner, rk, aspect, R.reach);
    if (!reach && clock >= approachUntil) pendingShow = 0;          // لمسة قديمة لا تُنتج ضربة استعراضية متأخرة
    const toward = manual && rockOnFloor && alignment({ x: ix, y: iy }, miner, rk, aspect) > CFG.TOWARD;
    const econ = !transitioned && reach && !guardReach && (dig || toward) && clock >= dryUntil;
    if (swing.phase === 'idle') {
      if (guardReach && (dig || toward)) { miner.face = guard.x >= miner.x ? 1 : -1; swingMode = 'guard'; pendingShow = 0; swing.start(); }
      else if (econ) { miner.face = rk.x >= miner.x ? 1 : -1; swingMode = 'econ'; pendingShow = 0; swing.start(); }
      else if (reach && pendingShow > 0) { miner.face = rk.x >= miner.x ? 1 : -1; swingMode = 'show'; pendingShow = 0; swing.start(); }
    }
    for (const e of swing.update(dt)) {
      if (e === 'hit' && swingMode === 'econ') economicHit();
      if (e === 'hit' && swingMode === 'guard') guardHit();
      if (e === 'done') swingMode = 'none';
    }

    // مغامرة الكهف: الصناديق تُفتح باقتراب اللاعب، ثم الحارس والانهيارات يتحركان بزمن الإطار
    if (cave && CaveAdventure) {
      if (!stunned && playerDriven) {
        const spot = CaveAdventure.chestInReach(cave, caveCtx(false));
        if (spot) emitCave(CaveAdventure.openChest(cave, spot));
      }
      emitCave(CaveAdventure.tick(cave, caveCtx(calm), dt));
    }

    const pose = poseFor({ cheer: clock < cheerUntil, phase: swing.phase, moving: miner.moving, step: miner.step });
    render(pose);
  }

  const fieldUnitsNeedFrame = () => {
    if (!measured) return false;
    const targets = fieldTargets();
    return Math.hypot(targets.rig.x - fieldRig.x, targets.rig.y - fieldRig.y) > 0.006 ||
      Math.hypot(targets.worker.x - fieldWorker.x, targets.worker.y - fieldWorker.y) > 0.006;
  };
  // الطيّار الآلي يُبقي الحلقة حيّة ما دام المشهد خالياً (فيتقدم clock بلا مؤقّت خارجي)، ويتوقف مع أي تدخل
  const ambientActive = () => liveFrame && !!hubScene && !reduced && !sceneBusy;
  // مغامرة الكهف: الحارس الحي والانهيار الجاري والذهول/المناعة يُبقون الحلقة مستيقظة
  const caveAwake = () => !!cave && !!CaveAdventure && (cave.stun > 0 || cave.invuln > 0 || cave.hazard.phase !== 'idle' || CaveAdventure.guardianAlive(cave));
  const needsFrame = () => api.active && !paused() && (stickMag() > 0.05 || wantsDig() || clock < approachUntil || swing.phase !== 'idle' || pendingShow > 0 || clock < cheerUntil || miner.moving || fieldUnitsNeedFrame() || ambientActive() || caveAwake());

  function frame(ts) {
    raf = 0;
    if (paused()) { halt(); lastTs = 0; return; }
    liveFrame = true;   // مسار الحلقة الحقيقية فقط: debug.step في الاختبارات لا يمرّ هنا
    const real = lastTs ? ts - lastTs : 0;
    lastTs = ts;
    clock += real;
    tick(clamp(real / 1000, 0, MAX_DT));
    // wake() قد يكون جدول إطاراً أثناء tick (كسر صخرة، فتح صندوق): لا نُجدول إطاراً ثانياً
    if (raf) return;
    if (needsFrame()) raf = root.requestAnimationFrame(onFrame); else lastTs = 0;
  }

  function wake() {
    if (raf || !api.active || typeof root.requestAnimationFrame !== 'function') return;
    if (paused()) return;
    raf = root.requestAnimationFrame(onFrame);
  }

  // ---------- المدخلات ----------
  // كل واجهة ومعالج حدث محصّن: تعطل هذا الملف لا يجوز أن يوقف التعدين أو يمنع الحفظ
  const safe = (fn) => (...args) => {
    try { return fn(...args); } catch (e) { try { root.console.error('DigSite:', e && e.message); } catch (_) { /* لا شيء */ } }
  };
  const onFrame = safe((ts) => frame(ts));
  const hPadMove = safe((e) => onPadMove(e)), hPadUp = safe((e) => onPadUp(e)), hDigUp = safe((e) => onDigUp(e));

  function padCenter() {
    const r = els.pad.getBoundingClientRect();
    return { cx: num(r.left) + num(r.width) / 2, cy: num(r.top) + num(r.height) / 2, radius: (num(r.width) / 2) * 0.62 };
  }
  function moveStick(e) {
    const { cx, cy, radius } = padCenter();
    stick = stickVector(num(e.clientX) - cx, num(e.clientY) - cy, radius);
    setVar(els.stick, '--sx', `${(stick.x * radius).toFixed(1)}px`);
    setVar(els.stick, '--sy', `${(stick.y * radius).toFixed(1)}px`);
  }
  function touched() { if (fx && fx.touched) fx.touched(); }

  function onPadDown(e) {
    if (!e || padPointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    padPointer = e.pointerId == null ? 0 : e.pointerId;
    try { if (els.pad.setPointerCapture && e.pointerId != null) els.pad.setPointerCapture(e.pointerId); } catch (err) { /* اختياري */ }
    if (els.pad.classList) els.pad.classList.add('is-on');
    moveStick(e);
    touched();
    root.addEventListener('pointermove', hPadMove);
    root.addEventListener('pointerup', hPadUp);
    root.addEventListener('pointercancel', hPadUp);
    if (e.preventDefault) e.preventDefault();
    wake();
  }
  function onPadMove(e) { if (e && padPointer !== null && (e.pointerId == null ? 0 : e.pointerId) === padPointer) { moveStick(e); wake(); } }
  function onPadUp(e) {
    if (!e || padPointer === null || (e.pointerId == null ? 0 : e.pointerId) !== padPointer) return;
    padPointer = null;
    stick = { x: 0, y: 0, mag: 0 };
    setVar(els.stick, '--sx', '0px'); setVar(els.stick, '--sy', '0px');
    if (els.pad.classList) els.pad.classList.remove('is-on');
    root.removeEventListener('pointermove', hPadMove);
    root.removeEventListener('pointerup', hPadUp);
    root.removeEventListener('pointercancel', hPadUp);
  }

  function onDigDown(e) {
    if ((mineWorld && mineWorld.mode === 'overland') || !e || digPointer !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    digPointer = e.pointerId == null ? 0 : e.pointerId;
    try { if (els.dig.setPointerCapture && e.pointerId != null) els.dig.setPointerCapture(e.pointerId); } catch (err) { /* اختياري */ }
    digHeld = true;
    if (els.dig.classList) els.dig.classList.add('is-down');
    touched();
    root.addEventListener('pointerup', hDigUp);
    root.addEventListener('pointercancel', hDigUp);
    if (e.preventDefault) e.preventDefault();
    wake();
  }
  function onDigUp(e) {
    if (!e || digPointer === null || (e.pointerId == null ? 0 : e.pointerId) !== digPointer) return;
    digPointer = null;
    digHeld = false;
    if (els.dig.classList) els.dig.classList.remove('is-down');
    root.removeEventListener('pointerup', hDigUp);
    root.removeEventListener('pointercancel', hDigUp);
  }
  // ضغطة لوحة مفاتيح على الزر (Enter/Space) = ضربة واحدة: يقترب المعدّن إن كان بعيداً
  function onDigClick(e) {
    if (mineWorld && mineWorld.mode === 'overland') return;
    if (e && e.detail !== 0) return;       // النقرات بالمؤشر تعالجها pointerdown
    touched();
    if (rock && inReach(miner, rock, aspect, R.reach)) pendingShow = 0;
    approachUntil = clock + CFG.APPROACH_MS;
    digKey = true;
    setTimeout(() => { digKey = false; }, 260);
    wake();
  }

  const KEYMAP = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd' };
  const interactive = (t) => !!(t && t.tagName && /^(BUTTON|A|INPUT|TEXTAREA|SELECT|SUMMARY)$/.test(t.tagName));
  function onKey(e, down) {
    if (e && !down) {
      const released = KEYMAP[e.code];
      if (released) keys[released] = false;
      if (e.code === 'KeyE' || e.code === 'Space') digKey = false;
    }
    if (!e || e.ctrlKey || e.metaKey || e.altKey || paused() || (down && (interactive(e.target) || (e.target && e.target.isContentEditable)))) return;
    const k = KEYMAP[e.code];
    if (k) {
      if (down && !keys[k]) touched();
      keys[k] = down;
      if (e.preventDefault) e.preventDefault();
      if (down) wake();
      return;
    }
    if (e.code === 'KeyE' || (e.code === 'Space' && !interactive(e.target))) {
      digKey = down;
      if (e.preventDefault && e.code === 'Space') e.preventDefault();
      if (down) { touched(); wake(); }
    }
  }

  // نقرة مقبولة على الصخرة نفسها (handleMine أضاف الذهب): تُصيب الصخرة ويتجه إليها المعدّن ويلوّح بالمعول إن وصل
  function onTap(info) {
    if (!api.active || !rock || (mineWorld && mineWorld.mode === 'overland')) return;
    stats.taps++;
    approachUntil = clock + CFG.APPROACH_MS;
    if (!wantsDig()) pendingShow = 1;
    damageRock(1);
    wake();
  }

  function onTab(tabId) {
    if (!api.active) return;
    halt();
    if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf);
    raf = 0; lastTs = 0;
    try { if (els.world.querySelectorAll) els.world.querySelectorAll('.ck-ghost').forEach((g) => g.remove()); } catch (e) { /* زينة */ }
    if (tabId === 'mining') { measure(); render('idle'); hubLive(!(root.document && root.document.hidden)); wake(); }
    else hubLive(false);
  }

  let machineryClient = null;
  let machineStateSynced = false;
  const machineLabels = { drill: ['تشغيل الحفّار', 'إيقاف الحفّار'], conveyor: ['تشغيل سير الخام', 'إيقاف سير الخام'], worker: ['تعيين عامل النقل', 'إرجاع العامل'] };
  function renderMachineryControls(set, consoleEl, message) {
    if (!set || !consoleEl) return;
    set.dataset.drill = machinery.drill ? 'on' : 'off';
    set.dataset.conveyor = machinery.conveyor ? 'on' : 'off';
    set.dataset.worker = machinery.worker ? 'assigned' : 'idle';
    Object.keys(machineLabels).forEach((key) => {
      const button = consoleEl.querySelector('[data-machine-action="' + key + '"]');
      if (!button) return;
      button.setAttribute('aria-pressed', machinery[key] ? 'true' : 'false');
      button.textContent = machineLabels[key][machinery[key] ? 1 : 0];
    });
    const status = consoleEl.querySelector('.ck-machine-status');
    if (status && message) status.textContent = message;
    else if (status) status.textContent = [
      machinery.drill ? 'الحفّار يعمل' : 'الحفّار متوقف',
      machinery.conveyor ? 'السير يعمل' : 'السير متوقف',
      machinery.worker ? 'العامل مكلّف بالنقل' : 'العامل غير مكلّف',
    ].join(' · ');
    noteShift();
    pushHub();
  }
  // الوردية الكاملة (حفّار + سير + عامل نقل) تُحتسب لمهمة «وردية كاملة» ولأثرها في المغامرة
  function noteShift() {
    if (cave && CaveAdventure) emitCave(CaveAdventure.recordShift(cave, machinery.drill && machinery.conveyor && machinery.worker));
  }
  function getMachineryClient(set, consoleEl) {
    if (machineryClient || !root.MineMachineryClient || typeof root.MineMachineryClient.create !== 'function') return machineryClient;
    machineryClient = root.MineMachineryClient.create({
      getZone: () => mineWorld ? mineWorld.index : 0,
      onStatus: (message) => { const status = consoleEl && consoleEl.querySelector('.ck-machine-status'); if (status) status.textContent = message; },
      onState: (active) => {
        machinery.drill = active; machinery.conveyor = active; machinery.worker = active;
        renderMachineryControls(set, consoleEl);
      },
      onProduction: async () => { if (opts && typeof opts.refresh === 'function') await opts.refresh(); },
    });
    return machineryClient;
  }
  function syncMachinery() {
    const set = els && els.world && els.world.querySelector ? els.world.querySelector('.ck-mine-set') : null;
    const consoleEl = els && els.world && els.world.querySelector ? els.world.querySelector('.ck-machine-console') : null;
    const client = getMachineryClient(set, consoleEl);
    if (!client) return Promise.resolve(null);
    machineStateSynced = true;
    return client.sync();
  }

  // ---------- عالم المنجم الحي (طبقة العرض الخلفية) ----------
  function buildHubScene() {
    if (!root.MineHubScene || typeof root.MineHubScene.create !== 'function') return null;
    if (!els || !els.world || typeof els.world.insertBefore !== 'function') return null;
    try { if (els.world.querySelector && els.world.querySelector('.mhw-scene')) return null; } catch (e) { /* تابع للمحاولة */ }
    try {
      const scene = root.MineHubScene.create({});
      if (!scene || typeof scene.mount !== 'function' || !scene.mount(els.world)) return null;
      return scene;
    } catch (e) { return null; }
  }
  function hubPlan() {
    if (!root.MineHubWorld || typeof root.MineHubWorld.deriveWorldState !== 'function') return null;
    const mw = mineWorld || { index: 0, floor: 'lower', mode: 'mine', breaks: 0 };
    try {
      return root.MineHubWorld.deriveWorldState({
        mineIndex: mw.index, floor: mw.floor, mode: mw.mode, breaks: mw.breaks,
        mines: root.MineWorld && root.MineWorld.MINES,
        machinery,
        crew: hubCrew,
        reducedMotion: reduced,
        quality: hubQuality,
      });
    } catch (e) { return null; }
  }
  function pushHub() {
    if (!hubScene || typeof hubScene.update !== 'function') return;
    const plan = hubPlan();
    if (!plan) return;
    try {
      hubScene.update(plan);
      if (mineWorld && mineWorld.index !== lastHubMine) {
        if (lastHubMine >= 0) hubPulse('arrival'); // وصول إلى كهف جديد: وميض مصباح المدخل
        lastHubMine = mineWorld.index;
      }
    } catch (e) { /* العرض لا يكسر اللعب */ }
  }
  function hubPulse(kind) {
    if (!hubScene || typeof hubScene.pulse !== 'function') return;
    try { hubScene.pulse(kind); } catch (e) { /* زينة */ }
  }
  function hubClimb(kind) {
    if (!hubScene || typeof hubScene.setClimb !== 'function') return;
    try { hubScene.setClimb(kind); } catch (e) { /* زينة */ }
  }
  function hubLive(live) {
    if (!hubScene || typeof hubScene.setLive !== 'function') return;
    try { hubScene.setLive(live); } catch (e) { /* زينة */ }
  }
  function setHubCrew(crew) {
    if (!crew || typeof crew !== 'object') return false;
    const bot = Math.max(0, Math.floor(num(crew.bot, 0)));
    const rig = Math.max(0, Math.floor(num(crew.rig, 0)));
    const robot = Math.max(0, Math.floor(num(crew.robot, 0))) > 0 ? 1 : 0;
    // null/undefined = لا طاقم حقيقي (يعود لعدّادات bot/rig) — لا Number(null)===0
    const workers = crew.workers !== null && crew.workers !== undefined && Number.isFinite(Number(crew.workers)) ? Math.max(0, Math.floor(Number(crew.workers))) : null;
    // ساحة الآلات (المرحلة 4): عدد الآلات العاملة — null = لا ساحة بعد (لا عدّاد قديم يعوّضها)
    const machines = crew.machines !== null && crew.machines !== undefined && Number.isFinite(Number(crew.machines)) ? Math.max(0, Math.floor(Number(crew.machines))) : null;
    // العالم الحي: هوية العمال (role/level/status) + حالة الساحة + مرحلة السلسلة — عرض فقط
    const roster = Array.isArray(crew.roster) ? crew.roster.slice(0, 8) : null;
    const fleetDetail = crew.fleetDetail && typeof crew.fleetDetail === 'object' ? { working: Math.max(0, Math.floor(num(crew.fleetDetail.working, 0))), broken: Math.max(0, Math.floor(num(crew.fleetDetail.broken, 0))) } : null;
    const chain = crew.chain && typeof crew.chain === 'object' ? { pit: Math.max(0, Math.floor(num(crew.chain.pit, 0))), staging: Math.max(0, Math.floor(num(crew.chain.staging, 0))), store: Math.max(0, Math.floor(num(crew.chain.store, 0))), ingots: Math.max(0, Math.floor(num(crew.chain.ingots, 0))) } : null;
    const rosterKey = roster ? JSON.stringify(roster) : '';
    const prevKey = hubCrew.roster ? JSON.stringify(hubCrew.roster) : '';
    if (bot === hubCrew.bot && rig === hubCrew.rig && robot === hubCrew.robot && workers === hubCrew.workers && machines === hubCrew.machines && rosterKey === prevKey && JSON.stringify(fleetDetail) === JSON.stringify(hubCrew.fleetDetail) && JSON.stringify(chain) === JSON.stringify(hubCrew.chain)) return false;
    hubCrew.bot = bot; hubCrew.rig = rig; hubCrew.robot = robot; hubCrew.workers = workers; hubCrew.machines = machines;
    hubCrew.roster = roster; hubCrew.fleetDetail = fleetDetail; hubCrew.chain = chain;
    pushHub();
    return true;
  }

  // المشهد الصناعي الحي: عناصر بيئية مستقلة عن اقتصاد النقر، لكنها تتحرك فعلياً داخل موقع التعدين.
  // تُبنى مرة واحدة داخل العالم حتى لا تتكرر عند إعادة تفعيل التبويب.
  function buildMineSet() {
    if (!els || typeof els.world.insertBefore !== 'function' || (els.world.querySelector && els.world.querySelector('.ck-mine-set'))) return;
    const set = root.document.createElement('div');
    set.className = 'ck-mine-set';
    set.setAttribute('data-drill', 'off'); set.setAttribute('data-conveyor', 'off'); set.setAttribute('data-worker', 'idle');
    set.dataset.drill = 'off'; set.dataset.conveyor = 'off'; set.dataset.worker = 'idle';
    set.setAttribute('aria-label', 'منشآت المنجم وأدوات التحكم بها');
    set.innerHTML = `
      <div class="ck-cave-layer ck-cave-far" aria-hidden="true"><i></i><b></b><span></span></div>
      <div class="ck-cave-layer ck-cave-near" aria-hidden="true"><i></i><b></b></div>
      <div class="ck-tunnel ck-tunnel-back"><i></i><b></b></div>
      <div class="ck-tunnel ck-tunnel-side"><i></i><b></b></div>
      <div class="ck-catwalk ck-catwalk-upper" aria-hidden="true"><i></i><i></i><i></i><b>منصة المراقب</b></div>
      <div class="ck-catwalk ck-catwalk-lower" aria-hidden="true"><i></i><i></i><i></i><b>خط الاستخراج</b></div>
      <div class="ck-ladder"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><span>ممر علوي</span></div>
      <div class="ck-rock-pillar ck-rock-pillar-a" aria-hidden="true"></div>
      <div class="ck-rock-pillar ck-rock-pillar-b" aria-hidden="true"></div>
      <div class="ck-supply-pipes" aria-hidden="true"><i></i><i></i><i></i><b></b></div>
      <div class="ck-rail"><i></i><i></i></div>
      <div class="ck-drill-cart"><span class="ck-cart-wheel"></span><span class="ck-cart-body"></span><span class="ck-cart-arm"></span><span class="ck-cart-bit"></span><b>حفّار ثابت</b></div>
      <div class="ck-mobile-rig" aria-hidden="true"><i class="ck-mobile-rig-art"></i><b></b></div>
      <div class="ck-mobile-hauler" aria-hidden="true"><i></i><b></b><span></span></div>
      <div class="ck-rockslide" data-cleared="false" data-end="false" aria-hidden="true"><i></i><i></i><i></i><b>انهيار صخري · 3 صخور متبقية</b></div>
      <div class="ck-ore-cart" aria-hidden="true"><span class="ck-ore-cart-ore"></span><span class="ck-ore-cart-body"></span><i></i><b>عربة الخام</b></div>
      <div class="ck-ore-chute" aria-hidden="true"><i></i><b></b></div>
      <div class="ck-lift-shaft"><i class="ck-lift-cable"></i><span class="ck-lift-cage"><i></i><i></i><b>مصعد</b></span></div>
      <div class="ck-rover"><i></i><b>روبوت نقل</b></div>
      <div class="ck-secret-alcove ck-secret-alcove-a" aria-hidden="true"><i></i><span>عدة قديمة</span></div>
      <div class="ck-secret-alcove ck-secret-alcove-b" aria-hidden="true"><i></i><span>ممر سري</span></div>
      <div class="ck-treasure-vault" aria-hidden="true"><i></i><i></i><span>غرفة الكنز</span></div>
      <div class="ck-cave-atmosphere" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><b></b></div>
      <div class="ck-support-beam ck-support-beam-a" aria-hidden="true"></div>
      <div class="ck-support-beam ck-support-beam-b" aria-hidden="true"></div>
      <div class="ck-support-beam ck-support-beam-c" aria-hidden="true"></div>
      <div class="ck-steam-vent ck-steam-vent-a" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="ck-steam-vent ck-steam-vent-b" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="ck-steam-vent ck-steam-vent-c" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="ck-gallery ck-gallery-upper"><i></i><b></b><span>الممر العلوي</span></div>
      <div class="ck-gallery ck-gallery-lower"><i></i><b></b><span>منطقة الاستخراج</span></div>
      <div class="ck-crystal-seam ck-crystal-seam-a"><i></i><i></i><i></i></div>
      <div class="ck-crystal-seam ck-crystal-seam-b"><i></i><i></i></div>
      <div class="ck-crystal-seam ck-crystal-seam-c"><i></i><i></i><i></i><i></i></div>
      <div class="ck-conveyor"><i class="ck-belt"></i><span></span><span></span><span></span><b>نقل الخام</b></div>
      <div class="ck-ore-loader"><i></i><b></b><span></span></div>
      <div class="ck-crew-worker ck-crew-hauler"><i class="ck-worker-pack"></i><b></b><span>عامل نقل</span></div>
      <div class="ck-crew-worker ck-crew-technician"><i class="ck-worker-pack"></i><b></b><span>فني صيانة</span></div>
      <div class="ck-work-lamp"></div>
      <div class="ck-work-lamp ck-work-lamp-b"></div>
      <div class="ck-work-lamp ck-work-lamp-c"></div>
      <div class="ck-floor-beacon ck-floor-beacon-upper" aria-hidden="true"><span>علوي</span></div>
      <div class="ck-floor-beacon ck-floor-beacon-lower" aria-hidden="true"><span>سفلي</span></div>
      <div class="ck-depth-sign"><b>المنجم الحجري</b><small>120 م · حجر ونحاس · 0/3</small></div>
      <div class="ck-exit-gate" data-open="false">اكسر 3 صخور لفتح الممر</div>
      <details class="ck-machine-console" aria-label="لوحة تشغيل المنشآت">
        <summary class="ck-machine-console-title">تحكم المنشآت</summary>
        <div class="ck-machine-console-body">
          <button type="button" data-machine-action="drill" aria-pressed="false">تشغيل الحفّار</button>
          <button type="button" data-machine-action="conveyor" aria-pressed="false">تشغيل سير الخام</button>
          <button type="button" data-machine-action="worker" aria-pressed="false">تعيين عامل النقل</button>
          <small class="ck-machine-status" aria-live="polite">المنشآت متوقفة</small>
        </div>
      </details>
    `;
    els.world.insertBefore(set, els.world.firstChild);
    const consoleEl = set.querySelector && set.querySelector('.ck-machine-console');
    if (consoleEl && typeof els.world.appendChild === 'function') els.world.appendChild(consoleEl);
    if (consoleEl) consoleEl.addEventListener('click', safe(async (event) => {
      const button = event.target && event.target.closest ? event.target.closest('[data-machine-action]') : null;
      if (!button || !consoleEl.contains(button)) return;
      const action = button.dataset.machineAction;
      if (!Object.prototype.hasOwnProperty.call(machinery, action)) return;
      const client = getMachineryClient(set, consoleEl);
      if (client && !machineStateSynced) {
        machineStateSynced = true;
        await client.sync();
      }
      if (action === 'worker' && !machinery.conveyor) {
        const status = consoleEl.querySelector('.ck-machine-status');
        if (status) status.textContent = 'شغّل سير الخام أولاً لتعيين عامل النقل';
        return;
      }
      const before = { ...machinery };
      const wasRunning = machinery.drill && machinery.conveyor && machinery.worker;
      machinery[action] = !machinery[action];
      if (action === 'conveyor' && !machinery.conveyor) machinery.worker = false;
      renderMachineryControls(set, consoleEl);
      const shouldRun = machinery.drill && machinery.conveyor && machinery.worker;
      if (client && shouldRun && !wasRunning) {
        const result = await client.start(mineWorld ? mineWorld.index : 0);
        if (!result.ok) { Object.assign(machinery, before); renderMachineryControls(set, consoleEl); }
      } else if (client && wasRunning && !shouldRun) {
        const result = await client.stop();
        if (!result.ok) { Object.assign(machinery, before); renderMachineryControls(set, consoleEl); }
      } else if (!shouldRun) {
        const status = consoleEl.querySelector('.ck-machine-status');
        if (status) status.textContent = 'شغّل الحفّار والسير وعيّن العامل لبدء وردية الإنتاج';
      }
      haptic('light');
      wake();
    }));
  }

  function init(options) {
    if (api.active) return true;
    const doc = root.document;
    if (!doc || !doc.getElementById) return false;
    opts = Object.assign({ swing() { return false; }, haptic() {}, rng: Math.random }, options || {});
    const $ = (id) => doc.getElementById(id);
    els = {
      tab: $('tab-mining'), root: $('ck-stage'), world: $('ck-world'), miner: $('ck-miner'), rockBtn: $('mine-btn'), ore: $('ck-ore'),
      bob: doc.querySelector ? doc.querySelector('#mine-btn .ck-bob') : null, hp: $('ck-rockhp'), hpFill: doc.querySelector ? doc.querySelector('#ck-rockhp i') : null,
      pad: $('ck-pad'), stick: $('ck-stick'), dig: $('ck-dig'), climb: $('ck-climb'), sheet: $('ck-sheet'),
    };
    if (!els.tab || !els.root || !els.world || !els.miner || !els.rockBtn || !els.ore || !els.pad || !els.dig) { els = null; return false; }
    buildMineSet();
    hubScene = buildHubScene();          // طبقة عالم المنجم الحي خلف ديكور الموقع (عرض فقط)
    pushHub();
    routeStore = MineRouteStore ? MineRouteStore.create() : null;
    mineWorld = loadMineRoute();
    updateMineScene();
    try { const mq = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)'); reduced = !!(mq && mq.matches); if (mq && mq.addEventListener) mq.addEventListener('change', (e) => { reduced = !!e.matches; }); } catch (e) { reduced = false; }
    fx = root.ClickerFX && root.ClickerFX.active ? root.ClickerFX : null;
    rock = createRock(oreSite(mineWorld ? mineWorld.index : 0));
    const relayout = safe(() => { measure(); placeInitialMinerForPhone(); restoreMinePosition(); render(last.pose || 'idle'); });
    els.pad.addEventListener('pointerdown', safe(onPadDown));
    els.dig.addEventListener('pointerdown', safe(onDigDown));
    els.dig.addEventListener('click', safe(onDigClick));
    const noMenu = (e) => { if (e && e.preventDefault) e.preventDefault(); };      // الضغط المطوّل على اللمس لا يفتح قائمة السياق فوق التحكم
    if (els.climb && els.climb.addEventListener) {
      els.climb.addEventListener('pointerdown', safe((e) => {
        if (e && e.preventDefault) e.preventDefault();
        climbHold = true;
        if (els.climb && els.climb.classList) els.climb.classList.add('is-down');
        touched(); wake();
      }));
      const climbRelease = safe(() => {
        climbHold = false;
        if (els.climb && els.climb.classList) els.climb.classList.remove('is-down');
      });
      els.climb.addEventListener('pointerup', climbRelease);
      els.climb.addEventListener('pointercancel', climbRelease);
      els.climb.addEventListener('pointerleave', climbRelease);
      els.climb.addEventListener('contextmenu', noMenu);
      // بلوحة المفاتيح/القارئ: نقرة واحدة تمنح دفعة اقتراب قصيرة نحو السلم/المصعد (نفس مسار اللعب القائم)
      els.climb.addEventListener('click', safe(() => { approachUntil = clock + CFG.APPROACH_MS * 3; touched(); wake(); }));
    }
    els.dig.addEventListener('contextmenu', noMenu);
    els.pad.addEventListener('contextmenu', noMenu);
    if (doc.addEventListener) {
      doc.addEventListener('keydown', safe((e) => onKey(e, true)));
      doc.addEventListener('keyup', safe((e) => onKey(e, false)));
      doc.addEventListener('visibilitychange', safe(() => { if (doc.hidden) { halt(); hubLive(false); } else if (tabVisible()) hubLive(true); }));
    }
    if (root.addEventListener) root.addEventListener('blur', safe(halt));
    try { if (typeof root.ResizeObserver === 'function') new root.ResizeObserver(relayout).observe(els.world); } catch (e) { /* احتياط: resize */ }
    if (root.addEventListener) root.addEventListener('resize', relayout);
    els.root.dataset.dig = '1';           // يُظهر العصا وزر الحفر (clicker.css) ويُسكت وثبة المعدّن القديمة في ClickerFX
    hubLive(tabVisible() && !(root.document && root.document.hidden));
    paintRock();
    measure();
    placeInitialMinerForPhone();
    restoreMinePosition();
    positionFieldUnits(0);
    render('idle');
    api.active = true;
    return true;
  }

  function inspect() {
    return {
      active: api.active, paused: api.active ? paused() : true, layoutReady: measured && (W > 390 || initialMinerPlaced || routePositionRestored), clock,
      mine: mineWorld && MineWorld ? { ...mineWorld, definition: MineWorld.MINES[mineWorld.index] } : null,
      machinery: { ...machinery },
      fieldUnits: { rig: { x: +fieldRig.x.toFixed(4), y: +fieldRig.y.toFixed(4) }, worker: { x: +fieldWorker.x.toFixed(4), y: +fieldWorker.y.toFixed(4) } },
      miner: { x: +miner.x.toFixed(4), y: +miner.y.toFixed(4), face: miner.face, moving: miner.moving, pose: last.pose || 'idle' },
      rock: rock ? { x: +rock.x.toFixed(4), y: +rock.y.toFixed(4), hp: rock.hp, max: rock.max, stage: rockStage(rock.hp, rock.max) } : null,
      swing: swing.phase, mode: swingMode, digHeld: wantsDig(), climbHold, stick: { x: +stick.x.toFixed(3), y: +stick.y.toFixed(3) }, keys: { ...keys }, approaching: clock < approachUntil, cheering: clock < cheerUntil,
      inReach: !!rock && inReach(miner, rock, aspect, R.reach), stats: { ...stats }, size: { W, H }, reach: +R.reach.toFixed(4), band: { x0: +band.x0.toFixed(3), x1: +band.x1.toFixed(3) },
      hub: hubScene && typeof hubScene.snapshot === 'function' ? hubScene.snapshot() : null, hubCrew: { ...hubCrew },
      cave: cave && CaveAdventure ? { ...CaveAdventure.snapshot(cave), saved: CaveAdventure.serialize(cave), map: caveMap() } : null,
    };
  }

  // خطافات للاختبار: خطوة زمنية حتمية بلا requestAnimationFrame، ومدخلات مباشرة، ووضع المعدّن والصخرة
  const debug = {
    step(dt, n = 1) { for (let i = 0; i < n; i++) { clock += dt * 1000; tick(clamp(dt, 0, MAX_DT)); } },
    setStick(x, y) { stick = { x: clamp(num(x), -1, 1), y: clamp(num(y), -1, 1), mag: Math.hypot(num(x), num(y)) }; },
    setDig(on) { digHeld = !!on; },
    setKey(k, on) { if (k in keys) keys[k] = !!on; },
    place(m, r) { if (m) { miner.x = m.x; miner.y = m.y; if (m.face) miner.face = m.face; } if (r && rock) { rock.x = r.x; rock.y = r.y; } render(last.pose || 'idle'); },
    setRock(spot, hp) { rock = createRock(spot, hp); last.stage = -1; last.hp = -1; paintRock(); render(last.pose || 'idle'); },
    setMachinery(flags) {
      if (!flags || typeof flags !== 'object') return;
      for (const key of Object.keys(machinery)) if (Object.prototype.hasOwnProperty.call(flags, key)) machinery[key] = !!flags[key];
      noteShift();
      pushHub(); // خطاف اختبار: حالة الآلات تُدفع إلى طبقة العالم كما تفعل لوحة التحكم
    },
    setMineProgress(index, breaks = 0, unlocked = index) {
      if (!mineWorld || !MineWorld) return;
      mineWorld.index = clamp(Math.floor(num(index)), 0, MineWorld.MINES.length - 1);
      mineWorld.unlocked = clamp(Math.floor(num(unlocked, mineWorld.index)), mineWorld.index, MineWorld.MINES.length - 1);
      mineWorld.breaks = clamp(Math.floor(num(breaks)), 0, 3);
      mineWorld.floor = 'lower'; mineWorld.climbing = false;
      rock = createRock(oreSite(mineWorld.index)); last.stage = -1; last.hp = -1; paintRock(); render(last.pose || 'idle');
      updateMineScene(); saveMineRoute();
      if (cave && CaveAdventure) emitCave(CaveAdventure.enterMine(cave, mineWorld.index));
    },
    size(w, h) { W = w; H = h; aspect = w / h; },
    enableCaveAdventure, adoptCaveClaims, travelMine, caveMap,
  };

  Object.assign(api, {
    VERSION: 6, CFG, ORE_SITES, oreSite, stickVector, MineWorld, CaveAdventure, dist, stepMiner, separate, inReach, dirTo, alignment, createSwing, rockStage, createRock, hitRock, pickRockSpot, depthScale, poseFor,
    init: safe(init), onTab: safe(onTab), onTap: safe(onTap), syncMachinery: safe(syncMachinery), setHubCrew: safe(setHubCrew), setRefresh(fn) { if (opts && typeof fn === 'function') opts.refresh = fn; }, inspect, debug,
    enableCaveAdventure: safe(enableCaveAdventure), adoptCaveClaims: safe(adoptCaveClaims), travelMine: safe(travelMine), caveMap: safe(caveMap),
  });
  return api;
});
