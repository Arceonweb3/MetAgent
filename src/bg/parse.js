// Pure parsers & price benchmark normalization for Meteora Data API + DexScreener responses
import { isSameMint, toFiniteNumber } from "../shared/protocol.js";
import { STABLE_USD_MINTS_LOWER, baseTokenOf, tokenUsdPrice, solUsdPriceFromPairs } from "../shared/pools.js";
import { isPublicKey } from "../shared/solana.js";
import { normalizeEpochMs } from "../shared/rugcheck.js";

export const num = toFiniteNumber;
export const stripSolanaNetwork = (id) => (typeof id === "string" ? id.replace(/^solana_/, "") : "");
const posNum = (v) => { const n = num(v); return n != null && n > 0 ? n : null; };

export function mintSide(mPool, mint) {
  const m = String(mint || "").toLowerCase();
  if (!m || !mPool) return null;
  if (mPool.token_x?.address?.toLowerCase() === m) return { token: mPool.token_x, other: mPool.token_y, isX: true };
  if (mPool.token_y?.address?.toLowerCase() === m) return { token: mPool.token_y, other: mPool.token_x, isX: false };
  return null;
}

export function meteoraPoolUsdPrice(mPool, tokenMint) {
  const side = mintSide(mPool, tokenMint);
  if (!side) return { poolUsdPrice: null, tokenOracleUsd: null, quoteMint: null, quoteUsd: null };
  const tokenOracleUsd = posNum(side.token?.price);
  const quoteMint = isPublicKey(side.other?.address) ? side.other.address : null;
  let quoteUsd = posNum(side.other?.price);
  if (!quoteUsd && STABLE_USD_MINTS_LOWER.has(String(quoteMint || "").toLowerCase())) quoteUsd = 1;
  const current = posNum(mPool.current_price);
  if (!current || !quoteUsd) return { poolUsdPrice: null, tokenOracleUsd, quoteMint, quoteUsd };
  const price = side.isX ? current * quoteUsd : quoteUsd / current;
  return { poolUsdPrice: Number.isFinite(price) && price > 0 ? price : null, tokenOracleUsd, quoteMint, quoteUsd };
}

export function meteoraData(info, type, tokenMint = null) {
  const { poolUsdPrice, tokenOracleUsd, quoteMint, quoteUsd } = meteoraPoolUsdPrice(info, tokenMint);
  return {
    fee24h: num(info.fees?.["24h"]),
    feeTvlRatio24h: num(info.fee_tvl_ratio?.["24h"]),
    tvl: num(info.tvl),
    baseFeePct: num(info.pool_config?.base_fee_pct),
    binStep: num(info.pool_config?.bin_step ?? info.bin_step ?? info.pool_config?.tick_spacing ?? info.tick_spacing),
    poolUsdPrice,
    tokenOracleUsd,
    quoteMint,
    quoteUsd,
    verifiedType: type,
    isDlmm: type === "DLMM",
    isDlmmPro: type === "DLMM Pro",
    isDammV2: type === "DAMM v2",
    isExact: true,
    isBlacklisted: info.is_blacklisted === true,
    tokenXSymbol: info.token_x?.symbol || null,
    tokenYSymbol: info.token_y?.symbol || null,
  };
}

export function estimateMeteoraData(p, type) {
  const isDlmm = type === "DLMM", isDlmmPro = type === "DLMM Pro", baseFeePct = p._meteoraData?.baseFeePct ?? null;
  const tvl = Math.max(0, num(p._meteoraData?.tvl ?? p.liquidity?.usd) ?? 0);
  const fee24h = baseFeePct != null ? ((p.volume?.h24 || 0) * baseFeePct) / 100 : null;
  return {
    fee24h,
    feeTvlRatio24h: fee24h != null && tvl >= 1 ? (fee24h / tvl) * 100 : null,
    tvl,
    baseFeePct,
    binStep: p._meteoraData?.binStep ?? null,
    verifiedType: type,
    isDlmm,
    isDlmmPro,
    isDammV2: type === "DAMM v2",
    isExact: false,
    isBlacklisted: p._meteoraData?.isBlacklisted === true,
  };
}

export function searchPairs(answer, type, mint) {
  if (!Array.isArray(answer?.data)) return [];
  const out = [];
  const dexId = type === "DLMM" ? "dlmm" : type === "DLMM Pro" ? "dlmm-pro" : "meteora";
  const labels = type === "DLMM" ? ["DLMM"] : type === "DLMM Pro" ? ["DLMM Pro"] : ["DAMM v2", "DYN2"];
  const token = (t) => ({ address: t?.address, name: t?.name, symbol: t?.symbol });
  for (const mPool of answer.data) {
    const side = mintSide(mPool, mint);
    if (!side || !isPublicKey(mPool.address)) continue;
    const exact = meteoraData(mPool, type, mint), tvl = num(mPool.tvl) ?? 0;
    const price = exact.poolUsdPrice ?? posNum(side.token?.price);
    out.push({
      exact,
      pair: {
        chainId: "solana",
        dexId,
        pairAddress: mPool.address,
        labels,
        baseToken: token(side.token),
        quoteToken: token(side.other),
        priceUsd: price != null ? String(price) : null,
        volume: { h24: mPool.volume?.["24h"] || 0 },
        liquidity: { usd: tvl },
        marketCap: side.token?.market_cap || null,
        _tokenMint: mint,
        _fromMeteoraSearch: true,
        _meteoraData: { ...exact, tvl },
      },
    });
  }
  return out;
}

export function rugSignals(mint, dlmmList, dammList, pairs, dlmmProList = null) {
  let holders = /** @type {number | null} */ (null), fdvUsd = /** @type {number | null} */ (null);
  let freezeAuthorityDisabledHint = /** @type {boolean | null} */ (null), createdAtMs = /** @type {number | null} */ (null);
  const noteCreated = (ms) => { if (ms != null && (createdAtMs == null || ms < createdAtMs)) createdAtMs = ms; };
  for (const list of [dlmmList, dammList, dlmmProList]) {
    for (const p of Array.isArray(list) ? list : []) {
      const tok = mintSide(p, mint)?.token;
      if (tok) {
        if (tok.holders != null && tok.holders !== "") {
          const h = Number(tok.holders);
          if (Number.isFinite(h) && h >= 0 && (holders == null || h > holders)) holders = h;
        }
        const mc = posNum(tok.market_cap);
        if (mc && (fdvUsd == null || mc > fdvUsd)) fdvUsd = mc;
        if (typeof tok.freeze_authority_disabled === "boolean") {
          if (!tok.freeze_authority_disabled) freezeAuthorityDisabledHint = false;
          else if (freezeAuthorityDisabledHint == null) freezeAuthorityDisabledHint = true;
        }
      }
      noteCreated(normalizeEpochMs(p.created_at));
    }
  }
  for (const p of pairs || []) noteCreated(normalizeEpochMs(p?.pairCreatedAt));
  return { holders, fdvUsd, createdAtMs, freezeAuthorityDisabledHint };
}

export function tokenNames(pairs, mint) {
  const m = String(mint || "").toLowerCase();
  let tokenSymbol = null, tokenName = null;
  for (const p of pairs) {
    const match = p.baseToken?.address?.toLowerCase() === m ? p.baseToken
      : p.quoteToken?.address?.toLowerCase() === m ? p.quoteToken : null;
    if (match) {
      tokenSymbol = match.symbol || tokenSymbol;
      tokenName = match.name || tokenName;
    }
    if (tokenSymbol && tokenName) break;
  }
  if (!tokenSymbol && pairs[0]?.baseToken?.symbol) {
    tokenSymbol = pairs[0].baseToken.symbol;
    tokenName = pairs[0].baseToken.name || tokenName;
  }
  return { tokenSymbol, tokenName };
}

export function targetMintOfPair(answer) {
  const pair = answer?.pair || answer?.pairs?.[0] || null;
  if (!pair) return { pair: null, mint: null };
  const base = { mint: pair.baseToken?.address, raw: pair.baseToken };
  const quote = pair.quoteToken?.address ? { mint: pair.quoteToken.address, raw: pair.quoteToken } : null;
  const target = quote ? baseTokenOf(base, quote).raw : pair.baseToken;
  return { pair, mint: isPublicKey(target?.address) ? target.address : null };
}

const factorApart = (a, b) => Math.max(a / b, b / a);
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const QUOTE_PRICE_REPAIR_FACTOR = 1.5;
const BENCHMARK_ORACLE_FACTOR = 10;

export function repairQuotePrices(pairs, mint) {
  if (!Array.isArray(pairs) || !pairs.length) return;
  const target = String(mint || "").toLowerCase();
  if (!target) return;
  const known = new Map([...STABLE_USD_MINTS_LOWER].map((m) => [m, 1]));
  /** @type {Map<string, { usd: number, tvl: number }>} */
  const bestQuote = new Map();
  for (const p of pairs) {
    const md = p?._meteoraData, quote = String(md?.quoteMint || "").toLowerCase();
    if (!quote || !(md.quoteUsd > 0) || known.has(quote)) continue;
    const tvl = Math.max(num(md.tvl) ?? 0, num(p?.liquidity?.usd) ?? 0);
    const cur = bestQuote.get(quote);
    if (!cur || tvl > cur.tvl) bestQuote.set(quote, { usd: md.quoteUsd, tvl });
  }
  for (const [quote, { usd }] of bestQuote) known.set(quote, usd);
  for (const p of pairs) {
    if (!p || p._fromMeteoraSearch) continue;
    const baseAddr = String(p.baseToken?.address || "").toLowerCase();
    const quoteAddr = String(p.quoteToken?.address || "").toLowerCase();
    const priceUsd = parseFloat(p.priceUsd), priceNative = parseFloat(p.priceNative);
    if (!(priceUsd > 0) || !(priceNative > 0)) continue;

    let otherUsd, implied;
    if (baseAddr === target) { otherUsd = known.get(quoteAddr); implied = priceUsd / priceNative; }
    else if (quoteAddr === target) { otherUsd = known.get(baseAddr); implied = priceUsd; }
    else continue;
    if (!(implied > 0) || !(otherUsd > 0) || factorApart(implied, otherUsd) <= QUOTE_PRICE_REPAIR_FACTOR) continue;

    const scale = otherUsd / implied, nextPriceUsd = priceUsd * scale;
    if (!Number.isFinite(nextPriceUsd) || !(nextPriceUsd > 0)) continue;
    p.priceUsd = String(nextPriceUsd);
    const hasExactTvl = !!(p._meteoraData?.isExact && p._meteoraData.tvl != null);
    const scaleVal = (v) => { const n = num(v); return n != null && Number.isFinite(n * scale) ? n * scale : undefined; };
    if (!hasExactTvl && p.liquidity) { const u = scaleVal(p.liquidity.usd); if (u != null) p.liquidity = { ...p.liquidity, usd: u }; }
    if (p.volume) { const h = scaleVal(p.volume.h24); if (h != null) p.volume = { ...p.volume, h24: h }; }
    for (const k of ["marketCap", "fdv"]) { const v = scaleVal(p[k]); if (v != null) p[k] = v; }
    p._priceRepaired = true;
  }
}

const pairMarketCap = (p, mint) =>
  !p || (!p._fromMeteoraSearch && !isSameMint(p.baseToken?.address, mint)) ? null : posNum(p.marketCap) ?? posNum(p.fdv);

/** @param {any} pairs @param {string} mint @param {{ refPrice?: number | null }} [options] */
export function benchmark(pairs, mint, { refPrice = null } = {}) {
  if (!pairs?.length) return { benchmarkPrice: null, marketCap: null, solPrice: null };
  let benchmarkPrice = null;
  /** @type {number | null} */
  let marketCap = null;
  const solPrice = solUsdPriceFromPairs(pairs), scored = [];
  for (const p of pairs) {
    const price = tokenUsdPrice(p, mint, solPrice);
    if (price == null || price <= 0) continue;
    const tvl = Math.max(parseFloat(p?._meteoraData?.tvl) || 0, parseFloat(p?.liquidity?.usd) || 0);
    const vol = Math.max(0, parseFloat(p?.volume?.h24) || 0);
    if ((p?.dexId || "").toLowerCase() === "pumpfun" && tvl < 50 && vol < 100) continue;
    scored.push({ pair: p, price, tvl, vol, weight: Math.sqrt(Math.max(tvl, 1) * Math.max(vol, 100)) });
  }
  if (scored.length) {
    const tier1 = scored.filter((s) => s.tvl >= 500 || s.vol >= 1000);
    const tier2 = scored.filter((s) => s.tvl >= 50 || s.vol >= 100);
    const set = (tier1.length ? tier1 : tier2.length ? tier2 : scored).sort((a, b) => b.weight - a.weight);
    const top = set.slice(0, 5), totalWeight = top.reduce((sum, s) => sum + s.weight, 0);
    let cumulative = 0;
    for (const s of [...top].sort((a, b) => a.price - b.price)) {
      if ((cumulative += s.weight) >= totalWeight * 0.5) { benchmarkPrice = s.price; break; }
    }
    for (const s of top) if ((marketCap = pairMarketCap(s.pair, mint)) != null) break;

    const oracle = median(pairs.map((p) => num(p?._meteoraData?.tokenOracleUsd)).filter((v) => v > 0)) ?? posNum(refPrice);
    const live = median(pairs.map((p) => num(p?._meteoraData?.poolUsdPrice)).filter((v) => v > 0));
    if (oracle && live && factorApart(benchmarkPrice, oracle) >= BENCHMARK_ORACLE_FACTOR &&
        factorApart(live, oracle) < factorApart(live, benchmarkPrice)) {
      benchmarkPrice = oracle;
      const closest = [...scored].sort((a, b) => factorApart(a.price, oracle) - factorApart(b.price, oracle))
        .find((s) => pairMarketCap(s.pair, mint) != null);
      marketCap = closest ? pairMarketCap(closest.pair, mint) : null;
    }
  }
  if (marketCap == null) for (const p of pairs) if ((marketCap = pairMarketCap(p, mint)) != null) break;
  return { benchmarkPrice, marketCap, solPrice };
}
