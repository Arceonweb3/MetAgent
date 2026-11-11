/* ──────────────────────────────────────────────────────────────
   MetAgent — Main window bootstrap (loaded last in
   content_scripts[0])
   The other files only define functions; this one starts them:
   the widget, the first scan, page events (keys, resize, tab
   visibility, URL changes) and the extension listeners.
     src/widget/shell.js         the widget frame
     src/scan/controller.js      scan, live poll, results, collapse
     src/runtime/listeners.js    background messages, storage changes
     src/widget/hotkeys.js       key → command
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(() => {
  "use strict";

  // Prevent double-injection within the same JS execution realm.
  // This must run before the DOM cleanup below, or a second injection would remove the live widget.
  if (window.__METAGENT_INJECTED__) return;
  window.__METAGENT_INJECTED__ = true;

  // Remove windows left behind by an older copy of the script (e.g. after the extension was reloaded)
  MetAgent.removeStaleHosts();

  // The saved colour preset (asked now, so it usually arrives before the widget is painted)
  MetAgent.startTheme();

  const URL_POLL_MS = 150;

  function init(startCollapsed) {
    MetAgent.state.isCollapsed = !!startCollapsed;
    MetAgent.loadSavedHotkeys().then(MetAgent.updateHeaderTooltips);
    MetAgent.createWidget();
    MetAgent.scan();

    // Global keyboard shortcuts
    window.addEventListener("keydown", MetAgent.handleHotkey);
    // Keep the widget inside the viewport when the window is resized
    window.addEventListener("resize", MetAgent.keepWidgetInView);
    // An update that arrived while the filter window was open is shown when it closes
    MetAgent.filterWindow.addCloseListener(MetAgent.applyDeferredResult);

    watchUrl();
    MetAgent.listenToExtension();

    // Pause polling while the tab is in the background
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) MetAgent.stopAutoPoll();
      else MetAgent.startAutoPoll(0);
    });
    // Poll at full speed again as soon as this window is the one in use
    window.addEventListener("focus", MetAgent.onWindowFocus);
  }

  // These sites are single-page apps: a token click changes the URL without loading a page.
  // Navigation API + popstate + a 150ms polling fallback. (Patching history.pushState wouldn't
  // help: content scripts run in an isolated world, so the page's router never calls our copy.)
  function watchUrl() {
    let lastUrl = window.location.href;
    const onUrlMaybeChanged = (href = window.location.href) => {
      if (href === lastUrl) return;
      lastUrl = href;
      MetAgent.scan({ closeAllModals: true, navigated: true, url: href });
    };

    try {
      // The event fires before the URL changes and before the page renders the new route: scanning the
      // destination right away saves that render time. A cancelled navigation is fixed by the polling below.
      window.navigation?.addEventListener("navigate", (e) => {
        // A download (e.g. the Settings backup export) also fires "navigate" but never leaves the page;
        // treating it as a route change would close Settings and reset the token session
        if (e.downloadRequest != null) return;
        const dest = e.destination?.url;
        if (dest) onUrlMaybeChanged(dest);
        else setTimeout(onUrlMaybeChanged, 0);
      });
    } catch {}

    window.addEventListener("popstate", () => onUrlMaybeChanged());

    // Fallback for browsers without the Navigation API. Stops once the extension was reloaded
    // (this copy is orphaned then; the live poll stops on its own too).
    const urlPoll = setInterval(() => {
      if (!MetAgent.isContextAlive()) {
        clearInterval(urlPoll);
        MetAgent.stopAutoPoll();
        return;
      }
      // A page re-render can remove the shadow host: put it back, with the widget and windows inside
      if (MetAgent.state.widgetEl && !MetAgent.state.widgetEl.isConnected) MetAgent.shadowHost();
      onUrlMaybeChanged();
    }, URL_POLL_MS);
  }

  // Read the shared collapsed state immediately (zero artificial startup delay)
  try {
    const key = MetAgent.KEYS.widgetCollapsed;
    MetAgent.extApi.storage.local.get([key], (res) => init(res?.[key] === true));
  } catch {
    init(false);
  }
})();
