/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: messages to tabs
   Pushes (POOLS_ENRICHED, WALLET_LP_PROGRESS, POOL_CREATED,
   TG_ERROR / DC_ERROR) go only to a specific tab (sendToTab) or
   one confirmed MetAgent tab (sendToWatchTab). Nothing broadcasts
   silently when tabId is missing.
   ────────────────────────────────────────────────────────────── */

import { extApi } from "../shared/protocol.js";

// Messages one specific tab; ignores calls without a valid tabId (never broadcasts)
export function sendToTab(tabId, msg) {
  if (tabId == null) return;
  try {
    Promise.resolve(extApi.tabs.sendMessage(tabId, msg)).catch(() => {});
  } catch {}
}

/**
 * Shows a watch entry's message (alert, alert failure) in one MetAgent tab: the tab that set the
 * entry if it is still open, else the tab in use, else the most recently used one.
 * The scanner tab answers { shown: true }; a tab without it rejects, so the next one is tried.
 * Resolves the id of the tab that showed it, or null when no MetAgent tab is open.
 * (Tab ids start again after a browser restart, so the saved id can be another tab; any MetAgent tab will do.)
 */
export async function sendToWatchTab(preferredTabId, msg) {
  const tabs = await extApi.tabs.query({}).catch(() => []);
  const rank = (t) => (t.id === preferredTabId ? 2 : t.active ? 1 : 0);
  const order = tabs.filter((t) => t?.id != null).sort((a, b) => rank(b) - rank(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  for (const tab of order) {
    /** @type {any} */
    let reply = null;
    try {
      reply = await extApi.tabs.sendMessage(tab.id, msg);
    } catch {
      reply = null;
    }
    if (reply?.shown === true) return tab.id;
  }
  return null;
}
