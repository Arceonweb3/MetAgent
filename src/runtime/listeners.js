/* ──────────────────────────────────────────────────────────────
   MetAgent — Messages and storage changes from the extension
   MetAgent.listenToExtension() (called once by content.js) hooks
   the main window up to everything that arrives from outside the
   page: background pushes (pool updates, alerts, Telegram and Discord results),
   storage changes made in any tab (collapsed state, hotkeys,
   watchlist), and the tab id. It also keeps the background awake
   while the user is active, so the next token click is fast.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  // Chrome stops the background service worker after ~30s idle; restarting it delays the next token click
  const WARM_PING_MS = 20000;

  function onMessage(msg, _, sendResponse) {
    const MSG = MetAgent.MSG;
    switch (msg?.type) {
      case MSG.PING:
        sendResponse?.({ alive: true });
        return false;
      case MSG.POOLS_ENRICHED:
        MetAgent.receivePoolsPush(msg);
        return false;
      case MSG.WALLET_LP_PROGRESS:
        MetAgent.receiveWalletProgress(msg);
        return false;
      case MSG.POOL_CREATED:
        // The background picked this tab to show the alert (bg.sendToWatchTab); the reply confirms it
        MetAgent.startTitleBlink();
        sendResponse?.({ shown: true });
        return false;
      case MSG.TG_ERROR:
        // The pill shows "Error" with the reason as its tooltip; the alerts window shows it in its footer
        MetAgent.flashStatusError(`Telegram error: ${msg.error}`, 5000);
        MetAgent.showAlertsNote(`Telegram: ${msg.error}`, { error: true, ms: 8000 });
        // A failed background alert isn't a result of the Test button
        if (msg.source !== "alert") MetAgent.flashTestButton("telegram", "Failed ✕");
        sendResponse?.({ shown: true });
        return false;
      case MSG.TG_SUCCESS:
        MetAgent.flashTestButton("telegram", "Delivered ✓");
        return false;
      case MSG.DC_ERROR:
        MetAgent.flashStatusError(`Discord error: ${msg.error}`, 5000);
        MetAgent.showAlertsNote(`Discord: ${msg.error}`, { error: true, ms: 8000 });
        if (msg.source !== "alert") MetAgent.flashTestButton("discord", "Failed ✕");
        sendResponse?.({ shown: true });
        return false;
      case MSG.DC_SUCCESS:
        MetAgent.flashTestButton("discord", "Delivered ✓");
        return false;
      default:
        return false;
    }
  }

  // Collapse / expand made in another tab (a plain key: it changes often)
  function onStorageChanged(changes, area) {
    const key = MetAgent.KEYS.widgetCollapsed;
    if (area !== "local" || !changes[key]) return;
    const collapsed = !!changes[key].newValue;
    const s = MetAgent.state;
    if (collapsed !== s.isCollapsed && s.widgetEl) MetAgent.setCollapsed(collapsed, { persist: false });
  }

  // Hotkeys saved in Settings (this or another tab) apply right away
  function onHotkeysChanged(hotkeys) {
    MetAgent.state.hotkeys = hotkeys;
    MetAgent.updateHeaderTooltips();
  }

  // The one place that refreshes the watchlist UI after any write (this tab, other tabs, the background).
  // Only the list is redrawn: reloading the Telegram inputs here would overwrite what the user is typing.
  function onWatchlistChanged(list) {
    MetAgent.syncNotifyButtonState(list);
    if (MetAgent.state.isNotificationsOpen) MetAgent.renderWatchlist(list);
  }

  MetAgent.listenToExtension = function() {
    const api = MetAgent.extApi;

    // This tab's id scopes alerts to the tab that set them
    MetAgent.ask({ type: MetAgent.MSG.GET_TAB_ID }).then((res) => {
      if (res?.tabId) MetAgent.state.tabId = res.tabId;
    }, () => {});

    api.runtime.onMessage.addListener(onMessage);
    api.storage.onChanged.addListener(onStorageChanged);
    MetAgent.hotkeyStore.watch(onHotkeysChanged);
    MetAgent.watchlist.watch(onWatchlistChanged);

    // Keep the background awake while the user is active here
    let lastPing = 0;
    const warmBackground = () => {
      const now = Date.now();
      if (now - lastPing < WARM_PING_MS || document.hidden || !MetAgent.isContextAlive()) return;
      lastPing = now;
      MetAgent.tell({ type: MetAgent.MSG.PING });
    };
    warmBackground();
    for (const ev of ["pointermove", "pointerdown", "keydown", "scroll"]) {
      window.addEventListener(ev, warmBackground, { passive: true, capture: true });
    }
  };
})();
