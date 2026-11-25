/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Pool Helpers (Solana Meteora + EVM Delta)
   Loaded by both the content scripts and the background script,
   so pool classification, URLs and prices live in one place.
   Real addresses are checked with solana.isPublicKey / evm.isEvmAddress;
   isAddressLike is for URL input.
   ────────────────────────────────────────────────────────────── */

import { toFiniteNumber } from "./protocol.js";
import { isPublicKey } from "./solana.js";
import { isEvmAddress, isPoolIdentifier } from "./evm.js";
import {
  CHAINS, MINTS,
  getChain, normalizeChainSlug, isEvmChain,
  isTrustedQuoteAddress, isNativeQuoteAddress, isStableUsdAddress,
  meteoraPoolUrl, meteoraCreatePoolUrl, deltaPoolUrl, deltaCreatePoolUrl,
} from "./chains.js";

export { MINTS, meteoraPoolUrl, meteoraCreatePoolUrl, deltaPoolUrl, deltaCreatePoolUrl };

// Looser check for Solana URLs (DexScreener lowercases pair addresses, which are no longer strict base58).
// Explicitly rejects `0x…` EVM hex strings so EVM addresses never match Solana.
export function isSolanaAddressLike(addr) {
  return typeof addr === "string" && !/^0x/i.test(addr) && /^[A-Za-z0-9]{32,44}$/.test(addr);
}

// Chain-aware URL/input address check. Without a chain, accepts Solana-like or EVM address/V4 PoolId.
export function isAddressLike(addr, chain = null) {
  if (typeof addr !== "string" || !addr) return false;
  if (chain) {
    if (chain === "sol") return isSolanaAddressLike(addr);
    if (chain === "evm") return isPoolIdentifier(addr);
    const c = getChain(chain);
    if (!c) return false;
    return c.kind === "sol" ? isSolanaAddressLike(addr) : isPoolIdentifier(addr);
  }
  return isSolanaAddressLike(addr) || isPoolIdentifier(addr);
}

/**
 * Strict token address validator for a given chain (default: any supported kind)
 * @param {string} addr
 * @param {string | null} [chain]
 */
export function isValidTokenAddr(addr, chain = null) {
  if (typeof addr !== "string" || !addr) return false;
  if (chain) {
    const c = getChain(chain);
    if (!c) return false;
    return c.addressKindCheck(addr);
  }
  return isPublicKey(addr) || isEvmAddress(addr);
}

// ── DEX & excluded pool checks ──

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

export function isUniswapDex(dexId) {
  const id = (dexId || "").toLowerCase();
  return id === "uniswap" || id === "uniswap_v3" || id === "uniswap_v4" || id === "uniswapv3" || id === "uniswapv4";
}

// Explicitly exclude Uniswap V2 (Delta Ladders operate on Uniswap V3 & V4 concentrated liquidity pools only)
export function isUniswapV2(pair) {
  const labels = (pair?.labels || []).map((l) => String(l).toLowerCase());
  const dexId = (pair?.dexId || "").toLowerCase();
  return labels.includes("v2") || labels.includes("v1") || dexId === "uniswap_v2" || dexId === "uniswapv2";
}

// ── Solana quote sets derived from CHAINS.solana.trustedQuotes (single source of truth) ──
const SOLANA_QUOTES = CHAINS.solana.trustedQuotes;
const lowerSet = (tokens) => new Set(tokens.map((t) => t.address.toLowerCase()));
export const TRUSTED_QUOTE_MINTS = new Set(SOLANA_QUOTES.map((t) => t.address));
export const TRUSTED_QUOTE_MINTS_LOWER = lowerSet(SOLANA_QUOTES);
export const SOL_MINTS_LOWER = lowerSet(SOLANA_QUOTES.filter((t) => t.kind === "native"));
export const STABLE_USD_MINTS_LOWER = lowerSet(SOLANA_QUOTES.filter((t) => t.kind === "usd"));

/**
 * The base side of a pool: the token that isn't a quote. Takes the two tokens as { mint|address, symbol }
 * in any order and returns one of them. A USD stablecoin is the strongest quote, then native and other
 * trusted quotes, then any other token; the weaker quote is the base.
 */
export function baseTokenOf(x, y, chain = "solana") {
  const slug = normalizeChainSlug(chain) || "solana";
  const rank = (t) => {
    const addr = String(t?.address || t?.mint || "");
    if (!addr) return 0;
    if (isStableUsdAddress(slug, addr)) return 2;
    return isTrustedQuoteAddress(slug, addr) ? 1 : 0;
  };
  return rank(y) < rank(x) ? y : x;
}

// Solana Meteora pair that is not DAMM v1 (it may still be unlabeled until enrichment verifies it)
export function isSupportedMeteoraPair(p) {
  return !!p && p.chainId === "solana" && isMeteoraDex(p.dexId) && !isDammV1(p);
}

// Supported Delta EVM pair (Uniswap V3 or V4 on one of the 5 Delta chains, never V2)
export function isSupportedDeltaPair(p) {
  return !!p && isEvmChain(p.chainId) && isUniswapDex(p.dexId) && !isUniswapV2(p);
}

/**
 * Classifies a pair by venue:
 * - Meteora (Solana): "DLMM" | "DAMM v2" (excludes DAMM v1)
 * - Delta (EVM): "Uniswap V4" | "Uniswap V3" (excludes Uniswap V2)
 * Returns null if excluded or cannot be verified.
 */
export function classifyPoolType(pair) {
  if (!pair) return null;
  const chain = getChain(pair.chainId || pair.chain);
  const venue = chain?.venue || (isUniswapDex(pair.dexId) ? "delta" : "meteora");

  if (venue === "delta") {
    const venueData = pair._deltaData || pair._venueData;
    if (isUniswapV2(pair) || venueData?.isRejected) return null;
    if (!isUniswapDex(pair.dexId)) return null;

    const labels = (pair.labels || []).map((l) => String(l).toLowerCase());
    const dexId = (pair.dexId || "").toLowerCase();

    if (labels.includes("v4") || dexId === "uniswap_v4" || dexId === "uniswapv4" || venueData?.verifiedType === "Uniswap V4") {
      return "Uniswap V4";
    }
    if (labels.includes("v3") || dexId === "uniswap_v3" || dexId === "uniswapv3" || venueData?.verifiedType === "Uniswap V3") {
      return "Uniswap V3";
    }
    if (typeof pair.pairAddress === "string" && /^0x[0-9a-fA-F]{64}$/.test(pair.pairAddress)) {
      return "Uniswap V4";
    }
    if (isEvmAddress(pair.pairAddress) && !labels.some((l) => /^v[12]$/.test(l))) {
      return "Uniswap V3";
    }
    return null;
  }

  if (isDammV1(pair)) return null;
  const venueData = pair._meteoraData || pair._venueData;
  if (venueData?.isRejected) return null;

  const labels = pair.labels || [];
  const dexId = (pair.dexId || "").toLowerCase();

  if (labels.includes("DLMM") || dexId === "dlmm" || dexId === "meteora_dlmm" || labels.includes("concentrated")) {
    return "DLMM";
  }
  if (labels.includes("DYN2") || labels.includes("DAMM v2") || labels.includes("CP-AMM")) {
    return "DAMM v2";
  }
  if (venueData?.verifiedType === "DLMM" || venueData?.isDlmm) {
    return "DLMM";
  }
  if (venueData?.verifiedType === "DAMM v2" || venueData?.isDammV2) {
    return "DAMM v2";
  }
  return null;
}

/**
 * A pool MetAgent shows: a supported Meteora or Delta pair that is not rejected and classifies cleanly.
 */
export function isShownPool(p) {
  if (!p) return false;
  const chain = getChain(p.chainId || p.chain);
  if (!chain) return false;
  if (chain.venue === "delta") {
    return isSupportedDeltaPair(p) && !p._deltaData?.isRejected && !p._venueData?.isRejected && !!classifyPoolType(p);
  }
  return isSupportedMeteoraPair(p) && !p._meteoraData?.isRejected && !p._venueData?.isRejected && !!classifyPoolType(p);
}

/**
 * Evaluates whether a pool's counter-asset (quote token) is a verified quote on its chain, by address.
 */
export function isTrustedQuotePool(p, tokenAddress) {
  if (!p) return false;
  const target = String(tokenAddress || p._tokenAddress || p._tokenMint || "").toLowerCase();
  const addrA = p.baseToken?.address || "";
  const addrB = p.quoteToken?.address || "";
  const explicitChain = normalizeChainSlug(p.chainId || p.chain);
  const chainSlug = explicitChain
    || (isEvmAddress(addrA) || isEvmAddress(addrB) || isEvmAddress(target) ? null : "solana");
  const isTrusted = (addr) => !!addr && isTrustedQuoteAddress(chainSlug, addr);

  if (target) {
    if (addrA.toLowerCase() === target) return isTrusted(addrB);
    if (addrB.toLowerCase() === target) return isTrusted(addrA);
    return isTrusted(addrB || addrA);
  }
  return isTrusted(addrB) || isTrusted(addrA);
}

/**
 * Display name "X / Y". On Meteora follows on-chain token order when available.
 */
export function poolDisplayName(p, fallbackBase = "?", fallbackQuote = "?") {
  const venueData = p?._meteoraData || p?._venueData;
  const x = venueData?.tokenXSymbol ?? p?.token_x?.symbol;
  const y = venueData?.tokenYSymbol ?? p?.token_y?.symbol;
  if (x && y) return `${x} / ${y}`;
  return `${p?.baseToken?.symbol || fallbackBase} / ${p?.quoteToken?.symbol || fallbackQuote}`;
}

// ── Alert targets ──
export const NOTIFY_TYPE_LABELS = Object.freeze({
  all: "Both",
  dlmm: "DLMM",
  damm: "DAMM v2",
  v4: "V4",
  v3: "V3",
});

export function normalizeAlertTarget(poolType) {
  const t = String(poolType || "all").toLowerCase();
  if (t === "dlmm") return "dlmm";
  if (t === "damm" || t === "damm_v2" || t === "damm v2") return "damm";
  if (t === "v4" || t === "uniswap v4") return "v4";
  if (t === "v3" || t === "uniswap v3") return "v3";
  return "all";
}

// Pool types (as alert targets) that the token does not have yet
export function getMissingPoolTypes(pools, venue = "meteora") {
  const list = pools || [];
  const missing = [];
  if (venue === "delta") {
    if (!list.some((p) => p.type === "Uniswap V4")) missing.push("v4");
    if (!list.some((p) => p.type === "Uniswap V3")) missing.push("v3");
    return missing;
  }
  if (!list.some((p) => p.type === "DLMM")) missing.push("dlmm");
  if (!list.some((p) => p.type === "DAMM v2")) missing.push("damm");
  return missing;
}

/**
 * USD price of the watched token as quoted by a pair, or null when the pair can't tell us.
 * @param {any} pair
 * @param {string | null | undefined} tokenAddress
 * @param {number | null} [nativePriceUsd]
 */
export function tokenUsdPrice(pair, tokenAddress, nativePriceUsd = null) {
  const liveVenuePrice = parseFloat(pair?._meteoraData?.poolUsdPrice ?? pair?._venueData?.poolUsdPrice);
  if (Number.isFinite(liveVenuePrice) && liveVenuePrice > 0) {
    return liveVenuePrice;
  }
  const baseAddr = (pair?.baseToken?.address || "").toLowerCase();
  const quoteAddr = (pair?.quoteToken?.address || "").toLowerCase();
  const target = String(tokenAddress || pair?._tokenAddress || pair?._tokenMint || "").toLowerCase();
  const explicitChain = normalizeChainSlug(pair?.chainId || pair?.chain);
  const chainSlug = explicitChain
    || (isEvmAddress(baseAddr) || isEvmAddress(quoteAddr) || isEvmAddress(target) ? null : "solana");

  const priceUsd = toFiniteNumber(pair?.priceUsd);
  const priceNative = toFiniteNumber(pair?.priceNative);

  if (!target || baseAddr === target) {
    if (priceUsd != null && priceUsd > 0) {
      return priceUsd;
    }
    if (priceNative != null && priceNative > 0) {
      if (isStableUsdAddress(chainSlug, quoteAddr)) {
        return priceNative;
      }
      if (isNativeQuoteAddress(chainSlug, quoteAddr) && nativePriceUsd != null && Number.isFinite(nativePriceUsd) && nativePriceUsd > 0) {
        return priceNative * nativePriceUsd;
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
