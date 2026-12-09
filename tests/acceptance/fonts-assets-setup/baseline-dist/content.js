(() => {
  // src/shared/protocol.js
  var extApi = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  function isContextAlive() {
    try {
      return !!extApi?.runtime?.id;
    } catch {
      return false;
    }
  }
  function ask(message, { timeoutMs = 0 } = {}) {
    const reply = new Promise((resolve) => resolve(extApi.runtime.sendMessage(message)));
    if (!timeoutMs) return reply;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Request timed out. Please try again.")), timeoutMs);
    });
    return Promise.race([reply, timeout]).finally(() => clearTimeout(timer));
  }
  function tell(message) {
    ask(message).catch(() => {
    });
  }
  var MSG = Object.freeze({
    // content → background
    FETCH_POOLS: "METAGENT_FETCH_POOLS",
    // { address, addressKind, fast } → { success, data: PoolsPayload }
    FETCH_TOKEN_META: "metagent_fetch_token_meta",
    // { mint } → { success, tokenSymbol, tokenName, failed }
    PING: "METAGENT_PING",
    // keeps the service worker awake → { alive }
    GET_TAB_ID: "get_tab_id",
    // → { tabId }
    CHECK_NOW: "check_now",
    // runs the watchlist check right away
    WATCHLIST_MUTATE: "metagent_watchlist_mutate",
    // { op, ... } → { ok, list, added? }
    TEST_TELEGRAM: "test_telegram_notification",
    // { tgToken, tgChat } → { ok, error? }
    TEST_DISCORD: "metagent_test_discord",
    // { dcToken, dcUserId } → { ok, error? }
    WALLET_BALANCE: "METAGENT_WALLET_BALANCE",
    // Quick Fill: { wallet, mint } → { success, ...balance }
    POOL_INFO: "METAGENT_POOL_INFO",
    // Quick Fill: { kind, pool } → { success, data }
    FETCH_WALLET_LP: "METAGENT_FETCH_WALLET_LP",
    // { wallet, page, filter, fresh, readOn, countAll } → WalletLpReply
    FETCH_LP_STRATEGIES: "METAGENT_FETCH_LP_STRATEGIES",
    // { positions } → { success, strategies }
    FETCH_LP_BINS: "METAGENT_FETCH_LP_BINS",
    // { positions } → { success, bins }
    STATS_POOL_OPEN: "metagent_stats_pool_open",
    // {} → { ok: true }: the user opened a Meteora pool from MetAgent
    GET_STATS: "metagent_get_stats",
    // popup: { period: "7d" | "30d" | "all" } → { success, stats } (stats.scope: "account" | "local")
    ACCOUNT_GET: "metagent_account_get",
    // popup: {} → { ok, status: "ready", plan, deviceId } | { ok, status: "offline" }; signs up silently
    ACCOUNT_KEY: "metagent_account_key",
    // popup: {} → { ok, accountKey } | { ok: false }
    ACCOUNT_DEVICES: "metagent_account_devices",
    // popup: {} → { ok, devices } | { ok: false, error }
    ACCOUNT_REMOVE_DEVICE: "metagent_account_remove_device",
    // popup: { deviceId } → { ok } | { ok: false, error }
    ACCOUNT_RESTORE: "metagent_account_restore",
    // popup: { accountKey } → { ok } | { ok: false, error: "invalid_key" | "bad_key" | "offline" | "rate_limited" }
    OPEN_POPUP: "metagent_open_popup",
    // { tab: "stats" | "alerts" | "settings" | "account", section? } opens the toolbar popup there
    // background → tab
    WALLET_LP_PROGRESS: "metagent_wallet_lp_progress",
    // { wallet, done, total }
    POOLS_ENRICHED: "metagent_pools_enriched",
    // { requestedAddr, data: PoolsPayload }
    POOL_CREATED: "metagent_pool_created",
    // { mint, poolType, poolUrl } → { shown: true }
    TG_ERROR: "metagent_tg_error",
    // { error, source: "alert" } → { shown: true }
    DC_ERROR: "metagent_dc_error"
    // { error, source: "alert" } → { shown: true }
  });
  var KEYS = Object.freeze({
    watchlist: "metagent_pending_notifs",
    // local only; background is the single writer (WATCHLIST_MUTATE)
    tgToken: "metagent_tg_token",
    // Telegram: local only (moves between browsers via backup)
    tgChatId: "metagent_tg_chat_id",
    tgEnabled: "metagent_tg_enabled",
    dcToken: "metagent_dc_token",
    // Discord: local only, like Telegram
    dcUserId: "metagent_dc_user_id",
    dcEnabled: "metagent_dc_enabled",
    dcIdentified: "metagent_dc_identified",
    // background: bot ids that logged in to Gateway once
    hotkeys: "metagent_hotkeys",
    theme: "metagent_theme",
    quickfill: "metagent_quickfill",
    widgetPos: "metagent_widget_pos",
    // obsolete drag position: removed on install/update (src/background.js)
    widgetCorner: "metagent_widget_corner",
    widgetCollapsed: "metagent_widget_collapsed",
    warmCache: "metagent_warm_cache",
    // storage.session (background): mints, pairs, security & seq
    recentResults: "metagent_recent_results",
    // storage.session (background): recent scan payloads (throttled)
    lpStrategies: "metagent_lp_strategies",
    // storage.session (background): decoded LP strategies
    popupTab: "metagent_popup_tab",
    // storage.session: { tab, section } the popup opens on (OPEN_POPUP), read once
    qfToken: "metagent_qf_token",
    // meteora.ag's own sessionStorage (Quick Fill)
    stats: "metagent_stats",
    // background: local usage counters per day (src/bg/stats.js)
    statsPeriod: "metagent_stats_period",
    // popup: the Stats tab's chosen period ("7d" | "30d" | "all")
    installId: "metagent_install_id",
    // background: random ID sent to the CoinGecko proxy (src/bg/coingecko.js)
    account: "metagent_account",
    // background, storage.local only: { accountId, deviceId, deviceToken, accountKey } (src/bg/account.js)
    accountSync: "metagent_account_sync",
    // background: { deviceId, sent: { day: [scans, opens] } } last stats uploaded per UTC day
    portfolioWallets: "metagent_portfolio_wallets",
    // popup, storage.local only: [{ address, name }] wallets on the Portfolio tab
    portfolioSelected: "metagent_portfolio_selected"
    // popup: "all" or the address the Portfolio tab shows
  });
  var URL_PARAMS = Object.freeze({
    mint: "metagent_mint"
    // on Meteora's create-pool pages: the token Quick Fill enters
  });
  var POOL_TYPES = Object.freeze(["DLMM", "DAMM v2"]);
  var POOL_TYPE_BY_KEY = Object.freeze({ dlmm: "DLMM", damm: "DAMM v2" });
  var DAY_SEC = 86400;
  var SCAN_REPLY_TIMEOUT_MS = 2e4;
  var WALLET_LP_REPLY_TIMEOUT_MS = 3e4;
  var WALLET_LP_PER_PAGE = 5;
  var WALLET_LP_MAX_PAGE = 100;
  var WALLET_LP_MAX_HIDDEN = 10;
  var LP_BINS_MAX_WIDTH = 1400;
  var LP_BINS_MAX_ID = 5e5;
  var SYMBOL_RE = /^[\p{L}\p{N}._-]{1,20}$/u;
  function toFiniteNumber(v) {
    if (v == null || v === "" || typeof v === "boolean" || typeof v === "object") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function roundBaseFee(pct) {
    const n = toFiniteNumber(pct);
    return n == null ? null : Number(n.toFixed(4));
  }
  function deepEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
  }
  var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function isSameMint(a, b) {
    return typeof a === "string" && typeof b === "string" && !!a && (a === b || a.toLowerCase() === b.toLowerCase());
  }
  var TELEGRAM_KEYS = Object.freeze([KEYS.tgToken, KEYS.tgChatId, KEYS.tgEnabled]);
  function readTelegramSettings(localData) {
    const d = localData || {};
    return {
      token: typeof d[KEYS.tgToken] === "string" ? d[KEYS.tgToken] : "",
      chatId: typeof d[KEYS.tgChatId] === "string" ? d[KEYS.tgChatId] : "",
      enabled: d[KEYS.tgEnabled] !== false
    };
  }
  var DISCORD_KEYS = Object.freeze([KEYS.dcToken, KEYS.dcUserId, KEYS.dcEnabled]);
  function readDiscordSettings(localData) {
    const d = localData || {};
    return {
      token: typeof d[KEYS.dcToken] === "string" ? d[KEYS.dcToken] : "",
      userId: typeof d[KEYS.dcUserId] === "string" ? d[KEYS.dcUserId] : "",
      enabled: d[KEYS.dcEnabled] !== false
    };
  }

  // src/shared/store.js
  var call = (method, arg) => Promise.resolve().then(() => extApi.storage.local[method](arg));
  var extStorage = Object.freeze({
    get: (keys) => call("get", keys),
    set: (values) => call("set", values),
    remove: (keys) => call("remove", keys)
  });
  var NO_CHANGE = /* @__PURE__ */ Symbol.for("metagent.store.no_change");
  function createStore(key, { sanitize }) {
    let queue = Promise.resolve();
    const read = async () => sanitize((await call("get", [key]))?.[key]);
    const store2 = {
      key,
      // The stored value, sanitized. Never rejects: when storage fails it gives the default.
      async load() {
        try {
          return await read();
        } catch (e) {
          console.warn(`[MetAgent] Could not read ${key}:`, e.message);
          return sanitize(void 0);
        }
      },
      /**
       * Runs after this store's earlier updates finished, on a fresh read. mutate(current) returns
       * the new value, or changes `current` in place and returns undefined, or returns NO_CHANGE to
       * change nothing (nothing is written). Resolves the value now stored; rejects when storage
       * fails or mutate throws (later updates still run).
       */
      update(mutate2) {
        const run = queue.then(async () => {
          const current = await read();
          const next = mutate2(current);
          if (next === NO_CHANGE) return current;
          const clean = sanitize(next === void 0 ? current : next);
          await call("set", { [key]: clean });
          return clean;
        });
        queue = run.catch(() => {
        });
        return run;
      },
      // Replaces the value (queued like update)
      set(value) {
        return store2.update(() => value);
      },
      // Writes at once, without the fresh read update() waits for: for a page that is closing (the
      // toolbar popup), where a queued read would never come back. Only for a caller that holds the
      // latest stored value (kept current through watch), since nothing is merged.
      writeNow(value) {
        const clean = sanitize(value);
        return call("set", { [key]: clean }).then(() => clean);
      },
      // fn(value) after every change of this key, in any tab (this one too). Returns an unsubscribe fn.
      watch(fn) {
        const onChanged = extApi?.storage?.onChanged;
        const listener = (changes, area) => {
          if (area === "local" && changes[key]) fn(sanitize(changes[key].newValue));
        };
        onChanged?.addListener(listener);
        return () => onChanged?.removeListener?.(listener);
      }
    };
    return store2;
  }

  // src/ui/style-list.js
  var UI_STYLES = Object.freeze({
    scanner: [
      "styles/base.css",
      "styles/widget.css",
      "styles/cards/token-bar.css",
      "styles/cards/pool-card.css",
      "styles/cards/states.css",
      "styles/cards/rug.css",
      "styles/cards/emphasis.css",
      "styles/cards/wallet.css",
      "styles/filter.css",
      "styles/settings/shell.css",
      "styles/settings/forms.css",
      "styles/settings/hotkeys.css",
      "styles/settings/narrow.css",
      "styles/notifications/frame.css",
      "styles/notifications/channels.css",
      "styles/notifications/watchlist.css"
    ],
    quickfill: ["styles/base.css", "styles/quickfill.css"]
  });

  // src/shared/pools.js
  function isMeteoraDex(dexId) {
    const id = (dexId || "").toLowerCase();
    return id === "meteora" || id === "dlmm" || id === "meteora_dlmm";
  }
  function isDammV1(pair) {
    const labels = pair && pair.labels || [];
    if (labels.includes("DYN") && !labels.includes("DYN2")) return true;
    if (labels.includes("DAMM") && !labels.includes("DAMM v2") && !labels.includes("DYN2")) return true;
    if (labels.includes("Dynamic AMM") || labels.includes("DAMM v1") || labels.includes("DYN1")) return true;
    return false;
  }
  function isDlmmPro(pair) {
    const labels = pair && pair.labels || [];
    return labels.includes("DLMM Pro") || labels.includes("DLMM-Pro");
  }
  var MINTS = Object.freeze({
    WSOL: "So11111111111111111111111111111111111111112",
    USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    PYUSD: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
    USDG: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
    USDS: "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
    EURC: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr"
  });
  var QUOTE_TOKENS = [
    { mint: MINTS.WSOL, name: "Wrapped SOL", kind: "sol" },
    { mint: MINTS.USDC, name: "USDC (Circle)", kind: "usd" },
    { mint: MINTS.USDT, name: "USDT (Tether)", kind: "usd" },
    { mint: MINTS.PYUSD, name: "PYUSD (PayPal / Paxos)", kind: "usd" },
    { mint: MINTS.USDG, name: "USDG (Global Dollar / Paxos)", kind: "usd" },
    { mint: MINTS.USDS, name: "USDS (Sky)", kind: "usd" },
    { mint: MINTS.EURC, name: "EURC (Circle Euro)" },
    { mint: "jupSoLaHXQiZZTSfEWMTRRfpnygnwq8DgCvDVmgrWhD", name: "JupSOL" },
    { mint: "bSo13r4TkiE4KumL71LsHTPpL2EuBYLFx6h9HP3piy1", name: "bSOL" },
    { mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", name: "mSOL" },
    { mint: "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm", name: "INF" }
  ];
  var lowerSet = (tokens) => new Set(tokens.map((t) => t.mint.toLowerCase()));
  var TRUSTED_QUOTE_MINTS = new Set(QUOTE_TOKENS.map((t) => t.mint));
  var TRUSTED_QUOTE_MINTS_LOWER = lowerSet(QUOTE_TOKENS);
  var SOL_MINTS_LOWER = lowerSet(QUOTE_TOKENS.filter((t) => t.kind === "sol"));
  var STABLE_USD_MINTS_LOWER = lowerSet(QUOTE_TOKENS.filter((t) => t.kind === "usd"));
  function isSupportedMeteoraPair(p) {
    return !!p && p.chainId === "solana" && isMeteoraDex(p.dexId) && !isDammV1(p) && !isDlmmPro(p);
  }
  function classifyPoolType(pair) {
    if (!pair || isDammV1(pair) || isDlmmPro(pair)) return null;
    const labels = pair.labels || [];
    const dexId = (pair.dexId || "").toLowerCase();
    if (labels.includes("DLMM") || dexId === "dlmm" || dexId === "meteora_dlmm" || labels.includes("concentrated")) {
      return "DLMM";
    }
    if (labels.includes("DYN2") || labels.includes("DAMM v2") || labels.includes("CP-AMM")) {
      return "DAMM v2";
    }
    if (pair._meteoraData?.verifiedType === "DLMM" || pair._meteoraData?.isDlmm) {
      return "DLMM";
    }
    if (pair._meteoraData?.verifiedType === "DAMM v2" || pair._meteoraData?.isDammV2) {
      return "DAMM v2";
    }
    return null;
  }
  function isShownPool(p) {
    return isSupportedMeteoraPair(p) && !p._meteoraData?.isRejected && !!classifyPoolType(p);
  }
  function isTrustedQuotePool(p, tokenMint) {
    if (!p) return false;
    const target = String(tokenMint || p._tokenMint || "").toLowerCase();
    const addrA = p.baseToken?.address || "";
    const addrB = p.quoteToken?.address || "";
    const isTrusted = (addr) => !!addr && TRUSTED_QUOTE_MINTS_LOWER.has(addr.toLowerCase());
    if (target) {
      if (addrA.toLowerCase() === target) return isTrusted(addrB);
      if (addrB.toLowerCase() === target) return isTrusted(addrA);
      return isTrusted(addrB || addrA);
    }
    return isTrusted(addrB) || isTrusted(addrA);
  }
  function poolDisplayName(p, fallbackBase = "?", fallbackQuote = "?") {
    const x = p?._meteoraData?.tokenXSymbol ?? p?.token_x?.symbol;
    const y = p?._meteoraData?.tokenYSymbol ?? p?.token_y?.symbol;
    if (x && y) return `${x} / ${y}`;
    return `${p?.baseToken?.symbol || fallbackBase} / ${p?.quoteToken?.symbol || fallbackQuote}`;
  }
  function meteoraPoolUrl(type, poolAddr) {
    const addr = encodeURIComponent(poolAddr || "");
    if (type === "DLMM") return `https://app.meteora.ag/dlmm/${addr}?referral_code=9AY32DUVFD`;
    return `https://app.meteora.ag/dammv2/${addr}`;
  }
  var METEORA_POOL_URL_RE = /^https:\/\/app\.meteora\.ag\/(dlmm|dammv2)\/[1-9A-HJ-NP-Za-km-z]{32,44}\/?(?:[?#].*)?$/;
  function isMeteoraPoolUrl(url) {
    return typeof url === "string" && METEORA_POOL_URL_RE.test(url);
  }
  function meteoraCreatePoolUrl(type, mint) {
    const url = type === "DLMM" ? "https://app.meteora.ag/create/dlmm/standard" : "https://app.meteora.ag/create/dammv2/standard";
    return mint ? `${url}?${URL_PARAMS.mint}=${encodeURIComponent(mint)}` : url;
  }
  var NOTIFY_TYPE_LABELS = Object.freeze({ all: "Both", dlmm: "DLMM", damm: "DAMM v2" });
  function normalizeAlertTarget(poolType) {
    const t = String(poolType || "all").toLowerCase();
    if (t === "dlmm") return "dlmm";
    if (t === "damm" || t === "damm_v2") return "damm";
    return "all";
  }
  function getMissingPoolTypes(pools) {
    const list = pools || [];
    const missing = [];
    if (!list.some((p) => p.type === "DLMM")) missing.push("dlmm");
    if (!list.some((p) => p.type === "DAMM v2")) missing.push("damm");
    return missing;
  }
  function solUsdPriceFromPairs(pairs) {
    let bestPrice = null;
    let bestLiq = -1;
    for (const p of pairs || []) {
      let price = null;
      if (SOL_MINTS_LOWER.has((p?.quoteToken?.address || "").toLowerCase())) {
        const usd = toFiniteNumber(p.priceUsd);
        const native = toFiniteNumber(p.priceNative);
        if (usd != null && usd > 0 && native != null && native > 0) price = usd / native;
      } else if (SOL_MINTS_LOWER.has((p?.baseToken?.address || "").toLowerCase())) {
        const usd = toFiniteNumber(p.priceUsd);
        if (usd != null && usd > 0) price = usd;
      }
      if (price == null) {
        const md = p?._meteoraData;
        const quoteUsd = toFiniteNumber(md?.quoteUsd);
        if (quoteUsd != null && quoteUsd > 0 && SOL_MINTS_LOWER.has(String(md?.quoteMint || "").toLowerCase())) {
          price = quoteUsd;
        }
      }
      if (price != null) {
        const liq = Math.max(toFiniteNumber(p?._meteoraData?.tvl) ?? 0, toFiniteNumber(p?.liquidity?.usd) ?? 0);
        if (bestPrice == null || liq > bestLiq) {
          bestPrice = price;
          bestLiq = liq;
        }
      }
    }
    return bestPrice;
  }
  function tokenUsdPrice(pair, tokenMint, solPriceUsd = null) {
    const liveMeteoraPrice = toFiniteNumber(pair?._meteoraData?.poolUsdPrice);
    if (liveMeteoraPrice != null && liveMeteoraPrice > 0) {
      return liveMeteoraPrice;
    }
    const baseAddr = (pair?.baseToken?.address || "").toLowerCase();
    const quoteAddr = (pair?.quoteToken?.address || "").toLowerCase();
    const target = String(tokenMint || pair?._tokenMint || "").toLowerCase();
    const priceUsd = toFiniteNumber(pair?.priceUsd);
    const priceNative = toFiniteNumber(pair?.priceNative);
    const solUsd = toFiniteNumber(solPriceUsd);
    if (!target || baseAddr === target) {
      if (priceUsd != null && priceUsd > 0) {
        return priceUsd;
      }
      if (priceNative != null && priceNative > 0) {
        if (STABLE_USD_MINTS_LOWER.has(quoteAddr)) {
          return priceNative;
        }
        if (SOL_MINTS_LOWER.has(quoteAddr) && solUsd != null && solUsd > 0) {
          return priceNative * solUsd;
        }
      }
      return null;
    }
    if (quoteAddr === target) {
      if (priceUsd != null && priceUsd > 0 && priceNative != null && priceNative > 0) {
        return priceUsd / priceNative;
      }
    }
    return null;
  }
  function lpBinOfPrice(p, price) {
    const pos = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
    if (!p || !pos(price) || !pos(p.minPrice) || !pos(p.binStep) || !Number.isInteger(p.lowerBinId)) return null;
    const bin = p.lowerBinId + Math.round(Math.log(price / p.minPrice) / Math.log(1 + p.binStep / 1e4));
    return Number.isInteger(bin) ? bin : null;
  }
  function lpRangeFrom(p, price) {
    const ok = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
    if (!p || !ok(price) || !ok(p.minPrice) || !ok(p.maxPrice) || p.maxPrice < p.minPrice) return null;
    return { downPct: (p.minPrice / price - 1) * 100, upPct: (p.maxPrice / price - 1) * 100 };
  }
  function lpRangeFromEntry(p, entryBin) {
    const ok = (v) => typeof v === "number" && Number.isFinite(v);
    if (!p || !ok(entryBin) || !ok(p.minPrice) || !ok(p.maxPrice) || !ok(p.lowerBinId) || !ok(p.binStep)) return null;
    if (p.minPrice <= 0 || p.maxPrice < p.minPrice || p.binStep <= 0) return null;
    const entry = p.minPrice * (1 + p.binStep / 1e4) ** (entryBin - p.lowerBinId);
    if (!ok(entry) || entry <= 0) return null;
    const place = (price) => ok(price) && price > 0 && p.maxPrice > p.minPrice ? Math.min(100, Math.max(0, Math.log(price / p.minPrice) / Math.log(p.maxPrice / p.minPrice) * 100)) : null;
    return {
      entry,
      downPct: (p.minPrice / entry - 1) * 100,
      upPct: (p.maxPrice / entry - 1) * 100,
      entryPct: place(entry),
      nowPct: place(p.activePrice)
    };
  }

  // src/runtime/pool-opens.js
  function notePoolOpen(url) {
    if (isMeteoraPoolUrl(url)) tell({ type: MSG.STATS_POOL_OPEN });
  }
  function onLinkClick(e) {
    if (e.type === "auxclick" && e.button !== 1) return;
    if (e.type === "click" && e.button !== 0) return;
    for (const el of e.composedPath()) {
      if (el instanceof HTMLAnchorElement) {
        notePoolOpen(el.href);
        return;
      }
    }
  }
  function countPoolOpens(root) {
    root.addEventListener("click", onLinkClick, true);
    root.addEventListener("auxclick", onLinkClick, true);
  }

  // src/ui/shadow.js
  var HOST_TAG = "metagent-host";
  var SHEET_TIMEOUT_MS = 4e3;
  var MAX_GUARD_WRITES_PER_SEC = 20;
  var HOST_STYLE = {
    all: "initial",
    "pointer-events": "auto",
    display: "block",
    position: "fixed",
    top: "0",
    left: "0",
    width: "0",
    height: "0",
    overflow: "visible",
    "z-index": "2147483647"
  };
  var LEGACY_WINDOWS = "#metagent-widget, #metagent-qf, [id^='metagent-'][class~='metagent-modal-overlay']";
  function createShadowSingleton() {
    let host = null;
    let root = null;
    const linked = /* @__PURE__ */ new Set();
    const adopted = /* @__PURE__ */ new Map();
    let ready = Promise.resolve();
    let documentMode = false;
    let hostVisibility = null;
    let ownCss = "";
    let guardCount = 0;
    let guardWindowStart = 0;
    function writeHostStyle() {
      if (!host) return;
      host.removeAttribute("style");
      const style = hostVisibility ? { ...HOST_STYLE, visibility: hostVisibility } : HOST_STYLE;
      for (const [name, value] of Object.entries(style)) host.style.setProperty(name, value, "important");
      ownCss = host.style.cssText;
    }
    function setHostVisibility(value) {
      hostVisibility = value;
      writeHostStyle();
    }
    function guardHost() {
      if (!host) return;
      new MutationObserver(() => {
        if (!host) return;
        const needsStyle = host.style.cssText !== ownCss;
        const needsInert = host.hasAttribute("inert");
        const needsHidden = host.hasAttribute("hidden");
        if (!needsStyle && !needsInert && !needsHidden) return;
        const now = Date.now();
        if (now - guardWindowStart > 1e3) {
          guardWindowStart = now;
          guardCount = 0;
        }
        if (++guardCount > MAX_GUARD_WRITES_PER_SEC) return;
        if (needsStyle) writeHostStyle();
        if (needsInert) host.removeAttribute("inert");
        if (needsHidden) host.removeAttribute("hidden");
      }).observe(host, { attributes: true, attributeFilter: ["style", "inert", "hidden"] });
    }
    function createHost() {
      host = document.createElement(HOST_TAG);
      writeHostStyle();
      root = host.attachShadow({ mode: "open" });
      countPoolOpens(root);
      guardHost();
    }
    function adoptBundles(styles, entries) {
      if (!root || !Array.isArray(entries) || entries.length === 0) return false;
      if (typeof CSSStyleSheet !== "function" || !("adoptedStyleSheets" in root)) return false;
      const keys = [styles[0] || "base", styles.slice(1).join("|") || "extra"];
      const texts = entries.filter((t) => typeof t === "string" && t.length > 0);
      if (texts.length === 0) return false;
      try {
        let changed = false;
        for (let i = 0; i < entries.length; i++) {
          const text = entries[i];
          if (!text) continue;
          const key = keys[i] || `bundle:${i}`;
          if (adopted.has(key)) continue;
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(text);
          adopted.set(key, sheet);
          changed = true;
        }
        if (changed) {
          const baseKey = keys[0];
          const ordered = [];
          if (adopted.has(baseKey)) ordered.push(adopted.get(baseKey));
          for (const [k, sheet] of adopted) if (k !== baseKey) ordered.push(sheet);
          root.adoptedStyleSheets = ordered;
        }
        for (const file of styles) linked.add(file);
        return true;
      } catch {
        return false;
      }
    }
    function addSheets(files) {
      const shadow = root;
      if (!shadow) return;
      const missing = files.filter((file) => !linked.has(file));
      if (!missing.length) return;
      const firstWindow = [...shadow.children].find((el) => el.tagName !== "LINK");
      const loads = missing.map((file) => {
        linked.add(file);
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = extApi.runtime.getURL(file);
        const loaded = new Promise((resolve) => {
          const timer = setTimeout(resolve, SHEET_TIMEOUT_MS);
          const done = () => {
            clearTimeout(timer);
            resolve();
          };
          link.addEventListener("load", done, { once: true });
          link.addEventListener("error", () => {
            console.warn("[MetAgent] Could not load stylesheet:", file);
            done();
          }, { once: true });
        });
        shadow.insertBefore(link, firstWindow || null);
        return loaded;
      });
      setHostVisibility("hidden");
      const mine = ready = Promise.all([ready, ...loads]).then(() => {
      });
      mine.then(() => {
        if (ready === mine) setHostVisibility("visible");
      });
    }
    function shadowHost2(styles = [], bundles = null) {
      if (documentMode) return (
        /** @type {any} */
        document.body
      );
      if (!host) createHost();
      if (host && !host.isConnected) (document.body || document.documentElement).appendChild(host);
      if (styles.length && !styles.every((f) => linked.has(f))) {
        if (!adoptBundles(styles, bundles)) addSheets(styles);
      }
      return (
        /** @type {ShadowRoot} */
        root
      );
    }
    const shadowReady2 = () => ready;
    function removeStaleHosts2() {
      document.querySelectorAll(HOST_TAG).forEach((el) => {
        if (el !== host) el.remove();
      });
      document.querySelectorAll(LEGACY_WINDOWS).forEach((el) => el.remove());
    }
    function useDocumentRoot2() {
      documentMode = true;
      root = /** @type {any} */
      document;
    }
    const $2 = (id) => root?.getElementById(id) ?? null;
    const $$2 = (selector) => root ? [...root.querySelectorAll(selector)] : [];
    function activeElement2() {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    }
    const eventTarget2 = (e) => e.composedPath?.()[0] ?? e.target;
    return { shadowHost: shadowHost2, shadowReady: shadowReady2, removeStaleHosts: removeStaleHosts2, useDocumentRoot: useDocumentRoot2, $: $2, $$: $$2, activeElement: activeElement2, eventTarget: eventTarget2 };
  }
  var singleton = globalThis.__METAGENT_SHADOW__ || (globalThis.__METAGENT_SHADOW__ = createShadowSingleton());
  var { shadowHost, shadowReady, removeStaleHosts, useDocumentRoot, $, $$, activeElement, eventTarget } = singleton;

  // src/ui/style-bundles.js
  var BASE_CSS = `/* === styles/base.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent — Base stylesheet (first in both content-script entries)
   1. UI tokens: colours the windows share, defined once on every
      root window (.metagent-root) from the preset variables that
      src/theme.js sets there. With Default nothing is set and each
      token is its Default colour.
   2. Root reset: box sizing, text selection, cursors.
   3. Shared parts: the logo, the small icon button, the centred
      windows (filter, alerts, Settings: overlay, card, header,
      footer, Apply / Reset buttons, cards) and the switch.
   A window's own stylesheet may adjust a shared part only under its
   own scope (e.g. #metagent-settings-overlay .metagent-btn-fapply);
   tests/structure.test.js checks that a shared class has no
   unscoped rule anywhere else.
   ────────────────────────────────────────────────────────────── */

/* ── 1. UI tokens ── */
.metagent-root {
  --metagent-motion-window: 300ms;
  --metagent-motion-enter: 220ms;
  --metagent-motion-exit: 150ms;
  --metagent-motion-step: 40ms;
  --metagent-ui-name-text: #E4E4E7;
  --metagent-ui-addr-text: #71717A;
  --metagent-ui-field-error: #EF4444;
  --metagent-ui-text: hsl(var(--metagent-bg-h, 253.3) 39.1% 95.5%);
  --metagent-ui-muted: hsl(var(--metagent-bg-h, 250.3) 15.8% 64.1%);
  --metagent-ui-icon: hsl(var(--metagent-bg-h, 247.2) 12.1% 59.4%);
  --metagent-ui-bg: hsl(var(--metagent-bg-h, 252) 50% 7.8%);
  --metagent-ui-bg-gradient: radial-gradient(ellipse at 50% -15%, hsl(var(--metagent-bg-h, 258) 53.2% var(--metagent-bg-glow, 18.4%)) 0%, hsl(var(--metagent-bg-h, 252.9) 51.9% 10.6%) 55%, hsl(var(--metagent-bg-h, 254.1) 58.6% 5.7%) 100%);
  --metagent-ui-border: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 32%, transparent);
  --metagent-ui-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.7),
    0 14px 38px -6px rgba(0, 0, 0, 0.9),
    0 3px 10px rgba(0, 0, 0, 0.45),
    0 0 28px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
  /* The 2px coloured line along the top edge of every window */
  --metagent-ui-top-line: linear-gradient(90deg, transparent 5%, var(--metagent-secondary, #8B5CF6) 30%, var(--metagent-accent, #D946EF) 60%, var(--metagent-tertiary, #FF5A1F) 95%, transparent);
  --metagent-ui-header: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 8%, transparent);
  --metagent-ui-hover: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 15%, transparent);
  /* Main buttons (Apply, Run, Notify me) */
  --metagent-ui-primary: linear-gradient(135deg, var(--metagent-tertiary, #FF5A1F) 0%, var(--metagent-accent, #D946EF) 100%);
  --metagent-ui-line: rgba(255, 255, 255, 0.08);
  --metagent-ui-surface: rgba(255, 255, 255, 0.025);
  --metagent-ui-surface-border: rgba(255, 255, 255, 0.07);
  --metagent-ui-input-bg: rgba(0, 0, 0, 0.42);
  --metagent-ui-focus: var(--metagent-secondary-light, #38BDF8);
  --metagent-ui-soft: var(--metagent-secondary-soft, #C4B5FD);
  /* Status text (each preset has its own shade: STATUS in src/theme.js) */
  --metagent-ui-ok: var(--metagent-ok-text, #4ADE80);
  --metagent-ui-warn: var(--metagent-warn-text, #FBBF24);
  --metagent-ui-error: var(--metagent-danger-text, #FB7185);
}

/* ── 2. Root reset ── */
#metagent-widget *,
#metagent-widget *::before,
#metagent-widget *::after,
#metagent-qf *,
#metagent-qf *::before,
#metagent-qf *::after,
#metagent-settings-overlay *,
#metagent-settings-overlay *::before,
#metagent-settings-overlay *::after {
  box-sizing: border-box;
  font-family: inherit;
}
/* The filter and alerts windows: same reset, but :where() keeps it at zero specificity, so their
   class rules (monospace fields, content-box sizes) still win over it */
:where(#metagent-modal-overlay, #metagent-notifications-overlay) :where(*, *::before, *::after) {
  box-sizing: border-box;
  font-family: inherit;
}

/* Interface text is not selectable and shows the arrow cursor; only fields take a text cursor. */
#metagent-widget,
#metagent-qf,
.metagent-modal-overlay {
  -webkit-user-select: none;
  user-select: none;
  cursor: default;
}

#metagent-widget :is(input, textarea, [contenteditable="true"]),
#metagent-qf :is(input, textarea, [contenteditable="true"]),
.metagent-modal-overlay :is(input, textarea, [contenteditable="true"]) {
  -webkit-user-select: text;
  user-select: text;
}

/* Zero-specificity fallbacks: any element's own cursor rule still wins */
:where(#metagent-widget, #metagent-qf, .metagent-modal-overlay) :where(input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, [contenteditable="true"]) {
  cursor: text;
}

:where(#metagent-widget, #metagent-qf, .metagent-modal-overlay) :where(button, [role="button"]):where(:not(:disabled)) {
  cursor: pointer;
}

/* ── 3. Shared parts ── */

/* The mascot glows in its own colour, equally strong on every preset (--metagent-logo-glow, src/theme.js).
   Its size and shape come from each window (widget.css, quickfill.css). */
.metagent-logo {
  filter: drop-shadow(0 0 5px var(--metagent-logo-glow, color-mix(in srgb, #FF5A1F 35%, transparent)));
}

/* The checkbox tick (icon "tick") */
.metagent-tick-path {
  stroke: var(--metagent-tertiary-soft, #FFA066);
}

/* Small square icon button (header buttons, close buttons) */
.metagent-btn-icon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 21px;
  height: 21px;
  min-width: 21px;
  min-height: 21px;
  max-width: 21px;
  max-height: 21px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--metagent-ui-icon);
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  box-sizing: border-box;
  flex-shrink: 0;
}

.metagent-btn-icon:hover {
  background: var(--metagent-ui-hover);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 30%, transparent);
  color: var(--metagent-ui-text);
}

.metagent-btn-icon:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 1px;
}

/* Centred windows (src/ui/window.js): the overlay over the page and the card in it */
.metagent-modal-overlay {
  /* Nothing is inherited from the page inside the shadow root */
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  position: fixed;
  inset: 0;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  width: 100vw;
  height: 100vh;
  max-width: 100vw;
  max-height: 100vh;
  background: rgba(0, 0, 0, 0.52);
  display: none;
  align-items: center;
  justify-content: center;
  z-index: 2147483647;
  padding: 16px;
  margin: 0;
  box-sizing: border-box;
  animation: metagent-fade-in var(--metagent-motion-enter) ease-out both;
}

.metagent-modal-overlay.metagent-modal-open {
  display: flex;
}

/* Still on screen for its short exit (src/ui/window.js), but the page is usable again */
.metagent-modal-overlay.metagent-modal-closing {
  pointer-events: none;
  animation: metagent-fade-out var(--metagent-motion-exit) linear forwards;
}

.metagent-modal-closing .metagent-modal-card {
  animation: metagent-modal-out var(--metagent-motion-exit) ease-in forwards;
}

/* The card takes focus when a window opens (src/ui/window.js) so the keyboard starts inside it.
   It isn't a control itself, so it shows no focus ring; its buttons and fields keep theirs. */
.metagent-modal-card:focus {
  outline: none;
}

.metagent-modal-card {
  position: relative;
  margin: auto;
  background: var(--metagent-ui-bg);
  background-image: var(--metagent-ui-bg-gradient);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 38%, transparent);
  border-radius: 14px;
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 30%, transparent),
    0 24px 60px -8px rgba(0, 0, 0, 0.95),
    0 0 40px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 20%, transparent),
    0 0 80px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 8%, transparent);
  width: 340px;
  max-width: min(340px, calc(100vw - 24px));
  max-height: 66vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-sizing: border-box;
  animation: metagent-modal-pop var(--metagent-motion-window) cubic-bezier(0.16, 1, 0.3, 1) both;
}

.metagent-modal-card::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--metagent-ui-top-line);
  pointer-events: none;
}

.metagent-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 15px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: var(--metagent-ui-header);
  flex-shrink: 0;
}

.metagent-modal-title-wrap {
  display: flex;
  align-items: center;
  gap: 9px;
}

.metagent-modal-icon-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 28%, transparent);
  box-shadow: 0 0 10px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 18%, transparent);
  flex-shrink: 0;
}

.metagent-modal-icon-badge svg {
  width: 12px;
  height: 12px;
}

.metagent-modal-title {
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.2px;
  color: #FFFFFF;
  line-height: 1.2;
}

.metagent-modal-subtitle {
  font-size: 9.5px;
  color: var(--metagent-ui-muted);
  margin-top: 1.5px;
  font-weight: 400;
}

.metagent-modal-close-btn {
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.metagent-modal-close-btn svg {
  width: 8px;
  height: 8px;
}

/* A grouped panel inside a window (filter sections, Settings cards) */
.metagent-filter-card {
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 10px;
  padding: 7px 11px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
  transition: border-color 0.15s ease, background 0.15s ease, opacity 0.2s ease;
}

.metagent-filter-card.is-disabled {
  opacity: 0.38;
  pointer-events: none;
  filter: grayscale(0.65);
  user-select: none;
  cursor: not-allowed;
}

.metagent-filter-card:not(.metagent-sw-card):focus-within {
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 40%, transparent);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 3%, transparent);
}

/* The footer of every centred window: fixed height, buttons on the right */
.metagent-modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 52px;
  padding: 10px 18px 12px 18px;
  border-top: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 24%, transparent);
  background: hsl(var(--metagent-bg-h, 252.9) 53.8% 5.1%);
  flex-shrink: 0;
  box-sizing: border-box;
  position: relative;
  z-index: 10;
}

/* Secondary button (Reset, Cancel) */
.metagent-btn-freset {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 14px;
  font-size: 9.5px;
  font-weight: 600;
  color: hsl(var(--metagent-bg-h, 248.3) 18.2% 68.8%);
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  line-height: normal;
  text-align: center;
  box-sizing: border-box;
}

.metagent-btn-freset:hover {
  color: var(--metagent-tertiary-soft, #FFA066);
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 40%, transparent);
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 8%, transparent);
}

/* Main button (Apply, Save, Done) */
.metagent-btn-fapply {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  padding: 0 18px;
  font-size: 10px;
  font-weight: 700;
  color: var(--metagent-on-tertiary, #FFFFFF);
  background: var(--metagent-ui-primary);
  border: none;
  border-radius: 6px;
  cursor: pointer;
  box-shadow: 0 2px 10px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 40%, transparent);
  transition: box-shadow 0.15s ease, transform 0.15s ease, opacity 0.15s ease;
  letter-spacing: 0.25px;
  line-height: normal;
  text-align: center;
  box-sizing: border-box;
}

.metagent-btn-fapply:hover {
  box-shadow: 0 0 16px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 60%, transparent);
  transform: translateY(-1px);
}

.metagent-btn-fapply:active {
  transform: translateY(0);
}

/* On / off switch (alerts window, Settings) */
.metagent-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;
}

.metagent-switch-input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}

.metagent-switch-track {
  width: 36px;
  height: 20px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 20px;
  position: relative;
  transition: background 0.22s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.22s, box-shadow 0.22s;
}

.metagent-switch-thumb {
  position: absolute;
  top: 1.5px;
  left: 2px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #FFFFFF;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
}

.metagent-switch-input:checked + .metagent-switch-track {
  background: var(--metagent-secondary, #8B5CF6);
  border-color: var(--metagent-secondary-light, #A78BFA);
  box-shadow: 0 0 10px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 45%, transparent);
}

.metagent-switch-input:checked + .metagent-switch-track .metagent-switch-thumb {
  background: var(--metagent-on-secondary, #FFFFFF);
  transform: translateX(16px);
}

@keyframes metagent-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes metagent-modal-pop {
  from {
    opacity: 0;
    transform: scale(0.95) translateY(8px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

@keyframes metagent-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}

@keyframes metagent-fade-out {
  to { opacity: 0; }
}

@keyframes metagent-modal-out {
  to {
    opacity: 0;
    transform: scale(0.95) translateY(8px);
  }
}

/* Shared entrance. No \`to\` block: every element ends on its own style, so nothing changes once it
   has played. Moves down by default; set --metagent-rise-from to reverse it. */
@keyframes metagent-rise-in {
  from {
    opacity: 0;
    transform: translateY(var(--metagent-rise-from, -4px));
  }
}

/* Children of a .metagent-stagger container enter one after another. Put the class only on content
   drawn once per open or tab change: a container rebuilt on every edit would replay it each time.
   The sixth child onward share a delay, so a long pane still settles in about 420ms. */
.metagent-stagger > * {
  animation: metagent-rise-in var(--metagent-motion-enter) ease-out calc(var(--metagent-stagger-index, 5) * var(--metagent-motion-step)) backwards;
}

.metagent-stagger > :nth-child(1) { --metagent-stagger-index: 0; }
.metagent-stagger > :nth-child(2) { --metagent-stagger-index: 1; }
.metagent-stagger > :nth-child(3) { --metagent-stagger-index: 2; }
.metagent-stagger > :nth-child(4) { --metagent-stagger-index: 3; }
.metagent-stagger > :nth-child(5) { --metagent-stagger-index: 4; }

/* Doubled ID specificity (2,0,0) beats later modal selectors like #metagent-settings-overlay .metagent-hotkey-btn.is-recording (1,2,0) without !important */
@media (prefers-reduced-motion: reduce) {
  #metagent-modal-overlay#metagent-modal-overlay,
  #metagent-modal-overlay#metagent-modal-overlay *,
  #metagent-notifications-overlay#metagent-notifications-overlay,
  #metagent-notifications-overlay#metagent-notifications-overlay *,
  #metagent-settings-overlay#metagent-settings-overlay,
  #metagent-settings-overlay#metagent-settings-overlay * {
    animation: none;
    transition: none;
  }
}

/* ── Preset emphasis (src/theme.js EMPHASIS; unset on Default, Jungle and Crimson) ──
   Each stylesheet ends with the emphasis for its own parts; see the block in cards/emphasis.css. */
.metagent-btn-fapply {
  filter: var(--metagent-lift, none);
}

.metagent-btn-fapply:not(:focus-visible) {
  outline: var(--metagent-btn-ring, none);
  outline-offset: -1px;
}
`;
  var SCANNER_CSS = `/* === styles/widget.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent — The main window (widget)
   Frame, header, status pill, loading skeleton. The reset, the
   icon button and the colour tokens are in styles/base.css.
   ────────────────────────────────────────────────────────────── */

#metagent-widget {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  line-height: 1.35;
  -webkit-font-smoothing: antialiased;
  position: fixed;
  bottom: 0;
  right: 0;
  z-index: 2147483647;
  display: flex;
  flex-direction: column;
  width: 290px;
  max-width: 100%;
  /* Fixed height = the "no token" state (34px header + 210px body + 2px border), so the window never resizes */
  height: min(246px, calc(100vh - 30px));
  max-height: min(340px, calc(100vh - 30px));
  border-radius: 10px;
  overflow: hidden;
  background: var(--metagent-ui-bg);
  background-image: var(--metagent-ui-bg-gradient);
  border: 1px solid var(--metagent-ui-border);
  box-shadow: var(--metagent-ui-shadow);
  font-size: 10.5px;
  color: var(--metagent-ui-text);
  transition: box-shadow 0.25s ease, border-color 0.25s ease;
  animation: metagent-slide-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) both;
}

/* Corner from Settings (src/widget/position.js). Bottom right is the rule above. The anchored edge
   stays put when the height changes, so collapsing folds toward it: up at the top, down at the bottom. */
#metagent-widget[data-corner^="top"] {
  top: 0;
  bottom: auto;
  --metagent-slide-from: -14px;
}

#metagent-widget[data-corner$="left"] {
  left: 0;
  right: auto;
}

#metagent-widget.metagent-is-collapsed {
  height: 34px;
  min-height: 34px;
  max-height: 34px;
}

#metagent-widget::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--metagent-ui-top-line);
  pointer-events: none;
  z-index: 30;
}


@keyframes metagent-slide-in {
  from {
    opacity: 0;
    /* Slides in from the edge it is anchored to */
    transform: translateY(var(--metagent-slide-from, 14px)) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

/* ── Header ──────────────────────────────────────────────────── */

.metagent-header {
  position: relative;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 34px;
  min-height: 34px;
  max-height: 34px;
  padding: 0 10px;
  background: var(--metagent-ui-header);
  border-bottom: 1px solid var(--metagent-ui-line);
  user-select: none;
  box-sizing: border-box;
  overflow: hidden;
  white-space: nowrap;
  flex-shrink: 0;
}

.metagent-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  pointer-events: none;
  flex-shrink: 0;
}

:where(#metagent-widget) .metagent-logo {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  object-fit: contain;
  flex-shrink: 0;
}

.metagent-title {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.2px;
  background: linear-gradient(95deg, var(--metagent-secondary, #8B5CF6) 0%, var(--metagent-accent, #D946EF) 45%, var(--metagent-tertiary, #FF5A1F) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.metagent-header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  flex-wrap: nowrap;
}

.metagent-status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 17px;
  min-height: 17px;
  max-height: 17px;
  line-height: 1;
  font-size: 7.5px;
  font-weight: 600;
  letter-spacing: 0.25px;
  text-transform: uppercase;
  padding: 0 5px;
  border-radius: 3.5px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid transparent;
  color: var(--metagent-ui-icon);
  box-sizing: border-box;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 66px;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  flex-shrink: 1;
}

.metagent-status-loading {
  min-width: 46px;
}

.metagent-status-success {
  color: var(--metagent-ok, #10B981);
  background: color-mix(in srgb, var(--metagent-ok, #10B981) 10%, transparent);
  border-color: color-mix(in srgb, var(--metagent-ok, #10B981) 25%, transparent);
}

.metagent-status-error {
  color: var(--metagent-danger, #F43F5E);
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 10%, transparent);
  border-color: color-mix(in srgb, var(--metagent-danger, #F43F5E) 25%, transparent);
}

.metagent-status-idle {
  color: var(--metagent-ui-icon);
  background: rgba(255, 255, 255, 0.04);
  border-color: transparent;
}

.metagent-filter-dot {
  display: none; /* toggled by syncFilterDot */
  position: absolute;
  top: 2px;
  right: 2px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--metagent-tertiary, #FF5A1F);
  box-shadow: 0 0 5px var(--metagent-tertiary, #FF5A1F);
}

/* ── Body ────────────────────────────────────────────────────── */

.metagent-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
  position: relative;
  box-sizing: border-box;
  flex: 1 1 auto;
}

/* ── Loading ─────────────────────────────────────────────────── */

.metagent-loading {
  display: none; /* toggled by showLoading */
  flex-direction: column;
  justify-content: flex-start;
  flex: 1 1 auto;
  min-height: min(200px, calc(100vh - 64px));
  gap: 4px;
  padding: 6px;
  box-sizing: border-box;
  width: 100%;
  position: relative;
  overflow: hidden;
}

/* One slow band crossing the whole window, left to right */
.metagent-loading::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(100deg, transparent 25%, color-mix(in srgb, var(--metagent-glow, #8B5CF6) 16%, transparent) 50%, transparent 75%);
  transform: translateX(-100%);
  animation: metagent-sweep 2.8s linear infinite;
  animation-delay: -1s; /* the band is already a fifth of the way across when the skeleton appears */
}

@keyframes metagent-sweep {
  to { transform: translateX(100%); }
}

/* Placeholders for the token bar and the Notify / Create buttons */
.metagent-skel-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  padding: 4.5px 7px;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 5%, transparent);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 6px;
  box-sizing: border-box;
  flex-shrink: 0;
}

/* Pinned over the second card, like the real bottom bar over a longer pool list */
.metagent-skel-footer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 6px;
  box-sizing: border-box;
  background: hsl(var(--metagent-bg-h, 253.3) 56.3% 6.3%);
  box-shadow: 0 -8px 10px -2px hsl(var(--metagent-bg-h, 253.3) 56.3% 6.3% / 0.95);
}

/* Placeholder cards that mirror the real pool cards, so nothing jumps when data arrives */
.metagent-skel-card {
  padding: 5px 6px 6px;
  border-radius: 7px;
  background: hsl(var(--metagent-bg-h, 253) 46.9% 9.6% / 0.72);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 18%, transparent);
  box-sizing: border-box;
}

.metagent-skel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.metagent-skel-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2.5px;
}

.metagent-skel {
  display: block;
  border-radius: 4.5px;
}

/* A single box or the status pill waiting for its value */
.metagent-skel,
.metagent-status-loading {
  background: linear-gradient(100deg, rgba(255, 255, 255, 0.04) 30%, color-mix(in srgb, var(--metagent-glow, #8B5CF6) 22%, transparent) 50%, rgba(255, 255, 255, 0.04) 70%);
  background-size: 250% 100%;
  animation: metagent-shimmer 2.8s linear infinite;
}

/* The full skeleton has one band across it (above), so its parts stay still */
.metagent-loading .metagent-skel {
  background: rgba(255, 255, 255, 0.05);
  animation: none;
}

.metagent-skel-symbol { width: 120px; height: 12px; }
.metagent-skel-chips { width: 130px; height: 13.4px; }
.metagent-skel-action { height: 26px; border-radius: 6px; }

.metagent-skel-title { width: 90px; height: 12px; }
.metagent-skel-btn { width: 56px; height: 22px; border-radius: 7px; }
.metagent-skel-tile { height: 26px; }

@keyframes metagent-shimmer {
  from { background-position: 150% 0; }
  to { background-position: -50% 0; }
}

@media (prefers-reduced-motion: reduce) {
  #metagent-widget { animation: none; }
  #metagent-widget .metagent-quick-trade,
  #metagent-widget .metagent-quick-trade svg { transition: none; }
  .metagent-skel,
  .metagent-status-loading { animation: none; }
  .metagent-loading::after { display: none; }
}

/* === styles/cards/token-bar.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool Cards & Metrics Stylesheet
   Token bar, pool card layout, 4x2 bento metric tiles grid,
   price dislocation alerts, badges, and quick trade CTA
   Scaled compact (~25% smaller) while maintaining clean,
   consistent distance and proportional breathing room
   ────────────────────────────────────────────────────────────── */

/* ── Token Bar & Filter Sub-Strip ────────────────────────────── */

#metagent-widget .metagent-token-bar {
  position: relative;
  z-index: 15;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  padding: 4.5px 7px;
  margin: 0 0 4px 0;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 5%, transparent);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 6px;
  box-sizing: border-box;
  flex-shrink: 0;
}

#metagent-widget .metagent-token-addr {
  background: transparent;
  border: none;
  padding: 0;
  text-align: left;
  font-size: 8px;
  font-family: "SF Mono", "Fira Code", monospace;
  color: hsl(var(--metagent-bg-h, 248.2) 16.4% 73.7%);
  display: inline-flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 3px;
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  white-space: nowrap;
  line-height: 1.2;
  cursor: pointer;
  transition: color 0.15s ease;
  user-select: none;
}

#metagent-widget .metagent-token-addr:focus-visible {
  outline: 2px solid var(--metagent-secondary-light, #A78BFA);
  outline-offset: 2px;
  border-radius: 3px;
}

#metagent-widget .metagent-token-addr-label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

#metagent-widget .metagent-token-addr-label strong {
  display: inline-block;
  max-width: 58px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--metagent-ui-text);
  font-weight: 700;
}

#metagent-widget .metagent-token-copy-icon {
  flex-shrink: 0;
  opacity: 0.6;
}

#metagent-widget .metagent-token-addr:hover {
  color: var(--metagent-tertiary-soft, #FFA066);
}

#metagent-widget .metagent-token-bar-right {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 3.5px;
  flex-shrink: 0;
}

#metagent-widget .metagent-market-ref {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 7px;
  line-height: 1.2;
  color: var(--metagent-ui-icon);
  background: rgba(255, 255, 255, 0.04);
  padding: 1.5px 4px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  white-space: nowrap;
}

#metagent-widget .metagent-market-ref strong {
  color: hsl(var(--metagent-bg-h, 250.6) 32.1% 89.6%);
}

#metagent-widget .metagent-pool-count {
  display: inline-flex;
  align-items: center;
  font-size: 7px;
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: 0.2px;
  text-transform: uppercase;
  color: #94A3B8;
  padding: 1.5px 4px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  white-space: nowrap;
}


/* ── Data credit (CoinGecko attribution, below the pool list) ── */

#metagent-widget .metagent-data-credit {
  margin: 4px 0 0;
  padding: 0 2px;
  font-size: 8px;
  line-height: 1.4;
  text-align: center;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-data-credit a {
  color: var(--metagent-ui-soft);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 1.5px;
}

#metagent-widget .metagent-data-credit a:hover {
  color: var(--metagent-ui-text);
}

#metagent-widget .metagent-data-credit a:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 2px;
  border-radius: 2px;
}

/* === styles/cards/pool-card.css === */
/* MetAgent — Pool cards: content area, card, metric tiles */

/* ── Pools Content Container ─────────────────────────────────── */

#metagent-widget .metagent-content {
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
  max-height: calc(min(340px, 100vh - 30px) - 34px);
  padding: 6px;
  margin: 0;
  /* Scrolls by wheel, trackpad and keys; no visible bar */
  scrollbar-width: none;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}

#metagent-widget .metagent-content::-webkit-scrollbar {
  display: none;
}

/* ── Harmonized Pool Card (Compact, Proportional Spacing) ────────── */

#metagent-widget .metagent-pool-card {
  position: relative;
  z-index: 1;
  margin: 0 0 4px 0;
  padding: 5px 6px 6px 6px;
  border-radius: 7px;
  /* Always lit (surface, glow outline, shadow); there is no hover change */
  background: hsl(var(--metagent-bg-h, 253.5) 47.7% 12.7% / 0.88);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 38%, transparent);
  box-shadow:
    0 5px 18px rgba(0, 0, 0, 0.5),
    0 0 16px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
  box-sizing: border-box;
  flex-shrink: 0;
}

#metagent-widget .metagent-pool-card:last-child {
  margin-bottom: 0;
}

/* Top pool: same surface as every card, only the outline marks it.
   Above its neighbours so the next card doesn't cover its glow. */
#metagent-widget .metagent-pool-top {
  z-index: 2;
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 60%, transparent);
  /* Stronger glow in the top colour so it stands out from the other lit cards */
  box-shadow:
    0 5px 18px rgba(0, 0, 0, 0.5),
    0 0 18px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 24%, transparent);
}

/* ── Card Header (Title, Type, Top Badge, Quick Trade) ─── */

#metagent-widget .metagent-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin: 0 0 4px 0;
  padding: 0;
  min-height: 20px;
  box-sizing: border-box;
}

#metagent-widget .metagent-head-left {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
}

#metagent-widget .metagent-head-title-row {
  display: flex;
  align-items: center;
  gap: 4.5px;
  min-width: 0;
}

#metagent-widget .metagent-pool-name {
  font-size: 10.5px;
  font-weight: 700;
  color: #FFFFFF;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 120px;
  letter-spacing: 0.1px;
  line-height: 1.15;
}

#metagent-widget .metagent-type-badge {
  font-size: 6.5px;
  font-weight: 700;
  letter-spacing: 0.25px;
  text-transform: uppercase;
  padding: 1px 3.5px;
  border-radius: 2.5px;
  line-height: 1;
  flex-shrink: 0;
}

#metagent-widget .metagent-badge-dlmm {
  color: var(--metagent-dlmm-text, var(--metagent-secondary-soft, #C4B5FD));
  background: color-mix(in srgb, var(--metagent-dlmm, var(--metagent-secondary, #8B5CF6)) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-dlmm, var(--metagent-secondary, #8B5CF6)) 32%, transparent);
}

#metagent-widget .metagent-badge-damm-v2 {
  color: var(--metagent-damm-text, #7DD3FC);
  background: color-mix(in srgb, var(--metagent-damm, #38BDF8) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-damm, #38BDF8) 28%, transparent);
}

#metagent-widget .metagent-top-badge {
  font-size: 6px;
  font-weight: 800;
  letter-spacing: 0.35px;
  text-transform: uppercase;
  color: var(--metagent-top-text, #FFA066);
  background: color-mix(in srgb, var(--metagent-top, #FF5A1F) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-top, #FF5A1F) 35%, transparent);
  padding: 1px 3.5px;
  border-radius: 2.5px;
  line-height: 1;
  flex-shrink: 0;
}

#metagent-widget .metagent-blacklisted-badge {
  font-size: 6px;
  font-weight: 800;
  letter-spacing: 0.35px;
  text-transform: uppercase;
  color: var(--metagent-danger-text, #FDA4AF);
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 45%, transparent);
  padding: 1px 3.5px;
  border-radius: 2.5px;
  line-height: 1;
  flex-shrink: 0;
}

/* ── Trade Pill Button (Elevated Stacking, Compact Sizing) ──────── */

#metagent-widget .metagent-head-right {
  position: relative;
  z-index: 5;
  display: flex;
  align-items: center;
  flex-shrink: 0;
}

/* Trade button: rounded-rect pill with an arrow chip, same orange→magenta gradient */
#metagent-widget .metagent-quick-trade {
  position: relative;
  z-index: 6;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 22px;
  min-width: 56px;
  padding: 0 4px 0 10px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.3px;
  color: var(--metagent-on-tertiary, #FFFFFF);
  background: var(--metagent-ui-primary);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 7px;
  text-decoration: none;
  cursor: pointer;
  transition: transform 0.14s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.18s ease, filter 0.18s ease, border-color 0.18s ease;
  line-height: normal;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.25),
    0 2px 6px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 28%, transparent);
  flex-shrink: 0;
  box-sizing: border-box;
  outline: none;
}

#metagent-widget .metagent-quick-trade svg {
  box-sizing: content-box;
  padding: 3px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.2);
  transition: transform 0.18s ease, background 0.18s ease;
}

#metagent-widget .metagent-quick-trade:hover {
  z-index: 10;
  filter: brightness(1.1) saturate(1.05);
  border-color: rgba(255, 255, 255, 0.45);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.3),
    0 0 12px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 45%, transparent),
    0 3px 8px rgba(0, 0, 0, 0.4);
  transform: translateY(-1px);
  color: var(--metagent-on-tertiary, #FFFFFF);
}

#metagent-widget .metagent-quick-trade:hover svg {
  transform: translate(1px, -1px);
  background: rgba(255, 255, 255, 0.3);
}

#metagent-widget .metagent-quick-trade:active {
  filter: brightness(0.95);
  transform: translateY(0) scale(0.96);
  box-shadow:
    inset 0 1px 2px rgba(0, 0, 0, 0.25),
    0 1px 3px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 25%, transparent);
}

#metagent-widget .metagent-quick-trade:focus-visible {
  border-color: #FFFFFF;
  box-shadow:
    0 0 0 2px var(--metagent-ui-bg),
    0 0 0 4px var(--metagent-tertiary-soft, #FFA066);
}

/* ── Price Dislocation Warning Banner ────────────────────────────── */

#metagent-widget .metagent-warning-banner {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2.5px 5.5px;
  border-radius: 4px;
  margin: 0 0 4px 0;
  font-size: 7.5px;
  font-weight: 600;
  box-sizing: border-box;
}

/* Level 2 (critical, > PRICE_GAP_CRITICAL_PCT): soft rose tint, same shape as the warning level */
#metagent-widget .metagent-warning-severe {
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 28%, transparent);
  color: var(--metagent-danger-text, #FDA4AF);
}

/* Level 1 (warning, > PRICE_GAP_WARN_PCT): soft amber */
#metagent-widget .metagent-warning-mild {
  background: color-mix(in srgb, var(--metagent-warn, #F59E0B) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-warn, #F59E0B) 28%, transparent);
  color: var(--metagent-warn-text, #FCD34D);
}

#metagent-widget .metagent-warning-level {
  padding: 0 4px;
  border-radius: 3px;
  font-size: 7px;
  font-weight: 800;
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

#metagent-widget .metagent-warning-mild .metagent-warning-level {
  background: color-mix(in srgb, var(--metagent-warn, #F59E0B) 22%, transparent);
}

#metagent-widget .metagent-warning-severe .metagent-warning-level {
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 20%, transparent);
}

/* ── Bento Metric Tiles: 4x2 Grid (Compact, Proportional Spacing) ── */

#metagent-widget .metagent-bento-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2.5px;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

#metagent-widget .metagent-tile {
  display: flex;
  flex-direction: column;
  gap: 1.5px;
  padding: 2.5px 4.5px;
  margin: 0;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 4.5px;
  box-sizing: border-box;
  min-width: 0;
  user-select: none;
}

/* Data tiles are static: no hover effect */

#metagent-widget .metagent-tile-yield {
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 3.5%, transparent);
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 18%, transparent);
}

#metagent-widget .metagent-tile-binstep {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 3.5%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 18%, transparent);
}

#metagent-widget .metagent-tile-warning-severe {
  background: linear-gradient(145deg, color-mix(in srgb, var(--metagent-danger, #F43F5E) 28%, transparent) 0%, color-mix(in srgb, var(--metagent-danger-deep, #E11D48) 14%, transparent) 100%);
  border-color: color-mix(in srgb, var(--metagent-danger-text, #FB7185) 85%, transparent);
  box-shadow:
    0 0 10px color-mix(in srgb, var(--metagent-danger, #F43F5E) 28%, transparent),
    inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

#metagent-widget .metagent-tile-warning-severe .metagent-tile-lbl {
  color: var(--metagent-danger-text, #FDA4AF);
}

#metagent-widget .metagent-tile-warning-mild {
  background: linear-gradient(145deg, color-mix(in srgb, var(--metagent-warn, #F59E0B) 22%, transparent) 0%, color-mix(in srgb, var(--metagent-warn-deep, #D97706) 10%, transparent) 100%);
  border-color: color-mix(in srgb, var(--metagent-warn-text, #FBBF24) 72%, transparent);
  box-shadow:
    0 0 8px color-mix(in srgb, var(--metagent-warn, #F59E0B) 22%, transparent),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

#metagent-widget .metagent-tile-warning-mild .metagent-tile-lbl {
  color: var(--metagent-warn-text, #FDE68A);
}

#metagent-widget .metagent-tile-lbl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
}

#metagent-widget .metagent-tile-warn-icon {
  flex-shrink: 0;
}

#metagent-widget .metagent-tile-lbl {
  font-size: 6px;
  font-weight: 700;
  color: var(--metagent-ui-icon);
  letter-spacing: 0.2px;
  text-transform: uppercase;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.1;
}

#metagent-widget .metagent-tile-val {
  font-size: 9.5px;
  font-weight: 700;
  color: #FFFFFF;
  letter-spacing: -0.1px;
  line-height: 1.15;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

/* A value still on its way: as tall as the text line, so the box doesn't move when it arrives */
#metagent-widget .metagent-skel-val {
  width: 70%;
  height: 1.15em;
  border-radius: 2px;
}

#metagent-widget .metagent-yield-color {
  color: var(--metagent-tertiary-soft, #FFA066);
  font-weight: 800;
}

#metagent-widget .metagent-fees-color {
  color: var(--metagent-ok-text, #34D399);
  font-weight: 800;
}

#metagent-widget .metagent-bin-color {
  color: var(--metagent-secondary-soft, #C4B5FD);
  font-weight: 800;
}

#metagent-widget .metagent-green {
  color: var(--metagent-ok, #10B981);
}

#metagent-widget .metagent-red {
  color: var(--metagent-danger, #F43F5E);
}

#metagent-widget .metagent-gap-severe-text {
  color: var(--metagent-danger-text, #FFE4E6);
  font-weight: 800;
  text-shadow: 0 0 8px color-mix(in srgb, var(--metagent-danger, #F43F5E) 45%, transparent);
}

#metagent-widget .metagent-gap-mild-text {
  color: var(--metagent-warn-text, #FDE047);
  font-weight: 800;
}


/* === styles/cards/states.css === */
/* MetAgent — Pool cards: empty and error views, no-pools and notify cards */

/* ── Empty & Error States ────────────────────────────────────── */

#metagent-widget .metagent-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1 1 auto;
  min-height: 200px;
  padding: 16px 12px;
  text-align: center;
  gap: 6px;
  box-sizing: border-box;
}

#metagent-widget .metagent-no-pools-view {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: 6px;
  width: 100%;
  min-height: 0;
  box-sizing: border-box;
}

#metagent-widget .metagent-no-pools-view .metagent-token-bar,
#metagent-widget .metagent-no-pools-view .metagent-rug-drawer,
#metagent-widget .metagent-no-pools-view .metagent-token-rug-banner {
  margin: 0;
  border-radius: 6px;
}

#metagent-widget .metagent-no-pools-view .metagent-token-rug-banner {
  padding: 4px 7px;
}

#metagent-widget .metagent-no-pools-view .metagent-token-addr-label strong {
  max-width: 96px;
}

#metagent-widget .metagent-empty-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  flex: 1 1 auto;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 7px;
  background: hsl(var(--metagent-bg-h, 253) 46.9% 9.6% / 0.72);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 20%, transparent);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
  text-align: center;
  box-sizing: border-box;
}

#metagent-widget .metagent-empty-card .metagent-empty-title {
  margin: 0;
  text-align: left;
  font-size: 12px;
  line-height: 1.25;
  letter-spacing: -0.1px;
}

/* ── No-pools card ─────────────────────────────────────────────
   One button look for the whole card (26px, 1px border, 10px/600 text, neutral fill).
   The type choices and Notify form one joined block (shared borders, outer corners rounded);
   the selected type gets a purple tint, a scheduled alert turns green.
   Dots mark the pool type: DLMM violet, DAMM v2 sky blue, Both half/half. */

#metagent-widget .metagent-notify-card.metagent-notify-card-embedded {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 0;
  gap: 0;
  box-sizing: border-box;
}

/* Pool view, one pool type missing: [Notify me] [Create] pinned to the bottom of the scroll area.
   Solid background (widget gradient's bottom color) so pool cards scroll underneath. */
#metagent-widget .metagent-missing-pool-bar {
  position: sticky;
  bottom: -6px;
  z-index: 4;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  flex-shrink: 0;
  margin: auto -6px -6px; /* auto: sits at the bottom even when the list is short */
  padding: 6px;
  background: hsl(var(--metagent-bg-h, 253.3) 56.3% 6.3%);
  box-shadow: 0 -8px 10px -2px hsl(var(--metagent-bg-h, 253.3) 56.3% 6.3% / 0.95);
}

#metagent-widget .metagent-missing-pool-bar .metagent-notify-card.metagent-notify-card-embedded .metagent-notify-btn {
  margin-top: 0;
  border-radius: 6px;
}

#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  align-items: center;
  gap: 0;
  width: 100%;
  padding: 0;
  background: none;
  border: none;
  border-radius: 0;
}

#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills .metagent-type-pill,
#metagent-widget .metagent-notify-card.metagent-notify-card-embedded .metagent-notify-btn,
#metagent-widget .metagent-create-pool-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  box-shadow: none;
  color: hsl(var(--metagent-bg-h, 251.4) 25.3% 83.7%);
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  box-sizing: border-box;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

#metagent-widget .metagent-notify-card.metagent-notify-card-embedded .metagent-notify-btn svg {
  margin-right: 0;
}

/* Joined block: borders overlap by 1px, only the block's outer corners are rounded */
#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills .metagent-type-pill {
  border-radius: 0;
}

#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills .metagent-type-pill + .metagent-type-pill {
  margin-left: -1px;
}

#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills .metagent-type-pill:first-child {
  border-top-left-radius: 6px;
}

#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills .metagent-type-pill:last-child {
  border-top-right-radius: 6px;
}

#metagent-widget .metagent-notify-card.metagent-notify-card-embedded .metagent-notify-btn {
  width: 100%;
  margin-top: -1px;
  border-radius: 0 0 6px 6px;
}

#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills .metagent-type-pill:hover:not(.active),
#metagent-widget .metagent-notify-card.metagent-notify-card-embedded .metagent-notify-btn:not(.is-scheduled):hover,
#metagent-widget .metagent-create-pool-btn:hover {
  z-index: 1;
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(255, 255, 255, 0.18);
  color: #FFFFFF;
}

#metagent-widget .metagent-notify-card-embedded .metagent-notify-pills .metagent-type-pill.active {
  z-index: 2;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 18%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 60%, transparent);
  box-shadow: none;
  color: #FFFFFF;
}

#metagent-widget .metagent-notify-card.metagent-notify-card-embedded .metagent-notify-btn.is-scheduled {
  background: color-mix(in srgb, var(--metagent-ok, #10B981) 12%, transparent);
  border-color: color-mix(in srgb, var(--metagent-ok, #10B981) 40%, transparent);
  color: var(--metagent-ok-text, #34D399);
}

#metagent-widget .metagent-notify-card.metagent-notify-card-embedded .metagent-notify-btn.is-scheduled:hover {
  z-index: 1;
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 14%, transparent);
  border-color: color-mix(in srgb, var(--metagent-danger, #F43F5E) 45%, transparent);
  color: var(--metagent-danger-text, #FDA4AF);
}

#metagent-widget .metagent-notify-card-embedded .metagent-type-pill::before,
#metagent-widget .metagent-create-pool-btn::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
  background: linear-gradient(90deg, var(--metagent-dlmm, #8B5CF6) 50%, var(--metagent-damm, #38BDF8) 50%);
}

#metagent-widget .metagent-notify-card-embedded .metagent-type-pill[data-type="dlmm"]::before,
#metagent-widget .metagent-create-pool-btn[data-type="dlmm"]::before {
  background: var(--metagent-dlmm, #8B5CF6);
}

#metagent-widget .metagent-notify-card-embedded .metagent-type-pill[data-type="damm"]::before,
#metagent-widget .metagent-create-pool-btn[data-type="damm"]::before {
  background: var(--metagent-damm, #38BDF8);
}

#metagent-widget .metagent-create-pool-links {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 6px;
  width: 100%;
  margin-top: 3px;
}

#metagent-widget .metagent-notify-card-embedded .metagent-type-pill:focus-visible,
#metagent-widget .metagent-notify-card-embedded .metagent-notify-btn:focus-visible,
#metagent-widget .metagent-create-pool-btn:focus-visible {
  z-index: 3;
  outline: 2px solid var(--metagent-secondary-light, #A78BFA);
  outline-offset: 1px;
}

#metagent-widget .metagent-empty-icon {
  margin-bottom: 4px;
  color: #5c5c5c;
  opacity: 0.7;
}

#metagent-widget .metagent-empty-title {
  font-size: 12.5px;
  font-weight: 700;
  color: #FFFFFF;
}

#metagent-widget .metagent-empty-title-error {
  color: var(--metagent-danger, #F43F5E);
}

.metagent-notify-btn-icon {
  margin-right: 5px;
  flex-shrink: 0;
}

#metagent-widget .metagent-empty-sub {
  font-size: 9.5px;
  color: var(--metagent-ui-icon);
  font-family: "SF Mono", "Fira Code", monospace;
  margin-bottom: 6px;
}

#metagent-widget .metagent-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 5px 12px;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 15%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent);
  border-radius: 6px;
  color: var(--metagent-tertiary-soft, #FFA066);
  font-size: 10px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

#metagent-widget .metagent-action-btn:hover {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 50%, transparent);
  color: #FFFFFF;
}


/* === styles/cards/rug.css === */
/* MetAgent — Pool cards: rug pill, drawer and gate */

/* ── Anti-Rug Safety Pill, Breakdown Drawer & Protective Gate ─── */

#metagent-widget .metagent-rug-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 1.5px 4.5px;
  border-radius: 3px;
  font-size: 6.5px;
  font-weight: 800;
  letter-spacing: 0.2px;
  text-transform: uppercase;
  line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: filter 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  user-select: none;
}

#metagent-widget .metagent-rug-pill:hover {
  filter: brightness(1.15);
}

#metagent-widget .metagent-rug-safe {
  color: var(--metagent-ok-text, #34D399);
  background: color-mix(in srgb, var(--metagent-ok, #10B981) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-ok, #10B981) 32%, transparent);
}

/* On-chain checks couldn't run: neutral, dashed (not a result), still opens the drawer */
#metagent-widget .metagent-rug-unknown {
  color: var(--metagent-ui-muted);
  background: var(--metagent-ui-surface);
  border: 1px dashed var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-rug-caution {
  color: var(--metagent-warn-text, #FCD34D);
  background: color-mix(in srgb, var(--metagent-warn, #F59E0B) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-warn, #F59E0B) 36%, transparent);
}

#metagent-widget .metagent-rug-danger {
  color: var(--metagent-danger-text, #FDA4AF);
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 50%, transparent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--metagent-danger, #F43F5E) 22%, transparent);
}

#metagent-widget .metagent-rug-open {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.28);
}

#metagent-widget .metagent-rug-drawer {
  margin: 0 0 4px 0;
  padding: 5px 6px;
  border-radius: 6px;
  background: hsl(var(--metagent-bg-h, 252) 50% 7.8% / 0.92);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 24%, transparent);
  display: flex;
  flex-direction: column;
  gap: 4px;
  box-sizing: border-box;
  flex-shrink: 0;
}

#metagent-widget .metagent-rug-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 2.5px;
  margin: 0;
  padding: 0;
}

/* Which drawer values come from CoinGecko (Beta), with its credit link */
#metagent-widget .metagent-rug-source {
  margin: 0;
  font-size: 7px;
  line-height: 1.3;
  text-align: right;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-rug-source a {
  color: var(--metagent-ui-soft);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 1.5px;
}

#metagent-widget .metagent-rug-source a:hover {
  color: var(--metagent-ui-text);
}

#metagent-widget .metagent-rug-source a:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 2px;
  border-radius: 2px;
}

#metagent-widget .metagent-rug-notes {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 2px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

#metagent-widget .metagent-rug-note {
  font-size: 7.5px;
  line-height: 1.25;
  text-align: left;
}

#metagent-widget .metagent-rug-note-danger {
  color: var(--metagent-danger-text, #FDA4AF);
  font-weight: 600;
}

#metagent-widget .metagent-rug-note-caution {
  color: var(--metagent-warn-text, #FCD34D);
}

#metagent-widget .metagent-rug-note-info {
  color: #94A3B8;
}

/* Option B Protective Warning Gate */
#metagent-widget .metagent-rug-gate {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0 0 2px 0;
  padding: 11px 10px;
  border-radius: 8px;
  background: linear-gradient(155deg, color-mix(in srgb, var(--metagent-danger, #F43F5E) 13%, transparent) 0%, hsl(var(--metagent-bg-h, 253) 46.9% 9.6% / 0.95) 100%);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 45%, transparent);
  box-shadow:
    0 4px 16px rgba(0, 0, 0, 0.42),
    0 0 18px color-mix(in srgb, var(--metagent-danger, #F43F5E) 10%, transparent);
  box-sizing: border-box;
  flex-shrink: 0;
}

#metagent-widget .metagent-rug-gate-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

#metagent-widget .metagent-rug-gate-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 30%, transparent);
  flex-shrink: 0;
}

#metagent-widget .metagent-rug-gate-titles {
  display: flex;
  flex-direction: column;
  gap: 1.5px;
  min-width: 0;
}

#metagent-widget .metagent-rug-gate-title {
  margin: 0;
  font-size: 11px;
  font-weight: 800;
  color: var(--metagent-danger-text, #FFE4E6);
  letter-spacing: 0.15px;
  line-height: 1.2;
}

#metagent-widget .metagent-rug-gate-sub {
  margin: 0;
  font-size: 8px;
  color: var(--metagent-danger-text, #FDA4AF);
  opacity: 0.9;
  line-height: 1.2;
}

#metagent-widget .metagent-rug-gate-list {
  list-style: none;
  margin: 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.32);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 20%, transparent);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

#metagent-widget .metagent-rug-gate-flag {
  position: relative;
  padding-left: 10px;
  font-size: 8.5px;
  line-height: 1.3;
  text-align: left;
}

#metagent-widget .metagent-rug-gate-flag::before {
  content: "•";
  position: absolute;
  left: 1px;
  top: 0;
  font-weight: 800;
}

#metagent-widget .metagent-rug-gate-hard {
  color: var(--metagent-danger-text, #FECDD3);
  font-weight: 600;
}

#metagent-widget .metagent-rug-gate-hard::before {
  color: var(--metagent-danger, #F43F5E);
}

#metagent-widget .metagent-rug-gate-caution {
  color: var(--metagent-warn-text, #FDE68A);
}

#metagent-widget .metagent-rug-gate-caution::before {
  color: var(--metagent-warn, #F59E0B);
}

#metagent-widget .metagent-rug-bypass-btn {
  width: 100%;
  padding: 5.5px 10px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 42%, transparent);
  color: var(--metagent-danger-text, #FFE4E6);
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.2px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  box-sizing: border-box;
}

#metagent-widget .metagent-rug-bypass-btn:hover {
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 28%, transparent);
  border-color: color-mix(in srgb, var(--metagent-danger-text, #FB7185) 70%, transparent);
  color: #FFFFFF;
}

#metagent-widget .metagent-token-rug-banner {
  margin: 0 0 4px 0;
  border-radius: 6px;
  justify-content: flex-start;
}

#metagent-widget .metagent-rug-banner-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#metagent-widget .metagent-rug-relock-btn {
  margin-left: auto;
  padding: 1px 5px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 40%, transparent);
  color: var(--metagent-danger-text, #FFE4E6);
  font-size: 7px;
  font-weight: 700;
  cursor: pointer;
  flex-shrink: 0;
}

#metagent-widget .metagent-rug-relock-btn:hover {
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 38%, transparent);
}

.metagent-rug-gate-shield {
  stroke: var(--metagent-danger, #F43F5E);
  fill: color-mix(in srgb, var(--metagent-danger, #F43F5E) 12%, transparent);
}

.metagent-rug-gate-mark {
  stroke: var(--metagent-danger-text, #FDA4AF);
}

.metagent-rug-gate-dot {
  fill: var(--metagent-danger-text, #FDA4AF);
}


/* === styles/cards/emphasis.css === */
/* MetAgent — Pool cards: preset emphasis */

/* ── Preset emphasis (src/theme.js EMPHASIS; unset on Default, Jungle and Crimson) ──
   A thin outline in the element's own colour on tinted badges and pills, and a dark
   rim plus lift on solid buttons. Focused elements keep their focus ring. */
#metagent-widget .metagent-type-badge:not(:focus-visible),
#metagent-widget .metagent-top-badge:not(:focus-visible),
#metagent-widget .metagent-blacklisted-badge:not(:focus-visible),
#metagent-widget .metagent-tile-warning-severe:not(:focus-visible),
#metagent-widget .metagent-tile-warning-mild:not(:focus-visible),
#metagent-widget .metagent-rug-safe:not(:focus-visible),
#metagent-widget .metagent-rug-caution:not(:focus-visible),
#metagent-widget .metagent-rug-danger:not(:focus-visible),
#metagent-widget .metagent-type-pill.active:not(:focus-visible) {
  outline: var(--metagent-ring, none);
  outline-offset: -1px;
}

#metagent-widget .metagent-quick-trade {
  filter: var(--metagent-lift, none);
}

#metagent-widget .metagent-quick-trade:not(:focus-visible) {
  outline: var(--metagent-btn-ring, none);
  outline-offset: -1px;
}

/* === styles/cards/wallet.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent — The wallet view (LP history, src/cards/wallet.js)
   On a wallet page the widget is wider and taller, and keeps one
   size while it loads, filters or shows few rows: the content area
   scrolls inside it. Collapsed, it keeps its width (only the height
   folds).
   ────────────────────────────────────────────────────────────── */

#metagent-widget[data-mode="wallet"] {
  width: min(320px, calc(100vw - 16px));
}

#metagent-widget[data-mode="wallet"]:not(.metagent-is-collapsed) {
  height: min(680px, calc(100vh - 30px));
  max-height: min(680px, calc(100vh - 30px));
}

#metagent-widget[data-mode="wallet"] .metagent-content {
  max-height: calc(min(680px, 100vh - 30px) - 34px);
}

/* The pool filter has nothing to filter here (the view has its own filter bar) */
#metagent-widget[data-mode="wallet"] #metagent-btn-filter {
  display: none;
}

#metagent-widget .metagent-wallet {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

#metagent-widget .metagent-wallet [hidden] {
  display: none;
}

/* Read by screen readers, not shown */
#metagent-widget .metagent-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* ── Buttons: one small style for every action (Solscan, Clear, Hide, Meteora, Retry…) ── */

#metagent-widget .metagent-wallet-btn {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: 5px;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  color: var(--metagent-ui-soft);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 32%, transparent);
  cursor: pointer;
  text-decoration: none;
}

#metagent-widget .metagent-wallet-btn:hover:not(:disabled) {
  color: var(--metagent-ui-text);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 24%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 55%, transparent);
}

#metagent-widget .metagent-wallet-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

#metagent-widget .metagent-wallet-empty .metagent-wallet-btn {
  height: 24px;
  padding: 0 12px;
  font-size: 10px;
}

/* ── Header ──────────────────────────────────────────────────── */

#metagent-widget .metagent-wallet-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

#metagent-widget .metagent-wallet-kicker {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.3px;
  text-transform: uppercase;
  color: var(--metagent-ui-muted);
  white-space: nowrap;
}

#metagent-widget .metagent-wallet-addr {
  all: unset;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 2px 5px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  color: var(--metagent-ui-name-text);
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
  cursor: pointer;
}

#metagent-widget .metagent-wallet-addr:hover {
  background: var(--metagent-ui-hover);
}

#metagent-widget .metagent-wallet-refresh {
  margin-left: auto;
}

/* ── Summary ─────────────────────────────────────────────────── */

#metagent-widget .metagent-wallet-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}

#metagent-widget .metagent-wallet-stat {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  padding: 4px 6px;
  border-radius: 6px;
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-stat-label,
#metagent-widget .metagent-wallet-stat-sub {
  min-height: 11px;
  font-size: 8.5px;
  color: var(--metagent-ui-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

#metagent-widget .metagent-wallet-stat-label {
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.25px;
}

#metagent-widget .metagent-wallet-stat-value {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--metagent-ui-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

#metagent-widget .metagent-wallet-warn {
  color: var(--metagent-ui-warn);
}

/* ── Filters ─────────────────────────────────────────────────── */

/* Every part keeps its height whatever is filtered or hidden, so the list never moves */
#metagent-widget .metagent-wallet-filters {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0;
  padding: 6px;
  border-radius: 7px;
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-filter-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

#metagent-widget .metagent-wallet-input {
  box-sizing: border-box;
  height: 24px;
  min-width: 0;
  padding: 0 7px;
  border-radius: 5px;
  border: 1px solid var(--metagent-ui-surface-border);
  background: var(--metagent-ui-input-bg);
  color: var(--metagent-ui-text);
  font: inherit;
  font-size: 10.5px;
  color-scheme: dark;
  user-select: text;
}

#metagent-widget .metagent-wallet-input::placeholder {
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-input[aria-invalid="true"] {
  border-color: var(--metagent-ui-field-error);
}

/* Segmented controls: Open | Closed and USD | SOL */
#metagent-widget .metagent-wallet-seg {
  display: inline-flex;
  flex: 0 0 auto;
  padding: 2px;
  gap: 1px;
  border-radius: 6px;
  background: var(--metagent-ui-input-bg);
  border: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-seg-btn,
#metagent-widget .metagent-wallet-chip,
#metagent-widget .metagent-wallet-apply {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 9.5px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--metagent-ui-muted);
  cursor: pointer;
}

#metagent-widget .metagent-wallet-seg-btn {
  height: 18px;
  padding: 0 6px;
  border-radius: 4px;
}

#metagent-widget .metagent-wallet-seg-btn:hover,
#metagent-widget .metagent-wallet-chip:hover {
  color: var(--metagent-ui-text);
  background: var(--metagent-ui-hover);
}

#metagent-widget .metagent-wallet-seg-btn[aria-pressed="true"],
#metagent-widget .metagent-wallet-chip[aria-pressed="true"] {
  color: var(--metagent-ui-text);
  background: color-mix(in srgb, var(--metagent-secondary, #8B5CF6) 28%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--metagent-secondary, #8B5CF6) 55%, transparent);
}

/* Hidden tokens: a button with the count, and a panel over the list */
#metagent-widget .metagent-wallet-hide-wrap {
  position: relative;
  margin-left: auto;
}

#metagent-widget .metagent-wallet-hide-btn {
  height: 24px;
}

#metagent-widget .metagent-wallet-hide-btn.is-active {
  color: var(--metagent-ui-text);
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 55%, transparent);
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 14%, transparent);
}

#metagent-widget .metagent-wallet-hide-panel {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
  width: min(230px, calc(100vw - 40px));
  padding: 7px;
  border-radius: 7px;
  background: var(--metagent-ui-bg);
  border: 1px solid var(--metagent-ui-border);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}

#metagent-widget .metagent-wallet-hide-panel .metagent-wallet-btn {
  align-self: flex-end;
}

#metagent-widget .metagent-wallet-hidden {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  max-height: 96px;
  overflow-y: auto;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* "Hide empty positions": open positions with nothing left in them (bots leave many) */
#metagent-widget .metagent-wallet-empty-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--metagent-ui-line);
  font-size: 10px;
  color: var(--metagent-ui-text);
  cursor: pointer;
}

#metagent-widget .metagent-wallet-empty-toggle input {
  width: 12px;
  height: 12px;
  margin: 0;
  accent-color: var(--metagent-glow, #8B5CF6);
  cursor: pointer;
}

#metagent-widget .metagent-wallet-empty-toggle input:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 1px;
}

#metagent-widget .metagent-wallet-empty-count {
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-hidden-empty {
  margin: 0;
  font-size: 9px;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-hidden-chip {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  height: 20px;
  padding: 0 2px 0 6px;
  border-radius: 5px;
  font-size: 9.5px;
  font-weight: 600;
  color: var(--metagent-ui-text);
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 16%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 45%, transparent);
}

#metagent-widget .metagent-wallet-hidden-label {
  min-width: 0;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#metagent-widget .metagent-wallet-unhide {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  color: var(--metagent-ui-muted);
  cursor: pointer;
}

#metagent-widget .metagent-wallet-unhide:hover {
  color: var(--metagent-ui-text);
  background: var(--metagent-ui-hover);
}

/* Time: preset chips and the custom range */
#metagent-widget .metagent-wallet-time {
  display: flex;
  gap: 3px;
  min-width: 0;
}

#metagent-widget .metagent-wallet-chip {
  flex: 1 1 0;
  height: 22px;
  padding: 0 4px;
  border-radius: 5px;
  border: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-chip-custom {
  flex: 1.9 1 0;
  min-width: 0;
  overflow: hidden;
}

#metagent-widget .metagent-wallet-chip-custom span {
  overflow: hidden;
  text-overflow: ellipsis;
}

#metagent-widget .metagent-wallet-custom {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  align-items: end;
  gap: 4px;
  padding-top: 2px;
}

#metagent-widget .metagent-wallet-date {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  font-size: 8.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.25px;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-date .metagent-wallet-input {
  width: 100%;
  padding: 0 4px;
  font-size: 10px;
}

#metagent-widget .metagent-wallet-apply {
  height: 24px;
  padding: 0 10px;
  border-radius: 5px;
  color: var(--metagent-on-tertiary, #FFFFFF);
  background: var(--metagent-ui-primary);
}

#metagent-widget .metagent-wallet-apply:hover {
  filter: brightness(1.1);
}

#metagent-widget .metagent-wallet-custom-hint {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 9px;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-custom-hint.is-error {
  color: var(--metagent-ui-error);
}

/* ── List: position cards ────────────────────────────────────── */

/* Every card (and its loading placeholder) is one height, and the list always keeps room for a full
   page of 5: a shorter page, an empty result or a page that loads leaves the pager where it is */
#metagent-widget .metagent-wallet-list {
  --metagent-wallet-row-h: 102px;
  --metagent-wallet-row-gap: 4px;
  display: flex;
  flex-direction: column;
  gap: var(--metagent-wallet-row-gap);
  min-height: calc(5 * var(--metagent-wallet-row-h) + 4 * var(--metagent-wallet-row-gap));
  margin: 0;
  padding: 0;
  list-style: none;
}

/* The Open tab: every card (and placeholder) is taller, for the bin chart */
#metagent-widget .metagent-wallet-list[data-status="open"] {
  --metagent-wallet-row-h: 136px;
}

/* Focused only by script, while a reload replaces the card that had the focus */
#metagent-widget .metagent-wallet-list:focus {
  outline: none;
}

#metagent-widget .metagent-wallet-row {
  margin: 0;
  padding: 0;
}

#metagent-widget .metagent-wallet-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-sizing: border-box;
  height: var(--metagent-wallet-row-h);
  padding: 6px 7px;
  border-radius: 7px;
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  min-height: 14px;
}

#metagent-widget .metagent-wallet-pair {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 700;
  color: var(--metagent-ui-name-text);
}

#metagent-widget .metagent-wallet-pnl {
  margin-left: auto;
  flex-shrink: 0;
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#metagent-widget .metagent-wallet-pct {
  margin-left: auto;
  flex-shrink: 0;
  font-size: 9.5px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#metagent-widget .metagent-wallet-status {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 9.5px;
  font-weight: 600;
  white-space: nowrap;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-status::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

#metagent-widget .metagent-wallet-status-in {
  color: var(--metagent-ui-ok);
}

#metagent-widget .metagent-wallet-status-out {
  color: var(--metagent-ui-warn);
}

/* Strategy: Spot / Curve / Bid-Ask, or a mix with its shares */
#metagent-widget .metagent-wallet-strategy {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 8.5px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--metagent-ui-soft);
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-strategy.is-mixed {
  color: var(--metagent-ui-warn);
}

#metagent-widget .metagent-wallet-strategy.is-unknown {
  color: var(--metagent-ui-muted);
  font-weight: 600;
}

#metagent-widget .metagent-wallet-strategy-skel {
  flex-shrink: 0;
  width: 48px;
  height: 11px;
  border-radius: 3px;
}

/* Range: ↓ below and ↑ above the entry price; the bar from min to max is the chart's fallback */
#metagent-widget .metagent-wallet-range {
  font-size: 9.5px;
  font-variant-numeric: tabular-nums;
  color: var(--metagent-ui-text);
}

#metagent-widget .metagent-wallet-range-label {
  flex-shrink: 0;
  font-size: 8.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.25px;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-range-down,
#metagent-widget .metagent-wallet-range-up {
  flex-shrink: 0;
  white-space: nowrap;
}

#metagent-widget .metagent-wallet-range-none,
#metagent-widget .metagent-wallet-range-from {
  color: var(--metagent-ui-muted);
  white-space: nowrap;
}

#metagent-widget .metagent-wallet-range-from {
  flex-shrink: 0;
  font-size: 9px;
}

/* Bin chart (open cards): one bar per bin, its height the position's liquidity there; the quote
   token's bins below the price, the token's above (the preset's tertiary and glow colours), the price
   now as a dashed line and the entry as a short tick on the baseline */
#metagent-widget .metagent-wallet-chart {
  flex: 0 0 auto;
  height: 30px;
  align-items: stretch;
}

#metagent-widget .metagent-wallet-bins {
  --metagent-wallet-bin-x: var(--metagent-glow, #8B5CF6);
  --metagent-wallet-bin-y: var(--metagent-tertiary, #FF5A1F);
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  border-bottom: 1px solid var(--metagent-ui-line);
}

#metagent-widget .metagent-wallet-bins-bars {
  position: absolute;
  inset: 3px 0 0;
  display: flex;
  align-items: flex-end;
  gap: 1px;
}

#metagent-widget .metagent-wallet-bin {
  --metagent-wallet-bin-y-share: 50%; /* a mixed bin's quote part, set per bar */
  flex: 1 1 0;
  min-width: 1px;
  border-radius: 1px 1px 0 0;
}

#metagent-widget .metagent-wallet-bin.is-x { background: var(--metagent-wallet-bin-x); }
#metagent-widget .metagent-wallet-bin.is-y { background: var(--metagent-wallet-bin-y); }
#metagent-widget .metagent-wallet-bin.is-mixed {
  background: linear-gradient(to top, var(--metagent-wallet-bin-y) 0 var(--metagent-wallet-bin-y-share), var(--metagent-wallet-bin-x) var(--metagent-wallet-bin-y-share) 100%);
}

/* Out of range: the bars step back, the price line sits on the edge it left by */
#metagent-widget .metagent-wallet-bins.is-out .metagent-wallet-bins-bars { opacity: 0.55; }

#metagent-widget .metagent-wallet-bins-now {
  position: absolute;
  top: 0;
  bottom: -1px;
  width: 0;
  border-left: 1.5px dashed var(--metagent-ui-text);
  transform: translateX(-50%);
}

#metagent-widget .metagent-wallet-bins-now.is-below,
#metagent-widget .metagent-wallet-bins-now.is-above {
  border-left-color: var(--metagent-ui-warn);
}

#metagent-widget .metagent-wallet-bins-now.is-below { transform: none; }
#metagent-widget .metagent-wallet-bins-now.is-above { transform: translateX(-100%); }

#metagent-widget .metagent-wallet-bins-entry {
  position: absolute;
  bottom: -4px;
  width: 1px;
  height: 4px;
  background: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-bins-skel {
  flex: 1 1 auto;
  height: 100%;
}

#metagent-widget .metagent-wallet-bins-none {
  align-self: center;
  font-size: 9px;
  color: var(--metagent-ui-muted);
}

/* The plain bar, when the bins couldn't be read, sits in the chart row */
#metagent-widget .metagent-wallet-chart .metagent-wallet-range-bar {
  align-self: center;
  margin: 0 4px;
}

#metagent-widget .metagent-wallet-range-bar {
  position: relative;
  flex: 1 1 auto;
  min-width: 40px;
  height: 6px;
  margin: 0 3px 0 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--metagent-ui-ok) 30%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-ui-ok) 45%, transparent);
}

#metagent-widget .metagent-wallet-range-bar.is-out {
  background: color-mix(in srgb, var(--metagent-ui-warn) 22%, transparent);
  border-color: color-mix(in srgb, var(--metagent-ui-warn) 45%, transparent);
}

#metagent-widget .metagent-wallet-range-entry {
  position: absolute;
  top: -3px;
  width: 1px;
  height: 10px;
  background: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-range-now {
  position: absolute;
  top: 50%;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: var(--metagent-ui-text);
  box-shadow: 0 0 0 2px var(--metagent-ui-bg);
}

#metagent-widget .metagent-wallet-facts,
#metagent-widget .metagent-wallet-time-ago {
  min-width: 0;
  font-size: 9.5px;
  color: var(--metagent-ui-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

#metagent-widget .metagent-wallet-foot {
  gap: 4px;
}

#metagent-widget .metagent-wallet-row-hide {
  margin-left: auto;
}

#metagent-widget .metagent-wallet-progress {
  margin: 0;
  padding: 2px 2px 4px;
  font-size: 9.5px;
  color: var(--metagent-ui-muted);
  font-variant-numeric: tabular-nums;
}

#metagent-widget .metagent-wallet-row-skel {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 9px;
  height: var(--metagent-wallet-row-h);
  box-sizing: border-box;
  padding: 8px 7px;
  border-radius: 7px;
  border: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-skel-top { width: 80%; height: 11px; }
#metagent-widget .metagent-wallet-skel-sub { width: 60%; height: 9px; }

#metagent-widget .metagent-wallet-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 8px;
  text-align: center;
}

#metagent-widget .metagent-wallet-empty-title {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  color: var(--metagent-ui-text);
}

#metagent-widget .metagent-wallet-empty-sub,
#metagent-widget .metagent-wallet-note {
  margin: 0;
  font-size: 9.5px;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-note {
  color: var(--metagent-ui-warn);
}

/* ── Pager ───────────────────────────────────────────────────── */

/* The footer: stuck to the bottom edge of the scroll area, edge to edge (over the content's 6px
   padding), so the page chooser stays in one place whatever the page holds */
#metagent-widget .metagent-wallet-pager {
  position: sticky;
  bottom: -6px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin: auto -6px -6px;
  padding: 5px 6px 6px;
  background: var(--metagent-ui-bg);
  border-top: 1px solid var(--metagent-ui-surface-border);
}

#metagent-widget .metagent-wallet-pages {
  display: flex;
  gap: 2px;
}

#metagent-widget .metagent-wallet-page {
  all: unset;
  box-sizing: border-box;
  min-width: 22px;
  height: 22px;
  padding: 0 5px;
  border-radius: 5px;
  font-size: 10px;
  text-align: center;
  line-height: 22px;
  color: var(--metagent-ui-text);
  cursor: pointer;
}

#metagent-widget .metagent-wallet-page:hover:not(:disabled) {
  background: var(--metagent-ui-hover);
}

#metagent-widget .metagent-wallet-page.is-current {
  font-weight: 700;
  background: color-mix(in srgb, var(--metagent-secondary, #8B5CF6) 28%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-secondary, #8B5CF6) 55%, transparent);
}

#metagent-widget .metagent-wallet-page-gap {
  min-width: 10px;
  font-size: 10px;
  line-height: 22px;
  text-align: center;
  color: var(--metagent-ui-muted);
}

#metagent-widget .metagent-wallet-page:disabled {
  color: var(--metagent-ui-muted);
  opacity: 0.5;
  cursor: default;
}

/* ── Keyboard focus ──────────────────────────────────────────── */

#metagent-widget .metagent-wallet-addr:focus-visible,
#metagent-widget .metagent-wallet-btn:focus-visible,
#metagent-widget .metagent-wallet-page:focus-visible,
#metagent-widget .metagent-wallet-seg-btn:focus-visible,
#metagent-widget .metagent-wallet-chip:focus-visible,
#metagent-widget .metagent-wallet-apply:focus-visible,
#metagent-widget .metagent-wallet-unhide:focus-visible,
#metagent-widget .metagent-wallet-input:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 1px;
}

/* === styles/filter.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent — The filter window
   Bin step and base fee grids, presets, custom inputs, conditions.
   The window frame (overlay, card, header, footer, buttons) is
   shared and lives in styles/base.css.
   ────────────────────────────────────────────────────────────── */

/* Scrollable body of the filter window */

.metagent-modal-body {
  padding: 10px 15px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
  max-height: calc(66vh - 84px);
  /* Scrolls by wheel, trackpad and keys; no visible bar */
  scrollbar-width: none;
}

.metagent-modal-body::-webkit-scrollbar {
  display: none;
}

.metagent-modal-grid-2 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}

.metagent-fsection {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.metagent-disabled-tag {
  display: inline-block;
  font-size: 7.5px;
  font-weight: 700;
  color: #94A3B8;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 1px 5px;
  border-radius: 3px;
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

.metagent-flabel {
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: hsl(var(--metagent-bg-h, 248.3) 18.2% 68.8%);
  text-transform: uppercase;
  flex-shrink: 0;
}

.metagent-flabel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.metagent-flabel-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.metagent-flabel-hint {
  font-size: 7.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: hsl(var(--metagent-bg-h, 247.2) 15.2% 67.6%);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
  padding: 1px 4px;
  border-radius: 3px;
  line-height: normal;
}

.metagent-flabel-sub {
  font-size: 8.5px;
  font-weight: 600;
  color: var(--metagent-tertiary-soft, #FFA066);
  letter-spacing: 0.2px;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metagent-fgroup {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  background: hsl(var(--metagent-bg-h, 253.8) 48.1% 5.3% / 0.6);
  padding: 2.5px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow: hidden;
}

.metagent-fbtn {
  flex: 1 1 0;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 23px;
  padding: 0 4px;
  font-size: 9.5px;
  font-weight: 500;
  color: #94A3B8;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 5px;
  cursor: pointer;
  text-align: center;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
  white-space: nowrap;
  line-height: normal;
}

.metagent-fbtn:hover {
  color: #FFFFFF;
  background: rgba(255, 255, 255, 0.05);
}

.metagent-fbtn.active {
  color: var(--metagent-on-secondary, #FFFFFF);
  background: linear-gradient(135deg, var(--metagent-secondary-deep, #7C3AED) 0%, var(--metagent-secondary-deeper, #6366F1) 100%);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 50%, transparent);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--metagent-secondary-deep, #7C3AED) 35%, transparent);
  font-weight: 600;
}

/* ── Bin Step 5-Column Checkbox Grid ─────────────────────────── */

.metagent-binstep-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 5px;
  width: 100%;
}

.metagent-binstep-chip,
.metagent-fee-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 3px;
  font-weight: 600;
  color: hsl(var(--metagent-bg-h, 247.2) 15.2% 67.6%);
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.08);
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease, opacity 0.15s ease;
  user-select: none;
  position: relative;
}

.metagent-binstep-chip {
  gap: 4px;
  height: 23px;
  font-size: 9.5px;
  border-radius: 6px;
}

.metagent-fee-chip {
  gap: 3.5px;
  height: 22px;
  font-size: 8.5px;
  border-radius: 5px;
}

.metagent-binstep-chip:hover,
.metagent-fee-chip:hover {
  color: #FFFFFF;
  background: rgba(255, 255, 255, 0.08);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent);
  transform: translateY(-1px);
}

.metagent-binstep-chip.active,
.metagent-fee-chip.active {
  color: var(--metagent-tertiary-soft, #FFA066);
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 14%, transparent);
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 50%, transparent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 22%, transparent);
}

.metagent-binstep-chip.has-pools,
.metagent-fee-chip.has-pools {
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
}

.metagent-binstep-chip.is-disabled,
.metagent-fee-chip.is-disabled {
  opacity: 0.22;
  pointer-events: none;
  cursor: not-allowed;
  border-color: rgba(255, 255, 255, 0.03);
  background: rgba(255, 255, 255, 0.015);
  color: hsl(var(--metagent-bg-h, 248.2) 11.8% 36.5%);
  transform: none;
  box-shadow: none;
}

.metagent-binstep-chip:disabled,
.metagent-fee-chip:disabled {
  pointer-events: none;
  cursor: not-allowed;
}

.metagent-checkbox-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 10.5px;
  height: 10.5px;
  border-radius: 3px;
  border: 1.2px solid rgba(255, 255, 255, 0.22);
  background: rgba(0, 0, 0, 0.3);
  flex-shrink: 0;
  transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
}

.metagent-binstep-chip:hover .metagent-checkbox-box,
.metagent-fee-chip:hover .metagent-checkbox-box {
  border-color: rgba(255, 255, 255, 0.45);
}

.metagent-checkbox-box.checked {
  border-color: var(--metagent-tertiary, #FF5A1F);
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 25%, transparent);
  box-shadow: 0 0 5px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 45%, transparent);
}

.metagent-binstep-chip.is-disabled .metagent-checkbox-box,
.metagent-fee-chip.is-disabled .metagent-checkbox-box {
  opacity: 0.25;
  border-color: rgba(255, 255, 255, 0.08);
}

.metagent-checkbox-box svg {
  width: 7.5px;
  height: 7.5px;
}

.metagent-binstep-val {
  line-height: normal;
  font-size: 9.5px;
}

.metagent-binstep-pool-dot,
.metagent-fee-pool-dot {
  position: absolute;
  width: 3.5px;
  height: 3.5px;
  border-radius: 50%;
  background: var(--metagent-secondary-light, #06B6D4);
  box-shadow: 0 0 4px color-mix(in srgb, var(--metagent-secondary-light, #06B6D4) 90%, transparent);
  pointer-events: none;
}

.metagent-binstep-pool-dot {
  top: 2.5px;
  right: 2.5px;
}

/* ── Base Fee Multi-Select Grid ───────────────────────────────── */

/* Five columns like the bin steps: six left the widest values ("0.05%") wider than the card */
.metagent-fee-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
  width: 100%;
}

.metagent-fee-val {
  line-height: normal;
  font-size: 8.5px;
  white-space: nowrap;
}

.metagent-fee-pool-dot {
  top: 2px;
  right: 2px;
}

/* ── Min 24h Fees / TVL Slider & Visualization ───────────────── */

.metagent-ratio-stat-wrap {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}

.metagent-ratio-apr-sub {
  font-size: 8px;
  color: var(--metagent-ui-muted);
  font-weight: 500;
  white-space: nowrap;
}

.metagent-ratio-match-badge {
  font-size: 7.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  padding: 1.5px 6px;
  border-radius: 4px;
  line-height: normal;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.metagent-badge-match {
  color: var(--metagent-secondary-light, #06B6D4);
  background: color-mix(in srgb, var(--metagent-secondary-light, #06B6D4) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-secondary-light, #06B6D4) 30%, transparent);
  box-shadow: 0 0 6px color-mix(in srgb, var(--metagent-secondary-light, #06B6D4) 15%, transparent);
}

.metagent-badge-neutral {
  color: hsl(var(--metagent-bg-h, 247.2) 15.2% 67.6%);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
}

.metagent-badge-zero {
  color: var(--metagent-danger-text, #F87171);
  background: color-mix(in srgb, var(--metagent-danger, #EF4444) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #EF4444) 30%, transparent);
}

.metagent-slider-wrap {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  padding: 2px 0;
}

.metagent-range-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 5px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.1);
  outline: none;
  cursor: pointer;
  transition: background 0.1s ease;
  margin: 4px 0 2px 0;
}

.metagent-range-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--metagent-ui-primary);
  border: 1.5px solid rgba(255, 255, 255, 0.45);
  box-shadow:
    0 0 10px color-mix(in srgb, var(--metagent-accent, #D946EF) 60%, transparent),
    0 2px 6px rgba(0, 0, 0, 0.5);
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease;
}

.metagent-range-slider::-webkit-slider-thumb:hover {
  transform: scale(1.18);
  border-color: rgba(255, 255, 255, 0.8);
  box-shadow:
    0 0 14px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 75%, transparent),
    0 0 12px color-mix(in srgb, var(--metagent-accent, #D946EF) 80%, transparent);
}

.metagent-range-slider::-webkit-slider-thumb:active {
  transform: scale(1.28);
  box-shadow:
    0 0 18px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 90%, transparent),
    0 0 16px color-mix(in srgb, var(--metagent-accent, #D946EF) 95%, transparent);
}

.metagent-range-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--metagent-ui-primary);
  border: 1.5px solid rgba(255, 255, 255, 0.45);
  box-shadow:
    0 0 10px color-mix(in srgb, var(--metagent-accent, #D946EF) 60%, transparent),
    0 2px 6px rgba(0, 0, 0, 0.5);
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease;
}

.metagent-slider-ticks {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  font-size: 7px;
  color: #64748B;
  user-select: none;
  padding: 0 2px;
}

.metagent-ratio-presets {
  margin-top: 2px;
}

/* ── Threshold Control Row (Volume) ─────────────────────────── */

.metagent-filter-control-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}

.metagent-preset-group {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1 1 0;
  min-width: 0;
}

.metagent-preset-btn {
  flex: 1 1 0;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 23px;
  padding: 0 3px;
  font-size: 9px;
  font-weight: 500;
  color: hsl(var(--metagent-bg-h, 247.2) 15.2% 67.6%);
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
  white-space: nowrap;
  text-align: center;
}

.metagent-preset-btn:hover {
  color: #FFFFFF;
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.2);
  transform: translateY(-1px);
}

.metagent-preset-btn.active {
  color: var(--metagent-tertiary-soft, #FFA066);
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 14%, transparent);
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 50%, transparent);
  font-weight: 600;
  box-shadow: 0 0 8px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 22%, transparent);
}

/* ── Custom Numeric Input ───────────────────────────────────── */

.metagent-custom-input-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  background: hsl(var(--metagent-bg-h, 253.3) 47.4% 7.5% / 0.95);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent);
  border-radius: 6px;
  padding: 0 6px;
  width: 86px;
  height: 23px;
  flex-shrink: 0;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.4);
  transition: background-color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}

.metagent-custom-input-wrap:hover {
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 60%, transparent);
  background: hsl(var(--metagent-bg-h, 253.8) 48.1% 10.6% / 0.95);
}

.metagent-custom-input-wrap:focus-within {
  border-color: var(--metagent-tertiary, #FF5A1F);
  background: hsl(var(--metagent-bg-h, 256) 51.7% 11.4% / 1);
  box-shadow: 0 0 10px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 35%, transparent), inset 0 1px 2px rgba(0, 0, 0, 0.3);
}

.metagent-custom-input-wrap.has-value {
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 65%, transparent);
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 12%, transparent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 25%, transparent);
}

.metagent-custom-prefix {
  font-size: 9.5px;
  font-weight: 700;
  color: var(--metagent-tertiary, #FF5A1F);
  user-select: none;
  line-height: normal;
  flex-shrink: 0;
}

/* Keyboard focus (the resting rules remove the outline): the same ring as Settings */
.metagent-range-slider:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 4px;
}

.metagent-custom-input:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 2px;
  border-radius: 2px;
}

.metagent-custom-input {
  width: 100%;
  height: 100%;
  background: transparent;
  border: none;
  outline: none;
  color: #FFFFFF;
  font-size: 9.5px;
  font-weight: 600;
  padding: 0;
  margin: 0;
  line-height: normal;
  text-align: center;
}

.metagent-custom-input::placeholder {
  color: var(--metagent-ui-icon);
  font-weight: 400;
}

.metagent-custom-input::-webkit-outer-spin-button,
.metagent-custom-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.metagent-custom-input[type=number] {
  -moz-appearance: textfield;
  appearance: textfield;
}

/* Conditions Grid */

.metagent-conditions-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px;
}

.metagent-condition-card {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 9px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
  user-select: none;
  min-width: 0;
}

.metagent-condition-card:hover {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 6%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
}

.metagent-condition-card:has(input[type="checkbox"]:checked) {
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 8%, transparent);
  border-color: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 35%, transparent);
}

.metagent-condition-card-wide {
  grid-column: span 2;
}

.metagent-condition-card {
  position: relative;
}

/* Visually hidden rather than display:none so keyboard Tab and screen readers reach the checkbox */
.metagent-condition-card input[type="checkbox"] {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
  margin: 0;
  pointer-events: none;
}

.metagent-condition-card input[type="checkbox"]:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
}

.metagent-condition-card:has(input[type="checkbox"]:focus-visible) {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 1px;
}

.metagent-check-custom {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.05);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.metagent-condition-card input[type="checkbox"]:checked + .metagent-check-custom {
  background: var(--metagent-tertiary, #FF5A1F);
  border-color: var(--metagent-tertiary, #FF5A1F);
}

.metagent-condition-card input[type="checkbox"]:checked + .metagent-check-custom::after {
  content: "";
  width: 3.2px;
  height: 6.5px;
  border: solid var(--metagent-on-tertiary, #FFFFFF);
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(45deg) translate(-0.5px, -0.5px);
}

.metagent-condition-text {
  display: flex;
  flex-direction: column;
  gap: 1.5px;
  min-width: 0;
}

.metagent-condition-text strong {
  font-size: 9px;
  font-weight: 600;
  color: var(--metagent-ui-text);
}

.metagent-condition-text span {
  font-size: 7.5px;
  color: var(--metagent-ui-icon);
}

.metagent-filter-icon-path {
  stroke: var(--metagent-tertiary, #FF5A1F);
}

/* ── Preset emphasis (see the matching block in cards/emphasis.css; Apply's is in base.css) ── */
.metagent-binstep-chip.active:not(:focus-visible),
.metagent-fee-chip.active:not(:focus-visible),
.metagent-preset-btn.active:not(:focus-visible) {
  outline: var(--metagent-ring, none);
  outline-offset: -1px;
}

.metagent-fbtn.active {
  filter: var(--metagent-lift, none);
}

.metagent-fbtn.active:not(:focus-visible) {
  outline: var(--metagent-btn-ring, none);
  outline-offset: -1px;
}

/* === styles/settings/shell.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared two-pane window shell (Settings + Alerts)
   The frame, header, footer, buttons, cards and switches are the
   shared parts in styles/base.css (adjusted here under
   #metagent-settings-overlay and #metagent-notifications-overlay).
   This file adds the large layout (navigation rail, slot list,
   form grid) and the shared Settings/Alerts frame rules.
   ────────────────────────────────────────────────────────────── */

#metagent-settings-overlay,
#metagent-notifications-overlay {
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: var(--metagent-ui-text);
  -webkit-font-smoothing: antialiased;
}

#metagent-settings-overlay button,
#metagent-settings-overlay input,
#metagent-notifications-overlay button,
#metagent-notifications-overlay input {
  margin: 0;
  font-family: inherit;
}

#metagent-settings-overlay button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  box-shadow: none;
  transform: none;
}

#metagent-settings-overlay button:focus-visible,
#metagent-settings-overlay input:focus-visible,
#metagent-settings-overlay a:focus-visible,
#metagent-settings-overlay [tabindex]:focus-visible,
#metagent-notifications-overlay button:focus-visible,
#metagent-notifications-overlay input:focus-visible,
#metagent-notifications-overlay a:focus-visible,
#metagent-notifications-overlay [tabindex]:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 1px;
}

#metagent-settings-overlay .metagent-switch-input:focus-visible + .metagent-switch-track,
#metagent-notifications-overlay .metagent-switch-input:focus-visible + .metagent-switch-track {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 2px;
}

/* ── Frame: one fixed size for every section (the DLMM positions size), so switching
   sections never resizes the window; longer content scrolls inside the pane ── */
#metagent-settings-overlay .metagent-settings-card,
#metagent-notifications-overlay .metagent-notifications-card {
  width: min(630px, calc(100vw - 32px));
  max-width: min(630px, calc(100vw - 32px));
  height: min(400px, calc(100vh - 32px));
  min-height: 0;
  max-height: none;
}

/* ── Header: the open section's title, the shared close button ── */
#metagent-settings-overlay .metagent-modal-header,
#metagent-notifications-overlay .metagent-modal-header {
  min-height: 48px;
  padding: 0 12px 0 18px;
  border-bottom: 1px solid var(--metagent-ui-line);
}

#metagent-settings-overlay .metagent-modal-title,
#metagent-notifications-overlay .metagent-modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0;
}

.metagent-sw-layout {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.metagent-sw-pane::-webkit-scrollbar {
  display: none;
}

/* Segmented control: a track with the chosen half raised */
.metagent-sw-seg {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 3px;
  background: var(--metagent-ui-input-bg);
  border-radius: 9px;
}

.metagent-sw-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 24px;
  padding: 0 6px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--metagent-ui-muted);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 7px;
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}

.metagent-sw-seg-btn:hover {
  color: var(--metagent-ui-text);
}

.metagent-sw-seg-btn.active {
  color: var(--metagent-ui-text);
  background: var(--metagent-ui-hover);
  border-color: var(--metagent-ui-surface-border);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  cursor: default;
}

.metagent-sw-dirty-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--metagent-tertiary, #FF5A1F);
  box-shadow: 0 0 5px var(--metagent-tertiary, #FF5A1F);
}

.metagent-sw-dirty-dot[hidden] {
  display: none;
}

/* ── Content pane ── */
.metagent-sw-pane {
  display: flex;
  flex-direction: column;
  gap: 14px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 14px 18px;
  overflow-y: auto;
  font-size: 12px;
  scrollbar-width: none;
}

.metagent-sw-intro {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--metagent-ui-muted);
}

/* Cards become open sections: no box, a hairline between them */
#metagent-settings-overlay .metagent-sw-card {
  gap: 10px;
  padding: 0;
  background: transparent;
  border: none;
  border-radius: 0;
}

#metagent-settings-overlay .metagent-sw-pane > .metagent-sw-card + .metagent-sw-card,
#metagent-settings-overlay .metagent-sw-pane > .metagent-sw-intro + .metagent-sw-card {
  padding-top: 14px;
  border-top: 1px solid var(--metagent-ui-line);
}

.metagent-sw-card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0;
  color: #FFFFFF;
}

.metagent-sw-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.4;
  color: var(--metagent-ui-muted);
}

/* A note that only shows text on an error stays out of the layout while empty */
.metagent-sw-hint:empty {
  display: none;
}

.metagent-sw-error {
  margin: 0;
  font-size: 11px;
  color: var(--metagent-ui-error);
}

.metagent-sw-warn {
  margin: 0;
  font-size: 11px;
  color: var(--metagent-ui-warn);
}

.metagent-sw-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* ── Colour presets (General pane) ── */
.metagent-sw-theme-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  gap: 8px;
}

.metagent-sw-theme,
.metagent-sw-corner {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  padding: 5px;
  font: inherit;
  text-align: left;
  color: var(--metagent-ui-text);
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.metagent-sw-theme:hover,
.metagent-sw-corner:hover {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 40%, transparent);
}

.metagent-sw-theme[aria-checked="true"],
.metagent-sw-corner[aria-checked="true"] {
  background: linear-gradient(135deg, color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent) 0%, color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 18%, transparent) 100%);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 48%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 48%, transparent);
}

/* Window position: a 2×2 picker laid out like the screen corners it stands for */
.metagent-sw-corner-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.metagent-sw-corner {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}

/* A tiny screen with the window drawn in the chosen corner */
.metagent-sw-corner-screen {
  position: relative;
  flex-shrink: 0;
  width: 26px;
  height: 18px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 3px;
}

.metagent-sw-corner-screen::after {
  content: "";
  position: absolute;
  width: 9px;
  height: 7px;
  border-radius: 1.5px;
  background: var(--metagent-ui-muted);
}

.metagent-sw-corner[aria-checked="true"] .metagent-sw-corner-screen::after {
  background: var(--metagent-glow, #8B5CF6);
}

.metagent-sw-corner[data-corner^="top"] .metagent-sw-corner-screen::after { top: 1px; }
.metagent-sw-corner[data-corner^="bottom"] .metagent-sw-corner-screen::after { bottom: 1px; }
.metagent-sw-corner[data-corner$="left"] .metagent-sw-corner-screen::after { left: 1px; }
.metagent-sw-corner[data-corner$="right"] .metagent-sw-corner-screen::after { right: 1px; }

.metagent-sw-corner-name {
  min-width: 0;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.metagent-sw-theme-stripe {
  display: flex;
  height: 16px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 5px;
}

.metagent-sw-theme-stripe > span {
  flex: 1 1 0;
}

.metagent-sw-theme-name {
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.metagent-sw-confirm {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  font-size: 11px;
  background: color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 30%, transparent);
  border-radius: 8px;
}

.metagent-sw-confirm p {
  margin: 0;
}

/* ── Footer ── */
#metagent-settings-overlay .metagent-sw-footer,
#metagent-notifications-overlay .metagent-notif-footer {
  gap: 12px;
  height: 50px;
  padding: 0 18px;
}

/* Nothing to say and nothing to press (General, DAMM v2 save on their own): no empty bar */
#metagent-settings-overlay .metagent-sw-footer:has(.metagent-sw-message:empty):has(.metagent-sw-actions:empty) {
  display: none;
}

.metagent-sw-message {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 11.5px;
  color: var(--metagent-ui-muted);
}

.metagent-sw-message-ok {
  color: var(--metagent-ui-ok);
}

.metagent-sw-message-error {
  color: var(--metagent-ui-error);
}

/* Never shrinks: a long message wraps instead of pushing the buttons into a column */
.metagent-sw-actions {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}

#metagent-settings-overlay .metagent-btn-fapply,
#metagent-settings-overlay .metagent-btn-freset {
  height: 30px;
  padding: 0 12px;
  font-size: 12px;
}

/* Backup buttons hover like the window's other buttons (glow wash),
   not the coral hover of the shared reset button. */
#metagent-settings-overlay #metagent-sw-export:hover,
#metagent-settings-overlay #metagent-sw-import:hover {
  color: var(--metagent-ui-text);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 40%, transparent);
}

/* === styles/settings/forms.css === */
/* MetAgent — Settings: fields, dropdowns, strategy panes */

/* ── Fields ── */
.metagent-sw-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.metagent-sw-field-narrow {
  max-width: 320px;
}

.metagent-sw-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--metagent-ui-muted);
}

.metagent-sw-label-inline {
  font-size: 11.5px;
  letter-spacing: 0;
  text-transform: none;
  color: var(--metagent-ui-text);
}

/* Text fields and dropdowns share one look: a light tint of the window with a hairline,
   so they sit in the same surface as the slot rows and colour cards instead of cutting holes in it */
#metagent-settings-overlay,
#metagent-notifications-overlay {
  --metagent-sw-field-bg: rgba(255, 255, 255, 0.04);
  --metagent-sw-field-border: rgba(255, 255, 255, 0.1);
  --metagent-sw-field-hover: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 40%, transparent);
}

.metagent-sw-input {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  font-size: 12px;
  color: var(--metagent-ui-text);
  background: var(--metagent-sw-field-bg);
  border: 1px solid var(--metagent-sw-field-border);
  border-radius: 8px;
  outline: none;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.metagent-sw-input::placeholder {
  color: var(--metagent-ui-muted);
  opacity: 0.7;
}

.metagent-sw-input:hover:not(:focus) {
  border-color: var(--metagent-sw-field-hover);
}

.metagent-sw-input-mono {
  font-family: ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace !important;
  font-size: 11.5px;
}

.metagent-sw-input:focus {
  border-color: var(--metagent-ui-focus);
  background: color-mix(in srgb, var(--metagent-ui-focus) 6%, transparent);
}

.metagent-sw-input[aria-invalid="true"],
.metagent-sw-select-trigger[aria-invalid="true"] {
  border-color: var(--metagent-ui-error) !important;
}

.metagent-sw-switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 33px;
  cursor: pointer;
}

.metagent-sw-switch-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* Dropdown: the open list floats over the form without moving it.
   placeSelectList (strategy-fields.js) keeps it inside the scrolling pane. */
.metagent-sw-select {
  position: relative;
}

.metagent-sw-select-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 30px;
  padding: 0 10px;
  font-size: 12px;
  text-align: left;
  color: var(--metagent-ui-text);
  background: var(--metagent-sw-field-bg);
  border: 1px solid var(--metagent-sw-field-border);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.metagent-sw-select-trigger:hover {
  border-color: var(--metagent-sw-field-hover);
}

.metagent-sw-select-trigger[aria-expanded="true"] {
  border-color: var(--metagent-ui-focus);
}

.metagent-sw-select-arrow {
  font-size: 8px;
  color: var(--metagent-ui-muted);
}

.metagent-sw-select-list {
  /* Quicker than the windows: its rows wait for the list, so a long list would drag at their pace */
  --metagent-motion-enter: 150ms;
  --metagent-motion-step: 30ms;
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: 10;
  max-height: 190px;
  margin: 0;
  padding: 3px;
  overflow-y: auto;
  scrollbar-width: none;
  list-style: none;
  background: hsl(var(--metagent-bg-h, 252.9) 51.9% 10.6%);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 48%, transparent);
  border-radius: 7.5px;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.5);
  animation: metagent-rise-in var(--metagent-motion-enter) ease-out;
}

.metagent-sw-select-list::-webkit-scrollbar {
  display: none;
}

.metagent-sw-select-list-up {
  --metagent-rise-from: 4px;
  top: auto;
  bottom: calc(100% + 4px);
}

.metagent-sw-select-option {
  --metagent-select-row: 0;
  padding: 6px 9px;
  font-size: 12px;
  border-radius: 5px;
  cursor: pointer;
  /* Rows wait out the list's own entrance, which would otherwise hide the stagger on short lists */
  animation: metagent-rise-in var(--metagent-motion-enter) ease-out calc(var(--metagent-motion-enter) + var(--metagent-select-row) * var(--metagent-motion-step)) backwards;
}

.metagent-sw-select-option:hover,
.metagent-sw-select-option:focus-visible {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
}

.metagent-sw-select-option[aria-selected="true"] {
  color: var(--metagent-tertiary-soft, #FFA066);
  font-weight: 700;
}

/* ── Strategy panes: slot list + form ── */
.metagent-sw-split {
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.metagent-sw-slot-column,
.metagent-sw-slots {
  display: flex;
  flex-direction: column;
}

.metagent-sw-slot-column {
  gap: 6px;
  margin-left: 6px;
}

/* DLMM positions: the intro heads the slot column instead of the whole pane */
.metagent-sw-intro-side {
  margin-bottom: 4px;
}

/* One row per strategy: a hairline under each, the fill only on hover or when selected */
.metagent-sw-slot-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 38px;
  padding-right: 4px;
  border-bottom: 1px solid var(--metagent-ui-line);
  border-radius: 0;
  transition: background 0.15s ease, border-radius 0.15s ease;
}

.metagent-sw-slot-row:hover {
  background: rgba(255, 255, 255, 0.04);
  border-radius: 8px;
}

.metagent-sw-slot-row.active {
  background: linear-gradient(135deg, color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent) 0%, color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 18%, transparent) 100%);
  border-bottom-color: transparent;
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 48%, transparent);
}

.metagent-sw-slot {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 38px;
  padding: 4px 4px 4px 8px;
  font: inherit;
  text-align: left;
  color: var(--metagent-ui-text);
  background: transparent;
  border: none;
  border-radius: 8px;
  cursor: pointer;
}

/* Name with the status line under it */
.metagent-sw-slot-text {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

/* Unsaved dot on the slot number's top-right corner, outside the layout */
.metagent-sw-slot-num {
  position: relative;
}

.metagent-sw-slot-num .metagent-sw-dirty {
  position: absolute;
  top: -3px;
  right: -3px;
}

.metagent-sw-dirty[hidden] {
  display: none;
}

/* Trash button per strategy row: the shared square icon button (.metagent-btn-icon:
   thin border, glow wash on hover), a little larger to match the row height */
#metagent-settings-overlay .metagent-sw-row-delete {
  width: 24px;
  height: 24px;
  min-width: 24px;
  min-height: 24px;
  max-width: 24px;
  max-height: 24px;
  border-radius: 6px;
}

#metagent-settings-overlay .metagent-sw-row-delete:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

#metagent-settings-overlay .metagent-sw-row-delete:disabled:hover {
  background: rgba(255, 255, 255, 0.04);
  border-color: rgba(255, 255, 255, 0.08);
  color: var(--metagent-ui-icon);
}

/* After the first click: a wash in the preset's danger colour; the next click deletes */
#metagent-settings-overlay .metagent-sw-row-delete.metagent-sw-delete-armed,
#metagent-settings-overlay .metagent-sw-row-delete.metagent-sw-delete-armed:hover {
  color: var(--metagent-danger-text, #FDA4AF);
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 22%, transparent);
  border-color: color-mix(in srgb, var(--metagent-danger, #F43F5E) 70%, transparent);
  box-shadow: 0 0 10px color-mix(in srgb, var(--metagent-danger, #F43F5E) 30%, transparent);
}

#metagent-settings-overlay .metagent-sw-row-delete svg {
  width: 14px;
  height: 14px;
}

/* "+ Add strategy": a quiet text row under the list */
.metagent-sw-slot-add {
  gap: 6px;
  min-height: 34px;
  border-radius: 8px;
}

.metagent-sw-slot-add:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.04);
}

.metagent-sw-slot-add .metagent-sw-slot-num {
  background: transparent;
  border-style: dashed;
}

.metagent-sw-slot-add .metagent-sw-slot-name {
  font-weight: 500;
  color: var(--metagent-ui-muted);
}

.metagent-sw-slot-add:hover:not(:disabled) .metagent-sw-slot-name {
  color: var(--metagent-ui-text);
}

.metagent-sw-slot-num {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--metagent-ui-soft);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 30%, transparent);
  border-radius: 5px;
}

.metagent-sw-slot-name {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metagent-sw-slot-text .metagent-sw-slot-name {
  flex: none;
}

.metagent-sw-slot-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px 6px;
  min-width: 0;
}

.metagent-sw-form-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}


.metagent-sw-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 14px;
  align-items: start;
}

/* Labels may wrap to two lines. Each field shares the grid's row tracks (subgrid: label, control,
   hint, error), so the two controls of a row stay level when only one label wraps */
.metagent-sw-form-grid > .metagent-sw-field:not(.metagent-sw-field-check) {
  display: grid;
  grid-row: span 4;
  grid-template-rows: subgrid;
  row-gap: 5px;
  align-content: start;
  margin-bottom: 12px;
}

.metagent-sw-form-grid .metagent-sw-label {
  align-self: end;
}

.metagent-sw-field-check {
  justify-content: flex-end;
}

/* A switch fills the label and control rows, so it sits level with the control beside it */
.metagent-sw-form-grid > .metagent-sw-field-check {
  grid-row: span 2;
  align-self: stretch;
  margin-bottom: 12px;
}

/* A field that takes the whole row instead of half of it */
.metagent-sw-form-grid > .metagent-sw-field-wide {
  grid-column: 1 / -1;
}

/* A whole-row switch has no control beside it to line up with: one row, label level with the switch */
.metagent-sw-form-grid > .metagent-sw-field-check.metagent-sw-field-wide {
  grid-row: auto;
  align-self: start;
}

.metagent-sw-form-grid .metagent-sw-label-inline {
  align-self: center;
}

/* A switch with a note under its label: label and note stack, both left-aligned */
.metagent-sw-form-grid .metagent-sw-switch-text > .metagent-sw-label-inline {
  align-self: flex-start;
}


/* === styles/settings/hotkeys.css === */
/* MetAgent — Settings: hotkey rows, recorder button, key chips, the Hotkeys pane */

/* ── Hotkeys pane ── */
/* The groups stack: the pane is too narrow for two columns next to the fixed-width recorder buttons */
.metagent-sw-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

/* Rows instead of boxes: a hairline between them */
#metagent-settings-overlay .metagent-hotkeys-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
}

#metagent-settings-overlay .metagent-sw-hotkey-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 40px;
  padding: 6px 4px;
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--metagent-ui-line);
  border-radius: 0;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

#metagent-settings-overlay .metagent-sw-hotkey-row:last-child {
  border-bottom: none;
}

/* A conflict keeps its danger tint, as a soft block */
#metagent-settings-overlay .metagent-sw-hotkey-row.has-conflict {
  padding: 6px 8px;
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 6%, transparent);
  border-radius: 8px;
}

.metagent-hotkey-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
  padding-right: 8px;
}

#metagent-settings-overlay .metagent-hotkey-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #FFFFFF;
}

#metagent-settings-overlay .metagent-hotkey-desc {
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--metagent-ui-muted);
}

#metagent-settings-overlay .metagent-hotkey-conflict-msg {
  font-size: 10px;
  font-weight: 600;
  color: var(--metagent-danger-text, #FDA4AF);
  background: color-mix(in srgb, var(--metagent-danger, #F43F5E) 15%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #F43F5E) 30%, transparent);
  padding: 1px 4px;
  border-radius: 3px;
}

.metagent-hotkey-action {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* A strategy hotkey without Alt or Ctrl/Cmd: a warning inside the recorder button,
   in the same type and colour as the Settings warnings (.metagent-sw-warn) */
.metagent-hotkey-warn-msg {
  margin-left: 6px;
  font-size: 11px;
  white-space: nowrap;
  color: var(--metagent-ui-warn);
}

/* Recorder button: one fixed size for every combination and for "Press keys…";
   only the keys inside change. Fits "Ctrl + Alt + Shift + <key>"; longer is clipped. */
#metagent-settings-overlay .metagent-hotkey-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 184px;
  height: 26px;
  min-width: 0;
  padding: 0 6px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 30%, transparent);
  border-radius: 6px;
  font-family: inherit;
  font-size: 10.5px;
  color: #E2E8F0;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
  user-select: none;
}

#metagent-settings-overlay .metagent-hotkey-btn:hover {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 16%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 50%, transparent);
  color: #FFFFFF;
}

#metagent-settings-overlay .metagent-hotkey-btn.is-recording {
  background: color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 16%, transparent);
  border-color: var(--metagent-secondary-light, #38BDF8);
  color: var(--metagent-secondary-light, #38BDF8);
  box-shadow: 0 0 12px color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 35%, transparent);
  animation: metagent-pulse 1s infinite alternate;
}

/* Key chips: neutral pills, small caps */
#metagent-settings-overlay .metagent-kbd {
  display: inline-block;
  padding: 2px 6px;
  font-family: inherit;
  font-size: 9.5px;
  white-space: nowrap;
  font-weight: 600;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--metagent-ui-text);
  background: rgba(255, 255, 255, 0.07);
  border: none;
  border-radius: 999px;
  box-shadow: none;
}

.metagent-sw-kbd-plus {
  font-size: 9px;
  color: var(--metagent-ui-muted);
}

/* === styles/settings/narrow.css === */
/* MetAgent — Settings & Alerts: narrow layout (phones, small windows)
   Loads after shell.css / forms.css / hotkeys.css: its rules override them at the same specificity. */

/* ── Narrow (phones, small windows): one column ── */
@media (max-width: 680px) {
  #metagent-settings-overlay,
  #metagent-notifications-overlay {
    padding: 8px;
  }

  #metagent-settings-overlay .metagent-settings-card,
  #metagent-notifications-overlay .metagent-notifications-card {
    width: calc(100vw - 16px);
    max-width: calc(100vw - 16px);
    height: calc(100vh - 16px);
    max-height: calc(100vh - 16px);
  }

  .metagent-sw-layout {
    flex-direction: column;
  }

  #metagent-settings-overlay .metagent-modal-header,
  #metagent-notifications-overlay .metagent-modal-header {
    min-height: 52px;
    padding: 0 12px 0 16px;
  }

  .metagent-sw-pane {
    padding: 14px 16px;
  }

  .metagent-sw-split,
  .metagent-sw-form-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  /* Two rows here: lift the fixed 52px footer height (styles/base.css) so the buttons aren't clipped */
  #metagent-settings-overlay .metagent-sw-footer {
    flex-wrap: wrap;
    height: auto;
    min-height: 52px;
    padding: 8px 12px;
  }

  .metagent-sw-message {
    flex-basis: 100%;
  }

  .metagent-sw-actions {
    width: 100%;
  }

  #metagent-settings-overlay .metagent-hotkey-btn {
    width: 152px;
  }
}

/* === styles/notifications/frame.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent — Alerts window: pane visibility, count badge, footer
   Shared two-pane window shell, header, card sizing, focus rings,
   field variables, and narrow layout come from styles/settings/
   (shell.css, forms.css, narrow.css, loaded earlier).
   ────────────────────────────────────────────────────────────── */

.metagent-notif-pane.is-hidden,
.metagent-notif-view.is-hidden {
  display: none;
}

/* A channel's Setup | How to switch: Settings' group switch, across the whole pane */
.metagent-notif-seg {
  flex: none;
  width: 100%;
}

.metagent-notif-view {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.metagent-autosave-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--metagent-ok-text, #34D399);
}

.metagent-autosave-dot {
  flex: none;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--metagent-ok, #10B981);
  box-shadow: 0 0 6px var(--metagent-ok, #10B981);
  display: inline-block;
}

/* A channel problem (failed test, missing credentials) shown in the same place for a few seconds */
.metagent-autosave-tag.is-error {
  color: var(--metagent-ui-error);
}

.metagent-autosave-tag.is-error .metagent-autosave-dot {
  background: var(--metagent-ui-error);
  box-shadow: 0 0 6px var(--metagent-ui-error);
}

.metagent-btn-done {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 18px;
  font-size: 12px;
  font-weight: 700;
  background: linear-gradient(135deg, var(--metagent-secondary, #8B5CF6) 0%, var(--metagent-secondary-deep, #7C3AED) 100%);
  border: 1px solid color-mix(in srgb, var(--metagent-secondary-light, #A78BFA) 45%, transparent);
  border-radius: 8px;
  color: var(--metagent-on-secondary, #FFFFFF);
  cursor: pointer;
  box-shadow: 0 2px 8px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}

.metagent-btn-done:hover {
  background: linear-gradient(135deg, var(--metagent-secondary-deep, #9333EA) 0%, var(--metagent-secondary-deeper, #6D28D9) 100%);
  box-shadow: 0 3px 12px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 50%, transparent);
  transform: translateY(-1px);
}

.metagent-btn-done:active {
  transform: scale(0.97);
}

@media (max-width: 680px) {
  #metagent-notifications-overlay .metagent-notif-footer {
    flex-wrap: wrap;
    height: auto;
    min-height: 50px;
    padding: 8px 12px 8px 16px;
  }
}

/* ── Preset emphasis (see the matching block in cards/emphasis.css) ── */
.metagent-btn-done {
  filter: var(--metagent-lift, none);
}

.metagent-btn-done:not(:focus-visible) {
  outline: var(--metagent-btn-ring, none);
  outline-offset: -1px;
}

/* === styles/notifications/channels.css === */
/* MetAgent — Alerts: the Telegram and Discord panes (setup form, status chip, test button, how-to steps).
   Fields, labels and hints are Settings' (styles/settings/forms.css, shell.css). */

/* ── Heading row: logo, name and intro, status chip, on/off switch ── */
.metagent-channel-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.metagent-channel-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1 1 auto;
  min-width: 0;
}

.metagent-channel-icon {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.metagent-channel-icon.is-telegram {
  background: linear-gradient(135deg, color-mix(in srgb, var(--metagent-glow, #0088CC) 22%, transparent) 0%, color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 16%, transparent) 100%);
  border: 1px solid color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 42%, transparent);
  color: var(--metagent-secondary-light, #38BDF8);
  box-shadow: 0 0 10px color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 25%, transparent);
}

.metagent-channel-icon.is-discord {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 48%, transparent);
  color: var(--metagent-secondary-pale, #DDD6FE);
  box-shadow: 0 0 10px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
}

/* ── Status chip ── */
.metagent-permission-chip {
  flex: none;
  display: inline-grid;
  align-items: center;
  justify-items: center;
  padding: 3px 8px;
  border-radius: 12px;
  font-size: 10.5px;
  font-weight: 600;
  user-select: none;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}

/* Invisible copy of the longest status, stacked with the real one: it sets the chip's
   width, so changing status never moves the heading. Left padding = dot (5px) + gap (5px). */
.metagent-permission-chip::before {
  content: "Setup Required";
  grid-area: 1 / 1;
  height: 0;
  padding-left: 10px;
  overflow: hidden;
  visibility: hidden;
  white-space: nowrap;
}

.metagent-chip-content {
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.metagent-chip-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  display: inline-block;
}

.metagent-permission-chip.is-active {
  background: color-mix(in srgb, var(--metagent-ok, #10B981) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-ok, #10B981) 38%, transparent);
  color: var(--metagent-ok-text, #34D399);
}

.metagent-permission-chip.is-active .metagent-chip-dot {
  background: var(--metagent-ok, #10B981);
  box-shadow: 0 0 6px var(--metagent-ok, #10B981);
}

.metagent-permission-chip.is-setup {
  background: color-mix(in srgb, var(--metagent-warn, #F59E0B) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-warn, #F59E0B) 30%, transparent);
  color: var(--metagent-warn-text, #FBBF24);
}

.metagent-permission-chip.is-setup .metagent-chip-dot {
  background: var(--metagent-warn, #F59E0B);
}

.metagent-permission-chip.is-disabled {
  background: color-mix(in srgb, var(--metagent-danger, #EF4444) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #EF4444) 30%, transparent);
  color: var(--metagent-danger-text, #F87171);
}

.metagent-permission-chip.is-disabled .metagent-chip-dot {
  background: var(--metagent-danger, #EF4444);
}

/* ── Credential fields ── */
.metagent-notif-fields {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.metagent-notif-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.metagent-guide-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0;
  font-size: 11px;
  font-weight: 500;
  color: var(--metagent-secondary-light, #38BDF8);
  background: transparent;
  border: none;
  cursor: pointer;
  text-decoration: none;
  transition: color 0.15s ease;
}

.metagent-guide-link-btn:hover {
  color: var(--metagent-secondary-soft, #7DD3FC);
  text-decoration: underline;
}

.metagent-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

/* Room for the eye button */
.metagent-notif-input.metagent-has-eye {
  padding-right: 34px;
}

/* A token: masked text field, so the browser doesn't offer to save it as a password */
.metagent-notif-input.metagent-is-masked {
  -webkit-text-security: disc;
}

.metagent-notif-input.metagent-is-masked::placeholder {
  -webkit-text-security: none;
}

/* Test pressed with this field empty or wrong. Beats the field's :hover and :focus borders. */
.metagent-notif-input.metagent-sw-input.is-invalid {
  border-color: var(--metagent-ui-field-error, #EF4444);
}

.metagent-input-eye-btn {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 3px;
  color: var(--metagent-ui-muted);
  background: transparent;
  border: none;
  border-radius: 5px;
  cursor: pointer;
  transition: color 0.15s ease;
}

.metagent-input-eye-btn:hover {
  color: var(--metagent-ui-text);
}

.metagent-input-eye-btn.is-revealed {
  color: var(--metagent-secondary-light, #38BDF8);
}

/* ── Footer row of the form: where it is stored, Test button ── */
.metagent-channel-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 14px;
  border-top: 1px solid var(--metagent-ui-line);
}

.metagent-channel-test-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}

.metagent-channel-test-btn:active {
  transform: scale(0.97);
}

.metagent-channel-test-btn.is-telegram {
  background: linear-gradient(135deg, color-mix(in srgb, var(--metagent-glow, #0088CC) 25%, transparent) 0%, color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 20%, transparent) 100%);
  border: 1px solid color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 45%, transparent);
  color: var(--metagent-secondary-light, #38BDF8);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--metagent-glow, #0088CC) 25%, transparent);
}

.metagent-channel-test-btn.is-telegram:hover {
  background: linear-gradient(135deg, var(--metagent-secondary-deep, #0284C7) 0%, var(--metagent-secondary-deeper, #2563EB) 100%);
  border-color: var(--metagent-secondary-light, #38BDF8);
  color: var(--metagent-on-secondary, #FFFFFF);
  box-shadow: 0 4px 12px color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 45%, transparent);
  transform: translateY(-1px);
}

.metagent-channel-test-btn.is-discord {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 50%, transparent);
  color: var(--metagent-secondary-pale, #DDD6FE);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
}

.metagent-channel-test-btn.is-discord:hover {
  background: linear-gradient(135deg, var(--metagent-secondary, #8B5CF6) 0%, var(--metagent-secondary-deep, #7C3AED) 100%);
  border-color: var(--metagent-secondary-light, #A78BFA);
  color: var(--metagent-on-secondary, #FFFFFF);
  box-shadow: 0 4px 12px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 45%, transparent);
  transform: translateY(-1px);
}

/* ── How to ── */
.metagent-guide-steps {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.metagent-guide-step-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--metagent-ui-text);
}

.metagent-guide-step-row b {
  font-weight: 600;
  color: #FFFFFF;
}

.metagent-guide-num {
  flex: none;
  width: 20px;
  height: 20px;
  margin-top: -1px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 45%, transparent);
  color: var(--metagent-secondary-pale, #DDD6FE);
  font-size: 10.5px;
  font-weight: 700;
}

.metagent-guide-step-row a {
  color: var(--metagent-secondary-light, #38BDF8);
  text-decoration: none;
}

.metagent-guide-step-row a:hover {
  color: var(--metagent-secondary-soft, #7DD3FC);
  text-decoration: underline;
}

.metagent-guide-step-row a b {
  color: inherit;
}

.metagent-guide-step-row code {
  padding: 1px 5px;
  border-radius: 4px;
  font-family: ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 18%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent);
  color: var(--metagent-secondary-pale, #DDD6FE);
}

/* Phones: the chip moves under the intro so the name keeps its width */
@media (max-width: 440px) {
  .metagent-channel-head {
    flex-wrap: wrap;
  }

  .metagent-channel-text {
    flex-basis: calc(100% - 42px);
  }

  .metagent-channel-head .metagent-permission-chip {
    margin-left: 42px;
  }

  .metagent-channel-head .metagent-switch {
    margin-left: auto;
  }
}

/* === styles/notifications/watchlist.css === */
/* MetAgent — Alerts: the watchlist pane */

/* Watchlist UI */
.metagent-watchlist-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* Settings' section title */
.metagent-watchlist-title {
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
}

.metagent-watchlist-clear-btn {
  background: transparent;
  border: none;
  color: var(--metagent-ui-muted);
  font-size: 11px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.metagent-watchlist-clear-btn:hover {
  color: var(--metagent-danger, #EF4444);
  background: color-mix(in srgb, var(--metagent-danger, #EF4444) 10%, transparent);
}

.metagent-watchlist-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: hsl(var(--metagent-bg-h, 254.5) 56.9% 10% / 0.72);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 22%, transparent);
  padding: 8px 11px;
  border-radius: 9px;
  gap: 9px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}

.metagent-watchlist-pill {
  display: inline-flex;
  align-items: center;
  padding: 1.5px 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 40%, transparent);
  color: var(--metagent-secondary-pale, #DDD6FE);
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.3px;
}

.metagent-watchlist-del-btn {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--metagent-danger, #EF4444) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-danger, #EF4444) 25%, transparent);
  color: var(--metagent-danger-text, #F87171);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 10.5px;
  font-weight: bold;
  line-height: 1;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.15s ease;
  flex-shrink: 0;
}

.metagent-watchlist-del-btn:hover {
  background: color-mix(in srgb, var(--metagent-danger, #EF4444) 25%, transparent);
  border-color: var(--metagent-danger, #EF4444);
  color: #FFFFFF;
  transform: scale(1.05);
}

.metagent-watchlist-type-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.3px;
  padding: 2.5px 7px;
  border-radius: 4px;
  cursor: pointer;
  border: 1px solid transparent;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
  user-select: none;
  line-height: 1;
}

.metagent-watchlist-type-chip.is-dlmm {
  background: color-mix(in srgb, var(--metagent-dlmm, #8B5CF6) 15%, transparent);
  border-color: color-mix(in srgb, var(--metagent-dlmm, #8B5CF6) 35%, transparent);
  color: var(--metagent-dlmm-text, #C4B5FD);
}

.metagent-watchlist-type-chip.is-dlmm:hover {
  background: color-mix(in srgb, var(--metagent-dlmm, #8B5CF6) 25%, transparent);
  border-color: color-mix(in srgb, var(--metagent-dlmm, #8B5CF6) 60%, transparent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--metagent-dlmm, #8B5CF6) 25%, transparent);
}

.metagent-watchlist-type-chip.is-damm {
  background: color-mix(in srgb, var(--metagent-damm, #38BDF8) 15%, transparent);
  border-color: color-mix(in srgb, var(--metagent-damm, #38BDF8) 35%, transparent);
  color: var(--metagent-damm-text, #7DD3FC);
}

.metagent-watchlist-type-chip.is-damm:hover {
  background: color-mix(in srgb, var(--metagent-damm, #38BDF8) 25%, transparent);
  border-color: color-mix(in srgb, var(--metagent-damm, #38BDF8) 60%, transparent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--metagent-damm, #38BDF8) 25%, transparent);
}

.metagent-watchlist-type-chip.is-all {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 15%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 35%, transparent);
  color: var(--metagent-secondary-soft, #C4B5FD);
}

.metagent-watchlist-type-chip.is-all:hover {
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 60%, transparent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 25%, transparent);
}

.metagent-watchlist-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px 16px;
  text-align: center;
  gap: 7px;
}

.metagent-watchlist-empty-icon {
  width: 42px;
  height: 42px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 28%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--metagent-secondary-light, #A78BFA);
  margin-bottom: 2px;
}

.metagent-watchlist-empty-title {
  font-size: 12px;
  font-weight: 700;
  color: #E4E4E7;
}

.metagent-watchlist-empty-desc {
  font-size: 10px;
  color: #71717A;
  max-width: 250px;
  line-height: 1.4;
}

#metagent-pending-notifs-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.metagent-watchlist-main {
  min-width: 0;
  flex: 1;
}

.metagent-watchlist-head {
  display: flex;
  align-items: baseline;
  gap: 7px;
  margin-bottom: 4px;
  overflow: hidden;
}

.metagent-watchlist-name {
  color: var(--metagent-ui-name-text, #E4E4E7);
  font-size: 11px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metagent-copy-notif-addr {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--metagent-ui-addr-text, #71717A);
  font-family: monospace;
  font-size: 9.5px;
  cursor: pointer;
  user-select: none;
  max-width: 100%;
  transition: color 0.15s ease;
}

.metagent-copy-notif-addr:hover {
  color: var(--metagent-secondary-soft, #C4B5FD);
}

.metagent-notif-addr-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metagent-notif-addr-text.is-copied {
  color: var(--metagent-ok, #10B981);
  font-weight: bold;
}

.metagent-watchlist-copy-icon {
  opacity: 0.7;
  flex-shrink: 0;
  pointer-events: none;
}

.metagent-watchlist-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
`;

  // src/theme.js
  var DEFAULT_ID = "default";
  var ROOTS = ".metagent-root";
  var LOGO_SELECTOR = ".metagent-logo";
  var WHITE = "#FFFFFF";
  var DARK = "#0B0718";
  var themePresets = Object.freeze([
    { id: DEFAULT_ID, name: "Default", primary: "#251648", secondary: "#8B5CF6", tertiary: "#FF5A1F" },
    { id: "amethyst", name: "Amethyst", primary: "#723CD6", secondary: "#FCFFFF", tertiary: "#EDB158" },
    { id: "blaze", name: "Blaze", primary: "#EE5001", secondary: "#FCFFFF", tertiary: "#C8FD03" },
    { id: "candy", name: "Candy", primary: "#7BDFF2", secondary: "#FCFFFF", tertiary: "#F2B5D4" },
    { id: "jungle", name: "Jungle", primary: "#012B1D", secondary: "#01B36C", tertiary: "#FEB192" },
    { id: "crimson", name: "Crimson", primary: "#6D0317", secondary: "#E52150", tertiary: "#F4EB06" },
    { id: "midnight", name: "Midnight", primary: "#04183B", secondary: "#2C92E5", tertiary: "#ED1F9E" }
  ].map((p) => Object.freeze(p)));
  var STATUS = Object.freeze({
    amethyst: { ok: ["#10B981", "#34D399"], warn: ["#FFF200", "#FFF68F"], danger: ["#F43F5E", "#FDA4AF"] },
    blaze: { ok: ["#10B981", "#34D399"], warn: ["#FACC15", "#FDE047"], danger: ["#FF3D7F", "#FF9EBF"] },
    candy: { ok: ["#22C55E", "#4ADE80"], warn: ["#F59E0B", "#FCD34D"], danger: ["#FF4A33", "#FF9C8F"] },
    jungle: { ok: ["#76E9BB", "#A7F3D0"], warn: ["#F59E0B", "#FCD34D"], danger: ["#F43F5E", "#FDA4AF"] },
    crimson: { ok: ["#10B981", "#34D399"], warn: ["#FB923C", "#FDBA74"], danger: ["#FF8FA3", "#FFD6DE"] },
    midnight: { ok: ["#22C55E", "#4ADE80"], warn: ["#F59E0B", "#FCD34D"], danger: ["#FF4A33", "#FF9C8F"] }
  });
  var STATUS_ROLES = Object.freeze(["ok", "warn", "danger", "dlmm", "damm", "top"]);
  var OUTLINED = /* @__PURE__ */ new Set(["amethyst", "blaze", "candy", "midnight"]);
  var EMPHASIS = Object.freeze({
    "--metagent-ring": "1px solid color-mix(in srgb, currentColor 55%, transparent)",
    "--metagent-btn-ring": "1px solid rgba(0, 0, 0, 0.35)",
    "--metagent-lift": "drop-shadow(0 2px 4px rgba(0, 0, 0, 0.55))"
  });
  function findThemePreset(id) {
    return themePresets.find((p) => p.id === id) || themePresets[0];
  }
  function toRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, n >> 8 & 255, n & 255];
  }
  function toHex(rgb) {
    return "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function toLinear(c) {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }
  function mix(a, b, weight) {
    const ca = toRgb(a), cb = toRgb(b);
    return toHex(ca.map((c, i) => c * weight + cb[i] * (1 - weight)));
  }
  function hue(hex) {
    const [r, g, b] = toRgb(hex).map((c) => c / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d === 0) return 0;
    let h2;
    if (max === r) h2 = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h2 = (b - r) / d + 2;
    else h2 = (r - g) / d + 4;
    return Math.round(h2 * 600) / 10;
  }
  function luminance(hex) {
    const [r, g, b] = toRgb(hex).map(toLinear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function readableOn(backgrounds) {
    const worst = (fg) => Math.min(...backgrounds.map((bg) => contrast(fg, bg)));
    return worst(WHITE) >= worst(DARK) ? WHITE : DARK;
  }
  function glowOf(p) {
    const rgb = toRgb(p.secondary);
    const nearWhite = luminance(p.secondary) > 0.8 && Math.max(...rgb) - Math.min(...rgb) < 26;
    return nearWhite ? mix(p.primary, WHITE, 0.6) : p.secondary;
  }
  var LOGO_GLOW_ROLE = Object.freeze({
    default: "tertiary",
    amethyst: "tertiary",
    blaze: "tertiary",
    crimson: "tertiary",
    candy: "primary",
    jungle: "secondary",
    midnight: "secondary"
  });
  var LOGO_GLOW_ALPHA = 0.35;
  function oklab(hex) {
    const [r, g, b] = toRgb(hex).map(toLinear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    ];
  }
  function distance(a, b) {
    const x = oklab(a), y = oklab(b);
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  }
  function headerBg(p) {
    const h2 = hue(p.primary) / 360, s = 0.5, l = 0.12;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, k = 2 * l - q;
    const ch = (t) => {
      t = (t + 1) % 1;
      if (t < 1 / 6) return k + (q - k) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return k + (q - k) * (2 / 3 - t) * 6;
      return k;
    };
    return toHex([ch(h2 + 1 / 3), ch(h2), ch(h2 - 1 / 3)].map((c) => c * 255));
  }
  function logoGlow(p) {
    const base = findThemePreset(DEFAULT_ID);
    const target = LOGO_GLOW_ALPHA * distance(base.tertiary, headerBg(base));
    const colour = p[LOGO_GLOW_ROLE[p.id] || "tertiary"];
    const alpha = Math.min(0.5, Math.max(0.2, target / distance(colour, headerBg(p))));
    return { colour, alpha: Math.round(alpha * 1e3) / 1e3 };
  }
  var varsCache = /* @__PURE__ */ new Map();
  function themeVars(id) {
    const p = findThemePreset(id);
    const cached = varsCache.get(p.id);
    if (cached) return cached;
    if (p.id === DEFAULT_ID) {
      const empty = Object.freeze({});
      varsCache.set(p.id, empty);
      return empty;
    }
    const s = p.secondary, t = p.tertiary;
    const accent = mix(t, WHITE, 0.8);
    const g = glowOf(p);
    const deep = mix(g, "#000000", 0.85);
    const deeper = mix(g, "#000000", 0.7);
    const status = {
      ...STATUS[p.id],
      dlmm: [g, mix(g, WHITE, 0.45)],
      // Lighter shade of the glow; a glow that's already pale (Candy) gets a darker one
      damm: luminance(g) > 0.5 ? [mix(g, "#000000", 0.6), mix(g, WHITE, 0.8)] : [mix(g, WHITE, 0.4), mix(g, WHITE, 0.15)],
      top: [t, mix(t, WHITE, 0.6)]
    };
    const lg = logoGlow(p);
    const statusVars = {};
    for (const role of STATUS_ROLES) {
      const [base, text] = status[role];
      statusVars[`--metagent-${role}`] = base;
      statusVars[`--metagent-${role}-text`] = text;
      statusVars[`--metagent-${role}-deep`] = mix(base, "#000000", 0.85);
    }
    const vars = Object.freeze({
      ...statusVars,
      "--metagent-bg-h": String(hue(p.primary)),
      // Lightness of the window's top glow; dimmer than Default's so the
      // background keeps the preset's colour instead of a bright spotlight
      "--metagent-bg-glow": "12.5%",
      "--metagent-secondary": s,
      "--metagent-glow": g,
      "--metagent-secondary-soft": mix(g, WHITE, 0.55),
      "--metagent-secondary-light": mix(g, WHITE, 0.75),
      "--metagent-secondary-pale": mix(g, WHITE, 0.3),
      "--metagent-secondary-deep": deep,
      "--metagent-secondary-deeper": deeper,
      "--metagent-tertiary": t,
      "--metagent-tertiary-soft": mix(t, WHITE, 0.6),
      "--metagent-accent": accent,
      "--metagent-on-secondary": readableOn([s, deep, deeper]),
      "--metagent-on-tertiary": readableOn([t, accent]),
      "--metagent-logo-glow": `rgba(${toRgb(lg.colour).join(", ")}, ${lg.alpha})`,
      ...OUTLINED.has(p.id) ? EMPHASIS : {}
    });
    varsCache.set(p.id, vars);
    return vars;
  }
  var VAR_NAMES = [...new Set(themePresets.flatMap((p) => Object.keys(themeVars(p.id))))];
  function createThemeSingleton() {
    let currentId = DEFAULT_ID;
    let paintId = null;
    let refCount = 0;
    const listeners = /* @__PURE__ */ new Set();
    let echoes = [];
    let stopWatch = null;
    const themeStore = createStore(KEYS.theme, { sanitize: (id) => findThemePreset(id).id });
    const getThemeId2 = () => currentId;
    function paintTheme2(el) {
      if (!el?.style) return;
      const vars = themeVars(paintId ?? currentId);
      for (const name of VAR_NAMES) {
        if (vars[name]) el.style.setProperty(name, vars[name]);
        else el.style.removeProperty(name);
      }
    }
    function themeLogo2(id = currentId) {
      return extApi.runtime.getURL(`icons/logos/${findThemePreset(id).id}.png`);
    }
    function applyTheme2(id) {
      const before = currentId;
      currentId = findThemePreset(id).id;
      if (currentId !== before) {
        for (const fn of listeners) {
          try {
            fn(currentId);
          } catch (e) {
            console.warn("[MetAgent] Theme listener failed:", e);
          }
        }
      }
      if (typeof document === "undefined") return;
      $$(ROOTS).forEach(paintTheme2);
      const logo = themeLogo2(paintId ?? currentId);
      $$(LOGO_SELECTOR).forEach((img) => {
        if (img.getAttribute("src") !== logo) img.setAttribute("src", logo);
      });
    }
    function saveTheme2(id) {
      const preset = findThemePreset(id);
      if (preset.id !== currentId) echoes.push(preset.id);
      applyTheme2(preset.id);
      return themeStore.set(preset.id).then(
        () => true,
        (e) => {
          console.warn("[MetAgent] Could not save the colour preset:", e.message);
          return false;
        }
      );
    }
    function startTheme2(opts = void 0) {
      if (opts?.paintAs) paintId = findThemePreset(opts.paintAs).id;
      refCount++;
      if (refCount > 1) {
        if (opts?.hasInitial) applyTheme2(opts.initial);
        else applyTheme2(currentId);
        return;
      }
      if (opts?.hasInitial) applyTheme2(opts.initial);
      else themeStore.load().then(applyTheme2);
      try {
        stopWatch = themeStore.watch(onStored);
      } catch {
      }
    }
    function onStored(id) {
      const own = echoes.indexOf(findThemePreset(id).id);
      if (own >= 0) {
        echoes = echoes.slice(own + 1);
        if (echoes.length) return;
      }
      applyTheme2(id);
    }
    function onThemeChange2(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
    function stopTheme2() {
      if (refCount <= 0) return;
      refCount--;
      if (refCount > 0) return;
      try {
        stopWatch?.();
      } catch {
      }
      stopWatch = null;
    }
    return { getThemeId: getThemeId2, paintTheme: paintTheme2, themeLogo: themeLogo2, applyTheme: applyTheme2, saveTheme: saveTheme2, startTheme: startTheme2, stopTheme: stopTheme2, onThemeChange: onThemeChange2 };
  }
  var themeSingleton = globalThis.__METAGENT_THEME__ || (globalThis.__METAGENT_THEME__ = createThemeSingleton());
  var { getThemeId, paintTheme, themeLogo, applyTheme, saveTheme, startTheme, stopTheme, onThemeChange } = themeSingleton;

  // src/state.js
  var defaultFilterState = {
    poolType: "all",
    // "all" | "dlmm" | "damm" (DAMM v2; the watchlist and alerts use the same names)
    binSteps: ["all"],
    // array of bin steps, e.g. ["all"] or ["25", "50", "80"]
    baseFees: ["all"],
    // array of base fee tiers, e.g. ["all"] or ["0.5", "1"]
    minVolume: 0,
    // number: minimum 24h volume in USD
    minFeeTvlRatio: 0,
    // number: minimum 24h fees/TVL yield percentage (e.g. 25 for 25%+)
    onlyWithTvl: false,
    // boolean: only show pools with active TVL (>= $1, excluding micro-dust)
    hideGapped: false,
    // boolean: hide pools with a price-gap warning (> PRICE_GAP_WARN_PCT)
    onlyTrustedQuotes: true,
    // boolean (on by default, user can turn it off): only allow pools paired against authentic SOL, USDC, USDT or verified majors
    sortBy: "volume",
    // "volume" | "fees" | "ratio" | "tvl"
    topN: 3
    // 3 | 5 | 10 | 999 ("all")
  };
  var defaultHotkeys = {
    toggleWidget: { id: "toggleWidget", code: "KeyM", keyChar: "M", alt: true, ctrl: false, shift: false, label: "Alt + M", name: "Toggle Widget", desc: "Expand or collapse the MetAgent window" },
    openSettings: { id: "openSettings", code: "KeyS", keyChar: "S", alt: true, ctrl: false, shift: false, label: "Alt + S", name: "Open Settings", desc: "Strategies, wallet, backup and all hotkeys" },
    toggleFilter: { id: "toggleFilter", code: "KeyF", keyChar: "F", alt: true, ctrl: false, shift: false, label: "Alt + F", name: "Open Filters", desc: "Configure pool filters and sort rules" },
    copyTopPool: { id: "copyTopPool", code: "KeyC", keyChar: "C", alt: true, ctrl: false, shift: false, label: "Alt + C", name: "Copy Top Pool CA", desc: "Copy the address of the #1 ranked Meteora pool" },
    openTop1Pool: { id: "openTop1Pool", code: "Digit1", keyChar: "1", alt: true, ctrl: false, shift: false, label: "Alt + 1", name: "Open #1 Pool", desc: "Open the #1 pool on Meteora" },
    openTop2Pool: { id: "openTop2Pool", code: "Digit2", keyChar: "2", alt: true, ctrl: false, shift: false, label: "Alt + 2", name: "Open #2 Pool", desc: "Open the #2 pool on Meteora" },
    openTop3Pool: { id: "openTop3Pool", code: "Digit3", keyChar: "3", alt: true, ctrl: false, shift: false, label: "Alt + 3", name: "Open #3 Pool", desc: "Open the #3 pool on Meteora" },
    toggleNotifications: { id: "toggleNotifications", code: "KeyP", keyChar: "P", alt: true, ctrl: false, shift: false, label: "Alt + P", name: "Toggle Notifications", desc: "Open your notifications settings" }
  };
  function cloneFilterState(fs = defaultFilterState) {
    return {
      ...fs,
      binSteps: [...fs.binSteps || ["all"]],
      baseFees: [...fs.baseFees || ["all"]]
    };
  }
  var state = {
    tabId: null,
    // this tab's id (asked once from the background), scopes alerts to the tab that set them
    mode: "token",
    // "token": a token's pools | "wallet": a wallet's LP history (src/scan/wallet.js)
    wallet: null,
    // the wallet on screen in wallet mode
    walletView: null,
    // wallet mode: { filter, unit, pages, summary, page, loading, error, seq } (newWalletView)
    currentMint: null,
    currentAddressKind: "unknown",
    currentTokenMint: null,
    currentTokenSymbol: null,
    currentTokenName: null,
    cachedAllPools: [],
    cachedMarketCap: null,
    cachedCoingeckoData: false,
    // the shown data came (partly) from CoinGecko: show its credit
    cachedRugCheck: null,
    dexListingWaitUntil: 0,
    // Date.now() limit for a pool DexScreener hasn't listed yet to keep shimmering
    scanStartedAt: 0,
    // performance.now() of the last token scan, for the timing log
    rugGateDismissedMint: null,
    isRugDrawerOpen: false,
    widgetEl: null,
    widgetCorner: null,
    // "top-left" | "top-right" | "bottom-left" | "bottom-right" (src/widget/position.js)
    isCollapsed: false,
    autoCollapsed: false,
    // folded by MetAgent itself (non-token page), not by the user
    isFilterMenuOpen: false,
    isSettingsOpen: false,
    isNotificationsOpen: false,
    notificationsActiveTab: null,
    // last section of the alerts window ("telegram" | "discord" | "watchlist")
    isRecordingHotkey: null,
    isScanning: false,
    isRefreshing: false,
    autoPollTimer: null,
    pollFailures: 0,
    // consecutive failed auto-polls (drives the backoff)
    lastRefreshAt: 0,
    // when the last poll or scan answered (Date.now()), for catching up on focus
    lastPayloadSeq: 0,
    // `seq` of the background payload on screen (older ones arriving late are dropped)
    deferredResult: null,
    // { result, mint }: update that arrived while the filter modal was open
    notifyDraft: null,
    // { mint, type }: alert type picked in the notify card but not saved yet
    filterState: cloneFilterState(defaultFilterState),
    draftFilterState: cloneFilterState(defaultFilterState),
    hotkeys: structuredClone(defaultHotkeys)
  };
  function newWalletView() {
    return {
      // hide: tokens hidden from the list, [{ term (address or ticker), label (what its chip shows) }]
      filter: { token: "", hide: [], status: "open", range: "all", from: "", to: "", showEmpty: false },
      unit: "usd",
      // amounts in "usd" or "sol" (per view, not stored)
      pages: {},
      // page number -> WalletLpReply (src/shared/protocol.js)
      // The filter as sent (walletRequestFilter), computed once per filter or Refresh: a preset
      // range's `from` must stay the same, or each request would be a new query in the background
      request: null,
      summary: null,
      // WalletLpSummary of the filter (the newest reply's)
      summaryStopped: false,
      // counting the summary stopped early (round limit, or no answer after retries): its numbers are partial
      page: 1,
      // the page on screen
      loading: false,
      progress: null,
      // { done, total }: open pools read so far while a page loads
      error: null,
      // message of the last failed load
      seq: 0,
      // increases with every load, so only the newest reply is shown
      epoch: 0,
      // bumped on refresh / filter change to cancel stale strategy & bin requests/retries
      strategies: {},
      // position address -> LpStrategy, null (unknown) or "loading"
      strategyTries: {},
      // position address -> times its strategy was asked for
      strategyRetry: /* @__PURE__ */ new Set(),
      // positions whose strategy is due another try
      bins: {},
      // open DLMM position address -> LpBins, null (couldn't be read) or "loading"
      binTries: {}
      // position address -> failed reads of its bins
    };
  }
  var isDefaultMulti = (cur, def) => {
    if (!Array.isArray(cur) || cur.length === 0) return true;
    return cur.length === def.length && cur.every((v, i) => v === def[i]);
  };
  function isFilterActive() {
    const fs = state.filterState;
    const d = defaultFilterState;
    return fs.poolType !== d.poolType || !isDefaultMulti(fs.binSteps, d.binSteps) || !isDefaultMulti(fs.baseFees, d.baseFees) || fs.minVolume !== d.minVolume || fs.minFeeTvlRatio !== d.minFeeTvlRatio || fs.onlyWithTvl !== d.onlyWithTvl || fs.hideGapped !== d.hideGapped || fs.onlyTrustedQuotes !== d.onlyTrustedQuotes || fs.sortBy !== d.sortBy || fs.topN !== d.topN;
  }
  function resetFilterState() {
    state.filterState = cloneFilterState(defaultFilterState);
    state.draftFilterState = cloneFilterState(defaultFilterState);
  }
  function resetDraftFilterState() {
    state.draftFilterState = cloneFilterState(defaultFilterState);
  }
  function poolWaitsForDexListing(pool) {
    return pool.awaitingDexListing && Date.now() < state.dexListingWaitUntil;
  }
  function isRugGateBlocking() {
    if (!state.cachedRugCheck || state.cachedRugCheck.status !== "danger") return false;
    const resolvedMint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint;
    return !resolvedMint || state.rugGateDismissedMint !== resolvedMint;
  }

  // src/ui/window.js
  var windows = [];
  var FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
  var hotkeyHandler = null;
  function setWindowHotkeyHandler(fn) {
    hotkeyHandler = fn;
  }
  var escapeBound = false;
  function onWindowEscape(e) {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const open = windows.find((w) => w.isOpen());
    if (!open) return;
    e.preventDefault();
    open.escape();
  }
  function ensureEscapeListener() {
    if (escapeBound || typeof window === "undefined") return;
    escapeBound = true;
    window.addEventListener("keydown", onWindowEscape);
  }
  function stopOverlayWindows() {
    for (const w of windows) {
      try {
        w.destroy?.();
      } catch {
      }
    }
    hotkeyHandler = null;
    if (!escapeBound || typeof window === "undefined") return;
    window.removeEventListener("keydown", onWindowEscape);
    escapeBound = false;
  }
  function isVisibleFocusable(el) {
    if (el.hidden) return false;
    if (typeof getComputedStyle === "function" && getComputedStyle(el)?.visibility === "hidden") return false;
    if (typeof el.getClientRects === "function") return el.getClientRects().length > 0;
    return el.offsetParent !== null;
  }
  function overlayWindow(opts) {
    let overlay = null;
    let card = null;
    let lastFocus = null;
    const closeListeners = [];
    let exitRun = 0;
    function hide() {
      exitRun++;
      overlay?.classList.remove("metagent-modal-open", "metagent-modal-closing");
    }
    function playExit() {
      if (!overlay?.isConnected) return hide();
      const run = ++exitRun;
      overlay.classList.add("metagent-modal-closing");
      const exits = [overlay, card].filter(Boolean).flatMap((el) => el.getAnimations?.() || []);
      Promise.allSettled(exits.map((a) => a.finished)).then(() => {
        if (run === exitRun) hide();
      });
    }
    const win = {
      isOpen: () => !!state[opts.flag],
      // The overlay, built on first use
      element() {
        shadowHost();
        return overlay?.isConnected ? overlay : win.create();
      },
      create() {
        $(opts.id)?.remove();
        overlay = document.createElement("div");
        overlay.id = opts.id;
        overlay.className = "metagent-modal-overlay metagent-root";
        paintTheme(overlay);
        shadowHost(UI_STYLES.scanner, [BASE_CSS, SCANNER_CSS]).appendChild(overlay);
        card = opts.build(overlay);
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-modal", "true");
        if (opts.label && !card.hasAttribute("aria-labelledby")) card.setAttribute("aria-label", opts.label);
        card.tabIndex = -1;
        overlay.addEventListener("click", (e) => {
          if (eventTarget(e) === overlay) win.close();
        });
        overlay.addEventListener("keydown", onKeyDown);
        overlay.addEventListener("keyup", stop);
        overlay.addEventListener("keypress", stop);
        return overlay;
      },
      open(...args) {
        ensureEscapeListener();
        for (const other of windows) {
          if (other !== win && other.isOpen()) other.close({ restoreFocus: false, instant: true });
        }
        const el = win.element();
        const alreadyOpen = win.isOpen();
        if (!alreadyOpen) {
          lastFocus = activeElement();
          state[opts.flag] = true;
        }
        opts.onOpen?.({ alreadyOpen }, ...args);
        exitRun++;
        el.classList.remove("metagent-modal-closing");
        el.classList.add("metagent-modal-open");
        if (!alreadyOpen) (opts.initialFocus?.(card) || card).focus({ preventScroll: true });
      },
      close({ restoreFocus = true, instant = false } = {}) {
        if (!win.isOpen()) return;
        state[opts.flag] = false;
        opts.onClose?.();
        for (const fn of closeListeners) fn();
        if (instant) hide();
        else playExit();
        const active = activeElement();
        const focusWasInside = !active || active === document.body || overlay?.contains(active);
        if (restoreFocus && focusWasInside) {
          const usable = lastFocus && lastFocus !== document.body && lastFocus.isConnected;
          const back = usable ? lastFocus : opts.returnFocus && $$(opts.returnFocus)[0];
          back?.focus?.({ preventScroll: true });
        }
        lastFocus = null;
      },
      toggle(...args) {
        if (win.isOpen()) win.close();
        else win.open(...args);
      },
      escape() {
        if (!opts.onEscape?.()) win.close();
      },
      // fn() runs every time the window closes, after opts.onClose
      addCloseListener(fn) {
        closeListeners.push(fn);
      },
      destroy() {
        if (win.isOpen()) win.close({ restoreFocus: false, instant: true });
        else hide();
        overlay?.remove();
        overlay = null;
        card = null;
        lastFocus = null;
      }
    };
    function stop(e) {
      e.stopPropagation();
    }
    function onKeyDown(e) {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        win.escape();
        return;
      }
      if (e.key === "Tab") {
        trapTab(e);
        return;
      }
      hotkeyHandler?.(e);
    }
    function trapTab(e) {
      const items = [...card.querySelectorAll(FOCUSABLE)].filter(isVisibleFocusable);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = activeElement();
      if (active === card || !card.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
    windows.push(win);
    return win;
  }

  // src/shared/solana.js
  var ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  var BASE58_MAP = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) BASE58_MAP[ALPHABET.charCodeAt(i)] = i;
  var PDA_SUFFIX = new TextEncoder().encode("ProgramDerivedAddress");
  var PROGRAMS = Object.freeze({
    TOKEN: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    TOKEN_2022: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    ATA: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
  });
  var P = 2n ** 255n - 19n;
  var HALF_P_MINUS_1 = (P - 1n) / 2n;
  function modPow(base, exp) {
    let result = 1n;
    let b = (base % P + P) % P;
    let e = exp;
    while (e > 0n) {
      if (e & 1n) result = result * b % P;
      b = b * b % P;
      e >>= 1n;
    }
    return result;
  }
  var modInv = (x) => modPow(x, P - 2n);
  var D = (P - 121665n) * modInv(121666n) % P;
  function base58Decode(str) {
    if (typeof str !== "string" || !str) return null;
    let zeros = 0;
    const len = str.length;
    while (zeros < len && str.charCodeAt(zeros) === 49) zeros++;
    const size = Math.floor((len - zeros) * 733 / 1e3) + 1;
    const b256 = new Uint8Array(size);
    let length = 0;
    for (let i = zeros; i < len; i++) {
      const code = str.charCodeAt(i);
      if (code >= 128) return null;
      let carry = BASE58_MAP[code];
      if (carry < 0) return null;
      let j = 0;
      for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
        carry += 58 * b256[k];
        b256[k] = carry & 255;
        carry >>>= 8;
      }
      length = j;
    }
    let start = size - length;
    while (start < size && b256[start] === 0) start++;
    const out = new Uint8Array(zeros + (size - start));
    out.set(b256.subarray(start), zeros);
    return out;
  }
  function base58Encode(bytes) {
    let n = 0n;
    for (const b of bytes) n = n << 8n | BigInt(b);
    let out = "";
    while (n > 0n) {
      out = ALPHABET[Number(n % 58n)] + out;
      n /= 58n;
    }
    for (const b of bytes) {
      if (b !== 0) break;
      out = "1" + out;
    }
    return out;
  }
  var PUBKEY_SCRATCH = new Uint8Array(33);
  function isPublicKey(str) {
    if (typeof str !== "string") return false;
    const len = str.length;
    if (len < 32 || len > 44) return false;
    let zeros = 0;
    while (zeros < len && str.charCodeAt(zeros) === 49) zeros++;
    if (zeros > 32) return false;
    PUBKEY_SCRATCH.fill(0);
    let length = 0;
    for (let i = zeros; i < len; i++) {
      const code = str.charCodeAt(i);
      if (code >= 128) return false;
      let carry = BASE58_MAP[code];
      if (carry < 0) return false;
      let j = 0;
      for (let k = 32; (carry !== 0 || j < length) && k >= 0; k--, j++) {
        carry += 58 * PUBKEY_SCRATCH[k];
        PUBKEY_SCRATCH[k] = carry & 255;
        carry >>>= 8;
      }
      if (carry !== 0) return false;
      length = j;
    }
    let start = 33 - length;
    while (start < 33 && PUBKEY_SCRATCH[start] === 0) start++;
    return zeros + (33 - start) === 32;
  }
  function isOnCurve(bytes) {
    let y = 0n;
    for (let i = 31; i >= 0; i--) {
      y = y << 8n | BigInt(i === 31 ? bytes[i] & 127 : bytes[i]);
    }
    y %= P;
    const y2 = y * y % P;
    const u = (y2 - 1n + P) % P;
    if (u === 0n) return true;
    const v = (D * y2 + 1n) % P;
    return modPow(u * v % P, HALF_P_MINUS_1) === 1n;
  }
  async function findProgramAddress(seeds, programId) {
    let seedLen = 0;
    for (const part of seeds) seedLen += part.length;
    const data = new Uint8Array(seedLen + 1 + programId.length + PDA_SUFFIX.length);
    let offset = 0;
    for (const part of seeds) {
      data.set(part, offset);
      offset += part.length;
    }
    const bumpOffset = offset++;
    data.set(programId, offset);
    offset += programId.length;
    data.set(PDA_SUFFIX, offset);
    for (let bump = 255; bump >= 0; bump--) {
      data[bumpOffset] = bump;
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      if (!isOnCurve(digest)) return base58Encode(digest);
    }
    return null;
  }
  async function deriveTokenAccounts(wallet, mint) {
    if (!isPublicKey(wallet) || !isPublicKey(mint)) return null;
    const owner = base58Decode(wallet);
    const mintBytes = base58Decode(mint);
    const ataProgram = base58Decode(PROGRAMS.ATA);
    return Promise.all([PROGRAMS.TOKEN, PROGRAMS.TOKEN_2022].map(
      (program) => findProgramAddress([owner, base58Decode(program), mintBytes], ataProgram)
    ));
  }
  function parseTokenAccounts(accounts) {
    if (!Array.isArray(accounts)) return null;
    for (const account of accounts) {
      const amount = account?.data?.parsed?.info?.tokenAmount;
      if (amount && /^\d+$/.test(String(amount.amount)) && Number.isInteger(amount.decimals)) {
        return { raw: String(amount.amount), decimals: amount.decimals };
      }
    }
    return { raw: "0", decimals: null };
  }
  function percentOfRaw(raw, percent) {
    const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(percent));
    if (!match || !/^\d+$/.test(String(raw))) return "0";
    const scaledPercent = BigInt(match[1] + (match[2] || "").padEnd(4, "0"));
    return (BigInt(raw) * scaledPercent / 1000000n).toString();
  }
  function rawToDecimal(raw, decimals) {
    const digits = String(raw).padStart((decimals || 0) + 1, "0");
    if (!decimals) return digits;
    const whole = digits.slice(0, -decimals);
    const fraction = digits.slice(-decimals).replace(/0+$/, "");
    return fraction ? `${whole}.${fraction}` : whole;
  }
  var solana = Object.freeze({
    PROGRAMS,
    base58Decode,
    base58Encode,
    isPublicKey,
    findProgramAddress,
    deriveTokenAccounts,
    parseTokenAccounts,
    percentOfRaw,
    rawToDecimal
  });

  // src/config.js
  var IGNORE_ADDRESSES = /* @__PURE__ */ new Set([
    "11111111111111111111111111111111",
    // System Program
    MINTS.WSOL,
    PROGRAMS.TOKEN,
    PROGRAMS.ATA,
    "SysvarRent111111111111111111111111111111111"
  ]);
  var IGNORE_ADDRESSES_LOWER = new Set([...IGNORE_ADDRESSES].map((a) => a.toLowerCase()));
  var WIDGET_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"];
  var DEFAULT_WIDGET_CORNER = "bottom-right";
  var PRICE_GAP_WARN_PCT = 10;
  var PRICE_GAP_CRITICAL_PCT = 20;
  function priceGapLevel(gapPct) {
    if (gapPct == null || isNaN(gapPct)) return "none";
    const abs = Math.round(Math.abs(gapPct) * 100) / 100;
    if (abs > PRICE_GAP_CRITICAL_PCT) return "severe";
    if (abs > PRICE_GAP_WARN_PCT) return "mild";
    return "none";
  }
  function escapeHtml(val) {
    if (val == null) return "";
    return String(val).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  var SafeHtml = class {
    constructor(markup) {
      this.markup = markup;
    }
    toString() {
      return this.markup;
    }
  };
  var piece = (v) => {
    if (v == null || v === false) return "";
    if (v instanceof SafeHtml) return v.markup;
    if (Array.isArray(v)) return v.map(piece).join("");
    return escapeHtml(v);
  };
  var html = (strings, ...values) => new SafeHtml(strings.reduce((out, str, i) => out + str + (i < values.length ? piece(values[i]) : ""), ""));
  var rawHtml = (markup) => new SafeHtml(String(markup ?? ""));
  function setHtml(el, safe) {
    if (!(safe instanceof SafeHtml)) throw new TypeError("setHtml needs an html`` or rawHtml() result");
    el.innerHTML = safe.markup;
  }
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === void 0 || value === null || value === false) continue;
      if (key === "class") el.className = value;
      else if (key === "text") el.textContent = value;
      else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
      else if (key === "value") el.value = value;
      else if (key === "checked") el.checked = value;
      else el.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children.flat()) if (child) el.append(child);
    return el;
  }

  // src/url.js
  function parseUrl(href) {
    try {
      return new URL(href);
    } catch {
      return null;
    }
  }
  function onHost(host, domain) {
    return host === domain || host.endsWith(`.${domain}`);
  }
  function isValidSolanaAddress(addr) {
    if (!addr || addr.length < 32 || addr.length > 44) return false;
    if (IGNORE_ADDRESSES.has(addr)) return false;
    if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(addr)) return false;
    if (!/[a-zA-Z]/.test(addr)) return false;
    return isPublicKey(addr);
  }
  function detectOtherChain(href = window.location.href) {
    const loc = parseUrl(href);
    if (!loc || !onHost(loc.hostname, "dexscreener.com")) return null;
    const m = loc.pathname.match(/^\/([a-z0-9-]+)\/[A-Za-z0-9]{20,}/);
    return m && m[1] !== "solana" ? m[1] : null;
  }
  var NOT_TOKEN_SEGMENT = /^(address|addresses|account|accounts|portfolio|profile|profiles|wallet|wallets|tracker|user|users|holder|holders|trader|traders|maker|makers)$/i;
  function extractWalletFromURL(href = window.location.href) {
    const loc = parseUrl(href);
    if (!loc) return null;
    const host = loc.hostname;
    const path = loc.pathname;
    let wallet;
    if (onHost(host, "gmgn.ai")) wallet = path.match(/^\/sol\/address\/(?:[A-Za-z0-9]+_)?([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
    else if (onHost(host, "pump.fun")) wallet = path.match(/^\/profile\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
    else if (onHost(host, "solscan.io")) wallet = path.match(/^\/account\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
    else if (host === "jup.ag" || host === "www.jup.ag") wallet = path.match(/^\/portfolio\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
    return wallet && isPublicKey(wallet) && !IGNORE_ADDRESSES.has(wallet) ? wallet : null;
  }
  function pumpProfileName(href = window.location.href) {
    const loc = parseUrl(href);
    if (!loc || !onHost(loc.hostname, "pump.fun")) return null;
    const segment = loc.pathname.match(/^\/profile\/([^/]+)\/?$/)?.[1];
    if (!segment) return null;
    let name;
    try {
      name = decodeURIComponent(segment);
    } catch {
      return null;
    }
    return isPublicKey(name) ? null : name;
  }
  var PUMP_PROFILE_HEADERS = [
    '[data-testid="profile-identity-column"]',
    // three-column layout (checked live, 21 Nov 2026)
    '[data-testid="profile-identity-band"]'
    // layout before 21 Nov 2026
  ];
  function walletFromPumpProfile(doc, name) {
    let band = null;
    for (const sel of PUMP_PROFILE_HEADERS) {
      band = doc.querySelector(sel);
      if (band) break;
    }
    if (!band || band.querySelector("h1")?.textContent.trim() !== name) return null;
    const alt = band.querySelector('[data-testid="profile-avatar-lightbox-trigger"] img[alt]')?.getAttribute("alt") || "";
    const matches2 = alt.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g) || [];
    const wallet = matches2.length === 1 ? matches2[0] : null;
    return wallet && isPublicKey(wallet) && !IGNORE_ADDRESSES.has(wallet) ? wallet : null;
  }
  var GMGN_TOKEN_PATH = /\/sol\/token\/(?:[A-Za-z0-9]+_)?([A-Za-z0-9]{32,44})(?:[/?#]|$)/;
  var BIRDEYE_TOKEN_PATH = /^\/(?:solana\/)?token\/([A-Za-z0-9]{32,44})(?:\/|$)/;
  var WHOLE_ADDRESS = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g;
  var NOT_TOKEN_PARAM = /^(wallet|wallets|owner|account|user|maker|trader|holder|ref|referral|r)$/i;
  var OTHER_CHAINS = /* @__PURE__ */ new Set([
    "eth",
    "ethereum",
    "bsc",
    "bnb",
    "base",
    "arbitrum",
    "arb",
    "polygon",
    "matic",
    "avax",
    "avalanche",
    "optimism",
    "blast",
    "tron",
    "trx",
    "sui",
    "ton",
    "aptos",
    "linea",
    "zksync",
    "scroll",
    "mantle",
    "sonic",
    "hype",
    "hyperliquid",
    "robinhood",
    "ink",
    "abstract",
    "unichain",
    "berachain",
    "monad",
    "cronos",
    "fantom",
    "celo",
    "near",
    "bitcoin",
    "btc"
  ]);
  var SOLANA_CHAIN = /^(sol|solana|1399811149)$/i;
  function addressInURLFallback(loc) {
    const decode = (s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    };
    const segments = loc.pathname.split("/").filter(Boolean).map(decode);
    if (segments.some((s) => NOT_TOKEN_SEGMENT.test(s))) return null;
    if (segments.slice(0, 3).some((s) => OTHER_CHAINS.has(s.toLowerCase()))) return null;
    const params = [...new URLSearchParams(loc.search)];
    if (params.some(([k, v]) => /^(chain|chainid|chain_id|network)$/i.test(k) && v && !SOLANA_CHAIN.test(v))) return null;
    const places = [...segments, ...params.filter(([k]) => !NOT_TOKEN_PARAM.test(k)).map(([, v]) => v), loc.hash];
    for (const place of places) {
      for (const [m] of place.matchAll(WHOLE_ADDRESS)) if (isValidSolanaAddress(m)) return m;
    }
    return null;
  }
  function extractAddressesFromURL(href = window.location.href) {
    const loc = parseUrl(href);
    if (!loc) return [];
    const hostname = loc.hostname;
    const pathname = loc.pathname;
    const addresses = /* @__PURE__ */ new Set();
    const params = new URLSearchParams(loc.search);
    const walletPath = pathname.split("/").some((s) => NOT_TOKEN_SEGMENT.test(s));
    const tokensFirst = (list) => list.filter(isValidSolanaAddress).sort((a, b) => (TRUSTED_QUOTE_MINTS.has(a) ? 1 : 0) - (TRUSTED_QUOTE_MINTS.has(b) ? 1 : 0));
    if (onHost(hostname, "dexscreener.com")) {
      const match = pathname.match(/\/solana\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      if (match && !IGNORE_ADDRESSES_LOWER.has(match[1].toLowerCase())) return [match[1]];
      return [];
    } else if (onHost(hostname, "birdeye.so") || onHost(hostname, "birdeyeterminal.com")) {
      const match = pathname.match(BIRDEYE_TOKEN_PATH);
      const chain = params.get("chain");
      if (match && (!chain || chain === "solana")) addresses.add(match[1]);
    } else if (onHost(hostname, "gmgn.ai")) {
      const match = pathname.match(GMGN_TOKEN_PATH);
      if (match) addresses.add(match[1]);
    } else if (onHost(hostname, "axiom.trade")) {
      const match = pathname.match(/\/(?:t|token)\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      const chain = params.get("chain");
      if (match && (!chain || chain === "sol")) addresses.add(match[1]);
    } else if (onHost(hostname, "bullx.io")) {
      const match = !walletPath && pathname.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      const chain = params.get("chainId");
      if (match && (!chain || chain === "1399811149")) addresses.add(match[1]);
    } else if (onHost(hostname, "photon-sol.tinyastro.io")) {
      const match = !walletPath && pathname.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      if (match) addresses.add(match[1]);
    } else if (onHost(hostname, "pump.fun")) {
      const match = pathname.match(/^\/(?:coins?\/)?([A-Za-z0-9]{32,44})(?:\/|$)/);
      return match && isValidSolanaAddress(match[1]) ? [match[1]] : [];
    } else if (onHost(hostname, "solscan.io")) {
      const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      if (match) addresses.add(match[1]);
    } else if (onHost(hostname, "defined.fi")) {
      const match = !walletPath && pathname.match(/\/sol\/.*?(?<![A-Za-z0-9])([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      if (match) addresses.add(match[1]);
    } else if (onHost(hostname, "raydium.io")) {
      const swap = tokensFirst(["outputMint", "inputMint"].map((k) => params.get(k) || ""));
      if (swap.length) return swap;
      const match = !walletPath && pathname.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      if (match) addresses.add(match[1]);
    } else if (onHost(hostname, "fomo.family")) {
      const match = pathname.match(/^\/tokens\/solana\/([A-Za-z0-9]{32,44})(?:\/|$)/);
      return match && isValidSolanaAddress(match[1]) ? [match[1]] : [];
    } else if (onHost(hostname, "titan.exchange")) {
      for (const [k, v] of params) {
        for (const part of `${k}-${v}`.split("-")) if (isValidSolanaAddress(part)) addresses.add(part);
      }
      return tokensFirst([...addresses]);
    } else if (onHost(hostname, "jup.ag")) {
      if (hostname === "jup.ag" || hostname === "www.jup.ag") {
        for (const key of ["buy", "outputMint", "sell", "inputMint"]) {
          const val = params.get(key);
          if (val && isValidSolanaAddress(val)) addresses.add(val);
        }
        const swap = pathname.match(/^\/swap\/([^/-]+)-([^/-]+)/);
        if (swap) [swap[1], swap[2]].forEach((v) => {
          if (isValidSolanaAddress(v)) addresses.add(v);
        });
        const tok = pathname.match(/^\/tokens\/([A-Za-z0-9]{32,44})/);
        if (tok && isValidSolanaAddress(tok[1])) addresses.add(tok[1]);
      }
      return tokensFirst([...addresses]);
    } else if (onHost(hostname, "dextools.io")) {
      const match = pathname.match(/\/solana\/pair-explorer\/([A-Za-z0-9]{32,44})(?:\/|$)/);
      if (match) addresses.add(match[1]);
    }
    const valid = [...addresses].filter(isValidSolanaAddress);
    if (valid.length) return valid;
    const fallback = addressInURLFallback(loc);
    return fallback ? [fallback] : [];
  }
  function detectAddressKindFromURL(addr, href = window.location.href) {
    const loc = parseUrl(href);
    if (!loc) return "unknown";
    const hostname = loc.hostname;
    const pathname = loc.pathname;
    if (onHost(hostname, "dexscreener.com")) {
      if (/\/solana\/[A-Za-z0-9]{32,44}/.test(pathname)) {
        if (addr && !isPublicKey(addr)) {
          return "pair";
        }
      }
      return "unknown";
    }
    if (onHost(hostname, "dextools.io") && /\/solana\/pair-explorer\/[A-Za-z0-9]{32,44}(?:\/|$)/.test(pathname)) return "pair";
    if (onHost(hostname, "raydium.io")) {
      const params = new URLSearchParams(loc.search);
      if (addr && (params.get("outputMint") === addr || params.get("inputMint") === addr)) return "mint";
    }
    if ((onHost(hostname, "birdeye.so") || onHost(hostname, "birdeyeterminal.com")) && BIRDEYE_TOKEN_PATH.test(pathname)) return "mint";
    if (onHost(hostname, "gmgn.ai") && GMGN_TOKEN_PATH.test(pathname)) return "mint";
    if (onHost(hostname, "pump.fun")) return "mint";
    if (onHost(hostname, "solscan.io") && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
    if (onHost(hostname, "jup.ag")) return "mint";
    if (onHost(hostname, "fomo.family") || onHost(hostname, "titan.exchange")) return "mint";
    return "unknown";
  }

  // src/widget/position.js
  var sanitizeCorner = (raw) => WIDGET_CORNERS.includes(raw) ? raw : DEFAULT_WIDGET_CORNER;
  var cornerStore = createStore(KEYS.widgetCorner, { sanitize: sanitizeCorner });
  var getWidgetCorner = () => state.widgetCorner || DEFAULT_WIDGET_CORNER;
  function applyWidgetCorner(corner, widget = state.widgetEl) {
    const next = sanitizeCorner(corner);
    state.widgetCorner = next;
    if (widget) widget.dataset.corner = next;
  }
  var stopCornerWatch = null;
  function loadWidgetCorner(opts = void 0) {
    try {
      stopCornerWatch?.();
      stopCornerWatch = cornerStore.watch(applyWidgetCorner);
    } catch {
    }
    if (opts?.hasInitial) {
      applyWidgetCorner(opts.initial);
      return Promise.resolve();
    }
    return cornerStore.load().then(applyWidgetCorner, () => applyWidgetCorner());
  }
  function stopWidgetCornerWatch() {
    try {
      stopCornerWatch?.();
    } catch {
    }
    stopCornerWatch = null;
  }

  // src/shared/hotkey.js
  var KEY_CHAR = /^[^\u0000-\u001f<>&"']{1,12}$/;
  var KEY_CODE = /^[A-Za-z0-9]{1,32}$/;
  function keyChar(code, rawKeyChar) {
    code = String(code || "");
    if (code.startsWith("Key")) {
      if (typeof rawKeyChar === "string" && /^[A-Za-z]$/.test(rawKeyChar)) return rawKeyChar.toUpperCase();
      return code.slice(3).toUpperCase();
    }
    if (code.startsWith("Digit")) return code.slice(5);
    if (code.startsWith("Numpad")) return code.slice(6);
    return typeof rawKeyChar === "string" && KEY_CHAR.test(rawKeyChar) ? rawKeyChar.toUpperCase() : "";
  }
  function label(hk) {
    const parts = [];
    if (hk.ctrl) parts.push("Ctrl");
    if (hk.alt) parts.push("Alt");
    if (hk.shift) parts.push("Shift");
    parts.push(hk.keyChar || keyChar(hk.code) || String(hk.code || ""));
    return parts.join(" + ");
  }
  function fromStored(raw, base = {}) {
    if (!raw || typeof raw !== "object" || typeof raw.code !== "string" || !KEY_CODE.test(raw.code)) return null;
    const hk = {
      ...base,
      code: raw.code,
      alt: raw.alt === true,
      ctrl: raw.ctrl === true,
      shift: raw.shift === true,
      keyChar: keyChar(raw.code, raw.keyChar),
      label: ""
    };
    hk.label = label(hk);
    return hk;
  }
  function fromEvent(e) {
    const hk = {
      code: e.code || "",
      keyChar: keyChar(e.code, e.key),
      alt: !!e.altKey,
      ctrl: !!(e.ctrlKey || e.metaKey),
      shift: !!e.shiftKey
    };
    hk.label = label(hk);
    return hk;
  }
  var sameModifiers = (a, b) => !!a.alt === !!b.alt && !!a.ctrl === !!b.ctrl && !!a.shift === !!b.shift;
  function same(a, b) {
    if (!a || !b) return false;
    const sameKey = a.code && a.code === b.code || a.keyChar && a.keyChar === b.keyChar;
    return !!sameKey && sameModifiers(a, b);
  }
  function matches(e, hk) {
    if (!hk || !hk.code) return false;
    if (!!hk.alt !== !!e.altKey) return false;
    if (!!hk.ctrl !== !!(e.ctrlKey || e.metaKey)) return false;
    if (!!hk.shift !== !!e.shiftKey) return false;
    const eCode = e.code ? e.code.toUpperCase() : "";
    const eKey = e.key ? e.key.toUpperCase() : "";
    const hkChar = hk.keyChar ? hk.keyChar.toUpperCase() : "";
    if (/^[A-Z]$/.test(eKey) && /^[A-Z]$/.test(hkChar) && hk.code.startsWith("Key")) {
      return eKey === hkChar;
    }
    return !!eCode && eCode === hk.code.toUpperCase() || !!eKey && eKey === hkChar;
  }
  function findConflicts(hotkeys) {
    const conflicts = {};
    const entries = Object.entries(hotkeys || {});
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const [idA, hkA] = entries[i];
        const [idB, hkB] = entries[j];
        if (same(hkA, hkB)) {
          conflicts[idA] = idB;
          conflicts[idB] = idA;
        }
      }
    }
    return conflicts;
  }
  var hotkey = Object.freeze({
    keyChar,
    fromStored,
    label,
    fromEvent,
    same,
    matches,
    findConflicts
  });

  // src/widget/hotkey-store.js
  function sanitizeHotkeys(input) {
    const stored = input && typeof input === "object" ? input : {};
    const out = {};
    for (const [id, def] of Object.entries(defaultHotkeys)) {
      out[id] = fromStored(stored[id], def) || { ...def };
    }
    return out;
  }
  var hotkeyStore = createStore(KEYS.hotkeys, { sanitize: sanitizeHotkeys });
  async function loadSavedHotkeys(opts = void 0) {
    if (opts?.hasInitial) {
      state.hotkeys = sanitizeHotkeys(opts.initial);
      return;
    }
    state.hotkeys = await hotkeyStore.load();
  }

  // src/ui/icons.js
  var GEAR = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";
  var TG_PATH = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 00-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.75-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .37z";
  var DC_PATH = "M20.317 4.37a19.791 19.791 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 00.031.057 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 01.078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.299 12.299 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.839 19.839 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";
  var ICONS = {
    close: { viewBox: "0 0 10 10", sw: 1.6, body: '<path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    filter: { viewBox: "0 0 14 14", sw: 1.4, body: '<path d="M2 3.5h10M3.5 7h7M5.5 10.5h3" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    gear: { viewBox: "0 0 24 24", sw: 2, body: `<path d="${GEAR}" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="{sw}"/>` },
    bell: { viewBox: "0 0 16 16", sw: 1.5, body: '<path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/>' },
    bellOutline: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.73 21a2 2 0 0 1-3.46 0" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    check: { viewBox: "0 0 16 16", sw: 1.8, body: '<path d="M13.5 4.5L6.5 11.5L3 8" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // Two overlapping sheets (copy an address)
    copy: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"></path>' },
    // Alerts window: Telegram, Discord, Watchlist clock, guide link arrow, masked token eye
    telegram: { viewBox: "0 0 24 24", sw: 0, fill: "currentColor", body: `<path d="${TG_PATH}"/>` },
    discord: { viewBox: "0 0 24 24", sw: 0, fill: "currentColor", body: `<path d="${DC_PATH}"/>` },
    clock: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    arrowUpRight: { viewBox: "0 0 10 10", sw: 1.6, body: '<path d="M2 8L8 2M8 2H3.5M8 2V6.5" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    eye: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // Pool cards & empty state
    rugShield: { viewBox: "0 0 20 20", sw: 1.5, body: '<path d="M10 2L2.5 5.4V9.8C2.5 14.35 5.7 18.45 10 19.5C14.3 18.45 17.5 14.35 17.5 9.8V5.4L10 2Z" class="metagent-rug-gate-shield" stroke-width="{sw}"/><path d="M10 6.5V10.8" class="metagent-rug-gate-mark" stroke-width="1.6" stroke-linecap="round"/><circle cx="10" cy="13.8" r="0.95" class="metagent-rug-gate-dot"/>' },
    warnTriangle: { viewBox: "0 0 16 16", sw: 0, fill: "currentColor", body: '<path d="M8 1L1 14h14L8 1zm0 3.5l4.5 8.5H3.5L8 4.5zM7.25 7h1.5v3h-1.5V7zm0 4h1.5v1.5h-1.5V11z"/>' },
    emptyCircle: { viewBox: "0 0 32 32", sw: 1.5, body: '<circle cx="16" cy="16" r="12" stroke="currentColor" stroke-width="{sw}" stroke-dasharray="4 3"/><path d="M12 20L20 12M12 12L20 20" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Settings navigation (Feather/Lucide outlines, MIT/ISC)
    // Three sliders: General
    sliders: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Toolbar popup navigation (Lucide outlines, ISC): Home and Account
    home: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // Chevrons: popup Back button and list rows
    chevronLeft: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M15 18l-6-6 6-6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    chevronRight: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    user: { viewBox: "0 0 24 24", sw: 1.8, body: '<circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="{sw}"/><path d="M4 21a8 8 0 0 1 16 0" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Key: the account key (Account tab)
    key: { viewBox: "0 0 24 24", sw: 1.8, body: '<circle cx="8" cy="15" r="4" stroke="currentColor" stroke-width="{sw}"/><path d="M10.8 12.2L20 3M16 7l3 3M18 5l2 2" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // Laptop: devices using the account
    laptop: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="4" y="5" width="16" height="11" rx="1.5" stroke="currentColor" stroke-width="{sw}"/><path d="M2 19h20" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Keyboard: Hotkeys
    keyboard: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="2" y="5" width="20" height="14" rx="2" stroke="currentColor" stroke-width="{sw}"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8M10 13h4" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Bars of different height: DLMM bins
    bars: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 20V14M9 20V8M14 20V4M19 20V11M2 20h20" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Drop: DAMM v2 pool
    // Wallet with a clasp: the popup's Portfolio tab
    wallet: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 7.5z" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round" stroke-linecap="round"/><circle cx="16" cy="13.5" r="1.2" fill="currentColor"/>' },
    droplet: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M12 2.7l5.7 5.6a8 8 0 1 1-11.3 0z" stroke="currentColor" stroke-width="{sw}" stroke-linejoin="round"/>' },
    // Square with a plus: Create DLMM
    plusSquare: { viewBox: "0 0 24 24", sw: 1.8, body: '<rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="{sw}"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Circle with a plus: Create DAMM v2
    plusCircle: { viewBox: "0 0 24 24", sw: 1.8, body: '<circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="{sw}"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Trash can: delete a strategy row
    trash: { viewBox: "0 0 24 24", sw: 1.8, body: '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-12M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // Calendar: the wallet view's custom date range
    calendar: { viewBox: "0 0 24 24", sw: 2, body: '<rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" stroke-width="{sw}"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round"/>' },
    // Circular arrow: refresh the wallet view (Feather "rotate-cw", MIT)
    refresh: { viewBox: "0 0 24 24", sw: 2, body: '<path d="M23 4v6h-6M20.49 15a9 9 0 1 1-2.12-9.36L23 10" stroke="currentColor" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' },
    // The checkbox tick in the filter window's chips
    tick: { viewBox: "0 0 12 12", sw: 2.2, body: '<path d="M2.5 6.5L4.5 8.5L9.5 3.5" class="metagent-tick-path" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>' }
  };
  function iconHtml(name, { size = 12, strokeWidth, className } = {}) {
    const item = ICONS[name];
    const body = item.body.replaceAll("{sw}", String(strokeWidth ?? item.sw));
    const fill = item.fill || "none";
    return rawHtml(`<svg width="${size}" height="${size}" viewBox="${item.viewBox}" fill="${fill}" aria-hidden="true"${className ? ` class="${className}"` : ""}>${body}</svg>`);
  }
  function svg(markup) {
    const t = document.createElement("template");
    setHtml(t, markup);
    return t.content.firstElementChild;
  }
  var icon = (name, options) => svg(iconHtml(name, options));

  // src/widget/status.js
  var STATUS_LABELS = { loading: "", success: "Active", idle: "Idle", error: "Error" };
  var statusBase = { text: "", type: "idle" };
  var statusFlashTimer = null;
  function paintStatus(type, detail) {
    const el = $("metagent-status");
    if (!el) return;
    const known = Object.hasOwn(STATUS_LABELS, type) ? type : "idle";
    el.textContent = STATUS_LABELS[known];
    el.className = `metagent-status metagent-status-${known}`;
    const tip = detail && detail !== STATUS_LABELS[known] ? String(detail) : "";
    if (tip) {
      el.title = tip;
      el.setAttribute("aria-description", tip);
    } else {
      el.removeAttribute("title");
      el.removeAttribute("aria-description");
    }
  }
  function setStatus(text, type = "idle") {
    if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
    statusBase = { text, type };
    paintStatus(type, text);
  }
  function flashStatusError(detail, ms = 2500) {
    if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
    paintStatus("error", detail);
    statusFlashTimer = setTimeout(() => paintStatus(statusBase.type, statusBase.text), ms);
  }
  function showLoading(show) {
    const loading = $("metagent-loading");
    const content = $("metagent-content");
    if (loading) loading.style.display = show ? "flex" : "none";
    if (content) {
      if (!show && content.firstChild) content.style.display = "flex";
      else if (show) content.style.display = "none";
    }
  }
  function syncFilterDot() {
    const dot = $("metagent-filter-dot");
    if (dot) dot.style.display = isFilterActive() ? "block" : "none";
  }
  var BLINK_TITLE = "(1) Pool Found!";
  var blinkTimer = null;
  var blinkAutoStopTimer = null;
  var stopBlinkFn = null;
  function startTitleBlink() {
    if (blinkTimer) return;
    let pageTitle = document.title;
    let blinkCount = 0;
    const stop = () => {
      if (blinkTimer != null) clearInterval(blinkTimer);
      blinkTimer = null;
      if (blinkAutoStopTimer != null) clearTimeout(blinkAutoStopTimer);
      blinkAutoStopTimer = null;
      if (stopBlinkFn === stop) stopBlinkFn = null;
      if (document.title === BLINK_TITLE) document.title = pageTitle;
      document.removeEventListener("click", stop);
    };
    stopBlinkFn = stop;
    document.addEventListener("click", stop);
    if (!document.hidden) blinkAutoStopTimer = setTimeout(() => {
      if (blinkTimer) stop();
    }, 5e3);
    blinkTimer = setInterval(() => {
      if (document.title !== BLINK_TITLE) pageTitle = document.title;
      document.title = blinkCount % 2 === 0 ? BLINK_TITLE : pageTitle;
      blinkCount++;
      if (blinkCount > 50) stop();
    }, 800);
  }
  function stopStatusTimers() {
    if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
    statusFlashTimer = null;
    stopBlinkFn?.();
  }

  // src/filter/chips.js
  var TICK = iconHtml("tick", { size: 7.5 });
  function poolsForFilterType(pools, poolType) {
    if (poolType === "damm") return (pools || []).filter((p) => p.type === "DAMM v2");
    if (poolType === "dlmm") return (pools || []).filter((p) => p.type === "DLMM");
    return pools || [];
  }
  function toggleMultiSelectValue(list, val) {
    const cur = Array.isArray(list) ? list : ["all"];
    if (val === "all") return ["all"];
    const next = cur.filter((v) => v !== "all");
    const idx = next.indexOf(val);
    if (idx >= 0) next.splice(idx, 1);
    else next.push(val);
    return next.length > 0 ? next : ["all"];
  }
  function pruneMultiSelect(list, isValidFn) {
    if (!Array.isArray(list) || list.includes("all")) return list;
    const valid = list.filter(isValidFn);
    return valid.length > 0 ? valid : ["all"];
  }
  function paintRatioSliderBg(el, val) {
    const pct = Math.min(10, val) / 10 * 100;
    el.style.background = `linear-gradient(90deg, var(--metagent-tertiary, #FF5A1F) 0%, var(--metagent-accent, #D946EF) ${pct}%, rgba(255, 255, 255, 0.1) ${pct}%)`;
  }
  function renderChipGrid(container, { kind, attr, standard, poolValues, selected, restrict, suffix = "" }) {
    const values = new Set(standard);
    const counts = /* @__PURE__ */ new Map();
    for (const v of poolValues) {
      values.add(v);
      counts.set(v, (counts.get(v) || 0) + 1);
    }
    const cur = selected || ["all"];
    cur.forEach((v) => {
      if (v !== "all" && !isNaN(Number(v))) values.add(Number(v));
    });
    const isAll = cur.includes("all") || cur.length === 0;
    const allChip = html`
      <button class="metagent-${kind}-chip metagent-chip ${isAll ? "active" : ""}" ${attr}="all">
        <span class="metagent-checkbox-box ${isAll ? "checked" : ""}">
          ${isAll ? TICK : ""}
        </span>
        <span class="metagent-${kind}-val">All</span>
      </button>
    `;
    const valueChips = Array.from(values).sort((a, b) => a - b).map((v) => {
      const isActive = !isAll && cur.includes(String(v));
      const poolCount = counts.get(v) || 0;
      const isDisabled = restrict && poolCount === 0;
      return html`
        <button class="metagent-${kind}-chip metagent-chip ${isActive ? "active" : ""} ${poolCount > 0 ? "has-pools" : ""} ${isDisabled ? "is-disabled" : ""}" ${attr}="${v}" ${isDisabled ? "disabled" : ""}>
          <span class="metagent-checkbox-box ${isActive ? "checked" : ""}">
            ${isActive ? TICK : ""}
          </span>
          <span class="metagent-${kind}-val">${v}${suffix}</span>
          ${poolCount > 0 ? html`<span class="metagent-${kind}-pool-dot"></span>` : ""}
        </button>
      `;
    });
    setHtml(container, html`${allChip}${valueChips}`);
  }

  // src/filter/apply.js
  function visiblePools() {
    const { filterState, cachedAllPools } = state;
    return filterState.onlyTrustedQuotes ? cachedAllPools.filter((p) => p.isTrustedQuote) : [...cachedAllPools];
  }
  function getFilteredAndSortedPools() {
    const { filterState } = state;
    let list = poolsForFilterType(visiblePools(), filterState.poolType);
    if (filterState.poolType !== "damm" && filterState.binSteps && filterState.binSteps.length > 0 && !filterState.binSteps.includes("all")) {
      const allowedBins = new Set(filterState.binSteps.map(Number));
      list = list.filter((p) => p.binStep != null && allowedBins.has(Number(p.binStep)));
    }
    if (filterState.baseFees && filterState.baseFees.length > 0 && !filterState.baseFees.includes("all")) {
      const allowedBaseFees = new Set(filterState.baseFees.map((v) => roundBaseFee(v)).filter((v) => v != null));
      list = list.filter((p) => {
        const fee = roundBaseFee(p.feeTierPct);
        return fee != null && allowedBaseFees.has(fee);
      });
    }
    if (filterState.minVolume > 0) {
      list = list.filter((p) => (p.volume24h || 0) >= filterState.minVolume);
    }
    if (filterState.minFeeTvlRatio > 0) {
      list = list.filter((p) => (p.fee24hPct || 0) >= filterState.minFeeTvlRatio);
    }
    if (filterState.onlyWithTvl) {
      list = list.filter((p) => (p.tvl || 0) >= 1);
    }
    if (filterState.hideGapped) {
      list = list.filter((p) => p.priceWarning === "none");
    }
    if (filterState.sortBy === "fees") {
      list.sort((a, b) => (b.fee24h || 0) - (a.fee24h || 0));
    } else if (filterState.sortBy === "ratio") {
      list.sort((a, b) => (b.fee24hPct || 0) - (a.fee24hPct || 0) || (b.fee24h || 0) - (a.fee24h || 0));
    } else if (filterState.sortBy === "tvl") {
      list.sort((a, b) => (b.tvl || 0) - (a.tvl || 0));
    } else {
      list.sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
    }
    return list;
  }

  // src/notifications/storage.js
  var channelStoppers = [];
  function channelStorage({ name, fields, keys, read }) {
    let stored = null;
    let listener = null;
    function ensureListener() {
      if (listener || !extApi?.storage?.onChanged?.addListener) return;
      listener = (changes, area) => {
        if (area !== "local" || !stored) return;
        for (const key of keys) {
          if (changes[key]) stored = { ...stored, [key]: changes[key].newValue };
        }
      };
      extApi.storage.onChanged.addListener(listener);
    }
    channelStoppers.push(() => {
      if (listener) {
        extApi?.storage?.onChanged?.removeListener?.(listener);
        listener = null;
      }
      stored = null;
    });
    const toStorage = (settings) => Object.fromEntries(
      Object.entries(fields).filter(([field]) => settings[field] !== void 0).map(([field, key]) => [key, settings[field]])
    );
    return {
      // Resolves true once stored (or nothing changed), false when storage failed. Never rejects.
      async save(settings) {
        ensureListener();
        const toSave = toStorage(settings);
        const snapshot = stored;
        if (snapshot && Object.entries(toSave).every(([key, value]) => snapshot[key] === value)) return true;
        if (snapshot) stored = { ...snapshot, ...toSave };
        try {
          await extStorage.set(toSave);
          return true;
        } catch (e) {
          stored = null;
          console.warn(`[MetAgent] Could not save the ${name} settings:`, e?.message || e);
          return false;
        }
      },
      // Resolves the settings plus fromStorage; the defaults with fromStorage false when storage
      // can't be read. Never rejects.
      async get() {
        ensureListener();
        let localData;
        try {
          localData = await extStorage.get([...keys]);
          stored = Object.fromEntries(keys.map((key) => [key, localData?.[key]]));
        } catch (e) {
          console.warn(`[MetAgent] Could not read the ${name} settings:`, e?.message || e);
        }
        return { ...read(localData), fromStorage: localData !== void 0 };
      }
    };
  }
  function stopChannelWatchers() {
    for (const stop of channelStoppers) {
      try {
        stop();
      } catch {
      }
    }
  }
  var telegram = channelStorage({
    name: "Telegram",
    fields: { token: KEYS.tgToken, chatId: KEYS.tgChatId, enabled: KEYS.tgEnabled },
    keys: TELEGRAM_KEYS,
    read: readTelegramSettings
  });
  var saveNotificationSettings = telegram.save;
  var getNotificationSettings = telegram.get;
  var discord = channelStorage({
    name: "Discord",
    fields: { token: KEYS.dcToken, userId: KEYS.dcUserId, enabled: KEYS.dcEnabled },
    keys: DISCORD_KEYS,
    read: readDiscordSettings
  });
  var saveDiscordSettings = discord.save;
  var getDiscordSettings = discord.get;
  var sanitizeWatchlist = (value) => Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && typeof item.mint === "string") : [];
  var store = createStore(KEYS.watchlist, { sanitize: sanitizeWatchlist });
  async function mutate(payload) {
    try {
      const res = await ask({ type: MSG.WATCHLIST_MUTATE, ...payload }, { timeoutMs: 1e4 });
      if (res?.ok && Array.isArray(res.list)) return res;
      console.warn("[MetAgent] Watchlist update failed:", res?.error || "No reply");
      return null;
    } catch (e) {
      console.warn("[MetAgent] Watchlist update failed:", e?.message || e);
      return null;
    }
  }
  var watchlist = {
    // The current list (never rejects)
    load: () => store.load(),
    // fn(list) after every change, from any tab or the background
    watch: (fn) => store.watch(fn),
    // Watches the token, or stops watching it when it is already on the list.
    // Resolves { list, added }, or null when storage failed.
    toggle({ mint, symbol, name, poolType, tabId }) {
      if (!mint) return Promise.resolve(null);
      return mutate({ op: "toggle", mint, symbol, name, poolType, tabId }).then((res) => res ? { list: res.list, added: !!res.added } : null);
    },
    // Changes which pool type the alert waits for ("all" | "dlmm" | "damm"). Resolves the list.
    setTarget(mint, poolType) {
      if (!mint) return Promise.resolve(null);
      return mutate({ op: "setTarget", mint, poolType }).then((res) => res ? res.list : null);
    },
    // Fills a missing symbol / name (never overwrites one that is already there)
    fillMeta(mint, { symbol, name }) {
      if (!mint) return Promise.resolve(null);
      return mutate({ op: "fillMeta", mint, symbol, name }).then((res) => res ? res.list : null);
    },
    remove(mint) {
      if (!mint) return Promise.resolve(null);
      return mutate({ op: "remove", mint }).then((res) => res ? res.list : null);
    },
    clear() {
      return mutate({ op: "clear" }).then((res) => res ? res.list : null);
    }
  };

  // src/cards/notify.js
  var BUTTON_ICON = (name) => iconHtml(name, { size: 11, className: "metagent-notify-btn-icon" });
  function syncNotifyButtonState(pendingList) {
    const notifyBtn = $$(".metagent-notify-btn")[0];
    if (!notifyBtn) return;
    const targetMint = notifyBtn.getAttribute("data-mint");
    if (!targetMint) return;
    const update = (pending) => {
      const list = pending || [];
      const scheduledItem = list.find(
        (p) => p?.mint && (isSameMint(p.mint, targetMint) || isSameMint(p.mint, state.currentTokenMint) || isSameMint(p.mint, state.currentMint))
      );
      const isScheduled = !!scheduledItem;
      const pillContainer = notifyBtn.closest(".metagent-notify-card") || $$(".metagent-notify-pills")[0];
      const pills = pillContainer ? [...pillContainer.querySelectorAll("button.metagent-type-pill")] : [];
      const allowed = pills.map((p) => p.getAttribute("data-type") || "all");
      const defaultType = notifyBtn.getAttribute("data-default-type") || "all";
      const currentAttr = notifyBtn.getAttribute("data-type") || defaultType;
      const unscheduledType = allowed.length ? allowed.includes(currentAttr) ? currentAttr : defaultType : defaultType;
      const poolType = scheduledItem ? scheduledItem.poolType || "all" : unscheduledType;
      notifyBtn.setAttribute("data-type", poolType);
      notifyBtn.classList.toggle("is-scheduled", isScheduled);
      notifyBtn.disabled = false;
      for (const pill of pills) {
        const type = pill.getAttribute("data-type") || "all";
        pill.classList.toggle("active", type === poolType);
      }
      const typeLabel = NOTIFY_TYPE_LABELS[normalizeAlertTarget(poolType)];
      if (isScheduled) {
        setHtml(notifyBtn, html`
        ${BUTTON_ICON("check")}
        <span>Scheduled (${typeLabel})</span>
      `);
      } else {
        setHtml(notifyBtn, html`
        ${BUTTON_ICON("bell")}
        <span>Notify me (${typeLabel})</span>
      `);
      }
    };
    if (Array.isArray(pendingList)) {
      update(pendingList);
    } else {
      watchlist.load().then(update);
    }
  }
  function notifyTargetsFor(pools) {
    const missing = getMissingPoolTypes(pools);
    return missing.length === 2 ? ["all", "dlmm", "damm"] : missing;
  }
  function notifyCardHtml(tokenMint, tokenSymbol, tokenName, targets, { showTypes = true } = {}) {
    const draft = state.notifyDraft;
    const selected = draft && isSameMint(draft.mint, tokenMint) && targets.includes(draft.type) ? draft.type : targets[0];
    return html`
    <div class="metagent-notify-card metagent-notify-card-embedded">
      ${showTypes ? html`<div class="metagent-notify-pills" role="radiogroup" aria-label="Notification pool type">
        ${targets.map((t) => html`<button type="button" class="metagent-type-pill${t === selected ? " active" : ""}" data-type="${t}">${NOTIFY_TYPE_LABELS[t]}</button>`)}
      </div>` : ""}
      <button class="metagent-action-btn metagent-notify-btn" type="button" data-mint="${tokenMint}" data-symbol="${tokenSymbol}" data-name="${tokenName}" data-type="${selected}" data-default-type="${selected}">
        ${BUTTON_ICON("bell")}
        <span>Notify me (${NOTIFY_TYPE_LABELS[selected]})</span>
      </button>
    </div>
  `;
  }
  function createPoolLinksHtml(types, tokenMint) {
    return types.map((t) => {
      const label2 = NOTIFY_TYPE_LABELS[t];
      return html`<a class="metagent-create-pool-btn" data-type="${t}" href="${meteoraCreatePoolUrl(t === "dlmm" ? "DLMM" : "DAMM v2", tokenMint)}" target="_blank" rel="noopener noreferrer">Create ${label2}</a>`;
    });
  }
  function missingPoolCardHtml(tokenMint, tokenSymbol, tokenName) {
    const createLinks = createPoolLinksHtml(["dlmm", "damm"], tokenMint);
    return html`
    <div class="metagent-empty-card">
      <p class="metagent-empty-title">No Meteora pools yet</p>
      ${notifyCardHtml(tokenMint, tokenSymbol, tokenName, ["all", "dlmm", "damm"])}
      <div class="metagent-create-pool-links">${createLinks}</div>
    </div>
  `;
  }
  function missingPoolBarHtml(tokenMint, tokenSymbol, tokenName, missingType) {
    return html`
    <div class="metagent-missing-pool-bar" data-patch-key="missing-bar">
      ${notifyCardHtml(tokenMint, tokenSymbol, tokenName, [missingType], { showTypes: false })}
      ${createPoolLinksHtml([missingType], tokenMint)}
    </div>
  `;
  }
  function bindNotifyCard(container, tokenMint, tokenSymbol, tokenName) {
    const notifyBtn = container.querySelector(".metagent-notify-btn");
    const pillButtons = container.querySelectorAll("button.metagent-type-pill");
    if (!notifyBtn || notifyBtn._metagentBound) return;
    notifyBtn._metagentBound = true;
    syncNotifyButtonState();
    watchlist.fillMeta(tokenMint, { symbol: tokenSymbol, name: tokenName });
    pillButtons.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const selectedType = btn.getAttribute("data-type") || "all";
        pillButtons.forEach((b) => b.classList.toggle("active", b === btn));
        notifyBtn.setAttribute("data-type", selectedType);
        state.notifyDraft = { mint: tokenMint, type: selectedType };
        watchlist.setTarget(tokenMint, selectedType).then((list) => list && syncNotifyButtonState(list));
      });
    });
    notifyBtn.addEventListener("click", () => {
      const targetMint = notifyBtn.getAttribute("data-mint") || tokenMint;
      const targetSymbol = notifyBtn.getAttribute("data-symbol") || state.currentTokenSymbol || "";
      const targetName = notifyBtn.getAttribute("data-name") || state.currentTokenName || "";
      const targetType = notifyBtn.getAttribute("data-type") || "all";
      if (!targetMint) return;
      watchlist.toggle({
        mint: targetMint,
        symbol: targetSymbol,
        name: targetName,
        poolType: targetType,
        tabId: state.tabId
      }).then((result) => {
        if (!result) return;
        syncNotifyButtonState(result.list);
        if (result.added) tell({ type: MSG.CHECK_NOW });
      });
    });
  }

  // src/shared/rugcheck.js
  var RUG_THRESHOLDS = {
    MIN_HOLDERS: 100,
    MIN_FDV_USD: 8e3,
    MIN_AGE_HOURS: 1,
    ACCEL_MIN_AGE_HOURS: 0.4,
    // 24m fast-track for high-traction launches
    ACCEL_MIN_HOLDERS: 200,
    ACCEL_MIN_FDV_USD: 2e4,
    MAX_TRANSFER_FEE_PCT: 7.5,
    // > 7.5% Token-2022 fee indicates honeypot tax risk
    // CoinGecko holder data (sampled 4 Dec 2026): memecoins' top 10 usually hold 15–30% (the pool's own
    // vault included); blue chips with locked team supply hold 50–88% (JUP 65%, TRUMP 88%). The check
    // is skipped once a token has CONCENTRATION_EXEMPT_HOLDERS holders. The creator wallet's share is
    // shown in the drawer but never flagged: the top-10 share already covers it.
    MAX_TOP10_PCT: 50,
    CONCENTRATION_EXEMPT_HOLDERS: 1e3
  };
  var INSTITUTIONAL_FREEZE_MINTS = /* @__PURE__ */ new Set([
    MINTS.USDC,
    MINTS.USDT,
    MINTS.PYUSD,
    MINTS.USDG,
    MINTS.EURC,
    "USDH1SM1ojwWUga67PGrgFWUHibbjqMvuMaDkRJTgkX",
    // USDH (Hubble)
    "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij"
    // cbBTC (Coinbase)
  ]);
  var INSTITUTIONAL_FREEZE_AUTHORITIES = /* @__PURE__ */ new Set([
    "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar",
    // Circle (USDC)
    "6FF2CPcL6fat16QVJH6W27DeBcX7TSqbwY3a5wtyVJLC",
    // Circle (EURC)
    "Q6XprfkF8RQQKoQVG33xT88H7wi8Uk1B1CC7YAs69Gi",
    // Tether (USDT)
    "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk",
    // Paxos (PYUSD, USDG)
    "DSFAkPhfrSR95J9oq9Sh8rUetbj5vgFmwiSuHw6rAVnz",
    // Coinbase (cbBTC)
    "2cVYpagTt7ZGc3mmTXBa7fAznUtx5DUu6aCq8uVDaf4a",
    // Backed / xStocks tokenized equities
    "JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs",
    // Backed / xStocks (MSFTx, AAPLx, TSLAx, NVDAx, GOOGLx)
    "WV9PJN7XTmTLVwbutCLFxp8TyePee6Xq5mRq6Fti5Wc"
    // PreStocks tokenized pre-IPO shares (e.g. ANTHROPIC); user-trusted issuer
  ]);
  var INSTITUTIONAL_PERMANENT_DELEGATES = /* @__PURE__ */ new Set([
    "5aMNNLQJwAEeoemTEMkv5NVjqKwvvefRYCQ5Z67HFvEq"
    // Backed / xStocks compliance permanent delegate (e.g. MSFTx)
  ]);
  var NO_MINT_ACCOUNT = Object.freeze({
    exists: false,
    freezeAuthority: null,
    mintAuthority: null,
    transferFeeBps: 0,
    transferFeePct: 0,
    pendingTransferFeeBps: null,
    pendingTransferFeePct: null,
    pendingTransferFeeEpoch: null,
    permanentDelegate: null,
    defaultAccountStateFrozen: false,
    transferHookProgramId: null,
    isToken2022: false
  });
  function normalizeEpochMs(ts) {
    const n = toFiniteNumber(ts);
    if (n == null || n <= 0) return null;
    return n > 1e12 ? n : n * 1e3;
  }
  function evaluateTokenRugRisk(input = {}) {
    const T = RUG_THRESHOLDS;
    const mint = String(input.mint || "");
    const mintMeta = input.mintMeta || null;
    const rpcFailed = !!(mintMeta && mintMeta.rpcFailed);
    const cg = input.coingeckoInfo && typeof input.coingeckoInfo === "object" ? input.coingeckoInfo : null;
    const rawHolders = toFiniteNumber(input.holders);
    const holders = rawHolders != null ? Math.max(0, Math.round(rawHolders)) : null;
    const rawFdv = toFiniteNumber(input.fdvUsd);
    const fdvUsd = rawFdv != null && rawFdv >= 0 ? rawFdv : null;
    let ageHours = null;
    const rawAge = toFiniteNumber(input.poolAgeHours);
    if (rawAge != null) {
      ageHours = Math.max(0, rawAge);
    } else {
      const createdMs = normalizeEpochMs(input.createdAtMs);
      const nowMs = input.nowMs != null ? Number(input.nowMs) : Date.now();
      if (createdMs != null && nowMs >= createdMs) {
        ageHours = (nowMs - createdMs) / 36e5;
      } else if (createdMs != null) {
        ageHours = 0;
      }
    }
    const isAccelerated = holders != null && holders >= T.ACCEL_MIN_HOLDERS && fdvUsd != null && fdvUsd >= T.ACCEL_MIN_FDV_USD;
    const effectiveMinAgeHours = isAccelerated ? T.ACCEL_MIN_AGE_HOURS : T.MIN_AGE_HOURS;
    const hardFlags = [];
    const cautionFlags = [];
    const infoFlags = [];
    let freezeActive = false;
    let freezeAddr = null;
    if (mintMeta && mintMeta.exists) {
      freezeAddr = mintMeta.freezeAuthority || null;
      freezeActive = !!freezeAddr;
    } else if (input.freezeAuthorityDisabledHint === false || cg?.freezeAuthority === true) {
      freezeActive = true;
    }
    const isWhitelistedFreeze = INSTITUTIONAL_FREEZE_MINTS.has(mint) || freezeAddr != null && INSTITUTIONAL_FREEZE_AUTHORITIES.has(freezeAddr);
    if (freezeActive && !isWhitelistedFreeze) {
      const shortAddr = freezeAddr ? ` (${freezeAddr.slice(0, 4)}…${freezeAddr.slice(-4)})` : "";
      hardFlags.push({
        code: "freeze_authority",
        short: "Freeze Authority active",
        detail: `Freeze authority enabled${shortAddr} — issuer can freeze token & LP accounts`
      });
    } else if (freezeActive && isWhitelistedFreeze) {
      infoFlags.push({
        code: "freeze_whitelisted",
        short: "Verified issuer freeze authority",
        detail: "Compliance freeze authority belongs to a whitelisted regulated issuer"
      });
    }
    const transferFeePct = mintMeta?.exists ? toFiniteNumber(mintMeta.transferFeePct) ?? 0 : 0;
    const rawPendingFee = mintMeta?.exists ? toFiniteNumber(mintMeta.pendingTransferFeePct) : null;
    const pendingTransferFeePct = rawPendingFee != null ? Math.max(0, rawPendingFee) : null;
    const pendingTransferFeeEpoch = pendingTransferFeePct != null && Number.isInteger(mintMeta?.pendingTransferFeeEpoch) ? mintMeta.pendingTransferFeeEpoch : null;
    const effectiveFeePct = Math.max(transferFeePct, pendingTransferFeePct ?? 0);
    const epochSuffix = pendingTransferFeeEpoch != null ? ` at epoch ${pendingTransferFeeEpoch}` : " next epoch";
    const isToken2022 = !!(mintMeta?.exists && mintMeta.isToken2022);
    if (effectiveFeePct > T.MAX_TRANSFER_FEE_PCT) {
      if (transferFeePct > T.MAX_TRANSFER_FEE_PCT && pendingTransferFeePct != null) {
        hardFlags.push({
          code: "transfer_fee_trap",
          short: `${transferFeePct.toFixed(1)}% Token-2022 tax`,
          detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% now (changing to ${pendingTransferFeePct.toFixed(1)}%${epochSuffix}; > ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`
        });
      } else if (pendingTransferFeePct != null && pendingTransferFeePct > T.MAX_TRANSFER_FEE_PCT) {
        hardFlags.push({
          code: "transfer_fee_trap",
          short: `${pendingTransferFeePct.toFixed(1)}% Token-2022 tax pending`,
          detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% now, rising to ${pendingTransferFeePct.toFixed(1)}%${epochSuffix} (> ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`
        });
      } else {
        hardFlags.push({
          code: "transfer_fee_trap",
          short: `${transferFeePct.toFixed(1)}% Token-2022 tax`,
          detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(1)}% (> ${T.MAX_TRANSFER_FEE_PCT}% honeypot threshold)`
        });
      }
    } else if (effectiveFeePct > 0) {
      if (pendingTransferFeePct != null) {
        infoFlags.push({
          code: "transfer_fee_moderate",
          short: `${transferFeePct.toFixed(2)}% → ${pendingTransferFeePct.toFixed(2)}% Token-2022 fee`,
          detail: `Token-2022 transfer fee is ${transferFeePct.toFixed(2)}% now, changing to ${pendingTransferFeePct.toFixed(2)}%${epochSuffix} (within ${T.MAX_TRANSFER_FEE_PCT}% cap)`
        });
      } else {
        infoFlags.push({
          code: "transfer_fee_moderate",
          short: `${transferFeePct.toFixed(2)}% Token-2022 fee`,
          detail: `Token-2022 transfer fee of ${transferFeePct.toFixed(2)}% (within ${T.MAX_TRANSFER_FEE_PCT}% cap)`
        });
      }
    }
    const permanentDelegate = mintMeta?.exists ? mintMeta.permanentDelegate || null : null;
    const isWhitelistedPermanentDelegate = permanentDelegate != null && (INSTITUTIONAL_FREEZE_MINTS.has(mint) || INSTITUTIONAL_FREEZE_AUTHORITIES.has(permanentDelegate) || INSTITUTIONAL_PERMANENT_DELEGATES.has(permanentDelegate));
    if (permanentDelegate && !isWhitelistedPermanentDelegate) {
      const shortAddr = ` (${permanentDelegate.slice(0, 4)}…${permanentDelegate.slice(-4)})`;
      hardFlags.push({
        code: "permanent_delegate",
        short: "Permanent Delegate active",
        detail: `Token-2022 permanent delegate enabled${shortAddr} — issuer can transfer or burn tokens from any account`
      });
    } else if (permanentDelegate && isWhitelistedPermanentDelegate) {
      infoFlags.push({
        code: "permanent_delegate_whitelisted",
        short: "Verified issuer permanent delegate",
        detail: "Compliance permanent delegate belongs to a whitelisted regulated issuer"
      });
    }
    const defaultAccountStateFrozen = !!(mintMeta?.exists && mintMeta.defaultAccountStateFrozen);
    if (defaultAccountStateFrozen) {
      hardFlags.push({
        code: "default_account_frozen",
        short: "Accounts frozen by default",
        detail: "Token-2022 DefaultAccountState is frozen — new holder and LP accounts start frozen"
      });
    }
    const transferHookProgramId = mintMeta?.exists ? mintMeta.transferHookProgramId || null : null;
    if (transferHookProgramId) {
      const shortProg = ` (${transferHookProgramId.slice(0, 4)}…${transferHookProgramId.slice(-4)})`;
      hardFlags.push({
        code: "transfer_hook",
        short: "Transfer Hook active",
        detail: `Token-2022 transfer hook program enabled${shortProg} — transfers execute custom code that can block sells or drain`
      });
    }
    const honeypot = cg?.honeypot ?? null;
    if (honeypot === true) {
      hardFlags.push({
        code: "honeypot",
        short: "Honeypot (CoinGecko)",
        detail: "CoinGecko flags this token as a honeypot — it can be bought but not sold"
      });
    }
    if (holders != null && holders < T.MIN_HOLDERS) {
      cautionFlags.push({
        code: "low_holders",
        short: `Low holders (${holders})`,
        detail: `Holder count (${holders}) is below ${T.MIN_HOLDERS} minimum`
      });
    }
    if (fdvUsd != null && fdvUsd < T.MIN_FDV_USD) {
      const fdvTxt = `$${Math.round(fdvUsd).toLocaleString("en-US")}`;
      cautionFlags.push({
        code: "low_fdv",
        short: `Low FDV (${fdvTxt})`,
        detail: `Market cap / FDV (${fdvTxt}) is below $${T.MIN_FDV_USD.toLocaleString("en-US")} minimum`
      });
    }
    if (ageHours != null && ageHours < effectiveMinAgeHours) {
      const mins = Math.max(1, Math.round(ageHours * 60));
      const reqMins = Math.round(effectiveMinAgeHours * 60);
      cautionFlags.push({
        code: "young_pool",
        short: `Young pool (${mins}m)`,
        detail: `Pool age (${mins}m) is under the ${reqMins}m maturity window`
      });
    }
    const broadHolderBase = holders != null && holders >= T.CONCENTRATION_EXEMPT_HOLDERS;
    const top10Pct = cg?.top10Pct ?? null;
    if (top10Pct != null && top10Pct > T.MAX_TOP10_PCT && !broadHolderBase) {
      cautionFlags.push({
        code: "top10_concentration",
        short: `Top 10 hold ${Math.round(top10Pct)}%`,
        detail: `The 10 largest holders own ${top10Pct.toFixed(1)}% of the supply (over ${T.MAX_TOP10_PCT}%) — a few wallets can move the price`
      });
    }
    const devHoldingPct = cg?.devHoldingPct ?? null;
    const mintAuthority = mintMeta?.exists ? mintMeta.mintAuthority || null : null;
    if (mintMeta?.exists && cg) {
      const differs = [];
      if (cg.freezeAuthority != null && cg.freezeAuthority !== !!mintMeta.freezeAuthority) differs.push("freeze");
      if (cg.mintAuthority != null && cg.mintAuthority !== !!mintMeta.mintAuthority) differs.push("mint");
      if (differs.length) {
        infoFlags.push({
          code: "coingecko_authority_mismatch",
          short: "CoinGecko authority data differs",
          detail: `CoinGecko reports a different ${differs.join(" and ")} authority than the chain — the on-chain result is used`
        });
      }
    }
    if (mintAuthority) {
      infoFlags.push({
        code: "mint_authority",
        short: "Mint authority active (info)",
        detail: "Mint authority is enabled — informational only (common on LSTs, bridges, and emission tokens)"
      });
    }
    if (rpcFailed && !(mintMeta && mintMeta.exists)) {
      infoFlags.push({
        code: "rpc_unavailable",
        short: "RPC check unavailable",
        detail: "On-chain Token-2022 extension inspection timed out; using Meteora API metadata"
      });
    } else if (!(mintMeta && mintMeta.exists)) {
      infoFlags.push({
        code: "onchain_unchecked",
        short: "On-chain checks not run",
        detail: "No mint account was read, so freeze authority and Token-2022 extensions are unchecked"
      });
    }
    const rpcChecked = !!(mintMeta && mintMeta.exists);
    let status = "safe";
    if (hardFlags.length > 0) status = "danger";
    else if (!rpcChecked) status = "unknown";
    else if (cautionFlags.length > 0) status = "caution";
    return {
      status,
      hardFlags,
      cautionFlags,
      infoFlags,
      metrics: {
        holders,
        fdvUsd,
        poolAgeHours: ageHours != null ? Math.round(ageHours * 100) / 100 : null,
        effectiveMinAgeHours,
        isAccelerated,
        freezeAuthority: freezeAddr,
        freezeActive,
        freezeKnown: !!(mintMeta && mintMeta.exists) || typeof input.freezeAuthorityDisabledHint === "boolean" || typeof cg?.freezeAuthority === "boolean",
        isWhitelistedFreeze,
        mintAuthority,
        transferFeePct,
        pendingTransferFeePct,
        pendingTransferFeeEpoch,
        permanentDelegate,
        isWhitelistedPermanentDelegate,
        defaultAccountStateFrozen,
        transferHookProgramId,
        isToken2022,
        rpcChecked,
        // CoinGecko (Beta): where `holders` came from, and the extra holder signals
        holdersSource: holders == null ? null : input.holdersSource || null,
        coingeckoChecked: !!cg,
        top10Pct,
        devHoldingPct,
        honeypot,
        gtScore: cg?.gtScore ?? null
      }
    };
  }

  // src/formatters.js
  var cleanZero = (val, eps = 0.05) => Math.abs(val) < eps ? 0 : val;
  function formatUSD(val) {
    const num = toFiniteNumber(val);
    if (num == null) return "—";
    if (num <= -1e-3) return `-${formatUSD(-num)}`;
    if (num < 1e-3) return "$0.00";
    if (num >= 999995e3) return `$${(num / 1e9).toFixed(2)}B`;
    if (num >= 999995) return `$${(num / 1e6).toFixed(2)}M`;
    if (num >= 999.995) return `$${(num / 1e3).toFixed(2)}K`;
    if (num >= 0.01) return `$${num.toFixed(2)}`;
    return "<$0.01";
  }
  function formatFeeRate(pct) {
    const num = toFiniteNumber(pct);
    if (num == null || num <= 0) return "—";
    if (num >= 1e3) return `${Math.round(num).toLocaleString("en-US")}%`;
    return `${num.toFixed(2)}%`;
  }
  function formatBaseFee(pct) {
    const num = roundBaseFee(pct);
    if (num == null) return "—";
    return `${num}%`;
  }
  function formatPctChange(val) {
    const raw = toFiniteNumber(val);
    if (raw == null) return "";
    const pct = cleanZero(raw);
    const sign = pct >= 0 ? "+" : "";
    const cls = pct >= 0 ? "metagent-green" : "metagent-red";
    return `<span class="${cls}">${sign}${pct.toFixed(1)}%</span>`;
  }
  function truncateAddr(addr) {
    if (!addr) return "";
    return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
  }

  // src/ui/helpers.js
  function flashLabel(el, show, ms = 1400) {
    if (!el) return;
    if (el._metagentFlashTimer) clearTimeout(el._metagentFlashTimer);
    else el._metagentFlashOrig = {
      nodes: [...el.childNodes].map((node) => node.cloneNode(true)),
      className: el.getAttribute("class"),
      style: el.getAttribute("style")
    };
    if (typeof show === "function") show(el);
    else el.textContent = show;
    el._metagentFlashTimer = setTimeout(() => {
      const orig = el._metagentFlashOrig;
      el.replaceChildren(...orig.nodes);
      if (orig.className == null) el.removeAttribute("class");
      else el.setAttribute("class", orig.className);
      if (orig.style == null) el.removeAttribute("style");
      else el.setAttribute("style", orig.style);
      el._metagentFlashTimer = null;
    }, ms);
  }
  function copyText(text, { el, show, ms } = {}) {
    const fail = () => {
      flashStatusError("Could not copy to clipboard");
      return false;
    };
    if (!navigator.clipboard?.writeText) return Promise.resolve(fail());
    return navigator.clipboard.writeText(text).then(
      () => {
        if (el) flashLabel(el, show, ms);
        return true;
      },
      fail
    );
  }

  // src/cards/token-bar.js
  var COINGECKO_CREDIT_URL = "https://www.coingecko.com/en/api/";
  function formatPoolAge(hours) {
    if (hours == null || !Number.isFinite(hours) || hours < 0) return "—";
    if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
    if (hours < 48) return `${hours.toFixed(1)}h`;
    return `${Math.round(hours / 24)}d`;
  }
  function renderRugPillHtml(rugCheck, isOpen) {
    if (!rugCheck) return "";
    const expanded = isOpen ? "true" : "false";
    if (rugCheck.status === "danger") {
      return html`<button type="button" class="metagent-rug-pill metagent-rug-danger ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Risk (${rugCheck.hardFlags.length})</button>`;
    }
    if (rugCheck.status === "caution") {
      return html`<button type="button" class="metagent-rug-pill metagent-rug-caution ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Warn (${rugCheck.cautionFlags.length})</button>`;
    }
    if (rugCheck.status === "unknown") {
      return html`<button type="button" class="metagent-rug-pill metagent-rug-unknown ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Unchecked</button>`;
    }
    return html`<button type="button" class="metagent-rug-pill metagent-rug-safe ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Safe ✓</button>`;
  }
  function renderRugDrawerHtml(rugCheck) {
    if (!rugCheck) return "";
    const m = rugCheck.metrics || {};
    const T = RUG_THRESHOLDS;
    let freezeVal = "—";
    let freezeCls = "";
    if (m.freezeActive && !m.isWhitelistedFreeze) {
      freezeVal = "Active ✕";
      freezeCls = "metagent-red";
    } else if (m.freezeActive && m.isWhitelistedFreeze) {
      freezeVal = "Issuer ✓";
      freezeCls = "metagent-green";
    } else if (m.rpcChecked || m.freezeKnown) {
      freezeVal = "Disabled ✓";
      freezeCls = "metagent-green";
    }
    let taxVal = "—";
    let taxCls = "";
    if (m.rpcChecked) {
      const active = Number(m.transferFeePct) || 0;
      const pending = m.pendingTransferFeePct != null ? Number(m.pendingTransferFeePct) : null;
      const peak = Math.max(active, pending ?? 0);
      if (pending != null) {
        taxVal = `${active.toFixed(1)}% → ${pending.toFixed(1)}%${peak > T.MAX_TRANSFER_FEE_PCT ? " ✕" : ""}`;
        if (peak > T.MAX_TRANSFER_FEE_PCT) taxCls = "metagent-red";
      } else if (active > T.MAX_TRANSFER_FEE_PCT) {
        taxVal = `${active.toFixed(1)}% ✕`;
        taxCls = "metagent-red";
      } else if (active > 0) {
        taxVal = `${active.toFixed(2)}%`;
      } else {
        taxVal = m.isToken2022 ? "0% (T-22) ✓" : "0% (SPL) ✓";
        taxCls = "metagent-green";
      }
    }
    let holdersVal = "—";
    let holdersCls = "";
    if (m.holders != null) {
      const enough = m.holders >= T.MIN_HOLDERS;
      holdersVal = `${m.holders.toLocaleString("en-US")} ${enough ? "✓" : "!"}`;
      holdersCls = enough ? "metagent-green" : "metagent-gap-mild-text";
    }
    let ageVal = "—";
    let ageCls = "";
    if (m.poolAgeHours != null) {
      const baseAge = formatPoolAge(m.poolAgeHours);
      if (m.poolAgeHours < m.effectiveMinAgeHours) {
        ageVal = `${baseAge} !`;
        ageCls = "metagent-gap-mild-text";
      } else if (m.isAccelerated && m.poolAgeHours < T.MIN_AGE_HOURS) {
        ageVal = `${baseAge} Fast ✓`;
        ageCls = "metagent-green";
      } else {
        ageVal = `${baseAge} ✓`;
        ageCls = "metagent-green";
      }
    }
    let mintAuthVal = "—";
    let mintAuthCls = "";
    if (m.rpcChecked) {
      if (m.mintAuthority) {
        mintAuthVal = "Active (Info)";
      } else {
        mintAuthVal = "Renounced ✓";
        mintAuthCls = "metagent-green";
      }
    }
    let extVal = "—";
    let extCls = "";
    if (m.rpcChecked) {
      const extFlags = [];
      if (m.permanentDelegate && !m.isWhitelistedPermanentDelegate) extFlags.push("Delegate");
      if (m.defaultAccountStateFrozen) extFlags.push("Frozen");
      if (m.transferHookProgramId) extFlags.push("Hook");
      if (extFlags.length > 0) {
        extVal = extFlags.length === 1 ? `${extFlags[0]} ✕` : `${extFlags.length} Flags ✕`;
        extCls = "metagent-red";
      } else if (m.isWhitelistedPermanentDelegate) {
        extVal = "Issuer ✓";
        extCls = "metagent-green";
      } else {
        extVal = "Clean ✓";
        extCls = "metagent-green";
      }
    }
    let cgRow = "";
    if (m.coingeckoChecked) {
      let top10Val = "—";
      let top10Cls = "";
      if (m.top10Pct != null) {
        const flagged = rugCheck.cautionFlags.some((f) => f.code === "top10_concentration");
        top10Val = `${m.top10Pct.toFixed(1)}% ${flagged ? "!" : "✓"}`;
        top10Cls = flagged ? "metagent-gap-mild-text" : "metagent-green";
      }
      const devVal = m.devHoldingPct != null ? `${m.devHoldingPct.toFixed(1)}%` : "—";
      const gtVal = m.gtScore != null ? `${Math.round(m.gtScore)}/100` : "—";
      cgRow = html`
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">TOP 10</span>
          <span class="metagent-tile-val ${top10Cls}">${top10Val}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">DEV HOLDS</span>
          <span class="metagent-tile-val">${devVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">GT SCORE</span>
          <span class="metagent-tile-val">${gtVal}</span>
        </div>`;
    }
    const cgFields = [m.holdersSource === "coingecko" ? "Holders" : "", m.coingeckoChecked ? "top 10, dev & GT Score" : ""].filter(Boolean).join(", ");
    const cgLabel = cgFields ? html`<p class="metagent-rug-source">${cgFields}: Beta (<a href="${COINGECKO_CREDIT_URL}" target="_blank" rel="noopener noreferrer">CoinGecko</a>)</p>` : "";
    const notes = [
      ...rugCheck.hardFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-danger">• ${f.detail}</div>`),
      ...rugCheck.cautionFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-caution">• ${f.detail}</div>`),
      ...rugCheck.infoFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-info">• ${f.detail}</div>`)
    ];
    return html`
    <div class="metagent-rug-drawer" id="metagent-rug-drawer" data-patch-key="rug-drawer">
      <div class="metagent-rug-grid">
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">FREEZE AUTH</span>
          <span class="metagent-tile-val ${freezeCls}">${freezeVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">TRANSFER TAX</span>
          <span class="metagent-tile-val ${taxCls}">${taxVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">T-22 EXT</span>
          <span class="metagent-tile-val ${extCls}">${extVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">HOLDERS</span>
          <span class="metagent-tile-val ${holdersCls}">${holdersVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">POOL AGE</span>
          <span class="metagent-tile-val ${ageCls}">${ageVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">MINT AUTH</span>
          <span class="metagent-tile-val ${mintAuthCls}">${mintAuthVal}</span>
        </div>
        ${cgRow}
      </div>
      ${cgLabel}
      ${notes.length ? html`<div class="metagent-rug-notes">${notes}</div>` : ""}
    </div>
  `;
  }
  function renderTokenBarOnlyHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap, poolCount = null }) {
    const mintShort = truncateAddr(tokenMint);
    return html`
    <div class="metagent-token-bar" data-patch-key="token-bar">
      <button type="button" class="metagent-token-addr" id="metagent-copy-mint" aria-label="Copy token address">
        <span class="metagent-token-addr-label">${tokenSymbol ? html`<strong>${tokenSymbol}</strong><span>·</span>` : ""}<span>${mintShort}</span></span>
        ${iconHtml("copy", { size: 9, className: "metagent-token-copy-icon" })}
      </button>
      <div class="metagent-token-bar-right">
        ${renderRugPillHtml(rugCheck, isRugDrawerOpen)}
        ${marketCap != null ? html`<span class="metagent-market-ref">mc: <strong>${formatUSD(marketCap)}</strong></span>` : ""}
        ${poolCount != null ? html`<span class="metagent-pool-count">${poolCount} pool${poolCount !== 1 ? "s" : ""}</span>` : ""}
      </div>
    </div>
  `;
  }
  function renderTokenBarHtml(opts) {
    return html`
    ${renderTokenBarOnlyHtml(opts)}
    ${opts.isRugDrawerOpen ? renderRugDrawerHtml(opts.rugCheck) : ""}
  `;
  }
  function renderTokenRugBannerHtml(rugCheck, { showRelock = false } = {}) {
    if (rugCheck?.status === "danger") {
      return html`
      <div class="metagent-warning-banner metagent-warning-severe metagent-token-rug-banner" data-patch-key="rug-banner" role="status">
        <span class="metagent-warning-level">High Risk</span>
        <span class="metagent-rug-banner-text">${rugCheck.hardFlags.map((f) => f.short).join(" · ")}</span>
        ${showRelock ? html`<button type="button" class="metagent-rug-relock-btn" id="metagent-rug-relock">Hide</button>` : ""}
      </div>
    `;
    }
    if (rugCheck?.status === "caution") {
      return html`
      <div class="metagent-warning-banner metagent-warning-mild metagent-token-rug-banner" data-patch-key="rug-banner" role="status">
        <span class="metagent-warning-level">Caution</span>
        <span class="metagent-rug-banner-text">${rugCheck.cautionFlags.map((f) => f.short).join(" · ")}</span>
      </div>
    `;
    }
    return "";
  }
  function onClickOnce(el, handler) {
    if (!el || el._metagentBound) return;
    el._metagentBound = true;
    el.addEventListener("click", handler);
  }
  function bindTokenBarEvents(tokenMint, onDrawerToggle) {
    onClickOnce($("metagent-rug-pill"), (e) => {
      e.stopPropagation();
      state.isRugDrawerOpen = !state.isRugDrawerOpen;
      onDrawerToggle();
    });
    onClickOnce($("metagent-copy-mint"), () => {
      const mint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint || tokenMint;
      if (!mint) return;
      copyText(mint, {
        el: $("metagent-copy-mint"),
        show: (el) => {
          setHtml(el, html`<strong>Copied!</strong>`);
        },
        ms: 1200
      });
    });
  }

  // src/cards/pool-card.js
  var orSkeleton = (value, pending) => value === "—" && pending ? html`<span class="metagent-skel metagent-skel-val" role="img" aria-label="Loading"></span>` : value;
  function rugGateHtml(rugCheck, totalCount) {
    const hardItems = rugCheck.hardFlags.map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-hard">${f.detail}</li>`);
    const cautionItems = rugCheck.cautionFlags.map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-caution">${f.detail}</li>`);
    return html`
    <div class="metagent-rug-gate" data-patch-key="rug-gate" role="alert">
      <div class="metagent-rug-gate-head">
        <div class="metagent-rug-gate-icon" aria-hidden="true">
          ${iconHtml("rugShield", { size: 18 })}
        </div>
        <div class="metagent-rug-gate-titles">
          <p class="metagent-rug-gate-title">High Rug Risk Detected</p>
          <p class="metagent-rug-gate-sub">${totalCount} Meteora pool${totalCount !== 1 ? "s" : ""} hidden to prevent accidental entry</p>
        </div>
      </div>
      <ul class="metagent-rug-gate-list">
        ${hardItems}
        ${cautionItems}
      </ul>
      <button type="button" class="metagent-rug-bypass-btn" id="metagent-rug-bypass">
        Show ${totalCount} Pool${totalCount !== 1 ? "s" : ""} Anyway
      </button>
    </div>
  `;
  }
  function poolCardHtml(pool, isTop) {
    const feeRateStr = formatFeeRate(pool.fee24hPct);
    const feeUsdStr = formatUSD(pool.fee24h);
    const volStr = formatUSD(pool.volume24h);
    const tvlStr = formatUSD(pool.tvl);
    const changeStr = formatPctChange(pool.priceChange24h);
    const waitingForDex = poolWaitsForDexListing(pool);
    const badgeSlug = pool.type.toLowerCase().replace(/\s+/g, "-");
    const cleanGap = pool.priceGapPct != null ? cleanZero(pool.priceGapPct) : null;
    const gapSign = cleanGap != null && cleanGap > 0 ? "+" : "";
    const gapStr = cleanGap != null ? `${gapSign}${cleanGap.toFixed(1)}%` : "—";
    let priceDiffTileClass = "";
    let priceDiffColorClass = "";
    if (pool.priceWarning === "severe") {
      priceDiffTileClass = "metagent-tile-warning-severe";
      priceDiffColorClass = "metagent-gap-severe-text";
    } else if (pool.priceWarning === "mild") {
      priceDiffTileClass = "metagent-tile-warning-mild";
      priceDiffColorClass = "metagent-gap-mild-text";
    }
    return html`
    <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-patch-key="pool:${pool.address}">
      <!-- Card Header: Title + Type + Top Badge + Trade Button -->
      <div class="metagent-card-head">
        <div class="metagent-head-left">
          <div class="metagent-head-title-row">
            <span class="metagent-pool-name">${pool.name}</span>
            <span class="metagent-type-badge metagent-badge-${badgeSlug}">${pool.type}</span>
            ${isTop ? html`<span class="metagent-top-badge">TOP</span>` : ""}
            ${pool.isBlacklisted ? html`<span class="metagent-blacklisted-badge">BLACKLISTED</span>` : ""}
          </div>
        </div>
        <div class="metagent-head-right">
          <a class="metagent-quick-trade" href="${pool.meteoraUrl}" target="_blank" rel="noopener noreferrer">
            <span>Trade</span>
            ${iconHtml("arrowUpRight", { size: 7.5 })}
          </a>
        </div>
      </div>

      <!-- Bento Metric Tiles: 4 Columns x 2 Rows -->
      <div class="metagent-bento-grid">
        <!-- Row 1: Core Yield & Volume Performance -->
        <div class="metagent-tile metagent-tile-yield">
          <span class="metagent-tile-lbl">24H FEES/TVL</span>
          <span class="metagent-tile-val metagent-yield-color">${feeRateStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">24H FEES</span>
          <span class="metagent-tile-val metagent-fees-color">${feeUsdStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">VOLUME</span>
          <span class="metagent-tile-val">${volStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">TVL</span>
          <span class="metagent-tile-val">${tvlStr}</span>
        </div>

        <!-- Row 2: Architecture & Market Dynamics -->
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">BASE FEE</span>
          <span class="metagent-tile-val">${formatBaseFee(pool.feeTierPct)}</span>
        </div>
        <div class="metagent-tile metagent-tile-binstep">
          <span class="metagent-tile-lbl">BIN STEP</span>
          <span class="metagent-tile-val metagent-bin-color">${pool.binStep ?? "—"}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">24H CHANGE</span>
          <span class="metagent-tile-val">${changeStr ? rawHtml(changeStr) : orSkeleton("—", waitingForDex)}</span>
        </div>
        <div class="metagent-tile ${priceDiffTileClass}">
          <span class="metagent-tile-lbl metagent-tile-lbl-row">
            <span>PRICE DIFF</span>
            ${pool.priceWarning !== "none" ? iconHtml("warnTriangle", { size: 7.5, className: "metagent-tile-warn-icon" }) : ""}
          </span>
          <span class="metagent-tile-val ${priceDiffColorClass}">${orSkeleton(gapStr, waitingForDex)}</span>
        </div>
      </div>
    </div>
  `;
  }

  // src/cards/render.js
  function patchBlocks(container, blocks) {
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType !== 1) node.remove();
    }
    const prevByKey = /* @__PURE__ */ new Map();
    for (const old of Array.from(container.children)) {
      const key = old._metagentKey;
      if (key && !prevByKey.has(key)) prevByKey.set(key, old);
    }
    let tpl = null;
    const desired = [];
    for (const [key, safe] of blocks) {
      if (!safe) continue;
      const source = String(safe);
      if (!source) continue;
      const old = prevByKey.get(key);
      if (old && old._metagentHtml === source) {
        prevByKey.delete(key);
        desired.push(old);
        continue;
      }
      if (!tpl) tpl = document.createElement("template");
      setHtml(tpl, safe);
      const el = tpl.content.firstElementChild;
      if (!el) continue;
      el._metagentKey = key;
      el._metagentHtml = source;
      desired.push(el);
    }
    const keep = new Set(desired);
    for (const old of Array.from(container.children)) {
      if (!keep.has(old)) old.remove();
    }
    let cursor = container.firstElementChild;
    for (const node of desired) {
      if (cursor && node === cursor) {
        cursor = cursor.nextElementSibling;
      } else {
        container.insertBefore(node, cursor);
      }
    }
  }
  function coingeckoCreditHtml() {
    return html`<p class="metagent-data-credit" data-patch-key="cg-credit">Powered by <a href="${COINGECKO_CREDIT_URL}" target="_blank" rel="noopener noreferrer">CoinGecko API</a></p>`;
  }
  function renderNoPools(mint, symbol, name, otherChain) {
    const content = $("metagent-content");
    if (!content) return;
    const tokenMint = otherChain ? "" : mint || state.currentTokenMint || state.currentMint || "";
    const tokenSymbol = otherChain ? "" : symbol || state.currentTokenSymbol || "";
    const tokenName = otherChain ? "" : name || state.currentTokenName || "";
    const rugCheck = tokenMint ? state.cachedRugCheck || null : null;
    const isRugDrawerOpen = !!(tokenMint && state.isRugDrawerOpen);
    const resolvedMarketCap = tokenMint ? state.cachedMarketCap || null : null;
    let view;
    if (tokenMint) {
      view = html`
      <div class="metagent-no-pools-view">
        ${renderTokenBarHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap: resolvedMarketCap })}
        ${renderTokenRugBannerHtml(rugCheck)}
        ${missingPoolCardHtml(tokenMint, tokenSymbol, tokenName)}
        ${resolvedMarketCap && state.cachedCoingeckoData ? coingeckoCreditHtml() : ""}
      </div>
    `;
    } else {
      const emptySub = otherChain ? "No Meteora pool: Meteora only supports Solana" : "Navigate to a token or screener page";
      view = html`
      <div class="metagent-empty">
        <div class="metagent-empty-icon">
          ${iconHtml("emptyCircle", { size: 26 })}
        </div>
        <p class="metagent-empty-title">${otherChain ? `${otherChain.toUpperCase()} Token Detected` : "No Token Detected"}</p>
        <p class="metagent-empty-sub">${emptySub}</p>
        ${otherChain ? "" : html`
        <a class="metagent-action-btn" href="https://app.meteora.ag" target="_blank" rel="noopener noreferrer">
          Explore Meteora ↗
        </a>
        `}
      </div>
    `;
    }
    showLoading(false);
    syncFilterDot();
    const markup = String(view);
    if (content._metagentHtml === markup) return;
    setHtml(content, view);
    content._metagentHtml = markup;
    if (tokenMint) {
      bindNotifyCard(content, tokenMint, tokenSymbol, tokenName);
      bindTokenBarEvents(tokenMint, () => renderNoPools(mint, symbol, name, otherChain));
    }
  }
  function renderPoolsView() {
    const content = $("metagent-content");
    if (!content) return;
    const { currentMint, cachedMarketCap, filterState } = state;
    const cachedAllPools = visiblePools();
    if (cachedAllPools.length === 0) {
      renderNoPools(state.currentTokenMint || currentMint, state.currentTokenSymbol, state.currentTokenName);
      return;
    }
    const resolvedMint = state.currentTokenMint || cachedAllPools[0]?._tokenMint || currentMint;
    const tokenSymbol = state.currentTokenSymbol || cachedAllPools[0]?.baseToken?.symbol || "";
    const notifyTargets = notifyTargetsFor(cachedAllPools);
    const totalCount = cachedAllPools.length;
    const resolvedMarketCap = cachedMarketCap || null;
    const filteredPools = getFilteredAndSortedPools();
    const displayPools = filteredPools.slice(0, filterState.topN);
    syncFilterDot();
    const rugCheck = state.cachedRugCheck || null;
    const isRugDrawerOpen = !!state.isRugDrawerOpen;
    const isGated = isRugGateBlocking();
    const blocks = [
      ["token-bar", renderTokenBarOnlyHtml({
        tokenMint: resolvedMint,
        tokenSymbol,
        rugCheck,
        isRugDrawerOpen,
        marketCap: resolvedMarketCap,
        poolCount: totalCount
      })]
    ];
    if (isRugDrawerOpen && rugCheck) {
      blocks.push(["rug-drawer", renderRugDrawerHtml(rugCheck)]);
    }
    if (isGated && rugCheck) {
      blocks.push(["rug-gate", rugGateHtml(rugCheck, totalCount)]);
    } else {
      const banner = renderTokenRugBannerHtml(rugCheck, { showRelock: true });
      if (banner) blocks.push(["rug-banner", banner]);
      if (displayPools.length === 0) {
        blocks.push(["empty", html`
        <div class="metagent-empty" data-patch-key="empty">
          <p class="metagent-empty-title">No pools match current filters</p>
          <p class="metagent-empty-sub">Try changing pool type or disabling filters</p>
          <button class="metagent-action-btn" id="metagent-clear-filters">Reset Filters</button>
        </div>
      `]);
      } else {
        displayPools.forEach((pool, i) => blocks.push([`pool:${pool.address}`, poolCardHtml(pool, i === 0)]));
      }
      if (notifyTargets.length === 1 && resolvedMint) {
        blocks.push(["missing-bar", missingPoolBarHtml(resolvedMint, tokenSymbol, state.currentTokenName || "", notifyTargets[0])]);
      }
    }
    if (state.cachedCoingeckoData) blocks.push(["cg-credit", coingeckoCreditHtml()]);
    const scrollTop = content.scrollTop;
    showLoading(false);
    const signature = blocks.map(([, s]) => String(s)).join("");
    if (content._metagentHtml === signature) return;
    patchBlocks(content, blocks);
    content._metagentHtml = signature;
    if (content.scrollTop !== scrollTop) content.scrollTop = scrollTop;
    if (!isGated && notifyTargets.length === 1 && resolvedMint) {
      bindNotifyCard(content, resolvedMint, tokenSymbol, state.currentTokenName || "");
    }
    bindTokenBarEvents(resolvedMint, () => renderPoolsView());
    onClickOnce($("metagent-rug-bypass"), () => {
      state.rugGateDismissedMint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint;
      renderPoolsView();
    });
    onClickOnce($("metagent-rug-relock"), () => {
      state.rugGateDismissedMint = null;
      renderPoolsView();
    });
    onClickOnce($("metagent-clear-filters"), () => {
      resetFilterState();
      renderPoolsView();
    });
  }
  function renderError(err, { onRetry = null } = {}) {
    const content = $("metagent-content");
    if (!content) return;
    const view = html`
    <div class="metagent-empty">
      <p class="metagent-empty-title metagent-empty-title-error">Error</p>
      <p class="metagent-empty-sub">${err}</p>
      <button class="metagent-action-btn" id="metagent-retry">Retry Scan</button>
    </div>
  `;
    showLoading(false);
    const markup = String(view);
    if (content._metagentHtml === markup) return;
    setHtml(content, view);
    content._metagentHtml = markup;
    if (onRetry) $("metagent-retry")?.addEventListener("click", onRetry);
  }

  // src/filter/markup.js
  function filterWindowCard() {
    return h(
      "div",
      { class: "metagent-modal-card", id: "metagent-modal-card" },
      // Modal Header
      h(
        "div",
        { class: "metagent-modal-header" },
        h(
          "div",
          { class: "metagent-modal-title-wrap" },
          h(
            "div",
            { class: "metagent-modal-icon-badge" },
            svg(html`<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2.5 4h11M4.5 8h7M6.5 12h3" class="metagent-filter-icon-path" stroke-width="2" stroke-linecap="round"></path></svg>`)
          ),
          h(
            "div",
            null,
            h("div", { class: "metagent-modal-title", text: "Filter & Sort Pools" }),
            h("div", { class: "metagent-modal-subtitle", text: "Configure pool view and liquidity guards" })
          )
        ),
        h(
          "button",
          { class: "metagent-btn-icon metagent-modal-close-btn", id: "metagent-close-modal", "aria-label": "Close Filter Dialog" },
          icon("close", { size: 8 })
        )
      ),
      // Modal Body
      h(
        "div",
        { class: "metagent-modal-body metagent-stagger" },
        // 2-Column Row: Pool Type + Top N
        h(
          "div",
          { class: "metagent-modal-grid-2" },
          h(
            "div",
            { class: "metagent-fsection" },
            h("div", { class: "metagent-flabel", text: "Pool Architecture" }),
            h(
              "div",
              { class: "metagent-fgroup", "data-group": "poolType" },
              h("button", { class: "metagent-fbtn active", "data-val": "all", text: "All" }),
              h("button", { class: "metagent-fbtn", "data-val": "dlmm", text: "DLMM" }),
              h("button", { class: "metagent-fbtn", "data-val": "damm", text: "DAMM v2" })
            )
          ),
          h(
            "div",
            { class: "metagent-fsection" },
            h("div", { class: "metagent-flabel", text: "Pools Shown" }),
            h(
              "div",
              { class: "metagent-fgroup", "data-group": "topN" },
              h("button", { class: "metagent-fbtn active", "data-val": "3", text: "Top 3" }),
              h("button", { class: "metagent-fbtn", "data-val": "5", text: "Top 5" }),
              h("button", { class: "metagent-fbtn", "data-val": "10", text: "Top 10" }),
              h("button", { class: "metagent-fbtn", "data-val": "all", text: "All" })
            )
          )
        ),
        // Section: Sort By
        h(
          "div",
          { class: "metagent-fsection" },
          h("div", { class: "metagent-flabel", text: "Sort By" }),
          h(
            "div",
            { class: "metagent-fgroup", "data-group": "sortBy" },
            h("button", { class: "metagent-fbtn active", "data-val": "volume", text: "Volume" }),
            h("button", { class: "metagent-fbtn", "data-val": "fees", text: "24h Fees" }),
            h("button", { class: "metagent-fbtn", "data-val": "ratio", text: "Fees/TVL" }),
            h("button", { class: "metagent-fbtn", "data-val": "tvl", text: "TVL" })
          )
        ),
        // Section: Specific Bin Step Filter
        h(
          "div",
          { class: "metagent-filter-card", id: "metagent-binstep-card" },
          h(
            "div",
            { class: "metagent-flabel-row" },
            h(
              "div",
              { class: "metagent-flabel-wrap" },
              h("span", { class: "metagent-flabel", text: "Bin Step" }),
              " ",
              h("span", { class: "metagent-flabel-hint", text: "Multi-select" })
            ),
            h("span", { class: "metagent-flabel-sub", id: "metagent-binstep-active-txt", text: "All Steps" })
          ),
          h("div", { class: "metagent-binstep-grid", id: "metagent-chips-binstep" })
          /* Dynamically populated in updateFilterModalUI with 5x2 checkbox tiles */
        ),
        // Section: Base Fee Tier (Multi-select Grid)
        h(
          "div",
          { class: "metagent-filter-card", id: "metagent-basefee-card" },
          h(
            "div",
            { class: "metagent-flabel-row" },
            h(
              "div",
              { class: "metagent-flabel-wrap" },
              h("span", { class: "metagent-flabel", text: "Base Fee Tier" }),
              " ",
              h("span", { class: "metagent-flabel-hint", text: "Multi-select" })
            ),
            h("span", { class: "metagent-flabel-sub", id: "metagent-basefee-active-txt", text: "All Fees" })
          ),
          h("div", { class: "metagent-fee-grid", id: "metagent-chips-basefee" })
          /* Dynamically populated in updateFilterModalUI with Meteora DLMM tiers */
        ),
        // Section: Min 24h Fees / TVL Yield (Interactive Slider + Real-Time Match Counter)
        h(
          "div",
          { class: "metagent-filter-card", id: "metagent-ratio-card" },
          h(
            "div",
            { class: "metagent-flabel-row" },
            h(
              "div",
              { class: "metagent-flabel-wrap" },
              h("span", { class: "metagent-flabel", text: "Min 24h Fees / TVL" }),
              " ",
              h("span", { class: "metagent-ratio-match-badge", id: "metagent-ratio-match-badge", text: "All pools match" })
            ),
            h(
              "div",
              { class: "metagent-ratio-stat-wrap" },
              h("span", { class: "metagent-flabel-sub", id: "metagent-ratio-active-txt", text: "Any Yield" }),
              " ",
              h("span", { class: "metagent-ratio-apr-sub", id: "metagent-ratio-apr-txt" })
            )
          ),
          // Linear Slider Range Input (0% to 10%, evenly spaced ticks)
          h(
            "div",
            { class: "metagent-slider-wrap" },
            h("input", { type: "range", class: "metagent-range-slider", id: "metagent-slider-ratio", min: "0", max: "10", step: "0.05", value: "0", "aria-label": "Minimum 24h fees / TVL, in percent", "aria-describedby": "metagent-ratio-active-txt" }),
            h(
              "div",
              { class: "metagent-slider-ticks" },
              h("span", { text: "0%" }),
              " ",
              h("span", { text: "2%" }),
              " ",
              h("span", { text: "4%" }),
              " ",
              h("span", { text: "6%" }),
              " ",
              h("span", { text: "8%" }),
              " ",
              h("span", { text: "10%+" })
            )
          ),
          // Realistic Quick-Snap Presets
          h(
            "div",
            { class: "metagent-preset-group metagent-ratio-presets", id: "metagent-chips-minratio" },
            h("button", { class: "metagent-preset-btn metagent-chip active", "data-minratio": "0", text: "Any" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.05", text: "0.05%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.1", text: "0.1%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.25", text: "0.25%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.5", text: "0.5%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "1", text: "1.0%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "2", text: "2.0%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "5", text: "5.0%" })
          )
        ),
        // Section: Min 24h Volume
        h(
          "div",
          { class: "metagent-filter-card" },
          h(
            "div",
            { class: "metagent-flabel-row" },
            h("span", { class: "metagent-flabel", text: "Min 24h Volume" }),
            " ",
            h("span", { class: "metagent-flabel-sub", id: "metagent-vol-active-txt", text: "Any Volume" })
          ),
          h(
            "div",
            { class: "metagent-filter-control-row" },
            h(
              "div",
              { class: "metagent-preset-group", id: "metagent-chips-minvol" },
              h("button", { class: "metagent-preset-btn metagent-chip active", "data-minvol": "0", text: "Any" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "1000", text: "$1K+" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "10000", text: "$10K+" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "50000", text: "$50K+" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "100000", text: "$100K+" })
            ),
            h(
              "div",
              { class: "metagent-custom-input-wrap" },
              h("span", { class: "metagent-custom-prefix", text: "$" }),
              h("input", { type: "number", class: "metagent-custom-input", id: "metagent-input-minvol", placeholder: "Custom", min: "0", step: "1000", "aria-label": "Custom minimum 24h volume, in USD" })
            )
          )
        ),
        // Section: Safety & Conditions
        h(
          "div",
          { class: "metagent-fsection" },
          h("div", { class: "metagent-flabel", text: "Safety & Liquidity Guards" }),
          h(
            "div",
            { class: "metagent-conditions-grid" },
            h(
              "label",
              { class: "metagent-condition-card" },
              h("input", { type: "checkbox", id: "metagent-chk-tvl" }),
              h("span", { class: "metagent-check-custom" }),
              " ",
              h(
                "span",
                { class: "metagent-condition-text" },
                h("strong", { text: "Only Active Liquidity" }),
                " ",
                h("span", { text: "Exclude dust (TVL ≥ $1)" })
              )
            ),
            h(
              "label",
              { class: "metagent-condition-card" },
              h("input", { type: "checkbox", id: "metagent-chk-gapped" }),
              h("span", { class: "metagent-check-custom" }),
              " ",
              h(
                "span",
                { class: "metagent-condition-text" },
                h("strong", { text: "Hide Gapped Pools" }),
                " ",
                h("span", { text: `Filter >${PRICE_GAP_WARN_PCT}% price diff` })
              )
            ),
            h(
              "label",
              { class: "metagent-condition-card metagent-condition-card-wide", id: "metagent-card-quotes" },
              h("input", { type: "checkbox", id: "metagent-chk-quotes" }),
              h("span", { class: "metagent-check-custom" }),
              " ",
              h(
                "span",
                { class: "metagent-condition-text" },
                h("strong", { text: "Verified Quotes Only" }),
                " ",
                // Kinds, not a list: stays true when a quote token is added (QUOTE_TOKENS, src/shared/pools.js)
                h("span", { text: "SOL, USD stablecoins, EURC or staked SOL" })
              )
            )
          )
        )
      ),
      // Modal Footer
      h(
        "div",
        { class: "metagent-modal-footer" },
        h("button", { class: "metagent-btn-freset", id: "metagent-btn-freset", text: "Reset Defaults" }),
        h("button", { class: "metagent-btn-fapply", id: "metagent-btn-fapply", text: "Apply Filters" })
      )
    );
  }

  // src/filter/sync.js
  function scopedPoolsForDraft(draftFilterState, cachedAllPools) {
    const quotePools = draftFilterState.onlyTrustedQuotes ? cachedAllPools.filter((p) => p.isTrustedQuote) : cachedAllPools;
    return poolsForFilterType(quotePools, draftFilterState.poolType);
  }
  function pruneDraftFilterState() {
    const { draftFilterState, cachedAllPools } = state;
    const isDammV2 = draftFilterState.poolType === "damm";
    const isDlmm = draftFilterState.poolType === "dlmm";
    const scopedPools = scopedPoolsForDraft(draftFilterState, cachedAllPools);
    if (isDammV2) {
      draftFilterState.binSteps = ["all"];
    } else if (isDlmm) {
      const binSet = new Set(scopedPools.filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)));
      draftFilterState.binSteps = pruneMultiSelect(draftFilterState.binSteps, (v) => binSet.has(Number(v)));
    }
    if (isDammV2 || isDlmm) {
      const feeSet = new Set(scopedPools.map((p) => roundBaseFee(p.feeTierPct)).filter((v) => v != null));
      draftFilterState.baseFees = pruneMultiSelect(draftFilterState.baseFees, (v) => feeSet.has(Number(v)));
    }
  }
  function updateFilterModalUI() {
    const overlay = $("metagent-modal-overlay");
    if (!overlay) return;
    const { draftFilterState, cachedAllPools } = state;
    const isDammV2 = draftFilterState.poolType === "damm";
    const isDlmm = draftFilterState.poolType === "dlmm";
    const scopedPools = scopedPoolsForDraft(draftFilterState, cachedAllPools);
    const binStepCard = $("metagent-binstep-card");
    if (binStepCard) {
      binStepCard.classList.toggle("is-disabled", isDammV2);
    }
    const binStepHint = $$("#metagent-binstep-card .metagent-flabel-hint")[0];
    if (binStepHint) {
      binStepHint.textContent = isDammV2 ? "DLMM Only" : isDlmm ? "Active DLMM" : "Multi-select";
    }
    const binChipsContainer = $("metagent-chips-binstep");
    if (binChipsContainer) {
      renderChipGrid(binChipsContainer, {
        kind: "binstep",
        attr: "data-binstep",
        standard: [10, 20, 25, 50, 80, 100, 125, 200, 400],
        poolValues: (isDammV2 ? [] : scopedPools).filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)),
        selected: draftFilterState.binSteps,
        restrict: isDlmm
      });
    }
    const binStepTxt = $("metagent-binstep-active-txt");
    if (binStepTxt) {
      if (isDammV2) {
        setHtml(binStepTxt, html`<span class="metagent-disabled-tag">N/A (DLMM Only)</span>`);
      } else if (isDlmm && scopedPools.length === 0) {
        setHtml(binStepTxt, html`<span class="metagent-disabled-tag">0 DLMM Pools</span>`);
      } else {
        const curBins = draftFilterState.binSteps || ["all"];
        if (curBins.includes("all") || curBins.length === 0) {
          binStepTxt.textContent = "All Steps";
        } else if (curBins.length === 1) {
          binStepTxt.textContent = `Bin ${curBins[0]}`;
        } else {
          const sorted = [...curBins].map(Number).sort((a, b) => a - b);
          binStepTxt.textContent = `Bins (${sorted.length}): ${sorted.join(", ")}`;
        }
      }
    }
    const baseFeeContainer = $("metagent-chips-basefee");
    if (baseFeeContainer) {
      renderChipGrid(baseFeeContainer, {
        kind: "fee",
        attr: "data-basefee",
        standard: [0.01, 0.02, 0.03, 0.04, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.8, 1, 1.5, 2, 3, 5],
        poolValues: scopedPools.map((p) => roundBaseFee(p.feeTierPct)).filter((v) => v != null),
        selected: draftFilterState.baseFees,
        restrict: isDammV2 || isDlmm,
        suffix: "%"
      });
    }
    const baseFeeHint = $$("#metagent-basefee-card .metagent-flabel-hint")[0];
    if (baseFeeHint) {
      baseFeeHint.textContent = isDammV2 ? "Active DAMM v2" : isDlmm ? "Active DLMM" : "Multi-select";
    }
    const baseFeeActiveTxt = $("metagent-basefee-active-txt");
    if (baseFeeActiveTxt) {
      const curBaseFees = draftFilterState.baseFees || ["all"];
      const isAllBaseFee = curBaseFees.includes("all") || curBaseFees.length === 0;
      if ((isDammV2 || isDlmm) && scopedPools.length === 0) {
        setHtml(baseFeeActiveTxt, html`<span class="metagent-disabled-tag">0 ${isDammV2 ? "DAMM v2" : "DLMM"} Pools</span>`);
      } else if (isAllBaseFee) {
        baseFeeActiveTxt.textContent = "All Fees";
      } else if (curBaseFees.length === 1) {
        baseFeeActiveTxt.textContent = `${curBaseFees[0]}% Base Fee`;
      } else {
        const sorted = [...curBaseFees].map(Number).sort((a, b) => a - b);
        baseFeeActiveTxt.textContent = `${sorted.map((f) => `${f}%`).join(", ")}`;
      }
    }
    const ratioVal = draftFilterState.minFeeTvlRatio || 0;
    const ratioActiveTxt = $("metagent-ratio-active-txt");
    const ratioAprTxt = $("metagent-ratio-apr-txt");
    const ratioSlider = $("metagent-slider-ratio");
    const ratioMatchBadge = $("metagent-ratio-match-badge");
    if (ratioActiveTxt) {
      ratioActiveTxt.textContent = ratioVal > 0 ? `≥ ${ratioVal.toFixed(2)}%/d` : "Any Yield";
    }
    if (ratioAprTxt) {
      ratioAprTxt.textContent = ratioVal > 0 ? `(≈ ${(ratioVal * 365).toFixed(0)}% APR)` : "";
    }
    if (ratioSlider && activeElement() !== ratioSlider) {
      ratioSlider.value = Math.min(10, ratioVal);
      paintRatioSliderBg(ratioSlider, ratioVal);
    }
    if (scopedPools.length > 0) {
      const matchingCount = scopedPools.filter((p) => (p.fee24hPct || 0) >= ratioVal).length;
      if (ratioMatchBadge) {
        if (ratioVal === 0) {
          ratioMatchBadge.textContent = `All ${scopedPools.length} pools match`;
          ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-neutral";
        } else if (matchingCount > 0) {
          ratioMatchBadge.textContent = `${matchingCount} of ${scopedPools.length} qualify`;
          ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-match";
        } else {
          ratioMatchBadge.textContent = "0 qualify (too high)";
          ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-zero";
        }
      }
    } else if (ratioMatchBadge) {
      ratioMatchBadge.textContent = draftFilterState.poolType !== "all" ? `0 ${isDammV2 ? "DAMM v2" : "DLMM"} pools` : "No pools";
      ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-neutral";
    }
    $$("#metagent-chips-minratio .metagent-chip, #metagent-chips-minratio .metagent-preset-btn").forEach((chip) => {
      const val = parseFloat(chip.getAttribute("data-minratio")) || 0;
      const isSnapActive = Math.abs(ratioVal - val) < 0.01;
      chip.classList.toggle("active", isSnapActive);
    });
    const volActiveTxt = $("metagent-vol-active-txt");
    if (volActiveTxt) {
      volActiveTxt.textContent = draftFilterState.minVolume > 0 ? `$${draftFilterState.minVolume.toLocaleString("en-US")}+` : "Any Volume";
    }
    const inputVol = $("metagent-input-minvol");
    if (inputVol && activeElement() !== inputVol) {
      inputVol.value = draftFilterState.minVolume > 0 ? draftFilterState.minVolume : "";
    }
    const inputVolWrap = inputVol?.closest(".metagent-custom-input-wrap");
    const isPresetVol = [0, 1e3, 1e4, 5e4, 1e5].includes(draftFilterState.minVolume);
    if (inputVolWrap) {
      inputVolWrap.classList.toggle("has-value", draftFilterState.minVolume > 0 && !isPresetVol);
    }
    $$("#metagent-chips-minvol .metagent-chip, #metagent-chips-minvol .metagent-preset-btn").forEach((chip) => {
      const val = parseFloat(chip.getAttribute("data-minvol")) || 0;
      chip.classList.toggle("active", draftFilterState.minVolume === val);
    });
    overlay.querySelectorAll(".metagent-fgroup").forEach((group) => {
      const groupName = group.getAttribute("data-group");
      group.querySelectorAll(".metagent-fbtn").forEach((btn) => {
        const val = btn.getAttribute("data-val");
        let active = false;
        if (groupName === "topN") {
          active = val === "all" && draftFilterState.topN === 999 || parseInt(val, 10) === draftFilterState.topN;
        } else {
          active = draftFilterState[groupName] === val;
        }
        btn.classList.toggle("active", active);
      });
    });
    const chkTvl = $("metagent-chk-tvl");
    if (chkTvl) chkTvl.checked = draftFilterState.onlyWithTvl;
    const chkGapped = $("metagent-chk-gapped");
    if (chkGapped) chkGapped.checked = draftFilterState.hideGapped;
    const chkQuotes = $("metagent-chk-quotes");
    if (chkQuotes) chkQuotes.checked = !!draftFilterState.onlyTrustedQuotes;
  }

  // src/filter/events.js
  function buildFilterWindow(modalEl) {
    modalEl.replaceChildren(filterWindowCard());
    modalEl.querySelector("#metagent-close-modal")?.addEventListener("click", () => closeFilterModal());
    modalEl.querySelector("#metagent-btn-fapply")?.addEventListener("click", () => {
      state.filterState = cloneFilterState(state.draftFilterState);
      closeFilterModal();
      renderPoolsView();
    });
    modalEl.querySelector("#metagent-btn-freset")?.addEventListener("click", () => {
      resetDraftFilterState();
      updateFilterModalUI();
    });
    modalEl.querySelectorAll(".metagent-fgroup").forEach((group) => {
      const groupName = group.getAttribute("data-group");
      group.querySelectorAll(".metagent-fbtn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const val = btn.getAttribute("data-val");
          if (groupName === "topN") {
            state.draftFilterState.topN = val === "all" ? 999 : parseInt(val, 10);
          } else if (groupName === "poolType") {
            state.draftFilterState.poolType = val;
            pruneDraftFilterState();
          } else {
            state.draftFilterState[groupName] = val;
          }
          updateFilterModalUI();
        });
      });
    });
    modalEl.querySelector("#metagent-chips-binstep")?.addEventListener("click", (e) => {
      if (state.draftFilterState.poolType === "damm") return;
      const chip = e.target.closest(".metagent-chip");
      if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
      const val = chip.getAttribute("data-binstep");
      if (!val) return;
      state.draftFilterState.binSteps = toggleMultiSelectValue(state.draftFilterState.binSteps, val);
      updateFilterModalUI();
    });
    modalEl.querySelector("#metagent-chips-basefee")?.addEventListener("click", (e) => {
      const chip = e.target.closest(".metagent-chip");
      if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
      const val = chip.getAttribute("data-basefee");
      if (!val) return;
      state.draftFilterState.baseFees = toggleMultiSelectValue(state.draftFilterState.baseFees, val);
      updateFilterModalUI();
    });
    modalEl.querySelector("#metagent-slider-ratio")?.addEventListener("input", (e) => {
      const val = parseFloat(e.target.value) || 0;
      state.draftFilterState.minFeeTvlRatio = val;
      paintRatioSliderBg(e.target, val);
      updateFilterModalUI();
    });
    modalEl.querySelector("#metagent-chips-minratio")?.addEventListener("click", (e) => {
      const chip = e.target.closest(".metagent-chip, .metagent-preset-btn");
      if (!chip) return;
      state.draftFilterState.minFeeTvlRatio = parseFloat(chip.getAttribute("data-minratio")) || 0;
      updateFilterModalUI();
    });
    modalEl.querySelector("#metagent-input-minvol")?.addEventListener("input", (e) => {
      state.draftFilterState.minVolume = Math.max(0, parseFloat(e.target.value) || 0);
      updateFilterModalUI();
    });
    modalEl.querySelector("#metagent-chips-minvol")?.addEventListener("click", (e) => {
      const chip = e.target.closest(".metagent-chip, .metagent-preset-btn");
      if (!chip) return;
      state.draftFilterState.minVolume = parseFloat(chip.getAttribute("data-minvol")) || 0;
      updateFilterModalUI();
    });
    for (const [id, field] of [["metagent-chk-tvl", "onlyWithTvl"], ["metagent-chk-gapped", "hideGapped"], ["metagent-chk-quotes", "onlyTrustedQuotes"]]) {
      modalEl.querySelector(`#${id}`)?.addEventListener("change", (e) => {
        state.draftFilterState[field] = e.target.checked;
        if (field === "onlyTrustedQuotes") pruneDraftFilterState();
        updateFilterModalUI();
      });
    }
    return modalEl.querySelector("#metagent-modal-card");
  }
  var filterWindow = overlayWindow({
    id: "metagent-modal-overlay",
    flag: "isFilterMenuOpen",
    label: "Filter & Sort Pools",
    returnFocus: "#metagent-btn-filter",
    build: buildFilterWindow,
    onOpen() {
      state.draftFilterState = cloneFilterState(state.filterState);
      pruneDraftFilterState();
      updateFilterModalUI();
    },
    onClose() {
      state.draftFilterState = cloneFilterState(state.filterState);
    }
  });
  var closeFilterModal = () => filterWindow.close();
  var toggleFilterModal = () => filterWindow.toggle();

  // src/widget/open-popup.js
  function openPopup(tab, section) {
    tell({ type: MSG.OPEN_POPUP, tab, section });
  }

  // src/widget/shell.js
  var skeletonTiles = Array(8).fill(html`<span class="metagent-skel metagent-skel-tile"></span>`);
  function createWidget() {
    const root = shadowHost(UI_STYLES.scanner, [BASE_CSS, SCANNER_CSS]);
    root.querySelectorAll("#metagent-widget").forEach((el2) => el2.remove());
    const el = document.createElement("div");
    el.id = "metagent-widget";
    el.className = "metagent-root";
    setHtml(el, html`
    <div class="metagent-header" id="metagent-header">
      <div class="metagent-brand">
        <img class="metagent-logo" src="${themeLogo()}" width="15" height="15" alt="MetAgent" />
        <span class="metagent-title">MetAgent</span>
      </div>
      <div class="metagent-header-actions">
        <span class="metagent-status" id="metagent-status"></span>
        <!-- Separate Filter Menu Button with active dot -->
        <button class="metagent-btn-icon" id="metagent-btn-filter" aria-label="Filter &amp; Sort Pools">
          ${iconHtml("filter", { size: 12 })}
          <span class="metagent-filter-dot" id="metagent-filter-dot"></span>
        </button>
        <!-- Notifications Button -->
        <button class="metagent-btn-icon" id="metagent-btn-notifications" aria-label="Alerts &amp; Watchlist">
          ${iconHtml("bell", { size: 12, strokeWidth: 1.3 })}
        </button>
        <!-- Settings: strategies, wallet, backup, hotkeys. Collapsing is by hotkey only. -->
        <button class="metagent-btn-icon" id="metagent-btn-settings" aria-label="Settings">
          ${iconHtml("gear", { size: 12 })}
        </button>
      </div>
    </div>

    <!-- Main Widget Body -->
    <div class="metagent-body" id="metagent-body">
      <div class="metagent-loading" id="metagent-loading" role="status" aria-label="Scanning for pools">
        <div class="metagent-skel-bar"><span class="metagent-skel metagent-skel-symbol"></span><span class="metagent-skel metagent-skel-chips"></span></div>
        <div class="metagent-skel-card">
          <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
          <div class="metagent-skel-grid">${skeletonTiles}</div>
        </div>
        <div class="metagent-skel-card">
          <div class="metagent-skel-head"><span class="metagent-skel metagent-skel-title"></span><span class="metagent-skel metagent-skel-btn"></span></div>
          <div class="metagent-skel-grid">${skeletonTiles}</div>
        </div>
        <div class="metagent-skel-footer"><span class="metagent-skel metagent-skel-action"></span><span class="metagent-skel metagent-skel-action"></span></div>
      </div>
      <div class="metagent-content" id="metagent-content"></div>
    </div>
  `);
    if (state.mode === "wallet") el.dataset.mode = "wallet";
    paintTheme(el);
    applyWidgetCorner(getWidgetCorner(), el);
    root.appendChild(el);
    state.widgetEl = el;
    if (state.isCollapsed) paintCollapsed(true);
    $("metagent-btn-notifications")?.addEventListener("click", () => openPopup("alerts"));
    $("metagent-btn-filter")?.addEventListener("click", toggleFilterModal);
    $("metagent-btn-settings")?.addEventListener("click", () => openPopup("settings"));
    updateHeaderTooltips();
    return el;
  }
  function updateHeaderTooltips() {
    const hk = state.hotkeys || defaultHotkeys;
    const name = (buttonId, text, hotkeyId, fallback) => $(buttonId)?.setAttribute("aria-label", `${text} (${hk[hotkeyId]?.label || fallback})`);
    name("metagent-btn-filter", "Filter & Sort Pools", "toggleFilter", "Alt + F");
    name("metagent-btn-settings", "Settings", "openSettings", "Alt + S");
    name("metagent-btn-notifications", "Alerts & Watchlist", "toggleNotifications", "Alt + P");
  }
  function paintCollapsed(collapsed) {
    const widget = state.widgetEl || $("metagent-widget");
    const body = $("metagent-body");
    if (body) body.style.display = collapsed ? "none" : "";
    if (widget) widget.classList.toggle("metagent-is-collapsed", collapsed);
  }

  // src/scan/payload.js
  async function fetchPoolsViaBackground(addr, opts = {}) {
    const res = await ask({
      type: MSG.FETCH_POOLS,
      address: addr,
      addressKind: opts.addressKind || "unknown",
      fast: opts.fast !== false
    }, { timeoutMs: SCAN_REPLY_TIMEOUT_MS });
    if (!res) throw new Error("No response from extension background");
    if (!res.success) throw new Error(res.error || "Failed to fetch pools");
    return res.data;
  }
  function normalizePair(p, tokenMint, benchmarkPrice, solPrice = null) {
    const poolType = classifyPoolType(p);
    const meteoraData = p._meteoraData || {};
    const baseFeePct = meteoraData.baseFeePct ?? null;
    const fee24hUsd = meteoraData.fee24h != null ? parseFloat(meteoraData.fee24h) : baseFeePct != null ? (p.volume?.h24 || 0) * baseFeePct / 100 : null;
    let tvl = parseFloat(meteoraData.tvl ?? p.liquidity?.usd ?? 0);
    if (isNaN(tvl) || tvl < 1e-3) tvl = 0;
    let fee24hPct = meteoraData.feeTvlRatio24h != null ? parseFloat(meteoraData.feeTvlRatio24h) : null;
    if ((fee24hPct == null || isNaN(fee24hPct)) && tvl >= 1 && fee24hUsd != null && fee24hUsd > 0) {
      fee24hPct = fee24hUsd / tvl * 100;
    }
    if (tvl < 1) {
      fee24hPct = null;
    }
    const aprAnnual = fee24hPct != null ? fee24hPct * 365 : null;
    const binStep = meteoraData.binStep ?? null;
    const price = tokenUsdPrice(p, tokenMint, solPrice);
    let priceGapPct = null;
    let priceWarning = "none";
    let effectiveBenchmark = benchmarkPrice;
    if (price != null && benchmarkPrice != null && benchmarkPrice > 0 && tvl >= 100 && meteoraData.poolUsdPrice > 0 && meteoraData.tokenOracleUsd > 0) {
      const rawGap = (price - benchmarkPrice) / benchmarkPrice * 100;
      if (Math.abs(rawGap) > PRICE_GAP_WARN_PCT) {
        const oracleGap = (meteoraData.poolUsdPrice - meteoraData.tokenOracleUsd) / meteoraData.tokenOracleUsd * 100;
        const baseAddr = p?.baseToken?.address;
        const dsRaw = !p._fromMeteoraSearch && (!tokenMint || !baseAddr || baseAddr.toLowerCase() === String(tokenMint).toLowerCase()) ? parseFloat(p?.priceUsd) : NaN;
        const dsPrice = Number.isFinite(dsRaw) && dsRaw > 0 ? dsRaw : null;
        const dsGap = dsPrice != null ? (dsPrice - benchmarkPrice) / benchmarkPrice * 100 : null;
        if (Math.abs(oracleGap) <= PRICE_GAP_WARN_PCT && (dsGap == null || Math.abs(dsGap) <= PRICE_GAP_WARN_PCT)) {
          effectiveBenchmark = meteoraData.tokenOracleUsd;
        }
      }
    }
    if (price != null && effectiveBenchmark != null && effectiveBenchmark > 0) {
      priceGapPct = (price - effectiveBenchmark) / effectiveBenchmark * 100;
      priceWarning = priceGapLevel(priceGapPct);
    }
    const isTrustedQuote = isTrustedQuotePool(p, tokenMint);
    return {
      address: p.pairAddress,
      name: poolDisplayName(p),
      type: poolType,
      price,
      priceGapPct,
      priceWarning,
      binStep,
      priceChange24h: p.priceChange?.h24 ?? null,
      volume24h: p.volume?.h24 || 0,
      tvl,
      fee24h: fee24hUsd,
      fee24hPct,
      feeTierPct: baseFeePct,
      apr: aprAnnual,
      meteoraUrl: meteoraPoolUrl(poolType, p.pairAddress),
      baseToken: p.baseToken,
      isTrustedQuote,
      isBlacklisted: !!meteoraData.isBlacklisted,
      awaitingDexListing: !!p._fromMeteoraSearch,
      _tokenMint: tokenMint
    };
  }
  function normalizePoolsPayload(res) {
    if (!res) return null;
    const { tokenMint, allPairs } = res;
    const tokenSymbol = res.tokenSymbol || null;
    const tokenName = res.tokenName || null;
    const benchmarkPrice = res.benchmarkPrice || null;
    const marketCap = res.marketCap || null;
    const partial = !!res.partial;
    const stale = !!res.stale;
    const seq = res.seq || 0;
    const coingeckoData = !!res.coingeckoData;
    const rawTelemetry = res.rugTelemetry || null;
    if (!allPairs || allPairs.length === 0) {
      const resolvedMc = marketCap ?? rawTelemetry?.fdvUsd ?? null;
      const hasTokenEvidence = !!(rawTelemetry?.mintMeta?.exists || rawTelemetry?.holders != null || rawTelemetry?.coingeckoInfo != null || rawTelemetry?.fdvUsd != null || marketCap != null);
      const rugCheck2 = hasTokenEvidence ? evaluateTokenRugRisk({ ...rawTelemetry || {}, mint: tokenMint, fdvUsd: resolvedMc }) : null;
      return { tokenMint, tokenSymbol, tokenName, pools: [], benchmarkPrice: null, marketCap: resolvedMc, rugCheck: rugCheck2, coingeckoData, partial, stale, seq };
    }
    const meteoraPairs = allPairs.filter(isShownPool);
    const solPrice = (res.solPrice > 0 ? res.solPrice : null) ?? solUsdPriceFromPairs(allPairs);
    const pools = meteoraPairs.map((p) => normalizePair(p, tokenMint, benchmarkPrice, solPrice));
    const rugCheck = evaluateTokenRugRisk({
      ...rawTelemetry || {},
      mint: tokenMint,
      fdvUsd: rawTelemetry?.fdvUsd ?? marketCap
    });
    return { tokenMint, tokenSymbol, tokenName, pools, benchmarkPrice, marketCap, rugCheck, coingeckoData, partial, stale, seq };
  }
  async function fetchAllMeteoraPools(addr, opts = {}) {
    const res = await fetchPoolsViaBackground(addr, opts);
    return normalizePoolsPayload(res);
  }

  // src/cards/wallet/format.js
  var RANGES = [
    ["24h", "24H", "the last 24 hours"],
    ["7d", "7D", "the last 7 days"],
    ["30d", "30D", "the last 30 days"],
    ["90d", "90D", "the last 90 days"],
    ["all", "All", ""]
  ];
  var STATUSES = [["open", "Open"], ["closed", "Closed"]];
  var UNITS = [["usd", "USD"], ["sol", "SOL"]];
  var HINT = "Type dates as DD.MM.YYYY (15.11 means this year). Leave one side empty for an open end.";
  var DUST = { usd: 0.01, sol: 1e-4 };
  function formatSol(v) {
    if (v == null || !Number.isFinite(v)) return "—";
    const a = Math.abs(v);
    if (a < DUST.sol) return "0 SOL";
    const digits = a >= 1e3 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
    return `${v < 0 ? "-" : ""}${a.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} SOL`;
  }
  var money = (v, unit) => unit === "sol" ? formatSol(v) : formatUSD(v);
  function signed(v, unit) {
    if (v == null || !Number.isFinite(v)) return "—";
    if (Math.abs(v) < DUST[unit]) return unit === "sol" ? "0 SOL" : "$0.00";
    return `${v < 0 ? "-" : "+"}${money(Math.abs(v), unit)}`;
  }
  function signedPct(v) {
    if (v == null || !Number.isFinite(v)) return "";
    const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
    if (Math.abs(v) < 0.5 * 10 ** -digits) return "0.00%";
    return `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(digits)}%`;
  }
  var pnlClass = (v, unit) => v == null || Math.abs(v) < DUST[unit] ? "" : v > 0 ? "metagent-green" : "metagent-red";
  var inUnit = (o, field, unit) => o?.[`${field}${unit === "sol" ? "Sol" : "Usd"}`] ?? null;
  var pctInUnit = (p, unit) => unit === "sol" ? p.pnlSolPct : p.pnlPct;
  function formatDuration(sec) {
    if (sec == null || !Number.isFinite(sec) || sec < 0) return "—";
    if (sec < 60) return `${Math.round(sec)}s`;
    const m = Math.floor(sec / 60);
    if (m < 60) return `${m}m`;
    const h2 = Math.floor(m / 60);
    if (h2 < 24) return m % 60 ? `${h2}h ${m % 60}m` : `${h2}h`;
    const d = Math.floor(h2 / 24);
    return h2 % 24 ? `${d}d ${h2 % 24}h` : `${d}d`;
  }
  var ago = (unix) => unix == null ? "—" : `${formatDuration(Math.max(0, Date.now() / 1e3 - unix))} ago`;
  var isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  function parseWalletDay(text, now = /* @__PURE__ */ new Date()) {
    const t = String(text || "").trim();
    if (!t) return "";
    let d, m, y;
    let match = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) [, y, m, d] = match;
    else if (match = t.match(/^(\d{1,2})[.\/\- ](\d{1,2})(?:[.\/\- ](\d{2}|\d{4}))?\.?$/)) [, d, m, y] = match;
    else if (match = t.match(/^(\d{2})(\d{2})(\d{4})$/)) [, d, m, y] = match;
    else return null;
    y = y == null ? now.getFullYear() : Number(y) + (String(y).length === 2 ? 2e3 : 0);
    const date = new Date(y, Number(m) - 1, Number(d));
    if (date.getFullYear() !== y || date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) return null;
    return isoDay(date);
  }
  var walletDayText = (value) => value ? value.split("-").reverse().join(".") : "";
  var shortDay = (value) => value ? (/* @__PURE__ */ new Date(`${value}T00:00:00`)).toLocaleDateString(void 0, { day: "numeric", month: "short" }) : "";
  var rangePct = (v) => {
    const c = cleanZero(v);
    return c === 0 ? "0%" : `${c < 0 ? "−" : "+"}${Math.abs(c) >= 100 ? Math.abs(c).toFixed(0) : Math.abs(c).toFixed(1)}%`;
  };
  function tokenInput(value) {
    const text = value.trim().replace(/^\$/, "");
    if (!text) return "";
    return isPublicKey(text) || SYMBOL_RE.test(text) ? text : null;
  }
  var isFiltered = (f) => !!f.token || !!f.hide?.length || f.range !== "all";
  function rangeShort(f) {
    if (f.range === "custom") return "range";
    return RANGES.find(([value]) => value === f.range)?.[1] || "All";
  }
  function countingText(s, stopped) {
    if (stopped || s.capped && s.countable === false) return "partial";
    const p = s.progress;
    return p?.total ? `counting… ${Math.min(99, Math.floor(p.done / p.total * 100))}%` : "counting…";
  }
  function walletPageNumbers(page, pages) {
    const end = Math.min(pages ?? WALLET_LP_MAX_PAGE, WALLET_LP_MAX_PAGE);
    if (end <= 1) return [];
    const hi = Math.min(end, Math.max(2, page - 1) + 3);
    const lo = Math.max(2, hi - 3);
    const numbers = [1];
    if (lo > 2) numbers.push(null);
    for (let n = lo; n <= hi; n++) numbers.push(n);
    return numbers;
  }

  // src/cards/wallet/bins.js
  function strategyHtml(p, strategy) {
    if (p.type !== "DLMM") return "";
    if (strategy === "loading") return html`<span class="metagent-skel metagent-wallet-strategy-skel" aria-label="Strategy loading"></span>`;
    if (!strategy?.label) return html`<span class="metagent-wallet-strategy is-unknown">Strategy —</span>`;
    const mixed = strategy.mix.length > 1;
    const text = mixed ? strategy.mix.map((m) => `${m.shape} ${m.pct}%`).join(" · ") : strategy.mix[0].shape;
    return html`<span class="metagent-wallet-strategy${mixed ? " is-mixed" : ""}">${text}</span>`;
  }
  function entryOf(p, strategy) {
    if (strategy === "loading") return void 0;
    const exactBin = strategy?.entryBin ?? p.depositEntryBin ?? null;
    const candleBin = exactBin != null ? null : lpBinOfPrice(p, strategy?.entryPrice);
    return { bin: exactBin ?? candleBin, approx: candleBin != null && strategy.entryExact !== true };
  }
  function rangeHtml(p, strategy) {
    if (p.type !== "DLMM") return html`<span class="metagent-wallet-range-label">Range</span><span class="metagent-wallet-range-none">— (DAMM v2)</span>`;
    const entry = entryOf(p, strategy);
    const r = entry ? lpRangeFromEntry(p, entry.bin) : null;
    const near = entry?.approx ? "≈" : "";
    const width = !r && entry ? lpRangeFrom(p, p.minPrice) : null;
    const ends = r ? html`<span class="metagent-wallet-range-down">↓ ${near}${rangePct(r.downPct)}</span><span class="metagent-wallet-range-up">↑ ${near}${rangePct(r.upPct)}</span>` : width ? html`<span class="metagent-wallet-range-up">↕ ${rangePct(width.upPct)}</span><span class="metagent-wallet-range-from">wide</span>` : html`<span class="metagent-wallet-range-none">${entry === void 0 ? "…" : "↓ — ↑ —"}</span>`;
    return html`<span class="metagent-wallet-range-label">Range</span>${ends}`;
  }
  var MAX_BARS = 70;
  function walletBinBars(lpBins, maxBars = MAX_BARS) {
    const bins = lpBins?.bins || [];
    const size = Math.max(1, Math.ceil(bins.length / maxBars));
    const bars = [];
    for (let i = 0; i < bins.length; i += size) {
      let x = 0, y = 0;
      for (const [bx, by] of bins.slice(i, i + size)) {
        x += Number.isFinite(bx) && bx > 0 ? bx : 0;
        y += Number.isFinite(by) && by > 0 ? by : 0;
      }
      bars.push({ x, y });
    }
    const max = Math.max(0, ...bars.map((b) => b.x + b.y));
    for (const b of bars) b.h = max > 0 && b.x + b.y > 0 ? Math.max(4, Math.round((b.x + b.y) / max * 100)) : 0;
    return bars;
  }
  var binPct = (bins, id) => Math.min(100, Math.max(0, (id - bins.lowerBinId + 0.5) / bins.bins.length * 100));
  function barHtml(p, entry) {
    const r = entry ? lpRangeFromEntry(p, entry.bin) : null;
    const nowPct = r ? r.nowPct : lpRangeFromEntry(p, p.lowerBinId)?.nowPct ?? null;
    if (nowPct == null) return "";
    const where = nowPct <= 0 ? "at or below the range's low end" : nowPct >= 100 ? "at or above the range's high end" : `${Math.round(nowPct)}% of the way up the range`;
    return html`
    <span class="metagent-wallet-range-bar${p.inRange === false ? " is-out" : ""}" role="img" aria-label="${`Price now: ${where}`}">
      ${r?.entryPct != null ? html`<span class="metagent-wallet-range-entry" style="${`left: ${r.entryPct.toFixed(1)}%`}"></span>` : ""}
      <span class="metagent-wallet-range-now" style="${`left: ${nowPct.toFixed(1)}%`}"></span>
    </span>`;
  }
  function chartHtml(p, strategy, bins) {
    if (p.type !== "DLMM") return html`<span class="metagent-wallet-bins-none">No bins in DAMM v2</span>`;
    if (bins === "loading") return html`<span class="metagent-skel metagent-wallet-bins-skel" aria-hidden="true"></span>`;
    const entry = entryOf(p, strategy);
    if (!bins?.bins?.length) return barHtml(p, entry);
    const [xName, yName] = String(p.name || "").split(" / ");
    const n = bins.bins.length;
    const active = bins.activeBinId;
    const below = active < bins.lowerBinId;
    const above = active > bins.upperBinId;
    const where = below ? "below the range" : above ? "above the range" : `${Math.round(binPct(bins, active))}% of the way up the range`;
    const label2 = `Liquidity in ${n} bin${n === 1 ? "" : "s"}: ${yName || "quote"} below the price, ${xName || "token"} above. Price now ${where}.`;
    const bars = walletBinBars(bins);
    if (!bars.some((b) => b.h)) return html`<span class="metagent-wallet-bins-none">No liquidity left in the range</span>`;
    const binBar = (b) => {
      if (!b.h) return html`<span class="metagent-wallet-bin is-empty"></span>`;
      const ySide = b.y / (b.x + b.y);
      const cls = ySide >= 0.995 ? "is-y" : ySide <= 5e-3 ? "is-x" : "is-mixed";
      const style = cls === "is-mixed" ? `height: ${b.h}%; --metagent-wallet-bin-y-share: ${(ySide * 100).toFixed(0)}%` : `height: ${b.h}%`;
      return html`<span class="metagent-wallet-bin ${cls}" style="${style}"></span>`;
    };
    const entryBin = entry?.bin;
    const showEntry = Number.isInteger(entryBin) && entryBin >= bins.lowerBinId && entryBin <= bins.upperBinId;
    return html`
    <span class="metagent-wallet-bins${below || above ? " is-out" : ""}" role="img" aria-label="${label2}">
      <span class="metagent-wallet-bins-bars">${bars.map(binBar)}</span>
      ${showEntry ? html`<span class="metagent-wallet-bins-entry" style="${`left: ${binPct(bins, entryBin).toFixed(1)}%`}"></span>` : ""}
      <span class="metagent-wallet-bins-now${below ? " is-below" : above ? " is-above" : ""}" style="${`left: ${binPct(bins, active).toFixed(1)}%`}"></span>
    </span>`;
  }

  // src/cards/wallet/render.js
  function statusOf(p) {
    if (p.status === "closed") return { key: "closed", text: "Closed" };
    if (p.inRange === true) return { key: "in", text: "In range" };
    if (p.inRange === false) return { key: "out", text: "Out of range" };
    return { key: "open", text: "Open" };
  }
  function factsText(p, unit) {
    const closed = p.status === "closed";
    const size = closed ? `In ${money(inUnit(p, "deposit", unit), unit)} → out ${money(inUnit(p, "withdraw", unit), unit)}` : `In ${money(inUnit(p, "deposit", unit), unit)} → now ${money(inUnit(p, "value", unit), unit)}`;
    const pool = p.type === "DLMM" ? `bin ${p.binStep ?? "—"} · ${formatBaseFee(p.baseFeePct)}` : "";
    return [size, `Fees ${money(inUnit(p, "fees", unit), unit)}`, pool].filter(Boolean).join(" · ");
  }
  function timeText(p) {
    if (p.status === "closed") return `Closed ${ago(p.closedAt)} · held ${formatDuration(p.holdSec)}`;
    return `Opened ${ago(p.createdAt)}`;
  }
  function rowHtml(p, strategy, unit, bins) {
    const status = statusOf(p);
    const pnl = inUnit(p, "pnl", unit);
    const cls = pnlClass(pnl, unit);
    return html`
    <li class="metagent-wallet-row">
      <article class="metagent-wallet-card" aria-label="${`${p.name}, ${p.type}`}">
        <div class="metagent-wallet-line metagent-wallet-line-top">
          <span class="metagent-wallet-pair">${p.name}</span>
          <span class="metagent-type-badge ${p.type === "DLMM" ? "metagent-badge-dlmm" : "metagent-badge-damm-v2"}">${p.type}</span>
          <span class="metagent-wallet-pnl ${cls}"><span class="metagent-sr-only">PnL </span>${signed(pnl, unit)}</span>
        </div>
        <div class="metagent-wallet-line">
          <span class="metagent-wallet-status metagent-wallet-status-${status.key}">${status.text}</span>
          ${strategyHtml(p, strategy)}
          <span class="metagent-wallet-pct ${cls}">${signedPct(pctInUnit(p, unit))}</span>
        </div>
        <div class="metagent-wallet-line metagent-wallet-range">${rangeHtml(p, strategy)}</div>
        ${p.status === "open" ? html`<div class="metagent-wallet-line metagent-wallet-chart">${chartHtml(p, strategy, bins)}</div>` : ""}
        <div class="metagent-wallet-line metagent-wallet-facts">${factsText(p, unit)}</div>
        <div class="metagent-wallet-line metagent-wallet-foot">
          <span class="metagent-wallet-time-ago">${timeText(p)}</span>
          ${p.base?.mint ? html`<button type="button" class="metagent-wallet-btn metagent-wallet-row-hide" data-hide="${p.base.mint}" data-label="${p.base.symbol}" aria-label="Hide ${p.base.symbol} positions">Hide</button>` : ""}
          <a class="metagent-wallet-btn metagent-wallet-open" href="${p.meteoraUrl}" target="_blank" rel="noopener noreferrer" aria-label="Open ${p.name} on Meteora">Meteora ↗</a>
        </div>
      </article>
    </li>
  `;
  }
  var skeletonRows = () => Array.from({ length: WALLET_LP_PER_PAGE }, () => html`
  <li class="metagent-wallet-row metagent-wallet-row-skel" aria-hidden="true">
    <span class="metagent-skel metagent-wallet-skel-top"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
  </li>
`);
  var stat = (label2, value, cls = "", sub = "") => html`
  <div class="metagent-wallet-stat">
    <span class="metagent-wallet-stat-label">${label2}</span>
    <span class="metagent-wallet-stat-value ${cls}">${value}</span>
    <span class="metagent-wallet-stat-sub">${sub || " "}</span>
  </div>
`;
  function summaryHtml(s, f, unit, stopped = false) {
    if (!s) return html`${[0, 1, 2].map(() => stat("…", "—"))}`;
    const count = (n) => n == null ? "—" : n.toLocaleString("en-US");
    const pnl = inUnit(s, "pnl", unit);
    const deposit = inUnit(s, "deposit", unit);
    const scope = f.range === "all" ? "all time" : rangeShort(f);
    const counting = !s.complete;
    const countSub = countingText(s, stopped);
    const pct = !counting && !s.feesPartial && pnl != null && deposit > 0 ? signedPct(pnl / deposit * 100) : "";
    const pnlSub = counting && !s.exact ? countSub : [pct, scope].filter(Boolean).join(" · ");
    const fees = inUnit(s, "fees", unit);
    const noSol = (v) => unit === "sol" && v == null && s.count > 0;
    if (s.status === "open") {
      const value = inUnit(s, "value", unit);
      return html`
      ${stat("Unrealized", signed(pnl, unit), pnlClass(pnl, unit), pnlSub)}
      ${stat("Value now", money(value, unit), "", noSol(value) ? "no SOL data for DAMM v2" : `${count(s.count)} open · fees ${money(fees, unit)}`)}
      ${stat("In range", s.rangeKnown ? `${s.inRange}/${s.rangeKnown}` : "—", s.rangeKnown && s.inRange < s.rangeKnown ? "metagent-wallet-warn" : "", s.count > s.rangeKnown ? `${s.count - s.rangeKnown} without range data` : "DLMM positions")}
    `;
    }
    const wins = unit === "sol" ? s.winsSol : s.winsUsd;
    const feesSub = counting ? countSub : noSol(fees) ? "no SOL data for DAMM v2" : s.feesPartial ? "last 12 months" : "trading fees";
    const winsSub = !s.count ? "" : wins == null ? scope : `${count(wins)} won in ${unit.toUpperCase()}`;
    return html`
    ${stat("Realized", signed(pnl, unit), pnlClass(pnl, unit), pnlSub)}
    ${stat("Fees earned", noSol(fees) && counting ? "…" : money(fees, unit), "", feesSub)}
    ${stat("Positions", count(s.count), "", counting && !s.exact ? countSub : winsSub)}
  `;
  }
  function emptyHtml(title, sub, button) {
    return html`
    <li class="metagent-wallet-empty">
      ${title ? html`<p class="metagent-wallet-empty-title">${title}</p>` : ""}
      ${sub ? html`<p class="metagent-wallet-empty-sub">${sub}</p>` : ""}
      ${button || ""}
    </li>
  `;
  }
  function pagesWithPositions(v) {
    const replies = Object.values(v.pages);
    const last = replies.find((r) => r?.lastPage != null)?.lastPage;
    return last ?? Math.max(v.page, ...replies.map((r) => r?.pagesKnown || 1));
  }
  function pagerHtml(v) {
    const current = v.pages[v.page];
    const known = Object.keys(v.pages).length ? walletPageNumbers(v.page, pagesWithPositions(v)) : [];
    const numbers = (known.length ? known : [v.page]).map((n) => n == null ? html`<span class="metagent-wallet-page-gap" aria-hidden="true">…</span>` : html`<button type="button" class="metagent-wallet-page${n === v.page ? " is-current" : ""}" data-page="${n}" aria-label="Page ${n}" ${n === v.page ? html`aria-current="page"` : ""}>${n}</button>`);
    const canOlder = !v.loading && !!current?.hasMore;
    return html`
    <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${v.page - 1}" ${v.page <= 1 || v.loading ? html`disabled` : ""} aria-label="Newer positions">‹ Newer</button>
    <span class="metagent-wallet-pages">${numbers}</span>
    <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${v.page + 1}" ${canOlder ? "" : html`disabled`} aria-label="Older positions">Older ›</button>
  `;
  }
  function progressText(v) {
    if (v.pages[v.page]) return "Reading older positions…";
    if (!v.progress?.total) return "Loading positions…";
    return `Reading open pools ${v.progress.done} / ${v.progress.total}…`;
  }
  var keepSearchingButton = () => html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-more">Keep searching</button>`;
  function listHtml(v) {
    const reply = v.pages[v.page];
    const unit = v.unit;
    if (v.error && !reply) {
      return emptyHtml("Couldn't load the LP history", v.error, html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-retry">Retry</button>`);
    }
    const progress = () => html`<li class="metagent-wallet-progress" id="metagent-wallet-progress" role="status">${progressText(v)}</li>`;
    if (!reply) return html`${progress()}${skeletonRows()}`;
    const rows = () => reply.positions.map((p) => rowHtml(p, v.strategies[p.address], unit, v.bins[p.address]));
    if (!reply.settled) {
      if (v.loading) return reply.positions.length ? html`${rows()}${progress()}` : html`${progress()}${skeletonRows()}`;
      if (!reply.positions.length) return emptyHtml("Still searching", "This wallet has a long history and this page isn't complete yet.", keepSearchingButton());
      return html`${rows()}${emptyHtml("", "Stopped reading older history: this page may be missing positions, or show some that belong on a later page.", keepSearchingButton())}`;
    }
    if (!reply.positions.length) {
      if (v.page > 1) return emptyHtml("No older positions", "");
      const which = v.filter.status === "open" ? "open" : "closed";
      if (isFiltered(v.filter)) {
        return emptyHtml(
          `No ${which} positions match these filters`,
          `A ticker or token CA matches the base token only, never the quote (SOL, USDC…). A pool address matches that pool.${v.filter.hide?.length ? " Hidden tokens are left out." : ""}`,
          html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-clear-empty">Clear filters</button>`
        );
      }
      return emptyHtml(`No ${which} Meteora LP positions`, which === "open" ? "This wallet has no open DLMM or DAMM v2 positions." : "No closed DLMM or DAMM v2 positions in the last 12 months.");
    }
    return rows();
  }
  function noteHtml(v) {
    const reply = v.pages[v.page];
    const notes = [];
    if (v.error && reply) notes.push(v.error);
    if (reply?.failed?.length) notes.push(`${reply.failed.join(" and ")} data didn't load, so positions may be missing.`);
    if (reply?.scanCapped) notes.push("This wallet has more pools and positions than MetAgent's scan limit reads, so some may be missing.");
    if (v.unit === "sol" && reply?.positions?.some((p) => p.type === "DAMM v2" && p.depositSol == null)) notes.push("Some DAMM v2 positions come without SOL amounts: those show “—”.");
    if (v.summaryStopped) notes.push("The summary stopped counting before the end of this range (Meteora's data API limits how fast it can be read): its numbers are those read so far. Refresh to count again.");
    return html`${notes.map((n) => html`<p class="metagent-wallet-note">${n}</p>`)}`;
  }
  var segHtml = (label2, buttons) => html`<div class="metagent-wallet-seg" role="group" aria-label="${label2}">${buttons}</div>`;
  var statusSeg = () => segHtml("Position status", STATUSES.map(([value, text]) => html`<button type="button" class="metagent-wallet-seg-btn" data-status="${value}" aria-pressed="false">${text}</button>`));
  var unitSeg = () => segHtml("Amounts in", UNITS.map(([value, text]) => html`<button type="button" class="metagent-wallet-seg-btn" data-unit="${value}" aria-pressed="false">${text}</button>`));
  function frameHtml(wallet) {
    return html`
    <section class="metagent-wallet" aria-label="Wallet LP history">
      <div class="metagent-wallet-head">
        <span class="metagent-wallet-kicker">LP history</span>
        <button type="button" class="metagent-wallet-addr" id="metagent-wallet-copy" aria-label="Copy wallet address">
          <span class="metagent-wallet-addr-text">${truncateAddr(wallet)}</span>${iconHtml("copy", { size: 10 })}
        </button>
        <a class="metagent-wallet-btn metagent-wallet-ext" href="https://solscan.io/account/${wallet}" target="_blank" rel="noopener noreferrer" aria-label="Open the wallet on Solscan">Solscan ↗</a>
        <button type="button" class="metagent-btn-icon metagent-wallet-refresh" id="metagent-wallet-refresh" aria-label="Refresh LP history">
          ${iconHtml("refresh", { size: 11 })}
        </button>
      </div>
      <div class="metagent-wallet-summary" id="metagent-wallet-summary" aria-live="polite"></div>
      <div class="metagent-wallet-filters" id="metagent-wallet-filters" role="search" aria-label="Filter positions">
        <input class="metagent-wallet-input metagent-wallet-search" id="metagent-wallet-token" type="search" maxlength="45"
          placeholder="Ticker, token or pool CA" aria-label="Search by ticker, token contract address or pool address"
          autocomplete="off" spellcheck="false">
        <div class="metagent-wallet-filter-row">
          ${statusSeg()}
          ${unitSeg()}
          <div class="metagent-wallet-hide-wrap">
            <button type="button" class="metagent-wallet-btn metagent-wallet-hide-btn" id="metagent-wallet-hide-btn"
              aria-expanded="false" aria-controls="metagent-wallet-hide-panel">
              <span id="metagent-wallet-hide-count">Hidden · 0</span><span aria-hidden="true">▾</span>
            </button>
            <div class="metagent-wallet-hide-panel" id="metagent-wallet-hide-panel" role="group" aria-label="Hidden positions" hidden>
              <label class="metagent-wallet-empty-toggle">
                <input type="checkbox" id="metagent-wallet-hide-empty" checked>
                <span>Hide empty positions <span class="metagent-wallet-empty-count" id="metagent-wallet-empty-count"></span></span>
              </label>
              <input class="metagent-wallet-input" id="metagent-wallet-hide" type="text" maxlength="45"
                placeholder="Hide ticker or CA, then Enter" aria-label="Hide a token: ticker, token contract address or pool address, then Enter"
                autocomplete="off" spellcheck="false">
              <ul class="metagent-wallet-hidden" id="metagent-wallet-hidden" aria-label="Hidden tokens"></ul>
              <p class="metagent-wallet-hidden-empty" id="metagent-wallet-hidden-empty">Nothing hidden. A card's Hide button adds its token here.</p>
              <button type="button" class="metagent-wallet-btn" id="metagent-wallet-unhide-all" hidden>Show all</button>
            </div>
          </div>
        </div>
        <div class="metagent-wallet-time" role="group" aria-label="Time range">
          ${RANGES.map(([value, label2, text]) => html`<button type="button" class="metagent-wallet-chip" data-range="${value}" aria-pressed="false" aria-label="${text ? `In ${text}` : "Any time"}">${label2}</button>`)}
          <button type="button" class="metagent-wallet-chip metagent-wallet-chip-custom" data-range="custom" id="metagent-wallet-custom-btn" aria-pressed="false" aria-expanded="false" aria-controls="metagent-wallet-custom" aria-label="Custom date range">
            ${iconHtml("calendar", { size: 10 })}
            <span id="metagent-wallet-custom-label">Dates</span>
          </button>
        </div>
        <div class="metagent-wallet-custom" id="metagent-wallet-custom" hidden>
          <label class="metagent-wallet-date"><span>From</span><input class="metagent-wallet-input" id="metagent-wallet-from" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="10" placeholder="DD.MM.YYYY" aria-describedby="metagent-wallet-custom-hint"></label>
          <label class="metagent-wallet-date"><span>To</span><input class="metagent-wallet-input" id="metagent-wallet-to" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="10" placeholder="DD.MM.YYYY" aria-describedby="metagent-wallet-custom-hint"></label>
          <button type="button" class="metagent-wallet-apply" id="metagent-wallet-apply">Apply</button>
          <p class="metagent-wallet-custom-hint" id="metagent-wallet-custom-hint">${HINT}</p>
        </div>
      </div>
      <!-- tabindex -1: the focus waits here while a reload replaces the card it was on -->
      <ol class="metagent-wallet-list" id="metagent-wallet-list" aria-label="LP positions, newest first" tabindex="-1"></ol>
      <div class="metagent-wallet-notes" id="metagent-wallet-notes" aria-live="polite"></div>
      <!-- The footer: pinned to the bottom of the window (sticky), so it never moves with the rows -->
      <nav class="metagent-wallet-pager" id="metagent-wallet-pager" aria-label="LP history pages"></nav>
    </section>
  `;
  }

  // src/cards/wallet.js
  var rowFocusAfterHide = null;
  var activeDebounce = null;
  var TOKEN_DEBOUNCE_MS = 400;
  function clearWalletFrameTimers() {
    if (activeDebounce != null) clearTimeout(activeDebounce);
    activeDebounce = null;
  }
  function paintControls(v) {
    const f = v.filter;
    for (const btn of $$(".metagent-wallet-seg-btn[data-status]")) btn.setAttribute("aria-pressed", String(btn.dataset.status === f.status));
    for (const btn of $$(".metagent-wallet-seg-btn[data-unit]")) btn.setAttribute("aria-pressed", String(btn.dataset.unit === v.unit));
    for (const btn of $$(".metagent-wallet-chip")) btn.setAttribute("aria-pressed", String(btn.dataset.range === f.range));
    const label2 = $("metagent-wallet-custom-label");
    if (label2) {
      label2.textContent = f.range !== "custom" ? "Dates" : f.from && f.to ? `${shortDay(f.from)} – ${shortDay(f.to)}` : f.from ? `From ${shortDay(f.from)}` : f.to ? `Until ${shortDay(f.to)}` : "Dates";
    }
    const hideList = f.hide || [];
    const count = $("metagent-wallet-hide-count");
    if (count) count.textContent = `Hidden · ${hideList.length}`;
    $("metagent-wallet-hide-btn")?.classList.toggle("is-active", hideList.length > 0);
    const empty = $("metagent-wallet-hidden-empty");
    if (empty) empty.hidden = hideList.length > 0;
    const all = $("metagent-wallet-unhide-all");
    if (all) all.hidden = hideList.length === 0;
    const hidden = $("metagent-wallet-hidden");
    if (hidden && hidden.dataset.hide !== JSON.stringify(hideList)) {
      hidden.dataset.hide = JSON.stringify(hideList);
      const active = activeElement();
      const hadFocus = !!active?.closest?.("#metagent-wallet-hidden");
      setHtml(hidden, html`${hideList.map((h2) => html`
      <li class="metagent-wallet-hidden-chip">
        <span class="metagent-wallet-hidden-label">${h2.label}</span>
        <button type="button" class="metagent-wallet-unhide" data-term="${h2.term}" aria-label="Show ${h2.label} again">${iconHtml("close", { size: 8 })}</button>
      </li>`)}`);
      hidden.hidden = !hideList.length;
      if (hadFocus) (hidden.querySelector("button") || $("metagent-wallet-hide"))?.focus();
    }
    const hideEmpty = $("metagent-wallet-hide-empty");
    if (hideEmpty) hideEmpty.checked = !f.showEmpty;
    const emptyCount = $("metagent-wallet-empty-count");
    const emptyHidden = !f.showEmpty && f.status === "open" ? v.summary?.emptyHidden || 0 : 0;
    if (emptyCount) emptyCount.textContent = emptyHidden ? `(${emptyHidden})` : "";
  }
  function bindHideDropdown(section, { current, apply }) {
    const hideBtn = $("metagent-wallet-hide-btn");
    const hidePanel = $("metagent-wallet-hide-panel");
    const hideInput = $("metagent-wallet-hide");
    const showHidePanel = (open, { focus = true } = {}) => {
      if (!hidePanel) return;
      hidePanel.hidden = !open;
      hideBtn?.setAttribute("aria-expanded", String(open));
      if (open && focus) hideInput?.focus();
    };
    hideBtn?.addEventListener("click", () => showHidePanel(hidePanel?.hidden !== false));
    hidePanel?.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      showHidePanel(false);
      hideBtn?.focus();
    });
    section.addEventListener("pointerdown", (e) => {
      const target = eventTarget(e);
      if (hidePanel && !hidePanel.hidden && !target?.closest?.(".metagent-wallet-hide-wrap")) showHidePanel(false, { focus: false });
    });
    const hideToken = (term, label2) => {
      const hide = current().hide || [];
      const key = (t) => isPublicKey(t) ? t : t.toLowerCase();
      if (hide.some((h2) => key(h2.term) === key(term)) || hide.length >= WALLET_LP_MAX_HIDDEN) return false;
      apply({ hide: [...hide, { term, label: label2 }] });
      return true;
    };
    const unhideToken = (term) => apply({ hide: (current().hide || []).filter((h2) => h2.term !== term) });
    hideInput?.addEventListener("input", () => hideInput.removeAttribute("aria-invalid"));
    hideInput?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const value = tokenInput(hideInput.value);
      if (!value) {
        if (value === null) hideInput.setAttribute("aria-invalid", "true");
        return;
      }
      const label2 = isPublicKey(value) ? truncateAddr(value) : value.toUpperCase();
      if (!hideToken(value, label2) && (current().hide || []).length >= WALLET_LP_MAX_HIDDEN) {
        hideInput.setAttribute("aria-invalid", "true");
        return;
      }
      hideInput.value = "";
    });
    $("metagent-wallet-unhide-all")?.addEventListener("click", () => {
      apply({ hide: [] });
      hideInput?.focus();
    });
    $("metagent-wallet-hide-empty")?.addEventListener("change", (e) => apply({ showEmpty: !e.target.checked }));
    return { hideInput, showHidePanel, hideToken, unhideToken };
  }
  function bindDateControls({ current, apply }) {
    const customPanel = $("metagent-wallet-custom");
    const customBtn = $("metagent-wallet-custom-btn");
    const hint = $("metagent-wallet-custom-hint");
    const fromEl = $("metagent-wallet-from");
    const toEl = $("metagent-wallet-to");
    const showCustom = (open) => {
      if (customPanel) customPanel.hidden = !open;
      customBtn?.setAttribute("aria-expanded", String(open));
    };
    for (const btn of $$(".metagent-wallet-chip")) {
      btn.addEventListener("click", () => {
        if (btn.dataset.range === "custom") {
          const open = customPanel?.hidden !== false;
          showCustom(open);
          if (open) {
            const f = current();
            if (fromEl && !fromEl.value) fromEl.value = walletDayText(f.range === "custom" ? f.from : isoDay(new Date(Date.now() - 7 * 864e5)));
            if (toEl && !toEl.value) toEl.value = walletDayText(f.range === "custom" ? f.to : isoDay(/* @__PURE__ */ new Date()));
            fromEl?.focus();
            fromEl?.select();
          }
          return;
        }
        showCustom(false);
        apply({ range: btn.dataset.range, from: "", to: "" });
      });
    }
    const fail = (text, el) => {
      if (hint) hint.textContent = text;
      hint?.classList.add("is-error");
      el?.setAttribute("aria-invalid", "true");
      el?.focus();
    };
    const applyCustom = () => {
      const from = parseWalletDay(fromEl?.value);
      const to = parseWalletDay(toEl?.value);
      const today = isoDay(/* @__PURE__ */ new Date());
      hint?.classList.remove("is-error");
      fromEl?.removeAttribute("aria-invalid");
      toEl?.removeAttribute("aria-invalid");
      if (from === null) return fail("The start date isn't a real day. Type it as DD.MM.YYYY.", fromEl);
      if (to === null) return fail("The end date isn't a real day. Type it as DD.MM.YYYY.", toEl);
      if (from && from < "1970-01-01") return fail("The start date must be 1970 or later.", fromEl);
      if (to && (to < "1970-01-01" || to > "2096-10-02")) return fail("The end date must be between 1970 and 2096.", toEl);
      if (from > today) return fail("The start date is in the future.", fromEl);
      if (!from && !to) return fail("Type a start date, an end date, or both.", fromEl);
      if (from && to && from > to) return fail("The start date is after the end date.", fromEl);
      if (hint) hint.textContent = HINT;
      showCustom(false);
      apply({ range: "custom", from, to });
      customBtn?.focus();
    };
    $("metagent-wallet-apply")?.addEventListener("click", applyCustom);
    for (const el of [fromEl, toEl]) {
      el?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") applyCustom();
      });
      el?.addEventListener("blur", () => {
        const day = parseWalletDay(el.value);
        if (day) el.value = walletDayText(day);
      });
    }
    return { fromEl, toEl, showCustom };
  }
  function bindFrame(section, wallet, handlers2) {
    clearWalletFrameTimers();
    const view = () => state.walletView || newWalletView();
    const current = () => ({ ...view().filter });
    const apply = (changes) => {
      const f = { ...current(), ...changes };
      paintControls({ ...view(), filter: f });
      handlers2.onFilter(f);
    };
    const filters = $("metagent-wallet-filters");
    for (const type of ["keydown", "keyup", "keypress"]) {
      filters?.addEventListener(type, (e) => {
        const tag = e.target?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") e.stopPropagation();
      });
    }
    const token = $("metagent-wallet-token");
    const applyToken = () => {
      clearWalletFrameTimers();
      if (!section.isConnected || state.wallet !== wallet) return;
      const value = tokenInput(token?.value || "");
      if (value === null) {
        token?.setAttribute("aria-invalid", "true");
        return;
      }
      token?.removeAttribute("aria-invalid");
      apply({ token: value });
    };
    token?.addEventListener("input", () => {
      clearWalletFrameTimers();
      activeDebounce = setTimeout(applyToken, TOKEN_DEBOUNCE_MS);
    });
    token?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") applyToken();
    });
    const { hideInput, showHidePanel, hideToken, unhideToken } = bindHideDropdown(section, { current, apply });
    const { fromEl, toEl, showCustom } = bindDateControls({ current, apply });
    for (const btn of $$(".metagent-wallet-seg-btn[data-status]")) {
      btn.addEventListener("click", () => apply({ status: btn.dataset.status }));
    }
    for (const btn of $$(".metagent-wallet-seg-btn[data-unit]")) {
      btn.addEventListener("click", () => handlers2.onUnit(btn.dataset.unit));
    }
    const clear = () => {
      clearWalletFrameTimers();
      const f = { ...newWalletView().filter, status: current().status, showEmpty: current().showEmpty };
      if (token) token.value = "";
      token?.removeAttribute("aria-invalid");
      if (hideInput) hideInput.value = "";
      hideInput?.removeAttribute("aria-invalid");
      if (fromEl) fromEl.value = "";
      if (toEl) toEl.value = "";
      showCustom(false);
      showHidePanel(false, { focus: false });
      paintControls({ ...view(), filter: f });
      handlers2.onFilter(f);
    };
    const copy = $("metagent-wallet-copy");
    copy?.addEventListener("click", () => copyText(wallet, { el: copy.querySelector(".metagent-wallet-addr-text"), show: "Copied" }));
    $("metagent-wallet-refresh")?.addEventListener("click", handlers2.onRefresh);
    section.addEventListener("click", (e) => {
      const target = eventTarget(e);
      const pageBtn = target?.closest?.(".metagent-wallet-page");
      if (pageBtn && !pageBtn.disabled) {
        const n = Number(pageBtn.dataset.page);
        if (Number.isInteger(n) && n >= 1) handlers2.onPage(n);
        return;
      }
      const rowHide = target?.closest?.(".metagent-wallet-row-hide");
      if (rowHide) {
        if (!isPublicKey(rowHide.dataset.hide)) return;
        const rows = [...section.querySelectorAll(".metagent-wallet-row-hide")];
        rowFocusAfterHide = Math.max(0, rows.indexOf(rowHide));
        if (!hideToken(rowHide.dataset.hide, rowHide.dataset.label || truncateAddr(rowHide.dataset.hide))) {
          rowFocusAfterHide = null;
        }
        return;
      }
      const unhide = target?.closest?.(".metagent-wallet-unhide");
      if (unhide) {
        unhideToken(unhide.dataset.term);
        return;
      }
      if (target?.closest?.("#metagent-wallet-retry")) handlers2.onRetry();
      else if (target?.closest?.("#metagent-wallet-more")) handlers2.onMore();
      else if (target?.closest?.("#metagent-wallet-clear-empty")) clear();
    });
  }
  function renderWalletView(wallet, handlers2) {
    const content = $("metagent-content");
    if (!content) return;
    const section = content.querySelector(".metagent-wallet");
    if (!section || section.dataset.wallet !== wallet) {
      clearWalletFrameTimers();
      setHtml(content, frameHtml(wallet));
      content._metagentHtml = null;
      const built = content.querySelector(".metagent-wallet");
      built.dataset.wallet = wallet;
      const f = state.walletView?.filter || newWalletView().filter;
      const token = $("metagent-wallet-token");
      if (token) token.value = f.token;
      if (f.range === "custom") {
        $("metagent-wallet-from").value = walletDayText(f.from);
        $("metagent-wallet-to").value = walletDayText(f.to);
      }
      bindFrame(built, wallet, handlers2);
    }
    showLoading(false);
    paintWalletView();
  }
  function paintWalletSummary() {
    const v = state.walletView;
    if (!v) return;
    const summary = $("metagent-wallet-summary");
    if (summary) setHtml(summary, summaryHtml(v.summary, v.filter, v.unit, v.summaryStopped));
    const notes = $("metagent-wallet-notes");
    if (notes) setHtml(notes, noteHtml(v));
  }
  function paintWalletProgress() {
    const v = state.walletView;
    const el = $("metagent-wallet-progress");
    if (v && el) el.textContent = progressText(v);
  }
  function paintWalletView() {
    const v = state.walletView;
    const list = $("metagent-wallet-list");
    if (!v || !list) return;
    const active = activeElement();
    const pagerFocus = active?.closest?.("#metagent-wallet-pager") ? active.getAttribute("aria-label") : null;
    const listFocus = !!active?.closest?.("#metagent-wallet-list");
    const cards = () => [...list.querySelectorAll(".metagent-wallet-card")];
    const focusedCard = listFocus ? cards().indexOf(active.closest?.(".metagent-wallet-card")) : -1;
    const focusedKind = active?.classList?.contains("metagent-wallet-row-hide") ? ".metagent-wallet-row-hide" : ".metagent-wallet-open";
    const reply = v.pages[v.page];
    setHtml($("metagent-wallet-summary"), summaryHtml(v.summary, v.filter, v.unit, v.summaryStopped));
    list.setAttribute("aria-busy", v.loading ? "true" : "false");
    list.dataset.status = v.filter.status === "open" ? "open" : "closed";
    setHtml(list, html`${listHtml(v)}`);
    if (list.dataset.page !== String(v.page)) {
      const seen = list.dataset.page != null;
      list.dataset.page = String(v.page);
      const content = list.closest(".metagent-content");
      const above = content ? list.getBoundingClientRect().top - content.getBoundingClientRect().top - 6 : 0;
      if (seen && above < 0) content.scrollTop += above;
    }
    setHtml($("metagent-wallet-notes"), noteHtml(v));
    const pager = $("metagent-wallet-pager");
    setHtml(pager, pagerHtml(v));
    if (pagerFocus) {
      const buttons = [...pager.querySelectorAll("button")];
      const same2 = buttons.find((b) => b.getAttribute("aria-label") === pagerFocus && !b.disabled);
      (same2 || pager.querySelector("[aria-current='page']") || list.querySelector("a"))?.focus();
    } else if (listFocus && !list.contains(activeElement())) {
      const now = cards();
      const card = focusedCard >= 0 && now.length ? now[Math.min(focusedCard, now.length - 1)] : null;
      (card?.querySelector(focusedKind) || card?.querySelector("a") || list.querySelector("a, button") || list)?.focus();
    }
    if (rowFocusAfterHide != null && !v.loading && reply) {
      const now = cards();
      const at = activeElement();
      const parked = !at || at === document.body || list.contains(at);
      if (parked && now.length) {
        const card = now[Math.min(rowFocusAfterHide, now.length - 1)];
        (card.querySelector(".metagent-wallet-row-hide") || card.querySelector("a"))?.focus();
      }
      rowFocusAfterHide = null;
    }
    paintControls(v);
  }

  // src/scan/wallet.js
  var WALLET_RANGE_SECONDS = Object.freeze({ "24h": DAY_SEC, "7d": 7 * DAY_SEC, "30d": 30 * DAY_SEC, "90d": 90 * DAY_SEC });
  var DEFAULT_OPEN_REQUEST = Object.freeze({ token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false });
  var prefetchedWallet = null;
  function prefetchWallet(wallet) {
    if (!wallet) return;
    const promise = ask({
      type: MSG.FETCH_WALLET_LP,
      wallet,
      page: 1,
      filter: DEFAULT_OPEN_REQUEST,
      fresh: false,
      readOn: false
    }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch((err) => ({
      success: false,
      error: err?.message || "No answer from MetAgent's background"
    }));
    prefetchedWallet = { wallet, promise };
  }
  var retryTimers = /* @__PURE__ */ new Set();
  function scheduleRetry(fn, ms) {
    const id = setTimeout(() => {
      retryTimers.delete(id);
      fn();
    }, ms);
    retryTimers.add(id);
    return id;
  }
  function clearRetryTimers() {
    for (const id of retryTimers) clearTimeout(id);
    retryTimers.clear();
  }
  function walletRequestFilter(f, now = Date.now()) {
    const exclude = (f.hide || []).map((h2) => h2.term);
    const out = { token: f.token || "", exclude, status: f.status || "open", from: null, to: null, showEmpty: f.showEmpty === true };
    const seconds = WALLET_RANGE_SECONDS[f.range];
    if (seconds) {
      out.from = Math.floor(now / 1e3) - seconds;
    } else if (f.range === "custom") {
      const day = (value, endOfDay) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
        const ms = (/* @__PURE__ */ new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}`)).getTime();
        if (!Number.isFinite(ms)) return null;
        return Math.max(0, Math.min(4e9, Math.floor(ms / 1e3)));
      };
      out.from = day(f.from, false);
      out.to = day(f.to, true);
      if (out.from != null && out.to != null && out.from > out.to) [out.from, out.to] = [day(f.to, false), day(f.from, true)];
    }
    return out;
  }
  var handlers = {
    onFilter: (filter) => setFilter(filter),
    // USD / SOL: every amount is in the replies already, so this only repaints
    onUnit: (unit) => {
      const v = state.walletView;
      if (!v || unit !== "usd" && unit !== "sol" || v.unit === unit) return;
      v.unit = unit;
      paint();
    },
    onPage: (n) => loadPage(n),
    onRefresh: () => refresh(),
    onRetry: () => loadPage(state.walletView?.page || 1),
    // Keep searching: the page was cut short, so the background reads on (Retry would start over)
    onMore: () => loadPage(state.walletView?.page || 1, { readOn: true })
  };
  function paint() {
    renderWalletView(state.wallet, handlers);
  }
  var STRATEGY_RETRY_MS = [4e3, 35e3];
  var validBinRange = (p) => Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) && Math.abs(p.lowerBinId) <= LP_BINS_MAX_ID && Math.abs(p.upperBinId) <= LP_BINS_MAX_ID && p.upperBinId >= p.lowerBinId && p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;
  async function loadBins({ paintLoading = true } = {}) {
    const s = state;
    const v = s.walletView;
    const reply = v?.pages[v.page];
    if (!reply) return;
    const epoch = v.epoch;
    const open = reply.positions.filter((p) => p.type === "DLMM" && p.status === "open" && Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) && v.bins[p.address] === void 0);
    const wanted = [];
    for (const p of open) {
      if (validBinRange(p)) wanted.push(p);
      else v.bins[p.address] = null;
    }
    if (!wanted.length) return;
    wanted.forEach((p) => {
      v.bins[p.address] = "loading";
    });
    if (paintLoading) paintWalletView();
    let answer;
    try {
      answer = await ask({
        type: MSG.FETCH_LP_BINS,
        positions: wanted.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId }))
      }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
    } catch {
      answer = null;
    }
    if (s.walletView !== v || v.epoch !== epoch) return;
    let again = 0;
    for (const p of wanted) {
      const got = answer?.success ? answer.bins?.[p.address] ?? null : null;
      v.bins[p.address] = got;
      if (got) continue;
      const tries = (v.binTries[p.address] || 0) + 1;
      v.binTries[p.address] = tries;
      if (tries <= STRATEGY_RETRY_MS.length) again = Math.max(again, tries);
    }
    paintWalletView();
    if (again) {
      scheduleRetry(() => {
        if (s.walletView !== v || v.epoch !== epoch) return;
        for (const p of wanted) if (v.bins[p.address] === null && v.binTries[p.address] <= STRATEGY_RETRY_MS.length) delete v.bins[p.address];
        loadBins();
      }, STRATEGY_RETRY_MS[again - 1]);
    }
  }
  async function loadStrategies({ paintLoading = true } = {}) {
    const s = state;
    const v = s.walletView;
    const reply = v?.pages[v.page];
    if (!reply) return;
    const epoch = v.epoch;
    const wanted = reply.positions.filter((p) => p.type === "DLMM" && (v.strategies[p.address] === void 0 || v.strategyRetry.has(p.address)));
    if (!wanted.length) return;
    wanted.forEach((p) => {
      v.strategyRetry.delete(p.address);
      if (!v.strategies[p.address]?.retry) v.strategies[p.address] = "loading";
    });
    if (paintLoading) paintWalletView();
    let answer;
    try {
      answer = await ask({
        type: MSG.FETCH_LP_STRATEGIES,
        positions: wanted.map((p) => ({
          address: p.address,
          closed: p.status === "closed",
          // The deposits name no entry price (no X deposited): the pool's price at the opening
          wantPrice: p.depositEntryBin == null,
          pool: p.pool,
          createdAt: p.createdAt,
          binStep: p.binStep
        }))
      }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
    } catch {
      answer = null;
    }
    if (s.walletView !== v || v.epoch !== epoch) return;
    let again = 0;
    for (const p of wanted) {
      const tries = (v.strategyTries[p.address] || 0) + 1;
      v.strategyTries[p.address] = tries;
      const got = answer?.success ? answer.strategies?.[p.address] ?? null : null;
      if ((got === null || got.retry) && tries <= STRATEGY_RETRY_MS.length) {
        v.strategies[p.address] = got || "loading";
        v.strategyRetry.add(p.address);
        again = Math.max(again, tries);
      } else {
        v.strategies[p.address] = got;
      }
    }
    paintWalletView();
    if (again) scheduleRetry(() => {
      if (s.walletView === v && v.epoch === epoch) loadStrategies();
    }, STRATEGY_RETRY_MS[again - 1]);
  }
  function requestFilter(v) {
    v.request ??= walletRequestFilter(v.filter);
    return v.request;
  }
  var MAX_ROUNDS = 8;
  var MAX_COUNT_ROUNDS = 300;
  var COUNT_RETRIES = 3;
  var COUNT_RETRY_MS = 5e3;
  var MAX_WAIT_MS = 65e3;
  async function countSummary(seq) {
    const s = state;
    const v = s.walletView;
    const wallet = s.wallet;
    const gone = () => s.walletView !== v || s.wallet !== wallet || seq !== v.seq || v.loading;
    const stop = () => {
      v.summaryStopped = true;
      paint();
    };
    let errors = 0;
    v.summaryStopped = false;
    for (let round = 0; ; round++) {
      if (gone() || !v.summary || v.summary.complete || v.summary.countable === false) return;
      if (round >= MAX_COUNT_ROUNDS) return stop();
      let next = null;
      try {
        next = await ask({
          type: MSG.FETCH_WALLET_LP,
          wallet,
          page: v.page,
          filter: requestFilter(v),
          readOn: true,
          countAll: true
        }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
      } catch {
      }
      if (gone()) return;
      if (!next?.success) {
        if (++errors > COUNT_RETRIES) return stop();
        await sleep(COUNT_RETRY_MS);
        continue;
      }
      errors = 0;
      const prev = v.pages[v.page];
      const prevSettled = !!prev?.settled;
      const prevPager = prev ? `${prev.pagesKnown}|${prev.lastPage}|${prev.hasMore}|${prev.scanCapped}` : "";
      v.summary = next.summary;
      if (next.settled) {
        v.pages[next.page] = next;
        if (next.lastPage != null && v.page > next.lastPage) {
          const last = v.pages[next.lastPage];
          if (last) v.pages[next.lastPage] = { ...last, lastPage: next.lastPage, hasMore: false };
          loadPage(next.lastPage);
          return;
        }
      }
      const nextPager = next.settled ? `${next.pagesKnown}|${next.lastPage}|${next.hasMore}|${next.scanCapped}` : prevPager;
      if (!prevSettled && next.settled || nextPager !== prevPager) {
        if (!prevSettled && next.settled) {
          loadStrategies({ paintLoading: false });
          loadBins({ paintLoading: false });
        }
        paint();
      } else {
        paintWalletSummary();
      }
      if (next.waitMs > 0) await sleep(Math.min(next.waitMs, MAX_WAIT_MS));
    }
  }
  async function loadPage(page, { fresh = false, round = 0, readOn = round > 0 } = {}) {
    const s = state;
    const v = s.walletView;
    const wallet = s.wallet;
    if (!v || !wallet) return;
    if (!fresh && v.pages[page]?.settled) {
      const seq2 = ++v.seq;
      const cached = v.pages[page];
      v.loading = false;
      v.progress = null;
      v.page = page;
      v.error = null;
      setStatus(cached.failed?.length ? `${cached.failed.join(" and ")} data unavailable` : "Active", cached.failed?.length ? "error" : "success");
      loadStrategies({ paintLoading: false });
      loadBins({ paintLoading: false });
      paint();
      if (v.summary && !v.summary.complete && v.summary.countable !== false && !v.summaryStopped) countSummary(seq2);
      return;
    }
    const seq = ++v.seq;
    v.loading = true;
    v.progress = null;
    v.error = null;
    v.page = page;
    setStatus("Loading", "loading");
    paint();
    const filter = requestFilter(v);
    const pre = prefetchedWallet;
    prefetchedWallet = null;
    const usePrefetch = pre && !fresh && !readOn && page === 1 && pre.wallet === wallet && deepEqual(filter, DEFAULT_OPEN_REQUEST);
    let reply;
    try {
      reply = usePrefetch ? await pre.promise : await ask({
        type: MSG.FETCH_WALLET_LP,
        wallet,
        page,
        filter,
        fresh,
        readOn
        // continues a page cut short: the background mustn't start over
      }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
    } catch (err) {
      reply = { success: false, error: err?.message || "No answer from MetAgent's background" };
    }
    if (s.walletView !== v || s.wallet !== wallet || seq !== v.seq) return;
    if (reply?.success && reply.lastPage != null && page > reply.lastPage) {
      v.loading = false;
      v.progress = null;
      v.summary = reply.summary;
      const last = v.pages[reply.lastPage];
      if (last) v.pages[reply.lastPage] = { ...last, lastPage: reply.lastPage, hasMore: false };
      if (last?.settled) {
        setStatus(reply.failed?.length ? `${reply.failed.join(" and ")} data unavailable` : "Active", reply.failed?.length ? "error" : "success");
      }
      loadPage(reply.lastPage);
      return;
    }
    const again = !!reply?.success && !reply.settled && round + 1 < MAX_ROUNDS;
    v.loading = again;
    v.progress = null;
    if (reply?.success) {
      v.pages[page] = reply;
      v.summary = reply.summary;
      if (!again) setStatus(reply.failed?.length ? `${reply.failed.join(" and ")} data unavailable` : "Active", reply.failed?.length ? "error" : "success");
    } else {
      v.error = reply?.error || "Request failed";
      setStatus(v.error, "error");
    }
    if (reply?.success && (reply.settled || !again)) {
      loadStrategies({ paintLoading: false });
      loadBins({ paintLoading: false });
    }
    paint();
    if (again) {
      const wait = Math.min(reply.waitMs || 0, MAX_WAIT_MS);
      if (wait > 0) scheduleRetry(() => {
        if (s.walletView === v && s.wallet === wallet && seq === v.seq) loadPage(page, { round: round + 1 });
      }, wait);
      else loadPage(page, { round: round + 1 });
    } else if (reply?.success && !reply.summary?.complete && reply.summary?.countable !== false) {
      countSummary(seq);
    }
  }
  function receiveWalletProgress(msg) {
    const v = state.walletView;
    if (!v?.loading || msg.wallet !== state.wallet) return;
    if (!Number.isInteger(msg.done) || !Number.isInteger(msg.total)) return;
    v.progress = { done: msg.done, total: msg.total };
    paintWalletProgress();
  }
  function setFilter(filter) {
    const v = state.walletView;
    if (!v) return;
    if (deepEqual(filter, v.filter)) return;
    clearRetryTimers();
    v.epoch++;
    v.filter = { ...filter };
    v.request = null;
    v.pages = {};
    v.summary = null;
    v.summaryStopped = false;
    loadPage(1);
  }
  function refresh() {
    const v = state.walletView;
    if (!v) return;
    clearRetryTimers();
    v.epoch++;
    v.pages = {};
    v.request = null;
    v.summary = null;
    v.summaryStopped = false;
    v.strategies = {};
    v.strategyTries = {};
    v.strategyRetry.clear();
    v.bins = {};
    v.binTries = {};
    loadPage(1, { fresh: true });
  }
  function walletScan(wallet) {
    const s = state;
    s.mode = "wallet";
    if (s.widgetEl) s.widgetEl.dataset.mode = "wallet";
    if (s.wallet === wallet && s.walletView) {
      paint();
      if (!s.walletView.pages[s.walletView.page]?.settled && !s.walletView.loading) loadPage(s.walletView.page);
      return;
    }
    clearRetryTimers();
    s.wallet = wallet;
    s.walletView = newWalletView();
    paint();
    loadPage(1);
  }
  function leaveWalletMode() {
    clearRetryTimers();
    clearWalletFrameTimers();
    prefetchedWallet = null;
    const s = state;
    s.mode = "token";
    s.wallet = null;
    s.walletView = null;
    if (s.widgetEl) delete s.widgetEl.dataset.mode;
  }

  // src/scan/controller.js
  var POLL_INTERVAL_MS = 1500;
  var UNFOCUSED_SLOWDOWN = 4;
  var DEX_LISTING_WAIT_MS = 3e4;
  var pollGeneration = 0;
  var scanGeneration = 0;
  var prefetchedScan = null;
  function prefetchScan(href = window.location.href) {
    prefetchedScan = null;
    if (extractWalletFromURL(href) || pumpProfileName(href)) return;
    const mint = extractAddressesFromURL(href)[0] || null;
    if (!mint) return;
    const addressKind = detectAddressKindFromURL(mint, href);
    const startedAt = performance.now();
    const promise = fetchAllMeteoraPools(mint, { addressKind, fast: true }).then(
      (value) => ({ ok: true, value }),
      (error) => ({ ok: false, error })
    );
    prefetchedScan = { url: href, mint, addressKind, startedAt, promise };
  }
  var scanHooks = {
    renderPoolsView,
    renderNoPools,
    setStatus,
    startAutoPoll: () => {
    }
  };
  function applyPoolsResult(result, requestedMint) {
    const s = state;
    if (result.seq && result.seq <= s.lastPayloadSeq) return;
    if (result.seq) s.lastPayloadSeq = result.seq;
    s.deferredResult = null;
    const { tokenMint, tokenSymbol, tokenName, pools, marketCap, rugCheck } = result;
    s.currentTokenMint = tokenMint || requestedMint;
    s.currentTokenSymbol = tokenSymbol || s.currentTokenSymbol || null;
    s.currentTokenName = tokenName || s.currentTokenName || null;
    s.cachedAllPools = pools;
    s.cachedMarketCap = marketCap;
    s.cachedCoingeckoData = !!result.coingeckoData;
    s.cachedRugCheck = rugCheck || null;
    if (pools.length === 0) {
      if (result.partial) {
        renderError("DexScreener or Meteora didn't answer, so this token may still have pools.", { onRetry: retryScan });
        scanHooks.setStatus("Pool sources unavailable", "error");
        return;
      }
      scanHooks.renderNoPools(s.currentTokenMint, s.currentTokenSymbol, s.currentTokenName);
      scanHooks.setStatus("No pools", "idle");
      return;
    }
    scanHooks.renderPoolsView();
    scanHooks.setStatus("Active", "success");
  }
  function receivePoolsPush(msg) {
    const s = state;
    if (!msg?.data || !s.currentMint || msg.requestedAddr !== s.currentMint) return;
    const result = normalizePoolsPayload(msg.data);
    if (!result) return;
    if (result.partial && result.pools.length < s.cachedAllPools.length) return;
    if (s.isFilterMenuOpen) {
      s.deferredResult = { result, mint: s.currentMint };
      return;
    }
    logScanTiming(result);
    applyPoolsResult(result, s.currentMint);
    if (!s.autoPollTimer) scanHooks.startAutoPoll();
  }
  function applyDeferredResult() {
    const s = state;
    const deferred = s.deferredResult;
    s.deferredResult = null;
    if (!deferred || deferred.mint !== s.currentMint) return;
    logScanTiming(deferred.result);
    applyPoolsResult(deferred.result, s.currentMint);
    if (!s.autoPollTimer) scanHooks.startAutoPoll();
  }
  function logScanTiming(result) {
    const s = state;
    if (!s.scanStartedAt) return;
    const ms = Math.round(performance.now() - s.scanStartedAt);
    console.debug(`[MetAgent] ${result.pools.length} pools in ${ms}ms (${result.stale ? "cached" : "fresh"})`);
    if (!result.stale) s.scanStartedAt = 0;
  }
  async function refreshLive() {
    const s = state;
    if (s.isScanning || s.isRefreshing || !s.currentMint) return;
    s.isRefreshing = true;
    const targetAddr = s.currentMint;
    const addressKind = s.currentTokenMint === targetAddr ? "mint" : s.currentAddressKind || "unknown";
    try {
      const result = await fetchAllMeteoraPools(targetAddr, { addressKind, fast: false });
      if (targetAddr !== s.currentMint) return;
      if (!result || result.partial && (result.pools.length < s.cachedAllPools.length || result.pools.length === 0)) {
        throw new Error("Incomplete data (rate limited or offline)");
      }
      s.pollFailures = 0;
      applyPoolsResult(result, targetAddr);
    } catch (err) {
      s.pollFailures = Math.min(s.pollFailures + 1, 4);
      console.warn("[MetAgent] Refresh failed:", err.message);
      if (s.pollFailures >= 2) scanHooks.setStatus(`Auto-refresh failing: ${err.message}`, "error");
    } finally {
      s.isRefreshing = false;
      s.lastRefreshAt = Date.now();
    }
  }
  function canAutoPoll() {
    const s = state;
    return !s.isCollapsed && !document.hidden && !!s.currentMint;
  }
  function startAutoPoll(delay) {
    stopAutoPoll();
    if (!canAutoPoll()) return;
    const s = state;
    const gen = pollGeneration;
    const baseInterval = (s.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3e3) * (document.hasFocus() ? 1 : UNFOCUSED_SLOWDOWN);
    const wait = delay ?? baseInterval * 2 ** s.pollFailures;
    s.autoPollTimer = setTimeout(async () => {
      s.autoPollTimer = null;
      if (!isContextAlive()) return;
      if (!s.isFilterMenuOpen && !s.isScanning) {
        await refreshLive();
      }
      if (gen === pollGeneration) scanHooks.startAutoPoll();
    }, wait);
  }
  scanHooks.startAutoPoll = startAutoPoll;
  function onWindowFocus() {
    if (!state.autoPollTimer || !canAutoPoll()) return;
    const base = (state.cachedAllPools.length > 0 ? POLL_INTERVAL_MS : 3e3) * 2 ** state.pollFailures;
    const since = Date.now() - state.lastRefreshAt;
    scanHooks.startAutoPoll(Math.max(0, base - since));
  }
  function stopAutoPoll() {
    pollGeneration++;
    if (state.autoPollTimer) {
      clearTimeout(state.autoPollTimer);
      state.autoPollTimer = null;
    }
  }
  function stopScanController() {
    stopAutoPoll();
    scanGeneration++;
    prefetchedScan = null;
    state.isScanning = false;
    stopProfileWatch?.();
    leaveWalletMode();
  }
  function setCollapsed(collapsed, { persist = true } = {}) {
    const s = state;
    s.isCollapsed = !!collapsed;
    if (persist) {
      extStorage.set({ [KEYS.widgetCollapsed]: s.isCollapsed }).catch(() => {
      });
    }
    paintCollapsed(s.isCollapsed);
    if (s.isCollapsed) {
      if (s.isFilterMenuOpen) closeFilterModal();
      stopAutoPoll();
    } else {
      scanHooks.startAutoPoll(0);
    }
  }
  function toggleCollapse() {
    state.autoCollapsed = false;
    setCollapsed(!state.isCollapsed);
  }
  function resetTokenSession({ closeAllModals = false } = {}) {
    const s = state;
    stopAutoPoll();
    s.pollFailures = 0;
    s.notifyDraft = null;
    s.currentTokenMint = null;
    s.currentTokenSymbol = null;
    s.currentTokenName = null;
    s.cachedAllPools = [];
    s.cachedMarketCap = null;
    s.cachedCoingeckoData = false;
    s.cachedRugCheck = null;
    s.rugGateDismissedMint = null;
    s.isRugDrawerOpen = false;
    s.lastPayloadSeq = 0;
    s.deferredResult = null;
    resetFilterState();
    syncFilterDot();
    if (s.isFilterMenuOpen) closeFilterModal();
  }
  function retryScan() {
    state.currentMint = null;
    scan();
  }
  function showWallet(wallet, { closeAllModals, navigated }) {
    const s = state;
    const isNewWallet = s.mode !== "wallet" || s.wallet !== wallet;
    scanGeneration++;
    s.isScanning = false;
    if (isNewWallet) {
      s.currentMint = null;
      resetTokenSession({ closeAllModals });
    }
    s.mode = "wallet";
    if (!s.widgetEl?.isConnected) createWidget();
    if (s.autoCollapsed) {
      s.autoCollapsed = false;
      setCollapsed(false, { persist: false });
    } else if (navigated && isNewWallet && s.isCollapsed) {
      setCollapsed(false);
    }
    walletScan(wallet);
  }
  var PUMP_PROFILE_WAIT_MS = 15e3;
  var stopProfileWatch = null;
  function watchPumpProfile(name, { navigated, url }) {
    stopProfileWatch?.();
    const root = document.body || document.documentElement;
    if (!root) return;
    const schedule = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
    const cancel = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : clearTimeout;
    let frameId = null;
    const check = () => {
      frameId = null;
      if (!isContextAlive()) {
        stop();
        return;
      }
      if (walletFromPumpProfile(document, name)) {
        stop();
        scan({ navigated, url });
      }
    };
    const observer = new MutationObserver(() => {
      if (frameId != null) return;
      frameId = schedule(check);
    });
    const timer = setTimeout(() => stop(), PUMP_PROFILE_WAIT_MS);
    function stop() {
      if (frameId != null) {
        cancel(frameId);
        frameId = null;
      }
      observer.disconnect();
      clearTimeout(timer);
      if (stopProfileWatch === stop) stopProfileWatch = null;
    }
    stopProfileWatch = stop;
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["alt"] });
  }
  async function scan({ closeAllModals = false, navigated = false, url = void 0 } = {}) {
    const s = state;
    const href = url || window.location.href;
    stopProfileWatch?.();
    const profileName = pumpProfileName(href);
    const wallet = extractWalletFromURL(href) || profileName && walletFromPumpProfile(document, profileName);
    if (profileName && !wallet) watchPumpProfile(profileName, { navigated, url: href });
    if (wallet) {
      showWallet(wallet, { closeAllModals, navigated });
      return;
    }
    if (s.mode === "wallet") leaveWalletMode();
    const mint = extractAddressesFromURL(href)[0] || null;
    let reopen = false;
    if (mint !== s.currentMint) {
      reopen = navigated && !!mint && s.isCollapsed && !s.autoCollapsed;
      s.currentMint = null;
      resetTokenSession({ closeAllModals });
    } else if (mint && (s.isScanning || s.cachedAllPools.length > 0 && s.widgetEl && $("metagent-content")?.firstChild)) {
      return;
    }
    const gen = ++scanGeneration;
    if (!mint) {
      s.isScanning = false;
      if (s.widgetEl) {
        const otherChain = detectOtherChain(href);
        scanHooks.setStatus(otherChain ? `${otherChain.toUpperCase()} token` : "No token", "idle");
        showLoading(false);
        scanHooks.renderNoPools(null, null, null, otherChain);
      }
      if (!s.isCollapsed) {
        s.autoCollapsed = true;
        setCollapsed(true, { persist: false });
      }
      return;
    }
    const pre = prefetchedScan;
    prefetchedScan = null;
    const usePrefetch = pre && pre.mint === mint && pre.url === href;
    const addressKind = usePrefetch ? pre.addressKind : detectAddressKindFromURL(mint, href);
    s.isScanning = true;
    s.currentMint = mint;
    s.currentAddressKind = addressKind;
    s.scanStartedAt = usePrefetch ? pre.startedAt : performance.now();
    s.dexListingWaitUntil = Date.now() + DEX_LISTING_WAIT_MS;
    const request = usePrefetch ? pre.promise.then((settled) => {
      if (settled.ok) return settled.value;
      throw settled.error;
    }) : fetchAllMeteoraPools(mint, { addressKind, fast: true });
    if (!s.widgetEl?.isConnected) {
      createWidget();
    }
    if (!s.cachedAllPools || s.cachedAllPools.length === 0) {
      showLoading(true);
    }
    scanHooks.setStatus("Loading", "loading");
    if (s.autoCollapsed) {
      s.autoCollapsed = false;
      setCollapsed(false, { persist: false });
    } else if (reopen) {
      setCollapsed(false);
    }
    try {
      const result = await request;
      if (gen !== scanGeneration || mint !== s.currentMint) return;
      logScanTiming(result);
      applyPoolsResult(result, mint);
      s.lastRefreshAt = Date.now();
      scanHooks.startAutoPoll();
    } catch (err) {
      if (gen !== scanGeneration || mint !== s.currentMint) return;
      console.error("[MetAgent] Scan error:", err);
      renderError(err.message || "Network error", { onRetry: retryScan });
      scanHooks.setStatus(err.message || "Network error", "error");
      s.pollFailures = Math.min(s.pollFailures + 1, 4);
      scanHooks.startAutoPoll();
    } finally {
      if (gen === scanGeneration) {
        s.isScanning = false;
        showLoading(false);
      }
    }
  }

  // src/widget/hotkeys.js
  var RUG_GATE_BLOCK_MSG = "Blocked: High rug risk — click Show Pools Anyway first";
  function handleHotkey(e) {
    const s = state;
    if (s.isRecordingHotkey) return;
    const active = activeElement();
    const tag = active?.tagName?.toLowerCase();
    if (tag === "input" || tag === "textarea" || active?.isContentEditable) {
      return;
    }
    const hk = s.hotkeys || defaultHotkeys;
    if (matches(e, hk.toggleWidget)) {
      e.preventDefault();
      e.stopPropagation();
      if (!s.widgetEl?.isConnected) {
        createWidget();
        scan();
      } else {
        toggleCollapse();
      }
      return;
    }
    if (matches(e, hk.openSettings)) {
      e.preventDefault();
      e.stopPropagation();
      openPopup("settings");
      return;
    }
    if (!s.widgetEl || s.isCollapsed) return;
    if (matches(e, hk.toggleNotifications)) {
      e.preventDefault();
      e.stopPropagation();
      openPopup("alerts");
      return;
    }
    if (s.mode === "wallet") return;
    if (matches(e, hk.toggleFilter)) {
      e.preventDefault();
      e.stopPropagation();
      toggleFilterModal();
      return;
    }
    if (s.isFilterMenuOpen) return;
    if (matches(e, hk.copyTopPool)) {
      e.preventDefault();
      e.stopPropagation();
      if (isRugGateBlocking()) {
        flashStatusError(RUG_GATE_BLOCK_MSG);
        return;
      }
      const topPool = getFilteredAndSortedPools()[0];
      if (topPool?.address) copyText(topPool.address);
      return;
    }
    const openPoolHotkey = (hkConfig, index) => {
      if (matches(e, hkConfig)) {
        e.preventDefault();
        e.stopPropagation();
        if (isRugGateBlocking()) {
          flashStatusError(RUG_GATE_BLOCK_MSG);
          return true;
        }
        const pool = getFilteredAndSortedPools()[index];
        const poolUrl = pool?.meteoraUrl;
        if (poolUrl) {
          window.open(poolUrl, "_blank", "noopener,noreferrer");
          notePoolOpen(poolUrl);
        } else {
          flashStatusError(`No pool #${index + 1}`);
        }
        return true;
      }
      return false;
    };
    if (openPoolHotkey(hk.openTop1Pool, 0)) return;
    if (openPoolHotkey(hk.openTop2Pool, 1)) return;
    openPoolHotkey(hk.openTop3Pool, 2);
  }

  // src/runtime/listeners.js
  var WARM_PING_MS = 2e4;
  var ACTIVITY_EVENTS = ["pointermove", "pointerdown", "keydown", "scroll"];
  function onMessage(msg, _, sendResponse) {
    switch (msg?.type) {
      case MSG.PING:
        sendResponse?.({ alive: true });
        return false;
      case MSG.POOLS_ENRICHED:
        receivePoolsPush(msg);
        return false;
      case MSG.WALLET_LP_PROGRESS:
        receiveWalletProgress(msg);
        return false;
      case MSG.POOL_CREATED:
        startTitleBlink();
        sendResponse?.({ shown: true });
        return false;
      case MSG.TG_ERROR:
        flashStatusError(`Telegram error: ${msg.error}`, 5e3);
        sendResponse?.({ shown: true });
        return false;
      case MSG.DC_ERROR:
        flashStatusError(`Discord error: ${msg.error}`, 5e3);
        sendResponse?.({ shown: true });
        return false;
      default:
        return false;
    }
  }
  function onStorageChanged(changes, area) {
    const key = KEYS.widgetCollapsed;
    if (area !== "local" || !changes[key]) return;
    const collapsed = !!changes[key].newValue;
    const s = state;
    if (!collapsed) s.autoCollapsed = false;
    if (collapsed !== s.isCollapsed && s.widgetEl) setCollapsed(collapsed, { persist: false });
  }
  function onHotkeysChanged(hotkeys) {
    state.hotkeys = hotkeys;
    updateHeaderTooltips();
  }
  function onWatchlistChanged(list) {
    syncNotifyButtonState(list);
  }
  function listenToExtension() {
    const api = extApi;
    ask({ type: MSG.GET_TAB_ID }).then((res) => {
      if (res?.tabId) state.tabId = res.tabId;
    }, () => {
    });
    api.runtime.onMessage.addListener(onMessage);
    api.storage.onChanged.addListener(onStorageChanged);
    const stopHotkeys = hotkeyStore.watch(onHotkeysChanged);
    const stopWatchlist = watchlist.watch(onWatchlistChanged);
    let lastPing = 0;
    const detachActivity = () => {
      for (const ev of ACTIVITY_EVENTS) {
        window.removeEventListener(ev, warmBackground, { capture: true });
      }
    };
    const warmBackground = () => {
      if (!isContextAlive()) {
        detachActivity();
        return;
      }
      const now = Date.now();
      if (now - lastPing < WARM_PING_MS || document.hidden) return;
      lastPing = now;
      tell({ type: MSG.PING });
    };
    warmBackground();
    for (const ev of ACTIVITY_EVENTS) {
      window.addEventListener(ev, warmBackground, { passive: true, capture: true });
    }
    return () => {
      try {
        api.runtime.onMessage.removeListener(onMessage);
      } catch {
      }
      try {
        api.storage.onChanged.removeListener(onStorageChanged);
      } catch {
      }
      try {
        stopHotkeys?.();
      } catch {
      }
      try {
        stopWatchlist?.();
      } catch {
      }
      detachActivity();
    };
  }

  // src/content.js
  if (!window.__METAGENT_INJECTED__) {
    let teardown = function() {
      if (tornDown) return;
      tornDown = true;
      if (onDomReady) {
        document.removeEventListener("DOMContentLoaded", onDomReady);
        onDomReady = null;
      }
      stopScanController();
      stopStatusTimers();
      stopTheme();
      stopWidgetCornerWatch();
      stopChannelWatchers();
      stopOverlayWindows();
      for (const fn of teardownFns) {
        try {
          fn();
        } catch {
        }
      }
      teardownFns = [];
      state.widgetEl?.remove();
      state.widgetEl = null;
      if (globalThis.__METAGENT_STATE__ === state) delete globalThis.__METAGENT_STATE__;
    }, init = function(startCollapsed) {
      if (tornDown || !isContextAlive()) {
        teardown();
        return;
      }
      removeStaleHosts();
      state.isCollapsed = !!startCollapsed;
      createWidget();
      updateHeaderTooltips();
      scan();
      window.addEventListener("keydown", handleHotkey);
      teardownFns.push(() => window.removeEventListener("keydown", handleHotkey));
      filterWindow.addCloseListener(applyDeferredResult);
      const onUrlVisibility = watchUrl();
      teardownFns.push(listenToExtension());
      const onVisibilityChange = () => {
        if (document.hidden) stopAutoPoll();
        else startAutoPoll(0);
        onUrlVisibility();
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      teardownFns.push(() => document.removeEventListener("visibilitychange", onVisibilityChange));
      window.addEventListener("focus", onWindowFocus);
      teardownFns.push(() => window.removeEventListener("focus", onWindowFocus));
    }, watchUrl = function() {
      let lastUrl = window.location.href;
      const onUrlMaybeChanged = (href = window.location.href) => {
        if (href === lastUrl) return;
        lastUrl = href;
        scan({ closeAllModals: true, navigated: true, url: href });
      };
      try {
        const onNavigate = (e) => {
          if (e.downloadRequest != null) return;
          const dest = e.destination?.url;
          if (dest) onUrlMaybeChanged(dest);
          else setTimeout(onUrlMaybeChanged, 0);
        };
        window.navigation?.addEventListener("navigate", onNavigate);
        teardownFns.push(() => window.navigation?.removeEventListener("navigate", onNavigate));
      } catch {
      }
      const onPopstate = () => onUrlMaybeChanged();
      window.addEventListener("popstate", onPopstate);
      teardownFns.push(() => window.removeEventListener("popstate", onPopstate));
      const pollTick = () => {
        if (!isContextAlive()) {
          teardown();
          return;
        }
        if (state.widgetEl && !state.widgetEl.isConnected) shadowHost();
        onUrlMaybeChanged();
      };
      let urlPoll = null;
      const startUrlPoll = () => {
        if (urlPoll == null && !document.hidden) urlPoll = setInterval(pollTick, URL_POLL_MS);
      };
      const stopUrlPoll = () => {
        if (urlPoll != null) clearInterval(urlPoll);
        urlPoll = null;
      };
      const onUrlVisibility = () => {
        if (document.hidden) {
          stopUrlPoll();
        } else {
          pollTick();
          startUrlPoll();
        }
      };
      startUrlPoll();
      teardownFns.push(stopUrlPoll);
      return onUrlVisibility;
    };
    window.__METAGENT_INJECTED__ = true;
    globalThis.__METAGENT_STATE__ = state;
    setWindowHotkeyHandler(handleHotkey);
    removeStaleHosts();
    const initialHref = window.location.href;
    const initialWallet = extractWalletFromURL(initialHref);
    if (initialWallet) prefetchWallet(initialWallet);
    else prefetchScan(initialHref);
    const URL_POLL_MS = 150;
    let teardownFns = [];
    let tornDown = false;
    let onDomReady = null;
    const bodyReady = document.body ? Promise.resolve() : new Promise((resolve) => {
      onDomReady = () => {
        onDomReady = null;
        resolve();
      };
      document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
    });
    const startupKeys = [KEYS.widgetCollapsed, KEYS.widgetCorner, KEYS.theme, KEYS.hotkeys];
    const prefsReady = extStorage.get(startupKeys).then(
      (res) => res || {},
      () => ({})
    );
    Promise.all([prefsReady, bodyReady]).then(([prefs]) => {
      if (tornDown) return;
      startTheme({ hasInitial: true, initial: prefs[KEYS.theme] });
      loadWidgetCorner({ hasInitial: true, initial: prefs[KEYS.widgetCorner] });
      loadSavedHotkeys({ hasInitial: true, initial: prefs[KEYS.hotkeys] });
      init(prefs[KEYS.widgetCollapsed] === true);
    });
  }
})();
