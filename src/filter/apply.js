import { roundBaseFee } from "../shared/protocol.js";
import { state } from "../state.js";

export function poolsForFilterType(pools, poolType) {
  if (poolType === "damm") return (pools || []).filter((p) => p.type === "DAMM v2");
  if (poolType === "dlmm") return (pools || []).filter((p) => p.type === "DLMM");
  if (poolType === "dlmmPro") return (pools || []).filter((p) => p.type === "DLMM Pro");
  return pools || [];
}

export function visiblePools() {
  const { filterState, cachedAllPools } = state;
  return filterState.onlyTrustedQuotes ? cachedAllPools.filter((p) => p.isTrustedQuote) : [...cachedAllPools];
}

const SORTS = {
  fees: (a, b) => (b.fee24h || 0) - (a.fee24h || 0),
  ratio: (a, b) => (b.fee24hPct || 0) - (a.fee24hPct || 0) || (b.fee24h || 0) - (a.fee24h || 0),
  tvl: (a, b) => (b.tvl || 0) - (a.tvl || 0),
  volume: (a, b) => (b.volume24h || 0) - (a.volume24h || 0),
};

export function getFilteredAndSortedPools() {
  const f = state.filterState;
  let list = poolsForFilterType(visiblePools(), f.poolType);

  if (f.poolType !== "damm" && f.binSteps?.length && !f.binSteps.includes("all")) {
    const allowedBins = new Set(f.binSteps.map(Number));
    list = list.filter((p) => p.binStep != null && allowedBins.has(Number(p.binStep)));
  }
  if (f.baseFees?.length && !f.baseFees.includes("all")) {
    const allowedFees = new Set(f.baseFees.map((v) => roundBaseFee(v)).filter((v) => v != null));
    list = list.filter((p) => { const fee = roundBaseFee(p.feeTierPct); return fee != null && allowedFees.has(fee); });
  }
  if (f.minVolume > 0) list = list.filter((p) => (p.volume24h || 0) >= f.minVolume);
  if (f.minFeeTvlRatio > 0) list = list.filter((p) => (p.fee24hPct || 0) >= f.minFeeTvlRatio);
  if (f.onlyWithTvl) list = list.filter((p) => (p.tvl || 0) >= 1.0);
  if (f.hideGapped) list = list.filter((p) => p.priceWarning === "none");
  return list.sort(SORTS[f.sortBy] || SORTS.volume);
}
