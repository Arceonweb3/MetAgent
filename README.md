# MetAgent — Meteora Pool Scanner

> **Version**: `v1.0.0-beta` (Beta)  
> ⚠️ **Disclaimer**: MetAgent is an independent community project. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, or connected to the Meteora team**.

A lightweight browser extension that automatically detects Solana token addresses across popular trading terminals and screeners, instantly surfacing the best Meteora liquidity pools for that token.

---

## ⚡ What It Does

- **Instant Auto-Detection**: Automatically detects Solana contract addresses from active URLs on DexScreener, Birdeye, GMGN, BullX, Photon, pump.fun, Solscan, Raydium, Jupiter, and Axiom.
- **Top Meteora Pools**: Displays top DLMM and DAMM v2 pools with live 24h Yield (Fees/TVL), 24h Fees, Volume, TVL, Base Fee, Bin Step, and direct 1-click **Trade** links.
- **Draggable & Dockable Window**: Drag the header to position the widget anywhere on your chart; coordinates persist across reloads and stay clamped within viewport bounds.
- **Customizable Terminal Hotkeys**: High-speed shortcuts for power users:
  - `Alt + M`: Expand / Collapse widget
  - `Alt + F`: Toggle Filter & Sort modal
  - `Alt + R`: Live refresh pool metrics
  - `Alt + H`: Toggle Recent Tokens drawer
  - `Alt + C`: Quick-copy top pool contract address
- **Interactive Settings & Shortcut Editor**: Click the keyboard hotkey button in the widget header to record any key combination with live conflict detection and 1-click reset to defaults.
- **Live Refresh & 30s Auto-Polling**: Header refresh trigger with smooth animation plus automatic 30-second silent updates while actively monitoring a token.
- **Recent Tokens Drawer**: Quick-access drawer displaying up to 3 previously scanned tokens (excluding the active token on screen) with clean zero side-scrolling for rapid switching across pairs.
- **Dynamic Filter & Sort**: Filter pools by pool type (DLMM / DAMM v2), multi-select bin steps, fee tiers, minimum volume, and fee yield thresholds.
- **Price Dislocation Alerts**: Automatically flags pools whose token price deviates from the market benchmark, preventing trading on displaced or out-of-range liquidity.
- **Ultra-Compact Overlay**: Unobtrusive floating widget designed for DEX chart screens with quick copy actions and collapsible frame.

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

*For unlisted sites, click the extension toolbar icon to manually trigger a scan.*

---

## 🏗️ Architecture

> 📖 **Developer Guide**: For detailed file breakdown, state schemas, and function index, see [CODEMAP.md](file:///Users/peer/MetAgent/CODEMAP.md).

```
MetAgent/
├── manifest.json       # Manifest V3 (Chromium + Firefox)
├── background.js       # Background proxy fetcher & API enrichment
├── content.js          # Widget mount & single-flight scan lifecycle
├── widget.css          # Master stylesheet (imports modular CSS)
├── CODEMAP.md          # Fast developer reference & architecture index
├── src/                # Modular JavaScript
│   ├── api.js          # URL extraction, pair normalization & filters
│   ├── cards.js        # Pool cards, bento metrics & warning banners
│   ├── formatters.js   # USD, fee rate, and price formatters
│   ├── modal.js        # Filter modal & interactive controls
│   ├── state.js        # Reactive filter and widget state
│   └── config.js       # Constants and brand assets
└── styles/             # Modular Stylesheets
    ├── widget.css      # Floating frame, header & base styles
    ├── cards.css       # Token bar, card layout & metric grid
    └── modal.css       # Filter & sort modal dialog
```

---

## 🛡️ Privacy & Permissions

- **100% Local**: No telemetry, analytics, or remote tracking.
- **Read-Only**: Fetches public pool data from DexScreener and Meteora Data APIs.
- **Minimal Permissions**: Requires only standard `activeTab` and `storage` permissions.

---

## ⚠️ Disclaimer

MetAgent is an independent community-developed open-source tool. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, sponsored by, or connected to the Meteora team or any of its subsidiaries**. The official Meteora website and documentation are accessible at [meteora.ag](https://meteora.ag).

Trading cryptocurrency and interacting with liquidity pools involves financial risk. Always do your own research (DYOR) and independently verify pool contract addresses, price ratios, and liquidity parameters before making transactions.

---

## 📜 License

Distributed under the MIT License. See [LICENSE](LICENSE) for more information.
