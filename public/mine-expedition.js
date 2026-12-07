/* طبقة استكشاف المنجم الموسّع: تتحكم بعرض ملء الشاشة، خريطة المغاور، أهداف الزيارة ومخابئ الاكتشاف.
   لا تمنح ولا تخصم ذهباً أو خاماً من عندها: الذهب والطاقة ووردية الآلات يظل قرارها خادمياً عبر المنصات القائمة. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else if (root) root.MiningExpedition = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const DISCOVERY_KEY = 'minequest.expedition.v1';
  const CACHE_DEFS = Object.freeze([
    Object.freeze({ id: 'toolkit', label: 'صندوق العدة', icon: 'i-bag', x: 0.09, y: 0.67, breaks: 1, requiresMachinery: false,
      locked: 'عدّن صخرة واحدة على الأقل لكشف عدة المعدّن القديمة',
      found: 'عثرت على عدة معدّن قديم؛ سُجّلت في دفتر استكشافك' }),
    Object.freeze({ id: 'secret', label: 'الممر السري', icon: 'i-gem', x: 0.89, y: 0.63, breaks: 2, requiresMachinery: true,
      locked: 'عدّن صخرتين وشغّل الحفّار والسير والعامل على الخادم لكشف الممر السري',
      found: 'انفتح ممر الكنز خلف الواجهة الصخرية؛ اكتمل جزء من خريطة هذا الكهف' }),
  ]);
  const CACHE_IDS = new Set(CACHE_DEFS.map((cache) => cache.id));
  const TASK_DEFS = Object.freeze([
    Object.freeze({ id: 'rocks', icon: 'i-pickaxe', title: 'حطّم ثلاث صخور' }),
    Object.freeze({ id: 'upper', icon: 'i-rope', title: 'اعبر إلى الممر العلوي' }),
    Object.freeze({ id: 'machinery', icon: 'i-drill', title: 'ابدأ وردية الآلات على الخادم' }),
    Object.freeze({ id: 'caches', icon: 'i-bag', title: 'افحص مخابئ هذا الكهف' }),
    Object.freeze({ id: 'next', icon: 'i-right', title: 'افتح الكهف التالي' }),
  ]);
  const MINES = Object.freeze([
    Object.freeze({ id: 'stone', name: 'المنجم الحجري', ore: 'نحاس وحديد', depth: '120 م' }),
    Object.freeze({ id: 'iron', name: 'منجم الحديد', ore: 'حديد', depth: '260 م' }),
    Object.freeze({ id: 'gold', name: 'منجم الذهب', ore: 'ذهب', depth: '480 م' }),
    Object.freeze({ id: 'crystal', name: 'كهوف البلور', ore: 'بلورات', depth: '720 م' }),
    Object.freeze({ id: 'lava', name: 'منجم الحمم', ore: 'خام ناري', depth: '980 م' }),
    Object.freeze({ id: 'legendary', name: 'المنجم الأسطوري', ore: 'خام أسطوري', depth: '1500 م' }),
  ]);
  const CACHE_POSITIONS = Object.freeze([
    Object.freeze({ toolkit: Object.freeze({ x: 0.09, y: 0.67 }), secret: Object.freeze({ x: 0.89, y: 0.63 }) }),
    Object.freeze({ toolkit: Object.freeze({ x: 0.78, y: 0.67 }), secret: Object.freeze({ x: 0.22, y: 0.48 }) }),
    Object.freeze({ toolkit: Object.freeze({ x: 0.22, y: 0.48 }), secret: Object.freeze({ x: 0.78, y: 0.67 }) }),
    Object.freeze({ toolkit: Object.freeze({ x: 0.72, y: 0.65 }), secret: Object.freeze({ x: 0.28, y: 0.46 }) }),
    Object.freeze({ toolkit: Object.freeze({ x: 0.22, y: 0.67 }), secret: Object.freeze({ x: 0.78, y: 0.48 }) }),
    Object.freeze({ toolkit: Object.freeze({ x: 0.78, y: 0.48 }), secret: Object.freeze({ x: 0.22, y: 0.67 }) }),
  ]);
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const num = (value, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const cleanId = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  const aspectOf = (snapshot) => {
    const size = snapshot && snapshot.size;
    const width = num(size && size.W, 1);
    const height = Math.max(1, num(size && size.H, 1));
    return Math.max(0.2, width / height);
  };
  const distance = (a, b, aspect) => Math.hypot(num(a && a.x) - num(b && b.x), (num(a && a.y) - num(b && b.y)) / Math.max(0.2, num(aspect, 1)));

  function normalizeDiscoveries(value) {
    const out = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
    for (const [rawMine, rawList] of Object.entries(value)) {
      const mine = cleanId(rawMine);
      if (!mine || !Array.isArray(rawList)) continue;
      const ids = [...new Set(rawList.map(cleanId).filter((id) => CACHE_IDS.has(id)))];
      if (ids.length) out[mine] = ids;
    }
    return out;
  }

  function discoveryCount(discoveries, mineId) {
    const mine = cleanId(mineId);
    const list = mine && discoveries && discoveries[mine];
    return Array.isArray(list) ? list.filter((id) => CACHE_IDS.has(id)).length : 0;
  }

  function markDiscovery(discoveries, mineId, cacheId) {
    const mine = cleanId(mineId);
    const id = cleanId(cacheId);
    const next = normalizeDiscoveries(discoveries);
    if (!mine || !CACHE_IDS.has(id)) return next;
    const list = new Set(next[mine] || []);
    const before = list.size;
    list.add(id);
    next[mine] = [...list];
    next.__added = list.size > before ? id : '';
    return next;
  }

  function discovered(discoveries, mineId, cacheId) {
    const mine = cleanId(mineId);
    return !!(mine && discoveries && Array.isArray(discoveries[mine]) && discoveries[mine].includes(cleanId(cacheId)));
  }

  function objectiveSnapshot(snapshot, discoveries) {
    const mine = snapshot && snapshot.mine ? snapshot.mine : {};
    const definition = mine.definition || {};
    const mineId = cleanId(definition.id || 'stone') || 'stone';
    const breaks = clamp(Math.floor(num(mine.breaks)), 0, 3);
    const machinery = snapshot && snapshot.machinery ? snapshot.machinery : {};
    const machineryCount = ['drill', 'conveyor', 'worker'].filter((key) => !!machinery[key]).length;
    const cacheCount = discoveryCount(discoveries, mineId);
    const transitions = Math.max(0, Math.floor(num(mine.transitions)));
    const advanced = transitions > 0 || Math.floor(num(mine.index)) > 0;
    return [
      { id: 'rocks', progress: breaks / 3, current: breaks, target: 3, done: breaks >= 3, detail: `${breaks} من 3 صخور` },
      { id: 'upper', progress: mine.floor === 'upper' ? 1 : 0, current: mine.floor === 'upper' ? 1 : 0, target: 1, done: mine.floor === 'upper', detail: mine.floor === 'upper' ? 'وصلت إلى الممر العلوي' : 'اصعد السلم أو المصعد' },
      { id: 'machinery', progress: machineryCount / 3, current: machineryCount, target: 3, done: machineryCount === 3, detail: `${machineryCount} من 3 آلات تعمل` },
      { id: 'caches', progress: cacheCount / CACHE_DEFS.length, current: cacheCount, target: CACHE_DEFS.length, done: cacheCount >= CACHE_DEFS.length, detail: `${cacheCount} من ${CACHE_DEFS.length} مخابئ` },
      { id: 'next', progress: advanced ? 1 : 0, current: advanced ? 1 : 0, target: 1, done: advanced, detail: advanced ? 'سُجّل عبور إلى كهف آخر' : 'اعبر المخرج بعد كسر 3 صخور' },
    ];
  }

  function cachePosition(cache, mineIndex = 0) {
    const index = clamp(Math.floor(num(mineIndex)), 0, CACHE_POSITIONS.length - 1);
    return CACHE_POSITIONS[index][cleanId(cache && cache.id)] || { x: num(cache && cache.x, 0.5), y: num(cache && cache.y, 0.7) };
  }

  const cacheNear = (cache, snapshot) => {
    if (!cache || !snapshot) return false;
    const position = cachePosition(cache, snapshot.mine && snapshot.mine.index);
    return distance(position, snapshot.miner, aspectOf(snapshot)) <= 0.23;
  };

  function cacheState(cache, snapshot, discoveries) {
    const mineId = cleanId(snapshot && snapshot.mine && snapshot.mine.definition && snapshot.mine.definition.id) || 'stone';
    if (discovered(discoveries, mineId, cache.id)) return 'found';
    const breaks = Math.max(0, Math.floor(num(snapshot && snapshot.mine && snapshot.mine.breaks)));
    const machinery = snapshot && snapshot.machinery ? snapshot.machinery : {};
    const powered = !!(machinery.drill && machinery.conveyor && machinery.worker);
    if (breaks < cache.breaks) return 'locked';
    if (cache.requiresMachinery && !powered) return 'needs-power';
    return cacheNear(cache, snapshot) ? 'ready' : 'far';
  }

  function createStore(storage) {
    const memory = {};
    const backing = storage || {
      getItem(key) { return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null; },
      setItem(key, value) { memory[key] = String(value); },
    };
    return {
      load() {
        try { return normalizeDiscoveries(JSON.parse(backing.getItem(DISCOVERY_KEY) || '{}')); }
        catch (_) { return {}; }
      },
      save(map) {
        try { backing.setItem(DISCOVERY_KEY, JSON.stringify(normalizeDiscoveries(map))); return true; }
        catch (_) { return false; }
      },
    };
  }

  const api = { active: false };
  function localStorageSafe() {
    try { return root.localStorage || null; } catch (_) { return null; }
  }
  function svgUse(id) { return `<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#${id}"></use></svg>`; }

  function buildLayer(doc, stage, area) {
    if (!stage.querySelector || !area) return null;
    // زر ملء الشاشة يعيش في صف «الأدوات» أعلى الشاشة (بجانب زر الصوت) لا فوق المشهد:
    // وضعه فوق الصف العلوي كان يحتلّ ركن ميداليات الترقية (منطقة ميتة يلمسها اللاعب مصادفةً)
    const hud = (doc.querySelector && doc.querySelector('.ck-hud')) || stage;
    if (!hud.querySelector('.ck-fullscreen-toggle')) {
      hud.insertAdjacentHTML('beforeend', `
        <button id="ck-fullscreen" class="ck-fullscreen-toggle" type="button" aria-pressed="false" aria-label="ملء الشاشة">
          ${svgUse('i-fullscreen')}<span class="ck-fs-open">ملء الشاشة</span><span class="ck-fs-close">إظهار الواجهة</span>
        </button>`);
    }
    // النسخة المبسّطة: لا شريط استكشاف جانبي ولا مخابئ مخفية داخل شاشة النقر.
    // يبقى زر ملء الشاشة وشريط التوست العابر فقط (كلاهما أدوات لا تخنق المشهد).
    if (!stage.querySelector('#ck-world-toast')) {
      stage.insertAdjacentHTML('beforeend', `
        <div id="ck-world-toast" class="ck-world-toast" role="status" aria-live="polite" aria-atomic="true"></div>`);
    }
    return {
      fullscreen: hud.querySelector('#ck-fullscreen'),
      toast: stage.querySelector('#ck-world-toast'),
      caches: [],
    };
  }

  function init(options = {}) {
    if (api.active) return true;
    const doc = root && root.document;
    if (!doc || !doc.getElementById) return false;
    const stage = doc.getElementById('ck-stage');
    const area = doc.getElementById('click-area');
    if (!stage || !area) return false;
    const refs = buildLayer(doc, stage, area);
    if (!refs || !refs.fullscreen) return false;
    let toastTimer = 0;
    let loopTimer = 0;
    // لا بيانات تُرسم بعد التبسيط: لا مؤقّت دوري أصلاً. تُبقى start/stop كواجهة onTab نفسها
    // (اختبار M4 يحرس إيقاف الحلقة عند مغادرة التبويب) بلا أي عمل دوري في الخلفية.
    const startLoop = () => {};
    const stopLoop = () => { if (loopTimer && root.clearInterval) { root.clearInterval(loopTimer); loopTimer = 0; } };
    const body = doc.body;
    const toast = (message) => {
      if (!refs.toast) return;
      refs.toast.textContent = String(message || '');
      refs.toast.classList.add('is-on');
      try {
        if (toastTimer && root.clearTimeout) root.clearTimeout(toastTimer);
        toastTimer = root.setTimeout(() => refs.toast.classList.remove('is-on'), 3200);
      } catch (_) { /* اللمسة لا تتوقف لو تعذر المؤقّت */ }
    };
    function syncFullscreenButton() {
      const focus = !!(body && body.classList && body.classList.contains('ck-mining-focus'));
      refs.fullscreen.setAttribute('aria-pressed', focus ? 'true' : 'false');
      refs.fullscreen.setAttribute('aria-label', focus ? 'إظهار واجهة اللعبة' : 'ملء الشاشة');
      if (body && body.classList) body.classList.toggle('ck-mining-focus-available', true);
    }
    async function toggleFullscreen() {
      if (!body || !body.classList) return;
      const enable = !body.classList.contains('ck-mining-focus');
      body.classList.toggle('ck-mining-focus', enable);
      const tg = root.Telegram && root.Telegram.WebApp;
      let requested = false;
      try {
        if (enable && tg && typeof tg.expand === 'function') tg.expand();
        if (enable && tg && typeof tg.requestFullscreen === 'function') {
          const result = tg.requestFullscreen();
          if (result && typeof result.then === 'function') await result;
          requested = true;
        } else if (enable && doc.documentElement && doc.documentElement.requestFullscreen && !doc.fullscreenElement) {
          await doc.documentElement.requestFullscreen({ navigationUI: 'hide' });
          requested = true;
        } else if (!enable) {
          if (tg && typeof tg.exitFullscreen === 'function') tg.exitFullscreen();
          if (doc.fullscreenElement && doc.exitFullscreen) await doc.exitFullscreen();
        }
      } catch (_) {
        if (enable) toast('وضع التركيز داخل اللعبة — تعذر ملء الشاشة على هذه النسخة');
      }
      if (enable && !requested) { /* class alone remains a useful near-fullscreen fallback */ }
      syncFullscreenButton();
    }
    refs.fullscreen.addEventListener('click', () => { toggleFullscreen(); });
    if (doc.addEventListener) doc.addEventListener('fullscreenchange', () => {
      if (!doc.fullscreenElement && body && body.classList) body.classList.remove('ck-mining-focus');
      syncFullscreenButton();
    });

    // النسخة المبسّطة: لا خريطة جانبية ولا أهداف زيارة ولا مخابئ داخل شاشة النقر،
    // فلا حلقة رسم دورية أصلاً — ما بقي هو زر ملء الشاشة وشريط توست عابر.
    function update() { /* لا شيء يُرسم: الطبقة الجانبية أُزيلت */ }
    const scheduleUpdate = () => {};

    const miningTabActive = () => {
      const tab = doc.getElementById('tab-mining');
      return !!(tab && tab.classList && tab.classList.contains('active'));
    };
    if (doc.addEventListener) doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) stopLoop();
      else if (miningTabActive()) startLoop();
      else scheduleUpdate();
    });
    syncFullscreenButton();
    update();
    startLoop();
    api.active = true;
    // M4: الحلقة تدور فقط ما دام تبويب المنجم ظاهراً — تُوقف عند المغادرة وإخفاء الصفحة وتعود عند الدخول
    api.onTab = (tabId) => { if (!api.active) return; if (tabId === 'mining') startLoop(); else stopLoop(); };
    if (!miningTabActive()) stopLoop(); // الحالة المبدئية: التبويب الافتراضي ليس المنجم
    return true;
  }

  Object.assign(api, {
    VERSION: 2,
    DISCOVERY_KEY,
    CACHE_DEFS,
    CACHE_POSITIONS,
    TASK_DEFS,
    MINES,
    normalizeDiscoveries,
    discoveryCount,
    markDiscovery,
    discovered,
    objectiveSnapshot,
    cachePosition,
    cacheState,
    cacheNear,
    createStore,
    init,
  });
  return api;
});

if (typeof window !== 'undefined' && typeof module === 'undefined') {
  const boot = () => { try { window.MiningExpedition.init(); } catch (error) { try { console.error('MiningExpedition:', error && error.message); } catch (_) { /* تجاهل */ } } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
