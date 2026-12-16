/* Shared UI helpers: logo, feedback labels, clipboard, tablist keyboard nav */

import { extApi } from "../shared/protocol.js";
import { flashStatusError } from "../widget/controls.js";

export const logoUrl = () => extApi.runtime.getURL("assets/icons/logos/default.png");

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

/** @param {string} text @param {{ el?: any, show?: any, ms?: number }} [options] */
export function copyText(text, { el, show, ms } = {}) {
  const fail = () => {
    flashStatusError("Could not copy to clipboard");
    return false;
  };
  if (!navigator.clipboard?.writeText) return Promise.resolve(fail());
  return navigator.clipboard.writeText(text).then(
    () => { if (el) flashLabel(el, show, ms); return true; },
    fail
  );
}

export function bindTablistKeys(tablist, getIds, getCurrentId, onSelect, focusId) {
  tablist.addEventListener("keydown", (e) => {
    const dirs = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    const ids = getIds();
    if (!ids.length) return;
    let next;
    if (e.key in dirs) next = ids[(Math.max(0, ids.indexOf(getCurrentId())) + dirs[e.key] + ids.length) % ids.length];
    else if (e.key === "Home") next = ids[0];
    else if (e.key === "End") next = ids[ids.length - 1];
    else return;
    e.preventDefault();
    onSelect(next);
    focusId?.(next);
  });
}
