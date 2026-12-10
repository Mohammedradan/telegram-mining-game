'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const base = process.env.TEST_APP_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) {
  throw new Error('Adventure browser tests require a local development server');
}

async function main() {
  const executablePath = process.env.CHROMIUM_PATH || [
    'C:\\Users\\moham\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].find((path) => fs.existsSync(path));
  if (!executablePath) throw new Error('Set CHROMIUM_PATH to an installed Chromium executable');

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  const errors = [];
  const viewports = [
    { width: 320, height: 568 },
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 640, height: 360 },
    { width: 844, height: 390 },
    { width: 1280, height: 800 },
    { width: 1920, height: 1080 },
  ];

  try {
    for (const viewport of viewports) {
      const ctx = await browser.newContext({
        viewport,
        hasTouch: viewport.width < 900,
        isMobile: viewport.width < 900,
        reducedMotion: 'reduce',
      });
      const page = await ctx.newPage();
      const activate = (locator) => viewport.width < 900
        ? locator.tap()
        : locator.click();
      let abortOneCheckpoint = false;
      page.on('pageerror', (error) => errors.push(`${viewport.width}x${viewport.height}: ${error.message}`));
      await page.route('**/*', (route) => {
        if (abortOneCheckpoint && new URL(route.request().url()).pathname.endsWith('/api/adventure/mine/checkpoint')) {
          abortOneCheckpoint = false;
          return route.abort('failed');
        }
        return new URL(route.request().url()).origin === new URL(base).origin
          ? route.continue()
          : route.abort();
      });
      await page.goto(base);
      await page.waitForFunction(() => typeof window.AdvMine !== 'undefined');
      await activate(page.locator('#nav-mining'));
      //adv-scene هو الافتراضي منذ المرحلة 1 — لا حاجة لزر فتح؛ ننتظر ظهوره مباشرة
      await page.waitForFunction(() => {
        const scene = document.getElementById('adv-scene');
        return scene && !scene.hidden;
      });

      const layout = await page.evaluate(() => {
        const rect = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const box = element.getBoundingClientRect();
          return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
        };
        const scene = rect('#adv-scene');
        const canvas = rect('#adv-canvas');
        const pad = rect('#adv-pad');
        const dig = rect('#adv-dig');
        const interact = rect('#adv-interact');
        const jump = rect('#adv-jump');
        const left = rect('.adv-hud--left');
        const right = rect('.adv-hud--right');
        return {
          scene,
          canvas,
          pad,
          dig,
          interact,
          jump,
          left,
          right,
          documentWidth: document.documentElement.scrollWidth,
          viewportWidth: innerWidth,
          documentHeight: document.documentElement.scrollHeight,
          viewportHeight: innerHeight,
          bodyOverflow: getComputedStyle(document.body).overflowY,
          canvasReady: Boolean(document.getElementById('adv-canvas')?.getContext),
        };
      });

      assert.equal(layout.documentWidth, layout.viewportWidth,
        `${viewport.width}x${viewport.height}: no horizontal document overflow`);
      assert.equal(layout.documentHeight, layout.viewportHeight,
        `${viewport.width}x${viewport.height}: no vertical document overflow`);
      assert.equal(layout.bodyOverflow, 'hidden');
      assert.ok(layout.scene && layout.scene.width > 0 && layout.scene.height > 0);
      assert.ok(layout.canvas && layout.canvas.width > 0 && layout.canvas.height > 0);
      assert.equal(layout.canvasReady, true);

      for (const control of [layout.pad, layout.dig, layout.interact, layout.jump]) {
        assert.ok(control, `${viewport.width}x${viewport.height}: required control exists`);
        assert.ok(control.left >= 0 && control.top >= 0 &&
          control.right <= viewport.width + 1 &&
          control.bottom <= viewport.height + 1,
        `${viewport.width}x${viewport.height}: control remains inside viewport: ${JSON.stringify(control)}`);
      }

      await activate(page.locator('#adv-start'));
      await page.keyboard.down('ArrowRight');
      await page.waitForTimeout(180);
      await page.keyboard.up('ArrowRight');
      await activate(page.locator('#adv-jump'));

      const padState = await page.evaluate(() => ({
        dir: document.getElementById('adv-pad')?.dataset.dir,
        hidden: document.getElementById('adv-scene')?.hidden,
        canvasFocused: document.activeElement?.id === 'adv-canvas',
      }));
      assert.equal(padState.hidden, false);
      assert.equal(padState.canvasFocused, true);

      const startSnapshot = await page.evaluate(() => window.AdvMine?.scene?.snapshot());
      await page.keyboard.down('ArrowRight');
      await page.waitForTimeout(800);
      await page.keyboard.up('ArrowRight');
      const movedSnapshot = await page.evaluate(() => window.AdvMine?.scene?.snapshot());
      assert.ok(movedSnapshot.player.x > startSnapshot.player.x,
        `${viewport.width}x${viewport.height}: keyboard movement changes the player position`);

      if (viewport.width === 390) {
        await page.evaluate(() => window.AdvMine?.scene?.flush());
        await page.waitForTimeout(150);
        abortOneCheckpoint = true;
        await page.keyboard.down('ArrowRight');
        await page.waitForTimeout(180);
        await page.keyboard.up('ArrowRight');
        await page.evaluate(() => window.AdvMine?.scene?.flush());
        await page.waitForTimeout(4000);
        const accepted = await page.evaluate(() => ({
          seq: window.AdvMine?.session?.seq,
          snapshot: window.AdvMine?.scene?.snapshot(),
          note: document.getElementById('adv-overlay-note')?.textContent,
          pending: window.AdvMine?.scene?.pendingOps,
        }));
        assert.ok(accepted.seq >= 1,
          `the failed checkpoint retries and reaches seq 1: ${JSON.stringify(accepted)}`);
        assert.ok(accepted.snapshot.player.x >= movedSnapshot.player.x - 2,
          'retry reconciliation preserves the moved player position');

        await page.reload();
        await page.waitForFunction(() => typeof window.AdvMine !== 'undefined');
        await activate(page.locator('#nav-mining'));
        await page.waitForFunction(() => window.AdvMine?.scene);
        // الجلسة تُنشأ فقط عبر start — بعد إعادة التحميل نعيد ضغط زر البدء
        await activate(page.locator('#adv-start'));
        await page.waitForFunction(() => window.AdvMine?.session?.id);
        const restored = await page.evaluate(() => window.AdvMine.scene.snapshot());
        assert.ok(restored.player.x >= movedSnapshot.player.x - 4,
          'reload restores the acknowledged player position');
      }

      await ctx.close();
    }
  } finally {
    await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 3000))]);
  }

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ adventureBrowser: true, viewports: viewports.length, errors }));
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
