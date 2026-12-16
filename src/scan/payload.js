// Ask background for PoolsPayload and normalize into pool card models
import { ask, MSG, SCAN_REPLY_TIMEOUT_MS, toFiniteNumber } from "../shared/protocol.js";
import { classifyPoolType, tokenUsdPrice, solUsdPriceFromPairs, isTrustedQuotePool, poolDisplayName, meteoraPoolUrl, isShownPool } from "../shared/pools.js";
import { evaluateTokenRugRisk } from "../shared/rugcheck.js";
import { PRICE_GAP_WARN_PCT, priceGapLevel } from "../config.js";

export async function fetchPoolsViaBackground(addr, opts = {}) {
  const res = await ask({
    type: MSG.FETCH_POOLS,
    address: addr,
    addressKind: opts.addressKind || "unknown",
    fast: opts.fast !== false,
  }, { timeoutMs: SCAN_REPLY_TIMEOUT_MS });
  if (!res) throw new Error("No response from extension background");
  if (!res.success) throw new Error(res.error || "Failed to fetch pools");
  return res.data;
}

export function normalizePair(p, tokenMint, benchmarkPrice, solPrice = null) {
  const poolType = classifyPoolType(p), md = p._meteoraData || {}, baseFeePct = md.baseFeePct ?? null;
  const parsedFee24h = toFiniteNumber(md.fee24h);
  const fee24h = parsedFee24h != null ? parsedFee24h : (baseFeePct != null ? (p.volume?.h24 || 0) * baseFeePct / 100 : null);

  let tvl = toFiniteNumber(md.tvl) ?? toFiniteNumber(p.liquidity?.usd) ?? 0;
  if (tvl < 0.001) tvl = 0;

  let fee24hPct = toFiniteNumber(md.feeTvlRatio24h);
  if (fee24hPct == null && tvl >= 1 && fee24h != null && fee24h > 0) fee24hPct = (fee24h / tvl) * 100;
  if (tvl < 1) fee24hPct = null;

  const price = tokenUsdPrice(p, tokenMint, solPrice);
  let priceGapPct = /** @type {number | null} */ (null), priceWarning = "none", effectiveBenchmark = benchmarkPrice;
  if (price != null && benchmarkPrice > 0 && tvl >= 100 && md.poolUsdPrice > 0 && md.tokenOracleUsd > 0 &&
      Math.abs(((price - benchmarkPrice) / benchmarkPrice) * 100) > PRICE_GAP_WARN_PCT) {
    const oracleGap = ((md.poolUsdPrice - md.tokenOracleUsd) / md.tokenOracleUsd) * 100;
    const baseAddr = p?.baseToken?.address;
    const dsRaw = !p._fromMeteoraSearch && (!tokenMint || !baseAddr || baseAddr.toLowerCase() === String(tokenMint).toLowerCase()) ? parseFloat(p?.priceUsd) : NaN;
    const dsGap = Number.isFinite(dsRaw) && dsRaw > 0 ? ((dsRaw - benchmarkPrice) / benchmarkPrice) * 100 : null;
    if (Math.abs(oracleGap) <= PRICE_GAP_WARN_PCT && (dsGap == null || Math.abs(dsGap) <= PRICE_GAP_WARN_PCT)) {
      effectiveBenchmark = md.tokenOracleUsd;
    }
  }
  if (price != null && effectiveBenchmark != null && effectiveBenchmark > 0) {
    priceGapPct = ((price - effectiveBenchmark) / effectiveBenchmark) * 100;
    priceWarning = priceGapLevel(priceGapPct);
  }

  return {
    address: p.pairAddress, name: poolDisplayName(p), type: poolType, price, priceGapPct, priceWarning,
    binStep: md.binStep ?? null, priceChange24h: p.priceChange?.h24 ?? null, volume24h: p.volume?.h24 || 0,
    tvl, fee24h, fee24hPct, feeTierPct: baseFeePct, apr: fee24hPct != null ? fee24hPct * 365 : null,
    meteoraUrl: meteoraPoolUrl(poolType, p.pairAddress), baseToken: p.baseToken,
    isTrustedQuote: isTrustedQuotePool(p, tokenMint), isBlacklisted: !!md.isBlacklisted,
    awaitingDexListing: !!p._fromMeteoraSearch, _tokenMint: tokenMint,
  };
}

export function normalizePoolsPayload(res) {
  if (!res) return null;
  const { tokenMint, allPairs } = res;
  const base = {
    tokenMint, tokenSymbol: res.tokenSymbol || null, tokenName: res.tokenName || null,
    partial: !!res.partial, stale: !!res.stale, seq: res.seq || 0, coingeckoData: !!res.coingeckoData,
  };
  const benchmarkPrice = res.benchmarkPrice || null, marketCap = res.marketCap || null, raw = res.rugTelemetry || null;

  if (!allPairs?.length) {
    const resolvedMc = marketCap ?? raw?.fdvUsd ?? null;
    const hasEvidence = !!(raw?.mintMeta?.exists || raw?.holders != null || raw?.coingeckoInfo != null || raw?.fdvUsd != null || marketCap != null);
    return { ...base, pools: [], benchmarkPrice: null, marketCap: resolvedMc,
      rugCheck: hasEvidence ? evaluateTokenRugRisk({ ...(raw || {}), mint: tokenMint, fdvUsd: resolvedMc }) : null };
  }

  const solPrice = (res.solPrice > 0 ? res.solPrice : null) ?? solUsdPriceFromPairs(allPairs);
  return {
    ...base,
    pools: allPairs.filter(isShownPool).map((p) => normalizePair(p, tokenMint, benchmarkPrice, solPrice)),
    benchmarkPrice, marketCap,
    rugCheck: evaluateTokenRugRisk({ ...(raw || {}), mint: tokenMint, fdvUsd: raw?.fdvUsd ?? marketCap }),
  };
}

export const fetchAllMeteoraPools = (addr, opts = {}) => fetchPoolsViaBackground(addr, opts).then(normalizePoolsPayload);
