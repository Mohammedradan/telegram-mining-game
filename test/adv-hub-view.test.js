// تكامل المقطع الحي داخل المشهد المتقدم: طبقة عرض فوق #adv-canvas تقودها
// MineHubScene من خطة MineHubWorld.deriveWorldState — نفس مغذّي DigSite.setHubCrew.
// فحوص على مستوى المصدر بنفس نمط test/mine-hub-integration.test.js: لا منطق موازٍ،
// لاfetch ولا حساب إنتاج في طبقة العرض، ودورة حياة العرض (إيقاف/استئناف) محكمة.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const html = read('public', 'index.html');
const css = read('public', 'adventure', 'adventure.css');

// مقطع الكود الخاص بالمقطع الحي داخل mountAdventureMine — حدود ثابتة للتأكيدات
const hubStart = html.indexOf('// ===== المقطع الحي:');
const hubEnd = html.indexOf('const post = async (world, route, body) => {', hubStart);
assert.ok(hubStart > 0 && hubEnd > hubStart, 'the hub block exists inside mountAdventureMine');
const hub = html.slice(hubStart, hubEnd);

test('markup: the hub layer sits inside #adv-scene above the canvas and below the HUD', () => {
  const sceneIdx = html.indexOf('id="adv-scene"');
  const canvasIdx = html.indexOf('id="adv-canvas"');
  const hubIdx = html.indexOf('id="adv-hub"');
  const hudIdx = html.indexOf('class="adv-hud adv-hud--top');
  assert.ok(sceneIdx > 0 && canvasIdx > sceneIdx && hubIdx > canvasIdx && hudIdx > hubIdx,
    'the hub layer mounts after the canvas and before the HUD inside the advanced scene');
  assert.match(html, /<div id="adv-hub" class="adv-hub-view" hidden>/, 'the layer ships hidden until toggled');
  assert.match(html, /<div id="adv-hub-host" class="adv-hub-host"><\/div>/, 'the scene mounts into a dedicated host');
  assert.match(html, /id="adv-hub-close"[^>]*aria-label="العودة إلى اللعب"/, 'a close button returns to play');
  assert.match(html, /<button id="adv-btn-hub"[^>]*aria-pressed="false"[^>]*aria-label="المقطع الحي/, 'the toolbar toggle ships with an accessible label and pressed state');
  assert.match(html, /<use href="#i-conveyor"\/>/, 'the toggle reuses an existing sprite icon');
});

test('wiring: the scene is created once, mounted into the host, and fed by the shared deriveWorldState', () => {
  assert.match(hub, /window\.MineHubScene && hubHost && typeof window\.MineHubScene\.create === 'function'/, 'creation is guarded on the module and host');
  assert.match(hub, /hubScene = window\.MineHubScene\.create\(\{\}\);\s*hubScene\.mount\(hubHost\);/, 'the renderer mounts into #adv-hub-host');
  assert.match(hub, /window\.MineHubWorld\.deriveWorldState\(\{[\s\S]*?mineIndex: mineIndexOf\(activeMine\)/, 'the plan targets the active mine');
  assert.match(hub, /crew: hubCrewFeed \|\| \{\}/, 'the crew feed is the shared one, never fabricated');
  assert.match(hub, /machinery: \{\}/, 'no shift-machinery state is invented for the advanced scene');
  assert.match(hub, /mines: window\.MineWorld && window\.MineWorld\.MINES/, 'mine metadata comes from the shared MineWorld source');
  assert.match(hub, /sceneEl\.dataset\.quality === 'low' \? 'low' : 'high'/, 'quality follows the canvas renderer setting');
  assert.match(hub, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/, 'reduced motion is honored');
});

test('single source of truth: the same hubCrewFeed object feeds classic and advanced scenes', () => {
  assert.match(html, /const hubCrewFeed = \{ bot: state\.owned && state\.owned\.bot[\s\S]*?chain: hubChain \};/);
  assert.match(html, /window\.DigSite\?\.setHubCrew\?\.\(hubCrewFeed\);\s*window\.AdvMineHub\?\.setCrew\?\.\(hubCrewFeed\);/,
    'one feed object drives both hub views — no duplicated production or worker logic');
  // طبقة العرض لا تملك منطقاً economy/خادم: لا fetch ولا api داخل مقطع hub
  const code = hub.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  for (const banned of [/\bfetch\b/, /XMLHttpRequest/, /\bWebSocket\b/, /localStorage/, /\/api\//, /handleMine/, /state\.sync/, /MineMachines\./]) {
    assert.doesNotMatch(code, banned, `the hub view block must not reference ${banned}`);
  }
});

test('view lifecycle: opening pauses the canvas scene, closing resumes it only when visible', () => {
  assert.match(hub, /hubLayer\.hidden = !hubViewOpen;/, 'the layer toggles with the view state');
  assert.match(hub, /sceneEl\.dataset\.view = hubViewOpen \? 'hub' : '';/, 'the scene root carries the view marker for CSS');
  assert.match(hub, /currentWorld\(\)\.scene\?\.pause\(\);[\s\S]*?pushHub\(\);[\s\S]*?hubLive\(true\);/, 'opening pauses gameplay and pushes a fresh plan');
  assert.match(hub, /hubLive\(false\);[\s\S]*?!sceneEl\.hidden[\s\S]*?scene\?\.show\(\)/, 'closing resumes only when the advanced scene is the visible view');
  assert.match(hub, /btn\.setAttribute\('aria-pressed', hubViewOpen \? 'true' : 'false'\)/, 'the toggle reflects the open state');
  // زر التبديل وزر الإغلاق وربطة Escape
  assert.match(hub, /getElementById\('adv-btn-hub'\)\?\.addEventListener\('click', \(\) => setHubView\(!hubViewOpen\)\)/);
  assert.match(hub, /getElementById\('adv-hub-close'\)\?\.addEventListener\('click', \(\) => setHubView\(false\)\)/);
  assert.match(hub, /e\.key !== 'Escape' \|\| !hubViewOpen/, 'Escape closes the hub view');
  assert.match(hub, /\.adv-sheet:not\(\[hidden\]\)[\s\S]*?\.adv-world-sheet:not\(\[hidden\]\)/, 'an open sheet keeps priority over the hub Escape');
});

test('mode and mine switching keep the hub view consistent', () => {
  // التبديل إلى الكلاسيكي يغلق المقطع بدل أن يبقى يعمل تحت شاشة مخفية
  const toggleIdx = html.indexOf('function toggleMode()');
  const classicIdx = html.indexOf("document.body.classList.remove('ck-adv-mode');", toggleIdx);
  assert.match(html.slice(classicIdx, classicIdx + 400), /if \(hubViewOpen\) setHubView\(false\);/, 'switching to classic closes the hub view');
  // تبديل المنجم يزامن العنوان والعمق ويعيد دفع الخطة، ويبقي المشهد متوقفاً تحت العرض
  assert.match(html, /syncHubChrome\(\);\s*pushHub\(\);\s*if \(hubViewOpen\) target\.scene\?\.pause\(\);/, 'switchMine re-syncs the hub and keeps the scene paused');
  assert.match(html, /updateWorldChrome\(target\);[\s\S]*?target\.scene\?\.show\(\);[\s\S]*?if \(hubViewOpen\) \{[\s\S]*?target\.scene\?\.pause\(\);[\s\S]*?pushHub\(\);/, 'openMine applies the same guard');
  // تبديل التبويب/إخفاء الصفحة لا يستأنف الكانفاس تحت المقطع
  assert.match(html, /window\.AdvMineHub\?\.isOpen[\s\S]*?window\.AdvMineHub\.syncLive\?\.\(\)[\s\S]*?else window\.AdvMine\?\.scene\?\.show\?\.\(\)/, 'switchTab respects the hub view');
  assert.match(html, /visibilitychange[\s\S]*?AdvMineHub\?\.syncLive[\s\S]*?hubViewOpen\) hubLive\(true\)/, 'page visibility syncs hub liveness instead of resuming the scene');
});

test('public API: AdvMineHub exposes setCrew/open/close/isOpen/syncLive for page wiring', () => {
  assert.match(hub, /window\.AdvMineHub = \{[\s\S]*?setCrew\(feed\)[\s\S]*?open: \(\) => setHubView\(true\)[\s\S]*?close: \(\) => setHubView\(false\)[\s\S]*?syncLive:[\s\S]*?get isOpen\(\)/);
  assert.match(hub, /hubCrewFeed = feed;[\s\S]*?if \(hubViewOpen\) pushHub\(\);/, 'new crew data repaints an open hub view');
});

test('CSS: the hub layer stacks above the canvas and below the HUD, hides scene controls while open', () => {
  assert.match(css, /\.adv-hub-view \{[\s\S]*?position: absolute;[\s\S]*?inset: 0;[\s\S]*?z-index: 2;/, 'the layer covers the canvas under the HUD (z-index 3+)');
  assert.match(css, /\.adv-hub-view\[hidden\] \{ display: none; \}/, 'the hidden attribute wins over display:flex');
  assert.match(css, /\.adv-hub-host \{[\s\S]*?container-type: size;/, 'the host is a query container for the scene degradations');
  assert.match(css, /\.adv-scene\[data-view="hub"\] \.adv-hud--right,\s*\.adv-scene\[data-view="hub"\] \.adv-hud--bottom,\s*\.adv-scene\[data-view="hub"\] \.adv-minebar \{ display: none; \}/,
    'scene-command surfaces hide while the hub view is open so no invisible commands fire');
  assert.match(css, /\.adv-round--hub\[aria-pressed="true"\]/, 'the toggle shows its active state');
  // طبقة العرض لا تلتهم اللمس إلا في شريط الترويسة
  assert.match(css, /\.adv-hub-view \{[\s\S]*?pointer-events: none;/);
  assert.match(css, /\.adv-hub-head \{[\s\S]*?pointer-events: auto;/);
});

test('scripts: the hub modules load before the page script that mounts them', () => {
  const worldIdx = html.indexOf('<script src="/mine-hub-world.js');
  const sceneIdx = html.indexOf('<script src="/mine-hub-scene.js');
  const hubUseIdx = html.indexOf('MineHubScene.create');
  assert.ok(worldIdx > 0 && sceneIdx > worldIdx, 'model before renderer');
  assert.ok(hubUseIdx > sceneIdx, 'the page script uses the modules after they load');
});
