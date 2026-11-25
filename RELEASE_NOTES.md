# Release Notes

## [v1.6.0] - 2026-11-25

**Download**: `MetAgent-v1.6.0.zip` from the GitHub release (install steps in the README).

### 🌐 Unified Multi-Chain Support (Solana + 5 EVM Chains)
- **Meteora + Delta Liquidity in one extension**: Added full support for **Delta Liquidity** Uniswap **V4** and **V3** pools across **Robinhood** (`4663`), **Base** (`8453`), **BNB Chain** (`56`), **Arc** (`5042`), and **Elysium** (`99901`) alongside **Solana** Meteora **DLMM** and **DAMM v2**.
- **Chain Allowlist & Optional EVM Permissions**: Added a **Chains** card in Settings → General so you can toggle each of the 6 chains individually. EVM RPC hosts and GoPlus Security live in `optional_host_permissions`; disabled chains are ignored by the scanner, router, wallet view, and alert runner (paused watchlist entries stay stored until re-enabled).
- **Chain Badge & Expanded Site Support**: Every token view now displays its chain badge (`SOL`, `RH`, `BASE`, `BNB`, `ARC`, `ELY`), and URL detection spans EVM explorers (BaseScan, BscScan, Blockscout, Arc Explorer, Elysium Explorer), GeckoTerminal, Uniswap, DeBank, Photon Base/BNB, and merged multi-chain rules on DexScreener, GMGN, Axiom, BullX, Defined, Birdeye, pump.fun, FOMO, and DEXTools.
- **100% Public EVM Pipeline & Anti-Rug**: EVM pool discovery, V3/V4 fee tiers, tick spacings, and pre-DexScreener pool lookups run via public DexScreener + EVM RPC + Multicall3 with zero calls to Delta private endpoints. EVM safety checks combine GoPlus Security with an automatic on-chain RPC bytecode & proxy audit fallback (for Arc/Elysium and unindexed tokens).

### 📊 Shared Multi-Chain Wallet LP View
- **One Wallet View for Solana & EVM**: Built a shared `WalletView` model and unified renderer serving both Solana Meteora LP history (1-year coverage) and on-chain EVM Uniswap V3/V4 + Delta Ladder positions (`last N blocks` coverage).
- **On-Chain EVM Positions & Ladder Charts**: Inspect open V3/V4/Delta Ladder positions with live unclaimed fees, ladder rung histograms, shape classification (`Spot`, `Curve`, `Bid-Ask`), USD / Native (`ETH`, `BNB`, `HYPE`, `USDC`) switching, chain filter chips, dust/token hiding, and recent closed/fee-claim events with explorer transaction links. Missing on-chain metrics (such as EVM PnL) honestly show `—`.
- **Session-Only Preferences**: Wallet view preferences (unit, dust/empty filter, hidden tokens) remain session-only and are never persisted.

### ⚡ Unified Quick Fill & Backup v3
- **Quick Fill on `deltaliquidity.app`**: Added a dedicated Delta Quick Fill bundle (`dist/content-quickfill-delta.js`) sharing the core safety guards (`safeClick` / opt-in `startPosition`), hotkeys (`Alt + 1`–`Alt + 5`), and Settings UI under **Meteora** and **Delta** sub-headers. Supports Delta Ladder builder and Create Pool forms across all 5 EVM chains.
- **Dual Public Wallet Fields**: Settings → General now stores separate read-only public Solana and EVM wallet addresses, each with strict private-key and seed-phrase rejection without echoing.
- **Per-Chain Persisted Filters**: Pool filters now adapt to the active venue (DLMM Bin Steps vs. Uniswap Tick Spacings) and persist independently per chain in `metagent_filters`.
- **Backup v3**: Exports and imports both Meteora and Delta Quick Fill stores, both wallets, enabled chains, per-chain filters, hotkeys, Telegram, Discord, theme, and widget corner while remaining backward-compatible with MetAgent v2 and Quick Fill v1 backups.

### 🎨 Delta Preset & Multi-Chain Alerts
- **Delta Colour Preset**: Added the 8th colour preset (**Delta**: zinc dark + emerald green with outline + lift emphasis and recoloured logo) in a 4×2 preset grid.
- **Multi-Chain Watchlist & Alerts**: Watchlist entries are keyed by `(chain, address)` (automatically normalizing legacy Solana entries on read), show chain badges, cycle venue-specific targets (`DLMM` / `DAMM v2` vs. `Uni V4` / `Uni V3`), and send chain-prefixed Telegram/Discord alerts with `Trade on Meteora` or zero-referral `Open on Delta` buttons.

### 🔍 EVM Data Coverage & Hook Awareness
- **BNB Chain LP positions now load at all**: the configured 45,000-block `eth_getLogs` window exceeded both BSC RPCs' 10,000-block cap, so every log query failed and no ladder, direct V4 or closed position was ever found on BNB Chain. Every chain's window, concurrency and retry behaviour is now set from that RPC's measured limits, with adaptive range halving and rate-limit back-off.
- **Full-history wallet coverage where the RPC allows it**: Robinhood and Elysium scans now reach the first Delta block (Robinhood's old window covered 8.6% of chain history, hiding roughly half of all ladder wallets). Arc went from ~1 hour to ~3 days by using the endpoint that actually serves logs. Coverage notes state the span really scanned and say "all-time" only when a scan reached the start with no refused chunk.
- **Closed ladders are no longer lost**: a burned V4 position is gone from the Position Manager, which silently dropped every closed/fee event on fully exited wallets (one Elysium wallet with 827 `PositionClosed` events showed none). The pair is now resolved from the pool id the LadderManager logs at open time.
- **Position dates**: open and closed EVM rows show when they opened/closed and how long they were held, read from their event's block.
- **Exact Uniswap V4 fee tiers & tick spacings**: both now come from the pool's own `Initialize` record instead of hashing guesses, which only worked for hookless pools — 91% of Base and 95% of Elysium V4 pools are hooked.
- **No invented yields**: a V4 pool whose fee belongs to its hook (dynamic fee, or a 0% PoolKey behind a fee-taking hook) shows "—" for fee tier and 24h fees instead of "$0.00 / 0.00% Fees/TVL" on a pool doing real volume.
- **Hook visibility**: V4 pool cards carry a `HOOK` badge naming what the hook may do, in the warning colour when it can run on liquidity removal.
- **Values for unlisted tokens**: positions in tokens DexScreener does not price are valued from the pool's own price against a priced counter-token.
- **Base's 0.02% V3 tier** (fee 200 / tick spacing 4) is now probed during pre-DexScreener pool discovery.

### 🛡️ Anti-Rug Accuracy (EVM)
- **Proxy tokens are actually audited**: the heuristic scan read the proxy's own code, which holds none of the token's logic, so every proxied token looked clean. It now follows the implementation (EIP-1967, the legacy OpenZeppelin slot, a public `implementation()`, a beacon, or an EIP-1167 stub) and audits the code that runs.
- **Immutable clones are no longer called upgradeable**: an EIP-1167 clone hard-codes its implementation, and flagging it as "logic may change" affected a third of the Arc tokens sampled.
- **More ways a contract can trap an LP**: the scan now looks for `setPaused`/`pause(bool)`/`togglePause`, `freeze`/`freezeAccount`, trading on/off switches, max-transaction and max-wallet caps, balance seizure, further blacklist and mint spellings, and `upgradeTo` entry points. `burnFrom` is no longer treated as a risk.
- **Unchecked is no longer shown as safe**: GoPlus answers "OK" with whole fields missing on every chain, and a missing field was read as "not risky". Those are now listed as unavailable checks instead of contributing to a confident verdict.
- **Rate limits told apart from missing records**: a GoPlus `4029` was reported as "token not indexed yet"; it now says the request was rate-limited and is retryable.
- **Equal severity across chains**: an owner who can pause, freeze, gate trading or blacklist is a hard flag whether that was learned from GoPlus or from bytecode — chains without GoPlus coverage are no longer treated more leniently.
- **Regulated-asset whitelist is per chain**: it is keyed by `(chain, address)`, so an exemption can't carry to another chain's contract at the same address.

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
