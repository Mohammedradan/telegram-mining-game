// واجهة المغامرة مخفاة من الواجهة للّاعبين (سمات data-adv-hidden في public/index.html) لكن كودها باقٍ ومختبَر.
// اختبارات المتصفح التي تقود هذه الواجهة (منجم المنصّات، السباق، المهام، الورشة…) تُظهرها في متصفح الاختبار فقط
// عبر هذا السكربت المُحقَن قبل تحميل الصفحة، فتظل التغطية كما هي دون أن تظهر المغامرة في اللعبة.
const UNHIDE = () => {
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-adv-hidden], [data-adv-nav]').forEach((el) => {
      el.removeAttribute('data-adv-hidden');
      el.removeAttribute('data-adv-nav');
    });
    // الحالة الافتراضية قبل الإخفاء: لوحة «المغامرة» نشطة و«المهام» مطوية.
    // تُضبط يدويًا لا عبر switchPlayPanel: تلك الدالة تنادي haptic (navigator.vibrate) وبلا تفاعل مستخدم
    // يسجّل المتصفح تحذيرًا في الطرفية، فتفشل الاختبارات التي تشترط طرفية نظيفة.
    const show = (panelId, navId) => {
      const panel = document.getElementById(panelId), nav = document.getElementById(navId);
      if (panel) { panel.hidden = false; panel.classList.add('active'); }
      if (nav) { nav.classList.add('active'); nav.setAttribute('aria-selected', 'true'); }
    };
    const hide = (panelId, navId) => {
      const panel = document.getElementById(panelId), nav = document.getElementById(navId);
      if (panel) { panel.hidden = true; panel.classList.remove('active'); }
      if (nav) { nav.classList.remove('active'); nav.setAttribute('aria-selected', 'false'); }
    };
    show('play-panel-adventure', 'play-nav-adventure');
    hide('play-panel-missions', 'play-nav-missions');
    hide('play-panel-customize', 'play-nav-customize');
    hide('play-panel-social', 'play-nav-social');
    // إعادة قياس لوحة اللعب بعد إظهارها (المستمع على resize في adventure-game.js)
    try { window.dispatchEvent(new Event('resize')); } catch (_) {}
  });
};

// يقبل سياقاً (BrowserContext) أو صفحة (Page) — كلاهما يدعم addInitScript ويُعاد تشغيله مع كل تنقّل/إعادة تحميل.
function addUnhideAdventureUi(target) {
  return target.addInitScript(UNHIDE);
}

module.exports = { addUnhideAdventureUi };
