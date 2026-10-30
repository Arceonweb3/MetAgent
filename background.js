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

// Shared pool helpers. Chrome's service worker imports them here; Firefox lists them in background.scripts.
if (typeof importScripts === "function") importScripts("src/shared/pools.js");
const M = self.MetAgent;

// Hosts that answered HTTP 429 are skipped until this time (ms timestamp)
const hostCooldownUntil = new Map();

/**
 * Fetch helper with timeout and 429 cooldown. Returns parsed JSON or null.
 * If `meta` is given, meta.failed is set when the request failed for a reason
 * other than "not found" (timeout, network error, 429, 5xx).
 */
async function fetchWithTimeout(url, ms = 8000, meta = null) {
  const host = new URL(url).host;
  if ((hostCooldownUntil.get(host) || 0) > Date.now()) {
    if (meta) meta.failed = true;
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get("Retry-After"), 10);
      hostCooldownUntil.set(host, Date.now() + (retryAfter > 0 ? retryAfter : 30) * 1000);
      console.warn(`[MetAgent Background] Rate limited by ${host}, pausing requests`);
    }
    if (!res.ok) {
      if (meta && (res.status === 429 || res.status >= 500)) meta.failed = true;
      return null;
    }
    return await res.json();
  } catch (e) {
    if (meta) meta.failed = true;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Convert a Meteora datapi pool object to the _meteoraData shape used by normalizePair
function meteoraDataFromDatapi(info, verifiedType) {
  const num = (v) => (v != null && !isNaN(parseFloat(v)) ? parseFloat(v) : null);
  const rawTvl = num(info.tvl);
  return {
    fee24h: num(info.fees?.["24h"]),
    feeTvlRatio24h: num(info.fee_tvl_ratio?.["24h"]),
    tvl: rawTvl != null && rawTvl >= 0.001 ? rawTvl : (rawTvl === 0 ? 0 : null),
    baseFeePct: num(info.pool_config?.base_fee_pct),
    binStep: info.pool_config?.bin_step ?? info.bin_step ?? null,
    apr: num(info.apr),
    verifiedType: verifiedType,
    isDlmm: verifiedType === "DLMM",
    isDammV2: verifiedType === "DAMM v2",
    isExact: true,
  };
}

/**
 * Enrich Meteora pairs with exact 24h fee and APR data directly from
 * Meteora Data API (DLMM and DAMM v2 endpoints) in parallel.
 * Pairs already enriched from the datapi search results are skipped.
 * Strictly excludes legacy DAMM v1 pools.
 */
async function enrichMeteoraPools(pairs) {
  if (!pairs || pairs.length === 0) return;

  const meteoraPairs = pairs.filter((p) =>
    p.chainId === "solana" && M.isMeteoraDex(p.dexId) && !M.isDammV1(p) && !p._meteoraData?.isExact
  );

  // Fetch pool details for up to 15 Meteora pools concurrently
  await Promise.allSettled(
    meteoraPairs.slice(0, 15).map(async (p) => {
      const labels = p.labels || [];
      const dexId = (p.dexId || "").toLowerCase();
      const isDlmm = labels.includes("DLMM") || dexId.includes("dlmm") || labels.includes("concentrated");
      const isDammV2 = labels.includes("DYN2") || labels.includes("DAMM v2") || labels.includes("CP-AMM");
      const addr = encodeURIComponent(p.pairAddress || "");

      let info = null;
      let verifiedType = null;

      if (isDlmm) {
        info = await fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${addr}`, 3000);
        if (info) verifiedType = "DLMM";
      } else if (isDammV2) {
        info = await fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${addr}`, 3000);
        if (info) verifiedType = "DAMM v2";
      } else {
        // Pool has no explicit labels: verify against DAMM v2 first, then DLMM
        info = await fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools/${addr}`, 2500);
        if (info) {
          verifiedType = "DAMM v2";
        } else {
          info = await fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools/${addr}`, 2000);
          if (info) verifiedType = "DLMM";
        }
      }

      if (info && verifiedType) {
        p._meteoraData = meteoraDataFromDatapi(info, verifiedType);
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

// Remembered between scans so polling skips the "is this a pair address?" request
const mintAddrs = new Set();
const pairToMint = new Map();

/**
 * Resolves address from URL (either token mint or pair address)
 * and fetches all pairs for the underlying token from DexScreener,
 * then enriches Meteora pools with fee, bin step & APR metrics.
 * `partial` is true when a request that can drop pools from the result failed.
 */
async function resolveAndFetchPools(addr) {
  const meta = { failed: false };
  let tokenMint = addr;
  let allPairs = [];

  const DS = "https://api.dexscreener.com/latest/dex";
  const meteoraSearch = (mint) => Promise.all([
    fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${mint}&page_size=10`, 3000, meta),
    fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${mint}&page_size=10`, 3000, meta)
  ]);
  const pairsOf = (data) => (data && Array.isArray(data.pairs) && data.pairs.length > 0 ? data.pairs : []);

  // Round 1, all in parallel: the address as token mint (pump.fun, birdeye, gmgn, axiom, ...),
  // as DexScreener pair address (only if not already known to be a mint), and the Meteora search.
  // Strategy 3 (Meteora Data APIs) finds new pools before DexScreener indexes them.
  const knownMint = mintAddrs.has(addr);
  const knownPairMint = pairToMint.get(addr);
  const guessMint = knownPairMint || addr;
  const [tokenData, pairData, meteoraRes] = await Promise.all([
    fetchWithTimeout(`${DS}/tokens/${guessMint}`, 8000, meta),
    knownMint || knownPairMint ? null : fetchWithTimeout(`${DS}/pairs/solana/${addr}`, 8000, meta),
    meteoraSearch(guessMint)
  ]);
  let [dlmmRes, dammV2Res] = meteoraRes;
  allPairs = pairsOf(tokenData);
  tokenMint = guessMint;

  if (allPairs.length > 0) {
    if (!knownPairMint) mintAddrs.add(addr);
  } else if (pairData) {
    // The address is a pair: resolve its token, then fetch that token's pairs and pools in parallel
    const pair = pairData.pair || (pairData.pairs && pairData.pairs[0]);
    if (pair) {
      const isBaseSol = pair.baseToken?.address === "So11111111111111111111111111111111111111112" || pair.baseToken?.address === "11111111111111111111111111111111";
      const targetToken = (isBaseSol && pair.quoteToken?.address) ? pair.quoteToken : pair.baseToken;
      if (M.isBase58Address(targetToken?.address)) {
        tokenMint = targetToken.address;
        pairToMint.set(addr, tokenMint);
        const [allTokenData, [d, m]] = await Promise.all([
          fetchWithTimeout(`${DS}/tokens/${tokenMint}`, 8000, meta),
          meteoraSearch(tokenMint)
        ]);
        dlmmRes = d;
        dammV2Res = m;
        allPairs = pairsOf(allTokenData);
        if (allPairs.length === 0) allPairs = [pair];
      }
    }
  }

  const mintLower = tokenMint.toLowerCase();
  const addDirectPools = (resData, isDlmm) => {
    if (!resData || !Array.isArray(resData.data)) return;
    const poolType = isDlmm ? "DLMM" : "DAMM v2";
    for (const mPool of resData.data) {
      const matchX = mPool.token_x?.address?.toLowerCase() === mintLower;
      const matchY = mPool.token_y?.address?.toLowerCase() === mintLower;
      if (!(matchX || matchY) || !M.isBase58Address(mPool.address)) continue;

      const existing = allPairs.find((p) => p.pairAddress === mPool.address);
      if (existing) {
        if (M.isMeteoraDex(existing.dexId) && !M.isDammV1(existing)) {
          existing._meteoraData = meteoraDataFromDatapi(mPool, poolType);
        }
        continue;
      }

      const base = matchY ? mPool.token_y : mPool.token_x;
      const quote = matchY ? mPool.token_x : mPool.token_y;
      const data = meteoraDataFromDatapi(mPool, poolType);
      const rawTvl = mPool.tvl != null ? parseFloat(mPool.tvl) || 0 : 0;

      allPairs.push({
        chainId: "solana",
        dexId: isDlmm ? "dlmm" : "meteora",
        pairAddress: mPool.address,
        labels: isDlmm ? ["DLMM"] : ["DAMM v2", "DYN2"],
        baseToken: { address: base?.address, name: base?.name, symbol: base?.symbol },
        quoteToken: { address: quote?.address, name: quote?.name, symbol: quote?.symbol },
        priceUsd: base?.price != null ? String(base.price) : null,
        volume: { h24: mPool.volume?.["24h"] || 0 },
        liquidity: { usd: rawTvl },
        marketCap: base?.market_cap || null,
        _tokenMint: tokenMint,
        _meteoraData: {
          ...data,
          fee24h: data.fee24h ?? 0,
          tvl: rawTvl,
          baseFeePct: data.baseFeePct ?? (isDlmm ? 1.0 : 0.25),
          binStep: data.binStep ?? (isDlmm ? 80 : null),
        }
      });
    }
  };

  addDirectPools(dlmmRes, true);
  addDirectPools(dammV2Res, false);

  // Calculate benchmark market price and market cap across all Solana pairs (highest 24h volume pool)
  let benchmarkPrice = null;
  let marketCap = null;
  if (allPairs.length > 0) {
    const validPairs = allPairs.filter((p) => M.tokenUsdPrice(p, tokenMint) != null);
    if (validPairs.length > 0) {
      validPairs.sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
      benchmarkPrice = M.tokenUsdPrice(validPairs[0], tokenMint);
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

  // Extract token symbol and name from pairs if available
  let tokenSymbol = null;
  let tokenName = null;
  if (allPairs.length > 0) {
    for (const p of allPairs) {
      if (p.baseToken?.address?.toLowerCase() === mintLower) {
        tokenSymbol = p.baseToken.symbol || tokenSymbol;
        tokenName = p.baseToken.name || tokenName;
      } else if (p.quoteToken?.address?.toLowerCase() === mintLower) {
        tokenSymbol = p.quoteToken.symbol || tokenSymbol;
        tokenName = p.quoteToken.name || tokenName;
      }
      if (tokenSymbol && tokenName) break;
    }
    if (!tokenSymbol && allPairs[0]?.baseToken?.symbol) {
      tokenSymbol = allPairs[0].baseToken.symbol;
      tokenName = allPairs[0].baseToken.name || tokenName;
    }
  }

  // Filter out DAMM v1 and rejected pools from allPairs before returning to content script
  allPairs = allPairs.filter((p) => {
    if (p.chainId === "solana" && M.isMeteoraDex(p.dexId)) {
      if (M.isDammV1(p) || p._meteoraData?.isRejected) return false;
    }
    return true;
  });

  return { tokenMint, tokenSymbol, tokenName, allPairs, benchmarkPrice, marketCap, partial: meta.failed };
}

// Short-lived cache so several tabs (and the notification check) polling the same token share one request
const POOL_CACHE_TTL_MS = 4000;
const poolCache = new Map(); // addr -> { promise, settledAt }

function getPoolsCached(addr) {
  const now = Date.now();
  for (const [key, entry] of poolCache) {
    if (entry.settledAt && now - entry.settledAt > POOL_CACHE_TTL_MS) poolCache.delete(key);
  }
  const hit = poolCache.get(addr);
  if (hit) return hit.promise;

  const entry = { promise: null, settledAt: 0 };
  entry.promise = resolveAndFetchPools(addr).then(
    (data) => {
      entry.settledAt = Date.now();
      // Don't keep incomplete results around: the next poll should retry
      if (data.partial) poolCache.delete(addr);
      return data;
    },
    (err) => {
      poolCache.delete(addr);
      throw err;
    }
  );
  poolCache.set(addr, entry);
  return entry.promise;
}

function broadcastToTabs(msg) {
  if (!api.tabs) return;
  api.tabs.query({}).then((tabs) => {
    for (const t of tabs) api.tabs.sendMessage(t.id, msg).catch(() => {});
  }).catch(() => {});
}

// Sends a legacy-Markdown Telegram message. Resolves to Telegram's JSON reply ({ ok, description }).
async function sendTelegram(token, chatId, text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "Markdown", disable_web_page_preview: true }),
      signal: controller.signal
    });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Unified runtime message listener for content script requests
api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const action = msg.type || msg.action;

  if (action === "METAGENT_PING") {
    sendResponse({ alive: true });
    return false;
  }

  if (action === "get_tab_id") {
    sendResponse({ tabId: sender.tab?.id });
    return false;
  }

  if (action === "check_now") {
    checkNotifications();
    return false;
  }

  if (action === "METAGENT_FETCH_POOLS") {
    if (!M.isAddressLike(msg.address)) {
      console.warn("[MetAgent Background] Rejected address:", JSON.stringify(msg.address), "from", sender.tab?.url || sender.url);
      sendResponse({ success: false, error: "Invalid token address" });
      return false;
    }
    getPoolsCached(msg.address)
      .then((data) => {
        sendResponse({ success: true, data });
      })
      .catch((err) => {
        console.error("[MetAgent Background] Error resolving pools:", err);
        sendResponse({ success: false, error: err.message || "Failed to fetch pools" });
      });
    return true; // Keep message channel open for async sendResponse
  }

  if (action === "test_telegram_notification") {
    const tgToken = typeof msg.tgToken === "string" ? msg.tgToken.trim() : "";
    const tgChat = typeof msg.tgChat === "string" ? msg.tgChat.trim() : "";

    if (tgToken && tgChat) {
      // Auto-persist valid tested credentials so user never loses them
      const creds = { metagent_tg_token: tgToken, metagent_tg_chat_id: tgChat, metagent_tg_enabled: true };
      api.storage.sync?.set(creds).catch((e) => console.warn("[MetAgent] Sync storage unavailable:", e.message));
      api.storage.local?.set(creds);

      const tgMsg = `✅ *MetAgent test alert*\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.`;
      sendTelegram(tgToken, tgChat, tgMsg)
        .then((data) => {
          broadcastToTabs(data.ok
            ? { action: "metagent_tg_success" }
            : { action: "metagent_tg_error", error: data.description || "Unknown Telegram Error" });
        })
        .catch((e) => broadcastToTabs({ action: "metagent_tg_error", error: e.message }));
    }
    return false;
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
      // Same files and order as the manifest's content script, so there is only one list to maintain
      const { css = [], js = [] } = api.runtime.getManifest().content_scripts[0];
      await api.scripting.insertCSS({ target: { tabId: tab.id }, files: css });
      await api.scripting.executeScript({ target: { tabId: tab.id }, files: js });
    } catch (e) {
      console.warn("[MetAgent] Could not inject into tab:", e.message);
    }
  }
});

// Background Pool Notification Checker.
// Only create the alarm if it is missing: re-creating it on every service worker start would reset its timer.
if (api.alarms) {
  api.alarms.get("pool_notifier").then((alarm) => {
    if (!alarm) api.alarms.create("pool_notifier", { periodInMinutes: 1 });
  });
  api.alarms.clear("telegram_notifier"); // alarm name used by older versions
  api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "pool_notifier") checkNotifications();
  });
}

// Escape characters that Telegram's legacy Markdown treats as formatting
function escapeTgMarkdown(text) {
  return String(text ?? "").replace(/([_*`\[])/g, "\\$1");
}

let isCheckingNotifications = false;

// Single-flight wrapper: the 1-min alarm and "check_now" can fire together, which would send duplicate alerts
async function checkNotifications() {
  if (isCheckingNotifications) return;
  isCheckingNotifications = true;
  try {
    await runNotificationCheck();
  } finally {
    isCheckingNotifications = false;
  }
}

async function runNotificationCheck() {
  const keys = [
    "metagent_pending_notifs",
    "metagent_tg_token",
    "metagent_tg_chat_id",
    "metagent_tg_enabled"
  ];
  const syncData = await api.storage.sync?.get(keys).catch(() => ({}));
  const localData = await api.storage.local.get(keys);
  const {
    metagent_pending_notifs,
    metagent_tg_token,
    metagent_tg_chat_id,
    metagent_tg_enabled
  } = { ...(syncData || {}), ...(localData || {}) };

  if (!Array.isArray(metagent_pending_notifs) || metagent_pending_notifs.length === 0) return;

  const isTgEnabled = metagent_tg_enabled !== false;
  const hasTg = !!(metagent_tg_token && metagent_tg_chat_id) && isTgEnabled;

  const alertedMints = new Set();

  for (const notif of metagent_pending_notifs) {
    try {
      const mint = notif?.mint;
      if (!M.isBase58Address(mint)) continue;
      const target = M.normalizeAlertTarget(notif.poolType);
      const checkDlmm = target === "all" || target === "dlmm";
      const checkDamm = target === "all" || target === "damm";

      // 1. Direct Meteora Data API query (Fastest & most immediate - no DexScreener lag!)
      const [dlmmRes, dammV2Res] = await Promise.all([
        checkDlmm ? fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${mint}&page_size=5`, 3500) : null,
        checkDamm ? fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${mint}&page_size=5`, 3500) : null
      ]);
      let foundPool = M.findAlertPool(notif, dlmmRes?.data, dammV2Res?.data, []);

      // 2. Fallback to DexScreener if Meteora Data API was slow to index
      if (!foundPool) {
        const res = await getPoolsCached(mint);
        foundPool = M.findAlertPool(notif, [], [], res.allPairs);
      }

      if (foundPool) {
        if (hasTg) {
          // Not bold: legacy Markdown ignores escapes inside *…*, so token-chosen text stays outside entities
          const symbol = notif.symbol ? `$${escapeTgMarkdown(String(notif.symbol).toUpperCase())} · ` : "";
          const msg = [
            `🚨 ${symbol}new ${foundPool.type} pool · ${escapeTgMarkdown(foundPool.name || "Meteora Pool")}`,
            `\`${mint}\``,
            `[Trade on Meteora ↗](${foundPool.url})`
          ].join("\n");
          sendTelegram(metagent_tg_token, metagent_tg_chat_id, msg)
            .then((data) => {
              if (!data.ok) broadcastToTabs({ action: "metagent_tg_error", error: data.description || "Unknown Telegram Error" });
            })
            .catch((e) => broadcastToTabs({ action: "metagent_tg_error", error: e.message }));
        }

        // Notify open tabs to update status
        broadcastToTabs({
          action: "metagent_pool_created",
          mint: mint,
          tabId: notif.tabId,
          poolType: foundPool.type,
          poolUrl: foundPool.url
        });
        alertedMints.add(mint);
      }
    } catch (e) {
      console.warn("Error checking pending pool for", notif?.mint, e);
    }
  }

  if (alertedMints.size > 0) {
    // Re-read before writing: the checks above take seconds, and the user may have
    // added or changed watchlist entries meanwhile. Only remove what was alerted.
    const fresh = await api.storage.local.get(["metagent_pending_notifs"]);
    const current = fresh?.metagent_pending_notifs || [];
    const remaining = current.filter((n) => !alertedMints.has(n.mint));
    await api.storage.local.set({ metagent_pending_notifs: remaining });
  }
}
