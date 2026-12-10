/* Canvas renderer for the Stone Mine.
 *
 * Draws in world coordinates through the camera; nothing here reads or writes gameplay
 * state. The only images used are the ones the project already ships
 * (public/assets/cave/*), so the art direction stays consistent with the rest of the
 * game and no new asset can fail to load silently.
 *
 * Performance rules honoured here:
 *  - no DOM creation per frame (a scratch canvas is created once, on resize);
 *  - everything is culled against the camera viewport before it is drawn;
 *  - parallax layers are pre-rendered once into offscreen canvases, then blitted;
 *  - `prefers-reduced-motion` removes ambient motion but never removes gameplay cues.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdventureRenderer = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ASSET = Object.freeze({
    hero: '/assets/cave/hero-sheet.webp?v=1',
    ore: '/assets/cave/ore-sheet.webp?v=1',
    rock: '/assets/cave/deep/rock-atlas.webp?v=1',
    rig: '/assets/cave/crew/rig.webp?v=1',
    caveWide: '/assets/cave/cave-wide.jpg?v=1',
    cavePortrait: '/assets/cave/cave-portrait.jpg?v=1',
    robot: '/assets/cave/icons/robot.webp?v=1',
    drill: '/assets/cave/icons/drill.webp?v=1',
  });

  // Hero sheet: 3 columns x 2 rows of 6 poses.
  const HERO_POSE = Object.freeze({
    idle: [0, 0], walkA: [1, 0], walkB: [2, 0],
    raise: [0, 1], strike: [1, 1], cheer: [2, 1],
  });
  // Ore sheet: 4 ore sprites in a row (copper, iron, gold, crystal by convention).
  const ORE_COL = Object.freeze({ copper: 0, iron: 1, gold: 2, crystal: 3 });

  const PALETTE = Object.freeze({
    skyTop: '#1a1140',
    skyMid: '#2a1a5e',
    skyDeep: '#0e0a26',
    caveFar: '#2b1747',
    caveNear: '#1a0f2c',
    rockFace: '#3a2a44',
    rockEdge: '#54406a',
    rockLight: '#7d5f96',
    timber: '#6b4426',
    timberLight: '#a9713c',
    steel: '#48607f',
    steelLight: '#7fa3c6',
    gold: '#f4b52a',
    goldLight: '#ffe98a',
    crystal: '#5ee7ff',
    crystalDeep: '#1f7fa8',
    lamp: '#ffcf6b',
    text: '#f6e9c9',
  });

  function createAssets() {
    const images = {};
    let started = false;
    let ready = 0;
    let total = 0;
    return {
      load() {
        if (started || typeof Image === 'undefined') return;
        started = true;
        for (const [key, src] of Object.entries(ASSET)) {
          const img = new Image();
          img.decoding = 'async';
          total += 1;
          img.onload = () => { ready += 1; images[key] = img; };
          img.onerror = () => { ready += 1; };   // a missing image must never break the frame
          img.src = src;
        }
      },
      get(key) { return images[key] || null; },
      get progress() { return total ? ready / total : 0; },
      get ready() { return total > 0 && ready === total; },
    };
  }

  /** Pre-render a cave backdrop once per size change. */
  function makeBackdrop(width, height, seed) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width));
    canvas.height = Math.max(1, Math.ceil(height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Deterministic pseudo-random so a resize does not rearrange the cave.
    let s = seed || 1;
    const rand = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, PALETTE.skyDeep);
    g.addColorStop(0.45, PALETTE.skyTop);
    g.addColorStop(1, PALETTE.skyMid);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);

    // Stalactites hanging from the ceiling.
    for (let i = 0; i < 26; i++) {
      const x = rand() * width;
      const w = 18 + rand() * 46;
      const h = 30 + rand() * 110;
      ctx.fillStyle = `rgba(24, 14, 40, ${0.62 + rand() * 0.3})`;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + w, 0);
      ctx.lineTo(x + w / 2, h);
      ctx.closePath();
      ctx.fill();
    }
    // Distant crystals catching the blue light.
    for (let i = 0; i < 16; i++) {
      const x = rand() * width;
      const y = height * (0.25 + rand() * 0.55);
      const size = 10 + rand() * 26;
      const glow = ctx.createRadialGradient(x, y, 1, x, y, size * 3.2);
      glow.addColorStop(0, 'rgba(94, 231, 255, .34)');
      glow.addColorStop(1, 'rgba(94, 231, 255, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - size * 3.2, y - size * 3.2, size * 6.4, size * 6.4);
      ctx.fillStyle = 'rgba(126, 220, 255, .5)';
      ctx.beginPath();
      ctx.moveTo(x, y - size);
      ctx.lineTo(x + size * 0.42, y);
      ctx.lineTo(x, y + size * 0.3);
      ctx.lineTo(x - size * 0.42, y);
      ctx.closePath();
      ctx.fill();
    }
    return canvas;
  }

  function drawImage(ctx, img, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (!img) return;
    try { ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh); } catch (_) { /* a broken image is not a crash */ }
  }

  /**
   * Draw one frame.
   * @param ctx    2d context of the visible canvas
   * @param frame  { state, camera, view, assets, backdrop, parallax, reduced, quality, time }
   */
  function draw(ctx, frame) {
    const { state, camera, view } = frame;
    const assets = frame.assets;
    const t = frame.time || 0;
    const reduced = Boolean(frame.reduced);
    const q = frame.quality || 'high';
    const w = view.w;
    const h = view.h;
    const P = frame.map || require_map();
    const cam = camera || { x: 0, y: 0 };

    ctx.save();
    ctx.clearRect(0, 0, w, h);

    // ---- background: pre-rendered cave, parallax by camera ----
    if (frame.backdrop) {
      const drift = reduced ? 0 : Math.sin(t / 5200) * 10;
      const px = -(cam.x % frame.backdrop.width) - drift;
      ctx.globalAlpha = 1;
      ctx.drawImage(frame.backdrop, px, 0);
      if (px + frame.backdrop.width < w) ctx.drawImage(frame.backdrop, px + frame.backdrop.width, 0);
    } else {
      ctx.fillStyle = PALETTE.skyDeep;
      ctx.fillRect(0, 0, w, h);
    }
    // Warm lamp glow anchored in the world, so it moves with the camera.
    drawLamps(ctx, P, cam, w, h, t, reduced, q);

    ctx.translate(-cam.x, -cam.y);
    // Without world data there is nothing to place; the cave still renders, which keeps a
    // broken script tag from becoming a black screen.
    if (!P) { ctx.restore(); return; }

    // ---- isolated sanctuary chamber backdrop (culled per camera) ----
    const sanctuary = P.MAP.rooms && P.MAP.rooms.find((r) => r.id === 'sanctuary');
    if (sanctuary && visible(sanctuary, cam, w, h)) {
      drawSanctuaryChamber(ctx, sanctuary, P.MAP.levels ? P.MAP.levels.vault : (sanctuary.y + 200), t, reduced);
    }

    // ---- ground and rock faces ----
    for (const box of P.MAP.platforms) {
      if (!visible(box, cam, w, h)) continue;
      drawPlatform(ctx, box, t, reduced);
    }

    // ---- ladders ----
    for (const ladder of P.MAP.ladders) {
      if (!visible({ x: ladder.x, y: ladder.y, w: 28, h: ladder.bottom - ladder.y }, cam, w, h)) continue;
      drawLadder(ctx, ladder);
    }

    // ---- the lift shaft and cabin ----
    drawLift(ctx, P, state, cam, w, h, t, reduced);

    // ---- the gallery rail and its rideable cart ----
    drawRail(ctx, P, state, cam, w, h, t, reduced);

    // ---- the robot dock pad ----
    for (const dock of [P.MAP.robotDock, P.MAP.robotDockDeep]) {
      if (!dock) continue;
      if (visible({ x: dock.x, y: dock.y - 10, w: dock.w, h: dock.h }, cam, w, h)) {
        drawRobotDock(ctx, dock, t, reduced);
      }
    }

    // ---- the east-gallery collapse: rubble plug, trapped scout, dust haze ----
    drawRockfall(ctx, P, state, cam, w, h, t, reduced);

    // ---- machines ----
    for (const spec of P.MAP.machines) {
      if (!visible({ x: spec.x, y: spec.y - spec.h, w: spec.w, h: spec.h }, cam, w, h)) continue;
      const machine = state && state.machines ? state.machines[spec.id] : null;
      drawMachine(ctx, spec, machine, assets, t, reduced);
      drawMachineFx(ctx, spec, machine, t, reduced, q);
    }

    // ---- veins ----
    for (const vein of P.MAP.deposits) {
      const box = { x: vein.x - 22, y: vein.y - 46, w: 44, h: 46 };
      if (!visible(box, cam, w, h)) continue;
      const saved = state && state.deposits ? state.deposits[vein.id] : null;
      drawVein(ctx, vein, saved, assets, t, reduced);
    }

    // ---- gates ----
    for (const gate of P.MAP.gates) {
      const open = Boolean(state && state.openGates && state.openGates.includes(gate.id));
      if (!visible({ x: gate.x, y: gate.y, w: gate.w, h: gate.h }, cam, w, h)) continue;
      drawGate(ctx, gate, open, t, reduced);
    }

    // ---- checkpoints ----
    for (const cp of P.MAP.checkpoints) {
      if (!visible({ x: cp.x - 20, y: cp.y - 78, w: 40, h: 78 }, cam, w, h)) continue;
      const active = Boolean(state && state.checkpoints && state.checkpoints.includes(cp.id));
      drawCheckpoint(ctx, cp, active, t, reduced);
    }

    // ---- secrets ----
    for (const secret of P.MAP.secrets) {
      if (!visible({ x: secret.x - 30, y: secret.y - 40, w: 60, h: 80 }, cam, w, h)) continue;
      const found = Boolean(state && state.secrets && state.secrets.includes(secret.id));
      drawSecret(ctx, secret, found, t, reduced);
    }

    // ---- crew ----
    if (state && state.crew) {
      for (const [id, worker] of Object.entries(state.crew)) {
        if (!visible({ x: worker.x - 20, y: worker.y - 56, w: 40, h: 56 }, cam, w, h)) continue;
        drawWorker(ctx, worker, id, assets, t, reduced);
      }
    }

    // ---- robots ----
    if (state && state.robots) {
      for (const [id, robot] of Object.entries(state.robots)) {
        if (!visible({ x: robot.x - 24, y: robot.y - 52, w: 48, h: 52 }, cam, w, h)) continue;
        drawRobot(ctx, robot, id, t, reduced);
      }
    }

    // ---- the miner ----
    if (state && state.player) drawMiner(ctx, state, assets, t, reduced);

    // ---- interaction prompts in world space ----
    if (frame.prompt) drawPrompt(ctx, frame.prompt, t, reduced);

    ctx.restore();

    // ---- foreground depth: a dark cave lip along the bottom edge, parallaxing
    // against the camera so the play field reads as a space inside the rock ----
    drawForeground(ctx, cam, w, h, q);

    // ---- vignette: keeps the eye on the miner and sells the lamp-lit depth ----
    if (q !== 'low') {
      const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
      vg.addColorStop(0, 'rgba(5, 3, 12, 0)');
      vg.addColorStop(1, 'rgba(5, 3, 12, .42)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    // ---- mission / progress overlay drawn in screen space ----
    if (frame.hint) drawHint(ctx, frame.hint, w, h, reduced);
  }

  /** The world data. Passed in explicitly; the global is only a browser convenience. */
  function require_map() {
    return (typeof globalThis !== 'undefined' && globalThis.StoneMineMap) || null;
  }

  const visible = (box, cam, w, h) => box.x + box.w > cam.x - 80 && box.x < cam.x + w + 80 &&
    box.y + box.h > cam.y - 80 && box.y < cam.y + h + 80;

  function drawLamps(ctx, P, cam, w, h, t, reduced, q) {
    if (!P || q === 'low') return;
    for (const ladder of P.MAP.ladders) {
      const x = ladder.x + 14;
      const y = ladder.y - 40;
      if (x < cam.x - 120 || x > cam.x + w + 120) continue;
      const sway = reduced ? 0 : Math.sin(t / 900 + x) * 4;
      const glow = ctx.createRadialGradient(x - cam.x + sway, y - cam.y, 2, x - cam.x + sway, y - cam.y, 120);
      glow.addColorStop(0, 'rgba(255, 207, 107, .38)');
      glow.addColorStop(1, 'rgba(255, 207, 107, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - cam.x - 130, y - cam.y - 130, 260, 260);
      ctx.fillStyle = PALETTE.lamp;
      ctx.fillRect(x - cam.x + sway - 4, y - cam.y - 8, 8, 12);
      ctx.strokeStyle = 'rgba(90, 60, 20, .9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - cam.x, y - cam.y - 40);
      ctx.lineTo(x - cam.x + sway, y - cam.y - 8);
      ctx.stroke();
    }
  }

  /**
   * Foreground cave lip: a row of dark rock teeth along the bottom edge of the screen.
   * It parallaxes opposite to the world (0.35x) so it reads as the near wall of the
   * chamber the miner is inside — pure screen-space, deterministic teeth, no state.
   */
  function drawForeground(ctx, cam, w, h, q) {
    if (q === 'low') return;
    const span = 150;
    const off = (cam.x * 0.35) % span;
    const base = h + 4;
    ctx.fillStyle = 'rgba(7, 4, 14, .62)';
    ctx.beginPath();
    ctx.moveTo(-off - span, base);
    let i = 0;
    for (let x = -off - span; x < w + span; x += span, i++) {
      // Deterministic tooth shape per column — same trick as makeBackdrop's seeded rand.
      const r1 = ((i * 2654435761) >>> 0) / 4294967296;
      const r2 = ((i * 2246822519) >>> 0) / 4294967296;
      const peak = h - (26 + r1 * 54);
      const cx = x + span * (0.3 + r2 * 0.4);
      ctx.lineTo(cx - span * 0.34, base);
      ctx.lineTo(cx, peak);
      ctx.lineTo(cx + span * 0.34, base);
    }
    ctx.lineTo(w + span, base);
    ctx.lineTo(w + span, h + 4);
    ctx.lineTo(-off - span, h + 4);
    ctx.closePath();
    ctx.fill();
    // A faint warm rim on the lip catches the lamps from below.
    ctx.fillStyle = 'rgba(255, 207, 107, .05)';
    ctx.fillRect(0, h - 3, w, 3);
  }

  function drawPlatform(ctx, box, t, reduced) {
    if (box.kind === 'lift-shaft' || box.kind === 'drop-shaft') {
      // Shafts are markers, never solids — but they used to fall through to the floor
      // branch below and paint a 130x140 slab of rock strata across the shaft mouth, right
      // under the lift cabin. A shaft is open air with a lit rim, so draw exactly that and
      // stop: nothing else in this function knows how to render negative space.
      const glow = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
      glow.addColorStop(0, 'rgba(0, 0, 0, .82)');
      glow.addColorStop(0.55, 'rgba(6, 3, 12, .62)');
      glow.addColorStop(1, 'rgba(0, 0, 0, .30)');
      ctx.fillStyle = glow;
      ctx.fillRect(box.x, box.y, box.w, box.h);
      // Steel lip at the top and a rail down each side, so the opening reads as built.
      ctx.fillStyle = PALETTE.steel;
      ctx.fillRect(box.x - 5, box.y - 4, box.w + 10, 6);
      ctx.fillStyle = PALETTE.steelLight;
      ctx.fillRect(box.x - 2, box.y, 3, box.h);
      ctx.fillRect(box.x + box.w - 1, box.y, 3, box.h);
      return;
    }
    if (box.kind === 'ledge') {
      // Timber walkway with plank lines.
      ctx.fillStyle = PALETTE.timber;
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.fillStyle = PALETTE.timberLight;
      ctx.fillRect(box.x, box.y, box.w, 3);
      ctx.strokeStyle = 'rgba(30, 18, 8, .55)';
      ctx.lineWidth = 1;
      for (let x = box.x + 12; x < box.x + box.w; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, box.y + 3);
        ctx.lineTo(x, box.y + box.h);
        ctx.stroke();
      }
      // Support brackets under the ends.
      ctx.fillStyle = 'rgba(40, 26, 14, .9)';
      ctx.fillRect(box.x + 4, box.y + box.h, 6, 12);
      ctx.fillRect(box.x + box.w - 10, box.y + box.h, 6, 12);
      return;
    }
    if (box.kind === 'wall') {
      ctx.fillStyle = PALETTE.rockNear;
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = 'rgba(120, 96, 150, .35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(box.x + 3, box.y + 3, box.w - 6, box.h - 6);
      return;
    }
    if (box.kind === 'pit') {
      // A shaft header: dark opening with a riveted steel edge.
      ctx.fillStyle = 'rgba(6, 3, 12, .92)';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.fillStyle = PALETTE.steel;
      ctx.fillRect(box.x - 6, box.y - 6, box.w + 12, 8);
      ctx.fillStyle = PALETTE.steelLight;
      for (let x = box.x; x < box.x + box.w; x += 18) ctx.fillRect(x, box.y - 4, 4, 4);
      return;
    }
    // Floor: rock strata with a lit top edge.
    const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
    g.addColorStop(0, PALETTE.rockEdge);
    g.addColorStop(0.12, PALETTE.rockFace);
    g.addColorStop(1, PALETTE.caveNear);
    ctx.fillStyle = g;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.fillStyle = PALETTE.rockLight;
    ctx.fillRect(box.x, box.y, box.w, 3);
    // Strata lines, spaced deterministically by x so they do not crawl.
    ctx.strokeStyle = 'rgba(12, 6, 22, .45)';
    ctx.lineWidth = 1;
    for (let y = box.y + 16; y < box.y + box.h; y += 18) {
      ctx.beginPath();
      ctx.moveTo(box.x, y);
      ctx.lineTo(box.x + box.w, y + 2);
      ctx.stroke();
    }
    // Gold flecks in the rock, sparse and stable.
    ctx.fillStyle = 'rgba(244, 181, 42, .55)';
    for (let x = box.x + 20; x < box.x + box.w; x += 97) {
      const y = box.y + 22 + ((x * 7) % 26);
      ctx.fillRect(x, y, 3, 3);
      ctx.fillRect(x + 7, y + 6, 2, 2);
    }
  }

  function drawLadder(ctx, ladder) {
    const x = ladder.x + 14;
    ctx.strokeStyle = '#8a5a2b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 10, ladder.y);
    ctx.lineTo(x - 10, ladder.bottom);
    ctx.moveTo(x + 10, ladder.y);
    ctx.lineTo(x + 10, ladder.bottom);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#b07a3c';
    for (let y = ladder.y + 8; y < ladder.bottom; y += 16) {
      ctx.beginPath();
      ctx.moveTo(x - 10, y);
      ctx.lineTo(x + 10, y);
      ctx.stroke();
    }
  }

  // A map may declare a second cabin (`liftDeep`) and it is drawn by the same code — the
  // mine ships one, so this stays ready rather than special-cased for a second art style.
  function drawLift(ctx, P, state, cam, w, h, t, reduced) {
    drawOneLift(ctx, P, P.MAP.lift, state && state.lift, cam, w, h, t, reduced);
    if (P.MAP.liftDeep) drawOneLift(ctx, P, P.MAP.liftDeep, state && state.liftDeep, cam, w, h, t, reduced);
  }

  function drawOneLift(ctx, P, lift, live, cam, w, h, t, reduced) {
    if (!lift) return;
    const cabinY = live && Number.isFinite(live.y) ? live.y : lift.start;
    if (!visible({ x: lift.x - 10, y: 0, w: lift.w + 20, h: P.HEIGHT }, cam, w, h)) return;
    // Cables up to the header.
    ctx.strokeStyle = 'rgba(150, 190, 220, .45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lift.x + 16, 0);
    ctx.lineTo(lift.x + 16, cabinY);
    ctx.moveTo(lift.x + lift.w - 16, 0);
    ctx.lineTo(lift.x + lift.w - 16, cabinY);
    ctx.stroke();
    // Cabin.
    const g = ctx.createLinearGradient(lift.x, cabinY - 96, lift.x, cabinY);
    g.addColorStop(0, 'rgba(126, 196, 255, .30)');
    g.addColorStop(1, 'rgba(64, 132, 210, .22)');
    ctx.fillStyle = g;
    ctx.fillRect(lift.x + 6, cabinY - 96, lift.w - 12, 96);
    ctx.strokeStyle = PALETTE.steelLight;
    ctx.lineWidth = 3;
    ctx.strokeRect(lift.x + 6, cabinY - 96, lift.w - 12, 96);
    ctx.fillStyle = PALETTE.steel;
    ctx.fillRect(lift.x, cabinY, lift.w, lift.h);
    ctx.fillStyle = PALETTE.steelLight;
    ctx.fillRect(lift.x, cabinY, lift.w, 3);
    // A soft blue guide-light so the shaft reads as usable, never as a wall.
    if (!reduced) {
      const pulse = 0.22 + Math.sin(t / 700) * 0.06;
      ctx.fillStyle = `rgba(94, 231, 255, ${pulse})`;
      ctx.fillRect(lift.x + 6, cabinY - 96, 4, 96);
    }
  }

  // The «انهيار المعرض» beat: a rock plug sealing the gallery, a scout pinned behind it,
  // and the dust haze beyond the collapse line. All three read only from authoritative
  // state — the canvas invents nothing. Once the plug is down the whole tableau is gone.
  function drawRockfall(ctx, P, state, cam, w, h, t, reduced) {
    const spec = P.MAP.rockfall;
    const rf = state && state.script && state.script.rockfall;
    if (!spec || !rf || !rf.fired || rf.resolved) return;
    if (spec.hazardType === 'steam') { drawSteamRescue(ctx, P, spec, rf, cam, w, h, t, reduced); return; }
    if (spec.hazardType === 'guardian') { drawGuardianEncounter(ctx, P, spec, rf, cam, w, h, t, reduced); return; }
    const rub = spec.rubble;
    // Bounded band, never "everything east of x": the world is far longer than the collapse.
    const zone = { x: spec.dust.x, y: 0, w: (Number(spec.dust.w) || (P.MAP.width - spec.dust.x)), h: P.MAP.levels.surface };
    // Dust haze beyond the line: ochre gloom, barely breathing (static under reduced motion).
    if (visible({ x: zone.x, y: zone.y, w: zone.w, h: zone.h }, cam, w, h)) {
      const alpha = reduced ? 0.16 : 0.13 + 0.05 * (0.5 + 0.5 * Math.sin(t / 900));
      ctx.fillStyle = `rgba(196, 148, 62, ${alpha})`;
      ctx.fillRect(zone.x, zone.y, zone.w, zone.h);
      ctx.fillStyle = 'rgba(120, 86, 33, .35)';
      for (let x = zone.x + 30; x < zone.x + zone.w; x += 78) {
        const y = zone.h - 26 - ((x * 7919) % 5) * 9;
        ctx.beginPath();
        ctx.ellipse(x, y, 15, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // The rock FACE: the map declares its blocks (`spec.segments`), the save declares which
    // are still standing (`rf.segments`). Each block is drawn where it is, with its own
    // cracks, so the wall visibly opens as it is worked through instead of vanishing at once.
    const blocks = (Array.isArray(spec.segments) && spec.segments.length)
      ? spec.segments
      : [{ id: 'plug', ...rub }];
    for (const block of blocks) {
      const left = rf.segments && Number.isFinite(rf.segments[block.id]) ? rf.segments[block.id] : block.hp;
      if (left <= 0) continue;
      if (!visible({ x: block.x - 8, y: block.y - block.h - 8, w: block.w + 16, h: block.h + 8 }, cam, w, h)) continue;
      const cracked = 1 - Math.max(0, Math.min(1, left / Math.max(1, block.hp)));   // 0 fresh, 1 about to give
      const wobble = reduced ? 0 : Math.sin((t / 700) + block.x) * 1.2;
      ctx.fillStyle = PALETTE.rockEdge;
      ctx.beginPath();
      ctx.moveTo(block.x - 3, block.y);
      ctx.lineTo(block.x + 1, block.y - block.h * 0.82);
      ctx.lineTo(block.x + block.w * 0.3, block.y - block.h + wobble);
      ctx.lineTo(block.x + block.w * 0.62, block.y - block.h * 0.86);
      ctx.lineTo(block.x + block.w - 2, block.y - block.h * 0.64);
      ctx.lineTo(block.x + block.w + 3, block.y);
      ctx.closePath();
      ctx.fill();
      // A boulder in the block, lit from the west like every other rock in the mine.
      ctx.fillStyle = PALETTE.rockFace;
      ctx.beginPath();
      ctx.arc(block.x + block.w * 0.42, block.y - block.h * 0.42, Math.min(14, block.w * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.rockLight;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(block.x + block.w * 0.42, block.y - block.h * 0.42, Math.min(14, block.w * 0.5), Math.PI * 1.15, Math.PI * 1.7);
      ctx.stroke();
      // Cracks: one per hit already taken off this block.
      const lost = Math.max(0, block.hp - left);
      if (lost > 0) {
        ctx.strokeStyle = 'rgba(14, 10, 38, .8)';
        ctx.lineWidth = 1.6 + cracked * 1.4;
        for (let i = 0; i < lost; i++) {
          const ox = block.x + block.w * 0.2 + i * (block.w * 0.3);
          ctx.beginPath();
          ctx.moveTo(ox, block.y - block.h + 8 + i * 6);
          ctx.lineTo(ox + 6, block.y - block.h * 0.5 + i * 4);
          ctx.lineTo(ox - 3, block.y - 10);
          ctx.stroke();
        }
      }
    }
    // The pinned scout: helmet, lamp, raised arm — static under reduced motion.
    const wk = spec.worker;
    if (visible({ x: wk.x - 26, y: wk.y - 46, w: 52, h: 46 }, cam, w, h)) {
      const wave = reduced ? 0 : Math.sin(t / 300) * 4;
      ctx.fillStyle = '#2c2440';                       // buried torso (rock covers the legs)
      ctx.fillRect(wk.x - 13, wk.y - 26, 26, 14);
      ctx.beginPath();
      ctx.arc(wk.x, wk.y - 30, 12, Math.PI, 0);        // helmet dome
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.fillStyle = '#201832';                       // head shadow under the brim
      ctx.beginPath();
      ctx.arc(wk.x, wk.y - 26, 8.5, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = PALETTE.steelLight;            // raised arm
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(wk.x + 8, wk.y - 26);
      ctx.lineTo(wk.x + 17, wk.y - 42 - wave);
      ctx.stroke();
      const lamp = reduced ? 0.85 : 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t / 260));
      ctx.fillStyle = `rgba(255, 207, 107, ${lamp})`;  // helmet lamp
      ctx.beginPath();
      ctx.arc(wk.x, wk.y - 33, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawGuardianEncounter(ctx, P, spec, rf, cam, w, h, t, reduced) {
    const guardian = spec.guardian;
    const centerX = guardian.x;
    const floorY = guardian.y;
    // Bounded band, never "everything east of x": the world is far longer than the collapse.
    const zone = { x: spec.dust.x, y: 0, w: (Number(spec.dust.w) || (P.MAP.width - spec.dust.x)), h: P.MAP.levels.surface };
    if (visible(zone, cam, w, h)) {
      const pulse = reduced ? 0.12 : 0.09 + 0.08 * (0.5 + 0.5 * Math.sin(t / 210));
      ctx.fillStyle = `rgba(128, 84, 255, ${pulse})`;
      ctx.fillRect(zone.x, zone.y, zone.w, zone.h);
    }
    if (!visible({ x: centerX - 190, y: floorY - 220, w: 380, h: 220 }, cam, w, h)) return;
    const breath = reduced ? 0 : Math.sin(t / 280) * 5;
    const health = Math.max(0, Math.min(1, rf.hp / spec.rubble.hp));
    ctx.save();
    // Halo rings telegraph the pulse. They remain still when reduced motion is requested.
    ctx.strokeStyle = 'rgba(178, 142, 255, .52)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(centerX, floorY - 112, 74 + i * 22 + breath, 30 + i * 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Heavy floating armor, angular arms and the exposed star-core weak point.
    ctx.fillStyle = '#27213d';
    ctx.beginPath();
    ctx.moveTo(centerX - 78, floorY - 60);
    ctx.lineTo(centerX - 58, floorY - 144);
    ctx.lineTo(centerX, floorY - 188 - breath);
    ctx.lineTo(centerX + 58, floorY - 144);
    ctx.lineTo(centerX + 78, floorY - 60);
    ctx.lineTo(centerX + 34, floorY - 24);
    ctx.lineTo(centerX - 34, floorY - 24);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#9d7ce8';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#44365f';
    ctx.beginPath();
    ctx.moveTo(centerX - 68, floorY - 112);
    ctx.lineTo(centerX - 132, floorY - 72 - breath);
    ctx.lineTo(centerX - 102, floorY - 30);
    ctx.lineTo(centerX - 44, floorY - 82);
    ctx.closePath();
    ctx.moveTo(centerX + 68, floorY - 112);
    ctx.lineTo(centerX + 132, floorY - 72 + breath);
    ctx.lineTo(centerX + 102, floorY - 30);
    ctx.lineTo(centerX + 44, floorY - 82);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = health < 0.35 ? '#ffd166' : '#d7c5ff';
    ctx.beginPath();
    ctx.moveTo(centerX, floorY - 154);
    ctx.lineTo(centerX + 28, floorY - 116);
    ctx.lineTo(centerX, floorY - 78);
    ctx.lineTo(centerX - 28, floorY - 116);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f9efff';
    ctx.beginPath();
    ctx.arc(centerX, floorY - 116, 8 + (reduced ? 0 : Math.max(0, breath / 2)), 0, Math.PI * 2);
    ctx.fill();
    // Health bar is the interaction feedback for the mineable guardian shell.
    ctx.fillStyle = 'rgba(8, 7, 20, .86)';
    ctx.fillRect(centerX - 72, floorY - 214, 144, 12);
    ctx.fillStyle = '#a879ff';
    ctx.fillRect(centerX - 70, floorY - 212, 140 * health, 8);
    ctx.fillStyle = '#f0e7ff';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${guardian.name} · ${Math.max(0, rf.hp)}/${spec.rubble.hp}`, centerX, floorY - 224);
    ctx.restore();
  }

  function drawSteamRescue(ctx, P, spec, rf, cam, w, h, t, reduced) {
    const rub = spec.rubble;
    // Bounded band, never "everything east of x": the world is far longer than the collapse.
    const zone = { x: spec.dust.x, y: 0, w: (Number(spec.dust.w) || (P.MAP.width - spec.dust.x)), h: P.MAP.levels.surface };
    if (visible(zone, cam, w, h)) {
      ctx.fillStyle = rf.shutdown ? 'rgba(255, 95, 35, .06)' : 'rgba(244, 72, 28, .16)';
      ctx.fillRect(zone.x, zone.y, zone.w, zone.h);
      if (!rf.shutdown) {
        for (let x = rub.x - 150; x < rub.x + 230; x += 64) {
          const pulse = reduced ? 0.55 : 0.32 + 0.18 * (0.5 + 0.5 * Math.sin(t / 180 + x));
          ctx.fillStyle = `rgba(255, 225, 190, ${pulse})`;
          ctx.beginPath();
          ctx.ellipse(x, rub.y - 54 - (reduced ? 0 : Math.sin(t / 240 + x) * 8), 13, 42, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    if (visible({ x: rub.x - 12, y: rub.y - rub.h - 12, w: rub.w + 24, h: rub.h + 12 }, cam, w, h)) {
      // The jammed pressure cap is an actual mineable obstruction, not a decorative vent.
      ctx.fillStyle = '#44352f';
      ctx.fillRect(rub.x, rub.y - 22, rub.w, 22);
      ctx.fillStyle = '#aeb8bd';
      ctx.fillRect(rub.x + 8, rub.y - rub.h + 10, rub.w - 16, rub.h - 26);
      ctx.fillStyle = '#e16c38';
      ctx.fillRect(rub.x + 14, rub.y - rub.h + 16, rub.w - 28, 10);
      ctx.strokeStyle = '#e8a86e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(rub.x + rub.w / 2, rub.y - rub.h + 32, 18, 0, Math.PI * 2);
      ctx.moveTo(rub.x + rub.w / 2 - 25, rub.y - rub.h + 32);
      ctx.lineTo(rub.x + rub.w / 2 + 25, rub.y - rub.h + 32);
      ctx.moveTo(rub.x + rub.w / 2, rub.y - rub.h + 7);
      ctx.lineTo(rub.x + rub.w / 2, rub.y - rub.h + 57);
      ctx.stroke();
      ctx.fillStyle = '#ffcc8a';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.max(0, rf.hp)}/${rub.hp}`, rub.x + rub.w / 2, rub.y - rub.h - 4);
    }
    const worker = spec.worker;
    if (visible({ x: worker.x - 26, y: worker.y - 46, w: 52, h: 46 }, cam, w, h)) {
      const wave = reduced ? 0 : Math.sin(t / 300) * 4;
      ctx.fillStyle = '#34302d';
      ctx.fillRect(worker.x - 13, worker.y - 25, 26, 15);
      ctx.fillStyle = '#f5a66b';
      ctx.beginPath();
      ctx.arc(worker.x, worker.y - 31, 12, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#e1d5ca';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(worker.x + 8, worker.y - 25);
      ctx.lineTo(worker.x + 17, worker.y - 41 - wave);
      ctx.stroke();
    }
  }

  // A single deck-mounted rail with three stops: entrance, lift plaza and the east end.
  // The cart is the same vehicle contract as the cabin — rails are static, the flatbed
  // moves. Stop pads pulse gently so the rail reads as rideable instead of decorative.
  function drawRail(ctx, P, state, cam, w, h, t, reduced) {
    drawOneRail(ctx, P.MAP.rail, state && state.cart, cam, w, h, t, reduced);
    if (P.MAP.railDeep) drawOneRail(ctx, P.MAP.railDeep, state && state.cartDeep, cam, w, h, t, reduced);
  }

  function drawOneRail(ctx, rail, live, cam, w, h, t, reduced) {
    if (!rail) return;
    const cartX = live && Number.isFinite(live.x) ? live.x : rail.start;
    if (!visible({ x: rail.x, y: rail.y - 26, w: rail.w, h: 40 }, cam, w, h)) return;
    // Rail beam and sleepers.
    ctx.strokeStyle = PALETTE.steelLight;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(rail.x, rail.y);
    ctx.lineTo(rail.x + rail.w, rail.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150, 190, 220, .4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = rail.x + 14; x < rail.x + rail.w; x += 34) {
      ctx.moveTo(x, rail.y);
      ctx.lineTo(x, rail.y + 7);
    }
    ctx.stroke();
    // Stop pads.
    for (const stop of rail.stops) {
      ctx.fillStyle = 'rgba(94, 231, 255, .25)';
      ctx.fillRect(stop - 12, rail.y - 3, 24, 3);
    }
    // The cart: a flatbed with a small ore hopper and two wheels.
    const deckY = rail.y - 12;
    ctx.fillStyle = PALETTE.steel;
    ctx.fillRect(cartX - 36, deckY - 14, 72, 14);
    ctx.fillStyle = PALETTE.steelLight;
    ctx.fillRect(cartX - 36, deckY - 14, 72, 3);
    ctx.beginPath();
    ctx.moveTo(cartX - 24, deckY - 14);
    ctx.lineTo(cartX + 24, deckY - 14);
    ctx.lineTo(cartX + 16, deckY - 26);
    ctx.lineTo(cartX - 16, deckY - 26);
    ctx.closePath();
    ctx.fillStyle = 'rgba(64, 132, 210, .5)';
    ctx.fill();
    ctx.strokeStyle = PALETTE.steelLight;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#22303f';
    ctx.beginPath();
    ctx.arc(cartX - 22, rail.y, 6, 0, Math.PI * 2);
    ctx.arc(cartX + 22, rail.y, 6, 0, Math.PI * 2);
    ctx.fill();
    if (!reduced) {
      const pulse = 0.18 + Math.sin(t / 600) * 0.05;
      ctx.fillStyle = `rgba(94, 231, 255, ${pulse})`;
      ctx.fillRect(cartX - 1.5, deckY - 40, 3, 12);
    }
  }

  function drawVein(ctx, vein, saved, assets, t, reduced) {
    const remaining = saved ? saved.remaining : vein.amount;
    const total = vein.amount || 1;
    const ratio = Math.max(0, Math.min(1, remaining / total));
    const cx = vein.x;
    const base = vein.y;
    const h = 40 * (0.45 + 0.55 * ratio);
    const w = 40 * (0.6 + 0.4 * ratio);
    // Rock body.
    ctx.fillStyle = ratio > 0 ? PALETTE.rockEdge : 'rgba(60, 52, 70, .55)';
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, base);
    ctx.lineTo(cx - w / 2 + 6, base - h * 0.55);
    ctx.lineTo(cx - w * 0.2, base - h);
    ctx.lineTo(cx + w * 0.24, base - h * 0.86);
    ctx.lineTo(cx + w / 2, base - h * 0.4);
    ctx.lineTo(cx + w / 2, base);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(140, 110, 170, .55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (ratio <= 0) {
      // Depleted: rubble only.
      ctx.fillStyle = 'rgba(90, 78, 104, .7)';
      for (let i = 0; i < 5; i++) ctx.fillRect(cx - 16 + i * 7, base - 5 - (i % 2) * 4, 6, 5);
      return;
    }
    // Ore crystals embedded in the rock, tinted per ore type.
    const tint = vein.ore === 'gold' ? '#ffd35c' : vein.ore === 'crystal' ? PALETTE.crystal
      : vein.ore === 'iron' ? '#c9d4e4' : '#f08a4b';
    const sprite = assets && assets.get ? assets.get('ore') : null;
    for (let i = 0; i < 3; i++) {
      const ox = cx - 10 + i * 9;
      const oy = base - h * (0.35 + i * 0.16);
      if (sprite && ORE_COL[vein.ore] !== undefined) {
        const col = ORE_COL[vein.ore];
        const sw = sprite.width / 4;
        drawImage(ctx, sprite, col * sw, 0, sw, sprite.height, ox - 7, oy - 9, 14, 14);
      } else {
        ctx.fillStyle = tint;
        ctx.beginPath();
        ctx.moveTo(ox, oy - 8);
        ctx.lineTo(ox + 5, oy);
        ctx.lineTo(ox, oy + 6);
        ctx.lineTo(ox - 5, oy);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (!reduced) {
      const glow = (vein.sanctuary ? 0.28 : 0.18) + Math.sin(t / 620 + vein.x) * 0.06;
      const g = ctx.createRadialGradient(cx, base - h * 0.6, 2, cx, base - h * 0.6, vein.sanctuary ? 68 : 52);
      g.addColorStop(0, vein.sanctuary ? `rgba(110, 238, 255, ${glow})` : `rgba(255, 220, 140, ${glow})`);
      g.addColorStop(1, 'rgba(255, 220, 140, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - 54, base - h - 54, 108, 108);
    }
    // Remaining-ore pips above the vein: readable at a glance, no numbers needed.
    const pips = Math.min(8, remaining);
    ctx.fillStyle = vein.sanctuary ? '#8bf2ff' : 'rgba(255, 246, 201, .92)';
    for (let i = 0; i < pips; i++) ctx.fillRect(cx - pips * 3 + i * 6, base - h - 14, 4, 3);
  }

  function drawSanctuaryChamber(ctx, room, floorY, t, reduced) {
    const cx = room.x + room.w * 0.42;
    const pulse = reduced ? 0.18 : 0.14 + Math.sin(t / 700) * 0.05;
    ctx.save();
    // Serene gold/cyan sanctuary aura inside the deep eastern chamber.
    const aura = ctx.createRadialGradient(cx, floorY - 70, 20, cx, floorY - 70, 260);
    aura.addColorStop(0, `rgba(94, 231, 255, ${pulse})`);
    aura.addColorStop(0.55, `rgba(244, 181, 42, ${pulse * 0.65})`);
    aura.addColorStop(1, 'rgba(14, 10, 38, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, floorY - 70, 260, 0, Math.PI * 2);
    ctx.fill();

    // Carved sanctuary stone archway separating the main vault from the secluded alcove.
    const archX = room.x + 28;
    ctx.fillStyle = '#2d2240';
    ctx.fillRect(archX, floorY - 148, 22, 148);
    ctx.fillRect(archX + 94, floorY - 148, 22, 148);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(archX + 58, floorY - 148, 46, Math.PI, 0);
    ctx.stroke();

    // Hanging sanctuary lanterns + plaque.
    for (const lx of [room.x + 170, room.x + 390]) {
      ctx.strokeStyle = PALETTE.steelLight;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, floorY - 175);
      ctx.lineTo(lx, floorY - 138);
      ctx.stroke();
      ctx.fillStyle = PALETTE.lamp;
      ctx.beginPath();
      ctx.arc(lx, floorY - 134, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(14, 10, 28, .86)';
    ctx.strokeStyle = 'rgba(94, 231, 255, .65)';
    ctx.lineWidth = 2;
    roundRect(ctx, cx - 72, floorY - 186, 144, 28, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e7fbff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(room.name || 'منجم العزلة', cx, floorY - 172);
    ctx.restore();
  }

  function drawGate(ctx, gate, open, t, reduced) {
    const x = gate.x;
    const y = gate.y;
    if (open) {
      // Retracted into the frame: two stub posts and a lit floor strip.
      ctx.fillStyle = PALETTE.steel;
      ctx.fillRect(x, y, gate.w, 10);
      ctx.fillRect(x, y + gate.h - 10, gate.w, 10);
      ctx.fillStyle = 'rgba(94, 231, 255, .35)';
      ctx.fillRect(x, y + 10, gate.w, gate.h - 20);
      return;
    }
    ctx.fillStyle = '#3d4f66';
    ctx.fillRect(x, y, gate.w, gate.h);
    ctx.strokeStyle = PALETTE.steelLight;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, gate.w - 3, gate.h - 3);
    ctx.fillStyle = 'rgba(255, 207, 107, .85)';
    const pulse = reduced ? 0.8 : 0.55 + Math.sin(t / 480) * 0.3;
    ctx.globalAlpha = pulse;
    ctx.fillRect(x + gate.w / 2 - 4, y + gate.h / 2 - 4, 8, 8);
    ctx.globalAlpha = 1;
  }

  function drawCheckpoint(ctx, cp, active, t, reduced) {
    const base = cp.y;
    // Pole with a pennant: brass when armed, cold iron while dormant.
    ctx.strokeStyle = active ? PALETTE.gold : 'rgba(150, 158, 175, .55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cp.x, base);
    ctx.lineTo(cp.x, base - 62);
    ctx.stroke();
    ctx.fillStyle = active ? PALETTE.gold : 'rgba(120, 128, 145, .35)';
    ctx.beginPath();
    ctx.moveTo(cp.x, base - 60);
    ctx.lineTo(cp.x + (reduced ? 26 : 26 + Math.sin(t / 600) * 2), base - 51);
    ctx.lineTo(cp.x, base - 42);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(20, 14, 26, .9)';
    ctx.fillRect(cp.x - 9, base - 4, 18, 5);
    if (active && !reduced) {
      const a = 0.16 + Math.sin(t / 900) * 0.08;
      ctx.fillStyle = `rgba(255, 207, 107, ${a})`;
      ctx.beginPath();
      ctx.ellipse(cp.x, base - 2, 16, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSecret(ctx, secret, found, t, reduced) {
    ctx.fillStyle = found ? 'rgba(94, 231, 255, .28)' : 'rgba(18, 10, 30, .85)';
    ctx.beginPath();
    ctx.ellipse(secret.x, secret.y, 26, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = found ? PALETTE.crystal : 'rgba(120, 96, 150, .7)';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (!found && !reduced) {
      const a = 0.25 + Math.sin(t / 800) * 0.12;
      ctx.fillStyle = `rgba(255, 232, 160, ${a})`;
      ctx.beginPath();
      ctx.arc(secret.x, secret.y, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawMachine(ctx, spec, machine, assets, t, reduced) {
    const status = machine ? machine.status : 'off';
    const x = spec.x;
    const y = spec.y;
    if (spec.kind === 'drill') {
      // Body, mast and spinning bit.
      ctx.fillStyle = '#5a4a3a';
      ctx.fillRect(x, y - 52, spec.w, 52);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(x + 4, y - 48, spec.w - 8, 6);
      ctx.fillStyle = PALETTE.steel;
      ctx.fillRect(x + spec.w / 2 - 7, y - spec.h, 14, spec.h - 52);
      ctx.strokeStyle = PALETTE.steelLight;
      ctx.lineWidth = 3;
      ctx.strokeRect(x + spec.w / 2 - 7, y - spec.h, 14, spec.h - 52);
      const spin = status === 'working' && !reduced ? Math.sin(t / 60) * 14 : 0;
      ctx.strokeStyle = '#c9d4e4';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x + spec.w / 2 + spin, y - spec.h);
      ctx.lineTo(x + spec.w / 2 - spin, y - spec.h - 18);
      ctx.stroke();
      if (status === 'working' && !reduced) {
        ctx.fillStyle = 'rgba(255, 207, 107, .5)';
        ctx.fillRect(x + spec.w / 2 - 3 + (t % 20) / 4, y - spec.h - 24, 6, 6);
      }
    } else if (spec.kind === 'conveyor') {
      ctx.fillStyle = '#2f3b4c';
      ctx.fillRect(x, y - spec.h, spec.w, spec.h);
      ctx.fillStyle = PALETTE.steelLight;
      ctx.fillRect(x, y - spec.h, spec.w, 4);
      const offset = status === 'working' && !reduced ? (t / 12) % 24 : 0;
      ctx.strokeStyle = 'rgba(180, 210, 240, .55)';
      ctx.lineWidth = 2;
      for (let bx = x - 24 + offset; bx < x + spec.w; bx += 24) {
        ctx.beginPath();
        ctx.moveTo(bx, y - spec.h + 6);
        ctx.lineTo(bx + 10, y - 6);
        ctx.stroke();
      }
      // Cargo pips riding the belt.
      if (machine && machine.cargo > 0) {
        const n = Math.min(8, machine.cargo);
        for (let i = 0; i < n; i++) {
          const px = x + 20 + ((i * 74 + (status === 'working' && !reduced ? t / 8 : 0)) % Math.max(40, spec.w - 40));
          ctx.fillStyle = '#f08a4b';
          ctx.fillRect(px, y - spec.h - 8, 8, 8);
        }
      }
    } else if (spec.kind === 'cart') {
      ctx.fillStyle = '#4a3a2a';
      ctx.fillRect(x, y - spec.h, spec.w, spec.h - 10);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(x + 3, y - spec.h + 3, spec.w - 6, 4);
      ctx.fillStyle = '#22202a';
      ctx.beginPath();
      ctx.arc(x + 18, y - 4, 9, 0, Math.PI * 2);
      ctx.arc(x + spec.w - 18, y - 4, 9, 0, Math.PI * 2);
      ctx.fill();
      if (machine && machine.cargo > 0) {
        ctx.fillStyle = '#f08a4b';
        const n = Math.min(8, machine.cargo);
        for (let i = 0; i < n; i++) ctx.fillRect(x + 10 + i * 9, y - spec.h - 6, 7, 7);
      }
    } else if (spec.kind === 'warehouse') {
      ctx.fillStyle = '#3a2d44';
      ctx.fillRect(x, y - spec.h, spec.w, spec.h);
      ctx.fillStyle = PALETTE.timber;
      for (let i = 0; i < 4; i++) ctx.fillRect(x + 6, y - spec.h + 8 + i * 24, spec.w - 12, 16);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y - spec.h + 1.5, spec.w - 3, spec.h - 3);
      if (machine) {
        // Fill gauge on the side of the silo.
        const ratio = Math.max(0, Math.min(1, (machine.total || 0) / Math.max(1, machine.capacity || 1)));
        const gaugeH = spec.h - 24;
        ctx.fillStyle = 'rgba(8, 6, 14, .8)';
        ctx.fillRect(x + spec.w - 16, y - spec.h + 12, 8, gaugeH);
        ctx.fillStyle = PALETTE.crystal;
        ctx.fillRect(x + spec.w - 16, y - 12 - gaugeH * ratio, 8, gaugeH * ratio);
      }
    }
    if (machine && machine.broken) {
      ctx.fillStyle = 'rgba(235, 68, 68, .95)';
      ctx.beginPath();
      ctx.arc(x + spec.w / 2, y - spec.h - 18, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillRect(x + spec.w / 2 - 1.5, y - spec.h - 23, 3, 6);
      ctx.fillRect(x + spec.w / 2 - 1.5, y - spec.h - 15, 3, 2.5);
    } else if (status === 'blocked') {
      ctx.fillStyle = 'rgba(255, 96, 96, .9)';
      ctx.beginPath();
      ctx.arc(x + spec.w / 2, y - spec.h - 16, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(x + spec.w / 2 - 1, y - spec.h - 19, 2, 5);
    } else if (status === 'working') {
      ctx.fillStyle = 'rgba(120, 240, 170, .92)';
      ctx.beginPath();
      ctx.arc(x + spec.w / 2, y - spec.h - 16, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Ambient machine particles — deterministic functions of (t, seed): no pools, no
   * allocation, nothing survives a mine switch. Each effect mirrors the machine's
   * authoritative status: sparks/dust only while working, smoke only while broken.
   */
  function drawMachineFx(ctx, spec, machine, t, reduced, q) {
    if (!machine || q === 'low') return;
    const cx = spec.x + spec.w / 2;
    const top = spec.y - spec.h;
    if (machine.broken || machine.status === 'broken') {
      // Grey smoke puffs climbing off the housing plus an occasional electrical flicker.
      for (let i = 0; i < 3; i++) {
        const ph = ((t / 1700) + i * 0.37) % 1;
        const px = cx + Math.sin(i * 12.9 + t / 2400) * 7 + ph * 5;
        const py = top - 8 - ph * 44;
        const r = 5 + ph * 13;
        ctx.fillStyle = `rgba(126, 120, 134, ${0.30 * (1 - ph)})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!reduced && Math.sin(t / 90) + Math.sin(t / 47 + 1.3) > 1.35) {
        ctx.strokeStyle = 'rgba(255, 220, 120, .9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 4, top - 26);
        ctx.lineTo(cx + 3, top - 14);
        ctx.lineTo(cx - 2, top - 14);
        ctx.lineTo(cx + 5, top - 2);
        ctx.stroke();
      }
      return;
    }
    if (machine.status !== 'working' || reduced) return;
    if (spec.kind === 'drill') {
      // Hot sparks off the bit plus a dust ring where it bites the face.
      const bx = cx;
      const by = top - 22;
      for (let i = 0; i < 4; i++) {
        const ph = ((t / 620) + i * 0.29) % 1;
        const dir = (i % 2 ? 1 : -1) * (0.5 + ((i * 37) % 10) / 14);
        const px = bx + dir * ph * 26;
        const py = by - ph * ph * 30;
        ctx.strokeStyle = `rgba(255, ${190 + Math.floor(60 * (1 - ph))}, 90, ${1 - ph})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - dir * 7, py + 5);
        ctx.stroke();
      }
      for (let i = 0; i < 2; i++) {
        const ph = ((t / 1100) + i * 0.5) % 1;
        const r = 6 + ph * 16;
        ctx.fillStyle = `rgba(160, 150, 170, ${0.28 * (1 - ph)})`;
        ctx.beginPath();
        ctx.arc(bx + (i ? 8 : -8), by + 4 - ph * 10, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (spec.kind === 'conveyor') {
      // Ore dust drifting off the moving belt.
      for (let i = 0; i < 3; i++) {
        const ph = ((t / 1300) + i * 0.41) % 1;
        const px = spec.x + 14 + ((i * 53 + t / 14) % Math.max(40, spec.w - 30));
        const py = spec.y - 12 - ph * 26;
        ctx.fillStyle = `rgba(190, 180, 200, ${0.30 * (1 - ph)})`;
        ctx.beginPath();
        ctx.arc(px, py, 2.4 + ph * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (spec.kind === 'cart' && machine.cargo > 0) {
      // A faint dust trail behind a loaded cart.
      const ph = (t / 900) % 1;
      ctx.fillStyle = `rgba(170, 160, 180, ${0.22 * (1 - ph)})`;
      ctx.beginPath();
      ctx.arc(spec.x - 6 - ph * 18, spec.y - 6, 4 + ph * 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** The charging pad on the service deck: a glowing floor plate with a pylon. */
  function drawRobotDock(ctx, dock, t, reduced) {
    const { x, y, w } = dock;
    const cx = x + w / 2;
    // Floor plate.
    ctx.fillStyle = '#241a3e';
    roundRect(ctx, x - 6, y - 10, w + 12, 14, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(126, 231, 255, .55)';
    ctx.lineWidth = 2;
    roundRect(ctx, x - 6, y - 10, w + 12, 14, 6);
    ctx.stroke();
    // The pylon.
    ctx.fillStyle = '#48607f';
    ctx.fillRect(cx - 8, y - 66, 16, 58);
    ctx.fillStyle = '#7fa3c6';
    ctx.fillRect(cx - 8, y - 66, 4, 58);
    ctx.beginPath();
    ctx.arc(cx, y - 70, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#1c3f52';
    ctx.fill();
    // Pulse beacon (static when reduced motion is requested).
    const pulse = reduced ? 0.75 : 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t / 420));
    ctx.fillStyle = `rgba(126, 231, 255, ${pulse})`;
    ctx.beginPath();
    ctx.arc(cx, y - 70, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * A service robot: hover body, one sensor eye, one status ring. Colour encodes the
   * authoritative status exactly like the crew's ring — the canvas never invents a state.
   */
  function drawRobot(ctx, robot, id, t, reduced) {
    const x = robot.x;
    const y = robot.y;
    const seed = String(id || '').split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const hover = robot.status === 'charging' ? 30 : 12 + ((seed % 7));   // charging sits low on the pad
    const bob = reduced ? 0 : Math.sin(t / 380 + seed) * 2.5;
    // Shadow on the deck.
    ctx.fillStyle = 'rgba(0, 0, 0, .35)';
    ctx.beginPath();
    ctx.ellipse(x, y, 13, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    const by = y - hover + bob;
    // Twin hover jets.
    ctx.fillStyle = 'rgba(126, 231, 255, .28)';
    ctx.beginPath();
    ctx.ellipse(x - 10, by + 14, 4, 9, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 10, by + 14, 4, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    // Body.
    ctx.fillStyle = '#33415c';
    roundRect(ctx, x - 15, by - 10, 30, 21, 7);
    ctx.fill();
    ctx.strokeStyle = '#7fa3c6';
    ctx.lineWidth = 2;
    roundRect(ctx, x - 15, by - 10, 30, 21, 7);
    ctx.stroke();
    // Eye: cyan idle, breathing gold while working, red in maintenance, blue charging.
    const eye = robot.status === 'working' ? '#ffd34d'
      : robot.status === 'maintenance' ? '#ff6b6b'
        : robot.status === 'charging' ? '#7ee7ff' : '#9fe7ff';
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(x + 5, by, 4, 0, Math.PI * 2);
    ctx.fill();
    // Antenna.
    ctx.strokeStyle = '#7fa3c6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 6, by - 10);
    ctx.lineTo(x - 9, by - 18);
    ctx.stroke();
    // Status ring (same grammar as the crew ring).
    const tone = robot.status === 'working' ? PALETTE.crystal
      : robot.status === 'moving' || robot.status === 'assigned' ? PALETTE.gold
        : robot.status === 'charging' ? '#7ee7ff'
          : robot.status === 'blocked' || robot.status === 'maintenance' ? '#ff6b6b'
            : 'rgba(200, 210, 230, .7)';
    ctx.strokeStyle = tone;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, by - 26, 6, 0, Math.PI * 2);
    ctx.stroke();
    // Maintenance shows a bolt instead of a ring dot.
    if (robot.status === 'maintenance') {
      ctx.strokeStyle = '#ff9a3c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 4, by);
      ctx.lineTo(x, by - 6);
      ctx.lineTo(x, by + 1);
      ctx.lineTo(x + 5, by - 7);
      ctx.stroke();
    }
    // Work sparks at the tool head while the bot is on a job — same deterministic
    // (t, seed) grammar as the machine particles, so nothing is allocated.
    if (robot.status === 'working' && !reduced) {
      for (let i = 0; i < 2; i++) {
        const ph = ((t / 480) + i * 0.5 + seed * 0.001) % 1;
        const sx = x + 8 + ph * 14;
        const sy = by - 12 - ph * 10;
        ctx.strokeStyle = `rgba(160, 240, 255, ${1 - ph})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 5, sy + 4);
        ctx.stroke();
      }
    }
  }

  // Crew roles come from the rules (miner/hauler/operator/mechanic per mine); the
  // renderer only dresses them — tint + a small tool glyph, never a new state.
  const ROLE_TINT = Object.freeze({
    miner: '#4b7fb5', hauler: '#3f8f5f', operator: '#7a5fb5', mechanic: '#b5793f',
  });

  function drawWorker(ctx, worker, id, assets, t, reduced) {
    const sprite = assets && assets.get ? assets.get('rig') : null;
    const x = worker.x;
    const y = worker.y;
    const role = worker.role || 'miner';
    // Shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, .35)';
    ctx.beginPath();
    ctx.ellipse(x, y, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    const walking = worker.status === 'walking' || worker.status === 'returning';
    const bob = walking && !reduced ? Math.abs(Math.sin(t / 160)) * 3 : 0;
    if (sprite) {
      drawImage(ctx, sprite, 0, 0, sprite.width, sprite.height, x - 17, y - 46 - bob, 34, 46);
      // Role tint band on the helmet so four workers never read as clones.
      ctx.fillStyle = ROLE_TINT[role] || ROLE_TINT.miner;
      ctx.fillRect(x - 8, y - 45 - bob, 16, 4);
    } else {
      ctx.fillStyle = ROLE_TINT[role] || ROLE_TINT.miner;
      ctx.fillRect(x - 9, y - 38 - bob, 18, 30);
      ctx.fillStyle = '#f2c050';
      ctx.beginPath();
      ctx.arc(x, y - 44 - bob, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    // Role tool while working: pickaxe for the miner, crate for the hauler,
    // console glow for the operator, wrench for the mechanic.
    if (worker.status === 'working' && !reduced) {
      const swing = Math.sin(t / 140) * 0.9;
      ctx.strokeStyle = '#c9d4e4';
      ctx.lineWidth = 4;
      if (role === 'hauler') {
        // A sack riding the shoulder, bobbing with the walk cycle.
        ctx.fillStyle = '#8a6a3f';
        ctx.fillRect(x + 6, y - 40 - bob, 12, 10);
        ctx.strokeStyle = '#5d4526';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 6, y - 40 - bob, 12, 10);
      } else if (role === 'operator') {
        // Console pips blink beside the worker.
        const lit = Math.floor(t / 300) % 2 === 0;
        ctx.fillStyle = lit ? PALETTE.crystal : 'rgba(94,231,255,.3)';
        ctx.fillRect(x - 18, y - 34, 5, 5);
        ctx.fillRect(x - 18, y - 26, 5, 5);
      } else if (role === 'mechanic') {
        // Wrench arc over the shoulder.
        ctx.beginPath();
        ctx.arc(x - 6, y - 34, 9, -2.4 + swing * 0.4, -0.6 + swing * 0.4);
        ctx.stroke();
      } else {
        // Miner pickaxe swing.
        ctx.beginPath();
        ctx.moveTo(x + 8, y - 30);
        ctx.lineTo(x + 8 + Math.cos(-0.9 + swing) * 20, y - 30 + Math.sin(-0.9 + swing) * 20);
        ctx.stroke();
      }
    }
    // Status ring: colour-coded without text.
    const tone = worker.status === 'working' ? PALETTE.crystal
      : walking ? PALETTE.gold
        : worker.status === 'blocked' ? '#ff6b6b' : 'rgba(200, 210, 230, .7)';
    ctx.strokeStyle = tone;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y - 56 - bob, 6, 0, Math.PI * 2);
    ctx.stroke();
    void id;
  }

  function drawMiner(ctx, state, assets, t, reduced) {
    const p = state.player;
    const sprite = assets && assets.get ? assets.get('hero') : null;
    const x = p.x + p.w / 2;
    const y = p.y + p.h;
    // Shadow shrinks while airborne.
    const air = p.grounded ? 1 : 0.6;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.38 * air})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 16 * air, 5 * air, 0, 0, Math.PI * 2);
    ctx.fill();

    const moving = p.pose === 'run';
    const pose = p.pose === 'mine'
      ? (p.mining && (p.mining.ticks % 10) < 5 ? 'raise' : 'strike')
      : p.pose === 'jump' || p.pose === 'fall' ? 'walkA'
        : moving ? (Math.floor(t / 130) % 2 ? 'walkA' : 'walkB')
          : 'idle';
    const [col, row] = HERO_POSE[pose] || HERO_POSE.idle;
    const dw = 62;
    const dh = 62;
    ctx.save();
    ctx.translate(x, y);
    if (p.facing === -1) ctx.scale(-1, 1);
    const bob = moving && !reduced ? -Math.abs(Math.sin(t / 150)) * 2 : 0;
    if (sprite) {
      const sw = sprite.width / 3;
      const sh = sprite.height / 2;
      drawImage(ctx, sprite, col * sw, row * sh, sw, sh, -dw / 2, -dh - bob, dw, dh);
    } else {
      // Vector fallback so the player is never invisible.
      ctx.fillStyle = '#2f6fb5';
      ctx.fillRect(-11, -40, 22, 34);
      ctx.fillStyle = '#f2c050';
      ctx.beginPath();
      ctx.arc(0, -48, 11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // The pickaxe arc during a swing: the clearest mining feedback.
    if (p.pose === 'mine' && p.mining) {
      const phase = (p.mining.ticks % 10) / 10;
      const angle = -1.4 + phase * 2.6;
      ctx.strokeStyle = 'rgba(255, 232, 160, .85)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x + p.facing * 14, y - 26, 20, angle - 0.5, angle + 0.5);
      ctx.stroke();
      // Ore chips crumble off the face while the swing runs — each chip is a pure
      // function of (t, seed) so the debris flows smoothly and costs nothing.
      if (!reduced) {
        for (let i = 0; i < 4; i++) {
          const life = ((t / 420) + i * 0.27) % 1;
          const seed = i * 61.7 + x * 0.01;
          const dir = p.facing;
          const vx = (Math.sin(seed) * 0.7 + dir * (0.7 + life * 0.8));
          const vy = -(0.4 + Math.abs(Math.sin(seed * 1.7)) * 0.9) * (1 - life * 0.55);
          const cx = x + dir * (20 + vx * 26);
          const cy = y - 24 + vy * 30 * life + life * life * 34;
          ctx.fillStyle = `rgba(214, 196, 170, ${(1 - life) * 0.85})`;
          ctx.fillRect(cx - 2, cy - 2, 4, 4);
        }
      }
    }
  }

  function drawPrompt(ctx, prompt, t, reduced) {
    const pulse = reduced ? 1 : 0.85 + Math.sin(t / 320) * 0.15;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle = 'rgba(12, 8, 22, .86)';
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2;
    const w = 26;
    const h = 26;
    roundRect(ctx, prompt.x - w / 2, prompt.y - h, w, h, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.goldLight;
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prompt.glyph || 'E', prompt.x, prompt.y - h / 2 + 1);
    ctx.restore();
  }

  function drawHint(ctx, hint, w, h, reduced) {
    if (!hint || !hint.text) return;
    ctx.save();
    const pad = 12;
    const maxW = Math.min(w - 24, 420);
    ctx.font = 'bold 13px system-ui, sans-serif';
    const textW = Math.min(maxW - pad * 2, ctx.measureText(hint.text).width);
    const boxW = textW + pad * 2;
    const boxH = hint.twoLine ? 46 : 32;
    const x = (w - boxW) / 2;
    const y = h - boxH - (hint.bottomInset || 12);
    ctx.globalAlpha = reduced ? 1 : 0.96;
    ctx.fillStyle = 'rgba(10, 7, 20, .88)';
    ctx.strokeStyle = hint.tone === 'warn' ? '#ff9b6b' : 'rgba(244, 181, 42, .75)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, boxW, boxH, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (hint.sub) {
      ctx.fillText(hint.text, w / 2, y + 17);
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(246, 233, 201, .72)';
      ctx.fillText(hint.sub, w / 2, y + 33);
    } else {
      ctx.fillText(hint.text, w / 2, y + boxH / 2);
    }
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  return Object.freeze({
    ASSET, PALETTE, HERO_POSE, ORE_COL, createAssets, makeBackdrop, draw, roundRect,
  });
});
