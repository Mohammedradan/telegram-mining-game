// L2 من تدقيق 2026-12-03: شبكة أمان أسلوب تلتقط مراجع المفقودة (مثل فجوة sell_ore)
// قبل وصولها إلى CI. Prettier خارج النطاق عمداً: تنسيق إعادة كتابة ضخمة سيتعارض
// مع الفروع المفتوحة المتوازية — التنسيق يبقى كما هو.
import js from '@eslint/js';
import globals from 'globals';

// رموز مشتركة بين الملفات غير المجمّعة: مُعرَّفة في سكربتات index.html المضمّنة أو في
// ملف UMD آخر (root.X = …) وتُستخدم من public/*.js وسكربتات المتصفح داخل scripts/.
// أي اسم جديد غير مُعرَّف في أي مكان سيسقط على no-undef — هذه القائمة هي الاستثناء الموثّق.
const PAGE_GLOBALS = [
  'ArenaRules', 'BOT_USERNAME', 'ClickerFX', 'DeepDig', 'DeepDigUI', 'DigSite',
  'MineCrewPanel', 'MineMachineYard', 'MineMachines', 'MineMapPanel', 'MineProductionPanel',
  'MineWorkers', 'MineWorld', 'PlatformGame', 'SYNC', 'StationUI',
  'adoptServerState', 'adv', 'api', 'applyOpLocally', 'authHeaders', 'boostActive',
  'classicPurse', 'classicResetTime', 'classicRoom', 'clickGain', 'enqueueOp', 'flushOps',
  'fmt', 'haptic', 'profile', 'race', 'raceSend', 'raceSendFinish', 'referralUrl',
  'renderQuests', 'save', 'serverMode', 'state', 'switchPlayPanel', 'switchTab', 'tg',
  'updateAdvSettingsUI', 'updateAdventureUI', 'updateClassicDaily', 'updateUI',
  'ADV', 'ADV_UPGRADE_DEFS', 'PrestigeRules', 'WS_RULES', 'adoptServerAdventure', 'advBanner',
  'advStats', 'deepDiveHint', 'endAdventure', 'goToMine', 'minesLabels', 'minesOpenFlag',
  'minesOpener', 'minesRender', 'noteArenaVerdicts', 'noteEquipResults', 'renderAchievements', 'renderArenaIntent',
  'resizeAdventureCanvas', 'saveAdvStats', 'setAdventurePaused', 'startAdventure', 'syncArenaMode', 'updateAdvUpgradesUI',
  'updateArenaUI', 'workshopHint', 'wsBeep', 'wsClose', 'wsOpen', 'wsOpenFlag',
  'wsOpenItem', 'wsRefresh', 'wsRenderTop', 'wsSoundOn', 'wsStart', 'wsToggleMusic',
  'wsUpgrade',
];
const WRITABLE = new Set(['BOT_USERNAME', 'advStats', 'minesOpenFlag', 'minesOpener', 'profile', 'serverMode', 'state', 'tg', 'wsOpenFlag', 'wsSoundOn']);
const pageGlobals = Object.fromEntries(PAGE_GLOBALS.map((n) => [n, WRITABLE.has(n) ? 'writable' : 'readonly']));

export default [
  { ignores: ['node_modules/**', 'data/**', 'coverage/**', '.shots/**', '.cache/**'] },
  js.configs.recommended,
  {
    // تغطية واقعية بلا ضجيج: المتغيّرات غير المستعملة تحذّر (76 في الاختبارات القديمة)
    // ولا تكسر CI؛ الكتل المفرغة والمتّجهات الصامتة مسموحة — أنماط شائعة في هذه الشيفرة
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-constant-condition': ['error', { checkLoops: false }],
    },
  },
  {
    // السكربت المضمّن في public/index.html (يفحصه scripts/lint-inline.cjs كملف افتراضي).
    // سببه: ESLint لا يرى HTML، فدوال تُستدعى من سمات on*= أو من سكربتات المتصفح في
    // scripts/ تبدو «ميتة». الاستثناء **اسمياً** بأسماء محددة، لا بتعطيل القاعدة:
    // دالة ميتة جديدة تبقى تُحذَّر (يحرسه test/lint-hygiene.test.js).
    files: ['public/__inline_index__.js'],
    rules: {
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true,
        varsIgnorePattern: '^(?:_|activateBoost|claimDaily|raceCreate|raceJoin|raceQuick|raceReady|raceRematch|raceSendFinish|classicRoom|resetGame|sellAllOre|sellOre|shareReferral|switchPlayPanel)$' }],
    },
  },
  {
    // سكربتات المتصفح الكلاسيكية — نمط UMD يذكّر module/require في فرع typeof فقط
    files: ['public/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      ecmaVersion: 'latest',
      globals: {
        ...globals.browser,
        ...pageGlobals,
        // UMD يُعرّف رموزه بـ var/function على الجذر (adv، updateAdventureUI، …) —
        // لا يُعاد تعريفها بل تُطابق الرمز العالمي المُعلن هنا.
        module: 'readonly', exports: 'readonly', require: 'readonly',
      },
    },
    rules: {
      'no-redeclare': ['error', { builtinGlobals: false }],
    },
  },
  {
    // الخادم والجذور ومكتبة lib — CommonJS عقدة
    files: ['*.js', '*.cjs', 'lib/**'],
    languageOptions: {
      sourceType: 'commonjs',
      ecmaVersion: 'latest',
      globals: { ...globals.node },
    },
  },
  {
    // الاختبارات وسكربتات البناء: عقدة + متصفح (page.evaluate يُشغّل شيفرة متصفح)
    files: ['scripts/**', 'test/**'],
    languageOptions: {
      sourceType: 'commonjs',
      ecmaVersion: 'latest',
      globals: { ...globals.node, ...globals.browser, ...pageGlobals },
    },
  },
];
