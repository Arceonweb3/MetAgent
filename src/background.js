// Background service worker / page: message router, alarms, DNR header strip & account sync
import {
  extApi, KEYS, MSG, LP_BINS_MAX_WIDTH, LP_BINS_MAX_ID, isTelegramBotToken, isTelegramChatId,
  isDiscordBotToken, isDiscordSnowflake, TELEGRAM_KEYS, DISCORD_KEYS, DLMM_API, DLMM_PRO_API, DAMM_API,
} from "./shared/protocol.js";
import { isAddressLike } from "./shared/pools.js";
import { isPublicKey } from "./shared/solana.js";
import { dropRpcOrigin, TIMEOUTS, fetchJson } from "./bg/http.js";
import { sendToTab } from "./bg/tabs.js";
import { servePools, fetchTokenMeta } from "./bg/pools.js";
import { sendDiscordTest } from "./bg/discord.js";
import { checkWatchlist, sendTestAlert, dropSyncedTelegramSettings, mutateWatchlist } from "./bg/alerts.js";
import { walletBalance, quickFillPoolInfo, walletHoldings } from "./bg/misc.js";
import { walletLimitOrders } from "./bg/limit-orders.js";
import { parseWalletLpRequest, walletLpHistory, walletConfig } from "./bg/wallet.js";
import { lpStrategies } from "./bg/strategy.js";
import { lpBins } from "./bg/bins.js";
import { stats } from "./bg/stats.js";
import { account, ACCOUNT_CONFIG, settingsSync, setAccountLockHook } from "./bg/account.js";
import { createDiscoveryLoader, LP_POOLS_QUERY } from "./bg/discovery.js";
import { tokenLogos, fillMissingLogos } from "./bg/logos.js";

const LP_LIST_API = { "DLMM": DLMM_API, "DLMM Pro": DLMM_PRO_API, "DAMM v2": DAMM_API };
const loadDiscovery = createDiscoveryLoader({
  listPools: async (type) => {
    const answer = await fetchJson(`${LP_LIST_API[type]}/${LP_POOLS_QUERY}`, { timeout: TIMEOUTS.discoveryList });
    if (!answer) throw new Error("no pool list");
    return answer;
  },
  fillLogos: (pools) => fillMissingLogos(pools),
});

const ALARM = "pool_notifier", ACCOUNT_ALARM = "account_sync", AUTO_LOCK_ALARM = "account_autolock";

setAccountLockHook((locked, autoLockMin) => {
  extApi.alarms?.clear?.(AUTO_LOCK_ALARM)?.catch?.(() => {});
  if (!locked && autoLockMin > 0) {
    try { extApi.alarms?.create?.(AUTO_LOCK_ALARM, { delayInMinutes: autoLockMin }); } catch {}
  }
});

const bg = {
  checkWatchlist, walletLpHistory,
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

dropRpcOrigin();

const denied = { ok: false, error: "denied" };
const deniedSuccess = { success: false, error: "denied" };
const fromExtensionPage = (sender) =>
  typeof sender?.url === "string" && sender.url.startsWith(extApi.runtime.getURL(""));
/** @param {(msg: any, sender: any) => any} fn @param {any} [fail] */
const pageOnly = (fn, fail = denied) => (msg, sender) => (fromExtensionPage(sender) ? fn(msg, sender) : fail);
const trimStr = (v) => (typeof v === "string" ? v.trim() : "");

const handlers = new Map([
  [MSG.PING, () => ({ alive: true })],
  [MSG.OPEN_POPUP, openPopupAt],
  [MSG.GET_TAB_ID, (_, sender) => ({ tabId: sender.tab?.id })],
  [MSG.CHECK_NOW, () => { bg.checkWatchlist(); }],
  [MSG.WATCHLIST_MUTATE, (msg, sender) => mutateWatchlist(msg, sender.tab?.id).then((reply) => {
    if (reply?.added) account().activity("alert_setup");
    return reply;
  })],
  [MSG.FETCH_TOKEN_META, (msg) => {
    if (!isPublicKey(msg.mint)) return { success: false, error: "Invalid token address" };
    return fetchTokenMeta(msg.mint).then((m) => ({ success: true, ...m }), () => ({ success: false, failed: true, error: "Token metadata lookup failed" }));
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
      if (reply?.success === true) stats().recordScan(address).catch(() => {});
      return reply;
    });
  }],
  [MSG.STATS_POOL_OPEN, () => stats().recordPoolOpen().then(() => ({ ok: true }), () => ({ ok: false }))],
  [MSG.GET_STATS, pageOnly((msg) => account().readStats(msg.period).then((s) => ({ success: true, stats: s }), () => ({ success: false, error: "Stats unavailable" })), deniedSuccess)],
  [MSG.FETCH_TOKEN_LOGOS, pageOnly((msg) => tokenLogos(msg?.mints).then((logos) => ({ success: true, logos })), deniedSuccess)],
  [MSG.DISCOVERY_POOLS, pageOnly(() => loadDiscovery().then((r) => (r.success ? r : { success: false, error: "Pools unavailable" })), deniedSuccess)],
  [MSG.ACCOUNT_GET, pageOnly((msg) => {
    const reply = msg.warm === true ? account().warm() : account().get();
    reply.then((r) => { if (r?.status === "ready") settingsSync().syncIfStale(ACCOUNT_CONFIG.cacheMs).catch(() => {}); }, () => {});
    return reply;
  })],
  [MSG.ACCOUNT_CACHED, pageOnly(() => account().cached())],
  [MSG.ACCOUNT_KEY, pageOnly(() => account().key())],
  [MSG.ACCOUNT_DEVICES, pageOnly(() => account().devices())],
  [MSG.ACCOUNT_REMOVE_DEVICE, pageOnly((msg) => account().removeDevice(msg.deviceId))],
  [MSG.ACCOUNT_RESTORE, pageOnly((msg) => account().restore(msg.accountKey))],
  [MSG.ACCOUNT_BACKUP_GET, pageOnly(() => account().backupStatus())],
  [MSG.ACCOUNT_BACKUP_SET, pageOnly((msg) => account().setBackupEnabled(msg.enabled))],
  [MSG.ACCOUNT_STATE, pageOnly(() => account().state())],
  [MSG.ACCOUNT_CREATE, pageOnly((msg) => account().create(msg.password))],
  [MSG.ACCOUNT_IMPORT, pageOnly((msg) => account().importAccount({ accountKey: msg.accountKey, useBackup: msg.useBackup === true, password: msg.password }))],
  [MSG.ACCOUNT_UNLOCK, pageOnly((msg) => account().unlock(msg.password))],
  [MSG.ACCOUNT_LOCK, pageOnly(() => account().lock())],
  [MSG.ACCOUNT_SKIP, pageOnly(() => account().skipSetup())],
  [MSG.ACCOUNT_SET_PASSWORD, pageOnly((msg) => account().setPassword({ currentPassword: msg.currentPassword, newPassword: msg.newPassword }))],
  [MSG.ACCOUNT_RESET, pageOnly(() => account().reset())],
  [MSG.ACCOUNT_AUTOLOCK_SET, pageOnly((msg) => account().setAutoLock(msg.minutes))],
  [MSG.SETTINGS_SYNC_GET, pageOnly(() => settingsSync().status())],
  [MSG.SETTINGS_SYNC_SET, pageOnly((msg) => settingsSync().setEnabled(msg.enabled === true))],
  [MSG.SETTINGS_SYNC_NOW, pageOnly(() => settingsSync().syncNow())],
  [MSG.WALLET_BALANCE, (msg) => {
    if (!isPublicKey(msg.wallet) || !isPublicKey(msg.mint)) return { success: false, error: "Invalid address" };
    const unavailable = { success: false, error: "RPC unavailable" };
    return walletBalance(msg.wallet, msg.mint).then((b) => (b ? { success: true, ...b } : unavailable), () => unavailable);
  }],
  [MSG.POOL_INFO, (msg) => {
    if (!isPublicKey(msg.pool) || !["dlmm", "dlmmPro", "damm"].includes(msg.kind)) return { success: false, error: "Invalid pool" };
    return quickFillPoolInfo(msg.kind, msg.pool).then((data) => (data ? { success: true, data } : { success: false, error: "Pool not found" }), () => ({ success: false, error: "Pool lookup failed" }));
  }],
  [MSG.FETCH_WALLET_LP, (msg, sender) => {
    const req = parseWalletLpRequest(msg);
    if (!req) return { success: false, error: "Invalid wallet request" };
    const tabId = sender.tab?.id;
    const onProgress = tabId == null ? null : (p) => sendToTab(tabId, { type: MSG.WALLET_LP_PROGRESS, wallet: req.wallet, ...p });
    return bg.walletLpHistory({ ...req, onProgress });
  }],
  [MSG.FETCH_LP_STRATEGIES, (msg) => {
    const list = Array.isArray(msg.positions) ? msg.positions : [];
    if (!list.length || list.length > 20 || !list.every((p) => isPublicKey(p?.address))) return { success: false, error: "Invalid positions" };
    const priceOf = (p) => (p.wantPrice === true && isPublicKey(p.pool) && Number.isInteger(p.createdAt) &&
      p.createdAt > 0 && Number.isFinite(p.binStep) && p.binStep > 0 && p.binStep <= 1000
      ? { pool: p.pool, createdAt: p.createdAt, binStep: p.binStep } : null);
    return lpStrategies(list.map((p) => ({ address: p.address, closed: p.closed === true, price: priceOf(p) })))
      .then((strategies) => ({ success: true, strategies }));
  }],
  [MSG.FETCH_LP_BINS, (msg) => {
    const list = Array.isArray(msg.positions) ? msg.positions : [];
    const valid = (p) => isPublicKey(p?.address) && isPublicKey(p?.pool) &&
      Number.isInteger(p.lowerBinId) && Math.abs(p.lowerBinId) <= LP_BINS_MAX_ID &&
      Number.isInteger(p.upperBinId) && Math.abs(p.upperBinId) <= LP_BINS_MAX_ID &&
      p.upperBinId >= p.lowerBinId && p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;
    if (!list.length || list.length > 20 || !list.every(valid)) return { success: false, error: "Invalid positions" };
    return lpBins(list.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })))
      .then((bins) => ({ success: true, bins }));
  }],
  [MSG.FETCH_WALLET_HOLDINGS, pageOnly((msg) => {
    if (!isPublicKey(msg.wallet)) return { success: false, error: "Invalid address" };
    const unavailable = { success: false, error: "RPC unavailable" };
    return walletHoldings(msg.wallet).then((h) => (h ? { success: true, sol: h.sol, usdc: h.usdc } : unavailable), () => unavailable);
  }, deniedSuccess)],
  [MSG.FETCH_WALLET_LIMIT_ORDERS, pageOnly((msg) => {
    if (!isPublicKey(msg?.wallet)) return { success: false, error: "Invalid address" };
    return walletLimitOrders(msg.wallet, { fresh: msg.fresh === true })
      .catch(() => ({ success: false, error: "Limit orders unavailable" }));
  }, deniedSuccess)],
  [MSG.TEST_TELEGRAM, pageOnly((msg) => {
    const token = trimStr(msg.tgToken), chatId = trimStr(msg.tgChat);
    if (!isTelegramBotToken(token)) return { ok: false, error: "That isn't a Telegram bot token" };
    if (!isTelegramChatId(chatId)) return { ok: false, error: "Check the chat ID (a number or @channel)" };
    return sendTestAlert(token, chatId);
  })],
  [MSG.TEST_DISCORD, pageOnly((msg) => {
    const token = trimStr(msg.dcToken), userId = trimStr(msg.dcUserId);
    if (!isDiscordBotToken(token)) return { ok: false, error: "That isn't a Discord bot token" };
    if (!isDiscordSnowflake(userId)) return { ok: false, error: "The user ID is 17–20 digits" };
    return sendDiscordTest(token, userId);
  })],
]);

extApi.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = handlers.get(msg?.type);
  if (!handler) return false;
  const reply = handler(msg, sender);
  if (reply && typeof reply.then === "function") {
    reply.then(sendResponse, (err) => {
      console.error("[MetAgent Background] Request failed:", err);
      sendResponse({ success: false, error: "Request failed" });
    });
    return true;
  }
  if (reply !== undefined) sendResponse(reply);
  return false;
});

const POPUP_TABS = new Set(["portfolio", "discovery", "stats", "alerts", "settings", "account"]);
const POPUP_SECTION_RE = /^[A-Za-z]{1,24}$/;

async function openPopupAt(msg, sender) {
  const tab = POPUP_TABS.has(msg?.tab) ? msg.tab : "stats";
  const section = typeof msg?.section === "string" && POPUP_SECTION_RE.test(msg.section) ? msg.section : null;
  try { await extApi.storage.session.set({ [KEYS.popupTab]: { tab, section } }); } catch {}
  try {
    const windowId = sender?.tab?.windowId;
    await extApi.action.openPopup(windowId != null ? { windowId } : undefined);
    return { ok: true };
  } catch {
    try {
      await extApi.tabs.create({ url: extApi.runtime.getURL("popup.html?view=tab") });
      return { ok: true, inTab: true };
    } catch (e) {
      console.warn("[MetAgent] Could not open the popup:", e?.message);
      return { ok: false };
    }
  }
}

for (const [name, periodInMinutes] of [[ALARM, 1], [ACCOUNT_ALARM, ACCOUNT_CONFIG.syncMinutes]]) {
  extApi.alarms.get(name).then((alarm) => {
    if (!alarm) extApi.alarms.create(name, { periodInMinutes });
  }).catch((e) => console.warn(`[MetAgent] Alarm setup (${name}) failed:`, e?.message));
}
extApi.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) bg.checkWatchlist();
  else if (alarm.name === ACCOUNT_ALARM) { account().checkBackup().catch(() => {}); account().sync().catch(() => {}); settingsSync().sync().catch(() => {}); }
  else if (alarm.name === AUTO_LOCK_ALARM) { account().lock().catch(() => {}); }
});

/** @type {Set<string>} */
const ALERT_SETTING_KEYS = new Set([...TELEGRAM_KEYS, ...DISCORD_KEYS]);
/** @type {ReturnType<typeof setTimeout> | undefined} */
let alertSaveTimer;
extApi.storage?.onChanged?.addListener?.((changes, area) => {
  if (area === "sync" && changes?.[KEYS.accountBackup]) {
    account().backupChanged(changes[KEYS.accountBackup].newValue).catch(() => {});
    return;
  }
  if (area !== "local") return;
  settingsSync().onStorageChanged(changes).catch(() => {});
  if (settingsSync().isApplyingRemote(changes)) return;
  if (Object.entries(changes).some(([k, c]) => ALERT_SETTING_KEYS.has(k) && !!c.newValue && c.newValue !== c.oldValue)) {
    clearTimeout(alertSaveTimer);
    alertSaveTimer = setTimeout(() => account().activity("alert_setup"), 2000);
  }
});
settingsSync().syncSoon(1500);
account().checkBackup().catch(() => {});
dropSyncedTelegramSettings();

extApi.runtime?.onInstalled?.addListener?.(() => {
  extApi.storage?.local?.remove?.([KEYS.widgetPos, KEYS.oldTheme])?.catch?.(() => {});
});
