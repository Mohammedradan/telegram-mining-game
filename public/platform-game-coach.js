'use strict';

/* First-run guide UI and its per-device completion flag for the platform game. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.PlatformGameCoach = { create: factory };
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPlatformGameCoach({
  el,
  getRunning = () => false,
  getPending = () => false,
  storage = null,
} = {}) {
  const steps = [
    { title: 'اختر هدفك أولًا', text: 'لكل جولة هدف: جمع خام، أو كسر العرق النادر، أو الوصول قبل 75 ثانية. الهدف يغيّر ما تفعله داخل المنجم لا الشكل فقط.' },
    { title: 'في الطريق: عرق ومفترق', text: 'على أرض المفترق شيءان: العرق النادر (ثلاث ضربات متتابعة قبل أن يتصلّب) وصندوق المخاطرة (ضربة = فتح آمن، ثلاث ضربات سريعة = جيب غني مع حارسين).' },
    { title: 'ثم البوابة', text: 'اجمع 3 بلورات واكسر صخرة ليُفتح الخروج. في الختام ترى ملخص قراراتك وخاماتك، وما الترقية التي تقربك من جولة أقوى.' },
  ];
  const storageKey = 'platform-coach:v1';
  let index = 0;
  let bound = false;

  function defaultStorage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
    } catch (_) {}
    return null;
  }

  function store() {
    return storage || defaultStorage();
  }

  function coachSeen() {
    try {
      const target = store();
      return target ? target.getItem(storageKey) === '1' : true;
    } catch (_) {
      return true;
    }
  }

  function showStep() {
    const step = steps[index];
    const box = el?.('platform-coach');
    if (!box || !step) return false;
    box.hidden = false;
    const number = el('coach-step');
    const title = el('coach-title');
    const copy = el('coach-text');
    const next = el('coach-next');
    if (number) number.textContent = `${index + 1}/${steps.length}`;
    if (title) title.textContent = step.title;
    if (copy) copy.textContent = step.text;
    if (next) next.textContent = index === steps.length - 1 ? 'ابدأ' : 'التالي';
    return true;
  }

  function close() {
    const box = el?.('platform-coach');
    if (box) box.hidden = true;
    try { store()?.setItem(storageKey, '1'); } catch (_) {}
  }

  function maybe() {
    const box = el?.('platform-coach');
    if (!box) return false;
    if (coachSeen() || getRunning() || getPending()) {
      box.hidden = true;
      return false;
    }
    index = 0;
    return showStep();
  }

  function bind() {
    if (bound) return false;
    bound = true;
    const next = el?.('coach-next');
    const skip = el?.('coach-skip');
    next?.addEventListener?.('click', () => {
      index += 1;
      if (index >= steps.length) close();
      else showStep();
    });
    skip?.addEventListener?.('click', close);
    return Boolean(next || skip);
  }

  return Object.freeze({ bind, maybe, close, showStep });
});
