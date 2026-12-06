/* مشهد عالم المنجم الحي (المرحلة 1): طبقة عرض بحتة تُركّب داخل ساحة التعدين (#ck-world)
   وترسم مقطع المنجم الرأسي — مدخل على السطح، ممر علوي، منطقة استخراج بجبهة حفر،
   بئر عميقة معتمّة، مصعد وسلّم يربطون المستويات، عمال وآلات وخامات تتحرك حسب الحالة.
   كل الحركة بالـCSS (transform/opacity) بلا حلقة rAF خاصة، وتتوقف عند إخفاء التبويب
   أو تقليل الحركة أو الجودة المنخفضة. لا ذهب ولا طاقة ولا خادم ولا حفظ من هذا الملف:
   الخطة تأتي من MineHubWorld.deriveWorldState والحالة الحقيقية فقط. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.MineHubScene = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var PULSE_BREAK_MS = 780;

  // القالب الثابت للطبقة: عناصر قليلة مرسومة بتدرجات CSS (بلا صور ولا كانفاس)
  function template() {
    return '' +
      '<div class="mhw-sky" aria-hidden="true">' +
        '<i class="mhw-mountain mhw-mountain-back"></i>' +
        '<i class="mhw-mountain mhw-mountain-front"></i>' +
        '<div class="mhw-portal">' +
          '<i class="mhw-portal-mouth"></i>' +
          '<i class="mhw-portal-frame"></i>' +
          '<i class="mhw-headframe"><b></b><span></span><em></em></i>' +
          '<i class="mhw-portal-lamp"></i>' +
          '<b class="mhw-portal-sign" data-depth-for="surface">مدخل المنجم · 0 م</b>' +
        '</div>' +
        '<div class="mhw-yard-rail"><i></i></div>' +
        '<span class="mhw-cart mhw-cart-yard"><i></i></span>' +
      '</div>' +
      '<i class="mhw-strata mhw-strata-a" aria-hidden="true"></i>' +
      '<i class="mhw-strata mhw-strata-b" aria-hidden="true"></i>' +
      '<div class="mhw-level mhw-level-upper" aria-hidden="true">' +
        '<i class="mhw-tunnel-wall"></i>' +
        '<i class="mhw-lamp mhw-lamp-a"></i><i class="mhw-lamp mhw-lamp-b"></i>' +
        '<div class="mhw-rail mhw-rail-upper"><i></i></div>' +
        '<i class="mhw-ladder mhw-ladder-upper"></i>' +
        '<b class="mhw-depth-sign" data-depth-for="upper">الممر العلوي</b>' +
        '<span class="mhw-worker mhw-worker-a"><i></i><b></b><u></u></span>' +
      '</div>' +
      '<div class="mhw-level mhw-level-main" aria-hidden="true">' +
        '<i class="mhw-tunnel-wall"></i>' +
        '<div class="mhw-face">' +
          '<i class="mhw-face-recess"></i>' +
          '<i class="mhw-face-vein mhw-face-vein-a"></i>' +
          '<i class="mhw-face-vein mhw-face-vein-b"></i>' +
          '<i class="mhw-face-beam mhw-face-beam-a"></i>' +
          '<i class="mhw-face-beam mhw-face-beam-b"></i>' +
          '<i class="mhw-face-lamp"></i>' +
        '</div>' +
        '<div class="mhw-rail mhw-rail-main"><i></i></div>' +
        '<span class="mhw-cart mhw-cart-run"><i></i></span>' +
        '<i class="mhw-drill-rig"><b></b><span></span><em></em></i>' +
        '<i class="mhw-conveyor"><b></b><span></span></i>' +
        '<i class="mhw-storage"><b></b><b></b></i>' +
        '<i class="mhw-lamp mhw-lamp-c"></i>' +
        '<i class="mhw-lamp mhw-lamp-d"></i>' +
        '<i class="mhw-ladder mhw-ladder-lower"></i>' +
        '<span class="mhw-worker mhw-worker-b"><i></i><b></b><u></u></span>' +
        '<span class="mhw-worker mhw-worker-c"><i></i><b></b><u></u></span>' +
        '<span class="mhw-robot"><i></i></span>' +
        '<b class="mhw-depth-sign" data-depth-for="main">منطقة الاستخراج</b>' +
        '<i class="mhw-steam mhw-steam-a"></i><i class="mhw-steam mhw-steam-b"></i>' +
      '</div>' +
      '<div class="mhw-level mhw-level-deep" aria-hidden="true">' +
        '<i class="mhw-shaft-wall"></i>' +
        '<i class="mhw-deep-barrier"></i>' +
        '<b class="mhw-lock-sign">البئر العميقة · خلف حاجز الاستكشاف</b>' +
      '</div>' +
      '<div class="mhw-shaft" aria-hidden="true">' +
        '<i class="mhw-shaft-cable"></i>' +
        '<span class="mhw-cage"><i></i><b></b></span>' +
      '</div>' +
      '<div class="mhw-dust" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
      '<i class="mhw-vignette" aria-hidden="true"></i>';
  }

  function num(v, d) { var n = Number(v); return Number.isFinite(n) ? n : d; }

  function create(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var doc = opts.document || (root && root.document) || null;
    // المؤقتات قابلة للحقن في الاختبارات؛ في المتصفح تأخذ مؤقتات الصفحة
    var setTimer = opts.setTimeout || (root && root.setTimeout) || null;
    var clearTimer = opts.clearTimeout || (root && root.clearTimeout) || null;
    var api = {
      mounted: false,
      root: null,
      lastPlan: null,
      mount: mount,
      update: update,
      pulse: pulse,
      setLive: setLive,
      setClimb: setClimb,
      dispose: dispose,
      snapshot: snapshot,
    };
    var pulseTimer = null, pulseClearTimer = null;

    function mount(container) {
      var host = container || (doc && doc.getElementById ? doc.getElementById('ck-world') : null);
      if (api.mounted || !host || typeof host.insertBefore !== 'function' || !doc || typeof doc.createElement !== 'function') return null;
      if (host.querySelector && host.querySelector('.mhw-scene')) return null; // مرة واحدة
      var el = doc.createElement('div');
      el.className = 'mhw-scene';
      el.setAttribute('aria-hidden', 'true');
      if (el.setAttribute) el.setAttribute('data-live', '1');
      el.innerHTML = template();
      host.insertBefore(el, host.firstChild || null);
      api.root = el;
      api.mounted = true;
      return el;
    }

    function signText(level) {
      if (!level) return '';
      return level.label + ' · ' + level.depth;
    }

    function update(plan) {
      if (!api.mounted || !api.root || !plan || typeof plan !== 'object') return false;
      var el = api.root;
      var ds = el.dataset || (el.dataset = {});
      var levels = Array.isArray(plan.levels) ? plan.levels : [];
      var byId = {};
      for (var i = 0; i < levels.length; i++) byId[levels[i] && levels[i].id] = levels[i];
      var machines = plan.machines || {};
      var crew = plan.crew || {};
      var fx = plan.fx || {};
      ds.mine = String((plan.mine && plan.mine.id) || 'stone');
      ds.floor = plan.floor === 'upper' ? 'upper' : 'lower';
      ds.cage = plan.floor === 'upper' ? 'upper' : 'lower'; // قفص المصعد يستقر في طابق المنجم الفعلي (انتقال CSS، بلا حلقة)
      ds.mode = plan.mode === 'overland' ? 'overland' : 'mine';
      ds.quality = plan.quality === 'low' ? 'low' : 'high';
      ds.motion = plan.motion === false ? 'off' : 'on';
      ds.drill = machines.drill ? 'on' : 'off';
      ds.conveyor = machines.conveyor ? 'on' : 'off';
      ds.worker = machines.worker ? 'assigned' : 'idle';
      ds.shift = machines.shiftActive ? 'on' : 'off';
      // العالم الحي: الشخصيات المشتقة من الطاقم تُظهر نفسها حتى لو كان بعضها خاملاً — وإلا
      // اختفت شخصية الميكانيكي المنتظر لأن عدّاد المؤسَّدين وحده يقرر الظهور (خطأ سابق).
      var figuresList = Array.isArray(plan.figures) ? plan.figures : [];
      ds.workers = String(Math.max(0, num(crew.workers, 0), figuresList.length));
      ds.robot = crew.robot ? '1' : '0';
      // ساحة الآلات (المرحلة 4): 0..3 آلات عاملة — CSS يشعل العتاد تدريجياً بلا عناصر جديدة
      ds.fleet = String(Math.max(0, Math.min(3, num(plan.fleet, 0))));
      ds.fxDust = fx.dust ? '1' : '0';
      ds.fxSparks = fx.sparks ? '1' : '0';
      ds.fxSteam = fx.steam ? '1' : '0';
      ds.fxSmoke = fx.smoke ? '1' : '0';
      ds.fxCart = fx.cart ? '1' : '0';
      // العالم الحي: هوية كل شخصية مرئية (دور/حالة/مستوى) + حالة الساحة + مرحلة السلسلة
      var figures = figuresList;
      var workerCount = Math.max(0, num(crew.workers, 0));
      var figKeys = ['a', 'b', 'c'];
      for (var fi = 0; fi < figKeys.length; fi++) {
        var fig = figures[fi] || null;
        var legacyWorking = workerCount > fi;
        ds['role' + figKeys[fi]] = fig ? String(fig.role || 'miner') : 'miner';
        ds['status' + figKeys[fi]] = fig ? (fig.status === 'working' ? 'working' : 'idle') : (legacyWorking ? 'working' : 'idle');
        ds['level' + figKeys[fi]] = String(fig ? Math.max(1, Math.min(10, num(fig.level, 1))) : 1);
      }
      // مسار العمل: اتجاه الحركة ووجود الحمولة لكل شخصية (من routes المشتقة من الحالة)
      var routes = Array.isArray(plan.routes) ? plan.routes : [];
      for (var ri = 0; ri < figKeys.length; ri++) {
        var route = routes[ri] || null;
        ds['move' + figKeys[ri]] = route && route.moving ? '1' : '0';
        ds['carry' + figKeys[ri]] = route && route.carries ? '1' : '0';
        ds['post' + figKeys[ri]] = route ? String(route.from || 'face') : 'face';
      }
      var fleetDetail = plan.fleetDetail && typeof plan.fleetDetail === 'object' ? plan.fleetDetail : {};
      ds.fleetWorking = String(Math.max(0, Math.min(6, num(fleetDetail.working, num(plan.fleet, 0)))));
      ds.fleetBroken = String(Math.max(0, Math.min(6, num(fleetDetail.broken, 0))));
      var chain = plan.chain && typeof plan.chain === 'object' ? plan.chain : {};
      ds.chain = String(chain.stage || 'empty');
      ds.chainActive = chain.active ? '1' : '0';
      // لوحات الأعماق تتبع المنجم الحالي (نص فقط — لا حالة لعبة)
      if (el.querySelectorAll) {
        var signs = el.querySelectorAll('[data-depth-for]');
        for (var s = 0; s < signs.length; s++) {
          var node = signs[s];
          var level = byId[node.getAttribute ? node.getAttribute('data-depth-for') : null];
          var text = signText(level);
          if (text && node.textContent !== undefined) node.textContent = text;
        }
      }
      api.lastPlan = plan;
      return true;
    }

    function pulse(kind) {
      if (!api.mounted || !api.root) return false;
      var el = api.root;
      var ds = el.dataset;
      var key = kind === 'arrival' || kind === 'climb' ? kind : 'break';
      if (pulseTimer != null && clearTimer) { clearTimer(pulseTimer); pulseTimer = null; }
      if (pulseClearTimer != null && clearTimer) { clearTimer(pulseClearTimer); pulseClearTimer = null; }
      var fire = function () {
        pulseTimer = null;
        ds.pulse = key;
        if (setTimer) pulseClearTimer = setTimer(function () { pulseClearTimer = null; ds.pulse = ''; }, PULSE_BREAK_MS);
      };
      if (setTimer) { ds.pulse = ''; pulseTimer = setTimer(fire, 24); } // إعادة تشغيل حركة CSS لنفس الحدث
      else fire();
      return true;
    }

    function setLive(live) {
      if (!api.mounted || !api.root) return false;
      api.root.dataset.live = live ? '1' : '0';
      return true;
    }

    // أي بئر يشغله المعدّن الآن (سلم/مصعد) — إضاءة بصرية فقط، تُستدعى عند التغيّر لا كل إطار
    function setClimb(kind) {
      if (!api.mounted || !api.root) return false;
      var ds = api.root.dataset;
      var k = kind === 'ladder' || kind === 'lift' ? kind : '';
      ds.climbing = k ? '1' : '0';
      ds.shaft = k;
      return true;
    }

    function snapshot() {
      if (!api.mounted || !api.root) return null;
      var out = {};
      var ds = api.root.dataset || {};
      for (var k in ds) if (Object.prototype.hasOwnProperty.call(ds, k)) out[k] = ds[k];
      return out;
    }

    function dispose() {
      if (pulseTimer != null && clearTimer) clearTimer(pulseTimer);
      if (pulseClearTimer != null && clearTimer) clearTimer(pulseClearTimer);
      pulseTimer = null; pulseClearTimer = null;
      if (api.root && api.root.remove) api.root.remove();
      api.root = null;
      api.mounted = false;
      api.lastPlan = null;
      return true;
    }

    return api;
  }

  return Object.freeze({ create: create, template: template, PULSE_BREAK_MS: PULSE_BREAK_MS });
});
