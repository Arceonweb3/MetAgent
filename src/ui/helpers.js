/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared UI helpers (content scripts)
   ────────────────────────────────────────────────────────────── */

import { extApi } from "../shared/protocol.js";
import { flashStatusError } from "../widget/status.js";

// Shows a short feedback label on an element ("Copied!", "Delivered ✓"), then restores it.
// `show` is the text to show, or a function that changes the element.
// The original content, class and inline style are saved only once, so a second click
// before the restore can't save the feedback label as the "original".
export function flashLabel(el, show, ms = 1400) {
  if (!el) return;
  if (el._metagentFlashTimer) clearTimeout(el._metagentFlashTimer);
  else el._metagentFlashOrig = {
    nodes: [...el.childNodes].map((node) => node.cloneNode(true)),
    className: el.getAttribute("class"),
    style: el.getAttribute("style"),
  };
  if (typeof show === "function") show(el);
  else el.textContent = show;
  el._metagentFlashTimer = setTimeout(() => {
    const orig = el._metagentFlashOrig;
    el.replaceChildren(...orig.nodes);
    if (orig.className == null) el.removeAttribute("class");
    else el.setAttribute("class", orig.className);
    if (orig.style == null) el.removeAttribute("style");
    else el.setAttribute("style", orig.style);
    el._metagentFlashTimer = null;
  }, ms);
}

/**
 * Copies text to the clipboard. On success, `el` (optional) shows `show` for `ms` (see flashLabel);
 * on failure the status pill flashes an error. Resolves to true when copied.
 * @param {string} text
 * @param {{ el?: any, show?: any, ms?: number }} [options]
 */
export function copyText(text, { el, show, ms } = {}) {
  const fail = () => {
    flashStatusError("Could not copy to clipboard");
    return false;
  };
  if (!navigator.clipboard?.writeText) return Promise.resolve(fail());
  return navigator.clipboard.writeText(text).then(
    () => {
      if (el) flashLabel(el, show, ms);
      return true;
    },
    fail
  );
}

// Extension version string for modal subtitles ("Settings · v1.4.0", "Alerts · v1.4.0")
export function versionLabel(prefix) {
  const manifest = extApi?.runtime?.getManifest?.();
  const version = manifest?.version_name || manifest?.version;
  return version ? `${prefix} · v${version}` : prefix;
}

// Arrow / Home / End keyboard navigation for vertical or horizontal ARIA tablists
export function bindTablistKeys(tablist, getIds, getCurrentId, onSelect, focusId) {
  tablist.addEventListener("keydown", (e) => {
    const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    const ids = getIds();
    if (!ids.length) return;
    let next;
    if (e.key in keys) {
      const i = Math.max(0, ids.indexOf(getCurrentId()));
      next = ids[(i + keys[e.key] + ids.length) % ids.length];
    } else if (e.key === "Home") {
      next = ids[0];
    } else if (e.key === "End") {
      next = ids[ids.length - 1];
    } else {
      return;
    }
    e.preventDefault();
    onSelect(next);
    focusId?.(next);
  });
}
