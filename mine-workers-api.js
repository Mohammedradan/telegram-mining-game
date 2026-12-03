/* عمال المنجم (المرحلة 3): واجهة REST إنتاج العمال — الخادم وحده يحسب الوقت والخام ويضيفها للمحفظة.
   بنفس عقدة mine-machinery-api.js: store.withUsers + prepare + putUser + appendLedger بتسلسل لكل عامل،
   وسقف يومي مشترك، واستهلاك الدورات المكتملة حتى عند بلوغ السقف (منع تخزين الإنتاج).
   التوظيف والإسناد عملية applyOps في server.js (ذهب + منع تكرار جاهز في خط العمليات) — هذا الملف إنتاج وعرض. */
const Rules = require('./public/platform-rules');
const MW = require('./public/mine-workers');

const { WORKER_INTERVAL_MS, WORKER_DAILY_CAP, MAX_CLAIM_INTERVALS, MAX_WORKERS } = MW;

function dayKey(at) { return MW.dayKey(at); }

function unlockedZones(user) {
  const loadout = Rules.normalizeLoadout(user.state.equipment);
  return Rules.MINES.map((_mine, zone) => !!Rules.mineStatus(zone, user.state.mines, loadout).unlocked);
}

function rosterOf(sync) {
  return Array.isArray(sync.workers) ? sync.workers : (sync.workers = []);
}

function statusView(user, at) {
  const sync = user.sync || {};
  const day = dayKey(at);
  const producedToday = sync.workersDay === day ? Math.max(0, Math.floor(Number(sync.workersProduced) || 0)) : 0;
  return MW.rosterView(rosterOf(sync), at, {
    gold: Math.max(0, Math.floor(Number(user.state.gold) || 0)),
    unlocked: unlockedZones(user),
    day, producedToday,
  });
}

function mountMineWorkers({ app, store, requireAuth, rateLimit, asyncRoute, prepare, now = Date.now }) {
  app.get('/api/mine-workers/status', requireAuth, rateLimit('mine-workers-status', 60), asyncRoute(async (req, res) => {
    const result = await store.withUsers([req.player.id], async () => {
      const user = await prepare(req.player);
      const at = now();
      return {
        roster: statusView(user, at),
        daily: { day: dayKey(at), cap: WORKER_DAILY_CAP },
        zones: Rules.MINES.map((mine, zone) => ({ id: zone, name: mine.name, unlocked: unlockedZones(user)[zone] })),
      };
    });
    res.json(result);
  }));

  app.post('/api/mine-workers/claim', requireAuth, rateLimit('mine-workers-claim', 30), asyncRoute(async (req, res) => {
    const result = await store.withUsers([req.player.id], async () => {
      const user = await prepare(req.player);
      const at = now();
      const sync = user.sync || (user.sync = {});
      // تطبيع مرة واحدة: السجل المخزَّن قد يأتي من إصدارة أقدم، والمطوّع يسقط التالف ويوحّد الأشكال
      const roster = MW.normalizeRoster(sync.workers, at, Rules.MINES.length);
      sync.workers = roster;
      const assigned = roster.filter((w) => w.zone !== null && w.zone !== undefined);
      if (!assigned.length) return { status: 409, error: 'لا يوجد عمال مكلّفون بمناجم بعد' };
      const unlocked = unlockedZones(user);
      const day = dayKey(at);
      if (sync.workersDay !== day) { sync.workersDay = day; sync.workersProduced = 0; }
      let producedToday = Math.max(0, Math.floor(Number(sync.workersProduced) || 0));
      const wallet = user.state.ores || (user.state.ores = {});
      const entries = [];
      const ledger = [];
      let due = 0; let total = 0; let locked = 0;
      for (const worker of roster) {
        if (worker.zone === null || worker.zone === undefined) continue;
        if (!unlocked[worker.zone]) { locked++; continue; }         // إسناد إلى منجم مقفل لا ينتج (ويظهر locked في اللوحة)
        const elapsed = Math.max(0, at - worker.lastWorkAt);
        const intervals = Math.min(MAX_CLAIM_INTERVALS, Math.floor(elapsed / WORKER_INTERVAL_MS));
        if (intervals < 1) { const wait = Math.max(1, Math.ceil((WORKER_INTERVAL_MS - elapsed) / 1000)); due = due ? Math.min(due, wait) : wait; continue; }
        const room = Math.max(0, WORKER_DAILY_CAP - producedToday);
        const amount = Math.min(intervals * MW.yieldOf(worker), room);
        // استهلاك كل الدورات المكتملة حتى عند بلوغ السقف: لا تخزين إنتاج لوقت لاحق (نمط الوردية القائم)
        worker.lastWorkAt += intervals * WORKER_INTERVAL_MS;
        worker.claimSeq = (Number(worker.claimSeq) || 0) + 1;
        if (amount <= 0) continue;
        const mine = Rules.MINES[worker.zone];
        const ore = mine.tier.common;
        const grown = MW.applyProduction(worker, amount);
        if (!grown) continue;
        const index = roster.indexOf(worker);
        if (index >= 0) roster[index] = grown.worker;
        wallet[ore] = Math.max(0, Number(wallet[ore]) || 0) + amount;
        producedToday += amount; total += amount;
        entries.push({ id: grown.worker.id, role: grown.worker.role, name: grown.worker.name, ore, amount, level: grown.worker.level, leveled: grown.leveled });
        ledger.push({
          session: `mine-workers:${grown.worker.id}`, seq: worker.claimSeq, kind: 'mine_workers_production',
          goldDelta: 0, at, detail: { id: grown.worker.id, role: grown.worker.role, zone: worker.zone, ore, amount, level: grown.worker.level, dailyProduced: producedToday },
        });
      }
      if (!entries.length) {
        if (due) return { status: 409, error: 'لم تكتمل دورة إنتاج جديدة بعد', waitSeconds: due, roster: statusView(user, at) };
        if (locked) return { status: 409, error: 'إسنادات العمال في مناجم مقفلة — أعد إسنادهم لمناجم مفتوحة', roster: statusView(user, at) };
        // السقف اكتمل: الدورات استُهلكت فعلياً — احفظ الاستهلاك وإلا أعيد حسابه مع كل مطالبة
        const cap = await (async () => {
          sync.workersProduced = producedToday;
          user.revision++; user.updatedAt = at;
          await store.putUser(user);
          return { day, produced: producedToday, cap: WORKER_DAILY_CAP };
        })();
        return { status: 409, error: 'سقف إنتاج العمال اليومي اكتمل — يتجدّد منتصف الليل UTC', daily: cap };
      }
      sync.workersProduced = producedToday;
      if (ledger.length) await store.appendLedger(user.id, ledger);
      user.revision++; user.updatedAt = at;
      await store.putUser(user);
      return { produced: total, entries, daily: { day, produced: producedToday, cap: WORKER_DAILY_CAP }, roster: statusView(user, at) };
    });
    if (result.status) return res.status(result.status).json(result);
    res.json(result);
  }));
}

module.exports = { mountMineWorkers, statusView, WORKER_INTERVAL_MS, WORKER_DAILY_CAP, MAX_CLAIM_INTERVALS, MAX_WORKERS };
