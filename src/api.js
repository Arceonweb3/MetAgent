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
  if (addr.startsWith("0x")) return false;
  return true;
};

MetAgent.extractAddressesFromURL = function() {
  const url = window.location.href;
  const hostname = window.location.hostname;
  const pathname = window.location.pathname;
  const addresses = new Set();
  const isValid = MetAgent.isValidSolanaAddress;

  if (hostname.includes("dexscreener.com")) {
    const match = pathname.match(/\/solana\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("birdeye.so")) {
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})/);
    const params = new URLSearchParams(window.location.search);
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
    const params = new URLSearchParams(window.location.search);
    const chain = params.get("chainId");
    if (match && (!chain || chain === "1399811149")) addresses.add(match[1]);
  } else if (hostname.includes("photon-sol")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("pump.fun")) {
    const match = pathname.match(/\/(?:coin|coins)?\/?([A-Za-z0-9]{32,44})/i);
    if (match && isValid(match[1])) addresses.add(match[1]);
  } else if (hostname.includes("solscan.io")) {
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("defined.fi")) {
    const match = pathname.match(/\/sol\/.*?([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("raydium.io")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("jup.ag")) {
    const params = new URLSearchParams(window.location.search);
    ["inputMint", "outputMint"].forEach((key) => {
      const val = params.get(key);
      if (val && isValid(val)) addresses.add(val);
    });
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

MetAgent.fetchPoolsViaBackground = function(addr) {
  const api = MetAgent.extApi;
  if (!api) return Promise.reject(new Error("Browser extension API not available"));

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
      const err = api.runtime?.lastError;
      if (err) return reject(new Error(err.message));
      if (!res) return reject(new Error("No response from extension background"));
      if (!res.success) return reject(new Error(res.error || "Failed to fetch pools"));
      resolve(res.data);
    };

    try {
      const maybePromise = api.runtime.sendMessage(
        { type: "METAGENT_FETCH_POOLS", address: addr },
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

/**
 * Detects legacy DAMM v1 pools that must be completely excluded from the agent.
 * DexScreener uses "DYN" for DAMM v1 (Dynamic AMM), whereas DAMM v2 is "DYN2".
 */
MetAgent.isDammV1 = function(pair) {
  const labels = pair.labels || [];
  if (labels.includes("DYN") && !labels.includes("DYN2")) return true;
  if (labels.includes("DAMM") && !labels.includes("DAMM v2") && !labels.includes("DYN2")) return true;
  if (labels.includes("Dynamic AMM") || labels.includes("DAMM v1") || labels.includes("DYN1")) return true;
  return false;
};

/**
 * Classifies a Meteora pair strictly as "DLMM" or "DAMM v2".
 * Returns null if the pool is DAMM v1 or cannot be verified.
 */
MetAgent.classifyPoolType = function(pair) {
  if (MetAgent.isDammV1(pair)) return null;

  const labels = pair.labels || [];
  const dexId = (pair.dexId || "").toLowerCase();

  if (labels.includes("DLMM") || dexId === "dlmm" || dexId === "meteora_dlmm" || labels.includes("concentrated")) {
    return "DLMM";
  }
  if (labels.includes("DYN2") || labels.includes("DAMM v2") || labels.includes("CP-AMM")) {
    return "DAMM v2";
  }

  // Check background verification
  if (pair._meteoraData?.verifiedType === "DLMM" || pair._meteoraData?.isDlmm) {
    return "DLMM";
  }
  if (pair._meteoraData?.verifiedType === "DAMM v2" || pair._meteoraData?.isDammV2) {
    return "DAMM v2";
  }

  // Never fall back to DAMM v2 or DAMM without confirmation
  return null;
};

MetAgent.buildMeteoraUrl = function(pair) {
  const poolAddr = pair.pairAddress || pair.address;
  const type = MetAgent.classifyPoolType(pair) || pair.type;

  if (type === "DLMM") {
    return `https://app.meteora.ag/dlmm/${poolAddr}?referral_code=9AY32DUVFD`;
  }
  // DAMM v2 (CP-AMM) pools use the /dammv2/ route on Meteora dApp
  return `https://app.meteora.ag/dammv2/${poolAddr}`;
};

/**
 * Evaluates whether a pool's counter-asset (quote token) is an authentic,
 * trusted asset (SOL, USDC, USDT, or verified majors/stables) rather than
 * a scam or exotic/unusual token.
 */
MetAgent.isTrustedQuotePool = function(p, tokenMint) {
  if (!p) return false;
  const target = (tokenMint || p._tokenMint || "").toLowerCase();

  const baseToken = p.baseToken || {};
  const quoteToken = p.quoteToken || {};
  const baseAddr = baseToken.address || "";
  const quoteAddr = quoteToken.address || "";

  // Determine the counter-token in the pair (the non-target asset)
  let counterToken = null;
  if (target) {
    if (baseAddr.toLowerCase() === target) {
      counterToken = quoteToken;
    } else if (quoteAddr.toLowerCase() === target) {
      counterToken = baseToken;
    }
  }

  // Fallback if targetMint did not directly match either side
  if (!counterToken || !counterToken.address) {
    counterToken = quoteToken.address ? quoteToken : baseToken;
  }

  const isTrustedAddr = (addr) => {
    if (!addr) return false;
    if (MetAgent.TRUSTED_QUOTE_MINTS && MetAgent.TRUSTED_QUOTE_MINTS.has(addr)) return true;
    if (MetAgent.TRUSTED_QUOTE_MINTS_LOWER && MetAgent.TRUSTED_QUOTE_MINTS_LOWER.has(addr.toLowerCase())) return true;
    return false;
  };

  // Check counter-token address against authentic trusted quote mints
  if (counterToken?.address && isTrustedAddr(counterToken.address)) {
    return true;
  }

  // Fallback only if target token mint could not be determined: check if either side is trusted
  if (!target) {
    const otherToken = counterToken === quoteToken ? baseToken : quoteToken;
    if (otherToken?.address && isTrustedAddr(otherToken.address)) {
      return true;
    }
  }

  return false;
};

MetAgent.normalizePair = function(p, tokenMint, benchmarkPrice) {
  const poolType = MetAgent.classifyPoolType(p) || "DLMM";
  const isDlmm = poolType === "DLMM";
  const meteoraData = p._meteoraData || {};
  const baseFeePct = meteoraData.baseFeePct ?? (isDlmm ? 1.0 : 0.25);
  const fee24hUsd = meteoraData.fee24h != null
    ? parseFloat(meteoraData.fee24h)
    : ((p.volume?.h24 || 0) * baseFeePct / 100);

  // Safely parse TVL as numeric float
  let rawTvl = meteoraData.tvl ?? p.liquidity?.usd ?? 0;
  let tvl = parseFloat(rawTvl);
  if (isNaN(tvl) || tvl < 0) tvl = 0;
  if (tvl < 0.001) tvl = 0;

  // 24h Fee/TVL yield percentage (the exact Fee/24h yield rate, e.g. 28.3% or 27%)
  let fee24hPct = meteoraData.feeTvlRatio24h != null ? parseFloat(meteoraData.feeTvlRatio24h) : null;
  if ((fee24hPct == null || isNaN(fee24hPct)) && meteoraData.apr != null && meteoraData.apr > 0) {
    fee24hPct = parseFloat(meteoraData.apr);
  }
  if ((fee24hPct == null || isNaN(fee24hPct)) && tvl >= 1.0 && fee24hUsd > 0) {
    fee24hPct = (fee24hUsd / tvl) * 100;
  }

  // Annualized APR: (24h fee rate * 365)
  const aprAnnual = fee24hPct != null ? fee24hPct * 365 : null;
  const binStep = meteoraData.binStep ?? null;
  const price = p.priceUsd ? parseFloat(p.priceUsd) : null;

  // Detect price gap / dislocation vs token's market benchmark price
  let priceGapPct = null;
  let priceWarning = "none"; // "none" | "mild" | "severe"
  let priceWarningText = "";

  if (price != null && benchmarkPrice != null && benchmarkPrice > 0) {
    priceGapPct = ((price - benchmarkPrice) / benchmarkPrice) * 100;
    const absGap = Math.abs(priceGapPct);
    if (absGap >= 3.0 && absGap < 8.0) {
      priceWarning = "mild";
      priceWarningText = `Pool price diverges by ${priceGapPct > 0 ? "+" : ""}${priceGapPct.toFixed(1)}% from market benchmark ($${benchmarkPrice < 0.01 ? benchmarkPrice.toFixed(6) : benchmarkPrice.toFixed(4)}). Active bins may be displaced.`;
    } else if (absGap >= 8.0) {
      priceWarning = "severe";
      priceWarningText = `Severe price gap! Pool deviates by ${priceGapPct > 0 ? "+" : ""}${priceGapPct.toFixed(1)}% from market benchmark ($${benchmarkPrice < 0.01 ? benchmarkPrice.toFixed(6) : benchmarkPrice.toFixed(4)}). Active liquidity bins depleted or out-of-range.`;
    }
  }

  const isTrustedQuote = MetAgent.isTrustedQuotePool(p, tokenMint);

  return {
    address: p.pairAddress,
    name: `${p.baseToken?.symbol || "?"} / ${p.quoteToken?.symbol || "?"}`,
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
    url: p.url || `https://dexscreener.com/solana/${p.pairAddress}`,
    meteoraUrl: MetAgent.buildMeteoraUrl(p),
    baseToken: p.baseToken,
    quoteToken: p.quoteToken,
    isTrustedQuote: isTrustedQuote,
    marketCap: p.marketCap || p.fdv || null,
    fdv: p.fdv || p.marketCap || null,
    txns24h: p.txns?.h24 || null,
    _tokenMint: tokenMint,
  };
};

MetAgent.fetchAllMeteoraPools = async function(addr) {
  const res = await MetAgent.fetchPoolsViaBackground(addr);
  const { tokenMint, allPairs } = res;
  let tokenSymbol = res.tokenSymbol || allPairs?.[0]?.baseToken?.symbol || null;
  let tokenName = res.tokenName || allPairs?.[0]?.baseToken?.name || null;
  let benchmarkPrice = res.benchmarkPrice || null;
  let marketCap = res.marketCap || null;

  if (!allPairs || allPairs.length === 0) return { tokenMint, tokenSymbol, tokenName, pools: [], benchmarkPrice: null, marketCap: null };

  // STRICTLY FILTER: Only include valid Solana pairs that classify as DLMM or DAMM v2.
  // Exclude all DAMM v1 pairs and unverified pools.
  const meteoraPairs = allPairs.filter((p) => {
    if (p.chainId !== "solana") return false;
    const dexId = (p.dexId || "").toLowerCase();
    if (dexId !== "meteora" && dexId !== "dlmm" && dexId !== "meteora_dlmm") return false;
    if (MetAgent.isDammV1(p)) return false;
    const type = MetAgent.classifyPoolType(p);
    return type === "DLMM" || type === "DAMM v2";
  });

  // Fallback benchmark and market cap calculation if not already provided
  if ((!benchmarkPrice || !marketCap) && allPairs.length > 0) {
    const valid = allPairs.filter((p) => p.priceUsd && parseFloat(p.priceUsd) > 0);
    if (valid.length > 0) {
      valid.sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
      if (!benchmarkPrice) benchmarkPrice = parseFloat(valid[0].priceUsd);
      if (!marketCap) marketCap = valid[0].marketCap || valid[0].fdv || null;
    }
    if (!marketCap) {
      const anyWithMc = allPairs.find((p) => (p.marketCap != null && p.marketCap > 0) || (p.fdv != null && p.fdv > 0));
      if (anyWithMc) marketCap = anyWithMc.marketCap || anyWithMc.fdv || null;
    }
  }

  const pools = meteoraPairs.map((p) => MetAgent.normalizePair(p, tokenMint, benchmarkPrice));
  return { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap };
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
    list = list.filter((p) => (p.isTrustedQuote != null ? p.isTrustedQuote : MetAgent.isTrustedQuotePool(p, MetAgent.state.currentMint)));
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
