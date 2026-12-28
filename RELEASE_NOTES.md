# Release Notes

## [v1.9.1] - 2026-12-29

**Download**: `MetAgent-v1.9.1.zip` from the GitHub release (install steps in the README).

### 🔒 Privacy
- **Clear data consent in Firefox**: MetAgent now declares what it sends and uses Firefox's own consent screen. Firefox asks before an account or a Telegram or Discord alert sends sign-in data, and you can change your choice in `about:addons`.
- **Technical data is your choice in Firefox**: if you turn it off, accounts work without your browser's name, scan counts and settings sync.
- **No more install ID in every browser**: token lookups no longer carry a random ID.
- **Firefox 140 or newer is now required**: older versions have no built-in consent screen.

### 🔧 Fixes
- **Account setup screen**: it had no background, so the Portfolio showed through it on first start.

## [v1.9.0] - 2026-12-28

**Download**: `MetAgent-v1.9.0.zip` from the GitHub release (install steps in the README).

### 🔌 Data sources
- **Free sources replace the paid CoinGecko API**: pools now come from Meteora and DexScreener, and price, market cap, holders, top 10 and dev share from Jupiter. CoinGecko only supplies GT Score and the honeypot flag, which it leaves open for most Solana tokens.
- **Holder data for very new tokens**: Jupiter often has it within minutes of a launch.
- **Alerts feed from Meteora**: it now includes DLMM Pro pools.
- **Failures stay separate**: when one source is down, the others still load.
- **Clearer credits**: the rug check names the source of each value, and the credit line under the pools is gone.
- **Update recommended**: v1.8.0 and older no longer show GT Score and still credit CoinGecko for Jupiter's holder data.

## [v1.8.0] - 2026-12-24

**Download**: `MetAgent-v1.8.0.zip` from the GitHub release (install steps in the README).

### ⚡ Quick Fill
- **Works with Meteora's new create pages**: Create DLMM and Create DAMM v2 now open as a window on `/create`. Quick Fill follows them there, including fee presets, custom fees, the Advanced section and very small market prices, and warns when the pool already exists.
- **DLMM Pro strategies**: fill DLMM Pro pool pages (up to 5 strategies) and Create DLMM Pro (up to 3), with tick spacing instead of bin step. Your own curves work too: strategies are found by name, so the order of the buttons on Meteora doesn't matter. DLMM Pro is a private beta on Meteora, so you need a whitelisted wallet.
- **A hotkey per strategy**: every strategy has its own hotkey, and DAMM v2 has a separate one. The window is now a plain list of strategies without run buttons.
- **Fixed**: strategy buttons were not found after Meteora added animated icons. `edge.meteora.ag` is supported.

### 🧭 Pools and portfolio
- **DLMM Pro** pools and positions in the scanner, Discovery and wallet history.
- **Open limit orders** (DLMM and DLMM Pro) in the Portfolio tab.

### 🛡️ Rug check
- **Possible Proxima launch**: a caution flag for pump.fun tokens that look like they were launched with Proxima.
- **Better top 10 holder share**: pools, lockers, burned tokens and program-owned accounts no longer count as holders.
- **Known issuers**: xStocks and OnRe ONyc are recognised by their on-chain authorities. Copycats are still flagged.
- **Removed**: the "Low FDV" caution. The market cap is already on every token page.

### 🔧 Settings
- **Fixed**: Escape closes a reopened dropdown again instead of leaving the page.

### 👤 Account
- **Password-protected account key**: the key is stored encrypted on your device and can lock itself after a browser restart, 15 or 60 minutes.

## [v1.7.0] - 2026-12-13

Built for the CoinGecko x Superteam "Long Tail" hackathon. **Download**: `MetAgent-v1.7.0.zip` from the GitHub release (install steps in the README).

### 🦎 CoinGecko data
- **CoinGecko is the main pool source**: a token's Meteora DLMM and DAMM v2 pools, price, market cap and FDV now come from CoinGecko's on-chain API. DexScreener is only the fallback when CoinGecko is down or knows no pool. Unverified CoinGecko Meteora pools are hidden without extra Data API checks.
- **Rug check with CoinGecko signals (Beta)**: holders, top 10 share, honeypot verdict and GT Score join the on-chain checks. When CoinGecko's authority data disagrees with the chain, the chain wins and the mismatch is shown. The dev wallet warning is gone; the top 10 share decides.
- **Faster pool alerts from a shared feed**: the watchlist check reads one shared list of the newest Meteora pools (cached 30 s for every install) and scans a watched token on its own only when its pool shows up, or every 10 minutes as a safety net. CoinGecko lists new pools about 20 s after creation.
- **Attribution**: "Powered by CoinGecko API" under every block of CoinGecko data.

### 🔐 CoinGecko proxy
- **The API key stays on the server**: a Cloudflare Worker (`proxy/`) adds the key, forwards only an allowlist of CoinGecko on-chain routes, drops unknown query parameters, caches answers and rate-limits per install and per IP. A gitleaks rule catches CoinGecko keys before they are committed.

### 🧭 Toolbar popup
- **A wallet-style popup on the toolbar icon** (420 × 600) with four tabs: Portfolio, Discovery, Settings and Account. The gear and bell buttons on the pool window and their hotkeys (`Alt + S`, `Alt + P`) open it on Settings or Alerts; the windows over the page are gone.
- **Portfolio**: add up to 10 Solana wallets, your own or tracked (view-only, never in your total), and see their open Meteora LP positions with total value and PnL, free SOL and USDC, and per-position bin charts. The mascot leaps when you are up and falls when you are down. Positions from the last visit show at once while fresh ones load.
- **Discovery**: the 20 best Meteora pools to LP right now, ranked by 24h Fee/TVL, with pools under $10k TVL or $10k volume left out and a rug-risk flag on each.
- **Settings and Alerts**: grouped lists that open sub-pages; Escape goes back.
- **Token logos** from Jupiter where CoinGecko has none.

### 👤 Invisible account
- **No sign-up**: an account is made in the background the first time the popup opens. No email, password or wallet connection, and every free feature still works without the account server.
- **Stats across devices**: scans and opened pools per day (UTC), with a time-saved estimate, on the Account tab.
- **Devices and restore**: see and remove your devices, and restore on another browser with your account key. The key is also backed up in your browser's sync (on by default, can be turned off), so a reinstall joins the same account by itself.
- **Settings sync**: Quick Fill strategies, hotkeys and Telegram/Discord settings follow your account, encrypted in the browser (AES-GCM) so the server can't read them. Bot tokens are not synced.

### 🎨 Look
- **New orange brand look**: logo, mascot, icons and banners recoloured.
- **Main scan window**: fewer colours, drawn from design tokens, with a soft ember light. The filter window is now an accordion.
- **Fonts bundled**: Mona Sans plus Noto for Chinese, Japanese, Korean and Thai tickers.

### 🗑️ Removed
- **Colour presets**: windows use the default look. Old saved preset settings are cleaned up on update.
- **Backup export/import**: replaced by settings sync.
- **"Scan this page"** from the toolbar: the widget still opens by itself on every supported site.

## [v1.6.1] - 2026-11-28

**Download**: `MetAgent-v1.6.1.zip` from the GitHub release (install steps in the README).

### 🔒 Pool Blacklist & Alerts
- **Meteora blacklist stays pool-level**: Flagged pools (`is_blacklisted: true` on Meteora's Data API) still display a **BLACKLISTED** badge on their own pool card (including preset emphasis outlines), but no longer escalate into a token-wide High Risk rug gate that hides clean SOL/USDC pools when a permissionless exotic-quote pool is blacklisted.
- **Watchlist alerts skip blacklisted pools**: `findAlertPool` ignores pools flagged `is_blacklisted: true` so watched tokens don't fire alerts on hidden/zero-TVL pools.

### 🐛 Fixes & Accessibility
- **Filter modal keyboard & screen-reader access**: Condition checkboxes ("Only Active Liquidity", "Hide Gapped Pools", "Verified Quotes Only") are now visually hidden instead of `display: none`, making them reachable by keyboard Tab, toggleable with Space, and visible to assistive technology with a focus ring.
- **Reduced motion & narrow viewports**: `@media (prefers-reduced-motion: reduce)` now overrides higher-specificity Settings animations/transitions without `!important`; narrow screens allow the Alerts footer to wrap cleanly and trim the hotkey recorder button width.
- **Auto-poll backoff on 0-pool pages**: Partial API failures on zero-pool pages now trigger exponential backoff instead of resetting `pollFailures`, and refocusing a window respects active backoff.
- **Modal hotkeys & unsaved edits**: Pool shortcuts (`Alt+1/2/3/C`) no longer fire behind open Filter or Alerts dialogs; Alerts preserves dirty edits if closed via Escape/`Alt+P` while storage is still loading; Settings → General commits a typed public wallet on leave/Escape and reports colour-preset or window-corner save errors on backup import.
- **Wallet LP history & pricing**: Anchored DLMM `days_back` to each query's `startedAt` so preset ranges don't shift mid-pagination; fixed `summary.countable` on complete all-time summaries; updated `scanCapped` notice wording; extended `solUsdPriceFromPairs` to handle SOL-as-base pairs and pick the deepest-liquidity SOL price.
- **Request timeouts & RPC hedging**: Added timeouts to remaining background `ask()` calls (`FETCH_TOKEN_META`, `WATCHLIST_MUTATE`, Quick Fill lookups), capped the tab's `metaDone` set, and guarded aborted hedged RPC losers before firing `fetch`.
- **DLMM Pro pools no longer cost two failed requests each**: DexScreener labels them `DLMM Pro`, which the plain `DLMM` checks in `classifyPoolType` never matched, so every one of them was probed on both Meteora data API hosts and rejected anyway. `isDlmmPro` now classifies them out before the detail phase, like `isDammV1`, and they stay hidden exactly as before. On USDC: 10 detail requests with 6 of them 404 became 6 requests and no 404s, and the six detail slots now go to pools that can actually be shown.

### ⚡ Startup & Scan Performance
- **The scan starts before the page does**: The scanner content script moved from `document_idle` to `document_start` and fires the network scan ahead of the DOM and storage — `prefetchScan` for a token URL, `prefetchWallet` for a wallet URL — with hotkeys, widget corner and collapsed state read in one batched storage call instead of several. In the background, `servePools` answers from the recent-results cache immediately and pushes the fresh payload as `POOLS_ENRICHED` only when it differs, so a repeat view paints from cache. An ambiguous address starts the DexScreener, Meteora search and RPC lookups together but reacts as soon as DexScreener settles, aborting the wasted Meteora pair search; a pair address shares its cache entries with the mint it resolves to.
- **Stylesheets are inlined instead of fetched**: `UI_STYLES` became DOM-free data (`src/ui/style-list.js`) that the build inlines into the bundle, and `shadowHost()` adopts it synchronously through `adoptedStyleSheets` (with a `<link>` fallback where constructable stylesheets are unavailable). No stylesheet requests and no unstyled first paint. The idle pre-warm of the filter, settings and alerts windows is gone — each is built lazily on first open.
- **The pool list patches only what changed**: `renderPoolsView` skips the DOM write entirely when the markup is unchanged; otherwise `patchBlocks` keys top-level blocks by `data-patch-key` and re-parses only the differing ones, so unchanged pool cards and the scroll position survive a repaint (including opening the rug drawer).
- **Wallet LP history caches and totals**: The background merge state gained per-stream cursors and real caching (per-query 5 min, identical URLs 60 s, a closed DLMM pool's positions 30 min, invalidated per pool by `lastClosedAt`), so counting 30D after 90D reads only the pool lists. An unfiltered closed summary takes its PnL and count from the APIs' all-time totals instead of walking every page, and `summaryOf` now follows every filter.
- **Position shapes in fewer RPC calls**: Add events for every uncached position on the page are fetched up front with `encoding: "json"`, and the RPC limiter is wave-priority queued so one position's history cannot starve the rest. Routing follows PublicNode's retention: adds older than 3 days try `mainnet-beta` first with no hedge, and past 5 days PublicNode is skipped. Shape decoding also resolves compiled instructions against address-lookup-table `loadedAddresses`.
- **Quick Fill reuses what the scan already read**: A pool's immutable metadata (mints, symbols, decimals, verified flag, bin step) is kept for 10 min as it arrives, so `quickFillPoolInfo` answers without a request; `POOL_INFO` is pre-warmed as soon as a pool page opens, and route changes come from the Navigation API where available instead of polling alone.

### ⚡ Performance & Maintenance
- **Lighter wallet summary counting**: `countSummary` ticks now repaint only the summary strip and notes (`paintWalletSummary`) when the visible page is already settled, avoiding rebuilding cards and bin charts on every round.
- **Scoped Quick Fill market-price lookup**: `marketPriceButton` scopes to `main` and filters with `textContent` before visibility checks instead of forcing layout with `innerText` on every button in `document`.
- **Code & docs hygiene**: Deduplicated the Meteora search loader in `src/bg/pools.js`, consolidated `visibilitychange` listeners in `src/content.js`, replaced `CLAUDE.md` with contributor-facing [CONTRIBUTING.md](CONTRIBUTING.md), refreshed stale `CODEMAP.md` and CSS references, and fixed a false-positive reserved-hotkey unit test in `tests/backup.test.js`.

## [v1.6.0] - 2026-11-26

**Download**: `MetAgent-v1.6.0.zip` from the GitHub release (install steps in the README).

### 🔒 Rug Check & Safety
- **Token-2022 drainer extensions are now detected**: The rug check reads three more mint extensions that a honeypot can hide behind — `permanentDelegate` (a third party that can move your tokens at will), `defaultAccountState: frozen` (new accounts start frozen, so buyers cannot sell) and `transferHook` (an arbitrary program runs on every transfer). Each one is a hard danger flag; previously a mint carrying them could still be shown as **Safe**.
- **One blacklisted pool is now enough to warn you**: The danger flag used to fire only when *every* matched pool was blacklisted, so a single clean dust pool silenced the warning. Any blacklisted pool now raises it, and the pool itself carries a **BLACKLISTED** badge on its card.
- **Quick Fill auto-start checks both sides**: On a DLMM pool, opt-in auto-start verified only the token amount before pressing the pool's own start button; it now reads the SOL amount back as well. On DAMM v2 it waits for the risk checkbox to actually flip to checked instead of assuming it did.
- **Token names can no longer break Telegram alerts**: Alerts moved to Telegram's HTML parse mode with full escaping, so a token with `\`, `_` or `*` in its name is delivered instead of being rejected; a plain-text retry covers anything the parser still refuses.
- **Pool addresses can't be mistaken for mints**: A Meteora search hit is only treated as "this token has pools" when the hit actually contains the mint, so a pool address can no longer be remembered as a token and produce a false "No Meteora pools".

### 🐛 Fixes
- **"Show Pools Anyway"** applied to the previously scanned token when the button was reused; it now always reads the current mint.
- **Hotkeys**: `Numpad1` vs `Digit1` conflicts were missed and then silently replaced on save; conflicts are now caught and reported, and a duplicate is never seated.
- **Settings**: clicks on Save and the tabs were swallowed when a dropdown closed, custom date ranges in Wallet history were rejected in some timezones, a fast double-click on Import no longer throws, and a slow-loading Alerts window can no longer overwrite a stored Telegram or Discord credential.
- **Wallet history**: one failed page no longer discards all open DLMM pools, returning to a settled page is not repainted by a late reply, positions with unknown PnL are no longer counted as losses, and a capped scan is no longer reported as complete.
- **Pools and alerts**: an alert now links the highest-TVL match instead of the first (which could be a dust pool), SOL-only pools show a price again, unlabelled low-volume Meteora pools past the first six no longer vanish, an unknown 24h fee shows "—" instead of `0`, 24h volume is rescaled with the other quote-repaired numbers, and the base fee on a pool card is rounded like it is everywhere else.

### ⚡ Performance
- Scan results are no longer re-serialized into session storage every 1.5s, the background caches became LRU with a lazy expiry sweep, the 150ms/250ms UI timers pause in hidden tabs, Quick Fill's page queries are scoped instead of scanning the whole document, bin fetches and PDA derivation run in parallel, and ~22 CSS rules dropped `transition: all` for explicit properties.

### 🏗️ Architecture
- The service worker is now the single writer for the watchlist (no more lost updates or duplicate alerts from two contexts), teardown stops every timer, observer and watcher both bundles start, pool cards are patched by key so opening the rug drawer no longer rebuilds the list, watchlist metadata backfill is bounded and retried, and `npm run typecheck` now covers all of `src/`.

### 🎨 Visual
- **Apply button contrast**: `.metagent-wallet-apply` no longer hardcodes white text, so the label stays readable on the light-accent presets. This is the one deliberate pixel change in this release; all other presets are unchanged.

## [v1.5.1] - 2026-11-26

**Download**: `MetAgent-v1.5.1.zip` from the GitHub release (install steps in the README).

### 🔒 Fewer Permissions
- **Dropped the Discord gateway host**: `wss://gateway.discord.gg/*` is gone from `host_permissions`. MV3 `host_permissions` only accept HTTP(S) match patterns and WebSockets don't require a `wss://` host permission — first-time bot login keeps working while Chromium and Firefox ask for one permission less at install.

### 🧹 Clean Teardown
- **Watchers stop when the extension does**: Added `stopChannelWatchers`, `stopHotkeyRecorder`, `stopOverlayWindows`, `stopWidgetCornerWatch`, `stopTheme` and runtime listener teardown, so reloading or disabling MetAgent no longer leaves storage listeners, resize observers or theme watchers attached to the page.
- **Hotkey recorder no longer leaks keystrokes**: Recording a hotkey in Settings now listens on `window` in the capture phase, so the key being recorded never reaches the host page or the global hotkey dispatcher, and `Escape` cancels recording cleanly.

### 🐛 Fixes
- **Discord test alert copy**: The Test button in the Alerts window described a pool type MetAgent does not track; it now matches the Telegram copy ("a Meteora pool").
- **Address and fee-rate formatting**: Simplified `truncateAddr` and `formatFeeRate` to the Solana paths they are actually called with, removing an unused branch and option.

### 🏗️ Build & Docs
- **Build-time manifest validation**: `scripts/build.js` now verifies every manifest asset exists and that `host_permissions` carries no `wss://` or non-HTTP(S) scheme, so a broken manifest fails the build instead of the browser.
- **README gallery**: Added the promo banner, hero loop and feature gallery (pools, rug check, quick fill, wallet history, presets).

## [v1.5.0] - 2026-11-21

**Download**: `MetAgent-v1.5.0.zip` from the GitHub release (install steps in the README).

### 📊 Wallet LP History
- **LP history on wallet & profile pages**: Automatically switches to LP history on GMGN, pump.fun, Solscan, and Jupiter wallet pages (DLMM + DAMM v2, Open & Closed, 5 cards per page, USD/SOL toggle, search, token hiding, and time ranges including typed custom dates).
- **Live bin liquidity chart & strategy decoding**: Open DLMM cards display an on-chain liquidity bin distribution chart and decoded strategy shape (Spot, Curve, Bid-Ask, or weighted mixes).
- **Faster summaries & caching**: Closed pool histories are cached across time ranges; unfiltered closed summaries read per-pool totals directly.

### 🔔 Alerts & Security
- **Discord DM alerts & redesigned Alerts window**: Added Discord bot DM support alongside Telegram in a unified two-pane Alerts window with built-in Setup & How-to guides.
- **Strict Telegram validation**: Bot tokens and chat IDs are validated strictly across UI, background message router, alerts runner, and backup imports before any request reaches `api.telegram.org`.
- **Hardened URL & host checks**: Exact domain matching (`onHost`), Solana-anchored Birdeye path matching, lowercased DexScreener ignore-list filtering, 32-byte public-key verification, and a rate-limited Shadow DOM host guard.

### ⚡ Quick Fill & Settings
- **Opt-in Auto-start**: Per-strategy auto-submit toggle on DLMM/DAMM v2 pool pages (off by default, never on create pages, wallet still confirms).
- **Window corner picker**: Choose any of the 4 viewport corners in Settings → General.
- **Exact price offset math**: Fixed integer/fractional truncation in `applyOffset` (e.g., `1,000.5` + `10%` → `1100.55`).

### 🏗️ Architecture & Fixes
- **pump.fun profile layout**: Follows pump.fun's rebuilt three-column profile page, so `/profile/<username>` opens the wallet LP history again; the previous header is still read during a partial rollout.
- **ES Modules + `esbuild` build pipeline**: Migrated all 66 modules under `src/` to standard ES modules bundled into unminified IIFE files in `dist/` (`src/manifest.json` → `dist/manifest.json`). End-user release `.zip` installation remains zero-dependency.
- **Firefox minimum version**: Bumped Gecko `strict_min_version` to `121.0` for CSS `:has()` support.
- **Stability & math fixes**: Fixed phantom `$1` dilution in single-sided `combineShapes`, `0 * Infinity` `NaN` guard in `positionBins`, `formatUSD` rounding boundaries, negative zero in `formatPctChange`, bounded background caches, modal/hotkey save races, stale wallet retry cancellation, and deduplicated two-pane modal CSS.

## [v1.4.0] - 2026-11-13

**Download**: `MetAgent-v1.4.0.zip` from the GitHub release (install steps in the README).

### ⚡ Quick Fill on Meteora
- **Fill forms by hotkey**: On Meteora pool and Standard create pages, hotkeys (`Alt + 1` to `Alt + 5` by default) fill the position and create-pool forms from your saved strategies.
- **It only fills, it never submits**: Every click is checked first. Submit, wallet, swap and lock buttons are never pressed, and "Permanently lock" and Start Time are never touched.
- **Balances**: Add your **public** wallet address to fill amounts as a % of your balance. Balances are read through public Solana RPCs and stored only in your browser.
- **Strategies per page**: Add and delete strategies (up to 5 on a DLMM pool, 3 per create page). On a DLMM pool page the Quick Fill window sits right next to Meteora's Swap button.
- **Single-key hotkeys**: A strategy hotkey can be a plain letter or digit; it doesn't fire while you type in a field.
- **Wider DLMM range**: "Range above" goes up to 2000%.
- **Create DLMM price**: The price offset is applied to the current market price, also when you press a strategy twice. Without a market price, a price you typed is kept (the offset is not applied, and the status says so).

### ⚙️ New Settings Window
- **One window for everything**: The gear button (or `Alt + S`) opens Settings: strategies, wallet address, colours, backup and every hotkey, grouped in a side navigation with compact forms.
- **Backup**: Export your strategies, wallet address, hotkeys, Telegram settings and colour preset to a file, and import it on another browser or computer. A failed save is reported instead of silently ignored.
- **Collapse by hotkey**: The collapse button is gone; `Alt + M` collapses and expands the widget. Opening another token on the same site opens it again.

### 🎨 Look & Feel
- **7 colour presets**: Default, Amethyst, Blaze, Candy, Jungle, Crimson and Midnight, applied to every MetAgent window in all tabs.
- **Clearer presets**: On Amethyst, Blaze and Candy, active buttons and value colours keep the preset's colour instead of turning grey. Amethyst, Blaze, Candy and Midnight get thin outlines on badges and chips and a subtle shadow under solid buttons.
- **Unaffected by the site**: Every MetAgent window is isolated from the page, so a trading site's styles can't break it, and the widget comes back if the page removes it.
- **Calmer windows**: The widget sits flush in the bottom-right corner, windows open and close with short animations, and hover tooltips and window dragging are gone.
- **Accessibility**: Every control has a name for screen readers and a visible keyboard focus.

### 📊 Pools & Prices
- **New pools show up sooner**: Pools DexScreener hasn't listed yet appear right away; their DexScreener-only values shimmer until it does.
- **No false "no pools"**: When DexScreener or Meteora doesn't answer, the widget shows an error with Retry instead of "No pools" (whose Create links could lead to a duplicate pool).
- **Better prices**: Wrong DexScreener USD prices for pairs in less common quote tokens are repaired before the benchmark, and PYUSD, USDG and USDS count as $1 like USDC and USDT.
- **Rug check**: Shows "Unchecked" instead of "Safe" when the on-chain checks couldn't run.
- **Lighter polling**: A window you aren't using refreshes 4× slower and catches up when you return.

### 🔔 Alerts
- **Never lost**: A browser alert goes to an open MetAgent tab (the one you set it in, if still open). With Telegram off, a watched token stays on the watchlist until a tab could show its alert.
- **No surprise alerts**: Pools hidden by "Verified Quotes Only" no longer trigger an alert.
- **Faster checks**: The background check scans three watched tokens at a time.
- **Telegram**: The bot token stays out of browser sync and password managers; problems are shown in the alerts window until you can read them; the setup fits phone-width screens.

### 🌐 Sites
- **New**: FOMO, Titan, **Birdeye Terminal** (birdeye.so now redirects there), DEXTools Solana pairs, Jupiter swap pages (`?sell=…&buy=…`), Raydium swap pages, Axiom `/token/` pages and GMGN referral links.
- **Fewer false tokens**: Wallet, profile and other-chain pages (e.g. a GMGN wallet or a BSC token) are no longer read as Solana tokens.

### 🐞 Fixes
- **Backup export**: Exporting no longer closes the Settings window or resets the scanner.

## [v1.3.4] - 2026-11-01

### ⚡ Faster Pool Display
- **Pools in ~30-250ms instead of ~200-700ms**: Labeled DLMM / DAMM v2 pools from DexScreener are shown as soon as it answers, without waiting for the Meteora search and the on-chain safety check. Exact fees, bin step, Meteora-only pools and the safety rating follow about half a second later; the safety pill shows "Checking…" meanwhile.
- **Background stays ready**: The background worker is kept awake while you use a supported site, and token/pair address lookups survive worker restarts (`storage.session`), so the first click after idle is fast too.
- **Fewer repeated requests**: Pools the Meteora Data API doesn't know are retried after 15s instead of on every poll, and zero-pool tokens no longer trigger an extra DexScreener pair lookup on each poll.

### 🎨 Redesigned Alert & Create Pool UI
- **No-pools card**: One consistent button style. Both / DLMM / DAMM v2 sit joined on top of the Notify button, with color dots marking the pool type.
- **Create pool links**: "Create DLMM" and "Create DAMM v2" open Meteora's standard (non-launch) create pages.
- **Pinned bar for a missing pool type**: When a token has only one pool type, a "Notify me / Create" bar stays pinned to the bottom of the pool list, no scrolling needed.

### 🧹 Removed
- **Manual refresh**: Removed in favor of the 1.5s live auto-refresh.

## [v1.3.3] - 2026-10-31

### 🧹 Removed
- **5m Volume CV Wash-Trading Scanner**: Removed the 5-minute candle volume CV check and the 1h bot-volume detection. In practice they did not reliably separate wash-traded tokens from organic ones. The Stage 1 safety drawer now shows Freeze Auth, Transfer Tax, Holders, Pool Age and Mint Auth. MetAgent no longer calls GeckoTerminal, and its host permission was dropped.

### ⚡ Improvements
- **Faster Scans**: Without the candle fetch, the second scan phase only runs when Meteora pools still need detail enrichment.
- **Faster Auto-Poll Backoff**: Failed polls now retry at 1.5s → 3s → 6s → 12s → 24s (3s → 48s on zero-pool pages) instead of up to 60s.
- **Codebase Cleanup**: Simplified token navigation/scan reset, a single watchlist refresh path across tabs, shared pool display names, and removed defensive checks for helpers that always exist.

## [v1.3.2] - 2026-10-30

### 🚀 Improvements
- **Removed "Untrusted Quote Asset" Warning**: Completely removed the legacy `untrusted_quote` hard flag from the Stage 1 safety evaluation. Tokens primarily paired against custom tokens (such as PumpSwap pairs quoted against `PUMP` or other community tokens) are no longer incorrectly flagged as risky or untrusted.

## [v1.3.1] - 2026-10-30

### 🚀 Custom Pairs & Market Depth Fixes
- **PumpSwap & Custom Pair Inclusion**: Fixed an issue where non-SOL pairs (such as PumpSwap pairs paired against custom tokens like `NIO`) were categorized as untrusted and excluded from market benchmarks. MetAgent now evaluates all liquid pairs (including PumpSwap and custom Pump.fun pairs) weighted by depth ($\sqrt{\text{TVL} \times \text{Vol}}$) so Meteora pools accurately reflect discounts or dislocations vs. primary trading markets.
- **Inverted Quote-Side Pricing**: Added inverted pricing calculation ($\text{priceUsd} / \text{priceNative}$) for custom pairs where the watched token is on the quote side (`OTHER / TOKEN`), plus dynamic SOL price conversion when `priceUsd` is not yet indexed on new pools.
- **DEX Pair Mint Resolution**: Fixed target mint extraction from DEX pair URLs so pairs quoted against `USDC`, `USDT`, or other majors on the base side correctly resolve the underlying token mint rather than the quote token.
- **Continuous 0-Pool Auto-Discovery**: Auto-polling now remains active on token pages with zero pools (at a gentle 3s cadence) so newly launched DLMM or DAMM v2 pools appear live without a manual page refresh.
- **Drained Pool Yield Bug**: Normalized depleted/drained pools (TVL < $1.00 USD) to `tvl = 0` and `fee24hPct = null`, preventing absurd percentage yields (e.g. 178,000,000%) or stale cached TVL displays.
- **Removed Redundant Manual Refresh Hotkey**: Fully transitioned to automated 1.5s live polling.

## [v1.3.0] - 2026-10-30

### 🚀 New Features
- **Safety Rating Without Meteora Pools**: Tokens with zero Meteora pools now still display their live Stage 1 safety rating (`Safe ✓`, `Warn (N)`, `Risk (N)`), expandable 6-tile anti-rug breakdown drawer, and caution/danger banners via direct Solana RPC mint inspection + cross-DEX pair telemetry.
- **Instant Two-Phase SWR Scanning & 1.5s Live Auto-Polling**: Immediate Phase 1 pool rendering paired with background Phase 2 safety/detail enrichment, 60-second stale-while-revalidate caching on token switches, and 1.5-second live auto-refresh while visible.

### 🐛 Fixes
- **Eliminated False `-100%` / `+100%` Price Gaps During Heavy Influx**: Pool USD price is now derived from Meteora's live active-bin `current_price` + quote USD price, compared against a liquidity-weighted median market benchmark, and reconciled against DexScreener CDN cache lag when all active pools move together.
- **Stricter Solana Mint Account Verification**: `parseMintAccountRpc` now verifies `SPL Token` / `Token-2022` program ownership and `parsed.type === "mint"` so non-mint wallet or token accounts cannot produce false `Safe ✓` ratings.

### ⚡ UI & Codebase Improvements
- **Streamlined Cards & Zero-Pool View**: Removed redundant USD price/pool-copy clutter on pool cards, removed the unused Recent History drawer/hotkey, and unified the zero-pool view with consistent spacing and embedded alert controls.
- **Full Codebase Consolidation**: Unified pool/quote classification in `src/shared/pools.js`, deduplicated filter modal, card header/banner, background cache/resolution, and SPA session-reset logic, and pruned all dead helpers and orphaned CSS rules.

## [v1.2.0] - 2026-10-30

### 🚀 New Features
- **Stage 1 Anti-Rug & Wash-Trading Gate**: Added on-chain mint authority/freeze/Token-2022 transfer-fee checks, 5m candle wash-trading detection, protective high-risk pool gate, and rich Telegram alert telemetry.

## [v1.1.1-beta] - 2026-10-29

### 🔒 Security
- **Fixed XSS via token names**: Token symbols and names from DexScreener (chosen by token creators) were inserted into the widget as raw HTML, which allowed script execution on the host trading site. All API-sourced and stored values are now escaped. **Please update.**

### 🐛 Fixes
- **Watchlist entries no longer get lost**: The background alert check could overwrite tokens added while it was running. It now re-reads the watchlist and only removes tokens it alerted on.
- **No more duplicate alerts**: Overlapping background checks (timer + "check now") are prevented.
- **Telegram alerts with `_` or `*` in token names** are now escaped and display correctly.
- **Stricter address detection**: Only valid Base58 Solana addresses are detected (excludes `0`, `O`, `I`, `l`).

### 🛠️ Internal
- All watchlist storage updates go through one queued helper (`MetAgent.updateWatchlist`).
- Toolbar-click injection now reads the script list from `manifest.json` (single source of truth).
- Added unit tests (`npm test`) for formatters, address extraction, pool normalization, filtering, and watchlist storage.

## [v1.1.0-beta] - 2026-10-06

### 🚀 New Features
- **DLMM vs. DAMM v2 Pool Alert Selection**: When scheduling an alert for an unlaunched or newly created token, users can now choose between **DLMM**, **DAMM v2**, or **Both (Any)** directly on the card with live button feedback (`Notify me (DLMM)` / `Notify me (DAMM v2)` / `Notify me (Both)`).
- **Interactive Watchlist Target Cycling**: Manage active watched tokens in the Watchlist tab with colored pool target chips (`DLMM` in cyan, `DAMM v2` in orange, `Both` in purple). Tapping any chip cycles the alert target instantly (`Both` → `DLMM` → `DAMM v2` → `Both`) with real-time persistence.
- **Target-Aware Background Polling**: Background monitoring checks specifically for the chosen pool architecture (DLMM vs. DAMM v2) across Meteora Data APIs and DexScreener, ensuring users only receive notifications for the pool type they requested.
- **Reversible Alert Controls**: Added a 1-click `Remove alert` link directly on the empty state card, allowing instant alert cancellation without needing to open the Watchlist modal.

### ⚡ Improvements
- **Telegram & Watchlist Modal Layout Polish**: Standardized height, padding, and spacing across the Telegram Setup, Watchlist, and How-To Guide panes, eliminating awkward margins and stuck footers.
- **Dynamic Status Feedback**: Live status bar alerts confirm target updates (`Alert set to DLMM ✓`, `Alert set to DAMM v2 ✓`, `Alert set to Both ✓`).
- **Refined Empty States**: Informative empty state guides and streamlined auto-save indicators.

### 📚 Documentation
- Updated `README.md` and `CODEMAP.md` detailing the pool-type selection workflow, watchlist cycling, and notification architecture.
