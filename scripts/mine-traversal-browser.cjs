'use strict';
const assert = require('node:assert/strict');

// Called by the existing Chromium suite, so CI exercises the regression on every
// existing phone/tablet/desktop viewport. Setup uses visual-only DigSite hooks;
// actual shaft/exit activation and focus changes use browser keyboard events.
module.exports = async function verifyTraversal(page, tag) {
  await page.waitForFunction(() => window.MiningExpedition?.active && window.DigSite?.active);
  // النسخة المبسّطة: لا لوحات خريطة/أهداف تعيد تحجيم الساحة، ولا حاجة لاختبار نافذة تنكشف وتنطوي.
  assert.equal(await page.locator('#ck-map-panel').count(), 0, `${tag}: the side map sheet is gone`);
  assert.equal(await page.locator('#ck-goals-panel').count(), 0, `${tag}: the side goals sheet is gone`);
  assert.equal(await page.locator('.ck-expedition-rail').count(), 0, `${tag}: no expedition rail in the clicker stage`);
  assert.equal(await page.locator('.ck-cache').count(), 0, `${tag}: no secret caches in the clicker stage`);
  const area = await page.locator('#click-area').boundingBox();
  assert.ok(area.width > 0 && area.height > 200, `${tag}: the field keeps a usable size (${JSON.stringify(area)})`);

  await page.evaluate(() => {
    document.activeElement?.blur();
    DigSite.debug.setRock({x:.5,y:.8},12);
    DigSite.debug.place({x:.14,y:.8});
  });
  await page.keyboard.down('ArrowUp');
  try {
    await page.waitForFunction(() => DigSite.inspect().mine.floor === 'upper');
  } finally { await page.keyboard.up('ArrowUp'); }
  assert.equal(await page.evaluate(() => DigSite.inspect().keys.u), false);

  // مغامرة الكهف: المشي في الكهف قد يفتح صندوقاً أو يُنهي مهمة، وكل ذهبه من جدول القواعد (REWARDS) لا من فعل المشي نفسه.
  const caveLedger = () => page.evaluate(() => {
    const cave = DigSite.inspect().cave;
    return cave ? [...Object.keys(cave.chests), ...Object.keys(cave.guardians), ...Object.keys(cave.quests)].filter((id) => window.CaveAdventure.REWARDS[id]).sort() : [];
  });
  // مكافأة الكهف تُدفع حين تعود عمليتها من الخادم: تُفرَّغ الطابور قبل قراءة الذهب وقبل مقارنته، وإلا وقعت دفعة في نافذة القياس
  const drained = () => page.waitForFunction(() => !SYNC.inflight && SYNC.pending.length === 0 && SYNC.clicks === 0, null, { timeout: 20000, polling: 100 });
  await drained();
  const baseline = await page.evaluate(() => ({gold:state.gold, stats:DigSite.inspect().stats, passive:state.passiveIncome}));
  const ledgerBefore = await caveLedger();
  // Even with three rocks broken and the upper exit cleared, pushing through it keeps the miner in his cave.
  await page.evaluate(() => {
    for (let n=0;n<3;n++) { DigSite.debug.setRock({x:.5,y:.8},1); DigSite.onTap({}); }
    DigSite.onTab('mining');
    DigSite.debug.place({x:.14,y:.4});
    DigSite.debug.setStick(0,-1); DigSite.debug.step(.05); DigSite.debug.setStick(0,0);
  });
  assert.equal(await page.evaluate(() => DigSite.inspect().mine.floor), 'upper', `${tag}: the lift takes him to the upper landing`);
  // Walk into the upper exit for a second: the miner stops at the same physical edge he always had,
  // and the screen keeps him in this cave instead of starting a walk to the next one.
  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(() => {
      const state = DigSite.inspect();
      return state.miner.x >= state.band.x1 - 0.1;
    }, null, { timeout: 15000 });
  } finally { await page.keyboard.up('ArrowRight'); }
  const stayed = await page.evaluate(() => ({ mine: DigSite.inspect().mine, scene: document.querySelector('.ck-mine-set').dataset.mine }));
  assert.equal(stayed.mine.mode, 'mine', `${tag}: the exit no longer starts a walk between mines`);
  assert.equal(stayed.mine.routeProgress, 0, `${tag}: no route progress is recorded in the clicker stage`);
  assert.equal(stayed.scene, stayed.mine.definition.id, `${tag}: the scene still follows the real cave`);
  // القواعد النقية للطريق ما زالت تعمل (تخدم «عالم المنجم») لكنها لا تُشغّل مشهداً مصغّراً هنا
  const routeModel = await page.evaluate(() => {
    const obstacles = MineWorld.routeObstacles(DigSite.inspect().mine);
    return { count: obstacles.length, ids: obstacles.map((item) => item.id) };
  });
  assert.equal(routeModel.count, 2, `${tag}: the shared route model still describes two obstacles (${JSON.stringify(routeModel)})`);
  await drained();
  const economy = await page.evaluate(() => ({gold:state.gold, stats:DigSite.inspect().stats, passive:state.passiveIncome}));
  const fresh = (await caveLedger()).filter((id) => !ledgerBefore.includes(id));
  const table = await page.evaluate((ids) => ids.reduce((sum, id) => sum + window.CaveAdventure.REWARDS[id].gold, 0), fresh);
  assert.equal(economy.gold,baseline.gold + table,`${tag}: traversal and visual setup mint no gold beyond the cave adventure's table rewards ${JSON.stringify({baseline,economy,fresh,table})}`);
  const exitText = await page.locator('.ck-exit-gate').textContent();
  assert.ok(['آخر منجم · العودة يساراً', 'انهيار صخري · اكسر 3 صخور', 'الممر مفتوح · تابع في عالم المنجم', 'الممر مفتوح · انزل بالمصعد من الخريطة', 'اصعد إلى الممر العلوي'].includes(exitText), `${tag}: the cave advertises its real exit/blocked route (${exitText})`);
  // المشي بين المناجم لم يبقَ داخل شاشة النقر: بعد كل هذا التنقّل يظل المشهد في الكهف نفسه
  assert.equal(await page.evaluate(() => DigSite.inspect().mine.mode), 'mine', `${tag}: the clicker stage never leaves the cave`);
  assert.equal(await page.locator('.ck-overland-world').count(), 0, `${tag}: no mini overland landscape is built`);

  // Release must still work if focus changes between keydown and keyup.
  await page.keyboard.down('ArrowLeft');
  await page.locator('#ck-dig').focus();
  await page.keyboard.up('ArrowLeft');
  assert.equal(await page.evaluate(() => DigSite.inspect().keys.l),false,`${tag}: focus change cannot leave movement held`);
  await page.evaluate(() => document.activeElement?.blur());
};
