# MetAgent — Meteora Pool Scanner

[![Discord](https://img.shields.io/badge/Discord-Join%20Support-5865F2?style=flat&logo=discord&logoColor=white)](https://discord.gg/FH5gyR6m7)

> **Version**: `v1.4.0`  
> ⚠️ **Disclaimer**: MetAgent is an independent community project. It is **in no way an official product of Meteora and is not affiliated with, endorsed by, or connected to the Meteora team**.

A browser extension (Chromium + Firefox) that reads the Solana token on the page you are viewing and shows its best Meteora liquidity pools in a small floating widget.

---

## ⚡ Key Features

- **Auto-detection**: Finds the token address in the URL on DexScreener, Birdeye (birdeye.so and Birdeye Terminal), GMGN, BullX, Photon, pump.fun, Axiom, Jupiter, Raydium, Solscan, FOMO, Titan and DEXTools (Solana pairs). On any other site, click the toolbar icon to scan.
- **Top Meteora pools**: Lists DLMM and DAMM v2 pools with 24h yield, fees, volume, TVL, base fee and bin step, plus a 1-click **Trade** link. Refreshes live while the widget is open.
- **Filter & sort**: By pool type, bin step, fee tier, minimum volume and yield. **Verified Quotes Only** hides spoofed or exotic quote tokens, and pools priced away from the market are flagged.
- **Wallet LP history**: On a wallet or profile page (GMGN `/sol/address/…`, pump.fun `/profile/…`, Solscan `/account/…`, Jupiter `/portfolio/…`) the widget shows that wallet's Meteora LP positions, DLMM and DAMM v2, newest first, Open or Closed. Each position is a card: in or out of range, the price range below and above the entry price (with a bar showing where the price is now), the **strategy** (Spot, Curve, Bid-Ask, or a mix like "Bid-Ask 70% · Spot 30%" when rebalances or top-ups changed the shape, weighted by deposited value), PnL in $ and %, size, fees earned, bin step and fee, time since it opened or closed, and buttons to hide its token or open the pool. Switch every amount between **USD and SOL**: the SOL figures are Meteora's own, so a position can be up in USD and down in SOL (or the other way round) when SOL moved while it was open. The summary follows the filters: pick 90D and it shows the PnL, fees and count of those 90 days. 5 per page; older pages load only when you ask. Search by ticker, token CA or pool address (a ticker or token never matches the quote side like SOL or USDC), hide tokens, and filter by time (24H, 7D, 30D, 90D or your own dates). Covers the last 12 months.
- **Alerts**: Watch a token that has no pool yet and get a Telegram message, a Discord DM or a browser notification when a DLMM pool, a DAMM v2 pool, or either goes live. Telegram and Discord each use your own bot; the alerts window (bell button, `Alt + P`) has a step-by-step How to for both.
- **Quick Fill on meteora.ag**: Hotkeys fill the position and pool-creation forms from your saved strategies. **By default it only fills the form and never submits.** On position pages (DLMM and DAMM v2) you can turn on "Auto-submit" per strategy: the hotkey then fills, checks the form and clicks Meteora's Add Liquidity. Pool creation never starts by itself, and your wallet always has to confirm.
- **Hotkeys & colour presets**: `Alt + M` collapse/expand, `Alt + S` settings, `Alt + F` filters, `Alt + C` copy the top pool address. All hotkeys and 7 colour presets are configurable in Settings, which also holds backup export/import.

> DAMM v1 pools are excluded on purpose.

---

## 🚀 Installation

Download `MetAgent-v1.4.0.zip` from the [latest release](https://github.com/Arceonweb3/MetAgent/releases/latest) and unzip it (you get a `MetAgent-v1.4.0` folder). Or clone this repository: the repo root works the same way.

### Chrome / Brave / Edge
1. Open `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select the unzipped `MetAgent-v1.4.0` folder (or the cloned `MetAgent` folder).
3. Keep the folder: the browser loads the extension from it.

### Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` in that folder (or the zip itself).
3. Firefox removes temporary add-ons when it closes; load it again after a restart.

---

## 🧪 Development

No build step. Tests need Node.js 22+ and no dependencies:

```bash
npm test
```

For the file layout and function index, see [CODEMAP.md](CODEMAP.md).

---

## 🛡️ Privacy & Permissions

- **Local only**: No telemetry or analytics.
- **Read-only**: Fetches public pool data from DexScreener and Meteora APIs, and mint info from public Solana RPCs. Only token and pool addresses are sent, plus, on a wallet or profile page, that page's public wallet address to Meteora's data API (for the LP history) and the public signatures of its add-liquidity transactions to a public Solana RPC (for the strategy).
- **Quick Fill wallet**: Optional, **public** address only, stored in your browser. Never enter a private key; MetAgent refuses anything shaped like one.
- **Alert bots**: Your Telegram and Discord bot tokens are stored only in this browser (and in a backup file you export) and are sent only to Telegram or Discord. Messages never mention anyone, so a token's name can't ping a server.
- **Permissions**: `activeTab`, `storage`, `scripting` (toolbar-click scan) and `alarms` (background alert checks).
  `declarativeNetRequestWithHostAccess` removes the `Origin` header from MetAgent's own requests to `api.mainnet-beta.solana.com` (that public RPC refuses extension origins). Only requests the extension's background makes are changed, never a website's.

---

## 💬 Support

Questions or bug reports: [Discord](https://discord.gg/FH5gyR6m7)

---

## ⚠️ Disclaimer

MetAgent is an independent, source-available tool and is **not affiliated with, endorsed by, or connected to Meteora**. Official site: [meteora.ag](https://meteora.ag).

Trading and providing liquidity carry financial risk. Do your own research and verify pool addresses and prices before transacting.

## 📜 License

[MIT with the Commons Clause](LICENSE). You may use, copy, modify and share MetAgent for any purpose, including trading and making money with it. You may not sell MetAgent itself, or a paid product or service based substantially on it.
