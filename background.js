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
        if (pair) {
          const isBaseSol = pair.baseToken?.address === "So11111111111111111111111111111111111111112" || pair.baseToken?.address === "11111111111111111111111111111111";
          const targetToken = (isBaseSol && pair.quoteToken?.address) ? pair.quoteToken : pair.baseToken;
          if (targetToken && targetToken.address) {
            tokenMint = targetToken.address;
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
      }
    } catch (e) {
      console.warn("[MetAgent Background] Pair lookup failed:", e.message);
    }
  }

  // Strategy 3: Directly query Meteora DLMM & DAMM v2 Data APIs
  // This guarantees newly created Meteora pools are detected immediately, even before DexScreener indexes them!
  if (tokenMint) {
    try {
      const [dlmmRes, dammV2Res] = await Promise.allSettled([
        fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${tokenMint}&page_size=10`, 3000),
        fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${tokenMint}&page_size=10`, 3000)
      ]);

      const addDirectPools = (resData, isDlmm) => {
        if (!resData || !Array.isArray(resData.data)) return;
        for (const mPool of resData.data) {
          const matchX = mPool.token_x?.address?.toLowerCase() === tokenMint.toLowerCase();
          const matchY = mPool.token_y?.address?.toLowerCase() === tokenMint.toLowerCase();
          if ((matchX || matchY) && !allPairs.some(p => p.pairAddress === mPool.address)) {
            const isTargetY = matchY;
            const base = isTargetY ? mPool.token_y : mPool.token_x;
            const quote = isTargetY ? mPool.token_x : mPool.token_y;
            const fee24h = mPool.fees?.["24h"] != null ? parseFloat(mPool.fees["24h"]) : 0;
            const feeTvlRatio24h = mPool.fee_tvl_ratio?.["24h"] != null ? parseFloat(mPool.fee_tvl_ratio["24h"]) : null;
            const rawTvl = mPool.tvl != null ? parseFloat(mPool.tvl) : 0;
            const baseFeePct = mPool.pool_config?.base_fee_pct != null ? parseFloat(mPool.pool_config.base_fee_pct) : (isDlmm ? 1.0 : 0.25);
            const binStep = mPool.pool_config?.bin_step ?? (isDlmm ? 80 : null);
            const apr = mPool.apr != null ? parseFloat(mPool.apr) : null;
            const poolType = isDlmm ? "DLMM" : "DAMM v2";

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
                fee24h: fee24h,
                feeTvlRatio24h: feeTvlRatio24h,
                tvl: rawTvl,
                baseFeePct: baseFeePct,
                binStep: binStep,
                apr: apr,
                verifiedType: poolType,
                isDlmm: isDlmm,
                isDammV2: !isDlmm,
                isExact: true,
              }
            });
          }
        }
      };

      if (dlmmRes.status === "fulfilled") addDirectPools(dlmmRes.value, true);
      if (dammV2Res.status === "fulfilled") addDirectPools(dammV2Res.value, false);
    } catch (e) {
      console.warn("[MetAgent Background] Direct Meteora query failed:", e.message);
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

  // Extract token symbol and name from pairs if available
  let tokenSymbol = null;
  let tokenName = null;
  if (allPairs.length > 0) {
    for (const p of allPairs) {
      if (p.baseToken?.address?.toLowerCase() === tokenMint?.toLowerCase()) {
        tokenSymbol = p.baseToken.symbol || tokenSymbol;
        tokenName = p.baseToken.name || tokenName;
      } else if (p.quoteToken?.address?.toLowerCase() === tokenMint?.toLowerCase()) {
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
    if (p.chainId === "solana" && (p.dexId === "meteora" || p.dexId === "dlmm" || p.dexId === "meteora_dlmm")) {
      if (isDammV1(p) || p._meteoraData?.isRejected) return false;
    }
    return true;
  });

  return { tokenMint, tokenSymbol, tokenName, allPairs, benchmarkPrice, marketCap };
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
    resolveAndFetchPools(msg.address)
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
    const tgToken = msg.tgToken;
    const tgChat = msg.tgChat;

    if (tgToken && tgChat) {
      // Auto-persist valid tested credentials so user never loses them
      if (api && api.storage) {
        if (api.storage.sync) {
          try {
            api.storage.sync.set({ metagent_tg_token: tgToken, metagent_tg_chat_id: tgChat, metagent_tg_enabled: true });
          } catch (e) {
            console.warn("[MetAgent] Sync storage unavailable:", e);
          }
        }
        if (api.storage.local) {
          api.storage.local.set({ metagent_tg_token: tgToken, metagent_tg_chat_id: tgChat, metagent_tg_enabled: true });
        }
      }

      const tgMsg = `🚨 *MetAgent Test Notification* 🚨\n\nYour Telegram alerts are connected and working properly!\nYou will receive instant alerts here whenever a watched token gets a Meteora pool.\n\n[Open Meteora](https://app.meteora.ag)`;
      fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: tgChat, text: tgMsg, parse_mode: "Markdown" })
      })
        .then((r) => r.json())
        .then((data) => {
          if (!data.ok && api.tabs) {
            api.tabs.query({}, (tabs) => {
              for (const t of tabs) {
                api.tabs
                  .sendMessage(t.id, {
                    action: "metagent_tg_error",
                    error: data.description || "Unknown Telegram Error"
                  })
                  .catch(() => {});
              }
            });
          } else if (data.ok && api.tabs) {
            api.tabs.query({}, (tabs) => {
              for (const t of tabs) {
                api.tabs
                  .sendMessage(t.id, { action: "metagent_tg_success" })
                  .catch(() => {});
              }
            });
          }
        })
        .catch((e) => {
          if (api.tabs) {
            api.tabs.query({}, (tabs) => {
              for (const t of tabs) {
                api.tabs
                  .sendMessage(t.id, { action: "metagent_tg_error", error: e.message })
                  .catch(() => {});
              }
            });
          }
        });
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

// Background Pool Notification Checker
api.alarms?.create("pool_notifier", { periodInMinutes: 1 });
api.alarms?.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "pool_notifier" || alarm.name === "telegram_notifier") {
    checkNotifications();
  }
});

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
  const data = await new Promise((r) => {
    if (api && api.storage && api.storage.sync) {
      api.storage.sync.get(keys, (syncData) => {
        if (api.storage.local) {
          api.storage.local.get(keys, (localData) => {
            r({ ...(syncData || {}), ...(localData || {}) });
          });
        } else {
          r(syncData || {});
        }
      });
    } else if (api && api.storage && api.storage.local) {
      api.storage.local.get(keys, r);
    } else {
      r({});
    }
  });
  const {
    metagent_pending_notifs,
    metagent_tg_token,
    metagent_tg_chat_id,
    metagent_tg_enabled
  } = data;

  if (!metagent_pending_notifs || metagent_pending_notifs.length === 0) return;

  const isTgEnabled = metagent_tg_enabled !== false;
  const hasTg = !!(metagent_tg_token && metagent_tg_chat_id) && isTgEnabled;

  const alertedMints = new Set();

  for (const notif of metagent_pending_notifs) {
    try {
      const mint = notif.mint;
      const targetType = (notif.poolType || "all").toLowerCase();
      let foundPool = null;

      // 1. Direct Meteora Data API query (Fastest & most immediate - no DexScreener lag!)
      try {
        const checkDlmm = (targetType === "all" || targetType === "dlmm");
        const checkDamm = (targetType === "all" || targetType === "damm" || targetType === "damm_v2");

        const [dlmmRes, dammV2Res] = await Promise.allSettled([
          checkDlmm ? fetchWithTimeout(`https://dlmm.datapi.meteora.ag/pools?query=${mint}&page_size=5`, 3500) : Promise.resolve(null),
          checkDamm ? fetchWithTimeout(`https://damm-v2.datapi.meteora.ag/pools?query=${mint}&page_size=5`, 3500) : Promise.resolve(null)
        ]);

        if (checkDlmm && dlmmRes.status === "fulfilled" && Array.isArray(dlmmRes.value?.data)) {
          const match = dlmmRes.value.data.find(
            (p) =>
              p.token_x?.address?.toLowerCase() === mint.toLowerCase() ||
              p.token_y?.address?.toLowerCase() === mint.toLowerCase()
          );
          if (match) {
            foundPool = {
              address: match.address,
              name: match.name,
              type: "DLMM",
              url: `https://app.meteora.ag/dlmm/${match.address}?referral_code=9AY32DUVFD`
            };
          }
        }

        if (!foundPool && checkDamm && dammV2Res.status === "fulfilled" && Array.isArray(dammV2Res.value?.data)) {
          const match = dammV2Res.value.data.find(
            (p) =>
              p.token_x?.address?.toLowerCase() === mint.toLowerCase() ||
              p.token_y?.address?.toLowerCase() === mint.toLowerCase()
          );
          if (match) {
            foundPool = {
              address: match.address,
              name: match.name,
              type: "DAMM v2",
              url: `https://app.meteora.ag/dammv2/${match.address}`
            };
          }
        }
      } catch (err) {
        console.warn("[MetAgent Background] Direct Meteora check failed:", err);
      }

      // 2. Fallback to DexScreener if Meteora Data API was slow to index
      if (!foundPool) {
        const res = await resolveAndFetchPools(mint);
        const pools = (res.allPairs || []).filter(
          (p) =>
            p.chainId === "solana" &&
            (p.dexId === "meteora" || p.dexId === "dlmm" || p.dexId === "meteora_dlmm") &&
            !p._meteoraData?.isRejected
        );
        if (pools.length > 0) {
          for (const p of pools) {
            const isDlmm = p._meteoraData?.isDlmm || p.dexId === "dlmm" || (p.labels || []).includes("DLMM");
            const poolTypeStr = isDlmm ? "dlmm" : "damm";
            if (targetType === "all" || targetType === poolTypeStr || (poolTypeStr === "damm" && targetType === "damm_v2")) {
              foundPool = {
                address: p.pairAddress,
                name: `${p.baseToken?.symbol || "Token"} / ${p.quoteToken?.symbol || "SOL"}`,
                type: isDlmm ? "DLMM" : "DAMM v2",
                url: isDlmm
                  ? `https://app.meteora.ag/dlmm/${p.pairAddress}?referral_code=9AY32DUVFD`
                  : `https://app.meteora.ag/dammv2/${p.pairAddress}`
              };
              break;
            }
          }
        }
      }

      if (foundPool) {
        // Pool created! Trigger Telegram notification if credentials are configured
        const poolName = foundPool.name || "Meteora Pool";
        const poolType = foundPool.type || "DLMM";
        const meteoraUrl = foundPool.url;
        const tokenLabel = notif.symbol
          ? `*$${escapeTgMarkdown(String(notif.symbol).toUpperCase())}*${notif.name ? ` (${escapeTgMarkdown(notif.name)})` : ""}`
          : `\`${mint}\``;

        if (hasTg) {
          const msg = `🚨 *MetAgent Alert* 🚨\nA Meteora ${poolType} pool has been created!\n\nToken: ${tokenLabel}\nAddress: \`${mint}\`\nPool: *${escapeTgMarkdown(poolName)}* (${poolType})\n\n[Trade on Meteora ↗](${meteoraUrl})\n[Search on Meteora](https://app.meteora.ag/?search=${mint})`;
          const tgUrl = `https://api.telegram.org/bot${metagent_tg_token}/sendMessage`;
          fetch(tgUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: metagent_tg_chat_id, text: msg, parse_mode: "Markdown" })
          })
            .then((r) => r.json())
            .then((data) => {
              if (!data.ok && api.tabs) {
                api.tabs.query({}, (tabs) => {
                  for (const t of tabs) {
                    api.tabs
                      .sendMessage(t.id, {
                        action: "metagent_tg_error",
                        error: data.description || "Unknown Telegram Error"
                      })
                      .catch(() => {});
                  }
                });
              }
            })
            .catch((e) => {
              if (api.tabs) {
                api.tabs.query({}, (tabs) => {
                  for (const t of tabs) {
                    api.tabs
                      .sendMessage(t.id, { action: "metagent_tg_error", error: e.message })
                      .catch(() => {});
                  }
                });
              }
            });
        }

        // Notify open tabs to update status
        if (api.tabs) {
          api.tabs.query({}, (tabs) => {
            for (const t of tabs) {
              api.tabs
                .sendMessage(t.id, {
                  action: "metagent_pool_created",
                  mint: mint,
                  tabId: notif.tabId,
                  poolType: foundPool.type,
                  poolUrl: meteoraUrl
                })
                .catch(() => {});
            }
          });
        }
        alertedMints.add(mint);
      }
    } catch (e) {
      console.warn("Error checking pending pool for", notif.mint, e);
    }
  }

  if (alertedMints.size > 0) {
    // Re-read before writing: the checks above take seconds, and the user may have
    // added or changed watchlist entries meanwhile. Only remove what was alerted.
    const fresh = await new Promise((r) => api.storage.local.get(["metagent_pending_notifs"], r));
    const current = fresh?.metagent_pending_notifs || [];
    const remaining = current.filter((n) => !alertedMints.has(n.mint));
    api.storage.local.set({ metagent_pending_notifs: remaining });
  }
}
