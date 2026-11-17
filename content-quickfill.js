/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Entry Point
   Runs on meteora.ag (app. and www.) only, separate from the pool scanner widget.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  if (window.__METAGENT_QUICKFILL_INJECTED__) return;
  window.__METAGENT_QUICKFILL_INJECTED__ = true;
  MetAgent.startTheme();

  const { qf } = MetAgent;
  const ROUTE_POLL_MS = 250;
  let lastHref = null;
  let routeTimer = null;

  // Meteora is a single-page app: links change the URL without loading a new page
  function checkRoute() {
    // A copy left behind by an extension reload or update stops here (the new copy runs its own)
    if (!MetAgent.isContextAlive()) {
      clearInterval(routeTimer);
      window.removeEventListener("popstate", checkRoute);
      return;
    }
    qf.widget.keepAttached();
    if (location.href === lastHref) return;
    lastHref = location.href;
    qf.widget.onRouteChange();
  }

  async function init() {
    await qf.widget.loadSettings();
    qf.setupHotkeys();
    qf.widget.watchSettings();

    const start = () => {
      qf.widget.mount();
      checkRoute();
      routeTimer = setInterval(checkRoute, ROUTE_POLL_MS);
      window.addEventListener("popstate", checkRoute);
    };

    // Runs at document_start for speed, when the page body may not exist yet
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  }

  init();
})();
