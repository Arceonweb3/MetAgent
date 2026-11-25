/* ──────────────────────────────────────────────────────────────
   MetAgent — State
   The main window's in-memory state and defaults. Every field is
   declared here (tests/structure.test.js checks it). No DOM code
   and no calls into other files: whoever changes the state
   updates the view.
   ────────────────────────────────────────────────────────────── */

import {
  DEFAULT_ENABLED_CHAINS,
  SUPPORTED_CHAIN_SLUGS,
  getChain,
  normalizeChainSlug,
} from "./shared/chains.js";

const VALID_SORT_BY = new Set(["volume", "fees", "ratio", "tvl"]);
const VALID_TOP_N = new Set([3, 5, 10, 999]);

// Default filter parameters (shared shape across Meteora and Delta chains)
export const defaultFilterState = {
  poolType: "all",        // "all" | "dlmm" | "damm" (Meteora) or "all" | "v4" | "v3" (Delta)
  binSteps: ["all"],      // array of Meteora DLMM bin steps, e.g. ["all"] or ["25", "50", "80"]
  tickSpacings: ["all"],  // array of Uniswap V3 tick spacings, e.g. ["all"] or ["10", "60"]
  baseFees: ["all"],      // array of base fee / fee tiers, e.g. ["all"] or ["0.5", "1"]
  minVolume: 0,           // number: minimum 24h volume in USD
  minFeeTvlRatio: 0,      // number: minimum 24h fees/TVL yield percentage (e.g. 25 for 25%+)
  onlyWithTvl: false,     // boolean: only show pools with active TVL (>= $1, excluding micro-dust)
  hideGapped: false,      // boolean: hide pools with a price-gap warning (> PRICE_GAP_WARN_PCT)
  onlyTrustedQuotes: true, // boolean (on by default, user can turn it off): only allow pools paired against verified quotes
  sortBy: "volume",       // "volume" | "fees" | "ratio" | "tvl"
  topN: 3,                // 3 | 5 | 10 | 999 ("all")
};

// Default hotkeys configuration
export const defaultHotkeys = {
  toggleWidget: { id: "toggleWidget", code: "KeyM", keyChar: "M", alt: true, ctrl: false, shift: false, label: "Alt + M", name: "Toggle Widget", desc: "Expand or collapse the MetAgent window" },
  openSettings: { id: "openSettings", code: "KeyS", keyChar: "S", alt: true, ctrl: false, shift: false, label: "Alt + S", name: "Open Settings", desc: "Strategies, wallet, backup and all hotkeys" },
  toggleFilter: { id: "toggleFilter", code: "KeyF", keyChar: "F", alt: true, ctrl: false, shift: false, label: "Alt + F", name: "Open Filters", desc: "Configure pool filters and sort rules" },
  copyTopPool:  { id: "copyTopPool", code: "KeyC", keyChar: "C", alt: true, ctrl: false, shift: false, label: "Alt + C", name: "Copy Top Pool CA", desc: "Copy the address of the #1 ranked pool" },
  openTop1Pool: { id: "openTop1Pool", code: "Digit1", keyChar: "1", alt: true, ctrl: false, shift: false, label: "Alt + 1", name: "Open #1 Pool", desc: "Open the #1 ranked pool" },
  openTop2Pool: { id: "openTop2Pool", code: "Digit2", keyChar: "2", alt: true, ctrl: false, shift: false, label: "Alt + 2", name: "Open #2 Pool", desc: "Open the #2 ranked pool" },
  openTop3Pool: { id: "openTop3Pool", code: "Digit3", keyChar: "3", alt: true, ctrl: false, shift: false, label: "Alt + 3", name: "Open #3 Pool", desc: "Open the #3 ranked pool" },
  toggleNotifications: { id: "toggleNotifications", code: "KeyP", keyChar: "P", alt: true, ctrl: false, shift: false, label: "Alt + P", name: "Toggle Notifications", desc: "Open your notifications settings" },
};

export function cloneFilterState(fs = defaultFilterState) {
  return {
    ...defaultFilterState,
    ...fs,
    binSteps: [...(fs?.binSteps || ["all"])],
    tickSpacings: [...(fs?.tickSpacings || ["all"])],
    baseFees: [...(fs?.baseFees || ["all"])],
  };
}

function sanitizeMultiNumeric(list) {
  if (!Array.isArray(list) || list.length === 0 || list.includes("all")) return ["all"];
  const clean = [];
  for (const v of list) {
    const s = String(v).trim();
    if (!s || s === "all") continue;
    const n = Number(s);
    if (Number.isFinite(n) && n >= 0 && !clean.includes(s)) clean.push(s);
  }
  return clean.length > 0 ? clean : ["all"];
}

export function sanitizeFilterState(raw, chain = "solana") {
  const src = raw && typeof raw === "object" ? raw : {};
  const isDelta = getChain(chain)?.venue === "delta";
  const allowedTypes = isDelta ? new Set(["all", "v4", "v3"]) : new Set(["all", "dlmm", "damm"]);
  const poolType = allowedTypes.has(src.poolType) ? src.poolType : "all";
  const minVolume = Number.isFinite(Number(src.minVolume)) && Number(src.minVolume) > 0 ? Number(src.minVolume) : 0;
  const minFeeTvlRatio = Number.isFinite(Number(src.minFeeTvlRatio)) && Number(src.minFeeTvlRatio) > 0 ? Number(src.minFeeTvlRatio) : 0;
  const topNNum = Number(src.topN);
  return {
    poolType,
    binSteps: isDelta ? ["all"] : (poolType === "damm" ? ["all"] : sanitizeMultiNumeric(src.binSteps)),
    tickSpacings: isDelta ? (poolType === "v4" ? ["all"] : sanitizeMultiNumeric(src.tickSpacings)) : ["all"],
    baseFees: sanitizeMultiNumeric(src.baseFees),
    minVolume,
    minFeeTvlRatio,
    onlyWithTvl: !!src.onlyWithTvl,
    hideGapped: !!src.hideGapped,
    onlyTrustedQuotes: src.onlyTrustedQuotes !== false,
    sortBy: VALID_SORT_BY.has(src.sortBy) ? src.sortBy : "volume",
    topN: VALID_TOP_N.has(topNNum) ? topNNum : 3,
  };
}

export function sanitizeFiltersByChain(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const slug of SUPPORTED_CHAIN_SLUGS) {
    out[slug] = sanitizeFilterState(obj[slug], slug);
  }
  return out;
}

export function rugGateKey(chain, addr) {
  if (!addr) return "";
  const slug = normalizeChainSlug(chain) || "solana";
  return `${slug}:${String(addr).toLowerCase()}`;
}

export const state = {
  tabId: null,           // this tab's id (asked once from the background), scopes alerts to the tab that set them
  mode: "token",         // "token": a token's pools | "wallet": a wallet's LP history (src/scan/wallet.js)
  wallet: null,          // the wallet on screen in wallet mode
  walletChain: "solana", // active chain in wallet mode
  walletView: null,      // wallet mode: { filter, unit, pages, summary, page, loading, error, seq } (newWalletView)
  currentChain: "solana",
  currentAddr: null,
  currentTokenAddr: null,
  currentTokenSymbol: null,
  currentTokenName: null,
  cachedAllPools: [],
  cachedMarketCap: null,
  cachedOtherChains: [],   // other enabled chains this token also has pools on (only one chain's pools show)
  cachedRugCheck: null,
  dexListingWaitUntil: 0,   // Date.now() limit for a pool DexScreener hasn't listed yet to keep shimmering
  scanStartedAt: 0, // performance.now() of the last token scan, for the timing log
  rugGateDismissedKey: null, // "<chain>:<addrLower>"
  isRugDrawerOpen: false,
  widgetEl: null,
  widgetCorner: null,    // "top-left" | "top-right" | "bottom-left" | "bottom-right" (src/widget/position.js)
  isCollapsed: false,
  autoCollapsed: false, // folded by MetAgent itself (non-token page), not by the user
  isFilterMenuOpen: false,
  isSettingsOpen: false,
  isNotificationsOpen: false,
  notificationsActiveTab: null, // last section of the alerts window ("telegram" | "discord" | "watchlist")
  isRecordingHotkey: null,
  isScanning: false,
  isRefreshing: false,
  autoPollTimer: null,
  pollFailures: 0,       // consecutive failed auto-polls (drives the backoff)
  lastRefreshAt: 0,      // when the last poll or scan answered (Date.now()), for catching up on focus
  lastPayloadSeq: 0,     // `seq` of the background payload on screen (older ones arriving late are dropped)
  deferredResult: null,  // { result, addr, chain }: update that arrived while the filter modal was open
  notifyDraft: null,     // { chain, address, type }: alert type picked in the notify card but not saved yet
  filtersByChain: sanitizeFiltersByChain(null),
  filterState: cloneFilterState(defaultFilterState),
  draftFilterState: cloneFilterState(defaultFilterState),
  hotkeys: JSON.parse(JSON.stringify(defaultHotkeys)),
  enabledChains: { ...DEFAULT_ENABLED_CHAINS },
};

// Shared across bundles so Quick Fill pauses its own hotkeys while Settings or hotkey recording is open
globalThis.__METAGENT_STATE__ = state;

// The wallet view's state for a newly opened wallet (session-only; view prefs are NEVER persisted).
// filter.status: "open" | "closed"; filter.range: "all" | "24h" | "7d" | "30d" | "90d" | "custom";
// filter.from / filter.to: "YYYY-MM-DD" (custom range only, either may be empty).
export function newWalletView(chainKind = "sol", chain = null) {
  const kind = chainKind === "evm" ? "evm" : "sol";
  return {
    chainKind: kind,
    chain: chain || (kind === "evm" ? "all" : "solana"),
    // hide: tokens hidden from the list, [{ term (address or ticker), label (what its chip shows) }]
    filter: {
      token: "",
      hide: [],
      status: "open",
      range: "all",
      from: "",
      to: "",
      showEmpty: false,
      hideDust: false,
      rangeFilter: "all", // EVM open tab: "all" | "in" | "out"
      closedKind: "all",  // EVM closed tab: "all" | "closed" | "fees"
      kind: "all",        // EVM pool type: "all" | "v4" | "v3" | "ladder"
    },
    unit: "usd",     // amounts in "usd" | "sol" (Solana) | "native" (EVM) — session-only
    pages: {},       // Solana: page number -> WalletLpReply (src/shared/protocol.js)
    data: null,      // EVM: FETCH_WALLET_POSITIONS payload
    walletView: null, // Shared WalletView { chain, address, positions[], totals, coverage }
    coverage: null,  // Shared coverage note shown in the Closed tab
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

export function isFilterActive(fs = state.filterState) {
  return (
    fs.poolType !== "all" ||
    (Array.isArray(fs.binSteps) && !fs.binSteps.includes("all") && fs.binSteps.length > 0) ||
    (Array.isArray(fs.tickSpacings) && !fs.tickSpacings.includes("all") && fs.tickSpacings.length > 0) ||
    (Array.isArray(fs.baseFees) && !fs.baseFees.includes("all") && fs.baseFees.length > 0) ||
    fs.minVolume > 0 ||
    fs.minFeeTvlRatio > 0 ||
    fs.onlyWithTvl ||
    fs.hideGapped ||
    !fs.onlyTrustedQuotes ||
    fs.sortBy !== "volume" ||
    fs.topN !== 3
  );
}

// Loads a chain's saved filter state into state.filterState / draftFilterState (does not wipe it).
export function setActiveChainFilter(chain) {
  const slug = normalizeChainSlug(chain) || "solana";
  const saved = state.filtersByChain?.[slug] || defaultFilterState;
  state.filterState = cloneFilterState(saved);
  state.draftFilterState = cloneFilterState(state.filterState);
}

// Back to the default filters for the given (or active) chain in memory.
export function resetFilterState(chain = state.currentChain) {
  const slug = normalizeChainSlug(chain) || "solana";
  const fresh = cloneFilterState(defaultFilterState);
  state.filtersByChain = { ...state.filtersByChain, [slug]: cloneFilterState(fresh) };
  if (slug === (normalizeChainSlug(state.currentChain) || "solana")) {
    state.filterState = cloneFilterState(fresh);
    state.draftFilterState = cloneFilterState(fresh);
  }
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
  const chain = state.currentChain || state.cachedAllPools?.[0]?.chain || "solana";
  const resolvedAddr = state.currentTokenAddr || state.cachedAllPools?.[0]?._tokenAddress || state.currentAddr;
  return !resolvedAddr || state.rugGateDismissedKey !== rugGateKey(chain, resolvedAddr);
}
