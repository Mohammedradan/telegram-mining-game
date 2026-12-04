/* آلات المنجم (المرحلة 4، محدَّثة في 5): واجهة REST إنتاج الساحة — الخادم وحده يحسب الوقت والتآكل والخام.
   بنفس عقدة mine-workers-api.js: store.withUsers + prepare + putUser + appendLedger بتسلسل لكل آلة،
   وسقف يومي مشترك، واستهلاك الدورات المكتملة حتى عند بلوغ السقف (منع تخزين الإنتاج).
   المرحلة 5: آلات الاستخراج الثلاث فقط (مثقّب/حفّارة/منصة حفر) تدفع خامها إلى حفرة خط الإنتاج
   (sync.prod.pit)، والمشغّلون المرتبطون يعززون إنتاجها (+10% لكل مستوى) والميكانيكيون يقلّصون
   تآكلها، وخبرتهم تُحسب من الدورات. آلات الساحة السلسلة (عربة/سير/مصعد/مهرس/معالج) لا تستخرج
   خاماً — تساهم بمستواها في نبضات الخط (mine-production-api.js).
   الشراء والترقية والصيانة عمليات applyOps في server.js — هذا الملف إنتاج وعرض. */
const Rules = require('./public/platform-rules');
const MM = require('./public/mine-machines');
const MW = require('./public/mine-workers');
const MP = require('./public/mine-production');
const MineMap = require('./public/mine-map');

const { MACHINE_INTERVAL_MS, MACHINE_DAILY_CAP, MAX_CLAIM_INTERVALS, WEAR_BREAK } = MM;

// تعزيز المشغّلين: +10% لكل مستوى مشغّل مرتبط بالآلة (الخادم يجمعه — لا ثقة بالعميل)
function operatorBoost(fleet, roster, machineId) {
  let levels = 0;
  for (const w of roster) {
    if (!w || w.role !== 'operator' || w.machine !== machineId) continue;
    levels += Math.max(1, Math.floor(Number(w.level) || 1));
  }
  return 1 + 0.10 * levels;
}

// صيانة الميكانيكي: تآكل صافٍ أقل لكل مستوى (كل مستويين = -1)، وإصلاح يعيد الحالة ببطء
function mechanicWear(type, machineId, roster) {
  let levels = 0;
  for (const w of roster) {
    if (!w || w.role !== 'mechanic' || w.machine !== machineId) continue;
    levels += Math.max(1, Math.floor(Number(w.level) || 1));
  }
  const baseWear = Math.max(1, type ? type.wear : 3);
  const wear = Math.max(1, baseWear - Math.floor(levels / 2));
  const repair = Math.min(wear + 1, levels);
  return { wear, repair, wearDelta: repair - wear };
}

function dayKey(at) { return MM.dayKey(at); }

// منجم مترابط (المرحلة 6): الساحة تعمل في منجم قاعدة اللاعب — خامه الشائع ومكافأة مستواه
function baseOf(user, at) {
  const sync = user.sync || (user.sync = {});
  const base = MineMap.normalizeMap(sync.mineMap, at).base;
  const mine = Rules.MINES[base] || Rules.MINES[0];
  const wins = Array.isArray(user.state && user.state.mines && user.state.mines.wins) ? user.state.mines.wins[base] : 0;
  const level = MineMap.mineLevel(wins);
  return { base, ore: mine.tier.common, level, levelBonusPct: MineMap.levelBonusPct(level), boost: MineMap.levelBoost(level) };
}

function fleetOf(sync) {
  return Array.isArray(sync.machineFleet) ? sync.machineFleet : (sync.machineFleet = []);
}

function fleetViewOf(user, at) {
  const sync = user.sync || {};
  const day = dayKey(at);
  const producedToday = sync.machineDay === day ? Math.max(0, Math.floor(Number(sync.machineProduced) || 0)) : 0;
  return MM.fleetView(fleetOf(sync), at, {
    gold: Math.max(0, Math.floor(Number(user.state.gold) || 0)),
    day, producedToday,
  });
}

function mountMineMachines({ app, store, requireAuth, rateLimit, asyncRoute, prepare, now = Date.now }) {
  app.get('/api/mine-machines/status', requireAuth, rateLimit('mine-machines-status', 60), asyncRoute(async (req, res) => {
    const result = await store.withUsers([req.player.id], async () => {
      const user = await prepare(req.player);
      const at = now();
      const sync = user.sync || (user.sync = {});
      const arrive = MineMap.settleArrival(sync.mineMap, at);
      sync.mineMap = arrive.map;
      const baseInfo = baseOf(user, at);
      return {
        fleet: fleetViewOf(user, at),
        daily: { day: dayKey(at), cap: MACHINE_DAILY_CAP },
        map: {
          base: baseInfo.base, baseOre: baseInfo.ore, level: baseInfo.level, levelBonusPct: baseInfo.levelBonusPct,
          traveling: arrive.map.travel ? { to: arrive.map.travel.to, arrivesInSeconds: arrive.waitSeconds } : null,
        },
      };
    });
    res.json(result);
  }));

  app.post('/api/mine-machines/claim', requireAuth, rateLimit('mine-machines-claim', 30), asyncRoute(async (req, res) => {
    const result = await store.withUsers([req.player.id], async () => {
      const user = await prepare(req.player);
      const at = now();
      const sync = user.sync || (user.sync = {});
      // تطبيع مرة واحدة: السجل المخزَّن قد يأتي من إصدارة أقدم، والمطوّع يسقط التالف ويوحّد الأشكال
      const fleet = MM.normalizeFleet(sync.machineFleet, at);
      sync.machineFleet = fleet;
      // منجم مترابط (المرحلة 6): تسوية وصول القافلة قبل الدفع — والساعات تستأنف من لحظة الوصول
      const prevMap = MineMap.normalizeMap(sync.mineMap, at);
      const arrive = MineMap.settleArrival(prevMap, at);
      sync.mineMap = arrive.map;
      if (arrive.map.travel) {
        return { status: 409, error: 'الآلات متوقفة — القافلة في طريقها إلى منجم آخر', travelSeconds: arrive.waitSeconds, fleet: fleetViewOf(user, at) };
      }
      if (arrive.arrived && prevMap.travel) {
        // توقف حقيقي أثناء الرحلة: لا دورات تتراكم على الطريق
        const gate = prevMap.travel.arrivesAt;
        for (const machine of fleet) machine.lastRunAt = Math.max(machine.lastRunAt, gate);
      }
      const baseInfo = baseOf(user, at);
      if (!fleet.length) return { status: 409, error: 'لا توجد آلات في الساحة بعد — اشترِ أول آلة من اللوحة' };
      // المرحلة 5: آلات الاستخراج فقط تدفع خاماً — وآلات السلسلة تساهم في نبضات الخط
      const producers = fleet.filter((m) => MM.isProducer(m.type));
      if (!producers.length) return { status: 409, error: 'آلات الساحة كلها على خط الإنتاج — لا استخراج هنا؛ استلم السلسلة من لوحة الخط', fleet: fleetViewOf(user, at) };
      const roster = MW.normalizeRoster(sync.workers, at, Rules.MINES.length);
      const day = dayKey(at);
      if (sync.machineDay !== day) { sync.machineDay = day; sync.machineProduced = 0; }
      let producedToday = Math.max(0, Math.floor(Number(sync.machineProduced) || 0));
      // خام الاستخراج يصبّ في حفرة خط الإنتاج (pit) — الجمع والنقل والمعالجة على السلسلة
      const prod = MP.normalizeProd(sync.prod, at);
      const entries = [];
      const ledger = [];
      const grownWorkers = new Map(); // xp الميكانيكي/المشغّل المرتبطين تُكتب مرة واحدة لكل عامل
      let due = 0; let total = 0; let brokenCount = 0;
      for (const machine of producers) {
        if (machine.condition <= WEAR_BREAK) { brokenCount++; continue; }   // المعطلة لا تنتج ولا تتآكل أكثر
        const elapsed = Math.max(0, at - machine.lastRunAt);
        const intervals = Math.min(MAX_CLAIM_INTERVALS, Math.floor(elapsed / MACHINE_INTERVAL_MS));
        if (intervals < 1) { const wait = Math.max(1, Math.ceil((MACHINE_INTERVAL_MS - elapsed) / 1000)); due = due ? Math.min(due, wait) : wait; continue; }
        const type = MM.machineById(machine.type);
        // تعزيز مضاعف: مشغّلو الآلة (+10%/مستوى) × مكافأة مستوى منجم القاعدة (المرحلة 6) — تقريب واحد في runCycles
        const boost = operatorBoost(fleet, roster, machine.id) * baseInfo.boost;
        const maint = mechanicWear(type, machine.id, roster);
        const run = MM.runCycles(machine, intervals, { boost, wearDelta: maint.wearDelta });
        machine.claimSeq = (Number(machine.claimSeq) || 0) + 1;
        // العطل يصفّر المؤقّت (لا رصيد للفترة المعطلة)، والدورات السليمة تُستهلك كاملة حتى عند بلوغ السقف
        machine.lastRunAt = run.broken ? at : machine.lastRunAt + run.ran * MACHINE_INTERVAL_MS;
        const grown = MM.applyProduction(machine, run.ore, run.ran, run.condition);
        if (!grown) continue;
        const index = fleet.indexOf(machine);
        if (index >= 0) fleet[index] = grown;
        // خبرة الميكانيكي/المشغّل المرتبطين: دورتان بالخبرة لكل دورة إنتاج (نفس منحنى عمال الخط)
        for (const w of roster) {
          if (!w || (w.role !== 'mechanic' && w.role !== 'operator') || w.machine !== machine.id) continue;
          const gain = MP.chainXpFor(MW.skillOf(w.level), run.ran);
          const prev = grownWorkers.get(w.id);
          const totalGain = (prev ? prev.gain : 0) + gain;
          // التطبيق دائماً على الأصل w بالمجموع التراكمي (لا فوق نتيجة سابقة)
          const merged = MW.applyXp(w, totalGain);
          if (merged) grownWorkers.set(w.id, { worker: merged.worker, gain: totalGain });
        }
        const room = Math.max(0, MACHINE_DAILY_CAP - producedToday);
        const amount = Math.min(run.ore, room);
        if (amount <= 0) continue; // السقف اكتمل: الاستهلاك (تآكل + مؤقّت) محفوظ أعلاه ولا خام يُضاف
        const ore = baseInfo.ore; // خام منجم القاعدة الشائع (المرحلة 6): ينتقل مع القافلة
        prod.pit[ore] = Math.max(0, Number(prod.pit[ore]) || 0) + amount;
        producedToday += amount; total += amount;
        entries.push({ id: grown.id, type: grown.type, serial: grown.serial, ore, amount, level: grown.level, condition: grown.condition, broken: grown.condition <= WEAR_BREAK });
        ledger.push({
          session: `mine-machines:${grown.id}`, seq: machine.claimSeq, kind: 'mine_machines_production',
          goldDelta: 0, at, detail: { id: grown.id, type: grown.type, ore, amount, level: grown.level, condition: grown.condition, dailyProduced: producedToday, to: 'pit' },
        });
      }
      sync.prod = prod;
      if (grownWorkers.size) {
        for (const [id, g] of grownWorkers) {
          const index = roster.findIndex((w) => w && w.id === id);
          if (index >= 0) roster[index] = g.worker;
        }
        sync.workers = roster;
      }
      if (!entries.length) {
        if (brokenCount === producers.length) return { status: 409, error: 'كل آلات الاستخراج معطلة — صلّحها من لوحة الساحة', fleet: fleetViewOf(user, at) };
        if (due) return { status: 409, error: 'لم تكتمل دورة إنتاج جديدة بعد', waitSeconds: due, fleet: fleetViewOf(user, at) };
        // السقف اكتمل: الدورات استُهلكت فعلياً — احفظ الاستهلاك وإلا أعيد حسابه مع كل مطالبة
        sync.machineProduced = producedToday;
        user.revision++; user.updatedAt = at;
        await store.putUser(user);
        return { status: 409, error: 'سقف إنتاج الآلات اليومي اكتمل — يتجدّد منتصف الليل UTC', daily: { day, produced: producedToday, cap: MACHINE_DAILY_CAP } };
      }
      sync.machineProduced = producedToday;
      if (ledger.length) await store.appendLedger(user.id, ledger);
      user.revision++; user.updatedAt = at;
      await store.putUser(user);
      return { produced: total, ore: baseInfo.ore, base: baseInfo.base, level: baseInfo.level, levelBonusPct: baseInfo.levelBonusPct, entries, daily: { day, produced: producedToday, cap: MACHINE_DAILY_CAP }, fleet: fleetViewOf(user, at) };
    });
    if (result.status) return res.status(result.status).json(result);
    res.json(result);
  }));
}

module.exports = { mountMineMachines, fleetViewOf, MACHINE_INTERVAL_MS, MACHINE_DAILY_CAP, MAX_CLAIM_INTERVALS, WEAR_BREAK };