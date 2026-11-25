/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: reading API answers
   Pure functions (no requests, no state) that turn Meteora Data
   API, DexScreener, and EVM Multicall3 answers into MetAgent's
   pool, safety signal, and benchmark shapes.
   ────────────────────────────────────────────────────────────── */

import { toFiniteNumber } from "../shared/protocol.js";
import { isEvmAddress, ZERO_ADDRESS, hookTakesFees } from "../shared/evm.js";
import {
  normalizeChainSlug, isEvmChain, isChainEnabled,
  isTrustedQuoteAddress, isNativeQuoteAddress, isStableUsdAddress,
} from "../shared/chains.js";
import {
  STABLE_USD_MINTS_LOWER, TRUSTED_QUOTE_MINTS_LOWER, SOL_MINTS_LOWER, tokenUsdPrice,
  isShownPool, classifyPoolType,
} from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { normalizeEpochMs } from "../shared/rugcheck.js";

// A finite number from a number or numeric string, else null
export const num = toFiniteNumber;

// The side of a Meteora Data API pool that holds `mint`: { token, other, isX }, or null
function mintSide(mPool, mint) {
  const m = String(mint || "").toLowerCase();
  if (!m || !mPool) return null;
  if (mPool.token_x?.address?.toLowerCase() === m) return { token: mPool.token_x, other: mPool.token_y, isX: true };
  if (mPool.token_y?.address?.toLowerCase() === m) return { token: mPool.token_y, other: mPool.token_x, isX: false };
  return null;
}

/**
 * The live USD price of `tokenMint` in a Meteora Data API pool, from its `current_price`
 * (token_y per 1 token_x) and the quote token's USD price, plus the token's own USD oracle
 * price (`tokenOracleUsd`) and the other token's mint and USD price (`quoteMint`, `quoteUsd`)
 * from the same snapshot.
 */
export function meteoraPoolUsdPrice(mPool, tokenMint) {
  const side = mintSide(mPool, tokenMint);
  if (!side) return { poolUsdPrice: null, tokenOracleUsd: null, quoteMint: null, quoteUsd: null };
  const oracle = num(side.token?.price);
  const tokenOracleUsd = oracle != null && oracle > 0 ? oracle : null;
  const quoteMint = isPublicKey(side.other?.address) ? side.other.address : null;
  let quoteUsd = num(side.other?.price);
  if ((quoteUsd == null || quoteUsd <= 0) && STABLE_USD_MINTS_LOWER.has(String(quoteMint || "").toLowerCase())) quoteUsd = 1;
  if (quoteUsd == null || quoteUsd <= 0) quoteUsd = null;

  const current = num(mPool.current_price);
  if (current == null || current <= 0 || quoteUsd == null) return { poolUsdPrice: null, tokenOracleUsd, quoteMint, quoteUsd };

  const price = side.isX ? current * quoteUsd : quoteUsd / current;
  return { poolUsdPrice: Number.isFinite(price) && price > 0 ? price : null, tokenOracleUsd, quoteMint, quoteUsd };
}

/**
 * A Meteora Data API pool (`/pools/<address>` or a search result) as the `_meteoraData` that
 * src/scan/payload.js normalizePair reads. The only parser of that API's pool fields.
 *   type: "DLMM" | "DAMM v2"   tokenMint: the watched token (for its price in this pool), optional
 */
export function meteoraData(info, type, tokenMint = null) {
  const { poolUsdPrice, tokenOracleUsd, quoteMint, quoteUsd } = meteoraPoolUsdPrice(info, tokenMint);
  return {
    fee24h: num(info.fees?.["24h"]),
    // 24h fees / TVL in %. The API's `apr` (DLMM only) is not yearly: it is this same number
    // (checked 12 Nov 2026), so it isn't read. The yearly APR is this × 365 (normalizePair).
    feeTvlRatio24h: num(info.fee_tvl_ratio?.["24h"]),
    tvl: num(info.tvl), // dust TVL (< $0.001) is zeroed in normalizePair
    baseFeePct: num(info.pool_config?.base_fee_pct),
    binStep: num(info.pool_config?.bin_step ?? info.bin_step),
    poolUsdPrice,
    tokenOracleUsd,
    quoteMint,   // the pool's other token, and its USD price per Meteora (used by repairQuotePrices)
    quoteUsd,
    verifiedType: type,
    isDlmm: type === "DLMM",
    isDammV2: type === "DAMM v2",
    isExact: true,
    // On-chain token order, for the pool name (see poolDisplayName)
    tokenXSymbol: info.token_x?.symbol || null,
    tokenYSymbol: info.token_y?.symbol || null,
  };
}

/**
 * `_meteoraData` estimated from a pair's DexScreener numbers, for a pool whose exact details
 * aren't loaded. An unknown fee tier or bin step stays null (shown as "—"), never a guess, so
 * fees are only estimated from volume when the fee tier is known.
 */
export function estimateMeteoraData(p, type) {
  const isDlmm = type === "DLMM";
  const baseFeePct = p._meteoraData?.baseFeePct ?? null;
  const tvl = Math.max(0, num(p._meteoraData?.tvl ?? p.liquidity?.usd) ?? 0);
  const fee24h = baseFeePct != null ? ((p.volume?.h24 || 0) * baseFeePct) / 100 : null;
  const feeTvlRatio24h = fee24h != null && tvl >= 1 ? (fee24h / tvl) * 100 : null;
  return {
    fee24h,
    feeTvlRatio24h,
    tvl,
    baseFeePct,
    binStep: p._meteoraData?.binStep ?? null,
    verifiedType: type,
    isDlmm,
    isDammV2: !isDlmm,
    isExact: false,
  };
}

/**
 * Builds `_deltaData` attached to a DexScreener or on-chain discovered EVM pair.
 * Never guesses an unknown fee tier: fee24h stays null until feeTierPct is known, and a Uniswap V4
 * pool whose fee belongs to its hook (dynamic fee, or 0% PoolKey + a fee-taking hook) reports no
 * fee tier and no 24h fees at all rather than a convincing zero.
 * When `awaitingDexListing` is true, DexScreener-sourced TVL/volume/fees remain null so cards show shimmer.
 * @param {any} pair
 * @param {{ type: string, feeTierPct?: number | null, tickSpacing?: number | null, hooks?: string | null, dynamicFee?: boolean, feeUnknowable?: boolean, isExact?: boolean, awaitingDexListing?: boolean, onChainLiquidity?: boolean }} info
 */
export function buildDeltaData(pair, {
  type,
  feeTierPct = null,
  tickSpacing = null,
  hooks = null,
  dynamicFee = false,
  feeUnknowable = false,
  isExact = false,
  awaitingDexListing = false,
  onChainLiquidity = false,
}) {
  const tvl = awaitingDexListing ? null : Math.max(0, num(pair?.liquidity?.usd) ?? 0);
  const vol = awaitingDexListing ? null : Math.max(0, num(pair?.volume?.h24) ?? 0);
  const validFee = feeTierPct != null && Number.isFinite(feeTierPct) && feeTierPct >= 0 && feeTierPct <= 100
    ? Number(Number(feeTierPct).toFixed(4))
    : null;
  // A Uniswap V4 pool can hand its trading fee to a hook (dynamic fee, or a 0% PoolKey behind a
  // fee-taking hook). Estimating 24h fees from a fee tier we know is not the LP's fee would print
  // "$0.00 / 0.00% Fees/TVL" on a pool doing real volume, so those stay unknown.
  const feeHidden = !!feeUnknowable || !!dynamicFee || hookTakesFees(hooks);
  const fee24h = validFee != null && vol != null && !feeHidden ? (vol * validFee) / 100 : null;
  const feeTvlRatio24h = fee24h != null && tvl != null && tvl >= 1 ? (fee24h / tvl) * 100 : null;
  return {
    verifiedType: type,
    feeTierPct: feeHidden ? null : validFee,
    tickSpacing: tickSpacing != null && Number.isInteger(tickSpacing) && tickSpacing > 0 ? tickSpacing : null,
    hooks: typeof hooks === "string" && hooks !== ZERO_ADDRESS && isEvmAddress(hooks) ? hooks.toLowerCase() : null,
    dynamicFee: !!dynamicFee,
    feeUnknowable: feeHidden,
    fee24h,
    feeTvlRatio24h,
    tvl,
    isExact: !!isExact,
    awaitingDexListing: !!awaitingDexListing,
    onChainLiquidity: !!onChainLiquidity,
  };
}

/**
 * The pools of a Meteora `pools?query=<mint>` answer that contain `mint`, as DexScreener-style
 * pairs with the watched token on the base side. Returns [{ pair, exact }]; `exact` is the pool's
 * `_meteoraData`, for when DexScreener already listed the same pool.
 */
export function searchPairs(answer, type, mint) {
  if (!Array.isArray(answer?.data)) return [];
  const isDlmm = type === "DLMM";
  const out = [];
  for (const mPool of answer.data) {
    const side = mintSide(mPool, mint);
    if (!side || !isPublicKey(mPool.address)) continue;
    const exact = meteoraData(mPool, type, mint);
    const tvl = num(mPool.tvl) ?? 0;
    const oracle = num(side.token?.price);
    const price = exact.poolUsdPrice ?? (oracle != null && oracle > 0 ? oracle : null);
    const token = (t) => ({ address: t?.address, name: t?.name, symbol: t?.symbol });
    out.push({
      exact,
      pair: {
        chainId: "solana",
        dexId: isDlmm ? "dlmm" : "meteora",
        pairAddress: mPool.address,
        labels: isDlmm ? ["DLMM"] : ["DAMM v2", "DYN2"],
        baseToken: token(side.token),
        quoteToken: token(side.other),
        priceUsd: price != null ? String(price) : null,
        volume: { h24: mPool.volume?.["24h"] || 0 },
        liquidity: { usd: tvl },
        marketCap: side.token?.market_cap || null,
        _tokenMint: mint,
        // Built from the Meteora search, not listed by DexScreener: `priceUsd` is Meteora's own
        // pool price, so normalizePair must not treat it as a DexScreener snapshot
        _fromMeteoraSearch: true,
        _meteoraData: { ...exact, fee24h: exact.fee24h ?? 0, tvl },
      },
    });
  }
  return out;
}

/**
 * Token-level safety signals from the Meteora search pools of `mint` (holders, FDV, freeze hint,
 * blacklist) and the earliest pool creation time from those plus DexScreener's pairs.
 */
export function rugSignals(mint, dlmmList, dammList, pairs) {
  /** @type {number | null} */
  let holders = null;
  /** @type {number | null} */
  let fdvUsd = null;
  /** @type {boolean | null} */
  let freezeAuthorityDisabledHint = null;
  /** @type {number | null} */
  let earliestCreatedMs = null;
  let matched = 0;
  let blacklisted = 0;
  const noteCreated = (ms) => {
    if (ms != null && (earliestCreatedMs == null || ms < earliestCreatedMs)) earliestCreatedMs = ms;
  };

  for (const list of [dlmmList, dammList]) {
    if (!Array.isArray(list)) continue;
    for (const p of list) {
      const side = mintSide(p, mint);
      if (!side) continue;
      matched++;
      if (p.is_blacklisted === true) blacklisted++;
      const tok = side.token;
      if (tok) {
        if (tok.holders != null && tok.holders !== "") {
          const h = Number(tok.holders);
          if (Number.isFinite(h) && h >= 0 && (holders == null || h > holders)) holders = h;
        }
        const mc = Number(tok.market_cap);
        if (Number.isFinite(mc) && mc > 0 && (fdvUsd == null || mc > fdvUsd)) fdvUsd = mc;
        if (typeof tok.freeze_authority_disabled === "boolean") {
          if (tok.freeze_authority_disabled === false) freezeAuthorityDisabledHint = false;
          else if (freezeAuthorityDisabledHint == null) freezeAuthorityDisabledHint = true;
        }
      }
      noteCreated(normalizeEpochMs(p.created_at));
    }
  }
  for (const p of pairs || []) noteCreated(normalizeEpochMs(p?.pairCreatedAt));

  return {
    holders,
    fdvUsd,
    createdAtMs: earliestCreatedMs,
    freezeAuthorityDisabledHint,
    isBlacklistedPool: matched > 0 && blacklisted === matched,
  };
}

export function earliestCreatedMs(pairs) {
  /** @type {number | null} */
  let earliest = null;
  for (const p of pairs || []) {
    const ms = normalizeEpochMs(p?.pairCreatedAt);
    if (ms != null && (earliest == null || ms < earliest)) earliest = ms;
  }
  return earliest;
}

// Token symbol and name of `addr` from DexScreener-style pairs
export function tokenNames(pairs, addr) {
  const m = String(addr || "").toLowerCase();
  let tokenSymbol = null;
  let tokenName = null;
  for (const p of pairs || []) {
    if (p.baseToken?.address?.toLowerCase() === m) {
      tokenSymbol = p.baseToken.symbol || tokenSymbol;
      tokenName = p.baseToken.name || tokenName;
    } else if (p.quoteToken?.address?.toLowerCase() === m) {
      tokenSymbol = p.quoteToken.symbol || tokenSymbol;
      tokenName = p.quoteToken.name || tokenName;
    }
    if (tokenSymbol && tokenName) break;
  }
  if (!tokenSymbol && pairs?.[0]?.baseToken?.symbol) {
    tokenSymbol = pairs[0].baseToken.symbol;
    tokenName = pairs[0].baseToken.name || tokenName;
  }
  return { tokenSymbol, tokenName };
}

/**
 * The pair from a DexScreener `/pairs/solana/<address>` answer and the mint of the token it
 * trades: the base token, unless the base is a quote asset (SOL, USDC, …) and the quote isn't.
 */
export function targetMintOfPair(answer) {
  const pair = answer?.pair || answer?.pairs?.[0] || null;
  if (!pair) return { pair: null, mint: null };
  const isQuoteAsset = (t) => TRUSTED_QUOTE_MINTS_LOWER.has(String(t?.address || "").toLowerCase());
  const target = isQuoteAsset(pair.baseToken) && !isQuoteAsset(pair.quoteToken) && pair.quoteToken?.address
    ? pair.quoteToken
    : pair.baseToken;
  return { pair, mint: isPublicKey(target?.address) ? target.address : null };
}

/**
 * Extracts the EVM token contract address traded by a DexScreener pair answer:
 * baseToken unless baseToken is a trusted quote (WETH, USDC, USDG, …) and quoteToken isn't.
 * @param {any} answer
 * @param {string | null} [chainSlug]
 */
export function targetTokenOfPair(answer, chainSlug = null) {
  const pair = answer?.pair || answer?.pairs?.[0] || null;
  if (!pair) return { pair: null, address: null, chain: normalizeChainSlug(chainSlug) };
  const chain = normalizeChainSlug(pair.chainId || chainSlug);
  const isQuote = (t) => isTrustedQuoteAddress(chain, t?.address);
  const target = isQuote(pair.baseToken) && !isQuote(pair.quoteToken) && pair.quoteToken?.address
    ? pair.quoteToken
    : pair.baseToken;
  return {
    pair,
    address: isEvmAddress(target?.address) ? target.address : null,
    chain,
  };
}

/**
 * Picks which supported (and enabled) EVM chain holds the strongest market for a chain-agnostic
 * EVM lookup (e.g. pump.fun/coin/0x…).
 * @param {any[]} pairs
 * @param {Record<string, boolean> | null} [enabledChains]
 */
export function pickBestSupportedChain(pairs, enabledChains = null) {
  const scores = new Map();
  for (const p of pairs || []) {
    const slug = normalizeChainSlug(p?.chainId);
    if (!slug || !isEvmChain(slug)) continue;
    if (enabledChains && !isChainEnabled(slug, enabledChains)) continue;
    const tvl = Math.max(0, num(p?.liquidity?.usd) ?? 0);
    const vol = Math.max(0, num(p?.volume?.h24) ?? 0);
    scores.set(slug, (scores.get(slug) || 0) + tvl + vol + 1);
  }
  let best = null;
  let bestScore = -1;
  for (const [slug, score] of scores) {
    if (score > bestScore) {
      bestScore = score;
      best = slug;
    }
  }
  return best;
}

/**
 * The other enabled EVM chains `pairs` has shown pools on, besides `pickedChain`. The scanner can
 * only display one chain's pools, so the UI uses this to say the token exists elsewhere too.
 * @param {any[]} pairs
 * @param {string | null} pickedChain
 * @param {Record<string, boolean> | null} [enabledChains]
 * @returns {string[]}
 */
export function otherSupportedChains(pairs, pickedChain, enabledChains = null) {
  /** @type {Set<string>} */
  const found = new Set();
  for (const p of pairs || []) {
    const slug = normalizeChainSlug(p?.chainId);
    if (!slug || slug === pickedChain || !isEvmChain(slug)) continue;
    if (enabledChains && !isChainEnabled(slug, enabledChains)) continue;
    if (!isShownPool(p) || !classifyPoolType(p)) continue;
    found.add(slug);
  }
  return [...found];
}

// How far apart two positive prices are, as a factor >= 1 (2 means one is double the other)
const factorApart = (a, b) => Math.max(a / b, b / a);

// The median of a list of numbers, or null when it is empty
const median = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// DexScreener USD prices more than this factor away from the quote token's known price get repaired
const QUOTE_PRICE_REPAIR_FACTOR = 1.5;
// A benchmark this many times away from the token's oracle price is checked against the live pools
const BENCHMARK_ORACLE_FACTOR = 10;

/**
 * Repairs DexScreener pairs whose USD numbers rest on a wrong USD price for the other token.
 * Works on both Solana (stablecoins + Meteora quoteUsd) and EVM chains (chain stablecoins = $1).
 * Mutates `pairs`; running it again changes nothing.
 */
export function repairQuotePrices(pairs, tokenAddr, chainSlug = "solana") {
  if (!Array.isArray(pairs) || pairs.length === 0) return;
  const target = String(tokenAddr || "").toLowerCase();
  if (!target) return;
  const isEvm = isEvmChain(chainSlug);

  // Known USD prices per token (lowercase): stablecoins, then Meteora's own token prices on Solana
  const known = new Map();
  if (!isEvm) {
    for (const m of STABLE_USD_MINTS_LOWER) known.set(m, 1);
    for (const p of pairs) {
      const md = p?._meteoraData;
      const quote = String(md?.quoteMint || "").toLowerCase();
      if (quote && md.quoteUsd > 0 && !known.has(quote)) known.set(quote, md.quoteUsd);
    }
  }

  const knownUsdFor = (addr) => {
    if (isEvm) return isStableUsdAddress(chainSlug, addr) ? 1 : null;
    return known.get(addr) ?? null;
  };

  for (const p of pairs) {
    // Meteora search pairs carry the pool's own live price, not a DexScreener conversion
    if (!p || p._fromMeteoraSearch) continue;
    const baseAddr = String(p.baseToken?.address || "").toLowerCase();
    const quoteAddr = String(p.quoteToken?.address || "").toLowerCase();
    const priceUsd = parseFloat(p.priceUsd);
    const priceNative = parseFloat(p.priceNative);
    if (!(priceUsd > 0) || !(priceNative > 0)) continue;

    // DexScreener's priceUsd is the base token's price; priceNative is quote tokens per base token
    let otherUsd, implied;
    if (baseAddr === target) {
      otherUsd = knownUsdFor(quoteAddr);
      implied = priceUsd / priceNative;
    } else if (quoteAddr === target) {
      otherUsd = knownUsdFor(baseAddr);
      implied = priceUsd;
    } else {
      continue;
    }
    if (!(otherUsd > 0) || factorApart(implied, otherUsd) <= QUOTE_PRICE_REPAIR_FACTOR) continue;

    const scale = otherUsd / implied;
    p.priceUsd = String(priceUsd * scale);
    const liqUsd = p.liquidity ? num(p.liquidity.usd) : null;
    if (p.liquidity && liqUsd != null) p.liquidity = { ...p.liquidity, usd: liqUsd * scale };
    const mc = num(p.marketCap);
    if (mc != null) p.marketCap = mc * scale;
    const fdv = num(p.fdv);
    if (fdv != null) p.fdv = fdv * scale;
    p._priceRepaired = true;
  }
}

/**
 * The token's benchmark price and market cap across its liquid markets on `chainSlug`:
 * a liquidity + volume weighted median of the top 5. Run repairQuotePrices on `pairs` first.
 */
export function benchmark(pairs, tokenAddr, chainSlug = "solana") {
  if (!pairs || pairs.length === 0) return { benchmarkPrice: null, marketCap: null };
  const isEvm = isEvmChain(chainSlug);
  let benchmarkPrice = null;
  let marketCap = null;

  // Native token USD price (SOL on Solana, ETH/BNB/HYPE on EVM) for pairs that only quote in native
  /** @type {number | null} */
  let nativePrice = null;
  for (const p of pairs) {
    const qAddr = p?.quoteToken?.address || "";
    const isNative = isEvm ? isNativeQuoteAddress(chainSlug, qAddr) : SOL_MINTS_LOWER.has(qAddr.toLowerCase());
    if (!isNative) continue;
    const usd = parseFloat(p.priceUsd);
    const native = parseFloat(p.priceNative);
    if (Number.isFinite(usd) && usd > 0 && Number.isFinite(native) && native > 0) {
      nativePrice = usd / native;
      break;
    }
  }

  const scored = [];
  for (const p of pairs) {
    const price = tokenUsdPrice(p, tokenAddr, nativePrice);
    if (price == null || price <= 0) continue;
    const tvl = isEvm
      ? Math.max(0, parseFloat(p?.liquidity?.usd) || 0)
      : Math.max(parseFloat(p?._meteoraData?.tvl) || 0, parseFloat(p?.liquidity?.usd) || 0);
    const vol = Math.max(0, parseFloat(p?.volume?.h24) || 0);
    // Skip dead or graduated pump.fun bonding curves on Solana with no liquidity or activity
    if (!isEvm && (p?.dexId || "").toLowerCase() === "pumpfun" && tvl < 50 && vol < 100) continue;
    scored.push({ pair: p, price, tvl, vol, weight: Math.sqrt(Math.max(tvl, 1) * Math.max(vol, 100)) });
  }

  if (scored.length > 0) {
    // Pools with real depth first (TVL >= $500 or 24h volume >= $1,000), then active ones
    // (TVL >= $50 or volume >= $100), then any
    const tier1 = scored.filter((s) => s.tvl >= 500 || s.vol >= 1000);
    const tier2 = scored.filter((s) => s.tvl >= 50 || s.vol >= 100);
    const set = tier1.length > 0 ? tier1 : (tier2.length > 0 ? tier2 : scored);

    set.sort((a, b) => b.weight - a.weight);
    const top = set.slice(0, 5);
    const totalWeight = top.reduce((sum, s) => sum + s.weight, 0);
    let cumulative = 0;
    for (const s of [...top].sort((a, b) => a.price - b.price)) {
      cumulative += s.weight;
      if (cumulative >= totalWeight * 0.5) {
        benchmarkPrice = s.price;
        break;
      }
    }
    marketCap = top[0].pair.marketCap || top[0].pair.fdv || null;

    if (!isEvm) {
      // Safety net for bad prices repairQuotePrices could not catch on Solana: when the benchmark is
      // BENCHMARK_ORACLE_FACTOR or more away from the token's oracle price (Meteora Data API) and
      // the live Meteora pool prices sit closer to the oracle, the oracle becomes the benchmark.
      const oracle = median(pairs.map((p) => num(p?._meteoraData?.tokenOracleUsd)).filter((v) => v > 0));
      const live = median(pairs.map((p) => num(p?._meteoraData?.poolUsdPrice)).filter((v) => v > 0));
      if (
        oracle != null && live != null &&
        factorApart(benchmarkPrice, oracle) >= BENCHMARK_ORACLE_FACTOR &&
        factorApart(live, oracle) < factorApart(live, benchmarkPrice)
      ) {
        benchmarkPrice = oracle;
        const closest = [...scored].sort((a, b) => factorApart(a.price, oracle) - factorApart(b.price, oracle))
          .find((s) => s.pair.marketCap > 0 || s.pair.fdv > 0);
        marketCap = closest ? (closest.pair.marketCap || closest.pair.fdv) : null;
      }
    }
  }

  if (!marketCap) {
    const withMc = pairs.find((p) => (p.marketCap != null && p.marketCap > 0) || (p.fdv != null && p.fdv > 0));
    if (withMc) marketCap = withMc.marketCap || withMc.fdv || null;
  }
  return { benchmarkPrice, marketCap };
}
