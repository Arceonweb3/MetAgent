/* ──────────────────────────────────────────────────────────────
   MetAgent — Icons (both content-script entries)
   One table for the icons several windows use. iconHtml() gives the
   markup for innerHTML templates, icon() the element for MetAgent.h.
   Only static markup and numbers go in, so the template is safe.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  // Gear outline: Feather "settings" icon (MIT)
  const GEAR = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

  // `{sw}` is the stroke width
  const ICONS = {
    close: { viewBox: "0 0 10 10", sw: 1.6, body: '<path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    gear: { viewBox: "0 0 24 24", sw: 2, body: `<path d="${GEAR}" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="{sw}"/>` },
    bell: { viewBox: "0 0 16 16", sw: 1.5, body: '<path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/>' },
    check: { viewBox: "0 0 16 16", sw: 1.8, body: '<path d="M13.5 4.5L6.5 11.5L3 8" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // Two overlapping sheets (copy an address)
    copy: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"></path>' },
    // The checkbox tick in the filter window's chips
    tick: { viewBox: "0 0 12 12", sw: 2.2, body: '<path d="M2.5 6.5L4.5 8.5L9.5 3.5" style="stroke: var(--metagent-tertiary-soft, #FFA066)" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  };

  // size in px; strokeWidth overrides the icon's default; style is a fixed inline style string
  MetAgent.iconHtml = function(name, { size = 12, strokeWidth, style } = {}) {
    const icon = ICONS[name];
    const body = icon.body.replaceAll("{sw}", String(strokeWidth ?? icon.sw));
    return MetAgent.rawHtml(`<svg width="${size}" height="${size}" viewBox="${icon.viewBox}" fill="none" aria-hidden="true"${style ? ` style="${style}"` : ""}>${body}</svg>`);
  };

  MetAgent.icon = function(name, options) {
    const t = document.createElement("template");
    t.innerHTML = MetAgent.iconHtml(name, options);
    return t.content.firstElementChild;
  };
})();
