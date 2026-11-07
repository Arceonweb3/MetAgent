/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Pool Helpers
   Loaded by both the content scripts (window) and the background
   script (service worker `self` / Firefox background page), so
   pool classification and alert matching live in one place.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

MetAgent.SOL_ADDR_STRICT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Base58 check only (no ignore list): used by the background to validate incoming addresses
MetAgent.isBase58Address = function(addr) {
  return typeof addr === "string" && MetAgent.SOL_ADDR_STRICT_RE.test(addr);
};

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

// Authentic trusted quote token mints on Solana (SOL, USDC, USDT, and verified major assets)
MetAgent.TRUSTED_QUOTE_MINTS = new Set([
  "So11111111111111111111111111111111111111112",  // Wrapped SOL
  "11111111111111111111111111111111",             // Native SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC (Circle)
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT (Tether)
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD (PayPal / Paxos)
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH", // USDG (Global Dollar / Paxos)
  "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", // EURC (Circle Euro)
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",  // USDS (Sky / Maker)
  "jupSoLaHXQiZZTSfEWMTRRfpnygnwq8DgCvDVmgrWhD",  // JupSOL
  "bSo13r4TkiE4KumL71LsHTPpL2EuBYLFx6h9HP3piy1",  // bSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",  // mSOL
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", // INF
]);

MetAgent.TRUSTED_QUOTE_MINTS_LOWER = new Set(
  [...MetAgent.TRUSTED_QUOTE_MINTS].map((m) => m.toLowerCase())
);

/**
 * Hedged request: runs `starters[0]`, and starts the next one if no result arrived within
 * `hedgeMs` (or right away when the current one fails). Resolves with the first non-null
 * result, or null when all fail. Each starter gets an AbortSignal; the losers are aborted.
 */
MetAgent.hedgedFirst = function(starters, hedgeMs) {
  return new Promise((resolve) => {
    const controllers = [];
    let next = 0;
    let running = 0;
    let done = false;
    let hedgeTimer = null;

    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(hedgeTimer);
      for (const c of controllers) c.abort();
      resolve(value);
    };

    const startNext = () => {
      clearTimeout(hedgeTimer);
      if (done || next >= starters.length) {
        if (!done && running === 0) finish(null);
        return;
      }
      const starter = starters[next++];
      const controller = new AbortController();
      controllers.push(controller);
      running++;
      Promise.resolve()
        .then(() => starter(controller.signal))
        .catch(() => null)
        .then((value) => {
          running--;
          if (value != null) finish(value);
          else startNext();
        });
      if (next < starters.length) hedgeTimer = setTimeout(startNext, hedgeMs);
    };

    startNext();
  });
};

// Wrapped + native SOL, lowercased (DexScreener pair URLs and some APIs lowercase addresses)
MetAgent.SOL_MINTS_LOWER = new Set([
  "so11111111111111111111111111111111111111112",
  "11111111111111111111111111111111",
]);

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
 * Evaluates whether a pool's counter-asset (quote token) is an authentic,
 * trusted asset (SOL, USDC, USDT, or verified majors/stables).
 * Supports both DexScreener pairs ({ baseToken, quoteToken }) and Meteora Data API pools ({ token_x, token_y }).
 */
MetAgent.isTrustedQuotePool = function(p, tokenMint) {
  if (!p) return false;
  const target = String(tokenMint || p._tokenMint || "").toLowerCase();
  const tokA = p.baseToken || p.token_x || {};
  const tokB = p.quoteToken || p.token_y || {};
  const addrA = tokA.address || "";
  const addrB = tokB.address || "";
  const isTrusted = (addr) => !!addr && MetAgent.TRUSTED_QUOTE_MINTS_LOWER.has(addr.toLowerCase());

  if (target) {
    if (addrA.toLowerCase() === target) return isTrusted(addrB);
    if (addrB.toLowerCase() === target) return isTrusted(addrA);
    if (!p.baseToken && (p.token_x || p.token_y)) return false;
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
  return mint ? `${url}?metagent_mint=${encodeURIComponent(mint)}` : url;
};

// ── Alert targets ──
// Watchlist entries store poolType "all" | "dlmm" | "damm" ("damm_v2" accepted for older entries).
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

/**
 * Picks the pool that should trigger an alert for a watchlist entry, or null.
 *   dlmmList / dammList: `data` arrays from the Meteora datapi `pools?query=` endpoints
 *   dexPairs: enriched DexScreener-style pairs from resolveAndFetchPools (fallback)
 */
MetAgent.findAlertPool = function(notif, dlmmList, dammList, dexPairs) {
  const mint = String(notif?.mint || "").toLowerCase();
  if (!mint) return null;
  const target = MetAgent.normalizeAlertTarget(notif.poolType);
  const wantDlmm = target === "all" || target === "dlmm";
  const wantDamm = target === "all" || target === "damm";
  const hasMint = (p) =>
    p?.token_x?.address?.toLowerCase() === mint || p?.token_y?.address?.toLowerCase() === mint;

  const num = (v) => {
    const n = parseFloat(v);
    return v != null && Number.isFinite(n) ? n : null;
  };

  const fromDatapi = (list, type) => {
    const match = (Array.isArray(list) ? list : []).find(hasMint);
    if (!match) return null;
    return {
      address: match.address,
      name: MetAgent.poolDisplayName(match, "Token", "SOL"),
      type,
      binStep: type === "DLMM" ? num(match.pool_config?.bin_step ?? match.bin_step) : null,
      baseFeePct: num(match.pool_config?.base_fee_pct),
      url: MetAgent.meteoraPoolUrl(type, match.address),
    };
  };

  let found = (wantDlmm && fromDatapi(dlmmList, "DLMM")) || (wantDamm && fromDatapi(dammList, "DAMM v2")) || null;
  if (found) return found;

  for (const p of dexPairs || []) {
    if (!MetAgent.isSupportedMeteoraPair(p) || p._meteoraData?.isRejected) continue;
    const type = MetAgent.classifyPoolType(p);
    if (!type) continue;
    const isDlmm = type === "DLMM";
    if (isDlmm ? !wantDlmm : !wantDamm) continue;
    return {
      address: p.pairAddress,
      name: MetAgent.poolDisplayName(p, "Token", "SOL"),
      type,
      binStep: isDlmm ? num(p._meteoraData?.binStep) : null,
      baseFeePct: num(p._meteoraData?.baseFeePct),
      url: MetAgent.meteoraPoolUrl(type, p.pairAddress),
    };
  }
  return null;
};

// Formats bin step & base fee line for Telegram pool alerts (e.g. "Bin Step: 80 · Base Fee: 1%")
MetAgent.formatAlertPoolParams = function(pool) {
  if (!pool) return "";
  const parts = [];
  if (pool.type === "DLMM" && pool.binStep != null && Number.isFinite(Number(pool.binStep))) {
    parts.push(`Bin Step: ${Math.round(Number(pool.binStep))}`);
  }
  if (pool.baseFeePct != null && Number.isFinite(Number(pool.baseFeePct))) {
    const cleanFee = Number(Number(pool.baseFeePct).toFixed(4));
    parts.push(`Base Fee: ${cleanFee}%`);
  }
  return parts.join(" · ");
};

MetAgent.STABLE_USD_MINTS_LOWER = new Set([
  "epjfwdd5aufqssqem2qn1xzybapc8g4weggkzwytdt1v", // USDC
  "es9vmfrzacermjfrf4h2fyd4kconky11mcce8benwnyb", // USDT
]);

/**
 * Computes the live USD price of `tokenMint` directly from a Meteora Data API pool's
 * real-time `current_price` (units of token_y per 1 token_x) and quote USD price,
 * plus the token-level USD oracle price (`tokenOracleUsd`) from the same snapshot.
 */
MetAgent.meteoraPoolUsdPrice = function(mPool, tokenMint) {
  if (!mPool || !tokenMint) return { poolUsdPrice: null, tokenOracleUsd: null };
  const mintLower = String(tokenMint).toLowerCase();
  const tx = mPool.token_x;
  const ty = mPool.token_y;
  const matchX = tx?.address?.toLowerCase() === mintLower;
  const matchY = ty?.address?.toLowerCase() === mintLower;
  if (!matchX && !matchY) return { poolUsdPrice: null, tokenOracleUsd: null };

  const targetTok = matchX ? tx : ty;
  const quoteTok = matchX ? ty : tx;
  const rawOracle = parseFloat(targetTok?.price);
  const tokenOracleUsd = Number.isFinite(rawOracle) && rawOracle > 0 ? rawOracle : null;

  const cp = parseFloat(mPool.current_price);
  if (!Number.isFinite(cp) || cp <= 0) {
    return { poolUsdPrice: null, tokenOracleUsd };
  }

  let quoteUsd = parseFloat(quoteTok?.price);
  if ((!Number.isFinite(quoteUsd) || quoteUsd <= 0) && quoteTok?.address) {
    if (MetAgent.STABLE_USD_MINTS_LOWER.has(quoteTok.address.toLowerCase())) {
      quoteUsd = 1.0;
    }
  }
  if (!Number.isFinite(quoteUsd) || quoteUsd <= 0) {
    return { poolUsdPrice: null, tokenOracleUsd };
  }

  const poolUsdPrice = matchX ? cp * quoteUsd : quoteUsd / cp;
  return {
    poolUsdPrice: Number.isFinite(poolUsdPrice) && poolUsdPrice > 0 ? poolUsdPrice : null,
    tokenOracleUsd,
  };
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
    // If priceUsd is missing but priceNative is in a stable USD asset (USDC, USDT, etc.)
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
