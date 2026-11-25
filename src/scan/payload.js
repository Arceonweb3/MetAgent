/* ──────────────────────────────────────────────────────────────
   MetAgent — Scan payload: ask the background, normalize the reply
   The background (src/bg/pools.js) fetches DexScreener, venue APIs
   and RPCs; this turns its PoolsPayload into the pool objects the
   cards render (schema in CODEMAP.md).
   ────────────────────────────────────────────────────────────── */

import { ask, MSG, SCAN_REPLY_TIMEOUT_MS } from "../shared/protocol.js";
import { CHAINS, getChain, normalizeChainSlug, poolUrlFor } from "../shared/chains.js";
import {
  classifyPoolType, tokenUsdPrice, isTrustedQuotePool,
  poolDisplayName, isShownPool,
} from "../shared/pools.js";
import { evaluateTokenRugRisk } from "../shared/rugcheck.js";
import { PRICE_GAP_WARN_PCT, priceGapLevel } from "../config.js";

export async function fetchPoolsViaBackground(addr, opts = {}) {
  const res = await ask({
    type: MSG.FETCH_POOLS,
    address: addr,
    chain: opts.chain ?? null,
    addressKind: opts.addressKind || "unknown",
    fast: opts.fast !== false,
  }, { timeoutMs: SCAN_REPLY_TIMEOUT_MS });
  if (!res) throw new Error("No response from extension background");
  if (!res.success) throw new Error(res.error || "Failed to fetch pools");
  return res.data;
}

export function normalizePair(p, tokenAddr, benchmarkPrice, chainSlug) {
  const chain = normalizeChainSlug(chainSlug || p.chainId) || "solana";
  const chainInfo = getChain(chain) || CHAINS.solana;
  const venue = chainInfo.venue;
  // Only shown pools get here (normalizePoolsPayload filters with isShownPool), so the type is known
  const poolType = classifyPoolType(p, chain);
  const venueData = p._venueData || (venue === "delta" ? p._deltaData : p._meteoraData) || {};
  const awaitingDexListing = venue === "delta"
    ? !!(p.awaitingDexListing || venueData.awaitingDexListing)
    : !!p._fromMeteoraSearch;

  // An unknown fee tier shows "—"; fees are only estimated from volume when the tier is known
  const feeTierPct = venueData.feeTierPct ?? venueData.baseFeePct ?? null;
  const deltaPending = venue === "delta" && awaitingDexListing;
  const fee24hUsd = deltaPending
    ? null
    : (venueData.fee24h != null
      ? parseFloat(venueData.fee24h)
      : (feeTierPct != null ? (p.volume?.h24 || 0) * feeTierPct / 100 : null));

  // Safely parse TVL as numeric float; dust (< $0.001) counts as empty
  let tvl = deltaPending ? null : parseFloat(venueData.tvl ?? p.liquidity?.usd ?? 0);
  if (tvl != null && (isNaN(tvl) || tvl < 0.001)) tvl = 0;

  // 24h Fee/TVL yield percentage (the exact Fee/24h yield rate, e.g. 28.3% or 27%)
  let fee24hPct = deltaPending
    ? null
    : (venueData.feeTvlRatio24h != null ? parseFloat(venueData.feeTvlRatio24h) : null);
  if (!deltaPending && (fee24hPct == null || isNaN(fee24hPct)) && tvl != null && tvl >= 1.0 && fee24hUsd > 0) {
    fee24hPct = (fee24hUsd / tvl) * 100;
  }
  // Depleted / empty pools (TVL < $1.00 USD): fee/TVL yield is economically meaningless or blown up to millions %
  if (tvl == null || tvl < 1.0) {
    fee24hPct = null;
  }

  // Annualized APR: (24h fee rate * 365)
  const aprAnnual = fee24hPct != null ? fee24hPct * 365 : null;
  const binStep = venue === "meteora" ? (venueData.binStep ?? null) : null;
  const tickSpacing = venue === "delta" ? (venueData.tickSpacing ?? null) : null;
  // Uniswap V4 hook facts (null on V3 and on Meteora): the hook address, whether its fee is dynamic,
  // and whether the LP fee is the hook's to set or keep (so the card must show "—", not a number).
  const hooks = venue === "delta" ? (venueData.hooks ?? null) : null;
  const dynamicFee = venue === "delta" ? !!venueData.dynamicFee : false;
  const feeUnknowable = venue === "delta" ? !!venueData.feeUnknowable : false;
  const price = tokenUsdPrice(p, tokenAddr);

  // Detect price gap / dislocation vs token's market benchmark price.
  // On Meteora, reconciles Cloudflare cache lag during heavy influx when Meteora's live active-bin price
  // and Jupiter's live oracle agree AND DexScreener's own snapshot wasn't displaced.
  let priceGapPct = null;
  let priceWarning = "none"; // "none" | "mild" (warning) | "severe" (critical)

  let effectiveBenchmark = benchmarkPrice;
  if (
    venue === "meteora" &&
    price != null &&
    benchmarkPrice != null &&
    benchmarkPrice > 0 &&
    tvl >= 100 &&
    venueData.poolUsdPrice > 0 &&
    venueData.tokenOracleUsd > 0
  ) {
    const rawGap = ((price - benchmarkPrice) / benchmarkPrice) * 100;
    if (Math.abs(rawGap) > PRICE_GAP_WARN_PCT) {
      const oracleGap = ((venueData.poolUsdPrice - venueData.tokenOracleUsd) / venueData.tokenOracleUsd) * 100;
      const baseAddr = p?.baseToken?.address;
      // A pool built from the Meteora search has no DexScreener snapshot (its priceUsd is the pool's own price)
      const dsRaw = !p._fromMeteoraSearch &&
        (!tokenAddr || !baseAddr || baseAddr.toLowerCase() === String(tokenAddr).toLowerCase())
        ? parseFloat(p?.priceUsd)
        : NaN;
      const dsPrice = Number.isFinite(dsRaw) && dsRaw > 0 ? dsRaw : null;
      const dsGap = dsPrice != null ? ((dsPrice - benchmarkPrice) / benchmarkPrice) * 100 : null;

      if (
        Math.abs(oracleGap) <= PRICE_GAP_WARN_PCT &&
        (dsGap == null || Math.abs(dsGap) <= PRICE_GAP_WARN_PCT)
      ) {
        effectiveBenchmark = venueData.tokenOracleUsd;
      }
    }
  }

  if (price != null && effectiveBenchmark != null && effectiveBenchmark > 0) {
    priceGapPct = ((price - effectiveBenchmark) / effectiveBenchmark) * 100;
    priceWarning = priceGapLevel(priceGapPct);
  }

  const isTrustedQuote = isTrustedQuotePool(p, tokenAddr, chain);
  const resolvedToken = tokenAddr || p.baseToken?.address || "";

  return {
    chain,
    venue,
    address: p.pairAddress,
    name: poolDisplayName(p),
    type: poolType,
    price,
    priceGapPct,
    priceWarning,
    binStep,
    tickSpacing,
    hooks,
    dynamicFee,
    feeUnknowable,
    priceChange24h: deltaPending ? null : (p.priceChange?.h24 ?? null),
    volume24h: deltaPending ? null : (p.volume?.h24 || 0),
    tvl,
    fee24h: fee24hUsd,
    fee24hPct,
    feeTierPct,
    apr: aprAnnual,
    poolUrl: poolUrlFor(chain, resolvedToken, p.pairAddress, poolType),
    baseToken: p.baseToken,
    isTrustedQuote,
    awaitingDexListing,
    onChainLiquidity: !!venueData.onChainLiquidity,
    _tokenAddress: resolvedToken,
  };
}

export function normalizePoolsPayload(res) {
  if (!res) return null;
  const chain = normalizeChainSlug(res.chain) || "solana";
  const tokenAddress = res.tokenAddress || res.tokenMint || null;
  const { allPairs } = res;
  // Symbol and name are resolved from the pairs by the background (src/bg/pools.js)
  const tokenSymbol = res.tokenSymbol || null;
  const tokenName = res.tokenName || null;
  const benchmarkPrice = res.benchmarkPrice || null;
  const marketCap = res.marketCap || null;
  const partial = !!res.partial;
  const stale = !!res.stale;
  const seq = res.seq || 0;
  const rawTelemetry = res.rugTelemetry || null;
  // Other enabled chains the same token has pools on; only this chain's pools are listed.
  const otherChains = Array.isArray(res.otherChains)
    ? res.otherChains.map((c) => normalizeChainSlug(c)).filter((c) => !!c && c !== chain)
    : [];

  if (!allPairs || allPairs.length === 0) {
    const resolvedMc = marketCap ?? rawTelemetry?.fdvUsd ?? null;
    const hasTokenEvidence = !!(
      rawTelemetry?.mintMeta?.exists ||
      rawTelemetry?.security?.checked ||
      rawTelemetry?.holders != null ||
      rawTelemetry?.fdvUsd != null ||
      marketCap != null
    );
    const rugCheck = hasTokenEvidence
      ? evaluateTokenRugRisk({ ...(rawTelemetry || {}), chain, mint: tokenAddress, address: tokenAddress, fdvUsd: resolvedMc })
      : null;
    return {
      chain, tokenAddress, tokenSymbol, tokenName,
      pools: [], benchmarkPrice: null, marketCap: resolvedMc, rugCheck, partial, stale, seq, otherChains,
    };
  }

  // The background sends only shown pools. Kept as the guard normalizePair relies on: every pool here has a
  // supported venue type, and rejected pools (DAMM v1, Uniswap V2) never render
  const shownPairs = allPairs.filter((p) => isShownPool(p, chain));

  // Benchmark price and market cap are computed by the background (benchmark, src/bg/parse.js)
  const pools = shownPairs.map((p) => normalizePair(p, tokenAddress, benchmarkPrice, chain));
  const rugCheck = evaluateTokenRugRisk({
    ...(rawTelemetry || {}),
    chain,
    mint: tokenAddress,
    address: tokenAddress,
    fdvUsd: rawTelemetry?.fdvUsd ?? marketCap,
  });
  return {
    chain, tokenAddress, tokenSymbol, tokenName,
    pools, benchmarkPrice, marketCap, rugCheck, partial, stale, seq, otherChains,
  };
}

export async function fetchAllPools(addr, opts = {}) {
  const res = await fetchPoolsViaBackground(addr, opts);
  return normalizePoolsPayload(res);
}
