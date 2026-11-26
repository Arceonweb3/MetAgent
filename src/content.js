/* ──────────────────────────────────────────────────────────────
   MetAgent — Main window entrypoint (bundled to dist/content.js)
   Imports all settings panes so they register on settingsUi.panes,
   then starts the widget, first scan, page events (keys, tab
   visibility, URL changes) and extension listeners.
   ────────────────────────────────────────────────────────────── */

import { KEYS, isContextAlive } from "./shared/protocol.js";
import { extStorage } from "./shared/store.js";
import { removeStaleHosts, shadowHost } from "./ui/shadow.js";
import { setWindowHotkeyHandler, stopOverlayWindows } from "./ui/window.js";
import { startTheme, stopTheme } from "./theme.js";
import { state } from "./state.js";
import { loadWidgetCorner, stopWidgetCornerWatch } from "./widget/position.js";
import { loadSavedHotkeys } from "./widget/hotkey-store.js";
import { createWidget, updateHeaderTooltips, cancelModalIdle } from "./widget/shell.js";
import { stopStatusTimers } from "./widget/status.js";
import { handleHotkey } from "./widget/hotkeys.js";
import { filterWindow } from "./filter/events.js";
import { stopChannelWatchers } from "./notifications/storage.js";
import { stopNotificationsModal } from "./notifications/modal.js";
import { stopSettingsModal } from "./settings/window.js";
import { applyDeferredResult, onWindowFocus, startAutoPoll, stopAutoPoll, stopScanController, scan } from "./scan/controller.js";
import { listenToExtension } from "./runtime/listeners.js";

// Side-effect imports: register Settings panes on settingsUi.panes
import "./settings/general.js";
import "./settings/strategies.js";
import "./settings/damm-pane.js";
import { stopHotkeyRecorder } from "./settings/hotkeys.js";

// Prevent double-injection within the same JS execution realm.
// This must run before the DOM cleanup and cross-bundle hooks below, or a second injection would interfere.
if (!window.__METAGENT_INJECTED__) {
  window.__METAGENT_INJECTED__ = true;

  // Shared across bundles so Quick Fill on meteora.ag pauses its own hotkeys while Settings or hotkey recording is open
  globalThis.__METAGENT_STATE__ = state;
  // Overlay windows forward non-Escape keys to handleHotkey via this callback
  setWindowHotkeyHandler(handleHotkey);

  // Remove windows left behind by an older copy of the script (e.g. after the extension was reloaded)
  removeStaleHosts();

  // The saved colour preset (asked now, so it usually arrives before the widget is painted)
  startTheme();

  const URL_POLL_MS = 150;
  let teardownFns = [];

  function teardown() {
    stopScanController();
    stopStatusTimers();
    cancelModalIdle();
    stopNotificationsModal();
    stopSettingsModal();
    stopTheme();
    stopWidgetCornerWatch();
    stopChannelWatchers();
    stopOverlayWindows();
    stopHotkeyRecorder();
    for (const fn of teardownFns) {
      try { fn(); } catch {}
    }
    teardownFns = [];
    state.widgetEl?.remove();
    state.widgetEl = null;
    if (globalThis.__METAGENT_STATE__ === state) delete globalThis.__METAGENT_STATE__;
  }

  function init(startCollapsed) {
    state.isCollapsed = !!startCollapsed;
    loadSavedHotkeys().then(updateHeaderTooltips);
    createWidget();
    scan();

    // Global keyboard shortcuts
    window.addEventListener("keydown", handleHotkey);
    teardownFns.push(() => window.removeEventListener("keydown", handleHotkey));
    // An update that arrived while the filter window was open is shown when it closes
    filterWindow.addCloseListener(applyDeferredResult);

    watchUrl();
    teardownFns.push(listenToExtension());

    // Pause polling while the tab is in the background
    const onVisibilityChange = () => {
      if (document.hidden) stopAutoPoll();
      else startAutoPoll(0);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    teardownFns.push(() => document.removeEventListener("visibilitychange", onVisibilityChange));
    // Poll at full speed again as soon as this window is the one in use
    window.addEventListener("focus", onWindowFocus);
    teardownFns.push(() => window.removeEventListener("focus", onWindowFocus));
  }

  // These sites are single-page apps: a token click changes the URL without loading a page.
  // Navigation API + popstate + a 150ms polling fallback. (Patching history.pushState wouldn't
  // help: content scripts run in an isolated world, so the page's router never calls our copy.)
  function watchUrl() {
    let lastUrl = window.location.href;
    const onUrlMaybeChanged = (href = window.location.href) => {
      if (href === lastUrl) return;
      lastUrl = href;
      scan({ closeAllModals: true, navigated: true, url: href });
    };

    try {
      // The event fires before the URL changes and before the page renders the new route: scanning the
      // destination right away saves that render time. A cancelled navigation is fixed by the polling below.
      const onNavigate = (e) => {
        // A download (e.g. the Settings backup export) also fires "navigate" but never leaves the page;
        // treating it as a route change would close Settings and reset the token session
        if (e.downloadRequest != null) return;
        const dest = e.destination?.url;
        if (dest) onUrlMaybeChanged(dest);
        else setTimeout(onUrlMaybeChanged, 0);
      };
      window.navigation?.addEventListener("navigate", onNavigate);
      teardownFns.push(() => window.navigation?.removeEventListener("navigate", onNavigate));
    } catch {}

    const onPopstate = () => onUrlMaybeChanged();
    window.addEventListener("popstate", onPopstate);
    teardownFns.push(() => window.removeEventListener("popstate", onPopstate));

    // Fallback for browsers without the Navigation API. Pauses while the tab is hidden and
    // stops once the extension was reloaded (this copy is orphaned then).
    const pollTick = () => {
      if (!isContextAlive()) {
        teardown();
        return;
      }
      // A page re-render can remove the shadow host: put it back, with the widget and windows inside
      if (state.widgetEl && !state.widgetEl.isConnected) shadowHost();
      onUrlMaybeChanged();
    };
    /** @type {ReturnType<typeof setInterval> | null} */
    let urlPoll = null;
    const startUrlPoll = () => {
      if (urlPoll == null && !document.hidden) urlPoll = setInterval(pollTick, URL_POLL_MS);
    };
    const stopUrlPoll = () => {
      if (urlPoll != null) clearInterval(urlPoll);
      urlPoll = null;
    };
    const onUrlVisibility = () => {
      if (document.hidden) {
        stopUrlPoll();
      } else {
        pollTick();
        startUrlPoll();
      }
    };
    startUrlPoll();
    document.addEventListener("visibilitychange", onUrlVisibility);
    teardownFns.push(() => {
      stopUrlPoll();
      document.removeEventListener("visibilitychange", onUrlVisibility);
    });
  }

  // Read the shared collapsed state and the window corner first; without them (storage failed)
  // start expanded in the default corner
  const key = KEYS.widgetCollapsed;
  Promise.all([
    extStorage.get([key]).then((res) => res?.[key] === true, () => false),
    loadWidgetCorner(),
  ]).then(([collapsed]) => init(collapsed));
}
