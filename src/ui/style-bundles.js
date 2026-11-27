/* ──────────────────────────────────────────────────────────────
   MetAgent — Build-time CSS bundle placeholders
   scripts/build.js replaces this module at bundle time with the
   concatenated (unminified) CSS from UI_STYLES so content scripts
   can adopt stylesheets synchronously via adoptedStyleSheets with
   zero <link> requests. Empty strings here let unbundled unit-test
   sandboxes fall back cleanly without build plugins.
   ────────────────────────────────────────────────────────────── */

export const BASE_CSS = "";
export const SCANNER_CSS = "";
export const QUICKFILL_CSS = "";
