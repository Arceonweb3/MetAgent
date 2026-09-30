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
const api = typeof browser !== "undefined" ? browser : (typeof chrome !== "undefined" ? chrome : null);

/**
 * Fetch helper with timeout to prevent hanging requests.
 */
async function fetchWithTimeout(url, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Identifies legacy DAMM v1 pools that must be excluded.
 * DexScreener uses "DYN" for DAMM v1 (Dynamic AMM), whereas DAMM v2 is "DYN2".
 */
function isDammV1(p) {
  const labels = p.labels || [];
  if (labels.includes("DYN") && !labels.includes("DYN2")) return true;
  if (labels.includes("DAMM") && !labels.includes("DAMM v2") && !labels.includes("DYN2")) return true;
  if (labels.includes("Dynamic AMM") || labels.includes("DAMM v1") || labels.includes("DYN1")) return true;
  return false;
}

/**
 * Enrich Meteora pairs with exact 24h fee and APR data directly from
 * Meteora Data API (DLMM and DAMM v2 endpoints) in parallel.
 * Strictly excludes legacy DAMM v1 pools.
 */
async function enrichMeteoraPools(pairs) {
  if (!pairs || pairs.length === 0) return;

  const meteoraPairs = pairs.filter((p) => {
    if (p.chainId !== "solana") return false;
    const dexId = (p.dexId || "").toLowerCase();
    if (dexId !== "meteora" && dexId !== "dlmm" && dexId !== "meteora_dlmm") return false;
    if (isDammV1(p)) return false;
    return true;
  });

  // Fetch pool details for up to 15 Meteora pools concurrently
  await Promise.allSettled(
    meteoraPairs.slice(0, 15).map(async (p) => {
      const labels = p.labels || [];
      const dexId = (p.dexId || "").toLowerCase();
      const isDlmm = labels.includes("DLMM") || dexId.includes("dlmm") || labels.includes("concentrated");
      const isDammV2 = labels.includes("DYN2") || labels.includes("DAMM v2") || labels.includes("CP-AMM");

      let info = null;
      let verifiedType = null;

      if (isDlmm) {
        info = await fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${p.pairAddress}`, 3000);
        if (info) verifiedType = "DLMM";
      } else if (isDammV2) {
        info = await fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${p.pairAddress}`, 3000);
        if (info) verifiedType = "DAMM v2";
      } else {
        // Pool has no explicit labels: verify against DAMM v2 first, then DLMM
        info = await fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${p.pairAddress}`, 2500);
        if (info) {
          verifiedType = "DAMM v2";
        } else {
          info = await fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${p.pairAddress}`, 2000);
          if (info) verifiedType = "DLMM";
        }
      }

      if (info && verifiedType) {
        const fee24h = info.fees?.["24h"] != null ? parseFloat(info.fees["24h"]) : null;
        const baseFeePct = info.pool_config?.base_fee_pct != null ? parseFloat(info.pool_config.base_fee_pct) : null;
        const binStep = info.pool_config?.bin_step ?? info.bin_step ?? null;
        const apr = info.apr != null ? parseFloat(info.apr) : null;
        const feeTvlRatio24h = info.fee_tvl_ratio?.["24h"] != null ? parseFloat(info.fee_tvl_ratio["24h"]) : null;
        const rawTvl = info.tvl != null ? parseFloat(info.tvl) : null;
        const tvl = rawTvl != null && !isNaN(rawTvl) && rawTvl >= 0.001 ? rawTvl : (rawTvl === 0 ? 0 : null);

        p._meteoraData = {
          fee24h: fee24h,
          feeTvlRatio24h: feeTvlRatio24h,
          tvl: tvl,
          baseFeePct: baseFeePct,
          binStep: binStep,
          apr: apr,
          verifiedType: verifiedType,
          isDlmm: verifiedType === "DLMM",
          isDammV2: verifiedType === "DAMM v2",
          isExact: true,
        };
      } else if (isDlmm || isDammV2) {
        // Explicitly labeled as DLMM or DYN2 on DexScreener but datapi timed out
        const poolType = isDlmm ? "DLMM" : "DAMM v2";
        const baseFeePct = p._meteoraData?.baseFeePct ?? (isDlmm ? 1.0 : 0.25);
        const vol = p.volume?.h24 || 0;
        const estFee = (vol * baseFeePct) / 100;
        const rawTvl = p._meteoraData?.tvl ?? p.liquidity?.usd ?? 0;
        const tvl = !isNaN(parseFloat(rawTvl)) ? Math.max(0, parseFloat(rawTvl)) : 0;
        const estFeeTvlRatio24h = tvl >= 1.0 ? (estFee / tvl) * 100 : null;

        p._meteoraData = {
          fee24h: estFee,
          feeTvlRatio24h: estFeeTvlRatio24h,
          tvl: tvl,
          baseFeePct: baseFeePct,
          binStep: p._meteoraData?.binStep ?? (isDlmm ? 80 : null),
          apr: estFeeTvlRatio24h,
          verifiedType: poolType,
          isDlmm: isDlmm,
          isDammV2: !isDlmm,
          isExact: false,
        };
      } else {
        // Unlabeled pool not confirmed by either DLMM or DAMM v2 API -> mark as rejected
        p._meteoraData = { isRejected: true };
      }
    })
  );
}

/**
 * Resolves address from URL (either token mint or pair address)
 * and fetches all pairs for the underlying token from DexScreener,
 * then enriches Meteora pools with fee, bin step & APR metrics.
 */
async function resolveAndFetchPools(addr) {
  let tokenMint = addr;
  let allPairs = [];

  // Strategy 1: Try as token mint first (pump.fun, birdeye, gmgn, axiom, photon, solscan)
  try {
    const tokenData = await fetchWithTimeout(
      `https://api.dexscreener.com/latest/dex/tokens/${addr}`
    );
    if (tokenData && Array.isArray(tokenData.pairs) && tokenData.pairs.length > 0) {
      tokenMint = addr;
      allPairs = tokenData.pairs;
    }
  } catch (e) {
    console.warn("[MetAgent Background] Token lookup failed:", e.message);
  }

  // Strategy 2: Try as pair address (DexScreener URLs: dexscreener.com/solana/<pairAddr>)
  if (allPairs.length === 0) {
    try {
      const pairData = await fetchWithTimeout(
        `https://api.dexscreener.com/latest/dex/pairs/solana/${addr}`
      );
      if (pairData) {
        const pair = pairData.pair || (pairData.pairs && pairData.pairs[0]);
        if (pair && pair.baseToken && pair.baseToken.address) {
          tokenMint = pair.baseToken.address;
          const allTokenData = await fetchWithTimeout(
            `https://api.dexscreener.com/latest/dex/tokens/${tokenMint}`
          );
          if (allTokenData && Array.isArray(allTokenData.pairs) && allTokenData.pairs.length > 0) {
            allPairs = allTokenData.pairs;
          } else {
            allPairs = [pair];
          }
        }
      }
    } catch (e) {
      console.warn("[MetAgent Background] Pair lookup failed:", e.message);
    }
  }

  // Calculate benchmark market price and market cap across all Solana pairs (highest 24h volume pool)
  let benchmarkPrice = null;
  let marketCap = null;
  if (allPairs.length > 0) {
    const validPairs = allPairs.filter((p) => p.priceUsd && parseFloat(p.priceUsd) > 0);
    if (validPairs.length > 0) {
      validPairs.sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
      benchmarkPrice = parseFloat(validPairs[0].priceUsd);
      marketCap = validPairs[0].marketCap || validPairs[0].fdv || null;
    }
    if (!marketCap) {
      const anyWithMc = allPairs.find((p) => (p.marketCap != null && p.marketCap > 0) || (p.fdv != null && p.fdv > 0));
      if (anyWithMc) {
        marketCap = anyWithMc.marketCap || anyWithMc.fdv || null;
      }
    }
  }

  // Enrich Meteora pairs with Meteora Data API metrics (Fee/24h, Base Fee %, Bin Step, APR)
  if (allPairs.length > 0) {
    try {
      await enrichMeteoraPools(allPairs);
    } catch (e) {
      console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message);
    }
  }

  // Filter out DAMM v1 and rejected pools from allPairs before returning to content script
  allPairs = allPairs.filter((p) => {
    if (p.chainId === "solana" && (p.dexId === "meteora" || p.dexId === "dlmm" || p.dexId === "meteora_dlmm")) {
      if (isDammV1(p) || p._meteoraData?.isRejected) return false;
    }
    return true;
  });

  return { tokenMint, allPairs, benchmarkPrice, marketCap };
}

// Listen for messages from content scripts
api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "METAGENT_PING") {
    sendResponse({ alive: true });
    return false;
  }

  if (message.type === "METAGENT_FETCH_POOLS") {
    resolveAndFetchPools(message.address)
      .then((data) => {
        sendResponse({ success: true, data });
      })
      .catch((err) => {
        console.error("[MetAgent Background] Error resolving pools:", err);
        sendResponse({ success: false, error: err.message || "Failed to fetch pools" });
      });
    return true; // Keep message channel open for async sendResponse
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
      await api.scripting.insertCSS({
        target: { tabId: tab.id },
        files: [
          "styles/widget.css",
          "styles/cards.css",
          "styles/modal.css"
        ],
      });
      await api.scripting.executeScript({
        target: { tabId: tab.id },
        files: [
          "src/config.js",
          "src/state.js",
          "src/formatters.js",
          "src/api.js",
          "src/modal.js",
          "src/settings.js",
          "src/cards.js",
          "content.js"
        ],
      });
    } catch (e) {
      console.warn("[MetAgent] Could not inject into tab:", e.message);
    }
  }
});
