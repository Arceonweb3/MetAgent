/* ──────────────────────────────────────────────────────────────
   MetAgent — Stylesheet lists (cascade order)
   Shared by src/ui/shadow.js, scripts/build.js (Node ESM) and
   tests/structure.test.js, so keep free of browser / DOM code.
   base.css must stay first in every entry (enforced by tests).
   ────────────────────────────────────────────────────────────── */

export const UI_STYLES = Object.freeze({
  scanner: ["styles/base.css", "styles/widget.css", "styles/cards.css", "styles/cards/wallet.css", "styles/filter.css"],
  quickfill: ["styles/base.css", "styles/quickfill.css"],
});

export const POPUP_STYLES = Object.freeze([
  "styles/base.css",
  "styles/popup.css",
  "styles/portfolio.css",
  "styles/wallet-drawer.css",
  "styles/settings.css",
  "styles/notifications.css",
  "styles/account.css",
  "styles/discovery.css",
]);
