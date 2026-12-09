// Local Chromium E2E for Iron-2: server-owned lock, map/rules switch, keyboard movement and
// iron mining, with the resulting checkpoint replayed by the real Iron Mine API.
// Run against a LOCAL development server only:
//   ALLOW_GUEST_AUTH=true BOT_MODE=off npm start
//   CHROMIUM_PATH=/path/to/chromium npm run test:iron
const { chromium } = require('playwright-core');
const launchArgs = require('./chromium-launch.cjs').args;
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createStore } = require('../db');
const StoneRules = require('../public/adventure/stone-mine-rules');

const base = process.env.TEST_APP_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) {
  throw new Error('Iron Mine browser tests require a local development server, never a public deployment');
}

async function main() {
  const executablePath = process.env.CHROMIUM_PATH || [
    '/usr/bin/chromium', '/usr/bin/google-chrome', chromium.executablePath(),
  ].find((candidate) => fs.existsSync(candidate));
  if (!executablePath) throw new Error('Set CHROMIUM_PATH to an installed Chromium executable');

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: launchArgs,
  });
  const errors = [];
  const store = createStore();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource|ERR_FAILED|favicon|fonts\.g|telegram\.org/.test(message.text())) {
      errors.push(`console: ${message.text()}`);
    }
  });
  await page.route('**/*', (route) => (
    new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort()
  ));

  try {
    await page.goto(base);
    await page.waitForFunction(() => window.AdvMine && window.platformReady && window.PlatformBridge);
    await page.evaluate(() => window.platformReady);

    // The locked state comes from /api/adventure/iron/state, not a client-side milestone.
    assert.equal(await page.evaluate(() => window.AdvMine.refreshWorlds()), false);
    assert.equal(await page.locator('#adv-world-iron').isDisabled(), true);
    assert.match(await page.locator('#adv-world-iron-status').innerText(), /أول حمولة/);
    assert.equal(await page.evaluate(() => window.AdvMine.openMine('iron')), false, 'the client also refuses to enter while the server says locked');
    assert.equal(await page.evaluate(() => window.AdvMine.currentMine), 'stone');

    // Seed the account with a real, valid Stone Mine snapshot as if the player completed the
    // first mission. Only the server-owned snapshot is used by the Iron unlock validator.
    const owner = await page.evaluate(() => window.PlatformBridge.user());
    assert.ok(owner, 'the local guest has a server identity');
    await store.withUsers([owner], async () => {
      const user = await store.getUser(owner);
      const stone = StoneRules.freshState();
      stone.mission.counters = { copper: 6, iron: 0, gold: 0, crystal: 0, assigned: 1, machinesOn: 2, delivered: 8 };
      stone.mission.completed = true;
      stone.status = 'won';
      user.sync.adventureMine = { snapshot: StoneRules.snapshotOf(stone) };
      await store.putUser(user);
    });

    assert.equal(await page.evaluate(() => window.AdvMine.refreshWorlds()), true);
    assert.equal(await page.locator('#adv-world-iron').isDisabled(), false);
    assert.match(await page.locator('#adv-world-iron-status').innerText(), /الطبقة الثانية/);

    await page.evaluate(() => switchTab('mining'));
    await page.waitForFunction(() => !document.getElementById('adv-scene').hidden && document.getElementById('ck-stage').hidden);
    await page.locator('#adv-start').click();
    await page.waitForFunction(() => window.AdvMine.currentMine === 'stone' && window.AdvMine.session);
    assert.equal(await page.evaluate(() => window.AdvMine.scene.state.mapId), 'stone-mine');

    // Choose Iron from the in-scene picker. The same canvas/controller is remounted with
    // IronMineRules + IronMineMap, and the real server start endpoint supplies its snapshot.
    await page.locator('#adv-overlay-worlds').click();
    await page.locator('#adv-world-iron').click();
    await page.waitForFunction(() => window.AdvMine.currentMine === 'iron' && window.AdvMine.session);
    assert.deepEqual(await page.evaluate(() => ({
      map: window.AdvMine.scene.state.mapId,
      mission: window.AdvMine.scene.state.mission.id,
      title: document.getElementById('adv-overlay-title').textContent,
      zone: document.getElementById('adv-scene').dataset.mine,
    })), {
      map: 'iron-mine', mission: 'iron-1', title: 'منجم الحديد — الطبقة الثانية', zone: 'iron',
    });

    await page.locator('#adv-start').click();
    await page.keyboard.down('ArrowRight');
    try {
      await page.waitForFunction(() => window.AdvMine.scene.state.player.x >= 600, null, { timeout: 10000 });
    } finally {
      await page.keyboard.up('ArrowRight');
    }
    await page.keyboard.down('f');
    try {
      await page.waitForFunction(() => window.AdvMine.scene.state.bag.iron >= 1, null, { timeout: 10000 });
    } finally {
      await page.keyboard.up('f');
    }
    const local = await page.evaluate(() => ({
      x: window.AdvMine.scene.state.player.x,
      iron: window.AdvMine.scene.state.bag.iron,
      counter: window.AdvMine.scene.state.mission.counters.iron,
    }));
    assert.ok(local.iron >= 1 && local.counter >= 1, 'keyboard mining produced real Iron Mine state');
    await page.evaluate(() => window.AdvMine.scene.flush());
    await page.waitForFunction(async () => {
      const response = await fetch('/api/adventure/iron/state', {
        method: 'POST', headers: authHeaders(), body: '{}',
      });
      const data = await response.json();
      return data.unlocked === true
        && data.snapshot?.mapId === 'iron-mine'
        && data.snapshot.player.x >= 600
        && data.snapshot.bag.iron >= 1
        && data.snapshot.mission.counters.iron >= 1;
    }, null, { timeout: 15000 });

    assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`);
    console.log(`Iron Mine E2E passed: lock respected, Iron-1 mounted, keyboard-mined ${local.iron} iron and replayed it to the server (x=${Math.round(local.x)}).`);
  } finally {
    await context.close();
    await browser.close();
    await store.close?.();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
