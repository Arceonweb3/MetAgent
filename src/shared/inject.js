/* ──────────────────────────────────────────────────────────────
   MetAgent — Start the scanner on the current tab
   Used by the toolbar popup's Home tab. Clicking the toolbar icon
   grants activeTab, so the popup may inject into a page that isn't
   in the manifest's list (any site showing a Solana address).
   ────────────────────────────────────────────────────────────── */

import { extApi, MSG } from "./protocol.js";

/** True when MetAgent's scanner already runs in the tab (it answers the ping). */
export async function scannerRunsIn(tabId) {
  if (tabId == null) return false;
  try {
    const res = await extApi.tabs.sendMessage(tabId, { type: MSG.PING });
    return !!res?.alive;
  } catch {
    return false;
  }
}

/**
 * Starts the scanner in the tab unless it runs there already.
 * @returns {Promise<{ ok: boolean, already?: boolean, error?: string }>}
 */
export async function injectScanner(tabId) {
  if (tabId == null) return { ok: false, error: "No tab" };
  if (await scannerRunsIn(tabId)) return { ok: true, already: true };
  try {
    // Same bundled file as the manifest's content script, so there is only one list to maintain.
    // Only the scripts: the windows load their own stylesheets inside the shadow root.
    const { js = [] } = extApi.runtime.getManifest().content_scripts?.[0] || {};
    await extApi.scripting.executeScript({ target: { tabId }, files: js });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message || "Could not start on this page" };
  }
}
