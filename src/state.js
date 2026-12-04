/* ──────────────────────────────────────────────────────────────
   MetAgent — State
   The main window's in-memory state and defaults. Every field is
   declared here (tests/structure.test.js checks it). No DOM code
   and no calls into other files: whoever changes the state
   updates the view.
   ────────────────────────────────────────────────────────────── */

// Default filter parameters
export const defaultFilterState = {
  poolType: "all",      // "all" | "dlmm" | "damm" (DAMM v2; the watchlist and alerts use the same names)
  binSteps: ["all"],    // array of bin steps, e.g. ["all"] or ["25", "50", "80"]
  baseFees: ["all"],    // array of base fee tiers, e.g. ["all"] or ["0.5", "1"]
  minVolume: 0,         // number: minimum 24h volume in USD
  minFeeTvlRatio: 0,    // number: minimum 24h fees/TVL yield percentage (e.g. 25 for 25%+)
  onlyWithTvl: false,   // boolean: only show pools with active TVL (>= $1, excluding micro-dust)
  hideGapped: false,    // boolean: hide pools with a price-gap warning (> PRICE_GAP_WARN_PCT)
  onlyTrustedQuotes: true, // boolean (on by default, user can turn it off): only allow pools paired against authentic SOL, USDC, USDT or verified majors
  sortBy: "volume",     // "volume" | "fees" | "ratio" | "tvl"
  topN: 3,              // 3 | 5 | 10 | 999 ("all")
};

// Default hotkeys configuration
export const defaultHotkeys = {
  toggleWidget: { id: "toggleWidget", code: "KeyM", keyChar: "M", alt: true, ctrl: false, shift: false, label: "Alt + M", name: "Toggle Widget", desc: "Expand or collapse the MetAgent window" },
  openSettings: { id: "openSettings", code: "KeyS", keyChar: "S", alt: true, ctrl: false, shift: false, label: "Alt + S", name: "Open Settings", desc: "Strategies, wallet, backup and all hotkeys" },
  toggleFilter: { id: "toggleFilter", code: "KeyF", keyChar: "F", alt: true, ctrl: false, shift: false, label: "Alt + F", name: "Open Filters", desc: "Configure pool filters and sort rules" },
  copyTopPool:  { id: "copyTopPool", code: "KeyC", keyChar: "C", alt: true, ctrl: false, shift: false, label: "Alt + C", name: "Copy Top Pool CA", desc: "Copy the address of the #1 ranked Meteora pool" },
  openTop1Pool: { id: "openTop1Pool", code: "Digit1", keyChar: "1", alt: true, ctrl: false, shift: false, label: "Alt + 1", name: "Open #1 Pool", desc: "Open the #1 pool on Meteora" },
  openTop2Pool: { id: "openTop2Pool", code: "Digit2", keyChar: "2", alt: true, ctrl: false, shift: false, label: "Alt + 2", name: "Open #2 Pool", desc: "Open the #2 pool on Meteora" },
  openTop3Pool: { id: "openTop3Pool", code: "Digit3", keyChar: "3", alt: true, ctrl: false, shift: false, label: "Alt + 3", name: "Open #3 Pool", desc: "Open the #3 pool on Meteora" },
  toggleNotifications: { id: "toggleNotifications", code: "KeyP", keyChar: "P", alt: true, ctrl: false, shift: false, label: "Alt + P", name: "Toggle Notifications", desc: "Open your notifications settings" },
};

export function cloneFilterState(fs = defaultFilterState) {
  return {
    ...fs,
    binSteps: [...(fs.binSteps || ["all"])],
    baseFees: [...(fs.baseFees || ["all"])],
  };
}

/**
 * @type {{
 *   tabId: number | null,
 *   mode: string,
 *   wallet: string | null,
 *   walletView: any,
 *   currentMint: string | null,
 *   currentAddressKind: string,
 *   currentTokenMint: string | null,
 *   currentTokenSymbol: string | null,
 *   currentTokenName: string | null,
 *   cachedAllPools: any[],
 *   cachedMarketCap: number | null,
 *   cachedCoingeckoData: boolean,
 *   cachedRugCheck: any,
 *   dexListingWaitUntil: number,
 *   scanStartedAt: number,
 *   rugGateDismissedMint: string | null,
 *   isRugDrawerOpen: boolean,
 *   widgetEl: HTMLElement | null,
 *   widgetCorner: string | null,
 *   isCollapsed: boolean,
 *   autoCollapsed: boolean,
 *   isFilterMenuOpen: boolean,
 *   isSettingsOpen: boolean,
 *   isPlannerOpen: boolean,
 *   isNotificationsOpen: boolean,
 *   notificationsActiveTab: string | null,
 *   isRecordingHotkey: string | null,
 *   isScanning: boolean,
 *   isRefreshing: boolean,
 *   autoPollTimer: ReturnType<typeof setTimeout> | null,
 *   pollFailures: number,
 *   lastRefreshAt: number,
 *   lastPayloadSeq: number,
 *   deferredResult: { result: any, mint: string } | null,
 *   notifyDraft: { mint: string, type: string } | null,
 *   filterState: typeof defaultFilterState,
 *   draftFilterState: typeof defaultFilterState,
 *   hotkeys: Record<string, any>,
 * }}
 */
export const state = {
  tabId: null,           // this tab's id (asked once from the background), scopes alerts to the tab that set them
  mode: "token",         // "token": a token's pools | "wallet": a wallet's LP history (src/scan/wallet.js)
  wallet: null,          // the wallet on screen in wallet mode
  walletView: null,      // wallet mode: { filter, unit, pages, summary, page, loading, error, seq } (newWalletView)
  currentMint: null,
  currentAddressKind: "unknown",
  currentTokenMint: null,
  currentTokenSymbol: null,
  currentTokenName: null,
  cachedAllPools: [],
  cachedMarketCap: null,
  cachedCoingeckoData: false, // the shown data came (partly) from CoinGecko: show its credit
  cachedRugCheck: null,
  dexListingWaitUntil: 0,   // Date.now() limit for a pool DexScreener hasn't listed yet to keep shimmering
  scanStartedAt: 0, // performance.now() of the last token scan, for the timing log
  rugGateDismissedMint: null,
  isRugDrawerOpen: false,
  widgetEl: null,
  widgetCorner: null,    // "top-left" | "top-right" | "bottom-left" | "bottom-right" (src/widget/position.js)
  isCollapsed: false,
  autoCollapsed: false, // folded by MetAgent itself (non-token page), not by the user
  isFilterMenuOpen: false,
  isSettingsOpen: false,
  isPlannerOpen: false,
  isNotificationsOpen: false,
  notificationsActiveTab: null, // last section of the alerts window ("telegram" | "discord" | "watchlist")
  isRecordingHotkey: null,
  isScanning: false,
  isRefreshing: false,
  autoPollTimer: null,
  pollFailures: 0,       // consecutive failed auto-polls (drives the backoff)
  lastRefreshAt: 0,      // when the last poll or scan answered (Date.now()), for catching up on focus
  lastPayloadSeq: 0,     // `seq` of the background payload on screen (older ones arriving late are dropped)
  deferredResult: null,  // { result, mint }: update that arrived while the filter modal was open
  notifyDraft: null,     // { mint, type }: alert type picked in the notify card but not saved yet
  filterState: cloneFilterState(defaultFilterState),
  draftFilterState: cloneFilterState(defaultFilterState),
  hotkeys: structuredClone(defaultHotkeys),
};

// The wallet view's state for a newly opened wallet.
// filter.status: "open" | "closed" (the background also takes "all"); filter.range: "all" | "24h" | "7d" | "30d" | "90d" | "custom";
// filter.from / filter.to: "YYYY-MM-DD" (custom range only, either may be empty)
/** @returns {any} */
export function newWalletView() {
  return {
    // hide: tokens hidden from the list, [{ term (address or ticker), label (what its chip shows) }]
    filter: { token: "", hide: [], status: "open", range: "all", from: "", to: "", showEmpty: false },
    unit: "usd",     // amounts in "usd" or "sol" (per view, not stored)
    pages: {},       // page number -> WalletLpReply (src/shared/protocol.js)
    // The filter as sent (walletRequestFilter), computed once per filter or Refresh: a preset
    // range's `from` must stay the same, or each request would be a new query in the background
    request: null,
    summary: null,   // WalletLpSummary of the filter (the newest reply's)
    summaryStopped: false, // counting the summary stopped early (round limit, or no answer after retries): its numbers are partial
    page: 1,         // the page on screen
    loading: false,
    progress: null,  // { done, total }: open pools read so far while a page loads
    error: null,     // message of the last failed load
    seq: 0,          // increases with every load, so only the newest reply is shown
    epoch: 0,        // bumped on refresh / filter change to cancel stale strategy & bin requests/retries
    strategies: {},  // position address -> LpStrategy, null (unknown) or "loading"
    strategyTries: {}, // position address -> times its strategy was asked for
    strategyRetry: new Set(), // positions whose strategy is due another try
    bins: {},        // open DLMM position address -> LpBins, null (couldn't be read) or "loading"
    binTries: {},    // position address -> failed reads of its bins
  };
}

const isDefaultMulti = (cur, def) => {
  if (!Array.isArray(cur) || cur.length === 0) return true;
  return cur.length === def.length && cur.every((v, i) => v === def[i]);
};

export function isFilterActive() {
  const fs = state.filterState;
  const d = defaultFilterState;
  return (
    fs.poolType !== d.poolType ||
    !isDefaultMulti(fs.binSteps, d.binSteps) ||
    !isDefaultMulti(fs.baseFees, d.baseFees) ||
    fs.minVolume !== d.minVolume ||
    fs.minFeeTvlRatio !== d.minFeeTvlRatio ||
    fs.onlyWithTvl !== d.onlyWithTvl ||
    fs.hideGapped !== d.hideGapped ||
    fs.onlyTrustedQuotes !== d.onlyTrustedQuotes ||
    fs.sortBy !== d.sortBy ||
    fs.topN !== d.topN
  );
}

// Back to the default filters. The caller updates the view (the filter dot comes with the next render;
// the filter window reads the state each time it opens).
export function resetFilterState() {
  state.filterState = cloneFilterState(defaultFilterState);
  state.draftFilterState = cloneFilterState(defaultFilterState);
}

// Filter modal's "Reset Defaults": resets only the draft. The applied filters change on Apply,
// and closing the modal without Apply keeps them.
export function resetDraftFilterState() {
  state.draftFilterState = cloneFilterState(defaultFilterState);
}

// A pool DexScreener hasn't listed yet: the boxes only it can fill shimmer instead of showing "—", for a limited time
export function poolWaitsForDexListing(pool) {
  return pool.awaitingDexListing && Date.now() < state.dexListingWaitUntil;
}

// True when Option B's high-risk warning screen is actively hiding pool cards for the current token
export function isRugGateBlocking() {
  if (!state.cachedRugCheck || state.cachedRugCheck.status !== "danger") return false;
  const resolvedMint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint;
  return !resolvedMint || state.rugGateDismissedMint !== resolvedMint;
}
