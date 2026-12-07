/* ──────────────────────────────────────────────────────────────
   MetAgent — Counts pools opened from MetAgent's own UI
   A left or middle click on a Meteora pool link inside the shadow
   root, or the "Open top pool" hotkey, tells the background once
   (MSG.STATS_POOL_OPEN → src/bg/stats.js). Create-pool links and
   the host page's own links don't count.
   ────────────────────────────────────────────────────────────── */

import { MSG, tell } from "../shared/protocol.js";
import { isMeteoraPoolUrl } from "../shared/pools.js";

export function notePoolOpen(url) {
  if (isMeteoraPoolUrl(url)) tell({ type: MSG.STATS_POOL_OPEN });
}

function onLinkClick(e) {
  if (e.type === "auxclick" && e.button !== 1) return; // only the middle button opens a link
  if (e.type === "click" && e.button !== 0) return;
  for (const el of e.composedPath()) {
    if (el instanceof HTMLAnchorElement) {
      notePoolOpen(el.href);
      return;
    }
  }
}

/** @param {ShadowRoot} root */
export function countPoolOpens(root) {
  root.addEventListener("click", onLinkClick, true);
  root.addEventListener("auxclick", onLinkClick, true);
}
