// شاشة التعدين المبسّطة (اختيار hybrid_simplified): شاشة نقر واحدة نظيفة + زرّ واحد واضح
// لـ«عالم المنجم». هذه الاختبارات تحرس ألّا تعود الطبقات المكرّرة التي أُزيلت:
//   • «إلى المنجم» (#ck-go) الذي كان يكرّر تبويب «اللعب»
//   • درب الجبال المصغّر داخل #ck-stage (.ck-expedition-route / .ck-overland-world)
//   • خريطة/أهداف/مخابئ الاستكشاف في الشريط الجانبي (#ck-map-panel / #ck-goals-panel / .ck-cache)
//   • زرّ «محطة الصدى» العائم (#station-enter) فوق شاشة النقر
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const html = read('public', 'index.html');
const fx = read('public', 'clicker-fx.js');
const dig = read('public', 'dig-site.js');
const expedition = read('public', 'mine-expedition.js');
const station = read('public', 'station-ui.js');
const clickerCss = read('public', 'clicker.css');
const expeditionCss = read('public', 'mine-expedition.css');
const tabsCss = read('public', 'tabs-redesign.css');
const uiCss = read('public', 'ui-redesign.css');
const layoutCss = read('public', 'mining-layout.css');

const miningBlock = () => {
  const start = html.indexOf('<main id="tab-mining"');
  const end = html.indexOf('</main>', start);
  assert.ok(start > 0 && end > start, 'the mining tab exists');
  return html.slice(start, end);
};

test('the mining tab ships exactly one action button and one clear entry to «عالم المنجم»', () => {
  const block = miningBlock();
  assert.equal(/#ck-go|id="ck-go"/.test(block), false, 'the duplicated "to the mine" button is gone');
  assert.equal(/إلى المنجم/.test(block), false, 'its label is gone too (the play tab owns the 150 s round)');
  const actions = block.slice(block.indexOf('<div class="ck-actions">'), block.indexOf('</div>', block.indexOf('<div class="ck-actions">')));
  const buttons = actions.match(/<button\b/g) || [];
  assert.equal(buttons.length, 1, `the action row holds the boost button alone (${buttons.length})`);
  assert.match(actions, /id="boost-btn"/, 'the boost button stays');
  assert.match(block, /<button id="adv-open" type="button" class="ck-adventure-open" aria-label="فتح عالم التعدين المحدد">\s*<svg class="ui-icon"[^>]*><use href="#i-pickaxe"\/><\/svg>\s*<span>عالم المنجم<\/span>/,
    'the single adventure entry stays a real labelled button');
  // لا إيموجي داخل الشاشة (الخط غير متاح على كثير من الأجهزة) — أيقونات SVG فقط
  assert.equal(/\p{Extended_Pictographic}/u.test(block), false, 'the mining screen stays emoji-free');
});

test('the action row grew to the boost button alone, and the removed button has no invisible leftovers', () => {
  const actionsRule = clickerCss.match(/(?:^|\n)\.ck-actions \{[^}]*\}/)[0];
  assert.match(actionsRule, /grid-template-columns: minmax\(0, 1fr\)/, 'one column: the boost button owns the row');
  assert.match(clickerCss, /#ck-stage #ck-go, #ck-stage \.ck-go:not\(#adv-open\) \{ display: none !important; \}/,
    'stale "to the mine" markup from a cached page cannot reappear');
  // ولا قاعدة عرض (حجم/لون/تخطيط) باقية للزرّ المحذوف — الحارس الوحيد المسموح هو قاعدة الإخفاء أعلاه
  const guard = '#ck-stage #ck-go, #ck-stage .ck-go:not(#adv-open) { display: none !important; }';
  for (const [name, sheet] of [['clicker.css', clickerCss], ['mine-expedition.css', expeditionCss], ['ui-redesign.css', uiCss], ['mining-layout.css', layoutCss]]) {
    assert.equal(/\.ck-go(?![\w-])/.test(sheet.split(guard).join('')), false, `${name} keeps no dead .ck-go rule`);
  }
  assert.match(expeditionCss, /body\.ck-cave \.ck-boost \{ flex: 1 1 auto;/,
    'inside the cave the boost button stretches instead of staying a small capsule');
  assert.doesNotMatch(expeditionCss, /body\.ck-cave #ck-stage #ck-go \{ flex:/, 'no dead flex layout for the removed button');
  assert.equal(/els\.go\b/.test(fx), false, 'clicker-fx no longer tracks a #ck-go node');
});

test('«عالم المنجم» is the primary button: bright, safe-sized and above the medal row', () => {
  assert.match(fx, /boost: \$\('boost-btn'\), advOpen: \$\('adv-open'\), nodes: \$\('ck-nodes'\)/,
    'the entry is collected by the clicker module');
  const advBinding = fx.slice(fx.indexOf('if (els.advOpen) els.advOpen.addEventListener'));
  assert.ok(advBinding.length > 0, 'the module decorates the entry with sound/haptics');
  assert.equal(advBinding.slice(0, 320).includes('opts.mine();'), false,
    'but never hijacks it into the play tab: the page owns the navigation (openMine)');
  // القياسات من mine-expedition.css: 44px ولون أساسي
  assert.match(expeditionCss, /\.ck-adventure-open \{[^}]*width: 158px;[^}]*height: 44px;/s);
  // وtabs-redesign.css يمنحه اللون الأساسي لا الثانوي الباهت
  const advRule = tabsCss.slice(tabsCss.indexOf('#tab-mining #adv-open {'));
  assert.match(advRule.slice(0, 400), /background: linear-gradient\(180deg, #ffd977, #b56d18\) !important;/, 'gold primary fill');
  assert.match(advRule.slice(0, 400), /color: #251306 !important;/, 'dark readable label on gold');
  assert.doesNotMatch(advRule.slice(0, 400), /rgba\(255, 255, 255, 0\.06\)/, 'not the old muted secondary chip');
});

test('no mini mountain route, map, goals or caches are built inside the clicker stage', () => {
  for (const banned of ['ck-expedition-route', 'ck-overland-world', 'ck-overland-road', 'ck-route-traveler', 'ck-outdoor-distance']) {
    assert.equal(dig.includes(banned), false, `dig-site.js must not build .${banned}`);
  }
  assert.equal(/ck-expedition-rail|ck-map-panel|ck-goals-panel|ck-cache\b/.test(expedition), false,
    'mine-expedition.js must not inject the side rail, map/goals sheets or caches');
  assert.equal(/ck-route-node|ck-map-node|ck-goals-list/.test(expedition), false, 'nor their list markup');
  // ما بقي هو أدوات لا تزاحم المشهد
  assert.match(expedition, /id="ck-fullscreen"/, 'the fullscreen toggle stays');
  assert.match(expedition, /id="ck-world-toast"/, 'the transient toast stays');
});

test('the expedition module still owns the tab-scoped loop and the fullscreen toggle', () => {
  assert.match(expedition, /api\.onTab = \(tabId\)/, 'onTab is still exported');
  assert.match(expedition, /root\.clearInterval\(loopTimer\)/, 'the loop can still be stopped');
  assert.match(expedition, /if \(!miningTabActive\(\)\) stopLoop\(\);/, 'and stays paused while the tab is away');
  assert.match(expedition, /function toggleFullscreen\(\)/, 'fullscreen still works');
  assert.doesNotMatch(expedition, /\/api\//, 'the display layer never talks to the server');
});

test('the echo station no longer floats an entry over the mining screen', () => {
  assert.doesNotMatch(station, /entryHost/, 'nothing is appended to #ck-stage any more');
  assert.match(station, /entry\.hidden=true;entry\.tabIndex=-1;entry\.setAttribute\('aria-hidden','true'\);/,
    'the legacy entry is hidden and unreachable');
  assert.match(station, /window\.StationUI=Object\.freeze\(\{inspect/, 'the module still exposes its API');
  assert.match(station, /start,close\}\)/, 'and can be started programmatically (tests / later phases)');
  assert.equal(/ck-go|إلى المنجم/.test(station), false, 'it never re-adds a "to the mine" shortcut either');
});

test('the cave exit keeps the miner in his cave: the overland rules stay pure and unused by the screen', () => {
  // النموذج الصافي يبقى كاملاً ليخدم «عالم المنجم» وtest/mine-world.test.js
  const world = read('public', 'mine-world.js');
  assert.match(world, /function moveOverland\(/, 'the connected-route rules still exist');
  // لكن الشاشة تلغي وضع overland فوراً وتعيد المعدّن إلى الطابق العلوي من الكهف نفسه
  assert.match(dig, /function stepCave\(steer, dt\)/);
  assert.match(dig, /mineWorld\.mode = 'mine';[\s\S]{0,400}?mineWorld\.floor = 'upper';/);
  assert.match(dig, /worldState\.mode = 'mine';/, 'a saved session never restores an overland mode');
  assert.equal(/routeObstacles|routeSegment/.test(dig), false, 'the screen no longer draws obstacles or segments');
});

test('the removed route, map, goals and caches left no orphan CSS behind', () => {
  // عناصر أُزيلت من DOM: لا يجوز أن تبقى قواعدها في ملفات الأنماط (تضخّم بلا فائدة وتُلبس عند أول عودة)
  const deadTokens = ['ck-expedition-route', 'ck-route-node', 'ck-route-traveler', 'ck-route-hazard', 'ck-overland-world', 'ck-road-obstacle', 'ck-expedition-rail', 'ck-map-node', 'ck-goals-list', 'ck-cache'];
  for (const token of deadTokens) {
    for (const [name, sheet] of [['clicker.css', clickerCss], ['mine-expedition.css', expeditionCss]]) {
      assert.equal(sheet.includes(token), false, `${name} keeps no orphan .${token} rules`);
    }
  }
  // أما الحواجز والصناديق الباقية فعلاً فتبقى منسّقة
  assert.match(expeditionCss, /\.ck-world-toast\b/, 'the toast keeps its styling');
  assert.match(clickerCss, /\.ck-rockslide\{/, 'the rockfall gate keeps its styling');
});
