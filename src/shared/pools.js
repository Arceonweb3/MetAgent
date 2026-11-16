/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Pool Helpers
   Loaded by both the content scripts (window) and the background
   script (service worker `self` / Firefox background page), so
   pool classification, URLs and prices live in one place.
   A real Solana address is checked with MetAgent.solana.isPublicKey
   (src/shared/solana.js); isAddressLike is only for URL input.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

// Looser check for DexScreener URLs, which lowercase pair addresses (not valid base58 anymore).
// Safe to interpolate into API URLs; the real-cased address comes back from DexScreener.
MetAgent.isAddressLike = function(addr) {
  return typeof addr === "string" && /^[A-Za-z0-9]{32,44}$/.test(addr);
};

MetAgent.isMeteoraDex = function(dexId) {
  const id = (dexId || "").toLowerCase();
  return id === "meteora" || id === "dlmm" || id === "meteora_dlmm";
};

/**
 * Detects legacy DAMM v1 pools that must be completely excluded.
 * DexScreener uses "DYN" for DAMM v1 (Dynamic AMM), whereas DAMM v2 is "DYN2".
 */
MetAgent.isDammV1 = function(pair) {
  const labels = (pair && pair.labels) || [];
  if (labels.includes("DYN") && !labels.includes("DYN2")) return true;
  if (labels.includes("DAMM") && !labels.includes("DAMM v2") && !labels.includes("DYN2")) return true;
  if (labels.includes("Dynamic AMM") || labels.includes("DAMM v1") || labels.includes("DYN1")) return true;
  return false;
};

// Mints other files name in code (Quick Fill quotes, the ignore list). The rest live only in the list below.
MetAgent.MINTS = Object.freeze({
  WSOL: "So11111111111111111111111111111111111111112",
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
});

// Quote tokens MetAgent trusts (checked by contract address, so a fake "USDC" doesn't pass).
//   kind "sol": SOL itself (prices quoted in SOL convert with SOL's USD price). Pools and APIs name SOL
//     by the wrapped-SOL mint; 1111…1 is the System Program, not a token (it stays in IGNORE_ADDRESSES)
//   kind "usd": a US-dollar stablecoin, worth $1 when no USD price is known
//   no kind: trusted, but its USD price must come from an API (EURC ≈ $1.10, liquid-staked SOL)
// The sets below are derived from this list, so a new quote token is added in one place.
(function() {
  const QUOTE_TOKENS = [
    { mint: MetAgent.MINTS.WSOL, name: "Wrapped SOL", kind: "sol" },
    { mint: MetAgent.MINTS.USDC, name: "USDC (Circle)", kind: "usd" },
    { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", name: "USDT (Tether)", kind: "usd" },
    { mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", name: "PYUSD (PayPal / Paxos)", kind: "usd" },
    { mint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", name: "USDG (Global Dollar / Paxos)", kind: "usd" },
    { mint: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", name: "USDS (Sky)", kind: "usd" },
    { mint: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", name: "EURC (Circle Euro)" },
    { mint: "jupSoLaHXQiZZTSfEWMTRRfpnygnwq8DgCvDVmgrWhD", name: "JupSOL" },
    { mint: "bSo13r4TkiE4KumL71LsHTPpL2EuBYLFx6h9HP3piy1", name: "bSOL" },
    { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", name: "mSOL" },
    { mint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", name: "INF" },
  ];
  // Lowercased sets: DexScreener pair URLs and some APIs lowercase addresses
  const lower = (tokens) => new Set(tokens.map((t) => t.mint.toLowerCase()));
  MetAgent.TRUSTED_QUOTE_MINTS = new Set(QUOTE_TOKENS.map((t) => t.mint));
  MetAgent.TRUSTED_QUOTE_MINTS_LOWER = lower(QUOTE_TOKENS);
  MetAgent.SOL_MINTS_LOWER = lower(QUOTE_TOKENS.filter((t) => t.kind === "sol"));
  MetAgent.STABLE_USD_MINTS_LOWER = lower(QUOTE_TOKENS.filter((t) => t.kind === "usd"));
})();

/**
 * The base side of a pool: the token that isn't a quote. Takes the two tokens as { mint, symbol }
 * in any order and returns one of them. A USD stablecoin is the strongest quote, then SOL and the
 * other trusted quotes, then any other token; the weaker quote is the base, so SOL / USDC has SOL as
 * its base and TOKEN / SOL has TOKEN. When both are equally strong, the first one (token X) is the base.
 */
MetAgent.baseTokenOf = function(x, y) {
  const rank = (t) => {
    const mint = String(t?.mint || "").toLowerCase();
    if (MetAgent.STABLE_USD_MINTS_LOWER.has(mint)) return 2;
    return MetAgent.TRUSTED_QUOTE_MINTS_LOWER.has(mint) ? 1 : 0;
  };
  return rank(y) < rank(x) ? y : x;
};

// Solana Meteora pair that is not DAMM v1 (it may still be unlabeled until enrichment verifies it)
MetAgent.isSupportedMeteoraPair = function(p) {
  return !!p && p.chainId === "solana" && MetAgent.isMeteoraDex(p.dexId) && !MetAgent.isDammV1(p);
};

/**
 * Classifies a Meteora pair strictly as "DLMM" or "DAMM v2".
 * Returns null if the pool is DAMM v1 or cannot be verified.
 */
MetAgent.classifyPoolType = function(pair) {
  if (!pair || MetAgent.isDammV1(pair)) return null;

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
};

/**
 * A pool MetAgent shows: a Solana Meteora pool that is DLMM or DAMM v2 (by label or verified),
 * not DAMM v1, and not rejected by the Data API check. The background sends only these, and
 * alerts fire only for these.
 */
MetAgent.isShownPool = function(p) {
  return MetAgent.isSupportedMeteoraPair(p) && !p._meteoraData?.isRejected && !!MetAgent.classifyPoolType(p);
};

/**
 * Evaluates whether a pool's counter-asset (quote token) is an authentic,
 * trusted asset (SOL, USDC, USDT, or verified majors/stables), by address.
 * Takes a DexScreener-style pair ({ baseToken, quoteToken }).
 */
MetAgent.isTrustedQuotePool = function(p, tokenMint) {
  if (!p) return false;
  const target = String(tokenMint || p._tokenMint || "").toLowerCase();
  const addrA = p.baseToken?.address || "";
  const addrB = p.quoteToken?.address || "";
  const isTrusted = (addr) => !!addr && MetAgent.TRUSTED_QUOTE_MINTS_LOWER.has(addr.toLowerCase());

  if (target) {
    if (addrA.toLowerCase() === target) return isTrusted(addrB);
    if (addrB.toLowerCase() === target) return isTrusted(addrA);
    return isTrusted(addrB || addrA);
  }
  return isTrusted(addrB) || isTrusted(addrA);
};

/**
 * Display name "X / Y" in the pool's on-chain token order, as Meteora shows it (e.g. "SOL / AAPLCAT").
 * DexScreener (and our own direct-pool pairs) put the watched token first as baseToken, which flips
 * SOL-first pools; the base/quote sides stay that way internally because the price math relies on them.
 * Takes a pair with `_meteoraData.tokenXSymbol/tokenYSymbol`, or a Meteora datapi pool (`token_x`/`token_y`).
 */
MetAgent.poolDisplayName = function(p, fallbackBase = "?", fallbackQuote = "?") {
  const x = p?._meteoraData?.tokenXSymbol ?? p?.token_x?.symbol;
  const y = p?._meteoraData?.tokenYSymbol ?? p?.token_y?.symbol;
  if (x && y) return `${x} / ${y}`;
  return `${p?.baseToken?.symbol || fallbackBase} / ${p?.quoteToken?.symbol || fallbackQuote}`;
};

// type: "DLMM" | "DAMM v2"
MetAgent.meteoraPoolUrl = function(type, poolAddr) {
  const addr = encodeURIComponent(poolAddr || "");
  if (type === "DLMM") return `https://app.meteora.ag/dlmm/${addr}?referral_code=9AY32DUVFD`;
  return `https://app.meteora.ag/dammv2/${addr}`;
};

// Meteora's standard create-pool pages (not the launch-pool flows at /create/*/launch).
// `mint` tells Quick Fill which token to enter on that page.
MetAgent.meteoraCreatePoolUrl = function(type, mint) {
  const url = type === "DLMM"
    ? "https://app.meteora.ag/create/dlmm/standard"
    : "https://app.meteora.ag/create/dammv2/standard";
  return mint ? `${url}?${MetAgent.URL_PARAMS.mint}=${encodeURIComponent(mint)}` : url;
};

// ── Alert targets ──
// Watchlist entries store poolType "all" | "dlmm" | "damm" ("damm_v2" accepted for older entries).
// Display names of the alert targets
MetAgent.NOTIFY_TYPE_LABELS = Object.freeze({ all: "Both", dlmm: "DLMM", damm: "DAMM v2" });

MetAgent.normalizeAlertTarget = function(poolType) {
  const t = String(poolType || "all").toLowerCase();
  if (t === "dlmm") return "dlmm";
  if (t === "damm" || t === "damm_v2") return "damm";
  return "all";
};

// Pool types (as alert targets) that the token does not have yet: subset of ["dlmm", "damm"]
MetAgent.getMissingPoolTypes = function(pools) {
  const list = pools || [];
  const missing = [];
  if (!list.some((p) => p.type === "DLMM")) missing.push("dlmm");
  if (!list.some((p) => p.type === "DAMM v2")) missing.push("damm");
  return missing;
};

// USD price of the watched token as quoted by a pair, or null when the pair can't tell us.
// Prefers live Meteora active-bin USD price (`_meteoraData.poolUsdPrice`) when available;
// otherwise uses DexScreener's `priceUsd` or derives it for inverted/custom pairs.
MetAgent.tokenUsdPrice = function(pair, tokenMint, solPriceUsd = null) {
  const liveMeteoraPrice = parseFloat(pair?._meteoraData?.poolUsdPrice);
  if (Number.isFinite(liveMeteoraPrice) && liveMeteoraPrice > 0) {
    return liveMeteoraPrice;
  }
  const baseAddr = (pair?.baseToken?.address || "").toLowerCase();
  const quoteAddr = (pair?.quoteToken?.address || "").toLowerCase();
  const target = String(tokenMint || pair?._tokenMint || "").toLowerCase();

  const priceUsd = parseFloat(pair?.priceUsd);
  const priceNative = parseFloat(pair?.priceNative);

  // Case 1: Watched token is baseToken (e.g. standard pairs or SMOOVE/NIO on PumpSwap)
  if (!target || baseAddr === target) {
    if (Number.isFinite(priceUsd) && priceUsd > 0) {
      return priceUsd;
    }
    // If priceUsd is missing but priceNative is in a US-dollar stablecoin (STABLE_USD_MINTS_LOWER)
    if (Number.isFinite(priceNative) && priceNative > 0) {
      if (MetAgent.STABLE_USD_MINTS_LOWER.has(quoteAddr)) {
        return priceNative;
      }
      // If priceNative is in SOL and solPriceUsd is available
      if (MetAgent.SOL_MINTS_LOWER.has(quoteAddr) && Number.isFinite(solPriceUsd) && solPriceUsd > 0) {
        return priceNative * solPriceUsd;
      }
    }
    return null;
  }

  // Case 2: Watched token is quoteToken (e.g. custom pairs where another token is paired against ours)
  // 1 baseToken = priceUsd USD
  // 1 baseToken = priceNative watchedTokens
  // => 1 watchedToken = priceUsd / priceNative USD
  if (quoteAddr === target) {
    if (Number.isFinite(priceUsd) && priceUsd > 0 && Number.isFinite(priceNative) && priceNative > 0) {
      return priceUsd / priceNative;
    }
  }

  return null;
};
