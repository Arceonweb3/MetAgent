# Chrome Web Store & Firefox Add-ons (AMO) Submission Guide

Prepared for **MetAgent — Meteora Pool Scanner** (`v1.9.1`).

---

## 1. Build the Store Packages

Once all changes are committed on a clean git tree, generate all store archives in one command:

```bash
npm run package:stores
```

This creates deterministic archives + `.sha256` checksums in the repo root:
- `MetAgent-v1.9.1-chrome.zip` — Upload to **Chrome Web Store** (`background.service_worker` only, `browser_specific_settings` stripped).
- `MetAgent-v1.9.1-firefox.zip` — Upload to **Firefox Add-ons (AMO)** (`background.scripts` only, `data_collection_permissions` included, `use_dynamic_url` stripped).
- `MetAgent-v1.9.1-firefox-source.zip` — Upload to **Firefox Add-ons (AMO)** as the source code archive (`"Yes, my add-on uses a build tool"`).

Verify the Firefox package locally with zero errors/manifest warnings:
```bash
npx --yes addons-linter@latest MetAgent-v1.9.1-firefox.zip
```

---

## 2. Shared Store Listing Copy

- **Name:** `MetAgent — Meteora Pool Scanner`
- **Short Summary (132 chars max):**
  `Instantly detect Solana tokens on any trading page and surface their top Meteora DLMM and DAMM v2 pools.` (104 chars)
- **Category:** Productivity / Developer Tools (or Shopping/Tools depending on store taxonomy)
- **Privacy Policy URL:**
  `https://github.com/Arceonweb3/MetAgent/blob/main/PRIVACY.md`
- **Homepage / Support URL:**
  `https://github.com/Arceonweb3/MetAgent`

### Full Store Description

```text
MetAgent detects Solana token addresses on supported trading sites and surfaces their top Meteora DLMM, DLMM Pro, and DAMM v2 liquidity pools in a clean floating widget.

KEY FEATURES
• Auto-Detection: Finds token mints automatically on DexScreener, Birdeye, GMGN, BullX, Photon, pump.fun, Axiom, Jupiter, Raydium, Solscan, FOMO, Titan, and DEXTools.
• Top Meteora Pools: Ranks DLMM, DLMM Pro, and DAMM v2 pools by 24h Fee/TVL, volume, TVL, base fee, and bin step, with 1-click Trade links.
• Rug-Check Signals: Reads on-chain Solana mint/freeze authority, Token-2022 transfer fees, and holder distribution signals directly in the widget.
• Wallet LP History & Portfolio: View open and closed Meteora LP positions, limit orders, PnL (USD & SOL), decoded strategies (Spot / Curve / Bid-Ask), and live bin liquidity charts.
• Pool Alerts: Watch any pre-pool token and get browser notifications, Telegram messages, or Discord DMs (via your own bot tokens kept strictly local) when a DLMM or DAMM v2 pool launches.
• Quick Fill on meteora.ag: Fill add-liquidity and create-pool forms from saved strategies using hotkeys (Alt+1..Alt+5). Transactions are always reviewed and signed in your own wallet.
• Optional Password-Locked Account: Protect your cross-device usage stats and end-to-end encrypted Settings Sync with a local PBKDF2 + AES-GCM password vault and MA-XXXX recovery key — or click "Skip for now" to use all free features with zero account.

PRIVACY & SECURITY
• No tracking, no ads, no third-party analytics.
• No email, no password registration, and no wallet connection required.
• Your bot tokens only go to Telegram or Discord, to deliver your alerts. Your local password never leaves your browser.

DISCLOSURES
• MetAgent is an independent, source-available project and is not affiliated with, endorsed by, or connected to Meteora.
• Referral Disclosure: Links to Meteora DLMM pools opened through MetAgent include the project's referral parameter (?referral_code=9AY32DUVFD) at no extra cost to you.
```

---

## 3. Chrome Web Store (CWS) Submission Details

### Store Visual Assets (`docs/store/images/`)
- **Extension Icon (`128×128`):** `assets/icons/icon128.png`
- **Screenshots (`1280×800` PNGs):**
  1. `docs/store/images/screenshot-1-pools.png`
  2. `docs/store/images/screenshot-2-rug-check.png`
  3. `docs/store/images/screenshot-3-wallet-history.png`
  4. `docs/store/images/screenshot-4-quick-fill.png`
  5. `docs/store/images/screenshot-5-alerts.png`
- **Small Promo Tile (`440×280`):** `docs/store/images/promo-small-440x280.png`
- **Marquee Promo Tile (`1400×560`, optional):** `docs/store/images/promo-marquee-1400x560.png`

### Single Purpose Statement
> MetAgent detects Solana token and wallet addresses on supported trading pages to display Meteora DLMM and DAMM v2 liquidity pools, portfolio LP analytics, pool launch alerts, and Quick Fill form helpers.

### Permission Justifications
- **`storage`**: Stores user preferences, Quick Fill strategies, hotkeys, watchlist tokens, Portfolio wallet addresses (public only), local alert credentials (`storage.local`), the PBKDF2/AES-GCM encrypted account vault (`storage.local`), RAM-only unlocked session state (`storage.session`), and optional encrypted-key backup (`storage.sync`).
- **`alarms`**: Runs the background watchlist pool check (1-minute interval), optional account/settings sync (15-minute interval), and optional account vault auto-lock timer.
- **`declarativeNetRequestWithHostAccess`**: Uses a session-scoped DNR rule solely to strip the `Origin` header on MetAgent's own background requests to `https://api.mainnet-beta.solana.com/*` (which rejects `chrome-extension://` origins). Website requests are never altered.
- **`host_permissions`**: Restricted to 10 specific API endpoints — never `<all_urls>`:
  - `api.dexscreener.com`, `dlmm.datapi.meteora.ag`, `dlmm-pro.datapi.meteora.ag`, `damm-v2.datapi.meteora.ag`, `metagent-proxy.metagent.workers.dev`: Public Solana token, pool, and LP position data (the proxy serves Jupiter, CoinGecko and Helius data so no API key is shipped in the extension).
  - `solana-rpc.publicnode.com`, `api.mainnet-beta.solana.com`: Public Solana RPC calls to verify mint/freeze authorities, Token-2022 fees, bin arrays, and free SOL/USDC balances.
  - `metagent-api.metagent.workers.dev`: Optional anonymous account service storing hashed keys/tokens, daily scan counts, device labels, and end-to-end encrypted settings blobs.
  - `api.telegram.org`, `discord.com`: Used only if the user enters their own bot token and chat/user ID to receive pool launch alerts.
- **Remote Code:** **No, I am not using remote code.** All JavaScript and CSS are bundled locally inside the extension archive.

### Privacy Practices Tab
- **Web history:** Yes. The public token or wallet address in the URL of supported pages is sent to market APIs to show its pools. No other sites and no history are read.
- **Website content:** Yes. The public wallet address shown on a pump.fun profile page.
- **User activity:** Yes. Anonymous scan/open counts, only with an account.
- **Authentication information:** Yes. The anonymous `MA-XXXX` account key (stored only as a hash) and, for alerts, the user's own bot token (sent only to Telegram or Discord). The vault password never leaves the device.
- **Location:** Yes. The account server stores a country code per device (from Cloudflare request headers), only with an account. IP addresses are used for rate limiting and never stored.
- **Personally identifiable information:** No.
- **Certify Limited Use & Data Handling:** Check all three Chrome Web Store Limited Use compliance boxes; link `https://github.com/Arceonweb3/MetAgent/blob/main/PRIVACY.md`.

### Reviewer Notes (CWS)
> All core features (token pool scanner on DexScreener/Birdeye/GMGN/pump.fun, Portfolio wallet tracker, Discovery feed, Settings, Alerts, and Quick Fill on meteora.ag) work immediately without an account. When opening the toolbar popup for the first time, click **"Skip for now"** on the onboarding screen to jump directly into the extension, or click **"Create account"** with any 8+ character password (no email or login needed) to test the local password vault, auto-lock, and encrypted settings sync.

---

## 4. Firefox Add-ons (AMO) Submission Details

### Checklist
1. Register/sign in at `https://addons.mozilla.org/developers` (2FA required, no registration fee).
2. Upload `MetAgent-v1.9.1-firefox.zip`.
3. Select **"Yes, my add-on uses a build tool"** and upload `MetAgent-v1.9.1-firefox-source.zip`.
4. **Built-in Data Consent (`data_collection_permissions`):** Already configured in `manifest.json`:
   - `required: ["browsingActivity", "websiteContent"]`: the token or wallet address of supported pages is sent to look up its pools.
   - `optional: ["authenticationInfo", "technicalAndInteraction"]`: asked for in the popup and checked before sending (`src/shared/consent.js`).
5. **Platforms:** select Firefox for desktop only. Android is not tested, and its consent screen needs Firefox 142.

### Images to upload
- **Icon:** `assets/icons/icon128.png`
- **Screenshots, in this order (same files as Chrome):**
  1. `docs/store/images/screenshot-1-pools.png`
  2. `docs/store/images/screenshot-2-rug-check.png`
  3. `docs/store/images/screenshot-3-wallet-history.png`
  4. `docs/store/images/screenshot-4-quick-fill.png`
  5. `docs/store/images/screenshot-5-alerts.png`
- The two `promo-*.png` tiles are for the Chrome Web Store only.

### Reviewer Notes & Build Instructions (AMO)
> **Build Instructions (reproduces the add-on's files byte-for-byte):**
> - Environment: Node.js 22+ (`npm ci` installs `esbuild`, `@playwright/test`, `typescript` as devDependencies; runtime has zero dependencies).
> - Command: `npm ci && npm run build` (outputs unminified IIFE bundles to `dist/`).
> - Compare `dist/` with the submitted add-on: every file is identical except `manifest.json`. The store package only drops the Chrome-only keys `background.service_worker` and `use_dynamic_url` from it (`transformManifest` in `scripts/build.js`).
>
> **Note on `addons-linter` `UNSAFE_VAR_ASSIGNMENT` warnings:**
> `content.js`, `content-quickfill.js`, and `popup.js` contain a single centralized DOM sink `setHtml(el, markup)` in `src/config.js` that enforces `html\`...\`` tagged-template escaping on every interpolated value and throws on plain strings (enforced by `tests/structure.test.js`). No untrusted API or page data is ever written via unescaped `innerHTML`.
>
> **Data consent:**
> MetAgent needs Firefox 140+ and uses the built-in consent screen. Its main function is to look up Meteora pools for the token on the page, so the address in the page URL (or the wallet shown on a pump.fun profile) goes to public market APIs. Account sign-in and Telegram/Discord alerts call `permissions.request({ data_collection: ["authenticationInfo"] })` on the user's click. Without `technicalAndInteraction`, no browser name, scan counts or settings sync are sent. Portfolio wallets are public Solana addresses that the user types in; no private keys, payment details or bank data are ever read or sent.
>
> **Testing the Extension:**
> Open any Solana token page (e.g. `https://dexscreener.com/solana/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`) to see the floating widget. Click the toolbar icon and choose **"Skip for now"** to test Portfolio, Discovery, and Settings immediately without creating an account, or click **"Create account"** with any 8+ character password to test the PBKDF2 + AES-GCM password vault.
