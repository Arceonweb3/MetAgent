/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: finding an EVM token's Delta pools
   100% ToS-compliant data pipeline (ZERO calls to Delta's /ix/*
   or /api/* endpoints):
     1. DexScreener public API finds pairs across Robinhood (4663),
        Base (8453), BNB Chain (56), Arc (5042) & Elysium (99901)
        and computes the market benchmark.
     2. GoPlus Security public API provides Stage 1 EVM anti-rug
        telemetry (with direct on-chain RPC fallback on unindexed
        chains like Arc & Elysium or GoPlus outages).
     3. Direct public EVM RPC + Multicall3 reads exact on-chain
        Uniswap V3 fee() / tickSpacing() and Uniswap V4 StateView
        getSlot0(poolId) lpFee, plus pre-DexScreener discovery.
   ────────────────────────────────────────────────────────────── */

import { KEYS, MSG } from "../../shared/protocol.js";
import {
  ZERO_ADDRESS, isEvmAddress, isV4PoolId, SELECTORS, PROXY_SLOTS,
  encodeGetPool, encodeV4GetSlot0, encodeV4GetLiquidity, computeV4PoolId, resolveV4TickSpacing,
  decodeUint256, decodeAddress, decodeErc20String, decodeV3Slot0, decodeV4Slot0,
  priceFromSqrtPriceX96, analyzeEvmBytecode, mergeBytecodeAudit, hookTakesFees,
} from "../../shared/evm.js";
import { v4PoolKeys, cachedV4PoolKey, hooksForChain, v4PoolsForToken } from "../evm/poolkeys.js";
import {
  getChain, normalizeChainSlug, EVM_CHAIN_SLUGS, isChainEnabled, isStableUsdAddress,
} from "../../shared/chains.js";
import { isSupportedDeltaPair, classifyPoolType, isShownPool } from "../../shared/pools.js";
import { parseGoPlusSecurity, buildOnChainFallbackSecurity, NO_SECURITY_DATA } from "../../shared/rugcheck.js";
import { TIMEOUTS, fetchJson, evmRpc, evmCall, evmMulticall } from "../http.js";
import { createCache, sessionMirror } from "../cache.js";
import { sendToTab } from "../tabs.js";
import {
  buildDeltaData, targetTokenOfPair, tokenNames, earliestCreatedMs,
  pickBestSupportedChain, otherSupportedChains, repairQuotePrices, benchmark,
} from "../parse.js";

const DEXSCREENER = "https://api.dexscreener.com/latest/dex";
const GOPLUS = "https://api.gopluslabs.io/api/v1/token_security";
const DETAILED_POOLS = 15;

const save = () => warm.save();

const knownTokens = createCache({ max: 500, onChange: save });
const pairTokens = createCache({ max: 500, onChange: save });
const tokenSecurity = createCache({
  ttl: (d) => {
    if (d?.apiFailed || d?.notIndexed) return 30e3;
    // GoPlus holder_count often lags on fresh EVM launches: refresh sooner until past 200 holders
    if (d?.source === "goplus" && d?.holderCount != null && d.holderCount < 200) return 45e3;
    return 5 * 60e3;
  },
  max: 250,
  onChange: save,
});
const poolOnChain = createCache({ ttl: (d) => (d?.type === "Uniswap V3" ? 10 * 60e3 : 2 * 60e3), max: 400, onChange: save });
const lastKnownPoolOnChain = createCache({ ttl: 30 * 60e3, max: 400, onChange: save });
const onChainDiscovery = createCache({ ttl: 25e3, max: 120 });
const nativeUsdCache = createCache({ ttl: 2 * 60e3, max: 10 });
const recentResults = createCache({ ttl: 60e3, max: 30, onChange: save });
const justSettled = createCache({ ttl: 1200, max: 50 });

const warm = sessionMirror(KEYS.warmCacheDelta, {
  tokens: { cache: knownTokens },
  pairs: { cache: pairTokens },
  security: { cache: tokenSecurity },
  onChain: { cache: poolOnChain, rows: 200 },
  lastOnChain: { cache: lastKnownPoolOnChain, rows: 200 },
  results: { cache: recentResults, rows: 10 },
});

function rememberPoolOnChain(key, entry) {
  poolOnChain.set(key, entry);
  if (!entry.isRejected) lastKnownPoolOnChain.set(key, entry);
}

const cacheKey = (chain, addr) => `${chain || "auto"}:${String(addr || "").toLowerCase()}`;

function getEvmChain(slug) {
  const c = getChain(slug);
  return c && c.kind === "evm" ? c : null;
}

// Every fee tier the chains' own V3 factories report as enabled via `feeAmountTickSpacing(fee)`.
// Base additionally enables 0.02% (fee 200 -> tickSpacing 4); the other four chains expose only
// the four standard tiers, where a probe for 200 simply finds no pool.
// A token page's PoolKey budget: how far back one pool is looked up, and how many pools at all.
const SCAN_POOLKEY_CHUNKS = 2;
const SCAN_POOLKEY_LOOKUPS = 8;

const V3_PROBE_FEES = [100, 200, 500, 3000, 10000];
const V3_TICK_SPACING_BY_FEE = { 100: 1, 200: 4, 500: 10, 3000: 60, 10000: 200 };
const V4_PROBE_TIERS = [
  [500, 10],
  [3000, 60],
  [10000, 200],
  [20000, 200],
  [30000, 200],
  [40000, 200],
  [50000, 200],
  [100000, 200],
];

const isNonZeroSlotAddr = (hex) => {
  const addr = decodeAddress(hex);
  return !!addr && addr !== ZERO_ADDRESS;
};

/**
 * Direct on-chain RPC fallback safety check used when GoPlus doesn't index the chain yet
 * (e.g. Arc 5042, Elysium 99901), times out, or has no record for a brand-new contract.
 */
export async function fetchOnChainTokenSecurity(chainSlug, tokenAddr, { chainUnsupported = false, apiFailed = false, notIndexed = false, rateLimited = false } = {}) {
  const chain = getEvmChain(chainSlug);
  if (!chain || !isEvmAddress(tokenAddr)) {
    return { ...NO_SECURITY_DATA, chainUnsupported, apiFailed, notIndexed, rateLimited };
  }
  const [mcRes, codeHex, implSlot, beaconSlot, uupsSlot, ozImplSlot] = await Promise.all([
    evmMulticall(chain.slug, [
      { target: tokenAddr, allowFailure: true, callData: SELECTORS.OWNABLE_OWNER },
      { target: tokenAddr, allowFailure: true, callData: SELECTORS.OWNABLE_GET_OWNER },
      { target: tokenAddr, allowFailure: true, callData: SELECTORS.PAUSABLE_PAUSED },
      // Most upgradeable proxies expose implementation() publicly, which covers the proxies whose
      // implementation sits in a custom storage slot rather than the EIP-1967 one.
      { target: tokenAddr, allowFailure: true, callData: SELECTORS.PROXY_IMPLEMENTATION },
    ]),
    evmRpc(chain.slug, "eth_getCode", [tokenAddr, "latest"]),
    evmRpc(chain.slug, "eth_getStorageAt", [tokenAddr, PROXY_SLOTS.EIP1967_IMPL, "latest"]),
    evmRpc(chain.slug, "eth_getStorageAt", [tokenAddr, PROXY_SLOTS.EIP1967_BEACON, "latest"]),
    evmRpc(chain.slug, "eth_getStorageAt", [tokenAddr, PROXY_SLOTS.EIP1822_PROXIABLE, "latest"]),
    evmRpc(chain.slug, "eth_getStorageAt", [tokenAddr, PROXY_SLOTS.ZEPPELINOS_IMPL, "latest"]),
  ]);

  const ownerA = mcRes?.[0]?.success ? decodeAddress(mcRes[0].returnData) : null;
  const ownerB = mcRes?.[1]?.success ? decodeAddress(mcRes[1].returnData) : null;
  const pausedVal = mcRes?.[2]?.success ? decodeUint256(mcRes[2].returnData) : null;
  const calledImpl = mcRes?.[3]?.success ? decodeAddress(mcRes[3].returnData) : null;
  const slotImpl = decodeAddress(implSlot) || decodeAddress(ozImplSlot);
  const slotBeacon = decodeAddress(beaconSlot);
  const isProxySlot = isNonZeroSlotAddr(implSlot) || isNonZeroSlotAddr(beaconSlot)
    || isNonZeroSlotAddr(uupsSlot) || isNonZeroSlotAddr(ozImplSlot);
  const shell = analyzeEvmBytecode(typeof codeHex === "string" ? codeHex : "");

  // A proxy's own code holds none of the token's logic, so auditing it alone reports every proxied
  // token as harmless. Follow the implementation — from the EIP-1967 slot, the EIP-1167 stub, or a
  // beacon's implementation() — and audit the code that actually runs.
  let implAddr = (slotImpl && slotImpl !== ZERO_ADDRESS && slotImpl)
    || (calledImpl && calledImpl !== ZERO_ADDRESS && calledImpl)
    || shell.minimalProxyImpl;
  if (!implAddr && slotBeacon && slotBeacon !== ZERO_ADDRESS) {
    const viaBeacon = decodeAddress(await evmCall(chain.slug, slotBeacon, SELECTORS.PROXY_IMPLEMENTATION));
    if (viaBeacon && viaBeacon !== ZERO_ADDRESS) implAddr = viaBeacon;
  }
  let bytecode = shell;
  if (implAddr && implAddr !== ZERO_ADDRESS && implAddr.toLowerCase() !== tokenAddr.toLowerCase()) {
    const implCode = await evmRpc(chain.slug, "eth_getCode", [implAddr, "latest"]);
    bytecode = mergeBytecodeAudit(shell, analyzeEvmBytecode(typeof implCode === "string" ? implCode : ""));
  }

  return buildOnChainFallbackSecurity({
    bytecode,
    isProxySlot,
    // EIP-1167 clones hard-code their implementation in the stub: nothing about them can change.
    // Calling that "upgradeable" is simply wrong, and it was flagging a third of Arc's tokens.
    isImmutableClone: !isProxySlot && shell.isMinimalProxy && !shell.hasUpgradeFn,
    implementationAddress: implAddr && implAddr !== ZERO_ADDRESS ? implAddr : null,
    ownerAddress: ownerA || ownerB || null,
    isPausedNow: pausedVal === 1n,
    chainUnsupported,
    apiFailed,
    notIndexed,
    rateLimited,
  });
}

function fetchTokenSecurity(chainSlug, tokenAddr) {
  const chain = getEvmChain(chainSlug);
  if (!chain || !isEvmAddress(tokenAddr)) return Promise.resolve({ ...NO_SECURITY_DATA });
  const low = tokenAddr.toLowerCase();
  return tokenSecurity.load(`${chain.id}:${low}`, async () => {
    const meta = { failed: false };
    const res = await fetchJson(`${GOPLUS}/${chain.id}?contract_addresses=${encodeURIComponent(low)}`, {
      timeout: TIMEOUTS.goplus,
      meta,
    });
    if (!res || meta.failed) {
      return fetchOnChainTokenSecurity(chain.slug, low, { apiFailed: true });
    }
    const code = Number(res.code);
    if (code === 2022) {
      return fetchOnChainTokenSecurity(chain.slug, low, { chainUnsupported: true });
    }
    // The public tier answers 4029 ("too many requests") readily. Reporting that as "this token
    // isn't indexed yet" tells the user the wrong thing about their token and hides a retryable
    // outage, so every non-OK code is an outage, and only code 1 with no record is "not indexed".
    if (code !== 1) {
      return fetchOnChainTokenSecurity(chain.slug, low, { apiFailed: true, rateLimited: code === 4029 });
    }
    const entry = res?.result?.[low] || Object.values(res?.result || {})[0] || null;
    if (!entry) {
      return fetchOnChainTokenSecurity(chain.slug, low, { notIndexed: true });
    }
    return parseGoPlusSecurity(entry);
  });
}

async function resolveNativeUsdPrice(chain, existingPairs = []) {
  if (!chain.hasNativeQuote) return 1.0;
  for (const p of existingPairs) {
    if (normalizeChainSlug(p?.chainId) !== chain.slug) continue;
    const q = String(p?.quoteToken?.address || "").toLowerCase();
    if (q === ZERO_ADDRESS || (chain.wrappedNative && q === chain.wrappedNative.toLowerCase())) {
      const usd = Number(p.priceUsd);
      const nat = Number(p.priceNative);
      if (Number.isFinite(usd) && usd > 0 && Number.isFinite(nat) && nat > 0) {
        const price = usd / nat;
        nativeUsdCache.set(chain.slug, price);
        return price;
      }
    }
  }
  const cached = nativeUsdCache.get(chain.slug);
  if (cached != null) return cached;
  if (!chain.wrappedNative) return null;
  const data = await fetchJson(`${DEXSCREENER}/tokens/${encodeURIComponent(chain.wrappedNative)}`, { timeout: TIMEOUTS.pairRecheck });
  const pairs = Array.isArray(data?.pairs) ? data.pairs : [];
  const wrappedLow = chain.wrappedNative.toLowerCase();
  /** @type {number | null} */
  let best = null;
  let bestLiq = -1;
  for (const p of pairs) {
    if (normalizeChainSlug(p?.chainId) !== chain.slug) continue;
    const base = String(p?.baseToken?.address || "").toLowerCase();
    const quote = String(p?.quoteToken?.address || "").toLowerCase();
    const usd = Number(p?.priceUsd);
    const nat = Number(p?.priceNative);
    const liq = Number(p?.liquidity?.usd) || 0;
    /** @type {number | null} */
    let derived = null;
    if (base === wrappedLow && Number.isFinite(usd) && usd > 0) {
      derived = usd;
    } else if (quote === wrappedLow && Number.isFinite(usd) && usd > 0 && Number.isFinite(nat) && nat > 0) {
      derived = usd / nat;
    }
    if (derived != null && Number.isFinite(derived) && derived > 0 && liq > bestLiq) {
      best = derived;
      bestLiq = liq;
    }
  }
  if (best != null) nativeUsdCache.set(chain.slug, best);
  return best;
}

const cloneDiscoveredPair = (p) => ({
  ...p,
  baseToken: p.baseToken ? { ...p.baseToken } : p.baseToken,
  quoteToken: p.quoteToken ? { ...p.quoteToken } : p.quoteToken,
  volume: p.volume ? { ...p.volume } : p.volume,
  liquidity: p.liquidity ? { ...p.liquidity } : p.liquidity,
  priceChange: p.priceChange ? { ...p.priceChange } : p.priceChange,
  _deltaData: p._deltaData ? { ...p._deltaData } : p._deltaData,
});

/**
 * Pre-DexScreener on-chain pool discovery: probes Uniswap V3 Factory + Uniswap V4 StateView
 * across the chain's primary Delta quotes and standard fee tiers in 1 Multicall3 batch so
 * brand-new pools appear seconds after creation (flagged `awaitingDexListing: true`).
 */
export async function discoverOnChainPools(tokenAddress, chainSlug, existingPairs = []) {
  const chain = getEvmChain(chainSlug);
  if (!chain || !isEvmAddress(tokenAddress)) return [];
  const tokLow = tokenAddress.toLowerCase();
  const existingIds = new Set(
    (existingPairs || [])
      .filter((p) => normalizeChainSlug(p?.chainId) === chain.slug)
      .map((p) => String(p?.pairAddress || "").toLowerCase())
  );

  const v3Quotes = chain.trustedQuotes
    .filter((q) => q.address !== ZERO_ADDRESS && q.address.toLowerCase() !== tokLow)
    .slice(0, 3);
  const v4Quotes = chain.trustedQuotes
    .filter((q) => q.address.toLowerCase() !== tokLow && (q.address === ZERO_ADDRESS || q.kind === "usd"))
    .slice(0, 3);

  const cacheHit = onChainDiscovery.get(`${chain.slug}:${tokLow}`);
  if (cacheHit) {
    return cacheHit
      .filter((p) => !existingIds.has(String(p.pairAddress || "").toLowerCase()))
      .map(cloneDiscoveredPair);
  }

  /** @type {Array<{ target: string, allowFailure?: boolean, callData: string }>} */
  const probeCalls = [];
  /** @type {Array<{ kind: "v3", quote: any, fee: number, idx: number } | { kind: "v4", quote: any, fee: number, tickSpacing: number, currency0: string, currency1: string, poolId: string, idx: number }>} */
  const probeMeta = [];

  if (chain.contracts.v3Factory) {
    for (const q of v3Quotes) {
      for (const fee of V3_PROBE_FEES) {
        const idx = probeCalls.length;
        probeCalls.push({
          target: chain.contracts.v3Factory,
          allowFailure: true,
          callData: encodeGetPool(tokLow, q.address, fee),
        });
        probeMeta.push({ kind: "v3", quote: q, fee, idx });
      }
    }
  }

  if (chain.contracts.v4StateView) {
    for (const q of v4Quotes) {
      for (const [fee, tickSpacing] of V4_PROBE_TIERS) {
        const key = computeV4PoolId(tokLow, q.address, fee, tickSpacing, ZERO_ADDRESS);
        if (existingIds.has(key.poolId)) continue;
        const idx = probeCalls.length;
        probeCalls.push({
          target: chain.contracts.v4StateView,
          allowFailure: true,
          callData: encodeV4GetSlot0(key.poolId),
        });
        probeMeta.push({
          kind: "v4",
          quote: q,
          fee,
          tickSpacing,
          currency0: key.currency0,
          currency1: key.currency1,
          poolId: key.poolId,
          idx,
        });
      }
    }
  }

  // Hashing candidate PoolKeys can only ever find hookless pools, and most new V4 pools have a
  // hook — so ask the PoolManager's own Initialize log which pools this token actually has.
  const [probeRes, loggedPools] = await Promise.all([
    probeCalls.length ? evmMulticall(chain.slug, probeCalls) : Promise.resolve([]),
    chain.contracts.v4StateView ? v4PoolsForToken(chain.slug, tokLow).catch(() => []) : Promise.resolve([]),
  ]);
  if (!probeRes && !loggedPools.length) return [];

  /** @type {Array<any>} */
  const foundV3 = [];
  /** @type {Array<any>} */
  const foundV4 = [];
  /** @type {Array<any>} */
  const loggedV4 = [];

  const quoteFor = (addr) => chain.trustedQuotes.find((q) => q.address.toLowerCase() === addr);
  for (const key of loggedPools) {
    if (existingIds.has(key.poolId)) continue;
    const otherSide = key.currency0 === tokLow ? key.currency1 : key.currency0;
    const quote = quoteFor(otherSide);
    if (!quote) continue; // no trusted quote on the other side: nothing to price it against
    loggedV4.push({
      poolId: key.poolId,
      quote,
      fee: key.fee,
      tickSpacing: key.tickSpacing,
      hooks: key.hooks,
      dynamicFee: key.dynamicFee,
      currency0: key.currency0,
      currency1: key.currency1,
      slot0: null,
    });
  }

  for (const m of probeMeta) {
    const r = probeRes?.[m.idx];
    if (!r?.success) continue;
    if (m.kind === "v3") {
      const poolAddr = decodeAddress(r.returnData);
      if (poolAddr && poolAddr !== ZERO_ADDRESS && !existingIds.has(poolAddr)) {
        foundV3.push({ poolAddr, quote: m.quote, fee: m.fee, tickSpacing: V3_TICK_SPACING_BY_FEE[m.fee] || null });
      }
    } else {
      const s0 = decodeV4Slot0(r.returnData);
      if (s0 && !existingIds.has(m.poolId)) {
        foundV4.push({
          poolId: m.poolId,
          quote: m.quote,
          fee: m.fee,
          tickSpacing: m.tickSpacing,
          currency0: m.currency0,
          currency1: m.currency1,
          slot0: s0,
        });
      }
    }
  }

  if (!foundV3.length && !foundV4.length && !loggedV4.length) {
    onChainDiscovery.set(`${chain.slug}:${tokLow}`, []);
    return [];
  }

  /** @type {Array<{ target: string, allowFailure?: boolean, callData: string }>} */
  const detailCalls = [
    { target: tokLow, allowFailure: true, callData: SELECTORS.ERC20_SYMBOL },
    { target: tokLow, allowFailure: true, callData: SELECTORS.ERC20_NAME },
    { target: tokLow, allowFailure: true, callData: SELECTORS.ERC20_DECIMALS },
  ];
  const v3SlotsStart = detailCalls.length;
  for (const p of foundV3) {
    detailCalls.push({ target: p.poolAddr, allowFailure: true, callData: SELECTORS.V3_SLOT0 });
    detailCalls.push({ target: p.poolAddr, allowFailure: true, callData: SELECTORS.V3_LIQUIDITY });
  }
  // Pools found through Initialize logs still need their live state; the probed ones already have
  // slot0 from the probe batch, so only liquidity is read for those.
  const loggedSlotStart = detailCalls.length;
  for (const p of loggedV4) {
    detailCalls.push({ target: chain.contracts.v4StateView, allowFailure: true, callData: encodeV4GetSlot0(p.poolId) });
  }
  const allV4 = [...foundV4, ...loggedV4];
  const v4LiqStart = detailCalls.length;
  for (const p of allV4) {
    detailCalls.push({ target: chain.contracts.v4StateView, allowFailure: true, callData: encodeV4GetLiquidity(p.poolId) });
  }

  const [detailRes, nativeUsd] = await Promise.all([
    evmMulticall(chain.slug, detailCalls),
    resolveNativeUsdPrice(chain, existingPairs),
  ]);

  const tokSym = (detailRes?.[0]?.success ? decodeErc20String(detailRes[0].returnData) : null) || `${tokLow.slice(0, 6)}…`;
  const tokName = (detailRes?.[1]?.success ? decodeErc20String(detailRes[1].returnData) : null) || tokSym;
  const tokDecBig = detailRes?.[2]?.success ? decodeUint256(detailRes[2].returnData) : null;
  const tokDec = tokDecBig != null && tokDecBig <= 36n ? Number(tokDecBig) : 18;

  const hasExistingDelta = (existingPairs || []).some((p) => isShownPool(p) && normalizeChainSlug(p?.chainId) === chain.slug);
  /** @type {any[]} */
  const discovered = [];

  const pricePair = (sqrtPriceX96, tokIs0, quote) => {
    const d0 = tokIs0 ? tokDec : quote.decimals;
    const d1 = tokIs0 ? quote.decimals : tokDec;
    const p0in1 = priceFromSqrtPriceX96(sqrtPriceX96, d0, d1);
    if (p0in1 == null || p0in1 <= 0) return { priceNative: null, priceUsd: null };
    const priceInQuote = tokIs0 ? p0in1 : 1 / p0in1;
    if (!Number.isFinite(priceInQuote) || priceInQuote <= 0) return { priceNative: null, priceUsd: null };
    const quoteUsd = isStableUsdAddress(chain.slug, quote.address) ? 1.0 : nativeUsd;
    const priceUsd = quoteUsd != null ? priceInQuote * quoteUsd : null;
    return {
      priceNative: String(priceInQuote),
      priceUsd: priceUsd != null && Number.isFinite(priceUsd) ? String(priceUsd) : null,
    };
  };

  for (let i = 0; i < foundV3.length; i++) {
    const item = foundV3[i];
    const s0Res = detailRes?.[v3SlotsStart + i * 2];
    const liqRes = detailRes?.[v3SlotsStart + i * 2 + 1];
    const s0 = s0Res?.success ? decodeV3Slot0(s0Res.returnData) : null;
    const liq = liqRes?.success ? decodeUint256(liqRes.returnData) : null;
    if (!s0) continue;
    const hasLiq = liq != null && liq > 0n;
    if (!hasLiq && hasExistingDelta) continue;

    const tokIs0 = tokLow < item.quote.address.toLowerCase();
    const { priceNative, priceUsd } = pricePair(s0.sqrtPriceX96, tokIs0, item.quote);
    const feeTierPct = Number((item.fee / 10000).toFixed(4));
    /** @type {any} */
    const pair = {
      chainId: chain.slug,
      dexId: "uniswap",
      labels: ["v3"],
      pairAddress: item.poolAddr,
      baseToken: { address: tokenAddress, symbol: tokSym, name: tokName },
      quoteToken: { address: item.quote.address, symbol: item.quote.symbol, name: item.quote.name },
      priceNative,
      priceUsd,
      volume: { h24: null },
      liquidity: { usd: null },
      priceChange: { h24: null },
      awaitingDexListing: true,
    };
    pair._deltaData = buildDeltaData(pair, {
      type: "Uniswap V3",
      feeTierPct,
      tickSpacing: item.tickSpacing,
      isExact: true,
      awaitingDexListing: true,
      onChainLiquidity: hasLiq,
    });
    rememberPoolOnChain(`${chain.slug}:${item.poolAddr.toLowerCase()}`, {
      type: "Uniswap V3",
      feeTierPct,
      tickSpacing: item.tickSpacing,
    });
    discovered.push(pair);
  }

  for (let i = 0; i < loggedV4.length; i++) {
    const sRes = detailRes?.[loggedSlotStart + i];
    if (sRes?.success) loggedV4[i].slot0 = decodeV4Slot0(sRes.returnData);
  }

  for (let i = 0; i < allV4.length; i++) {
    const item = allV4[i];
    if (!item.slot0) continue; // pool id never initialised on this chain
    const liqRes = detailRes?.[v4LiqStart + i];
    const liq = liqRes?.success ? decodeUint256(liqRes.returnData) : null;
    const hasLiq = liq != null && liq > 0n;
    if (!hasLiq && hasExistingDelta) continue;

    const tokIs0 = item.currency0 === tokLow;
    const { priceNative, priceUsd } = pricePair(item.slot0.sqrtPriceX96, tokIs0, item.quote);
    // A PoolKey from the Initialize log is proof; slot0's lpFee is only the hook's current value.
    const feeTierPct = item.dynamicFee
      ? null
      : (item.hooks != null
        ? Number((item.fee / 10000).toFixed(4))
        : (item.slot0.feeTierPct ?? Number((item.fee / 10000).toFixed(4))));
    /** @type {any} */
    const pair = {
      chainId: chain.slug,
      dexId: "uniswap",
      labels: ["v4"],
      pairAddress: item.poolId,
      baseToken: { address: tokenAddress, symbol: tokSym, name: tokName },
      quoteToken: { address: item.quote.address, symbol: item.quote.symbol, name: item.quote.name },
      priceNative,
      priceUsd,
      volume: { h24: null },
      liquidity: { usd: null },
      priceChange: { h24: null },
      awaitingDexListing: true,
    };
    pair._deltaData = buildDeltaData(pair, {
      type: "Uniswap V4",
      feeTierPct,
      tickSpacing: item.tickSpacing,
      hooks: item.hooks ?? null,
      dynamicFee: !!item.dynamicFee,
      isExact: true,
      awaitingDexListing: true,
      onChainLiquidity: hasLiq,
    });
    rememberPoolOnChain(`${chain.slug}:${item.poolId.toLowerCase()}`, {
      type: "Uniswap V4",
      feeTierPct,
      tickSpacing: item.tickSpacing,
      hooks: item.hooks ?? null,
      dynamicFee: !!item.dynamicFee,
      feeUnknowable: !!pair._deltaData.feeUnknowable,
    });
    discovered.push(pair);
  }

  onChainDiscovery.set(`${chain.slug}:${tokLow}`, discovered);
  return discovered
    .filter((p) => !existingIds.has(String(p.pairAddress || "").toLowerCase()))
    .map(cloneDiscoveredPair);
}

/**
 * Starts ONE Multicall3 `aggregate3` RPC batch for top Uniswap V3 & V4 pools on `chainSlug`
 * immediately, so fee enrichment never waits behind GoPlus latency or on-chain discovery bursts.
 */
function startDeltaEnrichment(pairs, chainSlug) {
  const chain = getEvmChain(chainSlug);
  const candidates = pairs
    .filter((p) => isSupportedDeltaPair(p) && normalizeChainSlug(p.chainId) === chainSlug)
    .sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));

  /** @type {any[]} */
  const toQuery = [];
  /** @type {Array<{ target: string, allowFailure?: boolean, callData: string }>} */
  const callSpecs = [];
  const top = candidates.slice(0, DETAILED_POOLS);

  for (const p of top) {
    const type = classifyPoolType(p);
    if (!type || !p.pairAddress) continue;
    const key = `${chainSlug}:${p.pairAddress.toLowerCase()}`;
    const cached = poolOnChain.get(key);
    if (cached) {
      if (cached.isRejected) {
        p._deltaData = { ...buildDeltaData(p, { type }), isRejected: true };
      } else {
        p._deltaData = buildDeltaData(p, {
          type,
          feeTierPct: cached.feeTierPct,
          tickSpacing: cached.tickSpacing,
          hooks: cached.hooks ?? null,
          dynamicFee: !!cached.dynamicFee,
          feeUnknowable: !!cached.feeUnknowable,
          isExact: cached.feeTierPct != null,
        });
      }
      continue;
    }
    if (type === "Uniswap V3" && isEvmAddress(p.pairAddress)) {
      const labels = (p.labels || []).map((l) => String(l).toLowerCase());
      const dexId = String(p.dexId || "").toLowerCase();
      const unlabeledV3 = !labels.includes("v3") && dexId !== "uniswap_v3" && dexId !== "uniswapv3";
      const feeIdx = callSpecs.length;
      callSpecs.push({ target: p.pairAddress, allowFailure: true, callData: SELECTORS.V3_FEE });
      const tsIdx = callSpecs.length;
      callSpecs.push({ target: p.pairAddress, allowFailure: true, callData: SELECTORS.V3_TICK_SPACING });
      toQuery.push({ pair: p, type, key, feeIdx, tsIdx, unlabeledV3 });
    } else if (type === "Uniswap V4" && isV4PoolId(p.pairAddress) && chain?.contracts.v4StateView) {
      const slot0Idx = callSpecs.length;
      callSpecs.push({ target: chain.contracts.v4StateView, allowFailure: true, callData: encodeV4GetSlot0(p.pairAddress) });
      toQuery.push({ pair: p, type, key, slot0Idx, unlabeledV3: false });
    }
  }

  // A V4 pool's tickSpacing and hooks exist in no contract getter — only in the PoolManager's
  // Initialize log — so resolve those alongside the fee batch instead of guessing by hashing.
  const v4Ids = toQuery.filter((q) => q.type === "Uniswap V4").map((q) => q.pair.pairAddress);

  return {
    chainSlug,
    candidates,
    toQuery,
    callSpecs,
    promise: callSpecs.length ? evmMulticall(chainSlug, callSpecs) : Promise.resolve([]),
    // Bounded on purpose: a token page must stay fast, and on a chain whose RPC serves one log
    // query at a time an unbounded per-pool walk would starve the fee batch and trip rate limits.
    poolKeys: v4Ids.length
      ? v4PoolKeys(chainSlug, v4Ids, { maxChunks: SCAN_POOLKEY_CHUNKS, maxLookups: SCAN_POOLKEY_LOOKUPS })
        .catch(() => new Map())
      : Promise.resolve(new Map()),
  };
}

function nativeAliasesForChain(chain) {
  if (!chain) return [];
  const out = [];
  if (chain.wrappedNative) out.push(chain.wrappedNative);
  for (const q of chain.trustedQuotes || []) {
    if (q.address === ZERO_ADDRESS) continue;
    if (q.kind === "native" || (!chain.hasNativeQuote && q.kind === "usd")) out.push(q.address);
  }
  return out;
}

/**
 * Applies Multicall3 fee/tickSpacing results, falling back to GoPlus `dex[].pool_fee` and
 * `lastKnownPoolOnChain` when RPC fails, and marks `meta.failed = true` on RPC failure so
 * degraded payloads are never cached over complete ones.
 */
/**
 * @param {any} plan
 * @param {any} rawMcResults
 * @param {Record<string, number> | null} goPlusDexFees
 * @param {{ failed: boolean } | null} meta
 * @param {Map<string, any> | null} [poolKeys] - exact V4 PoolKeys from the PoolManager's Initialize logs
 */
function finishDeltaEnrichment(plan, rawMcResults, goPlusDexFees, meta, poolKeys = null) {
  const { chainSlug, candidates, toQuery, callSpecs } = plan;
  const chain = getEvmChain(chainSlug);
  const nativeAliases = nativeAliasesForChain(chain);
  // Verified launchpad hooks plus every hook seen in a real Initialize log this session.
  const knownV4Hooks = hooksForChain(chainSlug);
  const mcOk = callSpecs.length === 0 || (Array.isArray(rawMcResults) && rawMcResults.length === callSpecs.length);
  const mcResults = mcOk ? rawMcResults : null;
  if (!mcOk && meta) meta.failed = true;

  for (const item of toQuery) {
    /** @type {number | null} */
    let feeTierPct = null;
    /** @type {number | null} */
    let tickSpacing = null;
    /** @type {string | null} */
    let hooks = null;
    let dynamicFee = false;
    // A V4 pool reporting lpFee 0 that we could not prove a PoolKey for: the fee is unknown.
    let unprovenZeroFee = false;
    let isRejected = false;

    if (mcResults && item.type === "Uniswap V3" && item.feeIdx != null && item.tsIdx != null) {
      const feeRes = mcResults[item.feeIdx];
      const tsRes = mcResults[item.tsIdx];
      if (feeRes?.success) {
        const ppm = decodeUint256(feeRes.returnData);
        if (ppm != null && ppm <= 1_000_000n) feeTierPct = Number((Number(ppm) / 10000).toFixed(4));
      }
      if (tsRes?.success) {
        const ts = decodeUint256(tsRes.returnData);
        if (ts != null && ts > 0n && ts <= 32768n) tickSpacing = Number(ts);
      }
      if (item.unlabeledV3 && !feeRes?.success && !tsRes?.success) {
        isRejected = true;
      }
    } else if (item.type === "Uniswap V4") {
      const key = poolKeys?.get(String(item.pair.pairAddress).toLowerCase())
        || cachedV4PoolKey(chainSlug, item.pair.pairAddress);
      const s0Res = mcResults && item.slot0Idx != null ? mcResults[item.slot0Idx] : null;
      const decoded = s0Res?.success ? decodeV4Slot0(s0Res.returnData) : null;

      if (key) {
        // Exact PoolKey: tickSpacing and hooks are proven, not guessed.
        tickSpacing = key.tickSpacing;
        hooks = key.hooks;
        dynamicFee = key.dynamicFee;
        // The LP fee is only knowable when the PoolKey sets it and no hook can override or take it.
        // A dynamic-fee pool, or a 0-fee pool behind a hook, earns through the hook — an amount no
        // public read exposes — so the fee tier stays unknown instead of a believable "0%".
        feeTierPct = !key.dynamicFee && (key.fee > 0 || !hookTakesFees(key.hooks))
          ? Number((key.fee / 10000).toFixed(4))
          : null;
      } else if (decoded?.feeTierPct != null) {
        // slot0's lpFee reads 0 both for a genuinely 0%-fee pool and for one whose hook sets the
        // fee per swap. Without the PoolKey the two are indistinguishable, so 0 stays unknown
        // rather than being printed as a verified 0% with $0.00 of fees beside real volume.
        if (decoded.lpFeePpm > 0) {
          feeTierPct = decoded.feeTierPct;
        } else {
          unprovenZeroFee = true;
        }
        tickSpacing = resolveV4TickSpacing(
          item.pair.pairAddress,
          item.pair.baseToken?.address,
          item.pair.quoteToken?.address,
          decoded.lpFeePpm,
          { nativeAliases, hooks: knownV4Hooks }
        );
      }
    }

    if (isRejected) {
      rememberPoolOnChain(item.key, { type: item.type, isRejected: true });
      item.pair._deltaData = { ...buildDeltaData(item.pair, { type: item.type }), isRejected: true };
      continue;
    }

    const fromRpc = feeTierPct != null;
    const lowPair = item.pair.pairAddress.toLowerCase();
    // When the PoolKey proved the fee is the hook's to set or to keep, no fallback may invent one:
    // GoPlus's pool_fee and a cached tier would both read as a fact the chain does not support.
    const feeUnknowable = feeTierPct == null && (dynamicFee || unprovenZeroFee || hookTakesFees(hooks));
    if (feeTierPct == null && !feeUnknowable && goPlusDexFees && goPlusDexFees[lowPair] != null) {
      feeTierPct = goPlusDexFees[lowPair];
    }

    const lastKnown = lastKnownPoolOnChain.get(item.key);
    let fromFallback = false;
    if (feeTierPct == null && !feeUnknowable && lastKnown?.feeTierPct != null) {
      feeTierPct = lastKnown.feeTierPct;
      fromFallback = true;
    }
    if (tickSpacing == null && lastKnown?.tickSpacing != null) {
      tickSpacing = lastKnown.tickSpacing;
    }
    if (hooks == null && lastKnown?.hooks != null) {
      hooks = lastKnown.hooks;
      dynamicFee = !!lastKnown.dynamicFee;
    }

    if (mcResults && (feeTierPct != null || tickSpacing != null || hooks != null)) {
      rememberPoolOnChain(item.key, { type: item.type, feeTierPct, tickSpacing, hooks, dynamicFee, feeUnknowable });
    }
    item.pair._deltaData = buildDeltaData(item.pair, {
      type: item.type,
      feeTierPct,
      tickSpacing,
      hooks,
      dynamicFee,
      feeUnknowable,
      isExact: fromRpc || (feeTierPct != null && !fromFallback && !!mcResults),
    });
  }

  for (const p of candidates.slice(DETAILED_POOLS)) {
    const type = classifyPoolType(p);
    if (!type) continue;
    const lowPair = String(p.pairAddress || "").toLowerCase();
    const key = `${chainSlug}:${lowPair}`;
    const known = poolOnChain.get(key) || lastKnownPoolOnChain.get(key);
    const fee = known?.feeUnknowable ? null : (known?.feeTierPct ?? goPlusDexFees?.[lowPair] ?? null);
    const ts = known?.tickSpacing ?? null;
    p._deltaData = buildDeltaData(p, {
      type, feeTierPct: fee, tickSpacing: ts,
      hooks: known?.hooks ?? null, dynamicFee: !!known?.dynamicFee,
      feeUnknowable: !!known?.feeUnknowable, isExact: false,
    });
  }
}

const copyPair = (p) => (p._deltaData ? { ...p, _deltaData: { ...p._deltaData } } : { ...p });

/**
 * @param {{ chain: string | null, tokenAddress: string, pairs: any[], names: any, prices: any,
 *   rugTelemetry: any, partial: boolean, seq: number, otherChains?: string[] }} input
 */
function makePayload({ chain, tokenAddress, pairs, names, prices, rugTelemetry, partial, seq, otherChains = [] }) {
  return {
    chain,
    otherChains,
    tokenAddress,
    tokenSymbol: names.tokenSymbol,
    tokenName: names.tokenName,
    allPairs: pairs
      .filter((p) => isShownPool(p) && (!chain || normalizeChainSlug(p.chainId) === chain))
      .map(copyPair),
    benchmarkPrice: prices.benchmarkPrice,
    marketCap: prices.marketCap,
    rugTelemetry,
    partial,
    seq,
  };
}

/**
 * @param {string} addr
 * @param {{ chain?: string | null, addressKind?: string, enabledChains?: Record<string, boolean> | null, nextSeq: () => number }} opts
 */
async function resolveAndFetchPools(addr, { chain = null, addressKind = "unknown", enabledChains = null, nextSeq }) {
  await warm.ready;
  const meta = { failed: false };
  const activeEvmChains = EVM_CHAIN_SLUGS.filter((slug) => !enabledChains || isChainEnabled(slug, enabledChains));
  const fallbackChain = activeEvmChains[0] || "robinhood";
  let resolvedChain = normalizeChainSlug(chain);
  if (resolvedChain === "solana") resolvedChain = null;
  let tokenAddress = addr;
  /** @type {any[]} */
  let allPairs = [];


  // Every chain's pairs for the resolved token, before the active chain is filtered out of them:
  // the only place that still knows the token exists elsewhere.
  /** @type {any[]} */
  let allChainPairs = [];
  const pairsOf = (answer) => {
    const list = Array.isArray(answer?.pairs) ? answer.pairs : [];
    if (list.length) allChainPairs = list;
    return list;
  };
  const fetchDexTokens = (tok) => fetchJson(`${DEXSCREENER}/tokens/${encodeURIComponent(tok)}`, { timeout: TIMEOUTS.dexscreener, meta });
  const fetchDexPair = (c, pairAddr, /** @type {number} */ timeout = TIMEOUTS.dexscreener) =>
    fetchJson(`${DEXSCREENER}/pairs/${encodeURIComponent(c)}/${encodeURIComponent(pairAddr)}`, { timeout, meta });

  const filterChainPairs = (list, c) => (c ? list.filter((p) => normalizeChainSlug(p.chainId) === c) : list);

  const key = cacheKey(resolvedChain, addr);
  const rememberedPair = pairTokens.get(key);
  if (rememberedPair) {
    tokenAddress = rememberedPair.address;
    resolvedChain = rememberedPair.chain;
  }

  const isKnownToken = knownTokens.has(cacheKey(resolvedChain, tokenAddress));

  if (isV4PoolId(addr) || (addressKind === "pair" && !isKnownToken && !rememberedPair)) {
    const chainsToTry = resolvedChain ? [resolvedChain] : activeEvmChains;
    const answers = await Promise.all(chainsToTry.map((c) => fetchDexPair(c, addr)));
    for (let i = 0; i < answers.length; i++) {
      const parsed = targetTokenOfPair(answers[i], chainsToTry[i]);
      if (parsed.address && parsed.chain && parsed.chain !== "solana") {
        tokenAddress = parsed.address;
        resolvedChain = parsed.chain;
        pairTokens.set(key, { address: tokenAddress, chain: resolvedChain });
        const tokRes = await fetchDexTokens(tokenAddress);
        allPairs = filterChainPairs(pairsOf(tokRes), resolvedChain);
        if (!allPairs.length && parsed.pair) allPairs = [parsed.pair];
        break;
      }
    }
  } else {
    const tokenReq = fetchDexTokens(tokenAddress);
    const pairReq = !isKnownToken && !rememberedPair && addressKind !== "token" && resolvedChain
      ? fetchDexPair(resolvedChain, addr, TIMEOUTS.pairRecheck)
      : Promise.resolve(null);
    const [tokRes, pairRes] = await Promise.all([tokenReq, pairReq]);
    const rawPairs = pairsOf(tokRes);
    if (!resolvedChain) {
      resolvedChain = pickBestSupportedChain(rawPairs, enabledChains);
    }
    allPairs = filterChainPairs(rawPairs, resolvedChain);

    if (allPairs.length > 0 && resolvedChain && isEvmAddress(tokenAddress)) {
      knownTokens.set(cacheKey(resolvedChain, tokenAddress), true);
    } else if (pairRes) {
      const parsed = targetTokenOfPair(pairRes, resolvedChain);
      if (parsed.address && parsed.chain && parsed.address.toLowerCase() !== addr.toLowerCase()) {
        tokenAddress = parsed.address;
        resolvedChain = parsed.chain;
        pairTokens.set(key, { address: tokenAddress, chain: resolvedChain });
        const res2 = await fetchDexTokens(tokenAddress);
        allPairs = filterChainPairs(pairsOf(res2), resolvedChain);
        if (!allPairs.length && parsed.pair) allPairs = [parsed.pair];
      } else if (parsed.pair && parsed.chain) {
        resolvedChain = parsed.chain;
        allPairs = [parsed.pair];
      }
    } else if (!allPairs.length && !resolvedChain && isEvmAddress(addr)) {
      const probes = await Promise.all(activeEvmChains.map((c) => fetchDexPair(c, addr, TIMEOUTS.pairRecheck)));
      for (let i = 0; i < probes.length; i++) {
        const parsed = targetTokenOfPair(probes[i], activeEvmChains[i]);
        if (parsed.address && parsed.chain && parsed.chain !== "solana") {
          tokenAddress = parsed.address;
          resolvedChain = parsed.chain;
          pairTokens.set(key, { address: tokenAddress, chain: resolvedChain });
          const res2 = await fetchDexTokens(tokenAddress);
          allPairs = filterChainPairs(pairsOf(res2), resolvedChain);
          if (!allPairs.length && parsed.pair) allPairs = [parsed.pair];
          break;
        }
      }
    }
  }

  /** @type {string | null} */
  let pickedChain = resolvedChain || (normalizeChainSlug(chain) !== "solana" ? normalizeChainSlug(chain) : null);
  /** @type {any[]} */
  let preDiscoveredPairs = [];
  if (!pickedChain && isEvmAddress(tokenAddress) && allPairs.length === 0) {
    const perChain = await Promise.all(
      activeEvmChains.map(async (slug) => ({
        slug,
        pairs: await discoverOnChainPools(tokenAddress, slug, []).catch(() => []),
      }))
    );
    const hit = perChain.find((r) => r.pairs.length > 0);
    if (hit) {
      pickedChain = normalizeChainSlug(hit.slug) || fallbackChain;
      preDiscoveredPairs = hit.pairs;
    } else {
      pickedChain = fallbackChain;
    }
  }
  const finalChain = pickedChain || fallbackChain;

  // Fire the lightweight pool-fee Multicall3 before GoPlus / on-chain discovery so fee enrichment
  // gets first crack at public RPCs and never waits behind a slow GoPlus response.
  const enrichPlan = startDeltaEnrichment(allPairs, finalChain);

  // Never query GoPlus with an unresolved pair/ambiguous address when DexScreener failed with 0 pairs
  const isResolvedToken =
    allPairs.length > 0 ||
    preDiscoveredPairs.length > 0 ||
    addressKind === "token" ||
    isKnownToken ||
    !!rememberedPair ||
    !meta.failed;
  const secPromise = isEvmAddress(tokenAddress) && isResolvedToken
    ? fetchTokenSecurity(finalChain, tokenAddress)
    : Promise.resolve({ ...NO_SECURITY_DATA, apiFailed: meta.failed });

  const shownCount = allPairs.filter((p) => isShownPool(p) && normalizeChainSlug(p.chainId) === finalChain).length;
  const shouldProbeOnChain = preDiscoveredPairs.length === 0 && isEvmAddress(tokenAddress) && (
    shownCount === 0 ||
    !allPairs.some((p) => classifyPoolType(p) === "Uniswap V4" && normalizeChainSlug(p.chainId) === finalChain)
  );
  const discoveryPromise = shouldProbeOnChain
    ? discoverOnChainPools(tokenAddress, finalChain, allPairs).catch(() => [])
    : Promise.resolve(preDiscoveredPairs);

  const [mcResults, sec, discoveredPairs, poolKeys] = await Promise.all([
    enrichPlan.promise, secPromise, discoveryPromise, enrichPlan.poolKeys,
  ]);
  finishDeltaEnrichment(enrichPlan, mcResults, sec?.dexFees || null, meta, poolKeys);

  if (discoveredPairs.length) {
    const existing = new Set(allPairs.map((p) => String(p?.pairAddress || "").toLowerCase()));
    for (const dp of discoveredPairs) {
      const id = String(dp?.pairAddress || "").toLowerCase();
      if (id && !existing.has(id)) {
        allPairs.push(dp);
        existing.add(id);
      }
    }
  }

  // Only one chain's pools are ever shown, and the same address is routinely deployed across EVM
  // chains — so name the other enabled chains that also have pools instead of dropping them
  // without a word.
  const otherChains = otherSupportedChains(allChainPairs, finalChain, enabledChains);

  repairQuotePrices(allPairs, tokenAddress, finalChain);
  const names = tokenNames(allPairs, tokenAddress);
  const prices = benchmark(allPairs, tokenAddress, finalChain);
  const createdAtMs = earliestCreatedMs(allPairs);
  let buys24h = 0;
  let hasTxns = false;
  for (const p of allPairs) {
    if (normalizeChainSlug(p?.chainId) !== finalChain) continue;
    const b = Number(p?.txns?.h24?.buys);
    if (Number.isFinite(b) && b >= 0) {
      buys24h += b;
      hasTxns = true;
    }
  }

  return makePayload({
    chain: finalChain,
    tokenAddress,
    pairs: allPairs,
    names,
    prices,
    otherChains,
    rugTelemetry: {
      security: sec,
      holders: sec?.holderCount ?? null,
      buys24h: hasTxns ? buys24h : null,
      fdvUsd: prices.marketCap,
      createdAtMs,
    },
    partial: meta.failed,
    seq: nextSeq(),
  });
}

const scans = new Map();

/**
 * @param {string} addr
 * @param {{ chain?: string | null, addressKind?: string, enabledChains?: Record<string, boolean> | null, nextSeq: () => number, emitFresh?: (data: any) => void }} opts
 */
export function getDeltaPools(addr, { chain = null, addressKind = "unknown", enabledChains = null, nextSeq, emitFresh }) {
  const key = cacheKey(normalizeChainSlug(chain), addr);
  const settled = justSettled.get(key);
  if (settled) return Promise.resolve(settled);

  const running = scans.get(key);
  if (running) return running;

  /** @type {Promise<any> | null} */
  let scan = null;
  const end = () => {
    if (scans.get(key) === scan) scans.delete(key);
  };
  scan = resolveAndFetchPools(addr, { chain, addressKind, enabledChains, nextSeq }).then(
    (data) => {
      end();
      if (!data.partial) {
        justSettled.set(key, data);
        recentResults.set(key, data);
        if (data.tokenAddress) {
          recentResults.set(cacheKey(data.chain, data.tokenAddress), data);
        }
      }
      emitFresh?.(data);
      return data;
    },
    (err) => {
      end();
      throw err;
    }
  );
  scans.set(key, scan);
  return scan;
}

/**
 * @param {string} addr
 * @param {{ chain?: string | null, addressKind?: string, fast?: boolean, tabId?: number | null, enabledChains?: Record<string, boolean> | null, nextSeq: () => number, emitFresh?: (data: any) => void }} opts
 */
export function serveDeltaPools(addr, { chain = null, addressKind = "unknown", fast = true, tabId = null, enabledChains = null, nextSeq, emitFresh }) {
  const ok = (data) => ({ success: true, data });
  const fail = (err) => {
    console.error("[MetAgent Background] Error resolving EVM pools:", err);
    return { success: false, error: err?.message || "Failed to fetch pools" };
  };
  const push = (data) => {
    if (data) sendToTab(tabId, { type: MSG.POOLS_ENRICHED, requestedAddr: addr, chain: data.chain, data });
  };

  if (!fast) return getDeltaPools(addr, { chain, addressKind, enabledChains, nextSeq, emitFresh }).then(ok, fail);

  const key = cacheKey(normalizeChainSlug(chain), addr);
  return new Promise((reply) => {
    warm.whenReady(() => {
      const settled = justSettled.get(key);
      if (settled) return reply(ok(settled));

      const remembered = pairTokens.get(key);
      const recent = recentResults.get(key)
        ?? (remembered ? recentResults.get(cacheKey(remembered.chain, remembered.address)) : undefined);
      if (recent) {
        reply(ok({ ...recent, stale: true }));
        getDeltaPools(addr, { chain, addressKind, enabledChains, nextSeq, emitFresh }).then(push, () => {});
        return;
      }

      getDeltaPools(addr, { chain, addressKind, enabledChains, nextSeq, emitFresh }).then((data) => reply(ok(data)), (err) => reply(fail(err)));
    });
  });
}
