# MetAgent — Code Map & Fast Reference Index

> **Purpose**: Instant navigational index for developers and AI assistants to locate, inspect, and modify any feature, style, or algorithm in the MetAgent codebase without searching through multiple files.

---

## ⚡ Quick-Find Lookup Table

| If You Want To Edit / Fix... | Primary File | Key Functions / Selectors | Lines (Approx.) |
| :--- | :--- | :--- | :--- |
| **Draggable Window & Boundary Clamping** | [src/widget/draggable.js](src/widget/draggable.js)<br>[styles/widget.css](styles/widget.css) | `MetAgent.setupDraggable`<br>`MetAgent.restoreWidgetPosition` | `draggable.js`: L8–L108<br>`widget.css`: L80–L105 |
| **Live Refresh & 1.5s Auto-Polling (backoff, pause when hidden)** | [content.js](content.js) | `MetAgent.refreshLive`<br>`MetAgent.startAutoPoll`, `MetAgent.applyPoolsResult` | `content.js`: L150–L260 |
| **Collapsed State (synced across tabs)** | [content.js](content.js) | `MetAgent.setCollapsed`, `storage.onChanged` (`metagent_widget_collapsed`) | `content.js`: L260–L320 |
| **Shared Pool Helpers (content + background)** | [src/shared/pools.js](src/shared/pools.js) | `TRUSTED_QUOTE_MINTS`, `classifyPoolType`, `isTrustedQuotePool`, `isDammV1`, `isMeteoraDex`, `meteoraPoolUrl`, `meteoraCreatePoolUrl`, `findAlertPool`, `getMissingPoolTypes` | L1–L170 |
| **Anti-Rug Engine (Stage 1)** | [src/shared/rugcheck.js](src/shared/rugcheck.js)<br>[background.js](background.js)<br>[src/cards.js](src/cards.js) | `evaluateTokenRugRisk`, `parseMintAccountRpc`<br>`fetchMintSecurityRpc`<br>`isRugGateBlocking`, `.metagent-rug-gate`, `.metagent-rug-drawer` | `rugcheck.js`: L1–L290<br>`background.js`: L60–L205 |
| **Notify Card (missing pool types)** | [src/cards.js](src/cards.js) | `MetAgent.notifyTargetsFor`, `notifyCardHtml`, `missingPoolCardHtml`, `missingPoolBarHtml`, `bindNotifyCard` | L85–L220 |
| **Hotkey Settings Modal & Shortcut Recorder** | [src/settings.js](src/settings.js)<br>[styles/settings.css](styles/settings.css) | `MetAgent.createSettingsModal`<br>`MetAgent.updateSettingsModalUI` | `settings.js`: L1–L280<br>`settings.css`: L8–L130 |
| **Telegram Alerts & Watchlist Modal** | [src/notifications/modal.js](src/notifications/modal.js)<br>[styles/notifications.css](styles/notifications.css) | `MetAgent.createNotificationsModal`<br>`MetAgent.loadNotificationsData` | `modal.js`: L9–L330<br>`notifications.css`: L7–L650 |
| **Telegram Settings & Persistence** | [src/notifications/storage.js](src/notifications/storage.js) | `saveNotificationSettings`<br>`getNotificationSettings` | `storage.js`: L9–L95 |
| **Watchlist Storage (queued writes)** | [src/notifications/storage.js](src/notifications/storage.js) | `MetAgent.updateWatchlist`<br>`findWatchlistItem`, `isSameMint` | `storage.js`: L96–L150 |
| **Watchlist State & DOM Renderer** | [src/notifications/watchlist.js](src/notifications/watchlist.js) | `renderWatchlist`<br>`removeWatchlistItem` | `watchlist.js`: L9–L190 |
| **Configurable Terminal Hotkeys Dispatcher** | [src/widget/hotkeys.js](src/widget/hotkeys.js)<br>[src/state.js](src/state.js) | `MetAgent.setupGlobalHotkeys`<br>`eventMatchesHotkey` | `hotkeys.js`: L9–L170<br>`state.js`: L20–L45 |
| **Filter Modal Popup (Markup & Controls)** | [src/modal.js](src/modal.js) | `MetAgent.createFilterModal` | L10–L180 |
| **Base Fee Tiers (Grid & Meteora Presets)** | [src/modal.js](src/modal.js) | `standardBaseFees`, `#metagent-chips-basefee` | L480–L540 |
| **Min 24h Fees/TVL Slider & Match Badge** | [src/modal.js](src/modal.js) | `#metagent-slider-ratio`, `ratioMatchBadge` | L545–L615 |
| **Filter Modal Sync & Live Indicators** | [src/modal.js](src/modal.js) | `MetAgent.updateFilterModalUI` | L410–L660 |
| **Filter State Defaults & Reset Logic** | [src/state.js](src/state.js) | `defaultFilterState`, `isFilterActive` | L9–L62 |
| **Pool Filtering & Sorting Algorithm** | [src/api.js](src/api.js) | `MetAgent.getFilteredAndSortedPools` | L290–L348 |
| **Meteora Data Enrichment & Two-Phase SWR Pipeline** | [background.js](background.js) | `resolveAndFetchPools`, `enrichMeteoraPools`, `getPoolsCached`, `swrPoolCache`, `pushEnrichedToTab` | L268–L890 |
| **URL Token Mint Extraction & Kind Detection** | [src/api.js](src/api.js) | `MetAgent.extractAddressesFromURL`, `MetAgent.detectAddressKindFromURL`, `MetAgent.normalizePoolsPayload` | L24–L130, L338–L382 |
| **Pool Pair Metric Normalization** | [src/api.js](src/api.js) | `MetAgent.normalizePair` | L183–L275 |
| **Pool Cards Rendering (4x2 Bento Grid)** | [src/cards.js](src/cards.js) | `MetAgent.renderPoolsView` | L80–L200 |
| **Price Divergence Warnings (Gap Check)** | [src/config.js](src/config.js)<br>[src/api.js](src/api.js)<br>[src/cards.js](src/cards.js) | `PRICE_GAP_WARN_PCT` (10), `PRICE_GAP_CRITICAL_PCT` (20), `priceGapLevel`<br>`priceWarning`, `metagent-warning-banner` | `config.js`: L54–L66 |
| **Widget Frame & Lifecycle (Scan, SPA)** | [content.js](content.js) | `MetAgent.createWidget`, `MetAgent.scan` | L21–L200 |
| **Number & Price Formatters** | [src/formatters.js](src/formatters.js) | `formatUSD`, `formatFeeRate`, `formatPctChange`, `truncateAddr` | L19–L70 |
| **HTML Escaping (XSS guard)** | [src/formatters.js](src/formatters.js) | `MetAgent.escapeHtml` | L8–L18 |
| **Unit Tests** | [tests/](tests/) | `load.js` sandbox loader, `*.test.js` (`npm test`) | — |
| **Filter Modal Stylesheet** | [styles/modal.css](styles/modal.css) | `.metagent-modal-card`, `.metagent-fee-grid` | L38–L940 |
| **Settings / Hotkeys Stylesheet** | [styles/settings.css](styles/settings.css) | `.metagent-settings-card`, `.metagent-hotkey-row` | L8–L130 |
| **Notifications Modal Stylesheet** | [styles/notifications.css](styles/notifications.css) | `.metagent-notifications-card` | L7–L840 |
| **Card & Metric Grid Stylesheet** | [styles/cards.css](styles/cards.css) | `.metagent-pool-card`, `.metagent-bento-grid` | L50–L550 |
| **Widget Sidebar Stylesheet** | [styles/widget.css](styles/widget.css) | `#metagent-widget`, `.metagent-header` | L10–L350 |
| **Extension Permissions & Script Lists** | [manifest.json](manifest.json) | `content_scripts`, `host_permissions` | L12–L95 |

---

## 🏛️ Architecture & Data Flow

```mermaid
graph TD
    PageURL["Active Tab URL (DexScreener, GMGN, Birdeye, etc.)"] -->|extractAddressesFromURL| API_URL["src/api.js"]
    API_URL -->|METAGENT_FETCH_POOLS message| BG["background.js (Service Worker)"]
    
    subgraph Background Service Worker
        BG -->|Fetch pairs| DEX["DexScreener API"]
        BG -->|Enrich 24h fees & bin step| MET_DLMM["dlmm.datapi.meteora.ag"]
        BG -->|Enrich DAMM v2 fees| MET_DAMM["damm-v2.datapi.meteora.ag"]
    end
    
    BG -->|Enriched pool payload| API_NORM["src/api.js: normalizePair()"]
    API_NORM -->|Cache pools & benchmark price| STATE["src/state.js: MetAgent.state"]
    
    STATE -->|Read active filter state| FILTER_ENG["src/api.js: getFilteredAndSortedPools()"]
    FILTER_ENG -->|Render pool cards & token header| CARDS["src/cards.js: renderPoolsView()"]
    
    CARDS -->|DOM Mount| WIDGET_DOM["#metagent-widget DOM (content.js)"]
    
    subgraph Filter Subsystem
        BTN_FILTER["Header Filter Button"] -->|Open modal| MODAL_OPEN["src/modal.js: openFilterModal()"]
        MODAL_OPEN -->|Clone to draftFilterState| MODAL_UI["src/modal.js: updateFilterModalUI()"]
        MODAL_UI -->|Render dynamic tiers & slider| MODAL_DOM["#metagent-modal-overlay DOM"]
        MODAL_DOM -->|Click Apply| MODAL_APPLY["Save draft to filterState & re-render cards"]
    end
```

---

## 📁 File-by-File Breakdown

### 1. `manifest.json` (Manifest V3 Configuration)
- **Role**: Declares MV3 background service worker, permissions, matching URL patterns, content scripts, and stylesheets in dependency order.
- **Key Sections**:
  - `host_permissions`: DexScreener, the two Meteora Data API hosts, the Solana RPCs, and Telegram (bypasses page CSP).
  - `background.scripts` (Firefox): `src/shared/pools.js` ➔ `background.js`. Chrome's service worker loads the shared file with `importScripts`.
  - `content_scripts[0].js`: Order: `src/shared/pools.js` ➔ `src/shared/rugcheck.js` ➔ `src/config.js` ➔ `src/state.js` ➔ `src/formatters.js` ➔ `src/api.js` ➔ `src/modal.js` ➔ `src/settings.js` ➔ `src/notifications/storage.js` ➔ `src/notifications/watchlist.js` ➔ `src/notifications/modal.js` ➔ `src/widget/draggable.js` ➔ `src/widget/hotkeys.js` ➔ `src/cards.js` ➔ `content.js`.
  - `content_scripts[0].css`: `styles/widget.css`, `styles/cards.css`, `styles/modal.css`, `styles/settings.css`, `styles/notifications.css`.

### 2. `background.js` (Background Service Worker)
- **Role**: Proxies all cross-origin HTTP requests to bypass strict page Content Security Policy (e.g. pump.fun CSP). Also handles manual icon-click injection, periodic notification checks, and test notification dispatchers.
- **Functions**:
  - `fetchWithTimeout(url, ms, meta)`: Fetch with abort timer. On HTTP 429 the host is paused (`Retry-After` or 30s); `meta.failed` marks timeouts/429/5xx.
  - `meteoraDataFromDatapi(info, type)`: Converts a datapi pool object to `_meteoraData`.
  - `enrichMeteoraPools(pairs)`: Per-pool datapi requests (up to 15) only for pairs the `pools?query=` search did not already cover.
  - `resolveAndFetchPools(addr)`: Token mint or DexScreener pair URL → all pairs + direct Meteora search. Returns `partial: true` when a request that can drop pools failed.
  - Early Phase 1 (`emitEarly`): as soon as DexScreener `/tokens` answers (~100ms) with a labeled DLMM/DAMM v2 pool, Phase 1 is sent without waiting for the Meteora search and RPC (~300-650ms). It carries `rugPending: true` and no `rugTelemetry`; the content side shows a "Checking…" pill (`state.cachedRugPending`) until the full result arrives. Fees are volume estimates, bin step is unknown.
  - `mintAddrs` / `pairToMint` (address → mint resolution) are mirrored to `storage.session` (`metagent_addr_cache`, max 500 each) so a service-worker restart doesn't cost a resolution round trip. Content scripts ping the background (`METAGENT_PING`, max every 20s on pointer/key/scroll activity) to keep it awake.
  - `getPoolsCached(addr)`: 4s cache + in-flight dedupe shared by all tabs and the notification check.
  - `sendTelegram(token, chat, text)`: Legacy-Markdown message, link preview disabled, 10s timeout. `broadcastToTabs(msg)`: message every tab.
  - `checkNotifications()`: Single-flight. Checks watchlist tokens with `MetAgent.findAlertPool` and sends a 3-line Telegram alert.
  - `alertFromLiveData(data)`: Hooked into `getPoolsCached`; alerts a watched token from fresh Phase 2 pool data (≈1.5s latency while it is open in a tab).
  - `alertWatchlistEntry(notif, foundPool, tg, getRugInput)`: Shared alert path. Per-mint in-flight lock, re-reads the watchlist (entry still there, target still matches), sends Telegram, and removes the entry only after delivery. Failed sends are kept and retried after `ALERT_RETRY_MS` (`alertRetryAt`).
  - `api.action.onClicked`: Injects scripts and CSS when user clicks the extension badge on an unsupported page (file list read from the manifest via `runtime.getManifest()`).

### 3. `src/config.js` (Brand Tokens & Regex Constants)
- **Role**: Global namespace setup (`window.MetAgent`), brand SVG icons, and regex patterns.
- **Exports**:
  - `MetAgent.METAGENT_LOGO_BASE64`: High-res robot mascot brand mark (base64 PNG).
  - `MetAgent.SOL_ADDR_RE`: Base58 Solana public key pattern (`[1-9A-HJ-NP-Za-km-z]{32,44}`).
  - `MetAgent.IGNORE_ADDRESSES`: Set of common quote/system tokens (SOL, USDC, USDT, WSOL, Raydium program).
  - `MetAgent.extApi`: Cross-browser namespace adapter (`browser || chrome`).
  - `MetAgent.PRICE_GAP_WARN_PCT` / `PRICE_GAP_CRITICAL_PCT` + `MetAgent.priceGapLevel(gapPct)`: single source for the price-gap levels.

### 3b. `src/shared/pools.js` (Shared Pool Helpers)
- **Role**: Loaded by content scripts (`window`) and background (`self`). Pure functions, covered by `tests/alerts.test.js` and `tests/api.test.js`.
- **Exports**: `TRUSTED_QUOTE_MINTS`, `TRUSTED_QUOTE_MINTS_LOWER`, `SOL_MINTS_LOWER`, `isBase58Address`, `isMeteoraDex`, `isDammV1`, `isSupportedMeteoraPair(pair)` (Solana Meteora pair, not DAMM v1), `poolDisplayName(pair)` ("X / Y" in Meteora's on-chain token order from `_meteoraData.tokenXSymbol/tokenYSymbol`; base/quote stay watched-token-first for the price math), `classifyPoolType(pair)`, `isTrustedQuotePool(pair, tokenMint)`, `meteoraPoolUrl(type, addr)`, `meteoraCreatePoolUrl(type)` (standard, non-launch create page; used by the no-pools card), `normalizeAlertTarget`, `getMissingPoolTypes(pools)`, `findAlertPool(notif, dlmmList, dammList, dexPairs)`.

### 3c. `src/shared/rugcheck.js` (Stage 1 Anti-Rug Engine)
- **Role**: Pure shared safety evaluator ported from `Meteora DLMM AI`, loaded in both `background.js` (Telegram watchlist risk lines) and content scripts (`src/api.js` + `src/cards.js`). Covered by `tests/rugcheck.test.js`.
- **Exports**:
  - `parseMintAccountRpc(rpcValue)`: Extracts `freezeAuthority`, `mintAuthority`, and Token-2022 `transferFeeConfig` (`transferFeeBasisPoints`) from Solana JSON-RPC `getAccountInfo` (`jsonParsed`).
  - `evaluateTokenRugRisk(input)`: Classifies tokens as `"safe"`, `"caution"`, or `"danger"` (`hardFlags`: non-whitelisted freeze authority, Token-2022 tax `> 7.5%`, Meteora blacklist, untrusted quote; `cautionFlags`: holders `< 100`, FDV `< $8K`, pool age `< 1.0h` or `< 0.4h` accelerated tier; `mintAuthority` logged as informational only).
- **Option B Protective Gate**: When `status === "danger"`, `MetAgent.isRugGateBlocking()` (`src/state.js`) hides pool cards behind `.metagent-rug-gate` (`Show Pools Anyway` button) and blocks `Alt+1/2/3/C` shortcuts until explicitly dismissed for that token.

### 4. `src/state.js` (Centralized Reactive State)
- **Role**: Single source of truth for widget visibility, active filters, and modal draft state.
- **Key Structures**:
  - `defaultFilterState` (L9–L20): Default filter configuration.
  - `defaultHotkeys` (L23–L33): Default hotkey mapping.
  - `MetAgent.state`: Contains `currentMint`, `currentTokenMint`, `currentTokenSymbol`, `currentTokenName`, `cachedAllPools`, `cachedBenchmarkPrice`, `filterState`, `draftFilterState`, `hotkeys`, etc.
  - `MetAgent.isFilterActive()`: Returns `true` if any setting differs from defaults (activates header dot).
  - `MetAgent.resetFilterState()`: Restores `filterState` and `draftFilterState` to default parameters.

### 5. `src/formatters.js` (Display Formatters)
- **Role**: Numeric and currency display functions.
- **Functions**:
  - `MetAgent.formatUSD(val)`: Formats with `$`, commas, `K`, `M`, or `<$0.01`.
  - `MetAgent.formatFeeRate(fee)`: Formats fee tier (e.g. `0.25%`).
  - `MetAgent.formatPctChange(pct)`: Color-coded percent changes with `+` or `-`.
  - `MetAgent.truncateAddr(addr)`: Abbreviates Solana addresses to `7xKX…3b4R`.
  - `MetAgent.escapeHtml(val)`: Escapes `& < > " '`. Required for any API-sourced or stored value inserted via `innerHTML`.

### 6. `src/api.js` (Address Extraction & Filtering Logic)
- **Role**: Parses page URLs to detect tokens, normalizes raw DEX data, and executes filtering and sorting.
- **Functions**:
  - `MetAgent.extractAddressesFromURL()`: Extracts token mints across DexScreener, Birdeye, GMGN, Axiom, Photon, Solscan, Pump.fun, Raydium, and Jupiter.
  - `MetAgent.isDammV1(pair)`: Identifies legacy DAMM v1 pools (`DYN`, `DAMM`, `Dynamic AMM`) to strictly exclude them.
  - `MetAgent.classifyPoolType(pair)`: Classifies pairs strictly as `"DLMM"` or `"DAMM v2"` (returns `null` for DAMM v1).
  - `MetAgent.buildMeteoraUrl(pair)`: Generates `https://app.meteora.ag/dlmm/${poolAddr}` for DLMM and `https://app.meteora.ag/dammv2/${poolAddr}` for DAMM v2.
  - `MetAgent.isTrustedQuotePool(pair, tokenMint)`: Validates quote asset against `TRUSTED_QUOTE_MINTS` by contract address to prevent fake spoofed quote tokens.
  - `MetAgent.normalizePair(p, tokenMint, benchmarkPrice)`: Computes exact 24h fee/TVL ratios, annual APRs, price gap percentages vs benchmark, `isTrustedQuote` flag, and warnings (`mild` vs `severe`).
  - `MetAgent.fetchAllMeteoraPools(addr)`: Calls background service worker and returns normalized DLMM and DAMM v2 pools, completely excluding DAMM v1.
  - `MetAgent.getFilteredAndSortedPools()`: Filters by Architecture, Bin Steps, Base Fees, Volume, Yield %, TVL, Price Gap, and Quote Assets; sorts by selected metric.

### 7. `src/modal.js` (Centered Filter Modal Component)
- **Role**: Renders and synchronizes the popup filter dialog (`#metagent-modal-overlay`).
- **Functions**:
  - `MetAgent.createFilterModal()`: Builds DOM for header, segmented controls, 5-col bin step grid, 6-col base fee grid, range slider, volume presets, and footer actions.
  - `MetAgent.openFilterModal()` / `closeFilterModal()` / `toggleFilterModal()`: Visibility control.
  - `MetAgent.updateFilterModalUI()`: Populates bin step tiles, base fee tiles, range slider fill, and real-time pool match badge.

### 7b. `src/notifications/` (Telegram Alerts & Watchlist Subsystem)
- **Role**: Modularized notification system, opened via header bell (`#metagent-btn-notifications`) or hotkey `Alt+P`. Manages direct-to-phone Telegram Bot alerts, token credentials, and active/pending token watchlist.
- **Files**:
  - Watchlist UI refresh: every watchlist write (this tab, other tabs, background) reaches `storage.onChanged` in `content.js`, which syncs the notify button and re-renders only the watchlist list (never the Telegram inputs, so typing isn't overwritten).
  - `src/notifications/storage.js`: Dual-target persistence to `chrome.storage.sync` (cross-device profile sync) and `chrome.storage.local`. Manages Telegram bot token, chat ID, enable toggle, and pending pool notifications watchlist. `MetAgent.updateWatchlist(mutate, callback)` is the only way content scripts should write `metagent_pending_notifs` (queued read-modify-write).
  - `src/notifications/watchlist.js`: Watchlist DOM rendering (`renderWatchlist`, `removeWatchlistItem`, `clearAllWatchlist`). Enriches pending tokens with live tickers, names, and pairs, provides interactive pool-type chips (`Both`, `DLMM`, `DAMM v2`) for cycling alert targets on the fly, quick copy-address chips, and dispatches background pool checks.
  - `src/notifications/modal.js`: Redesigned modal shell (`createNotificationsModal`, `loadNotificationsData`, `switchNotifTab`). Houses segmented pill tabs (`Telegram Setup`, `Watchlist`, `How to setup`), dedicated Telegram Bot configuration card with connection badge, show/hide token toggle, chat ID input, instant test alert trigger, step-by-step setup guide, and open/close lifecycles.

### 8. `src/cards.js` (Pool Card List View)
- **Role**: Renders the floating widget's inner content and manages notify button states with pool type selection.
- **Functions**:
  - `MetAgent.syncNotifyButtonState(pendingList)`: Synchronizes the "Notify me" button text, disabled state, and segmented type pills (`Both`, `DLMM`, `DAMM v2`) against the active storage watchlist.
  - `MetAgent.notifyTargetsFor(pools)`: Alert targets to offer: `all`/`dlmm`/`damm` when there are no pools, otherwise only the missing type.
  - `MetAgent.notifyCardHtml(...)` / `MetAgent.bindNotifyCard(...)`: "Notify me" block (type buttons joined on top of the Notify button) and its listeners. Unsaved type choice lives in `state.notifyDraft`.
  - `MetAgent.missingPoolCardHtml(...)`: no-pools card (title, Notify block, Create DLMM / DAMM v2 links to Meteora's standard create pages). `MetAgent.missingPoolBarHtml(...)`: pool view with one type missing, a `[Notify me] [Create]` bar pinned (`position: sticky`) to the bottom of the scroll area.
  - `MetAgent.renderPoolsView()`: Renders token summary bar, active filter strip notification, pool card stack with 4x2 bento metric tiles, or empty state, plus a compact notify strip when a pool type is missing. Skips the DOM swap when the markup is unchanged and keeps the scroll position.
  - `MetAgent.renderNoPools(tokenMint, symbol, name)`: Empty state when no pools exist, with the full notify card. Like `renderPoolsView`, it skips the DOM write when the HTML is unchanged.

### 9. `content.js` (Widget Frame & Lifecycle Controller)
- **Role**: Injects host container `#metagent-widget`, manages header controls, monitors URL transitions, scopes filters strictly per-token, and runs single-flight scans.
- **Functions**:
  - `MetAgent.createWidget()`: Inserts floating widget HTML into page `<body>`.
  - `MetAgent.setCollapsed(collapsed, { persist })` / `MetAgent.toggleCollapse()`: Expands or minimizes the widget and writes `metagent_widget_collapsed` to `storage.local`; other tabs apply it live via `storage.onChanged`.
  - `MetAgent.applyPoolsResult(result, mint)`: Shared state update + render for scan and refresh.
  - `MetAgent.refreshLive()` (silent; there is no manual refresh) / `MetAgent.startAutoPoll(delay)`: Self-scheduling 1.5s poll (3s without pools, no overlap), doubling backoff up to 24s / 48s on failure, paused while collapsed or the tab is hidden, skipped while the filter modal is open. A `partial` result with fewer pools keeps the last good data.
  - `MetAgent.scan({ closeAllModals })`: Checks URL, detects token transitions (`mint !== s.currentMint`) and resets the token session (filters, cached data; `closeAllModals` also closes settings/notifications on URL navigation), triggers fetch, prevents duplicate concurrent requests, and updates status pill.
  - `init(startCollapsed)`: Runs after reading the shared collapsed state. Calls `scan({ closeAllModals: true })` on URL changes, hooks `window.navigation`, `popstate`, `history.pushState` and `history.replaceState`, runs a 400ms URL change fallback timer, and pauses polling on `visibilitychange`. Timers stop when the extension context is gone (`MetAgent.isContextAlive`).

### 9b. `src/widget/` (Floating Widget Subsystem)
- **Role**: Modular UI utilities decoupled from `content.js` to handle window geometry and shortcut listening.
- **Files**:
  - `src/widget/draggable.js`: Implements smooth pointer dragging (`setupDraggable`), viewport clamping, bottom-offset anchoring (preventing downward offscreen expansion), and coordinate restoration from `storage.local` key `metagent_widget_pos` (`restoreWidgetPosition`).
  - `src/widget/hotkeys.js`: Dispatches global keyboard shortcuts (`setupGlobalHotkeys`, `eventMatchesHotkey`) and dynamically populates header button tooltips (`updateHeaderTooltips`) with active bindings.

---

## 🎨 Stylesheets Map (`styles/`)

### 1. `styles/widget.css` (Main Widget Container)
- `#metagent-widget`: Fixed position flex column (`bottom: 14px; right: 14px; width: 290px; max-height: min(340px, 100vh - 30px)`; fixed `height: min(246px, 100vh - 30px)`; `z-index: 2147483647`).
- `.metagent-header`: Header strip with Meteora logo, title, and action icons.
- `.metagent-status`: Status indicator pill (`idle`, `active`, `success`, `error`).
- `.metagent-filter-dot`: Coral indicator dot shown when filters deviate from default.
- `.metagent-body`: Scrollable container for pool cards.

### 2. `styles/cards.css` (Card List & Metrics Grid)
- `.metagent-token-bar`: Top banner displaying current token mint and pair count.
- `.metagent-pool-card`: Dark violet card container with hover glow and border accents.
- `.metagent-metrics-row`: 4-column primary metric grid (`grid-template-columns: 1.15fr 1fr 1fr 1.15fr`).
- `.metagent-secondary-strip`: 3-column lower bar for Base Fee, Bin Step, and APR.
- `.metagent-warning-banner`: Level 1 `metagent-warning-mild` (amber, "Warning", > 10%) and level 2 `metagent-warning-severe` (red with accent bar, "Critical", > 20%).
- `.metagent-quick-trade`: Trade button (gradient rounded rect, arrow chip, hover/pressed/`:focus-visible` states).
- `.metagent-notify-card-compact`: One-row notify strip below pool cards.

### 3. `styles/modal.css` (Filter Modal Dialog)
- `.metagent-modal-overlay`: Fullscreen dark backdrop (`rgba(0,0,0,0.52)`).
- `.metagent-modal-card`: Centered glassmorphic card (`width: 340px; max-width: 100vw - 24px; max-height: 66vh`).
- `.metagent-filter-card`: Section group panels for filter categories.
- `.metagent-binstep-grid`: 5-column checkbox grid for DLMM bin steps.
- `.metagent-fee-grid`: 6-column checkbox grid for Meteora DLMM base fee tiers.
- `.metagent-range-slider`: Custom styled range slider with coral/violet progress fill.
- `.metagent-ratio-match-badge`: Live counter pill (`X of Y qualify` / `0 qualify`).
- `.metagent-ratio-dist-hint`: Subtle token pool yield range and median readout.
- `.metagent-btn-fapply`: Coral-to-magenta gradient action button.

### 4. `styles/settings.css` (Hotkeys & Shortcut Settings Modal)
- `.metagent-settings-card`: Modal card container for hotkey configuration dialog (`width: 340px`).
- `.metagent-hotkeys-list`: Scrollable container of configurable shortcut actions.
- `.metagent-hotkey-row`: Individual hotkey row with hover highlight and conflict styling (`.has-conflict`).
- `.metagent-hotkey-btn`: Interactive key recorder button with pulsing state (`.is-recording`).
- `.metagent-kbd`: Monospace keyboard badge styling (`SF Mono`, `Fira Code`).

### 5. `styles/notifications.css` (Telegram Notifications & Watchlist Modal)
- `.metagent-notifications-card`: Glassmorphic modal card with animated border gradient (`width: 408px; height: min(388px, 100vh - 32px)`; panes scroll below 440px).
- `.metagent-notif-tabs`: Segmented pill navigation (`channels`, `watchlist`, `guide`).
- `.metagent-channel-card`: Bento card for Telegram alert channel with connection status chip.
- `.metagent-notif-switch`: Custom animated iOS-style toggle switches (`checked` state with smooth slide).
- `.metagent-input-eye-btn`: Show/hide toggle button for Telegram Bot Token.
- `.metagent-watchlist-item`: Token row with ticker, icon, copy chip, and removal button.

---

## 🔑 State & Data Contract Cheatsheet

### Normalized Pool Object (`pool` in `src/api.js` & `src/cards.js`)
```typescript
{
  address: string,          // Solana pair address
  name: string,             // e.g. "POPCAT / SOL"
  type: "DLMM" | "DAMM v2", // Pool classification
  price: number | null,     // Price in USD
  priceGapPct: number | null,// Deviation % vs benchmark
  priceWarning: "none" | "mild" | "severe", // mild = warning (> 10%), severe = critical (> 20%)
  binStep: number | null,   // e.g. 25, 80, 100 (DLMM only)
  volume24h: number,        // 24h USD volume
  tvl: number,              // Total Value Locked in USD
  fee24h: number,           // 24h USD fee revenue
  fee24hPct: number | null, // 24h Fees / TVL ratio percentage (e.g. 0.45%)
  feeTierPct: number | null,// Base fee percentage (e.g. 0.25%)
  apr: number | null,       // Annualized APR (fee24hPct * 365)
  meteoraUrl: string,       // Direct Meteora dApp URL (/dlmm/... or /dammv2/...)
  url: string               // DexScreener URL
}
```

---

*Keep this code map updated whenever new files, filters, or architectural layers are added.*
