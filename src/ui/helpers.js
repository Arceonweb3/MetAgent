/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared UI helpers (content scripts)
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Shows a short feedback label on an element ("Copied!", "Delivered ✓"), then restores it.
// `show` is the text to show, or a function that changes the element.
// The original content, class and inline style are saved only once, so a second click
// before the restore can't save the feedback label as the "original".
MetAgent.flashLabel = function(el, show, ms = 1400) {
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
};

// Copies text to the clipboard. On success, `el` (optional) shows `show` for `ms` (see flashLabel);
// on failure the status pill flashes an error. Resolves to true when copied.
MetAgent.copyText = function(text, { el, show, ms } = {}) {
  return navigator.clipboard.writeText(text).then(
    () => {
      if (el) MetAgent.flashLabel(el, show, ms);
      return true;
    },
    () => {
      MetAgent.flashStatusError("Could not copy to clipboard");
      return false;
    }
  );
};
