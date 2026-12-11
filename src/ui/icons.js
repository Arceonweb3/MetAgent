/* ──────────────────────────────────────────────────────────────
   MetAgent — Icons (both content-script entries)
   One table for the icons several windows use. iconHtml() gives the
   markup for html`` templates, icon() the element for h(),
   svg() any other fixed SVG as an element.
   Only static markup and numbers go in, so the template is safe.
   ────────────────────────────────────────────────────────────── */

import { rawHtml, setHtml } from "../config.js";

// Gear outline: Feather "settings" icon (MIT)
const GEAR = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";
// Telegram and Discord marks (alerts nav, headings, test buttons)
const TG_PATH = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z";
const DC_PATH = "M20.317 4.37a19.791 19.791 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 00.031.057 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 01.078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.299 12.299 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.839 19.839 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";

// `{sw}` is the stroke width; `fill` defaults to "none"
const ICONS = {
  close: { viewBox: "0 0 10 10", sw: 1.6, body: '<path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  filter: { viewBox: "0 0 14 14", sw: 1.4, body: '<path d="M2 3.5h10M3.5 7h7M5.5 10.5h3" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  gear: { viewBox: "0 0 24 24", sw: 2, body: `<path d="${GEAR}" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="{sw}"/>` },
  bell: { viewBox: "0 0 16 16", sw: 1.5, body: '<path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/>' },
  bellOutline: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.73 21a2 2 0 0 1-3.46 0" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  check: { viewBox: "0 0 16 16", sw: 1.8, body: '<path d="M13.5 4.5L6.5 11.5L3 8" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  // Two overlapping sheets (copy an address)
  copy: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"></path>' },
  // Alerts window: Telegram, Discord, Watchlist clock, guide link arrow, masked token eye
  telegram: { viewBox: "0 0 24 24", sw: 0, fill: "currentColor", body: `<path d="${TG_PATH}"/>` },
  discord: { viewBox: "0 0 24 24", sw: 0, fill: "currentColor", body: `<path d="${DC_PATH}"/>` },
  clock: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  arrowUpRight: { viewBox: "0 0 10 10", sw: 1.6, body: '<path d="M2 8L8 2M8 2H3.5M8 2V6.5" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  eye: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  // Pool cards & empty state
  rugShield: { viewBox: "0 0 20 20", sw: 1.5, body: '<path d="M10 2L2.5 5.4V9.8C2.5 14.35 5.7 18.45 10 19.5C14.3 18.45 17.5 14.35 17.5 9.8V5.4L10 2Z" class="metagent-rug-gate-shield" stroke-width="{sw}"/><path d="M10 6.5V10.8" class="metagent-rug-gate-mark" stroke-width="1.6" stroke-linecap="round"/><circle cx="10" cy="13.8" r="0.95" class="metagent-rug-gate-dot"/>' },
  warnTriangle: { viewBox: "0 0 16 16", sw: 0, fill: "currentColor", body: '<path d="M8 1L1 14h14L8 1zm0 3.5l4.5 8.5H3.5L8 4.5zM7.25 7h1.5v3h-1.5V7zm0 4h1.5v1.5h-1.5V11z"/>' },
  emptyCircle: { viewBox: "0 0 32 32", sw: 1.5, body: '<circle cx="16" cy="16" r="12" stroke="currentColor" stroke-width="{sw}" stroke-dasharray="4 3"/><path d="M12 20L20 12M12 12L20 20" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  // Settings navigation (Feather/Lucide outlines, MIT/ISC)
  // Three sliders: General
  sliders: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  // Toolbar popup navigation (Lucide outlines, ISC): Home and Account
  home: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  // Chevrons: popup Back button and list rows
  chevronLeft: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  chevronDown: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  pencil: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  // Two opposite arrows: flip a price (X per Y ⇆ Y per X)
  swap: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  // Three dots stacked: a row's options menu
  moreVertical: { viewBox: "0 0 24 24", sw: 0, fill: "currentColor", body: '<circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>' },
  chevronRight: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  user: { viewBox: "0 0 24 24", sw: 1.8, body: '<circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="{sw}"/><path d="M4 21a8 8 0 0 1 16 0" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  // Toolbar popup nav (picked 11 Dec 2026): compass = Discovery, sliders = Settings (set D),
  // userSquare = Account (set E: head and shoulders in a rounded square)
  compass: { viewBox: "0 0 24 24", sw: 1.8, body: '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="{sw}"/><path d="M15.5 8.5l-2 5-5 2 2-5z" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  sliders: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/><circle cx="15" cy="6" r="2" stroke="currentColor" stroke-width="{sw}"/><circle cx="9" cy="12" r="2" stroke="currentColor" stroke-width="{sw}"/><circle cx="17" cy="18" r="2" stroke="currentColor" stroke-width="{sw}"/>' },
  userSquare: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="3.5" y="3.5" width="17" height="17" rx="5.5" stroke="currentColor" stroke-width="{sw}"/><circle cx="12" cy="10" r="2.8" stroke="currentColor" stroke-width="{sw}"/><path d="M7.4 17.6a5 5 0 0 1 9.2 0" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  // Key: the account key (Account tab)
  key: { viewBox: "0 0 24 24", sw: 1.8, body: '<circle cx="8" cy="15" r="4" stroke="currentColor" stroke-width="{sw}"/><path d="M10.8 12.2L20 3M16 7l3 3M18 5l2 2" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
  // Laptop: devices using the account
  laptop: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="4" y="5" width="16" height="11" rx="1.5" stroke="currentColor" stroke-width="{sw}"/><path d="M2 19h20" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  // Keyboard: Hotkeys
  keyboard: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="2" y="5" width="20" height="14" rx="2" stroke="currentColor" stroke-width="{sw}"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8M10 13h4" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  // Bars of different height: DLMM bins
  bars: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 20V14M9 20V8M14 20V4M19 20V11M2 20h20" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
  // Drop: DAMM v2 pool
  // Wallet with a clasp: the popup's Portfolio tab
  wallet: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5z" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="16" cy="13.5" r="1.2" fill="currentColor"/>' },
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

/**
 * size in px; strokeWidth overrides the icon's default; className is a fixed class from a stylesheet
 * @param {string} name
 * @param {{ size?: number, strokeWidth?: number, className?: string }} [options]
 */
export function iconHtml(name, { size = 12, strokeWidth, className } = {}) {
  const item = ICONS[name];
  const body = item.body.replaceAll("{sw}", String(strokeWidth ?? item.sw));
  const fill = item.fill || "none";
  return rawHtml(`<svg width="${size}" height="${size}" viewBox="${item.viewBox}" fill="${fill}" aria-hidden="true"${className ? ` class="${className}"` : ""}>${body}</svg>`);
}

// An <svg> for a window built with h() (document.createElement can't make SVG elements).
// Takes fixed html`` / rawHtml() markup only, never page or API data.
export function svg(markup) {
  const t = document.createElement("template");
  setHtml(t, markup);
  return t.content.firstElementChild;
}

/**
 * @param {string} name
 * @param {{ size?: number, strokeWidth?: number, className?: string }} [options]
 */
export const icon = (name, options) => svg(iconHtml(name, options));
