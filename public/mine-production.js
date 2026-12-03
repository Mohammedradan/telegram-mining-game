/* سلسلة الإنتاج (المرحلة 5): نموذج نقي مشترك بين الخادم والمتصفح — خط الإنتاج الكامل
   استخراج → جمع → نقل → تخزين → معالجة → استخدام. هذا الملف حسابات فقط: لا DOM ولا شبكة
   ولا تخزين ولا اقتصاد — الخادم وحده يحاسب الوقت ويحرّك المخزون ويضيف الذهب (نفس عقدة
   mine-workers.js وmine-machines.js). المعدلات والسعات تُحسب من هنا ولا تُقبل من العميل أبداً.

   المخزون أربع حصص: pit (خام جبهة الاستخراج) → staging (منصة الرأس) → store (المخزن بسقفه)
   → ingots (سبائك مصهورة). ثلاثة وصلات بإيقاع مستقل لكل واحدة:
   الجمع (عربات + سيور، 5 دقائق): pit → staging
   النقل (مصاعد + عمال نقل، 10 دقائق): staging → store (بسقف المخزن)
   المعالجة (مهابر + معالجات + عمال معالجة، 15 دقيقة): store → ingots بنسبة RAW_PER_INGOT
   الاستخدام خارج هذا الملف: sell_prod (سبائك بثلاثة أضعاف سعر الخام) وship_raw (خام للمحفظة)
   عملية applyOps في server.js.

   الفصل عن نماذج العمال والآلات: المعدلات تستقبل مساهمات جاهزة (مستوى آلة سليمة، وإنتاج
   عامل خط محسوب) — لا استيراد متبادل بين النماذج، والخادم يمرر ctx (أسعار الخامات، تآكل
   الأنواع، مهارة العامل) من نماذجه هو.

   توازن موثّق: الأساس المجاني (عربة يدوية + عمالة) يحرّك الخط من أول لحظة؛ آلات السلسلة
   تساهم بمستواها ولا تستخرج خاماً؛ كل آلة سلسلة تتآكل بدورات وصلتها التي حرّكت حمولة فعلية
   (لا حمولة = لا تآكل)، والميكانيكي المرتبط يقلّص التآكل وقد يعيد الحالة ببطء؛ تراكم الدورات
   المفقودة محدود بـ MAX_CHAIN_CYCLES لكل وصلة (منع تخزين الإنتاج كما في العمّال والآلات)،
   والدورات المكتملة تُستهلك حتى لو جفّ المخزون (نفس فلسفة الوردية القائمة). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MineProduction = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const COLLECT_INTERVAL_MS = 5 * 60 * 1000;    // نبض الجمع: pit → staging
  const TRANSPORT_INTERVAL_MS = 10 * 60 * 1000; // نبض النقل: staging → store
  const PROCESS_INTERVAL_MS = 15 * 60 * 1000;   // نبض المعالجة: store → ingots
  const MAX_CHAIN_CYCLES = 6;                   // حد تراكم الدورات لكل وصلة
  const RAW_PER_INGOT = 2;                      // صهر: خامان لكل سبائك
  const INGOT_MULTIPLIER = 3;                   // قيمة السبيكة = سعر الخام × 3
  const STORE_BASE_CAP = 150;                   // سعة المخزن الأساسية
  const STORE_CAP_PER_LEVEL = 25;               // سعة إضافية لكل مستوى آلة سلسلة سليمة
  const WEAR_BREAK = 20;                        // نفس حد عطل الآلات: ≤20 = خارج الحساب حتى الصيانة
  const MAX_WORKER_LEVEL = 10;                  // سقف مستويات عمال الخط (نفس سقف نماذج الطاقم)

  // الوصل الثلاث: الإيقاع والأنواع الأساسية التي تسرّعها (مساهمات العمال تُضاف عبر ctx)
  const LINKS = Object.freeze([
    Object.freeze({ id: 'collect', name: 'الجمع', interval: COLLECT_INTERVAL_MS, base: 4, types: Object.freeze(['cart', 'conveyor']) }),
    Object.freeze({ id: 'transport', name: 'النقل', interval: TRANSPORT_INTERVAL_MS, base: 3, types: Object.freeze(['elevator']) }),
    Object.freeze({ id: 'process', name: 'المعالجة', interval: PROCESS_INTERVAL_MS, base: 1, types: Object.freeze(['crusher', 'processor']) }),
  ]);
  const LINK_IDS = Object.freeze(LINKS.map((l) => l.id));
  const LINK_TYPES = Object.freeze(LINKS.reduce((acc, l) => { l.types.forEach((t) => { acc[t] = l.id; }); return acc; }, {}));

  const int = (v, d = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : d; };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  const linkById = (id) => LINKS.find((l) => l.id === id) || null;
  const linkOfMachineType = (typeId) => LINK_TYPES[String(typeId || '').toLowerCase()] || null;

  // ---------- المخزون: خرائط خام {ore: count} ----------
  function normalizeStock(value) {
    const out = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
    for (const [key, raw] of Object.entries(value)) {
      const ore = String(key || '').toLowerCase().replace(/[^a-z_]/g, '').slice(0, 16);
      if (!ore) continue;
      const n = clamp(int(raw, 0), 0, 1e9);
      if (n > 0) out[ore] = (out[ore] || 0) + n;
    }
    return out;
  }

  function stockTotal(stock) {
    if (!stock || typeof stock !== 'object') return 0;
    let total = 0;
    for (const key of Object.keys(stock)) total += Math.max(0, int(stock[key], 0));
    return total;
  }

  // تسريب كمية من مخزون بترتيب خامات محدد (حتمي): يعيد {taken, total}
  function drainStock(stock, oreOrder, amount) {
    let remaining = Math.max(0, int(amount, 0));
    const taken = {};
    const keys = [];
    const seen = new Set();
    for (const ore of Array.isArray(oreOrder) ? oreOrder : []) {
      if (stock && stock[ore] > 0 && !seen.has(ore)) { seen.add(ore); keys.push(ore); }
    }
    if (stock) for (const ore of Object.keys(stock).sort()) if (!seen.has(ore)) keys.push(ore);
    for (const ore of keys) {
      if (remaining <= 0) break;
      const have = Math.max(0, int(stock[ore], 0));
      const move = Math.min(have, remaining);
      if (move > 0) { taken[ore] = move; remaining -= move; }
    }
    return { taken, total: Object.values(taken).reduce((a, b) => a + b, 0) };
  }

  function pourStock(stock, taken) {
    const out = { ...stock };
    for (const [ore, n] of Object.entries(taken || {})) {
      out[ore] = Math.max(0, int(out[ore], 0) - n);
      if (out[ore] === 0) delete out[ore];
    }
    return out;
  }

  function mergeInto(stock, taken) {
    const out = { ...stock };
    for (const [ore, n] of Object.entries(taken || {})) out[ore] = Math.max(0, int(out[ore], 0) + n);
    return out;
  }

  // ---------- تطبيع حالة السلسلة ----------
  function normalizeProd(value, at = 0) {
    const now = Number.isFinite(Number(at)) && Number(at) > 0 ? Math.floor(Number(at)) : Date.now();
    const src = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const stamp = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : now);
    return {
      pit: normalizeStock(src.pit),
      staging: normalizeStock(src.staging),
      store: normalizeStock(src.store),
      ingots: normalizeStock(src.ingots),
      collectAt: stamp(src.collectAt),
      transportAt: stamp(src.transportAt),
      processAt: stamp(src.processAt),
      seq: Math.max(0, int(src.seq, 0)),
    };
  }

  // ---------- المعدلات ----------
  // ctx.rates = { transport?: عدد, process?: عدد } — إجمالي إنتاج عمال الخط (NAQL/معالجة) محسوباً
  // من الخادم عبر نموذج العمال (yieldOf). آلات السلسلة تساهم بمستواها ما دامت سليمة.
  function linkRates(machines, staff) {
    const list = Array.isArray(machines) ? machines : [];
    const extra = staff && typeof staff === 'object' ? staff : {};
    const rates = {};
    for (const link of LINKS) {
      let rate = link.base;
      for (const m of list) {
        if (!m || int(m.condition, 0) <= WEAR_BREAK) continue;
        if (link.types.indexOf(m.type) >= 0) rate += Math.max(1, int(m.level, 1));
      }
      if (link.id === 'transport') rate += Math.max(0, int(extra.transport, 0));
      if (link.id === 'process') rate += Math.max(0, int(extra.process, 0));
      rates[link.id] = Math.max(0, rate);
    }
    return rates;
  }

  function storeCap(machines) {
    const list = Array.isArray(machines) ? machines : [];
    let levels = 0;
    for (const m of list) {
      if (!m || int(m.condition, 0) <= WEAR_BREAK) continue;
      if (linkOfMachineType(m.type)) levels += Math.max(1, int(m.level, 1));
    }
    return STORE_BASE_CAP + STORE_CAP_PER_LEVEL * levels;
  }

  // قيمة سبيكة خام واحد: سعر الخام × INGOT_MULTIPLIER (الأسعار من platform-rules عند الاستدعاء)
  const ingotValue = (orePrice) => Math.max(0, int(orePrice, 0)) * INGOT_MULTIPLIER;

  // خبرة عامل خط: 2 × الدورات × مهارة العامل (المهارة تُمرر جاهزة من نموذج العمال)
  const chainXpFor = (skill, cycles) => Math.max(0, Math.round(2 * Math.max(0, int(cycles, 0)) * Math.max(0.01, Number(skill) || 1)));

  // ---------- تسوية السلسلة ----------
  // ctx: { oreOrder, wearOf(typeId), skillOf(worker), mechSumOf(machineId), staff:{transport,process}, maxLevel? }
  // يعيد نسخاً جديدة دائماً (المدخل لا يُعدَّل): prod/fleet/workers + ملخص التحرك
  function settleChain(prod, fleet, workers, at, ctx = {}) {
    const now = Number.isFinite(Number(at)) && Number(at) > 0 ? Math.floor(Number(at)) : Date.now();
    const state = normalizeProd(prod, now);
    const machines = (Array.isArray(fleet) ? fleet : []).filter(Boolean).map((m) => ({ ...m }));
    const crew = (Array.isArray(workers) ? workers : []).filter(Boolean).map((w) => ({ ...w }));
    const oreOrder = Array.isArray(ctx.oreOrder) ? ctx.oreOrder : [];
    const wearOf = typeof ctx.wearOf === 'function' ? ctx.wearOf : () => 3;
    const skillOf = typeof ctx.skillOf === 'function' ? ctx.skillOf : () => 1;
    const mechSumOf = typeof ctx.mechSumOf === 'function' ? ctx.mechSumOf : () => 0;
    const maxLevel = Math.max(1, int(ctx.maxLevel, MAX_WORKER_LEVEL));

    const rates = linkRates(machines, ctx.staff);
    const cap = storeCap(machines);
    const cycles = { collect: 0, transport: 0, process: 0 };
    const moved = { collect: 0, transport: 0, process: 0 };
    const byOre = { collected: {}, hauled: {}, refined: {} };
    let refined = 0;
    let dueSeconds = 0;
    let changed = false;

    const settleLink = (link) => {
      const atKey = `${link.id}At`;
      const elapsed = Math.max(0, now - state[atKey]);
      const count = Math.min(MAX_CHAIN_CYCLES, Math.floor(elapsed / link.interval));
      if (count < 1) {
        const wait = Math.max(1, Math.ceil((link.interval - elapsed) / 1000));
        dueSeconds = dueSeconds ? Math.min(dueSeconds, wait) : wait;
        return;
      }
      state[atKey] += count * link.interval; // استهلاك كامل حتى لو جفّ المخزون (منع التخزين)
      changed = true; // استهلاك المؤقّت نفسه تغيّر يُحفظ (نفس فلسفة العمال والآلات)
      cycles[link.id] = count;
      const amount = Math.max(0, int(rates[link.id], 0)) * count;
      if (link.id === 'collect') {
        const take = Math.min(stockTotal(state.pit), amount);
        if (take > 0) {
          const { taken, total } = drainStock(state.pit, oreOrder, take);
          state.pit = pourStock(state.pit, taken);
          state.staging = mergeInto(state.staging, taken);
          moved.collect = total; byOre.collected = taken; changed = true;
        }
      } else if (link.id === 'transport') {
        const room = Math.max(0, cap - stockTotal(state.store));
        const take = Math.min(stockTotal(state.staging), room, amount);
        if (take > 0) {
          const { taken, total } = drainStock(state.staging, oreOrder, take);
          state.staging = pourStock(state.staging, taken);
          state.store = mergeInto(state.store, taken);
          moved.transport = total; byOre.hauled = taken; changed = true;
        }
      } else if (link.id === 'process') {
        const batches = Math.min(Math.floor(stockTotal(state.store) / RAW_PER_INGOT), amount);
        if (batches > 0) {
          const { taken, total } = drainStock(state.store, oreOrder, batches * RAW_PER_INGOT);
          state.store = pourStock(state.store, taken);
          const refinedTaken = {};
          for (const [ore, n] of Object.entries(taken)) {
            const made = Math.floor(n / RAW_PER_INGOT);
            if (made > 0) refinedTaken[ore] = made;
          }
          state.ingots = mergeInto(state.ingots, refinedTaken);
          moved.process = batches;
          refined = Object.values(refinedTaken).reduce((a, b) => a + b, 0);
          byOre.refined = refinedTaken;
          changed = true;
        }
      }
      // التآكل: دورات وصلة حرّكت حمولة فعلية فقط — والميكانيكي المرتبط يقلّصه وقد يعيد الحالة
      if (moved[link.id] > 0) {
        for (const m of machines) {
          if (int(m.condition, 0) <= WEAR_BREAK) continue;
          if (link.types.indexOf(m.type) < 0) continue;
          const typeWear = Math.max(1, int(wearOf(m.type), 3));
          const mechSum = Math.max(0, int(mechSumOf(m.id), 0));
          const wear = Math.max(1, typeWear - Math.floor(mechSum / 2));
          const repair = Math.min(wear + 1, mechSum);
          const next = clamp(int(m.condition, 100) + (repair - wear) * count, 0, 100);
          if (next !== m.condition) { m.condition = next; changed = true; }
        }
        // خبرة عمال الخط من الدورات التي حرّكت حمولة
        const gain = chainXpFor(1, count);
        for (const w of crew) {
          let applies = false;
          if (link.id === 'transport' && w.role === 'transporter') applies = true;
          if (link.id === 'process' && w.role === 'processor') applies = true;
          if ((w.role === 'mechanic' || w.role === 'operator') && w.machine) {
            const machine = machines.find((m) => m && m.id === w.machine);
            if (machine && link.types.indexOf(machine.type) >= 0) applies = true;
          }
          if (!applies) continue;
          w.xp = Math.max(0, int(w.xp, 0)) + Math.max(1, Math.round(gain * Math.max(0.01, Number(skillOf(w)) || 1)));
          changed = true;
        }
      }
    };

    for (const link of LINKS) settleLink(link);

    // ترقية المستويات من الخبرة المتراكمة (نفس منحنى الطاقم: 25 × المستوى)
    for (const w of crew) {
      const xpForNext = (level) => 25 * clamp(int(level, 1), 1, maxLevel);
      while (int(w.level, 1) < maxLevel && int(w.xp, 0) >= xpForNext(int(w.level, 1))) {
        w.xp -= xpForNext(int(w.level, 1));
        w.level = int(w.level, 1) + 1;
        changed = true;
      }
    }

    return { prod: state, fleet: machines, workers: crew, cycles, moved, refined, byOre, dueSeconds, changed };
  }

  // ---------- العرض ----------
  function chainView(prod, fleet, workers, at, ctx = {}) {
    const now = Number.isFinite(Number(at)) && Number(at) > 0 ? Math.floor(Number(at)) : Date.now();
    const state = normalizeProd(prod, now);
    const rates = linkRates(fleet, ctx.staff);
    const cap = storeCap(fleet);
    const prices = ctx.prices && typeof ctx.prices === 'object' ? ctx.prices : {};
    const links = LINKS.map((link) => {
      const elapsed = Math.max(0, now - state[`${link.id}At`]);
      return { id: link.id, name: link.name, intervalMs: link.interval, rate: rates[link.id], nextInSeconds: Math.ceil(Math.max(0, link.interval - elapsed) / 1000) };
    });
    const ingotPrices = {};
    let ingotValueTotal = 0;
    for (const [ore, n] of Object.entries(state.ingots)) {
      const value = ingotValue(int(prices[ore], 0));
      ingotPrices[ore] = value;
      ingotValueTotal += value * n;
    }
    const workersList = Array.isArray(workers) ? workers : [];
    return {
      stock: { pit: state.pit, staging: state.staging, store: state.store, ingots: state.ingots },
      totals: {
        pit: stockTotal(state.pit), staging: stockTotal(state.staging),
        store: stockTotal(state.store), ingots: stockTotal(state.ingots),
      },
      cap: { store: cap },
      rates, links,
      ingotPrices, ingotValueTotal,
      sellable: stockTotal(state.ingots) >= 1,
      shippable: stockTotal(state.store) >= 1,
      seq: state.seq,
      staff: { transport: Math.max(0, int(ctx.staff && ctx.staff.transport, 0)), process: Math.max(0, int(ctx.staff && ctx.staff.process, 0)) },
      crewCount: workersList.length,
    };
  }

  return Object.freeze({
    COLLECT_INTERVAL_MS, TRANSPORT_INTERVAL_MS, PROCESS_INTERVAL_MS, MAX_CHAIN_CYCLES,
    RAW_PER_INGOT, INGOT_MULTIPLIER, STORE_BASE_CAP, STORE_CAP_PER_LEVEL, WEAR_BREAK,
    LINKS, LINK_IDS, LINK_TYPES,
    linkById, linkOfMachineType, normalizeStock, stockTotal, drainStock, pourStock, mergeInto,
    normalizeProd, linkRates, storeCap, ingotValue, chainXpFor, settleChain, chainView,
  });
});