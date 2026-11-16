/* ──────────────────────────────────────────────────────────────
   MetAgent — Protocol: message names, storage keys, payload shape
   The one place for every name the background and the content
   scripts share. Loaded first by the background and both content
   script entries, so keep it free of DOM and `window`-only code.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

// The extension API: `browser` in Firefox, `chrome` in Chromium. Never call chrome.* directly.
MetAgent.extApi = typeof browser !== "undefined" ? browser : (typeof chrome !== "undefined" ? chrome : null);

// False once the extension was reloaded or removed: a content script still running is then orphaned
MetAgent.isContextAlive = function() {
  try {
    return !!MetAgent.extApi?.runtime?.id;
  } catch {
    return false;
  }
};

// The one way to message the background: resolves with its reply, rejects when the extension is gone
// or (with `timeoutMs`) when no reply came in time. Promise form only: Chrome and Firefox both document
// it, while a callback on Firefox's `browser.*` is not. Use MetAgent.tell when the reply doesn't matter.
MetAgent.ask = function(message, { timeoutMs = 0 } = {}) {
  const reply = new Promise((resolve) => resolve(MetAgent.extApi.runtime.sendMessage(message)));
  if (!timeoutMs) return reply;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Request timed out. Please try again.")), timeoutMs);
  });
  return Promise.race([reply, timeout]).finally(() => clearTimeout(timer));
};

// Fire and forget: a missing background (extension reloaded, worker starting) is not an error here
MetAgent.tell = function(message) {
  MetAgent.ask(message).catch(() => {});
};

// Runtime message names. Every message carries its name in `type`.
MetAgent.MSG = Object.freeze({
  // content → background
  FETCH_POOLS: "METAGENT_FETCH_POOLS",       // { address, addressKind, fast } → { success, data: PoolsPayload }
  PING: "METAGENT_PING",                     // keeps the service worker awake → { alive }
  GET_TAB_ID: "get_tab_id",                  // → { tabId }
  CHECK_NOW: "check_now",                    // runs the watchlist check right away
  TEST_TELEGRAM: "test_telegram_notification", // { tgToken, tgChat } → answered with TG_SUCCESS / TG_ERROR
  WALLET_BALANCE: "METAGENT_WALLET_BALANCE", // Quick Fill: { wallet, mint } → { success, ...balance }
  POOL_INFO: "METAGENT_POOL_INFO",           // Quick Fill: { kind, pool } → { success, data }
  // background → tab
  POOLS_ENRICHED: "metagent_pools_enriched", // { requestedAddr, data: PoolsPayload }: the fresh result after a cached (stale) reply
  POOL_CREATED: "metagent_pool_created",     // { mint, poolType, poolUrl }: a watched token got a pool → { shown: true }
  TG_SUCCESS: "metagent_tg_success",
  TG_ERROR: "metagent_tg_error",             // { error, source?: "alert" } → { shown: true }
});

// Extension storage keys (storage.local unless noted)
MetAgent.KEYS = Object.freeze({
  watchlist: "metagent_pending_notifs",      // local only; the page writes through MetAgent.watchlist
  tgToken: "metagent_tg_token",              // Telegram: local only (moves between browsers via the backup file)
  tgChatId: "metagent_tg_chat_id",
  tgEnabled: "metagent_tg_enabled",
  hotkeys: "metagent_hotkeys",
  theme: "metagent_theme",
  quickfill: "metagent_quickfill",
  widgetPos: "metagent_widget_pos",          // obsolete drag position: only removed (src/widget/position.js)
  widgetCorner: "metagent_widget_corner",
  widgetCollapsed: "metagent_widget_collapsed",
  warmCache: "metagent_warm_cache",          // storage.session (background): recent results, see src/bg/pools.js
  lpStrategies: "metagent_lp_strategies",    // storage.session (background): decoded LP strategies, see src/bg/strategy.js
  qfToken: "metagent_qf_token",              // meteora.ag's own sessionStorage (Quick Fill): the token a create-pool link named
});

// URL parameters MetAgent adds to links it opens
MetAgent.URL_PARAMS = Object.freeze({
  mint: "metagent_mint",                     // on Meteora's create-pool pages: the token Quick Fill enters
});

// How long a widget waits for a FETCH_POOLS reply. It must outlast the background's slowest scan
// (src/bg/pools.js), or a scan that is still on its way shows an error first: the worst path is a
// token lookup, the pair recheck, the mint's lookups, then pool details (2 × dexscreener + pairRecheck
// + poolDetail in bg.TIMEOUTS, 18.5s). tests/background.test.js keeps the two in step.
MetAgent.SCAN_REPLY_TIMEOUT_MS = 20000;

MetAgent.TELEGRAM_KEYS = Object.freeze([MetAgent.KEYS.tgToken, MetAgent.KEYS.tgChatId, MetAgent.KEYS.tgEnabled]);

// Telegram settings from storage.local, as { token, chatId, enabled }.
// `enabled` is the user's switch; whether alerts can actually be sent also needs a token and chat id.
MetAgent.readTelegramSettings = function(localData) {
  const K = MetAgent.KEYS;
  const d = localData || {};
  return {
    token: typeof d[K.tgToken] === "string" ? d[K.tgToken] : "",
    chatId: typeof d[K.tgChatId] === "string" ? d[K.tgChatId] : "",
    enabled: d[K.tgEnabled] !== false,
  };
};

/**
 * The pools payload the background sends for a token (FETCH_POOLS reply and POOLS_ENRICHED pushes).
 * src/scan/payload.js normalizePoolsPayload turns it into the widget's pool objects.
 *
 * @typedef {Object} PoolsPayload
 * @property {string} tokenMint
 * @property {?string} tokenSymbol
 * @property {?string} tokenName
 * @property {Object[]} allPairs        the pools MetAgent shows (MetAgent.isShownPool), as DexScreener-style
 *                                      pairs with `_meteoraData` (src/bg/parse.js); Meteora search pools use that shape too
 * @property {?number} benchmarkPrice   weighted-median token price in USD
 * @property {?number} marketCap
 * @property {RugTelemetry} rugTelemetry
 * @property {boolean} partial           a request that can drop pools failed (keep the last good data)
 * @property {number} seq               increases with every payload; older ones arriving late are dropped
 * @property {boolean} [stale]           answered from the 60s cache while a fresh result is fetched
 *
 * @typedef {Object} RugTelemetry
 * @property {?Object} mintMeta          parsed mint account (src/shared/rugcheck.js parseMintAccountRpc); null when no mint was resolved
 * @property {?number} holders
 * @property {?number} fdvUsd
 * @property {?number} createdAtMs
 * @property {?boolean} freezeAuthorityDisabledHint
 * @property {boolean} isBlacklistedPool
 */
