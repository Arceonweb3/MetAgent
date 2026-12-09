(() => {
  // src/shared/protocol.js
  var extApi = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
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
  var DLMM_API = "https://dlmm.datapi.meteora.ag";
  var DAMM_API = "https://damm-v2.datapi.meteora.ag";
  var PROXY_URL = "https://metagent-proxy.metagent.workers.dev";
  var ACCOUNT_API_URL = "https://metagent-api.metagent.workers.dev";
  var DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
  var POOL_TYPES = Object.freeze(["DLMM", "DAMM v2"]);
  var POOL_TYPE_BY_KEY = Object.freeze({ dlmm: "DLMM", damm: "DAMM v2" });
  var DAY_SEC = 86400;
  var WALLET_LP_PER_PAGE = 5;
  var WALLET_LP_MAX_PAGE = 100;
  var WALLET_LP_MAX_HIDDEN = 10;
  var LP_BINS_MAX_WIDTH = 1400;
  var LP_BINS_MAX_ID = 5e5;
  var SYMBOL_RE = /^[\p{L}\p{N}._-]{1,20}$/u;
  var walletPagerReach = (page) => Math.min(WALLET_LP_MAX_PAGE, Math.max(5, page + 2));
  function toFiniteNumber(v) {
    if (v == null || v === "" || typeof v === "boolean" || typeof v === "object") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function roundBaseFee(pct) {
    const n = toFiniteNumber(pct);
    return n == null ? null : Number(n.toFixed(4));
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
  var isTelegramBotToken = (s) => typeof s === "string" && /^\d{1,20}:[A-Za-z0-9_-]{20,80}$/.test(s);
  var isTelegramChatId = (s) => typeof s === "string" && /^(-?\d{1,20}|@[A-Za-z0-9_]{4,64})$/.test(s);
  var isDiscordBotToken = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{20,100}\.[A-Za-z0-9_-]{4,20}\.[A-Za-z0-9_-]{20,100}$/.test(s);
  var isDiscordSnowflake = (s) => typeof s === "string" && /^\d{17,20}$/.test(s);

  // src/shared/pools.js
  function isAddressLike(addr) {
    return typeof addr === "string" && /^[A-Za-z0-9]{32,44}$/.test(addr);
  }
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
  function baseTokenOf(x, y) {
    const rank = (t) => {
      const mint = String(t?.mint || "").toLowerCase();
      if (STABLE_USD_MINTS_LOWER.has(mint)) return 2;
      return TRUSTED_QUOTE_MINTS_LOWER.has(mint) ? 1 : 0;
    };
    return rank(y) < rank(x) ? y : x;
  }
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
  var NOTIFY_TYPE_LABELS = Object.freeze({ all: "Both", dlmm: "DLMM", damm: "DAMM v2" });
  function normalizeAlertTarget(poolType) {
    const t = String(poolType || "all").toLowerCase();
    if (t === "dlmm") return "dlmm";
    if (t === "damm" || t === "damm_v2") return "damm";
    return "all";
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
  function lpEntryBinFromDeposits(p, deposits, yMint) {
    const n = (v) => toFiniteNumber(v) ?? NaN;
    const pos = (v) => Number.isFinite(v) && v > 0;
    const xa = n(deposits?.tokenX?.amount);
    const ya = n(deposits?.tokenY?.amount);
    if (!p || !pos(xa)) return null;
    const y = String(yMint || "").toLowerCase();
    const ySol = SOL_MINTS_LOWER.has(y) ? 1 : pos(ya) ? n(deposits.tokenY.amountSol) / ya : NaN;
    const yUsd = STABLE_USD_MINTS_LOWER.has(y) ? 1 : pos(ya) ? n(deposits.tokenY.usd) / ya : NaN;
    const xSol = n(deposits.tokenX.amountSol) / xa;
    const xUsd = n(deposits.tokenX.usd) / xa;
    const entry = pos(xSol) && pos(ySol) ? xSol / ySol : pos(xUsd) && pos(yUsd) ? xUsd / yUsd : NaN;
    return lpBinOfPrice(p, entry);
  }
  function lpBinOfPrice(p, price) {
    const pos = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
    if (!p || !pos(price) || !pos(p.minPrice) || !pos(p.binStep) || !Number.isInteger(p.lowerBinId)) return null;
    const bin = p.lowerBinId + Math.round(Math.log(price / p.minPrice) / Math.log(1 + p.binStep / 1e4));
    return Number.isInteger(bin) ? bin : null;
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
  function base58Decode(str2) {
    if (typeof str2 !== "string" || !str2) return null;
    let zeros = 0;
    const len = str2.length;
    while (zeros < len && str2.charCodeAt(zeros) === 49) zeros++;
    const size = Math.floor((len - zeros) * 733 / 1e3) + 1;
    const b256 = new Uint8Array(size);
    let length = 0;
    for (let i = zeros; i < len; i++) {
      const code = str2.charCodeAt(i);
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
  function isPublicKey(str2) {
    if (typeof str2 !== "string") return false;
    const len = str2.length;
    if (len < 32 || len > 44) return false;
    let zeros = 0;
    while (zeros < len && str2.charCodeAt(zeros) === 49) zeros++;
    if (zeros > 32) return false;
    PUBKEY_SCRATCH.fill(0);
    let length = 0;
    for (let i = zeros; i < len; i++) {
      const code = str2.charCodeAt(i);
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
    for (const account2 of accounts) {
      const amount = account2?.data?.parsed?.info?.tokenAmount;
      if (amount && /^\d+$/.test(String(amount.amount)) && Number.isInteger(amount.decimals)) {
        return { raw: String(amount.amount), decimals: amount.decimals };
      }
    }
    return { raw: "0", decimals: null };
  }
  function percentOfRaw(raw, percent2) {
    const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(percent2));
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

  // src/bg/http.js
  var TIMEOUTS = Object.freeze({
    coingecko: 2500,
    // one CoinGecko lookup through the proxy, retry included (src/bg/coingecko.js)
    dexscreener: 6e3,
    // token and pair lookups (the fallback when CoinGecko fails)
    pairRecheck: 5e3,
    // the pair lookup for a "mint" that turned out to have no pools
    meteoraSearch: 3e3,
    // Meteora pools?query=<mint>
    poolDetail: 1500,
    // one pool's details during a scan: a slow pool keeps its estimate
    alertPoolDetail: 2800,
    // a pool's bin step / base fee for a Telegram alert
    quickFillPool: 4e3,
    // a pool's tokens for Quick Fill
    walletLp: 8e3,
    // one wallet-history request (src/bg/wallet.js)
    rpc: 3200,
    // one Solana RPC endpoint
    telegram: 1e4,
    discord: 1e4
    // each Discord REST call; the one-time Gateway login has its own (src/bg/discord.js)
  });
  var MAINNET_BETA_RPC = "https://api.mainnet-beta.solana.com";
  var SOLANA_RPC_URLS = [
    "https://solana-rpc.publicnode.com",
    MAINNET_BETA_RPC
  ];
  var RPC_ORIGIN_RULE_ID = 1;
  var rpcOriginReady = Promise.resolve(false);
  function dropRpcOrigin() {
    const run = async () => {
      const dnr = extApi?.declarativeNetRequest;
      if (typeof dnr?.updateSessionRules !== "function") return false;
      try {
        await dnr.updateSessionRules({
          removeRuleIds: [RPC_ORIGIN_RULE_ID],
          addRules: [{
            id: RPC_ORIGIN_RULE_ID,
            priority: 1,
            action: { type: "modifyHeaders", requestHeaders: [{ header: "origin", operation: "remove" }] },
            condition: { requestDomains: ["api.mainnet-beta.solana.com"], tabIds: [-1], resourceTypes: ["xmlhttprequest"] }
          }]
        });
        return true;
      } catch (e) {
        console.warn("[MetAgent Background] Could not add the RPC header rule:", e?.message || e);
        return false;
      }
    };
    rpcOriginReady = run();
    return rpcOriginReady;
  }
  var RPC_HEDGE_MS = 350;
  var pausedUntil = /* @__PURE__ */ new Map();
  var hostOf = (url) => new URL(url).host;
  var isPaused = (url) => (pausedUntil.get(hostOf(url)) || 0) > Date.now();
  var rateLimits = /* @__PURE__ */ new Map();
  function resetAtOf(headers) {
    const reset = parseInt(headers?.get?.("X-RateLimit-Reset"), 10);
    if (!Number.isFinite(reset) || reset < 0) return null;
    return reset > 1e9 ? reset * 1e3 : Date.now() + reset * 1e3;
  }
  function noteRateLimit(url, headers) {
    const remaining = parseInt(headers?.get?.("X-RateLimit-Remaining"), 10);
    const resetAt = resetAtOf(headers);
    if (Number.isFinite(remaining) && resetAt != null) rateLimits.set(hostOf(url), { remaining, resetAt });
  }
  var pausedMs = (url) => Math.max(0, (pausedUntil.get(hostOf(url)) || 0) - Date.now());
  function rateRoom(url) {
    const r = rateLimits.get(hostOf(url));
    if (!r || r.resetAt <= Date.now()) return null;
    return { remaining: r.remaining, resetMs: r.resetAt - Date.now() };
  }
  async function mapLimit(items, limit, fn) {
    const queue = [...items];
    const worker = async () => {
      while (queue.length) await fn(queue.shift());
    };
    await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
  }
  async function request(url, { method = "GET", body = null, headers = null, timeout, signal = null, pauseOn429 = true }) {
    if (signal?.aborted) {
      const err = new Error("Aborted");
      err.name = "AbortError";
      throw err;
    }
    if (pauseOn429 && isPaused(url)) return { ok: false, status: 0, json: void 0, paused: true };
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, timeout);
    signal?.addEventListener("abort", abort);
    try {
      const res = await fetch(url, {
        method,
        headers: body != null || headers ? { ...body != null ? { "Content-Type": "application/json" } : {}, ...headers || {} } : void 0,
        body,
        signal: controller.signal
      });
      noteRateLimit(url, res.headers);
      if (res.status === 429 && pauseOn429) {
        const retryAfter = parseInt(res.headers?.get?.("Retry-After") || "", 10);
        const resetAt = resetAtOf(res.headers);
        const ms = retryAfter > 0 ? Math.min(12e4, retryAfter * 1e3) : resetAt != null ? Math.min(6e4, Math.max(1e3, resetAt - Date.now())) : 3e4;
        pausedUntil.set(hostOf(url), Date.now() + ms);
        console.warn(`[MetAgent Background] Rate limited by ${hostOf(url)}, pausing requests`);
      }
      let json;
      try {
        json = await res.json();
      } catch (err) {
        if (controller.signal.aborted) throw err;
        json = void 0;
      }
      return { ok: res.ok, status: res.status, json };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  async function fetchJson(url, { timeout = 8e3, meta = null, signal = null } = {}) {
    let res = null;
    try {
      res = await request(url, { timeout, signal });
    } catch {
    }
    if (signal?.aborted) return null;
    if (res?.ok && res.json !== void 0) return res.json;
    if (meta && (!res || res.paused || res.ok || res.status !== 404)) meta.failed = true;
    return null;
  }
  async function postJson(url, payload, { timeout = 8e3, headers = null } = {}) {
    const res = await request(url, { method: "POST", body: JSON.stringify(payload), headers, timeout, pauseOn429: false });
    return res.json ?? null;
  }
  function postJsonResponse(url, payload, { timeout = 8e3, headers = null } = {}) {
    return request(url, { method: "POST", body: JSON.stringify(payload), headers, timeout, pauseOn429: false });
  }
  function hedgedFirst(starters, hedgeMs) {
    return new Promise((resolve) => {
      const controllers = [];
      let next = 0;
      let running2 = 0;
      let done = false;
      let hedgeTimer = null;
      const finish2 = (value) => {
        if (done) return;
        done = true;
        if (hedgeTimer != null) clearTimeout(hedgeTimer);
        for (const c of controllers) c.abort();
        resolve(value);
      };
      const startNext = () => {
        if (hedgeTimer != null) clearTimeout(hedgeTimer);
        if (done || next >= starters.length) {
          if (!done && running2 === 0) finish2(null);
          return;
        }
        const starter = starters[next++];
        const controller = new AbortController();
        controllers.push(controller);
        running2++;
        Promise.resolve().then(() => starter(controller.signal)).catch(() => null).then((value) => {
          running2--;
          if (value != null) finish2(value);
          else startNext();
        });
        if (next < starters.length) hedgeTimer = setTimeout(startNext, hedgeMs);
      };
      startNext();
    });
  }
  var RPC_REQUEST_ERRORS = /* @__PURE__ */ new Set([-32600, -32602, -32015]);
  var REFUSED = Object.freeze({});
  var RPC_403_PAUSE_MS = 6e4;
  function rpcCall(method, params, pick, { preferMainnet = false, mainnetOnly = false } = {}) {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const ordered = mainnetOnly ? [MAINNET_BETA_RPC] : preferMainnet ? [MAINNET_BETA_RPC, SOLANA_RPC_URLS[0]] : SOLANA_RPC_URLS;
    const starters = ordered.filter((url) => !isPaused(url)).map((url) => async (signal) => {
      if (url === MAINNET_BETA_RPC) await rpcOriginReady;
      if (signal?.aborted) return null;
      const res = await request(url, { method: "POST", body, timeout: TIMEOUTS.rpc, signal });
      if (res.status === 403) pausedUntil.set(hostOf(url), Date.now() + RPC_403_PAUSE_MS);
      if (!res.ok) return null;
      if (RPC_REQUEST_ERRORS.has(res.json?.error?.code)) {
        console.warn(`[MetAgent Background] RPC refused ${method}: ${res.json.error.code}`);
        return REFUSED;
      }
      return pick(res.json?.result);
    });
    const hedgeMs = preferMainnet || mainnetOnly ? TIMEOUTS.rpc : RPC_HEDGE_MS;
    return hedgedFirst(starters, hedgeMs).then((value) => value === REFUSED ? null : value);
  }
  function rpcImpl(method, params) {
    return rpcCall(method, params, (result) => result && typeof result === "object" && "value" in result ? { value: result.value } : null);
  }
  var httpHooks = { rpc: rpcImpl };
  function rpc(method, params) {
    return httpHooks.rpc(method, params);
  }
  function rpcResult(method, params, opts = void 0) {
    return rpcCall(method, params, (result) => result && typeof result === "object" ? result : null, opts);
  }

  // src/bg/tabs.js
  function sendToTab(tabId, msg) {
    if (tabId == null) return;
    try {
      Promise.resolve(extApi.tabs.sendMessage(tabId, msg)).catch(() => {
      });
    } catch {
    }
  }
  async function sendToWatchTab(preferredTabId, msg) {
    const tabs = await extApi.tabs.query({}).catch(() => []);
    const rank = (t) => t.id === preferredTabId ? 2 : t.active ? 1 : 0;
    const order = tabs.filter((t) => t?.id != null).sort((a, b) => rank(b) - rank(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
    for (const tab of order) {
      let reply = null;
      try {
        reply = await extApi.tabs.sendMessage(tab.id, msg);
      } catch {
        reply = null;
      }
      if (reply?.shown === true) return tab.id;
    }
    return null;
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
  function extensionsOf(rpcValue) {
    const parsed = rpcValue?.data && typeof rpcValue.data === "object" && !Array.isArray(rpcValue.data) ? rpcValue.data.parsed : null;
    return Array.isArray(parsed?.info?.extensions) ? parsed.info.extensions : [];
  }
  function extensionStateOf(extensions, name) {
    const ext = extensions.find((e) => e && e.extension === name);
    return ext?.state ?? null;
  }
  function transferFeeConfigOf(rpcValue) {
    return extensionStateOf(extensionsOf(rpcValue), "transferFeeConfig");
  }
  var feeBpsOf = (fee) => {
    const n = Number(fee?.transferFeeBasisPoints);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  var feeEpochOf = (fee) => {
    if (fee?.epoch == null || fee.epoch === "") return null;
    const n = Number(fee.epoch);
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  function needsTransferFeeEpoch(rpcValue) {
    if (!rpcValue || rpcValue.owner !== PROGRAMS.TOKEN_2022) return false;
    const state = transferFeeConfigOf(rpcValue);
    if (!state) return false;
    if (feeBpsOf(state.olderTransferFee) === feeBpsOf(state.newerTransferFee)) return false;
    const newerEpoch = feeEpochOf(state.newerTransferFee);
    return newerEpoch != null && newerEpoch > 0;
  }
  function parseMintAccountRpc(rpcValue, currentEpoch = null) {
    if (!rpcValue || !rpcValue.data) return { ...NO_MINT_ACCOUNT };
    const owner = rpcValue.owner || "";
    const isToken2022 = owner === PROGRAMS.TOKEN_2022;
    const isSplToken = owner === PROGRAMS.TOKEN;
    const parsed = rpcValue.data && typeof rpcValue.data === "object" && !Array.isArray(rpcValue.data) ? rpcValue.data.parsed : null;
    if (!isSplToken && !isToken2022 || !parsed || parsed.type && parsed.type !== "mint") {
      return { ...NO_MINT_ACCOUNT };
    }
    const info = parsed.info || {};
    const freezeAuthority = info.freezeAuthority || null;
    const mintAuthority = info.mintAuthority || null;
    const extensions = extensionsOf(rpcValue);
    let transferFeeBps = 0;
    let pendingTransferFeeBps = null;
    let pendingTransferFeeEpoch = null;
    const feeState = extensionStateOf(extensions, "transferFeeConfig");
    if (feeState) {
      const olderBps = feeBpsOf(feeState.olderTransferFee);
      const newerBps = feeBpsOf(feeState.newerTransferFee);
      const newerEpoch = feeEpochOf(feeState.newerTransferFee);
      const epoch = currentEpoch != null && currentEpoch !== "" && Number.isInteger(Number(currentEpoch)) && Number(currentEpoch) >= 0 ? Number(currentEpoch) : null;
      if (olderBps === newerBps) {
        transferFeeBps = newerBps;
      } else if (epoch != null && newerEpoch != null) {
        if (epoch >= newerEpoch) {
          transferFeeBps = newerBps;
        } else {
          transferFeeBps = olderBps;
          pendingTransferFeeBps = newerBps;
          pendingTransferFeeEpoch = newerEpoch;
        }
      } else if (newerEpoch === 0) {
        transferFeeBps = newerBps;
      } else {
        transferFeeBps = Math.max(olderBps, newerBps);
      }
    }
    const permDelState = extensionStateOf(extensions, "permanentDelegate");
    const permanentDelegate = typeof permDelState?.delegate === "string" && permDelState.delegate ? permDelState.delegate : null;
    const defaultState = extensionStateOf(extensions, "defaultAccountState");
    const defaultAccountStateVal = typeof defaultState === "string" ? defaultState : defaultState?.accountState ?? defaultState?.state ?? null;
    const defaultAccountStateFrozen = typeof defaultAccountStateVal === "string" && defaultAccountStateVal.toLowerCase() === "frozen";
    const hookState = extensionStateOf(extensions, "transferHook");
    const transferHookProgramId = typeof hookState?.programId === "string" && hookState.programId ? hookState.programId : null;
    return {
      exists: true,
      freezeAuthority,
      mintAuthority,
      transferFeeBps,
      transferFeePct: Math.round(transferFeeBps) / 100,
      pendingTransferFeeBps,
      pendingTransferFeePct: pendingTransferFeeBps != null ? Math.round(pendingTransferFeeBps) / 100 : null,
      pendingTransferFeeEpoch,
      permanentDelegate,
      defaultAccountStateFrozen,
      transferHookProgramId,
      isToken2022
    };
  }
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

  // src/bg/cache.js
  function createCache({ ttl = Infinity, max = Infinity, onChange = null } = {}) {
    const entries = /* @__PURE__ */ new Map();
    const loading = /* @__PURE__ */ new Map();
    const ttlFor = typeof ttl === "function" ? ttl : () => ttl;
    const dropExpired = () => {
      const now = Date.now();
      for (const [key, entry] of entries) if (entry.expiresAt <= now) entries.delete(key);
    };
    const enforceMax = () => {
      for (const key of entries.keys()) {
        if (entries.size <= max) break;
        entries.delete(key);
      }
    };
    const cache2 = {
      // The fresh value, or undefined (refreshes LRU recency on hit)
      get(key) {
        const entry = entries.get(key);
        if (!entry) return void 0;
        if (entry.expiresAt > Date.now()) {
          entries.delete(key);
          entries.set(key, entry);
          return entry.value;
        }
        entries.delete(key);
        return void 0;
      },
      has(key) {
        return cache2.get(key) !== void 0;
      },
      set(key, value) {
        const ms = ttlFor(value);
        entries.delete(key);
        if (ms > 0) {
          if (entries.size >= max) dropExpired();
          entries.set(key, { value, expiresAt: Date.now() + ms });
          enforceMax();
        }
        onChange?.();
        return value;
      },
      delete(key) {
        if (entries.delete(key)) onChange?.();
      },
      clear() {
        if (entries.size) {
          entries.clear();
          onChange?.();
        }
      },
      /**
       * Resolves the fresh value, or joins a load of the same key that is still running, or
       * starts loader(key) and keeps what it resolves. A rejected load keeps nothing.
       */
      load(key, loader) {
        const hit = cache2.get(key);
        if (hit !== void 0) return Promise.resolve(hit);
        if (loading.has(key)) return loading.get(key);
        const promise = Promise.resolve().then(() => loader(key)).then(
          (value) => {
            loading.delete(key);
            return cache2.set(key, value);
          },
          (err) => {
            loading.delete(key);
            throw err;
          }
        );
        loading.set(key, promise);
        return promise;
      },
      /**
       * Fresh entries as [keys, value, expiresAt] rows for saving, oldest first, at most `limit`.
       * Keys that hold the same value object share a row (a pool result is stored under its pair
       * and its mint), so it's saved once. A missing expiresAt (null) means "never".
       */
      rows(limit = Infinity) {
        dropExpired();
        const byValue = /* @__PURE__ */ new Map();
        const out = [];
        for (const [key, { value, expiresAt }] of entries) {
          const exp = Number.isFinite(expiresAt) ? expiresAt : null;
          let byExp = byValue.get(value);
          if (!byExp) {
            byExp = /* @__PURE__ */ new Map();
            byValue.set(value, byExp);
          }
          const row = byExp.get(exp);
          if (row) {
            row[0].push(key);
          } else {
            const created = [[key], value, exp];
            byExp.set(exp, created);
            out.push(created);
          }
        }
        return out.slice(-limit);
      },
      // Puts saved rows back before any newer in-memory entries so restored rows never evict fresh ones.
      restore(rows) {
        if (!Array.isArray(rows)) return;
        const now = Date.now();
        const existing = [...entries.entries()];
        entries.clear();
        for (const [keys, value, savedExpiresAt] of rows) {
          const expiresAt = savedExpiresAt ?? Infinity;
          if (!Array.isArray(keys) || expiresAt <= now) continue;
          for (const key of keys) entries.set(key, { value, expiresAt });
        }
        for (const [key, entry] of existing) {
          entries.delete(key);
          entries.set(key, entry);
        }
        if (entries.size > max) dropExpired();
        enforceMax();
      }
    };
    return cache2;
  }
  function sessionMirror(storageKey, parts, { onRestore = null } = {}) {
    const store = extApi?.storage?.session || null;
    let restored = !store;
    let saveTimer = null;
    const ready = store ? store.get(storageKey).then((res) => {
      const saved = res?.[storageKey] || {};
      for (const [name, { cache: cache2 }] of Object.entries(parts)) cache2.restore(saved[name]);
      onRestore?.();
    }).catch(() => {
    }).finally(() => {
      restored = true;
    }) : Promise.resolve();
    return {
      ready,
      whenReady(fn) {
        if (restored) fn();
        else ready.then(fn);
      },
      save() {
        if (!store || saveTimer) return;
        saveTimer = setTimeout(() => {
          saveTimer = null;
          const value = {};
          for (const [name, { cache: cache2, rows }] of Object.entries(parts)) value[name] = cache2.rows(rows);
          store.set({ [storageKey]: value }).catch(() => {
          });
        }, 1e3);
      }
    };
  }

  // src/bg/newpools.js
  var FULL_SCAN_EVERY_MS = 10 * 6e4;
  var SCAN_AGE_MARGIN_MS = 5e3;
  var FEED_REACH_MS = 6e4;
  var stripNetwork = (id) => typeof id === "string" ? id.replace(/^solana_/, "") : "";
  function parseNewPools(answer) {
    if (!Array.isArray(answer?.data)) return null;
    const pools = [];
    for (const p of answer.data) {
      const address = p?.attributes?.address;
      if (typeof address !== "string" || !address) continue;
      const rel = p.relationships || {};
      const mints = [stripNetwork(rel.base_token?.data?.id), stripNetwork(rel.quote_token?.data?.id)].filter(Boolean);
      pools.push({ address, mints });
    }
    return { pools };
  }
  function createFeedTracker() {
    let coveredSince = null;
    let lastPage = /* @__PURE__ */ new Set();
    const lastScan = /* @__PURE__ */ new Map();
    return {
      /**
       * @param {{ pools: { address: string, mints: string[] }[] } | null} feed this check's feed, or null if it failed
       * @param {string[]} mints the watched tokens to consider
       * @param {number} now
       * @returns {{ scan: string[], skipped: number, feedHits: number }}
       */
      plan(feed, mints, now) {
        if (!feed || feed.pools.length === 0) {
          coveredSince = null;
          lastPage = /* @__PURE__ */ new Set();
        } else {
          const page = new Set(feed.pools.map((p) => p.address));
          const overlaps = [...lastPage].some((a) => page.has(a));
          if (coveredSince == null || !overlaps) coveredSince = now - FEED_REACH_MS;
          lastPage = page;
        }
        const inFeed = /* @__PURE__ */ new Set();
        for (const p of feed?.pools || []) for (const m of p.mints) inFeed.add(m.toLowerCase());
        const watched = new Set(mints.map((m) => m.toLowerCase()));
        for (const key of lastScan.keys()) if (!watched.has(key)) lastScan.delete(key);
        const scan = [];
        let feedHits = 0;
        for (const mint of mints) {
          const key = mint.toLowerCase();
          const last = lastScan.get(key);
          const hit = inFeed.has(key);
          if (hit) feedHits++;
          const covered = coveredSince != null && last != null && last >= coveredSince && now - last < FULL_SCAN_EVERY_MS;
          if (hit || !covered) scan.push(mint);
        }
        return { scan, skipped: mints.length - scan.length, feedHits };
      },
      /** A full scan of `mint` that started at `startedAt` finished without an error. */
      scanned(mint, startedAt) {
        lastScan.set(mint.toLowerCase(), startedAt - SCAN_AGE_MARGIN_MS);
      }
    };
  }

  // src/bg/coingecko.js
  var ANSWER_TTL_MS = 1e4;
  var MISSING_TTL_MS = 3e4;
  var BREAKER_MS = 6e4;
  var TIMEOUTS_TO_TRIP = 3;
  var MIN_RETRY_MS = 800;
  var MULTI_MAX = 50;
  var BATCH_WAIT_MS = 40;
  var CG_FAILED = new Error("CoinGecko unavailable");
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  var installIdP = null;
  function installId() {
    if (!installIdP) {
      installIdP = (async () => {
        const store = extApi?.storage?.local;
        try {
          const saved = (await store?.get(KEYS.installId))?.[KEYS.installId];
          if (typeof saved === "string" && UUID.test(saved)) return saved;
        } catch {
        }
        const id = crypto.randomUUID();
        try {
          await store?.set({ [KEYS.installId]: id });
        } catch {
        }
        return id;
      })();
    }
    return installIdP;
  }
  async function newInstallId() {
    const id = crypto.randomUUID();
    installIdP = Promise.resolve(id);
    try {
      await extApi?.storage?.local?.set({ [KEYS.installId]: id });
    } catch {
    }
    return id;
  }
  var downUntil = 0;
  var timeoutsInRow = 0;
  var coingeckoDown = () => Date.now() < downUntil;
  var answers = createCache({ ttl: (v) => v ? ANSWER_TTL_MS : MISSING_TTL_MS, max: 300 });
  async function getOnce(path, timeout) {
    const res = await request(PROXY_URL + path, {
      timeout,
      headers: { "X-MetAgent-Install": await installId() }
    });
    if (res.ok && res.json !== void 0) return res.json;
    if (res.status === 404 || res.status === 400) return null;
    const err = new Error(`proxy answered ${res.status}`);
    err.status = res.status;
    throw err;
  }
  function cgGet(path, { timeout = TIMEOUTS.coingecko, trips = true } = {}) {
    const cached = answers.get(path);
    if (cached !== void 0) return Promise.resolve(cached);
    if (coingeckoDown()) return Promise.reject(CG_FAILED);
    return answers.load(path, async () => {
      const started = Date.now();
      const answered = (json) => {
        if (trips) timeoutsInRow = 0;
        return json;
      };
      let last;
      try {
        return answered(await getOnce(path, timeout));
      } catch (first) {
        last = first;
        const left = timeout - (Date.now() - started);
        const status = (
          /** @type {any} */
          first?.status
        );
        const retryable = status == null ? first?.name !== "AbortError" : status >= 500;
        if (retryable && left >= MIN_RETRY_MS) {
          try {
            return answered(await getOnce(path, left));
          } catch (second) {
            last = second;
          }
        }
      }
      if (!trips) throw CG_FAILED;
      const timedOut = last?.name === "AbortError";
      timeoutsInRow = timedOut ? timeoutsInRow + 1 : 0;
      if (!timedOut || timeoutsInRow >= TIMEOUTS_TO_TRIP) {
        timeoutsInRow = 0;
        downUntil = Date.now() + BREAKER_MS;
        console.warn("[MetAgent Background] CoinGecko proxy unavailable, using the fallback for a minute");
      }
      throw CG_FAILED;
    });
  }
  var DEX_MAP = Object.freeze({
    "meteora": { dexId: "meteora", labels: [] },
    "meteora-damm-v2": { dexId: "meteora", labels: ["DYN2"] },
    "meteora-dlmm-pro": { dexId: "meteora", labels: ["DLMM Pro"] },
    "pump-fun": { dexId: "pumpfun", labels: [] }
  });
  var stripNetwork2 = (id) => typeof id === "string" ? id.replace(/^solana_/, "") : "";
  var num = (v) => toFiniteNumber(v);
  var priceText = (v) => num(v) != null ? String(v) : void 0;
  function tokensById(included) {
    const map = /* @__PURE__ */ new Map();
    for (const item of Array.isArray(included) ? included : []) {
      if (item?.type === "token" && item.id) map.set(item.id, item.attributes || {});
    }
    return map;
  }
  function poolToPair(pool, tokens) {
    const a = pool?.attributes;
    if (!a?.address) return null;
    const rel = pool.relationships || {};
    const side = (ref) => {
      const id = ref?.data?.id;
      const t = tokens.get(id) || {};
      return { address: t.address || stripNetwork2(id), name: t.name, symbol: t.symbol };
    };
    const dex = rel.dex?.data?.id || "";
    const mapped = DEX_MAP[dex] || { dexId: dex, labels: [] };
    const created = Date.parse(a.pool_created_at);
    return {
      chainId: "solana",
      dexId: mapped.dexId,
      pairAddress: a.address,
      labels: [...mapped.labels],
      baseToken: side(rel.base_token),
      quoteToken: side(rel.quote_token),
      // Like DexScreener: the base token's USD price, and quote tokens per base token
      priceUsd: priceText(a.base_token_price_usd),
      priceNative: priceText(a.base_token_price_quote_token),
      volume: { h24: num(a.volume_usd?.h24) ?? 0 },
      liquidity: { usd: num(a.reserve_in_usd) ?? 0 },
      priceChange: { h24: num(a.price_change_percentage?.h24) },
      // The base token's market cap and FDV, like DexScreener's
      marketCap: num(a.market_cap_usd) ?? void 0,
      fdv: num(a.fdv_usd) ?? void 0,
      pairCreatedAt: Number.isFinite(created) ? created : void 0
    };
  }
  async function tokenPools(mint) {
    const answer = await cgGet(`/v1/token/${encodeURIComponent(mint)}/pools`);
    const tokens = tokensById(answer?.included);
    const pairs = (Array.isArray(answer?.data) ? answer.data : []).map((p) => poolToPair(p, tokens)).filter(Boolean);
    return pairs.length ? { pairs } : null;
  }
  async function poolByAddress(address) {
    const answer = await cgGet(`/v1/pool/${encodeURIComponent(address)}`);
    const pair = answer?.data ? poolToPair(answer.data, tokensById(answer.included)) : null;
    return pair ? { pair } : null;
  }
  async function tokenMarket(mint) {
    const a = (await cgGet(`/v1/token/${encodeURIComponent(mint)}`))?.data?.attributes;
    if (!a) return null;
    const positive = (v) => {
      const n = num(v);
      return n != null && n > 0 ? n : null;
    };
    return { priceUsd: positive(a.price_usd), marketCap: positive(a.market_cap_usd), fdv: positive(a.fdv_usd) };
  }
  var INFO_TTL_MS = 5 * 6e4;
  var infos = createCache({ ttl: (v) => v ? INFO_TTL_MS : MISSING_TTL_MS, max: 100 });
  var yesNo = (v) => v === "yes" ? true : v === "no" ? false : null;
  var percent = (v) => {
    const n = num(v);
    return n != null && n >= 0 && n <= 100 ? n : null;
  };
  function parseTokenInfo(a) {
    if (!a || typeof a !== "object") return null;
    const count2 = num(a.holders?.count);
    return {
      holders: count2 != null && count2 >= 0 ? Math.round(count2) : null,
      top10Pct: percent(a.holders?.distribution_percentage?.top_10),
      devHoldingPct: percent(a.developer_holding_percentage),
      honeypot: yesNo(a.is_honeypot),
      gtScore: percent(a.gt_score),
      mintAuthority: yesNo(a.mint_authority),
      freezeAuthority: yesNo(a.freeze_authority)
    };
  }
  function tokenInfo(mint) {
    return infos.load(mint, async () => {
      const answer = await cgGet(`/v1/token/${encodeURIComponent(mint)}/info`, { trips: false }).catch(() => null);
      return parseTokenInfo(answer?.data?.attributes);
    });
  }
  async function tokenNamesMulti(mints) {
    const list = [...new Set(mints)].sort();
    const answer = await cgGet(`/v1/tokens?mints=${list.map(encodeURIComponent).join(",")}`);
    const out = /* @__PURE__ */ new Map();
    for (const item of Array.isArray(answer?.data) ? answer.data : []) {
      const a = item?.attributes;
      if (a?.address) out.set(a.address, { symbol: a.symbol || "", name: a.name || "" });
    }
    return out;
  }
  var pending = /* @__PURE__ */ new Map();
  var batchTimer = null;
  function flushNames() {
    const batch = pending;
    pending = /* @__PURE__ */ new Map();
    batchTimer = null;
    const mints = [...batch.keys()];
    for (let i = 0; i < mints.length; i += MULTI_MAX) {
      const chunk = mints.slice(i, i + MULTI_MAX);
      tokenNamesMulti(chunk).then(
        (found) => chunk.forEach((m) => batch.get(m)?.forEach((w) => w.resolve(found.get(m) || null))),
        (err) => chunk.forEach((m) => batch.get(m)?.forEach((w) => w.reject(err)))
      );
    }
  }
  function tokenName(mint) {
    return new Promise((resolve, reject) => {
      const waiting2 = pending.get(mint) || [];
      waiting2.push({ resolve, reject });
      pending.set(mint, waiting2);
      if (pending.size >= MULTI_MAX) {
        if (batchTimer) clearTimeout(batchTimer);
        flushNames();
      } else if (!batchTimer) {
        batchTimer = setTimeout(flushNames, BATCH_WAIT_MS);
      }
    });
  }
  async function newMeteoraPools() {
    return parseNewPools(await cgGet("/v1/new-meteora-pools", { trips: false }));
  }

  // src/bg/parse.js
  var num2 = toFiniteNumber;
  function mintSide(mPool, mint) {
    const m = String(mint || "").toLowerCase();
    if (!m || !mPool) return null;
    if (mPool.token_x?.address?.toLowerCase() === m) return { token: mPool.token_x, other: mPool.token_y, isX: true };
    if (mPool.token_y?.address?.toLowerCase() === m) return { token: mPool.token_y, other: mPool.token_x, isX: false };
    return null;
  }
  function meteoraPoolUsdPrice(mPool, tokenMint) {
    const side = mintSide(mPool, tokenMint);
    if (!side) return { poolUsdPrice: null, tokenOracleUsd: null, quoteMint: null, quoteUsd: null };
    const oracle = num2(side.token?.price);
    const tokenOracleUsd = oracle != null && oracle > 0 ? oracle : null;
    const quoteMint = isPublicKey(side.other?.address) ? side.other.address : null;
    let quoteUsd = num2(side.other?.price);
    if ((quoteUsd == null || quoteUsd <= 0) && STABLE_USD_MINTS_LOWER.has(String(quoteMint || "").toLowerCase())) quoteUsd = 1;
    if (quoteUsd == null || quoteUsd <= 0) quoteUsd = null;
    const current = num2(mPool.current_price);
    if (current == null || current <= 0 || quoteUsd == null) return { poolUsdPrice: null, tokenOracleUsd, quoteMint, quoteUsd };
    const price = side.isX ? current * quoteUsd : quoteUsd / current;
    return { poolUsdPrice: Number.isFinite(price) && price > 0 ? price : null, tokenOracleUsd, quoteMint, quoteUsd };
  }
  function meteoraData(info, type, tokenMint = null) {
    const { poolUsdPrice, tokenOracleUsd, quoteMint, quoteUsd } = meteoraPoolUsdPrice(info, tokenMint);
    return {
      fee24h: num2(info.fees?.["24h"]),
      // 24h fees / TVL in %. The API's `apr` (DLMM only) is not yearly: it is this same number
      // (checked 12 Nov 2026), so it isn't read. The yearly APR is this × 365 (normalizePair).
      feeTvlRatio24h: num2(info.fee_tvl_ratio?.["24h"]),
      tvl: num2(info.tvl),
      // dust TVL (< $0.001) is zeroed in normalizePair
      baseFeePct: num2(info.pool_config?.base_fee_pct),
      binStep: num2(info.pool_config?.bin_step ?? info.bin_step),
      poolUsdPrice,
      tokenOracleUsd,
      quoteMint,
      // the pool's other token, and its USD price per Meteora (used by repairQuotePrices)
      quoteUsd,
      verifiedType: type,
      isDlmm: type === "DLMM",
      isDammV2: type === "DAMM v2",
      isExact: true,
      isBlacklisted: info.is_blacklisted === true,
      // On-chain token order, for the pool name (see poolDisplayName)
      tokenXSymbol: info.token_x?.symbol || null,
      tokenYSymbol: info.token_y?.symbol || null
    };
  }
  function estimateMeteoraData(p, type) {
    const isDlmm = type === "DLMM";
    const baseFeePct = p._meteoraData?.baseFeePct ?? null;
    const tvl = Math.max(0, num2(p._meteoraData?.tvl ?? p.liquidity?.usd) ?? 0);
    const fee24h = baseFeePct != null ? (p.volume?.h24 || 0) * baseFeePct / 100 : null;
    const feeTvlRatio24h = fee24h != null && tvl >= 1 ? fee24h / tvl * 100 : null;
    return {
      fee24h,
      feeTvlRatio24h,
      tvl,
      baseFeePct,
      binStep: p._meteoraData?.binStep ?? null,
      verifiedType: type,
      isDlmm,
      isDammV2: !isDlmm,
      isExact: false,
      isBlacklisted: p._meteoraData?.isBlacklisted === true
    };
  }
  function searchPairs(answer, type, mint) {
    if (!Array.isArray(answer?.data)) return [];
    const isDlmm = type === "DLMM";
    const out = [];
    for (const mPool of answer.data) {
      const side = mintSide(mPool, mint);
      if (!side || !isPublicKey(mPool.address)) continue;
      const exact = meteoraData(mPool, type, mint);
      const tvl = num2(mPool.tvl) ?? 0;
      const oracle = num2(side.token?.price);
      const price = exact.poolUsdPrice ?? (oracle != null && oracle > 0 ? oracle : null);
      const token = (t) => ({ address: t?.address, name: t?.name, symbol: t?.symbol });
      out.push({
        exact,
        pair: {
          chainId: "solana",
          dexId: isDlmm ? "dlmm" : "meteora",
          pairAddress: mPool.address,
          labels: isDlmm ? ["DLMM"] : ["DAMM v2", "DYN2"],
          baseToken: token(side.token),
          quoteToken: token(side.other),
          priceUsd: price != null ? String(price) : null,
          volume: { h24: mPool.volume?.["24h"] || 0 },
          liquidity: { usd: tvl },
          marketCap: side.token?.market_cap || null,
          _tokenMint: mint,
          // Built from the Meteora search, not listed by DexScreener: `priceUsd` is Meteora's own
          // pool price, so normalizePair must not treat it as a DexScreener snapshot
          _fromMeteoraSearch: true,
          _meteoraData: { ...exact, tvl }
        }
      });
    }
    return out;
  }
  function rugSignals(mint, dlmmList, dammList, pairs) {
    let holders = null;
    let fdvUsd = null;
    let freezeAuthorityDisabledHint = null;
    let earliestCreatedMs = null;
    const noteCreated = (ms) => {
      if (ms != null && (earliestCreatedMs == null || ms < earliestCreatedMs)) earliestCreatedMs = ms;
    };
    for (const list of [dlmmList, dammList]) {
      if (!Array.isArray(list)) continue;
      for (const p of list) {
        const side = mintSide(p, mint);
        if (!side) continue;
        const tok = side.token;
        if (tok) {
          if (tok.holders != null && tok.holders !== "") {
            const h = Number(tok.holders);
            if (Number.isFinite(h) && h >= 0 && (holders == null || h > holders)) holders = h;
          }
          const mc = Number(tok.market_cap);
          if (Number.isFinite(mc) && mc > 0 && (fdvUsd == null || mc > fdvUsd)) fdvUsd = mc;
          if (typeof tok.freeze_authority_disabled === "boolean") {
            if (tok.freeze_authority_disabled === false) freezeAuthorityDisabledHint = false;
            else if (freezeAuthorityDisabledHint == null) freezeAuthorityDisabledHint = true;
          }
        }
        noteCreated(normalizeEpochMs(p.created_at));
      }
    }
    for (const p of pairs || []) noteCreated(normalizeEpochMs(p?.pairCreatedAt));
    return {
      holders,
      fdvUsd,
      createdAtMs: earliestCreatedMs,
      freezeAuthorityDisabledHint
    };
  }
  function tokenNames(pairs, mint) {
    const m = String(mint || "").toLowerCase();
    let tokenSymbol = null;
    let tokenName2 = null;
    for (const p of pairs) {
      if (p.baseToken?.address?.toLowerCase() === m) {
        tokenSymbol = p.baseToken.symbol || tokenSymbol;
        tokenName2 = p.baseToken.name || tokenName2;
      } else if (p.quoteToken?.address?.toLowerCase() === m) {
        tokenSymbol = p.quoteToken.symbol || tokenSymbol;
        tokenName2 = p.quoteToken.name || tokenName2;
      }
      if (tokenSymbol && tokenName2) break;
    }
    if (!tokenSymbol && pairs[0]?.baseToken?.symbol) {
      tokenSymbol = pairs[0].baseToken.symbol;
      tokenName2 = pairs[0].baseToken.name || tokenName2;
    }
    return { tokenSymbol, tokenName: tokenName2 };
  }
  function targetMintOfPair(answer) {
    const pair = answer?.pair || answer?.pairs?.[0] || null;
    if (!pair) return { pair: null, mint: null };
    const base = { mint: pair.baseToken?.address, raw: pair.baseToken };
    const quote = pair.quoteToken?.address ? { mint: pair.quoteToken.address, raw: pair.quoteToken } : null;
    const target = quote ? baseTokenOf(base, quote).raw : pair.baseToken;
    return { pair, mint: isPublicKey(target?.address) ? target.address : null };
  }
  var factorApart = (a, b) => Math.max(a / b, b / a);
  var median = (values) => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };
  var QUOTE_PRICE_REPAIR_FACTOR = 1.5;
  var BENCHMARK_ORACLE_FACTOR = 10;
  function repairQuotePrices(pairs, mint) {
    if (!Array.isArray(pairs) || pairs.length === 0) return;
    const target = String(mint || "").toLowerCase();
    if (!target) return;
    const known = /* @__PURE__ */ new Map();
    for (const m of STABLE_USD_MINTS_LOWER) known.set(m, 1);
    for (const p of pairs) {
      const md = p?._meteoraData;
      const quote = String(md?.quoteMint || "").toLowerCase();
      if (quote && md.quoteUsd > 0 && !known.has(quote)) known.set(quote, md.quoteUsd);
    }
    for (const p of pairs) {
      if (!p || p._fromMeteoraSearch) continue;
      const baseAddr = String(p.baseToken?.address || "").toLowerCase();
      const quoteAddr = String(p.quoteToken?.address || "").toLowerCase();
      const priceUsd = parseFloat(p.priceUsd);
      const priceNative = parseFloat(p.priceNative);
      if (!(priceUsd > 0) || !(priceNative > 0)) continue;
      let otherUsd, implied;
      if (baseAddr === target) {
        otherUsd = known.get(quoteAddr);
        implied = priceUsd / priceNative;
      } else if (quoteAddr === target) {
        otherUsd = known.get(baseAddr);
        implied = priceUsd;
      } else {
        continue;
      }
      if (!(otherUsd > 0) || factorApart(implied, otherUsd) <= QUOTE_PRICE_REPAIR_FACTOR) continue;
      const scale = otherUsd / implied;
      p.priceUsd = String(priceUsd * scale);
      const liqUsd = p.liquidity ? num2(p.liquidity.usd) : null;
      if (p.liquidity && liqUsd != null) p.liquidity = { ...p.liquidity, usd: liqUsd * scale };
      const vol24 = p.volume ? num2(p.volume.h24) : null;
      if (p.volume && vol24 != null) p.volume = { ...p.volume, h24: vol24 * scale };
      const mc = num2(p.marketCap);
      if (mc != null) p.marketCap = mc * scale;
      const fdv = num2(p.fdv);
      if (fdv != null) p.fdv = fdv * scale;
      p._priceRepaired = true;
    }
  }
  function benchmark(pairs, mint, { refPrice = null } = {}) {
    if (!pairs || pairs.length === 0) return { benchmarkPrice: null, marketCap: null, solPrice: null };
    let benchmarkPrice = null;
    let marketCap = null;
    const solPrice = solUsdPriceFromPairs(pairs);
    const scored = [];
    for (const p of pairs) {
      const price = tokenUsdPrice(p, mint, solPrice);
      if (price == null || price <= 0) continue;
      const tvl = Math.max(parseFloat(p?._meteoraData?.tvl) || 0, parseFloat(p?.liquidity?.usd) || 0);
      const vol = Math.max(0, parseFloat(p?.volume?.h24) || 0);
      if ((p?.dexId || "").toLowerCase() === "pumpfun" && tvl < 50 && vol < 100) continue;
      scored.push({ pair: p, price, tvl, vol, weight: Math.sqrt(Math.max(tvl, 1) * Math.max(vol, 100)) });
    }
    if (scored.length > 0) {
      const tier1 = scored.filter((s) => s.tvl >= 500 || s.vol >= 1e3);
      const tier2 = scored.filter((s) => s.tvl >= 50 || s.vol >= 100);
      const set = tier1.length > 0 ? tier1 : tier2.length > 0 ? tier2 : scored;
      set.sort((a, b) => b.weight - a.weight);
      const top = set.slice(0, 5);
      const totalWeight = top.reduce((sum2, s) => sum2 + s.weight, 0);
      let cumulative = 0;
      for (const s of [...top].sort((a, b) => a.price - b.price)) {
        cumulative += s.weight;
        if (cumulative >= totalWeight * 0.5) {
          benchmarkPrice = s.price;
          break;
        }
      }
      marketCap = top[0].pair.marketCap || top[0].pair.fdv || null;
      const oracle = median(pairs.map((p) => num2(p?._meteoraData?.tokenOracleUsd)).filter((v) => v > 0)) ?? ((num2(refPrice) ?? 0) > 0 ? num2(refPrice) : null);
      const live = median(pairs.map((p) => num2(p?._meteoraData?.poolUsdPrice)).filter((v) => v > 0));
      if (oracle != null && live != null && factorApart(benchmarkPrice, oracle) >= BENCHMARK_ORACLE_FACTOR && factorApart(live, oracle) < factorApart(live, benchmarkPrice)) {
        benchmarkPrice = oracle;
        const closest = [...scored].sort((a, b) => factorApart(a.price, oracle) - factorApart(b.price, oracle)).find((s) => s.pair.marketCap > 0 || s.pair.fdv > 0);
        marketCap = closest ? closest.pair.marketCap || closest.pair.fdv : null;
      }
    }
    if (!marketCap) {
      const withMc = pairs.find((p) => p.marketCap != null && p.marketCap > 0 || p.fdv != null && p.fdv > 0);
      if (withMc) marketCap = withMc.marketCap || withMc.fdv || null;
    }
    return { benchmarkPrice, marketCap, solPrice };
  }

  // src/bg/pools.js
  var DEXSCREENER = "https://api.dexscreener.com/latest/dex";
  var DATA_SOURCES = Object.freeze({ coingecko: "coingecko", dexscreener: "dexscreener" });
  var DATAPI = { "DLMM": DLMM_API, "DAMM v2": DAMM_API };
  var SEARCH_PAGE_SIZE = 100;
  var DETAILED_POOLS = 6;
  var UNLABELLED_POOL_LIMIT = 6;
  var SEARCH_REUSE_MS = 5e3;
  var FETCH_FAILED = new Error();
  var save = () => warm.save();
  var knownMints = createCache({ max: 500, onChange: save });
  var pairMints = createCache({ max: 500, onChange: save });
  var mintSecurity = createCache({ ttl: (d) => d.rpcFailed ? 3e4 : 5 * 6e4, max: 200, onChange: save });
  var recentResults = createCache({ ttl: 6e4, max: 25 });
  var justSettled = createCache({ ttl: 1200, max: 50 });
  var datapiPools = createCache({ ttl: (info) => info ? 4e3 : 15e3, max: 200 });
  var searchAnswers = createCache({ ttl: (answer) => answer ? SEARCH_REUSE_MS : 0, max: 50 });
  var seqCache = createCache({ max: 1 });
  var lastSeq = 0;
  function syncLastSeq() {
    const savedSeq = seqCache.get("last");
    if (typeof savedSeq === "number" && Number.isFinite(savedSeq)) {
      lastSeq = Math.max(lastSeq, savedSeq);
    }
    for (const [, val] of recentResults.rows()) {
      if (typeof val?.seq === "number" && Number.isFinite(val.seq)) {
        lastSeq = Math.max(lastSeq, val.seq);
      }
    }
  }
  var warm = sessionMirror(KEYS.warmCache, {
    mints: { cache: knownMints },
    pairs: { cache: pairMints },
    mintSecurity: { cache: mintSecurity },
    seq: { cache: seqCache }
  }, { onRestore: syncLastSeq });
  var RECENT_MIRROR_INTERVAL_MS = 15e3;
  var lastRecentMirrorAt = -Infinity;
  var recentMirror = sessionMirror(KEYS.recentResults, {
    results: { cache: recentResults, rows: 10 }
    // the large ones: only the newest
  }, { onRestore: syncLastSeq });
  function maybeMirrorRecent(isNew) {
    const now = Date.now();
    if (!isNew && now >= lastRecentMirrorAt && now - lastRecentMirrorAt < RECENT_MIRROR_INTERVAL_MS) return;
    lastRecentMirrorAt = now;
    recentMirror.save();
  }
  var cachesRestored = false;
  var cachesReady = Promise.all([warm.ready, recentMirror.ready]).finally(() => {
    cachesRestored = true;
  });
  var whenCachesReady = (fn) => {
    if (cachesRestored) fn();
    else cachesReady.then(fn);
  };
  var rememberMint = (addr) => {
    if (!knownMints.has(addr)) knownMints.set(addr, true);
  };
  var rememberPair = (pairAddr, mint) => {
    if (pairMints.get(pairAddr) !== mint) pairMints.set(pairAddr, mint);
  };
  var immutablePoolTokens = createCache({ ttl: 10 * 6e4, max: 300 });
  function parsePoolTokens(info) {
    if (!info?.token_x?.address || !info?.token_y?.address) return null;
    if (info.token_x.decimals == null || info.token_y.decimals == null) return null;
    const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
    const binStep = Number(info.pool_config?.bin_step ?? info.bin_step);
    return { tokenX: side(info.token_x), tokenY: side(info.token_y), binStep: binStep > 0 ? binStep : null };
  }
  function notePoolTokens(type, address, info) {
    if (!address || !info) return;
    const parsed = parsePoolTokens(info);
    if (parsed) immutablePoolTokens.set(`${type}:${address}`, parsed);
  }
  function getCachedPoolTokens(type, address) {
    return immutablePoolTokens.get(`${type}:${address}`) || null;
  }
  function datapiPool(type, address, { timeout = TIMEOUTS.poolDetail, retryMiss = false } = {}) {
    const key = `${type}:${address}`;
    if (retryMiss && datapiPools.get(key) === null) datapiPools.delete(key);
    return datapiPools.load(key, async () => {
      const meta = { failed: false };
      const info = await fetchJson(`${DATAPI[type]}/pools/${encodeURIComponent(address)}`, { timeout, meta });
      if (!info && meta.failed) throw FETCH_FAILED;
      if (info) notePoolTokens(type, address, info);
      return info;
    });
  }
  var clusterEpoch = createCache({
    ttl: (info) => {
      if (!info) return 0;
      if (Number.isFinite(info.slotsRemaining) && info.slotsRemaining > 0) {
        return Math.min(30 * 6e4, Math.max(6e4, Math.round(info.slotsRemaining * 350)));
      }
      return 10 * 6e4;
    },
    max: 1
  });
  async function fetchCurrentEpoch() {
    try {
      const info = await clusterEpoch.load("mainnet", async () => {
        const res = await rpcResult("getEpochInfo", []);
        const epoch = Number(res?.epoch);
        if (!Number.isInteger(epoch) || epoch < 0) throw FETCH_FAILED;
        const slotsInEpoch = Number(res?.slotsInEpoch);
        const slotIndex = Number(res?.slotIndex);
        const slotsRemaining = Number.isFinite(slotsInEpoch) && Number.isFinite(slotIndex) ? Math.max(0, slotsInEpoch - slotIndex) : null;
        return { epoch, slotsRemaining };
      });
      return info.epoch;
    } catch {
      return null;
    }
  }
  function fetchMintSecurity(mint) {
    return mintSecurity.load(mint, async () => {
      const answer = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
      if (!answer) return { ...NO_MINT_ACCOUNT, rpcFailed: true };
      const currentEpoch = needsTransferFeeEpoch(answer.value) ? await fetchCurrentEpoch() : null;
      return { ...parseMintAccountRpc(answer.value, currentEpoch), rpcFailed: false };
    });
  }
  async function enrichMeteoraPools(pairs, mint, { meta }) {
    const todo = pairs.filter((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected).sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
    const estimate = (p, type) => {
      p._meteoraData = type ? estimateMeteoraData(p, type) : { isRejected: true };
    };
    const primary = todo.slice(0, DETAILED_POOLS);
    const extraUnlabelled = [];
    for (const p of todo.slice(DETAILED_POOLS)) {
      const labelled = classifyPoolType(p);
      if (labelled) estimate(p, labelled);
      else if (extraUnlabelled.length < UNLABELLED_POOL_LIMIT) extraUnlabelled.push(p);
      else estimate(p, null);
    }
    await Promise.allSettled([...primary, ...extraUnlabelled].map(async (p) => {
      const labelled = classifyPoolType(p);
      if (!isPublicKey(p.pairAddress)) return estimate(p, labelled);
      let failed = false;
      const answers3 = await Promise.all((labelled ? [labelled] : ["DAMM v2", "DLMM"]).map(
        (type) => datapiPool(type, p.pairAddress).then(
          (info) => info ? { info, type } : null,
          () => {
            failed = true;
            return null;
          }
        )
      ));
      const found = answers3.find(Boolean);
      if (found) {
        p._meteoraData = meteoraData(found.info, found.type, mint);
        if (p._meteoraData.tvl != null) p.liquidity = { ...p.liquidity || {}, usd: p._meteoraData.tvl };
      } else {
        estimate(p, labelled);
        if (failed) meta.failed = true;
      }
    }));
  }
  var nextSeq = () => {
    lastSeq = Math.max(Date.now(), lastSeq + 1);
    seqCache.set("last", lastSeq);
    return lastSeq;
  };
  function copyPair(p) {
    const tok = (t) => t ? { address: t.address, name: t.name, symbol: t.symbol } : void 0;
    const out = {
      chainId: p.chainId,
      dexId: p.dexId,
      pairAddress: p.pairAddress,
      labels: Array.isArray(p.labels) ? [...p.labels] : p.labels,
      baseToken: tok(p.baseToken),
      quoteToken: tok(p.quoteToken),
      priceUsd: p.priceUsd,
      priceNative: p.priceNative,
      volume: p.volume ? { h24: p.volume.h24 } : void 0,
      liquidity: p.liquidity ? { usd: p.liquidity.usd } : void 0,
      priceChange: p.priceChange ? { h24: p.priceChange.h24 } : void 0,
      marketCap: p.marketCap,
      fdv: p.fdv,
      pairCreatedAt: p.pairCreatedAt
    };
    if (p._tokenMint !== void 0) out._tokenMint = p._tokenMint;
    if (p._fromMeteoraSearch) out._fromMeteoraSearch = true;
    if (p._priceRepaired) out._priceRepaired = true;
    if (p._meteoraData) out._meteoraData = { ...p._meteoraData };
    return out;
  }
  function makePayload({ tokenMint, pairs, names, prices, rugTelemetry, dataSource = null, coingeckoData = false, partial }) {
    return {
      tokenMint,
      tokenSymbol: names.tokenSymbol,
      tokenName: names.tokenName,
      allPairs: pairs.filter(isShownPool).map(copyPair),
      benchmarkPrice: prices.benchmarkPrice,
      marketCap: prices.marketCap,
      solPrice: prices.solPrice ?? null,
      rugTelemetry,
      dataSource,
      // True when anything shown came from CoinGecko (pools or market data): the widget shows the credit
      coingeckoData,
      partial,
      seq: nextSeq()
    };
  }
  function searchMeteoraPools(mint, meta, { signal = null, types = POOL_TYPES } = {}) {
    const fetchOne = async (type) => {
      const searchMeta = { failed: false };
      const url = `${DATAPI[type]}/pools?query=${encodeURIComponent(mint)}&page_size=${SEARCH_PAGE_SIZE}`;
      const answer = await fetchJson(url, { timeout: TIMEOUTS.meteoraSearch, meta: searchMeta, signal });
      if (signal?.aborted) throw FETCH_FAILED;
      if (searchMeta.failed) throw FETCH_FAILED;
      if (Array.isArray(answer?.data)) {
        for (const mPool of answer.data) notePoolTokens(type, mPool?.address, mPool);
      }
      return answer;
    };
    return Promise.all(POOL_TYPES.map((type) => {
      if (!types.includes(type)) return Promise.resolve(null);
      const key = `${type}:${mint}`;
      const load = signal ? searchAnswers.get(key) !== void 0 ? Promise.resolve(searchAnswers.get(key)) : fetchOne(type).then((ans) => ans ? searchAnswers.set(key, ans) : ans) : searchAnswers.load(key, () => fetchOne(type));
      return load.catch(() => {
        if (!signal?.aborted) meta.failed = true;
        return null;
      });
    }));
  }
  var FALLBACK_MIN_MS = 2500;
  var fallbackTimeout = (budget, started) => Math.max(FALLBACK_MIN_MS, budget - (Date.now() - started));
  async function fetchTokenPairs(mint, meta) {
    const started = Date.now();
    try {
      const answer2 = await tokenPools(mint);
      if (answer2) return { answer: answer2, source: DATA_SOURCES.coingecko };
    } catch {
    }
    const timeout = fallbackTimeout(TIMEOUTS.dexscreener, started);
    const answer = await fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout, meta });
    return { answer, source: answer?.pairs?.length ? DATA_SOURCES.dexscreener : null };
  }
  async function fetchPairByAddress(addr, meta, budget) {
    const started = Date.now();
    if (isPublicKey(addr)) {
      try {
        const answer2 = await poolByAddress(addr);
        if (answer2) return { answer: answer2, source: DATA_SOURCES.coingecko };
      } catch {
      }
    }
    const answer = await fetchJson(`${DEXSCREENER}/pairs/solana/${addr}`, { timeout: fallbackTimeout(budget, started), meta });
    return { answer, source: answer?.pair || answer?.pairs?.length ? DATA_SOURCES.dexscreener : null };
  }
  function rejectUnverifiedCoingeckoPools(pairs, source) {
    if (source !== DATA_SOURCES.coingecko) return;
    for (const p of pairs) {
      if (isSupportedMeteoraPair(p) && !p._meteoraData && classifyPoolType(p) === null) p._meteoraData = { isRejected: true };
    }
  }
  var fetchTokenMarket = (mint) => isPublicKey(mint) ? tokenMarket(mint).catch(() => null) : Promise.resolve(null);
  var fetchTokenInfo = (mint) => isPublicKey(mint) ? tokenInfo(mint) : Promise.resolve(null);
  function rugTelemetryOf({ signals, mintMeta, info, prices }) {
    const cgHolders = info?.holders ?? null;
    return {
      mintMeta,
      holders: cgHolders ?? signals.holders,
      holdersSource: cgHolders != null ? "coingecko" : signals.holders != null ? "meteora" : null,
      fdvUsd: signals.fdvUsd ?? prices.marketCap,
      createdAtMs: signals.createdAtMs,
      freezeAuthorityDisabledHint: signals.freezeAuthorityDisabledHint,
      coingeckoInfo: info || null
    };
  }
  async function resolveAndFetchPools(addr, { addressKind = "unknown" } = {}) {
    await cachesReady;
    const meta = { failed: false };
    let tokenMint = addr;
    let allPairs = [];
    let searches = [null, null];
    let dataSource = null;
    const pairsOf = (answer) => Array.isArray(answer?.pairs) ? answer.pairs : [];
    const fetchTokens = async (mint) => {
      const { answer, source } = await fetchTokenPairs(mint, meta);
      return { pairs: pairsOf(answer), source };
    };
    const fetchPair = async (timeout) => {
      const { answer, source } = await fetchPairByAddress(addr, meta, timeout);
      return { ...targetMintOfPair(answer), source };
    };
    const searchMeteora = (mint) => searchMeteoraPools(mint, meta);
    let market = null;
    const startMarket = (mint) => {
      if (market?.mint !== mint) market = { mint, promise: fetchTokenMarket(mint) };
    };
    const mintCheck = { current: null };
    const infoCheck = { current: null };
    const startMintCheck = (mint) => {
      mintCheck.current = isPublicKey(mint) ? { mint, promise: fetchMintSecurity(mint) } : null;
      if (infoCheck.current?.mint !== mint) infoCheck.current = { mint, promise: fetchTokenInfo(mint) };
    };
    const mintExists = async () => !!(await mintCheck.current?.promise)?.exists;
    const fetchByMint = async (mint, fallbackPair = null) => {
      startMintCheck(mint);
      startMarket(mint);
      const [tokens, answers3] = await Promise.all([fetchTokens(mint), searchMeteora(mint)]);
      searches = answers3;
      allPairs = tokens.pairs;
      dataSource = tokens.source;
      if (allPairs.length === 0 && fallbackPair) {
        allPairs = [fallbackPair.pair];
        dataSource = fallbackPair.source;
      }
    };
    const switchToMint = async (resolved) => {
      tokenMint = resolved.mint;
      rememberPair(addr, resolved.mint);
      await fetchByMint(resolved.mint, resolved);
    };
    const hasSearchPoolForMint = (mint) => searches.some((s) => Array.isArray(s?.data) && s.data.some((p) => mintSide(p, mint) != null));
    const knownMint = knownMints.has(addr);
    const knownPairMint = pairMints.get(addr);
    if (addressKind === "pair" && !knownPairMint && !knownMint) {
      const resolved = await fetchPair(TIMEOUTS.dexscreener);
      if (resolved.mint) await switchToMint(resolved);
    } else if (knownMint || knownPairMint || addressKind === "mint") {
      tokenMint = knownPairMint || addr;
      await fetchByMint(tokenMint);
      const hasAnyPool = allPairs.length > 0 || hasSearchPoolForMint(tokenMint);
      if (hasAnyPool || await mintExists()) {
        if (!knownPairMint) rememberMint(addr);
      } else if (!knownMint && !knownPairMint) {
        const resolved = await fetchPair(TIMEOUTS.pairRecheck);
        if (resolved.mint && resolved.mint !== tokenMint) await switchToMint(resolved);
      }
    } else {
      const probeAc = new AbortController();
      startMintCheck(addr);
      startMarket(addr);
      const searchMeta = { failed: false };
      const searchP = searchMeteoraPools(addr, searchMeta, { signal: probeAc.signal });
      const [tokens, pairAnswer] = await Promise.all([fetchTokens(addr), fetchPair(TIMEOUTS.dexscreener)]);
      allPairs = tokens.pairs;
      dataSource = tokens.source;
      const resolvedPair = allPairs.length === 0 && pairAnswer.pair ? pairAnswer : null;
      if (resolvedPair?.mint && resolvedPair.mint !== addr) {
        probeAc.abort();
        await switchToMint(resolvedPair);
      } else {
        searches = await searchP;
        if (searchMeta.failed) meta.failed = true;
        const hasAnyPool = allPairs.length > 0 || hasSearchPoolForMint(addr);
        if (hasAnyPool || await mintExists()) {
          rememberMint(addr);
        } else if (resolvedPair?.mint) {
          rememberMint(addr);
          allPairs = [resolvedPair.pair];
          dataSource = resolvedPair.source;
        }
      }
    }
    const pairsByAddr = /* @__PURE__ */ new Map();
    for (const p of allPairs) if (p?.pairAddress) pairsByAddr.set(p.pairAddress, p);
    POOL_TYPES.forEach((type, i) => {
      for (const { pair, exact } of searchPairs(searches[i], type, tokenMint)) {
        const existing = pairsByAddr.get(pair.pairAddress);
        if (!existing) {
          allPairs.push(pair);
          if (pair.pairAddress) pairsByAddr.set(pair.pairAddress, pair);
        } else if (isMeteoraDex(existing.dexId) && !isDammV1(existing)) {
          existing._meteoraData = exact;
          if (exact.tvl != null) existing.liquidity = { ...existing.liquidity || {}, usd: exact.tvl };
        }
      }
    });
    rejectUnverifiedCoingeckoPools(allPairs, dataSource);
    repairQuotePrices(allPairs, tokenMint);
    const names = tokenNames(allPairs, tokenMint);
    const signals = rugSignals(tokenMint, searches[0]?.data, searches[1]?.data, allPairs);
    let mintMeta = null;
    const mintMetaReady = mintCheck.current ? mintCheck.current.promise.then((data) => {
      mintMeta = data;
    }, () => {
    }) : Promise.resolve();
    const needsEnrich = allPairs.some((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected);
    const [, , marketData, info] = await Promise.all([
      needsEnrich ? enrichMeteoraPools(allPairs, tokenMint, { meta }).catch((e) => console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message)) : null,
      mintMetaReady,
      market?.mint === tokenMint ? market.promise : null,
      infoCheck.current && infoCheck.current.mint === tokenMint ? infoCheck.current.promise : null
    ]);
    const counted = allPairs.filter((p) => !(p.chainId === "solana" && isMeteoraDex(p.dexId) && (isDammV1(p) || isDlmmPro(p) || p._meteoraData?.isRejected)));
    if (needsEnrich) repairQuotePrices(counted, tokenMint);
    const prices = withMarket(benchmark(counted, tokenMint, { refPrice: marketData?.priceUsd }), marketData);
    return makePayload({
      tokenMint,
      pairs: allPairs,
      names,
      prices,
      rugTelemetry: rugTelemetryOf({ signals, mintMeta, info, prices }),
      dataSource,
      coingeckoData: dataSource === DATA_SOURCES.coingecko || !!marketData || !!info,
      partial: meta.failed
    });
  }
  function withMarket(prices, marketData) {
    const cap = marketData?.marketCap ?? marketData?.fdv ?? null;
    return cap ? { ...prices, marketCap: cap } : prices;
  }
  var scans = /* @__PURE__ */ new Map();
  var freshListeners = [];
  function onFreshPools(fn) {
    freshListeners.push(fn);
  }
  function getPools(addr, { addressKind = "unknown" } = {}) {
    const canonical = pairMints.get(addr);
    const settled = justSettled.get(addr) || (canonical ? justSettled.get(canonical) : void 0);
    if (settled) return Promise.resolve(settled);
    const running2 = scans.get(addr) || (canonical ? scans.get(canonical) : void 0);
    if (running2) return running2;
    let scan = null;
    const end = () => {
      if (scans.get(addr) === scan) scans.delete(addr);
    };
    scan = resolveAndFetchPools(addr, { addressKind }).then(
      (data) => {
        end();
        if (!data.partial) {
          const isNew = !recentResults.has(addr) || !!data.tokenMint && data.tokenMint !== addr && !recentResults.has(data.tokenMint);
          justSettled.set(addr, data);
          recentResults.set(addr, data);
          if (data.tokenMint && data.tokenMint !== addr) {
            justSettled.set(data.tokenMint, data);
            recentResults.set(data.tokenMint, data);
          }
          maybeMirrorRecent(isNew);
        }
        for (const fn of freshListeners) {
          Promise.resolve().then(() => fn(data)).catch((e) => console.warn("[MetAgent Background] Pool result listener failed:", e.message));
        }
        return data;
      },
      (err) => {
        end();
        throw err;
      }
    );
    scans.set(addr, scan);
    return scan;
  }
  async function scanForWatchlist(mint, target = "all") {
    if (target === "all") return getPools(mint, { addressKind: "mint" });
    const existing = justSettled.get(mint) || scans.get(mint);
    if (existing) return existing;
    await cachesReady;
    const wantType = target === "dlmm" ? "DLMM" : "DAMM v2";
    const meta = { failed: false };
    const [tokens, searches] = await Promise.all([
      fetchTokenPairs(mint, meta),
      searchMeteoraPools(mint, meta, { types: [wantType] })
    ]);
    const allPairs = Array.isArray(tokens.answer?.pairs) ? tokens.answer.pairs : [];
    const pairsByAddr = /* @__PURE__ */ new Map();
    for (const p of allPairs) if (p?.pairAddress) pairsByAddr.set(p.pairAddress, p);
    POOL_TYPES.forEach((type, i) => {
      if (type !== wantType) return;
      for (const { pair, exact } of searchPairs(searches[i], type, mint)) {
        const hit = pairsByAddr.get(pair.pairAddress);
        if (!hit) {
          allPairs.push(pair);
          if (pair.pairAddress) pairsByAddr.set(pair.pairAddress, pair);
        } else if (isMeteoraDex(hit.dexId) && !isDammV1(hit)) {
          hit._meteoraData = exact;
          if (exact.tvl != null) hit.liquidity = { ...hit.liquidity || {}, usd: exact.tvl };
        }
      }
    });
    rejectUnverifiedCoingeckoPools(allPairs, tokens.source);
    const hasCandidate = allPairs.some((p) => {
      if (!isSupportedMeteoraPair(p) || p._meteoraData?.isRejected) return false;
      const type = classifyPoolType(p);
      return type === wantType || type === null;
    });
    if (!hasCandidate) {
      if (meta.failed) throw new Error("watchlist scan incomplete: a pool source failed");
      return null;
    }
    const mintMetaP = isPublicKey(mint) ? fetchMintSecurity(mint).catch(() => null) : Promise.resolve(null);
    const needsEnrich = allPairs.some((p) => isSupportedMeteoraPair(p) && !p._meteoraData?.isExact && !p._meteoraData?.isRejected);
    const [mintMeta, , marketData, info] = await Promise.all([
      mintMetaP,
      needsEnrich ? enrichMeteoraPools(allPairs, mint, { meta }).catch(() => {
      }) : null,
      fetchTokenMarket(mint),
      fetchTokenInfo(mint)
    ]);
    repairQuotePrices(allPairs, mint);
    const names = tokenNames(allPairs, mint);
    const signals = rugSignals(mint, searches[0]?.data, searches[1]?.data, allPairs);
    const counted = allPairs.filter((p) => !(p.chainId === "solana" && isMeteoraDex(p.dexId) && (isDammV1(p) || isDlmmPro(p) || p._meteoraData?.isRejected)));
    const prices = withMarket(benchmark(counted, mint, { refPrice: marketData?.priceUsd }), marketData);
    const data = makePayload({
      tokenMint: mint,
      pairs: allPairs,
      names,
      prices,
      rugTelemetry: rugTelemetryOf({ signals, mintMeta, info, prices }),
      dataSource: tokens.source,
      coingeckoData: tokens.source === DATA_SOURCES.coingecko || !!marketData || !!info,
      partial: meta.failed
    });
    for (const fn of freshListeners) {
      Promise.resolve().then(() => fn(data)).catch((e) => console.warn("[MetAgent Background] Pool result listener failed:", e.message));
    }
    return data;
  }
  function servePools(addr, { addressKind = "unknown", fast = true, tabId = null } = {}) {
    const ok = (data) => ({ success: true, data });
    const fail = (err) => {
      console.error("[MetAgent Background] Error resolving pools:", err);
      return { success: false, error: err?.message || "Failed to fetch pools" };
    };
    const push = (data) => {
      if (data && tabId != null) sendToTab(tabId, { type: MSG.POOLS_ENRICHED, requestedAddr: addr, data });
    };
    if (!fast) return getPools(addr, { addressKind }).then(ok, fail);
    return new Promise((reply) => {
      whenCachesReady(() => {
        const settled = justSettled.get(addr);
        if (settled) return reply(ok(settled));
        const recent = recentResults.get(addr) ?? (pairMints.has(addr) ? recentResults.get(pairMints.get(addr)) : void 0);
        if (recent) {
          reply(ok({ ...recent, stale: true }));
          getPools(addr, { addressKind }).then(push, () => {
          });
          return;
        }
        getPools(addr, { addressKind }).then((data) => reply(ok(data)), (err) => reply(fail(err)));
      });
    });
  }
  async function fetchTokenMeta(mint) {
    await cachesReady;
    const cached = recentResults.get(mint);
    if (cached && (cached.tokenSymbol || cached.tokenName)) {
      return { tokenSymbol: cached.tokenSymbol || "", tokenName: cached.tokenName || "", failed: false };
    }
    const fromCg = await tokenName(mint).catch(() => null);
    if (fromCg && (fromCg.symbol || fromCg.name)) {
      return { tokenSymbol: fromCg.symbol, tokenName: fromCg.name, failed: false };
    }
    const meta = { failed: false };
    const tokens = await fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout: TIMEOUTS.dexscreener, meta });
    const pairs = Array.isArray(tokens?.pairs) ? tokens.pairs : [];
    let names = tokenNames(pairs, mint);
    if (!names.tokenSymbol && !names.tokenName) {
      const searchPairsAll = [];
      const answers3 = await searchMeteoraPools(mint, meta);
      POOL_TYPES.forEach((type, i) => {
        for (const { pair } of searchPairs(answers3[i], type, mint)) searchPairsAll.push(pair);
      });
      names = tokenNames(searchPairsAll, mint);
    }
    return {
      tokenSymbol: names.tokenSymbol || "",
      tokenName: names.tokenName || "",
      failed: meta.failed && !names.tokenSymbol && !names.tokenName
    };
  }

  // src/bg/discord.js
  var API = "https://discord.com/api/v10";
  var GATEWAY = "wss://gateway.discord.gg/?v=10&encoding=json";
  var GATEWAY_TIMEOUT_MS = 1e4;
  var MAX_CONTENT = 2e3;
  var MAX_IDENTIFIED = 5;
  var FLAG_SUPPRESS_EMBEDS = 1 << 2;
  var dmChannels = createCache({ max: 200 });
  var botIdOf = (token) => token.split(".")[0];
  function escapeDiscordMarkdown(text) {
    return String(text ?? "").replace(/([\\*_~`|>#\-[\]()<@])/g, "\\$1");
  }
  var HINTS = {
    50007: "Discord won't deliver a DM: share a server with the bot and allow DMs from its members",
    10013: "Unknown user: check the user ID",
    50035: "Discord refused the user ID"
  };
  function describeError(res) {
    if (res.status === 401) return "Invalid bot token";
    const code = res.json?.code;
    if (HINTS[code]) return HINTS[code];
    if (typeof res.json?.message === "string" && res.json.message) return res.json.message;
    return `Discord answered HTTP ${res.status}`;
  }
  async function post(path, payload, token) {
    try {
      return await postJsonResponse(`${API}${path}`, payload, {
        timeout: TIMEOUTS.discord,
        headers: { Authorization: `Bot ${token}` }
      });
    } catch (e) {
      return { ok: false, status: 0, json: { message: e?.message || "Network error" } };
    }
  }
  var failure = (res) => ({
    ok: false,
    error: describeError(res),
    retryAfterMs: res.status === 429 ? Math.max(0, Number(res.json?.retry_after) || 0) * 1e3 : 0
  });
  function discordGatewayLoginImpl(token) {
    return new Promise((resolve) => {
      if (typeof WebSocket !== "function") return resolve({ ok: false, error: "No WebSocket here" });
      let ws = null;
      let done = false;
      const finish2 = (res) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          ws?.close(1e3);
        } catch {
        }
        resolve(res);
      };
      const timer = setTimeout(() => finish2({ ok: false, error: "Discord's Gateway didn't answer in time" }), GATEWAY_TIMEOUT_MS);
      try {
        ws = new WebSocket(GATEWAY);
      } catch {
        return finish2({ ok: false, error: "Couldn't reach Discord's Gateway" });
      }
      const socket = ws;
      socket.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg?.op === 10) {
          socket.send(JSON.stringify({ op: 2, d: { token, intents: 0, properties: { os: "browser", browser: "MetAgent", device: "MetAgent" } } }));
        } else if (msg?.op === 0 && msg.t === "READY") {
          finish2({ ok: true });
        } else if (msg?.op === 9) {
          finish2({ ok: false, error: "Discord refused the bot's login" });
        }
      };
      socket.onclose = (event) => finish2(event.code === 4004 ? { ok: false, error: "Invalid bot token", fatal: true } : { ok: false, error: `Discord closed the Gateway connection (${event.code})` });
    });
  }
  var discordHooks = { gatewayLogin: discordGatewayLoginImpl };
  function discordGatewayLogin(token) {
    return discordHooks.gatewayLogin(token);
  }
  var identifying = /* @__PURE__ */ new Map();
  async function discordIdentifyOnce(token) {
    const key = KEYS.dcIdentified;
    const id = botIdOf(token);
    if (identifying.has(id)) return identifying.get(id);
    const run = (async () => {
      let list = [];
      try {
        const stored = (await extApi.storage.local.get([key]))?.[key];
        if (Array.isArray(stored)) list = stored.filter((v) => typeof v === "string");
      } catch {
      }
      if (list.includes(id)) return { ok: true };
      const res = await discordGatewayLogin(token);
      if (res.ok) {
        await extApi.storage.local.set({ [key]: [id, ...list].slice(0, MAX_IDENTIFIED) }).catch(() => {
        });
      } else {
        console.warn("[MetAgent Background] Discord Gateway login:", res.error);
      }
      return res;
    })().finally(() => {
      if (identifying.get(id) === run) identifying.delete(id);
    });
    identifying.set(id, run);
    return run;
  }
  async function dmChannel(token, userId) {
    const cacheKey = `${botIdOf(token)}:${userId}`;
    const cached = dmChannels.get(cacheKey);
    if (cached) return { ok: true, id: cached };
    const res = await post("/users/@me/channels", { recipient_id: userId }, token);
    if (!res.ok) return failure(res);
    const id = res.json?.id;
    if (!isDiscordSnowflake(id)) return { ok: false, error: "Discord gave no DM channel", retryAfterMs: 0 };
    dmChannels.set(cacheKey, id);
    return { ok: true, id };
  }
  function discordMessagePayload(content, button = null) {
    const payload = {
      content: String(content).slice(0, MAX_CONTENT),
      allowed_mentions: { parse: [] },
      flags: FLAG_SUPPRESS_EMBEDS
    };
    if (button?.url) {
      payload.components = [{ type: 1, components: [{ type: 2, style: 5, label: button.label, url: button.url }] }];
    }
    return payload;
  }
  async function sendDiscord(token, userId, content, button = null) {
    const login = await discordIdentifyOnce(token);
    if (login.fatal) return { ok: false, error: login.error, retryAfterMs: 0 };
    const channel = await dmChannel(token, userId);
    if (!channel.ok) return channel;
    const res = await post(`/channels/${channel.id}/messages`, discordMessagePayload(content, button), token);
    if (res.ok) return { ok: true };
    if (res.status === 404) dmChannels.delete(`${botIdOf(token)}:${userId}`);
    return failure(res);
  }
  async function sendDiscordTest(token, userId) {
    const text = "✅ **MetAgent test alert**\nDiscord alerts are working. You'll get a message here when a watched token gets a Meteora pool.";
    const res = await sendDiscord(token, userId, text, { label: "Trade on Meteora", url: "https://app.meteora.ag" });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  }

  // src/bg/alerts.js
  var alertsInFlight = /* @__PURE__ */ new Set();
  var alertRetryAt = createCache({ max: 500 });
  var ALERT_RETRY_MS = 55 * 1e3;
  var waitingForRetry = (mint) => (alertRetryAt.get(mint.toLowerCase()) || 0) > Date.now();
  async function readWatchlist() {
    const res = await extApi.storage.local.get([KEYS.watchlist]);
    const list = res?.[KEYS.watchlist];
    return Array.isArray(list) ? list.filter((item) => item && typeof item === "object" && typeof item.mint === "string") : [];
  }
  var watchlistQueue = Promise.resolve();
  function updateWatchlist(mutate) {
    const run = watchlistQueue.then(async () => {
      const list = await readWatchlist();
      const next = mutate(list);
      if (next === false) return list;
      const saved = next ?? list;
      await extApi.storage.local.set({ [KEYS.watchlist]: saved });
      return saved;
    });
    watchlistQueue = run.catch(() => {
    });
    return run;
  }
  async function mutateWatchlist(msg, senderTabId = null) {
    const op = msg?.op;
    try {
      if (op === "toggle") {
        const mint = typeof msg.mint === "string" ? msg.mint : "";
        if (!mint) return { ok: false, error: "Invalid mint" };
        let added = false;
        const list = await updateWatchlist((items) => {
          const idx = items.findIndex((item) => isSameMint(item.mint, mint));
          alertRetryAt.delete(mint.toLowerCase());
          if (idx !== -1) {
            items.splice(idx, 1);
            return items;
          }
          added = true;
          items.push({
            mint,
            symbol: typeof msg.symbol === "string" ? msg.symbol : "",
            name: typeof msg.name === "string" ? msg.name : "",
            poolType: normalizeAlertTarget(msg.poolType),
            addedAt: Date.now(),
            tabId: msg.tabId ?? senderTabId ?? null
          });
          return items;
        });
        return { ok: true, list, added };
      }
      if (op === "setTarget") {
        const mint = typeof msg.mint === "string" ? msg.mint : "";
        if (!mint) return { ok: false, error: "Invalid mint" };
        const list = await updateWatchlist((items) => {
          const item = items.find((n) => isSameMint(n.mint, mint));
          if (!item) return false;
          const next = normalizeAlertTarget(msg.poolType);
          if (item.poolType === next) return false;
          item.poolType = next;
          delete item.sent;
          delete item.sentForType;
          alertRetryAt.delete(mint.toLowerCase());
          return items;
        });
        return { ok: true, list };
      }
      if (op === "fillMeta") {
        const mint = typeof msg.mint === "string" ? msg.mint : "";
        const symbol = typeof msg.symbol === "string" ? msg.symbol : "";
        const name = typeof msg.name === "string" ? msg.name : "";
        if (!mint) return { ok: false, error: "Invalid mint" };
        const list = await updateWatchlist((items) => {
          const item = items.find((n) => isSameMint(n.mint, mint));
          if (!item || !(!item.symbol && symbol || !item.name && name)) return false;
          item.symbol = item.symbol || symbol;
          item.name = item.name || name;
          return items;
        });
        return { ok: true, list };
      }
      if (op === "remove") {
        const mint = typeof msg.mint === "string" ? msg.mint : "";
        if (!mint) return { ok: false, error: "Invalid mint" };
        const list = await updateWatchlist((items) => {
          alertRetryAt.delete(mint.toLowerCase());
          return items.filter((item) => !isSameMint(item.mint, mint));
        });
        return { ok: true, list };
      }
      if (op === "clear") {
        const list = await updateWatchlist(() => {
          alertRetryAt.clear();
          return [];
        });
        return { ok: true, list };
      }
      return { ok: false, error: "Unknown watchlist operation" };
    } catch (e) {
      return { ok: false, error: e?.message || "Watchlist update failed" };
    }
  }
  async function dropSyncedTelegramSettings() {
    const keys = [...TELEGRAM_KEYS];
    try {
      const synced = await extApi.storage.sync.get(keys);
      if (!keys.some((k) => k in synced)) return;
      const local = await extApi.storage.local.get(keys);
      const missing = Object.fromEntries(keys.filter((k) => k in synced && !(k in local)).map((k) => [k, synced[k]]));
      if (Object.keys(missing).length) await extApi.storage.local.set(missing);
      await extApi.storage.sync.remove(keys);
    } catch (e) {
      console.warn("[MetAgent] Could not remove the old synced Telegram settings:", e?.message || e);
    }
  }
  function escapeTgHtml(text) {
    return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  async function sendTelegram(token, chatId, text, replyMarkup = null, plainText = null) {
    if (!isTelegramBotToken(token)) return { ok: false, description: "Invalid Telegram bot token" };
    if (!isTelegramChatId(chatId)) return { ok: false, description: "Invalid Telegram chat ID" };
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const payload = { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true };
    if (replyMarkup) payload.reply_markup = replyMarkup;
    const res = await postJson(url, payload, { timeout: TIMEOUTS.telegram });
    if (res && !res.ok && /can't parse entities/i.test(String(res.description || ""))) {
      const fallback = { chat_id: chatId, text: plainText ?? text.replace(/<[^>]+>/g, ""), disable_web_page_preview: true };
      if (replyMarkup) fallback.reply_markup = replyMarkup;
      return postJson(url, fallback, { timeout: TIMEOUTS.telegram });
    }
    return res;
  }
  async function sendTestAlert(token, chatId) {
    const text = "✅ <b>MetAgent test alert</b>\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.";
    const plain = "✅ MetAgent test alert\nTelegram alerts are working. You'll get a message here when a watched token gets a Meteora pool.";
    const markup = { inline_keyboard: [[{ text: "Trade on Meteora", url: "https://app.meteora.ag" }]] };
    try {
      const res = await sendTelegram(token, chatId, text, markup, plain);
      return res?.ok ? { ok: true } : { ok: false, error: res?.description || "Unknown Telegram Error" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  var wantsType = (notif, type) => {
    const target = normalizeAlertTarget(notif.poolType);
    return target === "all" || type === (target === "dlmm" ? "DLMM" : "DAMM v2");
  };
  function findAlertPool(notif, pairs) {
    if (!notif?.mint) return null;
    let best = null;
    let bestTvl = -1;
    let bestVol = -1;
    let bestType = null;
    for (const p of pairs || []) {
      if (!isShownPool(p) || !isTrustedQuotePool(p, notif.mint) || p._meteoraData?.isBlacklisted === true) continue;
      const type = classifyPoolType(p);
      if (!wantsType(notif, type)) continue;
      const tvl = Math.max(num2(p._meteoraData?.tvl) ?? 0, num2(p.liquidity?.usd) ?? 0);
      const vol = Math.max(0, num2(p.volume?.h24) ?? 0);
      if (!best || tvl > bestTvl || tvl === bestTvl && vol > bestVol) {
        best = p;
        bestTvl = tvl;
        bestVol = vol;
        bestType = type;
      }
    }
    if (!best || !bestType) return null;
    return {
      address: best.pairAddress,
      name: poolDisplayName(best, "Token", "SOL"),
      type: bestType,
      binStep: bestType === "DLMM" ? num2(best._meteoraData?.binStep) : null,
      baseFeePct: num2(best._meteoraData?.baseFeePct),
      url: meteoraPoolUrl(bestType, best.pairAddress)
    };
  }
  function formatAlertPoolParams(pool) {
    if (!pool) return "";
    const parts = [];
    const binStep = num2(pool.binStep);
    if (pool.type === "DLMM" && binStep != null) {
      parts.push(`Bin Step: ${Math.round(binStep)}`);
    }
    const baseFee = roundBaseFee(pool.baseFeePct);
    if (baseFee != null) {
      parts.push(`Base Fee: ${baseFee}%`);
    }
    return parts.join(" · ");
  }
  async function fillPoolParams(pool) {
    const isDlmm = pool.type === "DLMM";
    const missing = pool.baseFeePct == null || isDlmm && pool.binStep == null;
    if (!missing || !isPublicKey(pool.address)) return;
    const info = await datapiPool(pool.type, pool.address, { timeout: TIMEOUTS.alertPoolDetail }).catch(() => null);
    if (!info) return;
    const details = meteoraData(info, pool.type);
    if (isDlmm && pool.binStep == null) pool.binStep = details.binStep;
    if (pool.baseFeePct == null) pool.baseFeePct = details.baseFeePct;
  }
  function alertLines(notif, pool, rugInput, esc, formatCode) {
    const rug = evaluateTokenRugRisk({ ...rugInput, mint: notif.mint });
    let rugLine = "🛡️ Rug Check: Safe";
    if (rug.status === "danger") {
      rugLine = `🚨 HIGH RISK: ${esc(rug.hardFlags.map((f) => f.short).join(" · "))}`;
    } else if (rug.status === "caution") {
      rugLine = `⚠️ Caution: ${esc(rug.cautionFlags.map((f) => f.short).join(" · "))}`;
    } else if (rug.status === "unknown") {
      rugLine = "❔ Rug Check: not run (on-chain data unavailable)";
    }
    const symbol = notif.symbol ? `$${esc(String(notif.symbol).toUpperCase())} · ` : "";
    const params = formatAlertPoolParams(pool);
    const lines = [`🚨 ${symbol}new ${pool.type} pool · ${esc(pool.name || "Meteora Pool")}`];
    if (params) lines.push(`⚙️ ${esc(params)}`);
    lines.push(rugLine);
    lines.push(formatCode(notif.mint));
    return lines;
  }
  function buildPoolAlertMessage(notif, pool, rugInput) {
    return {
      text: alertLines(notif, pool, rugInput, escapeTgHtml, (mint) => `<code>${escapeTgHtml(mint)}</code>`).join("\n"),
      plainText: alertLines(notif, pool, rugInput, (s) => String(s ?? ""), (mint) => String(mint ?? "")).join("\n"),
      replyMarkup: { inline_keyboard: [[{ text: "Trade on Meteora", url: pool.url }]] }
    };
  }
  function buildDiscordAlertMessage(notif, pool, rugInput) {
    return {
      content: alertLines(notif, pool, rugInput, escapeDiscordMarkdown, (mint) => `\`${mint}\``).join("\n"),
      button: { label: "Trade on Meteora", url: pool.url }
    };
  }
  async function getAlertChannels() {
    const local = await extApi.storage.local.get([...TELEGRAM_KEYS, ...DISCORD_KEYS]);
    const tg = readTelegramSettings(local);
    const dc = readDiscordSettings(local);
    const channels = [];
    if (tg.enabled && isTelegramBotToken(tg.token) && isTelegramChatId(tg.chatId)) {
      channels.push({
        id: "telegram",
        errorType: MSG.TG_ERROR,
        async send(notif, pool, rugInput) {
          const { text, plainText, replyMarkup } = buildPoolAlertMessage(notif, pool, rugInput);
          let res;
          try {
            res = await sendTelegram(tg.token, tg.chatId, text, replyMarkup, plainText);
          } catch (e) {
            res = { ok: false, description: e.message };
          }
          if (res?.ok) return { ok: true };
          return {
            ok: false,
            error: res?.description || "Unknown Telegram Error",
            retryAfterMs: (Number(res?.parameters?.retry_after) || 0) * 1e3
          };
        }
      });
    }
    if (dc.enabled && isDiscordBotToken(dc.token) && isDiscordSnowflake(dc.userId)) {
      channels.push({
        id: "discord",
        errorType: MSG.DC_ERROR,
        send(notif, pool, rugInput) {
          const { content, button } = buildDiscordAlertMessage(notif, pool, rugInput);
          return sendDiscord(dc.token, dc.userId, content, button);
        }
      });
    }
    return channels;
  }
  function markSent(mint, channelIds, poolType) {
    return updateWatchlist((list) => {
      const entry = list.find((n) => isSameMint(n?.mint, mint));
      if (!entry) return false;
      const prev = entry.sentForType && entry.sentForType !== poolType ? [] : Array.isArray(entry.sent) ? entry.sent : [];
      entry.sent = [.../* @__PURE__ */ new Set([...prev, ...channelIds])];
      entry.sentForType = poolType;
      return list;
    });
  }
  async function alertWatchlistEntry(notif, pool, channels, rugInput) {
    const key = notif.mint.toLowerCase();
    if (alertsInFlight.has(key) || waitingForRetry(key)) return false;
    alertsInFlight.add(key);
    try {
      const current = (await readWatchlist()).find((n) => isSameMint(n?.mint, notif.mint));
      if (!current || !wantsType(current, pool.type)) return false;
      const sent = current.sentForType && current.sentForType !== pool.type ? [] : Array.isArray(current.sent) ? current.sent : [];
      const pending3 = channels.filter((c) => !sent.includes(c.id));
      if (pending3.length) {
        await fillPoolParams(pool);
        const results = await Promise.all(pending3.map(async (channel) => ({ channel, res: await channel.send(current, pool, rugInput) })));
        const failed = results.filter((r) => !r.res.ok);
        if (failed.length) {
          const delivered = results.filter((r) => r.res.ok).map((r) => r.channel.id);
          if (delivered.length) await markSent(notif.mint, delivered, pool.type);
          alertRetryAt.set(key, Date.now() + Math.max(ALERT_RETRY_MS, ...failed.map((r) => r.res.retryAfterMs || 0)));
          for (const { channel, res } of failed) {
            await sendToWatchTab(current.tabId, {
              type: channel.errorType,
              source: "alert",
              error: `${res.error} (alert kept, will retry)`
            });
          }
          return false;
        }
      }
      alertRetryAt.delete(key);
      const shownIn = await sendToWatchTab(current.tabId, {
        type: MSG.POOL_CREATED,
        mint: current.mint,
        poolType: pool.type,
        poolUrl: pool.url
      });
      if (!channels.length && shownIn == null) return false;
      await updateWatchlist((list) => list.filter((n) => !isSameMint(n?.mint, notif.mint)));
      return true;
    } finally {
      alertsInFlight.delete(key);
    }
  }
  async function alertFromPools(data) {
    if (!data?.tokenMint || !Array.isArray(data.allPairs) || data.allPairs.length === 0) return false;
    const notif = (await readWatchlist()).find((n) => isSameMint(n?.mint, data.tokenMint));
    if (!notif || !isPublicKey(notif.mint)) return false;
    const pool = findAlertPool(notif, data.allPairs);
    if (!pool) return false;
    const channels = await getAlertChannels();
    return alertWatchlistEntry(notif, pool, channels, { ...data.rugTelemetry || {} });
  }
  var checking = false;
  var WATCH_SCANS_AT_ONCE = 3;
  var feedTracker = createFeedTracker();
  async function checkWatchlist() {
    if (checking) return;
    checking = true;
    try {
      const byMint = /* @__PURE__ */ new Map();
      for (const notif of await readWatchlist()) {
        const mint = notif?.mint;
        if (!isPublicKey(mint) || waitingForRetry(mint)) continue;
        const key = mint.toLowerCase();
        const target = normalizeAlertTarget(notif.poolType);
        const prev = byMint.get(key);
        if (!prev) byMint.set(key, { mint, target });
        else if (prev.target !== target) prev.target = "all";
      }
      if (byMint.size === 0) return;
      const feed = await newMeteoraPools().catch(() => null);
      const entries = [...byMint.values()];
      const { scan } = feedTracker.plan(feed, entries.map((e) => e.mint), Date.now());
      const toScan = new Set(scan);
      await mapLimit(entries.filter((e) => toScan.has(e.mint)), WATCH_SCANS_AT_ONCE, async ({ mint, target }) => {
        const startedAt = Date.now();
        try {
          const data = await scanForWatchlist(mint, target);
          if (!data?.partial) feedTracker.scanned(mint, startedAt);
        } catch (e) {
          console.warn("[MetAgent Background] Watchlist check failed for", mint, e?.message);
        }
      });
    } finally {
      checking = false;
    }
  }
  onFreshPools(alertFromPools);

  // src/bg/quickfill.js
  async function walletBalance(wallet, mint) {
    const accounts = await deriveTokenAccounts(wallet, mint);
    if (!accounts) return null;
    const answer = await rpc("getMultipleAccounts", [accounts, { encoding: "jsonParsed", commitment: "processed" }]);
    return answer ? parseTokenAccounts(answer.value) : null;
  }
  var poolTokens = createCache({ ttl: (data) => data ? 6e4 : 0, max: 50 });
  function quickFillPoolInfo(kind, pool) {
    const type = POOL_TYPE_BY_KEY[kind];
    const shared3 = getCachedPoolTokens(type, pool);
    if (shared3) return Promise.resolve(shared3);
    return poolTokens.load(`${kind}:${pool}`, async () => {
      const info = await datapiPool(type, pool, { timeout: TIMEOUTS.quickFillPool, retryMiss: true }).catch(() => null);
      if (!info?.token_x?.address || !info?.token_y?.address) return null;
      const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
      const binStep = Number(info.pool_config?.bin_step);
      return { tokenX: side(info.token_x), tokenY: side(info.token_y), binStep: binStep > 0 ? binStep : null };
    });
  }

  // src/bg/wallet/request.js
  var PER_PAGE = WALLET_LP_PER_PAGE;
  var POOL_LIST_SIZE = 50;
  var POOL_ROWS_SIZE = 100;
  var DAMM_PAGE_SIZE = 100;
  var OPEN_POOL_PAGES = 4;
  var CONCURRENCY = 6;
  var COUNT_CONCURRENCY = 12;
  var COUNT_LIST_PAGES = 200;
  var RATE_RESERVE = 60;
  var MAX_TRIES = 3;
  var ROUND_MS = 2e4;
  var FEE_LIST_SIZE = 1e3;
  var FEE_LIST_PAGES = 20;
  var DAMM_FEE_DAYS = 1e3;
  var DAY = DAY_SEC;
  var MAX_DAYS = 365;
  var STATUSES = /* @__PURE__ */ new Set(["all", "open", "closed"]);
  var walletConfig = {
    // A query reads at most this many pages of the DLMM pool list and of DAMM v2's closed list
    // (250 pools, 500 positions). A token search on a busy wallet stops there and says so.
    scanPages: 5,
    // Requests per page request, after the first round. A reply cut short by it says settled: false and
    // the view asks again (the same query reads on): it keeps one answer from taking too long.
    requestsPerReply: 16,
    // Requests per countAll reply: the summary of a time range reads the whole range, a round at a time
    summaryRequests: 48,
    // Open pools at once (all are needed for page 1; 16 and 24 measured without a 429)
    openConcurrency: 16,
    // Grace window (ms) Page 1 waits for all-time closedFeeTotals after fill() finishes before
    // returning Page 1 cards immediately and letting countSummary finish the fees tile asynchronously
    feeTotalsWaitMs: 250
  };
  var nowSec = () => Math.floor(Date.now() / 1e3);
  var int = (v) => {
    const n = toFiniteNumber(v);
    return n == null ? null : Math.floor(n);
  };
  var sum = (...values) => {
    const known = values.filter((v) => v != null);
    return known.length ? known.reduce((a, b) => a + b, 0) : null;
  };
  var str = (v) => typeof v === "string" ? v : "";
  var usdOf = (t) => t ? toFiniteNumber(t.amount_usd) ?? sum(toFiniteNumber(t.amount_x_usd), toFiniteNumber(t.amount_y_usd)) : null;
  var solOf = (t) => t ? toFiniteNumber(t.amount_sol) ?? sum(toFiniteNumber(t.amount_x_sol), toFiniteNumber(t.amount_y_sol)) : null;
  var tokenOf = (mint, symbol) => ({ mint: str(mint), symbol: str(symbol).trim() || "?" });
  function parseWalletLpRequest(msg) {
    if (!msg || !isPublicKey(msg.wallet)) return null;
    const page = msg.page ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > WALLET_LP_MAX_PAGE) return null;
    const f = msg.filter && typeof msg.filter === "object" ? msg.filter : {};
    let token = typeof f.token === "string" ? f.token.trim() : "";
    if (token.startsWith("$")) token = token.slice(1);
    const tokenIsAddress = !!token && isPublicKey(token);
    if (token && !tokenIsAddress && !SYMBOL_RE.test(token)) return null;
    const hidden = f.exclude ?? [];
    if (!Array.isArray(hidden) || hidden.length > WALLET_LP_MAX_HIDDEN) return null;
    const exclude = /* @__PURE__ */ new Set();
    for (const item of hidden) {
      if (typeof item !== "string") return null;
      const term = item.trim().replace(/^\$/, "");
      if (isPublicKey(term)) exclude.add(term);
      else if (SYMBOL_RE.test(term)) exclude.add(term.toLowerCase());
      else return null;
    }
    const status = f.status ?? "all";
    if (!STATUSES.has(status)) return null;
    const time = (v) => v == null ? null : Number.isInteger(v) && v >= 0 && v <= 4e9 ? v : void 0;
    const from = time(f.from);
    const to = time(f.to);
    if (from === void 0 || to === void 0 || from != null && to != null && from > to) return null;
    return {
      wallet: msg.wallet,
      page,
      fresh: msg.fresh === true,
      readOn: msg.readOn === true,
      countAll: msg.countAll === true,
      filter: {
        token: tokenIsAddress ? token : token.toLowerCase(),
        tokenIsAddress,
        exclude: [...exclude].sort(),
        status,
        from,
        to,
        showEmpty: f.showEmpty === true
      }
    };
  }
  var isEmptyLp = (p) => p.status === "open" && typeof p.valueUsd === "number" && p.valueUsd < 5e-3;
  var lpSortKey = (p) => (p.status === "closed" ? p.closedAt ?? p.createdAt : p.createdAt) ?? 0;
  var termMatches = (base, pool, term) => term.length >= 32 && isPublicKey(term) ? base.mint === term || pool === term : base.symbol.toLowerCase() === term;
  var poolMatches = (base, pool, f) => (!f.token || termMatches(base, pool, f.token)) && !(f.exclude || []).some((term) => termMatches(base, pool, term));
  function lpMatchesFilter(p, f) {
    if (!poolMatches(p.base, p.pool, f)) return false;
    if (f.status && f.status !== "all" && p.status !== f.status) return false;
    const at = lpSortKey(p);
    if (f.from != null && at < f.from) return false;
    if (f.to != null && at > f.to) return false;
    return true;
  }
  var unfiltered = (f) => !f.token && !f.exclude?.length && f.from == null && f.to == null;

  // src/bg/wallet/mappers.js
  function finish(p) {
    const end = p.status === "closed" ? p.closedAt : nowSec();
    p.holdSec = p.createdAt != null && end != null && end >= p.createdAt ? end - p.createdAt : null;
    p.meteoraUrl = meteoraPoolUrl(p.type, p.pool);
    return p;
  }
  function dlmmPoolMeta(item) {
    return {
      pool: str(item?.poolAddress),
      x: tokenOf(item?.tokenXMint, item?.tokenX),
      y: tokenOf(item?.tokenYMint, item?.tokenY),
      binStep: toFiniteNumber(item?.binStep),
      baseFeePct: toFiniteNumber(item?.baseFee),
      // already in percent (bin step 4: 0.04)
      lastClosedAt: int(item?.lastClosedAt)
    };
  }
  function dlmmLpPosition(row, meta) {
    const closed = row?.isClosed === true;
    const range = { minPrice: toFiniteNumber(row?.minPrice), lowerBinId: int(row?.lowerBinId), binStep: meta.binStep };
    const live = row?.unrealizedPnl || {};
    const unclaimed = closed ? null : sum(toFiniteNumber(live.unclaimedFeeTokenX?.usd), toFiniteNumber(live.unclaimedFeeTokenY?.usd));
    const unclaimedSol = closed ? null : sum(toFiniteNumber(live.unclaimedFeeTokenX?.amountSol), toFiniteNumber(live.unclaimedFeeTokenY?.amountSol));
    const fees = row?.allTimeFees?.total;
    return finish({
      address: str(row?.positionAddress),
      pool: meta.pool,
      type: "DLMM",
      name: `${meta.x.symbol} / ${meta.y.symbol}`,
      base: baseTokenOf(meta.x, meta.y),
      status: closed ? "closed" : "open",
      inRange: closed || row?.isOutOfRange == null ? null : !row.isOutOfRange,
      createdAt: int(row?.createdAt),
      closedAt: closed ? int(row?.closedAt) : null,
      depositUsd: toFiniteNumber(row?.allTimeDeposits?.total?.usd),
      depositSol: toFiniteNumber(row?.allTimeDeposits?.total?.sol),
      withdrawUsd: toFiniteNumber(row?.allTimeWithdrawals?.total?.usd),
      withdrawSol: toFiniteNumber(row?.allTimeWithdrawals?.total?.sol),
      feesUsd: sum(toFiniteNumber(fees?.usd), unclaimed),
      feesSol: sum(toFiniteNumber(fees?.sol), unclaimedSol),
      valueUsd: closed ? null : toFiniteNumber(live.balances),
      valueSol: closed ? null : toFiniteNumber(live.balancesSol),
      pnlUsd: toFiniteNumber(row?.pnlUsd),
      pnlPct: toFiniteNumber(row?.pnlPctChange),
      pnlSol: toFiniteNumber(row?.pnlSol),
      pnlSolPct: toFiniteNumber(row?.pnlSolPctChange),
      minPrice: toFiniteNumber(row?.minPrice),
      maxPrice: toFiniteNumber(row?.maxPrice),
      lowerBinId: int(row?.lowerBinId),
      upperBinId: int(row?.upperBinId),
      activePrice: closed ? null : toFiniteNumber(row?.poolActivePrice),
      binStep: meta.binStep,
      baseFeePct: meta.baseFeePct ?? null,
      // The entry when the first deposit's transaction can't be read (average of all deposits)
      depositEntryBin: lpEntryBinFromDeposits(range, row?.allTimeDeposits, meta.y.mint)
    });
  }
  function dammLpPosition(row, closed) {
    const x = tokenOf(row?.token_x?.address, row?.token_x?.symbol);
    const y = tokenOf(row?.token_y?.address, row?.token_y?.symbol);
    const unclaimed = closed ? null : usdOf(row?.current_position?.unclaimed_fees);
    const unclaimedSol = closed ? null : solOf(row?.current_position?.unclaimed_fees);
    return finish({
      address: str(row?.position_address),
      pool: str(row?.pool_address),
      type: "DAMM v2",
      name: x.symbol !== "?" || y.symbol !== "?" ? `${x.symbol} / ${y.symbol}` : str(row?.pool_name) || "? / ?",
      base: baseTokenOf(x, y),
      status: closed ? "closed" : "open",
      inRange: null,
      createdAt: int(row?.created_at),
      closedAt: closed ? int(row?.closed_at) : null,
      depositUsd: usdOf(row?.total_deposits),
      depositSol: solOf(row?.total_deposits),
      // the amount_*_sol fields (live, 20 Nov 2026; not in the OpenAPI schema)
      withdrawUsd: usdOf(row?.total_withdraws),
      withdrawSol: solOf(row?.total_withdraws),
      feesUsd: sum(usdOf(row?.total_claimed_fees), unclaimed),
      feesSol: sum(solOf(row?.total_claimed_fees), unclaimedSol),
      valueUsd: closed ? null : usdOf(row?.current_position?.current_deposits),
      valueSol: closed ? null : solOf(row?.current_position?.current_deposits),
      pnlUsd: toFiniteNumber(closed ? row?.pnl : row?.unrealized_pnl),
      pnlPct: toFiniteNumber(closed ? row?.pnl_change_pct : row?.unrealized_pnl_change_pct),
      pnlSol: toFiniteNumber(row?.pnl_sol),
      pnlSolPct: toFiniteNumber(row?.pnl_sol_pct_change),
      minPrice: null,
      maxPrice: null,
      lowerBinId: null,
      upperBinId: null,
      activePrice: null,
      binStep: null,
      baseFeePct: null
    });
  }

  // src/bg/wallet/streams.js
  var answers2 = createCache({ ttl: 6e4, max: 300 });
  var fetchAnswer = async (url) => {
    const json = await fetchJson(url, { timeout: TIMEOUTS.walletLp });
    if (json == null || typeof json !== "object") throw new Error("No answer");
    return json;
  };
  function get(q, url) {
    return answers2.load(`${q.gen}|${url}`, () => fetchAnswer(url));
  }
  var closedPools = createCache({ ttl: 30 * 60 * 1e3, max: 5e3 });
  var closedPoolKey = (meta, url) => meta.lastClosedAt == null ? null : `${meta.lastClosedAt}|${url}`;
  var dlmmPoolUrl = (q, meta, status, page) => `${DLMM_API}/positions/${encodeURIComponent(meta.pool)}/pnl?user=${q.wallet}&status=${status}&page=${page}&page_size=${POOL_ROWS_SIZE}`;
  var closedPoolKept = (q, meta) => {
    const key = closedPoolKey(meta, dlmmPoolUrl(q, meta, "closed", 1));
    return key != null && closedPools.has(key);
  };
  async function attempt(q, source, fn, onFail) {
    try {
      await fn();
    } catch {
      q.failed.add(source);
      onFail?.();
    }
  }
  var daysBack = (f, at = nowSec()) => f.from == null ? MAX_DAYS : Math.min(MAX_DAYS, Math.max(1, Math.ceil((at - f.from) / DAY)));
  var wants = (q, status) => q.filter.status === "all" || q.filter.status === status;
  function add(q, p) {
    if (!p.address || q.seen.has(p.address)) return;
    q.seen.add(p.address);
    if (!lpMatchesFilter(p, q.filter)) return;
    if (!q.filter.showEmpty && isEmptyLp(p)) q.emptyHidden++;
    else q.positions.push(p);
  }
  function again(q, key, url) {
    if (pausedMs(url) > 0) return true;
    const tries = (q.tries.get(key) || 0) + 1;
    q.tries.set(key, tries);
    return tries < MAX_TRIES;
  }
  var listPages = (q) => q.uncapped ? COUNT_LIST_PAGES : walletConfig.scanPages;
  function uncap(q) {
    if (q.uncapped) return;
    q.uncapped = true;
    if (q.dlmmListCapped || !q.dlmmListDone) {
      q.dlmmListCapped = false;
      q.dlmmListDone = false;
      q.dlmmListPage = 0;
      q.dlmmListSize = FEE_LIST_SIZE;
    }
    if (q.dammCapped) Object.assign(q, { dammCapped: false, dammDone: false });
  }
  async function fetchDlmmPool(q, meta, status, page = 1) {
    const url = dlmmPoolUrl(q, meta, status, page);
    const kept = status === "closed" ? closedPoolKey(meta, url) : null;
    const data = await (kept ? closedPools.load(kept, () => fetchAnswer(url)) : get(q, url));
    const rows = Array.isArray(data.positions) ? data.positions : [];
    const list = rows.map((row) => dlmmLpPosition(row, meta));
    list.forEach((p) => add(q, p));
    const key = `${status}|${meta.pool}`;
    if (data.hasNext === true && list.length) {
      q.dlmmMore.set(key, { meta, status, page: page + 1, bound: status === "open" ? Infinity : Math.min(...list.map(lpSortKey)) });
    } else {
      q.dlmmMore.delete(key);
    }
    return list.length;
  }
  function takePoolList(q, items) {
    for (const item of items) {
      const meta = dlmmPoolMeta(item);
      if (meta.lastClosedAt != null) q.dlmmListBound = meta.lastClosedAt;
      if (!isPublicKey(meta.pool) || q.closedFetched.has(meta.pool) || q.dlmmQueued.has(meta.pool)) continue;
      if (!poolMatches(baseTokenOf(meta.x, meta.y), meta.pool, q.filter)) continue;
      q.dlmmQueued.add(meta.pool);
      q.dlmmQueue.push(meta);
    }
  }
  async function fetchDlmmPoolList(q) {
    if (q.dlmmListPage >= listPages(q)) {
      q.dlmmListDone = true;
      q.dlmmListCapped = true;
      return 1;
    }
    const pageSize = q.dlmmListSize || POOL_LIST_SIZE;
    const url = (page) => `${DLMM_API}/portfolio?user=${q.wallet}&page=${page}&page_size=${pageSize}&days_back=${daysBack(q.filter, q.startedAt)}`;
    const first = ++q.dlmmListPage;
    let data;
    try {
      data = await get(q, url(first));
    } catch (err) {
      q.dlmmListPage--;
      if (again(q, `list|${pageSize}|${first}`, DLMM_API)) return 1;
      throw err;
    }
    if (first === 1) q.dlmmListTotal = toFiniteNumber(data.totalCount);
    const items = Array.isArray(data.pools) ? data.pools : [];
    takePoolList(q, items);
    if (data.hasNext !== true || !items.length) {
      q.dlmmListDone = true;
      return 1;
    }
    if (!q.filter.token || first !== 1) return 1;
    const pages = Math.ceil((toFiniteNumber(data.totalCount) || 0) / (toFiniteNumber(data.pageSize) || pageSize));
    if (pages <= 1) return 1;
    const last = Math.min(pages, listPages(q));
    const rest = [];
    for (let page = 2; page <= last; page++) rest.push(page);
    const settled = await Promise.allSettled(rest.map((page) => get(q, url(page))));
    for (const a of settled) {
      if (a.status === "fulfilled") takePoolList(q, Array.isArray(a.value?.pools) ? a.value.pools : []);
      else q.failed.add("DLMM");
    }
    q.dlmmListPage = last;
    q.dlmmListDone = true;
    if (pages > last) q.dlmmListCapped = true;
    return 1 + rest.length;
  }
  async function fetchQueuedPools(q, budget = Infinity, { reserve = 0, until = Infinity } = {}) {
    if (q.uncapped) {
      let requests2 = 0;
      const retry2 = [];
      const takeNext = () => {
        while (q.dlmmQueue.length) {
          const meta = q.dlmmQueue[0];
          if (q.closedFetched.has(meta.pool)) {
            q.dlmmQueue.shift();
            continue;
          }
          const kept = closedPoolKept(q, meta);
          if (!kept) {
            if (requests2 >= budget || Date.now() > until) return null;
            const wait = hostWait(DLMM_API, reserve);
            if (wait > 0) {
              q.waitMs = Math.max(q.waitMs, wait);
              return null;
            }
            requests2++;
          }
          q.dlmmQueue.shift();
          q.closedFetched.add(meta.pool);
          return meta;
        }
        return null;
      };
      const worker = async () => {
        for (let meta = takeNext(); meta; meta = takeNext()) {
          try {
            await fetchDlmmPool(q, meta, "closed");
          } catch {
            if (again(q, `closed|${meta.pool}`, DLMM_API)) {
              q.closedFetched.delete(meta.pool);
              retry2.push(meta);
            } else {
              q.failed.add("DLMM");
            }
          }
        }
      };
      const workers = Math.min(COUNT_CONCURRENCY, Math.max(1, q.dlmmQueue.length));
      await Promise.all(Array.from({ length: workers }, worker));
      if (retry2.length) q.dlmmQueue.unshift(...retry2);
      return requests2;
    }
    const size = Math.max(1, Math.min(CONCURRENCY, budget));
    const batch = [];
    let requests = 0;
    while (q.dlmmQueue.length && requests < size) {
      const meta = q.dlmmQueue.shift();
      if (q.closedFetched.has(meta.pool)) continue;
      batch.push(meta);
      if (!closedPoolKept(q, meta)) requests++;
    }
    batch.forEach((meta) => q.closedFetched.add(meta.pool));
    const retry = [];
    await Promise.all(batch.map(async (meta) => {
      try {
        await fetchDlmmPool(q, meta, "closed");
      } catch {
        if (again(q, `closed|${meta.pool}`, DLMM_API)) {
          q.closedFetched.delete(meta.pool);
          retry.push(meta);
        } else {
          q.failed.add("DLMM");
        }
      }
    }));
    q.dlmmQueue.unshift(...retry);
    return requests;
  }
  async function fetchDammOpen(q, pool = null) {
    let cursor = null;
    for (let n = 0; n < walletConfig.scanPages; n++) {
      let url = `${DAMM_API}/wallets/${q.wallet}/open_positions?limit=${DAMM_PAGE_SIZE}`;
      if (pool) url += `&pool=${pool}`;
      else if (q.filter.tokenIsAddress) url += `&token_mint=${q.filter.token}`;
      if (cursor) url += `&next_cursor=${encodeURIComponent(cursor)}`;
      const data = await get(q, url);
      const rows = Array.isArray(data.data) ? data.data : [];
      rows.forEach((row) => add(q, dammLpPosition(row, false)));
      cursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
      if (!cursor || !rows.length) return;
    }
    q.scanCapped = true;
  }
  var dammClosedStart = (q) => q.filter.from ?? q.startedAt - MAX_DAYS * DAY;
  async function fetchDammClosed(q) {
    if (q.dammPages >= listPages(q)) {
      q.dammDone = true;
      q.dammCapped = true;
      return 1;
    }
    const page = ++q.dammPages;
    let url = `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=${DAMM_PAGE_SIZE}&start_time=${dammClosedStart(q)}`;
    if (q.poolOnly) url += `&pool=${q.filter.token}`;
    if (q.dammCursor) url += `&next_cursor=${encodeURIComponent(q.dammCursor)}`;
    try {
      const data = await get(q, url);
      const rows = Array.isArray(data.data) ? data.data : [];
      const list = rows.map((row) => dammLpPosition(row, true));
      list.forEach((p) => add(q, p));
      q.dammCursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
      if (!q.dammCursor || !list.length) q.dammDone = true;
      else q.dammBound = Math.min(...list.map(lpSortKey));
    } catch {
      q.dammPages--;
      if (!again(q, `damm|${page}`, DAMM_API)) {
        q.failed.add("DAMM v2");
        q.dammDone = true;
      }
    }
    return 1;
  }
  async function fetchDlmmOpenPools(q) {
    const f = q.filter;
    const mintParam = f.tokenIsAddress && !q.poolOnly ? `&token_mint=${f.token}` : "";
    const url = (page) => `${DLMM_API}/portfolio/open?user=${q.wallet}&page=${page}&page_size=${POOL_LIST_SIZE}${mintParam}`;
    const first = await get(q, url(1));
    const lists = [first];
    const totalPages = Math.ceil((toFiniteNumber(first.totalCount) || 0) / (toFiniteNumber(first.pageSize) || POOL_LIST_SIZE));
    const pages = Math.min(OPEN_POOL_PAGES, totalPages);
    if (first.hasNext === true && (totalPages > OPEN_POOL_PAGES || pages <= 1)) q.scanCapped = true;
    if (first.hasNext === true && pages > 1) {
      const rest = await Promise.allSettled(Array.from({ length: pages - 1 }, (_, i) => get(q, url(i + 2))));
      for (const a of rest) {
        if (a.status === "fulfilled") lists.push(a.value);
        else q.failed.add("DLMM");
      }
    }
    const metas = lists.flatMap((d) => Array.isArray(d.pools) ? d.pools : []).map(dlmmPoolMeta).filter((meta) => isPublicKey(meta.pool) && poolMatches(baseTokenOf(meta.x, meta.y), meta.pool, f));
    let done = 0;
    q.onProgress?.({ done, total: metas.length });
    await mapLimit(metas, walletConfig.openConcurrency, async (meta) => {
      await attempt(q, "DLMM", () => fetchDlmmPool(q, meta, "open"));
      q.onProgress?.({ done: ++done, total: metas.length });
    });
  }
  async function checkPoolAddress(q) {
    const pool = q.filter.token;
    const meta = { pool, x: tokenOf("", "?"), y: tokenOf("", "?"), binStep: null, baseFeePct: null, lastClosedAt: null };
    const [dlmm, dammOpen, dammClosed] = await Promise.all([
      get(q, `${DLMM_API}/positions/${pool}/pnl?user=${q.wallet}&status=all&page_size=1`).catch(() => null),
      get(q, `${DAMM_API}/wallets/${q.wallet}/open_positions?limit=1&pool=${pool}`).catch(() => null),
      get(q, `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=1&start_time=${dammClosedStart(q)}&pool=${pool}`).catch(() => null)
    ]);
    const rowsOf = (answer, key) => Array.isArray(answer?.[key]) ? answer[key].length : 0;
    const dlmmRows = rowsOf(dlmm, "positions");
    const dammRows = rowsOf(dammOpen, "data") + rowsOf(dammClosed, "data");
    if (!dlmmRows && !dammRows) return false;
    q.poolOnly = true;
    if (dlmmRows) {
      const info = await get(q, `${DLMM_API}/pools/${pool}`).catch(() => null);
      if (info) {
        meta.x = tokenOf(info.token_x?.address, info.token_x?.symbol);
        meta.y = tokenOf(info.token_y?.address, info.token_y?.symbol);
        meta.binStep = toFiniteNumber(info.pool_config?.bin_step);
        meta.baseFeePct = toFiniteNumber(info.pool_config?.base_fee_pct);
      }
      const statuses = q.filter.status === "all" ? ["open", "closed"] : [q.filter.status];
      await Promise.all(statuses.map((status) => attempt(q, "DLMM", () => fetchDlmmPool(q, meta, status))));
    }
    q.dlmmListDone = true;
    if (dammRows) {
      if (wants(q, "open")) await attempt(q, "DAMM v2", () => fetchDammOpen(q, pool));
      if (wants(q, "closed")) await fetchDammClosed(q);
      else q.dammDone = true;
    } else {
      q.dammDone = true;
    }
    return true;
  }
  async function firstRound(q) {
    const f = q.filter;
    if (f.tokenIsAddress && await checkPoolAddress(q)) return;
    const jobs = [];
    if (wants(q, "open")) {
      jobs.push(attempt(q, "DLMM", () => fetchDlmmOpenPools(q)));
      jobs.push(attempt(q, "DAMM v2", () => fetchDammOpen(q)));
    }
    if (wants(q, "closed")) {
      jobs.push(fetchDammClosed(q));
      jobs.push(attempt(q, "DLMM", () => fetchDlmmPoolList(q), () => {
        q.dlmmListDone = true;
      }));
    } else {
      q.dammDone = true;
      q.dlmmListDone = true;
    }
    await Promise.all(jobs);
  }
  function pending2(q) {
    const list = [];
    if (!q.dammDone) list.push({ bound: q.dammBound, host: DAMM_API, run: () => fetchDammClosed(q) });
    for (const [key, more] of q.dlmmMore) {
      list.push({
        bound: more.bound,
        host: DLMM_API,
        run: async () => {
          q.dlmmMore.delete(key);
          try {
            await fetchDlmmPool(q, more.meta, more.status, more.page);
          } catch {
            if (again(q, `more|${key}|${more.page}`, DLMM_API)) q.dlmmMore.set(key, more);
            else q.failed.add("DLMM");
          }
          return 1;
        }
      });
    }
    if (q.dlmmQueue.length) {
      list.push({
        bound: q.dlmmQueue[0].lastClosedAt ?? Infinity,
        host: DLMM_API,
        run: (opts) => fetchQueuedPools(q, opts?.budget, opts)
      });
    } else if (!q.dlmmListDone) {
      list.push({
        bound: q.dlmmListBound,
        host: DLMM_API,
        run: async () => {
          let n = 1;
          await attempt(q, "DLMM", async () => {
            n = await fetchDlmmPoolList(q);
          }, () => {
            q.dlmmListDone = true;
          });
          return n;
        }
      });
    }
    return list;
  }
  function frontier(q) {
    const top = Math.min(Math.max(-Infinity, ...pending2(q).map((s) => s.bound)), q.filter.to ?? Infinity);
    return q.filter.from != null && top < q.filter.from ? -Infinity : top;
  }
  function hostWait(url, reserve) {
    const paused = pausedMs(url);
    if (paused > 0) return paused;
    const room = reserve > 0 ? rateRoom(url) : null;
    return room && room.remaining <= reserve ? room.resetMs + 250 : 0;
  }

  // src/bg/wallet/summary.js
  var FEE_LIST_CONCURRENCY = 4;
  var addUp = (rows, value) => {
    const values = rows.map(value);
    return values.every((v) => v != null) ? values.reduce((a, b) => a + b, 0) : null;
  };
  function allTimeClosed(q) {
    const w = q.wallet;
    return Promise.all([
      get(q, `${DLMM_API}/portfolio/total?user=${w}`).catch(() => null),
      get(q, `${DAMM_API}/wallets/${w}/total`).catch(() => null)
    ]).then(([dlmm, damm]) => {
      const both = (a, b) => a == null || b == null ? null : a + b;
      return {
        count: both(int(dlmm?.totalClosedPositions), int(damm?.total_closed_positions)),
        pnlUsd: both(toFiniteNumber(dlmm?.totalPnlUsd), toFiniteNumber(damm?.total_pnl_usd)),
        pnlSol: both(toFiniteNumber(dlmm?.totalPnlSol), toFiniteNumber(damm?.total_pnl_sol))
      };
    });
  }
  async function dlmmClosedTotals(q) {
    const url = (page) => `${DLMM_API}/portfolio?user=${q.wallet}&page=${page}&page_size=${FEE_LIST_SIZE}&days_back=${MAX_DAYS}`;
    const first = await fetchAnswer(url(1));
    const size = toFiniteNumber(first.pageSize) || FEE_LIST_SIZE;
    const pages = first.hasNext === true ? Math.ceil((toFiniteNumber(first.totalCount) || 0) / size) : 1;
    if (first.hasNext === true && pages <= 1) throw new Error("No usable total");
    if (pages > FEE_LIST_PAGES) throw new Error("Too many pools to add up");
    const rest = new Array(Math.max(0, pages - 1));
    await mapLimit(
      Array.from({ length: rest.length }, (_, i) => i),
      FEE_LIST_CONCURRENCY,
      async (i) => {
        rest[i] = await fetchAnswer(url(i + 2));
      }
    );
    const pools = /* @__PURE__ */ new Map();
    for (const data of [first, ...rest]) {
      for (const item of Array.isArray(data.pools) ? data.pools : []) pools.set(str(item?.poolAddress), item);
    }
    const rows = [...pools.values()];
    return {
      count: int(first.totalPositions),
      depositUsd: addUp(rows, (r) => toFiniteNumber(r.totalDeposit)),
      depositSol: addUp(rows, (r) => toFiniteNumber(r.totalDepositSol)),
      feesUsd: addUp(rows, (r) => toFiniteNumber(r.totalFee)),
      feesSol: addUp(rows, (r) => toFiniteNumber(r.totalFeeSol))
    };
  }
  async function dammClosedTotals(q) {
    const rows = /* @__PURE__ */ new Map();
    const startTime = q.startedAt - DAMM_FEE_DAYS * DAY;
    let cursor = null;
    for (let n = 0; n < FEE_LIST_PAGES; n++) {
      let url = `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=${FEE_LIST_SIZE}&start_time=${startTime}`;
      if (cursor) url += `&next_cursor=${encodeURIComponent(cursor)}`;
      const data = await fetchAnswer(url);
      const list = Array.isArray(data.data) ? data.data : [];
      list.forEach((row) => rows.set(str(row?.position_address), row));
      cursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
      if (!cursor || !list.length) {
        const all = [...rows.values()];
        return {
          count: all.length,
          depositUsd: addUp(all, (r) => usdOf(r.total_deposits)),
          depositSol: addUp(all, (r) => solOf(r.total_deposits)),
          feesUsd: addUp(all, (r) => usdOf(r.total_claimed_fees)),
          feesSol: addUp(all, (r) => solOf(r.total_claimed_fees))
        };
      }
    }
    throw new Error("Too many positions to add up");
  }
  function closedFeeTotals(q) {
    if (q.feeTotalsFailed) return Promise.resolve(null);
    if (q.feeTotalsSettled) return Promise.resolve(q.feeTotalsValue);
    q.feeTotals ??= Promise.all([dlmmClosedTotals(q), dammClosedTotals(q)]).then(([dlmm, damm]) => {
      const both = (key) => dlmm[key] == null || damm[key] == null ? null : dlmm[key] + damm[key];
      const res = both("feesUsd") == null ? null : {
        count: dlmm.count == null ? null : dlmm.count + damm.count,
        depositUsd: both("depositUsd"),
        depositSol: both("depositSol"),
        feesUsd: both("feesUsd"),
        feesSol: both("feesSol")
      };
      q.feeTotalsSettled = true;
      q.feeTotalsValue = res;
      if (!res) q.feeTotalsFailed = true;
      return res;
    }).catch(() => {
      q.feeTotalsFailed = true;
      q.feeTotalsSettled = true;
      q.feeTotalsValue = null;
      return null;
    });
    return q.feeTotals;
  }
  var FEES_STILL_LOADING = /* @__PURE__ */ Symbol("fees_still_loading");
  function countProgress(q) {
    const f = q.filter;
    if (f.status === "open" || f.token || f.exclude?.length || !q.dlmmListTotal) return null;
    return { done: Math.min(q.closedFetched.size, q.dlmmListTotal), total: q.dlmmListTotal };
  }
  async function summaryOf(q, { waitForFees = false } = {}) {
    const list = q.positions;
    const field = (key) => addUp(list, (p) => p[key]);
    const countable = frontier(q) !== -Infinity || q.dlmmListCapped || q.dammCapped;
    const complete = !countable && !q.scanCapped;
    const out = {
      status: q.filter.status,
      complete,
      countable,
      capped: q.scanCapped,
      count: list.length,
      pnlUsd: field("pnlUsd"),
      pnlSol: field("pnlSol"),
      depositUsd: field("depositUsd"),
      depositSol: field("depositSol"),
      feesUsd: field("feesUsd"),
      feesSol: field("feesSol"),
      valueUsd: q.filter.status === "open" ? field("valueUsd") : null,
      valueSol: q.filter.status === "open" ? field("valueSol") : null,
      inRange: list.filter((p) => p.inRange === true).length,
      rangeKnown: list.filter((p) => p.inRange != null).length,
      winsUsd: list.length > 0 && list.every((p) => p.pnlUsd != null) ? list.filter((p) => p.pnlUsd > 0).length : null,
      winsSol: list.length > 0 && list.every((p) => p.pnlSol != null) ? list.filter((p) => p.pnlSol > 0).length : null,
      emptyHidden: q.emptyHidden,
      progress: countProgress(q)
    };
    if (q.filter.status === "closed" && unfiltered(q.filter)) {
      const totalsP = closedFeeTotals(q);
      const feeWait = waitForFees || q.feeTotalsSettled ? totalsP : Promise.race([totalsP, sleep(walletConfig.feeTotalsWaitMs).then(() => FEES_STILL_LOADING)]);
      const [exact, totals] = await Promise.all([allTimeClosed(q), feeWait]);
      if (exact.count != null) {
        Object.assign(out, exact, { exact: true });
        if (totals === FEES_STILL_LOADING) {
          out.complete = false;
          out.countable = true;
        } else if (totals) {
          Object.assign(out, {
            complete: true,
            countable: false,
            depositUsd: totals.depositUsd,
            depositSol: totals.depositSol,
            feesUsd: totals.feesUsd,
            feesSol: totals.feesSol,
            // Fees and deposits reach back 365 days (DLMM's list); the all-time count says if that's all
            feesPartial: totals.count == null || totals.count < exact.count,
            // Wins need every position: not counted here
            winsUsd: null,
            winsSol: null,
            progress: null
          });
        } else if (list.length < exact.count) {
          out.feesPartial = true;
        }
      }
    }
    return out;
  }

  // src/bg/wallet.js
  var generations = createCache({ max: 200 });
  var queries = createCache({ ttl: 5 * 60 * 1e3, max: 20 });
  function newQuery(wallet, filter, gen) {
    return {
      wallet,
      filter,
      gen,
      startedAt: nowSec(),
      // anchors default closed-range start_time so caching & pagination stay consistent
      started: false,
      poolOnly: false,
      onProgress: null,
      positions: [],
      // matching positions, any order (sorted when a page is read)
      emptyHidden: 0,
      // matching open positions left out because they are empty (isEmptyLp)
      seen: /* @__PURE__ */ new Set(),
      // position addresses already read
      failed: /* @__PURE__ */ new Set(),
      // "DLMM" | "DAMM v2"
      scanCapped: false,
      // the open lists were cut (the closed ones: dlmmListCapped, dammCapped)
      uncapped: false,
      // countAll: the closed lists are read past the scan cap
      tries: /* @__PURE__ */ new Map(),
      // request key -> failed tries (MAX_TRIES)
      waitMs: 0,
      // the last fill stopped for the rate limit: ms until the host may be asked
      feeTotals: null,
      // promise of closedFeeTotals (unfiltered closed summary)
      feeTotalsSettled: false,
      feeTotalsValue: null,
      feeTotalsFailed: false,
      closedFetched: /* @__PURE__ */ new Set(),
      // closed-list pools whose closed positions were asked for
      dlmmQueued: /* @__PURE__ */ new Set(),
      // closed-list pools already added to dlmmQueue
      dlmmQueue: [],
      // closed-list pools not asked for yet, newest close first
      dlmmListPage: 0,
      dlmmListSize: 0,
      // 0 = default POOL_LIST_SIZE (50); switches to FEE_LIST_SIZE (1000) when uncapped
      dlmmListDone: false,
      dlmmListCapped: false,
      dlmmListTotal: null,
      // pools in the closed list (its totalCount), for the counting progress
      dlmmListBound: Infinity,
      // newest close a pool not listed yet can have
      dlmmMore: /* @__PURE__ */ new Map(),
      // pool -> { meta, status, page, bound }: a pool with more than one page of positions
      dammCursor: null,
      dammPages: 0,
      dammDone: false,
      dammCapped: false,
      dammBound: Infinity,
      chain: Promise.resolve()
    };
  }
  async function fill(q, target, count2 = target, budget = walletConfig.requestsPerReply, { reserve = 0 } = {}) {
    if (!q.started) {
      q.started = true;
      await firstRound(q);
    }
    q.waitMs = 0;
    const until = Date.now() + ROUND_MS;
    let requests = 0;
    while (requests < budget && Date.now() <= until) {
      const top = frontier(q);
      if (top === -Infinity) break;
      if (Number.isFinite(target) && q.positions.length >= count2 && q.positions.filter((p) => lpSortKey(p) > top).length >= target) break;
      const tasks = pending2(q);
      if (!Number.isFinite(target) && tasks.length > 1) {
        const byHost = /* @__PURE__ */ new Map();
        for (const t of tasks) {
          const cur = byHost.get(t.host);
          if (!cur || t.bound > cur.bound) byHost.set(t.host, t);
        }
        const runnable = [];
        let minWait = 0;
        for (const t of byHost.values()) {
          const wait2 = hostWait(t.host, reserve);
          if (wait2 > 0) minWait = minWait ? Math.min(minWait, wait2) : wait2;
          else runnable.push(t);
        }
        if (!runnable.length) {
          q.waitMs = minWait;
          break;
        }
        const rem = budget - requests;
        const spentList = await Promise.all(runnable.map((t) => t.run({ budget: rem, reserve, until })));
        for (const s of spentList) requests += typeof s === "number" ? s : 1;
        if (q.waitMs > 0) break;
        continue;
      }
      const next = tasks.reduce((a, b) => b.bound > a.bound ? b : a);
      const wait = hostWait(next.host, reserve);
      if (wait > 0) {
        q.waitMs = wait;
        break;
      }
      const spent = await next.run({ budget: budget - requests, reserve, until });
      requests += typeof spent === "number" ? spent : 1;
      if (q.waitMs > 0) break;
    }
  }
  function pageOf(q, page) {
    q.positions.sort((a, b) => lpSortKey(b) - lpSortKey(a) || (a.address < b.address ? -1 : 1));
    const start = (page - 1) * PER_PAGE;
    const positions = q.positions.slice(start, start + PER_PAGE);
    const top = frontier(q);
    return {
      positions,
      settled: top === -Infinity || positions.length === PER_PAGE && lpSortKey(positions[PER_PAGE - 1]) > top,
      hasMore: q.positions.length > start + PER_PAGE || top !== -Infinity,
      lastPage: top === -Infinity ? Math.max(1, Math.ceil(q.positions.length / PER_PAGE)) : null,
      pagesKnown: Math.max(1, Math.ceil(q.positions.length / PER_PAGE)),
      failed: [...q.failed].sort(),
      scanCapped: q.scanCapped || q.dlmmListCapped || q.dammCapped,
      waitMs: q.waitMs
    };
  }
  async function walletLpHistory({ wallet, page, filter, fresh, readOn = false, countAll = false, onProgress = null }) {
    if (fresh) generations.set(wallet, (generations.get(wallet) || 0) + 1);
    const gen = generations.get(wallet) || 0;
    const key = `${gen}|${wallet}|${filter.token}|${(filter.exclude || []).join(",")}|${filter.status}|${filter.from ?? ""}|${filter.to ?? ""}|${filter.showEmpty ? "empty" : ""}`;
    let q = queries.get(key);
    if (!q || page === 1 && q.failed.size && !readOn) {
      q = newQuery(wallet, filter, gen);
      queries.set(key, q);
    }
    const run = q.chain.then(async () => {
      q.onProgress = onProgress;
      if (filter.status === "closed" && unfiltered(filter)) closedFeeTotals(q);
      try {
        const reach = (walletPagerReach(page) - 1) * PER_PAGE + 1;
        await fill(q, page * PER_PAGE, reach);
        let waitForFees = false;
        if (countAll) {
          if (filter.status === "closed" && unfiltered(filter) && q.feeTotals && !q.feeTotalsFailed) {
            waitForFees = true;
            const totals = await closedFeeTotals(q);
            if (!totals) {
              uncap(q);
              await fill(q, Infinity, Infinity, walletConfig.summaryRequests, { reserve: RATE_RESERVE });
            }
          } else {
            uncap(q);
            await fill(q, Infinity, Infinity, walletConfig.summaryRequests, { reserve: RATE_RESERVE });
          }
        }
        return { page, ...pageOf(q, page), summary: await summaryOf(q, { waitForFees }) };
      } finally {
        q.onProgress = null;
      }
    });
    q.chain = run.catch(() => {
    });
    const reply = await run;
    if (reply.failed.length === 2 && !reply.positions.length) {
      queries.delete(key);
      return { success: false, error: "Meteora's data API didn't answer. Try again shortly." };
    }
    return { success: true, ...reply };
  }

  // src/bg/strategy.js
  var SHAPES = ["Spot", "Curve", "Bid-Ask"];
  var SHAPE_RATIO = 1.25;
  var LP_STRATEGY_MAX_ADDS = 12;
  var MIN_SHARE = 10;
  var RPC_CONCURRENCY = 6;
  var MAINNET_CONCURRENCY = 3;
  var INSTRUCTIONS = /* @__PURE__ */ new Map([
    ["92,4,176,193,119,185,83,9", "rebalance"],
    // rebalance_liquidity
    ["7,3,150,127,148,40,61,200", "byStrategy"],
    // add_liquidity_by_strategy
    ["3,221,149,218,111,141,118,213", "byStrategy"],
    // add_liquidity_by_strategy2
    ["41,5,238,175,100,225,6,205", "byStrategyOneSide"],
    // add_liquidity_by_strategy_one_side
    ["28,140,238,99,231,162,21,149", "byWeight"],
    // add_liquidity_by_weight
    ["209,59,63,91,111,200,153,228", "byWeight"],
    // add_liquidity_by_weight2
    ["94,155,103,151,70,95,220,165", "oneSideByWeight"],
    // add_liquidity_one_side
    ["161,194,103,84,171,71,250,154", "oneSidePrecise"],
    // add_liquidity_one_side_precise
    ["33,51,163,201,117,98,125,231", "oneSidePrecise"],
    // add_liquidity_one_side_precise2
    ["181,157,89,67,143,182,52,72", "distribution"],
    // add_liquidity
    ["228,162,78,28,70,219,116,115", "distribution"]
    // add_liquidity2
  ]);
  function reader(bytes) {
    const view2 = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 0;
    const take = (n) => {
      if (at + n > bytes.length) throw new RangeError("Instruction data too short");
      const start = at;
      at += n;
      return start;
    };
    return {
      skip: (n) => {
        take(n);
      },
      u8: () => view2.getUint8(take(1)),
      u16: () => view2.getUint16(take(2), true),
      u32: () => view2.getUint32(take(4), true),
      i32: () => view2.getInt32(take(4), true),
      u64: () => Number(view2.getBigUint64(take(8), true))
    };
  }
  var ratioShape = (near, far) => {
    if (near <= 0 && far <= 0) return null;
    if (near <= 0) return "Bid-Ask";
    if (far <= 0) return "Curve";
    const r = far / near;
    return r >= SHAPE_RATIO ? "Bid-Ask" : r <= 1 / SHAPE_RATIO ? "Curve" : "Spot";
  };
  function linearShape(base, delta, near, far) {
    if (!(far > near)) return null;
    return ratioShape(base + delta * near, base + delta * far);
  }
  function pointsShape(points) {
    if (points.length < 2) return null;
    const sorted = [...points].sort((a, b) => a.d - b.d);
    const k = Math.max(1, Math.floor(sorted.length / 3));
    const avg = (list) => list.reduce((s, p) => s + p.v, 0) / list.length;
    return ratioShape(avg(sorted.slice(0, k)), avg(sorted.slice(-k)));
  }
  function decodeDlmmAdd(bytes) {
    if (!bytes || bytes.length < 8) return [];
    const kind = INSTRUCTIONS.get(Array.from(bytes.subarray(0, 8)).join(","));
    if (!kind) return [];
    const r = reader(bytes);
    r.skip(8);
    const out = [];
    let activeId = null;
    const push = (shape, side) => {
      if (shape) out.push({ shape, side, activeId });
    };
    if (kind === "rebalance") {
      activeId = r.i32();
      r.u16();
      r.skip(2);
      r.skip(32);
      r.skip(1 + 31);
      const removes = r.u32();
      for (let i = 0; i < removes; i++) {
        if (r.u8()) r.i32();
        if (r.u8()) r.i32();
        r.u16();
        r.skip(16);
      }
      const adds = r.u32();
      for (let i = 0; i < adds; i++) {
        const minD = r.i32();
        const maxD = r.i32();
        let x0 = r.u64();
        let y0 = r.u64();
        let dx = r.u64();
        let dy = r.u64();
        const flag = r.u8();
        const favorX = r.u8() !== 0;
        r.skip(16);
        if (flag & 1) x0 = -x0;
        if (flag & 2) y0 = -y0;
        if (flag & 4) dx = -dx;
        if (flag & 8) dy = -dy;
        const bidEnd = Math.min(maxD, favorX ? -1 : 0);
        if (minD <= bidEnd && (y0 !== 0 || dy !== 0)) push(linearShape(y0, dy, -bidEnd, -minD), "y");
        const askStart = Math.max(minD, favorX ? 0 : 1);
        if (askStart <= maxD && (x0 !== 0 || dx !== 0)) push(linearShape(x0, dx, askStart, maxD), "x");
      }
      return out;
    }
    if (kind === "byStrategy" || kind === "byStrategyOneSide") {
      let amountX = 0;
      let amountY = 0;
      if (kind === "byStrategy") {
        amountX = r.u64();
        amountY = r.u64();
      } else {
        r.u64();
      }
      activeId = r.i32();
      r.i32();
      const minBin = r.i32();
      const maxBin = r.i32();
      const type = r.u8();
      if (type > 8 || maxBin <= minBin) return [];
      push(SHAPES[type % 3], amountX > 0 && amountY === 0 ? "x" : amountY > 0 && amountX === 0 ? "y" : "both");
      return out;
    }
    if (kind === "byWeight" || kind === "oneSideByWeight") {
      let amountX = 0;
      let amountY = 0;
      if (kind === "byWeight") {
        amountX = r.u64();
        amountY = r.u64();
      } else {
        r.u64();
      }
      const active = r.i32();
      activeId = active;
      r.i32();
      const n2 = r.u32();
      const bid = [];
      const ask = [];
      for (let i = 0; i < n2; i++) {
        const bin = r.i32();
        const weight = r.u16();
        if (bin <= active) bid.push({ d: active - bin, v: weight });
        if (bin >= active) ask.push({ d: bin - active, v: weight });
      }
      if (kind === "oneSideByWeight" || amountY > 0) push(pointsShape(bid), "y");
      if (kind === "oneSideByWeight" || amountX > 0) push(pointsShape(ask), "x");
      return out;
    }
    if (kind === "oneSidePrecise") {
      const n2 = r.u32();
      const bins2 = [];
      for (let i = 0; i < n2; i++) {
        const bin = r.i32();
        const amount = r.u32();
        if (amount > 0) bins2.push({ bin, amount });
      }
      if (bins2.length >= 2) {
        let minBin = bins2[0].bin;
        let maxBin = bins2[0].bin;
        for (const b of bins2) {
          if (b.bin < minBin) minBin = b.bin;
          if (b.bin > maxBin) maxBin = b.bin;
        }
        push(pointsShape(bins2.map((b) => ({ d: b.bin - minBin, v: b.amount }))), "x");
        push(pointsShape(bins2.map((b) => ({ d: maxBin - b.bin, v: b.amount }))), "y");
      }
      return out;
    }
    r.u64();
    r.u64();
    const n = r.u32();
    const bins = [];
    for (let i = 0; i < n; i++) bins.push({ bin: r.i32(), x: r.u16(), y: r.u16() });
    const yBins = bins.filter((b) => b.y > 0);
    const xBins = bins.filter((b) => b.x > 0);
    if (yBins.length) {
      const top = Math.max(...yBins.map((b) => b.bin));
      push(pointsShape(yBins.map((b) => ({ d: top - b.bin, v: b.y }))), "y");
    }
    if (xBins.length) {
      const bottom = Math.min(...xBins.map((b) => b.bin));
      push(pointsShape(xBins.map((b) => ({ d: b.bin - bottom, v: b.x }))), "x");
    }
    return out;
  }
  function shapesInTransaction(tx, position) {
    const rawKeys = tx?.transaction?.message?.accountKeys || [];
    const loaded = tx?.meta?.loadedAddresses;
    const accountKeys = [
      ...rawKeys.map((k) => typeof k === "string" ? k : k?.pubkey || ""),
      ...Array.isArray(loaded?.writable) ? loaded.writable : [],
      ...Array.isArray(loaded?.readonly) ? loaded.readonly : []
    ];
    const programOf = (ix) => typeof ix?.programId === "string" ? ix.programId : Number.isInteger(ix?.programIdIndex) ? accountKeys[ix.programIdIndex] : null;
    const namesPosition = (ix) => Array.isArray(ix?.accounts) && ix.accounts.some((a) => (typeof a === "number" ? accountKeys[a] : a) === position);
    const all = [
      ...tx?.transaction?.message?.instructions || [],
      ...(tx?.meta?.innerInstructions || []).flatMap((inner) => inner.instructions || [])
    ];
    const out = [];
    for (const ix of all) {
      if (programOf(ix) !== DLMM_PROGRAM || typeof ix.data !== "string") continue;
      if (!namesPosition(ix)) continue;
      try {
        out.push(...decodeDlmmAdd(base58Decode(ix.data)));
      } catch {
      }
    }
    return out;
  }
  function combineShapes(adds, total = adds.length) {
    const usd = /* @__PURE__ */ new Map();
    let read = 0;
    for (const { shapes, usdX, usdY } of adds) {
      if (!shapes.length) continue;
      read++;
      const bySide = { x: shapes.filter((s) => s.side === "x"), y: shapes.filter((s) => s.side === "y"), both: shapes.filter((s) => s.side === "both") };
      const give = (list, amount) => {
        if (!(amount > 0) || !list.length) return;
        list.forEach((s) => usd.set(s.shape, (usd.get(s.shape) || 0) + amount / list.length));
      };
      const x = bySide.x.length ? bySide.x : bySide.both;
      const y = bySide.y.length ? bySide.y : bySide.both;
      const unknownUsd = !(usdX > 0) && !(usdY > 0);
      give(x, usdX > 0 ? usdX : unknownUsd ? 1 : 0);
      give(y, usdY > 0 ? usdY : unknownUsd ? 1 : 0);
    }
    const sum2 = [...usd.values()].reduce((a, b) => a + b, 0);
    if (!sum2) return null;
    const mix = [...usd].map(([shape, v]) => ({ shape, pct: Math.round(v / sum2 * 100) })).filter((m) => m.pct >= MIN_SHARE).sort((a, b) => b.pct - a.pct);
    return { label: mix.map((m) => m.shape).join(" + "), mix, adds: total, read };
  }
  var saveMirror = () => mirror.save();
  var txShapes = createCache({ max: 2e3, onChange: saveMirror });
  var strategies = createCache({ ttl: (s) => s?.retry ? 0 : s?.closed ? Infinity : 5 * 60 * 1e3, max: 1e3, onChange: saveMirror });
  var mirror = sessionMirror(KEYS.lpStrategies, {
    txShapes: { cache: txShapes, rows: 1500 },
    strategies: { cache: strategies, rows: 800 }
  });
  var running = 0;
  var runningMainnet = 0;
  var waiterSeq = 0;
  var draining = false;
  var waiting = [];
  function drain() {
    draining = false;
    while (running < RPC_CONCURRENCY && waiting.length) {
      let best = -1;
      for (let i = 0; i < waiting.length; i++) {
        const w = waiting[i];
        if (w.mainnet && runningMainnet >= MAINNET_CONCURRENCY) continue;
        if (best < 0 || w.priority < waiting[best].priority || w.priority === waiting[best].priority && w.seq < waiting[best].seq) {
          best = i;
        }
      }
      if (best < 0) break;
      const next = waiting.splice(best, 1)[0];
      running++;
      if (next.mainnet) runningMainnet++;
      next.resolve();
    }
  }
  async function limited(fn, priority = 0, mainnet = false) {
    await new Promise((resolve) => {
      waiting.push({ priority, seq: waiterSeq++, mainnet, resolve });
      if (!draining) {
        draining = true;
        Promise.resolve().then(drain);
      }
    });
    try {
      return await fn();
    } finally {
      running--;
      if (mainnet) runningMainnet--;
      drain();
    }
  }
  var PUBLICNODE_HISTORY_SEC = 3 * 86400;
  var MAINNET_ONLY_AGE_SEC = 5 * 86400;
  function eventTimestampSec(e) {
    const raw = Number(e?.blockTime ?? e?.block_time ?? e?.timestamp);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw > 1e12 ? Math.floor(raw / 1e3) : Math.floor(raw);
  }
  function readShapes(signature, position, { preferMainnet = false, mainnetOnly = false, priority = 0 } = {}) {
    return txShapes.load(`3|${signature}|${position}`, async () => {
      const tx = await limited(() => rpcResult(
        "getTransaction",
        [signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }],
        { preferMainnet, mainnetOnly }
      ), priority, preferMainnet || mainnetOnly);
      if (!tx) throw new Error("Transaction unavailable");
      return shapesInTransaction(tx, position);
    });
  }
  var CANDLE_SEC = 300;
  var CANDLE_LOOKBACK_SEC = 6 * 3600;
  function priceAtFromCandles(rows, at, binStep) {
    const ok = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
    const list = (Array.isArray(rows) ? rows : []).filter((c) => Number.isFinite(c?.timestamp) && ok(c.open) && ok(c.close) && ok(c.high) && ok(c.low)).sort((a, b) => a.timestamp - b.timestamp);
    const during = list.find((c) => c.timestamp <= at && at < c.timestamp + CANDLE_SEC);
    const before = list.filter((c) => c.timestamp + CANDLE_SEC <= at).pop();
    if (during) {
      const flat = during.high / during.low - 1 <= binStep / 1e4 / 2;
      return flat ? { price: during.close, exact: true } : { price: during.open, exact: false };
    }
    return before ? { price: before.close, exact: true } : null;
  }
  async function priceAtOpen({ pool, createdAt, binStep }) {
    const url = `${DLMM_API}/pools/${pool}/ohlcv?timeframe=5m&start_time=${createdAt - CANDLE_LOOKBACK_SEC}&end_time=${createdAt + CANDLE_SEC}`;
    const meta = { failed: false };
    const data = await fetchJson(url, { timeout: TIMEOUTS.walletLp, meta });
    if (meta.failed) throw new Error("Candle lookup failed");
    return priceAtFromCandles(Array.isArray(data) ? data : data?.data, createdAt, binStep);
  }
  async function fetchHistoricalAdds(position) {
    const url = `${DLMM_API}/positions/${position}/historical?event_type=add&order_direction=desc`;
    const data = await fetchJson(url, { timeout: TIMEOUTS.walletLp });
    if (!Array.isArray(data?.events)) throw new Error("No events");
    return data.events.filter((e) => e?.eventType === "add" && typeof e.signature === "string");
  }
  async function strategyOf(position, closed, price, prefetchedEvents = null) {
    const events = prefetchedEvents ?? await fetchHistoricalAdds(position);
    const newest = events.slice(0, LP_STRATEGY_MAX_ADDS);
    const nowSec2 = Math.floor(Date.now() / 1e3);
    let priceFailed = false;
    const eagerCandles = price && (events.length === 0 || events.length > newest.length) ? priceAtOpen(price).catch(() => {
      priceFailed = true;
      return null;
    }) : null;
    const hasOpening = events.length > 0 && events.length <= newest.length;
    const openingIdx = hasOpening ? newest.length - 1 : -1;
    const ranked = newest.map((e, i) => ({ i, usd: (Number(e.amountXUsd) || 0) + (Number(e.amountYUsd) || 0) })).sort((a, b) => a.i === openingIdx ? -1 : b.i === openingIdx ? 1 : b.usd - a.usd || a.i - b.i);
    const priorityOf = new Array(newest.length);
    ranked.forEach((item, rank) => {
      priorityOf[item.i] = rank;
    });
    let failed = 0;
    const adds = await Promise.all(newest.map(async (e, i) => {
      const ts = eventTimestampSec(e);
      const age = ts != null ? nowSec2 - ts : null;
      const preferMainnet = age != null && age > PUBLICNODE_HISTORY_SEC;
      const mainnetOnly = age != null && age > MAINNET_ONLY_AGE_SEC;
      return {
        shapes: await readShapes(e.signature, position, { preferMainnet, mainnetOnly, priority: priorityOf[i] }).catch(() => {
          failed++;
          return [];
        }),
        usdX: Number(e.amountXUsd) || 0,
        usdY: Number(e.amountYUsd) || 0
      };
    }));
    const first = events.length && events.length <= newest.length ? adds[adds.length - 1] : null;
    const entryBin = first?.shapes.find((sh) => Number.isInteger(sh.activeId))?.activeId ?? null;
    const atOpen = eagerCandles ? await eagerCandles : entryBin == null && price ? await priceAtOpen(price).catch(() => {
      priceFailed = true;
      return null;
    }) : null;
    const entryPrice = atOpen?.price ?? null;
    const entryExact = atOpen ? atOpen.exact : null;
    const result = combineShapes(adds, events.length);
    const retry = failed > 0 || priceFailed;
    const final = closed && !retry;
    const entry = { entryBin, entryPrice, entryExact };
    return result ? { ...result, ...entry, closed: final, retry } : { label: null, mix: [], adds: events.length, read: 0, ...entry, closed: final, retry };
  }
  function lpStrategies(positions) {
    return new Promise((resolve) => mirror.whenReady(resolve)).then(async () => {
      const items = positions.map(({ address, closed, price = null }) => ({
        address,
        closed,
        price,
        // "5|": includes closed/wantPrice + expanded one-side add decoders
        key: `5|${address}|${closed ? 1 : 0}|${price ? 1 : 0}`
      }));
      const prefetched = /* @__PURE__ */ new Map();
      const uncachedAddrs = [...new Set(items.filter((it) => !strategies.has(it.key)).map((it) => it.address))];
      if (uncachedAddrs.length > 1) {
        await Promise.all(uncachedAddrs.map(async (address) => {
          try {
            prefetched.set(address, await fetchHistoricalAdds(address));
          } catch (err) {
            prefetched.set(address, err instanceof Error ? err : new Error("No events"));
          }
        }));
      }
      const entries = await Promise.all(items.map(async ({ address, closed, price, key }) => {
        try {
          const result = await strategies.load(key, () => {
            const got = prefetched.get(address);
            if (got instanceof Error) return Promise.reject(got);
            return strategyOf(address, closed, price, got || null);
          });
          return [address, result];
        } catch {
          return [address, null];
        }
      }));
      return Object.fromEntries(entries);
    });
  }

  // src/bg/bins.js
  var BINS_PER_ARRAY = 70;
  var POSITION = { disc: [117, 176, 212, 199, 245, 180, 133, 182], pair: 8, shares: 72, lower: 7912, upper: 7916, extended: 8120, extStride: 112, baseSize: 8120 };
  var BIN_ARRAY = { disc: [92, 142, 92, 220, 5, 148, 70, 181], index: 8, pair: 24, bins: 56, binSize: 144, size: 56 + 70 * 144 };
  var LB_PAIR = { disc: [33, 11, 49, 98, 181, 101, 177, 13], activeId: 76, binStep: 80, minSize: 84 };
  var MAX_ACCOUNTS = 100;
  var cache = createCache({ ttl: 6e4, max: 200 });
  function base64Bytes(text) {
    if (typeof text !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
    try {
      const bin = atob(text);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }
  var view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  var hasDisc = (bytes, disc) => bytes.length >= 8 && disc.every((b, i) => bytes[i] === b);
  var sameKey = (bytes, at, key) => key.length === 32 && key.every((b, i) => bytes[at + i] === b);
  var u64 = (dv, at) => dv.getBigUint64(at, true);
  var u128 = (dv, at) => dv.getBigUint64(at, true) | dv.getBigUint64(at + 8, true) << 64n;
  var binArrayIndex = (binId) => Math.floor(binId / BINS_PER_ARRAY);
  function i64Le(n) {
    const out = new Uint8Array(8);
    new DataView(out.buffer).setBigInt64(0, BigInt(n), true);
    return out;
  }
  var SEED = new TextEncoder().encode("bin_array");
  var PROGRAM_BYTES = base58Decode(DLMM_PROGRAM);
  var arrayAddresses = createCache({ max: 2e3 });
  async function binArrayAddress(pool, index) {
    const key = `${pool}:${index}`;
    let address = arrayAddresses.get(key);
    if (!address) {
      address = await findProgramAddress([SEED, base58Decode(pool), i64Le(index)], PROGRAM_BYTES);
      if (address) arrayAddresses.set(key, address);
    }
    return address;
  }
  function decodePosition(bytes, poolKey) {
    if (!bytes || bytes.length < POSITION.baseSize || !hasDisc(bytes, POSITION.disc)) return null;
    if (poolKey && !sameKey(bytes, POSITION.pair, poolKey)) return null;
    const dv = view(bytes);
    const lower = dv.getInt32(POSITION.lower, true);
    const upper = dv.getInt32(POSITION.upper, true);
    const width = upper - lower + 1;
    if (width < 1 || width > LP_BINS_MAX_WIDTH) return null;
    const extra = Math.max(0, width - BINS_PER_ARRAY);
    if (bytes.length < POSITION.baseSize + extra * POSITION.extStride) return null;
    const shares = [];
    for (let i = 0; i < width; i++) {
      shares.push(i < BINS_PER_ARRAY ? u128(dv, POSITION.shares + i * 16) : u128(dv, POSITION.extended + (i - BINS_PER_ARRAY) * POSITION.extStride));
    }
    return { lower, upper, shares };
  }
  function decodeBinArrayForPosition(bytes, poolKey, expectedIndex, position) {
    if (!bytes || bytes.length < BIN_ARRAY.size || !hasDisc(bytes, BIN_ARRAY.disc)) return null;
    if (poolKey && !sameKey(bytes, BIN_ARRAY.pair, poolKey)) return null;
    const dv = view(bytes);
    const index = Number(dv.getBigInt64(BIN_ARRAY.index, true));
    if (index !== expectedIndex) return null;
    const bins = new Array(BINS_PER_ARRAY);
    const arrayStart = index * BINS_PER_ARRAY;
    const startBin = Math.max(position.lower, arrayStart);
    const endBin = Math.min(position.upper, arrayStart + BINS_PER_ARRAY - 1);
    for (let id = startBin; id <= endBin; id++) {
      if (position.shares[id - position.lower] === 0n) continue;
      const offset = id - arrayStart;
      const at = BIN_ARRAY.bins + offset * BIN_ARRAY.binSize;
      bins[offset] = { x: u64(dv, at), y: u64(dv, at + 8), supply: u128(dv, at + 32) };
    }
    return { index, bins };
  }
  function decodeLbPair(bytes) {
    if (!bytes || bytes.length < LB_PAIR.minSize || !hasDisc(bytes, LB_PAIR.disc)) return null;
    const dv = view(bytes);
    const binStep = dv.getUint16(LB_PAIR.binStep, true);
    return binStep > 0 ? { activeId: dv.getInt32(LB_PAIR.activeId, true), binStep } : null;
  }
  function positionBins(position, pair, arrays) {
    const step = 1 + pair.binStep / 1e4;
    const bins = [];
    for (let i = 0; i < position.shares.length; i++) {
      const share = position.shares[i];
      if (share === 0n) {
        bins.push([0, 0]);
        continue;
      }
      const id = position.lower + i;
      const index = binArrayIndex(id);
      const bin = arrays.get(index)?.bins[id - index * BINS_PER_ARRAY];
      if (!bin) return null;
      if (bin.supply === 0n) {
        bins.push([0, 0]);
        continue;
      }
      const x = Number(share * bin.x / bin.supply);
      const y = Number(share * bin.y / bin.supply);
      const xVal = x > 0 ? x * Math.pow(step, id) : 0;
      if (x > 0 && !(xVal > 0) || !Number.isFinite(xVal) || !Number.isFinite(y)) return null;
      bins.push([xVal, y]);
    }
    return { lowerBinId: position.lower, upperBinId: position.upper, activeBinId: pair.activeId, bins };
  }
  async function readAccounts(addresses) {
    const chunks = [];
    for (let i = 0; i < addresses.length; i += MAX_ACCOUNTS) {
      chunks.push(addresses.slice(i, i + MAX_ACCOUNTS));
    }
    const answers3 = await Promise.all(chunks.map(
      (chunk) => rpc("getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed" }])
    ));
    const out = /* @__PURE__ */ new Map();
    for (let c = 0; c < chunks.length; c++) {
      const answer = answers3[c];
      if (!Array.isArray(answer?.value)) return null;
      const chunk = chunks[c];
      chunk.forEach((address, k) => {
        const data = answer.value[k]?.data;
        out.set(address, Array.isArray(data) && data[1] === "base64" ? base64Bytes(data[0]) : null);
      });
    }
    return out;
  }
  async function arraysFor(pool, lower, upper) {
    const start = binArrayIndex(lower);
    const end = binArrayIndex(upper);
    const indices = Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);
    return Promise.all(indices.map(async (index) => ({ index, address: await binArrayAddress(pool, index) })));
  }
  async function lpBins(positions) {
    const result = {};
    const wanted = [];
    for (const p of positions) {
      const hit = cache.get(`${p.address}:${p.pool}`);
      if (hit !== void 0) result[p.address] = hit;
      else wanted.push(p);
    }
    if (!wanted.length) return result;
    const plan = await Promise.all(wanted.map(async (p) => ({ ...p, arrays: await arraysFor(p.pool, p.lowerBinId, p.upperBinId) })));
    const first = [...new Set(plan.flatMap((p) => [p.address, p.pool, ...p.arrays.map((a) => a.address)]))];
    const accounts = await readAccounts(first);
    if (!accounts) {
      for (const p of wanted) result[p.address] = null;
      return result;
    }
    const decoded = plan.map((p) => {
      const poolKey = base58Decode(p.pool);
      return {
        p,
        poolKey,
        position: decodePosition(accounts.get(p.address), poolKey),
        pair: decodeLbPair(accounts.get(p.pool)),
        /** @type {Array<{ index: number, address: string }>} */
        arrays: []
      };
    });
    const more = [];
    await Promise.all(decoded.map(async (d) => {
      if (!d.position) return;
      d.arrays = await arraysFor(d.p.pool, d.position.lower, d.position.upper);
      for (const a of d.arrays) if (!accounts.has(a.address)) more.push(a.address);
    }));
    if (more.length) {
      const extra = await readAccounts([...new Set(more)]);
      if (extra) for (const [k, v] of extra) accounts.set(k, v);
    }
    for (const d of decoded) {
      let bins = null;
      if (d.position && d.pair && d.arrays.every((a) => accounts.has(a.address))) {
        const arrays = /* @__PURE__ */ new Map();
        for (const a of d.arrays) {
          const array = decodeBinArrayForPosition(accounts.get(a.address), d.poolKey, a.index, d.position);
          if (array) arrays.set(a.index, array);
        }
        bins = positionBins(d.position, d.pair, arrays);
      }
      result[d.p.address] = bins;
      if (bins || accounts.get(d.p.address) && !d.position) cache.set(`${d.p.address}:${d.p.pool}`, bins);
    }
    return result;
  }

  // src/bg/stats.js
  var STATS_CONFIG = Object.freeze({
    scanSeconds: 30,
    poolOpenSeconds: 20,
    scanDedupeMs: 10 * 60 * 1e3,
    // auto-refresh and re-renders of the same token count once
    keepDays: 365
    // older days fold into the all-time total (same window as the server)
  });
  var STATS_PERIODS = Object.freeze(["7d", "30d", "all"]);
  var PERIOD_DAYS = { "7d": 7, "30d": 30 };
  var count = (n) => Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  function timeSavedSeconds(scans2, poolOpens) {
    return count(scans2) * STATS_CONFIG.scanSeconds + count(poolOpens) * STATS_CONFIG.poolOpenSeconds;
  }
  function dayKey(ms) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  function dayKeyBefore(ms, offset) {
    return dayKey(ms - offset * 864e5);
  }
  var isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function normalize(raw) {
    const src = isPlainObject(raw) ? raw : {};
    const days = {};
    if (isPlainObject(src.days)) {
      for (const [k, v] of Object.entries(src.days)) {
        if (!DAY_RE.test(k) || !isPlainObject(v)) continue;
        const scans2 = count(v.scans);
        const opens = count(v.opens);
        if (scans2 || opens) days[k] = { scans: scans2, opens };
      }
    }
    const older = isPlainObject(src.older) ? { scans: count(src.older.scans), opens: count(src.older.opens) } : { scans: 0, opens: 0 };
    const recent = {};
    if (isPlainObject(src.recent)) {
      for (const [k, v] of Object.entries(src.recent)) if (k && Number.isFinite(v)) recent[k] = v;
    }
    return { days, older, recent };
  }
  function prune(data, now) {
    const oldest = dayKeyBefore(now, STATS_CONFIG.keepDays - 1);
    for (const [k, v] of Object.entries(data.days)) {
      if (k < oldest) {
        data.older.scans += v.scans;
        data.older.opens += v.opens;
        delete data.days[k];
      }
    }
    for (const [addr, t] of Object.entries(data.recent)) {
      if (now - t >= STATS_CONFIG.scanDedupeMs || t > now) delete data.recent[addr];
    }
  }
  function createStatsStore(area) {
    let queue = Promise.resolve();
    const serial = (fn) => {
      const run = queue.then(() => fn());
      queue = run.catch(() => {
      });
      return run;
    };
    async function load() {
      try {
        const got = await area.get(KEYS.stats);
        return normalize(got?.[KEYS.stats]);
      } catch {
        return normalize(null);
      }
    }
    async function update(now, change) {
      const data = await load();
      prune(data, now);
      const counted = change(data);
      await area.set({ [KEYS.stats]: data });
      return counted;
    }
    const bump = (data, now, field) => {
      const k = dayKey(now);
      const day = data.days[k] || (data.days[k] = { scans: 0, opens: 0 });
      day[field] += 1;
    };
    return {
      recordScan(address, now = Date.now()) {
        if (typeof address !== "string" || !address) return Promise.resolve(false);
        return serial(() => update(now, (data) => {
          const last = data.recent[address];
          if (Number.isFinite(last) && now - last < STATS_CONFIG.scanDedupeMs && last <= now) return false;
          data.recent[address] = now;
          bump(data, now, "scans");
          return true;
        }));
      },
      recordPoolOpen(now = Date.now()) {
        return serial(() => update(now, (data) => {
          bump(data, now, "opens");
          return true;
        }));
      },
      /** This device's per-day counts inside the kept window: { "YYYY-MM-DD": { scans, opens } } */
      days(now = Date.now()) {
        return serial(async () => {
          const data = await load();
          prune(data, now);
          return data.days;
        });
      },
      read(period, now = Date.now()) {
        const p = STATS_PERIODS.includes(period) ? period : "7d";
        return serial(async () => {
          const data = await load();
          let scans2 = 0;
          let opens = 0;
          if (p === "all") {
            scans2 = data.older.scans;
            opens = data.older.opens;
            for (const v of Object.values(data.days)) {
              scans2 += v.scans;
              opens += v.opens;
            }
          } else {
            const from = dayKeyBefore(now, PERIOD_DAYS[p] - 1);
            const to = dayKey(now);
            for (const [k, v] of Object.entries(data.days)) {
              if (k >= from && k <= to) {
                scans2 += v.scans;
                opens += v.opens;
              }
            }
          }
          return { period: p, scans: scans2, poolOpens: opens, timeSavedSec: timeSavedSeconds(scans2, opens) };
        });
      }
    };
  }
  var shared = null;
  function stats() {
    if (!shared) shared = createStatsStore(extApi.storage.local);
    return shared;
  }

  // src/bg/account.js
  var ACCOUNT_CONFIG = Object.freeze({
    timeoutMs: 8e3,
    statsTimeoutMs: 2500,
    // the Stats tab's read; the popup gives GET_STATS 4 s
    syncMinutes: 15,
    // the background's sync alarm
    maxDaysPerUpload: 400
    // the server's limit per POST /v1/stats
  });
  var CROCKFORD_RE = /^[0-9A-HJKMNP-TV-Z]{24}$/;
  var TOKEN_RE = /^[A-Za-z0-9_-]{43,128}$/;
  var PERIOD_DAYS2 = { "7d": 7, "30d": 30 };
  function canonicalAccountKey(input) {
    if (typeof input !== "string") return null;
    let s = input.toUpperCase().replace(/[\s-]/g, "");
    if (s.startsWith("MA")) s = s.slice(2);
    s = s.replace(/[IL]/g, "1").replace(/O/g, "0");
    return CROCKFORD_RE.test(s) ? "MA-" + (s.match(/.{4}/g) || []).join("-") : null;
  }
  function deviceLabel(ua = globalThis.navigator?.userAgent || "", isBrave = !!/** @type {any} */
  globalThis.navigator?.brave) {
    const browser2 = /Firefox\//.test(ua) ? "Firefox" : /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Vivaldi\//.test(ua) ? "Vivaldi" : isBrave ? "Brave" : /Chrome\//.test(ua) ? "Chrome" : "Browser";
    const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /CrOS/.test(ua) ? "ChromeOS" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    return os ? `${browser2} · ${os}` : browser2;
  }
  var isAccount = (a) => !!a && typeof a === "object" && typeof a.accountId === "string" && typeof a.deviceId === "string" && typeof a.deviceToken === "string" && TOKEN_RE.test(a.deviceToken) && typeof a.accountKey === "string";
  var isPlainObject2 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  var nonNeg = (n) => Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  var OFFLINE = "offline";
  function createAccountClient(deps) {
    const {
      area,
      statsStore,
      getInstallId,
      replaceInstallId,
      fetchImpl = (...a) => fetch(...a),
      label = () => deviceLabel(),
      now = () => Date.now(),
      baseUrl = ACCOUNT_API_URL
    } = deps;
    async function call(method, path, { token = null, body, timeoutMs = ACCOUNT_CONFIG.timeoutMs } = {}) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const headers = {};
        if (body !== void 0) headers["Content-Type"] = "application/json";
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetchImpl(baseUrl + path, {
          method,
          headers,
          signal: ctrl.signal,
          credentials: "omit",
          cache: "no-store",
          body: body === void 0 ? void 0 : JSON.stringify(body)
        });
        let json = null;
        try {
          json = await res.json();
        } catch {
        }
        return { status: res.status, body: json };
      } catch {
        throw new Error(OFFLINE);
      } finally {
        clearTimeout(timer);
      }
    }
    async function load() {
      try {
        const a = (await area.get(KEYS.account))?.[KEYS.account];
        return isAccount(a) ? a : null;
      } catch {
        return null;
      }
    }
    async function save2(account2) {
      await area.set({ [KEYS.account]: account2 });
    }
    async function forget(token) {
      const current = await load();
      if (current && current.deviceToken !== token) return;
      try {
        await area.remove([KEYS.account, KEYS.accountSync]);
      } catch {
      }
    }
    async function loadSync() {
      try {
        const s = (await area.get(KEYS.accountSync))?.[KEYS.accountSync];
        if (isPlainObject2(s) && typeof s.deviceId === "string" && isPlainObject2(s.sent)) return s;
      } catch {
      }
      return null;
    }
    async function signup() {
      let id = await getInstallId();
      for (let attempt2 = 0; attempt2 < 2; attempt2++) {
        const r = await call("POST", "/v1/auth/anonymous", { body: { installId: id, label: label().slice(0, 40) } });
        if (r.status === 201 && isAccount(r.body)) {
          const account2 = {
            accountId: r.body.accountId,
            deviceId: r.body.deviceId,
            deviceToken: r.body.deviceToken,
            accountKey: r.body.accountKey
          };
          await save2(account2);
          return account2;
        }
        if (r.status === 409 && attempt2 === 0) {
          id = await replaceInstallId();
          continue;
        }
        break;
      }
      throw new Error(OFFLINE);
    }
    let ensuring = null;
    function ensure() {
      if (!ensuring) {
        ensuring = (async () => {
          const stored = await load();
          if (stored) return stored;
          const account2 = await signup();
          syncSoon();
          return account2;
        })().finally(() => {
          ensuring = null;
        });
      }
      return ensuring;
    }
    let syncing = null;
    function syncSoon() {
      sync().catch(() => {
      });
    }
    function sync() {
      if (!syncing) syncing = doSync().finally(() => {
        syncing = null;
      });
      return syncing;
    }
    async function doSync() {
      const account2 = await load();
      if (!account2) return;
      const t = now();
      const from = dayKeyBefore(t, STATS_CONFIG.keepDays - 1);
      const prev = await loadSync();
      const sent = prev && prev.deviceId === account2.deviceId ? { ...prev.sent } : {};
      const days = await statsStore.days(t);
      const changed = Object.entries(days).filter(([day, v]) => day >= from && (sent[day]?.[0] !== v.scans || sent[day]?.[1] !== v.opens)).sort(([a], [b]) => a < b ? -1 : 1).map(([day, v]) => ({ day, scans: v.scans, opens: v.opens }));
      for (let i = 0; i < changed.length; i += ACCOUNT_CONFIG.maxDaysPerUpload) {
        const chunk = changed.slice(i, i + ACCOUNT_CONFIG.maxDaysPerUpload);
        let r;
        try {
          r = await call("POST", "/v1/stats", { token: account2.deviceToken, body: { days: chunk } });
        } catch {
          return;
        }
        if (r.status === 401) {
          await forget(account2.deviceToken);
          return;
        }
        if (r.status !== 200) return;
        for (const d of chunk) sent[d.day] = [d.scans, d.opens];
      }
      for (const day of Object.keys(sent)) if (day < from) delete sent[day];
      try {
        await area.set({ [KEYS.accountSync]: { deviceId: account2.deviceId, sent } });
      } catch {
      }
    }
    return {
      ensure,
      sync,
      /** ACCOUNT_GET: signs up if needed, then asks the server for the plan. */
      async get() {
        let account2;
        try {
          account2 = await ensure();
        } catch {
          return { ok: true, status: "offline" };
        }
        try {
          const r = await call("GET", "/v1/me", { token: account2.deviceToken });
          if (r.status === 200 && r.body) {
            return { ok: true, status: "ready", plan: r.body.plan || "free", deviceId: r.body.deviceId || account2.deviceId };
          }
          if (r.status === 401) await forget(account2.deviceToken);
        } catch {
        }
        return { ok: true, status: "offline" };
      },
      /** ACCOUNT_KEY */
      async key() {
        const account2 = await load();
        return account2 ? { ok: true, accountKey: account2.accountKey } : { ok: false };
      },
      /** ACCOUNT_DEVICES */
      async devices() {
        const account2 = await load();
        if (!account2) return { ok: false, error: "no_account" };
        try {
          const r = await call("GET", "/v1/devices", { token: account2.deviceToken });
          if (r.status === 200 && Array.isArray(r.body?.devices)) return { ok: true, devices: r.body.devices };
          if (r.status === 401) {
            await forget(account2.deviceToken);
            return { ok: false, error: "unauthorized" };
          }
          if (r.status === 429) return { ok: false, error: "rate_limited" };
        } catch {
        }
        return { ok: false, error: OFFLINE };
      },
      /** ACCOUNT_REMOVE_DEVICE */
      async removeDevice(deviceId) {
        if (typeof deviceId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(deviceId)) return { ok: false, error: "bad_request" };
        const account2 = await load();
        if (!account2) return { ok: false, error: "no_account" };
        try {
          const r = await call("DELETE", `/v1/devices/${deviceId}`, { token: account2.deviceToken });
          if (r.status === 204) {
            if (deviceId === account2.deviceId) await forget(account2.deviceToken);
            return { ok: true };
          }
          if (r.status === 404) return { ok: false, error: "not_found" };
          if (r.status === 401) {
            await forget(account2.deviceToken);
            return { ok: false, error: "unauthorized" };
          }
          if (r.status === 429) return { ok: false, error: "rate_limited" };
        } catch {
        }
        return { ok: false, error: OFFLINE };
      },
      /** ACCOUNT_RESTORE: this browser joins the account the key belongs to (replacing its current device). */
      async restore(input) {
        const accountKey = canonicalAccountKey(input);
        if (!accountKey) return { ok: false, error: "bad_key" };
        const current = await load();
        let id = await getInstallId();
        try {
          for (let attempt2 = 0; attempt2 < 2; attempt2++) {
            const r = await call("POST", "/v1/auth/restore", {
              token: current?.deviceToken || null,
              body: { accountKey, installId: id, label: label().slice(0, 40) }
            });
            if (r.status === 201 && r.body && typeof r.body.deviceToken === "string") {
              await save2({ accountId: r.body.accountId, deviceId: r.body.deviceId, deviceToken: r.body.deviceToken, accountKey });
              try {
                await area.remove(KEYS.accountSync);
              } catch {
              }
              await sync().catch(() => {
              });
              return { ok: true };
            }
            if (r.status === 401) return { ok: false, error: "invalid_key" };
            if (r.status === 400) return { ok: false, error: "bad_key" };
            if (r.status === 429) return { ok: false, error: "rate_limited" };
            if (r.status === 409 && attempt2 === 0) {
              id = await replaceInstallId();
              continue;
            }
            break;
          }
        } catch {
        }
        return { ok: false, error: OFFLINE };
      },
      /** POST /v1/activity for real use that isn't a counter (e.g. setting up an alert). Silent. */
      async activity(kind) {
        const account2 = await load();
        if (!account2) return;
        try {
          const r = await call("POST", "/v1/activity", { token: account2.deviceToken, body: { kind } });
          if (r.status === 401) await forget(account2.deviceToken);
        } catch {
        }
      },
      /**
       * GET_STATS: the account's sums over all devices for the period, plus what this device counted
       * but hasn't uploaded yet. Falls back to this browser's own numbers.
       */
      async readStats(period) {
        const local = await statsStore.read(period);
        const account2 = await load();
        if (!account2) return { ...local, scope: "local" };
        try {
          const r = await call("GET", "/v1/stats", { token: account2.deviceToken, timeoutMs: ACCOUNT_CONFIG.statsTimeoutMs });
          if (r.status === 401) await forget(account2.deviceToken);
          if (r.status !== 200 || !Array.isArray(r.body?.days)) return { ...local, scope: "local" };
          const t = now();
          const to = dayKey(t);
          const from = local.period === "all" ? typeof r.body.from === "string" ? r.body.from : dayKeyBefore(t, STATS_CONFIG.keepDays - 1) : dayKeyBefore(t, PERIOD_DAYS2[local.period] - 1);
          const perDay = /* @__PURE__ */ new Map();
          for (const d of r.body.days) {
            if (typeof d?.day !== "string") continue;
            perDay.set(d.day, { scans: nonNeg(d.scans), opens: nonNeg(d.opens) });
          }
          const sync2 = await loadSync();
          const sent = sync2 && sync2.deviceId === account2.deviceId ? sync2.sent : {};
          for (const [day, v] of Object.entries(await statsStore.days(t))) {
            const s = Array.isArray(sent[day]) ? sent[day] : [0, 0];
            const extraScans = Math.max(0, v.scans - nonNeg(s[0]));
            const extraOpens = Math.max(0, v.opens - nonNeg(s[1]));
            if (!extraScans && !extraOpens) continue;
            const cur = perDay.get(day) || { scans: 0, opens: 0 };
            perDay.set(day, { scans: cur.scans + extraScans, opens: cur.opens + extraOpens });
          }
          let scans2 = 0;
          let opens = 0;
          for (const [day, v] of perDay) {
            if (day >= from && day <= to) {
              scans2 += v.scans;
              opens += v.opens;
            }
          }
          return { period: local.period, scans: scans2, poolOpens: opens, timeSavedSec: timeSavedSeconds(scans2, opens), scope: "account" };
        } catch {
          return { ...local, scope: "local" };
        }
      }
    };
  }
  var shared2 = null;
  function account() {
    if (!shared2) {
      shared2 = createAccountClient({
        area: extApi.storage.local,
        statsStore: stats(),
        getInstallId: installId,
        replaceInstallId: newInstallId
      });
    }
    return shared2;
  }

  // src/background.js
  var ALARM = "pool_notifier";
  var bg = {
    checkWatchlist,
    walletLpHistory,
    get WALLET_LP_SCAN_PAGES() {
      return walletConfig.scanPages;
    },
    set WALLET_LP_SCAN_PAGES(v) {
      walletConfig.scanPages = v;
    },
    get WALLET_LP_REQUESTS_PER_REPLY() {
      return walletConfig.requestsPerReply;
    },
    set WALLET_LP_REQUESTS_PER_REPLY(v) {
      walletConfig.requestsPerReply = v;
    },
    get WALLET_LP_SUMMARY_REQUESTS() {
      return walletConfig.summaryRequests;
    },
    set WALLET_LP_SUMMARY_REQUESTS(v) {
      walletConfig.summaryRequests = v;
    },
    get WALLET_LP_OPEN_CONCURRENCY() {
      return walletConfig.openConcurrency;
    },
    set WALLET_LP_OPEN_CONCURRENCY(v) {
      walletConfig.openConcurrency = v;
    }
  };
  globalThis.MetAgent = { MSG, bg };
  dropRpcOrigin();
  var denied = { ok: false, error: "denied" };
  var fromExtensionPage = (sender) => sender?.url ? sender.url.startsWith(extApi.runtime.getURL("")) : !sender?.tab;
  var handlers = /* @__PURE__ */ new Map([
    [MSG.PING, () => ({ alive: true })],
    [MSG.OPEN_POPUP, (msg, sender) => openPopupAt(msg, sender)],
    [MSG.GET_TAB_ID, (_, sender) => ({ tabId: sender.tab?.id })],
    [MSG.CHECK_NOW, () => {
      bg.checkWatchlist();
    }],
    [MSG.WATCHLIST_MUTATE, (msg, sender) => mutateWatchlist(msg, sender.tab?.id).then((reply) => {
      if (reply?.added) account().activity("alert_setup");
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
        tabId: sender.tab?.id
      }).then((reply) => {
        if (reply?.success === true) stats().recordScan(address).catch(() => {
        });
        return reply;
      });
    }],
    [MSG.STATS_POOL_OPEN, () => stats().recordPoolOpen().then(() => ({ ok: true }), () => ({ ok: false }))],
    // With an account: the sums over all its devices (scope "account"); otherwise this browser's ("local")
    [MSG.GET_STATS, (msg) => account().readStats(msg.period).then(
      (s) => ({ success: true, stats: s }),
      () => ({ success: false, error: "Stats unavailable" })
    )],
    // ── Account (src/bg/account.js): only the extension's own pages may ask ──
    [MSG.ACCOUNT_GET, (msg, sender) => fromExtensionPage(sender) ? account().get() : denied],
    [MSG.ACCOUNT_KEY, (msg, sender) => fromExtensionPage(sender) ? account().key() : denied],
    [MSG.ACCOUNT_DEVICES, (msg, sender) => fromExtensionPage(sender) ? account().devices() : denied],
    [MSG.ACCOUNT_REMOVE_DEVICE, (msg, sender) => fromExtensionPage(sender) ? account().removeDevice(msg.deviceId) : denied],
    [MSG.ACCOUNT_RESTORE, (msg, sender) => fromExtensionPage(sender) ? account().restore(msg.accountKey) : denied],
    [MSG.WALLET_BALANCE, (msg) => {
      if (!isPublicKey(msg.wallet) || !isPublicKey(msg.mint)) {
        return { success: false, error: "Invalid address" };
      }
      const unavailable = { success: false, error: "RPC unavailable" };
      return walletBalance(msg.wallet, msg.mint).then(
        (balance) => balance ? { success: true, ...balance } : unavailable,
        () => unavailable
      );
    }],
    [MSG.POOL_INFO, (msg) => {
      if (!isPublicKey(msg.pool) || msg.kind !== "dlmm" && msg.kind !== "damm") {
        return { success: false, error: "Invalid pool" };
      }
      return quickFillPoolInfo(msg.kind, msg.pool).then(
        (data) => data ? { success: true, data } : { success: false, error: "Pool not found" },
        () => ({ success: false, error: "Pool lookup failed" })
      );
    }],
    [MSG.FETCH_WALLET_LP, (msg, sender) => {
      const request2 = parseWalletLpRequest(msg);
      if (!request2) return { success: false, error: "Invalid wallet request" };
      const tabId = sender.tab?.id;
      const onProgress = tabId == null ? null : (p) => sendToTab(tabId, { type: MSG.WALLET_LP_PROGRESS, wallet: request2.wallet, ...p });
      return bg.walletLpHistory({ ...request2, onProgress });
    }],
    [MSG.FETCH_LP_STRATEGIES, (msg) => {
      const list = Array.isArray(msg.positions) ? msg.positions : [];
      if (!list.length || list.length > 20 || !list.every((p) => isPublicKey(p?.address))) {
        return { success: false, error: "Invalid positions" };
      }
      const priceOf = (p) => p.wantPrice === true && isPublicKey(p.pool) && Number.isInteger(p.createdAt) && p.createdAt > 0 && Number.isFinite(p.binStep) && p.binStep > 0 && p.binStep <= 1e3 ? { pool: p.pool, createdAt: p.createdAt, binStep: p.binStep } : null;
      return lpStrategies(list.map((p) => ({ address: p.address, closed: p.closed === true, price: priceOf(p) }))).then((strategies2) => ({ success: true, strategies: strategies2 }));
    }],
    [MSG.FETCH_LP_BINS, (msg) => {
      const list = Array.isArray(msg.positions) ? msg.positions : [];
      const binId = (n) => Number.isInteger(n) && Math.abs(n) <= LP_BINS_MAX_ID;
      const valid = (p) => isPublicKey(p?.address) && isPublicKey(p?.pool) && binId(p.lowerBinId) && binId(p.upperBinId) && p.upperBinId >= p.lowerBinId && p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;
      if (!list.length || list.length > 20 || !list.every(valid)) return { success: false, error: "Invalid positions" };
      return lpBins(list.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId }))).then((bins) => ({ success: true, bins }));
    }],
    [MSG.TEST_TELEGRAM, (msg) => {
      const token = typeof msg.tgToken === "string" ? msg.tgToken.trim() : "";
      const chatId = typeof msg.tgChat === "string" ? msg.tgChat.trim() : "";
      if (!isTelegramBotToken(token)) return { ok: false, error: "That isn't a Telegram bot token" };
      if (!isTelegramChatId(chatId)) return { ok: false, error: "Check the chat ID (a number or @channel)" };
      return sendTestAlert(token, chatId);
    }],
    [MSG.TEST_DISCORD, (msg) => {
      const token = typeof msg.dcToken === "string" ? msg.dcToken.trim() : "";
      const userId = typeof msg.dcUserId === "string" ? msg.dcUserId.trim() : "";
      if (!isDiscordBotToken(token)) return { ok: false, error: "That isn't a Discord bot token" };
      if (!isDiscordSnowflake(userId)) return { ok: false, error: "The user ID is 17–20 digits" };
      return sendDiscordTest(token, userId);
    }]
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
    if (reply !== void 0) sendResponse(reply);
    return false;
  });
  var POPUP_TABS = /* @__PURE__ */ new Set(["stats", "alerts", "settings", "account"]);
  var POPUP_SECTION_RE = /^[A-Za-z]{1,24}$/;
  async function openPopupAt(msg, sender) {
    const tab = POPUP_TABS.has(msg?.tab) ? msg.tab : "stats";
    const section = typeof msg?.section === "string" && POPUP_SECTION_RE.test(msg.section) ? msg.section : null;
    try {
      await extApi.storage.session.set({ [KEYS.popupTab]: { tab, section } });
    } catch {
    }
    try {
      const windowId = sender?.tab?.windowId;
      await extApi.action.openPopup(windowId != null ? { windowId } : void 0);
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
  extApi.alarms.get(ALARM).then((alarm) => {
    if (!alarm) extApi.alarms.create(ALARM, { periodInMinutes: 1 });
  }).catch((e) => console.warn("[MetAgent] Watchlist alarm setup failed:", e?.message));
  extApi.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) bg.checkWatchlist();
  });
  var ACCOUNT_ALARM = "account_sync";
  extApi.alarms.get(ACCOUNT_ALARM).then((alarm) => {
    if (!alarm) extApi.alarms.create(ACCOUNT_ALARM, { periodInMinutes: ACCOUNT_CONFIG.syncMinutes });
  }).catch((e) => console.warn("[MetAgent] Account sync alarm setup failed:", e?.message));
  extApi.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ACCOUNT_ALARM) account().sync().catch(() => {
    });
  });
  var ALERT_SETTING_KEYS = /* @__PURE__ */ new Set([...TELEGRAM_KEYS, ...DISCORD_KEYS]);
  var alertSaveTimer;
  extApi.storage?.onChanged?.addListener?.((changes, area) => {
    if (area !== "local") return;
    if (!Object.entries(changes).some(([k, c]) => ALERT_SETTING_KEYS.has(k) && !!c.newValue && c.newValue !== c.oldValue)) return;
    clearTimeout(alertSaveTimer);
    alertSaveTimer = setTimeout(() => account().activity("alert_setup"), 2e3);
  });
  dropSyncedTelegramSettings();
  extApi.runtime?.onInstalled?.addListener?.(() => {
    extApi.storage?.local?.remove?.(KEYS.widgetPos)?.catch?.(() => {
    });
  });
})();
