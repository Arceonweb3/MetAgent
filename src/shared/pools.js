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

// type: "DLMM" | "DAMM v2"
MetAgent.meteoraPoolUrl = function(type, poolAddr) {
  const addr = encodeURIComponent(poolAddr || "");
  if (type === "DLMM") return `https://app.meteora.ag/dlmm/${addr}?referral_code=9AY32DUVFD`;
  return `https://app.meteora.ag/dammv2/${addr}`;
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
      name: match.name,
      type,
      binStep: type === "DLMM" ? num(match.pool_config?.bin_step ?? match.bin_step) : null,
      baseFeePct: num(match.pool_config?.base_fee_pct),
      url: MetAgent.meteoraPoolUrl(type, match.address),
    };
  };

  let found = (wantDlmm && fromDatapi(dlmmList, "DLMM")) || (wantDamm && fromDatapi(dammList, "DAMM v2")) || null;
  if (found) return found;

  for (const p of dexPairs || []) {
    if (p.chainId !== "solana" || !MetAgent.isMeteoraDex(p.dexId) || p._meteoraData?.isRejected || MetAgent.isDammV1(p)) continue;
    const isDlmm = !!(p._meteoraData?.isDlmm || (p.dexId || "").toLowerCase() === "dlmm" || (p.labels || []).includes("DLMM"));
    if (isDlmm ? !wantDlmm : !wantDamm) continue;
    const type = isDlmm ? "DLMM" : "DAMM v2";
    return {
      address: p.pairAddress,
      name: `${p.baseToken?.symbol || "Token"} / ${p.quoteToken?.symbol || "SOL"}`,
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

// USD price of the watched token as quoted by a pair, or null when the pair can't tell us.
// DexScreener's priceUsd is the price of the pair's BASE token, so a pair where the watched
// token is the quote side would report some other token's price. Zero/garbage prices are dropped too.
MetAgent.tokenUsdPrice = function(pair, tokenMint) {
  const baseAddr = pair?.baseToken?.address;
  if (tokenMint && baseAddr && baseAddr.toLowerCase() !== String(tokenMint).toLowerCase()) return null;
  const price = parseFloat(pair?.priceUsd);
  return Number.isFinite(price) && price > 0 ? price : null;
};
