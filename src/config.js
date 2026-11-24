/* ──────────────────────────────────────────────────────────────
   MetAgent — Configuration & Constants
   Ignore lists, price-gap thresholds, safe markup helpers
   (the cross-browser API, extApi, is in src/shared/protocol.js)
   ────────────────────────────────────────────────────────────── */

import { MINTS } from "./shared/pools.js";
import { PROGRAMS } from "./shared/solana.js";

export const IGNORE_ADDRESSES = new Set([
  "11111111111111111111111111111111", // System Program
  MINTS.WSOL,
  PROGRAMS.TOKEN,
  PROGRAMS.ATA,
  "SysvarRent111111111111111111111111111111111",
]);

export const IGNORE_ADDRESSES_LOWER = new Set([...IGNORE_ADDRESSES].map((a) => a.toLowerCase()));

export const IGNORE_EVM_ADDRESSES_LOWER = new Set([
  "0x0000000000000000000000000000000000000000", // Zero address
  "0x000000000000000000000000000000000000dead", // Burn address
  "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", // Sentinel native ETH in aggregators
  "0xca11bde05977b3631167028862be2a173976ca11", // Multicall3
]);

// Main window corners (Settings → General, src/widget/position.js). Order = reading order of the 2×2 picker.
export const WIDGET_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"];
export const DEFAULT_WIDGET_CORNER = "bottom-right";

// (TRUSTED_QUOTE_MINTS & TRUSTED_QUOTE_MINTS_LOWER live in src/shared/pools.js)

// Pool price vs. benchmark price gap thresholds (absolute %, strictly greater than)
export const PRICE_GAP_WARN_PCT = 10;     // level 1: warning (amber)
export const PRICE_GAP_CRITICAL_PCT = 20; // level 2: critical (red)

// "none" | "mild" (warning) | "severe" (critical)
export function priceGapLevel(gapPct) {
  if (gapPct == null || isNaN(gapPct)) return "none";
  // Round first so float noise (1.10 vs 1.00 = 10.000000000000009%) doesn't cross a threshold
  const abs = Math.round(Math.abs(gapPct) * 100) / 100;
  if (abs > PRICE_GAP_CRITICAL_PCT) return "severe";
  if (abs > PRICE_GAP_WARN_PCT) return "mild";
  return "none";
}

// ── Building markup safely ──
// Token names, symbols, addresses and URLs come from token creators and APIs: they must never become markup.

// Escapes text for innerHTML (prefer html`` below, which does it automatically)
export function escapeHtml(val) {
  if (val == null) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Markup that is safe to insert as is. Works wherever a string does (toString).
class SafeHtml {
  constructor(markup) { this.markup = markup; }
  toString() { return this.markup; }
}

const piece = (v) => {
  if (v == null || v === false) return "";
  if (v instanceof SafeHtml) return v.markup;
  if (Array.isArray(v)) return v.map(piece).join("");
  return escapeHtml(v);
};

// html`<b>${name}</b>`: every value is escaped, except nested html`` results (also in arrays)
// and rawHtml(). null/undefined/false insert nothing.
export const html = (strings, ...values) =>
  new SafeHtml(strings.reduce((out, str, i) => out + str + (i < values.length ? piece(values[i]) : ""), ""));

// Marks markup the extension wrote itself (an icon, a formatter's <span>) as safe. Never for page or API data.
export const rawHtml = (markup) => new SafeHtml(String(markup ?? ""));

// The one place that writes innerHTML. Takes only html`` / rawHtml() results, so a plain string
// (page or API data) can never become markup: passing one is a bug and throws.
export function setHtml(el, safe) {
  if (!(safe instanceof SafeHtml)) throw new TypeError("setHtml needs an html`` or rawHtml() result");
  el.innerHTML = safe.markup; // safe: only SafeHtml reaches this line
}

// Builds an element with DOM calls only. Text goes through textContent, so user or stored
// values (strategy names, imported files) can never become markup.
// { class, text, value, checked, onX: handler, other: attribute }; false/null/undefined props are skipped.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "value") el.value = value;
    else if (key === "checked") el.checked = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) if (child) el.append(child);
  return el;
}
