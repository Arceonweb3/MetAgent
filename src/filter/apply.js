/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter + sort engine
   Applies state.filterState to the scanned pools (both Meteora
   DLMM/DAMM v2 and Delta Uniswap V4/V3). The filter window
   (markup, events, sync) only edits filterState.
   ────────────────────────────────────────────────────────────── */

import { state } from "../state.js";
import { poolsForFilterType } from "./chips.js";

// The pools the window treats as existing: with "Verified quotes only" on (the default), pools paired
// with an untrusted quote count as if they weren't there (pool count, missing types, the no-pools view).
export function visiblePools() {
  const { filterState, cachedAllPools } = state;
  return filterState.onlyTrustedQuotes ? cachedAllPools.filter((p) => p.isTrustedQuote) : [...cachedAllPools];
}

// The visible pools after the other filters, sorted: what the cards and the pool hotkeys show
export function getFilteredAndSortedPools() {
  const { filterState } = state;
  let list = poolsForFilterType(visiblePools(), filterState.poolType);

  // Filter by specific bin step(s) - Meteora DLMM only (DAMM v2 has no bin steps)
  if (filterState.poolType !== "damm" && filterState.binSteps && filterState.binSteps.length > 0 && !filterState.binSteps.includes("all")) {
    const allowedBins = new Set(filterState.binSteps.map(Number));
    list = list.filter((p) => p.binStep != null && allowedBins.has(Number(p.binStep)));
  }

  // Filter by specific tick spacing(s) - Delta Uniswap V3 only (V4 pools from DexScreener don't expose tickSpacing)
  if (filterState.poolType !== "v4" && filterState.tickSpacings && filterState.tickSpacings.length > 0 && !filterState.tickSpacings.includes("all")) {
    const allowedTicks = new Set(filterState.tickSpacings.map(Number));
    list = list.filter((p) => p.type === "Uniswap V4" || (p.tickSpacing != null && allowedTicks.has(Number(p.tickSpacing))));
  }

  // Filter by base fee / fee tier(s) - multi-select
  if (filterState.baseFees && filterState.baseFees.length > 0 && !filterState.baseFees.includes("all")) {
    const allowedBaseFees = new Set(filterState.baseFees.map((v) => Number(parseFloat(v).toFixed(4))));
    list = list.filter((p) => p.feeTierPct != null && Number.isFinite(Number(p.feeTierPct)) && allowedBaseFees.has(Number(parseFloat(p.feeTierPct).toFixed(4))));
  }

  // Filter by minimum volume
  if (filterState.minVolume > 0) {
    list = list.filter((p) => (p.volume24h || 0) >= filterState.minVolume);
  }

  // Filter by minimum 24h fees / TVL yield percentage
  if (filterState.minFeeTvlRatio > 0) {
    list = list.filter((p) => (p.fee24hPct || 0) >= filterState.minFeeTvlRatio);
  }

  // Filter by TVL: require active liquidity (>= $1.00 USD), or Delta on-chain pools awaiting DexScreener indexing
  if (filterState.onlyWithTvl) {
    list = list.filter((p) => (p.tvl || 0) >= 1.0 || (p.awaitingDexListing && p.onChainLiquidity));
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
}
