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
  var WALLET_LP_REPLY_TIMEOUT_MS = 3e4;
  function toFiniteNumber(v) {
    if (v == null || v === "" || typeof v === "boolean" || typeof v === "object") return null;
    const n2 = Number(v);
    return Number.isFinite(n2) ? n2 : null;
  }
  function roundBaseFee(pct) {
    const n2 = toFiniteNumber(pct);
    return n2 == null ? null : Number(n2.toFixed(4));
  }
  function deepEqual(a, b2) {
    if (Object.is(a, b2)) return true;
    if (!a || !b2 || typeof a !== "object" || typeof b2 !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b2)) return false;
    if (Array.isArray(a)) return a.length === b2.length && a.every((v, i) => deepEqual(v, b2[i]));
    const ka = Object.keys(a);
    const kb = Object.keys(b2);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b2, k) && deepEqual(a[k], b2[k]));
  }
  var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
  var isTelegramBotToken = (s) => typeof s === "string" && /^\d{1,20}:[A-Za-z0-9_-]{20,80}$/.test(s);
  var isTelegramChatId = (s) => typeof s === "string" && /^(-?\d{1,20}|@[A-Za-z0-9_]{4,64})$/.test(s);
  var isDiscordBotToken = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{20,100}\.[A-Za-z0-9_-]{4,20}\.[A-Za-z0-9_-]{20,100}$/.test(s);
  var isDiscordSnowflake = (s) => typeof s === "string" && /^\d{17,20}$/.test(s);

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
  var METEORA_POOL_URL_RE = /^https:\/\/app\.meteora\.ag\/(dlmm|dammv2)\/[1-9A-HJ-NP-Za-km-z]{32,44}\/?(?:[?#].*)?$/;
  function isMeteoraPoolUrl(url) {
    return typeof url === "string" && METEORA_POOL_URL_RE.test(url);
  }
  var NOTIFY_TYPE_LABELS = Object.freeze({ all: "Both", dlmm: "DLMM", damm: "DAMM v2" });
  function normalizeAlertTarget(poolType) {
    const t = String(poolType || "all").toLowerCase();
    if (t === "dlmm") return "dlmm";
    if (t === "damm" || t === "damm_v2") return "damm";
    return "all";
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
    let b2 = (base % P + P) % P;
    let e = exp;
    while (e > 0n) {
      if (e & 1n) result = result * b2 % P;
      b2 = b2 * b2 % P;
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
    let start2 = size - length;
    while (start2 < size && b256[start2] === 0) start2++;
    const out = new Uint8Array(zeros + (size - start2));
    out.set(b256.subarray(start2), zeros);
    return out;
  }
  function base58Encode(bytes) {
    let n2 = 0n;
    for (const b2 of bytes) n2 = n2 << 8n | BigInt(b2);
    let out = "";
    while (n2 > 0n) {
      out = ALPHABET[Number(n2 % 58n)] + out;
      n2 /= 58n;
    }
    for (const b2 of bytes) {
      if (b2 !== 0) break;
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
    let start2 = 33 - length;
    while (start2 < 33 && PUBKEY_SCRATCH[start2] === 0) start2++;
    return zeros + (33 - start2) === 32;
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
  function flashStatusError(detail, ms = 2500) {
    if (statusFlashTimer != null) clearTimeout(statusFlashTimer);
    paintStatus("error", detail);
    statusFlashTimer = setTimeout(() => paintStatus(statusBase.type, statusBase.text), ms);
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
  function versionLabel(prefix) {
    const manifest = extApi?.runtime?.getManifest?.();
    const version = manifest?.version_name || manifest?.version;
    return version ? `${prefix} · v${version}` : prefix;
  }
  function bindTablistKeys(tablist, getIds, getCurrentId, onSelect, focusId) {
    tablist.addEventListener("keydown", (e) => {
      const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      const ids = getIds();
      if (!ids.length) return;
      let next;
      if (e.key in keys) {
        const i = Math.max(0, ids.indexOf(getCurrentId()));
        next = ids[(i + keys[e.key] + ids.length) % ids.length];
      } else if (e.key === "Home") {
        next = ids[0];
      } else if (e.key === "End") {
        next = ids[ids.length - 1];
      } else {
        return;
      }
      e.preventDefault();
      onSelect(next);
      focusId?.(next);
    });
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
    const n2 = parseInt(hex.slice(1), 16);
    return [n2 >> 16, n2 >> 8 & 255, n2 & 255];
  }
  function toHex(rgb) {
    return "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function toLinear(c) {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }
  function mix(a, b2, weight) {
    const ca = toRgb(a), cb = toRgb(b2);
    return toHex(ca.map((c, i) => c * weight + cb[i] * (1 - weight)));
  }
  function hue(hex) {
    const [r, g, b2] = toRgb(hex).map((c) => c / 255);
    const max = Math.max(r, g, b2), min = Math.min(r, g, b2), d = max - min;
    if (d === 0) return 0;
    let h2;
    if (max === r) h2 = (g - b2) / d + (g < b2 ? 6 : 0);
    else if (max === g) h2 = (b2 - r) / d + 2;
    else h2 = (r - g) / d + 4;
    return Math.round(h2 * 600) / 10;
  }
  function luminance(hex) {
    const [r, g, b2] = toRgb(hex).map(toLinear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  }
  function contrast(a, b2) {
    const la = luminance(a), lb = luminance(b2);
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
    const [r, g, b2] = toRgb(hex).map(toLinear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b2);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b2);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b2);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    ];
  }
  function distance(a, b2) {
    const x = oklab(a), y = oklab(b2);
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
  var sameModifiers = (a, b2) => !!a.alt === !!b2.alt && !!a.ctrl === !!b2.ctrl && !!a.shift === !!b2.shift;
  function same(a, b2) {
    if (!a || !b2) return false;
    const sameKey = a.code && a.code === b2.code || a.keyChar && a.keyChar === b2.keyChar;
    return !!sameKey && sameModifiers(a, b2);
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
  function saveHotkeys(hotkeys) {
    const next = sanitizeHotkeys(hotkeys);
    return hotkeyStore.set(next).then(
      () => {
        state.hotkeys = next;
        return true;
      },
      (e) => {
        console.warn("[MetAgent] Could not save hotkeys:", e.message);
        return false;
      }
    );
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
  function saveWidgetCorner(corner) {
    applyWidgetCorner(corner);
    return cornerStore.set(state.widgetCorner).then(
      () => true,
      (e) => {
        console.warn("[MetAgent] Could not save the window position:", e.message);
        return false;
      }
    );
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

  // src/shared/inject.js
  async function scannerRunsIn(tabId) {
    if (tabId == null) return false;
    try {
      const res = await extApi.tabs.sendMessage(tabId, { type: MSG.PING });
      return !!res?.alive;
    } catch {
      return false;
    }
  }
  async function injectScanner(tabId) {
    if (tabId == null) return { ok: false, error: "No tab" };
    if (await scannerRunsIn(tabId)) return { ok: true, already: true };
    try {
      const { js = [] } = extApi.runtime.getManifest().content_scripts?.[0] || {};
      await extApi.scripting.executeScript({ target: { tabId }, files: js });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e?.message || "Could not start on this page" };
    }
  }

  // src/popup/mascot-poses.js
  var MASCOT_POSES = {
    idle: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 40 392 410" class="metagent-mascot" data-pose="idle" fill="none" role="img" aria-label="MetAgent mascot, idle">
  <style>
    svg .metagent-mascot-idle-all { animation: metagent-mascot-idle-bob 3.2s ease-in-out infinite; }
    svg .metagent-mascot-idle-eyes { transform-origin: 255.5px 224px; animation: metagent-mascot-idle-blink 4.6s infinite; }
    svg .metagent-mascot-idle-sig-l { transform-origin: 130px 219px; animation: metagent-mascot-idle-sig 1.8s ease-in-out infinite; }
    svg .metagent-mascot-idle-sig-r { transform-origin: 381px 219px; animation: metagent-mascot-idle-sig 1.8s ease-in-out infinite 0.9s; }
    @keyframes metagent-mascot-idle-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
    @keyframes metagent-mascot-idle-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.12); } }
    @keyframes metagent-mascot-idle-sig { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(1.12); } }
    @media (prefers-reduced-motion: reduce) { .metagent-mascot * { animation: none !important; } }
  </style>
  <defs>
    <linearGradient id="metagent-mascot-idle-grad" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="435"><stop offset="0" stop-color="#FC880B"/><stop offset="0.075" stop-color="#FC880B"/><stop offset="0.195" stop-color="#FB7E06"/><stop offset="0.373" stop-color="#F9672E"/><stop offset="0.608" stop-color="#DD339E"/><stop offset="0.848" stop-color="#D315E3"/><stop offset="0.928" stop-color="#C30FEF"/><stop offset="1" stop-color="#C30FEF"/></linearGradient>
    <linearGradient id="metagent-mascot-idle-shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.34"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
    <linearGradient id="metagent-mascot-idle-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.45" stop-color="#1A0630" stop-opacity="0"/><stop offset="1" stop-color="#1A0630" stop-opacity="0.38"/></linearGradient>
    <clipPath id="metagent-mascot-idle-window"><path d="M 187 440 L 187 400 A 68.5 75 0 0 1 324 400 L 324 440 Z"/></clipPath>
    <clipPath id="metagent-mascot-idle-helmet-clip"><path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z"/></clipPath>
    <clipPath id="metagent-mascot-idle-cape-clip"><path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z"/></clipPath>
    <!-- The body's outline: an arm's rim shows only where the arm lies on the body -->
    <clipPath id="metagent-mascot-idle-body-clip"><path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z"/><path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z"/><rect x="136" y="182" width="46" height="76" rx="24"/><rect x="329" y="182" width="46" height="76" rx="24"/></clipPath>
    <mask id="metagent-mascot-idle-head-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <g fill="#000000"><rect x="172" y="164" width="167" height="110" rx="52"/></g>
    </mask>
    <mask id="metagent-mascot-idle-cape-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <path d="M 187 440 L 187 400 A 68.5 75 0 0 1 324 400 L 324 440 Z" fill="#000000"/>
    </mask>
  </defs>
  <g>
  <g class="metagent-mascot-idle-all">
    <g mask="url(#metagent-mascot-idle-head-mask)">
      <g class="metagent-mascot-idle-antenna">
        <rect x="249" y="98" width="13" height="38" rx="6.5" fill="url(#metagent-mascot-idle-grad)"/>
        <circle class="metagent-mascot-idle-orb" cx="255.5" cy="88" r="22.5" fill="url(#metagent-mascot-idle-grad)"/>
        <circle cx="248" cy="80" r="6.5" fill="#FFFFFF" opacity="0.55"/>
      </g>
      <rect x="136" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-idle-grad)"/>
      <rect x="329" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-idle-grad)"/>
      <path d="M 150 198 L 150 242 M 361 198 L 361 242" stroke="#1A0630" stroke-opacity="0.28" stroke-width="5" stroke-linecap="round"/>
      <path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z" fill="url(#metagent-mascot-idle-grad)"/>
      <rect x="163" y="126" width="185" height="174" fill="url(#metagent-mascot-idle-shine)" clip-path="url(#metagent-mascot-idle-helmet-clip)"/>
      <path d="M 192 158 Q 208 140, 236 135" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="7" stroke-linecap="round" fill="none"/>
    </g>
    <path d="M 298 180 Q 318 184, 326 202" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="6" stroke-linecap="round" fill="none"/>
    <g><g mask="url(#metagent-mascot-idle-cape-mask)">
      <path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z" fill="url(#metagent-mascot-idle-grad)"/>
      <rect x="130" y="305" width="252" height="125" fill="url(#metagent-mascot-idle-shade)" clip-path="url(#metagent-mascot-idle-cape-clip)"/>
      <path d="M 176 336 Q 212 315, 255 313" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="6" stroke-linecap="round" fill="none"/>
    </g></g>
    <g class="metagent-mascot-idle-mark" clip-path="url(#metagent-mascot-idle-window)" fill="url(#metagent-mascot-idle-grad)" stroke="url(#metagent-mascot-idle-grad)" stroke-width="4" stroke-linejoin="round"><path d="M 243.1 334.8 A 40 40 0 0 1 268.2 330.5 L 214.8 372 Z"/><path d="M 274.5 332 A 40 40 0 0 1 288.8 340.3 L 215.4 400.2 Z"/><path d="M 292.6 344.3 A 40 40 0 0 1 300.4 358.8 L 228.1 417.6 Z"/><path d="M 301.7 365.2 A 40 40 0 0 1 296.6 390.2 L 251.8 423.3 Z"/></g><g class="metagent-mascot-idle-eyes" stroke="url(#metagent-mascot-idle-grad)" stroke-width="13" stroke-linecap="round" fill="none"><path d="M 195 228 A 20 21 0 0 1 235 228"/><path d="M 276 228 A 20 21 0 0 1 316 228"/></g><g class="metagent-mascot-idle-sig metagent-mascot-idle-sig-l" stroke="url(#metagent-mascot-idle-grad)" stroke-width="13" stroke-linecap="round"><line x1="102" y1="178" x2="122" y2="194"/><line x1="85" y1="219" x2="112" y2="219"/><line x1="122" y1="244" x2="101" y2="260"/></g><g class="metagent-mascot-idle-sig metagent-mascot-idle-sig-r" stroke="url(#metagent-mascot-idle-grad)" stroke-width="13" stroke-linecap="round"><line x1="409" y1="178" x2="389" y2="194"/><line x1="426" y1="219" x2="399" y2="219"/><line x1="389" y1="244" x2="410" y2="260"/></g>
  </g>
  </g>
</svg>`,
    wave: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 40 392 410" class="metagent-mascot" data-pose="wave" fill="none" role="img" aria-label="MetAgent mascot, waving">
  <style>
    svg .metagent-mascot-wave-all { animation: metagent-mascot-wave-bob 3.2s ease-in-out infinite; }
    svg .metagent-mascot-wave-eyes { transform-origin: 255.5px 224px; animation: metagent-mascot-wave-blink 4.6s infinite; }
    svg .metagent-mascot-wave-sig-l { transform-origin: 130px 219px; animation: metagent-mascot-wave-sig 1.8s ease-in-out infinite; }
    svg .metagent-mascot-wave-sig-r { transform-origin: 381px 219px; animation: metagent-mascot-wave-sig 1.8s ease-in-out infinite 0.9s; }
    @keyframes metagent-mascot-wave-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
    @keyframes metagent-mascot-wave-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.12); } }
    @keyframes metagent-mascot-wave-sig { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(1.12); } }
    svg .metagent-mascot-wave-wave { transform-origin: 343px 356px; animation: metagent-mascot-wave-wave 2s ease-in-out infinite; }
    svg .metagent-mascot-wave-marks { animation: metagent-mascot-wave-marks 1s ease-in-out infinite alternate; }
    @keyframes metagent-mascot-wave-wave { 0%, 100% { transform: rotate(-12deg); } 50% { transform: rotate(14deg); } }
    @keyframes metagent-mascot-wave-marks { from { opacity: 0.35; } to { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { .metagent-mascot * { animation: none !important; } }
  </style>
  <defs>
    <linearGradient id="metagent-mascot-wave-grad" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="435"><stop offset="0" stop-color="#FC880B"/><stop offset="0.075" stop-color="#FC880B"/><stop offset="0.195" stop-color="#FB7E06"/><stop offset="0.373" stop-color="#F9672E"/><stop offset="0.608" stop-color="#DD339E"/><stop offset="0.848" stop-color="#D315E3"/><stop offset="0.928" stop-color="#C30FEF"/><stop offset="1" stop-color="#C30FEF"/></linearGradient>
    <linearGradient id="metagent-mascot-wave-shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.34"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
    <linearGradient id="metagent-mascot-wave-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.45" stop-color="#1A0630" stop-opacity="0"/><stop offset="1" stop-color="#1A0630" stop-opacity="0.38"/></linearGradient>
    <clipPath id="metagent-mascot-wave-window"><path d="M 187 440 L 187 400 A 68.5 75 0 0 1 324 400 L 324 440 Z"/></clipPath>
    <clipPath id="metagent-mascot-wave-helmet-clip"><path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z"/></clipPath>
    <clipPath id="metagent-mascot-wave-cape-clip"><path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z"/></clipPath>
    <!-- The body's outline: an arm's rim shows only where the arm lies on the body -->
    <clipPath id="metagent-mascot-wave-body-clip"><path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z"/><path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z"/><rect x="136" y="182" width="46" height="76" rx="24"/><rect x="329" y="182" width="46" height="76" rx="24"/></clipPath>
    <mask id="metagent-mascot-wave-head-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <g fill="#000000"><rect x="172" y="164" width="167" height="110" rx="52"/></g>
    </mask>
    <mask id="metagent-mascot-wave-cape-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <path d="M 187 440 L 187 400 A 68.5 75 0 0 1 324 400 L 324 440 Z" fill="#000000"/>
    </mask>
  </defs>
  <g>
  <g class="metagent-mascot-wave-all">
    <g mask="url(#metagent-mascot-wave-head-mask)">
      <g class="metagent-mascot-wave-antenna">
        <rect x="249" y="98" width="13" height="38" rx="6.5" fill="url(#metagent-mascot-wave-grad)"/>
        <circle class="metagent-mascot-wave-orb" cx="255.5" cy="88" r="22.5" fill="url(#metagent-mascot-wave-grad)"/>
        <circle cx="248" cy="80" r="6.5" fill="#FFFFFF" opacity="0.55"/>
      </g>
      <rect x="136" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-wave-grad)"/>
      <rect x="329" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-wave-grad)"/>
      <path d="M 150 198 L 150 242 M 361 198 L 361 242" stroke="#1A0630" stroke-opacity="0.28" stroke-width="5" stroke-linecap="round"/>
      <path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z" fill="url(#metagent-mascot-wave-grad)"/>
      <rect x="163" y="126" width="185" height="174" fill="url(#metagent-mascot-wave-shine)" clip-path="url(#metagent-mascot-wave-helmet-clip)"/>
      <path d="M 192 158 Q 208 140, 236 135" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="7" stroke-linecap="round" fill="none"/>
    </g>
    <path d="M 298 180 Q 318 184, 326 202" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="6" stroke-linecap="round" fill="none"/>
    <g><g mask="url(#metagent-mascot-wave-cape-mask)">
      <path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z" fill="url(#metagent-mascot-wave-grad)"/>
      <rect x="130" y="305" width="252" height="125" fill="url(#metagent-mascot-wave-shade)" clip-path="url(#metagent-mascot-wave-cape-clip)"/>
      <path d="M 176 336 Q 212 315, 255 313" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="6" stroke-linecap="round" fill="none"/>
    </g></g>
    <g class="metagent-mascot-wave-mark" clip-path="url(#metagent-mascot-wave-window)" fill="url(#metagent-mascot-wave-grad)" stroke="url(#metagent-mascot-wave-grad)" stroke-width="4" stroke-linejoin="round"><path d="M 243.1 334.8 A 40 40 0 0 1 268.2 330.5 L 214.8 372 Z"/><path d="M 274.5 332 A 40 40 0 0 1 288.8 340.3 L 215.4 400.2 Z"/><path d="M 292.6 344.3 A 40 40 0 0 1 300.4 358.8 L 228.1 417.6 Z"/><path d="M 301.7 365.2 A 40 40 0 0 1 296.6 390.2 L 251.8 423.3 Z"/></g><g class="metagent-mascot-wave-eyes" stroke="url(#metagent-mascot-wave-grad)" stroke-width="13" stroke-linecap="round" fill="none"><path d="M 195 228 A 20 21 0 0 1 235 228"/><path d="M 276 228 A 20 21 0 0 1 316 228"/></g><g class="metagent-mascot-wave-sig metagent-mascot-wave-sig-l" stroke="url(#metagent-mascot-wave-grad)" stroke-width="13" stroke-linecap="round"><line x1="102" y1="178" x2="122" y2="194"/><line x1="85" y1="219" x2="112" y2="219"/><line x1="122" y1="244" x2="101" y2="260"/></g>
    <g clip-path="url(#metagent-mascot-wave-body-clip)"><g class="metagent-mascot-wave-wave">
      <line x1="363.3" y1="317.8" x2="388.1" y2="271.2" stroke="#3A0758" stroke-opacity="0.55" stroke-width="35" stroke-linecap="round"/>
      <circle cx="388.1" cy="271.2" r="23.5" fill="#3A0758" fill-opacity="0.55"/>
    </g></g>
    <g class="metagent-mascot-wave-wave">
      <defs><linearGradient id="metagent-mascot-wave-arm-metagent-mascot-wave-wave-R" gradientUnits="userSpaceOnUse" x1="343" y1="356" x2="388.1" y2="271.2">
        <stop offset="0" stop-color="#D51CD2"/><stop offset="1" stop-color="#B712D6"/></linearGradient></defs>
      <line x1="343" y1="356" x2="388.1" y2="271.2" stroke="url(#metagent-mascot-wave-arm-metagent-mascot-wave-wave-R)" stroke-width="28" stroke-linecap="round"/>
      <line x1="350.2" y1="329.4" x2="369.1" y2="293.7" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="5" stroke-linecap="round"/>
      <circle cx="388.1" cy="271.2" r="20" fill="#B712D6"/>
      <circle cx="382.1" cy="264.2" r="5" fill="#FFFFFF" opacity="0.5"/>
      <g class="metagent-mascot-wave-marks" stroke="#D51CD2" stroke-width="8" stroke-linecap="round" fill="none"><path d="M 398 236.6 A 36 36 0 0 1 423.6 264.9"/><path d="M 402.4 221.2 A 52 52 0 0 1 439.3 262.2"/></g>
    </g>
    <defs>
      <radialGradient id="metagent-mascot-wave-root-fade-R" gradientUnits="userSpaceOnUse" cx="343" cy="356" r="32">
        <stop offset="0.45" stop-color="#FFFFFF"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
      <mask id="metagent-mascot-wave-root-R" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
        <circle cx="343" cy="356" r="32" fill="url(#metagent-mascot-wave-root-fade-R)"/></mask>
    </defs>
    <g mask="url(#metagent-mascot-wave-root-R)"><g mask="url(#metagent-mascot-wave-cape-mask)">
      <path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z" fill="url(#metagent-mascot-wave-grad)"/>
      <rect x="130" y="305" width="252" height="125" fill="url(#metagent-mascot-wave-shade)" clip-path="url(#metagent-mascot-wave-cape-clip)"/>
      
    </g></g>
  </g>
  </g>
</svg>`,
    think: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 40 392 410" class="metagent-mascot" data-pose="think" fill="none" role="img" aria-label="MetAgent mascot, thinking">
  <style>
    svg .metagent-mascot-think-all { animation: metagent-mascot-think-bob 3.2s ease-in-out infinite; }
    svg .metagent-mascot-think-eyes { transform-origin: 255.5px 224px; animation: metagent-mascot-think-blink 4.6s infinite; }
    svg .metagent-mascot-think-sig-l { transform-origin: 130px 219px; animation: metagent-mascot-think-sig 1.8s ease-in-out infinite; }
    svg .metagent-mascot-think-sig-r { transform-origin: 381px 219px; animation: metagent-mascot-think-sig 1.8s ease-in-out infinite 0.9s; }
    @keyframes metagent-mascot-think-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
    @keyframes metagent-mascot-think-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.12); } }
    @keyframes metagent-mascot-think-sig { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(1.12); } }
    svg .metagent-mascot-think-all { animation-duration: 4.4s; }
    svg .metagent-mascot-think-dot { transform-box: fill-box; transform-origin: center; animation: metagent-mascot-think-think 2.4s ease-in-out infinite both; }
    svg .metagent-mascot-think-dot2 { animation-delay: 0.3s; } svg .metagent-mascot-think-dot3 { animation-delay: 0.6s; }
    svg .metagent-mascot-think-look { animation: metagent-mascot-think-ponder 4.4s ease-in-out infinite; }
    svg .metagent-mascot-think-chin { transform-origin: 168px 356px; animation: metagent-mascot-think-tap 2.2s ease-in-out infinite; }
    @keyframes metagent-mascot-think-think { 0%, 15% { transform: scale(0); opacity: 0; } 35%, 75% { transform: scale(1); opacity: 1; } 95%, 100% { transform: scale(0.4); opacity: 0; } }
    @keyframes metagent-mascot-think-ponder { 0%, 100% { transform: translate(0, 0); } 30%, 45% { transform: translate(-18px, 0); } 65%, 85% { transform: translate(0, 0); } }
    @keyframes metagent-mascot-think-tap { 0%, 100% { transform: rotate(0); } 50% { transform: rotate(-7deg); } }
    @media (prefers-reduced-motion: reduce) { .metagent-mascot * { animation: none !important; } }
  </style>
  <defs>
    <linearGradient id="metagent-mascot-think-grad" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="435"><stop offset="0" stop-color="#FC880B"/><stop offset="0.075" stop-color="#FC880B"/><stop offset="0.195" stop-color="#FB7E06"/><stop offset="0.373" stop-color="#F9672E"/><stop offset="0.608" stop-color="#DD339E"/><stop offset="0.848" stop-color="#D315E3"/><stop offset="0.928" stop-color="#C30FEF"/><stop offset="1" stop-color="#C30FEF"/></linearGradient>
    <linearGradient id="metagent-mascot-think-shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.34"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
    <linearGradient id="metagent-mascot-think-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.45" stop-color="#1A0630" stop-opacity="0"/><stop offset="1" stop-color="#1A0630" stop-opacity="0.38"/></linearGradient>
    <clipPath id="metagent-mascot-think-window"><path d="M 187 440 L 187 400 A 68.5 75 0 0 1 324 400 L 324 440 Z"/></clipPath>
    <clipPath id="metagent-mascot-think-helmet-clip"><path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z"/></clipPath>
    <clipPath id="metagent-mascot-think-cape-clip"><path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z"/></clipPath>
    <!-- The body's outline: an arm's rim shows only where the arm lies on the body -->
    <clipPath id="metagent-mascot-think-body-clip"><path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z"/><path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z"/><rect x="136" y="182" width="46" height="76" rx="24"/><rect x="329" y="182" width="46" height="76" rx="24"/></clipPath>
    <mask id="metagent-mascot-think-head-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <g fill="#000000"><rect x="172" y="164" width="167" height="110" rx="52"/></g>
    </mask>
    <mask id="metagent-mascot-think-cape-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <path d="M 187 440 L 187 400 A 68.5 75 0 0 1 324 400 L 324 440 Z" fill="#000000"/>
    </mask>
  </defs>
  <g>
  <g class="metagent-mascot-think-all">
    <g mask="url(#metagent-mascot-think-head-mask)">
      <g class="metagent-mascot-think-antenna">
        <rect x="249" y="98" width="13" height="38" rx="6.5" fill="url(#metagent-mascot-think-grad)"/>
        <circle class="metagent-mascot-think-orb" cx="255.5" cy="88" r="22.5" fill="url(#metagent-mascot-think-grad)"/>
        <circle cx="248" cy="80" r="6.5" fill="#FFFFFF" opacity="0.55"/>
      </g>
      <rect x="136" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-think-grad)"/>
      <rect x="329" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-think-grad)"/>
      <path d="M 150 198 L 150 242 M 361 198 L 361 242" stroke="#1A0630" stroke-opacity="0.28" stroke-width="5" stroke-linecap="round"/>
      <path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z" fill="url(#metagent-mascot-think-grad)"/>
      <rect x="163" y="126" width="185" height="174" fill="url(#metagent-mascot-think-shine)" clip-path="url(#metagent-mascot-think-helmet-clip)"/>
      <path d="M 192 158 Q 208 140, 236 135" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="7" stroke-linecap="round" fill="none"/>
    </g>
    <path d="M 298 180 Q 318 184, 326 202" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="6" stroke-linecap="round" fill="none"/>
    <g><g mask="url(#metagent-mascot-think-cape-mask)">
      <path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z" fill="url(#metagent-mascot-think-grad)"/>
      <rect x="130" y="305" width="252" height="125" fill="url(#metagent-mascot-think-shade)" clip-path="url(#metagent-mascot-think-cape-clip)"/>
      <path d="M 176 336 Q 212 315, 255 313" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="6" stroke-linecap="round" fill="none"/>
    </g></g>
    <g class="metagent-mascot-think-mark" clip-path="url(#metagent-mascot-think-window)" fill="url(#metagent-mascot-think-grad)" stroke="url(#metagent-mascot-think-grad)" stroke-width="4" stroke-linejoin="round"><path d="M 243.1 334.8 A 40 40 0 0 1 268.2 330.5 L 214.8 372 Z"/><path d="M 274.5 332 A 40 40 0 0 1 288.8 340.3 L 215.4 400.2 Z"/><path d="M 292.6 344.3 A 40 40 0 0 1 300.4 358.8 L 228.1 417.6 Z"/><path d="M 301.7 365.2 A 40 40 0 0 1 296.6 390.2 L 251.8 423.3 Z"/></g><g class="metagent-mascot-think-eyes"><g class="metagent-mascot-think-look" fill="url(#metagent-mascot-think-grad)"><circle cx="229" cy="210" r="16"/><circle cx="310" cy="210" r="16"/></g><g fill="#FFFFFF" opacity="0.7"><circle cx="224" cy="204" r="4.5"/><circle cx="305" cy="204" r="4.5"/></g></g>
    <g clip-path="url(#metagent-mascot-think-body-clip)"><g class="metagent-mascot-think-chin">
      <line x1="197.5" y1="324.4" x2="233.5" y2="285.8" stroke="#3A0758" stroke-opacity="0.55" stroke-width="35" stroke-linecap="round"/>
      <circle cx="233.5" cy="285.8" r="23.5" fill="#3A0758" fill-opacity="0.55"/>
    </g></g>
    <g class="metagent-mascot-think-chin">
      <defs><linearGradient id="metagent-mascot-think-arm-metagent-mascot-think-chin-L" gradientUnits="userSpaceOnUse" x1="168" y1="356" x2="233.5" y2="285.8">
        <stop offset="0" stop-color="#D51CD2"/><stop offset="1" stop-color="#B712D6"/></linearGradient></defs>
      <line x1="168" y1="356" x2="233.5" y2="285.8" stroke="url(#metagent-mascot-think-arm-metagent-mascot-think-chin-L)" stroke-width="28" stroke-linecap="round"/>
      <line x1="181.8" y1="332.1" x2="209.3" y2="302.7" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="5" stroke-linecap="round"/>
      <circle cx="233.5" cy="285.8" r="20" fill="#B712D6"/>
      <circle cx="227.5" cy="278.8" r="5" fill="#FFFFFF" opacity="0.5"/>
    </g>
    <defs>
      <radialGradient id="metagent-mascot-think-root-fade-L" gradientUnits="userSpaceOnUse" cx="168" cy="356" r="32">
        <stop offset="0.45" stop-color="#FFFFFF"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
      <mask id="metagent-mascot-think-root-L" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
        <circle cx="168" cy="356" r="32" fill="url(#metagent-mascot-think-root-fade-L)"/></mask>
    </defs>
    <g mask="url(#metagent-mascot-think-root-L)"><g mask="url(#metagent-mascot-think-cape-mask)">
      <path d="M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z" fill="url(#metagent-mascot-think-grad)"/>
      <rect x="130" y="305" width="252" height="125" fill="url(#metagent-mascot-think-shade)" clip-path="url(#metagent-mascot-think-cape-clip)"/>
      
    </g></g>
    <g fill="url(#metagent-mascot-think-grad)"><circle class="metagent-mascot-think-dot metagent-mascot-think-dot1" cx="354" cy="118" r="9"/><circle class="metagent-mascot-think-dot metagent-mascot-think-dot2" cx="388" cy="86" r="14"/><circle class="metagent-mascot-think-dot metagent-mascot-think-dot3" cx="432" cy="48" r="20"/></g>
  </g>
  </g>
</svg>`
  };

  // src/popup/mascot.js
  var GREETING_MS = 4e3;
  var THINK_AFTER_MS = 300;
  function render(pose) {
    const doc = new DOMParser().parseFromString(MASCOT_POSES[pose], "image/svg+xml");
    return document.importNode(doc.documentElement, true);
  }
  function statsMascot() {
    const el = h("div", { class: "metagent-stats-mascot" });
    let shown = "";
    let greeting = true;
    let thinking = false;
    let load3 = 0;
    let thinkTimer = 0;
    function show() {
      const pose = thinking ? "think" : greeting ? "wave" : "idle";
      if (pose === shown) return;
      shown = pose;
      el.replaceChildren(render(pose));
    }
    setTimeout(() => {
      greeting = false;
      show();
    }, GREETING_MS);
    show();
    function loading() {
      const mine = ++load3;
      clearTimeout(thinkTimer);
      thinkTimer = setTimeout(() => {
        if (mine !== load3) return;
        thinking = true;
        show();
      }, THINK_AFTER_MS);
      return () => {
        if (mine !== load3) return;
        clearTimeout(thinkTimer);
        thinking = false;
        show();
      };
    }
    return { el, loading };
  }

  // src/popup/stats-view.js
  var PERIODS = [
    { id: "7d", label: "7 days", span: "this week" },
    { id: "30d", label: "30 days", span: "this month" },
    { id: "all", label: "All time", span: "so far" }
  ];
  var periodOf = (id) => PERIODS.find((p) => p.id === id) || PERIODS[0];
  var NUMBER = new Intl.NumberFormat("en-US");
  function formatDuration(sec) {
    const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
    if (s < 60) return `${s} s`;
    if (s < 3600) return `${Math.floor(s / 60)} min`;
    return `${NUMBER.format(Math.floor(s / 3600))} h ${Math.floor(s % 3600 / 60)} min`;
  }
  async function loadPeriod() {
    try {
      const got = await extStorage.get(KEYS.statsPeriod);
      return periodOf(got?.[KEYS.statsPeriod]).id;
    } catch {
      return PERIODS[0].id;
    }
  }
  function savePeriod(id) {
    extStorage.set({ [KEYS.statsPeriod]: id }).catch(() => {
    });
  }
  async function fetchStats(period) {
    try {
      const reply = await ask({ type: MSG.GET_STATS, period }, { timeoutMs: 4e3 });
      return reply?.success && reply.stats ? reply.stats : null;
    } catch {
      return null;
    }
  }
  function tile(label2, note = "") {
    const value = h("span", { class: "metagent-stats-value", text: "…" });
    const el = h(
      "div",
      { class: "metagent-stats-tile", role: "group", "aria-label": label2 },
      h("span", { class: "metagent-stats-label", text: label2 }),
      value,
      note ? h("span", { class: "metagent-stats-note", text: note }) : null
    );
    return { el, value };
  }
  function statsCard() {
    let period = PERIODS[0].id;
    let seq = 0;
    const bubble = h("p", { class: "metagent-stats-bubble", "aria-live": "polite", text: "Hi! Let's see what we did together." });
    const figure = statsMascot();
    const hero2 = h("div", { class: "metagent-stats-hero" }, figure.el, bubble);
    const radios = PERIODS.map((p) => h("button", {
      type: "button",
      role: "radio",
      class: "metagent-stats-period",
      "data-period": p.id,
      "aria-checked": "false",
      tabindex: "-1",
      text: p.label,
      onclick: () => select(p.id, true)
    }));
    const group = h("div", { class: "metagent-stats-periods", role: "radiogroup", "aria-label": "Period" }, radios);
    group.addEventListener("keydown", (e) => {
      const step2 = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      let next;
      if (step2) {
        const i = PERIODS.findIndex((p) => p.id === period);
        next = PERIODS[(i + step2 + PERIODS.length) % PERIODS.length].id;
      } else if (e.key === "Home") next = PERIODS[0].id;
      else if (e.key === "End") next = PERIODS[PERIODS.length - 1].id;
      else return;
      e.preventDefault();
      select(next, true);
    });
    const scans = tile("Tokens scanned");
    const opens = tile("Pools opened");
    const saved = tile("Time saved", "estimate");
    const scope = h("p", { class: "metagent-popup-hint metagent-stats-scope", hidden: true });
    const empty = h("p", {
      class: "metagent-popup-hint metagent-stats-empty",
      hidden: true,
      text: "Scan a token on any trading page and I'll start counting."
    });
    const card3 = h(
      "div",
      { class: "metagent-popup-card metagent-stats" },
      hero2,
      group,
      h("div", { class: "metagent-stats-tiles" }, scans.el, opens.el, saved.el),
      scope,
      empty
    );
    function select(id, focus) {
      period = periodOf(id).id;
      for (const r of radios) {
        const on = r.dataset.period === period;
        r.setAttribute("aria-checked", on ? "true" : "false");
        r.tabIndex = on ? 0 : -1;
        if (on && focus) r.focus();
      }
      if (focus) savePeriod(period);
      refresh();
    }
    async function refresh() {
      const mine = ++seq;
      const loaded = figure.loading();
      const stats = await fetchStats(period);
      loaded();
      if (mine !== seq) return;
      const span = periodOf(period).span;
      if (!stats) {
        for (const t of [scans, opens, saved]) t.value.textContent = "—";
        empty.hidden = true;
        scope.hidden = true;
        bubble.textContent = "I can't reach my counters right now. Try again in a moment.";
        return;
      }
      scans.value.textContent = NUMBER.format(stats.scans || 0);
      opens.value.textContent = NUMBER.format(stats.poolOpens || 0);
      saved.value.textContent = formatDuration(stats.timeSavedSec);
      scope.textContent = stats.scope === "account" ? "All your devices" : "This browser";
      scope.hidden = false;
      const none = !stats.scans && !stats.poolOpens;
      empty.hidden = !none;
      bubble.textContent = none ? "Hi! I'm your Meteora pool helper." : `About ${formatDuration(stats.timeSavedSec)} saved ${span}. Nice!`;
    }
    select(period, false);
    loadPeriod().then((id) => {
      if (id !== period) select(id, false);
    });
    return card3;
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
  function formatBaseFee(pct) {
    const num = roundBaseFee(pct);
    if (num == null) return "—";
    return `${num}%`;
  }
  function truncateAddr(addr) {
    if (!addr) return "";
    return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
  }

  // src/cards/wallet/format.js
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
  function formatDuration2(sec) {
    if (sec == null || !Number.isFinite(sec) || sec < 0) return "—";
    if (sec < 60) return `${Math.round(sec)}s`;
    const m = Math.floor(sec / 60);
    if (m < 60) return `${m}m`;
    const h2 = Math.floor(m / 60);
    if (h2 < 24) return m % 60 ? `${h2}h ${m % 60}m` : `${h2}h`;
    const d = Math.floor(h2 / 24);
    return h2 % 24 ? `${d}d ${h2 % 24}h` : `${d}d`;
  }
  var ago = (unix) => unix == null ? "—" : `${formatDuration2(Math.max(0, Date.now() / 1e3 - unix))} ago`;
  var rangePct = (v) => {
    const c = cleanZero(v);
    return c === 0 ? "0%" : `${c < 0 ? "−" : "+"}${Math.abs(c) >= 100 ? Math.abs(c).toFixed(0) : Math.abs(c).toFixed(1)}%`;
  };

  // src/cards/wallet/bins.js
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

  // src/popup/portfolio-store.js
  var MAX_WALLETS = 10;
  var NAME_MAX = 24;
  var groupOf = (g) => g === "tracker" ? "tracker" : "mine";
  var inGroup = (list, group) => list.filter((w) => w.group === group);
  var shortAddress = (a) => typeof a === "string" && a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : String(a || "");
  var walletLabel = (w) => w?.name ? w.name : shortAddress(w?.address);
  var cleanName = (name) => typeof name === "string" ? name.trim().slice(0, NAME_MAX) : "";
  function sanitizeWallets(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const w of raw) {
      const address = typeof w?.address === "string" ? w.address.trim() : "";
      const group = groupOf(w.group);
      if (!isPublicKey(address) || out.some((o) => o.address === address)) continue;
      if (inGroup(out, group).length >= MAX_WALLETS) continue;
      out.push({ address, name: cleanName(w.name), group });
    }
    return out;
  }
  function addWallet(list, address, name = "", group = "mine") {
    const a = typeof address === "string" ? address.trim() : "";
    if (!a) return { ok: false, error: "Enter a wallet address." };
    if (!isPublicKey(a)) return { ok: false, error: "That isn't a Solana wallet address." };
    const g = groupOf(group);
    const there = list.find((w) => w.address === a);
    if (there) return { ok: false, error: there.group === "tracker" ? "This wallet is already in your Tracker." : "This wallet is already in Your wallets." };
    if (inGroup(list, g).length >= MAX_WALLETS) {
      return { ok: false, error: g === "tracker" ? `You can track up to ${MAX_WALLETS} wallets. Remove one first.` : `You can add up to ${MAX_WALLETS} of your wallets. Remove one first.` };
    }
    const wallet = { address: a, name: cleanName(name), group: g };
    return { ok: true, list: [...list, wallet], wallet };
  }
  var removeWallet = (list, address) => list.filter((w) => w.address !== address);
  var selectedIn = (list, selected) => typeof selected === "string" && list.some((w) => w.address === selected) ? selected : "all";
  var n = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0;
  function portfolioTotals(positions) {
    let value = 0, pnl = 0, net = 0;
    for (const p of positions) {
      value += n(p.valueUsd);
      pnl += n(p.pnlUsd);
      net += n(p.depositUsd) - n(p.withdrawUsd);
    }
    return { value, pnl, pct: net > 0 ? pnl / net * 100 : null, mood: pnl < 0 ? "down" : "up" };
  }
  async function loadPortfolio() {
    try {
      const got = await extStorage.get([KEYS.portfolioWallets, KEYS.portfolioSelected]);
      const wallets = sanitizeWallets(got?.[KEYS.portfolioWallets]);
      return { wallets, selected: selectedIn(wallets, got?.[KEYS.portfolioSelected]) };
    } catch {
      return { wallets: [], selected: "all" };
    }
  }
  var saveWallets = (wallets) => extStorage.set({ [KEYS.portfolioWallets]: wallets });
  var saveSelected = (selected) => extStorage.set({ [KEYS.portfolioSelected]: selected }).catch(() => {
  });

  // src/popup/wallet-drawer.js
  var AVATAR_COLOURS = ["#FC880B", "#F9672E", "#DD339E", "#C30FEF", "#7C3AED", "#2563EB"];
  function avatarColour(address) {
    let n2 = 0;
    for (let i = 0; i < address.length; i++) n2 = n2 * 31 + address.charCodeAt(i) >>> 0;
    return AVATAR_COLOURS[n2 % AVATAR_COLOURS.length];
  }
  var initialOf = (w) => w.name ? [...w.name][0].toUpperCase() : w.address.slice(0, 1);
  function walletAvatar(w, size = 32) {
    if (!w) {
      return h("span", { class: "metagent-wd-avatar is-all", style: `--wd-size:${size}px`, "aria-hidden": "true" }, icon("bars", { size: Math.round(size * 0.5) }));
    }
    if (w.group === "tracker") {
      return h(
        "span",
        { class: "metagent-wd-avatar is-tracker", style: `--wd-size:${size}px;--wd-avatar:${avatarColour(w.address)}`, "aria-hidden": "true" },
        icon("eye", { size: Math.round(size * 0.5) })
      );
    }
    return h("span", { class: "metagent-wd-avatar", style: `--wd-size:${size}px;--wd-avatar:${avatarColour(w.address)}`, "aria-hidden": "true", text: initialOf(w) });
  }
  function createWalletDrawer(api) {
    const d = {
      el: (
        /** @type {HTMLElement | null} */
        null
      ),
      panel: (
        /** @type {HTMLElement | null} */
        null
      ),
      returnTo: (
        /** @type {HTMLElement | null} */
        null
      ),
      form: (
        /** @type {null | "mine" | "tracker"} */
        null
      ),
      formEl: (
        /** @type {HTMLElement | null} */
        null
      ),
      // kept while open, so a repaint (a wallet's data landing) keeps what was typed
      editing: false
    };
    const isOpen = () => !!d.el;
    function open(form = null, returnTo = null) {
      d.returnTo = returnTo || /** @type {HTMLElement | null} */
      document.activeElement;
      if (form !== d.form) d.formEl = null;
      d.form = form;
      d.editing = false;
      if (!d.el) {
        const backdrop = h("div", { class: "metagent-wd-backdrop", onclick: () => close() });
        const panel2 = h("div", { id: "metagent-wallet-drawer", class: "metagent-wd", role: "dialog", "aria-modal": "true", "aria-label": "Wallets" });
        panel2.addEventListener("keydown", trapTab);
        d.panel = panel2;
        const layer = h("div", { class: "metagent-wd-layer" }, backdrop, panel2);
        d.el = layer;
        api.root().append(layer);
        requestAnimationFrame(() => layer.classList.add("is-open"));
        api.changed?.();
      }
      paint2();
      focusFirst();
    }
    function close() {
      if (!d.el) return;
      d.el.remove();
      d.el = null;
      d.panel = null;
      d.form = null;
      d.formEl = null;
      api.changed?.();
      const back3 = d.returnTo;
      d.returnTo = null;
      if (back3?.isConnected) back3.focus();
      else $("metagent-portfolio-wallets")?.focus();
    }
    function trapTab(e) {
      if (e.key !== "Tab" || !d.panel) return;
      const items = [...d.panel.querySelectorAll("button, input, [href], [tabindex]:not([tabindex='-1'])")].filter((el) => !/** @type {any} */
      el.disabled && /** @type {HTMLElement} */
      el.offsetParent !== null);
      if (!items.length) return;
      const first = (
        /** @type {HTMLElement} */
        items[0]
      );
      const last = (
        /** @type {HTMLElement} */
        items[items.length - 1]
      );
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    function focusFirst() {
      if (!d.panel) return;
      const target = d.form ? d.panel.querySelector("#metagent-wd-address") : d.panel.querySelector('[aria-current="true"]') || d.panel.querySelector(".metagent-wd-row");
      (target || d.panel.querySelector("button"))?.focus();
    }
    function valueText(v) {
      return v == null ? "—" : formatUSD(v);
    }
    function row2(w, s) {
      const label2 = walletLabel(w);
      const current = s.selected === w.address;
      const tracked = w.group === "tracker";
      const pick = h(
        "button",
        {
          type: "button",
          class: "metagent-wd-row",
          "aria-current": current ? "true" : null,
          "aria-label": `${label2}${tracked ? ", tracked" : ""}, ${shortAddress(w.address)}, ${valueText(s.valueOf(w.address))}`,
          onclick: () => {
            api.select(w.address);
            close();
          }
        },
        walletAvatar(w),
        h(
          "span",
          { class: "metagent-wd-row-text" },
          h(
            "span",
            { class: "metagent-wd-row-name" },
            label2,
            tracked ? h("span", { class: "metagent-wd-tag", text: "Tracking" }) : null
          ),
          h("span", { class: "metagent-wd-row-addr", text: shortAddress(w.address) })
        ),
        h("span", { class: "metagent-wd-row-value", text: valueText(s.valueOf(w.address)) })
      );
      return h(
        "li",
        { class: "metagent-wd-item" },
        pick,
        d.editing ? h("button", {
          type: "button",
          class: "metagent-wd-remove",
          "aria-label": `Remove ${label2}`,
          title: "Remove",
          onclick: async () => {
            await api.remove(w.address);
            paint2();
            (d.panel?.querySelector(".metagent-wd-remove") || d.panel?.querySelector("#metagent-wd-edit"))?.focus();
          }
        }, icon("trash", { size: 15 })) : null
      );
    }
    function allRow(s) {
      const current = s.selected === "all";
      return h(
        "li",
        { class: "metagent-wd-item" },
        h(
          "button",
          {
            type: "button",
            class: "metagent-wd-row",
            "aria-current": current ? "true" : null,
            "aria-label": `All my wallets, ${valueText(s.allValue)}`,
            onclick: () => {
              api.select("all");
              close();
            }
          },
          walletAvatar(null),
          h(
            "span",
            { class: "metagent-wd-row-text" },
            h("span", { class: "metagent-wd-row-name", text: "All my wallets" }),
            h("span", { class: "metagent-wd-row-addr", text: `${inGroup(s.wallets, "mine").length} combined` })
          ),
          h("span", { class: "metagent-wd-row-value", text: valueText(s.allValue) })
        )
      );
    }
    function section(id, title, note, items, empty) {
      return h(
        "section",
        { class: "metagent-wd-section", "aria-labelledby": id },
        h(
          "div",
          { class: "metagent-wd-section-head" },
          h("h2", { id, class: "metagent-wd-section-title", text: title }),
          h("span", { class: "metagent-wd-section-note", text: note })
        ),
        items.length ? h("ul", { class: "metagent-wd-list", "aria-labelledby": id }, ...items) : h("p", { class: "metagent-wd-empty", text: empty })
      );
    }
    function listView(s) {
      const mine = inGroup(s.wallets, "mine");
      const tracked = inGroup(s.wallets, "tracker");
      return [
        section(
          "metagent-wd-mine",
          "Your wallets",
          `${mine.length}/10`,
          mine.length ? [allRow(s), ...mine.map((w) => row2(w, s))] : [],
          "Add a wallet you own to see its open LP positions."
        ),
        section(
          "metagent-wd-tracker",
          "Tracker",
          `${tracked.length}/10`,
          tracked.map((w) => row2(w, s)),
          "Follow any wallet's open LP positions, view-only."
        ),
        h(
          "div",
          { class: "metagent-wd-actions" },
          h(
            "button",
            { type: "button", class: "metagent-wd-btn is-ink", onclick: () => showForm("mine") },
            icon("plusCircle", { size: 16 }),
            h("span", { text: "Add my wallet" })
          ),
          h(
            "button",
            { type: "button", class: "metagent-wd-btn is-line", onclick: () => showForm("tracker") },
            icon("eye", { size: 16 }),
            h("span", { text: "Track a wallet" })
          )
        )
      ];
    }
    function formView() {
      const group = d.form || "mine";
      const address = h("input", { id: "metagent-wd-address", class: "metagent-wd-input", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "Solana address" });
      const name = h("input", { id: "metagent-wd-name", class: "metagent-wd-input", type: "text", autocomplete: "off", maxlength: String(NAME_MAX), placeholder: group === "tracker" ? "e.g. Whale 1" : "e.g. Main" });
      const error = h("p", { class: "metagent-wd-error", role: "alert" });
      const save2 = h("button", { type: "submit", class: "metagent-wd-btn is-ink", text: "Save wallet" });
      const form = h(
        "form",
        { class: "metagent-wd-form", novalidate: "true", "aria-labelledby": "metagent-wd-form-title" },
        h("p", { class: "metagent-wd-kicker", text: group === "tracker" ? "Tracker" : "Your wallets" }),
        h("h2", { id: "metagent-wd-form-title", class: "metagent-wd-form-title", text: group === "tracker" ? "Track a wallet" : "Add my wallet" }),
        h("p", { class: "metagent-wd-form-note", text: group === "tracker" ? "View-only: MetAgent reads its open positions from Meteora. Nothing is signed." : "Only the public address. MetAgent never asks for a key or recovery phrase." }),
        h("label", { class: "metagent-wd-label", for: "metagent-wd-address", text: "Wallet address" }),
        address,
        h("label", { class: "metagent-wd-label", for: "metagent-wd-name", text: "Name (optional)" }),
        name,
        error,
        h(
          "div",
          { class: "metagent-wd-form-actions" },
          h("button", { type: "button", class: "metagent-wd-btn is-line", text: "Cancel", onclick: () => showForm(null) }),
          save2
        )
      );
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        save2.disabled = true;
        const res = await api.add(group, address.value, name.value);
        save2.disabled = false;
        if (!res.ok) {
          error.textContent = res.error || "Couldn't save the wallet.";
          address.focus();
          return;
        }
        close();
      });
      return [form];
    }
    function showForm(group) {
      d.form = group;
      d.formEl = null;
      paint2();
      focusFirst();
    }
    function paint2() {
      if (!d.panel) return;
      const s = api.state();
      const head = h(
        "div",
        { class: "metagent-wd-head" },
        h("p", { class: "metagent-wd-title", text: "Wallets" }),
        d.form ? null : h("button", {
          type: "button",
          id: "metagent-wd-edit",
          class: "metagent-wd-text-btn",
          "aria-pressed": d.editing ? "true" : "false",
          text: "Edit",
          onclick: () => {
            d.editing = !d.editing;
            paint2();
            $("metagent-wd-edit")?.focus();
          }
        }),
        h("button", { type: "button", class: "metagent-wd-close", "aria-label": "Close", onclick: () => close() }, icon("close", { size: 12 }))
      );
      if (d.form && !d.formEl) d.formEl = formView()[0];
      const body = h("div", { class: "metagent-wd-body" }, ...d.form && d.formEl ? [d.formEl] : listView(s));
      d.panel.replaceChildren(head, body);
    }
    return { open, close, isOpen, paint: paint2 };
  }

  // src/popup/portfolio-view.js
  var PANEL_ID = "metagent-popup-panel-portfolio";
  var MAX_PAGES = 10;
  var UNSETTLED_TRIES = 3;
  var OPEN_FILTER = Object.freeze({ token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false });
  var view = {
    wallets: (
      /** @type {import("./portfolio-store.js").Wallet[]} */
      []
    ),
    selected: "all",
    /** address → { positions, error, done, token }: kept for the popup's life, so the drawer can show values */
    data: /* @__PURE__ */ new Map()
  };
  async function readWallet(address, fresh) {
    const positions = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      let reply = (
        /** @type {any} */
        null
      );
      for (let tries = 0; tries < UNSETTLED_TRIES; tries++) {
        reply = await ask(
          { type: MSG.FETCH_WALLET_LP, wallet: address, page, filter: OPEN_FILTER, fresh: fresh && page === 1 && tries === 0, readOn: false },
          { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }
        );
        if (!reply?.success) throw new Error(reply?.error || "No answer from MetAgent's background");
        if (reply.settled !== false) break;
        await sleep(Math.min(Math.max(reply.waitMs || 0, 800), 5e3));
      }
      positions.push(...(reply.positions || []).filter((p) => p?.status === "open"));
      if (!reply.hasMore) break;
    }
    return positions;
  }
  function loadWallets(wallets, fresh = false) {
    for (const w of wallets) {
      const had = view.data.get(w.address);
      if (had && !fresh && (had.done ? !had.error : true)) continue;
      const token = {};
      view.data.set(w.address, { positions: had?.positions || [], error: "", done: false, token });
      readWallet(w.address, fresh).then(
        (positions) => ({ positions, error: "", done: true, token }),
        (err) => ({ positions: [], error: err?.message || "Couldn't load", done: true, token })
      ).then((entry) => {
        if (view.data.get(w.address)?.token !== token) return;
        view.data.set(w.address, entry);
        paint();
        drawer.paint();
      });
    }
    paint();
  }
  var load = (fresh = false) => loadWallets(shownWallets(), fresh);
  var shownWallets = () => view.selected === "all" ? inGroup(view.wallets, "mine") : view.wallets.filter((w) => w.address === view.selected);
  var valueOf = (address) => {
    const e = view.data.get(address);
    return e?.done && !e.error ? portfolioTotals(e.positions).value : null;
  };
  var drawer = createWalletDrawer({
    root: () => (
      /** @type {HTMLElement} */
      $("metagent-popup") || document.body
    ),
    state: () => {
      const mine = inGroup(view.wallets, "mine");
      const values = mine.map((w) => valueOf(w.address));
      return {
        wallets: view.wallets,
        selected: view.selected,
        valueOf,
        allValue: mine.length && values.every((v) => v != null) ? values.reduce((a, b2) => a + (b2 ?? 0), 0) : null
      };
    },
    select: (selected) => {
      view.selected = selectedIn(view.wallets, selected);
      saveSelected(view.selected);
      load();
    },
    add: async (group, address, name) => {
      const res = addWallet(view.wallets, address, name, group);
      if (!res.ok || !res.list || !res.wallet) return { ok: false, error: res.error };
      try {
        await saveWallets(res.list);
      } catch {
        return { ok: false, error: "Couldn't save the wallet. Try again." };
      }
      view.wallets = res.list;
      view.selected = res.wallet.address;
      saveSelected(view.selected);
      load();
      return { ok: true };
    },
    remove: async (address) => {
      const list = removeWallet(view.wallets, address);
      try {
        await saveWallets(list);
      } catch {
        return;
      }
      view.wallets = list;
      view.data.delete(address);
      const selected = selectedIn(list, view.selected);
      if (selected !== view.selected) {
        view.selected = selected;
        saveSelected(selected);
      }
      load();
    },
    // Opened: the drawer shows each wallet's value, so load the ones not read yet. Closed: repaint the button.
    changed: () => drawer.isOpen() ? loadWallets(view.wallets) : paint()
  });
  function statusOf(p) {
    if (p.inRange === true) return { key: "in", text: "In range" };
    if (p.inRange === false) return { key: "out", text: "Out of range" };
    return { key: "open", text: "Open" };
  }
  function card(p, walletName) {
    const status = statusOf(p);
    const cls = pnlClass(p.pnlUsd, "usd");
    const pct = signedPct(p.pnlPct);
    const range = p.type === "DLMM" ? h("div", { class: "metagent-portfolio-range" }) : null;
    if (range) setHtml(range, rangeHtml(p, null));
    const pool = p.type === "DLMM" ? `bin ${p.binStep ?? "—"} · ${formatBaseFee(p.baseFeePct)}` : "";
    return h(
      "li",
      { class: "metagent-portfolio-row" },
      h(
        "article",
        { class: "metagent-portfolio-card", "aria-label": `${p.name}, ${p.type}` },
        h(
          "div",
          { class: "metagent-portfolio-line metagent-portfolio-line-top" },
          h("span", { class: "metagent-portfolio-pair", text: p.name }),
          h("span", { class: `metagent-portfolio-badge is-${p.type === "DLMM" ? "dlmm" : "damm"}`, text: p.type }),
          h(
            "span",
            { class: "metagent-portfolio-value" },
            h("span", { class: "metagent-sr-only", text: "Value " }),
            formatUSD(p.valueUsd)
          )
        ),
        h(
          "div",
          { class: "metagent-portfolio-line" },
          h(
            "span",
            { class: `metagent-portfolio-status is-${status.key}` },
            h("span", { class: "metagent-portfolio-status-dot", "aria-hidden": "true" }),
            status.text
          ),
          h(
            "span",
            { class: `metagent-portfolio-pnl-line ${cls}` },
            h("span", { class: "metagent-sr-only", text: "PnL " }),
            signed(p.pnlUsd, "usd"),
            pct ? h("span", { class: "metagent-portfolio-pct", text: pct }) : null
          )
        ),
        range,
        h(
          "div",
          { class: "metagent-portfolio-line metagent-portfolio-facts" },
          h("span", { text: [`Fees ${formatUSD(p.feesUsd)}`, pool].filter(Boolean).join(" · ") }),
          walletName ? h("span", { class: "metagent-portfolio-wallet", text: walletName }) : null
        ),
        h(
          "div",
          { class: "metagent-portfolio-line metagent-portfolio-foot" },
          h("span", { class: "metagent-portfolio-ago", text: `Opened ${ago(p.createdAt)}` }),
          h("a", { class: "metagent-portfolio-link", href: p.meteoraUrl, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open ${p.name} on Meteora`, text: "Meteora ↗" })
        )
      )
    );
  }
  var skeletons = () => [0, 1, 2].map(() => h(
    "li",
    { class: "metagent-portfolio-row", "aria-hidden": "true" },
    h(
      "div",
      { class: "metagent-portfolio-card is-skeleton" },
      h("span", { class: "metagent-portfolio-skel is-wide" }),
      h("span", { class: "metagent-portfolio-skel" }),
      h("span", { class: "metagent-portfolio-skel is-short" })
    )
  ));
  function currentWallet() {
    return view.selected === "all" ? null : view.wallets.find((w) => w.address === view.selected) || null;
  }
  function toolbar() {
    const w = currentWallet();
    const name = w ? walletLabel(w) : "All my wallets";
    const walletBtn = h(
      "button",
      {
        type: "button",
        id: "metagent-portfolio-wallets",
        class: "metagent-portfolio-wallet-btn",
        "aria-haspopup": "dialog",
        "aria-expanded": drawer.isOpen() ? "true" : "false",
        "aria-label": `Wallets: ${name}`,
        onclick: (e) => drawer.open(null, e.currentTarget)
      },
      walletAvatar(w, 26),
      h("span", { class: "metagent-portfolio-wallet-btn-name", text: name }),
      w?.group === "tracker" ? h("span", { class: "metagent-portfolio-wallet-btn-tag", text: "Tracking" }) : null,
      h("span", { class: "metagent-portfolio-wallet-btn-chev", "aria-hidden": "true" }, icon("chevronRight", { size: 14 }))
    );
    return h(
      "div",
      { class: "metagent-portfolio-toolbar" },
      walletBtn,
      h("span", { class: "metagent-portfolio-toolbar-gap" }),
      shownWallets().length ? h(
        "button",
        { type: "button", id: "metagent-portfolio-refresh", class: "metagent-portfolio-icon-btn", "aria-label": "Refresh", title: "Refresh", onclick: () => load(true) },
        icon("refresh", { size: 16 })
      ) : null
    );
  }
  function hero(totals, loading) {
    const pctText = totals.pct == null ? "—" : signedPct(totals.pct) || "0.00%";
    return h(
      "div",
      { class: "metagent-portfolio-hero" },
      toolbar(),
      h("p", { class: "metagent-portfolio-label", id: "metagent-portfolio-total-label", text: "Total value" }),
      h(
        "p",
        { id: "metagent-portfolio-total", class: "metagent-portfolio-total", "aria-labelledby": "metagent-portfolio-total-label", "aria-busy": loading ? "true" : "false" },
        formatUSD(totals.value)
      ),
      h(
        "p",
        { id: "metagent-portfolio-pnl", class: `metagent-portfolio-pnl ${pnlClass(totals.pnl, "usd")}` },
        h("span", { class: "metagent-portfolio-pnl-label", text: "PnL" }),
        h("span", { class: "metagent-portfolio-pnl-value", text: signed(totals.pnl, "usd") }),
        h("span", { class: "metagent-portfolio-pnl-pct", text: pctText })
      )
    );
  }
  function emptyState(title, text, ...actions) {
    return h(
      "div",
      { class: "metagent-portfolio-empty" },
      h("p", { class: "metagent-portfolio-empty-title", text: title }),
      text ? h("p", { class: "metagent-portfolio-empty-text", text }) : null,
      actions.length ? h("div", { class: "metagent-portfolio-empty-actions" }, ...actions) : null
    );
  }
  function paint() {
    const panel2 = $(PANEL_ID);
    if (!panel2) return;
    const shown = shownWallets();
    const entries = shown.map((w) => ({ wallet: w, entry: view.data.get(w.address) }));
    const loading = entries.some((e) => !e.entry?.done);
    const named = view.selected === "all" && shown.length > 1;
    const items = entries.flatMap(({ wallet, entry }) => (entry?.positions || []).map((p) => ({ p, wallet }))).sort((a, b2) => (b2.p.valueUsd ?? 0) - (a.p.valueUsd ?? 0));
    const totals = portfolioTotals(entries.every((e) => e.entry?.done) || items.length ? items.map((i) => i.p) : []);
    panel2.dataset.mood = totals.mood;
    const body = h("div", { class: "metagent-portfolio-body" });
    if (!shown.length) {
      const openOn = (group) => (e) => drawer.open(group, e.currentTarget);
      body.append(emptyState(
        "Watch your LP positions",
        inGroup(view.wallets, "tracker").length ? "Add a wallet you own to see your open Meteora positions, or pick a tracked wallet from the wallet list." : "Add your Solana wallet, or track anyone's, to see open Meteora DLMM and DAMM v2 positions here. Wallets stay in this browser.",
        h("button", { type: "button", id: "metagent-portfolio-add-first", class: "metagent-portfolio-btn is-primary", text: "Add my wallet", onclick: openOn("mine") }),
        h("button", { type: "button", id: "metagent-portfolio-track-first", class: "metagent-portfolio-btn", text: "Track a wallet", onclick: openOn("tracker") })
      ));
    } else {
      const failed = entries.filter((e) => e.entry?.error);
      for (const f of failed) {
        body.append(h("p", { class: "metagent-portfolio-note", role: "status", text: `Couldn't load ${walletLabel(f.wallet)}: ${f.entry.error}` }));
      }
      const list = h("ul", { class: "metagent-portfolio-list", "aria-label": "Open positions", "aria-busy": loading ? "true" : "false" });
      if (items.length) list.append(...items.map(({ p, wallet }) => card(p, named ? walletLabel(wallet) : "")));
      if (loading) {
        body.append(h("p", { class: "metagent-portfolio-loading", role: "status", text: items.length ? "Loading more positions…" : "Loading positions…" }));
        list.append(...skeletons());
      }
      body.append(list);
      if (!loading && !items.length && failed.length < entries.length) {
        body.append(emptyState("No open positions", shown.length > 1 ? "None of these wallets has an open DLMM or DAMM v2 position." : "This wallet has no open DLMM or DAMM v2 position."));
      }
    }
    const focused = panel2.contains(document.activeElement) ? document.activeElement?.id : "";
    panel2.replaceChildren(hero(totals, loading), body);
    if (focused) $(focused)?.focus();
  }
  async function renderPortfolio() {
    const { wallets, selected } = await loadPortfolio();
    view.wallets = wallets;
    view.selected = selected;
    load();
  }
  function portfolioBack() {
    if (!drawer.isOpen()) return false;
    drawer.close();
    return true;
  }
  function leavePortfolio() {
    if (drawer.isOpen()) drawer.close();
  }

  // src/popup/account-view.js
  var PANEL_ID2 = "metagent-popup-panel-account";
  var view2 = { page: null, status: null, devices: null, seq: 0, from: null };
  var SECTIONS = [
    { id: "key", icon: "key", label: "Account key", hint: "Restore MetAgent on another browser" },
    { id: "devices", icon: "laptop", label: "Devices", hint: "Browsers using this account" },
    { id: "restore", icon: "refresh", label: "Use an existing account", hint: "Enter a key from another browser" }
  ];
  async function send(msg, timeoutMs = 12e3) {
    try {
      return await ask(msg, { timeoutMs });
    } catch {
      return null;
    }
  }
  var panel = () => $(PANEL_ID2);
  var capitalise = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  function relativeTime(ms) {
    if (!Number.isFinite(ms)) return "";
    const days = Math.floor((Date.now() - ms) / 864e5);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 30) return `${days} days ago`;
    const months = Math.floor(days / 30);
    return months === 1 ? "1 month ago" : `${months} months ago`;
  }
  function rowFor(section, value = "") {
    return h(
      "button",
      {
        type: "button",
        id: `metagent-popup-account-row-${section.id}`,
        class: "metagent-popup-row metagent-popup-menu-row",
        onclick: () => openPage(section.id)
      },
      h("span", { class: "metagent-popup-row-icon", "aria-hidden": "true" }, icon(section.icon, { size: 16 })),
      h(
        "span",
        { class: "metagent-popup-row-text" },
        h("span", { class: "metagent-popup-row-label", text: section.label }),
        h("span", { class: "metagent-popup-row-hint", text: section.hint })
      ),
      h("span", { class: "metagent-popup-row-value is-muted", text: value }),
      h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 }))
    );
  }
  function renderMain() {
    const el = panel();
    if (!el) return;
    view2.page = null;
    const st = view2.status;
    if (!st) {
      el.replaceChildren(h(
        "div",
        { class: "metagent-popup-card", "aria-live": "polite" },
        h("p", { class: "metagent-popup-eyebrow", text: "Account" }),
        h("p", { class: "metagent-popup-text", text: "Setting up your account…" })
      ));
      return;
    }
    if (st.status !== "ready") {
      const retry = h("button", { type: "button", class: "metagent-popup-primary", text: "Try again" });
      retry.addEventListener("click", () => {
        retry.disabled = true;
        retry.textContent = "Trying…";
        load2();
      });
      el.replaceChildren(h(
        "div",
        { class: "metagent-popup-card", "aria-live": "polite" },
        h("p", { class: "metagent-popup-eyebrow", text: "Account" }),
        h("h2", { class: "metagent-popup-title", text: "Your MetAgent account" }),
        h(
          "p",
          { class: "metagent-popup-status is-off" },
          h("span", { class: "metagent-popup-status-dot", "aria-hidden": "true" }),
          h("span", { text: "Can't reach MetAgent right now. Everything free keeps working." })
        ),
        retry
      ));
      return;
    }
    const count = Array.isArray(view2.devices) ? String(view2.devices.length) : "";
    el.replaceChildren(
      h(
        "div",
        { class: "metagent-popup-card", "aria-live": "polite" },
        h("p", { class: "metagent-popup-eyebrow", text: "Account" }),
        h("h2", { class: "metagent-popup-title", text: "Your MetAgent account" }),
        h(
          "p",
          { class: "metagent-popup-status is-ok" },
          h("span", { class: "metagent-popup-status-dot", "aria-hidden": "true" }),
          h("span", { text: `Active · ${capitalise(st.plan || "free")} plan` })
        ),
        h("p", { class: "metagent-popup-text", text: "Made for you in the background. No email, no password, no wallet." })
      ),
      h(
        "div",
        { class: "metagent-popup-card metagent-popup-rows metagent-account-rows" },
        SECTIONS.map((s) => rowFor(s, s.id === "devices" ? count : ""))
      ),
      h("p", { class: "metagent-popup-hint metagent-account-foot", text: "Everything free works without an account." })
    );
    if (view2.from) {
      $(`metagent-popup-account-row-${view2.from}`)?.focus({ preventScroll: true });
      view2.from = null;
    }
  }
  function pageShell(id, title, ...content) {
    const backBtn = h(
      "button",
      { type: "button", class: "metagent-popup-back", "aria-label": "Back", onclick: () => back() },
      icon("chevronLeft", { size: 18 })
    );
    return h(
      "section",
      { class: "metagent-account-page", "data-page": id, "aria-labelledby": `metagent-account-page-${id}` },
      h(
        "div",
        { class: "metagent-account-head" },
        backBtn,
        h("h2", { class: "metagent-popup-title", id: `metagent-account-page-${id}`, text: title })
      ),
      h("div", { class: "metagent-popup-card" }, ...content)
    );
  }
  function openPage(id) {
    const el = panel();
    if (!el) return;
    view2.page = id;
    view2.from = id;
    if (id === "key") el.replaceChildren(keyPage());
    else if (id === "devices") el.replaceChildren(devicesPage());
    else if (id === "restore") el.replaceChildren(restorePage());
    el.querySelector(".metagent-popup-back")?.focus({ preventScroll: true });
  }
  function accountBack() {
    if (!view2.page) return false;
    renderMain();
    return true;
  }
  var back = accountBack;
  function keyPage() {
    let key = null;
    let shown = false;
    const value = h("code", { class: "metagent-account-key", text: "MA-••••-••••-••••-••••-••••-••••" });
    const showBtn = h("button", { type: "button", class: "metagent-account-btn", "aria-pressed": "false", text: "Show" });
    const copyBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Copy" });
    const dlBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Download as file" });
    const note = h("p", { class: "metagent-popup-hint", role: "status", "aria-live": "polite" });
    const getKey = async () => {
      if (key) return key;
      const r = await send({ type: MSG.ACCOUNT_KEY });
      key = r?.ok && typeof r.accountKey === "string" ? r.accountKey : null;
      if (!key) note.textContent = "No account on this browser yet.";
      return key;
    };
    showBtn.addEventListener("click", async () => {
      if (!shown && !await getKey()) return;
      shown = !shown;
      value.textContent = shown ? key : "MA-••••-••••-••••-••••-••••-••••";
      showBtn.textContent = shown ? "Hide" : "Show";
      showBtn.setAttribute("aria-pressed", shown ? "true" : "false");
    });
    copyBtn.addEventListener("click", async () => {
      const k = await getKey();
      if (!k) return;
      try {
        await navigator.clipboard.writeText(k);
        note.textContent = "Copied. Paste it into your password manager.";
      } catch {
        note.textContent = "Couldn't copy. Use Show and copy it by hand.";
      }
    });
    dlBtn.addEventListener("click", async () => {
      const k = await getKey();
      if (!k) return;
      const blob = new Blob([`MetAgent account key

${k}

Use it under Account → Use an existing account to restore MetAgent on another browser. Keep it private.
`], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = h("a", { href: url, download: "metagent-account-key.txt", hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      note.textContent = "Saved as metagent-account-key.txt.";
    });
    return pageShell(
      "key",
      "Account key",
      h("p", { class: "metagent-popup-text", text: "Use this key to restore MetAgent on another browser or after a reinstall. Anyone with this key can use your account, so keep it private." }),
      value,
      h("div", { class: "metagent-account-actions" }, showBtn, copyBtn, dlBtn),
      note,
      h("p", { class: "metagent-popup-hint", text: "Save it in your password manager. MetAgent can't send it to you again if this browser is lost." })
    );
  }
  function devicesPage() {
    const list = h("ul", { class: "metagent-account-devices", "aria-label": "Devices" });
    const note = h("p", { class: "metagent-popup-hint", role: "status", "aria-live": "polite", text: "Loading devices…" });
    const seq = ++view2.seq;
    const render2 = (devices) => {
      note.textContent = "";
      list.replaceChildren(...devices.map((d) => deviceItem(d, list, note)));
      if (!devices.length) note.textContent = "No devices.";
    };
    send({ type: MSG.ACCOUNT_DEVICES }).then((r) => {
      if (seq !== view2.seq || view2.page !== "devices") return;
      if (r?.ok && Array.isArray(r.devices)) {
        view2.devices = r.devices;
        render2(r.devices);
      } else {
        note.textContent = "Can't load your devices right now. Try again in a moment.";
        note.classList.add("is-error");
      }
    });
    return pageShell(
      "devices",
      "Devices",
      h("p", { class: "metagent-popup-text", text: "Browsers using this account. Remove one you no longer use: it signs out at once." }),
      list,
      note
    );
  }
  function deviceItem(d, list, note) {
    const name = typeof d.label === "string" && d.label ? d.label : "Unknown browser";
    const meta = [`Last active ${relativeTime(d.lastSeen)}`, d.country].filter(Boolean).join(" · ");
    const actions = h("div", { class: "metagent-account-device-actions" });
    const item = h(
      "li",
      { class: "metagent-account-device" },
      h(
        "div",
        { class: "metagent-account-device-text" },
        h("span", { class: "metagent-account-device-name", text: name }),
        h("span", { class: "metagent-popup-hint", text: meta })
      ),
      actions
    );
    if (d.current) {
      actions.append(h("span", { class: "metagent-popup-row-value is-ok", text: "This device" }));
      return item;
    }
    const removeBtn = h("button", { type: "button", class: "metagent-account-btn", "aria-label": `Remove ${name}`, text: "Remove" });
    const idle = () => {
      actions.replaceChildren(removeBtn);
    };
    removeBtn.addEventListener("click", () => {
      const confirmBtn = h("button", { type: "button", class: "metagent-account-btn is-danger", text: "Remove" });
      const cancelBtn = h("button", { type: "button", class: "metagent-account-btn", text: "Cancel" });
      const q = h("span", { class: "metagent-account-confirm", text: "Remove this device?" });
      cancelBtn.addEventListener("click", () => {
        idle();
        removeBtn.focus();
      });
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        cancelBtn.disabled = true;
        const r = await send({ type: MSG.ACCOUNT_REMOVE_DEVICE, deviceId: d.id });
        if (r?.ok) {
          item.remove();
          if (Array.isArray(view2.devices)) view2.devices = view2.devices.filter((x) => x.id !== d.id);
          note.classList.remove("is-error");
          note.textContent = `${name} removed.`;
          (list.querySelector("button") || panel()?.querySelector(".metagent-popup-back"))?.focus();
        } else {
          idle();
          note.textContent = "Couldn't remove that device. Try again in a moment.";
          note.classList.add("is-error");
          removeBtn.focus();
        }
      });
      actions.replaceChildren(q, confirmBtn, cancelBtn);
      cancelBtn.focus();
    });
    idle();
    return item;
  }
  function restorePage() {
    const input = h("input", {
      type: "text",
      id: "metagent-account-key-input",
      class: "metagent-account-input",
      autocomplete: "off",
      spellcheck: "false",
      placeholder: "MA-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX",
      "aria-describedby": "metagent-account-restore-note"
    });
    const note = h("p", { class: "metagent-popup-hint", id: "metagent-account-restore-note", role: "status", "aria-live": "polite" });
    const btn = h("button", { type: "button", class: "metagent-popup-primary", text: "Switch to this account" });
    const KEY_RE = /^(MA)?[0-9A-HJ-NP-Z]{24}$/;
    const fail = (text) => {
      note.textContent = text;
      note.classList.add("is-error");
      input.setAttribute("aria-invalid", "true");
    };
    const submit = async () => {
      note.classList.remove("is-error");
      input.removeAttribute("aria-invalid");
      const raw = input.value.toUpperCase().replace(/[\s-]/g, "");
      if (!KEY_RE.test(raw) || /U/.test(raw.replace(/^MA/, ""))) {
        fail("That doesn't look like an account key. It starts with MA- and has 6 groups of 4 characters.");
        input.focus();
        return;
      }
      btn.disabled = true;
      btn.textContent = "Switching…";
      note.textContent = "";
      const r = await send({ type: MSG.ACCOUNT_RESTORE, accountKey: input.value }, 2e4);
      btn.disabled = false;
      btn.textContent = "Switch to this account";
      if (r?.ok) {
        input.value = "";
        view2.devices = null;
        view2.status = null;
        view2.from = null;
        renderMain();
        await load2();
        return;
      }
      const error = r?.error;
      if (error === "invalid_key") fail("That key doesn't match any account.");
      else if (error === "bad_key") fail("That doesn't look like an account key. It starts with MA- and has 6 groups of 4 characters.");
      else if (error === "rate_limited") fail("Too many tries. Wait a minute, then try again.");
      else fail("Can't reach MetAgent right now. Try again in a moment.");
      input.focus();
    };
    btn.addEventListener("click", submit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
    return pageShell(
      "restore",
      "Use an existing account",
      h("p", { class: "metagent-popup-text", text: "Enter the account key from your other browser." }),
      h("label", { class: "metagent-account-label", for: "metagent-account-key-input", text: "Account key" }),
      input,
      btn,
      note,
      h("p", { class: "metagent-popup-hint", text: "This browser leaves its current account. Your stats from this browser move with it." })
    );
  }
  async function load2() {
    const seq = ++view2.seq;
    const st = await send({ type: MSG.ACCOUNT_GET });
    if (seq !== view2.seq) return;
    view2.status = st?.ok ? st : { status: "offline" };
    if (view2.status.status === "ready") {
      const d = await send({ type: MSG.ACCOUNT_DEVICES });
      if (seq !== view2.seq) return;
      view2.devices = d?.ok && Array.isArray(d.devices) ? d.devices : null;
    }
    if (!view2.page) renderMain();
  }
  function renderAccount() {
    view2.page = null;
    renderMain();
    load2();
  }
  function ensureAccount() {
    send({ type: MSG.ACCOUNT_GET });
  }

  // src/quickfill/validate.js
  var SETTINGS_KEY = KEYS.quickfill;
  var SETTINGS_VERSION = 1;
  var EXPORT_FORMAT = "metagent-quickfill";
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
  var DLMM_BASE_FEES = Object.keys(DLMM_FEE_BIN_STEPS).sort((a, b2) => Number(a) - Number(b2));
  function dammFeeTiers(feeMode) {
    return feeMode === "Market Cap Scheduler" ? ["1", "2", "4", "6"] : ["0.25", "0.3", "1", "2", "4", "6"];
  }
  function dammInitialFees(strategy) {
    const compoundingOnTime = strategy.collection === "Quote + Compounding" && strategy.feeMode === "Time Scheduler";
    return compoundingOnTime ? ["99"] : INITIAL_FEES;
  }
  var MAX_STRATEGIES = { dlmm: 5, createDlmm: 3, createDamm: 3 };
  var HOTKEY_SLOTS = Math.max(...Object.values(MAX_STRATEGIES));
  var PLAIN_NUMBER = /^\d+(\.\d+)?$/;
  var asText = (v) => v === null || v === void 0 ? "" : String(v).trim();
  function checkRange(value, min, max, maxDecimals) {
    const text = asText(value);
    if (!PLAIN_NUMBER.test(text)) return "Enter a plain number, like 12.5";
    if ((text.split(".")[1] || "").length > maxDecimals) return `Use at most ${maxDecimals} decimals`;
    const n2 = Number(text);
    if (n2 < min || n2 > max) return `Must be between ${min} and ${max}`;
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
    const n2 = Number(text);
    return n2 < -50 || n2 > 50 ? "Must be between -50 and 50" : null;
  }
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
  function reconcileStrategy(kind, strategy) {
    const s = { ...strategy };
    if (kind === "createDlmm" && !(DLMM_FEE_BIN_STEPS[s.baseFee] || []).includes(s.binStep)) s.binStep = "";
    if (kind === "createDamm") {
      if (!dammFeeTiers(s.feeMode).includes(s.feeTier)) s.feeTier = "";
      if (!dammInitialFees(s).includes(s.initialFee)) s.initialFee = "99";
    }
    return s;
  }
  var textField = (name, label2, hint) => ({ name, type: "text", label: label2, hint: hint || "" });
  var selectField = (name, label2, options, percent) => ({ name, type: "select", label: label2, options, percent: !!percent });
  var checkField = (name, label2, wide, description, warn) => ({ name, type: "check", label: label2, wide: !!wide, description: description || "", warn: !!warn });
  var AUTO_START_LABEL = "Auto-submit";
  function strategyFields(kind, d) {
    const draft = d || {};
    const fields = [textField("name", "Name")];
    if (kind === "dlmm") {
      fields.push(
        selectField("shape", "Shape", SHAPES),
        textField("solAmount", "SOL amount"),
        textField("tokenPct", "Token amount (%)"),
        textField("rangeDown", "Range below (%)", "0–99"),
        textField("rangeUp", "Range above (%)", "0–2000"),
        checkField("autoStart", AUTO_START_LABEL, true, "You still approve in your wallet.", true)
      );
    } else if (kind === "createDlmm") {
      fields.push(
        selectField("quote", "Quote token", QUOTES),
        textField("priceOffset", "Price offset (%)"),
        // no hint: it would push the last row out of view; the error names the limits
        selectField("baseFee", "Base fee", DLMM_BASE_FEES, true),
        selectField("binStep", "Bin step", DLMM_FEE_BIN_STEPS[draft.baseFee] || []),
        selectField("feeMode", "Fee collection", DLMM_FEE_MODES),
        checkField("liquidityMining", "Liquidity mining support", true)
      );
    } else if (kind === "createDamm") {
      fields.push(
        selectField("quote", "Quote token", QUOTES),
        textField("basePct", "Base token amount (%)", "% of balance; quote auto-fills."),
        selectField("collection", "Fee collection", DAMM_COLLECTION_MODES)
      );
      if (draft.collection === "Quote + Compounding") fields.push(selectField("compoundPct", "Compounding", COMPOUND_PERCENTS, true));
      fields.push(selectField("feeMode", "Base fee mode", DAMM_FEE_MODES));
      if (draft.feeMode !== "Fixed") fields.push(selectField("schedulerType", "Scheduler type", SCHEDULER_TYPES));
      if (draft.feeMode === "Time Scheduler") fields.push(selectField("initialFee", "Initial fee", dammInitialFees(draft), true));
      fields.push(
        selectField("feeTier", "Base fee", dammFeeTiers(draft.feeMode), true),
        checkField("dynamicFee", "Dynamic fee", true)
      );
    }
    return fields;
  }
  var isPlainHotkey = (hk) => !!hk && !hk.alt && !hk.ctrl;
  var PLAIN_KEY = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/;
  var hotkeyNote = (hk) => isPlainHotkey(hk) ? "No Alt or Ctrl/Cmd: it won't fire while you type in a field" : null;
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

  // src/quickfill/defaults.js
  var defaultHotkey = (n2) => fromStored({ code: `Digit${n2}`, alt: true });
  var EXTRA_HOTKEY_FALLBACKS = [6, 7, 8, 9, 0].map((n2) => fromStored({ code: `Digit${n2}`, alt: true })).concat([1, 2, 3, 4, 5].map((n2) => fromStored({ code: `Digit${n2}`, alt: true, shift: true })));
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
  function addStrategy(settings, kind) {
    const list = settings[kind];
    if (list.length >= MAX_STRATEGIES[kind]) return settings;
    const taken = new Set(list.map((s) => s.name));
    let number = list.length + 1;
    while (taken.has(`Strategy ${number}`)) number++;
    return { ...settings, [kind]: [...list, newStrategy(kind, number - 1)] };
  }
  function removeStrategy(settings, kind, slot) {
    const list = settings[kind];
    if (list.length <= 1 || !list[slot]) return settings;
    return { ...settings, [kind]: list.filter((_, i) => i !== slot) };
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
  function parseImport(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: "This file isn't valid JSON." };
    }
    if (!data || typeof data !== "object" || data.format !== EXPORT_FORMAT) return { error: "This isn't a MetAgent Quick Fill backup." };
    if (data.version !== SETTINGS_VERSION) return { error: "This backup is from an unsupported version." };
    return checkImportedSettings(data);
  }
  function checkImportedSettings(data) {
    if (!data || typeof data !== "object") return { error: "This backup has no Quick Fill settings." };
    const walletError = checkWallet(data.wallet);
    if (walletError) return { error: walletError };
    if (checkDammPercent(data.dammPercent)) return { error: "The DAMM percentage in this file is invalid." };
    if (typeof data.autoTickRisk !== "boolean" || typeof data.dammAutoFill !== "boolean") return { error: "This backup has invalid options." };
    if (data.dammAutoStart !== void 0 && typeof data.dammAutoStart !== "boolean") return { error: "This backup has invalid options." };
    for (const kind of Object.keys(MAX_STRATEGIES)) {
      const list = data[kind];
      if (!Array.isArray(list) || list.length < 1 || list.length > MAX_STRATEGIES[kind]) return { error: "This backup has the wrong number of strategies." };
      for (const strategy of list) {
        const errors = validateStrategy(kind, pickStrategy(kind, strategy));
        const field = Object.keys(errors)[0];
        if (field) return { error: `Invalid value for "${field}" in this backup.` };
      }
    }
    if (!Array.isArray(data.hotkeys) || data.hotkeys.length !== HOTKEY_SLOTS) return { error: "This backup has invalid hotkeys." };
    const seen = [];
    for (const raw of data.hotkeys) {
      const hk = fromStored(raw);
      if (!hk || checkHotkey(hk, seen)) return { error: "This backup has invalid hotkeys." };
      seen.push(hk);
    }
    return { settings: sanitizeSettings(data) };
  }

  // src/quickfill/store.js
  var qfStore = globalThis.__METAGENT_QF_STORE__ || (globalThis.__METAGENT_QF_STORE__ = createStore(SETTINGS_KEY, { sanitize: sanitizeSettings }));

  // src/settings/window.js
  var SETTINGS_SECTIONS = Object.freeze([
    { id: "general", group: "General", icon: "sliders", label: "General", hint: "Theme, wallet, backup" },
    { id: "hotkeys", group: "General", icon: "keyboard", label: "Hotkeys", hint: "Keyboard shortcuts" },
    { id: "dlmm", group: "Quick Fill", icon: "bars", label: "DLMM positions", hint: "Strategies for new positions" },
    { id: "damm", group: "Quick Fill", icon: "droplet", label: "DAMM v2 positions", hint: "Deposit amount" },
    { id: "createDlmm", group: "Quick Fill", icon: "plusSquare", label: "Create DLMM", hint: "New pool defaults" },
    { id: "createDamm", group: "Quick Fill", icon: "plusCircle", label: "Create DAMM v2", hint: "New pool defaults" }
  ]);
  var TABS = SETTINGS_SECTIONS;
  var tabOf = (id) => TABS.find((t) => t.id === id) || TABS[0];
  var isSettingsSectionDirty = (id) => settingsUi.panes[id]?.isDirty?.() || false;
  var settingsUi = {
    tab: "general",
    qf: null,
    // last saved Quick Fill settings (sanitized)
    loading: null,
    // Promise while the first load runs
    message: null,
    // { text, kind: "ok" | "error" } in the footer
    enterPending: false,
    closing: false,
    // the popup is closing: saveQf writes at once
    root: null,
    card: null,
    panes: {}
  };
  var sw = settingsUi;
  sw.setMessage = function(text, kind) {
    sw.message = text ? { text, kind: kind || "ok" } : null;
    const el = sw.root?.querySelector(".metagent-sw-message");
    if (el) applyMessage(el);
  };
  function applyMessage(el) {
    el.textContent = sw.message?.text || "";
    el.className = `metagent-sw-message${sw.message ? ` metagent-sw-message-${sw.message.kind}` : ""}`;
  }
  var unwatchQf = null;
  var ownSaves = 0;
  var pendingWatchRender = false;
  var lastRenderedQf = null;
  sw.saveQf = async function(mutate2) {
    if (sw.closing && sw.qf) {
      const draft = structuredClone(sw.qf);
      const next = mutate2(draft);
      if (next === NO_CHANGE) return sw.qf;
      try {
        sw.qf = await qfStore.writeNow(next === void 0 ? draft : next);
        return sw.qf;
      } catch {
        return null;
      }
    }
    ownSaves++;
    try {
      sw.qf = await qfStore.update(mutate2);
      if (pendingWatchRender) {
        queueMicrotask(() => {
          if (pendingWatchRender && state.isSettingsOpen) sw.render();
        });
      }
      return sw.qf;
    } catch (e) {
      console.warn("[MetAgent] Could not save Quick Fill settings:", e.message);
      sw.setMessage("Couldn't save. Reload the page and try again.", "error");
      return null;
    } finally {
      ownSaves--;
    }
  };
  async function ensureLoaded() {
    if (sw.qf) return;
    if (!sw.loading) {
      sw.loading = qfStore.load().then((settings) => {
        sw.qf = settings;
        unwatchQf?.();
        unwatchQf = qfStore.watch((next) => {
          sw.qf = next;
          if (!state.isSettingsOpen) return;
          if (ownSaves > 0) {
            pendingWatchRender = true;
            return;
          }
          if (lastRenderedQf && deepEqual(next, lastRenderedQf)) return;
          sw.render();
        });
      });
    }
    await sw.loading;
  }
  var titleEl = null;
  var paneEl = null;
  var msgEl = null;
  var actionsEl = null;
  function build(overlay) {
    sw.root = overlay;
    titleEl = h("h2", { id: "metagent-sw-title", class: "metagent-modal-title" });
    paneEl = h("section", { class: "metagent-sw-pane", role: "region", "aria-labelledby": "metagent-sw-title" });
    msgEl = h("p", { class: "metagent-sw-message", role: "status", "aria-live": "polite" });
    actionsEl = h("div", { class: "metagent-sw-actions" });
    sw.card = h(
      "div",
      { class: "metagent-modal-card metagent-settings-card", "aria-labelledby": "metagent-sw-title" },
      h(
        "div",
        { class: "metagent-modal-header" },
        h("div", { class: "metagent-modal-title-wrap" }, titleEl)
      ),
      h("div", { class: "metagent-sw-layout" }, paneEl),
      h("div", { class: "metagent-modal-footer metagent-sw-footer" }, msgEl, actionsEl)
    );
    overlay.append(sw.card);
    return sw.card;
  }
  var toNodes = (val) => (Array.isArray(val) ? val : [val]).flat(Infinity).filter(Boolean);
  sw.render = function() {
    if (!sw.card || !paneEl) return;
    pendingWatchRender = false;
    lastRenderedQf = sw.qf ? structuredClone(sw.qf) : null;
    const active = activeElement();
    const focusId = sw.card.contains(active) ? active.id : null;
    const caret = focusId && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
    const paneScroll = paneEl.scrollTop || 0;
    const currentTab = tabOf(sw.tab);
    const pane = sw.panes[sw.tab];
    const enter2 = sw.enterPending;
    sw.enterPending = false;
    if (titleEl) titleEl.textContent = currentTab.label;
    const paneContent = toNodes(sw.qf && pane ? pane.render() : h("p", { class: "metagent-sw-hint", text: "Loading…" }));
    if (enter2) {
      const freshPane = h("section", {
        id: `metagent-sw-panel-${sw.tab}`,
        class: "metagent-sw-pane metagent-stagger",
        role: "region",
        "aria-labelledby": "metagent-sw-title"
      }, paneContent);
      paneEl.replaceWith(freshPane);
      paneEl = freshPane;
    } else {
      paneEl.id = `metagent-sw-panel-${sw.tab}`;
      paneEl.className = "metagent-sw-pane";
      paneEl.replaceChildren(...paneContent);
    }
    applyMessage(msgEl);
    actionsEl.replaceChildren(...toNodes(sw.qf && pane?.actions ? pane.actions() : []));
    paneEl.scrollTop = paneScroll;
    if (focusId && activeElement()?.id !== focusId) {
      const el = $(focusId);
      if (el) {
        el.focus({ preventScroll: true });
        if (caret && typeof el.setSelectionRange === "function") {
          try {
            el.setSelectionRange(caret[0], caret[1]);
          } catch {
          }
        }
      }
    }
    sw.onDirtyChange?.();
  };
  sw.onDirtyChange = null;
  sw.refreshNavDirty = function() {
    sw.onDirtyChange?.();
  };
  sw.goTo = function(tabId) {
    if (!TABS.some((t) => t.id === tabId)) return;
    sw.panes[sw.tab]?.onLeave?.();
    sw.tab = tabId;
    sw.message = null;
    sw.panes[tabId]?.onEnter?.();
    sw.enterPending = true;
    sw.render();
    const pane = sw.card?.querySelector(".metagent-sw-pane");
    if (pane) pane.scrollTop = 0;
  };
  async function mountSettings(container, tabId) {
    if (tabId && TABS.some((t) => t.id === tabId)) sw.tab = tabId;
    build(container);
    state.isSettingsOpen = true;
    sw.message = null;
    sw.render();
    await ensureLoaded();
    sw.panes[sw.tab]?.onEnter?.();
    sw.enterPending = true;
    sw.render();
  }
  function showSettings(tabId) {
    if (!sw.card) return;
    state.isSettingsOpen = true;
    if (tabId && tabId !== sw.tab && TABS.some((t) => t.id === tabId)) {
      sw.goTo(tabId);
      return;
    }
    sw.panes[sw.tab]?.onEnter?.();
    sw.render();
  }
  function hideSettings() {
    if (!state.isSettingsOpen) return;
    sw.panes[sw.tab]?.onLeave?.();
    state.isSettingsOpen = false;
  }
  function closeSettings() {
    sw.closing = true;
    try {
      hideSettings();
    } finally {
      sw.closing = false;
    }
  }
  var settingsEscape = () => !!sw.panes[sw.tab]?.onEscape?.();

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

  // src/notifications/watchlist.js
  var META_CONCURRENCY = 2;
  var META_DONE_MAX = 500;
  var META_TIMEOUT_MS = 15e3;
  var metaDone = /* @__PURE__ */ new Set();
  var metaInFlight = /* @__PURE__ */ new Set();
  var metaQueue = [];
  var metaRunning = 0;
  function drainMetaQueue() {
    while (metaRunning < META_CONCURRENCY && metaQueue.length > 0) {
      if (!isContextAlive()) {
        metaQueue.length = 0;
        return;
      }
      const mint = metaQueue.shift();
      if (!mint || metaDone.has(mint) || metaInFlight.has(mint)) continue;
      metaInFlight.add(mint);
      metaRunning++;
      ask({ type: MSG.FETCH_TOKEN_META, mint }, { timeoutMs: META_TIMEOUT_MS }).then((resp) => {
        if (resp?.success) {
          if (resp.tokenSymbol || resp.tokenName) {
            watchlist.fillMeta(mint, { symbol: resp.tokenSymbol, name: resp.tokenName });
          }
          if (!resp.failed) {
            if (metaDone.size >= META_DONE_MAX) metaDone.delete(metaDone.values().next().value);
            metaDone.add(mint);
          }
        }
      }, () => {
      }).finally(() => {
        metaInFlight.delete(mint);
        metaRunning--;
        drainMetaQueue();
      });
    }
  }
  function renderWatchlist(pending) {
    const listEl = $("metagent-pending-notifs-list");
    const headerText = $("metagent-watchlist-header-text");
    const clearBtn = $("metagent-btn-clear-watchlist");
    const items = pending || [];
    if (headerText) headerText.textContent = `Active Watchlist (${items.length})`;
    if (clearBtn) clearBtn.style.display = items.length > 0 ? "" : "none";
    if (!listEl) return;
    if (items.length === 0) {
      setHtml(listEl, html`
      <div class="metagent-watchlist-empty">
        <div class="metagent-watchlist-empty-icon">
          ${iconHtml("bellOutline", { size: 22 })}
        </div>
        <div class="metagent-watchlist-empty-title">No Tokens Watched</div>
        <div class="metagent-watchlist-empty-desc">
          When a token has no DLMM or no DAMM v2 pool yet, tap <b>"Notify me"</b> in the widget to get an alert when it is created.
        </div>
      </div>
    `);
      return;
    }
    listEl.replaceChildren(...items.map((p) => {
      const ticker = p.symbol ? `$${String(p.symbol).toUpperCase()}` : "TOKEN";
      const poolType = normalizeAlertTarget(p.poolType);
      return h(
        "div",
        { class: "metagent-watchlist-item", "data-mint": p.mint },
        h(
          "div",
          { class: "metagent-watchlist-main" },
          h(
            "div",
            { class: "metagent-watchlist-head" },
            h("span", { class: "metagent-watchlist-pill", text: ticker }),
            p.name && h("span", { class: "metagent-watchlist-name", text: p.name })
          ),
          h(
            "div",
            {
              class: "metagent-copy-notif-addr",
              "data-mint": p.mint,
              role: "button",
              tabindex: "0",
              "aria-label": "Copy token address"
            },
            h("span", { class: "metagent-notif-addr-text", text: truncateAddr(p.mint) }),
            icon("copy", { size: 10, className: "metagent-watchlist-copy-icon" })
          )
        ),
        h(
          "div",
          { class: "metagent-watchlist-actions" },
          h("button", { class: `metagent-watchlist-type-chip is-${poolType}`, "data-mint": p.mint, "data-type": poolType, text: NOTIFY_TYPE_LABELS[poolType] }),
          h("button", { class: "metagent-watchlist-del-btn metagent-del-notif-btn", "data-mint": p.mint, "aria-label": "Remove from watchlist", text: "✕" })
        )
      );
    }));
    listEl.querySelectorAll(".metagent-copy-notif-addr").forEach((el) => {
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        el.click();
      });
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        const mintToCopy = el.getAttribute("data-mint");
        if (!mintToCopy) return;
        copyText(mintToCopy, {
          el: el.querySelector(".metagent-notif-addr-text"),
          show: (span) => {
            span.textContent = "Copied ✓";
            span.classList.add("is-copied");
          },
          ms: 1400
        });
      });
    });
    listEl.querySelectorAll(".metagent-watchlist-type-chip").forEach((chip) => {
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        const targetMint = chip.getAttribute("data-mint");
        if (!targetMint) return;
        const currentType = chip.getAttribute("data-type") || "all";
        const nextType = currentType === "all" ? "dlmm" : currentType === "dlmm" ? "damm" : "all";
        watchlist.setTarget(targetMint, nextType);
      });
    });
    listEl.querySelectorAll(".metagent-del-notif-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const targetMint = btn.getAttribute("data-mint");
        if (!targetMint) return;
        watchlist.remove(targetMint);
      });
    });
    const missing = items.filter((item) => !item.symbol && !item.name && !metaDone.has(item.mint) && !metaInFlight.has(item.mint));
    for (const item of missing) {
      if (!metaQueue.includes(item.mint)) metaQueue.push(item.mint);
    }
    drainMetaQueue();
  }

  // src/notifications/markup.js
  var tgIcon = (size) => icon("telegram", { size });
  var dcIcon = (size) => icon("discord", { size });
  var arrowIcon = () => icon("arrowUpRight", { size: 10, strokeWidth: 1.5 });
  var eyeIcon = () => icon("eye", { size: 13 });
  var NOTIF_SECTIONS = Object.freeze([
    { id: "telegram", group: "Channels", icon: "telegram", label: "Telegram", title: "Telegram alerts" },
    { id: "discord", group: "Channels", icon: "discord", label: "Discord", title: "Discord alerts" },
    { id: "watchlist", group: "Tracking", icon: "clock", label: "Watchlist", title: "Watchlist" }
  ]);
  var extLink = (href, ...children) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, ...children);
  var b = (text) => h("b", { text });
  var step = (n2, ...children) => h(
    "li",
    { class: "metagent-guide-step-row" },
    h("span", { class: "metagent-guide-num", "aria-hidden": "true", text: String(n2) }),
    h("div", null, ...children)
  );
  function channelPane({ id, prefix, name, icon: channelIcon, intro, fields, guide, guideNote = "" }) {
    const fieldRow = (field) => {
      const inputId = `metagent-${prefix}-${field.key}`;
      const link = field.link.guide ? h("button", { type: "button", class: "metagent-guide-link-btn", "data-open-guide": prefix }, h("span", { text: field.link.text }), arrowIcon()) : h("a", { href: field.link.href, target: "_blank", rel: "noopener noreferrer", class: "metagent-guide-link-btn" }, h("span", { text: field.link.text }), arrowIcon());
      return h(
        "div",
        { class: "metagent-sw-field" },
        h(
          "div",
          { class: "metagent-notif-label-row" },
          h("label", { class: "metagent-sw-label", for: inputId, text: field.label }),
          link
        ),
        h(
          "div",
          { class: "metagent-input-wrap" },
          h("input", {
            type: "text",
            id: inputId,
            class: `metagent-sw-input metagent-sw-input-mono metagent-notif-input${field.masked ? " metagent-is-masked metagent-has-eye" : ""}`,
            placeholder: field.placeholder,
            autocomplete: "off",
            spellcheck: "false"
          }),
          field.masked && h("button", {
            class: "metagent-input-eye-btn",
            id: `${inputId}-eye`,
            type: "button",
            "aria-label": `Show or hide the ${field.label.toLowerCase()}`,
            "aria-pressed": "false"
          }, eyeIcon())
        )
      );
    };
    return h(
      "section",
      {
        id: `metagent-notif-pane-${id}`,
        class: "metagent-sw-pane metagent-notif-pane is-hidden",
        role: "region",
        "aria-labelledby": "metagent-notif-title"
      },
      // Setup | How to
      h(
        "div",
        { class: "metagent-sw-seg metagent-notif-seg", role: "group", "aria-label": `${name} view` },
        h(
          "button",
          { type: "button", id: `metagent-${prefix}-view-setup`, class: "metagent-sw-seg-btn active", "aria-pressed": "true", "data-view": "setup" },
          h("span", { text: "Setup" })
        ),
        h(
          "button",
          { type: "button", id: `metagent-${prefix}-view-guide`, class: "metagent-sw-seg-btn", "aria-pressed": "false", "data-view": "guide" },
          h("span", { text: "How to" })
        )
      ),
      // Setup
      h(
        "div",
        { class: "metagent-notif-view", id: `metagent-${prefix}-setup`, "data-view": "setup" },
        h(
          "div",
          { class: "metagent-channel-head" },
          h("div", { class: `metagent-channel-icon is-${id}`, "aria-hidden": "true" }, channelIcon(16)),
          h(
            "div",
            { class: "metagent-channel-text" },
            h("p", { class: "metagent-sw-hint", text: intro })
            // the header above names the channel
          ),
          h(
            "div",
            { id: `metagent-${prefix}-status-chip`, class: "metagent-permission-chip is-setup", role: "status" },
            h(
              "span",
              { class: "metagent-chip-content" },
              h("span", { class: "metagent-chip-dot" }),
              h("span", { text: "Setup Required" })
            )
          ),
          h(
            "label",
            { class: "metagent-switch" },
            h("input", { type: "checkbox", id: `metagent-${prefix}-enabled`, class: "metagent-switch-input", role: "switch", "aria-label": `Send ${name} alerts`, checked: true }),
            h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" }))
          )
        ),
        h("div", { class: "metagent-notif-fields" }, fields.map(fieldRow)),
        h(
          "div",
          { class: "metagent-channel-actions" },
          h("p", { class: "metagent-sw-hint", text: "Saved automatically, only in this browser." }),
          h(
            "button",
            { class: `metagent-channel-test-btn is-${id}`, id: `metagent-btn-test-${id}`, type: "button" },
            channelIcon(12),
            h("span", { text: `Test ${name}` })
          )
        )
      ),
      // How to
      h(
        "div",
        { class: "metagent-notif-view is-hidden", id: `metagent-${prefix}-guide`, "data-view": "guide" },
        h("ol", { class: "metagent-guide-steps" }, guide),
        guideNote && h("p", { class: "metagent-sw-hint", text: guideNote })
      )
    );
  }
  function notificationsWindowCard() {
    const telegram2 = channelPane({
      id: "telegram",
      prefix: "tg",
      name: "Telegram",
      icon: tgIcon,
      intro: "Your own bot messages you when a watched token gets a pool.",
      fields: [
        { key: "token", label: "Bot token", placeholder: "e.g. 7123456789:AAH_…", masked: true, link: { text: "From @BotFather", guide: true } },
        { key: "chatid", label: "Your chat ID", placeholder: "e.g. 123456789", link: { text: "From @userinfobot", href: "https://t.me/userinfobot" } }
      ],
      guide: [
        step(
          1,
          "Open ",
          extLink("https://t.me/BotFather", b("@BotFather"), " ↗"),
          " on Telegram, send ",
          h("code", { text: "/newbot" }),
          ", choose a display name and username, then copy the ",
          b("API token"),
          "."
        ),
        step(2, "Open ", extLink("https://t.me/userinfobot", b("@userinfobot"), " ↗"), " and send any message to get your numerical ", b("chat ID"), "."),
        step(3, b("Start your bot:"), " search your new bot in Telegram and tap ", b("/start"), " so Telegram allows it to message you."),
        step(4, "Paste the token and chat ID into ", b("Setup"), " and press ", b("Test Telegram"), ".")
      ]
    });
    const discord2 = channelPane({
      id: "discord",
      prefix: "dc",
      name: "Discord",
      icon: dcIcon,
      intro: "Your own bot DMs you when a watched token gets a pool.",
      fields: [
        { key: "token", label: "Bot token", placeholder: "e.g. MTIz…Gx2a.Yb…", masked: true, link: { text: "Developer Portal", href: "https://discord.com/developers/applications" } },
        { key: "userid", label: "Your user ID", placeholder: "e.g. 123456789012345678", link: { text: "How to find it", guide: true } }
      ],
      guide: [
        step(
          1,
          "In the ",
          extLink("https://discord.com/developers/applications", b("Developer Portal"), " ↗"),
          " create a ",
          b("New Application"),
          ", then under ",
          b("Bot"),
          " press ",
          b("Reset Token"),
          " and copy it."
        ),
        step(
          2,
          "Under ",
          b("Installation"),
          ", add the scope ",
          h("code", { text: "bot" }),
          " to ",
          b("Guild Install"),
          ", open the ",
          b("Install Link"),
          " and add the bot to a server you're in."
        ),
        step(3, "In Discord turn on ", b("Settings → Advanced → Developer Mode"), ", then right-click your name and choose ", b("Copy User ID"), "."),
        step(4, "Paste both into ", b("Setup"), " and press ", b("Test Discord"), ". The first test also logs the bot in to Discord once, which Discord requires.")
      ],
      guideNote: "DMs arrive only while you share a server with the bot and that server allows DMs from its members."
    });
    const watchlistPane = h(
      "section",
      {
        id: "metagent-notif-pane-watchlist",
        class: "metagent-sw-pane metagent-notif-pane is-hidden",
        role: "region",
        "aria-labelledby": "metagent-notif-title"
      },
      h(
        "div",
        { class: "metagent-watchlist-header" },
        h("span", { class: "metagent-watchlist-title", id: "metagent-watchlist-header-text", text: "Active Watchlist" }),
        h("button", { class: "metagent-watchlist-clear-btn", id: "metagent-btn-clear-watchlist", type: "button", text: "Clear All" })
      ),
      h("div", { id: "metagent-pending-notifs-list" })
      /* Pending items rendered here */
    );
    return h(
      "div",
      { class: "metagent-modal-card metagent-notifications-card", id: "metagent-notifications-card", "aria-labelledby": "metagent-notif-title" },
      h(
        "div",
        { class: "metagent-modal-header" },
        h(
          "div",
          { class: "metagent-modal-title-wrap" },
          h("h2", { id: "metagent-notif-title", class: "metagent-modal-title", text: NOTIF_SECTIONS[0].title })
        )
      ),
      h("div", { class: "metagent-sw-layout" }, telegram2, discord2, watchlistPane),
      h(
        "div",
        { class: "metagent-modal-footer metagent-notif-footer" },
        h(
          "div",
          { class: "metagent-autosave-tag", id: "metagent-autosave-indicator", role: "status", "aria-live": "polite" },
          h("span", { class: "metagent-autosave-dot" }),
          h("span", { text: "Saved automatically ✓" })
        )
      )
    );
  }

  // src/notifications/modal.js
  var CHANNELS = {
    tg: {
      id: "telegram",
      label: "Telegram",
      fields: { token: "token", chatid: "chatId" },
      get: () => getNotificationSettings(),
      save: (s) => saveNotificationSettings(s),
      configured: (s) => isTelegramBotToken(s.token) && isTelegramChatId(s.chatId),
      check(s) {
        if (!s.token) return { key: "token", error: "Enter the bot token first." };
        if (!isTelegramBotToken(s.token)) return { key: "token", error: "That isn't a Telegram bot token. Copy it again from @BotFather." };
        if (!s.chatId) return { key: "chatid", error: "Enter the chat ID first." };
        if (!isTelegramChatId(s.chatId)) return { key: "chatid", error: "Enter a numeric chat ID or @channel username." };
        return null;
      },
      test: (s) => ask({ type: MSG.TEST_TELEGRAM, tgToken: s.token, tgChat: s.chatId }, { timeoutMs: 15e3 }),
      sendingMs: 1e4
    },
    dc: {
      id: "discord",
      label: "Discord",
      fields: { token: "token", userid: "userId" },
      get: () => getDiscordSettings(),
      save: (s) => saveDiscordSettings(s),
      configured: (s) => isDiscordBotToken(s.token) && isDiscordSnowflake(s.userId),
      check(s) {
        if (!s.token) return { key: "token", error: "Enter the bot token first." };
        if (!isDiscordBotToken(s.token)) return { key: "token", error: "That isn't a Discord bot token. Copy it again from the Bot page." };
        if (!s.userId) return { key: "userid", error: "Enter your user ID first." };
        if (!isDiscordSnowflake(s.userId)) return { key: "userid", error: "Your user ID is 17–20 digits." };
        return null;
      },
      test: (s) => ask({ type: MSG.TEST_DISCORD, dcToken: s.token, dcUserId: s.userId }, { timeoutMs: 3e4 }),
      sendingMs: 25e3
      // the first test of a bot also logs it in to Discord's Gateway
    }
  };
  function updateChip(prefix, settings) {
    const chip = $(`metagent-${prefix}-status-chip`);
    if (!chip) return;
    const [cls, text] = settings.enabled === false ? ["is-disabled", "Disabled"] : CHANNELS[prefix].configured(settings) ? ["is-active", "Active ✓"] : ["is-setup", "Setup Required"];
    chip.className = `metagent-permission-chip ${cls}`;
    setHtml(chip, html`
    <span class="metagent-chip-content">
      <span class="metagent-chip-dot"></span>
      <span>${text}</span>
    </span>
  `);
  }
  function flashTestButton(channel, label2, ms = 2500) {
    flashLabel($(`metagent-btn-test-${channel}`), label2, ms);
  }
  var SAVED_NOTE = "Saved automatically ✓";
  var noteTimer = null;
  var errorUntil = 0;
  function showAlertsNote(text, { error = false, ms = 1500 } = {}) {
    const note = $("metagent-autosave-indicator");
    if (!note) return;
    if (!error && Date.now() < errorUntil) return;
    errorUntil = error ? Date.now() + ms : 0;
    const paint2 = (t, isError) => {
      note.classList.toggle("is-error", isError);
      setHtml(note, html`<span class="metagent-autosave-dot"></span><span>${t}</span>`);
    };
    if (noteTimer != null) clearTimeout(noteTimer);
    paint2(text, error);
    noteTimer = setTimeout(() => paint2(SAVED_NOTE, false), ms);
  }
  var fieldsLoaded = { tg: false, dc: false };
  var dirtyFields = { tg: /* @__PURE__ */ new Set(), dc: /* @__PURE__ */ new Set() };
  var views = { tg: "setup", dc: "setup" };
  var activeSwitchTab = null;
  var canMask = typeof CSS !== "undefined" && !!CSS.supports?.("-webkit-text-security", "disc");
  function setView(overlayEl, prefix, view4) {
    views[prefix] = view4;
    const pane = overlayEl.querySelector(`#metagent-notif-pane-${CHANNELS[prefix].id}`);
    if (!pane) return;
    pane.querySelectorAll(".metagent-notif-seg [data-view]").forEach((btn) => {
      const on = btn.dataset.view === view4;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    pane.querySelectorAll(".metagent-notif-view").forEach((el) => el.classList.toggle("is-hidden", el.dataset.view !== view4));
  }
  function wireChannel(overlayEl, prefix) {
    const ch = CHANNELS[prefix];
    const q = (key) => overlayEl.querySelector(`#metagent-${prefix}-${key}`);
    const inputs = Object.fromEntries(Object.keys(ch.fields).map((key) => [key, q(key)]));
    const enabledEl = q("enabled");
    ch.read = () => {
      const out = { enabled: enabledEl ? enabledEl.checked : true };
      for (const [key, field] of Object.entries(ch.fields)) out[field] = inputs[key]?.value.trim() || "";
      return out;
    };
    let autoSaveTimer = null;
    ch.cancelAutoSave = () => {
      if (autoSaveTimer != null) clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    };
    const save2 = (showNotice = false) => {
      ch.cancelAutoSave();
      const values = ch.read();
      let toSave = values;
      if (!fieldsLoaded[prefix]) {
        const edited = dirtyFields[prefix];
        if (!edited.size) return;
        toSave = {};
        for (const field of edited) toSave[field] = values[field];
      } else {
        updateChip(prefix, values);
      }
      ch.save(toSave).then((ok) => {
        if (!showNotice) return;
        if (ok) showAlertsNote("Saved ✓");
        else showAlertsNote("Couldn't save. Reload the page and try again.", { error: true, ms: 8e3 });
      });
    };
    const debouncedSave = (field) => {
      dirtyFields[prefix].add(field);
      ch.cancelAutoSave();
      autoSaveTimer = setTimeout(() => save2(true), 350);
    };
    for (const [key, field] of Object.entries(ch.fields)) {
      const input = inputs[key];
      input?.addEventListener("input", () => debouncedSave(field));
      input?.addEventListener("change", () => {
        dirtyFields[prefix].add(field);
        save2(true);
      });
      input?.addEventListener("blur", () => {
        if (fieldsLoaded[prefix] || dirtyFields[prefix].size) save2(false);
      });
    }
    enabledEl?.addEventListener("change", () => {
      dirtyFields[prefix].add("enabled");
      save2(true);
    });
    const tokenEl = inputs.token;
    const eyeBtn = q("token-eye");
    if (tokenEl && !canMask) tokenEl.type = "password";
    eyeBtn?.addEventListener("click", () => {
      const reveal = canMask ? tokenEl.classList.contains("metagent-is-masked") : tokenEl.type === "password";
      if (canMask) tokenEl.classList.toggle("metagent-is-masked", !reveal);
      else tokenEl.type = reveal ? "text" : "password";
      eyeBtn.classList.toggle("is-revealed", reveal);
      eyeBtn.setAttribute("aria-pressed", reveal ? "true" : "false");
    });
    overlayEl.querySelectorAll(`#metagent-notif-pane-${ch.id} .metagent-notif-seg [data-view]`).forEach((btn) => btn.addEventListener("click", () => setView(overlayEl, prefix, btn.dataset.view)));
    overlayEl.querySelectorAll(`[data-open-guide="${prefix}"]`).forEach((btn) => btn.addEventListener("click", () => setView(overlayEl, prefix, "guide")));
    setView(overlayEl, prefix, views[prefix]);
    overlayEl.querySelector(`#metagent-btn-test-${ch.id}`)?.addEventListener("click", () => {
      const values = ch.read();
      const problem = ch.check(values);
      if (problem) {
        showAlertsNote(problem.error, { error: true, ms: 4e3 });
        const target = inputs[problem.key];
        if (target) {
          target.focus();
          target.classList.add("is-invalid");
          setTimeout(() => target.classList.remove("is-invalid"), 2e3);
        }
        return;
      }
      save2(true);
      flashTestButton(ch.id, "Sending…", ch.sendingMs);
      ch.test(values).then(
        (res) => {
          if (res?.ok) {
            flashTestButton(ch.id, "Delivered ✓");
            return;
          }
          const err = res?.error || `Unknown ${ch.label} Error`;
          showAlertsNote(`${ch.label}: ${err}`, { error: true, ms: 8e3 });
          flashTestButton(ch.id, "Failed ✕");
        },
        (err) => {
          const msg = err?.message || "No answer from MetAgent's background";
          showAlertsNote(`${ch.label}: ${msg}`, { error: true, ms: 8e3 });
          flashTestButton(ch.id, "Failed ✕");
        }
      );
    });
  }
  function buildNotificationsWindow(overlayEl) {
    overlayEl.append(notificationsWindowCard());
    fieldsLoaded = { tg: false, dc: false };
    dirtyFields = { tg: /* @__PURE__ */ new Set(), dc: /* @__PURE__ */ new Set() };
    const title = overlayEl.querySelector("#metagent-notif-title");
    activeSwitchTab = function(name) {
      const id = NOTIF_SECTIONS.some((s) => s.id === name) ? name : "telegram";
      for (const s of NOTIF_SECTIONS) {
        const on = s.id === id;
        const pane = overlayEl.querySelector(`#metagent-notif-pane-${s.id}`);
        pane?.classList.toggle("is-hidden", !on);
        if (on && pane) pane.scrollTop = 0;
        if (on && title) title.textContent = s.title;
      }
      state.notificationsActiveTab = id;
    };
    wireChannel(overlayEl, "tg");
    wireChannel(overlayEl, "dc");
    overlayEl.querySelector("#metagent-btn-clear-watchlist")?.addEventListener("click", () => watchlist.clear());
    return overlayEl.querySelector("#metagent-notifications-card");
  }
  function switchNotifTab(name) {
    activeSwitchTab?.(name);
  }
  function loadNotificationsData() {
    dirtyFields = { tg: /* @__PURE__ */ new Set(), dc: /* @__PURE__ */ new Set() };
    for (const [prefix, ch] of Object.entries(CHANNELS)) {
      ch.get().then((res) => {
        const edited = dirtyFields[prefix];
        for (const [key, field] of Object.entries(ch.fields)) {
          if (edited.has(field)) continue;
          const input = $(`metagent-${prefix}-${key}`);
          if (input) input.value = res[field];
        }
        if (!edited.has("enabled")) {
          const enabledInput = $(`metagent-${prefix}-enabled`);
          if (enabledInput) enabledInput.checked = res.enabled;
        }
        if (res.fromStorage) fieldsLoaded[prefix] = true;
        updateChip(prefix, ch.read ? ch.read() : res);
      });
    }
    watchlist.load().then(renderWatchlist);
  }
  var unwatchList = null;
  function mountNotifications(container, tab) {
    buildNotificationsWindow(container);
    state.isNotificationsOpen = true;
    loadNotificationsData();
    switchNotifTab((typeof tab === "string" ? tab : null) || state.notificationsActiveTab || "telegram");
    unwatchList?.();
    unwatchList = watchlist.watch((list) => {
      if (state.isNotificationsOpen) renderWatchlist(list);
    });
  }
  function showNotifications(tab) {
    state.isNotificationsOpen = true;
    if (typeof tab === "string") switchNotifTab(tab);
    watchlist.load().then(renderWatchlist);
  }
  function hideNotifications() {
    if (!state.isNotificationsOpen) return;
    state.isNotificationsOpen = false;
    saveChannelsNow();
  }
  function saveChannelsNow() {
    for (const [prefix, ch] of Object.entries(CHANNELS)) {
      ch.cancelAutoSave?.();
      if (!ch.read) continue;
      if (fieldsLoaded[prefix]) {
        ch.save(ch.read());
      } else if (dirtyFields[prefix].size) {
        const values = ch.read();
        const partial = {};
        for (const field of dirtyFields[prefix]) partial[field] = values[field];
        ch.save(partial);
      }
    }
  }

  // src/popup/menus.js
  var KINDS = {
    settings: {
      panel: "metagent-settings-overlay",
      menu: "metagent-popup-settings-menu",
      label: "Settings sections",
      /** @type {readonly Section[]} */
      sections: SETTINGS_SECTIONS,
      card: ".metagent-settings-card",
      mount: (panel2, id) => mountSettings(panel2, id),
      show: (id) => showSettings(id),
      hide: () => hideSettings()
    },
    alerts: {
      panel: "metagent-notifications-overlay",
      menu: "metagent-popup-alerts-menu",
      label: "Alert sections",
      /** @type {readonly Section[]} */
      sections: NOTIF_SECTIONS,
      card: ".metagent-notifications-card",
      mount: (panel2, id) => mountNotifications(panel2, id),
      show: (id) => showNotifications(id),
      hide: () => hideNotifications()
    }
  };
  var view3 = {
    settings: { section: null, mounted: false, built: false },
    alerts: { section: null, mounted: false, built: false }
  };
  var sectionOf = (kind, id) => KINDS[kind].sections.find((s) => s.id === id) || null;
  var panelOf = (kind) => $(KINDS[kind].panel);
  var openSectionOf = (kind) => view3[kind]?.section ?? null;
  function row(kind, section) {
    return h(
      "button",
      {
        type: "button",
        id: `metagent-popup-row-${section.id}`,
        class: "metagent-popup-row metagent-popup-menu-row",
        onclick: () => openSection(kind, section.id)
      },
      h("span", { class: "metagent-popup-row-icon", "aria-hidden": "true" }, icon(section.icon, { size: 16 })),
      h(
        "span",
        { class: "metagent-popup-row-text" },
        h("span", { class: "metagent-popup-row-label", text: section.label }),
        section.hint && h("span", { class: "metagent-popup-row-hint", text: section.hint })
      ),
      h("span", { class: "metagent-popup-row-value" }),
      h("span", { class: "metagent-popup-row-arrow", "aria-hidden": "true" }, icon("chevronRight", { size: 14 }))
    );
  }
  function buildMenu(kind) {
    const k = KINDS[kind];
    const groups = [...new Set(k.sections.map((s) => s.group))];
    return h(
      "div",
      { id: k.menu, class: "metagent-popup-menu", role: "navigation", "aria-label": k.label },
      groups.map((group, i) => {
        const headingId = `${k.menu}-group-${i}`;
        return h(
          "section",
          { class: "metagent-popup-group", "aria-labelledby": headingId },
          h("h2", { id: headingId, class: "metagent-popup-eyebrow", text: group }),
          h(
            "div",
            { class: "metagent-popup-card metagent-popup-rows" },
            k.sections.filter((s) => s.group === group).map((s) => row(kind, s))
          )
        );
      })
    );
  }
  function setValue(id, text, tone) {
    const el = $(`metagent-popup-row-${id}`)?.querySelector(".metagent-popup-row-value");
    if (!el) return;
    el.textContent = text;
    el.className = `metagent-popup-row-value is-${tone}`;
  }
  function refreshDirtyDots() {
    for (const s of SETTINGS_SECTIONS) {
      const btn = $(`metagent-popup-row-${s.id}`);
      if (!btn) continue;
      const dot = btn.querySelector(".metagent-sw-dirty-dot");
      const dirty = isSettingsSectionDirty(s.id);
      if (dirty && !dot) {
        btn.querySelector(".metagent-popup-row-label")?.after(
          h("span", { class: "metagent-sw-dirty-dot", role: "img", "aria-label": "Unsaved changes" })
        );
      }
      if (!dirty && dot) dot.remove();
    }
  }
  var alertsSeq = 0;
  async function refreshAlertValues() {
    const seq = ++alertsSeq;
    const [tg, dc, list] = await Promise.all([
      getNotificationSettings().catch(() => null),
      getDiscordSettings().catch(() => null),
      watchlist.load().catch(() => [])
    ]);
    if (seq !== alertsSeq) return;
    const channel = (s, ready) => !s || !ready(s) ? ["Not set up", "muted"] : s.enabled === false ? ["Off", "muted"] : ["On", "ok"];
    setValue("telegram", ...channel(tg, (s) => isTelegramBotToken(s.token) && isTelegramChatId(s.chatId)));
    setValue("discord", ...channel(dc, (s) => isDiscordBotToken(s.token) && isDiscordSnowflake(s.userId)));
    renderWatchCount(list);
  }
  function renderWatchCount(list) {
    const n2 = Array.isArray(list) ? list.length : 0;
    setValue("watchlist", n2 === 0 ? "No tokens" : n2 === 1 ? "1 token" : `${n2} tokens`, n2 ? "ok" : "muted");
  }
  function ensureMenu(kind) {
    const v = view3[kind];
    if (v.built) return;
    const panel2 = panelOf(kind);
    if (!panel2) return;
    panel2.prepend(buildMenu(kind));
    v.built = true;
    if (kind === "settings") {
      settingsUi.onDirtyChange = refreshDirtyDots;
    } else {
      watchlist.watch(renderWatchCount);
      const channelKeys = /* @__PURE__ */ new Set([...TELEGRAM_KEYS, ...DISCORD_KEYS, KEYS.watchlist]);
      extApi.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && Object.keys(changes).some((key) => channelKeys.has(key))) refreshAlertValues();
      });
    }
  }
  function showList(kind, { focusRow = null } = {}) {
    ensureMenu(kind);
    const v = view3[kind];
    if (v.section) KINDS[kind].hide();
    v.section = null;
    const panel2 = panelOf(kind);
    if (panel2) panel2.dataset.view = "list";
    if (kind === "alerts") refreshAlertValues();
    else refreshDirtyDots();
    if (focusRow) $(`metagent-popup-row-${focusRow}`)?.focus();
  }
  function openSection(kind, id) {
    const section = sectionOf(kind, id);
    if (!section) return showList(kind);
    ensureMenu(kind);
    const k = KINDS[kind];
    const v = view3[kind];
    const panel2 = panelOf(kind);
    if (!panel2) return;
    panel2.dataset.view = "section";
    v.section = section.id;
    if (!v.mounted) {
      v.mounted = true;
      k.mount(panel2, section.id);
      addBackButton(kind);
    } else {
      k.show(section.id);
    }
    panel2.querySelector(".metagent-popup-back")?.focus({ preventScroll: true });
  }
  function addBackButton(kind) {
    const header = panelOf(kind)?.querySelector(`${KINDS[kind].card} .metagent-modal-header`);
    if (!header || header.querySelector(".metagent-popup-back")) return;
    header.prepend(h("button", {
      type: "button",
      class: "metagent-popup-back",
      "aria-label": "Back",
      onclick: () => back2(kind)
    }, icon("chevronLeft", { size: 18 })));
  }
  function back2(kind) {
    const from = view3[kind]?.section;
    if (!from) return false;
    showList(kind, { focusRow: from });
    return true;
  }
  function enterTab(kind, section) {
    if (section && sectionOf(kind, section)) openSection(kind, section);
    else showList(kind);
  }
  function leaveTab(kind) {
    const v = view3[kind];
    if (v.section) KINDS[kind].hide();
    v.section = null;
  }

  // src/settings/backup.js
  var backup = {
    FORMAT: "metagent-backup",
    VERSION: 2,
    FILE_NAME: "metagent-backup.json",
    // The colour preset is optional in the file: a missing or unknown id leaves the current one
    checkTheme(input) {
      return typeof input === "string" && themePresets.some((p) => p.id === input) ? input : null;
    },
    // The window corner is optional too (src/widget/position.js)
    checkCorner(input) {
      return typeof input === "string" && WIDGET_CORNERS.includes(input) ? input : null;
    },
    build({ quickfill, hotkeys, telegram: telegram2, discord: discord2, theme, corner }) {
      const main = {};
      for (const id of Object.keys(defaultHotkeys)) {
        const hk = hotkeys?.[id] || defaultHotkeys[id];
        main[id] = { code: hk.code, keyChar: hk.keyChar, alt: !!hk.alt, ctrl: !!hk.ctrl, shift: !!hk.shift };
      }
      return JSON.stringify({
        format: backup.FORMAT,
        version: backup.VERSION,
        quickfill: { ...quickfill, version: SETTINGS_VERSION },
        hotkeys: main,
        telegram: {
          token: String(telegram2?.token || "").trim(),
          chatId: String(telegram2?.chatId || "").trim(),
          enabled: telegram2?.enabled !== false
        },
        discord: {
          token: String(discord2?.token || "").trim(),
          userId: String(discord2?.userId || "").trim(),
          enabled: discord2?.enabled !== false
        },
        theme: backup.checkTheme(theme) || "default",
        corner: backup.checkCorner(corner) || DEFAULT_WIDGET_CORNER
      }, null, 2);
    },
    // Every main window action must be present; names and descriptions come from the defaults, never the file
    checkMainHotkeys(input) {
      const invalid = { error: "This backup has invalid main window hotkeys." };
      if (!input || typeof input !== "object" || Array.isArray(input)) return invalid;
      const out = {};
      for (const [id, def] of Object.entries(defaultHotkeys)) {
        const hk = fromStored(input[id], def);
        if (!hk || checkKey(hk)) return invalid;
        out[id] = hk;
      }
      if (Object.keys(findConflicts(out)).length) return { error: "Two main window hotkeys in this backup use the same keys." };
      return { hotkeys: out };
    },
    checkTelegram(input) {
      if (!input || typeof input !== "object") return { error: "This backup has invalid Telegram settings." };
      const token = typeof input.token === "string" ? input.token.trim() : null;
      const chatId = typeof input.chatId === "string" ? input.chatId.trim() : null;
      if (token === null || token && !isTelegramBotToken(token)) return { error: "The Telegram bot token in this backup is invalid." };
      if (chatId === null || chatId && !isTelegramChatId(chatId)) return { error: "The Telegram chat ID in this backup is invalid." };
      if (typeof input.enabled !== "boolean") return { error: "This backup has invalid Telegram settings." };
      return { telegram: { token, chatId, enabled: input.enabled } };
    },
    // Discord in a backup: missing in files from before Discord alerts (returns {}, nothing changes);
    // present, it must be valid like Telegram. Empty token or user id is fine (not set up).
    checkDiscord(input) {
      if (input === void 0) return {};
      const invalid = { error: "This backup has invalid Discord settings." };
      if (!input || typeof input !== "object") return invalid;
      const token = typeof input.token === "string" ? input.token.trim() : null;
      const userId = typeof input.userId === "string" ? input.userId.trim() : null;
      if (token === null || token && !isDiscordBotToken(token)) return { error: "The Discord bot token in this backup is invalid." };
      if (userId === null || userId && !isDiscordSnowflake(userId)) return { error: "The Discord user ID in this backup is invalid." };
      if (typeof input.enabled !== "boolean") return invalid;
      return { discord: { token, userId, enabled: input.enabled } };
    },
    // All-or-nothing: returns { quickfill, hotkeys?, telegram?, discord?, theme?, corner? } or { error }.
    // hotkeys/telegram are missing for an old Quick Fill-only file; discord for a file from before
    // Discord alerts; theme and corner when the file has none or one this version doesn't know.
    parse(text) {
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        return { error: "This file isn't valid JSON." };
      }
      if (data?.format === EXPORT_FORMAT) {
        const legacy = parseImport(text);
        return legacy.error ? legacy : { quickfill: legacy.settings };
      }
      if (!data || typeof data !== "object" || data.format !== backup.FORMAT) return { error: "This isn't a MetAgent backup." };
      if (data.version !== backup.VERSION) return { error: "This backup is from an unsupported version." };
      if (data.quickfill?.version !== SETTINGS_VERSION) return { error: "This backup has invalid Quick Fill settings." };
      const quickfill = checkImportedSettings(data.quickfill);
      if (quickfill.error) return quickfill;
      const hotkeys = backup.checkMainHotkeys(data.hotkeys);
      if (hotkeys.error) return hotkeys;
      const telegram2 = backup.checkTelegram(data.telegram);
      if (telegram2.error) return telegram2;
      const discord2 = backup.checkDiscord(data.discord);
      if (discord2.error) return discord2;
      const theme = backup.checkTheme(data.theme);
      const corner = backup.checkCorner(data.corner);
      return {
        quickfill: quickfill.settings,
        hotkeys: hotkeys.hotkeys,
        telegram: telegram2.telegram,
        ...discord2.discord && { discord: discord2.discord },
        ...theme && { theme },
        ...corner && { corner }
      };
    }
  };

  // src/settings/general.js
  var local = {
    walletNote: null,
    // { text, kind } below the wallet field
    importCandidate: null,
    importError: null
  };
  function card2(title, description, ...children) {
    return h(
      "div",
      { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { class: "metagent-sw-card-title", text: title }),
      description && h("p", { class: "metagent-sw-hint", text: description }),
      ...children
    );
  }
  function renderTheme() {
    const current = getThemeId();
    const group = h("div", {
      class: "metagent-sw-theme-grid",
      role: "radiogroup",
      "aria-labelledby": "metagent-sw-theme-title",
      onkeydown: onThemeKey
    }, themePresets.map((p) => {
      const checked = p.id === current;
      return h(
        "button",
        {
          type: "button",
          id: `metagent-sw-theme-${p.id}`,
          class: "metagent-sw-theme",
          role: "radio",
          "aria-checked": String(checked),
          tabindex: checked ? "0" : "-1",
          "data-theme": p.id,
          onclick: () => selectTheme(p.id)
        },
        // Fixed preset constants, never user input
        h(
          "span",
          { class: "metagent-sw-theme-stripe", "aria-hidden": "true" },
          h("span", { style: `background: ${p.primary}` }),
          h("span", { style: `background: ${p.secondary}` }),
          h("span", { style: `background: ${p.tertiary}` })
        ),
        h("span", { class: "metagent-sw-theme-name", text: p.name })
      );
    }));
    return h(
      "div",
      { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { id: "metagent-sw-theme-title", class: "metagent-sw-card-title", text: "Colours" }),
      group
    );
  }
  function selectTheme(id, { focus = false } = {}) {
    saveTheme(id);
    markTheme(id, focus);
  }
  function markTheme(id, focus = false) {
    const group = settingsUi.root?.querySelector(".metagent-sw-theme-grid");
    if (!group) return;
    for (const btn of group.querySelectorAll(".metagent-sw-theme")) {
      const on = btn.dataset.theme === id;
      btn.setAttribute("aria-checked", String(on));
      btn.tabIndex = on ? 0 : -1;
      if (on && focus) btn.focus();
    }
  }
  onThemeChange((id) => markTheme(id));
  function onThemeKey(e) {
    const ids = themePresets.map((p) => p.id);
    const at = ids.indexOf(e.target.dataset?.theme);
    if (at < 0) return;
    let next = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (at + 1) % ids.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (at - 1 + ids.length) % ids.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = ids.length - 1;
    if (next === null) return;
    e.preventDefault();
    selectTheme(ids[next], { focus: true });
  }
  var CORNER_LABELS = {
    "top-left": "Top left",
    "top-right": "Top right",
    "bottom-left": "Bottom left",
    "bottom-right": "Bottom right"
  };
  function renderCorner() {
    const current = getWidgetCorner();
    const group = h("div", {
      class: "metagent-sw-corner-grid",
      role: "radiogroup",
      "aria-labelledby": "metagent-sw-corner-title",
      onkeydown: onCornerKey
    }, WIDGET_CORNERS.map((corner) => {
      const checked = corner === current;
      return h(
        "button",
        {
          type: "button",
          id: `metagent-sw-corner-${corner}`,
          class: "metagent-sw-corner",
          role: "radio",
          "aria-checked": String(checked),
          tabindex: checked ? "0" : "-1",
          "data-corner": corner,
          onclick: () => selectCorner(corner)
        },
        h("span", { class: "metagent-sw-corner-screen", "aria-hidden": "true" }),
        h("span", { class: "metagent-sw-corner-name", text: CORNER_LABELS[corner] })
      );
    }));
    return h(
      "div",
      { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { id: "metagent-sw-corner-title", class: "metagent-sw-card-title", text: "Window position" }),
      h("p", { class: "metagent-sw-hint", text: "Bottom right by default. Collapsing folds the window toward its edge: up at the top, down at the bottom." }),
      group
    );
  }
  function selectCorner(corner, { focus = false } = {}) {
    saveWidgetCorner(corner);
    const group = settingsUi.root?.querySelector(".metagent-sw-corner-grid");
    if (!group) return;
    for (const btn of group.querySelectorAll(".metagent-sw-corner")) {
      const on = btn.dataset.corner === corner;
      btn.setAttribute("aria-checked", String(on));
      btn.tabIndex = on ? 0 : -1;
      if (on && focus) btn.focus();
    }
  }
  function onCornerKey(e) {
    const at = e.target.dataset?.corner;
    if (!WIDGET_CORNERS.includes(at)) return;
    let [edge, side] = at.split("-");
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") side = side === "left" ? "right" : "left";
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") edge = edge === "top" ? "bottom" : "top";
    else if (e.key === "Home") [edge, side] = WIDGET_CORNERS[0].split("-");
    else if (e.key === "End") [edge, side] = (WIDGET_CORNERS.at(-1) || "bottom-right").split("-");
    else return;
    e.preventDefault();
    selectCorner(`${edge}-${side}`, { focus: true });
  }
  function renderWallet() {
    const id = "metagent-sw-wallet";
    const note = local.walletNote || {
      text: "Public address only. Never paste a private key or seed phrase.",
      kind: "hint"
    };
    return card2(
      "Wallet",
      null,
      h(
        "div",
        { class: "metagent-sw-field" },
        h("label", { class: "metagent-sw-label", for: id, text: "Wallet address (public)" }),
        h("input", {
          id,
          class: "metagent-sw-input metagent-sw-input-mono",
          type: "text",
          spellcheck: "false",
          autocomplete: "off",
          placeholder: "Your public Solana address",
          value: settingsUi.qf.wallet,
          "aria-describedby": `${id}-note`,
          "aria-invalid": note.kind === "error" ? "true" : null,
          onchange: onWalletChange
        }),
        h("p", { id: `${id}-note`, class: note.kind === "error" ? "metagent-sw-error" : "metagent-sw-hint", text: note.text })
      )
    );
  }
  async function onWalletChange(e) {
    const value = e.target.value.trim();
    const error = checkWallet(value);
    if (error) {
      e.target.value = settingsUi.qf.wallet;
      local.walletNote = { text: error, kind: "error" };
      settingsUi.render();
      return;
    }
    const saved = await settingsUi.saveQf((s) => ({ ...s, wallet: value }));
    if (!saved) return;
    local.walletNote = { text: value ? "Saved." : "Wallet removed.", kind: "hint" };
    settingsUi.render();
  }
  function renderBackup() {
    const parts = [
      h(
        "div",
        { class: "metagent-sw-row" },
        h("button", { type: "button", id: "metagent-sw-export", class: "metagent-btn-freset", text: "Export backup", onclick: exportBackup }),
        h("button", {
          type: "button",
          id: "metagent-sw-import",
          class: "metagent-btn-freset",
          text: "Import backup",
          onclick: () => settingsUi.root.querySelector("#metagent-sw-import-file").click()
        })
      ),
      h("input", { id: "metagent-sw-import-file", type: "file", accept: "application/json,.json", hidden: true, onchange: onImportFile })
    ];
    if (local.importCandidate) {
      const question = local.importCandidate.hotkeys ? `Replace all current strategies, the wallet, all hotkeys and your ${local.importCandidate.discord ? "Telegram and Discord" : "Telegram"} settings with this backup?` : "This is an older Quick Fill backup. Replace all current strategies, strategy hotkeys and the wallet with it? Main window hotkeys, Telegram and Discord stay as they are.";
      parts.push(h(
        "div",
        { class: "metagent-sw-confirm", role: "alert" },
        h("p", { text: question }),
        h(
          "div",
          { class: "metagent-sw-row" },
          h("button", {
            type: "button",
            id: "metagent-sw-import-keep",
            class: "metagent-btn-freset",
            text: "Keep current",
            onclick: () => {
              local.importCandidate = null;
              settingsUi.render();
            }
          }),
          h("button", { type: "button", id: "metagent-sw-import-replace", class: "metagent-btn-fapply", text: "Replace", onclick: confirmImport })
        )
      ));
    }
    if (local.importError) parts.push(h("p", { class: "metagent-sw-error", role: "alert", text: local.importError }));
    parts.push(h("p", { class: "metagent-sw-hint", text: "The file contains your Telegram and Discord bot tokens. Don't share it or upload it anywhere." }));
    return card2("Backup", "Strategies, wallet, hotkeys, Telegram, Discord, colours and window position. Stored only in this browser. Filters and watchlist not included.", ...parts);
  }
  function exportBackup() {
    Promise.all([getNotificationSettings(), getDiscordSettings()]).then(([tg, dc]) => {
      const text = backup.build({
        quickfill: settingsUi.qf,
        hotkeys: state.hotkeys,
        telegram: { token: tg.token, chatId: tg.chatId, enabled: tg.enabled },
        discord: { token: dc.token, userId: dc.userId, enabled: dc.enabled },
        theme: getThemeId(),
        corner: getWidgetCorner()
      });
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = h("a", { href: url, download: backup.FILE_NAME });
      shadowHost().append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      settingsUi.setMessage("Backup saved to your downloads.", "ok");
    });
  }
  function onImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    local.importCandidate = null;
    local.importError = null;
    if (file.size > 256 * 1024) {
      local.importError = "This file is too large to be a MetAgent backup.";
      settingsUi.render();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = backup.parse(String(reader.result));
      if (result.error) local.importError = result.error;
      else local.importCandidate = result;
      settingsUi.render();
      $(local.importCandidate ? "metagent-sw-import-keep" : "metagent-sw-import")?.focus();
    };
    reader.onerror = () => {
      local.importError = "Couldn't read this file.";
      settingsUi.render();
    };
    reader.readAsText(file);
  }
  async function confirmImport() {
    const candidate = local.importCandidate;
    if (!candidate) return;
    local.importCandidate = null;
    const saved = await settingsUi.saveQf(() => candidate.quickfill);
    if (saved) {
      let hotkeysStored = true;
      if (candidate.hotkeys) {
        hotkeysStored = await saveHotkeys(candidate.hotkeys);
      }
      let telegramStored = true;
      if (candidate.telegram) {
        telegramStored = await saveNotificationSettings({
          token: candidate.telegram.token,
          chatId: candidate.telegram.chatId,
          enabled: candidate.telegram.enabled
        });
      }
      let discordStored = true;
      if (candidate.discord) {
        discordStored = await saveDiscordSettings({
          token: candidate.discord.token,
          userId: candidate.discord.userId,
          enabled: candidate.discord.enabled
        });
      }
      let themeStored = true;
      if (candidate.theme) themeStored = await saveTheme(candidate.theme);
      let cornerStored = true;
      if (candidate.corner) cornerStored = await saveWidgetCorner(candidate.corner);
      settingsUi.panes.hotkeys?.discardAll?.();
      settingsUi.panes.dlmm?.discardAll?.();
      settingsUi.panes.createDlmm?.discardAll?.();
      settingsUi.panes.createDamm?.discardAll?.();
      settingsUi.panes.damm?.discardAll?.();
      const failed = [
        !hotkeysStored && "the main window hotkeys",
        !telegramStored && "the Telegram settings",
        !discordStored && "the Discord settings",
        !themeStored && "the colour preset",
        !cornerStored && "the window position"
      ].filter(Boolean);
      if (!failed.length) settingsUi.setMessage("Backup restored.", "ok");
      else settingsUi.setMessage(`Backup restored, but ${failed.join(", ").replace(/, ([^,]*)$/, " and $1")} couldn't be saved.`, "error");
    }
    settingsUi.render();
    $("metagent-sw-import")?.focus();
  }
  settingsUi.panes.general = {
    render() {
      return [
        renderTheme(),
        renderCorner(),
        renderWallet(),
        renderBackup()
      ];
    },
    actions() {
      return [];
    },
    onLeave() {
      const walletInput = (
        /** @type {HTMLInputElement | null} */
        $("metagent-sw-wallet")
      );
      const value = walletInput ? walletInput.value.trim() : null;
      if (value !== null && value !== settingsUi.qf.wallet && !checkWallet(value)) {
        settingsUi.saveQf((s) => ({ ...s, wallet: value }));
      }
      local.walletNote = null;
      local.importError = null;
      local.importCandidate = null;
    }
  };

  // src/settings/strategy-fields.js
  function switchRow({ id, label: label2, description = "", warn = false, checked, onChange, wide = false }) {
    const text = h("span", { class: "metagent-sw-label metagent-sw-label-inline", text: label2 });
    return h(
      "div",
      { class: `metagent-sw-field metagent-sw-field-check${wide ? " metagent-sw-field-wide" : ""}` },
      h(
        "label",
        { class: "metagent-sw-switch-row", for: id },
        description ? h(
          "span",
          { class: "metagent-sw-switch-text" },
          text,
          h("span", { class: warn ? "metagent-sw-hint metagent-sw-warn" : "metagent-sw-hint", text: description })
        ) : text,
        h(
          "span",
          { class: "metagent-switch" },
          h("input", { id, type: "checkbox", class: "metagent-switch-input", role: "switch", checked, onchange: (e) => onChange(e.target.checked) }),
          h("span", { class: "metagent-switch-track", "aria-hidden": "true" }, h("span", { class: "metagent-switch-thumb" }))
        )
      )
    );
  }
  var SELECT_EDGE_GAP = 8;
  var SELECT_MIN_HEIGHT = 80;
  var percentLabel = (v) => `${v}%`;
  function strategyFieldRenderers({ kind, local: local3, edit }) {
    function fieldId(name) {
      return `metagent-sw-${kind}-${name}`;
    }
    function renderText(field, draft, error) {
      const id = fieldId(field.name);
      const describedBy = [field.hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || null;
      return h(
        "div",
        { class: "metagent-sw-field" },
        h("label", { class: "metagent-sw-label", for: id, text: field.label }),
        h("input", {
          id,
          class: "metagent-sw-input",
          type: "text",
          inputmode: field.name === "name" ? "text" : "decimal",
          autocomplete: "off",
          spellcheck: "false",
          maxlength: field.name === "name" ? "24" : "16",
          value: draft[field.name],
          "aria-invalid": error ? "true" : null,
          "aria-describedby": describedBy,
          oninput: (e) => {
            edit(field.name, e.target.value);
            if (field.name === "name") {
              const label2 = settingsUi.root.querySelector(`#metagent-sw-${kind}-slot-${local3.slot} .metagent-sw-slot-name`);
              if (label2) label2.textContent = e.target.value || "Unnamed";
            }
          }
        }),
        field.hint && h("p", { id: `${id}-hint`, class: "metagent-sw-hint", text: field.hint }),
        error && h("p", { id: `${id}-error`, class: "metagent-sw-error", text: error })
      );
    }
    function renderCheck(field, draft) {
      return switchRow({
        id: fieldId(field.name),
        label: field.label,
        description: field.description,
        warn: field.warn,
        checked: !!draft[field.name],
        wide: field.wide,
        onChange: (checked) => edit(field.name, checked)
      });
    }
    function placeSelectList(trigger) {
      const list = trigger?.parentElement.querySelector(".metagent-sw-select-list");
      const pane = trigger?.closest(".metagent-sw-pane");
      if (!list || !pane) return;
      const paneBox = pane.getBoundingClientRect();
      const triggerBox = trigger.getBoundingClientRect();
      const below = paneBox.bottom - triggerBox.bottom - SELECT_EDGE_GAP;
      const above = triggerBox.top - paneBox.top - SELECT_EDGE_GAP;
      const opensUp = list.offsetHeight > below && above > below;
      const room = opensUp ? above : below;
      list.classList.toggle("metagent-sw-select-list-up", opensUp);
      if (list.offsetHeight > room) list.style.maxHeight = `${Math.max(SELECT_MIN_HEIGHT, room)}px`;
    }
    function staggerSelectRows(trigger) {
      const list = trigger?.parentElement.querySelector(".metagent-sw-select-list");
      if (!list) return;
      const box = list.getBoundingClientRect();
      const inView = [...list.children].filter((row2) => {
        const rowBox = row2.getBoundingClientRect();
        return rowBox.bottom > box.top && rowBox.top < box.bottom;
      });
      if (list.classList.contains("metagent-sw-select-list-up")) inView.reverse();
      inView.forEach((row2, i) => row2.style.setProperty("--metagent-select-row", i));
    }
    function renderSelect(field, draft, error) {
      const id = fieldId(field.name);
      const show = field.percent ? percentLabel : field.labelOf || ((v) => v);
      const isOpen = local3.openSelect === field.name;
      const current = draft[field.name];
      const close = (focusTrigger) => {
        local3.openSelect = null;
        settingsUi.render();
        if (focusTrigger) $(id)?.focus();
      };
      const choose = (value) => {
        edit(field.name, value);
        close(true);
      };
      const list = isOpen && h(
        "ul",
        { class: "metagent-sw-select-list", role: "listbox", "aria-labelledby": `${id}-label` },
        field.options.map((value) => h("li", {
          class: "metagent-sw-select-option",
          role: "option",
          tabindex: "0",
          "aria-selected": value === current ? "true" : "false",
          text: show(value),
          onclick: () => choose(value),
          onkeydown: (e) => {
            const moves = { ArrowDown: "nextElementSibling", ArrowUp: "previousElementSibling" };
            if (moves[e.key]) {
              e.preventDefault();
              e.currentTarget[moves[e.key]]?.focus();
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose(value);
            }
          }
        }))
      );
      const onFocusOut = (e) => {
        const box = e.currentTarget;
        setTimeout(() => {
          if (local3.openSelect !== field.name || box.contains(activeElement())) return;
          local3.openSelect = null;
          box.querySelector(".metagent-sw-select-list")?.remove();
          const trigger = box.querySelector(".metagent-sw-select-trigger");
          if (trigger) {
            trigger.setAttribute("aria-expanded", "false");
            const arrow = trigger.querySelector(".metagent-sw-select-arrow");
            if (arrow) arrow.textContent = "▼";
          }
        }, 0);
      };
      return h(
        "div",
        { class: "metagent-sw-field" },
        h("span", { id: `${id}-label`, class: "metagent-sw-label", text: field.label }),
        h(
          "div",
          { class: "metagent-sw-select", onfocusout: isOpen ? onFocusOut : null },
          h(
            "button",
            {
              id,
              type: "button",
              class: "metagent-sw-select-trigger",
              "aria-haspopup": "listbox",
              "aria-expanded": isOpen ? "true" : "false",
              "aria-labelledby": `${id}-label ${id}`,
              "aria-invalid": error ? "true" : null,
              disabled: field.options.length === 0,
              onclick: () => {
                const opening = local3.openSelect !== field.name;
                local3.openSelect = opening ? field.name : null;
                settingsUi.render();
                if (!opening) return;
                const trigger = $(id);
                placeSelectList(trigger);
                const selected = trigger?.parentElement.querySelector('[aria-selected="true"]') || trigger?.parentElement.querySelector('[role="option"]');
                (selected || trigger)?.focus();
                staggerSelectRows(trigger);
              }
            },
            h("span", { text: current ? show(current) : "Select" }),
            h("span", { class: "metagent-sw-select-arrow", "aria-hidden": "true", text: isOpen ? "▲" : "▼" })
          ),
          list
        ),
        error && h("p", { class: "metagent-sw-error", text: error })
      );
    }
    return { fieldId, renderText, renderCheck, renderSelect };
  }

  // src/settings/strategies.js
  var PAGES = {
    dlmm: {
      title: "DLMM positions",
      where: "Meteora DLMM pool pages."
    },
    createDlmm: {
      title: "Create DLMM",
      where: "Meteora Create DLMM page (Standard Pool)."
    },
    createDamm: {
      title: "Create DAMM v2",
      where: "Meteora Create DAMM v2 page (Standard Pool)."
    }
  };
  function strategyPane(kind) {
    const page = PAGES[kind];
    const local3 = {
      slot: 0,
      drafts: [],
      // per slot: edited copy, or null when unchanged
      errors: [],
      // per slot: { field: message }
      openSelect: null,
      armedDelete: null
      // slot whose trash button was clicked once (the next click deletes)
    };
    const { fieldId, renderText, renderCheck, renderSelect } = strategyFieldRenderers({ kind, local: local3, edit });
    const saved = (slot) => settingsUi.qf[kind][slot];
    const draftOf = (slot) => local3.drafts[slot] || saved(slot);
    const isSlotDirty = (slot) => !!local3.drafts[slot] && !deepEqual(local3.drafts[slot], saved(slot));
    function edit(field, value) {
      const slot = local3.slot;
      let draft = { ...draftOf(slot), [field]: value };
      draft = reconcileStrategy(kind, draft);
      local3.drafts[slot] = draft;
      if (local3.errors[slot]) delete local3.errors[slot][field];
      refreshDirtyMarks();
    }
    function refreshDirtyMarks() {
      const dirty = isSlotDirty(local3.slot);
      settingsUi.root.querySelector(`#metagent-sw-${kind}-slot-${local3.slot} .metagent-sw-dirty`)?.toggleAttribute("hidden", !dirty);
      settingsUi.refreshNavDirty();
      for (const id of [`metagent-sw-${kind}-save`, `metagent-sw-${kind}-discard`]) {
        const btn = $(id);
        if (btn) btn.disabled = !dirty;
      }
    }
    function selectSlot(slot) {
      local3.slot = slot;
      local3.openSelect = null;
      local3.armedDelete = null;
      settingsUi.message = null;
      settingsUi.render();
    }
    async function addStrategy2() {
      const result = await settingsUi.saveQf((s) => addStrategy(s, kind));
      if (!result) return;
      const slot = result[kind].length - 1;
      local3.drafts[slot] = null;
      local3.errors[slot] = null;
      selectSlot(slot);
      settingsUi.root.querySelector(`#metagent-sw-${kind}-slot-${slot}`)?.focus();
    }
    function renderAddButton() {
      const count = settingsUi.qf[kind].length;
      const max = MAX_STRATEGIES[kind];
      return h(
        "button",
        {
          type: "button",
          id: `metagent-sw-${kind}-add`,
          class: "metagent-sw-slot metagent-sw-slot-add",
          disabled: count >= max,
          onclick: addStrategy2
        },
        h("span", { class: "metagent-sw-slot-num", "aria-hidden": "true", text: "+" }),
        h("span", { class: "metagent-sw-slot-name", text: count >= max ? "Maximum reached" : "Add strategy" }),
        h("span", { class: "metagent-sw-hint", text: `${count} / ${max}` })
      );
    }
    const slotName = (slot) => draftOf(slot).name || "Unnamed";
    const deleteId = (slot) => `metagent-sw-${kind}-delete-${slot}`;
    const deleteAria = (slot) => `${local3.armedDelete === slot ? "Confirm deleting" : "Delete"} strategy ${slot + 1}`;
    const deleteTitle = (slot, only) => only ? "Every page keeps at least one strategy" : local3.armedDelete === slot ? "Click again to delete" : "Delete strategy";
    function armDelete(slot, armed) {
      if (!armed && local3.armedDelete !== slot) return;
      local3.armedDelete = armed ? slot : null;
      const button = $(deleteId(slot));
      if (!button) return;
      button.setAttribute("aria-label", deleteAria(slot));
      button.title = deleteTitle(slot, false);
      button.classList.toggle("metagent-sw-delete-armed", armed);
      if (armed) button.focus();
    }
    async function deleteStrategy(slot) {
      const name = slotName(slot);
      const wasLast = slot === settingsUi.qf[kind].length - 1;
      local3.armedDelete = null;
      const prevDrafts = [...local3.drafts];
      const prevErrors = [...local3.errors];
      const prevSlot = local3.slot;
      const nextLength = Math.max(1, settingsUi.qf[kind].length - 1);
      local3.drafts.splice(slot, 1);
      local3.errors.splice(slot, 1);
      if (slot < local3.slot) local3.slot -= 1;
      local3.slot = Math.min(local3.slot, nextLength - 1);
      local3.openSelect = null;
      const result = await settingsUi.saveQf((s) => removeStrategy(s, kind, slot));
      if (!result) {
        local3.drafts = prevDrafts;
        local3.errors = prevErrors;
        local3.slot = prevSlot;
        settingsUi.render();
        return;
      }
      local3.slot = Math.min(local3.slot, result[kind].length - 1);
      settingsUi.message = { text: `Deleted "${name}".${wasLast ? "" : " The strategies after it moved up one hotkey."}`, kind: "ok" };
      settingsUi.render();
      settingsUi.root.querySelector(`#metagent-sw-${kind}-slot-${local3.slot}`)?.focus();
    }
    function renderSlotList() {
      const list = h("div", { class: "metagent-sw-slots", role: "list", "aria-label": `${page.title} strategies` });
      settingsUi.qf[kind].forEach((_, slot) => {
        const draft = draftOf(slot);
        const current = slot === local3.slot;
        const only = settingsUi.qf[kind].length <= 1;
        list.append(h(
          "div",
          {
            class: `metagent-sw-slot-row${current ? " active" : ""}`,
            role: "listitem"
          },
          h(
            "button",
            {
              type: "button",
              id: `metagent-sw-${kind}-slot-${slot}`,
              class: "metagent-sw-slot",
              "aria-current": current ? "true" : null,
              onclick: () => selectSlot(slot)
            },
            // The unsaved marker is a dot on the number's corner, so the row never grows
            h(
              "span",
              { class: "metagent-sw-slot-num" },
              String(slot + 1),
              h("span", { class: "metagent-sw-dirty-dot metagent-sw-dirty", role: "img", "aria-label": "Unsaved changes", title: "Unsaved changes", hidden: !isSlotDirty(slot) })
            ),
            h(
              "span",
              { class: "metagent-sw-slot-text" },
              h("span", { class: "metagent-sw-slot-name", text: draft.name || "Unnamed" }),
              // Hotkey on a line under the name, so the narrow list keeps the name's width
              h(
                "span",
                { class: "metagent-sw-slot-meta" },
                h("span", { class: "metagent-kbd", text: settingsUi.qf.hotkeys[slot].label })
              )
            )
          ),
          h("button", {
            type: "button",
            id: deleteId(slot),
            class: `metagent-btn-icon metagent-sw-row-delete${local3.armedDelete === slot ? " metagent-sw-delete-armed" : ""}`,
            "aria-label": deleteAria(slot),
            title: deleteTitle(slot, only),
            disabled: only,
            onclick: () => local3.armedDelete === slot ? deleteStrategy(slot) : armDelete(slot, true),
            onblur: () => armDelete(slot, false)
          }, icon("trash", { size: 16 }))
        ));
      });
      return list;
    }
    function renderForm() {
      const slot = local3.slot;
      const draft = draftOf(slot);
      const errors = local3.errors[slot] || {};
      const grid = h("div", { class: "metagent-sw-form-grid" });
      for (const field of strategyFields(kind, draft)) {
        const error = errors[field.name];
        if (field.type === "text") grid.append(renderText(field, draft, error));
        else if (field.type === "select") grid.append(renderSelect(field, draft, error));
        else grid.append(renderCheck(field, draft));
      }
      return h(
        "div",
        { class: "metagent-filter-card metagent-sw-card metagent-sw-form" },
        h(
          "div",
          { class: "metagent-sw-form-head" },
          h("h3", { class: "metagent-sw-card-title", text: `Strategy ${slot + 1}` })
        ),
        grid
      );
    }
    async function save2() {
      const slot = local3.slot;
      const trimmed = {};
      for (const [field, value] of Object.entries(draftOf(slot))) trimmed[field] = typeof value === "string" ? value.trim() : value;
      const errors = validateStrategy(kind, trimmed);
      if (Object.keys(errors).length) {
        local3.drafts[slot] = trimmed;
        local3.errors[slot] = errors;
        local3.openSelect = null;
        settingsUi.message = { text: "Fix the marked fields, then save again.", kind: "error" };
        settingsUi.render();
        settingsUi.card.querySelector('.metagent-sw-pane [aria-invalid="true"]')?.focus();
        return;
      }
      const result = await settingsUi.saveQf((s) => {
        const list = [...s[kind]];
        list[slot] = trimmed;
        return { ...s, [kind]: list };
      });
      if (!result) return;
      local3.drafts[slot] = null;
      local3.errors[slot] = null;
      settingsUi.message = { text: `Saved "${trimmed.name}". Open Meteora tabs use it right away.`, kind: "ok" };
      settingsUi.render();
    }
    function discard() {
      local3.drafts[local3.slot] = null;
      local3.errors[local3.slot] = null;
      local3.openSelect = null;
      settingsUi.message = null;
      settingsUi.render();
    }
    return {
      render() {
        if (local3.slot >= settingsUi.qf[kind].length) local3.slot = 0;
        local3.drafts = local3.drafts.map((d, i) => d && !deepEqual(d, saved(i)) ? d : null);
        return [
          h(
            "div",
            { class: "metagent-sw-split" },
            h(
              "div",
              { class: "metagent-sw-slot-column" },
              h("p", { class: "metagent-sw-intro metagent-sw-intro-side", text: page.where }),
              renderSlotList(),
              renderAddButton()
            ),
            renderForm()
          )
        ];
      },
      actions() {
        const dirty = isSlotDirty(local3.slot);
        return [
          h("button", { type: "button", id: `metagent-sw-${kind}-discard`, class: "metagent-btn-freset", text: "Discard changes", disabled: !dirty, onclick: discard }),
          h("button", { type: "button", id: `metagent-sw-${kind}-save`, class: "metagent-btn-fapply", text: "Save strategy", disabled: !dirty, onclick: save2 })
        ];
      },
      isDirty() {
        return !!settingsUi.qf && settingsUi.qf[kind].some((_, i) => isSlotDirty(i));
      },
      onEscape() {
        if (local3.armedDelete !== null) {
          armDelete(local3.armedDelete, false);
          return true;
        }
        if (!local3.openSelect) return false;
        const id = fieldId(local3.openSelect);
        local3.openSelect = null;
        settingsUi.render();
        $(id)?.focus();
        return true;
      },
      onLeave() {
        local3.openSelect = null;
        local3.armedDelete = null;
      },
      discardAll() {
        local3.drafts = [];
        local3.errors = [];
        local3.openSelect = null;
        local3.armedDelete = null;
      }
    };
  }
  settingsUi.panes.dlmm = strategyPane("dlmm");
  settingsUi.panes.createDlmm = strategyPane("createDlmm");
  settingsUi.panes.createDamm = strategyPane("createDamm");

  // src/settings/damm-pane.js
  var damm = { percentDraft: null, percentError: null };
  function commitPercent() {
    if (damm.percentDraft == null) return;
    const text = damm.percentDraft.trim();
    if (checkDammPercent(text)) return;
    damm.percentDraft = null;
    damm.percentError = null;
    if (text === settingsUi.qf.dammPercent) return;
    settingsUi.saveQf((s) => ({ ...s, dammPercent: text }));
  }
  settingsUi.panes.damm = {
    render() {
      const id = "metagent-sw-damm-percent";
      const value = damm.percentDraft ?? settingsUi.qf.dammPercent;
      return [
        h("p", { class: "metagent-sw-intro", text: "Meteora DAMM v2 pool pages. Strategy hotkey 1 fills it." }),
        h(
          "div",
          { class: "metagent-filter-card metagent-sw-card" },
          h("h3", { class: "metagent-sw-card-title", text: "Amount" }),
          h(
            "div",
            { class: "metagent-sw-field metagent-sw-field-narrow" },
            h("label", { class: "metagent-sw-label", for: id, text: "Token amount (% of your balance)" }),
            h("input", {
              id,
              class: "metagent-sw-input",
              type: "text",
              inputmode: "decimal",
              autocomplete: "off",
              maxlength: "6",
              value,
              "aria-invalid": damm.percentError ? "true" : null,
              "aria-describedby": `${id}-note`,
              oninput: (e) => {
                const text = e.target.value.trim();
                damm.percentDraft = e.target.value;
                damm.percentError = checkDammPercent(text);
                const note = $(`${id}-note`);
                if (note) {
                  note.textContent = damm.percentError || "";
                  note.className = damm.percentError ? "metagent-sw-error" : "metagent-sw-hint";
                }
                e.target.setAttribute("aria-invalid", damm.percentError ? "true" : "false");
              },
              onchange: commitPercent
            }),
            h("p", {
              id: `${id}-note`,
              class: damm.percentError ? "metagent-sw-error" : "metagent-sw-hint",
              text: damm.percentError || ""
            })
          ),
          !settingsUi.qf.wallet && h("p", { class: "metagent-sw-warn", text: "Needs your wallet address (General tab) to read the balance." })
        ),
        h(
          "div",
          { class: "metagent-filter-card metagent-sw-card" },
          h("h3", { class: "metagent-sw-card-title", text: "Behaviour" }),
          switchRow({
            id: "metagent-sw-damm-autofill",
            label: "Fill automatically when a pool page opens",
            description: "Stops as soon as you type an amount yourself.",
            checked: settingsUi.qf.dammAutoFill,
            onChange: (on) => settingsUi.saveQf((s) => ({ ...s, dammAutoFill: on }))
          }),
          switchRow({
            id: "metagent-sw-damm-autostart",
            label: AUTO_START_LABEL,
            description: "Not on page load. You still approve in your wallet.",
            warn: true,
            checked: settingsUi.qf.dammAutoStart,
            onChange: (on) => settingsUi.saveQf((s) => ({ ...s, dammAutoStart: on }))
          }),
          switchRow({
            id: "metagent-sw-damm-risk",
            label: "Auto-tick Meteora's unverified-token warning",
            description: "Removes a safety prompt. Only turn this on if you check tokens yourself.",
            warn: true,
            checked: settingsUi.qf.autoTickRisk,
            onChange: (on) => settingsUi.saveQf((s) => ({ ...s, autoTickRisk: on }))
          })
        )
      ];
    },
    actions() {
      return [];
    },
    onLeave() {
      commitPercent();
      damm.percentDraft = null;
      damm.percentError = null;
    },
    discardAll() {
      damm.percentDraft = null;
      damm.percentError = null;
    }
  };

  // src/settings/hotkeys.js
  var MODIFIER = /^(Alt|Control|Shift|Meta|OS)(Left|Right)?$/;
  var clone = (v) => structuredClone(v);
  var SLOT_USE = [
    "DLMM strategy 1 · Create strategy 1 · DAMM v2 Fill",
    "DLMM strategy 2 · Create strategy 2",
    "DLMM strategy 3 · Create strategy 3",
    "DLMM strategy 4",
    "DLMM strategy 5"
  ];
  var local2 = {
    main: null,
    // draft of the main window hotkeys
    slots: null,
    // draft of the 5 strategy hotkeys
    recording: null,
    // { group: "main" | "slots", id }
    mainErrors: {},
    // id -> why the last key pressed for it was refused
    slotErrors: {}
  };
  var savedMain = () => state.hotkeys || defaultHotkeys;
  function initDrafts() {
    local2.main = clone(savedMain());
    local2.slots = clone(settingsUi.qf.hotkeys);
    local2.mainErrors = {};
    local2.slotErrors = {};
  }
  function isDirty() {
    if (!local2.main || !settingsUi.qf) return false;
    return !deepEqual(local2.main, savedMain()) || !deepEqual(local2.slots, settingsUi.qf.hotkeys);
  }
  function onRecordKeyDown(e) {
    const rec = local2.recording;
    if (!rec || !state.isSettingsOpen) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      const back3 = rec;
      setRecording(null);
      settingsUi.render();
      focusRecorder(back3);
      return;
    }
    if (MODIFIER.test(e.code) || ["Alt", "Control", "Shift", "Meta"].includes(e.key)) return;
    const pressed = fromEvent(e);
    if (rec.group === "main") {
      const error = checkKey(pressed);
      if (error) local2.mainErrors[rec.id] = error;
      else {
        delete local2.mainErrors[rec.id];
        local2.main[rec.id] = { ...local2.main[rec.id], ...pressed };
      }
    } else {
      const hk = fromStored(pressed);
      const others = local2.slots.filter((_, i) => i !== rec.id);
      const error = hk ? checkHotkey(hk, others) : "Press a key";
      if (error) local2.slotErrors[rec.id] = error;
      else {
        delete local2.slotErrors[rec.id];
        local2.slots[rec.id] = hk;
      }
    }
    setRecording(null);
    settingsUi.render();
    focusRecorder(rec);
  }
  var recordKeyBound = false;
  function setRecording(next) {
    local2.recording = next;
    state.isRecordingHotkey = next ? `${next.group}:${next.id}` : null;
    if (typeof window === "undefined") return;
    if (next && !recordKeyBound) {
      window.addEventListener("keydown", onRecordKeyDown, true);
      recordKeyBound = true;
    } else if (!next && recordKeyBound) {
      window.removeEventListener("keydown", onRecordKeyDown, true);
      recordKeyBound = false;
    }
  }
  function stopHotkeyRecorder() {
    setRecording(null);
  }
  function recorderId(rec) {
    return `metagent-sw-hk-${rec.group}-${rec.id}`;
  }
  function focusRecorder(rec) {
    $(recorderId(rec))?.focus();
  }
  function kbd(text) {
    const parts = String(text || "").split(" + ");
    const out = [];
    parts.forEach((part, i) => {
      if (i) out.push(h("span", { class: "metagent-sw-kbd-plus", text: "+" }));
      out.push(h("span", { class: "metagent-kbd", text: part.trim() }));
    });
    return out;
  }
  function recorderButton(rec, text, name, warning) {
    const isRec = local2.recording?.group === rec.group && local2.recording?.id === rec.id;
    return h("button", {
      type: "button",
      id: recorderId(rec),
      class: `metagent-hotkey-btn${isRec ? " is-recording" : ""}`,
      "aria-label": isRec ? `Recording ${name}. Press the new keys, or Escape to cancel.` : `Change ${name}, currently ${text}${warning ? `. ${warning.text}` : ""}`,
      title: !isRec && warning ? warning.text : null,
      onclick: () => {
        setRecording(isRec ? null : rec);
        settingsUi.render();
        focusRecorder(rec);
      }
    }, isRec ? h("span", { text: "Press keys…" }) : [
      ...kbd(text),
      warning && h("span", { class: "metagent-hotkey-warn-msg", "aria-hidden": "true", text: warning.badge })
    ]);
  }
  function renderMain2() {
    const conflicts = findConflicts(local2.main);
    const rows = Object.keys(local2.main).map((id) => {
      const hk = local2.main[id];
      const partner = conflicts[id];
      const error = local2.mainErrors[id];
      return h(
        "div",
        { class: `metagent-hotkey-row metagent-sw-hotkey-row${partner || error ? " has-conflict" : ""}` },
        h(
          "div",
          { class: "metagent-hotkey-meta" },
          h(
            "div",
            { class: "metagent-hotkey-title" },
            h("span", { text: hk.name }),
            error ? h("span", { class: "metagent-hotkey-conflict-msg", role: "alert", text: error }) : partner && h("span", { class: "metagent-hotkey-conflict-msg", text: `Same as ${local2.main[partner]?.name || "another action"}` })
          )
        ),
        h("div", { class: "metagent-hotkey-action" }, recorderButton({ group: "main", id }, hk.label, hk.name))
      );
    });
    return h(
      "div",
      { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { class: "metagent-sw-card-title", text: "Main window" }),
      h("div", { class: "metagent-hotkeys-list" }, rows)
    );
  }
  function renderSlots() {
    const rows = local2.slots.map((hk, slot) => {
      const error = local2.slotErrors[slot];
      const note = hotkeyNote(hk);
      return h(
        "div",
        { class: `metagent-hotkey-row metagent-sw-hotkey-row${error ? " has-conflict" : ""}` },
        h(
          "div",
          { class: "metagent-hotkey-meta" },
          h(
            "div",
            { class: "metagent-hotkey-title" },
            h("span", { text: `Strategy hotkey ${slot + 1}` }),
            error && h("span", { class: "metagent-hotkey-conflict-msg", role: "alert", text: error })
          ),
          h("div", { class: "metagent-hotkey-desc", text: SLOT_USE[slot] })
        ),
        h("div", { class: "metagent-hotkey-action" }, recorderButton(
          { group: "slots", id: slot },
          hk.label,
          `strategy hotkey ${slot + 1}`,
          note && { badge: "Off while typing", text: note }
        ))
      );
    });
    return h(
      "div",
      { class: "metagent-filter-card metagent-sw-card" },
      h("h3", { class: "metagent-sw-card-title", text: "Strategies on Meteora" }),
      h("p", { class: "metagent-sw-hint", text: "Shared by every Meteora page. A single letter or digit works too, but not while you type in a field." }),
      h("div", { class: "metagent-hotkeys-list" }, rows)
    );
  }
  async function save() {
    const conflicts = findConflicts(local2.main);
    if (Object.keys(conflicts).length) return;
    const slotConflict = local2.slots.some((hk, i) => checkHotkey(hk, local2.slots.filter((_, j) => j !== i)));
    if (slotConflict) {
      settingsUi.message = { text: "Resolve the strategy hotkey conflicts first.", kind: "error" };
      settingsUi.render();
      return;
    }
    setRecording(null);
    const slots = clone(local2.slots);
    const result = await settingsUi.saveQf((s) => ({ ...s, hotkeys: slots }));
    if (!result) return;
    const stored = await saveHotkeys(clone(local2.main));
    if (stored) {
      initDrafts();
      settingsUi.message = { text: "Hotkeys saved ✓", kind: "ok" };
      settingsUi.render();
      return;
    }
    local2.slots = clone(settingsUi.qf.hotkeys);
    settingsUi.message = { text: "Main window hotkeys couldn't be saved. Try again.", kind: "error" };
    settingsUi.render();
  }
  function resetDefaults() {
    setRecording(null);
    local2.main = clone(defaultHotkeys);
    local2.slots = defaultSettings().hotkeys;
    local2.mainErrors = {};
    local2.slotErrors = {};
    settingsUi.message = { text: "Defaults restored. Save & Apply to keep them.", kind: "ok" };
    settingsUi.render();
  }
  settingsUi.panes.hotkeys = {
    render() {
      if (!local2.main) initDrafts();
      return [
        h("div", { class: "metagent-sw-columns" }, renderMain2(), renderSlots())
      ];
    },
    actions() {
      const hasConflict = local2.main && Object.keys(findConflicts(local2.main)).length > 0;
      return [
        hasConflict && h("span", { class: "metagent-sw-error", text: "Resolve the conflicts first" }),
        h("button", { type: "button", id: "metagent-sw-hk-reset", class: "metagent-btn-freset", text: "Reset Defaults", onclick: resetDefaults }),
        h("button", { type: "button", id: "metagent-sw-hk-save", class: "metagent-btn-fapply", text: "Save & Apply", disabled: hasConflict || !isDirty(), onclick: save })
      ];
    },
    isDirty,
    // After a backup import: drop drafts so the pane rebuilds them from the restored values
    discardAll() {
      setRecording(null);
      local2.main = null;
      local2.slots = null;
      local2.mainErrors = {};
      local2.slotErrors = {};
    },
    onEnter() {
      if (settingsUi.qf && (!local2.main || !isDirty())) initDrafts();
    },
    onLeave() {
      setRecording(null);
    }
  };

  // src/popup/popup.js
  useDocumentRoot();
  var TABS2 = [
    { id: "portfolio", label: "Portfolio", icon: "wallet", panel: "metagent-popup-panel-portfolio" },
    { id: "stats", label: "Stats", icon: "home", panel: "metagent-popup-panel-stats" },
    { id: "alerts", label: "Alerts", icon: "bellOutline", panel: "metagent-notifications-overlay" },
    { id: "settings", label: "Settings", icon: "gear", panel: "metagent-settings-overlay" },
    { id: "account", label: "Account", icon: "user", panel: "metagent-popup-panel-account" }
  ];
  var tabOf2 = (id) => TABS2.find((t) => t.id === (id === "home" ? "stats" : id)) || TABS2[0];
  var RESTRICTED_URL = /^(chrome|edge|brave|opera|vivaldi|about|moz-extension|chrome-extension|view-source|devtools):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|addons\.mozilla\.org|microsoftedge\.microsoft\.com\/addons)/i;
  var popup = {
    tab: "portfolio",
    resume: null,
    // the sub-page open when the tab view was hidden, shown again when it comes back
    inTab: new URLSearchParams(location.search).get("view") === "tab"
  };
  function buildNav() {
    const nav = $("metagent-popup-nav");
    if (!nav) return;
    nav.replaceChildren(...TABS2.map((t) => h(
      "button",
      {
        type: "button",
        id: `metagent-popup-tab-${t.id}`,
        class: "metagent-popup-tab",
        role: "tab",
        "aria-controls": t.panel,
        "aria-selected": "false",
        tabindex: "-1",
        onclick: () => goTo(t.id)
      },
      h("span", { class: "metagent-popup-tab-icon", "aria-hidden": "true" }, icon(t.icon, { size: 18 })),
      h("span", { class: "metagent-popup-tab-label", text: t.label })
    )));
    bindTablistKeys(
      nav,
      () => TABS2.map((t) => t.id),
      () => popup.tab,
      (id) => goTo(id),
      (id) => $(`metagent-popup-tab-${id}`)?.focus()
    );
  }
  function goTo(id, section = null) {
    const next = tabOf2(id);
    const prev = popup.tab;
    if (prev !== next.id) leave(prev);
    popup.tab = next.id;
    for (const t of TABS2) {
      const on = t.id === next.id;
      const btn = $(`metagent-popup-tab-${t.id}`);
      btn?.classList.toggle("active", on);
      btn?.setAttribute("aria-selected", on ? "true" : "false");
      if (btn) btn.tabIndex = on ? 0 : -1;
      const panel2 = $(t.panel);
      if (panel2) panel2.hidden = !on;
    }
    enter(next.id, section);
  }
  function enter(id, section) {
    if (id === "portfolio") renderPortfolio();
    else if (id === "stats") renderStats();
    else if (id === "account") renderAccount();
    else if (id === "alerts" || id === "settings") enterTab(id, section);
  }
  function leave(id) {
    if (id === "portfolio") leavePortfolio();
    if (id === "alerts" || id === "settings") leaveTab(id);
  }
  async function activeTab() {
    if (popup.inTab) return null;
    try {
      const [tab] = await extApi.tabs.query({ active: true, currentWindow: true });
      return tab || null;
    } catch {
      return null;
    }
  }
  var hostOf = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  var statusRow = (kind, text) => h(
    "p",
    { class: `metagent-popup-status is-${kind}` },
    h("span", { class: "metagent-popup-status-dot", "aria-hidden": "true" }),
    h("span", { text })
  );
  var homeSeq = 0;
  async function renderStats() {
    const panel2 = $("metagent-popup-panel-stats");
    if (!panel2) return;
    const seq = ++homeSeq;
    const pageCard = h(
      "div",
      { class: "metagent-popup-card metagent-popup-page", "aria-live": "polite" },
      h("p", { class: "metagent-popup-eyebrow", text: "This page" }),
      h("p", { class: "metagent-popup-page-host", text: "Checking…" })
    );
    panel2.replaceChildren(statsCard(), pageCard);
    fillPageCard(pageCard, seq);
  }
  async function fillPageCard(card3, seq) {
    const tab = await activeTab();
    if (seq !== homeSeq) return;
    const host = tab?.url ? hostOf(tab.url) : "";
    const hostEl = h("p", { class: "metagent-popup-page-host", text: host || "Current page" });
    const eyebrow = h("p", { class: "metagent-popup-eyebrow", text: "This page" });
    if (!tab || tab.id == null) {
      card3.replaceChildren(
        eyebrow,
        h("p", { class: "metagent-popup-page-host", text: "Open a trading page" }),
        h("p", { class: "metagent-popup-hint", text: "Click the MetAgent icon on a page with a Solana token, like DexScreener or GMGN, to scan it." })
      );
      return;
    }
    if (tab.url && RESTRICTED_URL.test(tab.url)) {
      card3.replaceChildren(
        eyebrow,
        h("p", { class: "metagent-popup-page-host", text: "Browser page" }),
        statusRow("off", "MetAgent can't run on browser pages"),
        h("p", { class: "metagent-popup-hint", text: "Switch to a trading site, then click the icon again." })
      );
      return;
    }
    const running = await scannerRunsIn(tab.id);
    if (seq !== homeSeq) return;
    if (running) {
      card3.replaceChildren(
        eyebrow,
        hostEl,
        statusRow("ok", "Scanning: the pool window is on the page")
      );
      return;
    }
    const button = h("button", { type: "button", class: "metagent-popup-primary", id: "metagent-popup-scan", text: "Scan this page" });
    const note = h("p", { class: "metagent-popup-hint", text: "Finds the token on this page and shows its Meteora pools." });
    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "Starting…";
      const res = await injectScanner(tab.id);
      if (res.ok) {
        window.close();
        return;
      }
      button.disabled = false;
      button.textContent = "Try again";
      note.textContent = "MetAgent couldn't start on this page. Reload it and try again.";
      note.classList.add("is-error");
    });
    card3.replaceChildren(eyebrow, hostEl, statusRow("idle", "Not running on this page"), button, note);
  }
  function onHidden() {
    stopHotkeyRecorder();
    popup.resume = popup.tab === "settings" || popup.tab === "alerts" ? openSectionOf(popup.tab) : null;
    if (popup.tab === "settings") closeSettings();
    leave(popup.tab);
  }
  function onKeyDown(e) {
    if (e.key !== "Escape" || state.isRecordingHotkey) return;
    if (popup.tab === "account" || popup.tab === "portfolio") {
      if (popup.tab === "account" ? accountBack() : portfolioBack()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (popup.tab !== "settings" && popup.tab !== "alerts") return;
    if (!openSectionOf(popup.tab)) return;
    if (popup.tab === "settings" && settingsEscape() || back2(popup.tab)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  async function readRequestedTab() {
    try {
      const stored = await extApi.storage.session.get(KEYS.popupTab);
      const req = stored?.[KEYS.popupTab];
      if (!req) return null;
      await extApi.storage.session.remove(KEYS.popupTab);
      return req;
    } catch {
      return null;
    }
  }
  async function start() {
    if (popup.inTab) document.documentElement.classList.add("metagent-popup-in-tab");
    const version = $("metagent-popup-version");
    if (version) version.textContent = versionLabel("").replace(/^ · /, "");
    startTheme({ paintAs: "default" });
    buildNav();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pagehide", onHidden);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) onHidden();
      else enter(popup.tab, popup.resume);
    });
    const [req] = await Promise.all([
      readRequestedTab(),
      loadSavedHotkeys().catch(() => {
      }),
      loadWidgetCorner().catch(() => {
      })
    ]);
    goTo(req?.tab || "portfolio", req?.section || null);
    ensureAccount();
  }
  start();
})();
