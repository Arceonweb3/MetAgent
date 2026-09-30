# MetAgent — Code Map & Fast Reference Index

> **Purpose**: Instant navigational index for developers and AI assistants to locate, inspect, and modify any feature, style, or algorithm in the MetAgent codebase without searching through multiple files.

---

## ⚡ Quick-Find Lookup Table

| If You Want To Edit / Fix... | Primary File | Key Functions / Selectors | Lines (Approx.) |
| :--- | :--- | :--- | :--- |
| **Draggable Window & Boundary Clamping** | [content.js](file:///Users/peer/MetAgent/content.js)<br>[styles/widget.css](file:///Users/peer/MetAgent/styles/widget.css) | `MetAgent.setupDraggable`<br>`MetAgent.restoreWidgetPosition` | `content.js`: L80–L160<br>`widget.css`: L80–L105 |
| **Live Refresh & 30s Auto-Polling** | [content.js](file:///Users/peer/MetAgent/content.js) | `MetAgent.refreshLive`<br>`MetAgent.startAutoPoll` | `content.js`: L280–L350 |
| **Recent Tokens Drawer & Watchlist** | [content.js](file:///Users/peer/MetAgent/content.js)<br>[styles/widget.css](file:///Users/peer/MetAgent/styles/widget.css) | `MetAgent.saveRecentToken`<br>`MetAgent.toggleRecentsDrawer` | `content.js`: L160–L250<br>`widget.css`: L220–L350 |
| **Hotkey Settings Modal & Shortcut Recorder** | [src/settings.js](file:///Users/peer/MetAgent/src/settings.js)<br>[styles/modal.css](file:///Users/peer/MetAgent/styles/modal.css) | `MetAgent.createSettingsModal`<br>`MetAgent.updateSettingsModalUI` | `settings.js`: L1–L280<br>`modal.css`: L930–L1050 |
| **Configurable Terminal Hotkeys Dispatcher** | [content.js](file:///Users/peer/MetAgent/content.js)<br>[src/state.js](file:///Users/peer/MetAgent/src/state.js) | `MetAgent.eventMatchesHotkey`<br>`defaultHotkeys`, `metagent_hotkeys` | `content.js`: L720–L790<br>`state.js`: L20–L45 |
| **Filter Modal Popup (Markup & Controls)** | [src/modal.js](file:///Users/peer/MetAgent/src/modal.js) | `MetAgent.createFilterModal` | L10–L180 |
| **Base Fee Tiers (Grid & Meteora Presets)** | [src/modal.js](file:///Users/peer/MetAgent/src/modal.js) | `standardBaseFees`, `#metagent-chips-basefee` | L480–L540 |
| **Min 24h Fees/TVL Slider & Match Badge** | [src/modal.js](file:///Users/peer/MetAgent/src/modal.js) | `#metagent-slider-ratio`, `ratioMatchBadge` | L545–L615 |
| **Filter Modal Sync & Live Indicators** | [src/modal.js](file:///Users/peer/MetAgent/src/modal.js) | `MetAgent.updateFilterModalUI` | L410–L660 |
| **Filter State Defaults & Reset Logic** | [src/state.js](file:///Users/peer/MetAgent/src/state.js) | `defaultFilterState`, `isFilterActive` | L9–L62 |
| **Pool Filtering & Sorting Algorithm** | [src/api.js](file:///Users/peer/MetAgent/src/api.js) | `MetAgent.getFilteredAndSortedPools` | L290–L348 |
| **Meteora Data Enrichment (API Fetch)** | [background.js](file:///Users/peer/MetAgent/background.js) | `enrichMeteoraPools`, `resolveAndFetchPools` | L35–L170 |
| **URL Token Mint Extraction (Regex)** | [src/api.js](file:///Users/peer/MetAgent/src/api.js) | `MetAgent.extractAddressesFromURL` | L10–L80 |
| **Pool Pair Metric Normalization** | [src/api.js](file:///Users/peer/MetAgent/src/api.js) | `MetAgent.normalizePair` | L183–L275 |
| **Pool Cards Rendering (4x2 Bento Grid)** | [src/cards.js](file:///Users/peer/MetAgent/src/cards.js) | `MetAgent.renderPoolsView` | L80–L200 |
| **Price Divergence Warnings (Gap Check)** | [src/api.js](file:///Users/peer/MetAgent/src/api.js)<br>[src/cards.js](file:///Users/peer/MetAgent/src/cards.js) | `priceGapPct`, `priceWarning`<br>`metagent-warning-banner` | `api.js`: L215–L230<br>`cards.js`: L145–L165 |
| **Widget Frame & Lifecycle (Scan, SPA)** | [content.js](file:///Users/peer/MetAgent/content.js) | `MetAgent.createWidget`, `MetAgent.scan` | L21–L200 |
| **Number & Price Formatters** | [src/formatters.js](file:///Users/peer/MetAgent/src/formatters.js) | `formatUSD`, `formatPrice`, `formatTimeAgo` | L9–L90 |
| **Modal Stylesheet (Width, Slider, Grid)** | [styles/modal.css](file:///Users/peer/MetAgent/styles/modal.css) | `.metagent-modal-card`, `.metagent-fee-grid` | L38–L897 |
| **Card & Metric Grid Stylesheet** | [styles/cards.css](file:///Users/peer/MetAgent/styles/cards.css) | `.metagent-pool-card`, `.metagent-bento-grid` | L50–L550 |
| **Widget Sidebar Stylesheet** | [styles/widget.css](file:///Users/peer/MetAgent/styles/widget.css) | `#metagent-widget`, `.metagent-header` | L10–L350 |
| **Extension Permissions & Script Lists** | [manifest.json](file:///Users/peer/MetAgent/manifest.json) | `content_scripts`, `host_permissions` | L12–L80 |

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
  - `host_permissions`: DexScreener + Meteora Data APIs (bypasses page CSP).
  - `content_scripts[0].js`: Order: `src/config.js` ➔ `src/state.js` ➔ `src/formatters.js` ➔ `src/api.js` ➔ `src/modal.js` ➔ `src/cards.js` ➔ `content.js`.
  - `content_scripts[0].css`: `styles/widget.css`, `styles/cards.css`, `styles/modal.css`.

### 2. `background.js` (Background Service Worker)
- **Role**: Proxies all cross-origin HTTP requests to bypass strict page Content Security Policy (e.g. pump.fun CSP). Also handles manual icon-click injection.
- **Functions**:
  - `fetchWithTimeout(url, ms)` (L17–L29): Resilient fetch with 8s abort timer.
  - `enrichMeteoraPools(pairs)` (L35–L106): Concurrent fetches to Meteora Data API for up to 15 pools; retrieves `base_fee_pct`, exact `fees['24h']`, `bin_step`, and `apr`.
  - `resolveAndFetchPools(addr)` (L113–L177): Handles both token mint lookups and DexScreener pair URLs.
  - `api.action.onClicked` (L199–L232): Injects scripts and CSS when user clicks the extension badge on an unsupported page.

### 3. `src/config.js` (Brand Tokens & Regex Constants)
- **Role**: Global namespace setup (`window.MetAgent`), brand SVG icons, and regex patterns.
- **Exports**:
  - `MetAgent.METEORA_LOGO_BASE64`: SVG base64 brand mark.
  - `MetAgent.SOL_ADDR_RE`: Base58 Solana public key pattern (`[1-9A-HJ-NP-Za-km-z]{32,44}`).
  - `MetAgent.IGNORE_ADDRESSES`: Set of common quote/system tokens (SOL, USDC, USDT, WSOL, Raydium program).
  - `MetAgent.extApi`: Cross-browser namespace adapter (`browser || chrome`).

### 4. `src/state.js` (Centralized Reactive State)
- **Role**: Single source of truth for widget visibility, active filters, and modal draft state.
- **Key Structures**:
  - `defaultFilterState` (L9–L19):
    ```javascript
    {
      poolType: "all",      // "all" | "dlmm" | "damm_v2"
      binSteps: ["all"],    // ["all"] or array of bin step numbers e.g. ["25", "50"]
      baseFees: ["all"],    // ["all"] or array of base fee percentages e.g. ["0.1", "0.25"]
      minVolume: 0,         // Minimum 24h USD volume threshold
      minFeeTvlRatio: 0,    // Minimum 24h Fees / TVL daily yield % (e.g. 0.25 for 0.25%/d)
      onlyWithTvl: false,   // TVL dust guard (requires >= $1.00 USD)
      hideGapped: false,    // Excludes pools with >= 3.0% price divergence
      sortBy: "volume",     // "volume" | "fees" | "ratio" | "tvl"
      topN: 3               // 3 | 5 | 10 | 999 ("all")
    }
    ```
  - `MetAgent.state`: Contains `currentMint`, `cachedAllPools`, `cachedBenchmarkPrice`, `filterState`, and `draftFilterState`.
  - `MetAgent.isFilterActive()` (L41–L54): Returns `true` if any setting differs from defaults (activates header dot).
  - `MetAgent.resetFilterState()` (L56–L71): Restores `filterState` and `draftFilterState` to default parameters, clears the `#metagent-filter-dot`, and synchronizes `#metagent-modal-overlay` if present.

### 5. `src/formatters.js` (Display Formatters)
- **Role**: Numeric and currency display functions.
- **Functions**:
  - `MetAgent.formatUSD(val)`: Formats with `$`, commas, `K`, `M`, or `<$0.01`.
  - `MetAgent.formatPrice(p)`: Subscript zero notation for micro-cap meme coin prices (e.g. `$0.000042`).
  - `MetAgent.formatFeeRate(fee)`: Formats fee tier (e.g. `0.25%`).
  - `MetAgent.formatPctChange(pct)`: Color-coded percent changes with `+` or `-`.
  - `MetAgent.truncateAddr(addr, n)`: Abbreviates Solana addresses to `7xKX…3b4R`.

### 6. `src/api.js` (Address Extraction & Filtering Logic)
- **Role**: Parses page URLs to detect tokens, normalizes raw DEX data, and executes filtering and sorting.
- **Functions**:
  - `MetAgent.extractAddressesFromURL()` (L10–L82): Extracts token mints across DexScreener, Birdeye, GMGN, Axiom, Photon, Solscan, Pump.fun, Raydium, and Jupiter.
  - `MetAgent.isDammV1(pair)`: Identifies legacy DAMM v1 pools (`DYN`, `DAMM`, `Dynamic AMM`) to strictly exclude them.
  - `MetAgent.classifyPoolType(pair)`: Classifies pairs strictly as `"DLMM"` or `"DAMM v2"` (returns `null` for DAMM v1).
  - `MetAgent.buildMeteoraUrl(pair)`: Generates `https://app.meteora.ag/dlmm/${poolAddr}?referral_code=9AY32DUVFD` for DLMM and `https://app.meteora.ag/dammv2/${poolAddr}` for DAMM v2.
  - `MetAgent.normalizePair(p, tokenMint, benchmarkPrice)` (L180–L249): Computes exact 24h fee/TVL ratios, annual APRs, price gap percentages vs benchmark, and warnings (`mild` vs `severe`).
  - `MetAgent.fetchAllMeteoraPools(addr)` (L251–L285): Calls background service worker and returns normalized DLMM and DAMM v2 pools, completely excluding DAMM v1.
  - `MetAgent.getFilteredAndSortedPools()` (L254–L309):
    - Filters by Pool Architecture (`DLMM` vs `DAMM v2`).
    - Filters by Bin Steps (DLMM only; auto-bypassed for DAMM v2).
    - Filters by Base Fee Tiers (multi-select matching).
    - Filters by Min Volume and Min 24h Fees/TVL Yield %.
    - Filters dust: enforces `tvl >= 1.0` USD when `onlyWithTvl` is enabled.
    - Filters price gap: eliminates divergent pools when `hideGapped` is enabled.
    - Sorts by Volume, Fees, Fees/TVL Ratio, or TVL.

### 7. `src/modal.js` (Centered Filter Modal Component)
- **Role**: Renders and synchronizes the popup filter dialog (`#metagent-modal-overlay`).
- **Functions**:
  - `MetAgent.createFilterModal()` (L9–L359): Builds DOM for header, segmented controls, 5-col bin step grid, 6-col base fee grid, range slider, volume presets, and footer actions.
  - `MetAgent.openFilterModal()` (L404–L416): Copies active filters into `draftFilterState` and displays the modal.
  - `MetAgent.closeFilterModal()` (L418–L431): Dismisses the modal without applying changes.
  - `MetAgent.toggleFilterModal()` (L433–L439): Toggles modal visibility.
  - `MetAgent.updateFilterModalUI()` (L441–L780):
    - Populates bin step tiles with active pool cyan dots and handles DAMM v2 disabling.
    - Populates Meteora DLMM official base fee tiles (`0.01%` to `5%` + dynamic pool additions).
    - Updates interactive range slider track fill and real-time pool match badge (`X of Y qualify`).

### 8. `src/cards.js` (Pool Card List View)
- **Role**: Renders the floating widget's inner content.
- **Functions**:
  - `MetAgent.renderPoolsView()` (L36–L224): Renders token summary bar, active filter strip notification, pool card stack with 4x2 bento metric tiles, or empty state.
    - Card Header: pool name, type badge, TOP badge, copyable contract address chip, live pool price, and elevated Trade CTA button.
    - Dislocation Alert Banner: highlighted price gap alert if divergence >= 3% from benchmark.
    - 4x2 Bento Metric Grid: 8 dedicated micro-tiles (`24H FEES/TVL`, `24H FEES`, `VOLUME`, `TVL`, `BASE FEE`, `BIN STEP`, `24H CHANGE`, `PRICE DIFF`).
  - `MetAgent.renderNoPools(tokenMint)` (L9–L34): Empty state when no pools exist.

### 9. `content.js` (Widget Frame & Lifecycle Controller)
- **Role**: Injects host container `#metagent-widget`, manages header controls, monitors URL transitions, scopes filters strictly per-token, and runs single-flight scans.
- **Functions**:
  - `MetAgent.createWidget()` (L21–L85): Inserts floating widget HTML into page `<body>`.
  - `MetAgent.toggleCollapse()` (L87–L105): Expands or minimizes widget body.
  - `MetAgent.closeWidget()` (L107–L124): Removes widget DOM and stops background intervals.
  - `MetAgent.scan()` (L145–L213): Checks URL, detects token transitions (`mint !== s.currentMint`) to reset filters, triggers fetch, prevents duplicate concurrent requests, and updates status pill.
  - `init()` (L217–L277): Scopes token transitions with `handleTokenNavigation()`, hooks `popstate`, monkey-patches `history.pushState` and `history.replaceState`, and runs a 1s URL change fallback polling timer.

---

## 🎨 Stylesheets Map (`styles/`)

### 1. `styles/widget.css` (Main Widget Container)
- `#metagent-widget`: Fixed position (`bottom: 18px; right: 18px; width: 428px; z-index: 2147483647`).
- `.metagent-header`: Header strip with Meteora logo, title, and action icons.
- `.metagent-status`: Status indicator pill (`idle`, `active`, `success`, `error`).
- `.metagent-filter-dot`: Coral indicator dot shown when filters deviate from default.
- `.metagent-body`: Scrollable container for pool cards.

### 2. `styles/cards.css` (Card List & Metrics Grid)
- `.metagent-token-bar`: Top banner displaying current token mint and pair count.
- `.metagent-active-filter-strip`: 1-line notification shown when filters are active with reset link.
- `.metagent-pool-card`: Dark violet card container with hover glow and border accents.
- `.metagent-metrics-row`: 4-column primary metric grid (`grid-template-columns: 1.15fr 1fr 1fr 1.15fr`).
- `.metagent-secondary-strip`: 3-column lower bar for Base Fee, Bin Step, and APR.
- `.metagent-warning-banner`: Mild (amber) and severe (red) price gap warnings.

### 3. `styles/modal.css` (Filter Modal Dialog)
- `.metagent-modal-overlay`: Fullscreen dark backdrop (`rgba(0,0,0,0.52)`).
- `.metagent-modal-card`: Centered glassmorphic card (`width: 440px; max-height: 76vh`).
- `.metagent-filter-card`: Section group panels for filter categories.
- `.metagent-binstep-grid`: 5-column checkbox grid for DLMM bin steps.
- `.metagent-fee-grid`: 6-column checkbox grid for Meteora DLMM base fee tiers.
- `.metagent-range-slider`: Custom styled range slider with coral/violet progress fill.
- `.metagent-ratio-match-badge`: Live counter pill (`X of Y qualify` / `0 qualify`).
- `.metagent-ratio-dist-hint`: Subtle token pool yield range and median readout.
- `.metagent-btn-fapply`: Coral-to-magenta gradient action button.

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
  priceWarning: "none" | "mild" | "severe",
  binStep: number | null,   // e.g. 25, 80, 100 (DLMM only)
  volume24h: number,        // 24h USD volume
  tvl: number,              // Total Value Locked in USD
  fee24h: number,           // 24h USD fee revenue
  fee24hPct: number | null, // 24h Fees / TVL ratio percentage (e.g. 0.45%)
  feeTierPct: number | null,// Base fee percentage (e.g. 0.25%)
  apr: number | null,       // Annualized APR (fee24hPct * 365)
  meteoraUrl: string,       // Direct Meteora dApp URL (/dlmm/... with referral_code or /dammv2/...)
  url: string               // DexScreener URL
}
```

---

*Keep this code map updated whenever new files, filters, or architectural layers are added.*
