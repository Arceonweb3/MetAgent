/* Extension messages and storage sync listeners */

import { extApi, MSG, KEYS, isContextAlive, ask, tell } from "../shared/protocol.js";
import { state } from "../state.js";
import { hotkeyStore, flashStatusError, startTitleBlink } from "../widget/controls.js";
import { updateHeaderTooltips } from "../widget/shell.js";
import { syncNotifyButtonState } from "../cards/notify.js";
import { watchlist } from "../notifications/storage.js";
import { receiveWalletProgress } from "../scan/wallet.js";
import { receivePoolsPush, setCollapsed } from "../scan/controller.js";

const WARM_PING_MS = 20000;
const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "scroll"];

function onMessage(msg, _, sendResponse) {
  switch (msg?.type) {
    case MSG.POOLS_ENRICHED: receivePoolsPush(msg); return false;
    case MSG.WALLET_LP_PROGRESS: receiveWalletProgress(msg); return false;
    case MSG.POOL_CREATED: startTitleBlink(); sendResponse?.({ shown: true }); return false;
    case MSG.TG_ERROR: flashStatusError(`Telegram error: ${msg.error}`, 5000); sendResponse?.({ shown: true }); return false;
    case MSG.DC_ERROR: flashStatusError(`Discord error: ${msg.error}`, 5000); sendResponse?.({ shown: true }); return false;
    default: return false;
  }
}

function onStorageChanged(changes, area) {
  const key = KEYS.widgetCollapsed;
  if (area !== "local" || !changes[key]) return;
  const collapsed = !!changes[key].newValue;
  if (!collapsed) state.autoCollapsed = false;
  if (collapsed !== state.isCollapsed && state.widgetEl) setCollapsed(collapsed, { persist: false });
}

export function listenToExtension() {
  const api = extApi;
  ask({ type: MSG.GET_TAB_ID }).then((res) => { if (res?.tabId) state.tabId = res.tabId; }, () => {});
  api.runtime.onMessage.addListener(onMessage);
  api.storage.onChanged.addListener(onStorageChanged);
  const stopHotkeys = hotkeyStore.watch((hotkeys) => { state.hotkeys = hotkeys; updateHeaderTooltips(); });
  const stopWatchlist = watchlist.watch((list) => syncNotifyButtonState(list));

  let lastPing = 0;
  const detachActivity = () => { for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, warmBackground, { capture: true }); };
  const warmBackground = () => {
    const now = Date.now();
    if (now - lastPing < WARM_PING_MS || document.hidden) return;
    if (!isContextAlive()) { detachActivity(); return; }
    lastPing = now;
    tell({ type: MSG.PING });
  };
  warmBackground();
  for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, warmBackground, { passive: true, capture: true });

  return () => {
    try { api.runtime.onMessage.removeListener(onMessage); } catch {}
    try { api.storage.onChanged.removeListener(onStorageChanged); } catch {}
    try { stopHotkeys?.(); } catch {}
    try { stopWatchlist?.(); } catch {}
    detachActivity();
  };
}
