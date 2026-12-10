// تكامل عالم المنجم الحي (المرحلة 1): فحوص توصيل على مستوى المصدر بنفس نمط
// test/mine-adventure-route.test.js وtest/mine-expedition.test.js — الترتيب في الصفحة،
// الخطافات في dig-site.js، وحماقات الأداء/الحركة في CSS. لا اقتصاد في أي نقطة.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const html = read('public', 'index.html');
const dig = read('public', 'dig-site.js');
const css = read('public', 'mine-hub-scene.css');

test('page wiring: the world modules load before the dig site and the stylesheet ships with them', () => {
  assert.match(html, /<script src="\/mine-hub-world\.js\?v=\d+"><\/script>/, 'the world model script is referenced with a cache bump');
  assert.match(html, /<script src="\/mine-hub-scene\.js\?v=\d+"><\/script>/, 'the scene renderer script is referenced with a cache bump');
  assert.match(html, /<link rel="stylesheet" href="\/mine-hub-scene\.css\?v=\d+">/, 'the scene stylesheet is referenced with a cache bump');
  assert.ok(html.indexOf('<script src="/mine-hub-world.js') < html.indexOf('<script src="/dig-site.js'), 'the model loads before the dig site can use it');
  assert.ok(html.indexOf('<script src="/mine-hub-scene.js') < html.indexOf('<script src="/dig-site.js'), 'the renderer loads before the dig site can use it');
  assert.ok(html.indexOf('/clicker.css') < html.indexOf('/mine-hub-scene.css') && html.indexOf('/mine-hub-scene.css') < html.indexOf('/adventure/adventure.css'), 'the scene stylesheet ships with the other mining styles');
});

test('page wiring: the crew badge feeds the living scene from the real owned state (display only)', () => {
  // بيانات الطاقم تُبنى مرة واحدة (hubCrewFeed) وتغذّي المشهد الكلاسيكي ومقطع adv-scene الحي معاً
  assert.match(html, /const hubCrewFeed = \{ bot: state\.owned && state\.owned\.bot, rig: state\.owned && state\.owned\.rig, robot: state\.equipment && state\.equipment\.robot, workers: crewWorkers, machines: yardMachines, roster: hubRoster, fleetDetail: hubFleetDetail, chain: hubChain \};/);
  assert.match(html, /window\.DigSite\?\.setHubCrew\?\.\(hubCrewFeed\);/);
  assert.match(html, /window\.AdvMineHub\?\.setCrew\?\.\(hubCrewFeed\);/, 'the same feed drives the advanced-scene hub view');
  const syncIdx = html.indexOf('window.ClickerFX?.sync({');
  const crewIdx = html.indexOf('setHubCrew');
  assert.ok(syncIdx > 0 && crewIdx > syncIdx, 'the crew feeds arrive with the regular UI refresh');
});

test('dig-site hooks: the scene is built once inside the play field and refreshed from real state only', () => {
  assert.match(dig, /hubScene = buildHubScene\(\);/, 'init builds the hub scene');
  assert.match(dig, /scene\.mount\(els\.world\)/, 'the layer mounts inside #ck-world, behind the machinery set');
  assert.match(dig, /function buildHubScene\(\) \{[\s\S]*?MineHubScene\.create/, 'the renderer comes from the shared module with a guard');
  assert.match(dig, /root\.MineHubWorld\.deriveWorldState\(/, 'the plan is derived through the pure model');
  // كل مصدر تغيّر حقيقي يدفع الخطة: المنجم/الطابق، الآلات، والطاقم
  assert.match(dig, /function updateMineScene\(\)[\s\S]*?pushHub\(\);\s*\}/, 'mine/floor/break changes push the plan');
  assert.match(dig, /function renderMachineryControls\([\s\S]*?pushHub\(\);\s*\}/, 'machine switches push the plan');
  assert.match(dig, /function setHubCrew\(crew\)[\s\S]*?pushHub\(\);/, 'crew changes push the plan');
  // الأحداث البصرية: تحطّم الصخرة ونبضة الوصول
  assert.match(dig, /function breakRock\(\) \{[\s\S]*?hubPulse\('break'\);/, 'a broken rock flashes the extraction face');
  assert.match(dig, /hubPulse\('arrival'\)/, 'arriving at a new cave flashes the entrance lamp');
  // دورة الحياة: الإخفاء/التبويب يوقفان الحركة، والعودة تشغّلها
  assert.match(dig, /function halt\(\) \{[\s\S]*?hubLive\(false\);/, 'halt pauses the scene');
  assert.match(dig, /if \(tabId === 'mining'\) \{ measure\(\); render\('idle'\); hubLive\(/, 're-entering the mining tab resumes the scene');
  assert.match(dig, /visibilitychange[\s\S]*?hubLive\(false\)[\s\S]*?hubLive\(true\)/, 'hiding the document pauses and showing it resumes');
  // التشخيص للاختبارات الخادمية: الحالة ظاهرة في inspect
  assert.match(dig, /hub: hubScene && typeof hubScene\.snapshot === 'function' \? hubScene\.snapshot\(\) : null/, 'inspect exposes the scene snapshot');
  assert.match(dig, /setHubCrew: safe\(setHubCrew\)/, 'setHubCrew is a safe public API');
});

test('dig-site economy isolation survives the hub integration', () => {
  // نفس حماية test/dig-site.test.js: لا منفذ إلى الشبكة أو التخزين أو حالة الصفحة عبر طبقة العالم
  const code = dig.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  for (const banned of [/\bfetch\b/, /XMLHttpRequest/, /\bWebSocket\b/, /localStorage/, /\/api\//, /handleMine/, /\bwindow\./]) {
    assert.doesNotMatch(code, banned, `dig-site.js must not reference ${banned}`);
  }
  // الطبقة الجديدة نفسها لا تلمس الاقتصاد: الخطة تُقرأ فقط
  const hubCode = read('public', 'mine-hub-scene.js');
  assert.doesNotMatch(hubCode, /\bgold\b\s*[+-]=/, 'the scene never mutates a gold-like counter');
  assert.doesNotMatch(hubCode, /\benergy\b/i, 'the scene never touches energy');
});

test('scene CSS: pointer-proof, pausable, reduced-motion safe and themed for all six mines', () => {
  assert.match(css, /\.mhw-scene \{[\s\S]*?pointer-events: none;/, 'the layer never eats taps');
  assert.match(css, /\.mhw-scene\[data-live="0"\] \*, \.mhw-scene\[data-motion="off"\] \* \{ animation: none !important; transition: none !important; \}/, 'a hidden or paused scene stops every animation and transition');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'the system reduced-motion preference disables the scene animations');
  assert.match(css, /\.mhw-scene\[data-quality="low"\]/, 'low quality drops the heavy effects');
  for (const mine of ['stone', 'iron', 'gold', 'crystal', 'lava', 'legendary']) {
    assert.match(css, new RegExp(`\\.mhw-scene\\[data-mine="${mine}"\\]`), `theme for the ${mine} mine`);
  }
  // القفص (المرحلة 2): يتبع الطابق الفعلي بانتقال transform — بلا حلقة خمول وبلا تحريك خصائص التخطيط
  assert.match(css, /\.mhw-cage \{[\s\S]*?transform: translateY\(var\(--mhw-cage-y, 0\)\);[\s\S]*?transition: transform \.55s ease-in-out; \}/, 'the cage rides on a transform transition');
  assert.doesNotMatch(css, /@keyframes mhw-cage/, 'the cage has no idle loop — it waits at the real floor');
  assert.match(css, /\.mhw-scene\[data-cage="lower"\] \.mhw-cage \{ --mhw-cage-y: calc\(70cqh - 20px\); \}/, 'the lower stop is computed from the field height');
  assert.match(css, /@supports not \(height: 1cqh\)[\s\S]*?--mhw-cage-y: 42vh/, 'browsers without container units get a viewport-based stop');
  // العربة والسير كذلك: حركة transform فقط
  assert.match(css, /@keyframes mhw-cart-run \{[\s\S]*?translateX\(var\(--mhw-cart-travel\)\)/);
  assert.match(css, /@keyframes mhw-belt \{[^}]*translateX/);
});

test('scene CSS: small phones and short fields degrade instead of clipping the play field', () => {
  assert.match(css, /@container \(max-height: 300px\)/, 'short fields hide the deep shaft and dust');
  assert.match(css, /@supports not \(container-type: size\)/, 'an explicit fallback for browsers without container queries');
  assert.match(css, /@media \(max-width: 340px\)/, 'the narrowest phones drop the least important props');
  // لا صور خارجية في ملف المشهد: كل الرسم تدرّجات (أداء أفضل على الهواتف وتحميلات أصغر)
  assert.doesNotMatch(css, /url\(/, 'the scene paints with gradients only — no image downloads');
});

test('phase 2 floor navigation: the climb button, the shaft highlight and the cage-stop wiring all exist', () => {
  // الزر في الصفحة مع بقية أدوات اللمس، مخفياً حتى يلزم تغيير طابق
  assert.match(html, /<button id="ck-climb" class="ck-climb" type="button" hidden/, 'the climb button ships hidden until a floor change is needed');
  const digIdx = html.indexOf('id="ck-dig"'), climbIdx = html.indexOf('id="ck-climb"');
  assert.ok(digIdx > 0 && climbIdx > digIdx, 'the climb button sits with the other touch controls');
  // dig-site: الجمع والخطافات — والضغط المطوّل يغذّي مسار الاقتراب القائم لا فيزياء جديدة
  assert.match(dig, /climb: \$\('ck-climb'\)/, 'init collects the climb button when present');
  assert.match(dig, /let climbHold = false;/, 'the hold state is explicit');
  assert.match(dig, /dig \|\| climbHold \|\| clock < approachUntil/, 'holding the button feeds the existing approach steering');
  assert.match(dig, /traversal\.climbing \? \(traversal\.ladder \? 'ladder' : 'lift'\) : ''/, 'the shaft in use comes from the traversal result');
  assert.match(dig, /function hubClimb\(kind\) \{[\s\S]*?hubScene\.setClimb\(kind\);/, 'climb changes push to the scene');
  assert.match(dig, /climbHold, stick:/, 'inspect exposes the hold for the browser tests');
  assert.match(dig, /climbHold = false;\r?\n {4}pendingShow = 0;/, 'a halt releases the climb hold with every other input');
  // المشهد: setClimb يوسم البئر المشغول
  const scene = read('public', 'mine-hub-scene.js');
  assert.match(scene, /function setClimb\(kind\) \{[\s\S]*?ds\.climbing = k \? '1' : '0';[\s\S]*?ds\.shaft = k;/, 'setClimb marks the shaft in use');
  assert.match(scene, /setClimb: setClimb,/, 'setClimb is part of the public API');
  assert.match(css, /\.mhw-scene\[data-climbing="1"\]\[data-shaft="lift"\] \.mhw-cage/, 'the lift cage lights up while climbing');
  assert.match(css, /\.mhw-scene\[data-climbing="1"\]\[data-shaft="ladder"\] \.mhw-ladder/, 'the ladder rungs light up while climbing');
  assert.match(css, /\.mhw-scene\[data-pulse="climb"\] \.mhw-shaft-cable/, 'a floor change flashes the shaft cable');
  // أنماط الزر: لمس آمن ويظهر داخل وضع الحفر فقط وحين لا يكون مخفياً
  const clickerCss = read('public', 'clicker.css');
  assert.match(clickerCss, /\.ck-climb \{[\s\S]*?touch-action: none;/, 'the climb button is touch-proof');
  assert.match(clickerCss, /\.ck-stage\[data-dig="1"\] \.ck-climb:not\(\[hidden\]\) \{ display: grid; \}/, 'it only shows inside the digging stage and only when needed');
});

test('phase 4 machine yard: the button, the layer and the panel script ship in page order, and the fleet feeds the scene', () => {
  // الزر في شريط الأدوات السياقية بعد زر الطاقم مباشرة
  const crewIdx = html.indexOf('id="adv-btn-crew"');
  const yardIdx = html.indexOf('id="adv-btn-yard"');
  assert.ok(crewIdx > 0 && yardIdx > crewIdx, 'the yard button sits with the contextual toolbar, after the crew button');
  assert.match(html, /<button id="adv-btn-yard"[^>]*aria-label="ساحة الآلات[^>]*><svg class="adv-icon"[^>]*><use href="#i-rig"\/>/, 'the yard button carries the rig icon and an Arabic label');
  assert.match(html, /<span class="adv-badge" id="yard-badge" hidden><\/span>/, 'the yard badge ships hidden');
  // الرموز الثمانية معرَّفة، وكل أيقونة إما مستخدمة ساكناً في الصفحة أو حقلاً في نموذج الآلات
  // (اللوحة ترسم الأيقونات ديناميكياً من icon: في النموذج — فلا href ساكناً لها)
  const model = read('public', 'mine-machines.js');
  for (const icon of ['i-drill', 'i-excavator', 'i-rig', 'i-crusher', 'i-conveyor', 'i-cart', 'i-elevator', 'i-flame']) {
    const sym = html.indexOf(`<symbol id="${icon}"`);
    assert.ok(sym > 0, `the ${icon} sprite symbol exists`);
    const staticUse = html.indexOf(`href="#${icon}"`);
    const modelUse = model.indexOf(`icon: '${icon}'`);
    assert.ok((staticUse > 0 && staticUse > sym) || modelUse > 0, `${icon} is used statically or through the model's icon fields`);
  }
  // النموذج قبل اللوحة، واللوحة بعد طبقتها (نفس درس ترتيب المرحلة 3)
  const modelIdx = html.indexOf('<script src="/mine-machines.js');
  const layerIdx = html.indexOf('id="yard-overlay"');
  const panelIdx = html.indexOf('<script src="/mine-machine-yard.js');
  assert.ok(modelIdx > 0 && layerIdx > modelIdx && panelIdx > layerIdx, 'the model loads, then the layer markup, then the panel script');
  assert.match(html, /<div id="yard-overlay" class="ws-overlay yard-overlay" hidden role="dialog" aria-modal="true"/, 'the yard layer is a hidden modal dialog');
  // حالات التفاؤل الثلاث في applyOpLocally + الخطاف في flushOps (مُحصَّن لبيئات VM)
  assert.match(html, /op\.type === 'buy_machine' \|\| op\.type === 'upgrade_machine' \|\| op\.type === 'service_machine'/);
  assert.match(html, /window\.MineMachineYard\) window\.MineMachineYard\.noteMachineResults/);
  const hookIdx = html.indexOf('noteMachineResults');
  const guardIdx = html.lastIndexOf("typeof window !== 'undefined' && window.MineMachineYard", hookIdx);
  assert.ok(guardIdx > 0, 'the flushOps hook is window-guarded for the VM harnesses');
  // الساحة في السكربت الرئيسي: عدّ الآلات العاملة مع حارس حد العطل من النموذج نفسه
  assert.match(html, /window\.MineMachines && window\.MineMachines\.WEAR_BREAK/, 'the wear threshold comes from the shared model');
  assert.match(html, /state\.sync\.machines\.filter\(\(m\) => m && Number\(m\.condition\) > wearBreak\)\.length/, 'only working machines count for the scene');
  assert.match(html, /runningMachines > 0 \? Math\.min\(3, runningMachines\) : null/, 'null when there is no yard, clamped 0..3 otherwise');
  // dig-site: الحقل الجديد وحارسه
  assert.match(dig, /const hubCrew = \{ bot: 0, rig: 0, robot: 0, workers: null, machines: null, roster: null, fleetDetail: null, chain: null \};/);
  assert.match(dig, /machines === hubCrew\.machines && rosterKey === prevKey/, 'a fleet change is detected like any other crew change');
  assert.match(dig, /hubCrew\.machines = machines;/);
  // نموذج العالم: fleet يُشتق بحارس null ويُصدَّر السقف
  const world = read('public', 'mine-hub-world.js');
  assert.match(world, /const FLEET_MAX = 3;/);
  assert.match(world, /const fleetRaw = src\.crew \? src\.crew\.machines : undefined;/);
  assert.match(world, /fleetRaw !== null && fleetRaw !== undefined && Number\.isFinite\(Number\(fleetRaw\)\)/, 'no Number(null)===0 trap for the fleet');
  assert.match(world, /CREW_MAX, FLEET_MAX, FIGURE_MAX, FIGURE_ROLES, STATIONS, workerRoute, LEVELS/);
  // المشهد: ds.fleet من الخطة
  const scene = read('public', 'mine-hub-scene.js');
  assert.match(scene, /ds\.fleet = String\(Math\.max\(0, Math\.min\(3, num\(plan\.fleet, 0\)\)\)\);/);
  // CSS المشهد: العتاد القائم فقط — بلا عناصر جديدة، والتعطيل الشامل يغلّف الحركات
  assert.match(css, /\.mhw-scene\[data-fleet="1"\] \.mhw-drill-rig b,[\s\S]*?animation: mhw-drill-shake/);
  assert.match(css, /\.mhw-scene\[data-fleet="2"\] \.mhw-conveyor span,[\s\S]*?animation: mhw-belt/);
  assert.match(css, /\.mhw-scene\[data-fleet="3"\] \.mhw-storage b \{ box-shadow/);
  // أنماط اللوحة في clicker.css: شريط الحالة وأزرار الإجراء وشارة التحذير
  const clickerCss = read('public', 'clicker.css');
  assert.match(clickerCss, /\.yard-condition>i\{display:block;height:100%;/, 'the condition bar renders its fill');
  assert.match(clickerCss, /\.crew-row-status--broken\{background:#3a1f1f;color:#e08f8f\}/);
  assert.match(clickerCss, /\.adv-round \.adv-badge--warn\{background:#f59e0b/, 'the warn badge outranks the base dot regardless of stylesheet order');
  assert.match(clickerCss, /\.yard-act-btn:disabled\{opacity:\.45;cursor:default\}/);
});
