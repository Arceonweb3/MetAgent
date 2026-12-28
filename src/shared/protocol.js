/* ──────────────────────────────────────────────────────────────
   MetAgent — Protocol: message names, storage keys, payload shape
   The one place for every name, shared constant and credential
   validator the background and content scripts share.
   Keep free of DOM and `window`-only code.
   ────────────────────────────────────────────────────────────── */

// The extension API: `browser` in Firefox, `chrome` in Chromium. Never call chrome.* directly.
export const extApi = typeof browser !== "undefined" ? browser : (typeof chrome !== "undefined" ? chrome : null);

// False once the extension was reloaded or removed: a content script still running is then orphaned
export function isContextAlive() {
  try {
    return !!extApi?.runtime?.id;
  } catch {
    return false;
  }
}

// The one way to message the background: resolves with its reply, rejects when the extension is gone
// or (with `timeoutMs`) when no reply came in time. Promise form only: Chrome and Firefox both document
// it, while a callback on Firefox's `browser.*` is not. Use tell() when the reply doesn't matter.
export function ask(message, { timeoutMs = 0 } = {}) {
  const reply = new Promise((resolve) => resolve(extApi.runtime.sendMessage(message)));
  if (!timeoutMs) return reply;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Request timed out. Please try again.")), timeoutMs);
  });
  return Promise.race([reply, timeout]).finally(() => clearTimeout(timer));
}

// Fire and forget: a missing background (extension reloaded, worker starting) is not an error here
export function tell(message) {
  ask(message).catch(() => {});
}

// Runtime message names. Every message carries its name in `type`.
export const MSG = Object.freeze({
  // content → background
  FETCH_POOLS: "METAGENT_FETCH_POOLS",             // { address, addressKind, fast } → { success, data: PoolsPayload }
  FETCH_TOKEN_META: "metagent_fetch_token_meta",   // { mint } → { success, tokenSymbol, tokenName, failed }
  PING: "METAGENT_PING",                           // keeps the service worker awake → { alive }
  GET_TAB_ID: "get_tab_id",                        // → { tabId }
  CHECK_NOW: "check_now",                          // runs the watchlist check right away
  WATCHLIST_MUTATE: "metagent_watchlist_mutate",   // { op, ... } → { ok, list, added? }
  TEST_TELEGRAM: "test_telegram_notification",     // { tgToken, tgChat } → { ok, error? }
  TEST_DISCORD: "metagent_test_discord",           // { dcToken, dcUserId } → { ok, error? }
  WALLET_BALANCE: "METAGENT_WALLET_BALANCE",       // Quick Fill: { wallet, mint } → { success, ...balance }
  POOL_INFO: "METAGENT_POOL_INFO",                 // Quick Fill: { kind, pool } → { success, data }
  FETCH_WALLET_LP: "METAGENT_FETCH_WALLET_LP",     // { wallet, page, filter, fresh, readOn, countAll } → WalletLpReply
  FETCH_LP_STRATEGIES: "METAGENT_FETCH_LP_STRATEGIES", // { positions } → { success, strategies }
  FETCH_LP_BINS: "METAGENT_FETCH_LP_BINS",         // { positions } → { success, bins }
  FETCH_WALLET_HOLDINGS: "METAGENT_FETCH_WALLET_HOLDINGS", // { wallet } → { success, sol, usdc }: free native SOL and USDC
  FETCH_WALLET_LIMIT_ORDERS: "METAGENT_FETCH_WALLET_LIMIT_ORDERS", // popup: { wallet, fresh? } → { success, orders, failed, scanCapped }
  STATS_POOL_OPEN: "metagent_stats_pool_open",     // {} → { ok: true }: the user opened a Meteora pool from MetAgent
  GET_STATS: "metagent_get_stats",                 // popup: { period: "7d" | "30d" | "all" } → { success, stats } (stats.scope: "account" | "local")
  ACCOUNT_GET: "metagent_account_get",             // popup: { warm? } → { ok, status: "ready", plan, deviceId } | { ok, status: "offline" }; signs up silently; warm: also loads devices and stats ahead
  ACCOUNT_KEY: "metagent_account_key",             // popup: {} → { ok, accountKey } | { ok: false }
  ACCOUNT_DEVICES: "metagent_account_devices",     // popup: {} → { ok, devices } | { ok: false, error }
  ACCOUNT_CACHED: "metagent_account_cached",       // popup: {} → { ok, status: "ready", plan, devices, stats: { "7d", "30d", "all" } } | { ok: false }: last known values, no network
  ACCOUNT_REMOVE_DEVICE: "metagent_account_remove_device", // popup: { deviceId } → { ok } | { ok: false, error }
  ACCOUNT_RESTORE: "metagent_account_restore",     // popup: { accountKey } → { ok } | { ok: false, error: "invalid_key" | "bad_key" | "offline" | "rate_limited" }
  ACCOUNT_BACKUP_GET: "metagent_account_backup_get", // popup: {} → { ok, enabled, state: "saved" | "other_account" | "missing" | "off" | "no_account" | "unavailable" }
  ACCOUNT_BACKUP_SET: "metagent_account_backup_set", // popup: { enabled: boolean } → { ok } | { ok: false, error: "bad_input" }
  ACCOUNT_STATE: "metagent_account_state",           // popup: {} → { ok, state: "needs_setup" | "skipped" | "locked" | "unlocked" | "legacy", hasBackup, autoLockMin }
  ACCOUNT_CREATE: "metagent_account_create",         // popup: { password } → { ok, accountKey } | { ok: false, error }
  ACCOUNT_IMPORT: "metagent_account_import",         // popup: { accountKey?, useBackup?, password } → { ok } | { ok: false, error }
  ACCOUNT_UNLOCK: "metagent_account_unlock",         // popup: { password } → { ok } | { ok: false, error }
  ACCOUNT_LOCK: "metagent_account_lock",             // popup: {} → { ok: true }
  ACCOUNT_SKIP: "metagent_account_skip",             // popup: {} → { ok: true }
  ACCOUNT_SET_PASSWORD: "metagent_account_set_password", // popup: { currentPassword?, newPassword } → { ok } | { ok: false, error }
  ACCOUNT_RESET: "metagent_account_reset",           // popup: {} → { ok: true }
  ACCOUNT_AUTOLOCK_SET: "metagent_account_autolock_set", // popup: { minutes } → { ok, autoLockMin } | { ok: false, error }
  SETTINGS_SYNC_GET: "metagent_settings_sync_get", // popup: {} → { ok, enabled, status: "synced" | "pending" | "offline" | "error" | "off" | "no_account", lastSyncAt }
  SETTINGS_SYNC_SET: "metagent_settings_sync_set", // popup: { enabled } → { ok }; on: syncs at once
  SETTINGS_SYNC_NOW: "metagent_settings_sync_now", // popup: {} → like SETTINGS_SYNC_GET, after a full pull/merge/upload attempt
  FETCH_TOKEN_LOGOS: "metagent_fetch_token_logos", // popup: { mints } → { success: true, logos: { [mint]: url | null } }: Jupiter logos (src/bg/logos.js), never fails
  DISCOVERY_POOLS: "metagent_discovery_pools",     // popup: {} → { success: true, pools: DiscoveryPool[], fetchedAt } | { success: false, error }: the busiest Meteora pools (src/bg/discovery.js)
  OPEN_POPUP: "metagent_open_popup",               // { tab: "portfolio" | "discovery" | "settings" | "alerts" | "account", section? } opens the toolbar popup there
  // background → tab
  WALLET_LP_PROGRESS: "metagent_wallet_lp_progress", // { wallet, done, total }
  POOLS_ENRICHED: "metagent_pools_enriched",       // { requestedAddr, data: PoolsPayload }
  POOL_CREATED: "metagent_pool_created",           // { mint, poolType, poolUrl } → { shown: true }
  TG_ERROR: "metagent_tg_error",                   // { error, source: "alert" } → { shown: true }
  DC_ERROR: "metagent_dc_error",                   // { error, source: "alert" } → { shown: true }
});

// Extension storage keys (storage.local unless noted)
export const KEYS = Object.freeze({
  watchlist: "metagent_pending_notifs",      // local only; background is the single writer (WATCHLIST_MUTATE)
  tgToken: "metagent_tg_token",              // Telegram: storage.local; follows the account only encrypted (settings sync)
  tgChatId: "metagent_tg_chat_id",
  tgEnabled: "metagent_tg_enabled",
  dcToken: "metagent_dc_token",              // Discord: like Telegram
  dcUserId: "metagent_dc_user_id",
  dcEnabled: "metagent_dc_enabled",
  dcIdentified: "metagent_dc_identified",    // background: bot ids that logged in to Gateway once
  hotkeys: "metagent_hotkeys",
  quickfill: "metagent_quickfill",
  widgetPos: "metagent_widget_pos",          // obsolete drag position: removed on install/update (src/background.js)
  oldTheme: "metagent_theme",                // obsolete colour preset: removed on install/update (src/background.js)
  widgetCorner: "metagent_widget_corner",
  widgetCollapsed: "metagent_widget_collapsed",
  warmCache: "metagent_warm_cache",          // storage.session (background): mints, pairs, security & seq
  recentResults: "metagent_recent_results",  // storage.session (background): recent scan payloads (throttled)
  lpStrategies: "metagent_lp_strategies",    // storage.session (background): decoded LP strategies
  popupTab: "metagent_popup_tab",            // storage.session: { tab, section } the popup opens on (OPEN_POPUP), read once
  qfToken: "metagent_qf_token",              // meteora.ag's own sessionStorage (Quick Fill)
  stats: "metagent_stats",                   // background: local usage counters per day (src/bg/stats.js)
  statsPeriod: "metagent_stats_period",      // popup: the Stats tab's chosen period ("7d" | "30d" | "all")
  installId: "metagent_install_id",          // background: random ID sent only with account sign-in (src/bg/account.js)
  account: "metagent_account",               // background, storage.local only: { accountId, deviceId, deviceToken, accountKey } (src/bg/account.js)
  accountSync: "metagent_account_sync",      // background: { deviceId, sent: { day: [scans, opens] } } last stats uploaded per UTC day
  accountView: "metagent_account_view",      // background, storage.local only: { deviceId, plan, devices, stats } the account server's last answers, shown at once on the Account tab while they reload
  accountBackup: "metagent_account_backup",  // storage.sync ONLY: { v: 1, accountId, accountKey, at } so a reinstall rejoins the account (src/bg/account.js)
  accountBackupPrefs: "metagent_account_backup_prefs", // storage.local: { enabled } key backup on/off (missing = on)
  accountBackupSkip: "metagent_account_backup_skip",   // storage.local: account id this install was dropped from (no automatic rejoin)
  accountVault: "metagent_account_vault",            // background, storage.local only: PBKDF2 + AES-GCM encrypted account vault
  accountSession: "metagent_account_session",        // background, storage.session ONLY: unlocked { account, keyB64, salt, iter, unlockedAt, lastActiveAt }
  accountSetup: "metagent_account_setup",            // background, storage.local: { skipped: boolean }
  accountAutoLock: "metagent_account_autolock",      // background, storage.local: 0 | 15 | 60 (minutes; 0 = browser restart only)
  settingsSync: "metagent_settings_sync",    // background, storage.local only: settings sync state (src/bg/settings-sync.js); enabled false = off
  portfolioWallets: "metagent_portfolio_wallets",   // popup, storage.local only: [{ address, name }] wallets on the Portfolio tab
  portfolioSelected: "metagent_portfolio_selected", // popup: the address the Portfolio tab shows
  portfolioUnit: "metagent_portfolio_unit",         // popup: "usd" | "sol", the unit of the Portfolio tab's amounts
  portfolioSnapshot: "metagent_portfolio_snapshot", // popup, storage.local only: { [address]: { at, positions } } last open positions per listed wallet, shown at once while they reload
  discoverySort: "metagent_discovery_sort",         // popup, storage.local only: "volume" | "turnover" | "change" | "newest", the Discovery tab's sort
  discoveryCache: "metagent_discovery_cache",       // popup, storage.local only: { at, pools, hiddenEmpty } the Discovery tab's last list, shown at once (at most 24h old) while a fresh one loads
  tokenLogos: "metagent_token_logos",               // background, storage.local only: { [mint]: { logo: url | null, expires } } Jupiter logos (src/bg/logos.js); the popup reads it to paint known logos at once
  walletOpenPools: "metagent_wallet_open_pools",    // background, storage.local only: { [wallet]: { at, pools } } DLMM pools with open positions last time, asked for early
});

// URL parameters MetAgent adds to links it opens
export const URL_PARAMS = Object.freeze({
  mint: "metagent_mint",                     // on Meteora's create-pool pages: the token Quick Fill enters
});

// Shared API endpoints, pool types & time constants
export const DLMM_API = "https://dlmm.datapi.meteora.ag";
export const DLMM_PRO_API = "https://dlmm-pro.datapi.meteora.ag";
export const DAMM_API = "https://damm-v2.datapi.meteora.ag";
// MetAgent's data proxy (proxy/ in this repo). It holds the API keys; the extension never does.
export const PROXY_URL = "https://metagent-proxy.metagent.workers.dev";
// Marks a request as MetAgent's own: Chromium sends no Origin from the background. The same for everyone, never an ID.
export const PROXY_HEADERS = Object.freeze({ "X-MetAgent-Client": "1" });
// MetAgent's account API (private server repo): silent accounts, devices, stats sync. The server decides the plan.
export const ACCOUNT_API_URL = "https://metagent-api.metagent.workers.dev";
export const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
export const POOL_TYPES = Object.freeze(["DLMM", "DLMM Pro", "DAMM v2"]);
export const POOL_TYPE_BY_KEY = Object.freeze({ dlmm: "DLMM", dlmmPro: "DLMM Pro", damm: "DAMM v2" });
export const DAY_SEC = 86400;

// Reply timeouts (ms): must outlast the background's slowest path (checked in tests/background.test.js)
export const SCAN_REPLY_TIMEOUT_MS = 20000;
export const WALLET_LP_REPLY_TIMEOUT_MS = 30000;

// Wallet view pagination & search rules (shared by background and wallet UI)
export const WALLET_LP_PER_PAGE = 5;
export const WALLET_LP_MAX_PAGE = 100;
export const WALLET_LP_MAX_HIDDEN = 10;
export const LP_BINS_MAX_WIDTH = 1400; // DLMM program's widest position; wider is a misread
export const LP_BINS_MAX_ID = 500_000;
export const SYMBOL_RE = /^[\p{L}\p{N}._-]{1,20}$/u;
export const walletPagerReach = (page) => Math.min(WALLET_LP_MAX_PAGE, Math.max(5, page + 2));

export const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// Strict finite number parser: returns null on null, undefined, "", booleans, objects, NaN, ±Infinity
export function toFiniteNumber(v) {
  if (v == null || v === "" || typeof v === "boolean" || typeof v === "object") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Rounds a base-fee percentage to 4 decimal places (strips float noise), or null if non-finite
export function roundBaseFee(pct) {
  const n = toFiniteNumber(pct);
  return n == null ? null : Number(n.toFixed(4));
}

// Structural equality for plain JSON-like objects/arrays (avoids JSON.stringify key-order sensitivity)
export function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Case-insensitive Solana mint equality helper
export function isSameMint(a, b) {
  return typeof a === "string" && typeof b === "string" && !!a && (a === b || a.toLowerCase() === b.toLowerCase());
}

export const TELEGRAM_KEYS = Object.freeze([KEYS.tgToken, KEYS.tgChatId, KEYS.tgEnabled]);

// Telegram settings from storage.local, as { token, chatId, enabled }.
export function readTelegramSettings(localData) {
  const d = localData || {};
  return {
    token: typeof d[KEYS.tgToken] === "string" ? d[KEYS.tgToken] : "",
    chatId: typeof d[KEYS.tgChatId] === "string" ? d[KEYS.tgChatId] : "",
    enabled: d[KEYS.tgEnabled] !== false,
  };
}

export const DISCORD_KEYS = Object.freeze([KEYS.dcToken, KEYS.dcUserId, KEYS.dcEnabled]);

// Discord settings from storage.local, as { token, userId, enabled }.
export function readDiscordSettings(localData) {
  const d = localData || {};
  return {
    token: typeof d[KEYS.dcToken] === "string" ? d[KEYS.dcToken] : "",
    userId: typeof d[KEYS.dcUserId] === "string" ? d[KEYS.dcUserId] : "",
    enabled: d[KEYS.dcEnabled] !== false,
  };
}

// Credential shapes, checked before any API request and in the UI.
export const isTelegramBotToken = (s) => typeof s === "string" && /^\d{1,20}:[A-Za-z0-9_-]{20,80}$/.test(s);
export const isTelegramChatId = (s) => typeof s === "string" && /^(-?\d{1,20}|@[A-Za-z0-9_]{4,64})$/.test(s);
export const isDiscordBotToken = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{20,100}\.[A-Za-z0-9_-]{4,20}\.[A-Za-z0-9_-]{20,100}$/.test(s);
export const isDiscordSnowflake = (s) => typeof s === "string" && /^\d{17,20}$/.test(s);

const ACCOUNT_KEY_CROCKFORD_RE = /^[0-9A-HJKMNP-TV-Z]{24}$/;

/** A typed account key in canonical form (MA-XXXX-… upper case), or null if malformed. Same rules as the server. */
export function canonicalAccountKey(raw) {
  if (typeof raw !== "string") return null;
  let s = raw.toUpperCase().replace(/[\s\-\u2010-\u2015\u2212]/g, "");
  if (s.length === 26 && s.startsWith("MA")) s = s.slice(2);
  s = s.replace(/[IL]/g, "1").replace(/O/g, "0");
  return ACCOUNT_KEY_CROCKFORD_RE.test(s) ? "MA-" + (s.match(/.{4}/g) || []).join("-") : null;
}
