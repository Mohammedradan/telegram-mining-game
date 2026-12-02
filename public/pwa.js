'use strict';

/* Fullscreen toggle and PWA installation helper across browsers and Telegram WebApp. */
(function (root) {
  let deferredPrompt = null;
  let installed = false;

  function doc() {
    return root.document || null;
  }

  function el(id) {
    try { return doc()?.getElementById?.(id) || null; } catch (_) { return null; }
  }

  function isStandalone() {
    try {
      if (root.navigator?.standalone === true) return true;
      if (typeof root.matchMedia === 'function') {
        if (root.matchMedia('(display-mode: standalone)').matches) return true;
        if (root.matchMedia('(display-mode: fullscreen)').matches) return true;
      }
    } catch (_) {}
    return installed;
  }

  function isFullscreen() {
    try {
      const d = doc();
      const tg = root.Telegram && root.Telegram.WebApp;
      if (tg && typeof tg.isFullscreen === 'boolean') return tg.isFullscreen;
      return Boolean(d?.fullscreenElement || d?.webkitFullscreenElement);
    } catch (_) {
      return false;
    }
  }

  function isIos() {
    try {
      const ua = String(root.navigator?.userAgent || '');
      return /iPhone|iPad|iPod/i.test(ua);
    } catch (_) {
      return false;
    }
  }

  function supportsFullscreen() {
    try {
      const d = doc();
      const tg = root.Telegram && root.Telegram.WebApp;
      if (tg && typeof tg.requestFullscreen === 'function') return true;
      const html = d?.documentElement;
      return Boolean(html && (html.requestFullscreen || html.webkitRequestFullscreen));
    } catch (_) {
      return false;
    }
  }

  function syncFullscreenUi() {
    const active = isFullscreen();
    const label = active ? 'إظهار شريط المتصفح' : 'ملء الشاشة وإخفاء شريط المتصفح';
    for (const id of ['platform-fullscreen', 'ctl-fullscreen-btn']) {
      const btn = el(id);
      if (!btn) continue;
      btn.setAttribute?.('aria-pressed', String(active));
      btn.setAttribute?.('aria-label', label);
      btn.classList?.toggle?.('active', active);
      const textSpan = btn.querySelector?.('.topbar-btn-label, .ctl-fs-label');
      if (textSpan) textSpan.textContent = active ? 'إنهاء الكاملة' : 'شاشة كاملة';
    }
    try {
      doc()?.body?.classList?.toggle?.('app-fullscreen-active', active);
    } catch (_) {}
  }

  function syncInstallUi() {
    const btn = el('ctl-install-app');
    const hint = el('ctl-install-hint');
    if (isStandalone()) {
      if (btn) {
        btn.disabled = true;
        btn.classList?.add?.('active');
        btn.textContent = 'مُثبّتة كتطبيق ✓';
      }
      if (hint) hint.textContent = 'تعمل اللعبة الآن كتطبيق مستقل بملء الشاشة بدون شريط المتصفح.';
      return;
    }
    if (deferredPrompt) {
      if (btn) {
        btn.disabled = false;
        btn.classList?.remove?.('active');
        btn.textContent = 'تثبيت على الهاتف';
      }
      if (hint) hint.textContent = 'اضغط «تثبيت على الهاتف» لإضافة أيقونة اللعبة وفتحها بدون شريط المتصفح.';
      return;
    }
    if (btn) {
      btn.disabled = false;
      btn.classList?.remove?.('active');
      btn.textContent = 'طريقة التثبيت';
    }
    if (hint) {
      hint.textContent = isIos()
        ? 'في سفاري: اضغط زر المشاركة (⬆) ثم «إضافة إلى الشاشة الرئيسية» لتعمل بدون شريط المتصفح.'
        : 'من قائمة المتصفح (⋮) اختر «تثبيت» أو «إضافة إلى الشاشة الرئيسية» لفتح اللعبة كتطبيق بشاشة كاملة.';
    }
  }

  async function toggleFullscreen(force) {
    const want = typeof force === 'boolean' ? force : !isFullscreen();
    const d = doc();
    const tg = root.Telegram && root.Telegram.WebApp;
    try {
      if (want) {
        tg?.expand?.();
        if (tg && typeof tg.requestFullscreen === 'function') {
          tg.requestFullscreen();
          syncFullscreenUi();
          return true;
        }
        const html = d?.documentElement;
        if (html?.requestFullscreen) {
          await html.requestFullscreen({ navigationUI: 'hide' });
          syncFullscreenUi();
          return true;
        }
        if (html?.webkitRequestFullscreen) {
          html.webkitRequestFullscreen();
          syncFullscreenUi();
          return true;
        }
      } else {
        if (tg && typeof tg.exitFullscreen === 'function') {
          tg.exitFullscreen();
          syncFullscreenUi();
          return true;
        }
        if (d?.fullscreenElement && d?.exitFullscreen) {
          await d.exitFullscreen();
          syncFullscreenUi();
          return true;
        }
        if (d?.webkitFullscreenElement && d?.webkitExitFullscreen) {
          d.webkitExitFullscreen();
          syncFullscreenUi();
          return true;
        }
      }
    } catch (_) {}

    if (want && !supportsFullscreen()) {
      const hint = el('ctl-install-hint');
      if (hint) hint.textContent = 'هذا المتصفح لا يدعم إخفاء الشريط مباشرة — ثبّت اللعبة على الشاشة الرئيسية لتعمل بشاشة كاملة.';
    }
    syncFullscreenUi();
    return false;
  }

  async function promptInstall() {
    if (isStandalone()) return false;
    if (deferredPrompt && typeof deferredPrompt.prompt === 'function') {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') installed = true;
      } catch (_) {}
      deferredPrompt = null;
      syncInstallUi();
      return true;
    }
    const hint = el('ctl-install-hint');
    if (hint) hint.hidden = false;
    syncInstallUi();
    return false;
  }

  function registerServiceWorker() {
    try {
      if (root.navigator && 'serviceWorker' in root.navigator) {
        root.addEventListener?.('load', () => {
          root.navigator.serviceWorker.register('/sw.js').catch(() => {});
        });
      }
    } catch (_) {}
  }

  function init() {
    const d = doc();
    el('platform-fullscreen')?.addEventListener?.('click', () => { toggleFullscreen(); });
    el('ctl-fullscreen-btn')?.addEventListener?.('click', () => { toggleFullscreen(); });
    el('ctl-install-app')?.addEventListener?.('click', () => { promptInstall(); });

    d?.addEventListener?.('fullscreenchange', syncFullscreenUi);
    d?.addEventListener?.('webkitfullscreenchange', syncFullscreenUi);
    try {
      root.Telegram?.WebApp?.onEvent?.('fullscreenChanged', syncFullscreenUi);
    } catch (_) {}

    root.addEventListener?.('beforeinstallprompt', (event) => {
      event.preventDefault?.();
      deferredPrompt = event;
      syncInstallUi();
    });
    root.addEventListener?.('appinstalled', () => {
      installed = true;
      deferredPrompt = null;
      syncInstallUi();
    });

    syncFullscreenUi();
    syncInstallUi();
    registerServiceWorker();
  }

  root.AppPwa = Object.freeze({
    isFullscreen,
    isStandalone,
    canInstall: () => Boolean(deferredPrompt),
    toggleFullscreen,
    promptInstall,
    syncFullscreenUi,
    syncInstallUi,
  });

  if (doc()) init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
