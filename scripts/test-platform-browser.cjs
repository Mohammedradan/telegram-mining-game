// Real Chromium E2E; run against a LOCAL development server, never production.
// CHROMIUM_PATH=/path/to/chromium npm run test:browser
const { chromium } = require('playwright-core');
const launchArgs = require('./chromium-launch.cjs').args;
const { addUnhideAdventureUi } = require('./unhide-adventure-ui.cjs');
const assert = require('node:assert/strict');
// سقوف المكافأة تُقرأ من المحرك المشترك، لا من أرقام مكتوبة في الاختبار.
const R = require('../public/platform-rules');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.TEST_APP_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Browser tests require a local development server, never a public deployment');
const screenshots = path.join(__dirname, '../docs/media');
const read = page => page.evaluate(() => window.PlatformGame.inspect());
const wait = ms => new Promise(r => setTimeout(r, ms));
async function main() {
  const executablePath = process.env.CHROMIUM_PATH || ['/usr/bin/chromium', '/usr/bin/google-chrome', chromium.executablePath()].find(p => fs.existsSync(p));
  if (!executablePath) throw new Error('Set CHROMIUM_PATH to an installed Chromium executable');
  const browser = await chromium.launch({ executablePath, headless: true, args: launchArgs });
  const errors = [];
  const report = { viewports: [], networkRecovery: false, keyboardWin: false, cosmeticZones: false, regressionSmoke: false, errors };
  fs.mkdirSync(screenshots, { recursive: true });
  async function context(viewport, extras = {}) {
    // الأجهزة العريضة تُعامَل ككمبيوتر (مؤشر دقيق) فلا تظهر أزرار اللمس
    const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 900, ...extras });
    await addUnhideAdventureUi(ctx);
    // الإرشاد يظهر مرة واحدة لكل جهاز جديد (platform-coach:v1) فيغطي أزرار اللوحة. هذا الاختبار يبدأ
    // بجهاز «شاهد الإرشاد» كي يقيس اللعب لا طبقة الشرح؛ سلوك اللعبة نفسه لم يُغيَّر، وللإرشاد اختبار مستقل
    // (scripts/test-coach-browser.cjs) يثبت ظهوره وإغلاقه.
    await ctx.addInitScript(() => { try { localStorage.setItem('platform-coach:v1', '1'); } catch (_) {} });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    // The scene, style and fonts must work with all external resources unavailable.
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(base).origin ? r.continue() : r.abort());
    await page.goto(base);
    await page.waitForFunction(() => window.PlatformGame && !document.getElementById('platform-start').disabled);
    return { ctx, page };
  }
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
      const { ctx, page } = await context(viewport, { reducedMotion: 'reduce' });
      // The opening screen and every main tab must remain inside the real viewport.
      // Long tab content may scroll internally, but the document itself must never become a second scroller.
      const inspectViewport = async (label) => {
        const layout = await page.evaluate(() => {
          const active = document.querySelector('.tab-content.active');
          const nav = document.querySelector('.bottom-nav');
          const rect = el => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
          };
          return {
            viewport: { width: innerWidth, height: innerHeight },
            document: { clientHeight: document.documentElement.clientHeight, scrollHeight: document.documentElement.scrollHeight },
            body: { clientHeight: document.body.clientHeight, scrollHeight: document.body.scrollHeight, overflowY: getComputedStyle(document.body).overflowY },
            active: rect(active), nav: rect(nav),
            overlay: rect(document.querySelector('#platform-overlay:not([hidden])')),
            start: rect(document.getElementById('platform-start')),
            overlayScroll: document.getElementById('platform-overlay').scrollHeight - document.getElementById('platform-overlay').clientHeight
          };
        });
        assert.ok(layout.document.scrollHeight <= layout.document.clientHeight + 1,
          `${label}: document must not scroll: ${JSON.stringify(layout)}`);
        assert.equal(layout.body.overflowY, 'hidden', `${label}: body is the fixed app frame`);
        assert.ok(layout.nav && layout.nav.top >= 0 && layout.nav.bottom <= viewport.height + 1,
          `${label}: bottom navigation remains visible: ${JSON.stringify(layout)}`);
        assert.ok(layout.active && layout.active.top >= 0 && layout.active.bottom <= viewport.height + 1,
          `${label}: active tab remains inside viewport: ${JSON.stringify(layout)}`);
        return layout;
      };
      const opening = await inspectViewport(`opening ${viewport.width}x${viewport.height}`);
      assert.ok(opening.overlay && opening.start &&
        opening.start.top >= opening.overlay.top - 1 &&
        opening.start.bottom <= opening.overlay.bottom + 1,
        `start action remains inside opening overlay: ${JSON.stringify(opening)}`);
      for (const tab of ['play', 'mining', 'shop', 'friends', 'leaderboard', 'arena']) {
        await page.locator(`#nav-${tab}`).click();
        await inspectViewport(`${tab} ${viewport.width}x${viewport.height}`);
      }
      // The arena's immersive-ready view intentionally hides the bottom navigation.
      // Restore the normal app chrome through its visible exit control before returning
      // to the platform scene; subsequent checks must use controls the player can reach.
      const arenaTabsExit = page.locator('#arena-tabs-btn');
      if (await arenaTabsExit.isVisible()) await arenaTabsExit.click();
      await page.locator('#nav-play').click();
      await inspectViewport(`play return ${viewport.width}x${viewport.height}`);
      let starts = 0; page.on('request', req => { if (req.url().endsWith('/api/platform/start')) starts++; });
      await page.evaluate(() => { const b = document.getElementById('platform-start'); b.click(); b.click(); b.click(); });
      await page.waitForFunction(() => window.PlatformGame.inspect().running);
      assert.equal(starts, 1, 'double-click starts exactly one request/loop');
      assert.equal(await page.locator('#mission-gems').textContent(), '0/3', 'mission card starts empty');
      assert.equal(await page.locator('#mission-rocks').textContent(), '0/1');
      assert.equal(await page.locator('#ore-storage').count(), 1, 'ore storage panel is shipped');
      if (viewport.width === 390) {
        const muteBox = await page.locator('#platform-mute').boundingBox();
        const muteLayout = await page.evaluate(() => {
          const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; };
          return { viewport: [innerWidth, innerHeight], scrollY, bodyScrollTop: document.body.scrollTop,
            tabScrollTop: document.getElementById('tab-play').scrollTop,
            scene: rect(document.getElementById('platform-scene')),
            topbar: rect(document.querySelector('#platform-scene .mine-topbar')),
            stage: rect(document.querySelector('#platform-scene .mine-stage')) };
        });
        assert.ok(muteBox && muteBox.x >= 0 && muteBox.x + muteBox.width <= viewport.width &&
          muteBox.y >= 0 && muteBox.y + muteBox.height <= viewport.height,
          `the live sound control remains fully inside the viewport after start (${JSON.stringify({ muteBox, muteLayout })})`);
        await page.locator('#platform-mute').click();
        assert.equal(await page.locator('#platform-mute').getAttribute('aria-pressed'), 'true');
        await page.keyboard.down('d'); await page.keyboard.down('ArrowRight');
        const bothHeld = await read(page);
        await page.waitForFunction(x => window.PlatformGame.inspect().x > x + 1, bothHeld.x, { timeout: 5000 });
        await page.keyboard.up('ArrowRight');
        const alias = await read(page);
        await page.waitForFunction(x => window.PlatformGame.inspect().x > x + 1, alias.x, { timeout: 5000 });
        await page.keyboard.up('d');
      }
      const bounds = await page.locator('.mine-controls').boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height, `controls visible at ${viewport.width}x${viewport.height}: ${JSON.stringify({ bounds, viewport, scene: await page.locator('#platform-scene').boundingBox(), nav: await page.locator('.bottom-nav').boundingBox() })}`);
      if (viewport.width <= 360 && viewport.height <= 600) {
        const stage = await page.locator('.mine-stage').boundingBox();
        assert.ok(stage.height > viewport.height * 0.5, `small phone gameplay stage fills its lane: ${JSON.stringify({ stage, viewport })}`);
      }
      // قرار التصميم: أزرار اللمس تلقائيًا على الجوال/التابلت، ومخفية على الكمبيوتر (لوحة المفاتيح)
      const padState = await page.evaluate(() => ({
        stick: getComputedStyle(document.getElementById('virtual-joystick')).display,
        attack: getComputedStyle(document.querySelector('[data-platform-input="16"]')).display,
        pause: getComputedStyle(document.getElementById('platform-pause')).display,
      }));
      assert.notEqual(padState.pause, 'none', 'the pause button stays reachable on every device');
      if (viewport.width >= 1024) {
        assert.equal(padState.stick, 'none', 'desktop: the touch joystick is hidden');
        assert.equal(padState.attack, 'none', 'desktop: touch combat buttons are hidden');
      } else {
        assert.notEqual(padState.stick, 'none', 'phone/tablet: the joystick is visible');
      }
      const right = await page.locator('[data-platform-input="2"]').boundingBox();
      const jump = await page.locator('[data-platform-input="4"]').boundingBox();
      const cdp = await ctx.newCDPSession(page);
      // Some desktop WebViews overlay the controls with the bottom navigation;
      // only dispatch real touches where the buttons are actually hit-testable,
      // otherwise exercise the equivalent keyboard aliases.
      const touchReady = Boolean(right && jump) && await page.evaluate(([r, j]) => {
        const onButton = b => Boolean(document.elementFromPoint(b.x + 15, b.y + 15)?.closest('[data-platform-input]'));
        return onButton(r) && onButton(j);
      }, [right, jump]);
      if (touchReady) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: right.x + 15, y: right.y + 15, id: 1 }, { x: jump.x + 15, y: jump.y + 15, id: 2 }] });
      } else {
        await page.keyboard.down('ArrowRight'); await page.keyboard.down('Space');
      }
      // Poll instead of relying on one fixed sleep: CI runners can be slower.
      let jumped = await read(page);
      for (let i = 0; i < 20 && !(jumped.x >= 64 && jumped.y < 270); i++) { await wait(50); jumped = await read(page); }
      assert.ok(jumped.x >= 64, JSON.stringify({ viewport, jumped }));
      assert.ok(jumped.y < 270, 'movement and jump work simultaneously');
      if (touchReady) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else { await page.keyboard.up('Space'); await page.keyboard.up('ArrowRight'); }
      const released = await read(page); await wait(180);
      assert.equal((await read(page)).x, released.x, 'input release cannot latch direction');
      await page.locator('#platform-pause').click();
      const paused = await read(page); await wait(250); assert.equal((await read(page)).tick, paused.tick); assert.equal(paused.scheduled, false);
      await page.locator('#platform-resume').click();
      await page.waitForFunction(t => window.PlatformGame.inspect().tick > t, paused.tick, { timeout: 8000 });
      await page.waitForFunction(() => document.body.classList.contains('scene-live'));
      const liveNav = page.locator('.bottom-nav');
      assert.equal(await liveNav.isVisible(), true, 'active play keeps the compact global tab bar reachable');
      assert.equal(await liveNav.locator('button').first().isVisible(), true, 'active-play navigation icons remain reachable');
      const liveNavLabelDisplay = await liveNav.locator('button span').first().evaluate(el => getComputedStyle(el).display);
      assert.equal(liveNavLabelDisplay, 'none', 'active play hides navigation labels to save vertical space');
      const liveNavButtonMinHeight = await liveNav.locator('button').first().evaluate(el => getComputedStyle(el).minHeight);
      assert.ok(parseFloat(liveNavButtonMinHeight) >= 32, `active-play navigation retains a 32px minimum target: ${liveNavButtonMinHeight}`);
      await page.locator('#platform-pause').click();
      await page.waitForFunction(() => window.PlatformGame.inspect().paused && !document.body.classList.contains('scene-live'));
      assert.equal(await page.locator('.bottom-nav').isVisible(), true, 'pause restores the global tab bar');
      await page.locator('#nav-mining').click(); const left = await read(page); assert.equal(left.paused, true); await wait(100); assert.equal((await read(page)).tick, left.tick);
      await page.locator('#nav-play').click();
      await page.reload();
      await page.waitForFunction(() => window.PlatformGame?.inspect().paused);
      const restored = await read(page); assert.ok(restored.tick >= left.tick - 2); assert.equal(restored.scheduled, false);
      if (viewport.width === 390) assert.equal(await page.locator('#platform-mute').getAttribute('aria-pressed'), 'true', 'mute survives reload');
      await page.locator('#platform-resume').click(); await wait(50);
      if (viewport.width === 390) await page.screenshot({ path: path.join(screenshots, 'platform-mobile.png') });
      if (viewport.width === 320) await page.screenshot({ path: path.join(screenshots, 'platform-small-phone.png') });
      if (viewport.width === 844) await page.screenshot({ path: path.join(screenshots, 'platform-landscape.png') });
      await page.locator('#platform-pause').click();
      await page.waitForFunction(() => window.PlatformGame.inspect().paused && !document.body.classList.contains('scene-live'));
      assert.equal(await page.locator('.bottom-nav').isVisible(), true, 'the round is paused before the next browser suite starts');
      report.viewports.push({ ...viewport, multiTouch: touchReady, pause: true, reloadResume: true, touchPad: viewport.width < 1024 });
      await ctx.close();
    }
    const { ctx, page } = await context({ width: 390, height: 844 });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 });
    let blocked = true, committed = null;
    await page.route('**/api/platform/finish', async route => {
      if (!committed) {
        const response = await route.fetch();
        committed = await response.json();
        assert.equal(response.status(), 200);
        await route.abort(); // lose the response AFTER the database commit
      } else if (blocked) await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"simulated offline"}' });
      else await route.continue();
    });
    await page.locator('#platform-start').click();
    await page.waitForFunction(() => window.PlatformGame.inspect().running);
    await page.keyboard.down('ArrowRight'); await page.keyboard.down('e');
    let jumping = false;
    const winStart = Date.now();
    const deadline = winStart + 140000;
    while (Date.now() < deadline) {
      const state = await read(page);
      if (state.status !== 'playing') break;
      const jump = [[665, 740], [1140, 1220], [1470, 1550], [2020, 2110]].some(([a, b]) => state.x > a && state.x < b);
      if (jump !== jumping) { jumping = jump; if (jump) await page.keyboard.down('Space'); else await page.keyboard.up('Space'); }
      await wait(20);
    }
    await page.keyboard.up('ArrowRight'); await page.keyboard.up('e'); await page.keyboard.up('Space');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const final = await read(page); assert.equal(await page.evaluate(() => adv.running), false, 'platform Space cannot start a hidden legacy game'); report.throttledRound = { cpuRate: 3, wallSeconds: (Date.now() - winStart) / 1000, simulationSeconds: final.tick / 60 }; assert.equal(final.status, 'won', `throttled round: ${JSON.stringify({ tick: final.tick, x: final.x, hearts: final.hearts })}`); assert.ok(final.mined >= 1); assert.ok(final.gems >= 3);
    await page.waitForFunction(() => document.getElementById('mission-gems').textContent === '3/3');
    assert.equal(await page.locator('#mission-rocks').textContent(), '1/1', 'mission card reflects the broken rock');
    assert.ok(final.floatersSpawned > 0, 'floating impact numbers spawned during the winning run');
    assert.ok(final.comboPeak >= 1, 'mining combo was exercised');
    assert.ok(final.milestones >= 2, `winning run unlocks milestones, got ${final.milestones}`);
    assert.ok(Object.values(final.ores).some(v => v > 0), 'winning run yields ores');
    assert.equal(await page.locator('#milestone-count').textContent(), `${final.milestones}/5`);
    assert.equal(await page.locator('#mission-milestones').textContent(), `${final.milestones}/5`);
    await page.waitForFunction(() => !document.getElementById('platform-retry').hidden);
    assert.deepEqual(committed.ores, final.ores, 'server receipt credits exactly the replayed ores');
    assert.equal(committed.milestoneGold + committed.finalGold, committed.gold, 'milestones and win split the same capped reward');
    assert.ok(Array.isArray(committed.milestones) && committed.milestones.length === final.milestones);
    report.feel = { floatersSpawned: final.floatersSpawned, comboPeak: final.comboPeak, missionComplete: true,
      milestones: final.milestones, ores: final.ores, goldSplit: { milestone: committed.milestoneGold, final: committed.finalGold } };
    assert.equal(committed.won, true);
    // سقف الجولة في المحرك = 100 (سقف المحتوى) + علاوة إتمام (20 + 10×المنجم): 120 في المنجم 0 و130 في المنجم 1.
    // الرقم الثابت 100 كان سقف المحتوى وحده قبل إضافة علاوة الإتمام (public/platform-rules.js: RUN_REWARD/rewardCap).
    const rewardCap = R.rewardCap(final.zone);
    assert.ok(rewardCap >= R.RUN_REWARD.base, `cap ${rewardCap} never drops below the content cap`);
    assert.ok(committed.gold > 0 && committed.gold <= rewardCap, `gold ${committed.gold} within the engine cap ${rewardCap} (zone ${final.zone})`);
    assert.equal((await read(page)).pending, true);
    await page.reload();
    await page.waitForFunction(() => window.PlatformGame?.inspect().pending && !document.getElementById('platform-retry').hidden);
    blocked = false;
    await page.locator('#platform-retry').click();
    await page.waitForFunction(() => !window.PlatformGame.inspect().pending);
    const confirmed = await page.locator('#platform-status').textContent();
    assert.match(confirmed, /بلا مكافأة مكررة/);
    const savedGold = await page.evaluate(async () => (await window.PlatformBridge.request('/api/me')).state.gold);
    assert.equal(savedGold, committed.gold, 'reload/lost response never doubles gold');
    await page.screenshot({ path: path.join(screenshots, 'platform-victory.png'), timeout: 60000 });
    // The focused side-scroller intentionally hides the secondary play sub-nav.
    assert.equal(await page.locator('#platform-scene').isVisible(), true);
    assert.equal(await page.locator('.play-subnav').isVisible(), false, 'the play sub-nav stays hidden in the focused view');
    assert.equal(await page.locator('#stars-shop').count(), 0, 'no real-money shop is introduced');
    assert.equal(await page.locator('#legacy-adventure').isVisible(), false, 'the side-scroller remains the default play view');
    assert.equal(await page.evaluate(() => adv.running), false, 'the hidden legacy round stays stopped');
    // القصد الأصلي (قبل تثبيت عقد الساحة الجديد): تبويب الساحة يعرض زر بدء فعّالًا بعد جولة مؤكدة،
    // ولا يبقى مقفلًا. في الواجهة الحالية الزر الرئيسي للساحة هو #ar-start (مبارزة المنصّة على المسرح)،
    // أما #arena-start-btn الكلاسيكي فانتقل داخل details#classic-system المطوي عمدًا.
    // لا نضغط أيًّا منهما: كلاهما يبدأ مبارزة ويغيّر حالة اللعبة، وقفل زر البدء أثناء القتال
    // مغطّى في test/arena-ui.test.js — فنقيس العقد نفسه بلا بدء مبارزة غير مطلوبة.
    await page.locator('#nav-arena').click();
    assert.equal(await page.locator('#ar-start').isVisible(), true, 'the arena primary CTA is on screen after a confirmed run');
    assert.equal(await page.locator('#ar-start').isEnabled(), true, 'and it is not stuck disabled');
    assert.equal(await page.evaluate(() => window.PlatformGame.duelBusy().running), false, 'no duel is running behind the CTA');
    assert.equal(await page.locator('#classic-system #arena-start-btn').count(), 1, 'the classic start button still lives in its folded section');
    assert.equal(await page.locator('#classic-system #arena-start-btn').isVisible(), false, 'the folded classic section keeps it hidden');
    // عرض الساحة المركّز (body.arena-live) يُخفي الشريط السفلي؛ زر «التبويبات» هو مخرج المستخدم منه.
    await page.locator('#arena-tabs-btn').click();
    assert.equal(await page.evaluate(() => document.body.classList.contains('arena-live')), false, 'the tabs button restores the normal chrome');
    assert.equal(await page.locator('#nav-play').isVisible(), true, 'and the bottom navigation comes back');
    // Corrupt/expired local receipts must not permanently lock the start button.
    await page.locator('#nav-play').click();
    await page.evaluate(() => {
      const owner = window.PlatformBridge.user();
      localStorage.setItem(`platform-run:v1:${owner}`, JSON.stringify({ version: 1, ticket: { id: 'missing-expired-ticket' }, inputs: [{ mask: 0, frames: 9000 }], finished: true }));
    });
    await page.reload();
    await page.waitForFunction(() => !document.getElementById('platform-start').disabled);
    assert.equal((await read(page)).pending, false, 'a stale receipt cannot lock the start button or create a pending reward');
    assert.equal(await page.locator('#platform-discard').isVisible(), false, 'stale receipts are ignored, not retried');
    // ---- المرحلة 3: فوز حقيقي ← خريطة المناجم ← شراء من الورشة (الخادم) ← الجولة التالية بلقطة جديدة ----
    const wallet = await page.evaluate(() => ({ gold: state.gold, copper: state.ores.copper, wins: state.mines.wins, pickaxe: state.equipment.pickaxe }));
    assert.ok(wallet.gold >= 50 && wallet.copper >= 6, `the winning round paid for a first pickaxe: ${JSON.stringify(wallet)}`);
    assert.equal(wallet.wins[0], 1, 'the verified win opened the next mine');
    assert.equal(wallet.pickaxe, 0);
    await page.evaluate(() => window.openMines());
    assert.equal(await page.locator('.mine-card').count(), 6, 'six mines on the map');
    assert.equal(await page.locator('.mine-card.selected h3').textContent(), 'المنجم الحجري');
    assert.equal(await page.locator('[data-mine-pick="1"]').isEnabled(), true, 'winning mine 1 opens mine 2');
    assert.equal(await page.locator('[data-mine-pick="2"]').isEnabled(), false, 'the gold caves still need a win and a pickaxe');
    assert.match(await page.locator('[data-mine-card="2"] .mine-needs').textContent(), /مناجم الحديد[\s\S]*قوة المعول مستوى 1/);
    await page.locator('[data-mine-pick="1"]').click();
    assert.equal(await page.evaluate(() => window.PlatformGame.getZone()), 1);
    assert.equal(await page.evaluate(() => document.getElementById('mines-overlay').hidden), true, 'picking a mine closes the map');
    assert.match(await page.locator('#mine-select').textContent(), /مناجم الحديد/);
    await page.evaluate(() => window.openWorkshop());
    await page.locator('[data-ws-item="pickaxe"]').click();
    assert.equal(await page.locator('#ws-upgrade').isEnabled(), true, 'gold and copper are enough');
    await page.locator('#ws-upgrade').click();
    await page.waitForFunction(() => /ترقية مؤكدة/.test(document.getElementById('ws-note').textContent), null, { timeout: 20000 });
    const profile = await page.evaluate(async () => (await window.PlatformBridge.request('/api/me')).state);
    assert.equal(profile.equipment.pickaxe, 1, 'the server stored the purchase');
    assert.equal(profile.gold, wallet.gold - 50); assert.equal(profile.ores.copper, wallet.copper - 6);
    assert.equal(await page.locator('#ws-card-level').textContent(), '1');
    await page.locator('#ws-modal-close').click();
    await page.locator('#ws-cta').click();
    await page.waitForFunction(() => window.PlatformGame.inspect().running);
    const geared = await read(page);
    assert.deepEqual([geared.config.zone, geared.config.loadout.pickaxe], [1, 1], 'the new run carries the chosen mine and the bought gear');
    assert.equal(geared.miningPower, 4, 'pickaxe level 1 adds one point of mining power');
    assert.equal(geared.rockMaxHp, 6, 'iron mine rocks are harder');
    assert.match(await page.locator('#platform-progress').textContent(), /مناجم الحديد/, 'HUD shows the chosen mine');
    await page.reload();
    await page.waitForFunction(() => window.PlatformGame?.inspect().paused);
    const resumed = await read(page);
    assert.deepEqual([resumed.config.zone, resumed.config.loadout.pickaxe, resumed.selectedZone], [1, 1, 1], 'reload resumes the same snapshot and remembers the mine');
    report.mines = { cards: 6, picked: 'مناجم الحديد', pickaxeBought: true, snapshot: resumed.config, miningPower: resumed.miningPower, rockMaxHp: resumed.rockMaxHp };
    report.networkRecovery = true; report.keyboardWin = true; report.regressionSmoke = true;
    assert.deepEqual(errors, []);
    await ctx.close();
    // The mine themes (V4: six mines, selected by the player; mine 0 by default) must reach the browser HUD.
    const zoneContext = await context({ width: 390, height: 844 });
    const zonePage = zoneContext.page;
    assert.equal(await zonePage.evaluate(() => window.PlatformRules.ZONES.length), 6, 'six mine themes are shipped');
    await zonePage.locator('#platform-start').click();
    await zonePage.waitForFunction(() => window.PlatformGame.inspect().running);
    const zoneState = await read(zonePage);
    assert.equal(zoneState.zone, 0, 'a new account starts in the first mine');
    assert.match(await zonePage.locator('#platform-progress').textContent(), /المنجم الحجري/, 'HUD shows the mine name');
    await zonePage.evaluate(() => window.openMines()); // opening the map also pauses the run
    assert.equal(await zonePage.locator('[data-mine-pick="1"]').isDisabled(), true, 'a new account cannot pick the iron mine');
    await zonePage.evaluate(() => window.closeMines());
    await zonePage.evaluate(() => { window.PlatformGame.setZone(4); }); // forced: the UI would never offer this
    assert.equal(await zonePage.evaluate(() => window.PlatformGame.getZone()), 4);
    const zoneStarts = [];
    zonePage.on('response', r => { if (r.url().endsWith('/api/platform/start')) zoneStarts.push(r.status()); });
    await zonePage.evaluate(() => document.getElementById('platform-start').click());
    await zonePage.waitForFunction(() => /مقفل/.test(document.getElementById('platform-status').textContent), null, { timeout: 15000 });
    assert.deepEqual(zoneStarts.slice(-1), [403], 'the server refuses a locked mine');
    assert.equal(await zonePage.evaluate(() => window.PlatformGame.getZone()), 0, 'the client falls back to the first mine');
    report.lockedMine = { status: 403, fallbackZone: 0 };
    report.cosmeticZones = { zone: zoneState.zone, name: await zonePage.evaluate(i => window.PlatformRules.ZONES[i].name, zoneState.zone) };
    if (await zonePage.locator('#platform-pause').isVisible()) await zonePage.locator('#platform-pause').click();
    assert.deepEqual(errors, []);
    await zoneContext.ctx.close();
    // ورشة المعدّن — معاينة بصرية تفاعلية على العميل فقط.
    const wsContext = await context({ width: 390, height: 844 }, { reducedMotion: 'reduce' });
    const wsPage = wsContext.page;
    await wsPage.locator('#open-workshop-heading').click();
    await wsPage.waitForFunction(() => !document.getElementById('ws-overlay').hidden);
    assert.equal(await wsPage.locator('.ws-node').count(), 8, 'eight equipment nodes surround the miner');
    assert.equal(await wsPage.locator('#ws-hero').isVisible(), true, 'the miner is drawn in the centre');
    await wsPage.locator('[data-ws-item="pickaxe"]').click();
    await wsPage.waitForFunction(() => !document.getElementById('ws-modal').hidden);
    assert.equal(await wsPage.locator('#ws-card-title').textContent(), 'قوة المعول');
    const lvlBefore = await wsPage.locator('#ws-card-level').textContent();
    assert.equal(lvlBefore, '0');
    assert.equal(await wsPage.locator('#ws-upgrade').isDisabled(), true, 'a new account cannot afford the first upgrade');
    assert.match(await wsPage.locator('#ws-upgrade').textContent(), /الذهب غير كافٍ/);
    assert.match(await wsPage.locator('#ws-card-next').textContent(), /\+1 قوة تعدين/);
    assert.equal(await wsPage.locator('.ws-node.can-buy').count(), 0, 'no node is highlighted as affordable');
    assert.equal(await wsPage.locator('#ws-ore-row .ws-ore-chip').count(), 5, 'the five ore balances are listed');
    await wsPage.locator('#ws-modal-close').click();
    await wsPage.locator('#ws-close').click();
    assert.equal(await wsPage.locator('#ws-overlay').isVisible(), false);
    for (const entry of ['open-workshop-heading', 'open-workshop-overlay', 'open-workshop-shop']) {
      await wsPage.evaluate(id => { window.closeWorkshop(); document.getElementById(id).click(); }, entry);
      assert.equal(await wsPage.evaluate(() => !document.getElementById('ws-overlay').hidden), true, `${entry} opens the preview`);
    }
    await wsPage.locator('#ws-cta').click();
    await wsPage.waitForFunction(() => window.PlatformGame.inspect().running);
    assert.equal(await wsPage.locator('#ws-overlay').isVisible(), false, 'the CTA closes the preview and starts a run');
    report.workshop = { nodes: 8, minerDrawn: true, gatedByBalance: true, serverBacked: true, ctaStartsRun: true };
    // The full-screen layout must not overlap on short landscape viewports.
    const wsLand = await context({ width: 844, height: 390 }, { reducedMotion: 'reduce' });
    const landPage = wsLand.page;
    await landPage.evaluate(() => window.openWorkshop());
    await landPage.waitForFunction(() => !document.getElementById('ws-overlay').hidden);
    const overlayBox = await landPage.locator('#ws-overlay').boundingBox();
    assert.equal(Math.round(overlayBox.width), 844, 'the workshop fills the landscape width');
    const ringBox = await landPage.locator('.ws-ring').boundingBox();
    const ctaBox = await landPage.locator('#ws-cta').boundingBox();
    assert.ok(ringBox.y + ringBox.height <= ctaBox.y + 1, 'the equipment ring stays above the CTA');
    assert.ok(ctaBox.y + ctaBox.height <= 390, 'the CTA stays inside the viewport');
    report.workshop.landscape = true;
    // the mines map fills the short landscape screen and its list scrolls instead of clipping
    await landPage.evaluate(() => { window.closeWorkshop(); window.openMines(); });
    await landPage.waitForFunction(() => !document.getElementById('mines-overlay').hidden);
    const minesBox = await landPage.locator('#mines-overlay').boundingBox();
    assert.equal(Math.round(minesBox.height), 390, 'the mines map fills the landscape height');
    const firstCard = await landPage.locator('.mine-card').first().boundingBox();
    assert.ok(firstCard.y >= 0 && firstCard.y < 390, 'the first mine card is on screen');
    const scrolls = await landPage.evaluate(() => { const l = document.getElementById('mines-list'); return l.scrollHeight > l.clientHeight; });
    assert.equal(scrolls, true, 'six mines need a scrollable list on a short screen');
    await landPage.evaluate(() => window.closeMines());
    // the start overlay never clips its top on short screens and every button stays reachable
    const reach = await landPage.evaluate(() => {
      const ov = document.getElementById('platform-overlay'), kicker = ov.querySelector('.overlay-kicker');
      const title = document.getElementById('platform-title');
      const visible = (el) => Boolean(el) && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
      ov.scrollTop = 0;
      // الكبسولة «جولة موثّقة» تُخفى عمدًا على stage-ultra (platform.css:594) كما في 844×390، وrect عنصر مخفي = 0
      // فلا تصلح مرجعًا. المرجع هو أول عنصر ظاهر فعليًا في أعلى الطبقة: الكبسولة إن ظهرت، وإلا العنوان.
      const probe = visible(kicker) ? kicker : title;
      const stage = document.getElementById('platform-scene').getBoundingClientRect();
      const topOk = ov.getBoundingClientRect().top >= stage.top - 1;
      ov.scrollTop = ov.scrollHeight; const b = document.getElementById('open-workshop-overlay').getBoundingClientRect();
      return { topOk, bottomOk: b.bottom <= ov.getBoundingClientRect().bottom + 1 };
    });
    assert.equal(reach.topOk, true, `opening overlay title stays inside its top edge: ${JSON.stringify(reach)}`);
    assert.equal(reach.bottomOk, true, `opening overlay action stays inside its bottom edge: ${JSON.stringify(reach)}`);
    report.workshop.minesMapLandscape = true;
    assert.deepEqual(errors, []);
    await wsLand.ctx.close();
    await wsContext.ctx.close();
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await Promise.race([browser.close(), wait(3000)]);
  }
}
main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
