# Release Notes

## [v1.1.0-beta] - 2026-10-06

### 🚀 New Features
- **DLMM vs. DAMM v2 Pool Alert Selection**: When scheduling an alert for an unlaunched or newly created token, users can now choose between **DLMM**, **DAMM v2**, or **Both (Any)** directly on the card with live button feedback (`Notify me (DLMM)` / `Notify me (DAMM v2)` / `Notify me (Both)`).
- **Interactive Watchlist Target Cycling**: Manage active watched tokens in the Watchlist tab with colored pool target chips (`DLMM` in cyan, `DAMM v2` in orange, `Both` in purple). Tapping any chip cycles the alert target instantly (`Both` → `DLMM` → `DAMM v2` → `Both`) with real-time persistence.
- **Target-Aware Background Polling**: Background monitoring checks specifically for the chosen pool architecture (DLMM vs. DAMM v2) across Meteora Data APIs and DexScreener, ensuring users only receive notifications for the pool type they requested.
- **Reversible Alert Controls**: Added a 1-click `Remove alert` link directly on the empty state card, allowing instant alert cancellation without needing to open the Watchlist modal.

### ⚡ Improvements
- **Telegram & Watchlist Modal Layout Polish**: Standardized height, padding, and spacing across the Telegram Setup, Watchlist, and How-To Guide panes, eliminating awkward margins and stuck footers.
- **Dynamic Status Feedback**: Live status bar alerts confirm target updates (`Alert set to DLMM ✓`, `Alert set to DAMM v2 ✓`, `Alert set to Both ✓`).
- **Refined Empty States**: Informative empty state guides and streamlined auto-save indicators.

### 📚 Documentation
- Updated `README.md` and `CODEMAP.md` detailing the pool-type selection workflow, watchlist cycling, and notification architecture.
