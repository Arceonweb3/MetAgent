/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter + sort engine
   Applies MetAgent.state.filterState to the scanned pools. The filter
   window (markup, events, sync) only edits filterState.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// The pools the window treats as existing: with "Verified quotes only" on (the default), pools paired
// with an untrusted quote count as if they weren't there (pool count, missing types, the no-pools view).
// The one place that filter is applied; the filter window's chips work from the draft and read all pools.
MetAgent.visiblePools = function() {
  const { filterState, cachedAllPools } = MetAgent.state;
  return filterState.onlyTrustedQuotes ? cachedAllPools.filter((p) => p.isTrustedQuote) : [...cachedAllPools];
};

// The visible pools after the other filters, sorted: what the cards and the pool hotkeys show
MetAgent.getFilteredAndSortedPools = function() {
  const { filterState } = MetAgent.state;
  let list = MetAgent.visiblePools();

  // Filter by pool type
  if (filterState.poolType === "dlmm") {
    list = list.filter((p) => p.type === "DLMM");
  } else if (filterState.poolType === "damm_v2") {
    list = list.filter((p) => p.type === "DAMM v2");
  }

  // Filter by specific bin step(s) - DLMM only (damm_v2 has no bin steps)
  if (filterState.poolType !== "damm_v2" && filterState.binSteps && filterState.binSteps.length > 0 && !filterState.binSteps.includes("all")) {
    const allowedBins = new Set(filterState.binSteps.map(Number));
    list = list.filter((p) => p.binStep != null && allowedBins.has(Number(p.binStep)));
  }

  // Filter by base fee tier(s) - multi-select
  if (filterState.baseFees && filterState.baseFees.length > 0 && !filterState.baseFees.includes("all")) {
    const allowedBaseFees = new Set(filterState.baseFees.map(Number));
    list = list.filter((p) => p.feeTierPct != null && allowedBaseFees.has(Number(p.feeTierPct)));
  }

  // Filter by minimum volume
  if (filterState.minVolume > 0) {
    list = list.filter((p) => (p.volume24h || 0) >= filterState.minVolume);
  }

  // Filter by minimum 24h fees / TVL yield percentage
  if (filterState.minFeeTvlRatio > 0) {
    list = list.filter((p) => (p.fee24hPct || 0) >= filterState.minFeeTvlRatio);
  }

  // Filter by TVL: Require meaningful active liquidity (>= $1.00 USD), discarding dead micro-dust pools
  if (filterState.onlyWithTvl) {
    list = list.filter((p) => (p.tvl || 0) >= 1.0);
  }

  // Filter out gapped pools if enabled
  if (filterState.hideGapped) {
    list = list.filter((p) => p.priceWarning === "none");
  }

  // Sort
  if (filterState.sortBy === "fees") {
    list.sort((a, b) => (b.fee24h || 0) - (a.fee24h || 0));
  } else if (filterState.sortBy === "ratio") {
    list.sort((a, b) => (b.fee24hPct || 0) - (a.fee24hPct || 0) || (b.fee24h || 0) - (a.fee24h || 0));
  } else if (filterState.sortBy === "tvl") {
    list.sort((a, b) => (b.tvl || 0) - (a.tvl || 0));
  } else {
    list.sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
  }

  return list;
};
