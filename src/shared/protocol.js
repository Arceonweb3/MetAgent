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
  FETCH_POOLS: "METAGENT_FETCH_POOLS",             // { address, chain, addressKind, fast } → { success, data: PoolsPayload }
  PING: "METAGENT_PING",                           // keeps the service worker awake → { alive }
  GET_TAB_ID: "get_tab_id",                        // → { tabId }
  CHECK_NOW: "check_now",                          // runs the watchlist check right away
  TEST_TELEGRAM: "test_telegram_notification",     // { tgToken, tgChat } → answered with TG_SUCCESS / TG_ERROR
  TEST_DISCORD: "metagent_test_discord",           // { dcToken, dcUserId } → answered with DC_SUCCESS / DC_ERROR
  WALLET_BALANCE: "METAGENT_WALLET_BALANCE",       // Quick Fill: { chain, wallet, mint|token } → { success, ...balance }
  POOL_INFO: "METAGENT_POOL_INFO",                 // Quick Fill (Meteora): { kind, pool } → { success, data }
  TOKEN_META: "METAGENT_TOKEN_META",               // Quick Fill (Delta): { chain, token } → { success, data: { symbol, decimals } }
  FETCH_WALLET_LP: "METAGENT_FETCH_WALLET_LP",     // { wallet, page, filter, fresh, readOn, countAll } → WalletLpReply
  FETCH_WALLET_POSITIONS: "METAGENT_FETCH_WALLET_POSITIONS", // { wallet, chain, refresh } → { success, data }
  FETCH_LP_STRATEGIES: "METAGENT_FETCH_LP_STRATEGIES", // { positions } → { success, strategies }
  FETCH_LP_BINS: "METAGENT_FETCH_LP_BINS",         // { positions } → { success, bins }
  // background → tab
  WALLET_LP_PROGRESS: "metagent_wallet_lp_progress", // { wallet, done, total }
  POOLS_ENRICHED: "metagent_pools_enriched",       // { requestedAddr, chain, data: PoolsPayload }
  POOL_CREATED: "metagent_pool_created",           // { chain, address, mint, poolType, poolUrl } → { shown: true }
  TG_SUCCESS: "metagent_tg_success",
  TG_ERROR: "metagent_tg_error",                   // { error, source?: "alert" } → { shown: true }
  DC_SUCCESS: "metagent_dc_success",
  DC_ERROR: "metagent_dc_error",                   // { error, source?: "alert" } → { shown: true }
});

// Extension storage keys (storage.local unless noted)
export const KEYS = Object.freeze({
  watchlist: "metagent_pending_notifs",      // local only; the page writes through watchlist store
  tgToken: "metagent_tg_token",              // Telegram: local only (moves between browsers via backup)
  tgChatId: "metagent_tg_chat_id",
  tgEnabled: "metagent_tg_enabled",
  dcToken: "metagent_dc_token",              // Discord: local only, like Telegram
  dcUserId: "metagent_dc_user_id",
  dcEnabled: "metagent_dc_enabled",
  dcIdentified: "metagent_dc_identified",    // background: bot ids that logged in to Gateway once
  hotkeys: "metagent_hotkeys",
  theme: "metagent_theme",
  quickfill: "metagent_quickfill",
  quickfillDelta: "metagent_quickfill_delta",
  enabledChains: "metagent_enabled_chains",  // local: { [chainSlug]: boolean }, all 6 on by default
  filters: "metagent_filters",               // local: per-chain persisted filter states
  widgetPos: "metagent_widget_pos",          // obsolete drag position: only removed (src/widget/position.js)
  widgetCorner: "metagent_widget_corner",
  widgetCollapsed: "metagent_widget_collapsed",
  warmCache: "metagent_warm_cache",          // storage.session (background): recent Solana results
  warmCacheDelta: "metagent_warm_cache_delta", // storage.session (background): recent EVM results
  lpStrategies: "metagent_lp_strategies",    // storage.session (background): decoded LP strategies
  qfToken: "metagent_qf_token",              // site-local sessionStorage (Quick Fill)
});

// URL parameters MetAgent adds to links it opens
export const URL_PARAMS = Object.freeze({
  mint: "metagent_mint",                     // on Meteora's create-pool pages: the token Quick Fill enters
});

// Shared API endpoints & program ids
export const DLMM_API = "https://dlmm.datapi.meteora.ag";
export const DAMM_API = "https://damm-v2.datapi.meteora.ag";
export const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";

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

// Strict finite number parser: returns null on null, undefined, "", booleans, objects, NaN, ±Infinity
export function toFiniteNumber(v) {
  if (v == null || v === "" || typeof v === "boolean" || typeof v === "object") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Case-insensitive address equality helper (works for both Solana mints and EVM 0x addresses)
export function isSameAddress(a, b) {
  return typeof a === "string" && typeof b === "string" && !!a && (a === b || a.toLowerCase() === b.toLowerCase());
}

// Watchlist identity key: (chain, address) — the same 0x address can exist on multiple EVM chains.
// Legacy Solana entries stored only `mint` without `chain`, which default to "solana".
export function isSameTokenEntry(entry, address, chain) {
  const entryAddr = entry?.address ?? entry?.mint;
  if (!entry || !isSameAddress(entryAddr, address)) return false;
  if (!chain) return true;
  const entryChain = entry.chain || "solana";
  return String(entryChain).toLowerCase() === String(chain).toLowerCase();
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

// Credential shapes, checked before any API request, in the UI, and on backup import.
export const isTelegramBotToken = (s) => typeof s === "string" && /^\d{1,20}:[A-Za-z0-9_-]{20,80}$/.test(s);
export const isTelegramChatId = (s) => typeof s === "string" && /^(-?\d{1,20}|@[A-Za-z0-9_]{4,64})$/.test(s);
export const isDiscordBotToken = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{20,100}\.[A-Za-z0-9_-]{4,20}\.[A-Za-z0-9_-]{20,100}$/.test(s);
export const isDiscordSnowflake = (s) => typeof s === "string" && /^\d{17,20}$/.test(s);
