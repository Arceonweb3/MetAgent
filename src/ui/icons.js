/* ──────────────────────────────────────────────────────────────
   MetAgent — Icons (both content-script entries)
   One table for the icons several windows use. iconHtml() gives the
   markup for innerHTML templates, icon() the element for MetAgent.h,
   svg() any other fixed SVG as an element.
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
    // Settings navigation (Feather/Lucide outlines, MIT/ISC)
    // Three sliders: General
    sliders: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Keyboard: Hotkeys
    keyboard: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="2" y="5" width="20" height="14" rx="2" stroke="currentColor" stroke-width="{sw}"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8M10 13h4" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Bars of different height: DLMM bins
    bars: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 20V14M9 20V8M14 20V4M19 20V11M2 20h20" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Drop: DAMM v2 pool
    droplet: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M12 2.7l5.7 5.6a8 8 0 1 1-11.3 0z" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/>' },
    // Square with a plus: Create DLMM
    plusSquare: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="{sw}"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Circle with a plus: Create DAMM v2
    plusCircle: { viewBox: "0 0 24 24", sw: 1.8, body: '<circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="{sw}"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Trash can: delete a strategy row
    trash: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-12M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // Calendar: the wallet view's custom date range
    calendar: { viewBox: "0 0 24 24", sw: 2, body: '<rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" stroke-width="{sw}"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Circular arrow: refresh the wallet view (Feather "rotate-cw", MIT)
    refresh: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M23 4v6h-6M20.49 15a9 9 0 1 1-2.12-9.36L23 10" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // The checkbox tick in the filter window's chips
    tick: { viewBox: "0 0 12 12", sw: 2.2, body: '<path d="M2.5 6.5L4.5 8.5L9.5 3.5" class="metagent-tick-path" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  };

  // size in px; strokeWidth overrides the icon's default; className is a fixed class from a stylesheet
  MetAgent.iconHtml = function(name, { size = 12, strokeWidth, className } = {}) {
    const icon = ICONS[name];
    const body = icon.body.replaceAll("{sw}", String(strokeWidth ?? icon.sw));
    return MetAgent.rawHtml(`<svg width="${size}" height="${size}" viewBox="${icon.viewBox}" fill="none" aria-hidden="true"${className ? ` class="${className}"` : ""}>${body}</svg>`);
  };

  MetAgent.icon = (name, options) => MetAgent.svg(MetAgent.iconHtml(name, options));

  // An <svg> for a window built with MetAgent.h (document.createElement can't make SVG elements).
  // Takes fixed html`` / rawHtml() markup only, never page or API data.
  MetAgent.svg = function(markup) {
    const t = document.createElement("template");
    MetAgent.setHtml(t, markup);
    return t.content.firstElementChild;
  };
})();
