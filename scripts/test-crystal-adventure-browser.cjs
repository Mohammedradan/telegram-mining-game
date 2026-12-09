// Local Chromium E2E for Crystal-1: server-owned lock, map/rules switch, keyboard movement and
// crystal mining, with the resulting checkpoint replayed by the real Crystal Mine API.
// Run against a LOCAL development server only:
//   ALLOW_GUEST_AUTH=true BOT_MODE=off npm start
//   CHROMIUM_PATH=/path/to/chromium npm run test:crystal
const { chromium } = require('playwright-core');
const launchArgs = require('./chromium-launch.cjs').args;
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createStore } = require('../db');
const StoneRules = require('../public/adventure/stone-mine-rules');
const IronRules = require('../public/adventure/iron-mine-rules');
const GoldRules = require('../public/adventure/gold-mine-rules');

const base = process.env.TEST_APP_URL || 'http://127.0.0.1:3000';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) {
  throw new Error('Crystal Mine browser tests require a local development server, never a public deployment');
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

    // The locked state comes from /api/adventure/crystal/state, not a client-side milestone.
    assert.equal(await page.evaluate(() => window.AdvMine.refreshWorlds()), false);
    assert.equal(await page.locator('#adv-world-crystal').isDisabled(), true);
    assert.match(await page.locator('#adv-world-crystal-status').innerText(), /حمولة ذهبية/);
    assert.equal(await page.evaluate(() => window.AdvMine.openMine('crystal')), false, 'the client also refuses to enter while the server says locked');
    assert.equal(await page.evaluate(() => window.AdvMine.currentMine), 'stone');

    // Seed a valid, completed Gold Mine snapshot. The Crystal unlock checks only the
    // server-owned stored snapshot, never a client milestone or local flag.
    const owner = await page.evaluate(() => window.PlatformBridge.user());
    assert.ok(owner, 'the local guest has a server identity');
    await store.withUsers([owner], async () => {
      const user = await store.getUser(owner);
      const stone = StoneRules.freshState();
      stone.mission.counters = { copper: 6, iron: 0, gold: 0, crystal: 0, assigned: 1, machinesOn: 2, delivered: 8 };
      stone.mission.completed = true;
      stone.status = 'won';
      user.sync.adventureMine = { snapshot: StoneRules.snapshotOf(stone) };
      const iron = IronRules.freshState();
      iron.mission.counters = { copper: 0, iron: 8, gold: 0, crystal: 0, assigned: 1, machinesOn: 2, delivered: 8 };
      iron.mission.completed = true;
      iron.status = 'won';
      user.sync.adventureIron = { snapshot: IronRules.snapshotOf(iron) };
      const gold = GoldRules.freshState();
      gold.mission.counters = { copper: 0, iron: 0, gold: 6, crystal: 0, assigned: 1, machinesOn: 2, delivered: 6 };
      gold.mission.completed = true;
      gold.status = 'won';
      user.sync.adventureGold = { snapshot: GoldRules.snapshotOf(gold) };
      await store.putUser(user);
    });

    assert.equal(await page.evaluate(() => window.AdvMine.refreshWorlds()), true);
    assert.equal(await page.locator('#adv-world-crystal').isDisabled(), false);
    assert.match(await page.locator('#adv-world-crystal-status').innerText(), /متاهة البلور/);

    await page.evaluate(() => switchTab('mining'));
    await page.waitForFunction(() => !document.getElementById('adv-scene').hidden && document.getElementById('ck-stage').hidden);
    await page.locator('#adv-start').click();
    await page.waitForFunction(() => window.AdvMine.currentMine === 'stone' && window.AdvMine.session);
    assert.equal(await page.evaluate(() => window.AdvMine.scene.state.mapId), 'stone-mine');

    // Choose Crystal from the shared picker/controller. The scene remounts with its own
    // map/rules and the real server start endpoint supplies the authoritative snapshot.
    await page.locator('#adv-overlay-worlds').click();
    await page.locator('#adv-world-crystal').click();
    await page.waitForFunction(() => window.AdvMine.currentMine === 'crystal' && window.AdvMine.session);
    assert.deepEqual(await page.evaluate(() => ({
      map: window.AdvMine.scene.state.mapId,
      mission: window.AdvMine.scene.state.mission.id,
      title: document.getElementById('adv-overlay-title').textContent,
      zone: document.getElementById('adv-scene').dataset.mine,
    })), {
      map: 'crystal-mine', mission: 'crystal-1', title: 'متاهة البلور — جسر الانكسار', zone: 'crystal',
    });

    await page.locator('#adv-start').click();
    await page.keyboard.down('ArrowRight');
    try {
      await page.waitForFunction(() => window.AdvMine.scene.state.player.x >= 640, null, { timeout: 10000 });
    } finally {
      await page.keyboard.up('ArrowRight');
    }
    await page.keyboard.down('f');
    try {
      await page.waitForFunction(() => window.AdvMine.scene.state.bag.crystal >= 1, null, { timeout: 10000 });
    } finally {
      await page.keyboard.up('f');
    }
    const local = await page.evaluate(() => ({
      x: window.AdvMine.scene.state.player.x,
      crystal: window.AdvMine.scene.state.bag.crystal,
      counter: window.AdvMine.scene.state.mission.counters.crystal,
    }));
    assert.ok(local.crystal >= 1 && local.counter >= 1, 'keyboard mining produced real Crystal Mine state');
    await page.evaluate(() => window.AdvMine.scene.flush());
    await page.waitForFunction(async () => {
      const response = await fetch('/api/adventure/crystal/state', {
        method: 'POST', headers: authHeaders(), body: '{}',
      });
      const data = await response.json();
      return data.unlocked === true
        && data.snapshot?.mapId === 'crystal-mine'
        && data.snapshot.player.x >= 640
        && data.snapshot.bag.crystal >= 1
        && data.snapshot.mission.counters.crystal >= 1;
    }, null, { timeout: 15000 });

    assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`);
    console.log(`Crystal Mine E2E passed: lock respected, Gold-1 mounted, keyboard-mined ${local.crystal} crystal and replayed it to the server (x=${Math.round(local.x)}).`);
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
