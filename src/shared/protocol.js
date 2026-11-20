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
  TEST_DISCORD: "metagent_test_discord",     // { dcToken, dcUserId } → answered with DC_SUCCESS / DC_ERROR
  WALLET_BALANCE: "METAGENT_WALLET_BALANCE", // Quick Fill: { wallet, mint } → { success, ...balance }
  POOL_INFO: "METAGENT_POOL_INFO",           // Quick Fill: { kind, pool } → { success, data }
  FETCH_WALLET_LP: "METAGENT_FETCH_WALLET_LP", // { wallet, page, filter: { token, exclude, status, from, to, showEmpty }, fresh, readOn, countAll } → WalletLpReply
  FETCH_LP_STRATEGIES: "METAGENT_FETCH_LP_STRATEGIES", // { positions: [{ address, closed }] } → { success, strategies: { [address]: LpStrategy|null } }
  FETCH_LP_BINS: "METAGENT_FETCH_LP_BINS",   // { positions: [{ address, pool, lowerBinId, upperBinId }] } → { success, bins: { [address]: LpBins|null } }
  // background → tab
  WALLET_LP_PROGRESS: "metagent_wallet_lp_progress", // { wallet, done, total }: open pools read so far for a page in flight
  POOLS_ENRICHED: "metagent_pools_enriched", // { requestedAddr, data: PoolsPayload }: the fresh result after a cached (stale) reply
  POOL_CREATED: "metagent_pool_created",     // { mint, poolType, poolUrl }: a watched token got a pool → { shown: true }
  TG_SUCCESS: "metagent_tg_success",
  TG_ERROR: "metagent_tg_error",             // { error, source?: "alert" } → { shown: true }
  DC_SUCCESS: "metagent_dc_success",
  DC_ERROR: "metagent_dc_error",             // { error, source?: "alert" } → { shown: true }
});

// Extension storage keys (storage.local unless noted)
MetAgent.KEYS = Object.freeze({
  watchlist: "metagent_pending_notifs",      // local only; the page writes through MetAgent.watchlist
  tgToken: "metagent_tg_token",              // Telegram: local only (moves between browsers via the backup file)
  tgChatId: "metagent_tg_chat_id",
  tgEnabled: "metagent_tg_enabled",
  dcToken: "metagent_dc_token",              // Discord: local only, like Telegram
  dcUserId: "metagent_dc_user_id",
  dcEnabled: "metagent_dc_enabled",
  dcIdentified: "metagent_dc_identified",    // background: bot ids (the token's public first part) that logged in to the Gateway once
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

// How long the wallet view waits for a FETCH_WALLET_LP reply: a page can take a few rounds of
// requests (bg.TIMEOUTS.walletLp each), see src/bg/wallet.js
MetAgent.WALLET_LP_REPLY_TIMEOUT_MS = 30000;

// The wallet view's page limits: the newest page the background serves (5 positions each), and how
// many tokens one view can hide (filter.exclude)
MetAgent.WALLET_LP_MAX_PAGE = 100;
MetAgent.WALLET_LP_MAX_HIDDEN = 10;
// The highest page number the pager offers on `page` (1, …, page+2, at least 1–5). The background
// loads far enough to tell whether that page exists, so the pager shows only pages with positions.
MetAgent.walletPagerReach = (page) => Math.min(MetAgent.WALLET_LP_MAX_PAGE, Math.max(5, page + 2));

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

MetAgent.DISCORD_KEYS = Object.freeze([MetAgent.KEYS.dcToken, MetAgent.KEYS.dcUserId, MetAgent.KEYS.dcEnabled]);

// Discord settings from storage.local, as { token, userId, enabled } (same rules as Telegram)
MetAgent.readDiscordSettings = function(localData) {
  const K = MetAgent.KEYS;
  const d = localData || {};
  return {
    token: typeof d[K.dcToken] === "string" ? d[K.dcToken] : "",
    userId: typeof d[K.dcUserId] === "string" ? d[K.dcUserId] : "",
    enabled: d[K.dcEnabled] !== false,
  };
};

// Shapes of the Discord credentials, checked before any request and on backup import.
// A bot token is three base64url parts; a user id is a snowflake.
MetAgent.isDiscordBotToken = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{20,100}\.[A-Za-z0-9_-]{4,20}\.[A-Za-z0-9_-]{20,100}$/.test(s);
MetAgent.isDiscordSnowflake = (s) => typeof s === "string" && /^\d{17,20}$/.test(s);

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

/**
 * A wallet's LP history page (FETCH_WALLET_LP reply), built by src/bg/wallet.js.
 *
 * @typedef {Object} WalletLpReply
 * @property {boolean} success
 * @property {string} [error]            when success is false
 * @property {number} page               1-based
 * @property {LpPosition[]} positions    at most 5 (bg.WALLET_LP_PER_PAGE), newest event first
 * @property {boolean} hasMore           an older page may exist
 * @property {?number} lastPage          the last page once every position is loaded, else null (unknown)
 * @property {boolean} settled           the page is final; false: cut short, it may still change (ask again)
 * @property {number} pagesKnown         pages known to have positions (at least up to walletPagerReach(page) when they exist)
 * @property {string[]} failed           sources that didn't answer after their tries: "DLMM" and/or "DAMM v2"
 * @property {boolean} scanCapped        a list was cut at its cap (pool lists, DAMM v2 pages; see src/bg/wallet.js)
 * @property {number} waitMs             > 0: reading stopped for the API's rate limit; ask again after this many ms
 * @property {WalletLpSummary} summary
 *
 * @typedef {Object} LpPosition
 * @property {string} address            position account
 * @property {string} pool
 * @property {"DLMM"|"DAMM v2"} type
 * @property {string} name               "X / Y" in Meteora's token order
 * @property {{mint: string, symbol: string}} base   the non-quote side (MetAgent.baseTokenOf)
 * @property {"open"|"closed"} status
 * @property {?boolean} inRange          DLMM open positions only
 * @property {?number} createdAt         unix seconds
 * @property {?number} closedAt
 * @property {?number} holdSec           open → now, or open → close
 * @property {?number} depositUsd
 * @property {?number} depositSol        null when the API gave none (older DAMM v2 rows)
 * @property {?number} withdrawUsd
 * @property {?number} withdrawSol
 * @property {?number} feesUsd           trading fees: claimed, plus unclaimed for an open position (no farm rewards)
 * @property {?number} feesSol           the same in SOL
 * @property {?number} valueUsd          an open position's current value
 * @property {?number} valueSol
 * @property {?number} pnlUsd
 * @property {?number} pnlPct            already in percent
 * @property {?number} pnlSol            the API's own SOL PnL (SOL price at each deposit and withdrawal),
 *                                       so it can have the other sign than pnlUsd
 * @property {?number} pnlSolPct         already in percent
 * @property {?number} minPrice          DLMM: the position's price range (pool price: X in Y)
 * @property {?number} maxPrice
 * @property {?number} lowerBinId        DLMM: the range's bins (entry price, MetAgent.lpRangeFromEntry)
 * @property {?number} upperBinId
 * @property {?number} activePrice       DLMM open positions: the pool's price now
 * @property {?number} binStep
 * @property {?number} baseFeePct        DLMM, from the pool list
 * @property {string} meteoraUrl
 *
 * @typedef {Object} WalletLpSummary   the positions of the query (status, search, hidden tokens, time range) added up;
 *                                     a sum is null when a position lacks that value
 * @property {"open"|"closed"|"all"} status
 * @property {boolean} complete          every number is final; false: the sums so far (countAll reads on)
 * @property {boolean} [exact]           closed, nothing filtered: count, pnlUsd and pnlSol are the APIs' all-time totals;
 *                                       with the per-pool totals also fees and deposits (complete, wins null)
 * @property {boolean} [feesPartial]     exact fees and deposits reach back 365 days only (DLMM's list), the count further
 * @property {?{done: number, total: number}} progress   counting: closed-list pools read / listed (no search or hidden tokens)
 * @property {number} count
 * @property {?number} pnlUsd
 * @property {?number} pnlSol
 * @property {?number} depositUsd
 * @property {?number} depositSol
 * @property {?number} feesUsd
 * @property {?number} feesSol
 * @property {?number} valueUsd          open only
 * @property {?number} valueSol
 * @property {number} inRange            positions in range (DLMM open)
 * @property {number} rangeKnown         positions whose range state is known
 * @property {?number} winsUsd           positions with a gain in USD (null: not counted, the unfiltered all-time totals)
 * @property {?number} winsSol           ... in SOL
 * @property {number} emptyHidden        open positions left out because their liquidity is all withdrawn
 *                                       (value $0.00; filter.showEmpty brings them back)
 *
 * @typedef {Object} LpBins             an open DLMM position's liquidity per bin (src/bg/bins.js)
 * @property {number} lowerBinId
 * @property {number} upperBinId
 * @property {number} activeBinId         the pool's active bin now (may be outside the range)
 * @property {Array<[number, number]>} bins  per bin from lower to upper: [X part, Y part], both valued
 *                                       in the pool's Y token (raw units): only the proportions mean anything
 */
