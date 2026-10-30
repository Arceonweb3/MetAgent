/* ──────────────────────────────────────────────────────────────
   MetAgent — Background Script
   - Handles extension icon click to manually inject the widget.
   - Handles METAGENT_FETCH_POOLS messages to perform cross-origin
     API requests with extension host_permissions, completely
     bypassing strict page Content-Security-Policy (CSP) on sites
     like pump.fun.
   Compatible with both Firefox (browser.*) and Chrome (chrome.*).
   ────────────────────────────────────────────────────────────── */

// Cross-browser namespace
const api = typeof browser !== "undefined" ? browser : (typeof chrome !== "undefined" ? chrome : null);

// Shared pool & anti-rug helpers. Chrome's service worker imports them here; Firefox lists them in background.scripts.
if (typeof importScripts === "function") importScripts("src/shared/pools.js", "src/shared/rugcheck.js");
const M = self.MetAgent;

// Public Solana RPC rotation (PublicNode allows extension origins directly; mainnet-beta as fallback)
const SOLANA_RPC_URLS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
];

// In-memory TTL caches so 5s live polling never spams RPC or OHLCV endpoints
const MINT_SECURITY_TTL_MS = 5 * 60 * 1000;
const MINT_SECURITY_ERR_TTL_MS = 30 * 1000;
const mintSecurityCache = new Map(); // mint -> { data, expiresAt, promise }

const CANDLE_CV_TTL_MS = 60 * 1000;
const candleCvCache = new Map(); // poolAddr -> { cv, expiresAt, promise }

const POOL_DETAIL_TTL_MS = 4 * 1000;
const poolDetailCache = new Map(); // poolAddr -> { data, expiresAt }

function pruneExpired(cache) {
  const now = Date.now();
  for (const [k, v] of cache) {
    if (v.expiresAt && now > v.expiresAt) cache.delete(k);
  }
}

// Hosts that answered HTTP 429 are skipped until this time (ms timestamp)
const hostCooldownUntil = new Map();

/**
 * Fetch helper with timeout and 429 cooldown. Returns parsed JSON or null.
 * If `meta` is given, meta.failed is set when the request failed for a reason
 * other than "not found" (timeout, network error, 429, 5xx).
 */
async function fetchWithTimeout(url, ms = 8000, meta = null) {
  const host = new URL(url).host;
  if ((hostCooldownUntil.get(host) || 0) > Date.now()) {
    if (meta) meta.failed = true;
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get("Retry-After"), 10);
      hostCooldownUntil.set(host, Date.now() + (retryAfter > 0 ? retryAfter : 30) * 1000);
      console.warn(`[MetAgent Background] Rate limited by ${host}, pausing requests`);
    }
    if (!res.ok) {
      if (meta && (res.status === 429 || res.status >= 500)) meta.failed = true;
      return null;
    }
    return await res.json();
  } catch (e) {
    if (meta) meta.failed = true;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches parsed on-chain mint security metadata (freezeAuthority, mintAuthority, Token-2022 transfer fee)
 * via native Solana JSON-RPC `getAccountInfo` (`encoding: "jsonParsed"`), cached for 5 minutes.
 */
function fetchMintSecurityRpc(mint) {
  if (!M.isBase58Address(mint)) {
    return Promise.resolve({ exists: false, rpcFailed: false, freezeAuthority: null, mintAuthority: null, transferFeeBps: 0, transferFeePct: 0, isToken2022: false });
  }
  pruneExpired(mintSecurityCache);
  const hit = mintSecurityCache.get(mint);
  if (hit) return hit.promise || Promise.resolve(hit.data);

  const entry = { data: null, expiresAt: 0, promise: null };
  entry.promise = (async () => {
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getAccountInfo",
      params: [mint, { encoding: "jsonParsed" }],
    });

    for (const rpcUrl of SOLANA_RPC_URLS) {
      const host = new URL(rpcUrl).host;
      if ((hostCooldownUntil.get(host) || 0) > Date.now()) continue;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3200);
      try {
        const res = await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        });
        if (res.status === 429) {
          hostCooldownUntil.set(host, Date.now() + 30000);
          continue;
        }
        if (!res.ok) continue;
        const json = await res.json();
        if (json && json.result && "value" in json.result) {
          const parsed = M.parseMintAccountRpc(json.result.value);
          entry.data = { ...parsed, rpcFailed: false };
          entry.expiresAt = Date.now() + MINT_SECURITY_TTL_MS;
          entry.promise = null;
          return entry.data;
        }
      } catch {
        // Try next RPC endpoint
      } finally {
        clearTimeout(timer);
      }
    }

    entry.data = {
      exists: false,
      rpcFailed: true,
      freezeAuthority: null,
      mintAuthority: null,
      transferFeeBps: 0,
      transferFeePct: 0,
      isToken2022: false,
    };
    entry.expiresAt = Date.now() + MINT_SECURITY_ERR_TTL_MS;
    entry.promise = null;
    return entry.data;
  })();

  mintSecurityCache.set(mint, entry);
  return entry.promise;
}

/**
 * Fetches 4h of 5m OHLCV candles from Meteora Data API and computes volume CV (anti-wash-trading),
 * cached for 60 seconds per pool.
 */
function fetchPoolCandleVolCv(poolAddr, isDlmm = true) {
  if (!M.isBase58Address(poolAddr)) return Promise.resolve(null);
  pruneExpired(candleCvCache);
  const hit = candleCvCache.get(poolAddr);
  if (hit) return hit.promise || Promise.resolve(hit.cv);

  const entry = { cv: null, expiresAt: 0, promise: null };
  entry.promise = (async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const sub = isDlmm ? "dlmm" : "damm-v2";
    const url = `https://${sub}.datapi.meteora.ag/pools/${encodeURIComponent(poolAddr)}/ohlcv?timeframe=5m&start_time=${nowSec - 14400}&end_time=${nowSec}`;
    const data = await fetchWithTimeout(url, 3000);
    const cv = M.computeCandleVolCv(data?.data);
    entry.cv = cv;
    entry.expiresAt = Date.now() + CANDLE_CV_TTL_MS;
    entry.promise = null;
    return cv;
  })();

  candleCvCache.set(poolAddr, entry);
  return entry.promise;
}

/**
 * Extracts token-level Stage 1 signals (holders, FDV, earliest pool timestamp, freeze hint,
 * blacklist status, and primary pool for 5m OHLCV check) from Meteora Data API + DexScreener pairs.
 */
function extractDatapiRugSignals(tokenMint, dlmmList, dammList, allPairs) {
  const mintLower = String(tokenMint || "").toLowerCase();
  let holders = null;
  let fdvUsd = null;
  let freezeAuthorityDisabledHint = null;
  let earliestCreatedMs = null;
  let bestPoolAddr = null;
  let bestPoolIsDlmm = true;
  let bestPoolVol = -1;
  let matchedCount = 0;
  let blacklistedCount = 0;

  const inspectList = (list, isDlmm) => {
    if (!Array.isArray(list)) return;
    for (const p of list) {
      const matchX = p?.token_x?.address?.toLowerCase() === mintLower;
      const matchY = p?.token_y?.address?.toLowerCase() === mintLower;
      if (!matchX && !matchY) continue;
      matchedCount++;
      if (p.is_blacklisted === true) blacklistedCount++;

      const tok = matchX ? p.token_x : p.token_y;
      if (tok) {
        const h = Number(tok.holders);
        if (Number.isFinite(h) && h >= 0 && (holders == null || h > holders)) holders = h;
        const mc = Number(tok.market_cap);
        if (Number.isFinite(mc) && mc > 0 && (fdvUsd == null || mc > fdvUsd)) fdvUsd = mc;
        if (typeof tok.freeze_authority_disabled === "boolean") {
          if (tok.freeze_authority_disabled === false) freezeAuthorityDisabledHint = false;
          else if (freezeAuthorityDisabledHint == null) freezeAuthorityDisabledHint = true;
        }
      }

      const createdMs = M.normalizeEpochMs(p.created_at);
      if (createdMs != null && (earliestCreatedMs == null || createdMs < earliestCreatedMs)) {
        earliestCreatedMs = createdMs;
      }

      const vol24h = Number(p.volume?.["24h"]) || 0;
      if (M.isBase58Address(p.address) && vol24h > bestPoolVol) {
        bestPoolVol = vol24h;
        bestPoolAddr = p.address;
        bestPoolIsDlmm = isDlmm;
      }
    }
  };

  inspectList(dlmmList, true);
  inspectList(dammList, false);

  if (Array.isArray(allPairs)) {
    for (const p of allPairs) {
      const createdMs = M.normalizeEpochMs(p?.pairCreatedAt);
      if (createdMs != null && (earliestCreatedMs == null || createdMs < earliestCreatedMs)) {
        earliestCreatedMs = createdMs;
      }
    }
  }

  return {
    holders,
    fdvUsd,
    createdAtMs: earliestCreatedMs,
    freezeAuthorityDisabledHint,
    isBlacklistedPool: matchedCount > 0 && blacklistedCount === matchedCount,
    bestPoolAddr,
    bestPoolIsDlmm,
  };
}

// Convert a Meteora datapi pool object to the _meteoraData shape used by normalizePair
function meteoraDataFromDatapi(info, verifiedType, tokenMint = null) {
  const num = (v) => (v != null && !isNaN(parseFloat(v)) ? parseFloat(v) : null);
  const rawTvl = num(info.tvl);
  const { poolUsdPrice, tokenOracleUsd } = M.meteoraPoolUsdPrice
    ? M.meteoraPoolUsdPrice(info, tokenMint)
    : { poolUsdPrice: null, tokenOracleUsd: null };
  return {
    fee24h: num(info.fees?.["24h"]),
    feeTvlRatio24h: num(info.fee_tvl_ratio?.["24h"]),
    tvl: rawTvl != null ? (rawTvl < 0.001 ? 0 : rawTvl) : null,
    baseFeePct: num(info.pool_config?.base_fee_pct),
    binStep: info.pool_config?.bin_step ?? info.bin_step ?? null,
    apr: num(info.apr),
    poolUsdPrice,
    tokenOracleUsd,
    verifiedType: verifiedType,
    isDlmm: verifiedType === "DLMM",
    isDammV2: verifiedType === "DAMM v2",
    isExact: true,
  };
}

function estimateMeteoraFallback(p, isDlmm) {
  const poolType = isDlmm ? "DLMM" : "DAMM v2";
  const baseFeePct = p._meteoraData?.baseFeePct ?? (isDlmm ? 1.0 : 0.25);
  const vol = p.volume?.h24 || 0;
  const estFee = (vol * baseFeePct) / 100;
  const rawTvl = p._meteoraData?.tvl ?? p.liquidity?.usd ?? 0;
  const tvl = !isNaN(parseFloat(rawTvl)) ? Math.max(0, parseFloat(rawTvl)) : 0;
  const estFeeTvlRatio24h = tvl >= 1.0 ? (estFee / tvl) * 100 : null;
  return {
    fee24h: estFee,
    feeTvlRatio24h: estFeeTvlRatio24h,
    tvl: tvl,
    baseFeePct: baseFeePct,
    binStep: p._meteoraData?.binStep ?? (isDlmm ? 80 : null),
    apr: estFeeTvlRatio24h,
    verifiedType: poolType,
    isDlmm: isDlmm,
    isDammV2: !isDlmm,
    isExact: false,
  };
}

/**
 * Enrich Meteora pairs with exact 24h fee and APR data directly from
 * Meteora Data API (DLMM and DAMM v2 endpoints) in parallel.
 * Pairs already enriched from the datapi search results are skipped.
 * Sorts unenriched pools by 24h volume so top pools are prioritized and
 * queries DAMM v2 + DLMM in parallel for unlabeled pools.
 */
async function enrichMeteoraPools(pairs, tokenMint = null) {
  if (!pairs || pairs.length === 0) return;

  pruneExpired(poolDetailCache);

  const meteoraPairs = pairs
    .filter((p) => p.chainId === "solana" && M.isMeteoraDex(p.dexId) && !M.isDammV1(p) && !p._meteoraData?.isExact)
    .sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));

  const classifyLabels = (p) => {
    const t = M.classifyPoolType(p);
    return { isDlmm: t === "DLMM", isDammV2: t === "DAMM v2" };
  };

  // Apply zero-latency fallback estimation for low-volume overflow pools (#7+)
  for (const p of meteoraPairs.slice(6)) {
    const { isDlmm, isDammV2 } = classifyLabels(p);
    p._meteoraData = (isDlmm || isDammV2) ? estimateMeteoraFallback(p, isDlmm) : { isRejected: true };
  }

  // Fetch exact pool details for up to 6 highest-volume unenriched Meteora pools concurrently
  await Promise.allSettled(
    meteoraPairs.slice(0, 6).map(async (p) => {
      const rawAddr = p.pairAddress || "";
      const cacheKey = `${rawAddr}:${(tokenMint || "").toLowerCase()}`;
      const cached = poolDetailCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        p._meteoraData = { ...cached.data };
        return;
      }

      const { isDlmm, isDammV2 } = classifyLabels(p);
      const addr = encodeURIComponent(rawAddr);

      let info = null;
      let verifiedType = null;

      if (isDlmm) {
        info = await fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${addr}`, 2500);
        if (info) verifiedType = "DLMM";
      } else if (isDammV2) {
        info = await fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${addr}`, 2500);
        if (info) verifiedType = "DAMM v2";
      } else {
        // Unlabeled pool: query DAMM v2 and DLMM in parallel instead of sequentially
        const [dammInfo, dlmmInfo] = await Promise.all([
          fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${addr}`, 2200),
          fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${addr}`, 2200),
        ]);
        if (dammInfo) {
          info = dammInfo;
          verifiedType = "DAMM v2";
        } else if (dlmmInfo) {
          info = dlmmInfo;
          verifiedType = "DLMM";
        }
      }

      if (info && verifiedType) {
        const exact = meteoraDataFromDatapi(info, verifiedType, tokenMint);
        p._meteoraData = exact;
        if (exact.tvl != null) {
          p.liquidity = { ...(p.liquidity || {}), usd: exact.tvl };
        }
        if (poolDetailCache.size > 120) {
          poolDetailCache.delete(poolDetailCache.keys().next().value);
        }
        poolDetailCache.set(cacheKey, { data: exact, expiresAt: Date.now() + POOL_DETAIL_TTL_MS });
      } else if (isDlmm || isDammV2) {
        p._meteoraData = estimateMeteoraFallback(p, isDlmm);
      } else {
        p._meteoraData = { isRejected: true };
      }
    })
  );
}

// Remembered between scans so polling skips the "is this a pair address?" request
const mintAddrs = new Set();
const pairToMint = new Map();

function extractTargetMintFromPairData(pairData) {
  const pair = pairData?.pair || (pairData?.pairs && pairData.pairs[0]) || null;
  if (!pair) return { pair: null, mint: null };
  const baseAddr = (pair.baseToken?.address || "").toLowerCase();
  const quoteAddr = (pair.quoteToken?.address || "").toLowerCase();
  const isBaseQuote = M.TRUSTED_QUOTE_MINTS_LOWER
    ? M.TRUSTED_QUOTE_MINTS_LOWER.has(baseAddr)
    : (baseAddr === "so11111111111111111111111111111111111111112" || baseAddr === "11111111111111111111111111111111");
  const isQuoteQuote = M.TRUSTED_QUOTE_MINTS_LOWER
    ? M.TRUSTED_QUOTE_MINTS_LOWER.has(quoteAddr)
    : false;

  // If baseToken is a standard quote asset (SOL, USDC, USDT) and quoteToken is not, target the quoteToken
  const targetToken = (isBaseQuote && !isQuoteQuote && pair.quoteToken?.address)
    ? pair.quoteToken
    : pair.baseToken;
  const mint = M.isBase58Address(targetToken?.address) ? targetToken.address : null;
  return { pair, mint };
}

/**
 * Resolves address from URL (either token mint or pair address),
 * fires Round 1 (DexScreener + Meteora Data API + Solana RPC mint check) in parallel,
 * optionally emits Phase 1 immediately via `onPhase1` (~180-240ms), and completes Phase 2
 * (leftover pool detail enrichment + 5m OHLCV wash-trade CV).
 */
async function resolveAndFetchPools(addr, { addressKind = "unknown", onPhase1 = null } = {}) {
  const meta = { failed: false };
  let tokenMint = addr;
  let allPairs = [];
  let dlmmRes = null;
  let dammV2Res = null;
  let mintMeta = null;

  const DS = "https://api.dexscreener.com/latest/dex";
  const meteoraSearch = (mint) => Promise.all([
    fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${mint}&page_size=10`, 3000, meta),
    fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${mint}&page_size=10`, 3000, meta)
  ]);
  const pairsOf = (data) => (data && Array.isArray(data.pairs) && data.pairs.length > 0 ? data.pairs : []);
  const fetchByKnownMint = async (mint, fallbackPair = null) => {
    const [tokenData, [d, m], mm] = await Promise.all([
      fetchWithTimeout(`${DS}/tokens/${mint}`, 6000, meta),
      meteoraSearch(mint),
      M.isBase58Address(mint) ? fetchMintSecurityRpc(mint) : Promise.resolve(null),
    ]);
    dlmmRes = d;
    dammV2Res = m;
    mintMeta = mm;
    allPairs = pairsOf(tokenData);
    if (allPairs.length === 0 && fallbackPair) allPairs = [fallbackPair];
  };

  const knownMint = mintAddrs.has(addr);
  const knownPairMint = pairToMint.get(addr);

  if (addressKind === "pair" && !knownPairMint && !knownMint) {
    // Lowercased DexScreener pair URL: resolve pair -> mint first, then fan out all 3 token queries in parallel
    const pairData = await fetchWithTimeout(`${DS}/pairs/solana/${addr}`, 6000, meta);
    const { pair, mint: resolvedMint } = extractTargetMintFromPairData(pairData);
    if (resolvedMint) {
      tokenMint = resolvedMint;
      pairToMint.set(addr, tokenMint);
      await fetchByKnownMint(tokenMint, pair);
    }
  } else if (knownMint || knownPairMint || addressKind === "mint") {
    // Known mint or guaranteed mint URL: fire DexScreener /tokens, Meteora search, and Solana RPC at t=0ms
    const guessMint = knownPairMint || addr;
    tokenMint = guessMint;
    await fetchByKnownMint(guessMint);

    const hasAnyPool = allPairs.length > 0 || (dlmmRes?.data?.length > 0) || (dammV2Res?.data?.length > 0);
    if (hasAnyPool || mintMeta?.exists) {
      if (!knownPairMint) mintAddrs.add(addr);
    } else if (!knownMint && !knownPairMint) {
      // Safety fallback in case a pair address appeared in a /token/-style URL
      const pairData = await fetchWithTimeout(`${DS}/pairs/solana/${addr}`, 5000, meta);
      const { pair, mint: resolvedMint } = extractTargetMintFromPairData(pairData);
      if (resolvedMint && resolvedMint !== guessMint) {
        tokenMint = resolvedMint;
        pairToMint.set(addr, tokenMint);
        await fetchByKnownMint(tokenMint, pair);
      }
    }
  } else {
    // Ambiguous base58 URL: fire /tokens, /pairs/solana, Meteora search, and Solana RPC all at t=0ms
    const [tokenData, pairData, [d, m], mm] = await Promise.all([
      fetchWithTimeout(`${DS}/tokens/${addr}`, 6000, meta),
      fetchWithTimeout(`${DS}/pairs/solana/${addr}`, 6000, meta),
      meteoraSearch(addr),
      M.isBase58Address(addr) ? fetchMintSecurityRpc(addr) : Promise.resolve(null),
    ]);
    dlmmRes = d;
    dammV2Res = m;
    mintMeta = mm;
    allPairs = pairsOf(tokenData);

    if (allPairs.length > 0) {
      mintAddrs.add(addr);
    } else if (pairData) {
      const { pair, mint: resolvedMint } = extractTargetMintFromPairData(pairData);
      if (resolvedMint) {
        tokenMint = resolvedMint;
        pairToMint.set(addr, tokenMint);
        if (resolvedMint !== addr) {
          await fetchByKnownMint(tokenMint, pair);
        } else if (allPairs.length === 0 && pair) {
          allPairs = [pair];
        }
      }
    }
  }

  const mintLower = tokenMint.toLowerCase();
  const addDirectPools = (resData, isDlmm) => {
    if (!resData || !Array.isArray(resData.data)) return;
    const poolType = isDlmm ? "DLMM" : "DAMM v2";
    for (const mPool of resData.data) {
      const matchX = mPool.token_x?.address?.toLowerCase() === mintLower;
      const matchY = mPool.token_y?.address?.toLowerCase() === mintLower;
      if (!(matchX || matchY) || !M.isBase58Address(mPool.address)) continue;

      const existing = allPairs.find((p) => p.pairAddress === mPool.address);
      if (existing) {
        if (M.isMeteoraDex(existing.dexId) && !M.isDammV1(existing)) {
          const exactData = meteoraDataFromDatapi(mPool, poolType, tokenMint);
          existing._meteoraData = exactData;
          if (exactData.tvl != null) {
            existing.liquidity = { ...(existing.liquidity || {}), usd: exactData.tvl };
          }
        }
        continue;
      }

      const base = matchY ? mPool.token_y : mPool.token_x;
      const quote = matchY ? mPool.token_x : mPool.token_y;
      const data = meteoraDataFromDatapi(mPool, poolType, tokenMint);
      const rawTvl = mPool.tvl != null ? parseFloat(mPool.tvl) || 0 : 0;
      const bestDirectUsd = data.poolUsdPrice ?? (parseFloat(base?.price) > 0 ? parseFloat(base.price) : null);

      allPairs.push({
        chainId: "solana",
        dexId: isDlmm ? "dlmm" : "meteora",
        pairAddress: mPool.address,
        labels: isDlmm ? ["DLMM"] : ["DAMM v2", "DYN2"],
        baseToken: { address: base?.address, name: base?.name, symbol: base?.symbol },
        quoteToken: { address: quote?.address, name: quote?.name, symbol: quote?.symbol },
        priceUsd: bestDirectUsd != null ? String(bestDirectUsd) : null,
        volume: { h24: mPool.volume?.["24h"] || 0 },
        liquidity: { usd: rawTvl },
        marketCap: base?.market_cap || null,
        _tokenMint: tokenMint,
        _meteoraData: {
          ...data,
          fee24h: data.fee24h ?? 0,
          tvl: rawTvl,
          baseFeePct: data.baseFeePct ?? (isDlmm ? 1.0 : 0.25),
          binStep: data.binStep ?? (isDlmm ? 80 : null),
        }
      });
    }
  };

  addDirectPools(dlmmRes, true);
  addDirectPools(dammV2Res, false);

  // Computes benchmark price & market cap across liquid Solana pairs using a
  // liquidity+volume weighted median across all valid trading markets (including
  // PumpSwap, pump.fun custom pairs, Raydium, and Meteora).
  const computeBenchmarkPriceAndMc = (pairsList) => {
    let bench = null;
    let mc = null;
    if (!pairsList || pairsList.length === 0) return { benchmarkPrice: null, marketCap: null };

    const getTvl = (p) => Math.max(parseFloat(p?._meteoraData?.tvl) || 0, parseFloat(p?.liquidity?.usd) || 0);

    // Derive SOL price in USD from any active SOL pair if available
    let solPrice = null;
    for (const p of pairsList) {
      const q = (p?.quoteToken?.address || "").toLowerCase();
      if (q === "so11111111111111111111111111111111111111112" || q === "11111111111111111111111111111111") {
        const pusd = parseFloat(p.priceUsd);
        const pnat = parseFloat(p.priceNative);
        if (Number.isFinite(pusd) && pusd > 0 && Number.isFinite(pnat) && pnat > 0) {
          solPrice = pusd / pnat;
          break;
        }
      }
    }

    const scored = [];
    for (const p of pairsList) {
      const px = M.tokenUsdPrice(p, tokenMint, solPrice);
      if (px == null || px <= 0) continue;
      const tvl = getTvl(p);
      const vol = Math.max(0, parseFloat(p?.volume?.h24) || 0);
      // Skip dead/graduated pumpfun bonding curves with no liquidity or activity
      const isDeadCurve = (p?.dexId || "").toLowerCase() === "pumpfun" && tvl < 50 && vol < 100;
      if (isDeadCurve) continue;

      scored.push({
        pair: p,
        price: px,
        tvl,
        vol,
        weight: Math.sqrt(Math.max(tvl, 1) * Math.max(vol, 100)),
      });
    }

    if (scored.length > 0) {
      // Prioritize pools with meaningful economic depth (TVL >= $500 or 24h Vol >= $1,000),
      // falling back to active pools (TVL >= $50 or 24h Vol >= $100), then all scored pools.
      // This includes all valid trading markets (PumpSwap, pump.fun custom pairs, Raydium, Meteora)
      // and lets actual liquidity and volume establish the true token benchmark price.
      const tier1 = scored.filter((s) => s.tvl >= 500 || s.vol >= 1000);
      const tier2 = scored.filter((s) => s.tvl >= 50 || s.vol >= 100);
      const poolSet = tier1.length > 0 ? tier1 : (tier2.length > 0 ? tier2 : scored);

      poolSet.sort((a, b) => b.weight - a.weight);
      const top = poolSet.slice(0, 5);
      const totalWeight = top.reduce((acc, s) => acc + s.weight, 0);
      const byPrice = [...top].sort((a, b) => a.price - b.price);
      let cum = 0;
      for (const s of byPrice) {
        cum += s.weight;
        if (cum >= totalWeight * 0.5) {
          bench = s.price;
          break;
        }
      }
      if (bench == null) bench = top[0].price;
      mc = top[0].pair.marketCap || top[0].pair.fdv || null;
    }

    if (!mc) {
      const anyWithMc = pairsList.find((p) => (p.marketCap != null && p.marketCap > 0) || (p.fdv != null && p.fdv > 0));
      if (anyWithMc) mc = anyWithMc.marketCap || anyWithMc.fdv || null;
    }
    return { benchmarkPrice: bench, marketCap: mc };
  };

  let { benchmarkPrice, marketCap } = computeBenchmarkPriceAndMc(allPairs);

  // Extract token symbol and name from pairs if available
  let tokenSymbol = null;
  let tokenName = null;
  if (allPairs.length > 0) {
    for (const p of allPairs) {
      if (p.baseToken?.address?.toLowerCase() === mintLower) {
        tokenSymbol = p.baseToken.symbol || tokenSymbol;
        tokenName = p.baseToken.name || tokenName;
      } else if (p.quoteToken?.address?.toLowerCase() === mintLower) {
        tokenSymbol = p.quoteToken.symbol || tokenSymbol;
        tokenName = p.quoteToken.name || tokenName;
      }
      if (tokenSymbol && tokenName) break;
    }
    if (!tokenSymbol && allPairs[0]?.baseToken?.symbol) {
      tokenSymbol = allPairs[0].baseToken.symbol;
      tokenName = allPairs[0].baseToken.name || tokenName;
    }
  }

  const datapiSignals = extractDatapiRugSignals(tokenMint, dlmmRes?.data, dammV2Res?.data, allPairs);

  // Ensure mintMeta is resolved if tokenMint was discovered without RPC above
  if (!mintMeta && M.isBase58Address(tokenMint)) {
    mintMeta = await fetchMintSecurityRpc(tokenMint);
  }

  const buildPayload = (pairsList, volCvVal, phase) => ({
    tokenMint,
    tokenSymbol,
    tokenName,
    allPairs: pairsList,
    benchmarkPrice,
    marketCap,
    rugTelemetry: {
      mintMeta,
      holders: datapiSignals.holders,
      fdvUsd: datapiSignals.fdvUsd ?? marketCap,
      createdAtMs: datapiSignals.createdAtMs,
      freezeAuthorityDisabledHint: datapiSignals.freezeAuthorityDisabledHint,
      isBlacklistedPool: datapiSignals.isBlacklistedPool,
      volCv5m: volCvVal ?? null,
    },
    partial: meta.failed,
    phase,
  });

  // Check whether 5m OHLCV CV is already warm in memory and whether extra pool enrichment is needed
  const cvHit = datapiSignals.bestPoolAddr ? candleCvCache.get(datapiSignals.bestPoolAddr) : null;
  const syncVolCv = (cvHit && cvHit.expiresAt > Date.now() && !cvHit.promise) ? cvHit.cv : undefined;
  const needsEnrich = allPairs.some(
    (p) => p.chainId === "solana" && M.isMeteoraDex(p.dexId) && !M.isDammV1(p) && !p._meteoraData?.isExact
  );
  const phase2Needed = needsEnrich || (!!datapiSignals.bestPoolAddr && syncVolCv === undefined);

  if (onPhase1 && phase2Needed) {
    const isConfirmedMeteora = (p) => p.chainId === "solana" && M.isMeteoraDex(p.dexId) && !!M.classifyPoolType(p);
    const hasConfirmedPool = allPairs.some(isConfirmedMeteora);
    const hasUnlabeledMeteora = allPairs.some(
      (p) => p.chainId === "solana" && M.isMeteoraDex(p.dexId) && !M.isDammV1(p) && !isConfirmedMeteora(p)
    );

    // Emit Phase 1 right away unless the ONLY Meteora pools are unlabeled (avoids flashing "No pools" before Phase 2 verifies them)
    if (hasConfirmedPool || !hasUnlabeledMeteora) {
      const phase1Pairs = allPairs
        .filter((p) => !(p.chainId === "solana" && M.isMeteoraDex(p.dexId) && M.isDammV1(p)))
        .map((p) => ({ ...p, _meteoraData: p._meteoraData ? { ...p._meteoraData } : undefined }));
      try {
        onPhase1(buildPayload(phase1Pairs, syncVolCv ?? null, 1));
      } catch (e) {
        console.warn("[MetAgent Background] Phase 1 callback error:", e.message);
      }
    }
  }

  // Phase 2: enrich remaining Meteora pools + fetch 5m OHLCV wash-trade CV in parallel
  const [, volCv5m] = await Promise.all([
    needsEnrich
      ? enrichMeteoraPools(allPairs, tokenMint).catch((e) => console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message))
      : Promise.resolve(),
    datapiSignals.bestPoolAddr
      ? (syncVolCv !== undefined ? Promise.resolve(syncVolCv) : fetchPoolCandleVolCv(datapiSignals.bestPoolAddr, datapiSignals.bestPoolIsDlmm))
      : Promise.resolve(null),
  ]);

  // Filter out DAMM v1 and rejected pools from allPairs before returning Phase 2
  const finalPairs = allPairs.filter((p) => {
    if (p.chainId === "solana" && M.isMeteoraDex(p.dexId)) {
      if (M.isDammV1(p) || p._meteoraData?.isRejected) return false;
    }
    return true;
  });

  if (needsEnrich) {
    ({ benchmarkPrice, marketCap } = computeBenchmarkPriceAndMc(finalPairs));
  }

  return buildPayload(finalPairs, volCv5m, 2);
}

// Short-lived deduplication cache (1.2s for 1.5s live auto-poll) + Stale-While-Revalidate cache (60s)
const POOL_CACHE_TTL_MS = 1200;
const poolCache = new Map(); // addr -> { promise, settledAt, data, phase1Data, phase1Listeners }

const SWR_CACHE_TTL_MS = 60 * 1000;
const SWR_MAX_ENTRIES = 25;
const swrPoolCache = new Map(); // addrOrMint -> { data, savedAt }

function saveSwrEntry(key, data) {
  if (!key || !data || data.partial) return;
  swrPoolCache.delete(key);
  if (swrPoolCache.size >= SWR_MAX_ENTRIES) {
    swrPoolCache.delete(swrPoolCache.keys().next().value);
  }
  swrPoolCache.set(key, { data, savedAt: Date.now() });
}

function getSwrEntry(key) {
  if (!key) return null;
  const hit = swrPoolCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.savedAt > SWR_CACHE_TTL_MS) {
    swrPoolCache.delete(key);
    return null;
  }
  return hit;
}

function getPoolsCached(addr, { addressKind = "unknown", onPhase1 = null, forceRefresh = false } = {}) {
  const now = Date.now();
  for (const [key, entry] of poolCache) {
    if (entry.settledAt && now - entry.settledAt > POOL_CACHE_TTL_MS) poolCache.delete(key);
  }
  if (!forceRefresh) {
    const hit = poolCache.get(addr);
    if (hit) {
      if (onPhase1 && !hit.settledAt) {
        if (hit.phase1Data) {
          try { onPhase1(hit.phase1Data); } catch {}
        } else {
          hit.phase1Listeners.push(onPhase1);
        }
      }
      return hit.promise;
    }
  }

  const entry = {
    promise: null,
    settledAt: 0,
    data: null,
    phase1Data: null,
    phase1Listeners: onPhase1 ? [onPhase1] : [],
  };

  entry.promise = resolveAndFetchPools(addr, {
    addressKind,
    onPhase1: (p1) => {
      entry.phase1Data = p1;
      const listeners = entry.phase1Listeners.splice(0);
      for (const fn of listeners) {
        try { fn(p1); } catch {}
      }
    },
  }).then(
    (data) => {
      entry.settledAt = Date.now();
      entry.data = data;
      entry.phase1Listeners = [];
      // Don't keep incomplete results around: the next poll should retry
      if (data.partial) {
        poolCache.delete(addr);
      } else {
        saveSwrEntry(addr, data);
        if (data.tokenMint && data.tokenMint !== addr) {
          saveSwrEntry(data.tokenMint, data);
        }
      }
      return data;
    },
    (err) => {
      poolCache.delete(addr);
      throw err;
    }
  );
  poolCache.set(addr, entry);
  return entry.promise;
}

function broadcastToTabs(msg) {
  if (!api.tabs) return;
  api.tabs.query({}).then((tabs) => {
    for (const t of tabs) api.tabs.sendMessage(t.id, msg).catch(() => {});
  }).catch(() => {});
}

function pushEnrichedToTab(sender, requestedAddr, data) {
  if (!data) return;
  const payload = { action: "metagent_pools_enriched", requestedAddr, data };
  const tabId = sender?.tab?.id;
  if (tabId && api?.tabs?.sendMessage) {
    api.tabs.sendMessage(tabId, payload).catch(() => {});
  } else {
    broadcastToTabs(payload);
  }
}

// Sends a legacy-Markdown Telegram message with optional InlineKeyboardMarkup.
// Resolves to Telegram's JSON reply ({ ok, description }).
async function sendTelegram(token, chatId, text, replyMarkup = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const payload = {
      chat_id: chatId,
      text,
      parse_mode: "Markdown",
      disable_web_page_preview: true,
    };
    if (replyMarkup) payload.reply_markup = replyMarkup;
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Unified runtime message listener for content script requests
api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const action = msg.type || msg.action;

  if (action === "METAGENT_PING") {
    sendResponse({ alive: true });
    return false;
  }

  if (action === "get_tab_id") {
    sendResponse({ tabId: sender.tab?.id });
    return false;
  }

  if (action === "check_now") {
    checkNotifications();
    return false;
  }

  if (action === "METAGENT_FETCH_POOLS") {
    const addr = msg.address;
    if (!M.isAddressLike(addr)) {
      console.warn("[MetAgent Background] Rejected address:", JSON.stringify(addr), "from", sender.tab?.url || sender.url);
      sendResponse({ success: false, error: "Invalid token address" });
      return false;
    }

    const addressKind = typeof msg.addressKind === "string" ? msg.addressKind : "unknown";
    const fast = msg.fast !== false;
    const bypassSwr = !!msg.bypassSwr;

    // 1. Instant Stale-While-Revalidate (<2ms) for recently scanned tokens when not forcing a manual refresh
    if (fast && !bypassSwr) {
      const freshInFlight = poolCache.get(addr);
      const isFreshSettled = freshInFlight?.settledAt && (Date.now() - freshInFlight.settledAt <= POOL_CACHE_TTL_MS) && freshInFlight.data;
      if (isFreshSettled) {
        sendResponse({ success: true, data: freshInFlight.data });
        return false;
      }
      const swrHit = getSwrEntry(addr) || (pairToMint.get(addr) ? getSwrEntry(pairToMint.get(addr)) : null);
      if (swrHit) {
        sendResponse({ success: true, data: { ...swrHit.data, stale: true } });
        getPoolsCached(addr, { addressKind })
          .then((freshData) => pushEnrichedToTab(sender, addr, freshData))
          .catch(() => {});
        return false;
      }
    }

    // 2. Atomic mode (silent 5s background auto-polls)
    if (!fast) {
      getPoolsCached(addr, { addressKind, forceRefresh: bypassSwr })
        .then((data) => sendResponse({ success: true, data }))
        .catch((err) => {
          console.error("[MetAgent Background] Error resolving pools:", err);
          sendResponse({ success: false, error: err.message || "Failed to fetch pools" });
        });
      return true;
    }

    // 3. Fast Two-Phase Progressive mode: reply on Phase 1 (~180-240ms), stream Phase 2 asynchronously
    let responded = false;
    getPoolsCached(addr, {
      addressKind,
      forceRefresh: bypassSwr,
      onPhase1: (phase1Data) => {
        if (!responded) {
          responded = true;
          sendResponse({ success: true, data: phase1Data });
        }
      },
    })
      .then((fullData) => {
        if (!responded) {
          responded = true;
          sendResponse({ success: true, data: fullData });
        } else {
          pushEnrichedToTab(sender, addr, fullData);
        }
      })
      .catch((err) => {
        console.error("[MetAgent Background] Error resolving pools:", err);
        if (!responded) {
          responded = true;
          sendResponse({ success: false, error: err.message || "Failed to fetch pools" });
        }
      });
    return true; // Keep message channel open for async sendResponse
  }

  if (action === "test_telegram_notification") {
    const tgToken = typeof msg.tgToken === "string" ? msg.tgToken.trim() : "";
    const tgChat = typeof msg.tgChat === "string" ? msg.tgChat.trim() : "";

    if (tgToken && tgChat) {
      // Auto-persist valid tested credentials so user never loses them
      const creds = { metagent_tg_token: tgToken, metagent_tg_chat_id: tgChat, metagent_tg_enabled: true };
      api.storage.sync?.set(creds).catch((e) => console.warn("[MetAgent] Sync storage unavailable:", e.message));
      api.storage.local?.set(creds);

      const tgMsg = `✅ *MetAgent test alert*\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.`;
      const testReplyMarkup = {
        inline_keyboard: [[{ text: "Trade on Meteora", url: "https://app.meteora.ag" }]],
      };
      sendTelegram(tgToken, tgChat, tgMsg, testReplyMarkup)
        .then((data) => {
          broadcastToTabs(data.ok
            ? { action: "metagent_tg_success" }
            : { action: "metagent_tg_error", error: data.description || "Unknown Telegram Error" });
        })
        .catch((e) => broadcastToTabs({ action: "metagent_tg_error", error: e.message }));
    }
    return false;
  }
});

// When the extension icon is clicked, inject the content script
// into the current tab if it isn't already running on a matched site.
api.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;

  try {
    // Try to send a ping — if the content script is alive it will respond
    await api.tabs.sendMessage(tab.id, { type: "METAGENT_PING" });
  } catch {
    // Content script not injected yet — inject manually
    try {
      // Same files and order as the manifest's content script, so there is only one list to maintain
      const { css = [], js = [] } = api.runtime.getManifest().content_scripts[0];
      await api.scripting.insertCSS({ target: { tabId: tab.id }, files: css });
      await api.scripting.executeScript({ target: { tabId: tab.id }, files: js });
    } catch (e) {
      console.warn("[MetAgent] Could not inject into tab:", e.message);
    }
  }
});

// Background Pool Notification Checker.
// Only create the alarm if it is missing: re-creating it on every service worker start would reset its timer.
if (api.alarms) {
  api.alarms.get("pool_notifier").then((alarm) => {
    if (!alarm) api.alarms.create("pool_notifier", { periodInMinutes: 1 });
  });
  api.alarms.clear("telegram_notifier"); // alarm name used by older versions
  api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "pool_notifier") checkNotifications();
  });
}

// Escape characters that Telegram's legacy Markdown treats as formatting
function escapeTgMarkdown(text) {
  return String(text ?? "").replace(/([_*`\[])/g, "\\$1");
}

let isCheckingNotifications = false;

// Single-flight wrapper: the 1-min alarm and "check_now" can fire together, which would send duplicate alerts
async function checkNotifications() {
  if (isCheckingNotifications) return;
  isCheckingNotifications = true;
  try {
    await runNotificationCheck();
  } finally {
    isCheckingNotifications = false;
  }
}

async function runNotificationCheck() {
  const keys = [
    "metagent_pending_notifs",
    "metagent_tg_token",
    "metagent_tg_chat_id",
    "metagent_tg_enabled"
  ];
  const syncData = await api.storage.sync?.get(keys).catch(() => ({}));
  const localData = await api.storage.local.get(keys);
  const {
    metagent_pending_notifs,
    metagent_tg_token,
    metagent_tg_chat_id,
    metagent_tg_enabled
  } = { ...(syncData || {}), ...(localData || {}) };

  if (!Array.isArray(metagent_pending_notifs) || metagent_pending_notifs.length === 0) return;

  const isTgEnabled = metagent_tg_enabled !== false;
  const hasTg = !!(metagent_tg_token && metagent_tg_chat_id) && isTgEnabled;

  const alertedMints = new Set();

  for (const notif of metagent_pending_notifs) {
    try {
      const mint = notif?.mint;
      if (!M.isBase58Address(mint)) continue;
      const target = M.normalizeAlertTarget(notif.poolType);
      const checkDlmm = target === "all" || target === "dlmm";
      const checkDamm = target === "all" || target === "damm";

      // 1. Direct Meteora Data API query (Fastest & most immediate - no DexScreener lag!)
      const [dlmmRes, dammV2Res] = await Promise.all([
        checkDlmm ? fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${mint}&page_size=5`, 3500) : null,
        checkDamm ? fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${mint}&page_size=5`, 3500) : null
      ]);
      let foundPool = M.findAlertPool(notif, dlmmRes?.data, dammV2Res?.data, []);

      // 2. Fallback to DexScreener if Meteora Data API was slow to index
      let fallbackPairs = [];
      if (!foundPool) {
        const res = await getPoolsCached(mint);
        fallbackPairs = res.allPairs || [];
        foundPool = M.findAlertPool(notif, [], [], fallbackPairs);
      }

          if (foundPool) {
        if (hasTg) {
          const datapiSignals = extractDatapiRugSignals(mint, dlmmRes?.data, dammV2Res?.data, fallbackPairs);
          const isDlmmPool = foundPool.type === "DLMM";
          const needsPoolDetail = M.isBase58Address(foundPool.address) && (foundPool.baseFeePct == null || (isDlmmPool && foundPool.binStep == null));
          const detailSub = isDlmmPool ? "dlmm" : "damm-v2";

          const [mintMeta, volCv5m, poolDetail] = await Promise.all([
            fetchMintSecurityRpc(mint),
            M.isBase58Address(foundPool.address) ? fetchPoolCandleVolCv(foundPool.address, isDlmmPool) : Promise.resolve(null),
            needsPoolDetail ? fetchWithTimeout(`https://${detailSub}.datapi.meteora.ag/pools/${encodeURIComponent(foundPool.address)}`, 2800) : Promise.resolve(null),
          ]);

          if (poolDetail) {
            if (isDlmmPool && foundPool.binStep == null) {
              const bs = parseFloat(poolDetail.pool_config?.bin_step ?? poolDetail.bin_step);
              if (Number.isFinite(bs)) foundPool.binStep = bs;
            }
            if (foundPool.baseFeePct == null) {
              const bf = parseFloat(poolDetail.pool_config?.base_fee_pct);
              if (Number.isFinite(bf)) foundPool.baseFeePct = bf;
            }
          }

          // Check whether any discovered pool pairs against a trusted quote token
          const allDiscoveredPools = [...(dlmmRes?.data || []), ...(dammV2Res?.data || []), ...fallbackPairs];
          const hasTrustedQuote = allDiscoveredPools.length > 0
            ? allDiscoveredPools.some((p) => M.isTrustedQuotePool(p, mint))
            : null;

          const rug = M.evaluateTokenRugRisk({
            mint,
            mintMeta,
            holders: datapiSignals.holders,
            fdvUsd: datapiSignals.fdvUsd,
            createdAtMs: datapiSignals.createdAtMs,
            freezeAuthorityDisabledHint: datapiSignals.freezeAuthorityDisabledHint,
            isBlacklistedPool: datapiSignals.isBlacklistedPool,
            volCv5m,
            hasTrustedQuote,
          });

          let rugLine = "🛡️ Rug Check: Safe";
          if (rug.status === "danger") {
            rugLine = `🚨 HIGH RISK: ${escapeTgMarkdown(rug.hardFlags.map((f) => f.short).join(" · "))}`;
          } else if (rug.status === "caution") {
            rugLine = `⚠️ Caution: ${escapeTgMarkdown(rug.cautionFlags.map((f) => f.short).join(" · "))}`;
          }

          // Not bold: legacy Markdown ignores escapes inside *…*, so token-chosen text stays outside entities
          const symbol = notif.symbol ? `$${escapeTgMarkdown(String(notif.symbol).toUpperCase())} · ` : "";
          const paramsTxt = M.formatAlertPoolParams(foundPool);
          const msgLines = [
            `🚨 ${symbol}new ${foundPool.type} pool · ${escapeTgMarkdown(foundPool.name || "Meteora Pool")}`,
          ];
          if (paramsTxt) msgLines.push(`⚙️ ${escapeTgMarkdown(paramsTxt)}`);
          msgLines.push(rugLine);
          msgLines.push(`\`${mint}\``);
          const msg = msgLines.join("\n");
          const replyMarkup = {
            inline_keyboard: [[{ text: "Trade on Meteora", url: foundPool.url }]],
          };
          sendTelegram(metagent_tg_token, metagent_tg_chat_id, msg, replyMarkup)
            .then((data) => {
              if (!data.ok) broadcastToTabs({ action: "metagent_tg_error", error: data.description || "Unknown Telegram Error" });
            })
            .catch((e) => broadcastToTabs({ action: "metagent_tg_error", error: e.message }));
        }

        // Notify open tabs to update status
        broadcastToTabs({
          action: "metagent_pool_created",
          mint: mint,
          tabId: notif.tabId,
          poolType: foundPool.type,
          poolUrl: foundPool.url
        });
        alertedMints.add(mint);
      }
    } catch (e) {
      console.warn("Error checking pending pool for", notif?.mint, e);
    }
  }

  if (alertedMints.size > 0) {
    // Re-read before writing: the checks above take seconds, and the user may have
    // added or changed watchlist entries meanwhile. Only remove what was alerted.
    const fresh = await api.storage.local.get(["metagent_pending_notifs"]);
    const current = fresh?.metagent_pending_notifs || [];
    const remaining = current.filter((n) => !alertedMints.has(n.mint));
    await api.storage.local.set({ metagent_pending_notifs: remaining });
  }
}
