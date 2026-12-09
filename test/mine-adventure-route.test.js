'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const digSite = fs.readFileSync(path.join(root, 'public/dig-site.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'public/clicker.css'), 'utf8');
const expeditionStyles = fs.readFileSync(path.join(root, 'public/mine-expedition.css'), 'utf8');
const page = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');

test('the advanced mine is the default and the classic clicker stays available as a hidden fallback', () => {
  assert.match(page, /<div id="adv-scene"[^>]*data-quality="high">/);
  assert.doesNotMatch(page.match(/<div id="adv-scene"[^>]*>/)?.[0] || '', /\shidden(?:\s|>)/);
  assert.match(page, /<div id="ck-stage"[^>]*\shidden>/);
  assert.match(page, /sceneEl\.hidden = false;\s*classicEl\.hidden = true;/);
  assert.match(expeditionStyles, /#tab-mining > #ck-stage\[hidden\][\s\S]*display: none !important;/,
    'the classic stage remains truly hidden despite its own display rules');
  assert.match(page, /sceneEl\.hidden = true;\s*classicEl\.hidden = false;/);
  const adventureEntry = page.match(/<button id="adv-open"[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(adventureEntry, 'the adventure entry is a real button');
  assert.match(adventureEntry[1], /<span>عالم المنجم<\/span>/, 'the button keeps its visible Arabic label inside the icon/text wrapper');
  assert.match(page, /<button id="adv-btn-collect"[^>]*>/, 'the silo collect button is wired in the adventure HUD');
  assert.match(page, /headers:\s*authHeaders\(\)/, 'adventure mine requests carry authenticated headers');
  assert.match(page, /classicEl\.hidden = true;\s*sceneEl\.hidden = false;/);
  assert.match(page, /sceneEl\.hidden = true;\s*classicEl\.hidden = false;/);
});

test('the simplified screen ships no mini overland landscape and no route rail inside #ck-stage', () => {
  // النسخة المبسّطة: «درب الجبال» المصغّر أُزيل من شاشة النقر. المشي بين المناجم الحقيقي
  // يعيش في «عالم المنجم» (#adv-scene) عبر زرّ #adv-open وحده.
  assert.doesNotMatch(digSite, /class="ck-overland-world"/, 'no overland world layer is built inside the clicker stage');
  assert.doesNotMatch(digSite, /class="ck-expedition-route"/, 'no mini mine-to-mine rail is built');
  assert.doesNotMatch(digSite, /class="ck-route-node" data-route-index=/, 'no six-node mountain route ornament');
  assert.doesNotMatch(digSite, /data-obstacle="boulder"|data-obstacle="steam"/, 'no outdoor obstacles in the clicker stage');
  assert.doesNotMatch(digSite, /ck-route-traveler|ck-route-hazard|ck-outdoor-distance/, 'no route traveller, hazard or distance labels');
  // لكن التوجيه داخل الكهف (الطوابق والانهيار) باقٍ كما هو
  assert.match(digSite, /انهيار صخري · اكسر /);
  assert.match(digSite, /اصعد إلى الممر العلوي/);
  assert.match(digSite, /class="ck-rockslide"/);
});

test('mine exits never start an overland walk in the simplified screen', () => {
  const world = fs.readFileSync(path.join(root, 'public/mine-world.js'), 'utf8');
  // النموذج الصافي يبقى كاملاً (يخدم «عالم المنجم») …
  assert.match(world, /state\.mode='overland'/);
  assert.match(world, /state\.travelDirection=-1/);
  assert.match(world, /state\.index=Math\.min\(MINES\.length-1,state\.index\+1\)/);
  assert.match(world, /state\.lastExit='arrive-forward'; miner\.x=band\.x0/);
  // … ودج-سايت يلغي أي وضع overland فوراً ويعيد المعدّن إلى كهفه بالطابق العلوي
  assert.match(digSite, /function stepCave\(steer, dt\) \{/);
  assert.match(digSite, /mineWorld\.mode = 'mine';[\s\S]{0,400}?mineWorld\.floor = 'upper';/);
  assert.match(digSite, /worldState\.mode = 'mine';/);
  assert.match(digSite, /worldState\.routeProgress = 0;/);
  assert.match(digSite, /if \(traversal\.transition === 'arrive'\)/);
});

test('mobile drill and assigned hauler are positioned around the mine deposit', () => {
  assert.match(digSite, /class="ck-mobile-rig"/);
  assert.match(digSite, /class="ck-mobile-hauler"/);
  const targets = digSite.slice(digSite.indexOf('function fieldTargets'), digSite.indexOf('function positionFieldUnits'));
  assert.match(targets, /rig: drilling[\s\S]*rock\.x/);
  assert.match(targets, /worker: assigned[\s\S]*rock\.x - 0\.16/);
  assert.match(digSite, /fieldUnitsNeedFrame/);
  assert.match(styles, /\.ck-mobile-rig\{/);
  assert.match(styles, /\.ck-mobile-hauler\{/);
  assert.match(styles, /assets\/cave\/crew\/rig\.webp/);
});

test('the mountain obstacle unlocks only through mining progress, with responsive and reduced-motion styling', () => {
  assert.match(digSite, /انهيار صخري · 3 صخور متبقية/);
  assert.match(digSite, /class="ck-rockslide"/);
  assert.match(digSite, /rockslide\.dataset\.cleared = MineWorld\.canAdvance\(mineWorld\)/);
  assert.match(styles, /\.ck-rockslide\{/);
  assert.match(styles, /@media\(prefers-reduced-motion:reduce\).*ck-mobile-rig-bit/);
  // لا نُثبّت رقم نسخة الكاش (?v=) هنا: كل رفع لرقم النسخة كان يُسقط هذا الاختبار بلا أي عطل حقيقي.
  // المطلوب أن الوسم موجود في الصفحة، وأن الترتيب صحيح (المخزن المحلي قبل DigSite).
  for (const asset of ['clicker\\.css', 'mine-world\\.js', 'mine-route-store\\.js', 'dig-site\\.js']) {
    assert.match(page, new RegExp(`["']\\/${asset}\\?v=\\d+["']`), `${asset} must be loaded with a cache-busting version`);
  }
  const order = ['<script src="/mine-route-store.js', '<script src="/dig-site.js'].map((tag) => page.indexOf(tag));
  assert.ok(order.every((i) => i >= 0), 'both scripts must be present in the page');
  assert.ok(order[0] < order[1], 'the local route store loads before DigSite');
});
