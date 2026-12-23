import { isContextAlive } from "./shared/protocol.js";
import { widget } from "./quickfill/widget.js";
import { setupHotkeys } from "./quickfill/hotkeys.js";

if (!window.__METAGENT_QUICKFILL_INJECTED__) {
  window.__METAGENT_QUICKFILL_INJECTED__ = true;
  const ROUTE_POLL_MS = 250;
  /** @type {string | null} */ let lastRoute = null;
  /** @type {ReturnType<typeof setInterval> | null} */ let routeTimer = null;
  /** @type {(() => void) | null} */ let stopHotkeys = null;
  /** @type {(() => void) | null} */ let onDomReady = null;
  /** @type {((e: any) => void) | null} */ let onNavigate = null;
  let tornDown = false;

  const stopRoutePoll = () => { if (routeTimer != null) clearInterval(routeTimer); routeTimer = null; };
  const startRoutePoll = () => { if (!tornDown && routeTimer == null && !document.hidden) routeTimer = setInterval(checkRoute, ROUTE_POLL_MS); };
  const onVisibilityChange = () => { if (document.hidden) stopRoutePoll(); else { checkRoute(); startRoutePoll(); } };

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    stopRoutePoll();
    if (onDomReady) { document.removeEventListener("DOMContentLoaded", onDomReady); onDomReady = null; }
    if (onNavigate) { try { window.navigation?.removeEventListener("navigate", onNavigate); } catch {} onNavigate = null; }
    window.removeEventListener("popstate", checkRoute);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    stopHotkeys?.();
    stopHotkeys = null;
    widget.teardown();
  }

  function checkRoute() {
    if (!isContextAlive()) { teardown(); return; }
    widget.keepAttached();
    const route = widget.routeKey();
    if (route === lastRoute) return;
    lastRoute = route;
    widget.onRouteChange();
  }

  async function init() {
    await widget.loadSettings();
    if (tornDown || !isContextAlive()) { teardown(); return; }
    stopHotkeys = setupHotkeys();
    widget.watchSettings();

    const start = () => {
      onDomReady = null;
      if (tornDown || !isContextAlive()) { teardown(); return; }
      widget.mount();
      checkRoute();
      startRoutePoll();
      try {
        onNavigate = (e) => { if (e.downloadRequest == null) setTimeout(checkRoute, 0); };
        window.navigation?.addEventListener("navigate", onNavigate);
      } catch {}
      window.addEventListener("popstate", checkRoute);
      document.addEventListener("visibilitychange", onVisibilityChange);
    };

    if (document.body) start();
    else { onDomReady = start; document.addEventListener("DOMContentLoaded", onDomReady, { once: true }); }
  }
  init();
}
