/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Entry Point (bundled to dist/content-quickfill.js)
   Runs on meteora.ag (app. and www.) only, separate from the pool scanner widget.
   ────────────────────────────────────────────────────────────── */

import { isContextAlive } from "./shared/protocol.js";
import { startTheme, stopTheme } from "./theme.js";
import { widget } from "./quickfill/widget.js";
import { setupHotkeys } from "./quickfill/hotkeys.js";

if (!window.__METAGENT_QUICKFILL_INJECTED__) {
  window.__METAGENT_QUICKFILL_INJECTED__ = true;
  startTheme();

  const ROUTE_POLL_MS = 250;
  /** @type {string | null} */
  let lastHref = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let routeTimer = null;
  /** @type {(() => void) | null} */
  let stopHotkeys = null;
  let tornDown = false;
  /** @type {(() => void) | null} */
  let onDomReady = null;
  /** @type {((e: any) => void) | null} */
  let onNavigate = null;

  const startRoutePoll = () => {
    if (tornDown || routeTimer != null || document.hidden) return;
    routeTimer = setInterval(checkRoute, ROUTE_POLL_MS);
  };
  const stopRoutePoll = () => {
    if (routeTimer != null) clearInterval(routeTimer);
    routeTimer = null;
  };
  const onVisibilityChange = () => {
    if (document.hidden) {
      stopRoutePoll();
    } else {
      checkRoute();
      startRoutePoll();
    }
  };

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    stopRoutePoll();
    if (onDomReady) {
      document.removeEventListener("DOMContentLoaded", onDomReady);
      onDomReady = null;
    }
    if (onNavigate) {
      try { window.navigation?.removeEventListener("navigate", onNavigate); } catch {}
      onNavigate = null;
    }
    window.removeEventListener("popstate", checkRoute);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    stopHotkeys?.();
    stopHotkeys = null;
    stopTheme();
    widget.teardown();
  }

  // Meteora is a single-page app: links change the URL without loading a new page
  function checkRoute() {
    // A copy left behind by an extension reload or update stops here (the new copy runs its own)
    if (!isContextAlive()) {
      teardown();
      return;
    }
    widget.keepAttached();
    if (location.href === lastHref) return;
    lastHref = location.href;
    widget.onRouteChange();
  }

  async function init() {
    await widget.loadSettings();
    if (tornDown || !isContextAlive()) {
      teardown();
      return;
    }
    stopHotkeys = setupHotkeys();
    widget.watchSettings();

    const start = () => {
      onDomReady = null;
      if (tornDown || !isContextAlive()) {
        teardown();
        return;
      }
      widget.mount();
      checkRoute();
      startRoutePoll();
      try {
        onNavigate = (e) => {
          if (e.downloadRequest != null) return;
          setTimeout(checkRoute, 0);
        };
        window.navigation?.addEventListener("navigate", onNavigate);
      } catch {}
      window.addEventListener("popstate", checkRoute);
      document.addEventListener("visibilitychange", onVisibilityChange);
    };

    // Runs at document_start for speed, when the page body may not exist yet
    if (document.body) start();
    else {
      onDomReady = start;
      document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
    }
  }

  init();
}
