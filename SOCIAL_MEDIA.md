# Social Media Announcements

## [v1.1.0-beta] - 2026-10-06

### LinkedIn
Excited to share the release of MetAgent v1.1.0-beta! 🚀

For decentralized finance traders monitoring Solana liquidity on Meteora, pool architectures matter. Whether trading through concentrated liquidity DLMM bins or dynamic AMM v2 curves, speed and precision are paramount.

In this update, we have introduced architecture-specific notifications:
• Choose between DLMM, DAMM v2, or Both directly when tracking new token launches.
• Real-time Watchlist cycling to adjust target pool types on the fly.
• Intelligent background monitoring that respects pool architecture filters.
• Refined UI across all notification and setup views for a seamless terminal experience.

MetAgent remains completely open source, privacy-focused, and local-first with zero tracking.

Explore the release on GitHub: https://github.com/Arceonweb3/MetAgent

#Solana #DeFi #Meteora #CryptoTrading #OpenSource #Web3 #BrowserExtension

### Reddit
**Title:** MetAgent v1.1.0-beta: Meteora pool scanner now supports DLMM vs DAMM v2 targeted alerts

Hey r/solana and r/webdev,

We just released v1.1.0-beta of **MetAgent**, the open-source browser extension that auto-detects Solana token addresses on screeners (DexScreener, Birdeye, GMGN, etc.) and surfaces active Meteora pools.

**What's new in v1.1.0-beta:**
- **Targeted Pool Alerts**: When a token doesn't have a Meteora pool yet, you can now specify whether you want an alert for **DLMM**, **DAMM v2**, or **Both**.
- **Interactive Watchlist**: Cycle alert targets (`Both` → `DLMM` → `DAMM v2`) directly within the Watchlist pane.
- **Target-Aware Background Polling**: Background alarms and Telegram notifications filter strictly based on your selected pool architecture.
- **UI Refinements**: Standardized spacing, clean modal geometries, and a 1-click "Remove alert" link.

**Technical details:**
- Pure Vanilla JS & CSS (no framework bloat).
- Manifest V3 architecture with local-only storage (`chrome.storage.local`): your settings and Telegram token are never synced to a cloud account and move between browsers through a backup file you export yourself.
- Direct integration with Meteora Data APIs and DexScreener fallback.
- 100% open source under MIT License.

Check out the code and installation instructions on GitHub:
https://github.com/Arceonweb3/MetAgent

Feedback and contributions welcome!

### X (Twitter)
MetAgent v1.1.0-beta is live! 🚨

Now choose between DLMM and DAMM v2 alerts when tracking new @MeteoraAG pool launches:
⚡ DLMM, DAMM v2, or Both pool alerts
⚡ Interactive Watchlist target switching
⚡ Target-aware Telegram notifications
⚡ Polished UI

Get it on GitHub:
https://github.com/Arceonweb3/MetAgent
