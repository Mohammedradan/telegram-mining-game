/* مناجم مترابطة (المرحلة 6): واجهة REST لعرض الخريطة — الخادم وحده يحسم الفتح
   (PlatformRules.mineStatus: فوز في المنجم السابق + حد المعدات) ويحسب المستوى والطاقم
   وزمن القافلة. السفر نفسه عملية مزامنة (travel_mine) في server.js لسجلّه وتكراره،
   والوصول يُسوّى كسولاً هنا أيضاً (settleArrival) كي تظهر القاعدة الجديدة في أول سحب.
   بنفس عقدة mine-production-api.js: store.withUsers + prepare + putUser. */
const Rules = require('./public/platform-rules');
const MW = require('./public/mine-workers');
const MineMap = require('./public/mine-map');

// بيانات الخريطة كما تراها اللوحة: المناجم الستة + أحوال الفتح الخادمية + التدرج + الطاقم
function mapDataOf(user, at) {
  const sync = user.sync || (user.sync = {});
  const loadout = Rules.normalizeLoadout(user.state && user.state.equipment);
  const statuses = Rules.MINES.map((_mine, zone) => Rules.mineStatus(zone, user.state && user.state.mines, loadout));
  const wins = Array.isArray(user.state && user.state.mines && user.state.mines.wins) ? user.state.mines.wins : [];
  const roster = MW.normalizeRoster(sync.workers, at, Rules.MINES.length);
  const settled = MineMap.settleArrival(sync.mineMap, at);
  sync.mineMap = settled.map;
  const view = MineMap.mapView({
    mines: Rules.MINES,
    statuses,
    wins,
    workers: roster,
    map: settled.map,
    at,
  });
  // إثراء عرضي: اسم الخام العربي من جدول المنصّة — اللوحة لا تنسخ الأسماء
  const oreName = (ore) => (Rules.ORES && Rules.ORES[ore] && Rules.ORES[ore].name) || ore;
  view.baseOreName = oreName(view.baseOre);
  for (const mine of view.mines) mine.oreName = oreName(mine.ore);
  return view;
}

function mountMineMap({ app, store, requireAuth, rateLimit, asyncRoute, prepare, now = Date.now }) {
  app.get('/api/mine-map/status', requireAuth, rateLimit('mine-map-status', 60), asyncRoute(async (req, res) => {
    const result = await store.withUsers([req.player.id], async () => {
      const user = await prepare(req.player);
      const at = now();
      const sync = user.sync || (user.sync = {});
      // تسوية الوصول قبل العرض — والحفظ عند الانتقال فقط (لا كتابة على كل سحب)
      const settled = MineMap.settleArrival(MineMap.normalizeMap(sync.mineMap, at), at);
      sync.mineMap = settled.map;
      if (settled.arrived) await store.putUser(user);
      return { map: mapDataOf(user, at) };
    });
    res.json(result);
  }));
}

module.exports = { mountMineMap, mapDataOf };