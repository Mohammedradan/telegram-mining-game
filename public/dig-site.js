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
    ROCK_HP: 12,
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
    worldState.mode = saved.mode;
    worldState.travelDirection = saved.travelDirection;
    worldState.routeProgress = saved.routeProgress;
    return worldState;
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
  function saveMineRoute() {
    return !!(routeStore && mineWorld && MineWorld && routeStore.save(mineWorld, MineWorld.MINES.length - 1));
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
  const stats = { swings: 0, taps: 0, breaks: 0, refused: 0 };
  let last = { miner: '', rock: '', pose: '', act: '', stage: -1, hp: -1 };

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
    const overland = mineWorld.mode === 'overland';
    const consoleEl = els.world.querySelector ? els.world.querySelector('.ck-machine-console') : null;
    if (consoleEl) consoleEl.hidden = overland;
    const overlandWorld = els.world.querySelector ? els.world.querySelector('.ck-overland-world') : null;
    if (overlandWorld) {
      overlandWorld.hidden = !overland;
      const origin = overlandWorld.querySelector('.ck-road-origin-name');
      const destination = overlandWorld.querySelector('.ck-road-destination-name');
      const direction = mineWorld.travelDirection < 0 ? -1 : 1;
      const destinationIndex = clamp(mineWorld.index + direction, 0, MineWorld.MINES.length - 1);
      if (origin) origin.textContent = mine.name;
      if (destination) destination.textContent = MineWorld.MINES[destinationIndex].name;
      overlandWorld.dataset.direction = direction < 0 ? 'forward' : 'back';
      overlandWorld.dataset.segment = String(MineWorld.routeSegment(mineWorld));
      overlandWorld.dataset.progress = String(mineWorld.routeProgress || 0);
      overlandWorld.dataset.obstacle = mineWorld.lastObstacle || '';
      for (const obstacle of MineWorld.routeObstacles(mineWorld)) {
        const element = overlandWorld.querySelector(`[data-obstacle="${obstacle.id}"]`);
        if (element && element.style) {
          element.style.left = `${(obstacle.x * 100).toFixed(2)}%`;
          element.style.bottom = `${((1 - obstacle.y) * 100).toFixed(2)}%`;
        }
      }
      const distance = overlandWorld.querySelector('.ck-outdoor-distance');
      if (distance) distance.textContent = `امشِ حتى المنجم التالي · ${Math.max(0, Math.round((1 - mineWorld.routeProgress) * 100))}% متبقٍ`;
    }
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
      gate.textContent = finalMine ? 'آخر منجم · العودة يساراً' : routeOpen ? (mineWorld.floor === 'upper' ? 'ادخل الممر التالي ←' : 'اصعد إلى الممر العلوي') : 'انهيار صخري · اكسر ' + (3 - mineWorld.breaks) + ' صخور';
    }
    const elevator = els.world.querySelector ? els.world.querySelector('.ck-lift-shaft') : null;
    if (elevator) elevator.dataset.floor = mineWorld.floor;
    const route = els.world.querySelector ? els.world.querySelector('.ck-expedition-route') : null;
    if (route) {
      route.dataset.current = String(mineWorld.index);
      route.dataset.floor = mineWorld.floor;
      route.dataset.progress = String(Math.min(3, mineWorld.breaks));
      route.querySelectorAll('[data-route-index]').forEach((node) => {
        const index = Number(node.getAttribute('data-route-index'));
        node.classList.toggle('is-current', index === mineWorld.index);
        node.classList.toggle('is-open', index < mineWorld.index || index <= mineWorld.unlocked);
        node.classList.toggle('is-locked', index > mineWorld.unlocked);
        node.setAttribute('aria-current', index === mineWorld.index ? 'location' : 'false');
      });
      const caption = route.querySelector('.ck-route-caption');
      if (caption) {
        caption.textContent = mineWorld.mode === 'overland'
          ? `رحلة متصلة ${mineWorld.travelDirection < 0 ? 'نحو' : 'للعودة إلى'} ${MineWorld.MINES[clamp(mineWorld.index + (mineWorld.travelDirection < 0 ? 1 : -1), 0, MineWorld.MINES.length - 1)].name} · تقدّم الطريق ${Math.round(mineWorld.routeProgress * 100)}%`
          : finalMine
          ? 'وصلت إلى آخر كهف · بوابة اليسار تعيدك للمناجم السابقة'
          : !routeOpen
            ? `تحدّي الانهيار: احفر ${3 - mineWorld.breaks} صخور لفتح الطريق`
            : mineWorld.floor === 'upper'
              ? 'الطريق مفتوح · امشِ يميناً نحو بوابة الكهف التالي'
              : 'الطريق مفتوح · اصعد بالسلم أو المصعد إلى الممر العلوي';
      }
      const points = [56, 151, 246, 341, 436, 541];
      const target = mineWorld.mode === 'overland'
        ? clamp(mineWorld.index + (mineWorld.travelDirection < 0 ? 1 : -1), 0, points.length - 1)
        : Math.min(points.length - 1, mineWorld.index + 1);
      const progress = mineWorld.mode === 'overland' ? mineWorld.routeProgress : Math.min(0.55, mineWorld.breaks / 3 * 0.55);
      const x = points[mineWorld.index] + (points[target] - points[mineWorld.index]) * progress;
      const traveler = route.querySelector('.ck-route-traveler');
      if (traveler) traveler.setAttribute('transform', `translate(${x} 38)`);
      const hazard = route.querySelector('.ck-route-hazard');
      if (hazard) {
        hazard.setAttribute('transform', `translate(${(points[mineWorld.index] + points[target]) / 2} 41)`);
        hazard.dataset.cleared = MineWorld.canAdvance(mineWorld) || mineWorld.index === MineWorld.MINES.length - 1 ? 'true' : 'false';
      }
    }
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
    if (mineWorld && MineWorld) { MineWorld.recordBreak(mineWorld); updateMineScene(); saveMineRoute(); }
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

  // قوة الضربة البصرية: قوة النقرة الحقيقية التي يمنحها الخادم (opts.power) — عرض فقط،
  // والصخرة تتفكك بنفس الإيقاع الذي يدفع به اللاعب الخام فعلاً. الافتراضي 1 حين لا يُمرَّر شيء.
  function miningPower(value) {
    let raw;
    if (value !== undefined) raw = Number(value);
    else { try { raw = Number(typeof opts.power === 'function' ? opts.power() : opts.power); } catch (e) { raw = NaN; } }
    return clamp(Math.floor(Number.isFinite(raw) ? raw : 1), 1, CFG.ROCK_HP);
  }

  // ضربة تعدّن فعلاً: handleMine الأصلي يحسم الطاقة والذهب؛ نصيب الصخرة فقط إن قُبلت
  function economicHit() {
    if (mineWorld && mineWorld.mode === 'overland') return;
    const pt = hitPoint();
    let ok;
    try { ok = !!opts.swing(pt.x, pt.y); } catch (e) { ok = false; }
    if (!ok) { dryUntil = clock + CFG.DRY_MS; stats.refused++; return; }
    stats.swings++;
    damageRock(miningPower());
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
    if (els) render('idle');
    hubLive(false);
  }

  function tick(dt) {
    const rk = rock;
    const rockOnFloor = !!rk && (!mineWorld || mineWorld.mode !== 'mine' || (rk.y < 0.56) === (mineWorld.floor === 'upper'));
    let ix = clamp(stick.x + (keys.r ? 1 : 0) - (keys.l ? 1 : 0), -1, 1);
    let iy = clamp(stick.y + (keys.d ? 1 : 0) - (keys.u ? 1 : 0), -1, 1);
    const manual = Math.hypot(ix, iy) > 0.05;
    const dig = wantsDig();
    let steer = { x: ix, y: iy };
    // اقتراب تلقائي: زر الحفر مضغوط (أو لُمست الصخرة من بعيد) والعصا في المنتصف
    if ((!mineWorld || mineWorld.mode !== 'overland') && !manual && rk && (!rockOnFloor || !inReach(miner, rk, aspect, R.reach)) && (dig || climbHold || clock < approachUntil)) {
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

    let moved = 0, transitioned = false;
    if (swing.phase === 'idle') {
      const ox = miner.x, oy = miner.y;
      const traversal = mineWorld && MineWorld
        ? MineWorld.step(mineWorld, miner, steer, dt, aspect, band, CFG.SPEED, CFG.DEPTH_SPEED)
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
      if (mineWorld && traversal.overland && Math.abs(mineWorld.routeProgress - lastRouteSavedProgress) >= 0.02) {
        lastRouteSavedProgress = mineWorld.routeProgress; saveMineRoute(); updateMineScene();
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
    const econ = !transitioned && reach && (dig || toward) && clock >= dryUntil;
    if (swing.phase === 'idle') {
      if (econ) { miner.face = rk.x >= miner.x ? 1 : -1; swingMode = 'econ'; pendingShow = 0; swing.start(); }
      else if (reach && pendingShow > 0) { miner.face = rk.x >= miner.x ? 1 : -1; swingMode = 'show'; pendingShow = 0; swing.start(); }
    }
    for (const e of swing.update(dt)) {
      if (e === 'hit' && swingMode === 'econ') economicHit();
      if (e === 'done') swingMode = 'none';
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
  const needsFrame = () => api.active && !paused() && (stickMag() > 0.05 || wantsDig() || clock < approachUntil || swing.phase !== 'idle' || pendingShow > 0 || clock < cheerUntil || miner.moving || fieldUnitsNeedFrame());

  function frame(ts) {
    raf = 0;
    if (paused()) { halt(); lastTs = 0; return; }
    const real = lastTs ? ts - lastTs : 0;
    lastTs = ts;
    clock += real;
    tick(clamp(real / 1000, 0, MAX_DT));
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
    damageRock(miningPower());
    wake();
  }

  function onTab(tabId) {
    if (!api.active) return;
    halt();
    if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf);
    raf = 0; lastTs = 0;
    try { if (els.world.querySelectorAll) els.world.querySelectorAll('.ck-ghost').forEach((g) => g.remove()); } catch (e) { /* زينة */ }
    if (tabId === 'mining') { measure(); render('idle'); hubLive(!(root.document && root.document.hidden)); }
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
    pushHub();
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
      <div class="ck-expedition-route" data-current="0" data-progress="0" aria-label="طريق الرحلة بين المناجم">
        <svg viewBox="0 0 600 82" role="img" aria-label="مسار جبلي يربط المناجم الستة">
          <path class="ck-route-mountain ck-route-mountain-back" d="M0 46 47 12 88 45 142 8 198 46 249 17 299 48 354 9 408 47 461 14 515 49 562 18 600 42v40H0Z"/>
          <path class="ck-route-mountain ck-route-mountain-front" d="M0 57 56 31 111 58 166 28 225 58 279 34 338 60 393 27 449 59 504 33 555 58 600 36v46H0Z"/>
          <path class="ck-route-road-shadow" d="M56 42 C98 34 112 56 151 46 S210 33 246 45 302 59 341 45 400 34 436 47 505 57 541 40"/>
          <path class="ck-route-road" d="M56 42 C98 34 112 56 151 46 S210 33 246 45 302 59 341 45 400 34 436 47 505 57 541 40"/>
          <g class="ck-route-node" data-route-index="0" transform="translate(56 40)"><circle class="ck-route-halo" r="13"/><path class="ck-route-cave" d="M-9 8V0a9 9 0 0 1 18 0v8Z"/><circle class="ck-route-light" cy="2" r="2"/><text y="25">الحجري</text></g>
          <g class="ck-route-node" data-route-index="1" transform="translate(151 44)"><circle class="ck-route-halo" r="13"/><path class="ck-route-cave" d="M-9 8V0a9 9 0 0 1 18 0v8Z"/><circle class="ck-route-light" cy="2" r="2"/><text y="25">الحديد</text></g>
          <g class="ck-route-node" data-route-index="2" transform="translate(246 43)"><circle class="ck-route-halo" r="13"/><path class="ck-route-cave" d="M-9 8V0a9 9 0 0 1 18 0v8Z"/><circle class="ck-route-light" cy="2" r="2"/><text y="25">الذهب</text></g>
          <g class="ck-route-node" data-route-index="3" transform="translate(341 43)"><circle class="ck-route-halo" r="13"/><path class="ck-route-cave" d="M-9 8V0a9 9 0 0 1 18 0v8Z"/><circle class="ck-route-light" cy="2" r="2"/><text y="25">البلور</text></g>
          <g class="ck-route-node" data-route-index="4" transform="translate(436 44)"><circle class="ck-route-halo" r="13"/><path class="ck-route-cave" d="M-9 8V0a9 9 0 0 1 18 0v8Z"/><circle class="ck-route-light" cy="2" r="2"/><text y="25">الحمم</text></g>
          <g class="ck-route-node" data-route-index="5" transform="translate(541 40)"><circle class="ck-route-halo" r="13"/><path class="ck-route-cave" d="M-9 8V0a9 9 0 0 1 18 0v8Z"/><circle class="ck-route-light" cy="2" r="2"/><text y="25">الأسطوري</text></g>
          <g class="ck-route-hazard" transform="translate(103 41)" aria-hidden="true"><path d="m-10 5 2-8 5-3 4 3 3-2 6 10Z"/><path d="m-3-3 3 3 3-4"/><text y="15">صخور تسد الطريق</text></g>
          <g class="ck-route-traveler" transform="translate(56 38)" aria-hidden="true"><path d="M-7 0h13l3 5h-19z"/><circle cx="-4" cy="6" r="2"/><circle cx="5" cy="6" r="2"/><path d="m-1-1 5-5 3 5"/></g>
        </svg>
        <span class="ck-route-caption">درب الجبال · اجتز الصخور لفتح الممر التالي</span>
      </div>
      <div class="ck-overland-world" hidden role="region" aria-label="مسار جبلي متصل بين المناجم، استخدم العصا لتجاوز العوائق والمشي إلى الكهف التالي">
        <div class="ck-overland-horizon"><i class="ck-outdoor-sun"></i><i class="ck-land-peak ck-land-peak-back"></i><i class="ck-land-peak ck-land-peak-mid"></i><i class="ck-land-peak ck-land-peak-front"></i></div>
        <div class="ck-land-ground" aria-hidden="true"><i></i><i></i><b></b><span></span></div>
        <svg class="ck-overland-road" viewBox="0 0 600 420" preserveAspectRatio="none" aria-hidden="true"><path class="ck-road-shadow" d="M-10 340 C100 290 125 365 225 325 S345 260 415 315 505 355 620 270"/><path class="ck-road-surface" d="M-10 340 C100 290 125 365 225 325 S345 260 415 315 505 355 620 270"/><path class="ck-road-ruts" d="M-10 340 C100 290 125 365 225 325 S345 260 415 315 505 355 620 270"/></svg>
        <div class="ck-road-entrance ck-road-origin"><i></i><b class="ck-road-origin-name">المنجم الحالي</b></div>
        <div class="ck-road-entrance ck-road-destination"><i></i><b class="ck-road-destination-name">المنجم التالي</b></div>
        <div class="ck-road-obstacle ck-road-boulder" data-obstacle="boulder"><i></i><b>صخور ضخمة · التفاف</b></div>
        <div class="ck-road-obstacle ck-road-steam" data-obstacle="steam"><i></i><b>نفّاثة بخار · التفاف</b></div>
        <div class="ck-outdoor-board"><b>درب الجبال</b><span class="ck-outdoor-distance">امشِ حتى مدخل الكهف التالي</span></div>
      </div>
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
    opts = Object.assign({ swing() { return false; }, haptic() {}, power: 1, rng: Math.random }, options || {});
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
    },
    size(w, h) { W = w; H = h; aspect = w / h; },
  };

  Object.assign(api, {
    VERSION: 5, CFG, ORE_SITES, oreSite, stickVector, MineWorld, dist, stepMiner, separate, inReach, dirTo, alignment, createSwing, rockStage, createRock, hitRock, miningPower, pickRockSpot, depthScale, poseFor,
    init: safe(init), onTab: safe(onTab), onTap: safe(onTap), syncMachinery: safe(syncMachinery), setHubCrew: safe(setHubCrew), setRefresh(fn) { if (opts && typeof fn === 'function') opts.refresh = fn; }, inspect, debug,
  });
  return api;
});
