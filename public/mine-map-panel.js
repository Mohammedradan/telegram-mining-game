/* المناجم المترابطة (المرحلة 6): لوحة خريطة القوافل — عرض REST + سفر عبر عمليات المزامنة
   (travel_mine — نمط لوحة السلسلة/الخط). الخادم مصدر الحقيقة: الفتح والمستوى والطاقم والزمن
   تُحسب هناك (mine-map-api.js)، وهنا عرض وطلبات فقط. ملاحظة نطاق: state/serverMode تعريفات
   let في السكربت الرئيسي — تُقرأ كأسماء مجردة داخل الدوال (تُنفَّذ كلها بعد اكتمال التحميل). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const els = {
    overlay: $('mine-map-overlay'), gold: $('map-gold'), home: $('map-home'),
    basePath: $('map-base-name'), baseLevel: $('map-base-level'), baseBonus: $('map-base-bonus'),
    road: $('map-road'), path: $('mine-map-path'), note: $('mine-map-note'),
    badge: $('map-badge'), mapBtn: $('adv-btn-map'),
  };
  let open = false, busy = false, timer = 0, lastMap = null, disposed = false;
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const note = (text) => { if (els.note) els.note.textContent = String(text || ''); };
  const goldNow = () => num(state && state.gold);

  // ---------- السحب من الخادم ----------
  async function pull() {
    if (busy || disposed || !serverMode) return null;
    busy = true;
    try {
      const res = await fetch('/api/mine-map/status', { headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      lastMap = data.map || null;
      render(); syncBadge();
      return data;
    } catch (e) {
      if (open) note(e && e.message ? e.message : 'تعذر الاتصال بخريطة المناجم');
      return null;
    } finally {
      busy = false;
      if (open && !disposed) render();
    }
  }

  // ---------- السفر: عملية مزامنة — الخادم يتحقق من الفتح ويخصم الزمن ----------
  const REASONS = {
    here: 'أنت في هذا المنجم بالفعل',
    traveling: 'القافلة في الطريق — انتظر وصولها',
    locked: 'المنجم مقفل — أكمل شروط الفتح أولًا',
    invalid: 'وجهة غير صالحة',
  };
  function travel(zone) {
    if (!serverMode) { note('السفر يتطلب اتصالاً بالخادم'); return; }
    if (busy) return;
    if (typeof enqueueOp === 'function') enqueueOp({ type: 'travel_mine', id: String(zone) });
    else { note('لا يمكن إرسال القافلة الآن'); return; }
    note('بانتظار تأكيد الخادم لانطلاق القافلة…');
  }

  // ---------- العرض ----------
  function nodeHtml(mine) {
    const classes = ['map-node'];
    if (mine.isBase) classes.push('map-node--base');
    if (!mine.unlocked) classes.push('map-node--locked');
    const traveling = lastMap && lastMap.traveling;
    const onRoad = traveling && traveling.to === mine.zone;
    if (onRoad) classes.push('map-node--road');
    const chips = [];
    if (mine.isBase) chips.push('<span class="map-chip map-chip--base">القاعدة</span>');
    if (onRoad) chips.push('<span class="map-chip map-chip--road">في الطريق</span>');
    const stats = [
      `<span>الخام: ${mine.oreName || mine.ore || '—'}</span>`,
      `<span>الفوز: ${num(mine.wins)}</span>`,
      `<span>المستوى: ${num(mine.level)}${num(mine.levelBonusPct) ? ` (+${num(mine.levelBonusPct)}%)` : ''}</span>`,
      `<span>الطاقم: ${num(mine.crew)}</span>`,
    ].join('');
    let action = '';
    if (!mine.unlocked) {
      const needs = Array.isArray(mine.needs) ? mine.needs : [];
      action = `<div class="map-needs">${needs.map((n) => `<span class="map-need${n.ok ? ' map-need--ok' : ''}">${n.ok ? '✓' : '✗'} ${n.label || ''}</span>`).join('')}</div>`;
    } else if (!mine.isBase) {
      action = `<button class="map-travel-btn" type="button" data-map-travel="${mine.zone}">أرسل القافلة ←</button>`;
    }
    return `<div class="${classes.join(' ')}" data-mine-zone="${mine.zone}">
      <div class="map-node__head"><b>${mine.name || ''}</b>${chips.join('')}</div>
      ${mine.blurb ? `<small class="map-node__blurb">${mine.blurb}</small>` : ''}
      <div class="map-node__stats">${stats}</div>
      ${action}
    </div>`;
  }

  function render() {
    if (!els.overlay || els.overlay.hidden) return;
    if (els.gold) els.gold.textContent = String(goldNow());
    const map = lastMap;
    if (!map) {
      if (els.path) els.path.innerHTML = '<p class="crew-empty">لا بيانات بعد — افتح اللوحة متصلاً بالخادم.</p>';
      return;
    }
    if (els.home) els.home.textContent = String(map.baseName || '');
    if (els.basePath) els.basePath.textContent = String(map.baseName || '');
    if (els.baseLevel) els.baseLevel.textContent = `المستوى ${num(map.level)}`;
    if (els.baseBonus) {
      const bonus = num(map.levelBonusPct);
      els.baseBonus.hidden = bonus <= 0;
      els.baseBonus.textContent = `+${bonus}% إنتاج الآلات`;
    }
    // شريط القافلة: في الطريق إلى أين ومتى تصل
    if (els.road) {
      const t = map.traveling;
      if (t) {
        const dest = map.mines && map.mines[t.to] ? map.mines[t.to].name : '';
        const secs = num(t.arrivesInSeconds);
        els.road.hidden = false;
        els.road.textContent = secs > 0
          ? `القافلة في درب الجبال إلى ${dest} — تصل بعد ${secs} ثانية`
          : `القافلة على وشك الوصول إلى ${dest} — استأنف المطالبة`;
      } else els.road.hidden = true;
    }
    if (els.path) {
      const mines = Array.isArray(map.mines) ? map.mines : [];
      els.path.innerHTML = mines.map((m, i) => `${i > 0 ? '<div class="map-connector" aria-hidden="true"></div>' : ''}${nodeHtml(m)}`).join('');
    }
  }

  // شارة زر الخريطة: دقائق متبقية من الرحلة الجارية (تذكير بالوصول — لا قرار فيها)
  function syncBadge() {
    if (!els.badge) return;
    const t = lastMap && lastMap.traveling;
    if (t && num(t.arrivesInSeconds) > 0) {
      els.badge.hidden = false;
      els.badge.textContent = String(Math.max(1, Math.ceil(num(t.arrivesInSeconds) / 60)));
    } else els.badge.hidden = true;
  }

  // ---------- الأحداث ----------
  function bind() {
    if (!els.overlay) return;
    if (els.path) {
      els.path.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-map-travel]') : null;
        if (btn) travel(Number(btn.dataset.mapTravel));
      });
    }
    if (els.mapBtn) els.mapBtn.addEventListener('click', () => { open ? close() : show(); });
    els.overlay.addEventListener('click', (e) => { if (e.target === els.overlay) close(); });
    const closeBtn = $('mine-map-close');
    if (closeBtn) closeBtn.addEventListener('click', close);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) close(); });
  }

  function show() {
    if (!els.overlay || open) return;
    open = true; els.overlay.hidden = false;
    note('');
    render();
    try { window.PlatformGame?.pause?.(); } catch (e) { /* الزينة */ }
    pull();
  }
  function close() {
    if (!els.overlay || !open) return;
    open = false; els.overlay.hidden = true;
    try { window.PlatformGame?.refresh?.(); } catch (e) { /* الزينة */ }
  }

  // حكم الخادم على نتائج السفر في دفعة العمليات (يُستدعى من flushOps في index.html)
  function noteResults(results) {
    if (!Array.isArray(results) || !results.length) return;
    const ops = results.filter((r) => r.type === 'travel_mine');
    if (!ops.length) return;
    const bad = ops.find((r) => r.status === 'rejected' || r.status === 'invalid');
    if (bad) {
      note(REASONS[bad.reason] || 'رفض الخادم رحلة القافلة');
      pull();
      return;
    }
    const done = ops.filter((r) => r.status === 'ok').pop();
    if (done) {
      const dest = lastMap && Array.isArray(lastMap.mines) && lastMap.mines[done.to] ? lastMap.mines[done.to].name : '';
      note(`انطلقت القافلة إلى ${dest} — تصل بعد ${num(done.minutes)} دقائق`);
    }
    render();
    pull();
  }

  function init() {
    if (!els.overlay) return;
    bind();
    // سحب أولي عند أول دخول في وضع الخادم + تحديث دوري واللوحة مفتوحة
    try { if (serverMode) pull(); } catch (e) { /* السكربت الرئيسي لم يكتمل بعد */ }
    timer = setInterval(() => { if (open && !busy && !disposed) { try { if (serverMode) pull(); } catch (e) { /* لا شيء */ } } }, 20000);
  }
  function dispose() { disposed = true; if (timer) clearInterval(timer); timer = 0; }

  window.MineMapPanel = { init, show, close, pull, dispose, noteResults, render, syncBadge };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();