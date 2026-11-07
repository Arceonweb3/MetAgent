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
const api = typeof browser !== "undefined" ? browser : chrome;

// Shared pool & anti-rug helpers. Chrome's service worker imports them here; Firefox lists them in background.scripts.
if (typeof importScripts === "function") importScripts("src/shared/pools.js", "src/shared/rugcheck.js", "src/shared/solana.js");
const M = self.MetAgent;

// Public Solana RPC rotation (PublicNode allows extension origins directly; mainnet-beta as fallback)
const SOLANA_RPC_URLS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
];

// In-memory TTL caches so the 1.5s live polling never spams the RPC endpoints
const MINT_SECURITY_TTL_MS = 5 * 60 * 1000;
const MINT_SECURITY_ERR_TTL_MS = 30 * 1000;
const mintSecurityCache = new Map(); // mint -> { data, expiresAt, promise }
// publicnode usually answers in ~60ms; mainnet-beta is only asked too if it hasn't after this long
const RPC_HEDGE_MS = 350;

const POOL_DETAIL_TTL_MS = 4 * 1000;
// Per-pool detail requests: a slow pool keeps its estimate instead of holding back the result
const POOL_DETAIL_TIMEOUT_MS = 1500;
// Pools the Data API doesn't know (unlabeled non-DLMM/DAMM v2 pools, or not indexed yet) are retried after 15s, not every poll
const POOL_DETAIL_MISS_TTL_MS = 15 * 1000;
const poolDetailCache = new Map(); // "poolAddr:mint" -> { data (null = miss), expiresAt }
// Pools per Meteora `pools?query=<mint>` search. The API sorts by TVL, and many $0 pools tie, so their
// order changes between requests: a page that cuts off inside that tail returns a different set each poll
// (an empty SOL pool appearing and disappearing made the "missing DAMM v2" bar flicker). Ask for all of them.
const DATAPI_SEARCH_PAGE_SIZE = 100;
const QUICK_FILL_POOL_TTL_MS = 60 * 1000;
const quickFillPoolCache = new Map(); // "kind:poolAddr" -> { data, expiresAt }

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
 * Sends a JSON-RPC body to the Solana RPCs. Resolves the RPC `value` (null = no account) wrapped in an object,
 * so "account doesn't exist" still counts as an answer; resolves null when every endpoint fails.
 * The second endpoint only starts if the first is slow (or fails), so a fast RPC costs one request.
 */
function rpcHedged(body) {
  // One starter per endpoint not in a 429 cooldown
  const starters = SOLANA_RPC_URLS
    .filter((rpcUrl) => (hostCooldownUntil.get(new URL(rpcUrl).host) || 0) <= Date.now())
    .map((rpcUrl) => async (signal) => {
      const host = new URL(rpcUrl).host;
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal.addEventListener("abort", abort);
      const timer = setTimeout(abort, 3200);
      try {
        const res = await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        });
        if (res.status === 429) {
          const retryAfter = parseInt(res.headers.get("Retry-After"), 10);
          hostCooldownUntil.set(host, Date.now() + (retryAfter > 0 ? retryAfter : 30) * 1000);
          return null;
        }
        if (!res.ok) return null;
        const json = await res.json();
        return json && json.result && "value" in json.result ? { value: json.result.value } : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
      }
    });

  return M.hedgedFirst(starters, RPC_HEDGE_MS);
}

/**
 * Quick Fill: a wallet's balance of one token, read from its derived token accounts (normal and Token-2022).
 * Never cached: right after a buy, the newest balance is the whole point. `processed` is the fastest
 * commitment; a fill is only a suggestion the user's wallet still has to confirm.
 * Resolves { raw, decimals }, or null when the RPCs failed (a missing account is a zero balance, not a failure).
 */
async function fetchWalletTokenBalance(wallet, mint) {
  const accounts = await M.solana.deriveTokenAccounts(wallet, mint);
  if (!accounts) return null;
  const answer = await rpcHedged(JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "getMultipleAccounts",
    params: [accounts, { encoding: "jsonParsed", commitment: "processed" }],
  }));
  return answer ? M.solana.parseTokenAccounts(answer.value) : null;
}

/** Quick Fill: mints, symbols, decimals and verified flags of one pool. These don't change, so a short cache is safe. */
async function fetchQuickFillPoolInfo(kind, pool) {
  pruneExpired(quickFillPoolCache);
  const key = `${kind}:${pool}`;
  const hit = quickFillPoolCache.get(key);
  if (hit) return hit.data;

  const host = kind === "dlmm" ? "dlmm.datapi.meteora.ag" : "damm-v2.datapi.meteora.ag";
  const info = await fetchWithTimeout(`https://${host}/pools/${encodeURIComponent(pool)}`, 4000);
  if (!info?.token_x?.address || !info?.token_y?.address) return null;

  const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
  const data = { tokenX: side(info.token_x), tokenY: side(info.token_y) };
  quickFillPoolCache.set(key, { data, expiresAt: Date.now() + QUICK_FILL_POOL_TTL_MS });
  return data;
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

    const answer = await rpcHedged(body);
    if (answer) {
      const parsed = M.parseMintAccountRpc(answer.value);
      entry.data = { ...parsed, rpcFailed: false };
      entry.expiresAt = Date.now() + MINT_SECURITY_TTL_MS;
      entry.promise = null;
      saveWarmCaches();
      return entry.data;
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

// Settled, unexpired mint security data for `mint`, or null (no request is started)
function peekMintSecurity(mint) {
  const hit = mintSecurityCache.get(mint);
  return hit && hit.data && hit.expiresAt > Date.now() ? hit.data : null;
}

/**
 * Extracts token-level Stage 1 signals (holders, FDV, earliest pool timestamp, freeze hint,
 * and blacklist status) from Meteora Data API + DexScreener pairs.
 */
function extractDatapiRugSignals(tokenMint, dlmmList, dammList, allPairs) {
  const mintLower = String(tokenMint || "").toLowerCase();
  let holders = null;
  let fdvUsd = null;
  let freezeAuthorityDisabledHint = null;
  let earliestCreatedMs = null;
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
  };
}

// Convert a Meteora datapi pool object to the _meteoraData shape used by normalizePair
function meteoraDataFromDatapi(info, verifiedType, tokenMint = null) {
  const num = (v) => (v != null && !isNaN(parseFloat(v)) ? parseFloat(v) : null);
  const { poolUsdPrice, tokenOracleUsd } = M.meteoraPoolUsdPrice(info, tokenMint);
  return {
    fee24h: num(info.fees?.["24h"]),
    feeTvlRatio24h: num(info.fee_tvl_ratio?.["24h"]),
    tvl: num(info.tvl), // dust TVL (< $0.001) is zeroed in normalizePair
    baseFeePct: num(info.pool_config?.base_fee_pct),
    binStep: info.pool_config?.bin_step ?? info.bin_step ?? null,
    apr: num(info.apr),
    poolUsdPrice,
    tokenOracleUsd,
    verifiedType: verifiedType,
    isDlmm: verifiedType === "DLMM",
    isDammV2: verifiedType === "DAMM v2",
    isExact: true,
    // On-chain token order, for the pool name (see MetAgent.poolDisplayName)
    tokenXSymbol: info.token_x?.symbol || null,
    tokenYSymbol: info.token_y?.symbol || null,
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
    binStep: p._meteoraData?.binStep ?? null, // unknown shows "—", never a guessed value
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
async function enrichMeteoraPools(pairs, tokenMint = null, { meta = null, onPoolDone = null } = {}) {
  if (!pairs || pairs.length === 0) return;

  pruneExpired(poolDetailCache);

  const meteoraPairs = pairs
    .filter((p) => M.isSupportedMeteoraPair(p) && !p._meteoraData?.isExact)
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
      const { isDlmm, isDammV2 } = classifyLabels(p);
      const cached = poolDetailCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        // data: null marks a recent miss (not in the Data API yet), so polling doesn't re-request it
        if (cached.data) p._meteoraData = { ...cached.data };
        else p._meteoraData = (isDlmm || isDammV2) ? estimateMeteoraFallback(p, isDlmm) : { isRejected: true };
        return;
      }

      const addr = encodeURIComponent(rawAddr);

      let info = null;
      let verifiedType = null;
      // Per pool, so one timeout or 429 isn't cached as "not indexed" (and marks the result partial)
      const poolMeta = { failed: false };

      if (isDlmm) {
        info = await fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${addr}`, POOL_DETAIL_TIMEOUT_MS, poolMeta);
        if (info) verifiedType = "DLMM";
      } else if (isDammV2) {
        info = await fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${addr}`, POOL_DETAIL_TIMEOUT_MS, poolMeta);
        if (info) verifiedType = "DAMM v2";
      } else {
        // Unlabeled pool: query DAMM v2 and DLMM in parallel instead of sequentially
        const [dammInfo, dlmmInfo] = await Promise.all([
          fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${addr}`, POOL_DETAIL_TIMEOUT_MS, poolMeta),
          fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${addr}`, POOL_DETAIL_TIMEOUT_MS, poolMeta),
        ]);
        if (dammInfo) {
          info = dammInfo;
          verifiedType = "DAMM v2";
        } else if (dlmmInfo) {
          info = dlmmInfo;
          verifiedType = "DLMM";
        }
      }

      if (poolDetailCache.size > 120) {
        poolDetailCache.delete(poolDetailCache.keys().next().value);
      }
      if (info && verifiedType) {
        const exact = meteoraDataFromDatapi(info, verifiedType, tokenMint);
        p._meteoraData = exact;
        if (exact.tvl != null) {
          p.liquidity = { ...(p.liquidity || {}), usd: exact.tvl };
        }
        poolDetailCache.set(cacheKey, { data: exact, expiresAt: Date.now() + POOL_DETAIL_TTL_MS });
      } else {
        p._meteoraData = (isDlmm || isDammV2) ? estimateMeteoraFallback(p, isDlmm) : { isRejected: true };
        if (poolMeta.failed) {
          if (meta) meta.failed = true;
        } else {
          poolDetailCache.set(cacheKey, { data: null, expiresAt: Date.now() + POOL_DETAIL_MISS_TTL_MS });
        }
      }
      if (onPoolDone) onPoolDone();
    })
  );
}

// Remembered between scans so polling skips the "is this a pair address?" request
const mintAddrs = new Set();
const pairToMint = new Map();

// Chrome stops the service worker after ~30s idle, which wipes the maps above. They are mirrored to
// storage.session (memory-only, cleared when the browser closes) so the first click after idle
// skips the pair/mint resolution round trip. storage.session needs Firefox 115+, so it's optional.
const ADDR_CACHE_KEY = "metagent_addr_cache";
const ADDR_CACHE_MAX = 500;
// Recent pool results and mint security answers, mirrored the same way so the first click after
// idle still gets an instant (stale-while-revalidate) answer
const WARM_CACHE_KEY = "metagent_warm_cache";
const WARM_SWR_MAX = 10;
const sessionStore = api.storage?.session || null;
let warmCacheRestored = !sessionStore;
const addrCacheReady = sessionStore
  ? sessionStore.get([ADDR_CACHE_KEY, WARM_CACHE_KEY]).then((res) => {
      const saved = res?.[ADDR_CACHE_KEY];
      for (const a of saved?.mints || []) mintAddrs.add(a);
      for (const [pair, mint] of saved?.pairs || []) if (!pairToMint.has(pair)) pairToMint.set(pair, mint);
      restoreWarmCaches(res?.[WARM_CACHE_KEY]);
    }).catch(() => {}).finally(() => { warmCacheRestored = true; })
  : Promise.resolve();
let addrCacheSaveTimer = null;
let warmCacheSaveTimer = null;

// Runs `fn` right away once the session caches are loaded (always, except just after a worker restart)
function whenWarmCacheReady(fn) {
  if (warmCacheRestored) fn();
  else addrCacheReady.then(fn);
}

function restoreWarmCaches(saved) {
  if (!saved) return;
  const now = Date.now();
  for (const [keys, savedAt, data] of saved.swr || []) {
    if (now - savedAt > SWR_CACHE_TTL_MS) continue;
    for (const key of keys) if (!swrPoolCache.has(key)) swrPoolCache.set(key, { data, savedAt });
  }
  for (const [mint, data, expiresAt] of saved.mintSecurity || []) {
    if (expiresAt > now && !mintSecurityCache.has(mint)) mintSecurityCache.set(mint, { data, expiresAt, promise: null });
  }
}

function saveWarmCaches() {
  if (!sessionStore || warmCacheSaveTimer) return;
  warmCacheSaveTimer = setTimeout(() => {
    warmCacheSaveTimer = null;
    // One copy per result: the same data is often stored under both the pair and the mint key
    const byData = new Map();
    for (const [key, { data, savedAt }] of swrPoolCache) {
      const row = byData.get(data) || [[], savedAt, data];
      row[0].push(key);
      byData.set(data, row);
    }
    const swr = [...byData.values()].slice(-WARM_SWR_MAX);
    const mintSecurity = [];
    for (const [mint, entry] of mintSecurityCache) {
      if (entry.data && !entry.data.rpcFailed) mintSecurity.push([mint, entry.data, entry.expiresAt]);
    }
    sessionStore.set({ [WARM_CACHE_KEY]: { swr, mintSecurity } }).catch(() => {});
  }, 1000);
}

function saveAddrCache() {
  if (!sessionStore || addrCacheSaveTimer) return;
  addrCacheSaveTimer = setTimeout(() => {
    addrCacheSaveTimer = null;
    // Sets and Maps keep insertion order: drop the oldest entries past the cap
    for (const a of mintAddrs) { if (mintAddrs.size <= ADDR_CACHE_MAX) break; mintAddrs.delete(a); }
    for (const k of pairToMint.keys()) { if (pairToMint.size <= ADDR_CACHE_MAX) break; pairToMint.delete(k); }
    sessionStore.set({ [ADDR_CACHE_KEY]: { mints: [...mintAddrs], pairs: [...pairToMint] } }).catch(() => {});
  }, 1000);
}

function rememberMint(addr) {
  if (mintAddrs.has(addr)) return;
  mintAddrs.add(addr);
  saveAddrCache();
}

function rememberPair(pairAddr, mint) {
  if (pairToMint.get(pairAddr) === mint) return;
  pairToMint.set(pairAddr, mint);
  saveAddrCache();
}

// Token symbol and name for `mintLower` from DexScreener-style pairs
function findTokenNames(pairs, mintLower) {
  let tokenSymbol = null;
  let tokenName = null;
  for (const p of pairs) {
    if (p.baseToken?.address?.toLowerCase() === mintLower) {
      tokenSymbol = p.baseToken.symbol || tokenSymbol;
      tokenName = p.baseToken.name || tokenName;
    } else if (p.quoteToken?.address?.toLowerCase() === mintLower) {
      tokenSymbol = p.quoteToken.symbol || tokenSymbol;
      tokenName = p.quoteToken.name || tokenName;
    }
    if (tokenSymbol && tokenName) break;
  }
  if (!tokenSymbol && pairs[0]?.baseToken?.symbol) {
    tokenSymbol = pairs[0].baseToken.symbol;
    tokenName = pairs[0].baseToken.name || tokenName;
  }
  return { tokenSymbol, tokenName };
}

function extractTargetMintFromPairData(pairData) {
  const pair = pairData?.pair || (pairData?.pairs && pairData.pairs[0]) || null;
  if (!pair) return { pair: null, mint: null };
  const baseAddr = (pair.baseToken?.address || "").toLowerCase();
  const quoteAddr = (pair.quoteToken?.address || "").toLowerCase();
  const isBaseQuote = M.TRUSTED_QUOTE_MINTS_LOWER.has(baseAddr);
  const isQuoteQuote = M.TRUSTED_QUOTE_MINTS_LOWER.has(quoteAddr);

  // If baseToken is a standard quote asset (SOL, USDC, USDT) and quoteToken is not, target the quoteToken
  const targetToken = (isBaseQuote && !isQuoteQuote && pair.quoteToken?.address)
    ? pair.quoteToken
    : pair.baseToken;
  const mint = M.isBase58Address(targetToken?.address) ? targetToken.address : null;
  return { pair, mint };
}

/**
 * Meteora Data API search results (`resData.data`) that contain `mint`, as DexScreener-style pairs.
 * `exact` is the pool's datapi data, used when DexScreener already listed the same pool.
 */
function datapiEntriesFor(resData, isDlmm, mint) {
  if (!resData || !Array.isArray(resData.data)) return [];
  const mintLower = mint.toLowerCase();
  const poolType = isDlmm ? "DLMM" : "DAMM v2";
  const entries = [];
  for (const mPool of resData.data) {
    const matchX = mPool.token_x?.address?.toLowerCase() === mintLower;
    const matchY = mPool.token_y?.address?.toLowerCase() === mintLower;
    if (!(matchX || matchY) || !M.isBase58Address(mPool.address)) continue;

    const base = matchY ? mPool.token_y : mPool.token_x;
    const quote = matchY ? mPool.token_x : mPool.token_y;
    const exact = meteoraDataFromDatapi(mPool, poolType, mint);
    const rawTvl = mPool.tvl != null ? parseFloat(mPool.tvl) || 0 : 0;
    const bestDirectUsd = exact.poolUsdPrice ?? (parseFloat(base?.price) > 0 ? parseFloat(base.price) : null);

    entries.push({
      exact,
      pair: {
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
        _tokenMint: mint,
        // Built from the Meteora search, not listed by DexScreener: `priceUsd` is Meteora's own
        // pool price, so normalizePair must not treat it as a DexScreener snapshot
        _fromMeteoraSearch: true,
        _meteoraData: {
          ...exact,
          fee24h: exact.fee24h ?? 0,
          tvl: rawTvl,
          baseFeePct: exact.baseFeePct ?? (isDlmm ? 1.0 : 0.25),
        },
      },
    });
  }
  return entries;
}

function datapiPairsFor(resData, isDlmm, mint) {
  return datapiEntriesFor(resData, isDlmm, mint).map((e) => e.pair);
}

// Payloads carry an increasing number so the content script can drop an update that arrives after a
// newer one (the first reply and later pushes travel on different channels). Time-based, so it keeps
// increasing across service worker restarts.
let lastPayloadSeq = 0;
function nextPayloadSeq() {
  lastPayloadSeq = Math.max(Date.now(), lastPayloadSeq + 1);
  return lastPayloadSeq;
}

// Minimum gap between progress updates while Phase 2 pool details arrive
const PROGRESS_THROTTLE_MS = 150;

/**
 * Resolves address from URL (either token mint or pair address),
 * fires Round 1 (DexScreener + Meteora Data API + Solana RPC mint check) in parallel,
 * sends progress updates via `onUpdate` (first pools ~50-300ms, see emitProgress), and completes Phase 2
 * (leftover pool detail enrichment).
 */
async function resolveAndFetchPools(addr, { addressKind = "unknown", onUpdate = null } = {}) {
  await addrCacheReady;
  const meta = { failed: false };
  let tokenMint = addr;
  let allPairs = [];
  let dlmmRes = null;
  let dammV2Res = null;

  const DS = "https://api.dexscreener.com/latest/dex";
  const meteoraSearch = (mint) => Promise.all([
    fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${mint}&page_size=${DATAPI_SEARCH_PAGE_SIZE}`, 3000, meta),
    fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${mint}&page_size=${DATAPI_SEARCH_PAGE_SIZE}`, 3000, meta)
  ]);
  const pairsOf = (data) => (data && Array.isArray(data.pairs) && data.pairs.length > 0 ? data.pairs : []);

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
      if (M.SOL_MINTS_LOWER.has((p?.quoteToken?.address || "").toLowerCase())) {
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

  // Progressive updates (only when the caller passes onUpdate): the caller gets a full payload every time
  // the picture improves. Order: first of DexScreener / Meteora search (safety pending) → Round 1 merged →
  // each Phase 2 pool detail and the RPC safety result (throttled) → final result (the return value).
  let emitted = false;
  let finished = false;
  let lastEmitAt = 0;
  let emitTimer = null;
  const emit = (payload) => {
    if (!onUpdate || finished) return;
    emitted = true;
    lastEmitAt = Date.now();
    onUpdate(payload);
  };

  // Speed: DexScreener answers in ~50ms and already labels Meteora pools as DLMM / DAMM v2 (DYN2). The Meteora
  // search takes ~300ms but also knows pools DexScreener hasn't indexed yet. Whichever shows a Meteora pool
  // first goes out right away; the safety check is pending (rugPending) until the RPC answers.
  const emitEarly = (pairs) => {
    if (!onUpdate || emitted) return;
    const shown = pairs.filter((p) => M.isSupportedMeteoraPair(p) && !!M.classifyPoolType(p));
    if (shown.length === 0) return;
    const { benchmarkPrice: bench, marketCap: mc } = computeBenchmarkPriceAndMc(pairs);
    emit({
      tokenMint,
      ...findTokenNames(pairs, tokenMint.toLowerCase()),
      allPairs: shown.map((p) => ({ ...p })),
      benchmarkPrice: bench,
      marketCap: mc,
      rugTelemetry: null,
      rugPending: true,
      partial: false,
      phase: 1,
      seq: nextPayloadSeq(),
    });
  };
  const fetchDexTokens = (mint) =>
    fetchWithTimeout(`${DS}/tokens/${mint}`, 6000, meta).then((data) => {
      emitEarly(pairsOf(data));
      return data;
    });
  const searchMeteora = (mint) =>
    meteoraSearch(mint).then((res) => {
      if (onUpdate && !emitted) {
        emitEarly([...datapiPairsFor(res[0], true, mint), ...datapiPairsFor(res[1], false, mint)]);
      }
      return res;
    });
  // The RPC safety check is started here but not awaited: pools are shown before it answers
  let mintMetaPromise = null;
  let mintMetaMint = null;
  const startMintCheck = (mint) => {
    mintMetaMint = M.isBase58Address(mint) ? mint : null;
    mintMetaPromise = mintMetaMint ? fetchMintSecurityRpc(mintMetaMint) : null;
  };
  const fetchByKnownMint = async (mint, fallbackPair = null) => {
    startMintCheck(mint);
    const [tokenData, [d, m]] = await Promise.all([fetchDexTokens(mint), searchMeteora(mint)]);
    dlmmRes = d;
    dammV2Res = m;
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
      rememberPair(addr, tokenMint);
      await fetchByKnownMint(tokenMint, pair);
    }
  } else if (knownMint || knownPairMint || addressKind === "mint") {
    // Known mint or guaranteed mint URL: fire DexScreener /tokens, Meteora search, and Solana RPC at t=0ms
    const guessMint = knownPairMint || addr;
    tokenMint = guessMint;
    await fetchByKnownMint(guessMint);

    const hasAnyPool = allPairs.length > 0 || (dlmmRes?.data?.length > 0) || (dammV2Res?.data?.length > 0);
    // Only a token without any pool waits for the RPC here (an existing mint account proves a mint)
    if (hasAnyPool || (await mintMetaPromise)?.exists) {
      if (!knownPairMint) rememberMint(addr);
    } else if (!knownMint && !knownPairMint) {
      // Safety fallback in case a pair address appeared in a /token/-style URL
      const pairData = await fetchWithTimeout(`${DS}/pairs/solana/${addr}`, 5000, meta);
      const { pair, mint: resolvedMint } = extractTargetMintFromPairData(pairData);
      if (resolvedMint && resolvedMint !== guessMint) {
        tokenMint = resolvedMint;
        rememberPair(addr, tokenMint);
        await fetchByKnownMint(tokenMint, pair);
      }
    }
  } else {
    // Ambiguous base58 URL: fire /tokens, /pairs/solana, Meteora search, and Solana RPC all at t=0ms
    startMintCheck(addr);
    const [tokenData, pairData, [d, m]] = await Promise.all([
      fetchDexTokens(addr),
      fetchWithTimeout(`${DS}/pairs/solana/${addr}`, 6000, meta),
      searchMeteora(addr),
    ]);
    dlmmRes = d;
    dammV2Res = m;
    allPairs = pairsOf(tokenData);

    // An existing mint account also proves a mint: zero-pool tokens then skip /pairs on later polls
    if (allPairs.length > 0 || (await mintMetaPromise)?.exists) {
      rememberMint(addr);
    } else if (pairData) {
      const { pair, mint: resolvedMint } = extractTargetMintFromPairData(pairData);
      if (resolvedMint) {
        tokenMint = resolvedMint;
        rememberPair(addr, tokenMint);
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
    for (const { pair, exact } of datapiEntriesFor(resData, isDlmm, tokenMint)) {
      const existing = allPairs.find((p) => p.pairAddress === pair.pairAddress);
      if (!existing) {
        allPairs.push(pair);
        continue;
      }
      if (M.isMeteoraDex(existing.dexId) && !M.isDammV1(existing)) {
        existing._meteoraData = exact;
        if (exact.tvl != null) {
          existing.liquidity = { ...(existing.liquidity || {}), usd: exact.tvl };
        }
      }
    }
  };

  addDirectPools(dlmmRes, true);
  addDirectPools(dammV2Res, false);

  let { benchmarkPrice, marketCap } = computeBenchmarkPriceAndMc(allPairs);

  const { tokenSymbol, tokenName } = findTokenNames(allPairs, mintLower);

  const datapiSignals = extractDatapiRugSignals(tokenMint, dlmmRes?.data, dammV2Res?.data, allPairs);

  // Only a resolved mint gets a safety check: an unresolved pair address has no mint account to read.
  // A cached RPC answer is used right away; otherwise the safety result follows as its own update.
  let mintMeta = mintMetaMint ? peekMintSecurity(mintMetaMint) : null;
  let rugPending = !!mintMetaPromise && !mintMeta;

  const isDroppedMeteora = (p) => p.chainId === "solana" && M.isMeteoraDex(p.dexId) &&
    (M.isDammV1(p) || p._meteoraData?.isRejected);

  const buildPayload = (pairsList, phase) => ({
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
    },
    rugPending,
    partial: meta.failed,
    phase,
    seq: nextPayloadSeq(),
  });

  // Snapshot of the pools so far. Skipped while no verified DLMM / DAMM v2 pool is visible yet:
  // that avoids flashing "No pools" before Phase 2 verifies unlabeled pools (the final result decides).
  const emitProgress = () => {
    const pairsNow = allPairs.filter((p) => !isDroppedMeteora(p));
    if (!pairsNow.some((p) => M.isSupportedMeteoraPair(p) && !!M.classifyPoolType(p))) return;
    emit(buildPayload(
      pairsNow.map((p) => ({ ...p, _meteoraData: p._meteoraData ? { ...p._meteoraData } : undefined })),
      1
    ));
  };
  const scheduleEmit = () => {
    if (!onUpdate || finished || emitTimer) return;
    emitTimer = setTimeout(() => {
      emitTimer = null;
      emitProgress();
    }, Math.max(0, PROGRESS_THROTTLE_MS - (Date.now() - lastEmitAt)));
  };

  const mintMetaReady = mintMetaPromise
    ? mintMetaPromise.then((mm) => {
        mintMeta = mm;
        if (rugPending) {
          rugPending = false;
          scheduleEmit();
        }
      }).catch(() => { rugPending = false; })
    : Promise.resolve();

  // Phase 2 is only needed when some Meteora pools still lack exact datapi details
  const needsEnrich = allPairs.some((p) => M.isSupportedMeteoraPair(p) && !p._meteoraData?.isExact);

  // Round 1 is in: send it unless the final result is already complete
  if (needsEnrich || rugPending) emitProgress();

  // Phase 2: enrich remaining Meteora pools (each finished pool is sent as an update), while the RPC finishes
  await Promise.all([
    needsEnrich
      ? enrichMeteoraPools(allPairs, tokenMint, { meta, onPoolDone: scheduleEmit })
          .catch((e) => console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message))
      : null,
    mintMetaReady,
  ]);
  finished = true;
  clearTimeout(emitTimer);

  // Filter out DAMM v1 and rejected pools before returning the final result
  const finalPairs = allPairs.filter((p) => !isDroppedMeteora(p));

  if (needsEnrich) {
    ({ benchmarkPrice, marketCap } = computeBenchmarkPriceAndMc(finalPairs));
  }

  return buildPayload(finalPairs, 2);
}

// Short-lived deduplication cache (1.2s for 1.5s live auto-poll) + Stale-While-Revalidate cache (60s)
const POOL_CACHE_TTL_MS = 1200;
const poolCache = new Map(); // addr -> { promise, settledAt, data, lastUpdate, updateListeners }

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
  saveWarmCaches();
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

// `onUpdate` gets every progress update of the request (a caller that joins late first gets the latest one)
function getPoolsCached(addr, { addressKind = "unknown", onUpdate = null } = {}) {
  const now = Date.now();
  for (const [key, entry] of poolCache) {
    if (entry.settledAt && now - entry.settledAt > POOL_CACHE_TTL_MS) poolCache.delete(key);
  }
  const hit = poolCache.get(addr);
  if (hit) {
    if (onUpdate && !hit.settledAt) {
      if (hit.lastUpdate) {
        try { onUpdate(hit.lastUpdate); } catch {}
      }
      hit.updateListeners.push(onUpdate);
    }
    return hit.promise;
  }

  const entry = {
    promise: null,
    settledAt: 0,
    data: null,
    lastUpdate: null,
    updateListeners: onUpdate ? [onUpdate] : [],
  };

  entry.promise = resolveAndFetchPools(addr, {
    addressKind,
    onUpdate: (update) => {
      entry.lastUpdate = update;
      for (const fn of entry.updateListeners) {
        try { fn(update); } catch {}
      }
    },
  }).then(
    (data) => {
      entry.settledAt = Date.now();
      entry.data = data;
      entry.lastUpdate = null;
      entry.updateListeners = [];
      // Don't keep incomplete results around: the next poll should retry.
      // Only delete our own entry: a newer request may already have replaced it.
      if (data.partial) {
        if (poolCache.get(addr) === entry) poolCache.delete(addr);
      } else {
        saveSwrEntry(addr, data);
        if (data.tokenMint && data.tokenMint !== addr) {
          saveSwrEntry(data.tokenMint, data);
        }
      }
      alertFromLiveData(data).catch((e) => console.warn("[MetAgent Background] Live alert check failed:", e.message));
      return data;
    },
    (err) => {
      if (poolCache.get(addr) === entry) poolCache.delete(addr);
      throw err;
    }
  );
  poolCache.set(addr, entry);
  return entry.promise;
}

function broadcastToTabs(msg) {
  api.tabs.query({}).then((tabs) => {
    for (const t of tabs) api.tabs.sendMessage(t.id, msg).catch(() => {});
  }).catch(() => {});
}

// Messages one tab, or every tab when the tab is unknown
function sendToTab(tabId, msg) {
  if (tabId) api.tabs.sendMessage(tabId, msg).catch(() => {});
  else broadcastToTabs(msg);
}

function pushEnrichedToTab(sender, requestedAddr, data) {
  if (!data) return;
  sendToTab(sender?.tab?.id, { action: "metagent_pools_enriched", requestedAddr, data });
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

  if (action === "METAGENT_WALLET_BALANCE") {
    if (!M.solana.isPublicKey(msg.wallet) || !M.solana.isPublicKey(msg.mint)) {
      sendResponse({ success: false, error: "Invalid address" });
      return false;
    }
    fetchWalletTokenBalance(msg.wallet, msg.mint)
      .then((balance) => sendResponse(balance ? { success: true, ...balance } : { success: false, error: "RPC unavailable" }))
      .catch(() => sendResponse({ success: false, error: "RPC unavailable" }));
    return true;
  }

  if (action === "METAGENT_POOL_INFO") {
    if (!M.solana.isPublicKey(msg.pool) || (msg.kind !== "dlmm" && msg.kind !== "damm")) {
      sendResponse({ success: false, error: "Invalid pool" });
      return false;
    }
    fetchQuickFillPoolInfo(msg.kind, msg.pool)
      .then((data) => sendResponse(data ? { success: true, data } : { success: false, error: "Pool not found" }))
      .catch(() => sendResponse({ success: false, error: "Pool lookup failed" }));
    return true;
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
    const fail = (err) => {
      console.error("[MetAgent Background] Error resolving pools:", err);
      return { success: false, error: err.message || "Failed to fetch pools" };
    };

    // 1. Atomic mode (silent 1.5s background auto-polls): only the final result
    if (!fast) {
      getPoolsCached(addr, { addressKind })
        .then((data) => sendResponse({ success: true, data }))
        .catch((err) => sendResponse(fail(err)));
      return true;
    }

    // After a service worker restart the warm caches are restored first (a few ms), so a recently
    // scanned token still answers instantly
    whenWarmCacheReady(() => {
      // 2. Instant answer (<2ms) from a result that just settled, or Stale-While-Revalidate for recent tokens
      const freshInFlight = poolCache.get(addr);
      const isFreshSettled = freshInFlight?.settledAt && (Date.now() - freshInFlight.settledAt <= POOL_CACHE_TTL_MS) && freshInFlight.data;
      if (isFreshSettled) {
        sendResponse({ success: true, data: freshInFlight.data });
        return;
      }
      const swrHit = getSwrEntry(addr) || (pairToMint.get(addr) ? getSwrEntry(pairToMint.get(addr)) : null);
      if (swrHit) {
        sendResponse({ success: true, data: { ...swrHit.data, stale: true } });
        // Only the final result: early updates have less data than the cached result on screen
        getPoolsCached(addr, { addressKind })
          .then((freshData) => pushEnrichedToTab(sender, addr, freshData))
          .catch(() => {});
        return;
      }

      // 3. Progressive mode: the first update is the reply, every later one (and the final result) is pushed
      let responded = false;
      const deliver = (data) => {
        if (!responded) {
          responded = true;
          sendResponse({ success: true, data });
        } else {
          pushEnrichedToTab(sender, addr, data);
        }
      };
      getPoolsCached(addr, { addressKind, onUpdate: deliver })
        .then(deliver)
        .catch((err) => {
          if (!responded) {
            responded = true;
            sendResponse(fail(err));
          }
        });
    });
    return true; // Keep message channel open for async sendResponse
  }

  if (action === "test_telegram_notification") {
    const tgToken = typeof msg.tgToken === "string" ? msg.tgToken.trim() : "";
    const tgChat = typeof msg.tgChat === "string" ? msg.tgChat.trim() : "";

    // The content script already saved the credentials (and the enabled switch) before sending this
    if (tgToken && tgChat) {
      const tgMsg = `✅ *MetAgent test alert*\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.`;
      const testReplyMarkup = {
        inline_keyboard: [[{ text: "Trade on Meteora", url: "https://app.meteora.ag" }]],
      };
      // The result goes back only to the tab whose Test button was pressed
      const tabId = sender.tab?.id;
      sendTelegram(tgToken, tgChat, tgMsg, testReplyMarkup)
        .then((data) => {
          sendToTab(tabId, data.ok
            ? { action: "metagent_tg_success" }
            : { action: "metagent_tg_error", error: data.description || "Unknown Telegram Error" });
        })
        .catch((e) => sendToTab(tabId, { action: "metagent_tg_error", error: e.message }));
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
api.alarms.get("pool_notifier").then((alarm) => {
  if (!alarm) api.alarms.create("pool_notifier", { periodInMinutes: 1 });
});
api.alarms.clear("telegram_notifier"); // alarm name used by older versions
api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "pool_notifier") checkNotifications();
});

// Escape characters that Telegram's legacy Markdown treats as formatting
function escapeTgMarkdown(text) {
  return String(text ?? "").replace(/([_*`\[])/g, "\\$1");
}

// Mints (lowercased) whose alert is being delivered right now, so the alarm and live polls never send it twice
const alertsInFlight = new Set();
// Mint (lowercased) -> time before which a failed Telegram alert is not retried
const alertRetryAt = new Map();
const ALERT_RETRY_MS = 55 * 1000; // just under the 1-min alarm, so every alarm run retries once

const sameMint = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

async function readWatchlist() {
  const res = await api.storage.local.get(["metagent_pending_notifs"]);
  return Array.isArray(res?.metagent_pending_notifs) ? res.metagent_pending_notifs : [];
}

// Telegram settings live in sync + local storage; local wins
async function getTelegramSettings() {
  const keys = ["metagent_tg_token", "metagent_tg_chat_id", "metagent_tg_enabled"];
  const syncData = await api.storage.sync.get(keys).catch(() => ({}));
  const localData = await api.storage.local.get(keys);
  const { metagent_tg_token: token, metagent_tg_chat_id: chatId, metagent_tg_enabled } = { ...(syncData || {}), ...(localData || {}) };
  return { token, chatId, enabled: !!(token && chatId) && metagent_tg_enabled !== false };
}

// Fills a missing bin step / base fee from the pool detail endpoint (shown in the Telegram message)
async function fillAlertPoolParams(foundPool) {
  const isDlmmPool = foundPool.type === "DLMM";
  const needsPoolDetail = M.isBase58Address(foundPool.address) && (foundPool.baseFeePct == null || (isDlmmPool && foundPool.binStep == null));
  if (!needsPoolDetail) return;
  const detailSub = isDlmmPool ? "dlmm" : "damm-v2";
  const poolDetail = await fetchWithTimeout(`https://${detailSub}.datapi.meteora.ag/pools/${encodeURIComponent(foundPool.address)}`, 2800);
  if (!poolDetail) return;
  if (isDlmmPool && foundPool.binStep == null) {
    const bs = parseFloat(poolDetail.pool_config?.bin_step ?? poolDetail.bin_step);
    if (Number.isFinite(bs)) foundPool.binStep = bs;
  }
  if (foundPool.baseFeePct == null) {
    const bf = parseFloat(poolDetail.pool_config?.base_fee_pct);
    if (Number.isFinite(bf)) foundPool.baseFeePct = bf;
  }
}

// rugInput: M.evaluateTokenRugRisk input without `mint`
function buildPoolAlertMessage(notif, foundPool, rugInput) {
  const rug = M.evaluateTokenRugRisk({ ...rugInput, mint: notif.mint });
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
  msgLines.push(`\`${notif.mint}\``);
  return {
    text: msgLines.join("\n"),
    replyMarkup: { inline_keyboard: [[{ text: "Trade on Meteora", url: foundPool.url }]] },
  };
}

/**
 * Alerts one watchlist entry and removes it from the watchlist only once the alert was delivered:
 * Telegram confirmed it, or Telegram is off and the browser alert is all there is.
 * A failed Telegram send keeps the entry and is retried after ALERT_RETRY_MS (or Telegram's retry_after).
 * Shared by the 1-min alarm and the live-poll hook; the in-flight lock plus the re-read stop duplicate alerts.
 * getRugInput: async () => M.evaluateTokenRugRisk input without `mint` (only called when Telegram is on).
 */
async function alertWatchlistEntry(notif, foundPool, tg, getRugInput) {
  const key = notif.mint.toLowerCase();
  if (alertsInFlight.has(key) || (alertRetryAt.get(key) || 0) > Date.now()) return false;
  alertsInFlight.add(key);
  try {
    // The other path may have alerted it meanwhile, or the user removed it or changed its target
    const current = (await readWatchlist()).find((n) => sameMint(n?.mint, notif.mint));
    const target = current ? M.normalizeAlertTarget(current.poolType) : null;
    if (!current || (target === "dlmm" && foundPool.type !== "DLMM") || (target === "damm" && foundPool.type !== "DAMM v2")) {
      return false;
    }

    if (tg.enabled) {
      const [rugInput] = await Promise.all([getRugInput(), fillAlertPoolParams(foundPool)]);
      const { text, replyMarkup } = buildPoolAlertMessage(current, foundPool, rugInput);
      let res;
      try {
        res = await sendTelegram(tg.token, tg.chatId, text, replyMarkup);
      } catch (e) {
        res = { ok: false, description: e.message };
      }
      if (!res?.ok) {
        const retryAfterMs = (Number(res?.parameters?.retry_after) || 0) * 1000;
        alertRetryAt.set(key, Date.now() + Math.max(ALERT_RETRY_MS, retryAfterMs));
        // Only the tab that created the watch entry hears about it (retries run every ~55s)
        sendToTab(current.tabId, {
          action: "metagent_tg_error",
          source: "alert",
          error: `${res?.description || "Unknown Telegram Error"} (alert kept, will retry)`,
        });
        return false;
      }
    }
    alertRetryAt.delete(key);

    // Notify open tabs to update status
    broadcastToTabs({
      action: "metagent_pool_created",
      mint: current.mint,
      tabId: current.tabId,
      poolType: foundPool.type,
      poolUrl: foundPool.url
    });

    // Re-read before writing: the user may have changed the watchlist meanwhile. Only remove this entry.
    const remaining = (await readWatchlist()).filter((n) => !sameMint(n?.mint, notif.mint));
    await api.storage.local.set({ metagent_pending_notifs: remaining });
    return true;
  } finally {
    alertsInFlight.delete(key);
  }
}

// Live-poll hook: every fresh pool result is checked against the watchlist, so a watched token
// that is open in a tab alerts about 1.5s after its pool shows up instead of waiting for the alarm.
// Uses only final (Phase 2) data, where unlabeled pools are verified and DAMM v1 / rejected ones are gone.
async function alertFromLiveData(data) {
  if (!data?.tokenMint || !Array.isArray(data.allPairs) || data.allPairs.length === 0) return;
  const notif = (await readWatchlist()).find((n) => sameMint(n?.mint, data.tokenMint));
  if (!notif || !M.isBase58Address(notif.mint)) return;
  const foundPool = M.findAlertPool(notif, [], [], data.allPairs);
  if (!foundPool) return;
  const tg = await getTelegramSettings();
  await alertWatchlistEntry(notif, foundPool, tg, async () => ({ ...(data.rugTelemetry || {}) }));
}

let isCheckingNotifications = false;

// Single-flight wrapper: the 1-min alarm and "check_now" can fire together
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
  const pending = await readWatchlist();
  if (pending.length === 0) return;
  const tg = await getTelegramSettings();

  for (const notif of pending) {
    try {
      const mint = notif?.mint;
      if (!M.isBase58Address(mint)) continue;
      // A failed Telegram alert waits for its retry time: skip the lookups until then
      if ((alertRetryAt.get(mint.toLowerCase()) || 0) > Date.now()) continue;
      const target = M.normalizeAlertTarget(notif.poolType);
      const checkDlmm = target === "all" || target === "dlmm";
      const checkDamm = target === "all" || target === "damm";

      // 1. Direct Meteora Data API query (Fastest & most immediate - no DexScreener lag!)
      const [dlmmRes, dammV2Res] = await Promise.all([
        checkDlmm ? fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${mint}&page_size=${DATAPI_SEARCH_PAGE_SIZE}`, 3500) : null,
        checkDamm ? fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${mint}&page_size=${DATAPI_SEARCH_PAGE_SIZE}`, 3500) : null
      ]);
      let foundPool = M.findAlertPool(notif, dlmmRes?.data, dammV2Res?.data, []);

      // 2. Fallback to DexScreener if Meteora Data API was slow to index
      if (!foundPool) {
        const res = await getPoolsCached(mint);
        foundPool = M.findAlertPool(notif, [], [], res.allPairs || []);
      }
      if (!foundPool) continue;

      // Same token-level rug data as the widget; mostly served from cache.
      // If it fails, the alert still goes out, just without rug details.
      await alertWatchlistEntry(notif, foundPool, tg, () =>
        getPoolsCached(mint).then((res) => ({ ...(res.rugTelemetry || {}) }), () => ({}))
      );
    } catch (e) {
      console.warn("Error checking pending pool for", notif?.mint, e);
    }
  }
}
