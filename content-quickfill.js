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

  // Meteora is a single-page app: links change the URL without loading a new page
  function checkRoute() {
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
      setInterval(checkRoute, ROUTE_POLL_MS);
      window.addEventListener("popstate", checkRoute);
    };

    // Runs at document_start for speed, when the page body may not exist yet
    if (document.body) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  }

  init();
})();
