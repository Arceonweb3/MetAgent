# MetAgent Privacy Policy

_Last updated: December 29, 2026_
_Maintained by MetAgent Contributors ([Arceonweb3](https://github.com/Arceonweb3/MetAgent))_

MetAgent is an independent, read-only browser extension for Solana liquidity providers on Meteora. **It has no advertisements or third-party trackers, and no data is sold.** To work, it sends the public token and wallet addresses of the supported pages you open to the services listed below.

---

## 1. Summary

- **What leaves your browser on its own:** the public token, pool or wallet address of a supported page, so that MetAgent can look up its pools. Everything else is only sent when you set up an account or alerts.
- **No tracking or ads:** MetAgent does not run analytics, telemetry trackers, fingerprinting, or advertising scripts.
- **No email, name, or wallet connection:** All core features work without creating an account (**Skip for now** during onboarding).
- **No private keys:** MetAgent never asks for, stores, or transmits Solana wallet private keys or seed phrases. Quick Fill only accepts **public** Solana wallet addresses and explicitly rejects strings shaped like private keys.

---

## 2. Data Processed to Provide Extension Features

### On-Page Token & Wallet Scanner
When you visit a supported trading site or wallet profile page (DexScreener, Birdeye, GMGN, Axiom, BullX, Photon, Defined, Solscan, pump.fun, Raydium, Jupiter, FOMO, Titan, DEXTools):
- MetAgent reads the **public Solana token mint, pool address, or wallet address** from the page URL. On pump.fun profile pages it reads the wallet address from the page itself.
- That public address is sent from the background service worker to public market/chain APIs to fetch pool metrics, token metadata, and LP history:
  - **DexScreener** (`api.dexscreener.com`)
  - **Meteora Data APIs** (`dlmm.datapi.meteora.ag`, `dlmm-pro.datapi.meteora.ag`, `damm-v2.datapi.meteora.ag`)
  - **Public Solana RPCs** (`solana-rpc.publicnode.com`, `api.mainnet-beta.solana.com`)
  - **MetAgent Proxy** (`metagent-proxy.metagent.workers.dev`) — forwards public token addresses to an allowlisted set of Jupiter, CoinGecko and Helius endpoints, and serves a shared list of new Meteora pools, so no API key ships in the extension. Those services see the proxy, not you. Requests carry no ID; the proxy limits requests by IP address. (Versions up to 1.9.0 sent a random install ID.)

### Portfolio & Quick Fill
- **Portfolio wallets:** Public wallet addresses you add stay in your browser's `storage.local` and are sent only to Meteora Data APIs and public Solana RPCs to load open LP positions, limit orders, and free SOL/USDC balances.
- **Quick Fill (`meteora.ag`):** Your strategies, hotkeys, and optional public wallet address are stored locally in `storage.local` (and optionally synced end-to-end encrypted if you enable an Account). Form auto-submission is opt-in and off by default; transactions are always signed in your own wallet.

### Telegram & Discord Alerts
- Watched token mints, Telegram bot tokens / chat IDs, and Discord bot tokens / user IDs are stored locally in `storage.local`.
- **Bot tokens never leave your browser** except when talking directly to `api.telegram.org` or `discord.com` to deliver your alerts.
- Watchlist alerts only transmit to Telegram or Discord when a new pool is detected for a token you explicitly watched.

---

## 3. Optional Account & Password Vault (`metagent-api.metagent.workers.dev`)

During first-run onboarding you can choose **Skip for now** (using all scanner, Portfolio, Discovery, Quick Fill, and alert features without an account) or **Create / Import an account**:

- **Local Password Vault:** Your account credentials (`accountKey` + `deviceToken`) are encrypted locally using **PBKDF2-SHA-256 (600,000 iterations) + AES-256-GCM** and stored in `storage.local`. Your password is never stored or sent anywhere. Unlocked session keys live only in `storage.session` (RAM) and are automatically cleared when you lock the account, hit your auto-lock timeout, or restart your browser.
- **What the Account Server Stores:**
  - Cryptographic hashes of your `MA-XXXX-...` recovery key and per-browser `deviceToken` (no email, name, wallet address, or IP address is stored).
  - A random ID per browser, so that one browser is not listed twice.
  - Your device list (generic browser/OS label such as `Chrome · macOS`, country code from Cloudflare request headers, and timestamps).
  - Anonymous per-UTC-day counters of token scans and opened pools (kept up to 365 days).
- **End-to-End Encrypted Settings Sync (optional, toggleable):** Quick Fill strategies, hotkeys, and Telegram/Discord chat/user IDs (never bot tokens) can sync across your devices. They are encrypted in your browser with a key derived from your `accountKey` (HKDF + AES-256-GCM) before upload, so the MetAgent server cannot read them.
- **Browser Sync Key Backup (optional, toggleable):** When enabled, your `accountKey` is stored in `storage.sync` so other browsers signed into the same Chrome/Firefox sync profile (and Firefox reinstalls) can sign back in. Removing the extension in Chromium wipes `storage.sync`.

---

## 4. Your Consent in Firefox

Firefox (140 or newer) asks for these data types, and MetAgent follows your choice:

| Firefox data type | What MetAgent sends | When |
|---|---|---|
| Browsing activity (required) | The token, pool or wallet address in the URL of a supported page | When you open such a page |
| Website content (required) | The wallet address shown on a pump.fun profile page | When you open such a page |
| Authentication information (optional) | Your MetAgent account key and device token; your own Telegram or Discord bot token, only to that service | Only after you allow it while creating an account or testing alerts |
| Technical and interaction data (optional) | Browser and system name, daily scan counts, encrypted settings sync | Only with an account, and only while this is allowed |

Without technical data, an account still works: this browser is listed as "Browser", with no scan counts and no settings sync. You can change the optional types at any time in `about:addons` → MetAgent → **Permissions and data**.

---

## 5. Permissions Explained

- **`storage`**: Persist local settings, watchlist, portfolio wallets, encrypted account vault (`storage.local`), unlocked session state (`storage.session`), and optional key backup (`storage.sync`).
- **`alarms`**: Schedule background watchlist checks (every 1 minute), optional account/settings sync (every 15 minutes), and optional account auto-lock timers.
- **`declarativeNetRequestWithHostAccess`**: Strips the `Origin` header exclusively on MetAgent's own background requests to `api.mainnet-beta.solana.com` (which rejects browser-extension `Origin` headers). Never modifies website requests.
- **`host_permissions`**: Strictly limited to the 10 API hosts listed above; no `<all_urls>` access.

---

## 6. Your Controls & Data Deletion

- **Use without an account:** Click **Skip for now** on onboarding, or leave Account unused.
- **Disable sync or backup:** Toggle off under **Account → Settings sync** and **Account → Key backup** (turning off Key backup also removes the backup from `storage.sync`).
- **Delete devices / revoke access:** Remove any device under **Account → Devices** (revokes its token immediately) or clear local state with **Lock** / **Forgot password? → Reset & import**.
- **Uninstall:** Removing the extension immediately deletes all local extension storage (`storage.local`, `storage.session`, and in Chromium `storage.sync`).

---

## 7. Disclosures & Contact

- **Meteora DLMM Referral Code:** Links to Meteora DLMM pools opened from MetAgent include `?referral_code=9AY32DUVFD` at no extra cost to you.
- **Affiliation Disclaimer:** MetAgent is an independent, source-available project by MetAgent Contributors and is **not affiliated with, endorsed by, or connected to Meteora**.
- **Support:** Questions or privacy requests can be opened via GitHub Issues on [Arceonweb3/MetAgent](https://github.com/Arceonweb3/MetAgent) or on [Discord](https://discord.gg/wDDdTnfF6P).
