/* ──────────────────────────────────────────────────────────────
   MetAgent — Scan payload: ask the background, normalize the reply
   The background (src/bg/pools.js) fetches DexScreener, Meteora and
   the RPC; this turns its PoolsPayload into the pool objects the
   cards render (schema in CODEMAP.md).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.fetchPoolsViaBackground = async function(addr, opts = {}) {
  const res = await MetAgent.ask({
    type: MetAgent.MSG.FETCH_POOLS,
    address: addr,
    addressKind: opts.addressKind || "unknown",
    fast: opts.fast !== false,
  }, { timeoutMs: MetAgent.SCAN_REPLY_TIMEOUT_MS });
  if (!res) throw new Error("No response from extension background");
  if (!res.success) throw new Error(res.error || "Failed to fetch pools");
  return res.data;
};

// MetAgent.isDammV1, MetAgent.classifyPoolType, and MetAgent.isTrustedQuotePool live in src/shared/pools.js

MetAgent.normalizePair = function(p, tokenMint, benchmarkPrice) {
  // Only shown pools get here (normalizePoolsPayload filters with isShownPool), so the type is known
  const poolType = MetAgent.classifyPoolType(p);
  const meteoraData = p._meteoraData || {};
  // An unknown fee tier shows "—"; fees are only estimated from volume when the tier is known
  const baseFeePct = meteoraData.baseFeePct ?? null;
  const fee24hUsd = meteoraData.fee24h != null
    ? parseFloat(meteoraData.fee24h)
    : (baseFeePct != null ? (p.volume?.h24 || 0) * baseFeePct / 100 : null);

  // Safely parse TVL as numeric float; dust (< $0.001) counts as empty
  let tvl = parseFloat(meteoraData.tvl ?? p.liquidity?.usd ?? 0);
  if (isNaN(tvl) || tvl < 0.001) tvl = 0;

  // 24h Fee/TVL yield percentage (the exact Fee/24h yield rate, e.g. 28.3% or 27%)
  let fee24hPct = meteoraData.feeTvlRatio24h != null ? parseFloat(meteoraData.feeTvlRatio24h) : null;
  if ((fee24hPct == null || isNaN(fee24hPct)) && tvl >= 1.0 && fee24hUsd > 0) {
    fee24hPct = (fee24hUsd / tvl) * 100;
  }
  // Depleted / empty pools (TVL < $1.00 USD): fee/TVL yield is economically meaningless or blown up to millions %
  if (tvl < 1.0) {
    fee24hPct = null;
  }

  // Annualized APR: (24h fee rate * 365)
  const aprAnnual = fee24hPct != null ? fee24hPct * 365 : null;
  const binStep = meteoraData.binStep ?? null;
  const price = MetAgent.tokenUsdPrice(p, tokenMint);

  // Detect price gap / dislocation vs token's market benchmark price.
  // Reconciles Cloudflare cache lag during heavy influx when Meteora's live active-bin price
  // and Jupiter's live oracle agree AND DexScreener's own snapshot wasn't displaced.
  let priceGapPct = null;
  let priceWarning = "none"; // "none" | "mild" (warning) | "severe" (critical)

  let effectiveBenchmark = benchmarkPrice;
  if (
    price != null &&
    benchmarkPrice != null &&
    benchmarkPrice > 0 &&
    tvl >= 100 &&
    meteoraData.poolUsdPrice > 0 &&
    meteoraData.tokenOracleUsd > 0
  ) {
    const rawGap = ((price - benchmarkPrice) / benchmarkPrice) * 100;
    if (Math.abs(rawGap) > MetAgent.PRICE_GAP_WARN_PCT) {
      const oracleGap = ((meteoraData.poolUsdPrice - meteoraData.tokenOracleUsd) / meteoraData.tokenOracleUsd) * 100;
      const baseAddr = p?.baseToken?.address;
      // A pool built from the Meteora search has no DexScreener snapshot (its priceUsd is the pool's own price)
      const dsRaw = !p._fromMeteoraSearch &&
        (!tokenMint || !baseAddr || baseAddr.toLowerCase() === String(tokenMint).toLowerCase())
        ? parseFloat(p?.priceUsd)
        : NaN;
      const dsPrice = Number.isFinite(dsRaw) && dsRaw > 0 ? dsRaw : null;
      const dsGap = dsPrice != null ? ((dsPrice - benchmarkPrice) / benchmarkPrice) * 100 : null;

      if (
        Math.abs(oracleGap) <= MetAgent.PRICE_GAP_WARN_PCT &&
        (dsGap == null || Math.abs(dsGap) <= MetAgent.PRICE_GAP_WARN_PCT)
      ) {
        effectiveBenchmark = meteoraData.tokenOracleUsd;
      }
    }
  }

  if (price != null && effectiveBenchmark != null && effectiveBenchmark > 0) {
    priceGapPct = ((price - effectiveBenchmark) / effectiveBenchmark) * 100;
    priceWarning = MetAgent.priceGapLevel(priceGapPct);
  }

  const isTrustedQuote = MetAgent.isTrustedQuotePool(p, tokenMint);

  return {
    address: p.pairAddress,
    name: MetAgent.poolDisplayName(p),
    type: poolType,
    price: price,
    priceGapPct: priceGapPct,
    priceWarning: priceWarning,
    binStep: binStep,
    priceChange24h: p.priceChange?.h24 ?? null,
    volume24h: p.volume?.h24 || 0,
    tvl: tvl,
    fee24h: fee24hUsd,
    fee24hPct: fee24hPct,
    feeTierPct: baseFeePct,
    apr: aprAnnual,
    meteoraUrl: MetAgent.meteoraPoolUrl(poolType, p.pairAddress),
    baseToken: p.baseToken,
    isTrustedQuote: isTrustedQuote,
    awaitingDexListing: !!p._fromMeteoraSearch,
    _tokenMint: tokenMint,
  };
};

MetAgent.normalizePoolsPayload = function(res) {
  if (!res) return null;
  const { tokenMint, allPairs } = res;
  // Symbol and name are resolved from the pairs by the background (src/bg/pools.js)
  const tokenSymbol = res.tokenSymbol || null;
  const tokenName = res.tokenName || null;
  const benchmarkPrice = res.benchmarkPrice || null;
  const marketCap = res.marketCap || null;
  const partial = !!res.partial;
  const stale = !!res.stale;
  const seq = res.seq || 0;
  const rawTelemetry = res.rugTelemetry || null;

  if (!allPairs || allPairs.length === 0) {
    const resolvedMc = marketCap ?? rawTelemetry?.fdvUsd ?? null;
    const hasTokenEvidence = !!(
      rawTelemetry?.mintMeta?.exists ||
      rawTelemetry?.holders != null ||
      rawTelemetry?.fdvUsd != null ||
      marketCap != null
    );
    const rugCheck = hasTokenEvidence
      ? MetAgent.evaluateTokenRugRisk({ ...(rawTelemetry || {}), mint: tokenMint, fdvUsd: resolvedMc })
      : null;
    return { tokenMint, tokenSymbol, tokenName, pools: [], benchmarkPrice: null, marketCap: resolvedMc, rugCheck, partial, stale, seq };
  }

  // The background sends only shown pools. Kept as the guard normalizePair relies on: every pool here has a
  // type (DLMM or DAMM v2), and a pool MetAgent doesn't show (DAMM v1, rejected) never renders
  const meteoraPairs = allPairs.filter(MetAgent.isShownPool);

  // Benchmark price and market cap are computed by the background (MetAgent.bg.benchmark, src/bg/parse.js)
  const pools = meteoraPairs.map((p) => MetAgent.normalizePair(p, tokenMint, benchmarkPrice));
  const rugCheck = MetAgent.evaluateTokenRugRisk({
    ...(rawTelemetry || {}),
    mint: tokenMint,
    fdvUsd: rawTelemetry?.fdvUsd ?? marketCap,
  });
  return { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap, rugCheck, partial, stale, seq };
};

MetAgent.fetchAllMeteoraPools = async function(addr, opts = {}) {
  const res = await MetAgent.fetchPoolsViaBackground(addr, opts);
  return MetAgent.normalizePoolsPayload(res);
};
