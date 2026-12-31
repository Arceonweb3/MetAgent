// Shared pool classification, URLs & pricing (loaded by content scripts and background)
import { URL_PARAMS, POOL_TYPE_BY_KEY, LP_BINS_MAX_ID, LP_BINS_MAX_WIDTH, toFiniteNumber } from "./protocol.js";
import { isPublicKey } from "./solana.js";

// Looser check for DexScreener URLs, which lowercase pair addresses (real case returns from DexScreener)
export const isAddressLike = (addr) => typeof addr === "string" && /^[A-Za-z0-9]{32,44}$/.test(addr);

export function isMeteoraDex(dexId) {
  const id = (dexId || "").toLowerCase();
  return id === "meteora" || id === "dlmm" || id === "meteora_dlmm" ||
    id === "dlmm-pro" || id === "meteora-dlmm-pro" || id === "meteora_dlmm_pro";
}

// Excludes legacy DAMM v1 ("DYN"/"DAMM" without v2 markers)
export function isDammV1(pair) {
  const L = pair?.labels || [];
  if (L.includes("Dynamic AMM") || L.includes("DAMM v1") || L.includes("DYN1")) return true;
  if (L.includes("DYN2") || L.includes("DAMM v2")) return false;
  return L.includes("DYN") || L.includes("DAMM");
}

export function isDlmmPro(pair) {
  const L = pair?.labels || [];
  const dex = (pair?.dexId || "").toLowerCase();
  return L.includes("DLMM Pro") || L.includes("DLMM-Pro") || L.includes("DLMMPRO") ||
    dex === "dlmm-pro" || dex === "meteora-dlmm-pro" || dex === "meteora_dlmm_pro" ||
    pair?._meteoraData?.verifiedType === "DLMM Pro" || !!pair?._meteoraData?.isDlmmPro;
}

export const MINTS = Object.freeze({
  WSOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  USDS: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  EURC: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
});

// Trusted quote mints checked by contract address (so fake symbol clones fail)
const QUOTE_TOKENS = [
  { mint: MINTS.WSOL, kind: "sol" },
  { mint: MINTS.USDC, kind: "usd" },
  { mint: MINTS.USDT, kind: "usd" },
  { mint: MINTS.PYUSD, kind: "usd" },
  { mint: MINTS.USDG, kind: "usd" },
  { mint: MINTS.USDS, kind: "usd" },
  { mint: MINTS.EURC },
  { mint: "jupSoLaHXQiZZTSfEWMTRRfpnygnwq8DgCvDVmgrWhD" },
  { mint: "bSo13r4TkiE4KumL71LsHTPpL2EuBYLFx6h9HP3piy1" },
  { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So" },
  { mint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm" },
];

const lowerSet = (tokens) => new Set(tokens.map((t) => t.mint.toLowerCase()));
export const TRUSTED_QUOTE_MINTS = new Set(QUOTE_TOKENS.map((t) => t.mint));
export const TRUSTED_QUOTE_MINTS_LOWER = lowerSet(QUOTE_TOKENS);
export const SOL_MINTS_LOWER = lowerSet(QUOTE_TOKENS.filter((t) => t.kind === "sol"));
export const STABLE_USD_MINTS_LOWER = lowerSet(QUOTE_TOKENS.filter((t) => t.kind === "usd"));

// USD stablecoins outrank SOL/other trusted quotes > arbitrary tokens; the weaker side is the base.
export function baseTokenOf(x, y) {
  const rank = (t) => {
    const m = String(t?.mint || "").toLowerCase();
    return STABLE_USD_MINTS_LOWER.has(m) ? 2 : TRUSTED_QUOTE_MINTS_LOWER.has(m) ? 1 : 0;
  };
  return rank(y) < rank(x) ? y : x;
}

export const isSupportedMeteoraPair = (p) =>
  !!p && p.chainId === "solana" && isMeteoraDex(p.dexId) && !isDammV1(p);

export function classifyPoolType(pair) {
  if (!pair || isDammV1(pair)) return null;
  if (isDlmmPro(pair)) return "DLMM Pro";
  const L = pair.labels || [];
  const dex = (pair.dexId || "").toLowerCase();
  if (L.includes("DLMM") || dex === "dlmm" || dex === "meteora_dlmm" || L.includes("concentrated") ||
      pair._meteoraData?.verifiedType === "DLMM" || pair._meteoraData?.isDlmm) return "DLMM";
  if (L.includes("DYN2") || L.includes("DAMM v2") || L.includes("CP-AMM") ||
      pair._meteoraData?.verifiedType === "DAMM v2" || pair._meteoraData?.isDammV2) return "DAMM v2";
  return null;
}

export const isShownPool = (p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isRejected && !!classifyPoolType(p);

export function isTrustedQuotePool(p, tokenMint) {
  if (!p) return false;
  const target = String(tokenMint || p._tokenMint || "").toLowerCase();
  const a = p.baseToken?.address || "", b = p.quoteToken?.address || "";
  const ok = (addr) => !!addr && TRUSTED_QUOTE_MINTS_LOWER.has(addr.toLowerCase());
  if (!target) return ok(b) || ok(a);
  if (a.toLowerCase() === target) return ok(b);
  return b.toLowerCase() === target ? ok(a) : ok(b || a);
}

export function poolDisplayName(p, fallbackBase = "?", fallbackQuote = "?") {
  const x = p?._meteoraData?.tokenXSymbol ?? p?.token_x?.symbol;
  const y = p?._meteoraData?.tokenYSymbol ?? p?.token_y?.symbol;
  return x && y ? `${x} / ${y}` : `${p?.baseToken?.symbol || fallbackBase} / ${p?.quoteToken?.symbol || fallbackQuote}`;
}

export function meteoraPoolUrl(type, poolAddr) {
  const addr = encodeURIComponent(poolAddr || "");
  if (type === "DLMM") return `https://app.meteora.ag/dlmm/${addr}?referral_code=9AY32DUVFD`;
  if (type === "DLMM Pro") return `https://app.meteora.ag/dlmm-pro/${addr}`;
  return `https://app.meteora.ag/dammv2/${addr}`;
}

const METEORA_POOL_URL_RE = /^https:\/\/app\.meteora\.ag\/(dlmm|dlmm-pro|dammv2)\/[1-9A-HJ-NP-Za-km-z]{32,44}\/?(?:[?#].*)?$/;
export const isMeteoraPoolUrl = (url) => typeof url === "string" && METEORA_POOL_URL_RE.test(url);

// Meteora has no address for the DLMM Pro form (/create/dlmm-pro/standard is a 404): it opens from a card on /create
const CREATE_PATHS = { "DLMM": "/dlmm/standard", "DLMM Pro": "", "DAMM v2": "/dammv2/standard" };
/** @param {"DLMM" | "DLMM Pro" | "DAMM v2"} type @param {string} [mint] */
export function meteoraCreatePoolUrl(type, mint) {
  const url = `https://app.meteora.ag/create${CREATE_PATHS[type]}`;
  return mint ? `${url}?${URL_PARAMS.mint}=${encodeURIComponent(mint)}` : url;
}

/** @typedef {"all" | "dlmm" | "dlmmPro" | "damm"} AlertTarget "all" is the first pool of any type */
export const NOTIFY_TYPE_LABELS = Object.freeze({ all: "Any", ...POOL_TYPE_BY_KEY });

/** @returns {AlertTarget} */
export function normalizeAlertTarget(poolType) {
  const t = String(poolType || "all").toLowerCase();
  return t === "dlmm" ? "dlmm" : t === "dlmmpro" ? "dlmmPro" : (t === "damm" || t === "damm_v2") ? "damm" : "all";
}

/** For the pinned bar on tokens that have pools. DLMM Pro is left out: it's a private beta, so the bar would show on almost every token. */
export function getMissingPoolTypes(pools) {
  const list = pools || [];
  return [...(!list.some((p) => p.type === "DLMM") ? ["dlmm"] : []), ...(!list.some((p) => p.type === "DAMM v2") ? ["damm"] : [])];
}

const posNum = (v) => { const n = toFiniteNumber(v); return n != null && n > 0 ? n : null; };

/** @param {any[]} pairs @returns {number | null} */
export function solUsdPriceFromPairs(pairs) {
  /** @type {number | null} */
  let bestPrice = null;
  let bestLiq = -1;
  for (const p of pairs || []) {
    const usd = posNum(p?.priceUsd), native = posNum(p?.priceNative), md = p?._meteoraData;
    /** @type {number | null} */
    let price = null;
    if (SOL_MINTS_LOWER.has((p?.quoteToken?.address || "").toLowerCase())) price = usd && native ? usd / native : null;
    else if (SOL_MINTS_LOWER.has((p?.baseToken?.address || "").toLowerCase())) price = usd;
    if (price == null && SOL_MINTS_LOWER.has(String(md?.quoteMint || "").toLowerCase())) price = posNum(md?.quoteUsd);
    if (price != null) {
      const liq = Math.max(toFiniteNumber(md?.tvl) ?? 0, toFiniteNumber(p?.liquidity?.usd) ?? 0);
      if (bestPrice == null || liq > bestLiq) { bestPrice = price; bestLiq = liq; }
    }
  }
  return bestPrice;
}

/** @param {any} pair @param {string | null | undefined} tokenMint @param {number | null} [solPriceUsd] */
export function tokenUsdPrice(pair, tokenMint, solPriceUsd = null) {
  const live = posNum(pair?._meteoraData?.poolUsdPrice);
  if (live) return live;
  const baseAddr = (pair?.baseToken?.address || "").toLowerCase();
  const quoteAddr = (pair?.quoteToken?.address || "").toLowerCase();
  const target = String(tokenMint || pair?._tokenMint || "").toLowerCase();
  const usd = posNum(pair?.priceUsd), native = posNum(pair?.priceNative), solUsd = posNum(solPriceUsd);
  if (!target || baseAddr === target) {
    if (usd) return usd;
    if (native && STABLE_USD_MINTS_LOWER.has(quoteAddr)) return native;
    return native && SOL_MINTS_LOWER.has(quoteAddr) && solUsd ? native * solUsd : null;
  }
  return quoteAddr === target && usd && native ? usd / native : null;
}

export function lpEntryBinFromDeposits(p, deposits, yMint) {
  const xa = posNum(deposits?.tokenX?.amount), ya = posNum(deposits?.tokenY?.amount);
  if (!p || !xa) return null;
  const y = String(yMint || "").toLowerCase();
  const ySol = SOL_MINTS_LOWER.has(y) ? 1 : ya && posNum(deposits.tokenY.amountSol) ? deposits.tokenY.amountSol / ya : null;
  const yUsd = STABLE_USD_MINTS_LOWER.has(y) ? 1 : ya && posNum(deposits.tokenY.usd) ? deposits.tokenY.usd / ya : null;
  const xSol = posNum(deposits.tokenX.amountSol), xUsd = posNum(deposits.tokenX.usd);
  const entry = xSol && ySol ? (xSol / xa) / ySol : xUsd && yUsd ? (xUsd / xa) / yUsd : NaN;
  return lpBinOfPrice(p, entry);
}

export function lpBinOfPrice(p, price) {
  if (!p || !posNum(price) || !posNum(p.minPrice) || !posNum(p.binStep) || !Number.isInteger(p.lowerBinId)) return null;
  const bin = p.lowerBinId + Math.round(Math.log(price / p.minPrice) / Math.log(1 + p.binStep / 10000));
  return Number.isInteger(bin) ? bin : null;
}

export function lpRangeFrom(p, price) {
  if (!p || !posNum(price) || !posNum(p.minPrice) || !posNum(p.maxPrice) || p.maxPrice < p.minPrice) return null;
  return { downPct: (p.minPrice / price - 1) * 100, upPct: (p.maxPrice / price - 1) * 100 };
}

export function lpRangeFromEntry(p, entryBin) {
  if (!p || !Number.isFinite(entryBin) || !posNum(p.minPrice) || !posNum(p.maxPrice) ||
      p.maxPrice < p.minPrice || !Number.isFinite(p.lowerBinId) || !posNum(p.binStep)) return null;
  const entry = p.minPrice * (1 + p.binStep / 10000) ** (entryBin - p.lowerBinId);
  if (!posNum(entry)) return null;
  const place = (price) => (posNum(price) && p.maxPrice > p.minPrice
    ? Math.min(100, Math.max(0, (Math.log(price / p.minPrice) / Math.log(p.maxPrice / p.minPrice)) * 100))
    : null);
  return {
    entry,
    downPct: (p.minPrice / entry - 1) * 100,
    upPct: (p.maxPrice / entry - 1) * 100,
    entryPct: place(entry),
    nowPct: place(p.activePrice),
  };
}

export function validBinRange(p) {
  return !!p && isPublicKey(p.address) && isPublicKey(p.pool) &&
    Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) &&
    Math.abs(p.lowerBinId) <= LP_BINS_MAX_ID && Math.abs(p.upperBinId) <= LP_BINS_MAX_ID &&
    p.upperBinId >= p.lowerBinId && p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;
}
