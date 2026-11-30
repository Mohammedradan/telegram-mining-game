/* Small viewport synchronization helpers shared by the app shell.
   The main game bootstrap still owns Telegram readiness and user-name setup. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AppShell = api.install(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function install(win) {
    const doc = win.document;
    const tg = win.Telegram?.WebApp;

    const setAppHeight = (height) => {
      try { doc.documentElement.style.setProperty('--app-height', `${height}px`); } catch (e) {}
    };
    const syncAppHeight = () => {
      const live = Math.round(win.visualViewport?.height || win.innerHeight || 0);
      const stable = Math.round(Number(tg?.viewportStableHeight) || 0);
      const height = live > 0 ? live : stable;
      if (height > 0) setAppHeight(height);
      return height;
    };

    try { win.addEventListener('resize', syncAppHeight, { passive: true }); } catch (e) {}
    try { win.addEventListener('orientationchange', () => win.setTimeout(syncAppHeight, 160), { passive: true }); } catch (e) {}
    try { win.visualViewport?.addEventListener?.('resize', syncAppHeight, { passive: true }); } catch (e) {}

    return { setAppHeight, syncAppHeight };
  }

  return { install };
});
