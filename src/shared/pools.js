/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Pool Helpers
   Loaded by both the content scripts and the background script,
   so pool classification, URLs and prices live in one place.
   A real Solana address is checked with solana.isPublicKey;
   isAddressLike is only for URL input.
   ────────────────────────────────────────────────────────────── */

import { URL_PARAMS, toFiniteNumber } from "./protocol.js";

// Looser check for DexScreener URLs, which lowercase pair addresses (not valid base58 anymore).
// Safe to interpolate into API URLs; the real-cased address comes back from DexScreener.
export function isAddressLike(addr) {
  return typeof addr === "string" && /^[A-Za-z0-9]{32,44}$/.test(addr);
}

export function isMeteoraDex(dexId) {
  const id = (dexId || "").toLowerCase();
  return id === "meteora" || id === "dlmm" || id === "meteora_dlmm";
}

/**
 * Detects legacy DAMM v1 pools that must be completely excluded.
 * DexScreener uses "DYN" for DAMM v1 (Dynamic AMM), whereas DAMM v2 is "DYN2".
 */
export function isDammV1(pair) {
  const labels = (pair && pair.labels) || [];
  if (labels.includes("DYN") && !labels.includes("DYN2")) return true;
  if (labels.includes("DAMM") && !labels.includes("DAMM v2") && !labels.includes("DYN2")) return true;
  if (labels.includes("Dynamic AMM") || labels.includes("DAMM v1") || labels.includes("DYN1")) return true;
  return false;
}

/**
 * Detects DLMM Pro pools, which DexScreener labels "DLMM Pro" (a separate array element, so the
 * plain "DLMM" checks never matched it). Neither dlmm.datapi nor damm-v2.datapi serves them — they
 * live on dlmm-pro.datapi.meteora.ag, which MetAgent does not read — so asking those two hosts about
 * one always costs two requests and two 404s before the pool is rejected anyway. Classifying it out
 * up front keeps it hidden exactly as before, without the wasted round trips.
 */
export function isDlmmPro(pair) {
  const labels = (pair && pair.labels) || [];
  return labels.includes("DLMM Pro") || labels.includes("DLMM-Pro");
}

// Mints other files name in code (Quick Fill quotes, the ignore list, institutional freeze whitelist).
export const MINTS = Object.freeze({
  WSOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  USDS: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
  EURC: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr",
});

// Quote tokens MetAgent trusts (checked by contract address, so a fake "USDC" doesn't pass).
const QUOTE_TOKENS = [
  { mint: MINTS.WSOL, name: "Wrapped SOL", kind: "sol" },
  { mint: MINTS.USDC, name: "USDC (Circle)", kind: "usd" },
  { mint: MINTS.USDT, name: "USDT (Tether)", kind: "usd" },
  { mint: MINTS.PYUSD, name: "PYUSD (PayPal / Paxos)", kind: "usd" },
  { mint: MINTS.USDG, name: "USDG (Global Dollar / Paxos)", kind: "usd" },
  { mint: MINTS.USDS, name: "USDS (Sky)", kind: "usd" },
  { mint: MINTS.EURC, name: "EURC (Circle Euro)" },
  { mint: "jupSoLaHXQiZZTSfEWMTRRfpnygnwq8DgCvDVmgrWhD", name: "JupSOL" },
  { mint: "bSo13r4TkiE4KumL71LsHTPpL2EuBYLFx6h9HP3piy1", name: "bSOL" },
  { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", name: "mSOL" },
  { mint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", name: "INF" },
];

const lowerSet = (tokens) => new Set(tokens.map((t) => t.mint.toLowerCase()));
export const TRUSTED_QUOTE_MINTS = new Set(QUOTE_TOKENS.map((t) => t.mint));
export const TRUSTED_QUOTE_MINTS_LOWER = lowerSet(QUOTE_TOKENS);
export const SOL_MINTS_LOWER = lowerSet(QUOTE_TOKENS.filter((t) => t.kind === "sol"));
export const STABLE_USD_MINTS_LOWER = lowerSet(QUOTE_TOKENS.filter((t) => t.kind === "usd"));

/**
 * The base side of a pool: the token that isn't a quote. Takes the two tokens as { mint, symbol }
 * in any order and returns one of them. A USD stablecoin is the strongest quote, then SOL and the
 * other trusted quotes, then any other token; the weaker quote is the base.
 */
export function baseTokenOf(x, y) {
  const rank = (t) => {
    const mint = String(t?.mint || "").toLowerCase();
    if (STABLE_USD_MINTS_LOWER.has(mint)) return 2;
    return TRUSTED_QUOTE_MINTS_LOWER.has(mint) ? 1 : 0;
  };
  return rank(y) < rank(x) ? y : x;
}

// Solana Meteora pair that is neither DAMM v1 nor DLMM Pro (it may still be unlabeled until
// enrichment verifies it)
export function isSupportedMeteoraPair(p) {
  return !!p && p.chainId === "solana" && isMeteoraDex(p.dexId) && !isDammV1(p) && !isDlmmPro(p);
}

/**
 * Classifies a Meteora pair strictly as "DLMM" or "DAMM v2".
 * Returns null if the pool is DAMM v1 or DLMM Pro, or cannot be verified.
 */
export function classifyPoolType(pair) {
  if (!pair || isDammV1(pair) || isDlmmPro(pair)) return null;

  const labels = pair.labels || [];
  const dexId = (pair.dexId || "").toLowerCase();

  if (labels.includes("DLMM") || dexId === "dlmm" || dexId === "meteora_dlmm" || labels.includes("concentrated")) {
    return "DLMM";
  }
  if (labels.includes("DYN2") || labels.includes("DAMM v2") || labels.includes("CP-AMM")) {
    return "DAMM v2";
  }
  if (pair._meteoraData?.verifiedType === "DLMM" || pair._meteoraData?.isDlmm) {
    return "DLMM";
  }
  if (pair._meteoraData?.verifiedType === "DAMM v2" || pair._meteoraData?.isDammV2) {
    return "DAMM v2";
  }
  return null;
}

/**
 * A pool MetAgent shows: a Solana Meteora pool that is DLMM or DAMM v2 (by label or verified),
 * not DAMM v1, and not rejected by the Data API check.
 */
export function isShownPool(p) {
  return isSupportedMeteoraPair(p) && !p._meteoraData?.isRejected && !!classifyPoolType(p);
}

/**
 * Evaluates whether a pool's counter-asset (quote token) is an authentic,
 * trusted asset (SOL, USDC, USDT, or verified majors/stables), by address.
 */
export function isTrustedQuotePool(p, tokenMint) {
  if (!p) return false;
  const target = String(tokenMint || p._tokenMint || "").toLowerCase();
  const addrA = p.baseToken?.address || "";
  const addrB = p.quoteToken?.address || "";
  const isTrusted = (addr) => !!addr && TRUSTED_QUOTE_MINTS_LOWER.has(addr.toLowerCase());

  if (target) {
    if (addrA.toLowerCase() === target) return isTrusted(addrB);
    if (addrB.toLowerCase() === target) return isTrusted(addrA);
    return isTrusted(addrB || addrA);
  }
  return isTrusted(addrB) || isTrusted(addrA);
}

/**
 * Display name "X / Y" in the pool's on-chain token order, as Meteora shows it.
 */
export function poolDisplayName(p, fallbackBase = "?", fallbackQuote = "?") {
  const x = p?._meteoraData?.tokenXSymbol ?? p?.token_x?.symbol;
  const y = p?._meteoraData?.tokenYSymbol ?? p?.token_y?.symbol;
  if (x && y) return `${x} / ${y}`;
  return `${p?.baseToken?.symbol || fallbackBase} / ${p?.quoteToken?.symbol || fallbackQuote}`;
}

// type: "DLMM" | "DAMM v2"
// DLMM links include the project's Meteora referral code (disclosed in README.md) to support development.
export function meteoraPoolUrl(type, poolAddr) {
  const addr = encodeURIComponent(poolAddr || "");
  if (type === "DLMM") return `https://app.meteora.ag/dlmm/${addr}?referral_code=9AY32DUVFD`;
  return `https://app.meteora.ag/dammv2/${addr}`;
}

// A Meteora pool page (DLMM or DAMM v2), as MetAgent links to it: counts as a "pool opened" (src/bg/stats.js)
const METEORA_POOL_URL_RE = /^https:\/\/app\.meteora\.ag\/(dlmm|dammv2)\/[1-9A-HJ-NP-Za-km-z]{32,44}\/?(?:[?#].*)?$/;
export function isMeteoraPoolUrl(url) {
  return typeof url === "string" && METEORA_POOL_URL_RE.test(url);
}

// Meteora's standard create-pool pages (not launch-pool flows).
export function meteoraCreatePoolUrl(type, mint) {
  const url = type === "DLMM"
    ? "https://app.meteora.ag/create/dlmm/standard"
    : "https://app.meteora.ag/create/dammv2/standard";
  return mint ? `${url}?${URL_PARAMS.mint}=${encodeURIComponent(mint)}` : url;
}

// ── Alert targets ──
export const NOTIFY_TYPE_LABELS = Object.freeze({ all: "Both", dlmm: "DLMM", damm: "DAMM v2" });

export function normalizeAlertTarget(poolType) {
  const t = String(poolType || "all").toLowerCase();
  if (t === "dlmm") return "dlmm";
  if (t === "damm" || t === "damm_v2") return "damm";
  return "all";
}

// Pool types (as alert targets) that the token does not have yet: subset of ["dlmm", "damm"]
export function getMissingPoolTypes(pools) {
  const list = pools || [];
  const missing = [];
  if (!list.some((p) => p.type === "DLMM")) missing.push("dlmm");
  if (!list.some((p) => p.type === "DAMM v2")) missing.push("damm");
  return missing;
}

/**
 * Derives SOL's USD price from the deepest-liquidity SOL pair in `pairs`, or null if none can tell us.
 * @param {any[]} pairs
 * @returns {number | null}
 */
export function solUsdPriceFromPairs(pairs) {
  /** @type {number | null} */
  let bestPrice = null;
  let bestLiq = -1;
  for (const p of pairs || []) {
    /** @type {number | null} */
    let price = null;
    if (SOL_MINTS_LOWER.has((p?.quoteToken?.address || "").toLowerCase())) {
      const usd = toFiniteNumber(p.priceUsd);
      const native = toFiniteNumber(p.priceNative);
      if (usd != null && usd > 0 && native != null && native > 0) price = usd / native;
    } else if (SOL_MINTS_LOWER.has((p?.baseToken?.address || "").toLowerCase())) {
      const usd = toFiniteNumber(p.priceUsd);
      if (usd != null && usd > 0) price = usd;
    }
    if (price == null) {
      const md = p?._meteoraData;
      const quoteUsd = toFiniteNumber(md?.quoteUsd);
      if (quoteUsd != null && quoteUsd > 0 && SOL_MINTS_LOWER.has(String(md?.quoteMint || "").toLowerCase())) {
        price = quoteUsd;
      }
    }
    if (price != null) {
      const liq = Math.max(toFiniteNumber(p?._meteoraData?.tvl) ?? 0, toFiniteNumber(p?.liquidity?.usd) ?? 0);
      if (bestPrice == null || liq > bestLiq) {
        bestPrice = price;
        bestLiq = liq;
      }
    }
  }
  return bestPrice;
}

/**
 * USD price of the watched token as quoted by a pair, or null when the pair can't tell us.
 * @param {any} pair
 * @param {string | null | undefined} tokenMint
 * @param {number | null} [solPriceUsd]
 */
export function tokenUsdPrice(pair, tokenMint, solPriceUsd = null) {
  const liveMeteoraPrice = toFiniteNumber(pair?._meteoraData?.poolUsdPrice);
  if (liveMeteoraPrice != null && liveMeteoraPrice > 0) {
    return liveMeteoraPrice;
  }
  const baseAddr = (pair?.baseToken?.address || "").toLowerCase();
  const quoteAddr = (pair?.quoteToken?.address || "").toLowerCase();
  const target = String(tokenMint || pair?._tokenMint || "").toLowerCase();

  const priceUsd = toFiniteNumber(pair?.priceUsd);
  const priceNative = toFiniteNumber(pair?.priceNative);
  const solUsd = toFiniteNumber(solPriceUsd);

  if (!target || baseAddr === target) {
    if (priceUsd != null && priceUsd > 0) {
      return priceUsd;
    }
    if (priceNative != null && priceNative > 0) {
      if (STABLE_USD_MINTS_LOWER.has(quoteAddr)) {
        return priceNative;
      }
      if (SOL_MINTS_LOWER.has(quoteAddr) && solUsd != null && solUsd > 0) {
        return priceNative * solUsd;
      }
    }
    return null;
  }

  if (quoteAddr === target) {
    if (priceUsd != null && priceUsd > 0 && priceNative != null && priceNative > 0) {
      return priceUsd / priceNative;
    }
  }

  return null;
}

// The entry bin of a DLMM position from what was deposited (Meteora's allTimeDeposits).
export function lpEntryBinFromDeposits(p, deposits, yMint) {
  const n = (v) => toFiniteNumber(v) ?? NaN;
  const pos = (v) => Number.isFinite(v) && v > 0;
  const xa = n(deposits?.tokenX?.amount);
  const ya = n(deposits?.tokenY?.amount);
  if (!p || !pos(xa)) return null;
  const y = String(yMint || "").toLowerCase();
  const ySol = SOL_MINTS_LOWER.has(y) ? 1 : pos(ya) ? n(deposits.tokenY.amountSol) / ya : NaN;
  const yUsd = STABLE_USD_MINTS_LOWER.has(y) ? 1 : pos(ya) ? n(deposits.tokenY.usd) / ya : NaN;
  const xSol = n(deposits.tokenX.amountSol) / xa;
  const xUsd = n(deposits.tokenX.usd) / xa;
  const entry = pos(xSol) && pos(ySol) ? xSol / ySol : pos(xUsd) && pos(yUsd) ? xUsd / yUsd : NaN;
  return lpBinOfPrice(p, entry);
}

// The DLMM bin nearest to `price` (units of Y per X) for a position's range { minPrice, lowerBinId, binStep }
export function lpBinOfPrice(p, price) {
  const pos = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!p || !pos(price) || !pos(p.minPrice) || !pos(p.binStep) || !Number.isInteger(p.lowerBinId)) return null;
  const bin = p.lowerBinId + Math.round(Math.log(price / p.minPrice) / Math.log(1 + p.binStep / 10000));
  return Number.isInteger(bin) ? bin : null;
}

// How far a DLMM position's range reaches below and above `price`: { downPct, upPct }, or null
export function lpRangeFrom(p, price) {
  const ok = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!p || !ok(price) || !ok(p.minPrice) || !ok(p.maxPrice) || p.maxPrice < p.minPrice) return null;
  return { downPct: (p.minPrice / price - 1) * 100, upPct: (p.maxPrice / price - 1) * 100 };
}

export function lpRangeFromEntry(p, entryBin) {
  const ok = (v) => typeof v === "number" && Number.isFinite(v);
  if (!p || !ok(entryBin) || !ok(p.minPrice) || !ok(p.maxPrice) || !ok(p.lowerBinId) || !ok(p.binStep)) return null;
  if (p.minPrice <= 0 || p.maxPrice < p.minPrice || p.binStep <= 0) return null;
  const entry = p.minPrice * (1 + p.binStep / 10000) ** (entryBin - p.lowerBinId);
  if (!ok(entry) || entry <= 0) return null;
  const place = (price) => (ok(price) && price > 0 && p.maxPrice > p.minPrice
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
