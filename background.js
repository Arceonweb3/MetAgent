/* ──────────────────────────────────────────────────────────────
   MetAgent — Background (service worker in Chromium, background
   page in Firefox)
   Makes every cross-origin request, so page CSPs (e.g. pump.fun)
   never block MetAgent. This file only wires things up: the
   message router, the toolbar click and the watchlist alarm.
   The work lives in src/bg/ (loaded below, in this order):
     http.js       requests, timeouts, 429 pause, Solana RPC
     cache.js      bg.createCache, bg.sessionMirror
     tabs.js       messages to tabs
     parse.js      reading API answers (pure, tested)
     pools.js      scanning a token's pools, serving results
     discord.js    Discord direct messages (bot token + user id)
     alerts.js     watchlist alerts, Telegram
     quickfill.js  wallet balance and pool tokens for Quick Fill
     wallet.js     a wallet's LP history (the wallet view)
     strategy.js   a DLMM position's strategy (Spot / Curve / Bid-Ask)
     bins.js       an open DLMM position's liquidity per bin (bin chart)
   ────────────────────────────────────────────────────────────── */

// Chrome's service worker imports the scripts here; Firefox lists the same ones in manifest.json background.scripts
if (typeof importScripts === "function") {
  importScripts(
    "src/shared/protocol.js", "src/shared/pools.js", "src/shared/solana.js", "src/shared/rugcheck.js",
    "src/bg/http.js", "src/bg/cache.js", "src/bg/tabs.js", "src/bg/parse.js",
    "src/bg/pools.js", "src/bg/discord.js", "src/bg/alerts.js", "src/bg/quickfill.js", "src/bg/wallet.js", "src/bg/strategy.js",
    "src/bg/bins.js"
  );
}

(function() {
  const M = self.MetAgent;
  const bg = M.bg;
  const api = M.extApi;
  const MSG = M.MSG;
  const ALARM = "pool_notifier";

  // Session rules end with the browser session: added again on every start (replaces its own copy)
  bg.dropRpcOrigin();

  // ── Message router ──
  // Each handler returns the reply: a value, a Promise of one, or undefined for no reply.
  const handlers = new Map([
    [MSG.PING, () => ({ alive: true })],

    [MSG.GET_TAB_ID, (_, sender) => ({ tabId: sender.tab?.id })],

    [MSG.CHECK_NOW, () => {
      bg.checkWatchlist();
    }],

    [MSG.FETCH_POOLS, (msg, sender) => {
      if (!M.isAddressLike(msg.address)) {
        console.warn("[MetAgent Background] Rejected address:", JSON.stringify(msg.address), "from", sender.tab?.url || sender.url);
        return { success: false, error: "Invalid token address" };
      }
      return bg.servePools(msg.address, {
        addressKind: typeof msg.addressKind === "string" ? msg.addressKind : "unknown",
        fast: msg.fast !== false,
        tabId: sender.tab?.id,
      });
    }],

    [MSG.WALLET_BALANCE, (msg) => {
      if (!M.solana.isPublicKey(msg.wallet) || !M.solana.isPublicKey(msg.mint)) {
        return { success: false, error: "Invalid address" };
      }
      const unavailable = { success: false, error: "RPC unavailable" };
      return bg.walletBalance(msg.wallet, msg.mint).then(
        (balance) => (balance ? { success: true, ...balance } : unavailable),
        () => unavailable
      );
    }],

    [MSG.POOL_INFO, (msg) => {
      if (!M.solana.isPublicKey(msg.pool) || (msg.kind !== "dlmm" && msg.kind !== "damm")) {
        return { success: false, error: "Invalid pool" };
      }
      return bg.quickFillPoolInfo(msg.kind, msg.pool).then(
        (data) => (data ? { success: true, data } : { success: false, error: "Pool not found" }),
        () => ({ success: false, error: "Pool lookup failed" })
      );
    }],

    [MSG.FETCH_WALLET_LP, (msg, sender) => {
      const request = bg.parseWalletLpRequest(msg);
      if (!request) return { success: false, error: "Invalid wallet request" };
      // A wallet with many open pools takes a while: the tab hears how far it got
      const tabId = sender.tab?.id;
      const onProgress = tabId == null ? null : (p) => bg.sendToTab(tabId, { type: MSG.WALLET_LP_PROGRESS, wallet: request.wallet, ...p });
      return bg.walletLpHistory({ ...request, onProgress });
    }],

    [MSG.FETCH_LP_STRATEGIES, (msg) => {
      const list = Array.isArray(msg.positions) ? msg.positions : [];
      if (!list.length || list.length > 20 || !list.every((p) => M.solana.isPublicKey(p?.address))) {
        return { success: false, error: "Invalid positions" };
      }
      // pool / createdAt / binStep: asks for the pool's price when the position was opened (candles)
      const priceOf = (p) => (p.wantPrice === true && M.solana.isPublicKey(p.pool) && Number.isInteger(p.createdAt) &&
        p.createdAt > 0 && Number.isFinite(p.binStep) && p.binStep > 0 && p.binStep <= 1000
        ? { pool: p.pool, createdAt: p.createdAt, binStep: p.binStep } : null);
      return bg.lpStrategies(list.map((p) => ({ address: p.address, closed: p.closed === true, price: priceOf(p) })))
        .then((strategies) => ({ success: true, strategies }));
    }],

    [MSG.FETCH_LP_BINS, (msg) => {
      const list = Array.isArray(msg.positions) ? msg.positions : [];
      const binId = (n) => Number.isInteger(n) && Math.abs(n) <= 500_000;
      const valid = (p) => M.solana.isPublicKey(p?.address) && M.solana.isPublicKey(p?.pool) &&
        binId(p.lowerBinId) && binId(p.upperBinId) && p.upperBinId >= p.lowerBinId &&
        p.upperBinId - p.lowerBinId < bg.LP_BINS_MAX_WIDTH;
      if (!list.length || list.length > 20 || !list.every(valid)) return { success: false, error: "Invalid positions" };
      return bg.lpBins(list.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })))
        .then((bins) => ({ success: true, bins }));
    }],

    [MSG.TEST_TELEGRAM, (msg, sender) => {
      const token = typeof msg.tgToken === "string" ? msg.tgToken.trim() : "";
      const chatId = typeof msg.tgChat === "string" ? msg.tgChat.trim() : "";
      if (!token || !chatId) return;
      // The content script saved the credentials before sending this. The result goes back
      // only to the tab whose Test button was pressed.
      const tabId = sender.tab?.id;
      bg.sendTestAlert(token, chatId).then((res) => {
        bg.sendToTab(tabId, res.ok ? { type: MSG.TG_SUCCESS } : { type: MSG.TG_ERROR, error: res.error });
      });
    }],

    [MSG.TEST_DISCORD, (msg, sender) => {
      const token = typeof msg.dcToken === "string" ? msg.dcToken.trim() : "";
      const userId = typeof msg.dcUserId === "string" ? msg.dcUserId.trim() : "";
      // Like the Telegram test: the result goes back only to the tab whose Test button was pressed
      const tabId = sender.tab?.id;
      const reply = (res) => bg.sendToTab(tabId, res.ok ? { type: MSG.DC_SUCCESS } : { type: MSG.DC_ERROR, error: res.error });
      // The page checks the shapes too; nothing malformed reaches Discord
      if (!M.isDiscordBotToken(token)) return void reply({ ok: false, error: "That isn't a Discord bot token" });
      if (!M.isDiscordSnowflake(userId)) return void reply({ ok: false, error: "The user ID is 17–20 digits" });
      bg.sendDiscordTest(token, userId).then(reply);
    }],
  ]);

  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // Every message carries its name in `type` (content scripts of an older version can't message
    // after an update: their extension context is gone)
    const handler = handlers.get(msg?.type);
    if (!handler) return false;
    const reply = handler(msg, sender);
    if (reply instanceof Promise) {
      reply.then(sendResponse, (err) => {
        console.error("[MetAgent Background] Request failed:", err);
        sendResponse({ success: false, error: "Request failed" });
      });
      return true; // keeps the message channel open for the async reply
    }
    if (reply !== undefined) sendResponse(reply);
    return false;
  });

  // ── Toolbar click: inject the widget into a tab that doesn't have it yet ──
  api.action.onClicked.addListener(async (tab) => {
    if (!tab.id) return;
    try {
      // A tab with MetAgent running answers the ping
      await api.tabs.sendMessage(tab.id, { type: MSG.PING });
    } catch {
      try {
        // Same files and order as the manifest's content script, so there is only one list to maintain
        // Only the scripts: the windows load their own stylesheets inside the shadow root
        const { js = [] } = api.runtime.getManifest().content_scripts[0];
        await api.scripting.executeScript({ target: { tabId: tab.id }, files: js });
      } catch (e) {
        console.warn("[MetAgent] Could not inject into tab:", e.message);
      }
    }
  });

  // ── Watchlist alarm ──
  // Only created if missing: re-creating it on every service worker start would reset its timer.
  api.alarms.get(ALARM).then((alarm) => {
    if (!alarm) api.alarms.create(ALARM, { periodInMinutes: 1 });
  });
  api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) bg.checkWatchlist();
  });

  // ── Start-up clean-up: the Telegram settings older versions kept in browser sync ──
  bg.dropSyncedTelegramSettings();
})();
