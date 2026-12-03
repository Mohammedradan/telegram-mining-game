/* خط الإنتاج (المرحلة 5): واجهة REST للسلسلة الكاملة — الخادم وحده يحاسب نبضات الوصل الثلاث
   (جمع/نقل/معالجة) ويحرّك المخزون pit → staging → store → ingots ويآكل آلات السلسلة بالحمولة.
   بنفس عقدة mine-workers-api.js: store.withUsers + prepare + putUser + appendLedger، وتراكم
   دورات محدود (MAX_CHAIN_CYCLES) والدورات المكتملة تُستهلك حتى لو جفّ المخزون (منع التخزين).
   الاستخدام (بيع السبائك sell_prod / تسليم الخام ship_raw) عملية applyOps في server.js.
   الاستخراج (عمال/آلات الاستخراج) يصبّ في الحفرة عبر واجهتيه — هذا الملف قلب السلسلة وعرضها. */
const Rules = require('./public/platform-rules');
const MW = require('./public/mine-workers');
const MM = require('./public/mine-machines');
const MP = require('./public/mine-production');

function chainContext(user, at) {
  const sync = user.sync || (user.sync = {});
  const fleet = MM.normalizeFleet(sync.machineFleet, at);
  const roster = MW.normalizeRoster(sync.workers, at, Rules.MINES.length);
  // مساهمة عمال الخط: كل ناقل/معالج موظّف يسرّع وصلته (بلا إسناد — العمل على الخط)
  let transport = 0; let process = 0;
  for (const w of roster) {
    if (!w) continue;
    if (w.role === 'transporter') transport += MW.yieldOf(w);
    if (w.role === 'processor') process += MW.yieldOf(w);
  }
  const prices = {};
  for (const [ore, meta] of Object.entries(Rules.ORES)) prices[ore] = meta.price;
  return {
    fleet, roster,
    ctx: {
      oreOrder: Object.keys(Rules.ORES),
      prices,
      staff: { transport, process },
      wearOf: (typeId) => { const t = MM.machineById(typeId); return t ? t.wear : 3; },
      skillOf: (w) => MW.skillOf(w && w.level),
      mechSumOf: (machineId) => {
        let sum = 0;
        for (const w of roster) if (w && w.role === 'mechanic' && w.machine === machineId) sum += Math.max(1, Math.floor(Number(w.level) || 1));
        return sum;
      },
    },
  };
}

function chainViewOf(user, at) {
  const { fleet, ctx } = chainContext(user, at);
  const sync = user.sync || {};
  return MP.chainView(sync.prod, fleet, null, at, ctx);
}

function mountMineProduction({ app, store, requireAuth, rateLimit, asyncRoute, prepare, now = Date.now }) {
  app.get('/api/mine-production/status', requireAuth, rateLimit('mine-production-status', 60), asyncRoute(async (req, res) => {
    const result = await store.withUsers([req.player.id], async () => {
      const user = await prepare(req.player);
      const at = now();
      return { chain: chainViewOf(user, at) };
    });
    res.json(result);
  }));

  app.post('/api/mine-production/claim', requireAuth, rateLimit('mine-production-claim', 30), asyncRoute(async (req, res) => {
    const result = await store.withUsers([req.player.id], async () => {
      const user = await prepare(req.player);
      const at = now();
      const sync = user.sync || (user.sync = {});
      const { fleet, roster, ctx } = chainContext(user, at);
      // تهيئة أولية: مؤقّتات السلسلة تبدأ من أول لمس للسلسلة (لا إنتاج من العدم)
      if (!sync.prod || typeof sync.prod !== 'object') {
        sync.prod = MP.normalizeProd(null, at);
        user.revision++; user.updatedAt = at;
        await store.putUser(user);
        return { status: 409, error: 'خط الإنتاج لم يبدأ بعد — استخرج الخام أولاً (معدّنون أو آلات استخراج)', chain: chainViewOf(user, at) };
      }
      const settled = MP.settleChain(sync.prod, fleet, roster, at, ctx);
      if (!settled.changed) {
        const wait = Math.max(1, Number(settled.dueSeconds) || 1);
        return { status: 409, error: 'لم تكتمل دورة على خط الإنتاج بعد', waitSeconds: wait, chain: chainViewOf(user, at) };
      }
      sync.prod = { ...settled.prod, seq: settled.prod.seq + 1 };
      sync.machineFleet = settled.fleet;
      sync.workers = settled.workers;
      const entries = [{
        session: 'mine-production:chain', seq: sync.prod.seq, kind: 'mine_production',
        goldDelta: 0, at,
        detail: { cycles: settled.cycles, moved: settled.moved, refined: settled.refined, byOre: settled.byOre, storeCap: MP.storeCap(fleet) },
      }];
      await store.appendLedger(user.id, entries);
      user.revision++; user.updatedAt = at;
      await store.putUser(user);
      return {
        cycles: settled.cycles, moved: settled.moved, refined: settled.refined, byOre: settled.byOre,
        chain: chainViewOf(user, at),
      };
    });
    if (result.status) return res.status(result.status).json(result);
    res.json(result);
  }));
}

module.exports = { mountMineProduction, chainViewOf, chainContext };