/* ──────────────────────────────────────────────────────────────
   MetAgent — Shadow-root stylesheet lists (cascade order)
   Shared by src/ui/shadow.js and scripts/build.js (Node ESM), so
   keep free of browser / DOM code. base.css must stay first in
   every entry (enforced by tests/structure.test.js).
   ────────────────────────────────────────────────────────────── */

export const UI_STYLES = Object.freeze({
  scanner: [
    "styles/base.css", "styles/widget.css",
    "styles/cards/token-bar.css", "styles/cards/pool-card.css", "styles/cards/states.css",
    "styles/cards/rug.css", "styles/cards/emphasis.css", "styles/cards/wallet.css",
    "styles/filter.css",
    "styles/settings/shell.css", "styles/settings/forms.css", "styles/settings/hotkeys.css", "styles/settings/narrow.css",
    "styles/notifications/frame.css", "styles/notifications/channels.css", "styles/notifications/watchlist.css",
    "styles/planner.css",
  ],
  quickfill: ["styles/base.css", "styles/quickfill.css"],
});
