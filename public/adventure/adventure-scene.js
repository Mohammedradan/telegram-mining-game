'use strict';
/* Stone Mine scene controller.
 *
 * Responsibilities, in order of importance:
 *   1. Turn keyboard / pointer / touch into an *input mask* and a list of discrete
 *      commands. It never edits the world directly.
 *   2. Run a fixed-step simulation locally (StoneMineRules.step) so the mine is playable
 *      while offline, and periodically ship the command log to the server, which replays
 *      it from the last authoritative snapshot. The client cannot mint ore: the server
 *      owns the snapshot, the mission counters and the warehouse totals.
 *   3. Paint the state with AdventureRenderer and mirror it into the DOM HUD at a low,
 *      fixed rate — no DOM writes per frame, no listeners created per frame.
 *
 * Everything is created once in `create()`. `destroy()` removes every listener it added,
 * which is what keeps Telegram tab switches and `visibilitychange` from leaking.
 */
(function (root, factory) {
  // `factory` builds the scene. It is called with a deps object: `{doc, win, rules, map,
  // camera, renderer}`. Node passes them explicitly (so this file is testable headlessly);
  // the browser resolves the globals the page already loaded and exposes `init(hooks)`.
  // `factory(deps)` closes over the deps and returns the module descriptor; the descriptor's
  // own `create(options)` is what builds a scene. Both loaders must therefore return the
  // *scene*, not the descriptor — `create(deps)` used to hand back `{create, …}` and every
  // caller silently got a descriptor instead of a game.
  if (typeof module === 'object' && module.exports) {
    module.exports = { create: (options) => factory(options).create(options) };
  } else {
    root.AdventureScene = {
      create: (options) => factory(options).create(options),
      init: (hooks) => {
        const overrides = hooks || {};
        const deps = {
          doc: root.document,
          win: root,
          rules: overrides.rules || root.StoneMineRules,
          map: overrides.map || root.StoneMineMap,
          camera: root.AdventureCamera,
          renderer: root.AdventureRenderer,
        };
        return factory(deps).create(Object.assign({}, deps, overrides));
      },
    };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createAdventureScene(deps) {
  const {
    doc, win, rules, map, camera: cameraModule, renderer,
  } = deps || {};

  const INPUT = rules ? rules.INPUT : Object.freeze({});
  // Two commands must never share a tick or the replay cannot tell them apart.
  const COMMAND_SPACING = 2;
  // How many times per second the DOM HUD may be written.
  const HUD_HZ = 8;
  const SYNC_HZ = 0.2;           // one server sync every 5s
  const MAX_OPS = 600;           // hard cap per batch, mirrored by the server

  const KEY_MAP = {
    ArrowLeft: INPUT.LEFT, KeyA: INPUT.LEFT,
    ArrowRight: INPUT.RIGHT, KeyD: INPUT.RIGHT,
    ArrowUp: INPUT.UP, KeyW: INPUT.UP,
    ArrowDown: INPUT.DOWN, KeyS: INPUT.DOWN,
    Space: INPUT.JUMP,
    ShiftLeft: INPUT.RUN, ShiftRight: INPUT.RUN,
    KeyF: INPUT.MINE,
    KeyE: INPUT.INTERACT,
  };

  /** Build the scene for one canvas. `options` (the deps) must carry doc, win and rules. */
  function create(options) {
    const opts = options || {};
    if (!doc || !win || !rules) throw new Error('AdventureScene requires doc, win and rules');
    const reduceMotion = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const canvas = doc.getElementById('adv-canvas');
    const rootEl = doc.getElementById('adv-scene');
    if (!canvas || !rootEl) return null;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;

    const assets = renderer.createAssets();
    const cam = cameraModule && cameraModule.create ? cameraModule.create({}) : null;

    let state = rules.freshState();
    let running = false;
    let paused = true;
    let lastTime = 0;
    let acc = 0;
    let rafId = 0;
    let view = { w: 800, h: 450, dpr: 1 };
    let quality = 'high';
    let backdrop = null;
    let cameraPos = { x: 0, y: 0 };
    let keyboardMask = 0;
    let stickMask = 0;
    let pointerDig = false;
    // Ordered op log: input runs and discrete commands interleaved exactly as they happened.
    // Ordering matters — the server must see `mine_start` at the same point in time the
    // player issued it, not after the whole movement batch.
    let ops = [];
    let lastSyncAt = 0;
    let hudAcc = 0;
    let lastContext = null;
    let sanctuaryAnnounced = false;
    let lastCommandTick = -99;
    let destroyed = false;
    const listeners = [];
    const now = () => (win.performance && win.performance.now ? win.performance.now() : Date.now());

    // ------------------------------------------------------------------ utilities
    const on = (target, type, handler, opt) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, handler, opt);
      // Teardown must never throw: a host page that half-supports the listener API (or a
      // test double) must still be able to destroy the scene without an exception storm.
      listeners.push(() => {
        if (typeof target.removeEventListener === 'function') target.removeEventListener(type, handler, opt);
      });
    };
    const $ = (id) => doc.getElementById(id);
    const setText = (id, text) => {
      const el = $(id);
      if (el && el.textContent !== String(text)) el.textContent = String(text);
    };
    const setHidden = (id, hidden) => {
      const el = $(id);
      if (el && el.hidden !== hidden) el.hidden = hidden;
    };
    // Which `lastEvents` entries are worth interrupting the player for. Everything else is
    // ambient (ore pieces, conveyor moves) and would drown the HUD if it were announced.
    const ANNOUNCE = {
      incident: (e) => [e.title || 'عطل في المنجم', 'warn'],
      machine_broke: (e) => (e.scripted ? null : ['تعطّلت آلة — اقترب منها للإصلاح', 'warn']),
      machine_repaired: () => ['أُصلحت الآلة ✓', 'ok'],
      part_crafted: (e) => [`صُنعت ${(e && e.output) || 1} قطعة غيار ✓ (${e && e.parts})`, 'ok'],
      vein_depleted: () => ['نفد العرق', 'warn'],
      gate_open: (e) => ['انفتح ' + (e.name || 'ممر جديد') + ' ✓', 'ok'],
      mission_complete: () => ['اكتملت المهمة! ✓', 'ok'],
      robot_low_battery: () => ['بطارية الروبوت منخفضة — عاد للرصيف للشحن', 'warn'],
      robot_maintenance: () => ['تعطّل روبوت من فرط التآكل — يحتاج صيانة', 'warn'],
      robot_blocked: (e) => [(e && e.reason === 'depleted') ? 'توقّف الروبوت — نفاد العرق' : 'تعذّر وصول الروبوت إلى موقعه', 'warn'],
      robot_repaired: () => ['أُصلح الروبوت ✓', 'ok'],
      rubble_chip: () => map.MAP.rockfall?.hazardType === 'guardian' ? ['تصدّع درع الحارس — واصل الضربات', 'warn'] : null,   // ambient feedback
      // A block of the wall came down: the doorway is wider by exactly that block.
      rubble_segment_down: (e) => [`انهارت كتلة من الركام — بقي ${(e && e.hp) || 0} ضربات`, 'ok'],
      rescue_done: (e) => map.MAP.rockfall?.hazardType === 'steam'
        ? [`أُنقذ ${(e && e.name) || 'العامل'} ✓ — أُعيد فتح الممر`, 'ok']
        : [`أُنقذ ${(e && e.name) || 'العامل'} ✓ — شكرك وفتح الممر`, 'ok'],
      guardian_defeated: (e) => [`هُزم ${(e && e.name) || 'حارس النجم'} ✓ — انفتح باب النواة`, 'ok'],
      emergency_shutdown: () => ['أُغلق صمام الطوارئ — خفّ ضغط البخار', 'ok'],
      steam_restart: () => ['عاد الضغط — أوقف الحفارة قبل دخول الممر', 'warn'],
      dust_overcome: () => map.MAP.rockfall?.hazardType === 'steam'
        ? ['أحرقك البخار — عدت إلى آخر نقطة حفظ', 'warn']
        : map.MAP.rockfall?.hazardType === 'guardian'
          ? ['أصابتك نبضة الحارس — عدت إلى آخر نقطة حفظ', 'warn']
          : ['خنقك الغبار — عدت إلى آخر نقطة حفظ', 'warn'],
      dust_warning: () => map.MAP.rockfall?.hazardType === 'steam'
        ? ['البخار يشتد — أوقف الحفارة فورًا', 'warn']
        : map.MAP.rockfall?.hazardType === 'guardian'
          ? ['الحارس يشحن نبضته — ابتعد عن الممر أو واجهه', 'warn']
          : ['الغبار يزداد كثافة — اخرج من خط الانهيار', 'warn'],

      checkpoint_reached: (e) => [`نقطة حفظ: ${(e && e.name) || ''} ✓ — سنعيدك إلى هنا إن سقطت`, 'ok'],
    };

    /** Turn per-tick simulation events into at most one toast per frame. */
    function announce(events) {
      if (!events || !events.length) return;
      for (const event of events) {
        const rule = ANNOUNCE[event.type];
        if (!rule) continue;
        const said = rule(event);
        if (said) toast(said[0], said[1]);
      }
    }

    const toast = (text, tone) => {
      const el = $('adv-status');
      if (!el) return;
      if (el.textContent === text && el.dataset.tone === (tone || 'info')) return;
      el.textContent = text;
      el.dataset.tone = tone || 'info';
      el.classList.remove('is-show');
      // Force a reflow only when the same element is reused, which is at most a few Hz.
      void el.offsetWidth;
      el.classList.add('is-show');
      win.clearTimeout(toast.timer);
      toast.timer = win.setTimeout(() => el.classList.remove('is-show'), 2600);
    };

    // ------------------------------------------------------------------ resizing
    function resize() {
      const rect = rootEl.getBoundingClientRect();
      const w = Math.max(240, Math.round(rect.width || win.innerWidth || 320));
      const h = Math.max(180, Math.round(rect.height || 480));
      const dpr = Math.min(win.devicePixelRatio || 1, 2.5);
      view = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      // Keep the physics viewport in CSS pixels: the renderer scales by dpr itself.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (cam) {
        // Snap on resize: a viewport change is not a walk, and lerping across it would
        // show the camera sliding over the map for a second.
        cameraPos = cam.jumpTo(cameraView());
      }
      // A narrower viewport drops the most expensive ambient effects first.
      quality = w * h > 700000 ? 'high' : w * h > 260000 ? 'mid' : 'low';
      rootEl.dataset.quality = quality;
      backdrop = renderer.makeBackdrop(Math.min(1400, Math.ceil(w * 1.6)), Math.ceil(h), 7);
    }

    // ------------------------------------------------------------------ input
    function recomputeMask() {
      return (keyboardMask | stickMask | (pointerDig ? INPUT.MINE : 0)) & rules.MASK;
    }

    function issue(type, extra, okayText) {
      const command = Object.assign({ type, tick: state.tick }, extra || {});
      if (state.tick - lastCommandTick < COMMAND_SPACING) return null;
      lastCommandTick = state.tick;
      const result = rules.applyCommand(state, command);
      if (result && result.ok) {
        pushOp({ t: 'c', command });
        // A command is applied outside the frame loop, so the events it produces would sit
        // in `lastEvents` until the next step overwrote them. Consume them here or the
        // player never sees the answer to the button they just pressed.
        announce(state.lastEvents.splice(0));
        if (okayText) toast(okayText, 'ok');
      } else if (result && result.reason && result.reason !== 'crew-only') {
        toast(reasonText(result.reason), 'warn');
      }
      hudDirty = true;
      return result;
    }

    function reasonText(reason) {
      switch (reason) {
        case 'out-of-reach': return 'اقترب من العرق أولاً';
        case 'empty': return 'لا يوجد خام هنا';
        case 'bag-full': return 'الحقيبة ممتلئة — فرّغها في المخزن';
        case 'crew-only': return 'هذا العرق مخصص للعامل';
        case 'warehouse-full': return 'المخزن ممتلئ';
        case 'no-ore': return 'الحقيبة فارغة';
        case 'not-near-warehouse': return 'اقترب من المخزن لتفريغ الحقيبة';
        case 'not-here': return 'اقترب من لوحة المخزن لتفريغ الحقيبة';
        case 'unknown-machine': return 'لا توجد آلة بهذا المعرف';
        case 'unknown-action': return 'أمر غير معروف';
        case 'broken': return 'الآلة معطلة — أصلحها أولاً';
        case 'not-broken': return 'الآلة سليمة ولا تحتاج إصلاحاً';
        case 'no-parts': return 'لا توجد قطع غيار — صنّع قطعة من الخام المتاح';
        case 'parts-full': return 'مخزون قطع الغيار ممتلئ';
        case 'no-copper': return 'تحتاج خامتي نحاس لتصنيع قطعة غيار';
        case 'no-iron': return 'تحتاج خامتين حديد لتصنيع قطعة غيار';
        case 'no-gold': return 'تحتاج خام ذهب لتصنيع هذه الوصفة';
        case 'unknown-recipe': return 'وصفة غير معروفة';
        case 'wrong-role': return 'هذه المهمة تتطلب فني الصيانة';
        case 'machine-broken': return 'الآلة معطلة — أصلحها قبل تكليف المشغّل';
        case 'busy': return 'العامل يؤدي مهمة حالياً';
        case 'not-idle': return 'العامل مشغول';
        case 'unknown-worker': return 'عامل غير معروف';
        case 'unknown-site': return 'موقع غير معروف';
        case 'unknown-robot': return 'روبوت غير معروف';
        case 'robot-busy': return 'الروبوت مشغول حالياً';
        case 'wrong-job': return 'هذه المهمة ليست ضمن مهمة هذا الروبوت';
        case 'out-of-radius': return 'الموقع خارج مدى الروبوت — رقِّ مستواه بزيادة العمل';
        case 'battery-low': return 'بطارية الروبوت منخفضة — انتظر شحنه عند الرصيف';
        case 'maintenance': return 'الروبوت في الصيانة — أصلحه أولاً';
        case 'not-damaged': return 'الروبوت سليم ولا يحتاج إصلاحاً';
        case 'not-near': return 'اقترب من الروبوت لإصلاحه';
        case 'out-of-body': return 'ابدأ العمل على الآلة مباشرة';
        case 'no-stop': return 'لا توجد محطة عربة هنا — اقترب من إحدى المحطات الثلاث';
        case 'already-here': return 'العربة عند محطتك — اصعد إليها واضغط للانطلاق';
        case 'no-target': return 'العربة تتحرك الآن — انتظر وصولها';
        default: return '';
      }
    }

    // ------------------------------------------------------------------ op log
    function pushOp(op) {
      const last = ops[ops.length - 1];
      if (op.t === 'i' && last && last.t === 'i' && last.mask === op.mask) {
        last.ticks += op.ticks;
      } else {
        ops.push(op);
      }
      if (ops.length > MAX_OPS) ops.splice(0, ops.length - MAX_OPS);
    }

    /** Drain the log. The host page owns the transport and the retry policy. */
    function takeBatch() {
      if (!ops.length) return null;
      // Never split an input run across two requests: the cut is always at an op boundary.
      const batch = { ops: ops.splice(0, MAX_OPS) };
      return batch;
    }

    /** Replace the local world with the server's. The server always wins. */
    function adoptAuthoritative(snapshot) {
      if (!snapshot) return;
      state = rules.hydrate(snapshot);
      if (cam) cameraPos = cam.jumpTo(cameraView());
      hudDirty = true;
      lastCommandTick = state.tick;
      refreshOpenSheet();
    }

    // ------------------------------------------------------------------ interaction context
    /** What can the player act on right now? Rendering and the context buttons share this. */
    function contextOf() {
      const p = state.player;
      const px = p.x + p.w / 2;
      const py = p.y + p.h;
      const near = (x, y, r) => Math.hypot(px - x, py - y) <= r;
      // Nearest mineable vein.
      let vein = null;
      let bestDist = Infinity;
      for (const spec of map.MAP.deposits) {
        if (spec.crewOnly) continue;
        const saved = state.deposits[spec.id];
        if (!saved || saved.remaining <= 0) continue;
        const d = Math.hypot(px - spec.x, py - (spec.y - 20));
        if (d < rules.REACH + 24 && d < bestDist) { bestDist = d; vein = spec; }
      }
      // Any silo door works: the rules store every warehouse into ONE ledger, so a world
      // with a second silo must not light the unload button only at the first one.
      const atWarehouse = map.MAP.machines.some((m) => m.kind === 'warehouse' && near(m.x + m.w / 2, m.y, 96));
      // Nearest machine — but the warehouse is a machine too, and its door is the one tile a
      // loaded miner stands on to tip his bag. When both are true the silo wins: `interact()`
      // checks `machine` first, so a warehouse picked here sent the press to
      // start/repair instead of unload and the bag never emptied. Skipping it here keeps
      // every consumer (interact, the highlight, the prompt) agreeing on one answer.
      let machine = null;
      for (const spec of map.MAP.machines) {
        if (spec.kind === 'warehouse' && atWarehouse) continue;
        if (near(spec.x + spec.w / 2, spec.y - spec.h / 2, 90)) { machine = spec; break; }
      }
      const liftSpec = map.MAP.lift;
      const atLift = near(liftSpec.x + liftSpec.w / 2, state.lift.y, 110);
      const rail = map.MAP.rail;
      const onCart = rules.onCart ? rules.onCart(state) : false;
      const atCartStop = Boolean(rail) && rail.stops.some((stop) => Math.abs(px - stop) < 64 && Math.abs(py - rail.y) < 8);
      const atCart = atCartStop || onCart;
      let secret = null;
      for (const s of map.MAP.secrets) {
        if (state.secrets.includes(s.id)) continue;
        if (near(s.x, s.y, 70)) { secret = s; break; }
      }
      return { vein, machine, atWarehouse, atLift, atCart, secret, px, py };
    }

    function drawTime() {
      return { cam, view, quality, reduced: reduceMotion };
    }

    // ------------------------------------------------------------------ mining
    function startDig() {
      pointerDig = true;
      if (!state.player.mining) issue('mine_start');
    }
    function stopDig() {
      pointerDig = false;
      if (state.player.mining) issue('mine_stop');
    }

    // ------------------------------------------------------------------ lift / machines / crew
    function callLift() {
      const result = issue('lift');
      if (result && result.ok) toast(result.action === 'ride' ? 'المصعد ينزل بك' : 'تم نداء المصعد', 'ok');
    }

    function callCart() {
      const result = issue('cart');
      if (result && result.ok) toast(result.action === 'ride' ? 'العربة تتحرك بك' : 'تم نداء العربة', 'ok');
    }

    function toggleMachine() {
      const spec = contextOf().machine;
      if (!spec) { toast('اقترب من آلة أولاً', 'warn'); return; }
      const machine = state.machines[spec.id];
      // A broken machine has exactly one legal action. Offering "start" here meant the
      // player pressed the button, the server refused with `broken`, and nothing on screen
      // said how to fix it — the repair command existed but was unreachable.
      let action;
      if (machine.broken) action = 'repair';
      else if (machine.status === 'working' || machine.status === 'starting') action = 'stop';
      else action = 'start';

      const result = issue('machine', { machineId: spec.id, action });
      if (!result || !result.ok) return;
      if (action === 'repair') toast('أُصلحت ' + labelOf(spec) + ' ✓', 'ok');
      else if (action === 'start') toast(labelOf(spec) + ' تعمل', 'ok');
      else toast(labelOf(spec) + ' متوقفة', 'ok');
    }

    function labelOf(spec) {
      if (spec && spec.label) return spec.label;
      switch (spec && spec.kind) {
        case 'drill': return 'الحفارة';
        case 'conveyor': return 'السير الناقل';
        case 'cart': return 'العربة';
        case 'warehouse': return 'المخزن';
        default: return 'الآلة';
      }
    }

    function machineSpecOfKind(kind) {
      return map.MAP.machines.find((spec) => spec.kind === kind) || null;
    }

    function machineStateOfKind(kind) {
      const spec = machineSpecOfKind(kind);
      return spec ? state.machines[spec.id] || null : null;
    }

    function unload() {
      const result = issue('unload');
      if (!result) return;
      if (result.ok) toast(result.amount ? `خُزّن ${result.amount} خامة (${result.total}/${result.capacity})` : 'الحقيبة فارغة', result.amount ? 'ok' : 'warn');
    }

    function interact() {
      const c = contextOf();
      if (c.secret) { issue('inspect'); return; }
      // The silo is checked first on purpose: it used to sit behind the machine branch and
      // the door never tipped a bag (see contextOf). The order here is the contract.
      if (c.atWarehouse) { unload(); return; }
      if (c.machine) { toggleMachine(); return; }
      if (c.atLift) { callLift(); return; }
      if (c.atCart) { callCart(); return; }
      if (c.vein) { startDig(); return; }
      toast('لا شيء قريب للتفاعل معه', 'warn');
    }

    // ------------------------------------------------------------------ operational sheets
    const SHEET_IDS = ['adv-world-sheet', 'adv-crew-sheet', 'adv-control-sheet', 'adv-repair-sheet', 'adv-warehouse-sheet', 'adv-manage-sheet', 'adv-missions-sheet'];
    let selectedWorker = null;
    let selectedRobot = null;
    let selectedRepairMachineId = (machineSpecOfKind('drill') || map.MAP.machines[0] || {}).id || '';

    function closeAllSheets(keepPaused) {
      let closedAny = false;
      for (const id of SHEET_IDS) {
        const el = $(id);
        if (el && !el.hidden) {
          el.hidden = true;
          if (id === 'adv-world-sheet') $('adv-worlds')?.setAttribute('aria-expanded', 'false');
          if (id === 'adv-manage-sheet') $('adv-manage')?.setAttribute('aria-expanded', 'false');
          if (id === 'adv-missions-sheet') $('adv-missions')?.setAttribute('aria-expanded', 'false');
          closedAny = true;
        }
      }
      if (closedAny && !keepPaused) {
        if (running) resume();
        canvas.focus && canvas.focus({ preventScroll: true });
      }
      return closedAny;
    }

    function openSheetById(id, renderFn, focusId) {
      const sheet = $(id);
      if (!sheet) return;
      closeAllSheets(true);
      sheet.hidden = false;
      if (id === 'adv-world-sheet') $('adv-worlds')?.setAttribute('aria-expanded', 'true');
      paused = true;
      releaseAll();
      if (renderFn) renderFn();
      if (focusId && $(focusId)) $(focusId).focus();
    }

    function openWorldSheet() {
      openSheetById('adv-world-sheet', opts.renderWorldPicker, 'adv-world-close');
      if (opts.onWorldPickerOpen) opts.onWorldPickerOpen();
    }

    // HUD v2: the management hub and the mission sheet. Both are pure re-housings of the
    // old always-on HUD (same buttons, same handlers); the sheet only controls when they
    // are on screen, never what they do.
    function openManageSheet() {
      const trigger = $('adv-manage');
      if (trigger) trigger.setAttribute('aria-expanded', 'true');
      openSheetById('adv-manage-sheet', null, 'adv-manage-close');
    }
    function closeManageSheet() {
      closeAllSheets(false);
    }
    function openMissionsSheet() {
      const trigger = $('adv-missions');
      if (trigger) trigger.setAttribute('aria-expanded', 'true');
      openSheetById('adv-missions-sheet', null, 'adv-missions-close');
    }
    function closeMissionsSheet() {
      closeAllSheets(false);
    }
    function closeWorldSheet() {
      closeAllSheets(false);
    }

    function refreshOpenSheet() {
      const worlds = $('adv-world-sheet');
      if (worlds && !worlds.hidden && opts.renderWorldPicker) opts.renderWorldPicker();
      const crew = $('adv-crew-sheet');
      if (crew && !crew.hidden) renderCrewSheet();
      const ctrl = $('adv-control-sheet');
      if (ctrl && !ctrl.hidden) renderControlSheet();
      const rep = $('adv-repair-sheet');
      if (rep && !rep.hidden) renderRepairSheet();
      const wh = $('adv-warehouse-sheet');
      if (wh && !wh.hidden) renderWarehouseSheet();
    }

    function crewRoleText(role, id) {
      if (id === 'worker-5') return 'منقّب العزلة';
      if (role === 'miner') return 'عامل حفر';
      if (role === 'hauler') return 'عامل نقل';
      if (role === 'mechanic') return 'فني صيانة';
      return 'مشغّل آلات';
    }

    function openCrewSheet() {
      openSheetById('adv-crew-sheet', renderCrewSheet, 'adv-crew-close');
    }
    function closeCrewSheet() {
      closeAllSheets(false);
    }
    function renderCrewSheet() {
      const list = $('adv-crew-list');
      const sites = $('adv-site-list');
      if (!list || !sites) return;
      list.textContent = '';
      sites.textContent = '';
      for (const worker of Object.values(state.crew)) {
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'adv-crew-row';
        row.id = `adv-crew-row-${worker.id}`;
        row.dataset.worker = worker.id;
        row.setAttribute('aria-pressed', String(selectedWorker === worker.id));
        const dot = doc.createElement('i');
        dot.className = `adv-dot adv-dot--${worker.status}`;
        const name = doc.createElement('b');
        name.textContent = crewRoleText(worker.role, worker.id);
        const info = doc.createElement('small');
        info.textContent = crewStatusText(worker);
        row.append(dot, name, info);
        row.addEventListener('click', () => { selectedWorker = worker.id; selectedRobot = null; renderCrewSheet(); });
        list.append(row);
      }
      renderRobotRows();
      const workerObj = selectedWorker ? state.crew[selectedWorker] : null;
      const robotObj = selectedRobot ? (state.robots || {})[selectedRobot] : null;
      const robotSpec = selectedRobot ? (map.MAP.robots || []).find((r) => r.id === selectedRobot) : null;
      const openGates = Array.isArray(state.openGates) ? state.openGates : [];
      for (const site of map.MAP.crewSites) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'adv-site-row';
        btn.id = `adv-site-row-${site.id}`;
        btn.textContent = site.label || site.id;
        const siteDep = site.deposit && map.MAP.deposits ? map.MAP.deposits.find((d) => d.id === site.deposit) : null;
        const locked = Boolean((site.requires && !openGates.includes(site.requires)) || (siteDep && siteDep.requires && !openGates.includes(siteDep.requires)));
        let disabled, act;
        if (robotObj) {
          // Robot context: only its own job, sites not taken by another robot.
          const busy = Object.values(state.robots || {}).some((w) => w.site === site.id && w.id !== robotObj.id);
          const wrongJob = !robotSpec || !robotSpec.allowed.includes(site.task);
          disabled = locked || busy || wrongJob || robotObj.status !== 'idle';
          act = () => {
            const result = issue('assign_robot', { robotId: robotObj.id, siteId: site.id });
            if (result && result.ok) { toast('تم التكليف — الروبوت في طريقه', 'ok'); closeCrewSheet(); }
          };
        } else {
          const busy = Object.values(state.crew).some((w) => w.site === site.id);
          const wrongRole = Boolean(site.task === 'repair' && workerObj && workerObj.role !== 'mechanic');
          disabled = !selectedWorker || locked || busy || wrongRole;
          act = () => {
            if (!selectedWorker) return;
            const result = issue('assign_worker', { workerId: selectedWorker, siteId: site.id });
            if (result && result.ok) { toast('تم التكليف — العامل في طريقه', 'ok'); closeCrewSheet(); }
          };
        }
        btn.disabled = disabled;
        btn.addEventListener('click', act);
        sites.append(btn);
      }
      renderRobotActions();
      $('adv-crew-badge') && ($('adv-crew-badge').hidden = false);
    }

    function robotLevelOf(robot) {
      // Level is derived from accrued work exactly as the server does — never from a client number.
      const ticks = rules.ROBOT_LEVEL_TICKS || 900;
      const max = rules.ROBOT_LEVEL_MAX || 5;
      return 1 + Math.min(max - 1, Math.floor((robot.work || 0) / ticks));
    }

    function robotStatusText(robot) {
      if (robot.status === 'assigned') return 'مُكلَّف — يستعد للانطلاق';
      if (robot.status === 'moving') return 'في الطريق…';
      if (robot.status === 'working') {
        const need = robot.task === 'mine' ? (rules.CREW_MINE_TICKS || 180)
          : robot.task === 'haul' ? (rules.CREW_HAUL_TICKS || 150)
          : (rules.MECHANIC_REPAIR_TICKS || 180);
        return `يعمل ${Math.min(100, Math.round(((robot.progress || 0) / need) * 100))}%`;
      }
      if (robot.status === 'charging') return 'يشحن عند الرصيف';
      if (robot.status === 'maintenance') return 'معطّل — يحتاج صيانة';
      if (robot.status === 'blocked') return `متعطل — ${blockedReasonText(robot.reason)}`;
      return 'جاهز';
    }

    function renderRobotRows() {
      const list = $('adv-robot-list');
      if (!list) return;
      list.textContent = '';
      const specs = map.MAP.robots || [];
      for (const spec of specs) {
        const robot = (state.robots || {})[spec.id];
        if (!robot) continue;
        const level = robotLevelOf(robot);
        const battery = Math.max(0, Math.min(100, Math.round(robot.battery || 0)));
        const wear = rules.ROBOT_WEAR_LIMIT ? Math.max(0, Math.round((1 - (robot.wear || 0) / rules.ROBOT_WEAR_LIMIT) * 100)) : 100;
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'adv-crew-row adv-robot-row';
        row.id = `adv-robot-row-${robot.id}`;
        row.dataset.robot = robot.id;
        row.setAttribute('aria-pressed', String(selectedRobot === robot.id));
        const dot = doc.createElement('i');
        dot.className = `adv-dot adv-dot--${robot.status}`;
        const name = doc.createElement('b');
        name.textContent = `${spec.label} — م${level}`;
        const info = doc.createElement('small');
        info.textContent = `${robotStatusText(robot)} · البطارية ${battery}% · المتانة ${wear}%`;
        row.append(dot, name, info);
        row.addEventListener('click', () => { selectedRobot = robot.id; selectedWorker = null; renderCrewSheet(); });
        list.append(row);
      }
    }

    function renderRobotActions() {
      const bar = $('adv-robot-actions');
      if (!bar) return;
      const robot = selectedRobot ? (state.robots || {})[selectedRobot] : null;
      if (!robot) { bar.hidden = true; return; }
      bar.hidden = false;
      const recallBtn = $('adv-robot-recall');
      const repairBtn = $('adv-robot-repair');
      if (recallBtn) recallBtn.disabled = robot.status === 'maintenance';
      const damaged = (robot.wear || 0) > 0 || robot.status === 'maintenance';
      if (repairBtn) repairBtn.disabled = !damaged;
    }

    function crewStatusText(worker) {
      if (worker.status === 'walking') return 'في الطريق…';
      if (worker.status === 'working') {
        const need = worker.task === 'mine' ? (rules.CREW_MINE_TICKS || 180)
          : worker.task === 'haul' ? (rules.CREW_HAUL_TICKS || 150)
          : worker.task === 'repair' ? (rules.MECHANIC_REPAIR_TICKS || 180)
          : 1;
        return `يعمل ${Math.min(100, Math.round(((worker.progress || 0) / need) * 100))}%`;
      }
      if (worker.status === 'returning') return 'عائد';
      if (worker.status === 'blocked') return `متعطل — ${blockedReasonText(worker.reason)}`;
      return 'جاهز';
    }

    /** Short Arabic cause for a `blocked`/`broken` machine or worker, from authoritative state. */
    function blockedReasonText(reason) {
      switch (reason) {
        case 'no-energy': return 'الطاقة غير كافية';
        case 'buffer-full': return 'العازل ممتلئ';
        case 'conveyor-full': return 'السير ممتلئ';
        case 'cart-full': return 'العربة ممتلئة';
        case 'warehouse-full': return 'المخزن ممتلئ';
        case 'seized': return 'انحشار بسبب التآكل';
        case 'no-path': return 'لا يوجد مسار للوصول';
        case 'depleted': return 'نفاد العرق';
        case 'no-parts': return 'لا توجد قطع غيار';
        case 'machine-broken': return 'الآلة معطلة';
        case 'locked': return 'مغلق خلف بوابة';
        default: return reason ? String(reason) : 'سبب غير معروف';
      }
    }

    function productionPerMin() {
      let rate = 0;
      const drill = machineStateOfKind('drill');
      if (drill && !drill.broken && drill.status === 'working') {
        rate += Math.round((60 * rules.FPS) / (rules.DRILL_PERIOD || 150));
      }
      for (const worker of Object.values(state.crew)) {
        if (worker.site && (worker.status === 'working' || worker.status === 'walking')) {
          const site = map.MAP.crewSites.find((cs) => cs.id === worker.site);
          if (site && site.task === 'mine') rate += 12;
        }
      }
      for (const robot of Object.values(state.robots || {})) {
        if (robot.site && (robot.status === 'working' || robot.status === 'moving')) {
          const site = map.MAP.crewSites.find((cs) => cs.id === robot.site);
          if (site && site.task === 'mine') rate += 12;
        }
      }
      return rate;
    }

    function machineStatusInfo(spec, m) {
      if (!m) return { label: 'غير متاح', tone: 'idle' };
      if (m.broken) return { label: 'معطل — يحتاج صيانة', tone: 'broken' };
      if (m.status === 'blocked') return { label: `متوقفة — ${blockedReasonText(m.reason)}`, tone: 'blocked' };
      if (m.status === 'working' || m.status === 'starting') return { label: 'قيد التشغيل', tone: 'working' };
      return { label: 'متوقف', tone: 'idle' };
    }

    function openControlSheet() {
      openSheetById('adv-control-sheet', renderControlSheet, 'adv-control-close');
    }
    function closeControlSheet() {
      closeAllSheets(false);
    }
    function openMenuSheet() {
      openSheetById('adv-menu-sheet', null, 'adv-menu-close');
    }
    function closeMenuSheet() {
      closeAllSheets(false);
    }
    function renderControlSheet() {
      const pwr = rules.powerStats ? rules.powerStats(state) : { percent: 100, workingCount: 0, brokenCount: 0 };
      setText('adv-ctrl-power', `${pwr.percent}%`);
      const pwrBar = $('adv-ctrl-power-bar');
      if (pwrBar) pwrBar.style.width = `${pwr.percent}%`;
      setText('adv-ctrl-rate', `${productionPerMin()} خام/د`);

      const crewArr = Object.values(state.crew);
      const activeCrew = crewArr.filter((w) => w.site && w.status !== 'idle').length;
      setText('adv-ctrl-crew', `${activeCrew}/${crewArr.length} نشط`);

      const machSpecs = map.MAP.machines.filter((m) => m.kind !== 'warehouse');
      const okCount = machSpecs.filter((sp) => state.machines[sp.id] && !state.machines[sp.id].broken).length;
      setText('adv-ctrl-machines', `${okCount}/${machSpecs.length} سليمة`);

      const alertEl = $('adv-ctrl-alert');
      if (alertEl) {
        const brokenSpec = machSpecs.find((sp) => state.machines[sp.id] && state.machines[sp.id].broken);
        const drainedSpec = machSpecs.find((sp) => {
          const m = state.machines[sp.id];
          return m && m.status === 'blocked' && m.reason === 'no-energy';
        });
        const whFull = state.warehouse.total >= state.warehouse.capacity;
        const robotMaint = Object.values(state.robots || {}).find((r) => r.status === 'maintenance');
        if (brokenSpec) {
          alertEl.hidden = false;
          alertEl.dataset.tone = 'danger';
          alertEl.textContent = `تنبيه عاجل: ${brokenSpec.label || labelOf(brokenSpec)} متوقفة عن العمل وتحتاج صيانة`;
        } else if (robotMaint) {
          alertEl.hidden = false;
          alertEl.dataset.tone = 'warn';
          alertEl.textContent = 'تنبيه الروبوتات: روبوت متعطل من فرط التآكل — اذهب إليه ومعك قطعة غيار لإصلاحه';
        } else if (drainedSpec) {
          alertEl.hidden = false;
          alertEl.dataset.tone = 'warn';
          alertEl.textContent = `تنبيه الطاقة: ${drainedSpec.label || labelOf(drainedSpec)} متوقفة لنفاذ الطاقة — أوقف آلات أخرى أو انتظر امتلاءها`;
        } else if (whFull) {
          alertEl.hidden = false;
          alertEl.dataset.tone = 'warn';
          alertEl.textContent = 'تنبيه المخزن: الصومعة ممتلئة بالكامل — اشحن الخام لحسابك لإخلاء السعة';
        } else if ((state.parts || 0) === 0) {
          alertEl.hidden = false;
          alertEl.dataset.tone = 'warn';
          alertEl.textContent = 'تنبيه الصيانة: نفدت قطع الغيار الاحتياطية — صنّع قطعة من الخام';
        } else {
          alertEl.hidden = true;
          alertEl.dataset.tone = 'ok';
        }
      }

      const listEl = $('adv-ctrl-machine-list');
      if (listEl) {
        listEl.textContent = '';
        for (const spec of machSpecs) {
          const m = state.machines[spec.id];
          const dur = rules.durabilityPct ? rules.durabilityPct(m) : 100;
          const energy = m ? Math.max(0, Math.min(100, Math.round(m.energy == null ? 100 : m.energy))) : 100;
          const info = machineStatusInfo(spec, m);
          const row = doc.createElement('div');
          row.className = `adv-ctrl-row adv-ctrl-row--${info.tone}`;

          const title = doc.createElement('div');
          title.className = 'adv-ctrl-row-main';
          const b = doc.createElement('b');
          b.textContent = spec.label || labelOf(spec);
          const small = doc.createElement('small');
          small.textContent = `${info.label} · المتانة ${dur}% · الطاقة ${energy}%`;
          title.append(b, small);

          const actionBtn = doc.createElement('button');
          actionBtn.type = 'button';
          actionBtn.className = m && m.broken ? 'adv-chip-btn adv-chip-btn--warn' : 'adv-chip-btn';
          actionBtn.textContent = m && m.broken ? 'صيانة' : 'فحص';
          actionBtn.addEventListener('click', () => {
            selectedRepairMachineId = spec.id;
            openRepairSheet(spec.id);
          });

          row.append(title, actionBtn);
          listEl.append(row);
        }
      }
    }

    function pickDefaultRepairTarget() {
      const machSpecs = map.MAP.machines.filter((m) => m.kind !== 'warehouse');
      const broken = machSpecs.find((sp) => state.machines[sp.id] && state.machines[sp.id].broken);
      if (broken) return broken.id;
      const worn = machSpecs
        .slice()
        .sort((a, b) => ((state.machines[b.id] && state.machines[b.id].wear) || 0) - ((state.machines[a.id] && state.machines[a.id].wear) || 0))[0];
      return (worn && worn.id) || (machSpecs[0] && machSpecs[0].id) || '';
    }

    function openRepairSheet(machineId) {
      selectedRepairMachineId = machineId || pickDefaultRepairTarget();
      openSheetById('adv-repair-sheet', renderRepairSheet, 'adv-repair-close');
    }
    function closeRepairSheet() {
      closeAllSheets(false);
    }
    function renderRepairSheet() {
      const machSpecs = map.MAP.machines.filter((m) => m.kind !== 'warehouse');
      if (!state.machines[selectedRepairMachineId]) {
        selectedRepairMachineId = pickDefaultRepairTarget();
      }
      const spec = machSpecs.find((sp) => sp.id === selectedRepairMachineId) || machSpecs[0];
      const m = spec ? state.machines[spec.id] : null;
      const dur = rules.durabilityPct ? rules.durabilityPct(m) : 100;

      const targetsEl = $('adv-repair-targets');
      if (targetsEl) {
        targetsEl.textContent = '';
        for (const sp of machSpecs) {
          const st = state.machines[sp.id];
          const chip = doc.createElement('button');
          chip.type = 'button';
          chip.className = 'adv-target-chip' + (st && st.broken ? ' is-broken' : '');
          chip.setAttribute('aria-pressed', String(sp.id === selectedRepairMachineId));
          chip.textContent = (sp.label || labelOf(sp)) + (st && st.broken ? ' ⚠' : '');
          chip.addEventListener('click', () => {
            selectedRepairMachineId = sp.id;
            renderRepairSheet();
          });
          targetsEl.append(chip);
        }
      }

      setText('adv-repair-machine-name', spec ? (spec.label || labelOf(spec)) : '—');
      let reason = 'المعدّة بحالة تشغيلية ممتازة ولا تعاني من تآكل.';
      if (m && m.broken) {
        reason = spec.kind === 'drill'
          ? 'انحشار رأس الحفر وتآكل التروس بسبب ضغط الصخور.'
          : 'توقف ميكانيكي طارئ يستدعي استبدال قطعة غيار.';
      } else if (m && m.wear > 0) {
        reason = `تآكل تشغيلي بنسبة ${100 - dur}% — يمكن إجراء صيانة وقائية.`;
      }
      setText('adv-repair-reason', reason);
      setText('adv-repair-durability-pct', `${dur}%`);
      const durBar = $('adv-repair-durability-bar');
      if (durBar) {
        durBar.style.width = `${dur}%`;
        durBar.dataset.tone = dur <= 25 ? 'danger' : dur <= 65 ? 'warn' : 'ok';
      }

      const parts = state.parts || 0;
      const partsCap = rules.SPARE_PARTS_CAP || 12;
      setText('adv-repair-parts-count', `${parts} / ${partsCap} قطع`);

      const craftButtons = { 'part-copper': 'adv-craft-part', 'part-iron': 'adv-craft-part-iron', 'part-gold': 'adv-craft-part-gold' };
      const recipes = (rules.CRAFT_RECIPES && rules.CRAFT_RECIPES.length)
        ? rules.CRAFT_RECIPES
        : [{ id: 'part-copper', label: 'قطعة نحاسية', inputs: { copper: rules.CRAFT_PART_COPPER || 2 }, output: 1, inputsLabel: `${rules.CRAFT_PART_COPPER || 2} نحاس` }];
      for (const recipe of recipes) {
        const btn = $(craftButtons[recipe.id]);
        if (!btn) continue;
        const enough = Object.entries(recipe.inputs).every(([ore, count]) => {
          const have = (Number(state.bag[ore]) || 0) + ((state.warehouse.stored && Number(state.warehouse.stored[ore])) || 0);
          return have >= count;
        });
        const haveFor = (ore) => (Number(state.bag[ore]) || 0) + ((state.warehouse.stored && Number(state.warehouse.stored[ore])) || 0);
        const availableText = Object.keys(recipe.inputs).map((ore) => haveFor(ore)).join('/');
        btn.disabled = parts + recipe.output > partsCap || !enough;
        btn.textContent = `${recipe.label} (${recipe.inputsLabel} · متاح ${availableText})`;
      }

      const c = contextOf();
      const nearSelected = Boolean(c.machine && spec && c.machine.id === spec.id);
      const needsFix = Boolean(m && (m.broken || m.wear > 0));
      const repairNowBtn = $('adv-repair-now');
      if (repairNowBtn) {
        repairNowBtn.disabled = !m || !m.broken || parts < 1 || !nearSelected;
        if (!m || !m.broken) repairNowBtn.textContent = 'الآلة غير معطلة حالياً';
        else if (parts < 1) repairNowBtn.textContent = 'يلزم قطعة غيار للإصلاح';
        else if (!nearSelected) repairNowBtn.textContent = 'اقترب من الآلة للإصلاح المباشر';
        else repairNowBtn.textContent = 'إصلاح فوري (يستهلك 1 قطعة غيار)';
      }

      const dispatchBtn = $('adv-repair-dispatch');
      if (dispatchBtn) {
        const repairSite = map.MAP.crewSites.find((cs) => cs.task === 'repair' && cs.machine === (spec && spec.id));
        const mechanic = Object.values(state.crew).find((w) => w.role === 'mechanic');
        if (!repairSite || !mechanic) {
          dispatchBtn.disabled = true;
          dispatchBtn.textContent = 'الإصلاح الآلي غير متاح لهذه الآلة';
        } else if (mechanic.site === repairSite.id) {
          dispatchBtn.disabled = true;
          dispatchBtn.textContent = 'فني الصيانة في طريقه / يصلح حالياً…';
        } else if (!needsFix || parts < 1 || mechanic.status !== 'idle') {
          dispatchBtn.disabled = true;
          dispatchBtn.textContent = parts < 1 ? 'وفّر قطعة غيار لإرسال الفني' : !needsFix ? 'لا توجد صيانة مطلوبة' : 'فني الصيانة مشغول حالياً';
        } else {
          dispatchBtn.disabled = false;
          dispatchBtn.textContent = 'إرسال فني الصيانة (1 قطعة غيار)';
        }
      }
    }

    function openWarehouseSheet() {
      openSheetById('adv-warehouse-sheet', renderWarehouseSheet, 'adv-warehouse-close');
    }
    function closeWarehouseSheet() {
      closeAllSheets(false);
    }
    function renderWarehouseSheet() {
      const cap = state.warehouse.capacity || 50;
      const tot = state.warehouse.total || 0;
      const pct = Math.max(0, Math.min(100, Math.round((tot / cap) * 100)));
      setText('adv-silo-cap-text', `${tot} / ${cap}`);
      const capBar = $('adv-silo-cap-bar');
      if (capBar) capBar.style.width = `${pct}%`;

      const inTransit = (machineStateOfKind('drill')?.buffer || 0)
        + (machineStateOfKind('conveyor')?.cargo || 0)
        + (machineStateOfKind('cart')?.cargo || 0);
      setText('adv-silo-transit', `قيد النقل على الخط والعربة: ${inTransit} خامة · في الحقيبة: ${rules.bagTotal(state)}/${rules.BAG_CAPACITY}`);

      const oresEl = $('adv-silo-ores');
      if (oresEl) {
        oresEl.textContent = '';
        const items = [
          ['copper', 'نحاس خام', '#d98a4e'],
          ['iron', 'حديد صلب', '#9fb3c8'],
          ['gold', 'ذهب نقي', '#f5c451'],
          ['crystal', 'بلور نادر', '#6ee7f9'],
        ];
        for (const [key, label, color] of items) {
          const card = doc.createElement('div');
          card.className = 'adv-silo-ore';
          card.dataset.ore = key;
          const swatch = doc.createElement('span');
          swatch.className = 'adv-ore-dot';
          swatch.style.background = color;
          const title = doc.createElement('small');
          title.textContent = label;
          const val = doc.createElement('strong');
          val.textContent = String((state.warehouse.stored && state.warehouse.stored.copper !== undefined ? state.warehouse.stored[key] : 0) || 0);
          card.append(swatch, title, val);
          oresEl.append(card);
        }
      }

      const bud = opts.budget ? opts.budget() : null;
      if (bud && typeof bud.limit === 'number') {
        setText('adv-silo-budget', `حصة الشحن اليومية: متبقٍ ${bud.remaining} من ${bud.limit} خامة`);
      } else {
        setText('adv-silo-budget', 'حصة الشحن اليومية: متاحة بالكامل');
      }

      const c = contextOf();
      const bagCount = rules.bagTotal(state);
      const unloadBtn = $('adv-silo-unload-bag');
      if (unloadBtn) {
        unloadBtn.disabled = !c.atWarehouse || bagCount <= 0 || tot >= cap;
        unloadBtn.textContent = bagCount <= 0
          ? 'الحقيبة فارغة'
          : !c.atWarehouse
            ? `اقترب من المخزن لتفريغ (${bagCount})`
            : `تفريغ الحقيبة في المخزن (${bagCount})`;
      }

      const shipBtn = $('adv-silo-ship');
      if (shipBtn) {
        const noBudget = Boolean(bud && typeof bud.remaining === 'number' && bud.remaining <= 0);
        shipBtn.disabled = tot <= 0 || noBudget;
        shipBtn.textContent = noBudget
          ? 'اكتملت حصة الشحن اليومية'
          : tot <= 0
            ? 'المخزن فارغ حالياً'
            : `شحن ${tot} خامة لحسابك ⬆`;
      }
    }

    // ------------------------------------------------------------------ HUD
    let hudDirty = true;
    function paintHud() {
      if (!hudDirty && !state.player.mining) return;
      hudDirty = false;
      const counters = state.mission.counters;
      setText('adv-gold', opts.gold ? opts.gold() : 0);
      setText('adv-energy', opts.energy ? opts.energy() : 0);
      // عرض الخامات الفردية في الشريط المختصر
      const bag = state.bag || {};
      const stored = (state.warehouse && state.warehouse.stored) || {};
      setText('adv-copper', (bag.copper || 0) + (stored.copper || 0));
      setText('adv-iron', (bag.iron || 0) + (stored.iron || 0));
      setText('adv-crystal', (bag.crystal || 0) + (stored.crystal || 0));
      setText('adv-level-mini', opts.levelText ? opts.levelText().replace('المستوى ', 'ل.') : 'ل.1');
      const pct = opts.xpPercent ? Math.max(0, Math.min(100, Math.round(opts.xpPercent()))) : 0;
      setText('adv-xp', `${pct}%`);
      const fill = $('adv-xp-fill');
      if (fill && fill.style.width !== `${pct}%`) fill.style.width = `${pct}%`;
      const track = fill && fill.parentElement;
      if (track) track.setAttribute('aria-valuenow', String(pct));

      // تحديث العناصر القديمة للحفاظ على التوافق مع الاختبارات
      setText('adv-name', opts.name ? opts.name() : 'المعدّن');
      setText('adv-level', opts.levelText ? opts.levelText() : 'المستوى 1');

      // تحديث مؤشرات الإنتاج في الشريط المختصر
      setText('adv-production-rate', `${productionPerMin()} خام/د`);
      const whCap = state.warehouse.capacity || 0;
      const whTot = state.warehouse.total || 0;
      setText('adv-warehouse-fill', `${whTot}/${whCap}`);

      // Mission checklist comes from the selected mine's data, never from the presentation.
      const steps = $('adv-quest-steps');
      const mission = map.MAP.mission;
      if (steps) {
        const items = (mission.steps || []).map((step) => ({
          id: step.id,
          label: step.label,
          value: Math.min(Number(step.target) || 0, Number(counters[step.counter]) || 0),
          target: Number(step.target) || 0,
        }));
        const signature = items.map((item) => `${item.id}:${item.value}`).join('|') + state.mission.completed;
        if (steps.dataset.sig !== signature) {
          steps.dataset.sig = signature;
          steps.textContent = '';
          for (const item of items) {
            const li = doc.createElement('li');
            li.className = item.value >= item.target ? 'is-done' : '';
            const box = doc.createElement('i');
            if (item.value >= item.target) box.className = 'is-check';
            const span = doc.createElement('span');
            span.textContent = item.label;
            const num = doc.createElement('em');
            num.textContent = `${item.value}/${item.target}`;
            li.append(box, span, num);
            steps.append(li);
          }
        }
      }
      setText('adv-quest-name', state.mission.completed ? 'اكتملت المهمة ✓' : mission.title || 'مهمة المنجم');

      // HUD v2 mission chip: the same numbers the sheet shows, compressed into one line so
      // the player can read progress without opening anything.
      const stepCount = (mission.steps || []).length;
      const doneCount = (mission.steps || []).filter((step) => (Number(counters[step.counter]) || 0) >= (Number(step.target) || 0)).length;
      const taskTitle = $('adv-task-title');
      if (taskTitle) setText('adv-task-title', state.mission.completed ? 'اكتملت المهمة' : (mission.title || 'مهمة المنجم'));
      setText('adv-task-count', `${doneCount}/${stepCount}`);
      const taskChip = $('adv-missions');
      if (taskChip && taskChip.dataset.done !== String(Boolean(state.mission.completed))) {
        taskChip.dataset.done = String(Boolean(state.mission.completed));
      }

      // Context rail v2: only the commands that are possible from where the player stands.
      // A greyed button the player cannot use is noise over the scene; the management
      // sheet keeps every tab reachable, so nothing is lost by hiding the inactive ones.
      const ctx = contextOf();
      const rail = {
        'adv-btn-machine': Boolean(ctx.machine),
        'adv-btn-lift': Boolean(ctx.atLift),
        'adv-btn-cart': Boolean(ctx.atCart),
        'adv-btn-unload': Boolean(ctx.atWarehouse && rules.bagTotal(state) > 0),
        'adv-btn-warehouse': state.warehouse.total > 0,
        'adv-btn-collect': state.warehouse.total > 0,
        'adv-btn-inspect': Boolean(ctx.secret),
      };
      for (const [id, shown] of Object.entries(rail)) {
        const el = $(id);
        if (!el) continue;
        const want = shown ? '' : 'none';
        if (el.style.display !== want) el.style.display = want;
      }
      const stackEl = doc.querySelector && doc.querySelector('.adv-stack');
      if (stackEl) {
        const anyShown = Object.values(rail).some(Boolean);
        const wantStack = anyShown ? '' : 'none';
        if (stackEl.style.display !== wantStack) stackEl.style.display = wantStack;
      }

      // Context buttons: enabled only where the action is genuinely possible.
      const c = contextOf();
      const btnControl = $('adv-btn-control');
      const ctrlBadge = $('adv-control-badge');
      const btnAssign = $('adv-btn-assign');
      const btnMachine = $('adv-btn-machine');
      const btnLift = $('adv-btn-lift');
      const btnCart = $('adv-btn-cart');
      const btnUnload = $('adv-btn-unload');
      const btnWarehouse = $('adv-btn-warehouse');
      const btnCollect = $('adv-btn-collect');
      const btnInspect = $('adv-btn-inspect');
      const mark = (el, active) => {
        if (!el) return;
        const wanted = active ? 'true' : 'false';
        if (el.dataset.on !== wanted) { el.dataset.on = wanted; el.classList.toggle('is-on', active); }
      };
      const anyBroken = Object.values(state.machines).some((m) => m && m.broken);
      const whFull = state.warehouse.total >= state.warehouse.capacity;
      mark(btnControl, anyBroken || whFull);
      if (ctrlBadge) ctrlBadge.hidden = !(anyBroken || whFull);
      mark(btnMachine, Boolean(c.machine));
      mark(btnLift, c.atLift);
      mark(btnCart, c.atCart);
      mark(btnUnload, c.atWarehouse && rules.bagTotal(state) > 0);
      mark(btnWarehouse, state.warehouse.total > 0);
      mark(btnCollect, state.warehouse.total > 0);
      mark(btnInspect, Boolean(c.secret));
      if (btnInspect) btnInspect.classList.toggle('adv-round--hidden', !c.secret);
      if (btnAssign) {
        const working = Object.values(state.crew).filter((w) => w.site).length;
        btnAssign.dataset.busy = working ? 'true' : 'false';
      }
      if (!sanctuaryAnnounced && typeof map.roomAt === 'function' && state.player) {
        const room = map.roomAt(map.MAP, state.player.x + state.player.w / 2, state.player.y + state.player.h);
        if (room && room.id === 'sanctuary') {
          sanctuaryAnnounced = true;
          toast('وصلت إلى منجم العزلة — عرق ذهب متاح لك وللعمال والروبوت', 'ok');
        }
      }
      refreshOpenSheet();
      // Mining bar: a lossless mirror of the authoritative swing progress.
      const bar = $('adv-minebar');
      const fillEl = $('adv-minebar-fill');
      if (bar && fillEl) {
        const mining = state.player.mining;
        if (mining) {
          if (mining.rockfall && map.MAP.rockfall) {
            const rub = map.MAP.rockfall.rubble;
            const hp = (state.script && state.script.rockfall && state.script.rockfall.hp) || rub.hp;
            // The wall is a face of blocks: progress belongs to the block under the pickaxe.
            const block = (map.MAP.rockfall.segments || []).find((seg) => seg.id === mining.segmentId) || rub;
            const pctMine = Math.max(0, Math.min(100, Math.round(((mining.ticks || 0) / (block.ticksPerHit || rub.ticksPerHit)) * 100)));
            bar.hidden = false;
            fillEl.style.width = `${pctMine}%`;
            const blocksLeft = (map.MAP.rockfall.segments || []).filter((seg) => {
              const left = state.script && state.script.rockfall && state.script.rockfall.segments
                ? state.script.rockfall.segments[seg.id] : seg.hp;
              return Number.isFinite(left) ? left > 0 : true;
            }).length;
            setText('adv-minebar-label', blocksLeft > 1
              ? `إزاحة الركام — ${blocksLeft} كتل متبقية (${hp} ضربات)`
              : `إزاحة الركام — ${hp} ضربات متبقية`);
          } else {
            const spec = map.MAP.deposits.find((v) => v.id === mining.depositId);
            const ticks = rules.MINE_TICKS[mining.ore] || rules.MINE_TICKS.copper;
            const pctMine = Math.max(0, Math.min(100, Math.round(((mining.ticks || 0) / ticks) * 100)));
            bar.hidden = false;
            fillEl.style.width = `${pctMine}%`;
            setText('adv-minebar-label', spec ? `${oreName(mining.ore)} ${pctMine}%` : `جارٍ التعدين ${pctMine}%`);
          }
        } else if (!bar.hidden) {
          bar.hidden = true;
        }
      }
    }

    function oreName(ore) {
      return ore === 'gold' ? 'ذهب' : ore === 'iron' ? 'حديد' : ore === 'crystal' ? 'بلور' : 'نحاس';
    }

    // ------------------------------------------------------------------ main loop
    function frame(t) {
      if (destroyed) return;
      rafId = win.requestAnimationFrame(frame);
      if (!running) return;
      if (!lastTime) lastTime = t;
      const elapsed = Math.min(0.25, Math.max(0, (t - lastTime) / 1000));
      lastTime = t;
      if (!paused) {
        acc += elapsed;                 // seconds
        const stepSec = 1 / rules.FPS;  // seconds per simulation tick
        let guard = 0;
        while (acc >= stepSec && guard++ < 8) {
          acc -= stepSec;
          const mask = recomputeMask();
          rules.step(state, mask);
          pushOp({ t: 'i', mask, ticks: 1 });
          // Speak the simulation's own output. Until now nothing read `lastEvents`, so a
          // drill could seize and the player would see only a machine that stopped moving.
          // `applyCommand` *appends* to this list rather than replacing it, so entries from
          // an earlier tick survive into the next one; consume them or the stale
          // "it broke" message re-fires on top of the "it's fixed" one.
          announce(state.lastEvents.splice(0));
          if (state.status !== 'playing') { running = false; toast('انتهت الجولة', 'warn'); break; }
        }
        followCamera(elapsed);
        if (ops.length > MAX_OPS * 0.8 && now() - lastSyncAt > 1000 / SYNC_HZ && opts.onBatch) {
          lastSyncAt = now();
          opts.onBatch(takeBatch());
        }
      }
      renderFrame(t);
      hudAcc += elapsed;
      if (hudAcc >= 1 / HUD_HZ) { hudAcc = 0; paintHud(); }
    }

    /** The camera's input contract: where the player is and how big the world is. */
    function cameraView() {
      const p = state.player;
      return {
        x: p.x + p.w / 2,
        y: p.y + p.h,
        w: 0,
        h: 0,
        facing: p.facing || 1,
        worldW: map.WIDTH,
        worldH: map.HEIGHT,
        viewW: view.w,
        viewH: view.h,
      };
    }

    function followCamera(elapsed) {
      if (!cam) return;
      cameraPos = cam.update(cameraView(), elapsed);
    }

    function renderFrame(t) {
      const c = contextOf();
      const cx = c.vein ? c.vein.x : c.machine ? c.machine.x + c.machine.w / 2 : c.secret ? c.secret.x : c.px;
      const cy = c.vein ? c.vein.y - 58 : c.machine ? c.machine.y - c.machine.h - 14 : c.secret ? c.secret.y - 46 : c.py - 52;
      const prompt = state.player.mining ? null : (c.vein || c.machine || c.secret)
        ? { x: cx, y: cy, glyph: c.vein ? '⛏' : c.secret ? '★' : '⚙' }
        : null;
      lastContext = c;
      renderer.draw(ctx, {
        state, map, camera: cameraPos, view, assets, backdrop,
        quality, reduced: reduceMotion, time: t, prompt,
      });
    }

    // ------------------------------------------------------------------ lifecycle
    function resume() {
      if (!running) {
        running = true;
        rafId = win.requestAnimationFrame(frame);
      }
      paused = false;
      lastTime = 0;
      acc = 0;
    }
    function pause() {
      paused = true;
      releaseAll();
    }
    function releaseAll() {
      keyboardMask = 0;
      stickMask = 0;
      if (pointerDig) stopDig();
      pointerDig = false;
      knobReset();
    }
    function knobReset() {
      const knob = $('adv-knob');
      if (knob) knob.style.transform = 'translate(-50%, -50%)';
      const pad = $('adv-pad');
      if (pad) pad.dataset.dir = 'none';
    }

    // ------------------------------------------------------------------ keyboard
    function onKeyDown(event) {
      if (rootEl.hidden) return;
      if (event.code === 'Escape') {
        if (closeAllSheets(false)) { event.preventDefault(); return; }
      }
      if (!running || paused) return;
      const tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.code === 'KeyE' && !event.repeat) {
        event.preventDefault();
        interact();
        return;
      }
      if (event.code === 'KeyF' && !event.repeat) {
        event.preventDefault();
        startDig();
        return;
      }
      const bit = KEY_MAP[event.code];
      if (bit === undefined) return;
      // Space and arrows would scroll the page behind the mine; they never do here.
      event.preventDefault();
      keyboardMask |= bit;
    }
    function onKeyUp(event) {
      const bit = KEY_MAP[event.code];
      if (bit === undefined) return;
      keyboardMask &= ~bit;
      if (event.code === 'KeyF') stopDig();
    }

    // ------------------------------------------------------------------ touch stick
    let stickPointer = null;
    let stickOrigin = 0;
    function stickMove(clientX) {
      if (stickPointer === null) return;
      const dx = clientX - stickOrigin;
      const dir = dx > 14 ? 1 : dx < -14 ? -1 : 0;
      stickMask = dir > 0 ? INPUT.RIGHT : dir < 0 ? INPUT.LEFT : 0;
      if (Math.abs(dx) > 60) stickMask |= INPUT.RUN;
      const knob = $('adv-knob');
      if (knob) knob.style.transform = `translate(calc(-50% + ${Math.max(-1, Math.min(1, dx / 60)) * 26}px), -50%)`;
      const pad = $('adv-pad');
      if (pad) pad.dataset.dir = dir > 0 ? 'right' : dir < 0 ? 'left' : 'none';
    }
    function stickEnd() {
      stickPointer = null;
      stickMask = 0;
      knobReset();
    }

    // ------------------------------------------------------------------ wiring (once)
    on(win, 'resize', resize);
    on(win, 'orientationchange', () => win.setTimeout(resize, 120));
    on(doc, 'keydown', onKeyDown);
    on(doc, 'keyup', onKeyUp);
    on(win, 'blur', () => { releaseAll(); });
    on(doc, 'visibilitychange', () => {
      if (doc.hidden) { pause(); }
    });
    // Losing focus mid-hold must not leave the miner running forever.
    on(canvas, 'pointerdown', () => { if (running) canvas.focus({ preventScroll: true }); });

    const pad = $('adv-pad');
    if (pad) {
      on(pad, 'pointerdown', (e) => {
        stickPointer = e.pointerId;
        stickOrigin = e.clientX;
        pad.setPointerCapture && pad.setPointerCapture(e.pointerId);
        stickMove(e.clientX);
        e.preventDefault();
      });
      on(pad, 'pointermove', (e) => { if (e.pointerId === stickPointer) stickMove(e.clientX); });
      const end = (e) => { if (e.pointerId === stickPointer) stickEnd(); };
      on(pad, 'pointerup', end);
      on(pad, 'pointercancel', end);
      on(pad, 'lostpointercapture', end);
    }
    // Arrow buttons inside the pad work for accessibility and single taps.
    for (const btn of Array.from(doc.querySelectorAll('[data-adv-dir]'))) {
      on(btn, 'pointerdown', (e) => {
        e.stopPropagation();
        stickMask = btn.dataset.advDir === 'right' ? INPUT.RIGHT : INPUT.LEFT;
      });
      on(btn, 'pointerup', () => { stickMask = 0; });
      on(btn, 'pointerleave', () => { stickMask = 0; });
    }

    const bind = (id, type, handler) => {
      const el = $(id);
      if (el) on(el, type, handler);
    };
    bind('adv-jump', 'pointerdown', (e) => {
      e.preventDefault();
      keyboardMask |= INPUT.JUMP;
      win.setTimeout(() => { keyboardMask &= ~INPUT.JUMP; }, 90);
    });
    const digBtn = $('adv-dig');
    if (digBtn) {
      on(digBtn, 'pointerdown', (e) => { e.preventDefault(); startDig(); });
      on(digBtn, 'pointerup', () => stopDig());
      on(digBtn, 'pointercancel', () => stopDig());
      on(digBtn, 'pointerleave', () => stopDig());
      on(digBtn, 'keydown', (e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); startDig(); } });
      on(digBtn, 'keyup', () => stopDig());
    }
    bind('adv-interact', 'click', (e) => { e.preventDefault(); interact(); });
    bind('adv-btn-machine', 'click', toggleMachine);
    bind('adv-btn-lift', 'click', callLift);
    bind('adv-btn-cart', 'click', callCart);
    bind('adv-btn-unload', 'click', unload);
    bind('adv-btn-warehouse', 'click', openWarehouseSheet);
    bind('adv-btn-collect', 'click', () => {
      if (state.warehouse.total <= 0) { toast('المخزن فارغ — أوصل الخام للمخزن أولاً', 'warn'); return; }
      if (opts.onCollect) opts.onCollect();
    });
    bind('adv-btn-inspect', 'click', () => issue('inspect'));
    bind('adv-btn-control', 'click', openControlSheet);
    bind('adv-control-close', 'click', closeControlSheet);
    bind('adv-control-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-control-sheet') closeControlSheet(); });
    bind('adv-ctrl-open-repair', 'click', () => openRepairSheet());
    bind('adv-ctrl-open-warehouse', 'click', () => openWarehouseSheet());
    bind('adv-ctrl-open-crew', 'click', () => openCrewSheet());

    // شيت القائمة الشاملة — يحتوي على كل الأزرار المبعثرة
    bind('adv-menu', 'click', openMenuSheet);
    bind('adv-menu-close', 'click', closeMenuSheet);
    bind('adv-menu-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-menu-sheet') closeMenuSheet(); });
    // ربط أزرار القائمة بالوظائف الموجودة
    bind('adv-menu-control', 'click', () => { closeMenuSheet(); openControlSheet(); });
    bind('adv-menu-crew', 'click', () => { closeMenuSheet(); openCrewSheet(); });
    bind('adv-menu-yard', 'click', () => { closeMenuSheet(); openRepairSheet(); });
    bind('adv-menu-warehouse', 'click', () => { closeMenuSheet(); openWarehouseSheet(); });
    bind('adv-menu-chain', 'click', () => { closeMenuSheet(); toast('خط الإproduction — قريباً', 'warn'); });
    bind('adv-menu-map', 'click', () => { closeMenuSheet(); toast('خريطة المناجم — قريباً', 'warn'); });

    bind('adv-repair-close', 'click', closeRepairSheet);
    bind('adv-repair-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-repair-sheet') closeRepairSheet(); });
    for (const [recipeId, buttonId] of Object.entries({ 'part-copper': 'adv-craft-part', 'part-iron': 'adv-craft-part-iron', 'part-gold': 'adv-craft-part-gold' })) {
      bind(buttonId, 'click', () => {
        const result = issue('craft_part', { recipe: recipeId });
        if (result && result.ok) renderRepairSheet();
      });
    }
    bind('adv-repair-now', 'click', () => {
      const result = issue('machine', { machineId: selectedRepairMachineId, action: 'repair' });
      if (result && result.ok) {
        renderRepairSheet();
      }
    });
    bind('adv-repair-dispatch', 'click', () => {
      const repairSite = map.MAP.crewSites.find((cs) => cs.task === 'repair' && cs.machine === selectedRepairMachineId);
      const mechanic = Object.values(state.crew).find((w) => w.role === 'mechanic');
      if (!repairSite || !mechanic) return;
      const result = issue('assign_worker', { workerId: mechanic.id, siteId: repairSite.id });
      if (result && result.ok) {
        toast('فني الصيانة في طريقه لإصلاح الآلة ✓', 'ok');
        closeRepairSheet();
      }
    });

    bind('adv-warehouse-close', 'click', closeWarehouseSheet);
    bind('adv-warehouse-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-warehouse-sheet') closeWarehouseSheet(); });
    bind('adv-silo-unload-bag', 'click', () => {
      unload();
      renderWarehouseSheet();
    });
    bind('adv-silo-ship', 'click', () => {
      if (state.warehouse.total <= 0) { toast('المخزن فارغ — أوصل الخام للمخزن أولاً', 'warn'); return; }
      if (opts.onCollect) opts.onCollect();
    });

    bind('adv-btn-assign', 'click', openCrewSheet);
    bind('adv-crew-close', 'click', closeCrewSheet);
    bind('adv-crew-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-crew-sheet') closeCrewSheet(); });
    bind('adv-robot-recall', 'click', () => {
      if (!selectedRobot) return;
      const result = issue('recall_robot', { robotId: selectedRobot });
      if (result && result.ok) { toast('الروبوت عائد إلى الرصيف', 'ok'); renderCrewSheet(); }
    });
    bind('adv-robot-repair', 'click', () => {
      if (!selectedRobot) return;
      const result = issue('repair_robot', { robotId: selectedRobot });
      if (result && result.ok) { toast('أُصلح الروبوت ✓', 'ok'); renderCrewSheet(); }
    });
    bind('adv-manage', 'click', openManageSheet);
    bind('adv-manage-close', 'click', closeManageSheet);
    bind('adv-manage-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-manage-sheet') closeManageSheet(); });
    bind('adv-missions', 'click', openMissionsSheet);
    bind('adv-missions-close', 'click', closeMissionsSheet);
    bind('adv-missions-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-missions-sheet') closeMissionsSheet(); });
    bind('adv-worlds', 'click', openWorldSheet);
    bind('adv-overlay-worlds', 'click', openWorldSheet);
    bind('adv-world-close', 'click', closeWorldSheet);
    bind('adv-world-sheet', 'pointerdown', (e) => { if (e.target && e.target.id === 'adv-world-sheet') closeWorldSheet(); });
    bind('adv-world-stone', 'click', () => {
      if (opts.onSelectMine) opts.onSelectMine('stone');
      else closeWorldSheet();
    });
    bind('adv-world-iron', 'click', () => {
      if (opts.onSelectMine) opts.onSelectMine('iron');
      else closeWorldSheet();
    });
    bind('adv-world-gold', 'click', () => {
      if (opts.onSelectMine) opts.onSelectMine('gold');
      else closeWorldSheet();
    });
    bind('adv-world-crystal', 'click', () => {
      if (opts.onSelectMine) opts.onSelectMine('crystal');
      else closeWorldSheet();
    });
    bind('adv-world-lava', 'click', () => {
      if (opts.onSelectMine) opts.onSelectMine('lava');
      else closeWorldSheet();
    });
    bind('adv-world-legendary', 'click', () => {
      if (opts.onSelectMine) opts.onSelectMine('legendary');
      else closeWorldSheet();
    });
    bind('adv-classic', 'click', () => {
      if (opts.onClassic) opts.onClassic();
    });
    bind('adv-help', 'click', () => {
      const overlay = $('adv-overlay');
      if (overlay) { overlay.hidden = false; pause(); }
    });
    bind('adv-start', 'click', () => {
      const overlay = $('adv-overlay');
      if (overlay) overlay.hidden = true;
      resize();
      resume();
      canvas.focus({ preventScroll: true });
    });
    bind('adv-sound', 'click', (e) => {
      const btn = e.currentTarget;
      const muted = btn.getAttribute('aria-pressed') === 'true';
      btn.setAttribute('aria-pressed', String(!muted));
      if (opts.onSound) opts.onSound(!muted);
    });

    // ------------------------------------------------------------------ public API
    const instance = {
      get state() { return state; },
      get context() { return lastContext; },
      get running() { return running; },
      get paused() { return paused; },
      resize, resume, pause, destroy,
      openControlSheet, openRepairSheet, openWarehouseSheet, openCrewSheet, closeAllSheets,
      /** Called by the host page when the mining tab becomes visible. */
      show() { resize(); resume(); },
      hide() { pause(); },
      setState: adoptAuthoritative,
      snapshot() { return rules.snapshotOf(state); },
      command(type, extra) { return issue(type, extra); },
      redraw() { renderFrame(now()); },
      takeBatch,
      adoptAuthoritative,
      toast,
      refreshHud() { hudDirty = true; paintHud(); },
      get pendingOps() { return ops.length; },
      flush() { const batch = takeBatch(); if (batch && opts.onBatch) opts.onBatch(batch); },
    };

    function destroy() {
      destroyed = true;
      paused = true;
      running = false;
      if (rafId) win.cancelAnimationFrame(rafId);
      for (const off of listeners.splice(0)) off();
      releaseAll();
    }

    // Load the art in the background; the vector fallback draws until it arrives.
    assets.load();
    resize();
    // Paint a first frame even before the player presses start, so the world is visible
    // behind the intro panel instead of a black rectangle.
    renderFrame(now());
    if (typeof opts.onReady === 'function') opts.onReady(instance);
    return instance;
  }

  return Object.freeze({ create, COMMAND_SPACING, HUD_HZ, SYNC_HZ });
});
