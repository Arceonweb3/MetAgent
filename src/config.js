/* ──────────────────────────────────────────────────────────────
   MetAgent — Configuration & Constants
   Brand assets, regex patterns, ignore lists, and cross-browser API
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Cross-browser extension API
MetAgent.extApi = typeof browser !== "undefined" ? browser : (typeof chrome !== "undefined" ? chrome : null);

// High-res MetAgent mascot brand mark
MetAgent.METAGENT_LOGO_BASE64 = "data:image/png;base64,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";

// Base58 alphabet (no 0, O, I, l)
MetAgent.SOL_ADDR_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

MetAgent.IGNORE_ADDRESSES = new Set([
  "11111111111111111111111111111111",
  "So11111111111111111111111111111111111111112",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "SysvarRent111111111111111111111111111111111",
]);

// (TRUSTED_QUOTE_MINTS & TRUSTED_QUOTE_MINTS_LOWER live in src/shared/pools.js)

// Pool price vs. benchmark price gap thresholds (absolute %, strictly greater than)
MetAgent.PRICE_GAP_WARN_PCT = 10;     // level 1: warning (amber)
MetAgent.PRICE_GAP_CRITICAL_PCT = 20; // level 2: critical (red)

// "none" | "mild" (warning) | "severe" (critical)
MetAgent.priceGapLevel = function(gapPct) {
  if (gapPct == null || isNaN(gapPct)) return "none";
  // Round first so float noise (1.10 vs 1.00 = 10.000000000000009%) doesn't cross a threshold
  const abs = Math.round(Math.abs(gapPct) * 100) / 100;
  if (abs > MetAgent.PRICE_GAP_CRITICAL_PCT) return "severe";
  if (abs > MetAgent.PRICE_GAP_WARN_PCT) return "mild";
  return "none";
};

// Builds an element with DOM calls only. Text goes through textContent, so user or stored
// values (strategy names, imported files) can never become markup.
// { class, text, value, checked, onX: handler, other: attribute }; false/null/undefined props are skipped.
MetAgent.h = function(tag, props, ...children) {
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
};

// Gear outline (Feather "settings" icon, MIT), viewBox 0 0 24 24, drawn with a circle r=3 at 12,12.
// Used by the header Settings button and the Settings window badge.
MetAgent.GEAR_ICON_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";
