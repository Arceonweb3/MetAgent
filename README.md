<div align="center">

<img src="docs/media/banner.png" alt="MetAgent — the Meteora & Delta Liquidity pool scanner for your browser" width="820">

### Every Meteora & Delta pool. Right where you trade.

[![Version](https://img.shields.io/badge/version-1.6.0-FF7A45?style=flat)](RELEASE_NOTES.md)
[![Browsers](https://img.shields.io/badge/Chrome%20%C2%B7%20Brave%20%C2%B7%20Edge%20%C2%B7%20Firefox-supported-A855F7?style=flat)](#-installation)
[![License](https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-3FB950?style=flat)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-Join%20Support-5865F2?style=flat&logo=discord&logoColor=white)](https://discord.gg/FH5gyR6m7)

<img src="docs/media/hero.gif" alt="A token chart with the MetAgent widget sliding in and listing live liquidity pools" width="760">

</div>

> ⚠️ **Disclaimer**: MetAgent is an independent community project. It is **in no way an official product of Meteora or Delta Liquidity and is not affiliated with, endorsed by, or connected to the Meteora or Delta Liquidity teams**.

A Manifest V3 browser extension (Chromium + Firefox) that detects tokens and wallets across **6 chains** — **Solana** (Meteora **DLMM** & **DAMM v2**) and 5 **Delta Liquidity** EVM chains (**Robinhood**, **Base**, **BNB Chain**, **Arc**, **Elysium** — Uniswap **V4** & **V3**) — and surfaces top liquidity pools, safety checks, wallet LP history, alerts, and Quick Fill in a single floating widget.

---

## ⚡ Key Features

- **6 Chains, 2 Venues, 1 Extension**:
  - **Solana (`SOL`)** → **Meteora** (`DLMM`, `DAMM v2`)
  - **Robinhood (`RH`)**, **Base (`BASE`)**, **BNB Chain (`BNB`)**, **Arc (`ARC`)**, **Elysium (`ELY`)** → **Delta Liquidity** (`Uniswap V4`, `Uniswap V3`)
  - Toggle any chain on or off individually in **Settings → General → Chains**; disabled chains are ignored and their watchlist alerts pause automatically.
- **Auto-detection**: Finds tokens and pairs in the URL on DexScreener, Birdeye (`birdeye.so` & Birdeye Terminal), GMGN, BullX, Photon (Solana/Base/BNB), pump.fun, Axiom, Defined, GeckoTerminal, Uniswap, Jupiter, Raydium, Solscan, BaseScan, BscScan, Blockscout, Arc Explorer, Elysium Explorer, FOMO, Titan, and DEXTools. On any other site, click the toolbar icon to scan.
- **Live pools & safety checks**: Lists pools with 24h yield, fees, volume, TVL, fee tier, and bin step / tick spacing, plus a 1-click **Trade** link. Uniswap V4 fee tiers and tick spacings come from the pool's own `Initialize` record; where a hook controls the fee, the yield boxes show "—" instead of a number that isn't the LP's. Built-in Stage 1 Anti-Rug checks verify Solana mints on-chain (freeze/mint authority, Token-2022 transfer tax) and EVM tokens via GoPlus Security with an automatic on-chain RPC fallback (owner, `paused()`, proxy slots and the **implementation's** bytecode) wherever GoPlus has no record — Elysium today. Checks GoPlus leaves blank are reported as unchecked rather than as clean, and Uniswap V4 pools show their hook, flagging one that can run when liquidity is withdrawn.
- **Per-chain persisted filters**: Filter by pool type (`DLMM`/`DAMM v2` or `Uni V4`/`Uni V3`), bin step or tick spacing, fee tier, minimum volume, yield, and **Verified Quotes Only**. Each chain keeps its own saved filter state.
- **Unified Multi-Chain Wallet LP View**:
  - **Solana wallets** (GMGN `/sol/address/…`, pump.fun `/profile/…`, Solscan `/account/…`, Jupiter `/portfolio/…`): open & closed Meteora DLMM and DAMM v2 positions (1-year history), live on-chain bin liquidity charts, decoded strategy shapes (Spot, Curve, Bid-Ask, mixes), PnL in USD or SOL, search, token hiding, and time ranges.
  - **EVM wallets** (BaseScan, BscScan, Blockscout, Arc Explorer, Elysium Explorer, GMGN EVM, Uniswap Portfolio, DeBank): 100% on-chain Uniswap V3, V4, and Delta Ladder positions across enabled EVM chains via public RPC + Multicall3, live unclaimed fees, ladder rung histograms & shape classification, USD / Native toggle (`ETH`, `BNB`, `HYPE`, `USDC`), chain filter chips, dust/token hiding, and recent closed/fee-claim events with explicit block-window coverage notes.
  - Wallet view preferences (unit, hide dust/empty, hidden tokens) are **session-only** and never persisted.
- **Multi-chain Alerts**: Watch any token on any enabled chain that has no pool yet and receive a Telegram message, a Discord DM, or a browser alert when a `DLMM` / `DAMM v2` (Solana) or `Uni V4` / `Uni V3` (EVM) pool goes live. Watchlist rows display chain badges and cycle pool targets per venue.
- **Quick Fill on `meteora.ag` & `deltaliquidity.app`**: One shared strategy hotkey set (`Alt + 1` to `Alt + 5`) fills Meteora (`DLMM`, `DAMM v2`, `Create DLMM`, `Create DAMM v2`) and Delta Liquidity (`Ladder`, `Create Pool`) forms from your saved strategies. **By default it only fills and never submits**; opt-in **Auto-submit** is available on pool/ladder pages only (never create pages), and your wallet always confirms.
- **8 Colour Presets & Backup v3**: Includes **Delta** alongside Default, Amethyst, Blaze, Candy, Jungle, Crimson, and Midnight, plus widget corner picker, dual public wallet fields (Solana + EVM), hotkey editor, and JSON backup export/import.

> DAMM v1 and Uniswap V2 pools are excluded on purpose.

---

## 🎬 A Look Inside

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/pools.png" alt="The MetAgent widget listing top pools with fees, volume and TVL">
      <br><b>Every pool, in the corner of the page</b>
      <br>Meteora DLMM &amp; DAMM v2 on Solana, plus Uniswap V4 &amp; V3 on Delta Liquidity across 5 EVM chains — refreshed live while you watch the chart.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/rug-check.png" alt="On-chain safety tiles checking token authorities, taxes, holders and pool age">
      <br><b>Rug check, built in</b>
      <br>On-chain Solana mint checks and EVM GoPlus + RPC bytecode security audits run before you LP, flagging high-risk tokens automatically.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/alerts.png" alt="Telegram, Discord and browser notifications announcing a new liquidity pool">
      <br><b>Pinged when a pool goes live</b>
      <br>Watch tokens across all 6 chains and get a Telegram message, Discord DM, or browser alert the moment a pool opens.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/quick-fill.png" alt="A liquidity form filled from a saved Quick Fill strategy with one hotkey">
      <br><b>LP forms filled by hotkey</b>
      <br>Saved strategies fill forms on <code>meteora.ag</code> and <code>deltaliquidity.app</code>. By default MetAgent only fills — you click, and your wallet confirms.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/wallet-history.png" alt="Wallet LP history with range bars, liquidity charts and strategies">
      <br><b>Multi-chain wallet LP view</b>
      <br>Inspect Solana Meteora LP history and on-chain EVM V3/V4/Delta Ladder positions with bin &amp; rung charts, live fees, and USD/Native totals.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/presets.png" alt="The widget across multiple colour presets">
      <br><b>Eight colour presets</b>
      <br>Pick from 8 presets (including Delta), choose a corner, toggle chains, and move your setup between browsers with a JSON backup.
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

1. **Open any supported token page** (Solana or EVM across DexScreener, GMGN, Birdeye, pump.fun, Axiom, BullX, Photon, Defined, GeckoTerminal, Uniswap, Jupiter, Raydium, Solscan, BaseScan, BscScan, Blockscout, FOMO, Titan, DEXTools) — the MetAgent widget appears automatically with live pools and chain badge.
2. **Open any supported wallet/profile page** (GMGN, pump.fun, Solscan, Jupiter, BaseScan, BscScan, Blockscout, Arc Explorer, Elysium Explorer, Uniswap Portfolio, DeBank) — MetAgent switches automatically to the **Wallet LP View**.
3. **Open a pool or create-pool page on `meteora.ag` or `deltaliquidity.app`** — the **Quick Fill** pill appears so you can fill forms with your saved strategies (`Alt + 1` to `Alt + 5`).
4. **Customize in Settings (`Alt + S`)**:
   - Choose a colour preset (8 presets incl. Delta), widget corner, and active chains (`Chains` card).
   - Configure Meteora & Delta Quick Fill strategies and optional **public** Solana / EVM wallet addresses (for % of balance).
   - Use **Export / Import Backup** before upgrading or moving browsers.
5. **Set up alerts (`Alt + P`)**: Configure Telegram or Discord DMs (step-by-step guides included) and manage your multi-chain watchlist.

---

## 🧪 Development Commands

```bash
npm run build        # bundles src/ → dist/ (load dist/ in browser)
npm run watch        # rebuilds dist/ automatically on source changes
npm run typecheck    # runs tsc --noEmit on src/shared/ and src/bg/
npm test             # runs unit & structural tests (node:test)
npm run test:e2e     # builds dist/ and runs Playwright E2E suite (desktop + mobile)
npm run test:e2e:live # runs live-API Playwright smoke tests against dist/
npm run package      # builds a clean MetAgent-v<version>.zip release archive
```

For the file layout, architecture notes, and function index, see [CODEMAP.md](CODEMAP.md).

---

## 🛡️ Privacy, Permissions & Referral Disclosure

- **Local only**: No telemetry or analytics.
- **Read-only & public endpoints**: Fetches public pool data from DexScreener and Meteora Data APIs, token security from public Solana RPCs and GoPlus Security, and EVM pool/position data directly from public EVM RPCs + Multicall3. MetAgent **never** calls Delta Liquidity's private `/ix/*` or `/api/*` endpoints.
- **Quick Fill wallets**: Optional, **public** Solana and EVM addresses only, stored locally in your browser. Never enter a private key or seed phrase; MetAgent refuses anything shaped like one without storing or echoing it.
- **Alert bots**: Your Telegram and Discord bot tokens are stored only in this browser (and in any backup file you export) and are sent only to Telegram or Discord. Credentials are validated locally before any request is sent, and messages never mention anyone.
- **Permissions**: `activeTab`, `storage`, `scripting` (toolbar-click scan), `alarms` (background alert checks), and `declarativeNetRequestWithHostAccess` (removes the `Origin` header on MetAgent's own background requests to `api.mainnet-beta.solana.com` and public EVM RPCs, never a website's). Required `host_permissions` cover Solana sources, DexScreener, GoPlus Security, public EVM RPCs, Telegram, and Discord.
- **Referral Disclosure**:
  - **Meteora DLMM**: Links to Meteora DLMM pools opened through MetAgent include the project's referral parameter (`?referral_code=9AY32DUVFD`). This comes at no extra cost to you and helps support ongoing development of MetAgent.
  - **Delta Liquidity**: Links to Delta Liquidity (`deltaliquidity.app`) carry **no referral parameters**.

---

## 💬 Support

Questions or bug reports: [Discord](https://discord.gg/FH5gyR6m7)

---

<div align="center">

<img src="docs/media/end-card.png" alt="MetAgent — every Meteora and Delta Liquidity pool, right where you trade. Free, for Chrome, Brave, Edge and Firefox." width="760">

</div>

## ⚠️ Disclaimer

MetAgent is an independent, source-available tool and is **not affiliated with, endorsed by, or connected to Meteora or Delta Liquidity**. Official sites: [meteora.ag](https://meteora.ag) · [deltaliquidity.app](https://deltaliquidity.app).

Trading and providing liquidity carry financial risk. Do your own research and verify pool addresses and prices before transacting.

Every number, token, mint, and wallet in the images above is fictional sample data, rendered for the project's promotional film.

## 📜 License

[MIT with the Commons Clause](LICENSE). You may use, copy, modify and share MetAgent for any purpose, including trading and making money with it. You may not sell MetAgent itself, or a paid product or service based substantially on it.
