// اختبار بصري حقيقي للساحة — يحتاج متصفح Chromium مُثبَّتًا (لا يعمل داخل بيئة بلا متصفح).
//   CHROMIUM_PATH=/path/to/chrome npm run test:visual
// يفتح اللعبة محليًا، يلتقط لقطات للكمبيوتر والجوال، ويفشل إذا كان المسرح فارغًا أو مقصوصًا
// أو إذا ظهرت أزرار لمس على الكمبيوتر (أو اختفت على الجوال)، أو بدأت جولة تلقائيًا.
const { chromium } = require('playwright-core');
const launchArgs = require('./chromium-launch.cjs').args;
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const base = process.env.TEST_APP_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Visual tests require a local development server');
// الوجهة الافتراضية مجلد مؤقت: تشغيل الاختبار محلياً كان يكتب فوق صور الأدلة المُلتزمة
// في docs/media/ (17 صورة تغيّرت بصمت في تشغيل واحد). من يريد تحديث الأدلة يمرّر EVIDENCE_OUT.
const outDir = process.env.EVIDENCE_OUT ? path.resolve(process.env.EVIDENCE_OUT) : path.join(os.tmpdir(), 'arena-visual');
const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900, touch: false },
  { name: 'desktop-1280', width: 1280, height: 800, touch: false },
  { name: 'phone-390', width: 390, height: 844, touch: true },
  { name: 'phone-360', width: 360, height: 740, touch: true },
];

async function canvasStats(page, selector) {
  return page.evaluate((sel) => {
    const canvas = document.querySelector(sel);
    if (!canvas) return { missing: true };
    const box = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    if (!width || !height || !ctx) return { box: { w: box.width, h: box.height }, width, height, colors: 0, lit: 0 };
    const data = ctx.getImageData(0, 0, width, height).data;
    const colors = new Set();
    let lit = 0, samples = 0;
    for (let i = 0; i + 3 < data.length; i += 4 * 53) {
      colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      if (data[i] + data[i + 1] + data[i + 2] > 120) lit++;
      samples++;
    }
    return { box: { w: box.width, h: box.height }, width, height, colors: colors.size, lit, samples };
  }, selector);
}

async function main() {
  const executablePath = process.env.CHROMIUM_PATH || ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', chromium.executablePath()].find((p) => p && fs.existsSync(p));
  if (!executablePath) throw new Error('No Chromium found. Set CHROMIUM_PATH=/path/to/chrome');
  const browser = await chromium.launch({ executablePath, headless: true, args: launchArgs });
  fs.mkdirSync(outDir, { recursive: true });
  const report = [];
  const errors = [];
  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${vp.name}: ${e.message}`));
      await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(base).origin ? r.continue() : r.abort()));
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.PlatformGame && typeof window.PlatformGame.arenaInspect === 'function');

      // 1) لا شيء يبدأ تلقائيًا عند الفتح
      assert.equal(await page.evaluate(() => window.PlatformGame.busy().running), false, `${vp.name}: no run on boot`);

      // 2) الساحة: مسرح حيّ بمشهد حقيقي
      await page.locator('#nav-arena').click();
      await page.waitForTimeout(700);
      // الحلقة تعمل والمشهد يتحرك فعلياً: readyHold تُجمّد خطوات المحاكاة عمداً أثناء
      // الاستعداد (مثبّتة باختبارات arena-scene) فـ tick لا يزيد هنا بالتصميم — الإثبات
      // الصادق هو أن rAF يعمل + تغيّر بكسلات حقيقي بين لقطتين (حركة لا مجرد ظهور).
      const before = await page.evaluate(() => window.PlatformGame.arenaInspect());
      assert.equal(before.running, true, `${vp.name}: the arena preview loop is running`);
      const motion = await page.evaluate(async () => {
        const c = document.getElementById('arena-preview');
        const x = c.getContext('2d');
        const grab = () => x.getImageData(0, 0, c.width, c.height).data;
        const a = grab();
        await new Promise((r) => setTimeout(r, 900));
        const b = grab();
        let d = 0;
        for (let i = 0; i < a.length; i += 401) if (a[i] !== b[i]) d++;
        return d;
      });
      assert.ok(motion > 0, `${vp.name}: the idle scene visibly moves (${motion} changed samples in 900ms)`);

      const stats = await canvasStats(page, '#arena-preview');
      assert.ok(!stats.missing, `${vp.name}: #arena-preview exists`);
      const minW = vp.touch ? 260 : 420, minH = vp.touch ? 150 : 220;
      assert.ok(stats.box.w >= minW && stats.box.h >= minH, `${vp.name}: stage is big enough (${Math.round(stats.box.w)}x${Math.round(stats.box.h)})`);
      assert.ok(stats.width >= minW && stats.height >= minH, `${vp.name}: canvas bitmap matches its box (${stats.width}x${stats.height})`);
      assert.ok(stats.colors >= 24, `${vp.name}: the scene is painted, not blank (${stats.colors} distinct colours)`);
      assert.ok(stats.lit > 20, `${vp.name}: visible content above the dark background (${stats.lit}/${stats.samples})`);

      // 3) سلّم المبارزين: ثلاثة صفوف حقيقية — لكنه خلف زر «المزيد» بالتصميم
      // (app-shell: display:none لـ #tab-arena > #arena-ladder)، فنفتح اللوحة للنقر ثم
      // نُغلقها. الضيف الجديد لديه منطقة مفتوحة واحدة فقط: الصف الثاني مقفل ويشرح شرطه؛
      // وإن فُتحت منطقة ثانية لاحقاً يتغيّر المبارز فعلياً على المسرح (نفس pickRival).
      const rows = page.locator('#arena-ladder .al-row');
      assert.equal(await rows.count(), 3, `${vp.name}: three real rivals in the ladder`);
      const rivalBefore = await page.locator('#arena-preview-rival').textContent();
      await page.locator('#arena-more-btn').click();
      await page.waitForTimeout(300);
      const row1 = rows.nth(1);
      const locked1 = (await row1.getAttribute('class')).includes('locked');
      await row1.click();
      await page.waitForTimeout(300);
      if (locked1) {
        const explained = await page.evaluate(() => ({
          shown: document.getElementById('arena-live-banner') && !document.getElementById('arena-live-banner').hidden,
          text: document.getElementById('arena-live-text')?.textContent || '',
        }));
        assert.ok(explained.shown && explained.text.includes('مقفل'), `${vp.name}: a locked rival explains its condition (${explained.text})`);
      } else {
        const rivalAfter = await page.locator('#arena-preview-rival').textContent();
        assert.notEqual(rivalAfter, rivalBefore, `${vp.name}: picking a rival changes the live stage`);
      }
      await page.locator('#arena-more-btn').click();
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => document.body.classList.contains('arena-more')), false, `${vp.name}: closing المزيد restores the ready screen`);
      if (locked1) {
        // شريط الشرح المفتوح محتوى حقيقي (72px) وليس فراغاً — يُغلق بالاختيار العام:
        // pickRival يُخفيه، فلا يبقى شيء بين المسرح والتنقل.
        await page.locator('#ar-rail button[data-zone]:not([disabled])').first().click();
        await page.waitForTimeout(300);
        assert.equal(await page.evaluate(() => document.getElementById('arena-live-banner').hidden), true, `${vp.name}: picking an open rival clears the explanation banner`);
      }

      // 4) أزرار اللمس: مخفية على الكمبيوتر وظاهرة على الجوال
      const pad = await page.evaluate(() => ({
        stick: getComputedStyle(document.getElementById('virtual-joystick')).display,
        attack: getComputedStyle(document.querySelector('[data-platform-input="16"]')).display,
        pause: getComputedStyle(document.getElementById('platform-pause')).display,
      }));
      assert.notEqual(pad.pause, 'none', `${vp.name}: pause stays reachable`);
      if (vp.touch) {
        assert.notEqual(pad.stick, 'none', `${vp.name}: the joystick is visible on touch devices`);
        assert.notEqual(pad.attack, 'none', `${vp.name}: combat buttons are visible on touch devices`);
      } else {
        assert.equal(pad.stick, 'none', `${vp.name}: no joystick on desktop`);
        assert.equal(pad.attack, 'none', `${vp.name}: no touch combat buttons on desktop`);
      }

      // 5) لا قصّ ولا تمرير أفقي، والمسرح كله داخل الشاشة
      const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      assert.ok(overflow.sw <= overflow.cw + 1, `${vp.name}: no horizontal overflow (${overflow.sw} > ${overflow.cw})`);
      const stage = await page.locator('#arena-stage').boundingBox();
      assert.ok(stage.x >= -1 && stage.x + stage.width <= vp.width + 1, `${vp.name}: the stage is not clipped horizontally`);
      assert.ok(stage.y + stage.height <= vp.height + 1, `${vp.name}: the stage fits above the fold`);

      // 5b) إرث المرحلة2: لا فراغ سفلي، المسرح يملأ عرض التبويب، الزر داخل المسرح
      // وفوق شريط التنقل، والكانفاس شفاف بالكامل (كان 0.05 فيتحوّل المشهد إلى شبح).
      const L = await page.evaluate(() => {
        const nav = document.querySelector('.bottom-nav').getBoundingClientRect();
        const tab = document.getElementById('tab-arena').getBoundingClientRect();
        const st = document.querySelector('#tab-arena > .arena-stage').getBoundingClientRect();
        const cta = document.getElementById('ar-start').getBoundingClientRect();
        return {
          gap: Math.round(nav.top - st.bottom), tabW: Math.round(tab.width), stageW: Math.round(st.width),
          stageTop: st.top, stageBottom: st.bottom, ctaTop: cta.top, ctaBottom: cta.bottom, navTop: nav.top,
          opacity: getComputedStyle(document.getElementById('arena-preview')).opacity,
        };
      });
      assert.ok(L.gap >= -1 && L.gap < 64, `${vp.name}: no dead space under the stage (${L.gap}px)`);
      assert.ok(L.stageW >= L.tabW * 0.9, `${vp.name}: the stage spans the tab (${L.stageW}/${L.tabW})`);
      assert.ok(L.ctaTop >= L.stageTop - 1 && L.ctaBottom <= L.stageBottom + 1, `${vp.name}: the start CTA sits inside the stage`);
      assert.ok(L.ctaBottom <= L.navTop + 1, `${vp.name}: the start CTA is clear of the bottom nav`);
      assert.equal(L.opacity, '1', `${vp.name}: the live canvas is fully opaque`);

      await page.screenshot({ path: path.join(outDir, `arena-${vp.name}.png`), fullPage: false });

      // 6) الزر العام يبدأ مبارزة فعلية (نقرة مزدوجة على الجوال لا تبدأ اثنتين) — ثم نتخلّى عنها بلا مكافأة
      // مسار حقيقي فقط: #ar-start ← arenaEnterDuel ← startArenaDuel (زر .as-bar المخفي لم يعد مساراً عاماً).
      if (vp.touch) {
        await page.evaluate(() => {
          window.__arenaStarts = 0;
          const original = window.startArenaDuel;
          window.startArenaDuel = function (...args) { window.__arenaStarts += 1; return original.apply(this, args); };
        });
        await page.locator('#ar-start').dblclick();
      } else {
        await page.locator('#ar-start').click();
      }
      await page.waitForFunction(() => window.PlatformGame.duelBusy().running === true, null, { timeout: 20000 });
      await page.waitForTimeout(400);
      if (vp.touch) {
        assert.equal(await page.evaluate(() => window.__arenaStarts), 1, `${vp.name}: a double click starts exactly one duel`);
      }
      // المشهد المرئي أثناء المبارزة هو كانفاس الساحة نفسه (تبويب اللعب display:none
      // بتصميم V14 — القيم تُقرأ من المحاكاة لا من وجود العنصر في تبويب مخفي)
      const duelCanvas = await canvasStats(page, '#arena-preview');
      assert.ok(duelCanvas.colors >= 24, `${vp.name}: the live duel scene is painted`);
      // شريط صحة الخصم في HUD الساحة: مربوط بنسبة حقيقية من المحاكاة نفسها
      const hud = await page.evaluate(() => {
        const bar = document.querySelector('.as-hp.rival');
        const fill = document.getElementById('arena-hp-rival');
        const status = document.getElementById('arena-duel-status');
        const r = bar ? bar.getBoundingClientRect() : null;
        return {
          barShown: Boolean(r) && r.width > 0 && getComputedStyle(bar).display !== 'none',
          fill: fill ? fill.style.width : '',
          statusShown: Boolean(status) && !status.hidden && status.getBoundingClientRect().width > 0,
          statusText: status ? status.textContent.trim() : '',
        };
      });
      assert.ok(hud.barShown, `${vp.name}: the rival health bar is visible during the duel`);
      assert.match(hud.fill, /^[0-9.]+%$/, `${vp.name}: the rival bar is driven by real hp (${hud.fill})`);
      assert.ok(hud.statusShown && hud.statusText.length > 0, `${vp.name}: the duel status bar is visible (${hud.statusText})`);
      // حالة القتال نفسها من المحرّك: قلوب وصحة خصم حقيقية لا أرقام عرض
      const duel = await page.evaluate(() => window.PlatformGame.duelBusy());
      assert.ok(duel.running && duel.hearts > 0 && duel.rivalHp > 0, `${vp.name}: real fighter state from the engine (${JSON.stringify(duel)})`);
      await page.screenshot({ path: path.join(outDir, `duel-${vp.name}.png`) });
      // المبارزة تجري داخل تبويب الساحة نفسه (V14) والتنقل مخفي أثناءها عمداً —
      // لا نقر على شريط غير مرئي؛ نتحقق أننا على الساحة ثم نتخلّى مباشرة.
      assert.equal(await page.evaluate(() => document.querySelector('.tab-content.active')?.id), 'tab-arena', `${vp.name}: the duel runs inside the arena tab`);
      await page.evaluate(() => window.PlatformGame.duelAbandon());
      await page.waitForFunction(() => window.PlatformGame.duelBusy().running === false, null, { timeout: 10000 });

      report.push({ viewport: `${vp.width}x${vp.height}`, touch: vp.touch, stage: `${Math.round(stats.box.w)}x${Math.round(stats.box.h)}`, colors: stats.colors, rivalSwitch: true, pad });
      await ctx.close();
    }
    assert.deepEqual(errors, [], `no page errors: ${errors.join(' | ')}`);
    fs.writeFileSync(path.join(outDir, 'visual-report.json'), JSON.stringify({ at: new Date().toISOString(), report, errors }, null, 2));
    console.log('visual checks passed');
    console.table(report);
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
