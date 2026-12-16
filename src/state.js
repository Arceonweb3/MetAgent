// In-memory state partitioned into sub-stores; `state` delegates every property (tests/structure.test.js)
export const defaultFilterState = {
  poolType: "all",
  binSteps: ["all"],
  baseFees: ["all"],
  minVolume: 0,
  minFeeTvlRatio: 0,
  onlyWithTvl: false,
  hideGapped: false,
  onlyTrustedQuotes: true,
  sortBy: "volume",
  topN: 3,
};

const hk = (id, code, keyChar, label, name, desc) => ({ id, code, keyChar, alt: true, ctrl: false, shift: false, label, name, desc });
export const defaultHotkeys = {
  toggleWidget: hk("toggleWidget", "KeyM", "M", "Alt + M", "Toggle Widget", "Expand or collapse the MetAgent window"),
  openSettings: hk("openSettings", "KeyS", "S", "Alt + S", "Open Settings", "Strategies, wallet and all hotkeys"),
  toggleFilter: hk("toggleFilter", "KeyF", "F", "Alt + F", "Open Filters", "Configure pool filters and sort rules"),
  copyTopPool: hk("copyTopPool", "KeyC", "C", "Alt + C", "Copy Top Pool CA", "Copy the address of the #1 ranked Meteora pool"),
  openTop1Pool: hk("openTop1Pool", "Digit1", "1", "Alt + 1", "Open #1 Pool", "Open the #1 pool on Meteora"),
  openTop2Pool: hk("openTop2Pool", "Digit2", "2", "Alt + 2", "Open #2 Pool", "Open the #2 pool on Meteora"),
  openTop3Pool: hk("openTop3Pool", "Digit3", "3", "Alt + 3", "Open #3 Pool", "Open the #3 pool on Meteora"),
  toggleNotifications: hk("toggleNotifications", "KeyP", "P", "Alt + P", "Toggle Notifications", "Open your notifications settings"),
};

export const cloneFilterState = (fs = defaultFilterState) => ({
  ...fs,
  binSteps: [...(fs.binSteps || ["all"])],
  baseFees: [...(fs.baseFees || ["all"])],
});

/**
 * @type {{
 *   currentMint: string | null, currentAddressKind: string, currentTokenMint: string | null,
 *   currentTokenSymbol: string | null, currentTokenName: string | null, cachedAllPools: any[],
 *   cachedMarketCap: number | null, cachedCoingeckoData: boolean, cachedRugCheck: any,
 *   dexListingWaitUntil: number, scanStartedAt: number, rugGateDismissedMint: string | null,
 *   isScanning: boolean, isRefreshing: boolean, autoPollTimer: ReturnType<typeof setTimeout> | null,
 *   pollFailures: number, lastRefreshAt: number, lastPayloadSeq: number,
 *   deferredResult: { result: any, mint: string } | null,
 *   notifyDraft: { mint: string, type: string } | null,
 * }}
 */
export const scanState = {
  currentMint: null,
  currentAddressKind: "unknown",
  currentTokenMint: null,
  currentTokenSymbol: null,
  currentTokenName: null,
  cachedAllPools: [],
  cachedMarketCap: null,
  cachedCoingeckoData: false,
  cachedRugCheck: null,
  dexListingWaitUntil: 0,
  scanStartedAt: 0,
  rugGateDismissedMint: null,
  isScanning: false,
  isRefreshing: false,
  autoPollTimer: null,
  pollFailures: 0,
  lastRefreshAt: 0,
  lastPayloadSeq: 0,
  deferredResult: null,
  notifyDraft: null,
};

/** @type {{ mode: string, wallet: string | null, walletView: any }} */
export const walletState = {
  mode: "token",
  wallet: null,
  walletView: null,
};

/**
 * @type {{
 *   tabId: number | null, widgetEl: HTMLElement | null, widgetCorner: string | null,
 *   isCollapsed: boolean, autoCollapsed: boolean, isRugDrawerOpen: boolean,
 *   isFilterMenuOpen: boolean, isSettingsOpen: boolean, isNotificationsOpen: boolean,
 *   notificationsActiveTab: string | null, isRecordingHotkey: string | null,
 *   filterState: typeof defaultFilterState, draftFilterState: typeof defaultFilterState,
 *   hotkeys: Record<string, any>,
 * }}
 */
export const uiState = {
  tabId: null,
  widgetEl: null,
  widgetCorner: null,
  isCollapsed: false,
  autoCollapsed: false,
  isRugDrawerOpen: false,
  isFilterMenuOpen: false,
  isSettingsOpen: false,
  isNotificationsOpen: false,
  notificationsActiveTab: null,
  isRecordingHotkey: null,
  filterState: cloneFilterState(defaultFilterState),
  draftFilterState: cloneFilterState(defaultFilterState),
  hotkeys: structuredClone(defaultHotkeys),
};

// Unified facade over the domain sub-stores so existing `state.<field>` reads/writes stay live and zero-cost
/** @type {typeof scanState & typeof walletState & typeof uiState} */
export const state = /** @type {any} */ ({});
for (const sub of [scanState, walletState, uiState]) {
  for (const key of Object.keys(sub)) {
    Object.defineProperty(state, key, {
      enumerable: true,
      get: () => sub[key],
      set: (value) => { sub[key] = value; },
    });
  }
}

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
  const fs = uiState.filterState;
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
  uiState.filterState = cloneFilterState(defaultFilterState);
  uiState.draftFilterState = cloneFilterState(defaultFilterState);
}

// Filter modal's "Reset Defaults": resets only the draft. The applied filters change on Apply,
// and closing the modal without Apply keeps them.
export function resetDraftFilterState() {
  uiState.draftFilterState = cloneFilterState(defaultFilterState);
}

// A pool DexScreener hasn't listed yet: the boxes only it can fill shimmer instead of showing "—", for a limited time
export function poolWaitsForDexListing(pool) {
  return pool.awaitingDexListing && Date.now() < scanState.dexListingWaitUntil;
}

// True when Option B's high-risk warning screen is actively hiding pool cards for the current token
export function isRugGateBlocking() {
  if (!scanState.cachedRugCheck || scanState.cachedRugCheck.status !== "danger") return false;
  const resolvedMint = scanState.currentTokenMint || scanState.cachedAllPools?.[0]?._tokenMint || scanState.currentMint;
  return !resolvedMint || scanState.rugGateDismissedMint !== resolvedMint;
}
