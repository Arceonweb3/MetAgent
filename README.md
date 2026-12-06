<div align="center">

<img src="docs/media/banner.png" alt="MetAgent — the Meteora pool scanner for your browser" width="820">

### Every Meteora pool. Right where you trade.

[![Version](https://img.shields.io/badge/version-1.6.1-FF7A45?style=flat)](RELEASE_NOTES.md)
[![Browsers](https://img.shields.io/badge/Chrome%20%C2%B7%20Brave%20%C2%B7%20Edge%20%C2%B7%20Firefox-supported-A855F7?style=flat)](#-installation)
[![License](https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-3FB950?style=flat)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-Join%20Support-5865F2?style=flat&logo=discord&logoColor=white)](https://discord.gg/FH5gyR6m7)

<img src="docs/media/hero.gif" alt="A token chart with the MetAgent widget sliding in and listing its live Meteora DLMM and DAMM v2 pools" width="760">

</div>

> ⚠️ **Disclaimer**: MetAgent is an independent community project. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, or connected to the Meteora team**.

A browser extension (Chromium + Firefox) that reads the Solana token on the page you are viewing and shows its best Meteora liquidity pools in a small floating widget.

---

## ⚡ Key Features

- **Auto-detection**: Finds the token address in the URL on DexScreener, Birdeye (`birdeye.so` and Birdeye Terminal), GMGN, BullX, Photon, pump.fun, Axiom, Jupiter, Raydium, Solscan, FOMO, Titan and DEXTools (Solana pairs). On any other site, click the toolbar icon and press **Scan this page**.
- **Top Meteora pools**: Lists DLMM and DAMM v2 pools with 24h yield, fees, volume, TVL, base fee and bin step, plus a 1-click **Trade** link. Refreshes live while the widget is open.
- **Filter & sort**: By pool type, bin step, fee tier, minimum volume and yield. **Verified Quotes Only** hides spoofed or exotic quote tokens, and pools priced away from the market are flagged.
- **Wallet LP history**: On a wallet or profile page (GMGN `/sol/address/…`, pump.fun `/profile/…`, Solscan `/account/…`, Jupiter `/portfolio/…`) the widget shows that wallet's Meteora LP positions, DLMM and DAMM v2, newest first, Open or Closed. Each position card shows in/out of range, entry range bar and live bin liquidity chart (for open DLMM positions), decoded **strategy** (Spot, Curve, Bid-Ask, or weighted mixes), PnL in $ and %, size, fees earned, bin step and base fee, hold time, and Hide / Meteora buttons. Switch amounts between **USD and SOL**, search by ticker/CA/pool, hide tokens, and filter by time (24H, 7D, 30D, 90D or custom dates). Covers the last 12 months.
- **Alerts**: Watch a token that has no pool yet and get a Telegram message, a Discord DM, or a browser alert when a DLMM pool, a DAMM v2 pool, or either goes live. Telegram and Discord each use your own bot; the Alerts tab of the toolbar popup (bell button, `Alt + P`) includes a step-by-step **How to** guide for both.
- **Quick Fill on meteora.ag**: Hotkeys fill the position and pool-creation forms from your saved strategies. **By default it only fills the form and never submits.** On position pages (DLMM and DAMM v2) you can optionally turn on **Auto-submit** per strategy: the hotkey then fills, verifies the form, and clicks Meteora's Add Liquidity. Pool creation never submits automatically, and your wallet always has to confirm.
- **Hotkeys, layout & colour presets**: `Alt + M` collapse/expand, `Alt + S` settings, `Alt + F` filters, `Alt + P` alerts, `Alt + C` copy top pool address, `Alt + 1/2/3` open top pools. All hotkeys, widget corner position, 7 colour presets, and JSON backup export/import live in Settings.

> DAMM v1 pools are excluded on purpose.

---

## 🆕 Built from 1 Dec 2026

Two features are new, built from 1 Dec 2026 for the CoinGecko x Superteam hackathon: the LP Planner and faster pool alerts from a shared CoinGecko feed.

### LP Planner (Beta)

The **LP Planner** is new, built from 1 Dec 2026 for the CoinGecko x Superteam hackathon. Click **Plan** on any DLMM or DAMM v2 pool card to see which range to set and what it might earn and risk over 1, 7 or 30 days.

<img src="docs/media/lp-planner.png" alt="The LP Planner for JUP/SOL: hourly candles with the suggested range as a band, and tiles for range, bins, time in range, fees per day, value at each edge, typical trade and volatility" width="480">

- **Suggested range** from the pool's own volatility (CoinGecko's hourly candles), at 80% or 95% confidence, shown as a band on the price chart. You can also type your own range.
- **Bins**: how many bins the range covers, and a warning when it needs more than one position (over 1,400 bins).
- **Time in range**: how often a range that wide held the price for the whole period in the past.
- **Fees per day**: base fee × volume traded inside the range × your share of the live liquidity there. Dynamic fees are left out, so this is a floor.
- **Value at each edge**: what a Spot position is worth at the lower and upper edge compared with just holding.
- **Typical trade**: median and 90th percentile trade size from the last 24 h of CoinGecko trades, and how many bins such a trade moves the price.
- **Send to Quick Fill** saves the range as an "LP Planner" Spot strategy, ready for its hotkey on meteora.ag.
- DAMM v2 pools have no bins, so they get volatility and a full-range fee estimate only. Pools under a day old show "not enough history" instead of a guess.

Every number is an estimate, not financial advice. Price history and trades come from the CoinGecko API, through MetAgent's proxy, which holds the API key. Fee, bin step and live liquidity come from Meteora and Solana RPC.

### Pool alerts from a shared CoinGecko feed

Watchlist alerts now start from one shared list of new Meteora pools instead of asking about each watched token every minute.

- **One list for everyone**: MetAgent's proxy reads CoinGecko's pool megafilter (Solana, Meteora DLMM and DAMM v2, newest first) and keeps the answer for 30 seconds. Every install shares that one answer, so more users don't mean more CoinGecko calls.
- **Fast**: CoinGecko lists a new Meteora pool within about 20 seconds of its creation (measured 6 Dec 2026). The watchlist check runs every minute.
- **Fewer requests**: a watched token gets its own full scan only when one of its pools shows up in the list, or every 10 minutes as a safety net. Before, every watched token was scanned every minute.
- **Nothing missed**: one page reaches back about 18 minutes. If two pages in a row don't overlap, or the list can't be loaded, every watched token is scanned as before.

The alert itself still confirms the pool with Meteora and carries the rug check result to Telegram, Discord or the browser.

---

## 🎬 A Look Inside

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/pools.png" alt="The MetAgent widget listing three Meteora pools with fees, volume and TVL">
      <br><b>Every pool, in the corner of the page</b>
      <br>DLMM and DAMM v2 side by side — fees/TVL, 24h fees, volume, TVL, bin step and base fee — refreshed while you watch the chart.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/rug-check.png" alt="On-chain safety tiles: freeze authority, transfer tax, holders, pool age and mint authority">
      <br><b>Rug check, built in</b>
      <br>Freeze and mint authority, transfer tax, holders and pool age are checked on-chain before you LP, and risky pools are flagged.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/alerts.png" alt="Telegram, Discord and browser notifications announcing a new DLMM pool">
      <br><b>Pinged when a pool goes live</b>
      <br>Watch a token that has no pool yet and get a Telegram message, a Discord DM or a browser alert the moment one opens.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/quick-fill.png" alt="A Meteora add-liquidity form filled from a saved Quick Fill strategy with one hotkey">
      <br><b>LP forms filled by hotkey</b>
      <br>Saved strategies fill Meteora's own forms on <code>meteora.ag</code>. By default MetAgent only fills — you click, and your wallet confirms.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/wallet-history.png" alt="Wallet LP history with PnL, fees earned, range bars and decoded strategies">
      <br><b>Any wallet's LP history</b>
      <br>Open and closed positions with PnL, fees earned, range and the decoded strategy — in USD or SOL, over the last 12 months.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/presets.png" alt="The widget in seven colour presets">
      <br><b>Seven colour presets</b>
      <br>Pick a preset, a corner and your own hotkeys in Settings, and carry them to another browser with a JSON backup.
    </td>
  </tr>
</table>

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
5. **Set up alerts (`Alt + P`)**: Click the bell icon (or the MetAgent toolbar icon → Alerts) to configure Telegram or Discord DMs (step-by-step instructions are built in) and manage your watched tokens.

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

For contributor setup, coding rules, and PR guidelines, see [CONTRIBUTING.md](CONTRIBUTING.md). For the file layout, architecture notes, and function index, see [CODEMAP.md](CODEMAP.md).

---

## 🛡️ Privacy, Permissions & Referral Disclosure

- **Local only**: No telemetry or analytics.
- **Read-only**: Fetches public pool data from DexScreener and Meteora APIs, and mint info from public Solana RPCs. Only token and pool addresses are sent, plus, on a wallet or profile page, that page's public wallet address to Meteora's data API (for the LP history) and the public signatures of its add-liquidity transactions to a public Solana RPC (for the strategy).
- **Quick Fill wallet**: Optional, **public** address only, stored in your browser. Never enter a private key; MetAgent refuses anything shaped like one.
- **Alert bots**: Your Telegram and Discord bot tokens are stored only in this browser (and in a backup file you export) and are sent only to Telegram or Discord. Credentials are validated locally before any request is sent, and messages never mention anyone so a token's name can't ping a server.
- **Permissions**: `activeTab`, `storage`, `scripting` ("Scan this page" in the toolbar popup) and `alarms` (background alert checks).
  `declarativeNetRequestWithHostAccess` removes the `Origin` header from MetAgent's own requests to `api.mainnet-beta.solana.com` (that public RPC refuses extension origins). Only requests the extension's background makes are changed, never a website's.
- **Meteora DLMM Referral Code**: Links to Meteora DLMM pools opened through MetAgent include the project's referral parameter (`?referral_code=9AY32DUVFD`). This comes at no extra cost to you and helps support ongoing maintenance and development of MetAgent.

---

## 💬 Support

Questions or bug reports: [Discord](https://discord.gg/FH5gyR6m7)

---

<div align="center">

<img src="docs/media/end-card.png" alt="MetAgent — every Meteora pool, right where you trade. Free, for Chrome, Brave, Edge and Firefox." width="760">

</div>

## ⚠️ Disclaimer

MetAgent is an independent, source-available tool and is **not affiliated with, endorsed by, or connected to Meteora**. Official site: [meteora.ag](https://meteora.ag).

Trading and providing liquidity carry financial risk. Do your own research and verify pool addresses and prices before transacting.

Every number, token, mint and wallet in the images above is fictional sample data, rendered for the project's promotional film.

## 📜 License

[MIT with the Commons Clause](LICENSE). You may use, copy, modify and share MetAgent for any purpose, including trading and making money with it. You may not sell MetAgent itself, or a paid product or service based substantially on it.
