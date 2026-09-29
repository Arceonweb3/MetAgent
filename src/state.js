/* ──────────────────────────────────────────────────────────────
   MetAgent — State Management
   Centralized reactive filter, draft, and widget state
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Default filter parameters
const defaultFilterState = {
  poolType: "all",      // "all" | "dlmm" | "damm_v2"
  binSteps: ["all"],    // array of bin steps, e.g. ["all"] or ["25", "50", "80"]
  baseFees: ["all"],    // array of base fee tiers, e.g. ["all"] or ["0.5", "1"]
  minVolume: 0,         // number: minimum 24h volume in USD
  minFeeTvlRatio: 0,    // number: minimum 24h fees/TVL yield percentage (e.g. 25 for 25%+)
  onlyWithTvl: false,   // boolean: only show pools with active TVL (>= $1, excluding micro-dust)
  hideGapped: false,    // boolean: hide pools where price gap >= 3%
  sortBy: "volume",     // "volume" | "fees" | "ratio" | "tvl"
  topN: 3,              // 3 | 5 | 10 | 999 ("all")
};

// Default hotkeys configuration
const defaultHotkeys = {
  toggleWidget: { id: "toggleWidget", code: "KeyM", keyChar: "M", alt: true, ctrl: false, shift: false, label: "Alt + M", name: "Toggle Widget", desc: "Expand or collapse the MetAgent window" },
  toggleFilter: { id: "toggleFilter", code: "KeyF", keyChar: "F", alt: true, ctrl: false, shift: false, label: "Alt + F", name: "Open Filters", desc: "Configure pool filters and sort rules" },
  refreshPools: { id: "refreshPools", code: "KeyR", keyChar: "R", alt: true, ctrl: false, shift: false, label: "Alt + R", name: "Refresh Pools", desc: "Fetch live pool metrics from Meteora" },
  toggleRecents: { id: "toggleRecents", code: "KeyH", keyChar: "H", alt: true, ctrl: false, shift: false, label: "Alt + H", name: "Recent History", desc: "Open the quick-access recent tokens drawer" },
  copyTopPool:  { id: "copyTopPool", code: "KeyC", keyChar: "C", alt: true, ctrl: false, shift: false, label: "Alt + C", name: "Copy Top Pool CA", desc: "Copy the address of the #1 ranked Meteora pool" }
};

MetAgent.defaultHotkeys = defaultHotkeys;

MetAgent.state = {
  currentMint: null,
  currentTokenMint: null,
  cachedAllPools: [],
  cachedBenchmarkPrice: null,
  cachedMarketCap: null,
  widgetEl: null,
  modalOverlayEl: null,
  settingsOverlayEl: null,
  isCollapsed: false,
  isFilterMenuOpen: false,
  isRecentsOpen: false,
  isSettingsOpen: false,
  isRecordingHotkey: null,
  isScanning: false,
  scanInterval: null,
  autoPollTimer: null,
  expandedCards: new Set(),
  filterState: { ...defaultFilterState },
  draftFilterState: {
    ...defaultFilterState,
    binSteps: [...defaultFilterState.binSteps],
    baseFees: [...defaultFilterState.baseFees],
  },
  hotkeys: JSON.parse(JSON.stringify(defaultHotkeys)),
  draftHotkeys: JSON.parse(JSON.stringify(defaultHotkeys)),
};

MetAgent.isFilterActive = function() {
  const fs = MetAgent.state.filterState;
  return (
    fs.poolType !== "all" ||
    (!fs.binSteps.includes("all") && fs.binSteps.length > 0) ||
    (!fs.baseFees.includes("all") && fs.baseFees.length > 0) ||
    fs.minVolume > 0 ||
    fs.minFeeTvlRatio > 0 ||
    fs.onlyWithTvl ||
    fs.hideGapped ||
    fs.sortBy !== "volume" ||
    fs.topN !== 3
  );
};

MetAgent.resetFilterState = function() {
  MetAgent.state.filterState = { ...defaultFilterState };
  MetAgent.state.draftFilterState = {
    ...defaultFilterState,
    binSteps: [...defaultFilterState.binSteps],
    baseFees: [...defaultFilterState.baseFees],
  };
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) {
    filterDot.style.display = "none";
  }
  if (typeof MetAgent.updateFilterModalUI === "function" && document.getElementById("metagent-modal-overlay")) {
    MetAgent.updateFilterModalUI();
  }
};

