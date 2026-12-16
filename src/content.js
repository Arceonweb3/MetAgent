// Main window entrypoint (dist/content.js): widget lifecycle, initial scan, SPA URL watch & events
import { KEYS, isContextAlive } from "./shared/protocol.js";
import { extStorage } from "./shared/store.js";
import { removeStaleHosts, shadowHost } from "./ui/shadow.js";
import { setWindowHotkeyHandler, stopOverlayWindows } from "./ui/window.js";
import { uiState } from "./state.js";
import { extractWalletFromURL } from "./url.js";
import { loadWidgetCorner, stopWidgetCornerWatch, loadSavedHotkeys, stopStatusTimers } from "./widget/controls.js";
import { createWidget, updateHeaderTooltips } from "./widget/shell.js";
import { handleHotkey } from "./widget/hotkeys.js";
import { filterWindow } from "./filter/events.js";
import { stopChannelWatchers } from "./notifications/storage.js";
import { applyDeferredResult, onWindowFocus, prefetchScan, startAutoPoll, stopAutoPoll, stopScanController, scan } from "./scan/controller.js";
import { prefetchWallet } from "./scan/wallet.js";
import { listenToExtension } from "./runtime/listeners.js";

if (!window.__METAGENT_INJECTED__) {
  window.__METAGENT_INJECTED__ = true;
  setWindowHotkeyHandler(handleHotkey);
  removeStaleHosts();

  const initialHref = window.location.href, initialWallet = extractWalletFromURL(initialHref);
  if (initialWallet) prefetchWallet(initialWallet);
  else prefetchScan(initialHref);

  const URL_POLL_MS = 150;
  let teardownFns = [], tornDown = false;
  /** @type {(() => void) | null} */
  let onDomReady = null;

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    if (onDomReady) { document.removeEventListener("DOMContentLoaded", onDomReady); onDomReady = null; }
    stopScanController(); stopStatusTimers(); stopWidgetCornerWatch(); stopChannelWatchers(); stopOverlayWindows();
    for (const fn of teardownFns) try { fn(); } catch {}
    teardownFns = [];
    uiState.widgetEl?.remove();
    uiState.widgetEl = null;
  }

  function init(startCollapsed) {
    if (tornDown || !isContextAlive()) { teardown(); return; }
    removeStaleHosts();
    uiState.isCollapsed = !!startCollapsed;
    createWidget();
    updateHeaderTooltips();
    scan();

    window.addEventListener("keydown", handleHotkey);
    teardownFns.push(() => window.removeEventListener("keydown", handleHotkey));
    filterWindow.addCloseListener(applyDeferredResult);

    const onUrlVisibility = watchUrl();
    teardownFns.push(listenToExtension());

    const onVisibilityChange = () => { if (document.hidden) stopAutoPoll(); else startAutoPoll(0); onUrlVisibility(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    teardownFns.push(() => document.removeEventListener("visibilitychange", onVisibilityChange));
    window.addEventListener("focus", onWindowFocus);
    teardownFns.push(() => window.removeEventListener("focus", onWindowFocus));
  }

  function watchShadowHost() {
    if (typeof MutationObserver !== "function") return;
    let observedBody = document.body;
    const ensureAttached = () => {
      if (tornDown) return;
      if (!isContextAlive()) { teardown(); return; }
      if (uiState.widgetEl && !uiState.widgetEl.isConnected) shadowHost();
      if (document.body && document.body !== observedBody) {
        observedBody = document.body;
        bodyObserver.disconnect();
        bodyObserver.observe(observedBody, { childList: true });
      }
    };
    const rootObserver = new MutationObserver(ensureAttached), bodyObserver = new MutationObserver(ensureAttached);
    if (document.documentElement) rootObserver.observe(document.documentElement, { childList: true });
    if (observedBody) bodyObserver.observe(observedBody, { childList: true });
    teardownFns.push(() => { rootObserver.disconnect(); bodyObserver.disconnect(); });
  }

  function watchUrl() {
    let lastUrl = window.location.href;
    const onUrlMaybeChanged = (href = window.location.href) => {
      if (tornDown) return;
      if (!isContextAlive()) { teardown(); return; }
      if (href === lastUrl) return;
      lastUrl = href;
      scan({ navigated: true, url: href });
    };

    let hasNavigationApi = false;
    try {
      if (typeof window.navigation?.addEventListener === "function") {
        const onNavigate = (e) => {
          if (e.downloadRequest != null) return;
          if (e.destination?.url) onUrlMaybeChanged(e.destination.url);
          else setTimeout(() => onUrlMaybeChanged(), 0);
        };
        const onNavSettle = () => onUrlMaybeChanged();
        /** @type {Array<[string, (e: any) => void]>} */
        const navEvents = [["navigate", onNavigate], ["navigateerror", onNavSettle], ["currententrychange", onNavSettle]];
        for (const [ev, fn] of navEvents) window.navigation.addEventListener(ev, fn);
        teardownFns.push(() => {
          for (const [ev, fn] of navEvents) window.navigation?.removeEventListener(ev, fn);
        });
        hasNavigationApi = true;
      }
    } catch {}

    const onPopstate = () => onUrlMaybeChanged();
    window.addEventListener("popstate", onPopstate);
    teardownFns.push(() => window.removeEventListener("popstate", onPopstate));
    watchShadowHost();
    if (hasNavigationApi) return () => { if (!document.hidden) onUrlMaybeChanged(); };

    const pollTick = () => {
      if (!isContextAlive()) { teardown(); return; }
      if (uiState.widgetEl && !uiState.widgetEl.isConnected) shadowHost();
      onUrlMaybeChanged();
    };
    /** @type {ReturnType<typeof setInterval> | null} */
    let urlPoll = null;
    const startUrlPoll = () => { if (urlPoll == null && !document.hidden) urlPoll = setInterval(pollTick, URL_POLL_MS); };
    const stopUrlPoll = () => { if (urlPoll != null) clearInterval(urlPoll); urlPoll = null; };
    startUrlPoll();
    teardownFns.push(stopUrlPoll);
    return () => { if (document.hidden) stopUrlPoll(); else { pollTick(); startUrlPoll(); } };
  }

  /** @type {Promise<void>} */
  const bodyReady = document.body ? Promise.resolve() : new Promise((resolve) => {
    onDomReady = () => { onDomReady = null; resolve(); };
    document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
  });
  const prefsReady = extStorage.get([KEYS.widgetCollapsed, KEYS.widgetCorner, KEYS.hotkeys]).then((r) => r || {}, () => ({}));
  Promise.all([prefsReady, bodyReady]).then(([prefs]) => {
    if (tornDown) return;
    loadWidgetCorner({ hasInitial: true, initial: prefs[KEYS.widgetCorner] });
    loadSavedHotkeys({ hasInitial: true, initial: prefs[KEYS.hotkeys] });
    init(prefs[KEYS.widgetCollapsed] === true);
  });
}
