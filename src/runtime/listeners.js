/* ──────────────────────────────────────────────────────────────
   MetAgent — Messages and storage changes from the extension
   listenToExtension() (called once by src/content.js) hooks
   the main window up to everything that arrives from outside the
   page: background pushes (pool updates, alerts, Telegram and Discord results),
   storage changes made in any tab (collapsed state, hotkeys,
   watchlist), and the tab id. It also keeps the background awake
   while the user is active, so the next token click is fast.
   ────────────────────────────────────────────────────────────── */

import { extApi, MSG, KEYS, isContextAlive, ask, tell } from "../shared/protocol.js";
import { state } from "../state.js";
import { hotkeyStore } from "../widget/hotkey-store.js";
import { flashStatusError, startTitleBlink } from "../widget/status.js";
import { updateHeaderTooltips } from "../widget/shell.js";
import { syncNotifyButtonState } from "../cards/notify.js";
import { watchlist } from "../notifications/storage.js";
import { renderWatchlist } from "../notifications/watchlist.js";
import { flashTestButton, showAlertsNote } from "../notifications/modal.js";
import { receiveWalletProgress } from "../scan/wallet.js";
import { receivePoolsPush, setCollapsed } from "../scan/controller.js";

// Chrome stops the background service worker after ~30s idle; restarting it delays the next token click
const WARM_PING_MS = 20000;
const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "scroll"];

function onMessage(msg, _, sendResponse) {
  switch (msg?.type) {
    case MSG.PING:
      sendResponse?.({ alive: true });
      return false;
    case MSG.POOLS_ENRICHED:
      receivePoolsPush(msg);
      return false;
    case MSG.WALLET_LP_PROGRESS:
      receiveWalletProgress(msg);
      return false;
    case MSG.POOL_CREATED:
      // The background picked this tab to show the alert (bg.sendToWatchTab); the reply confirms it
      startTitleBlink();
      sendResponse?.({ shown: true });
      return false;
    case MSG.TG_ERROR:
      // The pill shows "Error" with the reason as its tooltip; the alerts window shows it in its footer
      flashStatusError(`Telegram error: ${msg.error}`, 5000);
      showAlertsNote(`Telegram: ${msg.error}`, { error: true, ms: 8000 });
      // A failed background alert isn't a result of the Test button
      if (msg.source !== "alert") flashTestButton("telegram", "Failed ✕");
      sendResponse?.({ shown: true });
      return false;
    case MSG.TG_SUCCESS:
      flashTestButton("telegram", "Delivered ✓");
      return false;
    case MSG.DC_ERROR:
      flashStatusError(`Discord error: ${msg.error}`, 5000);
      showAlertsNote(`Discord: ${msg.error}`, { error: true, ms: 8000 });
      if (msg.source !== "alert") flashTestButton("discord", "Failed ✕");
      sendResponse?.({ shown: true });
      return false;
    case MSG.DC_SUCCESS:
      flashTestButton("discord", "Delivered ✓");
      return false;
    default:
      return false;
  }
}

// Collapse / expand made in another tab (a plain key: it changes often)
function onStorageChanged(changes, area) {
  const key = KEYS.widgetCollapsed;
  if (area !== "local" || !changes[key]) return;
  const collapsed = !!changes[key].newValue;
  const s = state;
  if (!collapsed) s.autoCollapsed = false;
  if (collapsed !== s.isCollapsed && s.widgetEl) setCollapsed(collapsed, { persist: false });
}

// Hotkeys saved in Settings (this or another tab) apply right away
function onHotkeysChanged(hotkeys) {
  state.hotkeys = hotkeys;
  updateHeaderTooltips();
}

// The one place that refreshes the watchlist UI after any write (this tab, other tabs, the background).
// Only the list is redrawn: reloading the Telegram inputs here would overwrite what the user is typing.
function onWatchlistChanged(list) {
  syncNotifyButtonState(list);
  if (state.isNotificationsOpen) renderWatchlist(list);
}

export function listenToExtension() {
  const api = extApi;

  // This tab's id scopes alerts to the tab that set them
  ask({ type: MSG.GET_TAB_ID }).then((res) => {
    if (res?.tabId) state.tabId = res.tabId;
  }, () => {});

  api.runtime.onMessage.addListener(onMessage);
  api.storage.onChanged.addListener(onStorageChanged);
  const stopHotkeys = hotkeyStore.watch(onHotkeysChanged);
  const stopWatchlist = watchlist.watch(onWatchlistChanged);

  // Keep the background awake while the user is active here; detach if orphaned by reload
  let lastPing = 0;
  const detachActivity = () => {
    for (const ev of ACTIVITY_EVENTS) {
      window.removeEventListener(ev, warmBackground, { capture: true });
    }
  };
  const warmBackground = () => {
    if (!isContextAlive()) {
      detachActivity();
      return;
    }
    const now = Date.now();
    if (now - lastPing < WARM_PING_MS || document.hidden) return;
    lastPing = now;
    tell({ type: MSG.PING });
  };
  warmBackground();
  for (const ev of ACTIVITY_EVENTS) {
    window.addEventListener(ev, warmBackground, { passive: true, capture: true });
  }

  return () => {
    try { api.runtime.onMessage.removeListener(onMessage); } catch {}
    try { api.storage.onChanged.removeListener(onStorageChanged); } catch {}
    try { stopHotkeys?.(); } catch {}
    try { stopWatchlist?.(); } catch {}
    detachActivity();
  };
}
