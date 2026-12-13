/* ──────────────────────────────────────────────────────────────
   MetAgent — Background (service worker in Chromium, background
   page in Firefox)
   Makes every cross-origin request, so page CSPs (e.g. pump.fun)
   never block MetAgent. This file only wires things up: the
   message router, the popup opener and the watchlist alarm.
   Bundled to dist/background.js by esbuild.
   The work lives in src/bg/:
     http.js       requests, timeouts, 429 pause, Solana RPC
     cache.js      createCache, sessionMirror
     tabs.js       messages to tabs
     parse.js      reading API answers (pure, tested)
     pools.js      scanning a token's pools, serving results
     discord.js    Discord direct messages (bot token + user id)
     alerts.js     watchlist alerts, Telegram
     quickfill.js  wallet balance and pool tokens for Quick Fill
     wallet.js     a wallet's LP history (the wallet view)
     strategy.js   a DLMM position's strategy (Spot / Curve / Bid-Ask)
     bins.js       an open DLMM position's liquidity per bin (bin chart)
     holdings.js   a wallet's free SOL and USDC (Portfolio holdings row)
     stats.js      local usage counters per UTC day
     account.js    invisible account, stats upload, devices, restore
   ────────────────────────────────────────────────────────────── */

import {
  extApi, KEYS, MSG, LP_BINS_MAX_WIDTH, LP_BINS_MAX_ID, isTelegramBotToken, isTelegramChatId,
  isDiscordBotToken, isDiscordSnowflake, TELEGRAM_KEYS, DISCORD_KEYS, DLMM_API, DAMM_API,
} from "./shared/protocol.js";
import { isAddressLike } from "./shared/pools.js";
import { isPublicKey } from "./shared/solana.js";
import { dropRpcOrigin, TIMEOUTS, fetchJson } from "./bg/http.js";
import { sendToTab } from "./bg/tabs.js";
import { servePools, fetchTokenMeta } from "./bg/pools.js";
import { sendDiscordTest } from "./bg/discord.js";
import { checkWatchlist, sendTestAlert, dropSyncedTelegramSettings, mutateWatchlist } from "./bg/alerts.js";
import { walletBalance, quickFillPoolInfo } from "./bg/quickfill.js";
import { parseWalletLpRequest, walletLpHistory, walletConfig } from "./bg/wallet.js";
import { lpStrategies } from "./bg/strategy.js";
import { lpBins } from "./bg/bins.js";
import { walletHoldings } from "./bg/holdings.js";
import { stats } from "./bg/stats.js";
import { account, ACCOUNT_CONFIG, settingsSync } from "./bg/account.js";
import { createDiscoveryLoader, LP_POOLS_QUERY } from "./bg/discovery.js";
import { tokenLogos, fillMissingLogos } from "./bg/logos.js";

// The popup's Discovery list (src/bg/discovery.js): Meteora's own pool lists, best Fee/TVL first.
// One load shared by every message meanwhile
const LP_LIST_API = { "DLMM": DLMM_API, "DAMM v2": DAMM_API };
const loadDiscovery = createDiscoveryLoader({
  listPools: async (type) => {
    const answer = await fetchJson(`${LP_LIST_API[type]}/${LP_POOLS_QUERY}`, { timeout: TIMEOUTS.discoveryList });
    if (!answer) throw new Error("no pool list");
    return answer;
  },
  fillLogos: (pools) => fillMissingLogos(pools),
});

const ALARM = "pool_notifier";

// Test hooks exposed on self.MetAgent.bg for E2E tests (scanner.spec.js, wallet.spec.js)
const bg = {
  checkWatchlist,
  walletLpHistory,
  get WALLET_LP_SCAN_PAGES() { return walletConfig.scanPages; },
  set WALLET_LP_SCAN_PAGES(v) { walletConfig.scanPages = v; },
  get WALLET_LP_REQUESTS_PER_REPLY() { return walletConfig.requestsPerReply; },
  set WALLET_LP_REQUESTS_PER_REPLY(v) { walletConfig.requestsPerReply = v; },
  get WALLET_LP_SUMMARY_REQUESTS() { return walletConfig.summaryRequests; },
  set WALLET_LP_SUMMARY_REQUESTS(v) { walletConfig.summaryRequests = v; },
  get WALLET_LP_OPEN_CONCURRENCY() { return walletConfig.openConcurrency; },
  set WALLET_LP_OPEN_CONCURRENCY(v) { walletConfig.openConcurrency = v; },
};
globalThis.MetAgent = { MSG, bg };

// Session rules end with the browser session: added again on every start (replaces its own copy)
dropRpcOrigin();

// Account messages carry the account key and device token: never answer a content script (a web page's tab)
const denied = { ok: false, error: "denied" };
// (the popup, also when it is open as a tab). A content script's sender.url is the web page's.
const fromExtensionPage = (sender) => (sender?.url ? sender.url.startsWith(extApi.runtime.getURL("")) : !sender?.tab);

// ── Message router ──
// Each handler returns the reply: a value, a Promise of one, or undefined for no reply.
const handlers = new Map([
  [MSG.PING, () => ({ alive: true })],
  [MSG.OPEN_POPUP, (msg, sender) => openPopupAt(msg, sender)],

  [MSG.GET_TAB_ID, (_, sender) => ({ tabId: sender.tab?.id })],

  [MSG.CHECK_NOW, () => {
    bg.checkWatchlist();
  }],

  [MSG.WATCHLIST_MUTATE, (msg, sender) => mutateWatchlist(msg, sender.tab?.id).then((reply) => {
    if (reply?.added) account().activity("alert_setup"); // a token added to the watchlist counts as real use
    return reply;
  })],

  [MSG.FETCH_TOKEN_META, (msg) => {
    if (!isPublicKey(msg.mint)) return { success: false, error: "Invalid token address" };
    return fetchTokenMeta(msg.mint).then(
      (meta) => ({ success: true, ...meta }),
      () => ({ success: false, failed: true, error: "Token metadata lookup failed" })
    );
  }],

  [MSG.FETCH_POOLS, (msg, sender) => {
    if (!isAddressLike(msg.address)) {
      console.warn("[MetAgent Background] Rejected address:", JSON.stringify(msg.address), "from", sender.tab?.url || sender.url);
      return { success: false, error: "Invalid token address" };
    }
    const address = msg.address;
    return servePools(address, {
      addressKind: typeof msg.addressKind === "string" ? msg.addressKind : "unknown",
      fast: msg.fast !== false,
      tabId: sender.tab?.id,
    }).then((reply) => {
      // A successful scan counts once per token per dedupe window (src/bg/stats.js)
      if (reply?.success === true) stats().recordScan(address).catch(() => {});
      return reply;
    });
  }],

  [MSG.STATS_POOL_OPEN, () => stats().recordPoolOpen().then(() => ({ ok: true }), () => ({ ok: false }))],

  // With an account: the sums over all its devices (scope "account"); otherwise this browser's ("local")
  [MSG.GET_STATS, (msg) => account().readStats(msg.period).then(
    (s) => ({ success: true, stats: s }),
    () => ({ success: false, error: "Stats unavailable" })
  )],

  // Popup Portfolio tab: each token's Jupiter logo, or null. Never fails (src/bg/logos.js)
  [MSG.FETCH_TOKEN_LOGOS, (msg) => tokenLogos(msg?.mints).then((logos) => ({ success: true, logos }))],

  // Popup Discovery tab: the best Meteora pools to LP, by 24h Fee/TVL (src/bg/discovery.js). Never rejects
  // Logos come from Jupiter (src/bg/logos.js): Meteora's lists have none.
  // Concurrent messages (hover prefetch + click) share one load; an answer is reused 15 s
  [MSG.DISCOVERY_POOLS, () => loadDiscovery().then((r) => (r.success ? r : { success: false, error: "Pools unavailable" }))],

  // ── Account (src/bg/account.js): only the extension's own pages may ask ──
  [MSG.ACCOUNT_GET, (msg, sender) => {
    if (!fromExtensionPage(sender)) return denied;
    const reply = msg.warm === true ? account().warm() : account().get();
    // The popup opened: also pull settings other devices changed (background, never delays the reply)
    reply.then((r) => { if (r?.status === "ready") settingsSync().syncSoon(0); }, () => {});
    return reply;
  }],
  [MSG.ACCOUNT_CACHED, (msg, sender) => (fromExtensionPage(sender) ? account().cached() : denied)],
  [MSG.ACCOUNT_KEY, (msg, sender) => (fromExtensionPage(sender) ? account().key() : denied)],
  [MSG.ACCOUNT_DEVICES, (msg, sender) => (fromExtensionPage(sender) ? account().devices() : denied)],
  [MSG.ACCOUNT_REMOVE_DEVICE, (msg, sender) => (fromExtensionPage(sender) ? account().removeDevice(msg.deviceId) : denied)],
  [MSG.ACCOUNT_RESTORE, (msg, sender) => (fromExtensionPage(sender) ? account().restore(msg.accountKey) : denied)],
  [MSG.ACCOUNT_BACKUP_GET, (msg, sender) => (fromExtensionPage(sender) ? account().backupStatus() : denied)],
  [MSG.ACCOUNT_BACKUP_SET, (msg, sender) => (fromExtensionPage(sender) ? account().setBackupEnabled(msg.enabled) : denied)],

  // ── Settings sync (src/bg/settings-sync.js): strategies, hotkeys, Telegram, Discord follow the account ──
  [MSG.SETTINGS_SYNC_GET, (msg, sender) => (fromExtensionPage(sender) ? settingsSync().status() : denied)],
  [MSG.SETTINGS_SYNC_SET, (msg, sender) => (fromExtensionPage(sender) ? settingsSync().setEnabled(msg.enabled === true) : denied)],
  [MSG.SETTINGS_SYNC_NOW, (msg, sender) => (fromExtensionPage(sender) ? settingsSync().syncNow() : denied)],

  [MSG.WALLET_BALANCE, (msg) => {
    if (!isPublicKey(msg.wallet) || !isPublicKey(msg.mint)) {
      return { success: false, error: "Invalid address" };
    }
    const unavailable = { success: false, error: "RPC unavailable" };
    return walletBalance(msg.wallet, msg.mint).then(
      (balance) => (balance ? { success: true, ...balance } : unavailable),
      () => unavailable
    );
  }],

  [MSG.POOL_INFO, (msg) => {
    if (!isPublicKey(msg.pool) || (msg.kind !== "dlmm" && msg.kind !== "damm")) {
      return { success: false, error: "Invalid pool" };
    }
    return quickFillPoolInfo(msg.kind, msg.pool).then(
      (data) => (data ? { success: true, data } : { success: false, error: "Pool not found" }),
      () => ({ success: false, error: "Pool lookup failed" })
    );
  }],

  [MSG.FETCH_WALLET_LP, (msg, sender) => {
    const request = parseWalletLpRequest(msg);
    if (!request) return { success: false, error: "Invalid wallet request" };
    // A wallet with many open pools takes a while: the tab hears how far it got
    const tabId = sender.tab?.id;
    const onProgress = tabId == null ? null : (p) => sendToTab(tabId, { type: MSG.WALLET_LP_PROGRESS, wallet: request.wallet, ...p });
    return bg.walletLpHistory({ ...request, onProgress });
  }],

  [MSG.FETCH_LP_STRATEGIES, (msg) => {
    const list = Array.isArray(msg.positions) ? msg.positions : [];
    if (!list.length || list.length > 20 || !list.every((p) => isPublicKey(p?.address))) {
      return { success: false, error: "Invalid positions" };
    }
    // pool / createdAt / binStep: asks for the pool's price when the position was opened (candles)
    const priceOf = (p) => (p.wantPrice === true && isPublicKey(p.pool) && Number.isInteger(p.createdAt) &&
      p.createdAt > 0 && Number.isFinite(p.binStep) && p.binStep > 0 && p.binStep <= 1000
      ? { pool: p.pool, createdAt: p.createdAt, binStep: p.binStep } : null);
    return lpStrategies(list.map((p) => ({ address: p.address, closed: p.closed === true, price: priceOf(p) })))
      .then((strategies) => ({ success: true, strategies }));
  }],

  [MSG.FETCH_LP_BINS, (msg) => {
    const list = Array.isArray(msg.positions) ? msg.positions : [];
    const binId = (n) => Number.isInteger(n) && Math.abs(n) <= LP_BINS_MAX_ID;
    const valid = (p) => isPublicKey(p?.address) && isPublicKey(p?.pool) &&
      binId(p.lowerBinId) && binId(p.upperBinId) && p.upperBinId >= p.lowerBinId &&
      p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;
    if (!list.length || list.length > 20 || !list.every(valid)) return { success: false, error: "Invalid positions" };
    return lpBins(list.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })))
      .then((bins) => ({ success: true, bins }));
  }],

  [MSG.FETCH_WALLET_HOLDINGS, (msg) => {
    if (!isPublicKey(msg.wallet)) return { success: false, error: "Invalid address" };
    const unavailable = { success: false, error: "RPC unavailable" };
    return walletHoldings(msg.wallet).then(
      (h) => (h ? { success: true, sol: h.sol, usdc: h.usdc } : unavailable),
      () => unavailable,
    );
  }],

  [MSG.TEST_TELEGRAM, (msg) => {
    const token = typeof msg.tgToken === "string" ? msg.tgToken.trim() : "";
    const chatId = typeof msg.tgChat === "string" ? msg.tgChat.trim() : "";
    // Validate format before touching api.telegram.org
    if (!isTelegramBotToken(token)) return { ok: false, error: "That isn't a Telegram bot token" };
    if (!isTelegramChatId(chatId)) return { ok: false, error: "Check the chat ID (a number or @channel)" };
    return sendTestAlert(token, chatId);
  }],

  [MSG.TEST_DISCORD, (msg) => {
    const token = typeof msg.dcToken === "string" ? msg.dcToken.trim() : "";
    const userId = typeof msg.dcUserId === "string" ? msg.dcUserId.trim() : "";
    // The page checks the shapes too; nothing malformed reaches Discord
    if (!isDiscordBotToken(token)) return { ok: false, error: "That isn't a Discord bot token" };
    if (!isDiscordSnowflake(userId)) return { ok: false, error: "The user ID is 17–20 digits" };
    return sendDiscordTest(token, userId);
  }],
]);

extApi.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Every message carries its name in `type` (content scripts of an older version can't message
  // after an update: their extension context is gone)
  const handler = handlers.get(msg?.type);
  if (!handler) return false;
  const reply = handler(msg, sender);
  if (reply && typeof reply.then === "function") {
    reply.then(sendResponse, (err) => {
      console.error("[MetAgent Background] Request failed:", err);
      sendResponse({ success: false, error: "Request failed" });
    });
    return true; // keeps the message channel open for the async reply
  }
  if (reply !== undefined) sendResponse(reply);
  return false;
});

// ── Toolbar popup ──
// Clicking the toolbar icon opens the popup (manifest "default_popup"). The gear and bell buttons in
// the page's window and their hotkeys open it on Settings or Alerts through OPEN_POPUP.
const POPUP_TABS = new Set(["portfolio", "discovery", "stats", "alerts", "settings", "account"]);
const POPUP_SECTION_RE = /^[A-Za-z]{1,24}$/;

async function openPopupAt(msg, sender) {
  const tab = POPUP_TABS.has(msg?.tab) ? msg.tab : "stats"; // "home" (before 1.7) and unknown names open Stats, which is on Account
  const section = typeof msg?.section === "string" && POPUP_SECTION_RE.test(msg.section) ? msg.section : null;
  try {
    await extApi.storage.session.set({ [KEYS.popupTab]: { tab, section } });
  } catch {}
  try {
    const windowId = sender?.tab?.windowId;
    await extApi.action.openPopup(windowId != null ? { windowId } : undefined);
    return { ok: true };
  } catch {
    // No openPopup here (Firefox without a click on the icon, older Chrome): the same page in a tab
    try {
      await extApi.tabs.create({ url: extApi.runtime.getURL("popup.html?view=tab") });
      return { ok: true, inTab: true };
    } catch (e) {
      console.warn("[MetAgent] Could not open the popup:", e?.message);
      return { ok: false };
    }
  }
}

// ── Watchlist alarm ──
// Only created if missing: re-creating it on every service worker start would reset its timer.
extApi.alarms.get(ALARM).then((alarm) => {
  if (!alarm) extApi.alarms.create(ALARM, { periodInMinutes: 1 });
}).catch((e) => console.warn("[MetAgent] Watchlist alarm setup failed:", e?.message));
extApi.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) bg.checkWatchlist();
});

// ── Account stats upload ──
const ACCOUNT_ALARM = "account_sync";
extApi.alarms.get(ACCOUNT_ALARM).then((alarm) => {
  if (!alarm) extApi.alarms.create(ACCOUNT_ALARM, { periodInMinutes: ACCOUNT_CONFIG.syncMinutes });
}).catch((e) => console.warn("[MetAgent] Account sync alarm setup failed:", e?.message));
extApi.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ACCOUNT_ALARM) {
    account().sync().catch(() => {});
    settingsSync().sync().catch(() => {});
  }
});

// ── Settings sync: local edits go up (debounced), and a pull when the background starts ──
extApi.storage?.onChanged?.addListener?.((changes, area) => {
  if (area === "local") settingsSync().onStorageChanged(changes).catch(() => {});
  // Key backup: browser sync brought (another) account key
  if (area === "sync" && changes?.[KEYS.accountBackup]) account().backupChanged(changes[KEYS.accountBackup].newValue).catch(() => {});
});
settingsSync().syncSoon(1500);
account().checkBackup().catch(() => {});

// Setting up Telegram or Discord alerts counts as real use of the account (one signal per save):
// a key gets a value (switched on, a token or chat entered); switching off or clearing does not
/** @type {Set<string>} */
const ALERT_SETTING_KEYS = new Set([...TELEGRAM_KEYS, ...DISCORD_KEYS]);
/** @type {ReturnType<typeof setTimeout> | undefined} */
let alertSaveTimer;
extApi.storage?.onChanged?.addListener?.((changes, area) => {
  if (area !== "local") return;
  if (!Object.entries(changes).some(([k, c]) => ALERT_SETTING_KEYS.has(k) && !!c.newValue && c.newValue !== c.oldValue)) return;
  clearTimeout(alertSaveTimer);
  alertSaveTimer = setTimeout(() => account().activity("alert_setup"), 2000);
});

// ── Start-up clean-up: the Telegram settings older versions kept in browser sync ──
dropSyncedTelegramSettings();

// ── Install/update clean-up: drop obsolete keys (drag position from pre-corner versions,
// the colour preset from before presets were removed) ──
extApi.runtime?.onInstalled?.addListener?.(() => {
  extApi.storage?.local?.remove?.([KEYS.widgetPos, KEYS.oldTheme])?.catch?.(() => {});
});
