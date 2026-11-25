/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Delta Entry Point (dist/content-quickfill-delta.js)
   Runs on deltaliquidity.app only, separate from the pool scanner.
   ────────────────────────────────────────────────────────────── */

import { isContextAlive } from "./shared/protocol.js";
import { startTheme, stopTheme } from "./theme.js";
import { createQuickFillWidget } from "./quickfill/widget.js";
import { setupHotkeys } from "./quickfill/hotkeys.js";
import { deltaAdapter } from "./quickfill/delta/adapter.js";

if (!window.__METAGENT_QUICKFILL_DELTA_INJECTED__) {
  window.__METAGENT_QUICKFILL_DELTA_INJECTED__ = true;
  startTheme();

  const widget = createQuickFillWidget(deltaAdapter);
  const ROUTE_POLL_MS = 250;
  let lastHref = null;
  let routeTimer = null;
  let stopHotkeys = null;

  function checkRoute() {
    if (!isContextAlive()) {
      clearInterval(routeTimer);
      routeTimer = null;
      window.removeEventListener("popstate", checkRoute);
      stopHotkeys?.();
      stopHotkeys = null;
      stopTheme();
      widget.teardown();
      return;
    }
    widget.keepAttached();
    if (location.href === lastHref) return;
    lastHref = location.href;
    widget.onRouteChange();
  }

  async function init() {
    await widget.loadSettings();
    stopHotkeys = setupHotkeys(widget);
    widget.watchSettings();

    const start = () => {
      widget.mount();
      checkRoute();
      routeTimer = setInterval(checkRoute, ROUTE_POLL_MS);
      window.addEventListener("popstate", checkRoute);
    };

    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  }

  init();
}
