/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup toast: a short message that slides down from
   the top of the popup, floats over the content for a moment and
   slides away again ("Address copied"). Only one at a time: a new
   message replaces the one showing and restarts its timer.
   Also: copyAddress(), the popup's one way to copy a wallet address,
   so the Portfolio top bar and the wallet drawer give the same
   feedback. Look: styles/toast.css.
   ────────────────────────────────────────────────────────────── */

import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";

const TOAST_ID = "metagent-toast";
const TOAST_MS = 1800;
const LEAVE_MS = 220; // the slide-out (styles/toast.css)

let hideTimer = 0;
let removeTimer = 0;

const host = () => /** @type {HTMLElement} */ ($("metagent-popup") || document.body);

/**
 * Shows `text` as a toast for `ms`.
 * @param {string} text
 * @param {{ tone?: "ok" | "error", ms?: number }} [options]
 */
function showToast(text, { tone = "ok", ms = TOAST_MS } = {}) {
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  let el = document.getElementById(TOAST_ID);
  if (!el) {
    el = /** @type {HTMLElement} */ (h("div", { id: TOAST_ID, class: "metagent-toast", role: "status", "aria-live": "polite" }));
    host().append(el);
  }
  el.dataset.tone = tone;
  el.replaceChildren(
    h("span", { class: "metagent-toast-icon", "aria-hidden": "true" }, icon(tone === "error" ? "close" : "check", { size: 14 })),
    h("span", { class: "metagent-toast-text", text }),
  );
  const toast = el;
  // Next frame, so a fresh toast starts above the edge and slides in
  requestAnimationFrame(() => toast.classList.add("is-shown"));
  hideTimer = setTimeout(() => {
    toast.classList.remove("is-shown");
    removeTimer = setTimeout(() => toast.remove(), LEAVE_MS);
  }, ms);
}

/**
 * Copies a wallet address and says so in a toast. Resolves to true when copied.
 * @param {string} address
 */
export async function copyAddress(address) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(address);
    ok = true;
  } catch {
    // Older pages without the async clipboard: a hidden field and the copy command
    const field = h("textarea", { class: "metagent-toast-copy-field", "aria-hidden": "true" });
    field.value = address;
    host().append(field);
    field.select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    field.remove();
  }
  showToast(ok ? "Address copied" : "Could not copy the address", { tone: ok ? "ok" : "error" });
  return ok;
}
