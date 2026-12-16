// Configuration, constants & safe markup helpers
import { MINTS } from "./shared/pools.js";
import { PROGRAMS } from "./shared/solana.js";

export const IGNORE_ADDRESSES = new Set([
  "11111111111111111111111111111111",
  MINTS.WSOL,
  PROGRAMS.TOKEN,
  PROGRAMS.ATA,
  "SysvarRent111111111111111111111111111111111",
]);
export const IGNORE_ADDRESSES_LOWER = new Set([...IGNORE_ADDRESSES].map((a) => a.toLowerCase()));

export const WIDGET_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"];
export const DEFAULT_WIDGET_CORNER = "bottom-right";

export const PRICE_GAP_WARN_PCT = 10;
export const PRICE_GAP_CRITICAL_PCT = 20;

export function priceGapLevel(gapPct) {
  if (gapPct == null || isNaN(gapPct)) return "none";
  // Round first so float noise (e.g. 10.000000000000009%) doesn't cross a threshold
  const abs = Math.round(Math.abs(gapPct) * 100) / 100;
  if (abs > PRICE_GAP_CRITICAL_PCT) return "severe";
  return abs > PRICE_GAP_WARN_PCT ? "mild" : "none";
}

const HTML_ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(val) {
  return val == null ? "" : String(val).replace(/[&<>"']/g, (c) => HTML_ESC[c]);
}

class SafeHtml {
  constructor(markup) { this.markup = markup; }
  toString() { return this.markup; }
}

const piece = (v) => {
  if (v == null || v === false) return "";
  if (v instanceof SafeHtml) return v.markup;
  return Array.isArray(v) ? v.map(piece).join("") : escapeHtml(v);
};

export const html = (strings, ...values) =>
  new SafeHtml(strings.reduce((out, str, i) => out + str + (i < values.length ? piece(values[i]) : ""), ""));

export const rawHtml = (markup) => new SafeHtml(String(markup ?? ""));

export function setHtml(el, safe) {
  if (!(safe instanceof SafeHtml)) throw new TypeError("setHtml needs an html`` or rawHtml() result");
  el.innerHTML = safe.markup; // safe: only SafeHtml reaches this line
}

/**
 * @param {string} tag
 * @param {Record<string, any> | null} [props]
 * @param {...any} children
 * @returns {any}
 */
export function h(tag, props, ...children) {
  /** @type {any} */
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const child of children.flat()) if (child) el.append(child);
  return el;
}
