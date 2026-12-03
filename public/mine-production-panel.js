/* خط الإنتاج (المرحلة 5): لوحة السلسلة — الاستلام عبر /api/mine-production/claim، والبيع/التسليم
   عبر عمليات المزامنة (sell_prod/ship_raw — نمط لوحة الساحة). الخادم مصدر الحقيقة: النبضات
   والمخزون والتسعير والسقف تُحسب هناك؛ هنا عرض فقط + طلبات. ملاحظة نطاق: state/serverMode
   تعريفات let في السكربت الرئيسي — تُقرأ كأسماء مجردة داخل الدوال (تُنفَّذ كلها بعد اكتمال
   التحميل)، ولا تُقرأ من window لأنها ليست خصائصه. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const els = {
    overlay: $('chain-overlay'), gold: $('chain-gold'), ingots: $('chain-ingots'),
    flow: $('chain-flow'), links: $('chain-links'), note: $('chain-note'),
    claim: $('chain-claim'), sell: $('chain-sell'), sellValue: $('chain-sell-value'),
    ship: $('chain-ship'), badge: $('chain-badge'), chainBtn: $('adv-btn-chain'),
  };
  let open = false, busy = false, timer = 0, lastChain = null, disposed = false;
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const note = (text) => { if (els.note) els.note.textContent = String(text || ''); };
  const rules = () => (window.MineProduction || null);
  const goldNow = () => num(state && state.gold);

  // ---------- السحب من الخادم ----------
  async function pull() {
    if (busy || disposed || !serverMode) return null;
    busy = true;
    try {
      const res = await fetch('/api/mine-production/status', { headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      lastChain = data.chain || null;
      render(); syncBadge();
      return data;
    } catch (e) {
      if (open) note(e && e.message ? e.message : 'تعذر الاتصال بخط الإنتاج');
      return null;
    } finally {
      busy = false;
      if (open && !disposed) render();
    }
  }

  // ---------- الاستلام: REST — السلسلة تتحرك ما دامت النبضات مستحقة ----------
  async function claim() {
    if (busy) return;
    if (!serverMode) { note('الاستلام يتطلب اتصالاً بالخادم'); return; }
    busy = true;
    try {
      const res = await fetch('/api/mine-production/claim', {
        method: 'POST',
        headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const wait = num(data.waitSeconds);
        note(data.error || `HTTP ${res.status}${wait ? ` — بعد ${wait} ثانية` : ''}`);
        if (data.chain) lastChain = data.chain;
      } else {
        const moved = data.moved || {}; const parts = [];
        if (num(moved.collect)) parts.push(`جُمع ${num(moved.collect)}`);
        if (num(moved.transport)) parts.push(`نُقل ${num(moved.transport)}`);
        if (num(data.refined)) parts.push(`صُهرت ${num(data.refined)} سبيكة`);
        note(parts.length ? `خط الإنتاج تحرك: ${parts.join('، ')}` : 'النبضات مرّت بلا حمولة — الخط جفّ');
        if (data.chain) lastChain = data.chain;
      }
      render(); syncBadge();
    } catch (e) {
      note(e && e.message ? e.message : 'تعذر الاستلام');
    } finally { busy = false; if (open && !disposed) render(); }
  }

  // ---------- البيع/التسليم: عمليات مزامنة — الذهب والخام قرار الخادم ----------
  function sell() {
    if (!serverMode) { note('البيع يتطلب اتصالاً بالخادم'); return; }
    if (busy) return;
    if (typeof enqueueOp === 'function') enqueueOp({ type: 'sell_prod' });
    else { note('لا يمكن إرسال البيع الآن'); return; }
    note('بانتظار تأكيد الخادم لبيع السبائك…');
  }
  function ship() {
    if (!serverMode) { note('التسليم يتطلب اتصالاً بالخادم'); return; }
    if (busy) return;
    if (typeof enqueueOp === 'function') enqueueOp({ type: 'ship_raw' });
    else { note('لا يمكن إرسال التسليم الآن'); return; }
    note('بانتظار تأكيد الخادم لتسليم الخام…');
  }

  // ---------- العرض ----------
  const FLOW = Object.freeze([
    { key: 'pit', name: 'الحفرة', icon: 'i-pickaxe' },
    { key: 'staging', name: 'المنصة', icon: 'i-cart' },
    { key: 'store', name: 'المخزن', icon: 'i-conveyor' },
    { key: 'ingots', name: 'السبائك', icon: 'i-flame' },
  ]);

  function render() {
    if (!els.overlay || els.overlay.hidden) return;
    const MP = rules();
    if (!MP) return;
    if (els.gold) els.gold.textContent = String(goldNow());
    const chain = lastChain || null;
    if (els.ingots) els.ingots.textContent = String(chain ? num(chain.totals.ingots) : 0);
    // بطاقات المخزون الأربعة بأسهم التدفق (RTL: السهم ← يشير للبطاقة التالية)
    if (els.flow) {
      if (!chain) {
        els.flow.innerHTML = '<p class="crew-empty">لا بيانات بعد — افتح اللوحة متصلاً بالخادم.</p>';
      } else {
        els.flow.innerHTML = FLOW.map((card, i) => {
          const total = num(chain.totals && chain.totals[card.key]);
          const cap = card.key === 'store' && chain.cap ? `/${num(chain.cap.store)}` : '';
          const arrow = i < FLOW.length - 1 ? '<span class="chain-arrow" aria-hidden="true">←</span>' : '';
          return `<div class="chain-card" data-chain-stock="${card.key}">
            <svg class="ui-icon" aria-hidden="true"><use href="#${card.icon}"/></svg>
            <b>${total}${cap}</b>
            <small>${card.name}</small>
          </div>${arrow}`;
        }).join('');
      }
    }
    // نبضات الوصل الثلاث: المعدل + الدورة + التالي
    if (els.links) {
      const links = chain && Array.isArray(chain.links) ? chain.links : MP.LINKS.map((l) => ({ id: l.id, name: l.name, intervalMs: l.interval, rate: l.base, nextInSeconds: 0 }));
      els.links.innerHTML = links.map((l) => {
        const mins = Math.round(num(l.intervalMs) / 60000);
        const wait = num(l.nextInSeconds);
        return `<div class="chain-link" data-chain-link="${l.id}">
          <b>${l.name}</b>
          <span>${num(l.rate)}/دورة كل ${mins} د</span>
          <small>${wait > 0 ? `التالي بعد ${wait} ث` : 'مستحقة الآن'}</small>
        </div>`;
      }).join('');
    }
    // الأزرار: البيع بالقيمة الخادمية المعروضة، والتسليم عند وجود خام مخزّن
    const sellable = !!(chain && chain.sellable);
    const shippable = !!(chain && chain.shippable);
    if (els.sell) {
      els.sell.disabled = !sellable || busy;
      const value = chain ? num(chain.ingotValueTotal) : 0;
      if (els.sellValue) els.sellValue.textContent = `${value} 🪙`;
      els.sell.setAttribute('aria-label', sellable ? `بيع السبائك — ${value} ذهب` : 'لا سبائك لبيعها بعد');
    }
    if (els.ship) els.ship.disabled = !shippable || busy;
  }

  // شارة زر الخط بعدد السبائك الجاهزة (البيع قرار اللاعب — الشارة تذكّره بها)
  function syncBadge() {
    if (!els.badge) return;
    const count = lastChain ? num(lastChain.totals.ingots) : 0;
    if (count > 0) { els.badge.hidden = false; els.badge.textContent = String(count); }
    else els.badge.hidden = true;
  }

  // ---------- الأحداث ----------
  function bind() {
    if (!els.overlay) return;
    if (els.claim) els.claim.addEventListener('click', claim);
    if (els.sell) els.sell.addEventListener('click', sell);
    if (els.ship) els.ship.addEventListener('click', ship);
    if (els.chainBtn) els.chainBtn.addEventListener('click', () => { open ? close() : show(); });
    els.overlay.addEventListener('click', (e) => { if (e.target === els.overlay) close(); });
    const closeBtn = $('chain-close');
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

  // حكم الخادم على نتائج البيع/التسليم في دفعة العمليات (يُستدعى من flushOps في index.html)
  function noteResults(results) {
    if (!Array.isArray(results) || !results.length) return;
    const ops = results.filter((r) => r.type === 'sell_prod' || r.type === 'ship_raw');
    if (!ops.length) return;
    const bad = ops.find((r) => r.status === 'rejected' || r.status === 'invalid');
    if (bad) {
      note(bad.reason === 'empty' ? 'لا يوجد ما يُباع أو يُسلَّم بعد' : bad.reason === 'daily_cap' ? 'سقف الذهب اليومي اكتمل — البيع يتجدّد منتصف الليل UTC' : 'رفض الخادم العملية');
      pull();
      return;
    }
    const done = ops.filter((r) => r.status === 'ok').pop();
    if (done) {
      note(done.type === 'sell_prod' ? `بيع مؤكد: ${num(done.count)} سبيكة → ${num(done.gold)} ذهب` : `تسليم مؤكد: ${num(done.count)} خاماً إلى المحفظة`);
    }
    render();
    pull();
  }

  function init() {
    if (!window.MineProduction || !els.overlay) return;
    bind();
    // سحب أولي عند أول دخول في وضع الخادم + تحديث دوري واللوحة مفتوحة.
    // serverMode/state تعريفات let في السكربت الرئيسي: في بيئات الاختبار (VM) قد يُقيَّم هذا
    // السكربت قبل تهيئتها (TDZ) — نلتهم الخطأ هنا، واللوحة تسحب عند الفتح فعلاً بعد اكتمال التحميل
    try { if (serverMode) pull(); } catch (e) { /* السكربت الرئيسي لم يكتمل بعد */ }
    timer = setInterval(() => { if (open && !busy && !disposed) { try { if (serverMode) pull(); } catch (e) { /* لا شيء */ } } }, 20000);
  }
  function dispose() { disposed = true; if (timer) clearInterval(timer); timer = 0; }

  window.MineProductionPanel = { init, show, close, pull, dispose, noteResults, render, syncBadge };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();