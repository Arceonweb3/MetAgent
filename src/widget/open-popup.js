/* ──────────────────────────────────────────────────────────────
   MetAgent — Open the toolbar popup from the page
   Settings and Alerts live in the toolbar popup. The gear and bell
   buttons and their hotkeys ask the background to open it on the
   right tab (src/background.js, MSG.OPEN_POPUP).
   ────────────────────────────────────────────────────────────── */

import { MSG, tell } from "../shared/protocol.js";

/**
 * @param {"stats" | "alerts" | "settings" | "account"} tab
 * @param {string} [section] a section inside that tab, e.g. "watchlist" or "hotkeys"
 */
export function openPopup(tab, section) {
  tell({ type: MSG.OPEN_POPUP, tab, section });
}
