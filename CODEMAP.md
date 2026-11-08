# MetAgent — Code Map & Fast Reference Index

> **Purpose**: Instant navigational index for developers and AI assistants to locate, inspect, and modify any feature, style, or algorithm in the MetAgent codebase without searching through multiple files.

---

## ⚡ Quick-Find Lookup Table

| If You Want To Edit / Fix... | Primary File | Key Functions / Selectors | Lines (Approx.) |
| :--- | :--- | :--- | :--- |
| **Window Position & Boundary Clamping** (dragging removed) | [src/widget/position.js](src/widget/position.js) | `MetAgent.restoreWidgetPosition`, `keepWidgetInView`, `pinWidgetBottom`, `clampWidgetBottom` (one `clampToViewport`) | — |
| **Live Refresh & 1.5s Auto-Polling (backoff, pause when hidden)** | [src/scan/controller.js](src/scan/controller.js) | `MetAgent.refreshLive`<br>`MetAgent.startAutoPoll`, `MetAgent.applyPoolsResult`, `MetAgent.receivePoolsPush` | — |
| **Collapsed State (synced across tabs, hotkey only)** | [src/scan/controller.js](src/scan/controller.js)<br>[src/widget/shell.js](src/widget/shell.js)<br>[src/runtime/listeners.js](src/runtime/listeners.js) | `MetAgent.setCollapsed` (behaviour), `MetAgent.paintCollapsed` (look), `storage.onChanged` (`metagent_widget_collapsed`) | — |
| **Protocol: message names, storage keys, payload shape** | [src/shared/protocol.js](src/shared/protocol.js) | `MetAgent.MSG`, `MetAgent.KEYS`, `TELEGRAM_KEYS`, `mergeTelegramSettings`, `PoolsPayload` typedef | Loaded first everywhere |
| **Structure checks (load order, script lists, namespace refs)** | [tests/structure.test.js](tests/structure.test.js) | fake browser sandbox, static `MetAgent.x` / `qf.x` / `bg.x` scan, background layering (no calls backwards) | — |
| **Shared Pool Helpers (content + background)** | [src/shared/pools.js](src/shared/pools.js) | `TRUSTED_QUOTE_MINTS`, `classifyPoolType`, `isShownPool`, `isTrustedQuotePool`, `isDammV1`, `isMeteoraDex`, `meteoraPoolUrl`, `meteoraCreatePoolUrl`, `getMissingPoolTypes`, `tokenUsdPrice` | — |
| **Anti-Rug Engine (Stage 1)** | [src/shared/rugcheck.js](src/shared/rugcheck.js)<br>[src/bg/pools.js](src/bg/pools.js), [src/bg/parse.js](src/bg/parse.js)<br>[src/cards.js](src/cards.js) | `evaluateTokenRugRisk`, `parseMintAccountRpc`<br>`fetchMintSecurity`, `bg.rugSignals`<br>`isRugGateBlocking`, `.metagent-rug-gate`, `.metagent-rug-drawer` | — |
| **Notify Card (missing pool types)** | [src/cards.js](src/cards.js) | `MetAgent.notifyTargetsFor`, `notifyCardHtml`, `missingPoolCardHtml`, `missingPoolBarHtml`, `bindNotifyCard` | L85–L220 |
| **Settings Window (strategies, wallet, backup, hotkeys)** | [src/settings/](src/settings/)<br>[styles/settings.css](styles/settings.css) | `MetAgent.openSettingsModal(tab)`, `MetAgent.settingsUi` (`panes`, `render`, `saveQf`) | `window.js` shell (on `MetAgent.overlayWindow`), `backup.js` (backup file: `MetAgent.backup.build` / `parse`, Quick Fill + main window hotkeys + Telegram + colour preset; not filters or watchlist), `general.js`, `strategies.js`, `hotkeys.js` |
| **Colour Presets (7 fixed themes, all windows)** | [src/theme.js](src/theme.js)<br>[src/settings/general.js](src/settings/general.js) | `MetAgent.themePresets`, `themeVars(id)`, `paintTheme(rootEl)`, `applyTheme(id)`, `saveTheme(id)`, `getThemeId()`, `themeLogo(id)`, `themeLogoGlow(id)`; storage key `metagent_theme` (`storage.local`) | See "Colour presets" under Stylesheets Map |
| **Telegram Alerts & Watchlist Modal** | [src/notifications/modal.js](src/notifications/modal.js)<br>[styles/notifications.css](styles/notifications.css) | `MetAgent.createNotificationsModal`<br>`MetAgent.loadNotificationsData` | `modal.js`: L9–L330<br>`notifications.css`: L7–L650 |
| **Telegram Settings & Persistence** | [src/notifications/storage.js](src/notifications/storage.js) | `saveNotificationSettings`<br>`getNotificationSettings` | `storage.js`: L9–L95 |
| **Stored values (one pattern)** | [src/shared/store.js](src/shared/store.js) | `MetAgent.createStore(key, { sanitize })`: `load`, `update` (queued), `set`, `watch` | Both content entries |
| **Watchlist Storage (queued writes)** | [src/notifications/storage.js](src/notifications/storage.js) | `MetAgent.watchlist` (`load`, `watch`, `toggle`, `setTarget`, `fillMeta`, `remove`, `clear`)<br>`findWatchlistItem`, `isSameMint` | — |
| **Watchlist State & DOM Renderer** | [src/notifications/watchlist.js](src/notifications/watchlist.js) | `renderWatchlist` (rows built with `MetAgent.h`); changes go through `MetAgent.watchlist.*` | `watchlist.js`: L9–L190 |
| **Configurable Terminal Hotkeys Dispatcher** | [src/widget/hotkeys.js](src/widget/hotkeys.js)<br>[src/widget/hotkey-store.js](src/widget/hotkey-store.js)<br>[src/state.js](src/state.js) | `MetAgent.handleHotkey`, `MetAgent.hotkeyStore`, `sanitizeHotkeys`, `loadSavedHotkeys`, `saveHotkeys`<br>matching: `MetAgent.hotkey.matches` (`src/shared/hotkey.js`) | `state.js`: `defaultHotkeys` |
| **Quick Fill: rules, validation, settings, backup** | [src/quickfill/validate.js](src/quickfill/validate.js) | `qf.validateStrategy`, `qf.strategyFields`, `qf.DLMM_FEE_BIN_STEPS`, `qf.dammInitialFees`, `qf.parseImport`, `qf.isForbiddenControl` | Pure logic |
| **Quick Fill: settings storage** | [src/quickfill/store.js](src/quickfill/store.js) | `qf.store` (a `MetAgent.createStore`): `load`, `update` (queued), `watch` | Shared by Settings + strategy window |
| **Quick Fill: Meteora DOM lookups** | [src/quickfill/selectors.js](src/quickfill/selectors.js) | `qf.dom.safeClick`, `fieldButton`, `tokenField`, `dropdownOptions`, `qf.isOwnUi` | Fix here when Meteora's page changes |
| **Quick Fill: form fill runner** | [src/quickfill/fill.js](src/quickfill/fill.js) | `qf.fillStrategy`, `qf.fillDamm`, `setRange`, `selectBaseToken` | One runner per page type |
| **Quick Fill: strategy window (receiver) & hotkeys** | [src/quickfill/widget.js](src/quickfill/widget.js)<br>[src/quickfill/hotkeys.js](src/quickfill/hotkeys.js) | `qf.widget.triggerSlot`, `qf.setupHotkeys` | Built with `MetAgent.h` only, no settings |
| **Wallet balance & token account math** | [src/shared/solana.js](src/shared/solana.js)<br>[src/bg/quickfill.js](src/bg/quickfill.js) | `solana.isPublicKey`, `solana.deriveTokenAccounts`, `solana.percentOfRaw`, `bg.walletBalance` | Shared (content + background) |
| **Filter Modal Popup (Markup & Controls)** | [src/modal.js](src/modal.js) | `MetAgent.createFilterModal` | L10–L180 |
| **Base Fee Tiers (Grid & Meteora Presets)** | [src/modal.js](src/modal.js) | `standardBaseFees`, `#metagent-chips-basefee` | L480–L540 |
| **Min 24h Fees/TVL Slider & Match Badge** | [src/modal.js](src/modal.js) | `#metagent-slider-ratio`, `ratioMatchBadge` | L545–L615 |
| **Filter Modal Sync & Live Indicators** | [src/modal.js](src/modal.js) | `MetAgent.updateFilterModalUI` | L410–L660 |
| **Filter State Defaults & Reset Logic** | [src/state.js](src/state.js) | `defaultFilterState`, `isFilterActive` | L9–L62 |
| **Pool Filtering & Sorting Algorithm** | [src/api.js](src/api.js) | `MetAgent.getFilteredAndSortedPools` | L290–L348 |
| **Token scan: Round 1, Phase 2 details, progress, caches** | [src/bg/pools.js](src/bg/pools.js) | `resolveAndFetchPools`, `enrichMeteoraPools`, `bg.getPools`, `bg.servePools`, `bg.datapiPool` | see §2 |
| **Reading API answers (Data API parser, benchmark)** | [src/bg/parse.js](src/bg/parse.js) | `bg.meteoraData`, `bg.searchPairs`, `bg.estimateMeteoraData`, `bg.benchmark`, `bg.rugSignals` | Pure, tested |
| **Requests, timeouts, 429 pause, Solana RPC** | [src/bg/http.js](src/bg/http.js) | `bg.fetchJson`, `bg.postJson`, `bg.rpc`, `bg.TIMEOUTS`, `bg.hedgedFirst` | — |
| **Caches (expiry, size cap, shared loads, session mirror)** | [src/bg/cache.js](src/bg/cache.js) | `bg.createCache`, `bg.sessionMirror` | — |
| **Watchlist alerts & Telegram** | [src/bg/alerts.js](src/bg/alerts.js) | `bg.alertFromPools`, `bg.checkWatchlist`, `bg.findAlertPool`, `bg.buildPoolAlertMessage`, `bg.sendTelegram` | — |
| **URL Token Mint Extraction & Kind Detection** | [src/api.js](src/api.js) | `MetAgent.extractAddressesFromURL`, `MetAgent.detectAddressKindFromURL`, `MetAgent.normalizePoolsPayload` | L24–L130, L338–L382 |
| **Pool Pair Metric Normalization** | [src/api.js](src/api.js) | `MetAgent.normalizePair` | L183–L275 |
| **Pool Cards Rendering (4x2 Bento Grid)** | [src/cards.js](src/cards.js) | `MetAgent.renderPoolsView` | L80–L200 |
| **Price Divergence Warnings (Gap Check)** | [src/config.js](src/config.js)<br>[src/api.js](src/api.js)<br>[src/cards.js](src/cards.js) | `PRICE_GAP_WARN_PCT` (10), `PRICE_GAP_CRITICAL_PCT` (20), `priceGapLevel`<br>`priceWarning`, `metagent-warning-banner` | `config.js`: L54–L66 |
| **Widget Frame & Lifecycle (Scan, SPA)** | [src/widget/shell.js](src/widget/shell.js)<br>[src/scan/controller.js](src/scan/controller.js)<br>[content.js](content.js) | `MetAgent.createWidget`, `MetAgent.scan`, URL watching in `content.js` | — |
| **Status pill, loading skeleton, filter dot, title blink** | [src/widget/status.js](src/widget/status.js) | `MetAgent.setStatus`, `flashStatusError`, `showLoading`, `syncFilterDot`, `startTitleBlink` | Loaded early |
| **Background messages & storage changes (content side)** | [src/runtime/listeners.js](src/runtime/listeners.js) | `MetAgent.listenToExtension` | — |
| **Number & Price Formatters** | [src/formatters.js](src/formatters.js) | `formatUSD`, `formatFeeRate`, `formatPctChange`, `truncateAddr` | L19–L70 |
| **Safe markup (XSS guard)** | [src/config.js](src/config.js) | ``MetAgent.html`…` `` (escapes every value), `MetAgent.rawHtml`, `MetAgent.escapeHtml`, `MetAgent.h` | — |
| **Shared UI helpers (feedback labels, clipboard)** | [src/ui/helpers.js](src/ui/helpers.js) | `MetAgent.flashLabel` ("Copied!" / "Delivered ✓", restores the original once), `MetAgent.copyText` | — |
| **Overlay windows (filter, alerts, Settings)** | [src/ui/window.js](src/ui/window.js) | `MetAgent.overlayWindow({ id, flag, build, onOpen, onClose, onEscape, initialFocus })`: one open at a time, dialog + focus trap/restore, keys kept from the page | — |
| **Icons** | [src/ui/icons.js](src/ui/icons.js) | `MetAgent.iconHtml(name, opts)` / `MetAgent.icon(name, opts)`: close, gear, bell, check, copy, tick | Both entries |
| **Logos (base64)** | [src/logos.js](src/logos.js) | `METAGENT_LOGO_BASE64`, `PRESET_LOGOS` (data only) | Both entries |
| **Hotkey helpers** | [src/shared/hotkey.js](src/shared/hotkey.js) | `MetAgent.hotkey.keyChar/label/fromEvent/same/matches/findConflicts` | Both entries |
| **Unit Tests** | [tests/](tests/) | `load.js` sandbox loader, `*.test.js` (`npm test`) | — |
| **Base stylesheet (tokens, reset, shared window parts)** | [styles/base.css](styles/base.css) | `--metagent-ui-*` on `.metagent-root`, `.metagent-modal-*`, `.metagent-btn-fapply` / `-freset`, `.metagent-switch*`, `.metagent-logo` | First in both entries |
| **Filter Window Stylesheet** | [styles/modal.css](styles/modal.css) | `.metagent-modal-body`, `.metagent-binstep-grid`, `.metagent-fee-grid` | — |
| **Settings Window Stylesheet** | [styles/settings.css](styles/settings.css) | `.metagent-settings-card`, `.metagent-sw-*`, `.metagent-hotkey-row`, `.metagent-kbd` | Layout + hotkey rows |
| **Notifications Modal Stylesheet** | [styles/notifications.css](styles/notifications.css) | `.metagent-notifications-card` | — |
| **Card & Metric Grid Stylesheet** | [styles/cards.css](styles/cards.css) | `.metagent-pool-card`, `.metagent-bento-grid` | — |
| **Widget Sidebar Stylesheet** | [styles/widget.css](styles/widget.css) | `#metagent-widget`, `.metagent-header` | — |
| **Extension Permissions & Script Lists** | [manifest.json](manifest.json) | `content_scripts`, `host_permissions` | L12–L95 |

---

## 🏛️ Architecture & Data Flow

```mermaid
graph TD
    PageURL["Active Tab URL (DexScreener, GMGN, Birdeye, etc.)"] -->|extractAddressesFromURL| API_URL["src/api.js"]
    API_URL -->|METAGENT_FETCH_POOLS message| BG["background.js router → src/bg/pools.js servePools"]
    
    subgraph Background Service Worker
        BG -->|Fetch pairs| DEX["DexScreener API"]
        BG -->|Search + 24h fees & bin step| MET_DLMM["dlmm.datapi.meteora.ag"]
        BG -->|Search + DAMM v2 fees| MET_DAMM["damm-v2.datapi.meteora.ag"]
        BG -->|Mint safety check| RPC["Solana RPC"]
        BG -->|Fresh result| ALERTS["src/bg/alerts.js → Telegram"]
    end
    
    BG -->|Pools payload, shown pools only| API_NORM["src/api.js: normalizePair()"]
    API_NORM -->|Cache pools & benchmark price| STATE["src/state.js: MetAgent.state"]
    
    STATE -->|Read active filter state| FILTER_ENG["src/api.js: getFilteredAndSortedPools()"]
    FILTER_ENG -->|Render pool cards & token header| CARDS["src/cards.js: renderPoolsView()"]
    
    CARDS -->|DOM Mount| WIDGET_DOM["#metagent-widget DOM (src/widget/shell.js)"]
    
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
  - `background.scripts` (Firefox): `src/shared/protocol.js` ➔ `src/shared/pools.js` ➔ `src/shared/rugcheck.js` ➔ `src/shared/solana.js` ➔ `src/bg/http.js` ➔ `src/bg/cache.js` ➔ `src/bg/tabs.js` ➔ `src/bg/parse.js` ➔ `src/bg/pools.js` ➔ `src/bg/alerts.js` ➔ `src/bg/quickfill.js` ➔ `background.js`. Chrome's service worker loads the same list with `importScripts` at the top of `background.js`.
  - `content_scripts[1]` (`https://app.meteora.ag/*`, `https://www.meteora.ag/*`, `https://meteora.ag/*`, `document_start`): Quick Fill. Order: `src/shared/protocol.js` ➔ `src/shared/pools.js` ➔ `src/shared/solana.js` ➔ `src/shared/hotkey.js` ➔ `src/shared/store.js` ➔ `src/config.js` ➔ `src/ui/icons.js` ➔ `src/logos.js` ➔ `src/theme.js` ➔ `src/quickfill/validate.js` ➔ `src/quickfill/store.js` ➔ `src/quickfill/selectors.js` ➔ `src/quickfill/fill.js` ➔ `src/quickfill/widget.js` ➔ `src/quickfill/hotkeys.js` ➔ `content-quickfill.js`. CSS: `styles/quickfill.css`.
  - `content_scripts[0].js`: Order (the dependency order; the structure test checks that no file calls one loaded after it): `src/shared/protocol.js` ➔ `src/shared/pools.js` ➔ `src/shared/rugcheck.js` ➔ `src/shared/solana.js` ➔ `src/shared/hotkey.js` ➔ `src/shared/store.js` ➔ `src/config.js` ➔ `src/ui/icons.js` ➔ `src/logos.js` ➔ `src/theme.js` ➔ `src/state.js` ➔ `src/widget/hotkey-store.js` ➔ `src/formatters.js` ➔ `src/widget/status.js` ➔ `src/ui/helpers.js` ➔ `src/ui/window.js` ➔ `src/api.js` ➔ `src/notifications/storage.js` ➔ `src/cards.js` ➔ `src/modal.js` ➔ `src/quickfill/validate.js` ➔ `src/quickfill/store.js` ➔ `src/settings/window.js` ➔ `src/settings/backup.js` ➔ `src/settings/general.js` ➔ `src/settings/strategies.js` ➔ `src/settings/hotkeys.js` ➔ `src/notifications/watchlist.js` ➔ `src/notifications/modal.js` ➔ `src/widget/position.js` ➔ `src/widget/shell.js` ➔ `src/scan/controller.js` ➔ `src/widget/hotkeys.js` ➔ `src/runtime/listeners.js` ➔ `content.js`.
  - `content_scripts[0].css`: `styles/widget.css`, `styles/cards.css`, `styles/modal.css`, `styles/settings.css`, `styles/notifications.css`.

### 2. Background: `background.js` + `src/bg/`
- **Role**: Makes every cross-origin request, so a page's Content Security Policy (e.g. pump.fun) never blocks MetAgent. `background.js` only wires things up; each `src/bg/` file attaches functions to `MetAgent.bg` and registers no browser listeners. Covered by `tests/background.test.js` (fake `fetch` and `chrome.*`, `loadBackground` in `tests/load.js`).
- **`background.js`**: the message router (a `Map` of handlers that return the reply, a Promise of it, or nothing; every address is checked with `MetAgent.solana.isPublicKey`, URL input with `MetAgent.isAddressLike`, before any request), the toolbar click (`api.action.onClicked` injects `content_scripts[0]`, read from the manifest), and the `pool_notifier` alarm (every minute → `bg.checkWatchlist`).
- **`src/bg/http.js`**: `request()` (private) is the only `fetch`: timeout over the whole answer, an outside abort signal, and a host that answers 429 is paused for `Retry-After` (or 30s). `bg.fetchJson(url, { timeout, meta })` (null for "not found"; `meta.failed` for timeout/429/5xx/unreadable), `bg.postJson` (Telegram; no 429 pause, the alert retry reads `retry_after`), `bg.rpc(method, params)` (hedged with `bg.hedgedFirst`: PublicNode first, mainnet-beta too after 350ms or on failure), `bg.TIMEOUTS`.
- **`src/bg/cache.js`**: `bg.createCache({ ttl, max, onChange })`: `ttl` may depend on the value (e.g. 15s for a miss), `load(key, loader)` shares one request between callers and keeps nothing when it fails, `rows()` / `restore()` for saving. `bg.sessionMirror(key, parts)` saves caches to `storage.session` (1s debounce; `ready` / `whenReady`), because Chrome stops the idle worker after ~30s.
- **`src/bg/tabs.js`**: `bg.sendToTab(tabId, msg)` (every tab when the tab is unknown), `bg.broadcast(msg)`.
- **`src/bg/parse.js`** (pure): `bg.meteoraData(info, type, mint)` (the one Data API pool parser → `_meteoraData`), `bg.meteoraPoolUsdPrice`, `bg.mintSide`, `bg.num`, `bg.estimateMeteoraData(pair, type)` (no guessed fee tier or bin step: unknown stays null, fees estimated only from a known fee tier), `bg.searchPairs(answer, type, mint)` (search results as pairs, `_fromMeteoraSearch`), `bg.rugSignals`, `bg.tokenNames`, `bg.targetMintOfPair`, `bg.benchmark(pairs, mint)` (liquidity + volume weighted median of the top 5 markets).
- **`src/bg/pools.js`**:
  - `resolveAndFetchPools(addr, { addressKind, onUpdate })`: resolves a mint or pair address (remembered in `knownMints` / `pairMints`), then Round 1 (DexScreener `/tokens`, the Meteora `pools?query=` search per type, the RPC mint check, all at once) and Phase 2 (`enrichMeteoraPools`: Data API details for the top 6 pools by volume that lack them; the rest are estimated; an unlabelled pool unknown to the Data API is rejected). Returns `partial: true` when a request that can drop pools failed.
  - Progress (`onUpdate`): (1) `emitEarly` as soon as DexScreener (~50ms) or the Meteora search (~300ms) shows a pool: `rugPending: true`, no `rugTelemetry`. (2) `emitProgress` with Round 1 merged. (3) Throttled (`PROGRESS_THROTTLE_MS`) updates per Phase 2 pool and the RPC answer. (4) The final result. Every payload comes from `makePayload` (`PoolsPayload` in `protocol.js`), holds only shown pools (`MetAgent.isShownPool`), and has an increasing `seq`; the content side drops an older one that arrives late.
  - Caches (all `bg.createCache`): `justSettled` (1.2s, live polls), `recentResults` (60s stale-while-revalidate), `mintSecurity` (5 min, 30s after an RPC failure), `datapiPools` (raw pool details: 4s, a miss 15s), `knownMints` / `pairMints` (500 each). `knownMints`, `pairMints`, `mintSecurity` and the newest 10 `recentResults` are kept in `storage.session` (`metagent_warm_cache`). Content scripts ping the background (`METAGENT_PING`, max every 20s on pointer/key/scroll activity) to keep it awake.
  - `bg.getPools(addr, { addressKind, onUpdate })`: a result from the last 1.2s, the scan already running (a caller that joins gets its latest update first), or a new scan. Fresh final results go to `bg.onFreshPools` listeners.
  - `bg.servePools(addr, { addressKind, fast, tabId })`: the `FETCH_POOLS` answer. `fast: false` (silent polls) → the final result. `fast: true` → a result that just settled; else a recent one marked `stale` (the fresh one is pushed as `POOLS_ENRICHED`); else the first progress update, with later ones pushed to that tab.
  - `bg.datapiPool(type, address, { timeout, retryMiss })`: one pool's Data API details, shared by scans, alerts and Quick Fill. Rejects on a failed request; `retryMiss` (Quick Fill) asks again for a pool that was missing.
- **`src/bg/alerts.js`**: one alert path. `bg.alertFromPools(payload)` (registered with `bg.onFreshPools`) finds the watched token's pool with `bg.findAlertPool(notif, pairs)` (shown pools of the entry's target type), then `alertWatchlistEntry`: per-mint in-flight lock, watchlist re-read (entry still there, target still matches), Telegram (`bg.buildPoolAlertMessage`, `bg.escapeTgMarkdown`, missing bin step / fee filled from `bg.datapiPool`), browser alert (`POOL_CREATED` to every tab), and removal only after delivery. A failed send keeps the entry, messages the entry's tab (`TG_ERROR`, `source: "alert"`) and waits `ALERT_RETRY_MS` (or `retry_after`). `bg.checkWatchlist()` (single-flight; alarm and `CHECK_NOW`) scans each watched token with `bg.getPools`. `bg.sendTestAlert` for the Test button.
- **`src/bg/quickfill.js`**: `bg.walletBalance(wallet, mint)` (derived token accounts via `getMultipleAccounts`, `processed`, never cached), `bg.quickFillPoolInfo(kind, pool)` (token mints, symbols, decimals; kept 60s).

### 3. `src/config.js` (Brand Tokens & Regex Constants)
- **Role**: Global namespace setup (`window.MetAgent`), brand SVG icons, and regex patterns.
- **Exports**:
  - Logos moved to `src/logos.js`: `MetAgent.METAGENT_LOGO_BASE64` (the mascot, base64 PNG).
  - `MetAgent.PRESET_LOGOS`: The mascot recoloured per non-Default preset (96px base64 PNGs, sources `design/logos/<Preset>.jpg`, not packaged). `MetAgent.themeLogo(id)` picks one; `applyTheme` swaps the `src` of every `.metagent-logo-img` / `.metagent-qf-logo`. Both logos glow with `--metagent-logo-glow` (the mascot's head colour per preset, `LOGO_GLOW_ROLE` in `theme.js`; alpha scaled by OKLab distance from the header so every preset glows as strongly as Default's tertiary at 35%).
  - `MetAgent.SOL_ADDR_RE`: Base58 Solana public key pattern (`[1-9A-HJ-NP-Za-km-z]{32,44}`).
  - `MetAgent.IGNORE_ADDRESSES`: Set of common quote/system tokens (SOL, USDC, USDT, WSOL, Raydium program).
  - `MetAgent.PRICE_GAP_WARN_PCT` / `PRICE_GAP_CRITICAL_PCT` + `MetAgent.priceGapLevel(gapPct)`: single source for the price-gap levels.
  - `MetAgent.h(tag, props, ...children)`: DOM builder (textContent only) used by the Settings window, the watchlist and Quick Fill.
  - ``MetAgent.html`…` ``: tagged template that escapes every value (nested `html` results, arrays of them and `MetAgent.rawHtml()` go in as markup); `MetAgent.escapeHtml(val)`.

### 3a. `src/theme.js` (Colour Presets)
- **Role**: Loaded by both content-script entries, right after `config.js`. Holds the 7 presets (primary ; secondary ; tertiary) and paints the chosen one onto every MetAgent root window. Covered by `tests/theme.test.js`.
- **Exports**: `themePresets`, `findThemePreset(id)` (unknown id → Default), `themeVars(id)` (CSS variables for a preset; empty for Default), `paintTheme(rootEl)`, `applyTheme(id)`, `saveTheme(id)` (applies here, stores `metagent_theme` through `MetAgent.createStore`), `startTheme()` (applies the saved preset and follows changes; called by `content.js` and `content-quickfill.js`), `getThemeId()`, `themeContrast(a, b)`, `themeGlow(id)`, `STATUS_ROLES`.
- **Painting**: variables are set inline on each root (`el.style.setProperty`, CSSOM, so a strict page CSP can't block it). Every root calls `MetAgent.paintTheme(el)` before it is appended: `#metagent-widget` (`content.js`), `#metagent-modal-overlay` (`src/modal.js`), `#metagent-notifications-overlay` (`src/notifications/modal.js`), `#metagent-settings-overlay` (`src/settings/window.js`), `#metagent-qf` (`src/quickfill/widget.js`). A new root window needs the same call. `storage.onChanged` re-applies a change in every tab and on Meteora.

### 3b. `src/shared/pools.js` (Shared Pool Helpers)
- **Role**: Loaded by content scripts (`window`) and background (`self`). Pure functions, covered by `tests/alerts.test.js` and `tests/api.test.js`. Background-only helpers live in `src/bg/`.
- **Exports**: `TRUSTED_QUOTE_MINTS`, `TRUSTED_QUOTE_MINTS_LOWER`, `SOL_MINTS_LOWER`, `STABLE_USD_MINTS_LOWER`, `isAddressLike` (URL input only; real addresses use `MetAgent.solana.isPublicKey`), `isMeteoraDex`, `isDammV1`, `isSupportedMeteoraPair(pair)` (Solana Meteora pair, not DAMM v1), `poolDisplayName(pair)` ("X / Y" in Meteora's on-chain token order from `_meteoraData.tokenXSymbol/tokenYSymbol`; base/quote stay watched-token-first for the price math), `classifyPoolType(pair)`, `isShownPool(pair)` (DLMM / DAMM v2, not DAMM v1, not rejected: the pools the background sends and alerts on), `isTrustedQuotePool(pair, tokenMint)`, `tokenUsdPrice(pair, mint, solUsd)`, `meteoraPoolUrl(type, addr)`, `meteoraCreatePoolUrl(type)` (standard, non-launch create page; used by the no-pools card), `normalizeAlertTarget`, `NOTIFY_TYPE_LABELS`, `getMissingPoolTypes(pools)`.

### 3c. `src/shared/rugcheck.js` (Stage 1 Anti-Rug Engine)
- **Role**: Pure shared safety evaluator ported from `Meteora DLMM AI`, loaded in both the background (Telegram watchlist risk lines) and content scripts (`src/api.js` + `src/cards.js`). Covered by `tests/rugcheck.test.js`.
- **Exports**:
  - `parseMintAccountRpc(rpcValue)`: Extracts `freezeAuthority`, `mintAuthority`, and Token-2022 `transferFeeConfig` (`transferFeeBasisPoints`) from Solana JSON-RPC `getAccountInfo` (`jsonParsed`).
  - `evaluateTokenRugRisk(input)`: Classifies tokens as `"safe"`, `"caution"`, or `"danger"` (`hardFlags`: non-whitelisted freeze authority, Token-2022 tax `> 7.5%`, Meteora blacklist, untrusted quote; `cautionFlags`: holders `< 100`, FDV `< $8K`, pool age `< 1.0h` or `< 0.4h` accelerated tier; `mintAuthority` logged as informational only).
- **Option B Protective Gate**: When `status === "danger"`, `MetAgent.isRugGateBlocking()` (`src/state.js`) hides pool cards behind `.metagent-rug-gate` (`Show Pools Anyway` button) and blocks `Alt+1/2/3/C` shortcuts until explicitly dismissed for that token.

### 4. `src/state.js` (In-memory State)
- **Role**: Single source of truth for widget visibility, active filters, and window draft state. Every field is declared here (the structure test checks it); no DOM code and no calls into other files.
- **Key Structures**:
  - `defaultFilterState`: Default filter configuration.
  - `defaultHotkeys`: Default hotkey mapping, including `openSettings` (Alt + S). Loaded / saved by `src/widget/hotkey-store.js`.
  - `MetAgent.state`: `tabId`, `currentMint`, `currentTokenMint`, `currentTokenSymbol`, `currentTokenName`, `cachedAllPools`, `desiredPos`, window flags (`isFilterMenuOpen`, …), `notificationsActiveTab`, poll state (`autoPollTimer`, `pollFailures`, `lastPayloadSeq`, `deferredResult`), `filterState`, `draftFilterState`, `hotkeys`, etc.
  - `MetAgent.isFilterActive()`: Returns `true` if any setting differs from defaults (activates header dot).
  - `MetAgent.resetFilterState()`: Restores `filterState` and `draftFilterState` to default parameters (the caller updates the view).

### 5. `src/formatters.js` (Display Formatters)
- **Role**: Numeric and currency display functions.
- **Functions**:
  - `MetAgent.formatUSD(val)`: Formats with `$`, commas, `K`, `M`, or `<$0.01`.
  - `MetAgent.formatFeeRate(fee)`: Formats fee tier (e.g. `0.25%`).
  - `MetAgent.formatPctChange(pct)`: Color-coded percent changes with `+` or `-`.
  - `MetAgent.truncateAddr(addr)`: Abbreviates Solana addresses to `7xKX…3b4R`.

### 6. `src/api.js` (Address Extraction & Filtering Logic)
- **Role**: Parses page URLs to detect tokens, normalizes raw DEX data, and executes filtering and sorting.
- **Functions**:
  - `MetAgent.extractAddressesFromURL()`: Extracts token mints across DexScreener, Birdeye, GMGN, Axiom, Photon, Solscan, Pump.fun, Raydium, Jupiter, FOMO, and Titan.
  - Uses `isDammV1`, `classifyPoolType`, `isTrustedQuotePool` (quote checked by contract address, so a fake "USDC" doesn't pass) and `meteoraPoolUrl` from `src/shared/pools.js`.
  - `MetAgent.normalizePair(p, tokenMint, benchmarkPrice)`: Computes exact 24h fee/TVL ratios, annual APRs, price gap percentages vs benchmark, `isTrustedQuote` flag, and warnings (`mild` vs `severe`).
  - `MetAgent.fetchAllMeteoraPools(addr)`: Calls background service worker and returns normalized DLMM and DAMM v2 pools, completely excluding DAMM v1.
  - `MetAgent.getFilteredAndSortedPools()`: Filters by Architecture, Bin Steps, Base Fees, Volume, Yield %, TVL, Price Gap, and Quote Assets; sorts by selected metric.

### 7. `src/modal.js` (Centered Filter Modal Component)
- **Role**: Renders and synchronizes the popup filter dialog (`#metagent-modal-overlay`).
- **Functions**:
  - `MetAgent.createFilterModal()`: Builds DOM for header, segmented controls, 5-col bin step grid, 6-col base fee grid, range slider, volume presets, and footer actions.
  - `MetAgent.openFilterModal()` / `closeFilterModal()` / `toggleFilterModal()`: Visibility control. `MetAgent.filterWindow` is the window itself (`MetAgent.overlayWindow`), for files loaded later: `content.js` adds `addCloseListener(applyDeferredResult)`.
  - `MetAgent.updateFilterModalUI()`: Populates bin step tiles, base fee tiles, range slider fill, and real-time pool match badge.

### 7b. `src/notifications/` (Telegram Alerts & Watchlist Subsystem)
- **Role**: Modularized notification system, opened via header bell (`#metagent-btn-notifications`) or hotkey `Alt+P`. Manages direct-to-phone Telegram Bot alerts, token credentials, and active/pending token watchlist.
- **Files**:
  - Watchlist UI refresh: every watchlist write (this tab, other tabs, background) reaches `storage.onChanged` in `src/runtime/listeners.js`, which syncs the notify button and re-renders only the watchlist list (never the Telegram inputs, so typing isn't overwritten).
  - `src/notifications/storage.js`: Dual-target persistence to `chrome.storage.sync` (cross-device profile sync) and `chrome.storage.local`. Manages Telegram bot token, chat ID, enable toggle, and the watchlist store. `getNotificationSettings(cb)` returns `{ token, chatId, enabled }` and `saveNotificationSettings({ token, chatId, enabled })` takes the same shape. The watchlist store: `MetAgent.watchlist.load()` / `watch(fn)`, and every change through its operations (queued read-modify-write).
  - `src/notifications/watchlist.js`: Watchlist DOM rendering (`renderWatchlist`; remove/clear/target changes call `MetAgent.watchlist.*` in `storage.js`). Enriches pending tokens with live tickers, names, and pairs, provides interactive pool-type chips (`Both`, `DLMM`, `DAMM v2`) for cycling alert targets on the fly, quick copy-address chips, and dispatches background pool checks.
  - `src/notifications/modal.js`: Redesigned modal shell (`createNotificationsModal`, `loadNotificationsData`, `switchNotifTab`). Houses segmented pill tabs (`Telegram Setup`, `Watchlist`, `How to setup`), dedicated Telegram Bot configuration card with connection badge, show/hide token toggle, chat ID input, instant test alert trigger, step-by-step setup guide, and open/close lifecycles.

### 8. `src/cards.js` (Pool Card List View)
- **Role**: Renders the floating widget's inner content and manages notify button states with pool type selection.
- **Functions**:
  - `MetAgent.syncNotifyButtonState(pendingList)`: Synchronizes the "Notify me" button text, disabled state, and segmented type pills (`Both`, `DLMM`, `DAMM v2`) against the active storage watchlist.
  - `MetAgent.notifyTargetsFor(pools)`: Alert targets to offer: `all`/`dlmm`/`damm` when there are no pools, otherwise only the missing type.
  - `MetAgent.notifyCardHtml(...)` / `MetAgent.bindNotifyCard(...)`: "Notify me" block (type buttons joined on top of the Notify button) and its listeners. Unsaved type choice lives in `state.notifyDraft`.
  - `MetAgent.missingPoolCardHtml(...)`: no-pools card (title, Notify block, Create DLMM / DAMM v2 links to Meteora's standard create pages). `MetAgent.missingPoolBarHtml(...)`: pool view with one type missing, a `[Notify me] [Create]` bar pinned (`position: sticky`) to the bottom of the scroll area.
  - `MetAgent.renderPoolsView()`: Renders token summary bar, active filter strip notification, pool card stack with 4x2 bento metric tiles, or empty state, plus a compact notify strip when a pool type is missing. Skips the DOM swap when the markup is unchanged, otherwise replaces only the top-level blocks (token bar, each card, notify bar) whose markup changed (`patchContent`), and keeps the scroll position. Listeners are wired once per element (`onClickOnce`, and `bindNotifyCard` skips a kept notify card).
  - `MetAgent.renderNoPools(tokenMint, symbol, name)`: Empty state when no pools exist, with the full notify card. Like `renderPoolsView`, it skips the DOM write when the HTML is unchanged.
  - `MetAgent.renderError(message, { onRetry })`: Error screen; the scan passes what Retry does.

### 9. Main window: `content.js`, `src/scan/`, `src/widget/`, `src/runtime/`
- **`content.js`** (bootstrap, loaded last): injection guard, removes widgets left by an older copy, then `init(startCollapsed)` after reading the shared collapsed state: hotkeys, `createWidget`, the first `scan`, page listeners (`keydown` → `handleHotkey`, `resize` → `keepWidgetInView`, `visibilitychange` pauses polling), `filterWindow.addCloseListener(applyDeferredResult)`, URL watching, `listenToExtension()`. URL watching calls `scan({ closeAllModals: true, url })`: the `window.navigation` `navigate` event passes its destination URL (before the page renders the new route), plus `popstate` and a 150ms URL poll that stops when the extension context is gone (`MetAgent.isContextAlive`, `src/shared/protocol.js`). (`history.pushState` is not patched: from the isolated world the page's router would never call the patched copy.)
- **`src/scan/controller.js`**:
  - `MetAgent.scan({ closeAllModals, url })`: Reads the token from `url`, resets the token session on a token change (filters, cached data, filter dot; `closeAllModals` also closes Settings / alerts on URL navigation), sends the request before building the widget/skeleton, and updates the status pill. A scan for a new token starts immediately; `scanGeneration` makes the older scan drop its result. A repeat scan for the token already loading or shown does nothing. On failure: `renderError(msg, { onRetry })` and polling continues with backoff.
  - `MetAgent.applyPoolsResult(result, mint)`: State update + render for scan, polls and pushes. Drops a payload whose `seq` isn't newer than `state.lastPayloadSeq` (`tests/scan.test.js`).
  - `MetAgent.receivePoolsPush(msg)`: A `POOLS_ENRICHED` push: only for the token on screen; an incomplete one never replaces more pools; kept in `state.deferredResult` while the filter window is open, shown by `applyDeferredResult()` when it closes.
  - `MetAgent.refreshLive()` (silent) / `MetAgent.startAutoPoll(delay)` / `stopAutoPoll()`: Self-scheduling 1.5s poll (3s without pools, no overlap), doubling backoff up to 24s / 48s on failure, paused while collapsed or the tab is hidden, skipped while the filter window is open. A `partial` result with fewer pools keeps the last good data.
  - `MetAgent.setCollapsed(collapsed, { persist })` / `toggleCollapse()`: by the `toggleWidget` hotkey only; writes `metagent_widget_collapsed` (other tabs follow via `storage.onChanged`), paints the look (`paintCollapsed`), closes the filter and alerts windows (not Settings) and pauses polling; expanding refreshes at once.
- **`src/widget/`**:
  - `status.js` (loaded early, any file may report): `setStatus(text, type)` (pill: Scanning… / Active / Idle / Error), `flashStatusError(detail, ms)`, `showLoading(show)`, `syncFilterDot()`, `startTitleBlink()`.
  - `shell.js`: `createWidget()` (header buttons: filter, bell, gear; no collapse button; the three windows are built at browser idle time or on demand), `updateHeaderTooltips()` (`aria-label`s with the active bindings, no hover tooltip), `paintCollapsed(collapsed)`.
  - `position.js`: `restoreWidgetPosition` (`metagent_widget_pos`), `keepWidgetInView` (resize: back toward `state.desiredPos`), `pinWidgetBottom` / `clampWidgetBottom` (collapse folds downward, expand keeps the top on screen), all through one `clampToViewport`. The window can no longer be dragged; a replacement is planned.
  - `hotkey-store.js`: `MetAgent.hotkeyStore` (`metagent_hotkeys`), `sanitizeHotkeys(input)` (lenient: every action, stored keys when valid via `MetAgent.hotkey.fromStored`, names and descriptions from `defaultHotkeys`), `loadSavedHotkeys()` (Promise), `saveHotkeys(hotkeys)` (Promise<boolean>). `src/runtime/listeners.js` follows saves with `hotkeyStore.watch`.
  - `hotkeys.js`: `MetAgent.handleHotkey` (the overlay windows also call it; matching via `MetAgent.hotkey.matches`). The Settings hotkey works while collapsed; while Settings is open, the other shortcuts pause.
- **`src/runtime/listeners.js`**: `MetAgent.listenToExtension()`: runtime messages (`PING`, `POOLS_ENRICHED` → `receivePoolsPush`, `POOL_CREATED` → title blink in the tab that set the alert, `TG_ERROR` / `TG_SUCCESS`), `storage.onChanged` (collapsed state, hotkeys → reload + tooltips, watchlist → notify buttons + list), `GET_TAB_ID`, and a keep-alive ping to the background (max every 20s while the user is active).

### 9c. `src/quickfill/` + `content-quickfill.js` (Quick Fill on Meteora)
- **Role**: Hotkeys that fill Meteora's forms from saved strategies. It only fills: `dom.safeClick` refuses submit, wallet, swap and lock controls, so the wallet confirmation stays the last step. Runs on `app.meteora.ag` and `www.meteora.ag` (pages opened inside Meteora land on `www.`), separate from the scanner widget.
- **Pages** (`qf.parseRoute`): `/dlmm/<pool>` (5 strategies), `/dammv2/<pool>` (one %, auto-fill on load), `/create/dlmm/standard` and `/create/dammv2/standard` (3 strategies each). Other create modes show "not supported"; other pages hide the window.
- **Files**:
  - `validate.js`: Pure rules. Limits, fee and bin step matrix, DAMM fee tiers, settings sanitizing, backup import/export, the forbidden-control list.
  - `selectors.js`: All Meteora DOM lookups (`qf.dom`) and the only click path (`safeClick`).
  - `fill.js`: Step runner. Polls for each control, reads values back where the page allows, stops and names the failed step. A new run or page change cancels the current one.
  - `store.js`: `qf.store = MetAgent.createStore("metagent_quickfill", { sanitize: qf.sanitizeSettings })`; also loaded by the main window for the Settings window.
  - `widget.js`: Strategy window, a receiver only: collapsed pill and panel with clickable strategy rows, Fill now (DAMM v2), status line and the per-tab Token CA field. Settings changes arrive live through `qf.store.watch`. No `innerHTML`.
  - Settings are edited in the main window's Settings window (`src/settings/`): General (wallet, backup), DLMM positions, DAMM v2 positions, Create DLMM, Create DAMM v2, Hotkeys.
  - `hotkeys.js`: Capture-phase `keydown` on `window`; active while collapsed and in Meteora inputs, not in any MetAgent window (`qf.isOwnUi`) and not while Settings is open. Slots are shared across pages. Recording happens in Settings.
- **Background messages**: `METAGENT_WALLET_BALANCE` (never cached), `METAGENT_POOL_INFO` (60s cache).
- **Storage**: `metagent_quickfill` in `storage.local`. Create token per tab in `sessionStorage` (`metagent_qf_token`), set from the `?metagent_mint=` link parameter added by `MetAgent.meteoraCreatePoolUrl`.

---

## 🎨 Stylesheets Map (`styles/`)

### Colour presets (all stylesheets)
Accent and background colours are written as `var(--metagent-<token>, <default colour>)`. The Default preset sets no variables, so the fallbacks render the original look exactly; other presets set them via `src/theme.js`. Tokens:
- `--metagent-glow` (violet #8B5CF6): every translucent border/glow/wash, `color-mix(in srgb, var(--metagent-glow, #8B5CF6) 32%, transparent)`. Presets set it to the secondary, or to a primary tint when the secondary is near-white.
- `--metagent-secondary` (violet #8B5CF6; solid accents), `-soft` (#C4B5FD), `-light` (#A78BFA), `-pale` (#DDD6FE), `-deep` (#7C3AED / #9333EA), `-deeper` (#6D28D9 / #6366F1). On presets with a near-white secondary (Amethyst, Blaze, Candy) these shades are built from the glow, so they keep a hue instead of turning grey.
- `--metagent-tertiary` (coral #FF5A1F), `--metagent-tertiary-soft` (#FFA066 / #FF8F6B), `--metagent-accent` (magenta #D946EF, secondary/tertiary mix in presets).
- `--metagent-bg-h`: hue of the dark backgrounds, written as `hsl(var(--metagent-bg-h, <original hue>) S% L%)`; the preset's primary sets the hue.
- Status & type roles `ok` (#10B981, text #34D399), `warn` (#F59E0B, text #FCD34D/#FDE047/#FDE68A/#FBBF24, deep #D97706), `danger` (#F43F5E, text #FDA4AF/#FFE4E6/#FB7185, deep #E11D48), `dlmm` (#8B5CF6 / #C4B5FD, falls back to the secondary), `damm` (#38BDF8 / #7DD3FC), `top` (tertiary): each as `--metagent-<role>` (fills, borders, dots; alpha via `color-mix`), `--metagent-<role>-text` and `--metagent-<role>-deep` (gradient second stop). Presets set ok/warn/danger from the `STATUS` table in `theme.js`; `dlmm` = glow, `damm` = a shade of the glow, `top` = tertiary. Type dots, type pills and watchlist type chips use `dlmm`/`damm` like the pool badges.
- `--metagent-on-secondary` / `--metagent-on-tertiary`: text on accent-filled buttons, pills, the switch thumb and checkmarks (white by default; near-black on light accents).
- Emphasis `--metagent-ring` (1px outline in the element's own colour on tinted badges, warning tiles, rug pills, active chips/tabs), `--metagent-btn-ring` + `--metagent-lift` (dark rim and drop-shadow on solid buttons: Quick Trade, Apply, Done, active filter buttons, Quick Fill primary). Set only by Amethyst, Blaze, Candy and Midnight (`EMPHASIS` in `theme.js`); read as `var(--metagent-ring, none)` in a "Preset emphasis" block at the end of each stylesheet, with `:not(:focus-visible)` so focus rings still win.
- `.metagent-change-up` (24h change, positive): `--metagent-ok-text` (#34D399), the same green as the 24h fees value. The safety tiles keep `.metagent-green` (`--metagent-ok`).
- Not themed on purpose: some text greys, whites/blacks.
- UI tokens (`styles/base.css`, on `.metagent-root`): `--metagent-ui-*` roles built from the variables above, so a colour the windows share is written once: text, muted, icon, bg, bg-gradient, border, shadow, top-line, header, hover, primary, line, surface, surface-border, input-bg, focus, soft, ok, warn, error.

### 0. `styles/base.css` (first in both entries)
- UI tokens on `.metagent-root` (every root window: widget, centred windows, Quick Fill).
- Root reset: box sizing, no text selection outside fields, cursors (`#metagent-widget`, `#metagent-qf`, `.metagent-modal-overlay`).
- Shared parts: `.metagent-logo` (glow; size per window), `.metagent-btn-icon`, centred windows (`.metagent-modal-overlay`, `-card`, `-header`, `-title-wrap`, `-icon-badge`, `-title`, `-subtitle`, `-close-btn`, `-footer`), `.metagent-filter-card` (+ `.is-disabled`, `:focus-within`), `.metagent-btn-fapply` / `.metagent-btn-freset`, `.metagent-switch*`, keyframes `metagent-fade-in`, `metagent-modal-pop`, `metagent-pulse`, and Apply's preset emphasis.
- Other stylesheets adjust these only under a window scope; `tests/structure.test.js` checks it.

### 1. `styles/widget.css` (Main Widget Container)
- `#metagent-widget`: Fixed position flex column (`bottom: 14px; right: 14px; width: 290px; max-height: min(340px, 100vh - 30px)`; fixed `height: min(246px, 100vh - 30px)`; `z-index: 2147483647`).
- `.metagent-header`: Header strip with Meteora logo, title, and action icons.
- `.metagent-status`: Status indicator pill (`idle`, `active`, `success`, `error`).
- `.metagent-filter-dot`: Coral indicator dot shown when filters deviate from default.
- `.metagent-body`: Scrollable container for pool cards.

### 2. `styles/cards.css` (Card List & Metrics Grid)
- `.metagent-token-bar`: Top banner displaying current token mint and pair count.
- `.metagent-pool-card`: Dark violet card container with a permanent glow outline and shadow (no hover change).
- `.metagent-metrics-row`: 4-column primary metric grid (`grid-template-columns: 1.15fr 1fr 1fr 1.15fr`).
- `.metagent-secondary-strip`: 3-column lower bar for Base Fee, Bin Step, and APR.
- `.metagent-warning-banner`: Level 1 `metagent-warning-mild` (amber, "Warning", > 10%) and level 2 `metagent-warning-severe` (red with accent bar, "Critical", > 20%).
- `.metagent-quick-trade`: Trade button (gradient rounded rect, arrow chip, hover/pressed/`:focus-visible` states).
- `.metagent-notify-card-compact`: One-row notify strip below pool cards.

### 3. `styles/modal.css` (Filter Window)
- The frame (overlay, 340px card, header, footer, Apply / Reset) is shared: `styles/base.css`.
- `.metagent-modal-body`: The filter window's scrolling body.
- `.metagent-binstep-grid`: 5-column checkbox grid for DLMM bin steps.
- `.metagent-fee-grid`: 6-column checkbox grid for Meteora DLMM base fee tiers.
- `.metagent-range-slider`: Custom styled range slider with coral/violet progress fill.
- `.metagent-ratio-match-badge`: Live counter pill (`X of Y qualify` / `0 qualify`).
- `.metagent-ratio-dist-hint`: Subtle token pool yield range and median readout.

### 4. `styles/settings.css` (Settings Window)
- Reuses the shared parts from `styles/base.css` (adjusted under `#metagent-settings-overlay`) and the `--metagent-ui-*` tokens.
- `.metagent-settings-card`: Large card (`min(960px, 100vw - 32px)` × `min(720px, 100vh - 32px)`).
- `.metagent-sw-nav` / `.metagent-sw-tab`: Left navigation rail; a horizontal scrolling tab row below 680px.
- `.metagent-sw-split`, `.metagent-sw-slot`, `.metagent-sw-form-grid`: Strategy slot list + two-column form (one column on narrow screens).
- `.metagent-sw-select-*`: Custom dropdown; its list stays in the page flow so the scrolling pane can't clip it.
- `.metagent-hotkeys-list`: Scrollable container of configurable shortcut actions.
- `.metagent-hotkey-row`: Individual hotkey row (no hover; only its button is clickable) with conflict styling (`.has-conflict`).
- `.metagent-hotkey-btn`: Interactive key recorder button with pulsing state (`.is-recording`).
- `.metagent-kbd`: Monospace keyboard badge styling (`SF Mono`, `Fira Code`).

### 5. `styles/notifications.css` (Telegram Notifications & Watchlist Modal)
- `.metagent-notifications-card`: Glassmorphic modal card with animated border gradient (`width: 408px; height: min(388px, 100vh - 32px)`; panes scroll below 440px).
- `.metagent-notif-tabs`: Segmented pill navigation (`channels`, `watchlist`, `guide`).
- `.metagent-channel-card`: Bento card for Telegram alert channel with connection status chip.
- The switch itself (`.metagent-switch*`) is shared: `styles/base.css`.
- `.metagent-input-eye-btn`: Show/hide toggle button for Telegram Bot Token.
- `.metagent-watchlist-item`: Token row with ticker, icon, copy chip, and removal button.

### 6. `styles/quickfill.css` (Quick Fill Window on Meteora)
- `#metagent-qf`: Fixed root (`.metagent-root`). `data-side="right"` on create pages keeps it off the form and submit button.
- Same look as the main window (violet gradient frame, gradient top line, coral-to-magenta primary button, keyboard chips) through the `--metagent-ui-*` tokens: `styles/base.css` loads on Meteora too.
- `.metagent-qf-pill` / `.metagent-qf-panel`: Collapsed pill and expanded panel (290px, like the main window).
- `.metagent-qf-strategy-run`, `.metagent-qf-slot`, `.metagent-qf-key`: Strategy rows with slot number and hotkey chip.
- `.metagent-qf-status`: Status line (`-ok`, `-error`).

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
