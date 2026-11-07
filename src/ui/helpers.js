/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared UI helpers (content scripts)
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Shows a short feedback label on an element ("Copied!", "Delivered ✓"), then restores it.
// `show` is the text to show, or a function that changes the element.
// The original markup and inline style are saved only once, so a second click
// before the restore can't save the feedback label as the "original".
MetAgent.flashLabel = function(el, show, ms = 1400) {
  if (!el) return;
  if (el._metagentFlashTimer) clearTimeout(el._metagentFlashTimer);
  else el._metagentFlashOrig = { html: el.innerHTML, style: el.getAttribute("style") };
  if (typeof show === "function") show(el);
  else el.textContent = show;
  el._metagentFlashTimer = setTimeout(() => {
    const orig = el._metagentFlashOrig;
    el.innerHTML = orig.html;
    if (orig.style == null) el.removeAttribute("style");
    else el.setAttribute("style", orig.style);
    el._metagentFlashTimer = null;
  }, ms);
};
