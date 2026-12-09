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
  var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  var TELEGRAM_KEYS = Object.freeze([KEYS.tgToken, KEYS.tgChatId, KEYS.tgEnabled]);
  var DISCORD_KEYS = Object.freeze([KEYS.dcToken, KEYS.dcUserId, KEYS.dcEnabled]);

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
    const store = {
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
      update(mutate) {
        const run = queue.then(async () => {
          const current = await read();
          const next = mutate(current);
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
        return store.update(() => value);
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
    return store;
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
  function baseTokenOf(x, y) {
    const rank = (t) => {
      const mint = String(t?.mint || "").toLowerCase();
      if (STABLE_USD_MINTS_LOWER.has(mint)) return 2;
      return TRUSTED_QUOTE_MINTS_LOWER.has(mint) ? 1 : 0;
    };
    return rank(y) < rank(x) ? y : x;
  }
  var METEORA_POOL_URL_RE = /^https:\/\/app\.meteora\.ag\/(dlmm|dammv2)\/[1-9A-HJ-NP-Za-km-z]{32,44}\/?(?:[?#].*)?$/;
  function isMeteoraPoolUrl(url) {
    return typeof url === "string" && METEORA_POOL_URL_RE.test(url);
  }
  var NOTIFY_TYPE_LABELS = Object.freeze({ all: "Both", dlmm: "DLMM", damm: "DAMM v2" });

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
  var SafeHtml = class {
    constructor(markup) {
      this.markup = markup;
    }
    toString() {
      return this.markup;
    }
  };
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
  var QUICKFILL_CSS = `/* === styles/quickfill.css === */
/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Strategy Window on Meteora pages
   Same look as the main window: the colour tokens, the reset and
   the logo glow come from styles/base.css (loaded first on Meteora
   too). Dark only, like the rest of the extension.
   ────────────────────────────────────────────────────────────── */

#metagent-qf {
  /* Lighter than --metagent-ui-shadow: this window sits on top of Meteora's own content */
  --metagent-qf-shadow: 0 0 0 1px rgba(0, 0, 0, 0.25), 0 1px 3px rgba(0, 0, 0, 0.2);
  --metagent-qf-panel-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5), 0 8px 20px -6px rgba(0, 0, 0, 0.55);
  /* widget.js overrides these while docked beside Swap */
  --metagent-qf-dock-left: 0px;
  --metagent-qf-dock-width: 250px;
  position: fixed;
  left: 12px;
  bottom: 44px;
  z-index: 2147483647;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: calc(100vw - 24px);
  color: var(--metagent-ui-text);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 11px;
  line-height: 1.35;
  -webkit-font-smoothing: antialiased;
}

#metagent-qf[hidden] {
  display: none;
}

/* Undocked (no footer Swap button), create pages keep the window off their form, on the preview side */
#metagent-qf[data-side="right"] {
  left: auto;
  right: 12px;
  align-items: flex-end;
}

/* Every Quick Fill page: inside Meteora's footer bar, next to Swap. widget.js sets left and (to centre
   the pill in the footer) bottom; 3px is the fallback when the footer can't be measured. Docked, a
   create page's window leaves the right side too. */
#metagent-qf[data-dock="swap"] {
  right: auto;
  bottom: 3px;
  align-items: flex-start;
}

/* Expanded: flush with the screen's left edge, right side lined up with the pill */
#metagent-qf[data-dock="swap"] .metagent-qf-panel {
  width: var(--metagent-qf-dock-width);
  max-width: none;
  margin-left: calc(-1 * var(--metagent-qf-dock-left));
}

#metagent-qf button,
#metagent-qf input {
  margin: 0;
  font-size: 11px;
  color: inherit;
  line-height: normal;
}

#metagent-qf button {
  cursor: pointer;
}

#metagent-qf button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

#metagent-qf button:focus-visible,
#metagent-qf input:focus-visible {
  outline: 2px solid var(--metagent-ui-focus);
  outline-offset: 1px;
}

:where(#metagent-qf) .metagent-logo {
  flex: none;
  display: block;
  border-radius: 3px;
}

/* ── Collapsed pill (looks like the main window's header) ── */
.metagent-qf-pill {
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  min-height: 26px;
  padding: 3px 8px;
  background: var(--metagent-ui-bg);
  background-image: var(--metagent-ui-bg-gradient);
  border: 1px solid var(--metagent-ui-border);
  border-radius: 10px;
  box-shadow: var(--metagent-qf-shadow);
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.metagent-qf-pill:hover {
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 45%, transparent);
  box-shadow: var(--metagent-qf-shadow), 0 0 6px color-mix(in srgb, var(--metagent-glow, #8B5CF6) 12%, transparent);
}

.metagent-qf-pill-name {
  font-weight: 700;
  letter-spacing: 0.2px;
  white-space: nowrap;
}

.metagent-qf-pill-keys {
  color: var(--metagent-ui-muted);
  font-size: 10px;
  white-space: nowrap;
}

.metagent-qf-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--metagent-tertiary, #FF5A1F);
  box-shadow: 0 0 5px var(--metagent-tertiary, #FF5A1F);
}

.metagent-qf-dot-ok {
  background: var(--metagent-ui-ok);
  box-shadow: 0 0 5px var(--metagent-ui-ok);
}

.metagent-qf-dot-error {
  background: var(--metagent-ui-error);
  box-shadow: 0 0 5px var(--metagent-ui-error);
}

/* ── Expanded panel (same frame as the main window) ── */
.metagent-qf-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 250px;
  max-width: 100%;
  max-height: calc(100vh - 110px);
  margin-bottom: 8px;
  overflow: hidden;
  background: var(--metagent-ui-bg);
  background-image: var(--metagent-ui-bg-gradient);
  border: 1px solid var(--metagent-ui-border);
  border-radius: 10px;
  box-shadow: var(--metagent-qf-panel-shadow);
}

/* Opens upward from the pill below it */
.metagent-qf-panel-enter {
  --metagent-rise-from: 4px;
  animation: metagent-rise-in var(--metagent-motion-enter) ease-out;
}

.metagent-qf-panel-closing {
  pointer-events: none;
  animation: metagent-modal-out var(--metagent-motion-exit) ease-in forwards;
}

.metagent-qf-panel::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--metagent-ui-top-line);
  pointer-events: none;
}

.metagent-qf-header {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 3px 7px;
  background: var(--metagent-ui-header);
  border-bottom: 1px solid var(--metagent-ui-line);
}

.metagent-qf-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.2px;
  color: var(--metagent-ui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metagent-qf-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 21px;
  height: 21px;
  padding: 0;
  color: var(--metagent-ui-icon) !important;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--metagent-ui-line);
  border-radius: 5px;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.metagent-qf-icon-btn:hover {
  color: var(--metagent-ui-text) !important;
  background: var(--metagent-ui-hover);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 30%, transparent);
}

.metagent-qf-body {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 7px;
  overflow-y: auto;
}

/* ── Strategy rows ── */
.metagent-qf-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.metagent-qf-strategy-run {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 26px;
  padding: 2px 5px;
  text-align: left;
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
  border-radius: 6px;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.metagent-qf-strategy-run:hover {
  background: var(--metagent-ui-hover);
  border-color: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 45%, transparent);
}

.metagent-qf-slot {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  font-size: 10px;
  font-weight: 700;
  color: var(--metagent-ui-soft);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 30%, transparent);
  border-radius: 5px;
}

.metagent-qf-strategy-name {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Same as .metagent-kbd in the main window */
.metagent-qf-key {
  flex: none;
  padding: 1.5px 5px;
  font-family: "SF Mono", "Fira Code", ui-monospace, monospace;
  font-size: 9.5px;
  font-weight: 700;
  color: var(--metagent-ui-soft);
  background: color-mix(in srgb, var(--metagent-glow, #8B5CF6) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--metagent-glow, #8B5CF6) 30%, transparent);
  border-radius: 4px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
  white-space: nowrap;
}

/* Marks a strategy that also starts the position (auto-start) */
.metagent-qf-auto-start {
  flex: none;
  padding: 1.5px 5px;
  font-size: 9.5px;
  font-weight: 700;
  color: var(--metagent-ui-warn);
  border: 1px solid color-mix(in srgb, var(--metagent-ui-warn) 45%, transparent);
  border-radius: 4px;
  white-space: nowrap;
}

.metagent-qf-key-on-primary {
  color: var(--metagent-on-tertiary, #FFFFFF);
  background: rgba(0, 0, 0, 0.22);
  border-color: rgba(255, 255, 255, 0.3);
}

/* ── Primary button (same as the main window's Apply) ── */
.metagent-qf-btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 26px;
  padding: 0 12px;
  font-weight: 700;
  letter-spacing: 0.25px;
  color: var(--metagent-on-tertiary, #FFFFFF);
  background: var(--metagent-ui-primary);
  border: none;
  border-radius: 6px;
  box-shadow: 0 2px 10px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 40%, transparent);
  transition: box-shadow 0.15s ease, transform 0.15s ease;
}

.metagent-qf-btn-primary:not(:disabled):hover {
  box-shadow: 0 0 16px color-mix(in srgb, var(--metagent-tertiary, #FF5A1F) 60%, transparent);
  transform: translateY(-1px);
}

/* ── Fields ── */
.metagent-qf-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.metagent-qf-label {
  color: var(--metagent-ui-muted);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.3px;
  text-transform: uppercase;
}

.metagent-qf-input {
  width: 100%;
  height: 26px;
  padding: 0 7px;
  font-family: ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace;
  color: var(--metagent-ui-text);
  background: var(--metagent-ui-input-bg);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 7px;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

.metagent-qf-input:focus {
  border-color: var(--metagent-ui-focus);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--metagent-secondary-light, #38BDF8) 25%, transparent);
  outline: none;
}

.metagent-qf-input[aria-invalid="true"] {
  border-color: var(--metagent-ui-error);
}

.metagent-qf-readout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 7px;
  background: var(--metagent-ui-surface);
  border: 1px solid var(--metagent-ui-surface-border);
  border-radius: 8px;
}

.metagent-qf-readout-value {
  font-weight: 700;
}

.metagent-qf-error {
  margin: 0;
  color: var(--metagent-ui-error);
  font-size: 10.5px;
}

.metagent-qf-error[hidden] {
  display: none;
}

.metagent-qf-hint {
  margin: 0;
  color: var(--metagent-ui-muted);
  font-size: 10.5px;
}

.metagent-qf-hint-settings {
  padding-top: 4px;
  border-top: 1px solid var(--metagent-ui-line);
}

/* ── Status line ── */
.metagent-qf-status {
  margin: 0;
  padding: 4px 7px;
  color: var(--metagent-ui-muted);
  font-size: 10.5px;
  overflow-wrap: anywhere;
  border-top: 1px solid var(--metagent-ui-line);
}

.metagent-qf-status[hidden] {
  display: none;
}

.metagent-qf-status-ok {
  color: var(--metagent-ui-ok);
}

.metagent-qf-status-error {
  color: var(--metagent-ui-error);
}

@media (prefers-reduced-motion: reduce) {
  #metagent-qf * {
    animation: none;
    transition: none;
  }
}

/* ── Preset emphasis (src/theme.js EMPHASIS; matches the main window's Apply) ── */
.metagent-qf-btn-primary {
  filter: var(--metagent-lift, none);
}

.metagent-qf-btn-primary:not(:focus-visible) {
  outline: var(--metagent-btn-ring, none);
  outline-offset: -1px;
}
`;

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

  // src/quickfill/validate.js
  var SETTINGS_KEY = KEYS.quickfill;
  var SETTINGS_VERSION = 1;
  var SHAPES = ["Spot", "Curve", "Bid Ask"];
  var QUOTES = ["SOL", "USDC"];
  var DLMM_FEE_MODES = ["Quote", "Base + Quote"];
  var DAMM_COLLECTION_MODES = ["Base + Quote", "Quote", "Quote + Compounding"];
  var DAMM_FEE_MODES = ["Fixed", "Time Scheduler", "Market Cap Scheduler"];
  var SCHEDULER_TYPES = ["Linear", "Exponential"];
  var INITIAL_FEES = ["50", "99"];
  var COMPOUND_PERCENTS = ["10", "20", "30", "40", "50", "60", "70", "80", "90", "100"];
  var DLMM_FEE_BIN_STEPS = {
    "0.01": ["1", "5", "8", "10", "16", "80", "100"],
    "0.02": ["2", "5", "10", "80"],
    "0.03": ["2", "5", "10", "16", "80"],
    "0.04": ["4", "5", "10", "80", "100"],
    "0.05": ["8", "50", "80", "100"],
    "0.1": ["10", "50", "80", "100", "200", "250", "400"],
    "0.15": ["15", "75", "80", "100"],
    "0.2": ["20", "80", "100", "125", "250"],
    "0.25": ["25", "50", "80", "100", "125", "200", "250"],
    "0.3": ["30", "50", "100", "150", "200"],
    "0.4": ["50", "100", "160", "200", "400"],
    "0.5": ["50"],
    "0.6": ["80", "100"],
    "0.75": ["50", "75"],
    "0.8": ["80", "100", "160", "200"],
    "1": ["5", "20", "80", "100", "125", "200", "250", "400"],
    "1.5": ["125"],
    "2": ["20", "50", "80", "100", "200", "250", "400"],
    "2.5": ["125"],
    "3": ["20", "100"],
    "5": ["20", "50", "80", "100", "125", "200", "250", "400"],
    "6": ["300"],
    "10": ["125", "200", "250"]
  };
  var DLMM_BASE_FEES = Object.keys(DLMM_FEE_BIN_STEPS).sort((a, b) => Number(a) - Number(b));
  function dammFeeTiers(feeMode) {
    return feeMode === "Market Cap Scheduler" ? ["1", "2", "4", "6"] : ["0.25", "0.3", "1", "2", "4", "6"];
  }
  function dammInitialFees(strategy) {
    const compoundingOnTime = strategy.collection === "Quote + Compounding" && strategy.feeMode === "Time Scheduler";
    return compoundingOnTime ? ["99"] : INITIAL_FEES;
  }
  var MAX_STRATEGIES = { dlmm: 5, createDlmm: 3, createDamm: 3 };
  var HOTKEY_SLOTS = Math.max(...Object.values(MAX_STRATEGIES));
  function parseRoute(pathname) {
    const path = String(pathname || "").replace(/\/+$/, "");
    const pool = /^\/(dlmm|dammv2)\/([1-9A-HJ-NP-Za-km-z]{32,44})$/.exec(path);
    if (pool) return { kind: pool[1] === "dlmm" ? "dlmmPool" : "dammPool", pool: pool[2] };
    if (path === "/create/dlmm/standard") return { kind: "createDlmm" };
    if (path === "/create/dammv2/standard") return { kind: "createDamm" };
    if (/^\/create\/(dlmm|dammv2)\/[^/]+$/.test(path)) return { kind: "unsupportedCreate" };
    return null;
  }
  var PLAIN_NUMBER = /^\d+(\.\d+)?$/;
  var asText = (v) => v === null || v === void 0 ? "" : String(v).trim();
  function checkRange(value, min, max, maxDecimals) {
    const text = asText(value);
    if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 12.5";
    if ((text.split(".")[1] || "").length > maxDecimals) return `Use at most ${maxDecimals} decimals`;
    const n = Number(text);
    if (n < min || n > max) return `Must be between ${min} and ${max}`;
    return null;
  }
  var checkPercent = (v) => checkRange(v, 0, 100, 2);
  function checkDammPercent(v) {
    const error = checkRange(v, 0, 100, 2);
    if (error) return error;
    return Number(asText(v)) > 0 ? null : "Must be more than 0";
  }
  function checkSolAmount(v) {
    const text = asText(v);
    if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 0.5";
    if ((text.split(".")[1] || "").length > 9) return "SOL has at most 9 decimals";
    if (Number(text) > 1e7) return "That amount is too large";
    return null;
  }
  function checkPriceOffset(v) {
    const text = asText(v);
    if (!/^[+-]?\d+(\.\d{1,2})?$/.test(text)) return "Enter a percentage, like -5 or 2.5";
    const n = Number(text);
    return n < -50 || n > 50 ? "Must be between -50 and 50" : null;
  }
  var checkMint = (v) => isPublicKey(asText(v)) ? null : "Not a valid token address";
  function checkWallet(v) {
    const text = asText(v);
    if (!text) return null;
    if (text.length > 44 || text.startsWith("[")) {
      return "This looks like a private key, so it was not saved. Only paste your public wallet address.";
    }
    return isPublicKey(text) ? null : "Not a valid Solana wallet address";
  }
  function checkName(v) {
    const text = asText(v);
    if (!text) return "Enter a name";
    return text.length > 24 ? "Use at most 24 characters" : null;
  }
  var oneOf = (list) => (v) => list.includes(v) ? null : "Choose an option";
  var isBool = (v) => typeof v === "boolean" ? null : "Choose yes or no";
  var validators = {
    dlmm(s) {
      const errors = {
        name: checkName(s.name),
        tokenPct: checkPercent(s.tokenPct),
        solAmount: checkSolAmount(s.solAmount),
        rangeDown: checkRange(s.rangeDown, 0, 99, 2),
        rangeUp: checkRange(s.rangeUp, 0, 2e3, 2),
        shape: oneOf(SHAPES)(s.shape),
        autoStart: isBool(s.autoStart)
      };
      if (!errors.rangeDown && !errors.rangeUp && Number(s.rangeDown) === 0 && Number(s.rangeUp) === 0) {
        errors.rangeUp = "Bottom and top can't both be 0";
      }
      return errors;
    },
    createDlmm(s) {
      const bins = DLMM_FEE_BIN_STEPS[s.baseFee] || [];
      return {
        name: checkName(s.name),
        quote: oneOf(QUOTES)(s.quote),
        priceOffset: checkPriceOffset(s.priceOffset),
        baseFee: oneOf(DLMM_BASE_FEES)(s.baseFee),
        binStep: bins.includes(s.binStep) ? null : "Not available for this base fee",
        feeMode: oneOf(DLMM_FEE_MODES)(s.feeMode),
        liquidityMining: isBool(s.liquidityMining)
      };
    },
    createDamm(s) {
      const compoundingOnTime = s.collection === "Quote + Compounding" && s.feeMode === "Time Scheduler";
      return {
        name: checkName(s.name),
        quote: oneOf(QUOTES)(s.quote),
        basePct: checkPercent(s.basePct),
        collection: oneOf(DAMM_COLLECTION_MODES)(s.collection),
        compoundPct: oneOf(COMPOUND_PERCENTS)(s.compoundPct),
        feeMode: oneOf(DAMM_FEE_MODES)(s.feeMode),
        schedulerType: oneOf(SCHEDULER_TYPES)(s.schedulerType),
        initialFee: dammInitialFees(s).includes(s.initialFee) ? null : compoundingOnTime ? "Compounding on Time Scheduler needs a 99% initial fee" : "Choose an option",
        feeTier: oneOf(dammFeeTiers(s.feeMode))(s.feeTier),
        dynamicFee: isBool(s.dynamicFee)
      };
    }
  };
  function validateStrategy(kind, strategy) {
    const raw = validators[kind](strategy || {});
    const errors = {};
    for (const key of Object.keys(raw)) if (raw[key]) errors[key] = raw[key];
    return errors;
  }
  var isPlainHotkey = (hk) => !!hk && !hk.alt && !hk.ctrl;
  var PLAIN_KEY = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/;
  function checkKey(hk) {
    if (!hk || !/^[A-Za-z0-9]+$/.test(String(hk.code || ""))) return "Press a key";
    if (isPlainHotkey(hk) && !PLAIN_KEY.test(hk.code)) return "Without Alt or Ctrl/Cmd, use a letter or digit";
    return null;
  }
  function checkHotkey(hk, others) {
    const keyError = checkKey(hk);
    if (keyError) return keyError;
    if (hk.ctrl && !hk.alt && hk.code === "KeyE") return "Meteora uses this for Swap";
    if (hk.alt && !hk.ctrl && hk.code === "KeyT") return "Meteora uses this for notifications";
    return (others || []).some((other) => same(other, hk)) ? "Another strategy hotkey already uses this" : null;
  }
  function poolSides(info, trustedQuotes = null) {
    const { tokenX, tokenY } = info;
    const wsol = MINTS.WSOL;
    const solSide = tokenX.mint === wsol ? tokenX : tokenY.mint === wsol ? tokenY : null;
    if (solSide) return { tokenSide: solSide === tokenX ? tokenY : tokenX, solSide };
    if (trustedQuotes) {
      const xIsQuote = trustedQuotes.has(tokenX.mint);
      const yIsQuote = trustedQuotes.has(tokenY.mint);
      return { tokenSide: xIsQuote && !yIsQuote ? tokenY : tokenX, solSide: null };
    }
    return { tokenSide: baseTokenOf(tokenX, tokenY), solSide: null };
  }
  function applyOffset(price, offset) {
    const text = String(price).replace(/,/g, "").trim();
    if (!PLAIN_NUMBER.test(text) || checkPriceOffset(offset)) return null;
    const decimals = (text.split(".")[1] || "").length;
    const scaled = BigInt(text.replace(".", ""));
    const factor = BigInt(Math.round((100 + Number(offset)) * 100));
    return rawToDecimal((scaled * factor).toString(), decimals + 4);
  }
  function marketPriceOf(text) {
    const match = /^([\d.,]+) \S+ per .+\.$/.exec(String(text || "").trim());
    const price = match ? match[1].replace(/,/g, "") : "";
    return PLAIN_NUMBER.test(price) && Number(price) > 0 ? price : null;
  }
  function sameAmount(shown, wanted) {
    const clean = (v) => {
      const text = String(v).replace(/,/g, "").trim();
      if (!text) return "";
      const [whole, fraction = ""] = text.split(".");
      const trimmedFraction = fraction.replace(/0+$/, "");
      const trimmedWhole = whole.replace(/^0+(?=\d)/, "");
      return trimmedFraction ? `${trimmedWhole}.${trimmedFraction}` : trimmedWhole;
    };
    return clean(shown) === clean(wanted);
  }
  var RANGE_SNAP_BINS = 1.5;
  function rangeWithinSnap(shown, wanted, binStep) {
    const n = parseFloat(String(shown).replace(/[%,]/g, ""));
    if (!Number.isFinite(n) || !Number.isFinite(wanted)) return false;
    if (Math.abs(n - wanted) <= 0.01) return true;
    if (n <= -100 || wanted <= -100) return false;
    const step = Number(binStep) > 0 ? Number(binStep) : 100;
    return Math.abs(Math.log((100 + n) / (100 + wanted))) <= RANGE_SNAP_BINS * Math.log1p(step / 1e4);
  }
  var FORBIDDEN_EXACT = /^(create position|create pool|create|connect wallet|wallet not connected|add liquidity|add position|add|swap|deposit|withdraw|now|custom|max)$/i;
  var FORBIDDEN_ANYWHERE = /permanently lock|start time|go to pool|ape in|sign |confirm/i;
  function isForbiddenControl(label2) {
    const text = String(label2 || "").replace(/\s+/g, " ").trim();
    return FORBIDDEN_EXACT.test(text) || FORBIDDEN_ANYWHERE.test(text);
  }
  var START_EXACT = /^(add liquidity|add position|create position|deposit)$/i;
  function isStartControl(label2) {
    const text = String(label2 || "").replace(/\s+/g, " ").trim();
    return START_EXACT.test(text) && !FORBIDDEN_ANYWHERE.test(text);
  }

  // src/quickfill/defaults.js
  var defaultHotkey = (n) => fromStored({ code: `Digit${n}`, alt: true });
  var EXTRA_HOTKEY_FALLBACKS = [6, 7, 8, 9, 0].map((n) => fromStored({ code: `Digit${n}`, alt: true })).concat([1, 2, 3, 4, 5].map((n) => fromStored({ code: `Digit${n}`, alt: true, shift: true })));
  function defaultStrategies(kind) {
    if (kind === "dlmm") {
      return [{ name: "Spot tight", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: false }];
    }
    if (kind === "createDlmm") {
      return [{ name: "1% / 100", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }];
    }
    return [{
      name: "Fixed 1%",
      quote: "SOL",
      basePct: "100",
      collection: "Base + Quote",
      compoundPct: "50",
      schedulerType: "Linear",
      initialFee: "50",
      dynamicFee: false,
      feeMode: "Fixed",
      feeTier: "1"
    }];
  }
  function newStrategy(kind, slot) {
    const [template] = defaultStrategies(kind);
    return slot === 0 ? template : { ...template, name: `Strategy ${slot + 1}` };
  }
  function defaultSettings() {
    return {
      version: SETTINGS_VERSION,
      wallet: "",
      autoTickRisk: false,
      dammAutoFill: true,
      dammAutoStart: false,
      dammPercent: "100",
      hotkeys: Array.from({ length: HOTKEY_SLOTS }, (_, i) => defaultHotkey(i + 1)),
      dlmm: defaultStrategies("dlmm"),
      createDlmm: defaultStrategies("createDlmm"),
      createDamm: defaultStrategies("createDamm")
    };
  }
  var ADDED_LATER = /* @__PURE__ */ new Set(["autoStart"]);
  function pickStrategy(kind, input) {
    const template = defaultStrategies(kind)[0];
    const out = {};
    for (const key of Object.keys(template)) {
      const value = input?.[key];
      if (value === void 0 && ADDED_LATER.has(key)) out[key] = template[key];
      else if (typeof template[key] === "boolean") out[key] = value;
      else out[key] = typeof value === "number" || typeof value === "string" ? asText(value) : "";
    }
    return out;
  }
  function sanitizeSettings(input) {
    const defaults = defaultSettings();
    if (!input || typeof input !== "object") return defaults;
    const out = { ...defaults };
    if (typeof input.wallet === "string" && input.wallet.trim() && !checkWallet(input.wallet)) out.wallet = input.wallet.trim();
    if (typeof input.autoTickRisk === "boolean") out.autoTickRisk = input.autoTickRisk;
    if (typeof input.dammAutoFill === "boolean") out.dammAutoFill = input.dammAutoFill;
    if (typeof input.dammAutoStart === "boolean") out.dammAutoStart = input.dammAutoStart;
    if (!checkDammPercent(input.dammPercent)) out.dammPercent = asText(input.dammPercent);
    for (const kind of Object.keys(MAX_STRATEGIES)) {
      const list = Array.isArray(input[kind]) ? input[kind].slice(0, MAX_STRATEGIES[kind]) : [];
      if (!list.length) continue;
      out[kind] = list.map((stored, slot) => {
        const picked = pickStrategy(kind, stored);
        return Object.keys(validateStrategy(kind, picked)).length ? newStrategy(kind, slot) : picked;
      });
    }
    if (Array.isArray(input.hotkeys)) {
      const accepted = [];
      const resolved = defaults.hotkeys.map((_, i) => {
        const hk = fromStored(input.hotkeys[i]);
        if (hk && !checkHotkey(hk, accepted)) {
          accepted.push(hk);
          return hk;
        }
        return null;
      });
      const fallbacks = [...defaults.hotkeys, ...EXTRA_HOTKEY_FALLBACKS];
      out.hotkeys = resolved.map((hk, i) => {
        if (hk) return hk;
        const fallback = defaults.hotkeys[i];
        const chosen = (!checkHotkey(fallback, accepted) ? fallback : fallbacks.find((cand) => !checkHotkey(cand, accepted))) || fallback;
        accepted.push(chosen);
        return chosen;
      });
    }
    return out;
  }

  // src/quickfill/store.js
  var qfStore = globalThis.__METAGENT_QF_STORE__ || (globalThis.__METAGENT_QF_STORE__ = createStore(SETTINGS_KEY, { sanitize: sanitizeSettings }));

  // src/quickfill/selectors.js
  var FillError = class extends Error {
  };
  var WIDGET_ID = "metagent-qf";
  var OWN_UI = ".metagent-root, metagent-host";
  var isOwnUi = (el) => !!el?.closest?.(OWN_UI);
  var outsideWidget = (el) => !isOwnUi(el);
  var isVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  var textOf = (el) => el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "";
  var nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  var buttonsIn = (root) => [...root.querySelectorAll("button")];
  function findLabel(label2) {
    const findIn = (root) => {
      for (const el of root.querySelectorAll("p, span, div, label, h1, h2, h3, h4")) {
        if (el.children.length === 0 && (el.textContent || "").trim() === label2 && outsideWidget(el) && isVisible(el)) {
          return el;
        }
      }
      return null;
    };
    const main = document.querySelector("main");
    return main && findIn(main) || findIn(document);
  }
  function fieldWhere(label2, test) {
    let node = findLabel(label2);
    for (let depth = 0; node && depth < 7; depth++) {
      if (test(node)) return node;
      node = node.parentElement;
    }
    return null;
  }
  var TRIGGER = "div.\\!w-full > button";
  var dom = {
    textOf,
    setInputValue(input, value) {
      input.focus();
      if (nativeValueSetter) nativeValueSetter.call(input, value);
      else input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
    // Range and compounding fields only apply their value when you leave them
    commitInput(input) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      input.blur();
    },
    // The only way this extension clicks anything on the page. Submit, wallet and lock controls are refused.
    safeClick(el) {
      const label2 = textOf(el) || el.getAttribute("aria-label") || "";
      const wrapping = el.closest("label");
      if (isForbiddenControl(label2) || wrapping && isForbiddenControl(textOf(wrapping))) {
        throw new FillError(`Refused to click "${label2}"`);
      }
      el.click();
    },
    // The second and last click path: only for a strategy with auto-start on, on a pool page, after the fill
    // was checked. It clicks only the button dom.startButton found, and only while its label is an exact
    // start label (isStartControl). The user's wallet still asks for approval.
    startPosition(el) {
      const label2 = textOf(el);
      if (!el.isConnected || el !== dom.startButton() || !isStartControl(label2)) {
        throw new FillError(`Refused to click "${label2}"`);
      }
      if (el.disabled) throw new FillError(`Meteora's "${label2}" button is disabled`);
      el.click();
    },
    hasLabel: (label2) => !!findLabel(label2),
    fieldButton(label2, text) {
      const hasButton = (node) => buttonsIn(node).some((b) => textOf(b) === text);
      const field = fieldWhere(label2, hasButton);
      return field ? buttonsIn(field).find((b) => textOf(b) === text) : null;
    },
    fieldInput(label2) {
      const field = fieldWhere(label2, (node) => !!node.querySelector("input"));
      return field ? field.querySelector("input") : null;
    },
    // ── Dropdowns (Base Fee, Bin Step) ──
    /** @returns {HTMLButtonElement | null} */
    dropdownTrigger(label2) {
      const hasTrigger = (node) => [...node.querySelectorAll(TRIGGER)].some(isVisible);
      const field = fieldWhere(label2, hasTrigger);
      return field ? (
        /** @type {HTMLButtonElement | null} */
        [...field.querySelectorAll(TRIGGER)].find(isVisible) || null
      ) : null;
    },
    // Options are in the DOM as soon as the list opens, but have zero height during its animation,
    // so this checks presence, not size.
    dropdownOptions(trigger) {
      const scope = trigger?.parentElement?.parentElement;
      return scope ? buttonsIn(scope).filter((b) => b !== trigger) : [];
    },
    // ── Pool pages ──
    createPositionTabActive() {
      const tab = [...document.querySelectorAll('[role="tab"]')].find((t) => textOf(t) === "Create Position");
      return !tab || tab.getAttribute("data-state") === "active";
    },
    /** @returns {HTMLInputElement[]} */
    amountInputs: () => (
      /** @type {HTMLInputElement[]} */
      [...document.querySelectorAll('input[placeholder="0.00"]')].filter((i) => isVisible(i) && outsideWidget(i))
    ),
    // The row around an amount input starts with its token symbol ("STONKS $0.00")
    amountInputForSymbol(symbol) {
      const wanted = String(symbol || "").toUpperCase();
      return dom.amountInputs().find((input) => {
        const row = textOf(input.closest("div")?.parentElement || input).toUpperCase();
        return row === wanted || row.startsWith(`${wanted} `);
      }) || null;
    },
    // The position form's own submit button: the form holding the amount fields has exactly one (checked on
    // the live DLMM and DAMM v2 pool pages, 14 Nov 2026; without a wallet it reads "Wallet Not Connected").
    // Null when there's no such form or it has more than one, so a changed page never gets guessed at.
    startButton() {
      const forms = new Set(dom.amountInputs().map((input) => input.closest("form")).filter(Boolean));
      if (forms.size !== 1) return null;
      const [form] = forms;
      const submits = buttonsIn(form).filter((b) => b.type === "submit" && isVisible(b) && outsideWidget(b));
      return submits.length === 1 ? submits[0] : null;
    },
    autoFillToggle() {
      const marked = document.querySelector('[data-sentry-source-file="BalancedModeToggle.tsx"] button');
      if (marked) return marked;
      const label2 = findLabel("Auto-Fill");
      return label2?.parentElement?.querySelector("button") || null;
    },
    autoFillIsOn: (toggle) => !!toggle?.className?.includes("bg-primary"),
    rangeInput(label2) {
      const hasPercent = (node) => [...node.querySelectorAll("input")].some((i) => i.value.includes("%"));
      const field = fieldWhere(label2, hasPercent);
      return field ? [...field.querySelectorAll("input")].find((i) => i.value.includes("%")) : null;
    },
    totalBins() {
      const form = dom.amountInputs()[0]?.closest("form");
      const text = (form || document.querySelector("main") || document.body)?.textContent || "";
      const match = /Total Bins:\s*([\d,]+)/.exec(text);
      return match ? match[1] : null;
    },
    // The checkbox is only there when a token is unverified
    /** @returns {HTMLElement | null} */
    riskCheckbox() {
      return (
        /** @type {HTMLElement | null} */
        [...document.querySelectorAll('[role="checkbox"]')].find(
          (box) => /unverified/i.test(textOf(box.closest("label") || box.parentElement))
        ) || null
      );
    },
    // Connected wallet as Meteora shows it in its header ("BE2L...p3eZ"). Null when not connected.
    connectedWalletShort() {
      const SHORT = /^[1-9A-HJ-NP-Za-km-z]{3,6}\.\.\.[1-9A-HJ-NP-Za-km-z]{3,6}$/;
      const findIn = (root) => {
        for (const el of root.querySelectorAll("button *, button")) {
          const text = (el.textContent || "").trim();
          if (el.children.length !== 0 || !SHORT.test(text) || !outsideWidget(el)) continue;
          const r = el.getBoundingClientRect();
          if (r.height > 0 && r.top < 80) return text;
        }
        return null;
      };
      const bar = document.querySelector("header, nav");
      return bar && findIn(bar) || findIn(document);
    },
    // Meteora's footer Swap button. Only measured, to place the strategy window beside it.
    // The label ends in the platform's shortcut ("Swap (Command E)"), so match the start.
    swapButton: () => document.querySelector('footer button[aria-label^="Swap"]'),
    // ── Create pages ──
    // Base Token and Quote Token look identical, so each is found by its own heading
    tokenField(heading) {
      return fieldWhere(heading, (node) => textOf(node) !== heading);
    },
    tokenPickerTrigger(field) {
      if (!field) return null;
      for (const el of field.querySelectorAll('[role="button"], [tabindex], [class*="cursor-pointer"]')) {
        if (!el.closest("button")) return el;
      }
      return [...field.querySelectorAll("*")].find((el) => !el.closest("button") && getComputedStyle(el).cursor === "pointer") || null;
    },
    tokenDialogSearch: () => document.querySelector('[role="dialog"] input[placeholder*="Search by token"]'),
    // A row's visible text shows the mint as "DezXA...PB263". That is checked before selecting,
    // so a look-alike token with the same name can't be picked.
    tokenDialogRow(mint) {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) return null;
      const short = `${mint.slice(0, 5)}...${mint.slice(-5)}`;
      return [...dialog.querySelectorAll('button[aria-label^="Select "]')].find((button) => textOf(button.parentElement).includes(short)) || null;
    },
    closeDialog() {
      const dialog = document.querySelector('[role="dialog"]');
      dialog?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
    },
    // The clickable "Estimated market price: 0.00000003 SOL per Bonk."
    marketPriceButton(quote) {
      const escaped = String(quote || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`^[\\d.,]+ ${escaped} per .+\\.$`);
      const root = document.querySelector("main") || document;
      return buttonsIn(root).find(
        (b) => outsideWidget(b) && re.test((b.textContent || "").replace(/\s+/g, " ").trim()) && isVisible(b)
      ) || null;
    },
    poolAlreadyExists: () => /pool with these settings already exists/i.test((document.querySelector("main") || document.body)?.textContent || "")
  };

  // src/quickfill/fill.js
  var Cancelled = class extends Error {
  };
  var STEP_TIMEOUT_MS = 8e3;
  var POLL_MS = 60;
  var DAMM_BALANCE_RETRY_MS = 500;
  var DAMM_BALANCE_WINDOW_MS = 15e3;
  var START_WAIT_MS = 3e3;
  var QUOTE_MINTS = { SOL: MINTS.WSOL, USDC: MINTS.USDC };
  var currentRun = null;
  function cancelRun() {
    if (currentRun) currentRun.cancelled = true;
    currentRun = null;
  }
  function startRun() {
    cancelRun();
    const run = { cancelled: false };
    currentRun = run;
    return run;
  }
  async function pause(run, ms) {
    await sleep(ms);
    if (run.cancelled) throw new Cancelled();
  }
  async function waitFor(run, read, failMessage, timeoutMs = STEP_TIMEOUT_MS) {
    const deadline = performance.now() + timeoutMs;
    while (true) {
      if (run.cancelled) throw new Cancelled();
      const value = read();
      if (value) return value;
      if (performance.now() > deadline) throw new FillError(failMessage);
      await sleep(POLL_MS);
    }
  }
  async function ask2(message) {
    try {
      return await ask(message, { timeoutMs: 15e3 }) || null;
    } catch {
      return null;
    }
  }
  async function poolInfo(kind, pool) {
    const response = await ask2({ type: MSG.POOL_INFO, kind, pool });
    if (!response?.success) throw new FillError("Couldn't look up this pool. Try again.");
    return response.data;
  }
  async function walletBalance(wallet, mint) {
    const response = await ask2({ type: MSG.WALLET_BALANCE, wallet, mint });
    if (!response?.success) throw new FillError("Couldn't read your wallet balance. Try again.");
    return response;
  }
  function requireWallet(settings) {
    if (!settings.wallet) throw new FillError("Add your wallet address in settings first.");
    return settings.wallet;
  }
  function amountFromBalance(balance, percent, fallbackDecimals) {
    const decimals = balance.decimals ?? fallbackDecimals ?? 0;
    const raw = percentOfRaw(balance.raw, percent);
    return raw === "0" ? "" : rawToDecimal(raw, decimals);
  }
  async function setAmount(run, getInput, value, stepName) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const input = await waitFor(run, getInput, `${stepName}: field not found`);
      dom.setInputValue(input, value);
      await pause(run, 180);
      const current = getInput();
      if (current && sameAmount(current.value, value)) return;
    }
    throw new FillError(`${stepName}: the page didn't accept the value`);
  }
  async function clickOption(run, label2, text) {
    const button = await waitFor(run, () => {
      const found = dom.fieldButton(label2, text);
      return found && !found.disabled ? found : null;
    }, `${label2}: "${text}" isn't available`);
    dom.safeClick(button);
    await pause(run, 120);
  }
  async function chooseDropdown(run, label2, optionText) {
    const trigger = await waitFor(run, () => {
      const found = dom.dropdownTrigger(label2);
      return found && !found.disabled ? found : null;
    }, `${label2}: field isn't available`);
    if (dom.textOf(trigger) === optionText) return;
    const hasOptions = () => dom.dropdownOptions(dom.dropdownTrigger(label2)).length > 0;
    if (!hasOptions()) dom.safeClick(trigger);
    await waitFor(run, hasOptions, `${label2}: list didn't open`, 3e3);
    const option = dom.dropdownOptions(dom.dropdownTrigger(label2)).find((b) => dom.textOf(b) === optionText);
    if (!option) {
      dom.safeClick(dom.dropdownTrigger(label2));
      throw new FillError(`${label2}: ${optionText} isn't offered on this page`);
    }
    dom.safeClick(option);
    await waitFor(run, () => dom.textOf(dom.dropdownTrigger(label2)) === optionText, `${label2}: ${optionText} didn't apply`, 3e3);
  }
  function rangeIsApplied(label2, percent, binStep) {
    return rangeWithinSnap(dom.rangeInput(label2)?.value, percent, binStep);
  }
  async function setRange(run, low, high, binStep) {
    const ends = [["Min Price", low], ["Max Price", high]];
    for (let attempt = 0; attempt < 5; attempt++) {
      for (const [label2, percent] of ends) {
        if (rangeIsApplied(label2, percent, binStep)) continue;
        const input = await waitFor(run, () => dom.rangeInput(label2), `${label2}: field not found`);
        dom.setInputValue(input, String(percent));
        dom.commitInput(input);
        await pause(run, 200);
      }
      await pause(run, 300);
      if (ends.every(([label2, percent]) => rangeIsApplied(label2, percent, binStep))) return;
    }
    const failed = ends.find(([label2, percent]) => !rangeIsApplied(label2, percent, binStep)) || ends[0];
    throw new FillError(`${failed[0]}: the page didn't accept ${failed[1]}%`);
  }
  async function selectBaseToken(run, mint) {
    const short = `${mint.slice(0, 4)}...${mint.slice(-4)}`;
    const field = await waitFor(run, () => dom.tokenField("Base Token"), "Base Token: field not found");
    if (dom.textOf(field).includes(short)) return;
    const trigger = await waitFor(run, () => dom.tokenPickerTrigger(dom.tokenField("Base Token")), "Base Token: picker not found");
    dom.safeClick(trigger);
    const search = await waitFor(run, dom.tokenDialogSearch, "Base Token: search didn't open", 3e3);
    dom.setInputValue(search, mint);
    let row;
    try {
      row = await waitFor(run, () => dom.tokenDialogRow(mint), "Base Token: Meteora didn't find this token");
    } catch (e) {
      dom.closeDialog();
      throw e;
    }
    dom.safeClick(row);
    await waitFor(run, () => {
      const current = dom.tokenField("Base Token");
      return current && dom.textOf(current).includes(short);
    }, "Base Token: selection didn't apply");
  }
  async function selectQuoteToken(run, quote) {
    const mint = QUOTE_MINTS[quote];
    const short = `${mint.slice(0, 4)}...${mint.slice(-4)}`;
    const isSelected = () => {
      const field = dom.tokenField("Quote Token");
      return !!field && dom.textOf(field).includes(short);
    };
    if (isSelected()) return;
    const pill = await waitFor(run, () => dom.fieldButton("Quote Token", quote), `Quote Token: ${quote} isn't available`);
    dom.safeClick(pill);
    await waitFor(run, isSelected, `Quote Token: ${quote} didn't apply`, 4e3);
  }
  async function setInitialPrice(run, quote, offset) {
    const getInput = () => {
      const found2 = dom.fieldInput("Initial Price");
      return found2 && !found2.disabled ? found2 : null;
    };
    await waitFor(run, getInput, "Initial Price: field isn't available");
    const found = await waitFor(
      run,
      () => dom.marketPriceButton(quote) || (getInput()?.value ? "typed" : null),
      "No market price for this token. Type the initial price, then press the hotkey again.",
      5e3
    );
    if (found === "typed") return { price: getInput()?.value ?? "", typed: true };
    const market = marketPriceOf(dom.textOf(found));
    if (!market) throw new FillError("Initial Price: couldn't read the market price");
    dom.safeClick(found);
    await waitFor(run, () => sameAmount(getInput()?.value ?? "", market), "Initial Price: market price didn't apply", 2e3);
    if (Number(offset) === 0) return { price: market, typed: false };
    const adjusted = applyOffset(market, offset);
    await setAmount(run, getInput, adjusted, "Initial Price");
    return { price: adjusted, typed: false };
  }
  function priceText({ price, typed }, quote, offset) {
    if (!typed) return `price ${price} ${quote}`;
    return `your price ${price} ${quote}${Number(offset) !== 0 ? " (offset not applied)" : ""}`;
  }
  function walletWarning(settings) {
    const shown = dom.connectedWalletShort();
    if (!shown || !settings.wallet) return "";
    const [start, end] = shown.split("...");
    const same2 = settings.wallet.startsWith(start) && settings.wallet.endsWith(end);
    return same2 ? "" : " Warning: the connected wallet isn't your saved wallet.";
  }
  function assertPoolForm() {
    if (!dom.createPositionTabActive()) throw new FillError("Open the Create Position tab first.");
  }
  async function startPosition(run, ctx, summary) {
    const notStarted = (why) => new FillError(`${summary} Not started: ${why}`);
    if (ctx.settings.wallet) {
      if (!dom.connectedWalletShort()) throw notStarted("couldn't verify the connected wallet; start it yourself.");
      if (walletWarning(ctx.settings)) throw notStarted("the connected wallet isn't your saved wallet.");
    }
    const risk = dom.riskCheckbox();
    if (risk && risk.dataset.state !== "checked") throw notStarted("tick the unverified-token box, then start it yourself.");
    const ready = () => {
      const button2 = dom.startButton();
      return button2 && !button2.disabled && isStartControl(dom.textOf(button2)) ? button2 : null;
    };
    let button;
    try {
      button = await waitFor(run, ready, "", START_WAIT_MS);
    } catch (e) {
      if (e instanceof Cancelled) throw e;
      const shown = dom.startButton();
      const label2 = shown ? dom.textOf(shown) : "";
      if (!shown) throw notStarted("Meteora's start button wasn't found. Start it yourself.");
      if (!isStartControl(label2)) throw notStarted(`Meteora's button says "${label2}". Start it yourself.`);
      throw notStarted(`Meteora's "${label2}" button is disabled. Check the form.`);
    }
    if (run.cancelled) throw new Cancelled();
    dom.startPosition(button);
    return `${summary} Started: approve it in your wallet.`;
  }
  async function fillDlmmPool(run, ctx, strategy) {
    const { settings, route } = ctx;
    const info = await poolInfo("dlmm", route.pool);
    const { tokenSide, solSide } = poolSides(info);
    let tokenAmount = "";
    if (Number(strategy.tokenPct) > 0) {
      const balance = await walletBalance(requireWallet(settings), tokenSide.mint);
      tokenAmount = amountFromBalance(balance, strategy.tokenPct, tokenSide.decimals);
      if (!tokenAmount) throw new FillError(`No ${tokenSide.symbol} in your wallet.`);
    }
    await waitFor(run, () => dom.amountInputs().length >= 2 || !dom.createPositionTabActive(), "The form didn't load.");
    assertPoolForm();
    const toggle = await waitFor(run, dom.autoFillToggle, "Auto-Fill: toggle not found");
    let autoFillNote = "";
    if (dom.autoFillIsOn(toggle)) {
      dom.safeClick(toggle);
      await waitFor(run, () => !dom.autoFillIsOn(dom.autoFillToggle()), "Auto-Fill: couldn't turn it off", 2e3);
      autoFillNote = " Auto-Fill turned off.";
    }
    await setAmount(run, () => dom.amountInputForSymbol(tokenSide.symbol), tokenAmount, tokenSide.symbol);
    let skippedSol = "";
    const solAmount = solSide && Number(strategy.solAmount) > 0 ? strategy.solAmount : "";
    if (solSide) {
      await setAmount(run, () => dom.amountInputForSymbol(solSide.symbol), solAmount, "SOL");
    } else if (Number(strategy.solAmount) > 0) {
      skippedSol = " SOL amount skipped: this pool has no SOL side.";
    }
    const lowTarget = Number(strategy.rangeDown) === 0 ? 0 : -Number(strategy.rangeDown);
    const highTarget = Number(strategy.rangeUp);
    await setRange(run, lowTarget, highTarget, info.binStep);
    await clickOption(run, "Strategy", strategy.shape);
    await pause(run, 200);
    await setRange(run, lowTarget, highTarget, info.binStep);
    const tokenInput = dom.amountInputForSymbol(tokenSide.symbol);
    if (!tokenInput || !sameAmount(tokenInput.value, tokenAmount)) throw new FillError(`${tokenSide.symbol}: the amount changed while filling`);
    if (solSide) {
      const solInput = dom.amountInputForSymbol(solSide.symbol);
      if (!solInput || !sameAmount(solInput.value, solAmount)) throw new FillError("SOL: the amount changed while filling");
    }
    const low = dom.rangeInput("Min Price")?.value;
    const high = dom.rangeInput("Max Price")?.value;
    const parts = [];
    if (tokenAmount) parts.push(`${tokenAmount} ${tokenSide.symbol}`);
    if (solSide && Number(strategy.solAmount) > 0) parts.push(`${strategy.solAmount} SOL`);
    const bins = dom.totalBins();
    return `${strategy.name}: ${parts.join(" + ") || "no amounts"}, ${low} / ${high}${bins ? ` (${bins} bins)` : ""}, ${strategy.shape}.${autoFillNote}${skippedSol}${walletWarning(settings)}`;
  }
  async function fillDammPool(run, ctx, { retryUntilFunded }) {
    const { settings, route } = ctx;
    const wallet = requireWallet(settings);
    const info = await poolInfo("damm", route.pool);
    const { tokenSide } = poolSides(info);
    let balance = await walletBalance(wallet, tokenSide.mint);
    let amount = amountFromBalance(balance, settings.dammPercent, tokenSide.decimals);
    const getInput = () => dom.amountInputForSymbol(tokenSide.symbol);
    await waitFor(run, () => getInput() || !dom.createPositionTabActive(), "The form didn't load.");
    assertPoolForm();
    if (!amount && retryUntilFunded) {
      ctx.setStatus(`Waiting for your ${tokenSide.symbol} to arrive...`, "working");
      const deadline = performance.now() + DAMM_BALANCE_WINDOW_MS;
      while (!amount && performance.now() < deadline) {
        await pause(run, DAMM_BALANCE_RETRY_MS);
        try {
          balance = await walletBalance(wallet, tokenSide.mint);
          amount = amountFromBalance(balance, settings.dammPercent, tokenSide.decimals);
        } catch {
        }
      }
    }
    if (!amount) throw new FillError(`No ${tokenSide.symbol} in your wallet.`);
    await setAmount(run, getInput, amount, tokenSide.symbol);
    let riskNote = "";
    const allVerified = info.tokenX.verified && info.tokenY.verified;
    if (!allVerified) {
      const box = await waitFor(run, dom.riskCheckbox, "", 1500).catch((e) => {
        if (e instanceof Cancelled) throw e;
        return null;
      });
      if (box && box.dataset.state !== "checked") {
        if (settings.autoTickRisk) {
          dom.safeClick(box);
          await waitFor(
            run,
            () => (dom.riskCheckbox() || box).dataset?.state === "checked",
            "Unverified-token box didn't tick. Tick it yourself.",
            1500
          );
          riskNote = " Risk box ticked.";
        } else {
          riskNote = " Tick the unverified-token box yourself.";
        }
      }
    }
    return `${settings.dammPercent}% = ${amount} ${tokenSide.symbol}.${riskNote}${walletWarning(settings)}`;
  }
  function requireCreateToken(ctx, quote) {
    const mint = ctx.getToken();
    if (!mint) throw new FillError("Enter the token address in this window first.");
    if (mint === QUOTE_MINTS[quote]) throw new FillError("The token and the quote can't be the same.");
    return mint;
  }
  async function fillCreateDlmm(run, ctx, strategy) {
    const mint = requireCreateToken(ctx, strategy.quote);
    await selectBaseToken(run, mint);
    await selectQuoteToken(run, strategy.quote);
    const price = await setInitialPrice(run, strategy.quote, strategy.priceOffset);
    await chooseDropdown(run, "Base Fee", `${strategy.baseFee}%`);
    await chooseDropdown(run, "Bin Step", strategy.binStep);
    await clickOption(run, "Fee Collection Mode", strategy.feeMode);
    await clickOption(run, "Liquidity Mining Support", strategy.liquidityMining ? "Yes" : "No");
    return `${strategy.name}: ${priceText(price, strategy.quote, strategy.priceOffset)}, ${strategy.baseFee}% / bin ${strategy.binStep}. Check it, then confirm yourself.`;
  }
  async function fillCreateDamm(run, ctx, strategy) {
    const mint = requireCreateToken(ctx, strategy.quote);
    let baseAmount = "";
    if (Number(strategy.basePct) > 0) {
      const balance = await walletBalance(requireWallet(ctx.settings), mint);
      baseAmount = amountFromBalance(balance, strategy.basePct);
      if (!baseAmount) throw new FillError("No tokens of this kind in your wallet.");
    }
    await selectBaseToken(run, mint);
    await selectQuoteToken(run, strategy.quote);
    const price = await setInitialPrice(run, strategy.quote, "0");
    await setAmount(run, () => {
      const found = dom.fieldInput("Base Token Amount");
      return found && !found.disabled ? found : null;
    }, baseAmount, "Base Token Amount");
    await clickOption(run, "Base Fee Mode", strategy.feeMode);
    const usesScheduler = strategy.feeMode !== "Fixed";
    const usesInitialFee = strategy.feeMode === "Time Scheduler";
    await waitFor(
      run,
      () => dom.hasLabel("Scheduler Type") === usesScheduler && dom.hasLabel("Initial Fee") === usesInitialFee,
      `Base Fee Mode: ${strategy.feeMode} didn't apply`,
      3e3
    );
    if (usesScheduler) await clickOption(run, "Scheduler Type", strategy.schedulerType);
    if (usesInitialFee) await clickOption(run, "Initial Fee", `${strategy.initialFee}%`);
    await clickOption(run, "Fee Tier", `${strategy.feeTier}%`);
    await clickOption(run, "Fee Collection Mode", strategy.collection);
    const compounding = strategy.collection === "Quote + Compounding";
    await waitFor(run, () => dom.hasLabel("Compounding Fee") === compounding, `Fee Collection Mode: ${strategy.collection} didn't apply`, 3e3);
    if (compounding) {
      const input = await waitFor(run, () => dom.fieldInput("Compounding Fee"), "Compounding Fee: field not found");
      dom.setInputValue(input, strategy.compoundPct);
      dom.commitInput(input);
      await pause(run, 200);
    }
    await clickOption(run, "Dynamic Fee", strategy.dynamicFee ? "Yes" : "No");
    if (compounding) {
      const shown = dom.fieldInput("Compounding Fee")?.value;
      if (shown !== `${strategy.compoundPct}%`) throw new FillError(`Compounding Fee: the page shows ${shown || "nothing"}`);
    }
    if (!sameAmount(dom.fieldInput("Base Token Amount")?.value ?? "", baseAmount)) throw new FillError("Base Token Amount: the amount changed while filling");
    const exists = dom.poolAlreadyExists() ? " Note: Meteora says this pool already exists." : "";
    return `${strategy.name}: ${priceText(price, strategy.quote, "0")}, ${baseAmount || "no"} base tokens, ${strategy.feeMode} ${strategy.feeTier}%.${exists} Check it, then confirm yourself.`;
  }
  async function execute(ctx, work, startMessage) {
    const run = startRun();
    ctx.setStatus(startMessage, "working");
    try {
      const summary = await work(run);
      if (!run.cancelled) ctx.setStatus(summary, "ok");
      return true;
    } catch (e) {
      if (e instanceof Cancelled || run.cancelled) return false;
      if (e instanceof FillError) ctx.setStatus(e.message, "error");
      else {
        console.warn("[MetAgent Quick Fill] Fill failed:", e);
        ctx.setStatus("The fill stopped unexpectedly. Meteora's page may have changed.", "error");
      }
      return false;
    } finally {
      if (currentRun === run) currentRun = null;
    }
  }
  function assertValid(kind, strategy) {
    const fields = Object.keys(validateStrategy(kind, strategy));
    if (fields.length) throw new FillError(`This strategy has an invalid value (${fields[0]}). Edit it first.`);
  }
  function fillStrategy(ctx, slot, { start = false } = {}) {
    const { kind } = ctx.route;
    const key = { dlmmPool: "dlmm", createDlmm: "createDlmm", createDamm: "createDamm" }[kind];
    const strategy = ctx.settings[key]?.[slot];
    if (!strategy) return Promise.resolve(false);
    const runners = { dlmmPool: fillDlmmPool, createDlmm: fillCreateDlmm, createDamm: fillCreateDamm };
    const startAfter = start && kind === "dlmmPool" && strategy.autoStart === true;
    return execute(ctx, async (run) => {
      assertValid(key, strategy);
      const summary = await runners[kind](run, ctx, strategy);
      return startAfter ? startPosition(run, ctx, summary) : summary;
    }, `Filling "${strategy.name}"...`);
  }
  function fillDamm(ctx, { retryUntilFunded = false, start = false } = {}) {
    const startAfter = start && ctx.settings.dammAutoStart === true;
    return execute(ctx, async (run) => {
      const error = checkDammPercent(ctx.settings.dammPercent);
      if (error) throw new FillError(`DAMM percentage: ${error}`);
      const summary = await fillDammPool(run, ctx, { retryUntilFunded });
      return startAfter ? startPosition(run, ctx, summary) : summary;
    }, "Filling...");
  }

  // src/quickfill/widget.js
  var PAGE_NAMES = {
    dlmmPool: "DLMM",
    dammPool: "DAMM v2",
    createDlmm: "Create DLMM",
    createDamm: "Create DAMM v2",
    unsupportedCreate: "Create"
  };
  var STRATEGY_KEYS = { dlmmPool: "dlmm", createDlmm: "createDlmm", createDamm: "createDamm" };
  var SETTINGS_HINT = "Edit strategies and wallet in MetAgent Settings.";
  var DOCK_GAP = 8;
  var DOCK_RETRY_MS = 500;
  var DOCK_RETRIES = 20;
  var dockTimer = null;
  var unwatchSettings = null;
  var userEditListener = null;
  var ui = {
    settings: null,
    route: null,
    lastSearch: "",
    expanded: false,
    // Always starts collapsed
    panelEnter: false,
    // The next render is the one that opens the panel, so only it animates
    status: null,
    token: "",
    // the valid mint a fill uses ("" while the field holds none)
    tokenText: "",
    // what the field shows, also while it is being typed: a re-render keeps it
    tokenError: null,
    autoFilledPool: null,
    root: null
  };
  function readSessionToken() {
    try {
      return sessionStorage.getItem(KEYS.qfToken) || "";
    } catch {
      return "";
    }
  }
  function writeSessionToken(mint) {
    try {
      if (mint) sessionStorage.setItem(KEYS.qfToken, mint);
      else sessionStorage.removeItem(KEYS.qfToken);
    } catch {
    }
  }
  function loadToken() {
    const fromLink = new URLSearchParams(location.search).get(URL_PARAMS.mint);
    if (fromLink && !checkMint(fromLink)) {
      writeSessionToken(fromLink);
      ui.token = ui.tokenText = fromLink;
      return;
    }
    const saved = readSessionToken();
    ui.token = ui.tokenText = saved && !checkMint(saved) ? saved : "";
  }
  function setStatus(text, kind) {
    ui.status = text ? { text, kind } : null;
    const el = ui.root?.querySelector(".metagent-qf-status");
    if (el) applyStatus(el);
    const dot = ui.root?.querySelector(".metagent-qf-dot");
    if (dot) dot.className = dotClass();
  }
  function applyStatus(el) {
    el.hidden = !ui.status;
    el.textContent = ui.status?.text || "";
    el.className = `metagent-qf-status${ui.status?.kind === "ok" ? " metagent-qf-status-ok" : ""}${ui.status?.kind === "error" ? " metagent-qf-status-error" : ""}`;
  }
  function dotClass() {
    const kind = ui.status?.kind;
    return `metagent-qf-dot${kind === "ok" ? " metagent-qf-dot-ok" : ""}${kind === "error" ? " metagent-qf-dot-error" : ""}`;
  }
  function fillContext() {
    return {
      settings: ui.settings,
      route: ui.route,
      getToken: () => ui.token,
      setStatus
    };
  }
  function watchUserEdits() {
    if (userEditListener) return;
    userEditListener = (e) => {
      const target = eventTarget(e);
      if (!e.isTrusted || !(target instanceof HTMLInputElement)) return;
      if (isOwnUi(target)) return;
      if (target.placeholder === "0.00" && ui.route?.kind === "dammPool") {
        cancelRun();
      }
    };
    document.addEventListener("input", userEditListener, true);
  }
  function maybeAutoFillDamm() {
    if (ui.route?.kind !== "dammPool") return;
    if (ui.autoFilledPool === ui.route.pool) return;
    ui.autoFilledPool = ui.route.pool;
    if (!ui.settings.dammAutoFill || !ui.settings.wallet) return;
    fillDamm(fillContext(), { retryUntilFunded: true });
  }
  function updateDock() {
    if (!ui.root) return false;
    const pill = ui.root.querySelector(".metagent-qf-pill");
    const swap = pill ? dom.swapButton() : null;
    if (!pill || !swap) {
      delete ui.root.dataset.dock;
      ui.root.style.left = "";
      ui.root.style.bottom = "";
      return false;
    }
    const left = swap.getBoundingClientRect().right + DOCK_GAP;
    const limit = swap.parentElement?.lastElementChild?.getBoundingClientRect().left ?? 0;
    const pillWidth = pill.offsetWidth;
    const fits = left > DOCK_GAP && left + pillWidth + DOCK_GAP <= limit;
    if (!fits) {
      delete ui.root.dataset.dock;
      ui.root.style.left = "";
      ui.root.style.bottom = "";
      return false;
    }
    const footer = swap.closest("footer");
    const footerBox = footer ? footer.getBoundingClientRect() : null;
    const footerTop = footer && footerBox ? footerBox.top + footer.clientTop : 0;
    const pillHeight = footerBox ? pill.offsetHeight : 0;
    const roundedLeft = Math.round(left);
    ui.root.dataset.dock = "swap";
    ui.root.style.left = `${roundedLeft}px`;
    if (footerBox) {
      const gap = (footerBox.bottom - footerTop - pillHeight) / 2;
      ui.root.style.bottom = `${Math.max(0, Math.round(window.innerHeight - footerBox.bottom + gap))}px`;
    }
    ui.root.style.setProperty("--metagent-qf-dock-left", `${roundedLeft}px`);
    ui.root.style.setProperty("--metagent-qf-dock-width", `${roundedLeft + pillWidth}px`);
    return true;
  }
  function retryDock() {
    if (dockTimer != null) clearInterval(dockTimer);
    dockTimer = null;
    if (!ui.route || updateDock()) return;
    let tries = 0;
    dockTimer = setInterval(() => {
      if (updateDock() || ++tries >= DOCK_RETRIES) {
        if (dockTimer != null) clearInterval(dockTimer);
        dockTimer = null;
      }
    }, DOCK_RETRY_MS);
  }
  function toggleExpanded() {
    ui.expanded = !ui.expanded;
    if (!ui.expanded) return closePanel();
    ui.panelEnter = true;
    render();
    ui.root.querySelector(".metagent-qf-close")?.focus();
  }
  function closePanel() {
    const panel = ui.root.querySelector(".metagent-qf-panel");
    panel?.classList.add("metagent-qf-panel-closing");
    ui.root.querySelector(".metagent-qf-pill")?.focus();
    Promise.allSettled((panel?.getAnimations() || []).map((a) => a.finished)).then(() => {
      if (!ui.expanded) render();
    });
  }
  function keyRangeLabel() {
    const keys = widget.activeHotkeys();
    if (!keys.length) return "";
    if (keys.length === 1) return keys[0].label;
    const first = keys[0].label;
    const last = keys[keys.length - 1].label;
    const modifiers = (label2) => label2.includes(" + ") ? label2.slice(0, label2.lastIndexOf(" + ") + 3) : "";
    return modifiers(first) === modifiers(last) ? `${first}–${last.slice(modifiers(last).length)}` : `${first} – ${last}`;
  }
  function render() {
    if (!ui.root) return;
    widget.keepAttached();
    ui.root.hidden = !ui.route;
    const active = activeElement();
    const focusedId = ui.root.contains(active) ? active.id : null;
    ui.root.replaceChildren();
    if (!ui.route) return;
    ui.root.dataset.side = ui.route.kind === "dlmmPool" || ui.route.kind === "dammPool" ? "left" : "right";
    if (ui.expanded) ui.root.append(renderPanel());
    ui.root.append(h(
      "button",
      {
        type: "button",
        id: "metagent-qf-pill",
        class: "metagent-qf-pill",
        "aria-expanded": ui.expanded ? "true" : "false",
        onclick: toggleExpanded
      },
      h("span", { class: dotClass() }),
      h("img", { class: "metagent-logo", src: themeLogo(), width: "14", height: "14", alt: "" }),
      h("span", { class: "metagent-qf-pill-name", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
      h("span", { class: "metagent-qf-pill-keys", text: ui.route.kind === "unsupportedCreate" ? "not supported" : keyRangeLabel() })
    ));
    updateDock();
    if (focusedId) $(focusedId)?.focus();
  }
  function renderPanel() {
    const status = h("p", { class: "metagent-qf-status", role: "status" });
    applyStatus(status);
    const enter = ui.panelEnter;
    ui.panelEnter = false;
    return h(
      "div",
      { class: `metagent-qf-panel${enter ? " metagent-qf-panel-enter metagent-stagger" : ""}`, role: "region", "aria-label": "Quick Fill" },
      h(
        "div",
        { class: "metagent-qf-header" },
        h("img", { class: "metagent-logo", src: themeLogo(), width: "15", height: "15", alt: "" }),
        h("h2", { class: "metagent-qf-title", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
        h("button", {
          type: "button",
          id: "metagent-qf-close",
          class: "metagent-qf-icon-btn metagent-qf-close",
          "aria-label": "Collapse Quick Fill",
          onclick: toggleExpanded
        }, icon("close", { size: 8 }))
      ),
      h("div", { class: "metagent-qf-body" }, renderList()),
      status
    );
  }
  function renderList() {
    const { kind } = ui.route;
    if (kind === "unsupportedCreate") {
      return [h("p", { class: "metagent-qf-hint", text: "Quick Fill supports Standard Pool only. Quick Create and Launch Pool aren't supported." })];
    }
    if (kind === "dammPool") return renderDammPool();
    const key = STRATEGY_KEYS[kind];
    const parts = [];
    if (kind === "createDlmm" || kind === "createDamm") parts.push(renderTokenInput());
    const list = h("div", { class: "metagent-qf-list" });
    ui.settings[key].forEach((strategy, slot) => {
      list.append(h(
        "button",
        {
          type: "button",
          class: "metagent-qf-strategy-run",
          onclick: () => widget.triggerSlot(slot)
        },
        h("span", { class: "metagent-qf-slot", text: String(slot + 1) }),
        h("span", { class: "metagent-qf-strategy-name", text: strategy.name }),
        kind === "dlmmPool" && strategy.autoStart && h("span", { class: "metagent-qf-auto-start", text: "auto-submit" }),
        h("span", { class: "metagent-qf-key", text: ui.settings.hotkeys[slot].label })
      ));
    });
    parts.push(list);
    if (kind === "dlmmPool" && !ui.settings.wallet && ui.settings.dlmm.some((s) => Number(s.tokenPct) > 0)) {
      parts.push(h("p", { class: "metagent-qf-hint", text: "Token % amounts need your wallet address." }));
    }
    parts.push(h("p", { class: "metagent-qf-hint metagent-qf-hint-settings", text: SETTINGS_HINT }));
    return parts;
  }
  function renderTokenInput() {
    const id = "metagent-qf-token";
    return h(
      "div",
      { class: "metagent-qf-field" },
      h("label", { class: "metagent-qf-label", for: id, text: "Token address (CA)" }),
      h("input", {
        id,
        class: "metagent-qf-input",
        type: "text",
        spellcheck: "false",
        autocomplete: "off",
        maxlength: "44",
        value: ui.tokenText,
        "aria-invalid": ui.tokenError ? "true" : null,
        "aria-describedby": `${id}-error`,
        oninput: (e) => {
          ui.tokenText = e.target.value;
          const value = e.target.value.trim();
          ui.tokenError = value && checkMint(value);
          ui.token = ui.tokenError ? "" : value;
          writeSessionToken(ui.token);
          const message = ui.root.querySelector(`#${id}-error`);
          if (message) {
            message.textContent = ui.tokenError || "";
            message.hidden = !ui.tokenError;
          }
          e.target.setAttribute("aria-invalid", ui.tokenError ? "true" : "false");
        }
      }),
      h("p", { id: `${id}-error`, class: "metagent-qf-error", hidden: !ui.tokenError, text: ui.tokenError || "" })
    );
  }
  function renderDammPool() {
    const hotkey2 = ui.settings.hotkeys[0].label;
    return [
      h(
        "div",
        { class: "metagent-qf-readout" },
        h("span", { class: "metagent-qf-label", text: "Token amount" }),
        h("span", { class: "metagent-qf-readout-value", text: `${ui.settings.dammPercent}% of your balance` })
      ),
      h("p", {
        class: "metagent-qf-hint",
        text: ui.settings.dammAutoFill ? "Fills automatically when a pool page opens." : "Automatic fill on page load is off."
      }),
      h(
        "button",
        {
          type: "button",
          class: "metagent-qf-btn-primary",
          disabled: !ui.settings.wallet,
          onclick: () => widget.triggerSlot(0)
        },
        h("span", { text: ui.settings.dammAutoStart ? "Fill & submit" : "Fill now" }),
        h("span", { class: "metagent-qf-key metagent-qf-key-on-primary", text: hotkey2 })
      ),
      h("p", {
        class: "metagent-qf-hint metagent-qf-hint-settings",
        text: ui.settings.wallet ? SETTINGS_HINT : "Add your wallet address in Settings (gear button) in the MetAgent main window to use this."
      })
    ];
  }
  var widget = {
    async loadSettings() {
      ui.settings = await qfStore.load();
    },
    // Saves from the Settings window (any tab) show up here right away
    watchSettings() {
      unwatchSettings?.();
      unwatchSettings = qfStore.watch((settings) => {
        ui.settings = settings;
        render();
      });
    },
    activeHotkeys() {
      if (!ui.settings || !ui.route || !ui.root?.isConnected) return [];
      if (ui.route.kind === "dammPool") return ui.settings.hotkeys.slice(0, 1);
      const key = STRATEGY_KEYS[ui.route.kind];
      return key ? ui.settings.hotkeys.slice(0, ui.settings[key].length) : [];
    },
    // Only a hotkey or a click comes through here, so only these runs may auto-start a position
    triggerSlot(slot) {
      if (!ui.route) return;
      if (ui.route.kind === "dammPool") {
        fillDamm(fillContext(), { start: true });
        return;
      }
      fillStrategy(fillContext(), slot, { start: true });
    },
    onRouteChange() {
      const next = parseRoute(location.pathname);
      const isCreate = next?.kind === "createDlmm" || next?.kind === "createDamm";
      const samePage = next?.kind === ui.route?.kind && next?.pool === ui.route?.pool && (!isCreate || location.search === ui.lastSearch);
      if (samePage) return;
      cancelRun();
      ui.route = next;
      ui.lastSearch = location.search;
      setStatus(null);
      if (isCreate) loadToken();
      if (next?.kind === "dlmmPool" || next?.kind === "dammPool") {
        tell({ type: MSG.POOL_INFO, kind: next.kind === "dlmmPool" ? "dlmm" : "damm", pool: next.pool });
      }
      render();
      retryDock();
      maybeAutoFillDamm();
    },
    // A React re-render can remove the shadow host from the page; everything inside it survives
    // (not from a copy of this script orphaned by an extension reload: it must stay gone)
    keepAttached() {
      if (ui.root && isContextAlive()) shadowHost();
    },
    mount() {
      if (ui.root) return;
      removeStaleHosts();
      ui.root = h("div", { id: WIDGET_ID, class: "metagent-root", hidden: true });
      ui.root.addEventListener("keydown", (e) => e.stopPropagation());
      paintTheme(ui.root);
      shadowHost(UI_STYLES.quickfill, [BASE_CSS, QUICKFILL_CSS]).append(ui.root);
      shadowReady().then(updateDock);
      window.addEventListener("resize", updateDock);
      watchUserEdits();
    },
    // Called when the extension context is invalidated (reloaded/removed) so orphaned listeners stop running
    teardown() {
      cancelRun();
      if (dockTimer != null) clearInterval(dockTimer);
      dockTimer = null;
      unwatchSettings?.();
      unwatchSettings = null;
      window.removeEventListener("resize", updateDock);
      if (userEditListener) {
        document.removeEventListener("input", userEditListener, true);
        userEditListener = null;
      }
      ui.root?.remove();
      ui.root = null;
    }
  };

  // src/quickfill/hotkeys.js
  var NON_TEXT_INPUT = /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/i;
  function isTextField(el) {
    if (!(el instanceof Element)) return false;
    if (el instanceof HTMLElement && el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    return el instanceof HTMLInputElement && !NON_TEXT_INPUT.test(el.type || "");
  }
  function onKeyDown(e) {
    const target = eventTarget(e);
    if (target instanceof Node && isOwnUi(target)) return;
    if (e.repeat) return;
    const mainState = globalThis.__METAGENT_STATE__;
    if (mainState?.isSettingsOpen || mainState?.isRecordingHotkey) return;
    const keys = widget.activeHotkeys();
    const slot = keys.findIndex((hk) => matches(e, hk));
    if (slot < 0) return;
    if (isPlainHotkey(keys[slot]) && isTextField(target)) return;
    e.preventDefault();
    e.stopPropagation();
    widget.triggerSlot(slot);
  }
  function setupHotkeys() {
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }

  // src/content-quickfill.js
  if (!window.__METAGENT_QUICKFILL_INJECTED__) {
    let teardown = function() {
      if (tornDown) return;
      tornDown = true;
      stopRoutePoll();
      if (onDomReady) {
        document.removeEventListener("DOMContentLoaded", onDomReady);
        onDomReady = null;
      }
      if (onNavigate) {
        try {
          window.navigation?.removeEventListener("navigate", onNavigate);
        } catch {
        }
        onNavigate = null;
      }
      window.removeEventListener("popstate", checkRoute);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stopHotkeys?.();
      stopHotkeys = null;
      stopTheme();
      widget.teardown();
    }, checkRoute = function() {
      if (!isContextAlive()) {
        teardown();
        return;
      }
      widget.keepAttached();
      if (location.href === lastHref) return;
      lastHref = location.href;
      widget.onRouteChange();
    };
    window.__METAGENT_QUICKFILL_INJECTED__ = true;
    startTheme();
    const ROUTE_POLL_MS = 250;
    let lastHref = null;
    let routeTimer = null;
    let stopHotkeys = null;
    let tornDown = false;
    let onDomReady = null;
    let onNavigate = null;
    const startRoutePoll = () => {
      if (tornDown || routeTimer != null || document.hidden) return;
      routeTimer = setInterval(checkRoute, ROUTE_POLL_MS);
    };
    const stopRoutePoll = () => {
      if (routeTimer != null) clearInterval(routeTimer);
      routeTimer = null;
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        stopRoutePoll();
      } else {
        checkRoute();
        startRoutePoll();
      }
    };
    async function init() {
      await widget.loadSettings();
      if (tornDown || !isContextAlive()) {
        teardown();
        return;
      }
      stopHotkeys = setupHotkeys();
      widget.watchSettings();
      const start = () => {
        onDomReady = null;
        if (tornDown || !isContextAlive()) {
          teardown();
          return;
        }
        widget.mount();
        checkRoute();
        startRoutePoll();
        try {
          onNavigate = (e) => {
            if (e.downloadRequest != null) return;
            setTimeout(checkRoute, 0);
          };
          window.navigation?.addEventListener("navigate", onNavigate);
        } catch {
        }
        window.addEventListener("popstate", checkRoute);
        document.addEventListener("visibilitychange", onVisibilityChange);
      };
      if (document.body) start();
      else {
        onDomReady = start;
        document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
      }
    }
    init();
  }
})();
