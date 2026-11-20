# MetAgent — Meteora Pool Scanner

[![Discord](https://img.shields.io/badge/Discord-Join%20Support-5865F2?style=flat&logo=discord&logoColor=white)](https://discord.gg/FH5gyR6m7)

> **Version**: `v1.5.0-dev` (in development — latest stable release: [v1.4.0](https://github.com/Arceonweb3/MetAgent/releases/latest))  
> ⚠️ **Disclaimer**: MetAgent is an independent community project. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, or connected to the Meteora team**.

A browser extension (Chromium + Firefox) that reads the Solana token on the page you are viewing and shows its best Meteora liquidity pools in a small floating widget.

---

## ⚡ Key Features

- **Auto-detection**: Finds the token address in the URL on DexScreener, Birdeye (`birdeye.so` and Birdeye Terminal), GMGN, BullX, Photon, pump.fun, Axiom, Jupiter, Raydium, Solscan, FOMO, Titan and DEXTools (Solana pairs). On any other site, click the toolbar icon to scan.
- **Top Meteora pools**: Lists DLMM and DAMM v2 pools with 24h yield, fees, volume, TVL, base fee and bin step, plus a 1-click **Trade** link. Refreshes live while the widget is open.
- **Filter & sort**: By pool type, bin step, fee tier, minimum volume and yield. **Verified Quotes Only** hides spoofed or exotic quote tokens, and pools priced away from the market are flagged.
- **Wallet LP history**: On a wallet or profile page (GMGN `/sol/address/…`, pump.fun `/profile/…`, Solscan `/account/…`, Jupiter `/portfolio/…`) the widget shows that wallet's Meteora LP positions, DLMM and DAMM v2, newest first, Open or Closed. Each position card shows in/out of range, entry range bar and live bin liquidity chart (for open DLMM positions), decoded **strategy** (Spot, Curve, Bid-Ask, or weighted mixes), PnL in $ and %, size, fees earned, bin step and base fee, hold time, and Hide / Meteora buttons. Switch amounts between **USD and SOL**, search by ticker/CA/pool, hide tokens, and filter by time (24H, 7D, 30D, 90D or custom dates). Covers the last 12 months.
- **Alerts**: Watch a token that has no pool yet and get a Telegram message, a Discord DM, or a browser alert when a DLMM pool, a DAMM v2 pool, or either goes live. Telegram and Discord each use your own bot; the alerts window (bell button, `Alt + P`) includes a step-by-step **How to** guide for both.
- **Quick Fill on meteora.ag**: Hotkeys fill the position and pool-creation forms from your saved strategies. **By default it only fills the form and never submits.** On position pages (DLMM and DAMM v2) you can optionally turn on **Auto-submit** per strategy: the hotkey then fills, verifies the form, and clicks Meteora's Add Liquidity. Pool creation never submits automatically, and your wallet always has to confirm.
- **Hotkeys, layout & colour presets**: `Alt + M` collapse/expand, `Alt + S` settings, `Alt + F` filters, `Alt + P` alerts, `Alt + C` copy top pool address, `Alt + 1/2/3` open top pools. All hotkeys, widget corner position, 7 colour presets, and JSON backup export/import live in Settings.

> DAMM v1 pools are excluded on purpose.

---

## 🚀 Installation

### Option 1 — Pre-built Release Zip (Recommended)

No Node.js or build tools needed.

1. Download the latest `MetAgent-v*.zip` from [GitHub Releases](https://github.com/Arceonweb3/MetAgent/releases/latest).
2. Unzip it to a permanent folder on your computer (for example `Documents/MetAgent`). Keep this folder — your browser loads the extension from it.

#### Chrome / Brave / Edge
1. Open `chrome://extensions/` and turn on **Developer mode** (top-right toggle).
2. Click **Load unpacked** and select the unzipped `MetAgent` folder (the one containing `manifest.json`).
3. Pin the MetAgent icon to your toolbar if you want 1-click scanning on unsupported sites.

#### Firefox (121+)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` inside the unzipped folder (or select the `.zip` file directly).
3. Firefox removes temporary add-ons when it closes; load it again after restarting Firefox.

---

### Option 2 — Build from Source (Latest `main` / Development)

Requires **Node.js 22+**. Source files in `src/` are standard ES modules bundled with `esbuild` into unminified, reviewer-readable output inside **`dist/`** (zero runtime dependencies).

> **Important:** Always load the generated **`dist/`** folder in your browser — **not** the repository root or `src/`.

```bash
git clone https://github.com/Arceonweb3/MetAgent.git
cd MetAgent
npm install
npm run build
```

Then load the built **`dist/`** folder:
- **Chrome / Brave / Edge:** `chrome://extensions/` → enable **Developer mode** → **Load unpacked** → select **`MetAgent/dist`**.
- **Firefox (121+):** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select **`MetAgent/dist/manifest.json`**.

After pulling updates, run `npm run build`, then click the **Reload** icon on the MetAgent card in `chrome://extensions/` and refresh your open tabs.

---

## 🎯 Quick Start & Usage

1. **Open any supported token page** (DexScreener, GMGN, Birdeye, pump.fun, Axiom, BullX, Photon, Jupiter, Raydium, Solscan, FOMO, Titan, DEXTools) — the MetAgent widget appears automatically in the bottom-right corner with live DLMM and DAMM v2 pools.
2. **Open any supported wallet/profile page** (GMGN `/sol/address/…`, pump.fun `/profile/…`, Solscan `/account/…`, Jupiter `/portfolio/…`) — MetAgent switches automatically to **Wallet LP History**.
3. **Open a pool or create-pool page on `meteora.ag`** — the **Quick Fill** pill appears next to Swap so you can fill forms with your saved strategies (`Alt + 1` to `Alt + 5`).
4. **Customize in Settings (`Alt + S`)**:
   - Change widget corner, colour preset, and all shortcuts.
   - Configure Quick Fill strategies and optional **public** wallet address (for % of balance).
   - Use **Export / Import Backup** before upgrading or moving to another browser so you keep your strategies, hotkeys, and alert settings.
5. **Set up alerts (`Alt + P`)**: Click the bell icon to configure Telegram or Discord DMs (step-by-step instructions are built into the window) and manage your watched tokens.

---

## 🧪 Development Commands

```bash
npm run build        # bundles src/ → dist/ (load dist/ in browser)
npm run watch        # rebuilds dist/ automatically on source changes
npm test             # runs unit & structural tests (node:test)
npm run test:e2e     # builds dist/ and runs Playwright E2E suite (desktop + mobile)
npm run test:e2e:live # runs live-API Playwright smoke tests against dist/
npm run package      # builds a clean MetAgent-v<version>.zip release archive
```

For the file layout, architecture notes, and function index, see [CODEMAP.md](CODEMAP.md).

---

## 🛡️ Privacy, Permissions & Referral Disclosure

- **Local only**: No telemetry or analytics.
- **Read-only**: Fetches public pool data from DexScreener and Meteora APIs, and mint info from public Solana RPCs. Only token and pool addresses are sent, plus, on a wallet or profile page, that page's public wallet address to Meteora's data API (for the LP history) and the public signatures of its add-liquidity transactions to a public Solana RPC (for the strategy).
- **Quick Fill wallet**: Optional, **public** address only, stored in your browser. Never enter a private key; MetAgent refuses anything shaped like one.
- **Alert bots**: Your Telegram and Discord bot tokens are stored only in this browser (and in a backup file you export) and are sent only to Telegram or Discord. Credentials are validated locally before any request is sent, and messages never mention anyone so a token's name can't ping a server.
- **Permissions**: `activeTab`, `storage`, `scripting` (toolbar-click scan) and `alarms` (background alert checks).
  `declarativeNetRequestWithHostAccess` removes the `Origin` header from MetAgent's own requests to `api.mainnet-beta.solana.com` (that public RPC refuses extension origins). Only requests the extension's background makes are changed, never a website's.
- **Meteora DLMM Referral Code**: Links to Meteora DLMM pools opened through MetAgent include the project's referral parameter (`?referral_code=9AY32DUVFD`). This comes at no extra cost to you and helps support ongoing maintenance and development of MetAgent.

---

## 💬 Support

Questions or bug reports: [Discord](https://discord.gg/FH5gyR6m7)

---

## ⚠️ Disclaimer

MetAgent is an independent, source-available tool and is **not affiliated with, endorsed by, or connected to Meteora**. Official site: [meteora.ag](https://meteora.ag).

Trading and providing liquidity carry financial risk. Do your own research and verify pool addresses and prices before transacting.

## 📜 License

[MIT with the Commons Clause](LICENSE). You may use, copy, modify and share MetAgent for any purpose, including trading and making money with it. You may not sell MetAgent itself, or a paid product or service based substantially on it.
