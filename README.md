# MetAgent — Meteora Pool Scanner

[![Discord](https://img.shields.io/badge/Discord-Join%20Support-5865F2?style=flat&logo=discord&logoColor=white)](https://discord.gg/FH5gyR6m7)

> **Version**: `v1.4.0-beta` (in development; latest stable: `v1.3.4`)  
> ⚠️ **Disclaimer**: MetAgent is an independent community project. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, or connected to the Meteora team**.

A lightweight browser extension that automatically detects Solana token addresses across popular trading terminals and screeners, instantly surfacing the best Meteora liquidity pools for that token.

---

## ⚡ What It Does

- **Instant Auto-Detection**: Automatically detects Solana contract addresses from active URLs on DexScreener, Birdeye, GMGN, BullX, Photon, pump.fun, Solscan, Raydium, Jupiter, Axiom, FOMO, and Titan.
- **Top Meteora Pools**: Displays top DLMM and DAMM v2 pools with live 24h Yield (Fees/TVL), 24h Fees, Volume, TVL, Base Fee, Bin Step, and direct 1-click **Trade** links.
- **DLMM vs. DAMM v2 Alert Choice**: When scheduling an alert for an unlaunched or newly created token, choose between **DLMM**, **DAMM v2**, or **Both (Any)** directly on the card with live button feedback (`Notify me (DLMM)` / `Notify me (DAMM v2)` / `Notify me (Both)`).
- **Interactive Watchlist Target Cycling**: Manage active watched tokens in the Watchlist tab with colored pool target chips (`DLMM` in cyan, `DAMM v2` in orange, `Both` in purple). Tapping any chip cycles the alert target instantly (`Both` → `DLMM` → `DAMM v2` → `Both`) with real-time persistence.
- **Target-Aware Background Polling**: Background monitoring checks specifically for the chosen pool architecture (DLMM vs DAMM v2) across Meteora Data APIs and DexScreener, sending alerts to Telegram and browser tabs only when the target pool type goes live.
- **Reversible Notification Scheduling**: Cancel or switch alerts on the fly via the 1-click `Remove alert` link on empty states or manage/clear from the Watchlist tab.
- **Customizable Terminal Hotkeys**: High-speed shortcuts for power users:
  - `Alt + M`: Expand / Collapse widget (the only way to collapse; there is no collapse button)
  - `Alt + S`: Open Settings
  - `Alt + F`: Toggle Filter & Sort modal
  - `Alt + C`: Quick-copy top pool contract address
- **Settings Window**: The gear button in the widget header (or `Alt + S`) opens one large window for all settings: Quick Fill strategies for every Meteora page, wallet address, backup export/import, and every hotkey (main window and strategies) with live conflict detection and 1-click reset to defaults.
- **Colour Presets**: Settings → General has 7 colour presets (Default, Amethyst, Blaze, Candy, Jungle, Crimson, Midnight). The choice applies right away to every MetAgent window in all tabs, including the strategy window on Meteora, and is part of the backup file.
- **Live Refresh & 1.5s Auto-Polling**: Silent real-time updates every 1.5 seconds while the widget is open and the tab is visible (slower after errors).
- **Direct-to-Phone Telegram Alerts**: Instant push notifications sent straight to your Telegram bot with Markdown formatting, pool links, and 1-click setup verification.
- **Dynamic Filter & Sort**: Filter pools by pool type (DLMM / DAMM v2), multi-select bin steps, fee tiers, minimum volume, and fee yield thresholds.
- **Scam & Quote Token Guard**: Toggle **Verified Quotes Only** to restrict pools exclusively to authentic SOL, WSOL, USDC, USDT, and verified major assets, filtering out fake spoofed tokens and exotic pairs.
- **Price Dislocation Alerts**: Automatically flags pools whose token price deviates from the market benchmark, preventing trading on displaced or out-of-range liquidity.
- **Ultra-Compact Overlay**: Unobtrusive floating widget designed for DEX chart screens with quick copy actions and collapsible frame.
- **Quick Fill on Meteora**: A collapsed window on Meteora pool and Standard create pages. Hotkeys (`Alt + 1` to `Alt + 5` by default) fill the form from saved strategies: 5 for DLMM positions, a balance % for DAMM v2 positions (also on page load), and 3 each for DLMM and DAMM v2 pool creation. **It only fills the form. It never submits, and your wallet still has to confirm.** The window on Meteora only runs strategies: you edit them in the Settings window of the main window, and open Meteora tabs pick up changes right away. Strategies stay in your browser, with export and import for backups.

> ℹ️ **Supported Architectures**: MetAgent exclusively surfaces **DLMM** (Dynamic Liquidity Market Maker) and **DAMM v2** (Constant-Product AMM) pools. Legacy DAMM v1 pools are completely excluded.

---

## 🚀 Installation

### Chrome / Brave / Edge
1. Open `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top-right)
3. Click **Load unpacked** and select the `MetAgent` directory

### Firefox
1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on…**
3. Select the `manifest.json` file inside the `MetAgent` directory

---

## 🌐 Supported Sites

MetAgent automatically detects tokens and mounts on:

- **DexScreener** (`dexscreener.com/solana/*`)
- **Birdeye** (`birdeye.so/token/*`)
- **GMGN** (`gmgn.ai/sol/token/*`)
- **BullX** (`bullx.io/*`)
- **Photon** (`photon-sol.tinyastro.io/*`)
- **pump.fun** (`pump.fun/*`)
- **Axiom** (`axiom.trade/t/*`)
- **Jupiter** (`jup.ag/*`)
- **Raydium** (`raydium.io/*`)
- **Solscan** (`solscan.io/token/*`)
- **FOMO** (`fomo.family/tokens/solana/*`, referral params ignored)
- **Titan** (`titan.exchange/pro?...&<mint>`)

*For unlisted sites, click the extension toolbar icon to manually trigger a scan.*

---

## 🏗️ Architecture

> 📖 **Developer Guide**: For detailed file breakdown, state schemas, and function index, see [CODEMAP.md](CODEMAP.md).

```
MetAgent/
├── manifest.json          # Manifest V3 (Chromium + Firefox)
├── background.js          # Background: message router, toolbar click, alert alarm
├── content.js             # Main window bootstrap: starts the widget, scan & listeners
├── content-quickfill.js   # Quick Fill entry point (meteora.ag: app. and www.)
├── CODEMAP.md             # Fast developer reference & architecture index
├── design/                # Source artwork (not packaged)
├── src/                   # Modular JavaScript
│   ├── shared/            # Loaded by the background and the pages
│   │   ├── protocol.js    # Message names, storage keys, browser API adapter
│   │   ├── pools.js       # Pool classification, trusted quotes & URLs
│   │   ├── rugcheck.js    # Stage 1 anti-rug safety engine
│   │   ├── solana.js      # Address checks, token accounts & exact amount math
│   │   ├── hotkey.js      # Hotkey labels, matching & conflicts
│   │   └── store.js       # Stored settings: queued updates, live changes
│   ├── bg/                # Background only
│   │   ├── http.js        # Requests, timeouts, rate-limit pause, Solana RPC
│   │   ├── cache.js       # Caches & the session mirror
│   │   ├── tabs.js        # Messages to tabs
│   │   ├── parse.js       # Reading DexScreener & Meteora API answers
│   │   ├── pools.js       # Scanning a token's pools
│   │   ├── alerts.js      # Watchlist alerts & Telegram
│   │   └── quickfill.js   # Wallet balance & pool tokens for Quick Fill
│   ├── quickfill/         # Quick Fill on Meteora pages
│   │   ├── validate.js    # Rules, input validation, form fields, settings & backups
│   │   ├── store.js       # The Quick Fill settings store
│   │   ├── selectors.js   # Meteora page lookups & the guarded click
│   │   ├── fill.js        # Step-by-step form fill runner
│   │   ├── widget.js      # Strategy window (runs strategies, no settings)
│   │   └── hotkeys.js     # Strategy hotkey handling
│   ├── ui/                # Shared UI building blocks
│   │   ├── icons.js       # Icons
│   │   ├── helpers.js     # Feedback labels & copy to clipboard
│   │   └── window.js      # Centred windows: focus, keyboard, open/close
│   ├── scan/
│   │   └── controller.js  # Scan, live refresh, results & collapse
│   ├── runtime/
│   │   └── listeners.js   # Background messages & storage changes
│   ├── widget/            # The main window
│   │   ├── shell.js       # Window frame & header
│   │   ├── status.js      # Status pill, loading skeleton, filter dot
│   │   ├── position.js    # Saved position, kept inside the screen
│   │   ├── hotkey-store.js # Loads & saves the main window hotkeys
│   │   └── hotkeys.js     # Hotkey dispatcher
│   ├── api.js             # URL extraction, pair normalization & filters
│   ├── cards.js           # Pool cards, bento metrics & safety banners
│   ├── formatters.js      # USD, fee rate, percentage & address formatters
│   ├── modal.js           # Filter window & interactive controls
│   ├── settings/          # Settings window (gear button)
│   │   ├── window.js      # Shell, navigation, open/close
│   │   ├── backup.js      # Backup file export & import
│   │   ├── general.js     # Colours, wallet & backup
│   │   ├── strategies.js  # Strategy editors & DAMM v2 options
│   │   └── hotkeys.js     # All hotkeys & the key recorder
│   ├── state.js           # In-memory filter and window state
│   ├── config.js          # Constants & safe markup helpers
│   ├── logos.js           # Logo images per colour preset
│   ├── theme.js           # Colour presets for all windows
│   └── notifications/     # Telegram Alerts & Watchlist
│       ├── modal.js       # Alerts window markup, tabs & lifecycle
│       ├── storage.js     # Telegram settings & watchlist storage
│       └── watchlist.js   # Watchlist rows & alert targets
├── styles/                # Modular Stylesheets
│   ├── base.css           # Colour tokens, reset & parts all windows share
│   ├── widget.css         # Main window frame, header & status
│   ├── cards.css          # Token bar, card layout & metric grid
│   ├── modal.css          # Filter window
│   ├── settings.css       # Settings window layout & hotkey rows
│   ├── notifications.css  # Notifications & watchlist modal dialog
│   └── quickfill.css      # Quick Fill window on Meteora pages
└── tests/                 # node:test suites (npm test)
```

---

## 🧪 Development

No build step is needed. To run the unit tests (Node.js 22+, no dependencies):

```bash
npm test
```

---

## 💬 Community & Support

Need assistance, want to report an issue, or have feature ideas? Join our Discord server:

- **Discord Support Channel**: [discord.gg/FH5gyR6m7](https://discord.gg/FH5gyR6m7)

---

## 🛡️ Privacy & Permissions

- **100% Local**: No telemetry, analytics, or remote tracking.
- **Read-Only**: Fetches public pool data from DexScreener and Meteora Data APIs, plus mint info from public Solana RPCs. Only token and pool addresses are sent.
- **Quick Fill Wallet**: If you add your **public** wallet address, it is stored only in your browser. To read your balance, your token account addresses (calculated from your wallet and the token) are sent to public Solana RPCs, which could link them to your IP address. Never enter a private key: MetAgent refuses anything shaped like one, and it never needs one.
- **Minimal Permissions**: `activeTab`, `storage`, `scripting` (manual injection when you click the toolbar icon) and `alarms` (background pool-alert checks).

---

## ⚠️ Disclaimer

MetAgent is an independent community-developed open-source tool. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, sponsored by, or connected to the Meteora team or any of its subsidiaries**. The official Meteora website and documentation are accessible at [meteora.ag](https://meteora.ag).

Trading cryptocurrency and interacting with liquidity pools involves financial risk. Always do your own research (DYOR) and independently verify pool contract addresses, price ratios, and liquidity parameters before making transactions.

---

## 📜 License

Distributed under the MIT License. See [LICENSE](LICENSE) for more information.
