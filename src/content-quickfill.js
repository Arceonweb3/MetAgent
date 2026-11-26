/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Entry Point (bundled to dist/content-quickfill.js)
   Runs on meteora.ag (app. and www.) only, separate from the pool scanner widget.
   ────────────────────────────────────────────────────────────── */

import { isContextAlive } from "./shared/protocol.js";
import { startTheme } from "./theme.js";
import { widget } from "./quickfill/widget.js";
import { setupHotkeys } from "./quickfill/hotkeys.js";

if (!window.__METAGENT_QUICKFILL_INJECTED__) {
  window.__METAGENT_QUICKFILL_INJECTED__ = true;
  startTheme();

  const ROUTE_POLL_MS = 250;
  let lastHref = null;
  let routeTimer = null;
  let stopHotkeys = null;

  // Meteora is a single-page app: links change the URL without loading a new page
  function checkRoute() {
    // A copy left behind by an extension reload or update stops here (the new copy runs its own)
    if (!isContextAlive()) {
      clearInterval(routeTimer);
      routeTimer = null;
      window.removeEventListener("popstate", checkRoute);
      stopHotkeys?.();
      stopHotkeys = null;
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
    stopHotkeys = setupHotkeys();
    widget.watchSettings();

    const start = () => {
      widget.mount();
      checkRoute();
      routeTimer = setInterval(checkRoute, ROUTE_POLL_MS);
      window.addEventListener("popstate", checkRoute);
    };

    // Runs at document_start for speed, when the page body may not exist yet
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  }

  init();
}
