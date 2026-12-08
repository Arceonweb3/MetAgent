/* ──────────────────────────────────────────────────────────────
   MetAgent — The mascot in the popup's Stats tab
   The animated poses from assets/design/mascot/ (src/popup/mascot-poses.js,
   generated). The pose tells what is going on: it waves when the
   tab comes on screen, then idles; it thinks while numbers take a
   while to load. The poses animate themselves and stand still with
   prefers-reduced-motion.
   ────────────────────────────────────────────────────────────── */

import { h } from "../config.js";
import { MASCOT_POSES } from "./mascot-poses.js";

const GREETING_MS = 4000;    // two waves
const THINK_AFTER_MS = 300;  // a faster load never shows the thinking pose (no flicker)

/** @param {keyof typeof MASCOT_POSES} pose @returns {Element} */
function render(pose) {
  const doc = new DOMParser().parseFromString(MASCOT_POSES[pose], "image/svg+xml");
  return document.importNode(doc.documentElement, true);
}

/**
 * The Stats mascot: waves on arrival, then idles; `loading()` marks a load as started and returns
 * the function that ends it. A newer load replaces an older one, so only the newest one's end counts.
 * @returns {{ el: HTMLElement, loading: () => () => void }}
 */
export function statsMascot() {
  const el = h("div", { class: "metagent-stats-mascot" });
  let shown = "";
  let greeting = true;
  let thinking = false;
  let load = 0;
  let thinkTimer = 0;

  function show() {
    const pose = thinking ? "think" : greeting ? "wave" : "idle";
    if (pose === shown) return;
    shown = pose;
    el.replaceChildren(render(pose));
  }

  setTimeout(() => { greeting = false; show(); }, GREETING_MS);
  show();

  function loading() {
    const mine = ++load;
    clearTimeout(thinkTimer);
    thinkTimer = setTimeout(() => {
      if (mine !== load) return;
      thinking = true;
      show();
    }, THINK_AFTER_MS);
    return () => {
      if (mine !== load) return;
      clearTimeout(thinkTimer);
      thinking = false;
      show();
    };
  }

  return { el, loading };
}
