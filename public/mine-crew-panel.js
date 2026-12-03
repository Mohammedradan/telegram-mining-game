/* لوحة طاقم المنجم (المرحلة 3): توظيف عبر عمليات المزامنة (applyOpLocally + enqueueOp — نمط wsUpgrade)،
   إسناد واستلام خام عبر REST (/api/mine-workers/assign + /claim). الخادم مصدر الحقيقة: التسعير والهوية
   والإنتاج والسقف تُحسب هناك؛ هنا عرض + تفاؤل مؤقت يصحّحه الخادم عند أول مزامنة.
   لا ذهب ولا عمليات من هنا أبداً: كل ما يُعرض يأتي من state (الحالة الموثوقة) أو من رد الخادم. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const els = {
    overlay: $('crew-overlay'), gold: $('crew-gold'), daily: $('crew-daily'), count: $('crew-count'),
    hire: $('crew-hire'), list: $('crew-list'), note: $('crew-note'),
    claim: $('crew-claim'), claimAmount: $('crew-claim-amount'),
    badge: $('crew-hire-badge'), crewBtn: $('adv-btn-crew'),
  };
  let open = false, busy = false, timer = 0, lastRoster = null, disposed = false;
  const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const note = (text) => { if (els.note) els.note.textContent = String(text || ''); };
  const rules = () => (window.MineWorkers && window.PlatformRules) || null;
  const goldNow = () => num(window.state && window.state.gold);

  // ---------- التوظيف: تفاؤل محلي بنفس قواعد الخادم ثم enqueueOp ----------
  function crewCount() {
    if (lastRoster && Number.isFinite(lastRoster.count)) return lastRoster.count;
    return window.state && Array.isArray(window.state.sync?.workers) ? window.state.sync.workers.length : 0;
  }

  function hireCostOf(roleId) {
    const MW = rules();
    if (!MW) return 0;
    return MW.hireCost(roleId, crewCount());
  }
  function hire(roleId) {
    const MW = rules();
    if (!MW || busy) return;
    if (!window.serverMode) { note('التوظيف يتطلب اتصالاً بالخادم'); return; }
    const cost = hireCostOf(roleId);
    if (!cost || goldNow() < cost) { note('الذهب غير كافٍ لهذا التوظيف'); return; }
    if (crewCount() >= MW.MAX_WORKERS) { note('الطاقم مكتمل'); return; }
    if (typeof window.applyOpLocally === 'function') window.applyOpLocally(window.state, { type: 'hire_worker', item: roleId, cost });
    if (typeof window.enqueueOp === 'function') window.enqueueOp({ type: 'hire_worker', item: roleId });
    else { note('لا يمكن إرسال التوظيف الآن'); return; }
    note('بانتظار تأكيد الخادم للتوظيف…');
    render();
  }

  // ---------- الإسناد: REST (منفذ مخصص) — القرار التنظيمي لا يكلف ذهباً ----------
  async function assign(workerId, zone) {
    if (busy) return;
    if (!window.serverMode) { note('الإسناد يتطلب اتصالاً بالخادم'); return; }
    busy = true;
    try {
      const res = await fetch('/api/mine-workers/assign', {
        method: 'POST',
        headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: String(workerId), zone: zone === null ? null : Number(zone) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      note(zone === null ? 'عاد العامل إلى الرصيف' : `أُسند العامل إلى ${zoneLabel(zone)}`);
      if (data.roster) { lastRoster = data.roster; render(); }
      else await pull();
    } catch (e) {
      note(e && e.message ? e.message : 'تعذر تنفيذ الإسناد');
    } finally { busy = false; }
  }

  // ---------- الاستلام: REST /claim — الخام يُضاف للمحفظة عبر حالة الخادم الموثوقة ----------
  async function claim() {
    if (busy) return;
    if (!window.serverMode) { note('الاستلام يتطلب اتصالاً بالخادم'); return; }
    busy = true;
    try {
      const res = await fetch('/api/mine-workers/claim', {
        method: 'POST',
        headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        note(data.error || `HTTP ${res.status}`);
        if (data.roster) lastRoster = data.roster;
      } else {
        note(`استلمت ${data.produced} خاماً من عمالك — أُضيفت للمحفظة`);
        if (data.roster) lastRoster = data.roster;
        await refreshWallet();
      }
      render();
    } catch (e) {
      note(e && e.message ? e.message : 'تعذر الاستلام');
    } finally { busy = false; }
  }

  // بعد الاستلام: اعتماد حالة الخادم (الخام الجديد + الطاقم) عبر نفس مسار بقية الواجهة
  async function refreshWallet() {
    try {
      const res = await fetch('/api/me', { headers: window.authHeaders ? window.authHeaders() : {} });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof window.adoptServerState === 'function') window.adoptServerState(data);
    } catch (e) { /* المزامنة التالية ستصحّح */ }
  }

  // ---------- السحب من الخادم ----------
  async function pull() {
    if (busy || disposed || !window.serverMode) return null;
    busy = true;
    try {
      const res = await fetch('/api/mine-workers/status', { headers: window.authHeaders ? window.authHeaders() : { 'Content-Type': 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      lastRoster = data.roster || null;
      // الطاقم المؤكد من الخادم هو مصدر الحقيقة: يُخزَّن في state.sync.workers
      // ليلقاه updateUI/setHubCrew (المشهد الحي) بنفس مسار بقية الواجهة
      if (window.state) {
        window.state.sync = window.state.sync || {};
        window.state.sync.workers = (lastRoster && Array.isArray(lastRoster.workers) ? lastRoster.workers : []).map((w) => ({
          id: w.id, role: w.role, name: w.name, level: w.level, xp: w.xp, zone: w.zone, produced: w.produced,
        }));
      }
      render(); syncBadge();
      return data;
    } catch (e) {
      if (open) note(e && e.message ? e.message : 'تعذر الاتصال بخدمة الطاقم');
      return null;
    } finally { busy = false; }
  }

  // ---------- العرض ----------
  const zoneLabel = (zone) => {
    const mines = window.PlatformRules && window.PlatformRules.MINES;
    return Array.isArray(mines) && mines[zone] ? mines[zone].name : `منجم ${zone + 1}`;
  };
  const statusOf = (w) => {
    if (!w || w.zone === null || w.zone === undefined) return 'idle';
    const view = lastRoster && Array.isArray(lastRoster.workers) ? lastRoster.workers.find((x) => x && x.id === w.id) : null;
    return view ? view.status : 'working';
  };

  function render() {
    if (!els.overlay || els.overlay.hidden) return;
    const MW = rules();
    if (!MW) return;
    if (els.gold) els.gold.textContent = String(goldNow());
    const roster = lastRoster || { count: 0, max: MW.MAX_WORKERS, daily: { produced: 0, cap: MW.WORKER_DAILY_CAP }, hire: [], workers: [] };
    if (els.count) els.count.textContent = `${roster.count}/${roster.max}`;
    if (els.daily) els.daily.textContent = `${num(roster.daily && roster.daily.produced)}/${num(roster.daily && roster.daily.cap)}`;
    // أزرار التوظيف: السعر من النموذج المشترك؛ affordability من الخادم (lastRoster.hire) أو محلياً قبل أول سحب
    if (els.hire) {
      const hireRows = Array.isArray(roster.hire) && roster.hire.length ? roster.hire : MW.ROLES.map((role) => {
        const cost = MW.hireCost(role.id, roster.count);
        return { id: role.id, name: role.name, icon: role.icon, desc: role.desc, cost, affordable: goldNow() >= cost, maxed: roster.count >= roster.max };
      });
      els.hire.innerHTML = hireRows.map((h) => {
        const can = !h.maxed && h.affordable && !!window.serverMode;
        return `<button type="button" class="crew-hire-btn" data-crew-hire="${h.id}" ${can ? '' : 'disabled'} aria-label="توظيف ${h.name} — ${h.cost} ذهب">
          <svg class="ui-icon" aria-hidden="true"><use href="#${h.icon}"/></svg>
          <span class="crew-hire-name">${h.name}</span>
          <small class="crew-hire-desc">${h.desc || ''}</small>
          <b class="crew-hire-cost">${h.maxed ? 'مكتمل' : `${h.cost} 🪙`}</b>
        </button>`;
      }).join('');
    }
    // قائمة الطاقم: من لقطة الخادم إن وجدت، وإلا من حالة local (قبل أول سحب)
    const workers = roster.workers && roster.workers.length
      ? roster.workers
      : (window.state && Array.isArray(window.state.sync?.workers) ? window.state.sync.workers.map((w) => ({ id: w.id, role: w.role, name: w.name, level: w.level, xp: w.xp, zone: w.zone, produced: w.produced, status: 'idle' })) : []);
    if (els.list) {
      if (!workers.length) {
        els.list.innerHTML = '<p class="crew-empty">لا عمال بعد — وظّف أول عامل من الأعلى ليبدأ الإنتاج.</p>';
      } else {
        const mines = (window.PlatformRules && window.PlatformRules.MINES) || [];
        els.list.innerHTML = workers.map((w) => {
          const role = MW.roleById(w.role);
          if (!role) return '';
          const status = statusOf(w);
          const level = num(w.level) + 1;
          const xpNext = MW.xpForNext(level);
          const xpPct = level >= MW.MAX_LEVEL ? 100 : Math.min(100, (num(w.xp) / Math.max(1, xpNext)) * 100);
          const zoneOpts = mines.map((m, z) => `<option value="${z}" ${w.zone === z ? 'selected' : ''} ${m.unlocked === false ? 'disabled' : ''}>${m.name}</option>`).join('');
          return `<div class="crew-row" data-crew-id="${w.id}">
            <svg class="ui-icon crew-row-icon" aria-hidden="true"><use href="#${role.icon}"/></svg>
            <div class="crew-row-main">
              <b class="crew-row-name">${w.name || role.name}</b>
              <small class="crew-row-role">${role.name} · المستوى ${level}</small>
              <i class="crew-row-xp"><i style="width:${xpPct}%"></i></i>
              <small class="crew-row-produced">${num(w.produced)} خام · إنتاج ${num(w.yield)}/دورة</small>
            </div>
            <div class="crew-row-side">
              <span class="crew-row-status crew-row-status--${status}">${status === 'working' ? 'يعمل' : status === 'locked' ? 'مقفل' : 'راحة'}</span>
              <select class="crew-row-zone" data-crew-zone="${w.id}" aria-label="إسناد ${w.name}" ${busy ? 'disabled' : ''}>
                <option value="-1" ${(w.zone === null || w.zone === undefined) ? 'selected' : ''}>الرصيف</option>
                ${zoneOpts}
              </select>
            </div>
          </div>`;
        }).join('');
      }
    }
    // زر الاستلام: يظهر عند وجود عاملين على الأقل جاهزين معاً (nextClaimInSeconds <= 0)
    const working = Array.isArray(roster.workers) ? roster.workers.filter((w) => w && w.status === 'working') : [];
    const ready = working.length >= 2 && num(roster.nextClaimInSeconds) <= 0;
    if (els.claim) els.claim.hidden = !ready;
    if (els.claimAmount) {
      const pending = working.reduce((a, w) => a + num(w.yield), 0);
      els.claimAmount.textContent = ready ? String(pending) : '0';
    }
  }

  // الطاقم الحي في مشهد المنجم: شارة على زر الطاقم بعدد المؤوَّدين (المشهد نفسه يحدّثه updateUI)
  function syncBadge() {
    if (!els.badge) return;
    const count = crewCount();
    if (count > 0) { els.badge.hidden = false; els.badge.textContent = String(count); }
    else els.badge.hidden = true;
  }

  // ---------- الأحداث ----------
  function bind() {
    if (!els.overlay) return;
    if (els.hire) els.hire.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-crew-hire]') : null;
      if (btn && !btn.disabled) hire(btn.getAttribute('data-crew-hire'));
    });
    if (els.list) els.list.addEventListener('change', (e) => {
      const sel = e.target && e.target.closest ? e.target.closest('[data-crew-zone]') : null;
      if (!sel) return;
      const zone = Number(sel.value);
      assign(sel.getAttribute('data-crew-zone'), zone === -1 ? null : zone);
    });
    if (els.claim) els.claim.addEventListener('click', claim);
    if (els.crewBtn) els.crewBtn.addEventListener('click', () => { open ? close() : show(); });
    els.overlay.addEventListener('click', (e) => { if (e.target === els.overlay) close(); });
    const closeBtn = $('crew-close');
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

  // حكم الخادم على نتائج التوظيف/الإسناد في دفعة العمليات (يُستدعى من flushOps في index.html)
  function noteCrewResults(results) {
    if (!Array.isArray(results) || !results.length) return;
    const hires = results.filter((r) => r.type === 'hire_worker');
    const assigns = results.filter((r) => r.type === 'assign_worker');
    if (!hires.length && !assigns.length) return;
    const bad = hires.concat(assigns).find((r) => r.status === 'rejected' || r.status === 'invalid');
    if (bad) {
      note(bad.reason === 'max' ? 'الطاقم مكتمل — لا يمكن توظيف المزيد'
        : bad.reason === 'insufficient' ? 'رفض الخادم توظيفاً لا يغطيه رصيدك الحقيقي — صُحّحت الأرصدة'
        : bad.reason === 'locked' ? 'لا يمكن الإسناد إلى منجم مقفل'
        : 'رفض الخادم العملية');
      pull();
      return;
    }
    const hired = hires.filter((r) => r.status === 'ok').pop();
    if (hired) note(`توظيف مؤكد: ${hired.worker && hired.worker.name ? hired.worker.name : 'عامل جديد'} — المستوى 1، جاهز للإسناد`);
    render();
    pull();
  }

  function init() {
    if (!window.MineWorkers || !els.overlay) return;
    bind();
    // سحب أولي عند أول دخول في وضع الخادم + تحديث دوري واللوحة مفتوحة
    if (window.serverMode) pull();
    timer = setInterval(() => { if (open && !busy && !disposed && window.serverMode) pull(); }, 20000);
  }
  function dispose() { disposed = true; if (timer) clearInterval(timer); timer = 0; }

  window.MineCrewPanel = { init, show, close, pull, dispose, noteCrewResults, render, syncBadge };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
