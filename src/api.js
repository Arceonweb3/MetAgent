/* ──────────────────────────────────────────────────────────────
   MetAgent — API & Data Normalization
   Solana address resolution, DexScreener/Meteora fetching,
   pool normalization, and filtering engine
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.isValidSolanaAddress = function(addr) {
  if (!addr || addr.length < 32 || addr.length > 44) return false;
  if (MetAgent.IGNORE_ADDRESSES && MetAgent.IGNORE_ADDRESSES.has(addr)) return false;
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(addr)) return false;
  if (!/[a-zA-Z]/.test(addr)) return false;
  return true;
};

// On DexScreener, /<chain>/<address> for a non-Solana chain: returns the chain id (e.g. "bsc"), else null.
// `href` defaults to the current page; scan() passes the Navigation API destination before the URL changes
MetAgent.detectOtherChain = function(href = window.location.href) {
  const loc = new URL(href);
  if (!loc.hostname.includes("dexscreener.com")) return null;
  const m = loc.pathname.match(/^\/([a-z0-9-]+)\/[A-Za-z0-9]{20,}/);
  return m && m[1] !== "solana" ? m[1] : null;
};

MetAgent.extractAddressesFromURL = function(href = window.location.href) {
  const loc = new URL(href);
  const url = loc.href;
  const hostname = loc.hostname;
  const pathname = loc.pathname;
  const addresses = new Set();
  const isValid = MetAgent.isValidSolanaAddress;

  if (hostname.includes("dexscreener.com")) {
    const match = pathname.match(/\/solana\/([A-Za-z0-9]{32,44})/);
    // DexScreener lowercases pair addresses in URLs, so the result can contain
    // characters outside base58 (l, o, i, 0). The background resolves the real address.
    if (match && !MetAgent.IGNORE_ADDRESSES?.has(match[1])) return [match[1]];
    // Only /solana/<address> counts; skip the URL fallback so other chains (/bsc/0x…) aren't scanned.
    return [];
  } else if (hostname.includes("birdeye.so")) {
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})/);
    const params = new URLSearchParams(loc.search);
    const chain = params.get("chain");
    if (match && (!chain || chain === "solana")) addresses.add(match[1]);
  } else if (hostname.includes("gmgn.ai")) {
    const match = pathname.match(/\/sol\/token\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("axiom.trade")) {
    const match = pathname.match(/\/t\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("bullx.io")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    const params = new URLSearchParams(loc.search);
    const chain = params.get("chainId");
    if (match && (!chain || chain === "1399811149")) addresses.add(match[1]);
  } else if (hostname.includes("photon-sol")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("pump.fun")) {
    // Only /<mint> or /coin(s)/<mint> are token pages. /profile/<wallet>, /board etc. are not,
    // and the generic URL scan below must not pick up the wallet address, so return early.
    const match = pathname.match(/^\/(?:coins?\/)?([A-Za-z0-9]{32,44})(?:\/|$)/);
    return match && isValid(match[1]) ? [match[1]] : [];
  } else if (hostname.includes("solscan.io")) {
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("defined.fi")) {
    const match = pathname.match(/\/sol\/.*?([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("raydium.io")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("fomo.family")) {
    // /tokens/solana/<mint>; the referral (?r=...) is ignored. Return early so the
    // generic URL scan can't pick up anything else.
    const match = pathname.match(/^\/tokens\/solana\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    return match && isValid(match[1]) ? [match[1]] : [];
  } else if (hostname.includes("titan.exchange")) {
    // /pro?type=1&<inputMint>-<outputMint>: the pair is a bare query key (no "=value"),
    // joined by "-" (base58 has no "-"). Take every valid address among keys, values and
    // their "-" parts; stable quote assets are dropped by the ignore list.
    for (const [k, v] of new URLSearchParams(loc.search)) {
      for (const part of `${k}-${v}`.split("-")) if (isValid(part)) addresses.add(part);
    }
    // Real tokens first: Titan keeps a quote asset (USDC) on one side, so [0] must be the other
    const quotes = MetAgent.TRUSTED_QUOTE_MINTS;
    return [...addresses].sort((a, b) => (quotes?.has(a) ? 1 : 0) - (quotes?.has(b) ? 1 : 0));
  } else if (hostname.includes("jup.ag")) {
    // Only the trading app (jup.ag, www.jup.ag) shows tokens. Other subdomains
    // (community., station., ...) have nothing to do with a token and must not
    // fall through to the generic URL scan below.
    if (hostname === "jup.ag" || hostname === "www.jup.ag") {
      const params = new URLSearchParams(loc.search);
      ["inputMint", "outputMint"].forEach((key) => {
        const val = params.get(key);
        if (val && isValid(val)) addresses.add(val);
      });
      // /swap/SOL-<mint> and /tokens/<mint>
      const swap = pathname.match(/^\/swap\/([^/-]+)-([^/-]+)/);
      if (swap) [swap[1], swap[2]].forEach((v) => { if (isValid(v)) addresses.add(v); });
      const tok = pathname.match(/^\/tokens\/([A-Za-z0-9]{32,44})/);
      if (tok && isValid(tok[1])) addresses.add(tok[1]);
    }
    return [...addresses].filter(isValid);
  }

  // Fallback: scan URL for base58 string
  if (addresses.size === 0) {
    const matches = url.match(MetAgent.SOL_ADDR_RE) || [];
    for (const m of matches) {
      if (isValid(m)) {
        addresses.add(m);
        break;
      }
    }
  }

  return [...addresses].filter(isValid);
};

/**
 * Infers whether the extracted URL address is guaranteed to be a token mint ("mint"),
 * guaranteed to be a DEX pair ("pair"), or ambiguous ("unknown").
 * Used to skip redundant Round-1 lookups and start Solana RPC mint checks at t=0ms.
 */
MetAgent.detectAddressKindFromURL = function(addr, href = window.location.href) {
  const loc = new URL(href);
  const hostname = loc.hostname;
  const pathname = loc.pathname;

  if (hostname.includes("dexscreener.com")) {
    if (/\/solana\/[A-Za-z0-9]{32,44}/.test(pathname)) {
      if (addr && !MetAgent.isBase58Address(addr)) {
        return "pair";
      }
    }
    return "unknown";
  }
  if (hostname.includes("birdeye.so") && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("gmgn.ai") && /\/sol\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("pump.fun")) return "mint";
  if (hostname.includes("solscan.io") && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("jup.ag")) return "mint";
  if (hostname.includes("fomo.family") || hostname.includes("titan.exchange")) return "mint";
  return "unknown";
};

MetAgent.fetchPoolsViaBackground = function(addr, opts = {}) {
  const api = MetAgent.extApi;

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error("Request timed out. Please try again."));
      }
    }, 10000);

    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const err = api.runtime.lastError;
      if (err) return reject(new Error(err.message));
      if (!res) return reject(new Error("No response from extension background"));
      if (!res.success) return reject(new Error(res.error || "Failed to fetch pools"));
      resolve(res.data);
    };

    try {
      const maybePromise = api.runtime.sendMessage(
        {
          type: "METAGENT_FETCH_POOLS",
          address: addr,
          addressKind: opts.addressKind || "unknown",
          fast: opts.fast !== false,
        },
        finish
      );
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise
          .then(finish)
          .catch((err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            }
          });
      }
    } catch (e) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(e);
      }
    }
  });
};

// MetAgent.isDammV1, MetAgent.classifyPoolType, and MetAgent.isTrustedQuotePool live in src/shared/pools.js

MetAgent.buildMeteoraUrl = function(pair) {
  const poolAddr = pair.pairAddress || pair.address;
  const type = MetAgent.classifyPoolType(pair) || pair.type;
  // DAMM v2 (CP-AMM) pools use the /dammv2/ route on Meteora dApp
  return MetAgent.meteoraPoolUrl(type === "DLMM" ? "DLMM" : "DAMM v2", poolAddr);
};

MetAgent.normalizePair = function(p, tokenMint, benchmarkPrice) {
  const poolType = MetAgent.classifyPoolType(p) || "DLMM";
  const isDlmm = poolType === "DLMM";
  const meteoraData = p._meteoraData || {};
  const baseFeePct = meteoraData.baseFeePct ?? (isDlmm ? 1.0 : 0.25);
  const fee24hUsd = meteoraData.fee24h != null
    ? parseFloat(meteoraData.fee24h)
    : ((p.volume?.h24 || 0) * baseFeePct / 100);

  // Safely parse TVL as numeric float; dust (< $0.001) counts as empty
  let tvl = parseFloat(meteoraData.tvl ?? p.liquidity?.usd ?? 0);
  if (isNaN(tvl) || tvl < 0.001) tvl = 0;

  // 24h Fee/TVL yield percentage (the exact Fee/24h yield rate, e.g. 28.3% or 27%)
  let fee24hPct = meteoraData.feeTvlRatio24h != null ? parseFloat(meteoraData.feeTvlRatio24h) : null;
  if ((fee24hPct == null || isNaN(fee24hPct)) && meteoraData.apr != null && meteoraData.apr > 0) {
    fee24hPct = parseFloat(meteoraData.apr);
  }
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
  let priceWarningText = "";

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
    const gapTxt = `${priceGapPct > 0 ? "+" : ""}${priceGapPct.toFixed(1)}%`;
    const benchTxt = `$${effectiveBenchmark < 0.01 ? effectiveBenchmark.toFixed(6) : effectiveBenchmark.toFixed(4)}`;
    if (priceWarning === "mild") {
      priceWarningText = `Pool price diverges by ${gapTxt} from market benchmark (${benchTxt}). Active bins may be displaced.`;
    } else if (priceWarning === "severe") {
      priceWarningText = `Critical price gap! Pool deviates by ${gapTxt} from market benchmark (${benchTxt}). Active liquidity bins depleted or out-of-range.`;
    }
  }

  const isTrustedQuote = MetAgent.isTrustedQuotePool(p, tokenMint);

  return {
    address: p.pairAddress,
    name: MetAgent.poolDisplayName(p),
    type: poolType,
    price: price,
    priceGapPct: priceGapPct,
    priceWarning: priceWarning,
    priceWarningText: priceWarningText,
    binStep: binStep,
    priceChange24h: p.priceChange?.h24 ?? null,
    volume24h: p.volume?.h24 || 0,
    tvl: tvl,
    fee24h: fee24hUsd,
    fee24hPct: fee24hPct,
    feeTierPct: baseFeePct,
    apr: aprAnnual,
    meteoraUrl: MetAgent.buildMeteoraUrl(p),
    baseToken: p.baseToken,
    quoteToken: p.quoteToken,
    isTrustedQuote: isTrustedQuote,
    marketCap: p.marketCap || p.fdv || null,
    fdv: p.fdv || p.marketCap || null,
    _tokenMint: tokenMint,
  };
};

MetAgent.normalizePoolsPayload = function(res) {
  if (!res) return null;
  const { tokenMint, allPairs } = res;
  // Symbol and name are resolved from the pairs by background.js (resolveAndFetchPools)
  const tokenSymbol = res.tokenSymbol || null;
  const tokenName = res.tokenName || null;
  const benchmarkPrice = res.benchmarkPrice || null;
  const marketCap = res.marketCap || null;
  const partial = !!res.partial;
  const phase = res.phase || 2;
  const stale = !!res.stale;
  const seq = res.seq || 0;
  const rawTelemetry = res.rugTelemetry || null;
  // Early Phase 1 (DexScreener only): the safety check hasn't run yet, so don't rate the token
  const rugPending = !!res.rugPending;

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
    return { tokenMint, tokenSymbol, tokenName, pools: [], benchmarkPrice: null, marketCap: resolvedMc, rugCheck, rugPending, partial, phase, stale, seq };
  }

  // STRICTLY FILTER: Only include valid Solana pairs that classify as DLMM or DAMM v2.
  // Exclude all DAMM v1 pairs and unverified pools.
  const meteoraPairs = allPairs.filter((p) => MetAgent.isSupportedMeteoraPair(p) && !!MetAgent.classifyPoolType(p));

  // Benchmark price and market cap are computed by background.js (resolveAndFetchPools)
  const pools = meteoraPairs.map((p) => MetAgent.normalizePair(p, tokenMint, benchmarkPrice));
  const rugCheck = rugPending ? null : MetAgent.evaluateTokenRugRisk({
    ...(rawTelemetry || {}),
    mint: tokenMint,
    fdvUsd: rawTelemetry?.fdvUsd ?? marketCap,
  });
  return { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap, rugCheck, rugPending, partial, phase, stale, seq };
};

MetAgent.fetchAllMeteoraPools = async function(addr, opts = {}) {
  const res = await MetAgent.fetchPoolsViaBackground(addr, opts);
  return MetAgent.normalizePoolsPayload(res);
};

MetAgent.getFilteredAndSortedPools = function() {
  const { filterState, cachedAllPools } = MetAgent.state;
  let list = [...cachedAllPools];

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

  // Filter for verified quote tokens (SOL, USDC, USDT, etc.) to filter out scam/unusual quote tokens
  if (filterState.onlyTrustedQuotes) {
    list = list.filter((p) => p.isTrustedQuote);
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
