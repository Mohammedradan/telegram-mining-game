/* ساحة الآلات (المرحلة 4): الشراء والترقية والصيانة عبر عمليات المزامنة (applyOpLocally + enqueueOp —
   نمط لوحة الطاقم)، واستلام الخام عبر /api/mine-machines/claim. الخادم مصدر الحقيقة: التسعير
   والتآكل والإنتاج والسقف تُحسب هناك؛ هنا عرض + تفاؤل مؤقت يصحّحه الخادم عند أول مزامنة.
   ملاحظة نطاق: state/serverMode تعريفات let في السكربت الرئيسي — تُقرأ كأسماء مجردة داخل الدوال
   (تُنفَّذ كلها بعد اكتمال التحميل)، ولا تُقرأ من window لأنها ليست خصائصه. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const els = {
    overlay: $('yard-overlay'), gold: $('yard-gold'), daily: $('yard-daily'), count: $('yard-count'),
    buy: $('yard-buy'), list: $('yard-list'), note: $('yard-note'),
    claim: $('yard-claim'), claimAmount: $('yard-claim-amount'),
    badge: $('yard-badge'), yardBtn: $('adv-btn-yard'),
  };
  let open = false, busy = false, timer = 0, lastFleet = null, disposed = false;
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const note = (text) => { if (els.note) els.note.textContent = String(text || ''); };
  const rules = () => (window.MineMachines || null);
  const goldNow = () => num(state && state.gold);
  const localFleet = () => (state && Array.isArray(state.sync?.machines) ? state.sync.machines : []);
  const fleetCount = () => {
    if (lastFleet && Number.isFinite(lastFleet.count)) return lastFleet.count;
    return localFleet().length;
  };
  // صف آية موثوق: لقطة الخادم أولاً (المستوى/الحالة المؤكدة)، وإلا السجل المحلي قبل أول سحب
  function rowFor(id) {
    const view = lastFleet && Array.isArray(lastFleet.machines) ? lastFleet.machines.find((m) => m && m.id === id) : null;
    if (view) return view;
    const row = localFleet().find((m) => m && m.id === id);
    if (!row) return null;
    const MM = rules();
    return { id: row.id, type: row.type, level: num(row.level) || 1, condition: row.condition, yield: MM ? MM.yieldOf(row) : 0, upgradeCost: MM ? MM.upgradeCost(row) : 0, serviceCost: MM ? MM.serviceCost(row) : 0 };
  }

  // ---------- الشراء: تفاؤل محلي بنفس قواعد الخادم ثم enqueueOp ----------
  function buy(typeId) {
    const MM = rules();
    if (!MM || busy) return;
    if (!serverMode) { note('الشراء يتطلب اتصالاً بالخادم'); return; }
    const cost = MM.buyCost(typeId, localFleet());
    if (!cost || goldNow() < cost) { note('الذهب غير كافٍ لهذه الآلة'); return; }
    if (localFleet().length >= MM.MAX_MACHINES) { note('ساحة الآلات مكتملة'); return; }
    if (typeof applyOpLocally === 'function') applyOpLocally(state, { type: 'buy_machine', item: typeId, cost });
    if (typeof enqueueOp === 'function') enqueueOp({ type: 'buy_machine', item: typeId });
    else { note('لا يمكن إرسال الشراء الآن'); return; }
    note('بانتظار تأكيد الخادم للشراء…');
    render();
  }

  // ---------- الترقية/الصيانة: عمليتا مزامنة — التكلفة من النموذج والخادم يحسم بسعره ----------
  function upgrade(id) {
    const MM = rules();
    if (!MM || busy) return;
    if (!serverMode) { note('الترقية تتطلب اتصالاً بالخادم'); return; }
    const row = rowFor(id);
    if (!row) return;
    const cost = MM.upgradeCost({ type: row.type, level: row.level });
    if (!cost) { note('وصلت الآلة لأقصى مستوى'); return; }
    if (goldNow() < cost) { note('الذهب غير كافٍ للترقية'); return; }
    if (typeof applyOpLocally === 'function') applyOpLocally(state, { type: 'upgrade_machine', id, cost });
    if (typeof enqueueOp === 'function') enqueueOp({ type: 'upgrade_machine', id });
    else { note('لا يمكن إرسال الترقية الآن'); return; }
    note('بانتظار تأكيد الخادم للترقية…');
    render();
  }

  function service(id) {
    const MM = rules();
    if (!MM || busy) return;
    if (!serverMode) { note('الصيانة تتطلب اتصالاً بالخادم'); return; }
    const row = rowFor(id);
    if (!row) return;
    const cost = MM.serviceCost({ type: row.type, condition: num(row.condition) });
    if (!cost) { note('الآلة بحالة ممتازة — لا تحتاج صيانة'); return; }
    if (goldNow() < cost) { note('الذهب غير كافٍ للصيانة'); return; }
    if (typeof applyOpLocally === 'function') applyOpLocally(state, { type: 'service_machine', id, cost });
    if (typeof enqueueOp === 'function') enqueueOp({ type: 'service_machine', id });
    else { note('لا يمكن إرسال الصيانة الآن'); return; }
    note('بانتظار تأكيد الخادم للصيانة…');
    render();
  }

  // ---------- الاستلام: REST /claim — الخام يُضاف للمحفظة عبر حالة الخادم الموثوقة ----------
  async function claim() {
    if (busy) return;
    if (!serverMode) { note('الاستلام يتطلب اتصالاً بالخادم'); return; }
    busy = true;
    try {
      const res = await fetch('/api/mine-machines/claim', {
        method: 'POST',
        headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        note(data.error || `HTTP ${res.status}`);
        if (data.fleet) lastFleet = data.fleet;
      } else {
        note(`استلمت ${data.produced} خاماً من آلات الساحة — أُضيفت للمحفظة`);
        if (data.fleet) lastFleet = data.fleet;
        await refreshWallet();
      }
      render();
    } catch (e) {
      note(e && e.message ? e.message : 'تعذر الاستلام');
    } finally { busy = false; }
  }

  // بعد الاستلام: اعتماد حالة الخادم (الخام الجديد) عبر نفس مسار بقية الواجهة
  async function refreshWallet() {
    try {
      const res = await fetch('/api/me', { headers: window.authHeaders ? window.authHeaders() : {} });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof adoptServerState === 'function') adoptServerState(data);
    } catch (e) { /* المزامنة التالية ستصحّح */ }
  }

  // ---------- السحب من الخادم ----------
  async function pull() {
    if (busy || disposed || !serverMode) return null;
    busy = true;
    try {
      const res = await fetch('/api/mine-machines/status', { headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      lastFleet = data.fleet || null;
      render(); syncBadge();
      return data;
    } catch (e) {
      if (open) note(e && e.message ? e.message : 'تعذر الاتصال بساحة الآلات');
      return null;
    } finally {
      busy = false;
      // إعادة العرض بعد انتهاء السحب: أزرار الإجراء رسمت داخل pull أثناء busy فبقيت معطلة
      if (open && !disposed) render();
    }
  }

  // ---------- العرض ----------
  const conditionClass = (condition) => {
    const c = num(condition);
    if (c <= 20) return 'yard-condition--bad';
    if (c <= 50) return 'yard-condition--warn';
    return '';
  };

  function render() {
    if (!els.overlay || els.overlay.hidden) return;
    const MM = rules();
    if (!MM) return;
    if (els.gold) els.gold.textContent = String(goldNow());
    const fleet = lastFleet || { count: localFleet().length, max: MM.MAX_MACHINES, daily: { produced: 0, cap: MM.MACHINE_DAILY_CAP }, buy: [], machines: [], broken: 0 };
    if (els.count) els.count.textContent = `${fleet.count}/${fleet.max}`;
    if (els.daily) els.daily.textContent = `${num(fleet.daily && fleet.daily.produced)}/${num(fleet.daily && fleet.daily.cap)}`;
    // أزرار الشراء: السعر من النموذج المشترك؛ affordon من الخادم (lastFleet.buy) أو محلياً قبل أول سحب
    if (els.buy) {
      const buyRows = Array.isArray(fleet.buy) && fleet.buy.length ? fleet.buy : MM.MACHINES.map((type) => {
        const cost = MM.buyCost(type.id, localFleet());
        return { id: type.id, name: type.name, icon: type.icon, desc: type.desc, cost, affordable: goldNow() >= cost, maxed: localFleet().length >= fleet.max };
      });
      els.buy.innerHTML = buyRows.map((h) => {
        const can = !h.maxed && h.affordable && !!serverMode;
        return `<button type="button" class="crew-hire-btn" data-yard-buy="${h.id}" ${can ? '' : 'disabled'} aria-label="شراء ${h.name} — ${h.cost} ذهب">
          <svg class="ui-icon" aria-hidden="true"><use href="#${h.icon}"/></svg>
          <span class="crew-hire-name">${h.name}</span>
          <small class="crew-hire-desc">${h.desc || ''}</small>
          <b class="crew-hire-cost">${h.maxed ? 'مكتمل' : `${h.cost} 🪙`}</b>
        </button>`;
      }).join('');
    }
    // قائمة الساحة: من لقطة الخادم إن وجدت، وإلا من حالة local (قبل أول سحب)
    const machines = fleet.machines && fleet.machines.length
      ? fleet.machines
      : localFleet().map((m) => ({ id: m.id, type: m.type, typeName: (MM.machineById(m.type) || {}).name || m.type, icon: (MM.machineById(m.type) || {}).icon || 'i-gear', serial: num(m.serial), level: num(m.level) || 1, condition: num(m.condition), efficiency: MM.efficiencyOf(m.condition), yield: MM.yieldOf(m), status: num(m.condition) <= MM.WEAR_BREAK ? 'broken' : 'working', produced: num(m.produced), upgradeCost: MM.upgradeCost(m), serviceCost: MM.serviceCost(m), nextOreInSeconds: 0 }));
    if (els.list) {
      if (!machines.length) {
        els.list.innerHTML = '<p class="crew-empty">لا آلات بعد — اشترِ أول آلة من الأعلى ليبدأ إنتاج الساحة.</p>';
      } else {
        els.list.innerHTML = machines.map((m) => {
          const type = MM.machineById(m.type);
          if (!type) return '';
          const status = m.status === 'broken' ? 'broken' : 'working';
          const level = num(m.level) || 1;
          const condition = num(m.condition);
          const upCost = num(m.upgradeCost);
          const svCost = num(m.serviceCost);
          const canUpgrade = level < MM.MAX_LEVEL && upCost > 0 && !!serverMode && !busy;
          const canService = condition < 100 && svCost > 0 && !!serverMode && !busy;
          // المرحلة 5: آلات الاستخراج تدفع خاماً لحفرة الخط؛ وآلات السلسلة تساهم بمستواها في نبض وصلتها
          const MP = window.MineProduction;
          const link = MP && MP.linkOfMachineType ? MP.linkOfMachineType(m.type) : null;
          const linkDef = link && MP.linkById ? MP.linkById(link) : null;
          const duty = linkDef ? `على خط ${linkDef.name}` : `إنتاج ${num(m.yield)}/دورة`;
          return `<div class="crew-row" data-yard-id="${m.id}">
            <svg class="ui-icon crew-row-icon" aria-hidden="true"><use href="#${type.icon}"/></svg>
            <div class="crew-row-main">
              <b class="crew-row-name">${type.name} ${num(m.serial) || ''}</b>
              <small class="crew-row-role">المستوى ${level} · ${duty}</small>
              <i class="yard-condition ${conditionClass(condition)}"><i style="width:${Math.max(0, Math.min(100, condition))}%"></i></i>
              <small class="crew-row-produced">${condition}% حالة · ${num(m.produced)} خام · ${status === 'broken' ? 'معطلة — تحتاج صيانة' : 'تعمل'}</small>
            </div>
            <div class="crew-row-side yard-row-actions">
              <span class="crew-row-status crew-row-status--${status}">${status === 'broken' ? 'معطلة' : 'تعمل'}</span>
              <button type="button" class="yard-act-btn" data-yard-upgrade="${m.id}" ${canUpgrade ? '' : 'disabled'} aria-label="ترقية ${type.name}">ترقية ${upCost ? `${upCost} 🪙` : ''}</button>
              <button type="button" class="yard-act-btn yard-act-btn--warn" data-yard-service="${m.id}" ${canService ? '' : 'disabled'} aria-label="صيانة ${type.name}">صيانة ${svCost ? `${svCost} 🪙` : ''}</button>
            </div>
          </div>`;
        }).join('');
      }
    }
    // زر الاستلام: يظهر عند وجود آلة عاملة واحدة على الأقل مستحقة (nextClaimInSeconds <= 0)
    const working = Array.isArray(fleet.machines) ? fleet.machines.filter((m) => m && m.status !== 'broken') : [];
    const ready = !!lastFleet && working.length > 0 && num(fleet.nextClaimInSeconds) <= 0;
    if (els.claim) els.claim.hidden = !ready;
    if (els.claimAmount) {
      const pending = working.reduce((a, m) => a + num(m.yield), 0);
      els.claimAmount.textContent = ready ? String(pending) : '0';
    }
  }

  // شارة زر الساحة بعدد الآلات (وإن وُجدت معطلة تتحول للتحذير)
  function syncBadge() {
    if (!els.badge) return;
    const count = fleetCount();
    const broken = lastFleet && Number.isFinite(lastFleet.broken) ? lastFleet.broken : 0;
    if (count > 0) {
      els.badge.hidden = false;
      els.badge.textContent = broken > 0 ? `${count}!` : String(count);
      els.badge.classList.toggle('adv-badge--warn', broken > 0);
    } else {
      els.badge.hidden = true;
      els.badge.classList.remove('adv-badge--warn');
    }
  }

  // ---------- الأحداث ----------
  function bind() {
    if (!els.overlay) return;
    if (els.buy) els.buy.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-yard-buy]') : null;
      if (btn && !btn.disabled) buy(btn.getAttribute('data-yard-buy'));
    });
    if (els.list) els.list.addEventListener('click', (e) => {
      const up = e.target && e.target.closest ? e.target.closest('[data-yard-upgrade]') : null;
      if (up && !up.disabled) { upgrade(up.getAttribute('data-yard-upgrade')); return; }
      const sv = e.target && e.target.closest ? e.target.closest('[data-yard-service]') : null;
      if (sv && !sv.disabled) service(sv.getAttribute('data-yard-service'));
    });
    if (els.claim) els.claim.addEventListener('click', claim);
    if (els.yardBtn) els.yardBtn.addEventListener('click', () => { open ? close() : show(); });
    els.overlay.addEventListener('click', (e) => { if (e.target === els.overlay) close(); });
    const closeBtn = $('yard-close');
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

  // حكم الخادم على نتائج الشراء/الترقية/الصيانة في دفعة العمليات (يُستدعى من flushOps في index.html)
  function noteMachineResults(results) {
    if (!Array.isArray(results) || !results.length) return;
    const ops = results.filter((r) => r.type === 'buy_machine' || r.type === 'upgrade_machine' || r.type === 'service_machine');
    if (!ops.length) return;
    const bad = ops.find((r) => r.status === 'rejected' || r.status === 'invalid');
    if (bad) {
      note(bad.reason === 'max' ? (bad.type === 'upgrade_machine' ? 'وصلت الآلة لأقصى مستوى' : 'ساحة الآلات مكتملة — لا يمكن شراء المزيد')
        : bad.reason === 'insufficient' ? 'رفض الخادم عملية لا يغطيها رصيدك الحقيقي — صُحّحت الأرصدة'
        : bad.reason === 'fresh' ? 'الآلة بحالة ممتازة — لا تحتاج صيانة'
        : 'رفض الخادم العملية');
      pull();
      return;
    }
    const done = ops.filter((r) => r.status === 'ok').pop();
    if (done && done.machine) note(`تأكيد الخادم: ${done.machine.typeName || done.machine.type} — المستوى ${done.machine.level}، الحالة ${done.machine.condition}%`);
    render();
    pull();
  }

  function init() {
    if (!window.MineMachines || !els.overlay) return;
    bind();
    // سحب أولي عند أول دخول في وضع الخادم + تحديث دوري واللوحة مفتوحة.
    // serverMode/state تعريفات let في السكربت الرئيسي: في بيئات الاختبار (VM) قد يُقيَّم هذا
    // السكربت قبل تهيئتها (TDZ) — نلتهم الخطأ هنا، واللوحة تسحب عند الفتح فعلاً بعد اكتمال التحميل
    try { if (serverMode) pull(); } catch (e) { /* السكربت الرئيسي لم يكتمل بعد */ }
    timer = setInterval(() => { if (open && !busy && !disposed) { try { if (serverMode) pull(); } catch (e) { /* لا شيء */ } } }, 20000);
  }
  function dispose() { disposed = true; if (timer) clearInterval(timer); timer = 0; }

  window.MineMachineYard = { init, show, close, pull, dispose, noteMachineResults, render, syncBadge };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();