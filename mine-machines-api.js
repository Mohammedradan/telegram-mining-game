/* آلات المنجم (المرحلة 4): واجهة REST إنتاج الساحة — الخادم وحده يحسب الوقت والتآكل والخام ويضيفها للمحفظة.
   بنفس عقدة mine-workers-api.js: store.withUsers + prepare + putUser + appendLedger بتسلسل لكل آلة،
   وسقف يومي مشترك، واستهلاك الدورات المكتملة حتى عند بلوغ السقف (منع تخزين الإنتاج).
   الشراء والترقية والصيانة عمليات applyOps في server.js (ذهب + منع تكرار جاهز في خط العمليات) — هذا الملف إنتاج وعرض.
   الآلات تعمل في منجم البيت (حجر → نحاس)؛ إسناد الآلات لمناجم معيّنة وسلسلة الإنتاج الكاملة المرحلة 5. */
const Rules = require('./public/platform-rules');
const MM = require('./public/mine-machines');

const { MACHINE_INTERVAL_MS, MACHINE_DAILY_CAP, MAX_CLAIM_INTERVALS, WEAR_BREAK } = MM;

function dayKey(at) { return MM.dayKey(at); }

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
      return { fleet: fleetViewOf(user, at), daily: { day: dayKey(at), cap: MACHINE_DAILY_CAP } };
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
      if (!fleet.length) return { status: 409, error: 'لا توجد آلات في الساحة بعد — اشترِ أول آلة من اللوحة' };
      const day = dayKey(at);
      if (sync.machineDay !== day) { sync.machineDay = day; sync.machineProduced = 0; }
      let producedToday = Math.max(0, Math.floor(Number(sync.machineProduced) || 0));
      const wallet = user.state.ores || (user.state.ores = {});
      const ore = Rules.MINES[0].tier.common; // منجم البيت: نحاس دائماً في المرحلة 4
      const entries = [];
      const ledger = [];
      let due = 0; let total = 0; let brokenCount = 0;
      for (const machine of fleet) {
        if (machine.condition <= WEAR_BREAK) { brokenCount++; continue; }   // المعطلة لا تنتج ولا تتآكل أكثر
        const elapsed = Math.max(0, at - machine.lastRunAt);
        const intervals = Math.min(MAX_CLAIM_INTERVALS, Math.floor(elapsed / MACHINE_INTERVAL_MS));
        if (intervals < 1) { const wait = Math.max(1, Math.ceil((MACHINE_INTERVAL_MS - elapsed) / 1000)); due = due ? Math.min(due, wait) : wait; continue; }
        const run = MM.runCycles(machine, intervals);
        machine.claimSeq = (Number(machine.claimSeq) || 0) + 1;
        // العطل يصفّر المؤقّت (لا رصيد للفترة المعطلة)، والدورات السليمة تُستهلك كاملة حتى عند بلوغ السقف
        machine.lastRunAt = run.broken ? at : machine.lastRunAt + run.ran * MACHINE_INTERVAL_MS;
        const grown = MM.applyProduction(machine, run.ore, run.ran);
        if (!grown) continue;
        const index = fleet.indexOf(machine);
        if (index >= 0) fleet[index] = grown;
        const room = Math.max(0, MACHINE_DAILY_CAP - producedToday);
        const amount = Math.min(run.ore, room);
        if (amount <= 0) continue; // السقف اكتمل: الاستهلاك (تآكل + مؤقّت) محفوظ أعلاه ولا خام يُضاف
        wallet[ore] = Math.max(0, Number(wallet[ore]) || 0) + amount;
        producedToday += amount; total += amount;
        entries.push({ id: grown.id, type: grown.type, serial: grown.serial, ore, amount, level: grown.level, condition: grown.condition, broken: grown.condition <= WEAR_BREAK });
        ledger.push({
          session: `mine-machines:${grown.id}`, seq: machine.claimSeq, kind: 'mine_machines_production',
          goldDelta: 0, at, detail: { id: grown.id, type: grown.type, ore, amount, level: grown.level, condition: grown.condition, dailyProduced: producedToday },
        });
      }
      if (!entries.length) {
        if (brokenCount === fleet.length) return { status: 409, error: 'كل آلات الساحة معطلة — صلّحها من لوحة الساحة', fleet: fleetViewOf(user, at) };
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
      return { produced: total, ore, entries, daily: { day, produced: producedToday, cap: MACHINE_DAILY_CAP }, fleet: fleetViewOf(user, at) };
    });
    if (result.status) return res.status(result.status).json(result);
    res.json(result);
  }));
}

module.exports = { mountMineMachines, fleetViewOf, MACHINE_INTERVAL_MS, MACHINE_DAILY_CAP, MAX_CLAIM_INTERVALS, WEAR_BREAK };