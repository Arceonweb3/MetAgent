/* Background messages to tabs */

import { extApi } from "../shared/protocol.js";

export function sendToTab(tabId, msg) {
  if (tabId == null) return;
  try { Promise.resolve(extApi.tabs.sendMessage(tabId, msg)).catch(() => {}); } catch {}
}

export async function sendToWatchTab(preferredTabId, msg) {
  const tabs = await extApi.tabs.query({}).catch(() => []);
  const rank = (t) => (t.id === preferredTabId ? 2 : t.active ? 1 : 0);
  const order = tabs.filter((t) => t?.id != null).sort((a, b) => rank(b) - rank(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  for (const tab of order) {
    /** @type {any} */
    let reply = null;
    try { reply = await extApi.tabs.sendMessage(tab.id, msg); } catch { reply = null; }
    if (reply?.shown === true) return tab.id;
  }
  return null;
}
