<div align="center">

<img src="docs/media/banner.png" alt="MetAgent — the Meteora pool scanner for your browser" width="820">

### Every Meteora pool. Right where you trade.

[![Version](https://img.shields.io/badge/version-1.8.0-FF7A45?style=flat)](RELEASE_NOTES.md)
[![Browsers](https://img.shields.io/badge/Chrome%20%C2%B7%20Brave%20%C2%B7%20Edge%20%C2%B7%20Firefox-supported-A855F7?style=flat)](#-installation)
[![License](https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-3FB950?style=flat)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-Join%20Support-5865F2?style=flat&logo=discord&logoColor=white)](https://discord.gg/FH5gyR6m7)

<img src="docs/media/hero.gif" alt="A token chart with the MetAgent widget sliding in and listing its live Meteora DLMM and DAMM v2 pools" width="760">

</div>

> ⚠️ **Disclaimer**: MetAgent is an independent community project. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, or connected to the Meteora team**.

A browser extension (Chromium + Firefox) that reads the Solana token on the page you are viewing and shows its best Meteora liquidity pools in a small floating widget.

> 🏁 **CoinGecko x Superteam hackathon — "Long Tail: Trading & Financial Markets"**
> CoinGecko's on-chain API is now MetAgent's main data source on Solana: pool discovery, prices and market cap, the rug check's holder signals, and a shared feed of new Meteora pools for alerts. Everything built from 1 Dec 2026 is listed in [Built from 1 Dec 2026](#-built-from-1-dec-2026). Judges: see [How to run it](#-how-to-run-it-for-judges) — no API key needed.

---

## ⚡ Key Features

- **Auto-detection**: Finds the token address in the URL on DexScreener, Birdeye (`birdeye.so` and Birdeye Terminal), GMGN, BullX, Photon, pump.fun, Axiom, Jupiter, Raydium, Solscan, FOMO, Titan and DEXTools (Solana pairs).
- **Top Meteora pools**: Lists DLMM and DAMM v2 pools with 24h yield, fees, volume, TVL, base fee and bin step, plus a 1-click **Trade** link. Refreshes live while the widget is open.
- **Filter & sort**: By pool type, bin step, fee tier, minimum volume and yield. **Verified Quotes Only** hides spoofed or exotic quote tokens, and pools priced away from the market are flagged.
- **Wallet LP history**: On a wallet or profile page (GMGN `/sol/address/…`, pump.fun `/profile/…`, Solscan `/account/…`, Jupiter `/portfolio/…`) the widget shows that wallet's Meteora LP positions, DLMM and DAMM v2, newest first, Open or Closed. Each position card shows in/out of range, entry range bar and live bin liquidity chart (for open DLMM positions), decoded **strategy** (Spot, Curve, Bid-Ask, or weighted mixes), PnL in $ and %, size, fees earned, bin step and base fee, hold time, and Hide / Meteora buttons. Switch amounts between **USD and SOL**, search by ticker/CA/pool, hide tokens, and filter by time (24H, 7D, 30D, 90D or custom dates). Covers the last 12 months.
- **Alerts**: Watch a token that has no pool yet and get a Telegram message, a Discord DM, or a browser alert when a DLMM pool, a DAMM v2 pool, or either goes live. Telegram and Discord each use your own bot; Alerts in the toolbar popup (bell button, `Alt + P`) include a step-by-step **How to** guide for both.
- **Quick Fill on meteora.ag**: Hotkeys fill the position and pool-creation forms from your saved strategies. **By default it only fills the form and never submits.** On position pages (DLMM and DAMM v2) you can optionally turn on **Auto-submit** per strategy: the hotkey then fills, verifies the form, and clicks Meteora's Add Liquidity. Pool creation never submits automatically, and your wallet always has to confirm.
- **Toolbar popup**: Click the MetAgent icon for **Portfolio** (your wallets' open Meteora LP positions), **Discovery** (the best Meteora pools to LP right now), **Settings** (with Alerts) and **Account**.
- **Hotkeys & layout**: `Alt + M` collapse/expand, `Alt + S` settings, `Alt + F` filters, `Alt + P` alerts, `Alt + C` copy top pool address, `Alt + 1/2/3` open top pools. All hotkeys and the widget corner position live in Settings.

> DAMM v1 pools are excluded on purpose.

---

## 🆕 Built from 1 Dec 2026

MetAgent existed before the hackathon (v1.6.1, 28 Nov 2026). Everything below was built from 1 Dec 2026 for the CoinGecko x Superteam "Long Tail" hackathon. The full commit list is in the git history from `0270290` onward.

### 1. CoinGecko as the main pool source

When you open a token page, MetAgent asks CoinGecko's on-chain API for every pool of that token on Solana, keeps the Meteora DLMM and DAMM v2 pools, and shows them with price, market cap and FDV. DexScreener is now only the fallback for when CoinGecko is down or knows no pool. Token names for many tokens at once come from one batched CoinGecko call.

### 2. CoinGecko signals in the rug check (Beta)

The on-chain rug check (freeze and mint authority, transfer tax, pool age) now also uses CoinGecko's token info:

- **Holders and top-10 share**: a token whose top 10 wallets hold too much is flagged; a broad holder base lifts the flag.
- **Honeypot**: when CoinGecko says a token is a honeypot (can be bought but not sold), it is marked high risk.
- **GT Score** is shown next to the other signals.
- **Cross-check**: when CoinGecko's authority data disagrees with the chain, the chain wins and the mismatch is shown.

### 3. Pool alerts from a shared CoinGecko feed

Watchlist alerts now start from one shared list of new Meteora pools instead of asking about each watched token every minute.

- **One list for everyone**: MetAgent's proxy reads CoinGecko's pool megafilter (Solana, Meteora DLMM and DAMM v2, newest first) and keeps the answer for 30 seconds. Every install shares that one answer, so more users don't mean more CoinGecko calls.
- **Fast**: CoinGecko lists a new Meteora pool within about 20 seconds of its creation (measured 6 Dec 2026). The watchlist check runs every minute.
- **Fewer requests**: a watched token gets its own full scan only when one of its pools shows up in the list, or every 10 minutes as a safety net.
- **Nothing missed**: one page reaches back about 18 minutes. If two pages in a row don't overlap, or the list can't be loaded, every watched token is scanned as before.

The alert itself still confirms the pool with Meteora and carries the rug check result to Telegram, Discord or the browser.

### 4. A CoinGecko proxy that keeps the key secret

The extension never holds a CoinGecko key. It calls a small Cloudflare Worker ([`proxy/`](proxy/)) that adds the key on the server and only forwards an allowlist of CoinGecko on-chain routes. Unknown query parameters are dropped, answers are cached (30 seconds for live pool data, 10 minutes for token info), and requests are rate-limited per install and per IP. A gitleaks rule for CoinGecko keys ([`.gitleaks.toml`](.gitleaks.toml)) catches a key before it is committed.

### 5. Toolbar popup

Clicking the MetAgent icon opens a wallet-style popup with four tabs:

- **Portfolio**: add up to 10 Solana wallets (yours or tracked, view-only) and see their open Meteora LP positions, total value and PnL, free SOL and USDC, and per-position bin charts.
- **Discovery**: the 20 best Meteora pools to LP right now, ranked by 24h fees per dollar of liquidity (Fee/TVL), with tiny pools left out and a rug-risk flag on each.
- **Settings and Alerts**: moved out of the page into the popup.
- **Account**: an optional, password-locked anonymous account (you can **Skip for now** and still use every free feature). Protected locally with a PBKDF2 + AES-GCM password vault that locks on browser restart, with a `MA-XXXX-...` recovery key, cross-device usage stats, device list, and end-to-end encrypted Settings Sync (see [PRIVACY.md](PRIVACY.md)).

---

## 🦎 How CoinGecko API is used

CoinGecko data drives the pool list, the rug check and the alerts. All calls go through the proxy to CoinGecko's on-chain (GeckoTerminal) API on the Solana network.

| MetAgent feature | CoinGecko endpoint |
|---|---|
| A token's pools | `/onchain/networks/solana/tokens/{mint}/pools` |
| One pool, and which token it belongs to | `/onchain/networks/solana/pools/{address}` |
| Price, market cap, FDV | `/onchain/networks/solana/tokens/{mint}` |
| Token names, many at once | `/onchain/networks/solana/tokens/multi/{mints}` |
| Rug check: holders, top 10, honeypot, GT Score | `/onchain/networks/solana/tokens/{mint}/info` |
| Rug check: exclude pools & lockers from top 10 | `/onchain/networks/solana/tokens/{mint}/top_holders` |
| New-pool feed for alerts | `/onchain/pools/megafilter` (Meteora DLMM + DAMM v2, newest first) |

Wherever CoinGecko data is shown, the widget credits it with **Powered by CoinGecko API**, following CoinGecko's [attribution guide](https://brand.coingecko.com/resources/attribution-guide).

---

## ◎ How Solana is used

MetAgent is built for Solana liquidity providers on Meteora, and reads Solana on-chain data directly:

- **Meteora pools on Solana**: every pool shown is a Meteora DLMM or DAMM v2 pool, found through CoinGecko's Solana on-chain API and confirmed with Meteora's Data API.
- **Rug check from the chain**: each token's mint account is read from a public Solana RPC for freeze and mint authority and Token-2022 transfer fees. When CoinGecko's data disagrees, the chain wins.
- **Wallets**: on a wallet page and in the Portfolio tab, MetAgent loads a public wallet's Meteora LP positions, decodes each position's strategy (Spot, Curve, Bid-Ask) from its add-liquidity transactions on-chain, and reads the wallet's free SOL and USDC with one `getMultipleAccounts` call.
- **Acting on it**: Quick Fill fills Meteora's add-liquidity and create-pool forms on `meteora.ag`; the transaction is always signed in your own Solana wallet. MetAgent never asks for a private key.

All of this runs on Solana mainnet.

---

## 🧑‍⚖️ How to run it (for judges)

You need a Chromium browser (Chrome, Brave, Edge) or Firefox 121+. **No API key needed**: the CoinGecko proxy is already deployed.

1. Install it, either way works:
   - **Release zip (no Node.js)**: download `MetAgent-v1.8.0.zip` from the [v1.8.0 release](https://github.com/Arceonweb3/MetAgent/releases/tag/v1.8.0), unzip it, then `chrome://extensions/` → **Developer mode** → **Load unpacked** → select the unzipped folder (Firefox: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → its `manifest.json`).
   - **From source (Node.js 22+)**: `git clone https://github.com/Arceonweb3/MetAgent.git && cd MetAgent && npm install && npm run build`, then load the **`dist/`** folder the same way.
2. **Pools and rug check**: open any Solana token on DexScreener, GMGN or Birdeye that has Meteora pools. The widget lists them with **Powered by CoinGecko API** under the data; click the token bar for the rug check and its CoinGecko signals.
3. **Alerts**: press `Alt + P`, add a token that has no Meteora pool yet, and turn on browser alerts.
4. **Popup**: click the MetAgent toolbar icon for Portfolio (paste any public Solana wallet with Meteora LP positions) and Discovery.

The extension itself needs no `.env`. To run the proxy yourself instead, see [`proxy/`](proxy/) and its [`.env.example`](proxy/.env.example) (placeholders only): `npx wrangler secret put CG_API_KEY`, then `npx wrangler deploy`, and point `PROXY_URL` in `src/shared/protocol.js` at your Worker.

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
    <td colspan="2" valign="top">
      <img src="docs/media/wallet-history.png" alt="Wallet LP history with PnL, fees earned, range bars and decoded strategies">
      <br><b>Any wallet's LP history</b>
      <br>Open and closed positions with PnL, fees earned, range and the decoded strategy — in USD or SOL, over the last 12 months.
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
   - Change widget corner and all shortcuts.
   - Configure Quick Fill strategies and optional **public** wallet address (for % of balance).
5. **Set up alerts (`Alt + P`)**: Click the bell icon (or the MetAgent toolbar icon → Settings → Alerts) to configure Telegram or Discord DMs (step-by-step instructions are built in) and manage your watched tokens.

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

- **No tracking**: No analytics, no ads, no third-party trackers.
- **Read-only**: Fetches public pool and token data from CoinGecko (through MetAgent's proxy), DexScreener and Meteora APIs, and mint info from public Solana RPCs. Only token and pool addresses are sent, plus, on a wallet or profile page, that page's public wallet address to Meteora's data API (for the LP history) and the public signatures of its add-liquidity transactions to a public Solana RPC (for the strategy).
- **MetAgent proxy and account**: Requests to the proxy carry a random install ID (used only for rate limiting). The optional account (password-locked locally via PBKDF2 + AES-GCM) stores per-day counts of scans and opened pools (kept 365 days, UTC days), and the list of your devices (browser and OS). The server keeps only hashes of your account key and device tokens. No email, name, wallet or IP address is stored. Full details: [PRIVACY.md](PRIVACY.md).
- **Portfolio wallets**: The wallets you add stay in this browser. Only their public addresses are sent, to Meteora's data API and a Solana RPC, to load positions.
- **Quick Fill wallet**: Optional, **public** address only, stored in your browser. Never enter a private key; MetAgent refuses anything shaped like one.
- **Alert bots**: Your Telegram and Discord bot tokens are stored in this browser and used only with Telegram or Discord. Credentials are validated locally before any request is sent, and messages never mention anyone so a token's name can't ping a server.
- **Settings sync**: Quick Fill strategies (with the optional wallet address), hotkeys and the Telegram/Discord settings follow your MetAgent account to your other browsers. They are encrypted in your browser with a key derived from your account key (AES-GCM) before upload, so the MetAgent server stores only data it cannot read. You can switch sync off under Account → Settings sync.
- **Permissions**: `storage` and `alarms` (background alert checks).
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
