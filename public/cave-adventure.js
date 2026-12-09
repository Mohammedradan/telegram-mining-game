/* مغامرة الكهف: قواعد صافية (بلا DOM وبلا تخزين وبلا شبكة) لطبقة المغامرة داخل موقع الحفر.
   - الأعماق: ستة مناجم متدرّجة (MineWorld.MINES) ينزل/يصعد بينها المعدّن بالمصعد.
   - صناديق كنوز (علوي + سفلي + صندوق مخفي يظهر بعد الكسر)، انهيارات صخرية، حرّاس، قلوب، ومهام بمكافآت.
   - REWARDS هو جدول المكافآت الوحيد الذي يقرأه الخادم والواجهة معاً: الخادم لا يقبل مبلغاً من العميل.
   كل دالة تأخذ الحالة وتُعدّلها وتُرجع قائمة أحداث؛ العشوائية تُمرَّر من المستدعي (rng) فتبقى الاختبارات حتمية. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.CaveAdventure = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  const MineWorld = root.MineWorld || (typeof require === 'function' ? require('./mine-world.js') : null);
  const MINES = MineWorld && MineWorld.MINES ? MineWorld.MINES : Object.freeze([
    Object.freeze({ id: 'stone', name: 'المنجم الحجري', ore: 'حجر ونحاس', depth: '120 م' }),
    Object.freeze({ id: 'iron', name: 'منجم الحديد', ore: 'حديد', depth: '260 م' }),
    Object.freeze({ id: 'gold', name: 'منجم الذهب', ore: 'ذهب', depth: '480 م' }),
    Object.freeze({ id: 'crystal', name: 'كهوف البلور', ore: 'بلورات', depth: '720 م' }),
    Object.freeze({ id: 'lava', name: 'منجم الحمم', ore: 'خام ناري', depth: '980 م' }),
    Object.freeze({ id: 'legendary', name: 'المنجم الأسطوري', ore: 'خام أسطوري', depth: '1500 م' }),
  ]);
  const LAST = MINES.length - 1;
  const FLOOR_SPLIT = 0.56;                       // يطابق MineWorld.FLOOR_SPLIT: الحدّ بين الممر العلوي وطابق الاستخراج
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const num = (n, d = 0) => { const v = Number(n); return Number.isFinite(v) ? v : d; };
  const int = (n, d = 0) => Math.floor(num(n, d));
  const dist = (a, b, aspect) => Math.hypot(a.x - b.x, (a.y - b.y) / Math.max(0.2, num(aspect, 1)));

  const CFG = Object.freeze({
    HEARTS: 3,
    IFRAMES: 1.6,            // ثوانٍ من المناعة بعد الإصابة
    STUN: 0.8,               // ثوانٍ لا يتحرك فيها المعدّن بعد الإصابة
    FAINT_IFRAMES: 3.2,      // مناعة أطول بعد الإغماء والعودة إلى الممر العلوي
    CHEST_REACH: 0.13,       // مسافة فتح الصندوق (وحدات عرض الساحة)
    CHEST_HEAL: 1,           // قلوب يستعيدها فتح الصندوق
    SHIFT_HEAL: 15,          // ثوانٍ لكل قلب تستعيده الوردية الكاملة (الحفّار + السير + عامل النقل)
    SHIFT_WARN: 1.5,         // الوردية الكاملة تُطيل تحذير الانهيار الصخري
    SURPRISE_AFTER: 3,       // عدد الصخور المكسورة في المنجم قبل ظهور الصندوق المخفي
    ROCK_HP: 12,             // ضربات الصخرة الواحدة (كل نقرة مقبولة = ضربة): الخادم يقسم عليها ليحتسب مهمة «اكسر صخوراً»
    // الحارس يدور في ممره (x0..x1)، ويخرج منه عند المطاردة حتى (cx0..cx1) ثم يعود
    GUARDIAN: Object.freeze({ x0: 0.42, x1: 0.58, cx0: 0.24, cx1: 0.76, y: 0.8, patrol: 0.1, chase: 0.2, sight: 0.3, touch: 0.08, reach: 0.16, stun: 0.6, knock: 0.05 }),
    HAZARD: Object.freeze({ warn: 1.2, fall: 0.35, rest: 0.5, radius: 0.1, spread: 0.3, margin: 0.06 }),
  });

  // ذهب الصناديق لكل منجم: [العلوي، السفلي، المخفي] — يتدرّج مع العمق.
  const CHEST_GOLD = Object.freeze([
    Object.freeze([30, 45, 60]), Object.freeze([60, 80, 110]), Object.freeze([100, 130, 180]),
    Object.freeze([160, 200, 260]), Object.freeze([240, 300, 380]), Object.freeze([360, 450, 560]),
  ]);
  // الحرّاس: منجم الذهب فما دونه. صندوق المنجم السفلي مقفل حتى يُهزم الحارس.
  const GUARDIANS = Object.freeze({
    gold: Object.freeze({ hp: 6, gold: 250, xp: 25, name: 'حارس الذهب' }),
    crystal: Object.freeze({ hp: 8, gold: 400, xp: 40, name: 'حارس البلور' }),
    lava: Object.freeze({ hp: 10, gold: 600, xp: 60, name: 'حارس الحمم' }),
    legendary: Object.freeze({ hp: 14, gold: 1000, xp: 100, name: 'حارس الأسطورة' }),
  });
  // ثوانٍ بين انهيارين صخريين لكل منجم (0 = بلا انهيارات في المنجم الأول).
  const HAZARD_EVERY = Object.freeze([0, 14, 11, 9, 7.5, 6]);
  const QUESTS = Object.freeze([
    Object.freeze({ id: 'q-first-chest', title: 'أول كنز', text: 'افتح صندوقاً واحداً', stat: 'chests', target: 1, gold: 50, xp: 5 }),
    Object.freeze({ id: 'q-three-rocks', title: 'ثلاث صخور', text: 'اكسر 3 صخور في الكهف', stat: 'rocks', target: 3, gold: 60, xp: 6 }),
    Object.freeze({ id: 'q-iron', title: 'أعمق', text: 'انزل بالمصعد إلى منجم الحديد', stat: 'deepest', target: 1, gold: 120, xp: 12 }),
    Object.freeze({ id: 'q-surprise', title: 'مفاجأة', text: 'اعثر على الصندوق المخفي', stat: 'surprises', target: 1, gold: 150, xp: 15 }),
    Object.freeze({ id: 'q-shift', title: 'وردية كاملة', text: 'شغّل الحفّار والسير وعيّن عامل النقل معاً', stat: 'shift', target: 1, gold: 100, xp: 10 }),
    Object.freeze({ id: 'q-gold', title: 'قلب الذهب', text: 'انزل إلى منجم الذهب', stat: 'deepest', target: 2, gold: 200, xp: 20 }),
    Object.freeze({ id: 'q-guardian', title: 'حارس الذهب', text: 'اهزم أول حارس', stat: 'guardians', target: 1, gold: 250, xp: 25 }),
    Object.freeze({ id: 'q-six-chests', title: 'صناديق الأعماق', text: 'افتح 6 صناديق', stat: 'chests', target: 6, gold: 300, xp: 30 }),
    Object.freeze({ id: 'q-legendary', title: 'الأسطورة', text: 'صل إلى المنجم الأسطوري', stat: 'deepest', target: LAST, gold: 1000, xp: 100 }),
    Object.freeze({ id: 'q-all-chests', title: 'خزنة الأعماق', text: 'افتح كل الصناديق الثمانية عشر', stat: 'chests', target: 18, gold: 1500, xp: 150 }),
  ]);

  // جدول المكافآت: المعرّف ← { gold, xp }. الخادم يقرأ هذا الجدول فقط.
  const REWARDS = (() => {
    const table = {};
    MINES.forEach((mine, i) => {
      const trio = CHEST_GOLD[Math.min(i, CHEST_GOLD.length - 1)];
      ['u', 'l', 's'].forEach((slot, k) => { table[`chest-${mine.id}-${slot}`] = Object.freeze({ gold: trio[k], xp: Math.max(1, Math.round(trio[k] / 10)) }); });
    });
    for (const id of Object.keys(GUARDIANS)) table[`guardian-${id}`] = Object.freeze({ gold: GUARDIANS[id].gold, xp: GUARDIANS[id].xp });
    for (const q of QUESTS) table[q.id] = Object.freeze({ gold: q.gold, xp: q.xp });
    return Object.freeze(table);
  })();

  const mineId = (index) => MINES[clamp(int(index), 0, LAST)].id;
  const mineIndexOf = (rewardId) => MINES.findIndex((m) => rewardId.indexOf(`chest-${m.id}-`) === 0);
  const guardianOf = (index) => GUARDIANS[mineId(index)] || null;
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

  function freshStats() { return { rocks: 0, chests: 0, surprises: 0, guardians: 0, deepest: 0, shift: 0 }; }
  function create(saved) {
    const s = {
      mine: 0, hearts: CFG.HEARTS, invuln: 0, stun: 0, heal: 0,
      chests: {}, guardians: {}, quests: {}, hidden: {}, dug: {}, stats: freshStats(),
      hazard: { phase: 'idle', x: 0.5, y: 0.7, t: 0, next: 0, due: 0 },
      guardian: { mine: null, x: 0.5, y: CFG.GUARDIAN.y, dir: 1, hp: 0, max: 0, stun: 0, mood: 'patrol' },
    };
    const src = isObj(saved) ? saved : {};
    const flags = (v, known) => {
      const out = {};
      if (isObj(v)) for (const key of Object.keys(v)) if (known(key) && v[key] === true) out[key] = true;
      return out;
    };
    s.chests = flags(src.chests, (k) => k in REWARDS && k.indexOf('chest-') === 0);
    s.guardians = flags(src.guardians, (k) => k in GUARDIANS);
    s.quests = flags(src.quests, (k) => k in REWARDS && k.indexOf('q-') === 0);
    const stats = isObj(src.stats) ? src.stats : {};
    for (const key of Object.keys(s.stats)) s.stats[key] = Math.max(0, int(stats[key], 0));
    s.stats.deepest = clamp(s.stats.deepest, 0, LAST);
    if (isObj(src.hidden)) {
      for (const id of Object.keys(src.hidden)) {
        const spot = src.hidden[id];
        if (mineIndexOf(`chest-${id}-s`) < 0 || !isObj(spot)) continue;
        s.hidden[id] = { x: clamp(num(spot.x, 0.5), 0.16, 0.84), y: clamp(num(spot.y, 0.7), 0.34, 0.88) };
      }
    }
    if (isObj(src.dug)) for (const id of Object.keys(src.dug)) if (MINES.some((m) => m.id === id)) s.dug[id] = clamp(int(src.dug[id], 0), 0, 9999);
    // ما حُفظ محلياً يُحتسب في الإحصاءات (كي لا تُعاد المطالبة بمكافأة بعد مسح جزئي)
    for (const id of Object.keys(s.chests)) {
      const mine = mineIndexOf(id);
      if (mine > s.stats.deepest) s.stats.deepest = mine;
    }
    s.stats.chests = Math.max(s.stats.chests, Object.keys(s.chests).length);
    s.stats.surprises = Math.max(s.stats.surprises, Object.keys(s.chests).filter((id) => id.slice(-2) === '-s').length);
    s.stats.guardians = Math.max(s.stats.guardians, Object.keys(s.guardians).length);
    return s;
  }
  function serialize(s) {
    return {
      v: 1, chests: { ...s.chests }, guardians: { ...s.guardians }, quests: { ...s.quests }, stats: { ...s.stats },
      hidden: Object.fromEntries(Object.keys(s.hidden).map((id) => [id, { x: s.hidden[id].x, y: s.hidden[id].y }])),
      dug: { ...s.dug },
    };
  }

  // ---------- المهام ----------
  function settleQuests(s, ev) {
    for (const q of QUESTS) {
      if (s.quests[q.id]) continue;
      if (int(s.stats[q.stat]) >= q.target) { s.quests[q.id] = true; ev.push({ type: 'quest', id: q.id, title: q.title }); }
    }
    return ev;
  }
  function questsView(s) {
    return QUESTS.map((q) => ({ id: q.id, title: q.title, text: q.text, progress: Math.min(q.target, int(s.stats[q.stat])), target: q.target, done: !!s.quests[q.id], gold: q.gold }));
  }
  function currentQuest(s) {
    const q = QUESTS.find((x) => !s.quests[x.id]);
    return q ? { id: q.id, title: q.title, text: q.text, progress: Math.min(q.target, int(s.stats[q.stat])), target: q.target, gold: q.gold } : null;
  }
  function recordShift(s, on) {
    const ev = [];
    if (on && !s.stats.shift) { s.stats.shift = 1; settleQuests(s, ev); }
    return ev;
  }

  // ---------- الصناديق ----------
  // موضع الصندوقين ثابت لكل منجم: العلوي بعيداً عن الصخرة، والسفلي في الجهة المقابلة لها (مقفل خلف الحارس إن وُجد).
  // الصندوق المخفي لا يظهر إلا بعد SURPRISE_AFTER صخور مكسورة في المنجم.
  function fixedSpots(rock) {
    const r = rock && Number.isFinite(rock.x) && Number.isFinite(rock.y) ? rock : { x: 0.68, y: 0.76 };
    const rockUpper = r.y < FLOOR_SPLIT;
    return {
      upper: { x: rockUpper ? (r.x < 0.5 ? 0.66 : 0.34) : 0.5, y: 0.45 },
      // الصندوق السفلي يقف دائمًا على طرف ممر الحارس (0.42..0.58) لا في وسطه، فيبقى ظاهرًا بجانبه
      lower: { x: r.x < 0.5 ? 0.64 : 0.36, y: 0.8 },
    };
  }
  function chests(s, rock) {
    const id = mineId(s.mine);
    const fixed = fixedSpots(rock);
    const upperX = fixed.upper.x, lowerX = fixed.lower.x;
    const guarded = !!guardianOf(s.mine) && !s.guardians[id];
    const list = [
      { id: `chest-${id}-u`, x: upperX, y: 0.45, floor: 'upper', opened: !!s.chests[`chest-${id}-u`], locked: false, hidden: false },
      { id: `chest-${id}-l`, x: lowerX, y: 0.8, floor: 'lower', opened: !!s.chests[`chest-${id}-l`], locked: guarded, hidden: false },
    ];
    const secret = s.hidden[id];
    if (secret) list.push({ id: `chest-${id}-s`, x: secret.x, y: secret.y, floor: secret.y < FLOOR_SPLIT ? 'upper' : 'lower', opened: !!s.chests[`chest-${id}-s`], locked: false, hidden: false });
    return list;
  }
  function chestInReach(s, ctx) {
    const miner = ctx && ctx.miner;
    if (!miner) return null;
    for (const spot of chests(s, ctx.rock)) {
      if (spot.opened || spot.locked) continue;
      if (dist(miner, spot, ctx.aspect) <= CFG.CHEST_REACH) return spot;
    }
    return null;
  }
  // فتح صندوق: الحكم من الحالة الحيّة لا من لقطة الموضع (spot) التي قد تكون قديمة
  function openChest(s, spot) {
    const ev = [];
    if (!spot || typeof spot.id !== 'string' || !REWARDS[spot.id] || s.chests[spot.id]) return ev;
    if (mineIndexOf(spot.id) !== s.mine) return ev;
    if (spot.id.slice(-2) === '-l' && guardianOf(s.mine) && !s.guardians[mineId(s.mine)]) return ev;
    s.chests[spot.id] = true;
    s.stats.chests += 1;
    if (spot.id.slice(-2) === '-s') s.stats.surprises += 1;
    s.hearts = Math.min(CFG.HEARTS, s.hearts + CFG.CHEST_HEAL);
    ev.push({ type: 'chest', id: spot.id, reward: REWARDS[spot.id].gold, x: spot.x, y: spot.y });
    return settleQuests(s, ev);
  }
  // الصندوق المخفي: يظهر على الطابق المقابل للصخرة، بعيداً عنها وعن الصندوق الثابت وممر الحارس والسلمين
  function surpriseSpot(s, ctx) {
    const rng = ctx && typeof ctx.rng === 'function' ? ctx.rng : Math.random;
    const r = ctx && ctx.rock && Number.isFinite(ctx.rock.x) ? ctx.rock : { x: 0.68, y: 0.76 };
    const fixed = fixedSpots(r);
    const upper = r.y >= FLOOR_SPLIT;
    const y0 = upper ? 0.38 : 0.62, y1 = upper ? 0.52 : 0.86;
    const clear = (p) => Math.abs(p.x - (p.y < FLOOR_SPLIT ? fixed.upper.x : fixed.lower.x)) >= 0.2 && Math.abs(p.x - 0.5) >= 0.18 && Math.abs(p.x - 0.14) >= 0.1 && Math.abs(p.x - 0.84) >= 0.1;
    let best = null, bestClear = null;
    for (let i = 0; i < 40; i++) {
      const p = { x: 0.2 + rng() * 0.6, y: y0 + rng() * (y1 - y0) };
      const d = dist(p, r, ctx && ctx.aspect);
      if (!best || d > best.d) best = { p, d };
      if (!clear(p)) continue;
      if (!bestClear || d > bestClear.d) bestClear = { p, d };
      if (d >= 0.3) return p;
    }
    return bestClear ? bestClear.p : best.p;
  }

  // ---------- الحارس ----------
  function guardianAlive(s) { return !!guardianOf(s.mine) && !s.guardians[mineId(s.mine)]; }
  function guardianInReach(s, ctx) {
    if (!guardianAlive(s) || !ctx || !ctx.miner) return false;
    return dist(ctx.miner, s.guardian, ctx.aspect) <= CFG.GUARDIAN.reach;
  }
  function attack(s, ctx) {
    const ev = [];
    if (!guardianAlive(s)) return ev;
    const g = s.guardian;
    if (g.mine !== s.mine) return ev;
    g.hp = Math.max(0, g.hp - 1);
    g.stun = CFG.GUARDIAN.stun;
    const away = ctx && ctx.miner ? (g.x >= ctx.miner.x ? 1 : -1) : -g.dir;
    g.x = clamp(g.x + away * CFG.GUARDIAN.knock, CFG.GUARDIAN.cx0, CFG.GUARDIAN.cx1);
    if (g.hp > 0) { ev.push({ type: 'guardian-hit', hp: g.hp, max: g.max, x: g.x, y: g.y }); return ev; }
    const id = mineId(s.mine);
    s.guardians[id] = true;
    s.stats.guardians += 1;
    g.mood = 'dead';
    ev.push({ type: 'guardian', id: `guardian-${id}`, reward: REWARDS[`guardian-${id}`].gold, x: g.x, y: g.y });
    return settleQuests(s, ev);
  }

  // ---------- الإصابة والإغماء ----------
  function hurt(s, source, ev) {
    if (s.invuln > 0 || s.stun > 0) return ev;
    s.hearts -= 1;
    s.invuln = CFG.IFRAMES;
    s.stun = CFG.STUN;
    ev.push({ type: 'hurt', source, hearts: Math.max(0, s.hearts) });
    if (s.hearts <= 0) { s.hearts = CFG.HEARTS; s.invuln = CFG.FAINT_IFRAMES; ev.push({ type: 'faint' }); }
    return ev;
  }

  // ---------- الدخول إلى منجم ----------
  function enterMine(s, index) {
    const ev = [];
    s.mine = clamp(int(index), 0, LAST);
    s.hearts = CFG.HEARTS; s.invuln = 0; s.stun = 0; s.heal = 0;
    s.hazard.phase = 'idle'; s.hazard.t = 0; s.hazard.next = 0; s.hazard.due = 0;
    const def = guardianOf(s.mine);
    if (def && !s.guardians[mineId(s.mine)]) {
      Object.assign(s.guardian, { mine: s.mine, x: 0.5, y: CFG.GUARDIAN.y, dir: 1, hp: def.hp, max: def.hp, stun: 0, mood: 'patrol' });
    } else Object.assign(s.guardian, { mine: null, hp: 0, max: 0, stun: 0, mood: 'patrol' });
    if (s.mine > s.stats.deepest) s.stats.deepest = s.mine;
    ev.push({ type: 'mine', index: s.mine, id: mineId(s.mine) });
    return settleQuests(s, ev);
  }

  // ---------- الحلقة: الحارس والانهيارات ----------
  // ctx = { miner, rock, aspect, mode, rng, calm, shift }
  //   calm  = الطيّار الآلي يقود المعدّن (اللاعب غائب): لا مطاردة ولا انهيارات جديدة
  //   shift = الوردية الكاملة تعمل: تحذير أطول واستعادة قلب كل SHIFT_HEAL ثانية
  function tick(s, ctx, dt) {
    const ev = [];
    if (!(dt > 0) || !ctx || !ctx.miner) return ev;
    s.invuln = Math.max(0, s.invuln - dt);
    s.stun = Math.max(0, s.stun - dt);
    const inMine = ctx.mode !== 'overland';
    const miner = ctx.miner;
    const rng = typeof ctx.rng === 'function' ? ctx.rng : Math.random;
    const calm = !!ctx.calm, shift = !!ctx.shift;

    if (shift && s.hearts < CFG.HEARTS) {
      s.heal += dt;
      if (s.heal >= CFG.SHIFT_HEAL) { s.heal = 0; s.hearts += 1; ev.push({ type: 'heal', hearts: s.hearts }); }
    } else s.heal = 0;

    // الحارس: يدور في وسط الطابق السفلي، ويطارد المعدّن إن نزل قربه
    const g = s.guardian;
    if (inMine && guardianAlive(s)) {
      if (g.mine !== s.mine) { const def = guardianOf(s.mine); Object.assign(g, { mine: s.mine, x: 0.5, y: CFG.GUARDIAN.y, dir: 1, hp: def.hp, max: def.hp, stun: 0, mood: 'patrol' }); }
      g.stun = Math.max(0, g.stun - dt);
      const minerLower = miner.y >= FLOOR_SPLIT;
      const chasing = !calm && minerLower && Math.abs(miner.x - g.x) < CFG.GUARDIAN.sight;
      let speed = CFG.GUARDIAN.patrol;
      if (g.stun > 0) speed = 0;
      else if (chasing) { speed = CFG.GUARDIAN.chase; g.dir = miner.x >= g.x ? 1 : -1; g.mood = 'chase'; }
      else {
        g.mood = 'patrol';
        if (g.x >= CFG.GUARDIAN.x1) g.dir = -1; else if (g.x <= CFG.GUARDIAN.x0) g.dir = 1;
      }
      let next = g.x + g.dir * speed * dt;
      if (chasing) next = clamp(next, CFG.GUARDIAN.cx0, CFG.GUARDIAN.cx1);
      else if (g.x > CFG.GUARDIAN.x1) next = Math.max(next, CFG.GUARDIAN.x1);   // يعود إلى ممره من اليمين
      else if (g.x < CFG.GUARDIAN.x0) next = Math.min(next, CFG.GUARDIAN.x0);   // يعود إلى ممره من اليسار
      else next = clamp(next, CFG.GUARDIAN.x0, CFG.GUARDIAN.x1);
      g.x = clamp(next, CFG.GUARDIAN.cx0, CFG.GUARDIAN.cx1);
      if (!calm && minerLower && dist(miner, g, ctx.aspect) < CFG.GUARDIAN.touch) hurt(s, 'guardian', ev);
    }

    // الانهيار الصخري: تحذير على الأرض ثم سقوط ثم أثر
    const h = s.hazard;
    const every = inMine && !calm ? num(HAZARD_EVERY[s.mine], 0) : 0;
    if (!every) { if (h.phase === 'idle') { h.t = 0; h.next = 0; h.due = 0; } }
    else if (h.phase === 'idle') {
      if (h.due <= 0) h.due = every * (0.75 + rng() * 0.5);
      h.next += dt;
      if (h.next >= h.due) {
        const upper = miner.y < FLOOR_SPLIT;
        const y0 = upper ? 0.34 : FLOOR_SPLIT, y1 = upper ? FLOOR_SPLIT - 1e-4 : 0.88;
        h.x = clamp(miner.x + (rng() - 0.5) * CFG.HAZARD.spread, CFG.HAZARD.margin, 1 - CFG.HAZARD.margin);
        h.y = clamp(miner.y, y0, y1);
        h.phase = 'warn'; h.t = 0; h.next = 0;
        ev.push({ type: 'rockfall-warn', x: h.x, y: h.y });
      }
    } else {
      h.t += dt;
      if (h.phase === 'warn' && h.t >= CFG.HAZARD.warn * (shift ? CFG.SHIFT_WARN : 1)) { h.phase = 'fall'; h.t = 0; }
      else if (h.phase === 'fall' && h.t >= CFG.HAZARD.fall) {
        h.phase = 'impact'; h.t = 0;
        if (dist(miner, h, ctx.aspect) < CFG.HAZARD.radius) hurt(s, 'rockfall', ev);
        else ev.push({ type: 'rockfall-miss', x: h.x, y: h.y });
      } else if (h.phase === 'impact' && h.t >= CFG.HAZARD.rest) { h.phase = 'idle'; h.t = 0; h.next = 0; h.due = 0; }
    }
    return ev;
  }

  // كسر صخرة: عدّاد المهام + كشف الصندوق المخفي بعد SURPRISE_AFTER صخور في المنجم الحالي
  function recordRock(s, ctx) {
    const ev = [];
    s.stats.rocks += 1;
    const id = mineId(s.mine);
    s.dug[id] = (s.dug[id] || 0) + 1;
    if (s.dug[id] >= CFG.SURPRISE_AFTER && !s.hidden[id] && !s.chests[`chest-${id}-s`]) {
      const spot = surpriseSpot(s, ctx);
      s.hidden[id] = spot;
      ev.push({ type: 'surprise', id: `chest-${id}-s`, x: spot.x, y: spot.y });
    }
    return settleQuests(s, ev);
  }

  // سجل الخادم للمكافآت المستلمة: يُعلّم ما استُلم فعلاً بلا إطلاق حدث مكافأة
  function adoptClaims(s, ids) {
    const list = Array.isArray(ids) ? ids : [];
    for (const id of list) {
      if (typeof id !== 'string' || !REWARDS[id]) continue;
      if (id.indexOf('chest-') === 0) {
        if (s.chests[id]) continue;
        s.chests[id] = true;
        s.stats.chests += 1;
        if (id.slice(-2) === '-s') s.stats.surprises += 1;
        const mine = mineIndexOf(id);
        if (mine > s.stats.deepest) s.stats.deepest = mine;
      } else if (id.indexOf('guardian-') === 0) {
        const key = id.slice(9);
        if (!GUARDIANS[key] || s.guardians[key]) continue;
        s.guardians[key] = true;
        s.stats.guardians += 1;
      } else if (id.indexOf('q-') === 0) s.quests[id] = true;
    }
    return s;
  }

  function mapView(s) {
    return MINES.map((mine, i) => ({
      id: mine.id, name: mine.name, depth: mine.depth, index: i,
      reached: i <= s.stats.deepest,
      chests: ['u', 'l', 's'].filter((slot) => s.chests[`chest-${mine.id}-${slot}`]).length,
      surprise: !!s.hidden[mine.id],
      guardian: !!GUARDIANS[mine.id], guardianDown: !!s.guardians[mine.id],
      hazard: num(HAZARD_EVERY[i], 0) > 0,
    }));
  }

  function snapshot(s) {
    return {
      mine: s.mine, hearts: s.hearts, invuln: +s.invuln.toFixed(3), stun: +s.stun.toFixed(3),
      chests: { ...s.chests }, guardians: { ...s.guardians }, quests: { ...s.quests }, stats: { ...s.stats },
      hidden: Object.fromEntries(Object.keys(s.hidden).map((id) => [id, { ...s.hidden[id] }])),
      hazard: { phase: s.hazard.phase, x: +s.hazard.x.toFixed(4), y: +s.hazard.y.toFixed(4), t: +s.hazard.t.toFixed(3) },
      guardian: { mine: s.guardian.mine, x: +s.guardian.x.toFixed(4), y: s.guardian.y, hp: s.guardian.hp, max: s.guardian.max, mood: s.guardian.mood, alive: guardianAlive(s) },
      quest: currentQuest(s),
    };
  }

  return Object.freeze({
    VERSION: 1, CFG, MINES, LAST, FLOOR_SPLIT, CHEST_GOLD, GUARDIANS, HAZARD_EVERY, QUESTS, REWARDS,
    mineId, guardianOf, dist, create, serialize, chests, chestInReach, openChest, guardianAlive, guardianInReach, attack,
    enterMine, tick, recordRock, recordShift, adoptClaims, questsView, currentQuest, mapView, snapshot,
  });
});
