'use strict';
/* Adventure mines — authoritative session endpoint (parameterized by zone).
 *
 * The client sends inputs, never results: an input mask per tick, or discrete commands.
 * The server keeps the last safe checkpoint in `user.sync[STATE_KEY]` and replays the
 * sent log with the same deterministic rules module the browser uses
 * (public/adventure/*-rules.js). A forged quantity has nothing to attach to —
 * the only numbers accepted are a mask, a command type and a tick.
 *
 * Six zones are mounted today from this one implementation:
 *   - the Stone Mine — /api/adventure/mine/* — exactly as before this refactor;
 *   - the Iron Mine  — /api/adventure/iron/* — unlocks server-side: the stone world's
 *     mission ('stone-1') must be completed (checked from the stored stone snapshot,
 *     never from a client-supplied flag). Unlock requirements stay server-owned;
 *   - the Gold Mine  — /api/adventure/gold/* — unlocks server-side: the iron world's
 *     mission ('iron-1') must be completed (checked from the stored iron snapshot);
 *   - the Crystal Mine — /api/adventure/crystal/* — unlocks from the stored completed
 *     gold mission ('gold-1'), never a client-supplied flag;
 *   - the Lava Mine — /api/adventure/lava/* — unlocks from the stored completed Crystal-1 snapshot;
 *   - the Legendary Mine — /api/adventure/legendary/* — unlocks from the stored completed Lava-1 snapshot.
 *
 * Where the ore goes
 * ------------------
 * Silo storage is the mine's own inventory (`snapshot.warehouse.stored`). The player drains
 * it into their permanent account with `collect`, which is the *only* place that touches
 * `state.ores`, and it is:
 *   - idempotent: a repeated (session, seq) returns the receipt instead of paying twice;
 *   - transactional: the whole read-modify-write happens inside `store.withUsers`, and a
 *     ledger row is written in the same transaction;
 *   - capped: a fixed per-day ore cap shared with the rest of the economy, so an automated
 *     run cannot out-earn the game's own clocks.
 *
 * Save/restore: `start` hydrates from the stored checkpoint, so closing the game and coming
 * back restores veins, machine buffers, crew assignments and the silo exactly.
 */
const crypto = require('node:crypto');
const StoneRules = require('./public/adventure/stone-mine-rules');
const StoneMapModule = require('./public/adventure/stone-mine-map');
const IronMapModule = require('./public/adventure/iron-mine-map');
const GoldMapModule = require('./public/adventure/gold-mine-map');
const CrystalMapModule = require('./public/adventure/crystal-mine-map');
const LavaMapModule = require('./public/adventure/lava-mine-map');
const LegendaryMapModule = require('./public/adventure/legendary-mine-map');

const IronRules = StoneRules.create(require('./public/platform-rules'), IronMapModule);
const GoldRules = StoneRules.create(require('./public/platform-rules'), GoldMapModule);
const CrystalRules = StoneRules.create(require('./public/platform-rules'), CrystalMapModule);
const LavaRules = StoneRules.create(require('./public/platform-rules'), LavaMapModule);
const LegendaryRules = StoneRules.create(require('./public/platform-rules'), LegendaryMapModule);

const SESSION_LIFETIME_MS = 60 * 60 * 1000;      // one mine visit
const MAX_COMMANDS = 400;
const MAX_OPS = 600;
const DAILY_ORE_CAP = 1500;                      // units per UTC day across all mines
const ORE_TYPES = ['copper', 'iron', 'gold', 'crystal', 'lava'];

const int = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const dayKey = (at) => new Date(at).toISOString().slice(0, 10);

/**
 * Build one zone endpoint. Everything zone-specific is a dependency; the logic is shared.
 */
function createAdventureMine({ Rules, MapModule, STATE_KEY, routePrefix, limitPrefix, unlock }) {
  const MAX_INPUT_FRAMES = Rules.FPS * 60 * 30;    // 30 minutes of movement per request
  const MAX_DRIFT_TICKS = Rules.FPS * 10;          // a client clock may not run ahead of the wall clock

  /**
   * Validate the client's ordered op log: interleaved input runs and commands.
   * Ordering is the whole point — a `mine_start` must land at the same instant it happened
   * client-side, not after the entire movement batch. Returns a clean copy or null.
   */
  function sanitizeOps(raw, frameLimit) {
    if (!Array.isArray(raw) || raw.length > MAX_OPS) return null;
    const out = [];
    let ticks = 0;
    for (const op of raw) {
      if (!op || typeof op !== 'object' || Array.isArray(op)) return null;
      if (op.t === 'i') {
        const mask = int(op.mask, -1);
        if (mask < 0 || (mask & ~Rules.MASK) !== 0) return null;
        const n = int(op.ticks, 0);
        if (n < 1) return null;
        ticks += n;
        if (ticks > frameLimit) return null;
        out.push({ t: 'i', mask, ticks: n });
      } else if (op.t === 'c') {
        const command = sanitizeCommand(op.command);
        if (!command) return null;
        out.push({ t: 'c', command });
      } else {
        return null;
      }
    }
    return { ops: out, ticks };
  }

  const MACHINE_ACTIONS = Object.freeze(['start', 'stop', 'repair']);

  function sanitizeCommand(command) {
    if (!command || typeof command !== 'object' || Array.isArray(command)) return null;
    if (!Rules.COMMANDS.includes(command.type)) return null;
    const clean = { type: command.type, tick: Math.max(0, int(command.tick, 0)) };
    for (const key of ['workerId', 'siteId', 'machineId', 'robotId']) {
      if (command[key] === undefined) continue;
      if (typeof command[key] !== 'string' || command[key].length > 32) return null;
      clean[key] = command[key];
    }
    if (command.action !== undefined) {
      // This list must stay in step with the actions the simulation actually implements.
      if (!MACHINE_ACTIONS.includes(command.action)) return null;
      clean.action = command.action;
    }
    if (command.recipe !== undefined) {
      // Shape only: existence is the simulation's decision (an unknown recipe is a rejected
      // command, not a malformed batch). Tight charset keeps this from becoming a free string.
      if (typeof command.recipe !== 'string' || command.recipe.length > 32 || !/^[a-z0-9-]+$/.test(command.recipe)) return null;
      clean.recipe = command.recipe;
    }
    return clean;
  }

  /** A bare command list (older clients) — validated with the same rules. */
  function sanitizeCommands(raw) {
    if (!Array.isArray(raw) || raw.length > MAX_COMMANDS) return null;
    const out = [];
    for (const command of raw) {
      const clean = sanitizeCommand(command);
      if (!clean) return null;
      out.push(clean);
    }
    return out;
  }

  /** Whatever is in the database is untrusted after a schema change, so clamp it. */
  /**
   * The server's only way in from stored JSON.
   *
   * A saved snapshot is written by the world as it was when it was saved. When a world grows
   * (the deep spur moved the iron map from 3600px to 9200px, the stone expansion did the same
   * earlier), refusing every older `mapVersion` would silently wipe real progress for every
   * player — the safe answer is to ask the MAP how to carry the save forward.
   *
   * `MapModule.upgrade(snapshot)` returns a snapshot this geometry can hydrate, or null when
   * the save genuinely cannot be placed (moved map id, unknown future version, a position
   * that no longer exists). Null means "no usable save", never "pretend it was empty".
   */
  function safeSnapshot(raw) {
    if (!raw || typeof raw !== 'object' || raw.mapId !== MapModule.MAP.id) return null;
    let candidate = raw;
    if (int(raw.mapVersion, 0) !== MapModule.VERSION) {
      if (typeof MapModule.upgrade !== 'function') return null;
      try {
        candidate = MapModule.upgrade(raw);
      } catch (_) {
        candidate = null;
      }
      if (!candidate || int(candidate.mapVersion, 0) !== MapModule.VERSION) return null;
    }
    try {
      const state = Rules.hydrate(candidate);
      return Rules.snapshotOf(state);
    } catch (_) {
      return null;
    }
  }

  function sessionOf(user, at) {
    const saved = user.sync && user.sync[STATE_KEY];
    if (!saved || typeof saved !== 'object' || saved.sessionId !== saved.sessionId) return null;
    if (typeof saved.sessionId !== 'string' || !saved.sessionId) return null;
    if (!Number.isFinite(saved.startedAt) || at - saved.startedAt > SESSION_LIFETIME_MS) return null;
    return saved;
  }

  function emptySession(at) {
    return {
      sessionId: crypto.randomUUID(),
      startedAt: at,
      seq: 0,
      lastDigest: null,
      lastReceipt: null,
      snapshot: null,
      oreDay: dayKey(at),
      oreCollected: 0,
    };
  }

  /** Per-day ore accounting, reset lazily on the first collect of a new UTC day. */
  function oreBudget(session, at) {
    const day = dayKey(at);
    if (session.oreDay !== day) { session.oreDay = day; session.oreCollected = 0; }
    const used = clamp(int(session.oreCollected, 0), 0, DAILY_ORE_CAP);
    return { day, used, cap: DAILY_ORE_CAP, remaining: Math.max(0, DAILY_ORE_CAP - used) };
  }

  function mount({ app, store, requireAuth, rateLimit, asyncRoute, prepare, now = Date.now }) {
    const route = (path, limit, work) => app.post(`${routePrefix}${path}`, requireAuth, rateLimit(`${limitPrefix}-${path}`, limit), asyncRoute(async (req, res) => {
      const outcome = await store.withUsers([req.player.id], async () => {
        const user = await prepare(req.player);
        return work(user, req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}, now());
      });
      const status = outcome && outcome.status ? outcome.status : 200;
      const { status: _s, ...body } = outcome || {};
      if (status >= 400) return res.status(status).json(body);
      res.json(body);
    }));

    // ---------------------------------------------------------------- restore
    route('state', 120, async (user, _body, at) => {
      // The selection UI needs a server-owned answer before it offers a locked zone. Keep
      // the gate here as well as in `start`: a client flag must never be enough to expose
      // or open the Iron Mine. Locked callers learn the reason, but receive no mine save.
      const unlocked = !unlock || Boolean(unlock(user));
      const access = unlock ? { unlocked, ...(unlocked ? {} : { unlockReason: unlock.message || 'لم تنفتح هذه المنطقة بعد' }) } : {};
      if (!unlocked) {
        return {
          ...access,
          session: null,
          snapshot: null,
          budget: oreBudget({ oreDay: '', oreCollected: 0 }, at),
        };
      }
      const saved = sessionOf(user, at);
      if (!saved) {
        // No live session: nothing is running, but the last checkpoint is still readable so
        // a returning player sees the mine where they left it.
        const leftover = user.sync && user.sync[STATE_KEY] && user.sync[STATE_KEY].snapshot;
        const snapshot = safeSnapshot(leftover);
        return { ...access, session: null, snapshot, budget: oreBudget(user.sync && user.sync[STATE_KEY] ? user.sync[STATE_KEY] : { oreDay: '', oreCollected: 0 }, at) };
      }
      if (!saved.snapshot) {
        const fresh = Rules.freshState();
        saved.snapshot = Rules.snapshotOf(fresh);
      }
      // A saved world that cannot be placed on this geometry is reported as *nothing to
      // resume*, not as a live session with a null snapshot: the client would otherwise keep
      // sending ops against a session whose world does not exist.
      const resumedSnapshot = safeSnapshot(saved.snapshot);
      return {
        ...access,
        session: resumedSnapshot
          ? { id: saved.sessionId, seq: saved.seq, collectSeq: int(saved.lastCollectSeq, 0), startedAt: saved.startedAt }
          : null,
        snapshot: resumedSnapshot,
        budget: oreBudget(saved, at),
      };
    });

    // ---------------------------------------------------------------- start / resume
    route('start', 30, async (user, body, at) => {
      // Check before the resume path too; a stale or hand-written session in sync_json must
      // not bypass the world gate simply because it already has a session id.
      if (unlock && !unlock(user)) {
        return { status: 403, error: unlock.message || 'لم تنفتح هذه المنطقة بعد' };
      }
      const existing = sessionOf(user, at);
      // "Resume" means: there is a live session AND its saved world can be placed on today's
      // geometry. A session whose snapshot cannot be upgraded is not resumed — the caller gets
      // a real new session (new id, seq 0) instead of an old id over a fresh world, which is
      // what used to happen and left the client sending ops for a world it never saw.
      const existingSnapshot = existing ? safeSnapshot(existing.snapshot) : null;
      if (existing && existingSnapshot) {
        return {
          session: { id: existing.sessionId, seq: existing.seq, collectSeq: int(existing.lastCollectSeq, 0), startedAt: existing.startedAt },
          snapshot: existingSnapshot,
          resumed: true,
          budget: oreBudget(existing, at),
        };
      }
      // A stale checkpoint is kept as the starting point: the world persists across visits.
      // Starting over is an explicit act, so `restart` must be sent by the player.
      const previous = user.sync && user.sync[STATE_KEY];
      const snapshotFromPrevious = body.restart === true ? null : safeSnapshot(previous && previous.snapshot);
      const session = emptySession(at);
      session.snapshot = snapshotFromPrevious || Rules.snapshotOf(Rules.freshState());
      if (previous && previous.oreDay === dayKey(at)) {
        session.oreDay = previous.oreDay;
        session.oreCollected = int(previous.oreCollected, 0);
      }
      user.sync[STATE_KEY] = session;
      user.revision += 1;
      user.updatedAt = at;
      await store.putUser(user);
      return {
        session: { id: session.sessionId, seq: 0, collectSeq: 0, startedAt: session.startedAt },
        snapshot: session.snapshot,
        resumed: false,
        budget: oreBudget(session, at),
      };
    });

    // ---------------------------------------------------------------- checkpoint
    route('checkpoint', 180, async (user, body, at) => {
      if (unlock && !unlock(user)) return { status: 403, error: unlock.message || 'لم تنفتح هذه المنطقة بعد' };
      const saved = sessionOf(user, at);
      if (!saved) return { status: 409, error: 'انتهت جلسة المنجم؛ أعد فتح المنجم' };
      const id = typeof body.id === 'string' ? body.id : '';
      const seq = int(body.seq, 0);
      if (!id || id !== saved.sessionId) return { status: 409, error: 'جلسة منجم مختلفة' };
      if (seq < 1) return { status: 400, error: 'رقم حفظ غير صالح' };

      // The client sends an ordered op log. A bare command list is still accepted so an
      // older tab mid-session can finish without losing its work.
      let parsed;
      if (body.ops !== undefined) {
        parsed = sanitizeOps(body.ops, MAX_INPUT_FRAMES);
      } else {
        const commands = sanitizeCommands(body.commands === undefined ? [] : body.commands);
        parsed = commands ? { ops: commands.map((command) => ({ t: 'c', command })), ticks: 0 } : null;
      }
      if (!parsed) return { status: 400, error: 'مدخلات حركة غير صالحة' };

      // Ticks are a client-supplied clock, so they are bounded by real elapsed time. 60 Hz
      // over the wall-clock delta, with a little slack for a slow network, is the ceiling.
      const elapsedTicks = Math.floor(Math.max(0, at - saved.startedAt) * (Rules.FPS / 1000)) + MAX_DRIFT_TICKS;
      const base = safeSnapshot(saved.snapshot) || Rules.snapshotOf(Rules.freshState());
      if (base.tick + parsed.ticks > elapsedTicks) {
        return { status: 400, error: 'زمن حركة أسرع من الزمن الحقيقي' };
      }

      const digest = crypto.createHash('sha256').update(JSON.stringify(parsed.ops)).digest('hex');
      // Re-sending the same checkpoint (a retried request) must not advance the world twice.
      if (seq === saved.seq && digest === saved.lastDigest && saved.lastReceipt) {
        return { ...saved.lastReceipt, duplicate: true };
      }
      if (seq !== saved.seq + 1) return { status: 409, error: 'تعارض حفظ؛ أعد فتح المنجم' };

      const state = Rules.hydrate(base);
      const outcomes = [];
      // Production-control commands are the ones whose outcome is worth a permanent audit
      // row (machine start/stop/repair, workshop crafting, crew assignment/recall). Ore
      // movement (unload/collect) is audited through the warehouse and the collect ledger;
      // locomotion (mine_start/mine_stop/lift/inspect) is not a control action.
      const CONTROL_TYPES = new Set(['machine', 'craft_part', 'assign_worker', 'recall_worker', 'assign_robot', 'recall_robot', 'repair_robot']);
      const controlActions = [];
      for (const op of parsed.ops) {
        if (state.status !== 'playing') break;
        if (op.t === 'i') {
          for (let i = 0; i < op.ticks && state.status === 'playing'; i++) Rules.step(state, op.mask);
        } else {
          const outcome = Rules.applyCommand(state, op.command);
          outcomes.push(outcome);
          if (CONTROL_TYPES.has(op.command.type)) {
            const detail = {
              type: op.command.type,
              ok: Boolean(outcome && outcome.ok),
              reason: (outcome && outcome.reason) || null,
            };
            for (const key of ['machineId', 'workerId', 'robotId', 'siteId', 'action', 'recipe']) {
              if (op.command[key] !== undefined) detail[key] = op.command[key];
            }
            controlActions.push(detail);
          }
        }
      }

      const snapshot = Rules.snapshotOf(state);
      saved.snapshot = snapshot;
      saved.seq = seq;
      saved.lastDigest = digest;
      const receipt = {
        session: { id: saved.sessionId, seq, startedAt: saved.startedAt },
        snapshot,
        applied: outcomes.filter((o) => o && o.ok).length,
        rejected: outcomes.filter((o) => o && !o.ok).length,
        budget: oreBudget(saved, at),
      };
      saved.lastReceipt = receipt;
      user.revision += 1;
      user.updatedAt = at;
      await store.putUser(user);
      if (controlActions.length) {
        // One row per checkpoint covers every control command in the batch — applied or not —
        // so the audit trail shows what the player tried and what the server allowed. This
        // supersedes the rejection-only row for checkpoints that carry control commands.
        // (op_ledger's primary key is (user, session, seq): a second insert for the same
        // checkpoint would be silently dropped, so the evidence must live in one row.)
        await store.appendLedger(user.id, [{
          session: `adv-mine:${saved.sessionId}`,
          seq,
          kind: 'adv_mine_ops',
          goldDelta: 0,
          at,
          detail: { seq, commands: controlActions },
        }]);
      } else if (outcomes.some((o) => o && !o.ok)) {
        await store.appendLedger(user.id, [{
          session: `adv-mine:${saved.sessionId}`,
          seq,
          kind: 'adv_mine_rejected',
          goldDelta: 0,
          at,
          detail: { rejected: outcomes.filter((o) => o && !o.ok).map((o) => o.reason || 'unknown') },
        }]);
      }
      return receipt;
    });

    // ---------------------------------------------------------------- collect (the only place ore is minted)
    route('collect', 30, async (user, body, at) => {
      if (unlock && !unlock(user)) return { status: 403, error: unlock.message || 'لم تنفتح هذه المنطقة بعد' };
      const saved = sessionOf(user, at);
      if (!saved) return { status: 409, error: 'انتهت جلسة المنجم؛ أعد فتح المنجم' };
      const id = typeof body.id === 'string' ? body.id : '';
      const seq = int(body.seq, 0);
      if (!id || id !== saved.sessionId) return { status: 409, error: 'جلسة منجم مختلفة' };
      if (seq < 1) return { status: 400, error: 'رقم تفريغ غير صالح' };

      const digest = crypto.createHash('sha256').update(JSON.stringify(['collect', seq, id])).digest('hex');
      if (saved.lastCollectSeq === seq && saved.lastCollectDigest === digest && saved.lastCollectReceipt) {
        return { ...saved.lastCollectReceipt, duplicate: true };
      }
      if (seq !== int(saved.lastCollectSeq, 0) + 1) return { status: 409, error: 'تعارض تفريغ؛ أعد فتح المنجم' };

      const base = safeSnapshot(saved.snapshot);
      if (!base) return { status: 409, error: 'لا توجد لقطة منجم محفوظة' };
      const state = Rules.hydrate(base);
      const stored = state.warehouse.stored || {};
      const want = {};
      let total = 0;
      for (const ore of ORE_TYPES) {
        const n = Math.max(0, Math.floor(Number(stored[ore]) || 0));
        if (n > 0) { want[ore] = n; total += n; }
      }
      if (!total) return { status: 409, error: 'المخزن فارغ' };

      const budget = oreBudget(saved, at);
      let allowed = Math.min(total, budget.remaining);
      // Partial collection: take ores in a fixed order so the outcome is deterministic.
      const take = {};
      let left = allowed;
      for (const ore of ORE_TYPES) {
        if (!want[ore] || left <= 0) continue;
        const n = Math.min(want[ore], left);
        take[ore] = n;
        left -= n;
      }
      allowed = Object.values(take).reduce((a, b) => a + b, 0);
      if (allowed <= 0) {
        return { status: 429, error: 'بلغت سقف الخام اليومي؛ عُد غداً', budget, snapshot: base };
      }

      // Apply inside the same transaction as the user write: either both land or neither does.
      for (const [ore, n] of Object.entries(take)) {
        const warehouse = state.warehouse;
        warehouse.stored[ore] = Math.max(0, (Math.floor(Number(warehouse.stored[ore])) || 0) - n);
        warehouse.total = Math.max(0, Math.floor(Number(warehouse.total) || 0) - n);
        user.state.ores[ore] = Math.max(0, Math.floor(Number(user.state.ores[ore]) || 0) + n);
      }
      const snapshot = Rules.snapshotOf(state);
      saved.snapshot = snapshot;
      saved.oreCollected = clamp(int(saved.oreCollected, 0) + allowed, 0, DAILY_ORE_CAP);
      saved.lastCollectSeq = seq;
      saved.lastCollectDigest = digest;
      const receipt = {
        collected: take,
        amount: allowed,
        total,
        capped: allowed < total,
        budget: oreBudget(saved, at),
        snapshot,
      };
      saved.lastCollectReceipt = receipt;
      user.revision += 1;
      user.updatedAt = at;
      // The ledger row is the audit trail: no gold moves, only ore, and the row is written
      // inside the user transaction so a crash cannot mint ore without a record.
      await store.appendLedger(user.id, [{
        session: `adv-mine:${saved.sessionId}`,
        seq,
        kind: 'adv_mine_collect',
        goldDelta: 0,
        at,
        detail: { ore: take, capped: receipt.capped, day: dayKey(at) },
      }]);
      await store.putUser(user);
      return receipt;
    });
  }

  return { mount, safeSnapshot, sanitizeOps, sanitizeCommands, oreBudget, sessionOf, STATE_KEY };
}

// ---- The four mounted zones ------------------------------------------------

// The stone world ships first and unchanged.
const stone = createAdventureMine({
  Rules: StoneRules,
  MapModule: StoneMapModule,
  STATE_KEY: 'adventureMine',
  routePrefix: '/api/adventure/mine/',
  limitPrefix: 'adv-mine',
});

// The iron world opens when the stone mission is complete. The decision is read from the
// user's stored stone snapshot — never from anything the client sends.
const stoneUnlock = (user) => {
  try {
    const saved = user.sync && user.sync.adventureMine && user.sync.adventureMine.snapshot;
    if (!saved) return false;
    const snapshot = stone.safeSnapshot(saved);
    return Boolean(snapshot && snapshot.mission && snapshot.mission.completed === true);
  } catch (_) {
    return false;
  }
};
stoneUnlock.message = 'أنهِ مهمة «أول حمولة» في المنجم الحجري لفتح الطبقة الحديدية';

const iron = createAdventureMine({
  Rules: IronRules,
  MapModule: IronMapModule,
  STATE_KEY: 'adventureIron',
  routePrefix: '/api/adventure/iron/',
  limitPrefix: 'adv-iron',
  unlock: stoneUnlock,
});

// The gold world opens when the iron mission is complete. The decision is read from the
// user's stored iron snapshot — never from anything the client sends.
const ironUnlock = (user) => {
  try {
    const saved = user.sync && user.sync.adventureIron && user.sync.adventureIron.snapshot;
    if (!saved) return false;
    const snapshot = iron.safeSnapshot(saved);
    return Boolean(snapshot && snapshot.mission && snapshot.mission.completed === true);
  } catch (_) {
    return false;
  }
};
ironUnlock.message = 'أنهِ مهمة «ثاني حمولة» في منجم الحديد لفتح الطبقة الذهبية';

const gold = createAdventureMine({
  Rules: GoldRules,
  MapModule: GoldMapModule,
  STATE_KEY: 'adventureGold',
  routePrefix: '/api/adventure/gold/',
  limitPrefix: 'adv-gold',
  unlock: ironUnlock,
});

// The crystal world opens only after Gold-1 is complete in the stored Gold snapshot.
const goldUnlock = (user) => {
  try {
    const saved = user.sync && user.sync.adventureGold && user.sync.adventureGold.snapshot;
    if (!saved) return false;
    const snapshot = gold.safeSnapshot(saved);
    return Boolean(snapshot && snapshot.mission && snapshot.mission.completed === true);
  } catch (_) {
    return false;
  }
};
goldUnlock.message = 'أنهِ مهمة «حمولة ذهبية» في منجم الذهب لفتح متاهة البلور';

const crystal = createAdventureMine({
  Rules: CrystalRules,
  MapModule: CrystalMapModule,
  STATE_KEY: 'adventureCrystal',
  routePrefix: '/api/adventure/crystal/',
  limitPrefix: 'adv-crystal',
  unlock: goldUnlock,
});

// Lava opens only after the stored Crystal-1 mission is complete.
const crystalUnlock = (user) => {
  try {
    const saved = user.sync && user.sync.adventureCrystal && user.sync.adventureCrystal.snapshot;
    if (!saved) return false;
    const snapshot = crystal.safeSnapshot(saved);
    return Boolean(snapshot && snapshot.mission && snapshot.mission.completed === true);
  } catch (_) {
    return false;
  }
};
crystalUnlock.message = 'أنهِ مهمة «استطلاع متاهة البلور» لفتح منجم الحمم';

const lava = createAdventureMine({
  Rules: LavaRules,
  MapModule: LavaMapModule,
  STATE_KEY: 'adventureLava',
  routePrefix: '/api/adventure/lava/',
  limitPrefix: 'adv-lava',
  unlock: crystalUnlock,
});

// Legendary opens only after the stored Lava-1 endgame mission is complete.
const lavaUnlock = (user) => {
  try {
    const saved = user.sync && user.sync.adventureLava && user.sync.adventureLava.snapshot;
    if (!saved) return false;
    const snapshot = lava.safeSnapshot(saved);
    return Boolean(snapshot && snapshot.mission && snapshot.mission.completed === true);
  } catch (_) {
    return false;
  }
};
lavaUnlock.message = 'أكمل مهمة «إيقاف ثوران الممر» في منجم الحمم لفتح منجم الأسطورة';

const legendary = createAdventureMine({
  Rules: LegendaryRules,
  MapModule: LegendaryMapModule,
  STATE_KEY: 'adventureLegendary',
  routePrefix: '/api/adventure/legendary/',
  limitPrefix: 'adv-legendary',
  unlock: lavaUnlock,
});

const mountAdventureMine = stone.mount;
const mountAdventureIron = iron.mount;
const mountAdventureGold = gold.mount;
const mountAdventureCrystal = crystal.mount;
const mountAdventureLava = lava.mount;
const mountAdventureLegendary = legendary.mount;

module.exports = {
  mountAdventureMine,
  mountAdventureIron,
  mountAdventureGold,
  mountAdventureCrystal,
  mountAdventureLava,
  mountAdventureLegendary,
  createAdventureMine,
  IronRules,
  GoldRules,
  CrystalRules,
  LavaRules,
  LegendaryRules,
  sanitizeOps: stone.sanitizeOps,
  sanitizeCommands: stone.sanitizeCommands,
  safeSnapshot: stone.safeSnapshot,
  stone,
  iron,
  gold,
  crystal,
  lava,
  legendary,
  DAILY_ORE_CAP,
  SESSION_LIFETIME_MS,
  ORE_TYPES,
  STATE_KEY: stone.STATE_KEY,
};
