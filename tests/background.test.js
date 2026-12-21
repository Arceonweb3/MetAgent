import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, CORE, wait, plain } from "./load.js";

const storedSym = {};
globalThis.chrome = {
  runtime: { id: "test", getURL: (p) => `chrome-extension://test/${p}`, sendMessage: async () => undefined },
  storage: {
    local: { get: async (k) => (typeof k === "string" && k in storedSym ? { [k]: storedSym[k] } : {}), set: async (v) => Object.assign(storedSym, structuredClone(v)), remove: async () => {} },
    session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
    onChanged: { addListener() {}, removeListener() {} },
  },
};
const { createDiscoveryLoader, rankLpPools, LP_POOLS_QUERY } = await import("../src/bg/discovery.js");
const { tokenLogos, fillMissingLogos, jupiterLogoUrl, logoMints, resetTokenLogos } = await import("../src/bg/logos.js");
const { shownLogoUrl, savedLogos } = await import("../src/shared/logos.js");
const { savedDiscovery } = await import("../src/popup/discovery-view.js");
const { meteoraPoolUrl } = await import("../src/shared/pools.js");
const { dlmmLpPosition, dlmmPoolMeta, dammLpPosition } = await import("../src/bg/wallet/mappers.js");
const { limitOrderPosition } = await import("../src/bg/limit-orders.js");
const { sanitizeSnapshots } = await import("../src/popup/portfolio-store.js");

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const OTHER = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const DLMM_LISTED = "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf";
const DLMM_SEARCH_ONLY = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const DAMM_UNLABELLED = "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG";
const RAYDIUM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const DAMM_V1 = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const WATCHLIST = "metagent_pending_notifs";
const PROXY = "metagent-proxy.metagent.workers.dev";
const TG_TOKEN = "123456789:FAKE_test_token_not_a_real_bot_00";
const telegramOn = { metagent_tg_token: TG_TOKEN, metagent_tg_chat_id: "42", metagent_tg_enabled: true };
const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
const discordOn = { metagent_dc_token: DC_TOKEN, metagent_dc_user_id: "123456789012345678", metagent_dc_enabled: true, metagent_dc_identified: [DC_TOKEN.split(".")[0]] };

const token = { address: MINT, symbol: "TKN", name: "Token" };
const sol = { address: SOL, symbol: "SOL", name: "Wrapped SOL" };
const dexPair = (dexId, labels, pairAddress, extra = {}) => ({
  chainId: "solana", dexId, labels, pairAddress, baseToken: token, quoteToken: sol,
  priceUsd: "0.001", priceNative: "0.00001", volume: { h24: 5000 }, liquidity: { usd: 20000 }, marketCap: 1_000_000, ...extra,
});
const addresses = (payload) => Array.from(payload.allPairs, (p) => p.pairAddress).sort();
const urls = (net, part) => net.calls.filter((c) => c.url.includes(part)).length;
const near = (actual, expected, factor = 1.1) => assert.ok(actual / expected < factor && expected / actual < factor, `${actual} vs ${expected}`);
async function until(check, what) {
  for (let i = 0; i < 200; i++) { if (check()) return; await wait(5); }
  assert.fail(`timed out waiting for ${what}`);
}

function fakeFetch(overrides = {}) {
  const routes = {
    "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [
      dexPair("meteora", ["DLMM"], DLMM_LISTED),
      dexPair("raydium", [], RAYDIUM, { volume: { h24: 90000 }, liquidity: { usd: 50000 } }),
      dexPair("meteora", ["DYN"], DAMM_V1),
      dexPair("meteora", [], DAMM_UNLABELLED, { volume: { h24: 3000 }, liquidity: { usd: 1000 } }),
    ] } },
    "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [
      { address: DLMM_LISTED, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" }, fee_tvl_ratio: { "24h": "0.24" }, pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 }, token_x: { address: MINT, symbol: "TKN", price: 0.001, holders: 1200, market_cap: 1_000_000, decimals: 6, is_verified: true }, token_y: { address: SOL, symbol: "SOL", price: 100, decimals: 9, is_verified: true } },
      { address: DLMM_SEARCH_ONLY, current_price: 100000, tvl: "800", fees: { "24h": "2" }, pool_config: { bin_step: 100, base_fee_pct: 2 }, volume: { "24h": 300 }, token_x: { address: SOL, symbol: "SOL", price: 100 }, token_y: { address: MINT, symbol: "TKN", price: 0.001 } },
    ] } },
    "dlmm-pro.datapi.meteora.ag/pools?query=": { json: { data: [] } },
    "damm-v2.datapi.meteora.ag/pools?query=": { json: { data: [] } },
    [`damm-v2.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`]: { json: { address: DAMM_UNLABELLED, tvl: "1100", fees: { "24h": "3" }, pool_config: { base_fee_pct: 0.25 }, token_x: { address: MINT, symbol: "TKN" }, token_y: { address: SOL, symbol: "SOL" } } },
    "solana-rpc.publicnode.com": { json: { result: { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, decimals: 6, supply: "1" } } } } } } },
    ...overrides,
  };
  const calls = [];
  const net = {
    calls, holdDex: null, settledSearches: 0,
    fetch: async (url, init = {}) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body) : null, headers: init.headers || null });
      const key = Object.keys(routes).find((part) => url.includes(part));
      const route = key ? (typeof routes[key] === "function" ? routes[key](url, init) : routes[key]) : { status: 404, json: {} };
      if (route instanceof Error) throw route;
      if (net.holdDex && url.includes("api.dexscreener.com")) await net.holdDex;
      const { status = 200, json, headers = {} } = route;
      if (url.includes("pools?query=")) net.settledSearches++;
      return { ok: status >= 200 && status < 300, status, headers: { get: (h) => headers[h] ?? null }, json: async () => { if (json === undefined) throw new SyntaxError("not JSON"); return structuredClone(json); } };
    },
  };
  return net;
}

const DEFAULT_TABS = [{ id: 1, metagent: true }, { id: 2, metagent: true }, { id: 7, metagent: true }];
function fakeBrowser(local = {}, session = {}, sync = {}, tabs = DEFAULT_TABS) {
  const data = { local: structuredClone(local), sync: structuredClone(sync), session }, sent = [];
  const area = (name) => ({
    async get(keys) { const out = {}; for (const k of [].concat(keys ?? Object.keys(data[name]))) if (k in data[name]) out[k] = structuredClone(data[name][k]); return out; },
    async set(obj) { Object.assign(data[name], structuredClone(obj)); },
    async remove(keys) { for (const k of [].concat(keys)) delete data[name][k]; },
  });
  return {
    data, sent,
    api: {
      storage: { local: area("local"), sync: area("sync"), session: area("session") },
      tabs: { list: tabs, query: async () => tabs.map(({ metagent, ...t }) => t), sendMessage: async (tabId, msg) => {
        if (!tabs.find((t) => t.id === tabId)?.metagent) throw new Error("Receiving end does not exist.");
        sent.push({ tabId, msg });
        return { shown: true };
      } },
    },
  };
}

function setup({ local = {}, session = {}, sync = {}, routes = {}, router = false, tabs } = {}) {
  let clock = Date.UTC(2026, 10, 8, 12), onMessage = null;
  const net = fakeFetch(routes), browser = fakeBrowser(local, session, sync, tabs);
  if (router) {
    const ev = { addListener() {} };
    Object.assign(browser.api, {
      runtime: { onMessage: { addListener: (fn) => { onMessage = fn; } }, getURL: (p = "") => `chrome-extension://test-ext-id/${p}` },
      action: { onClicked: ev }, alarms: { get: async () => ({}), create() {}, onAlarm: ev },
    });
  }
  const M = loadBackground({ fetch: net.fetch, extApi: browser.api, now: () => clock, router });
  const send = (msg, sender = { tab: { id: 7, url: "https://dexscreener.com/" } }) => new Promise((res) => {
    let keptOpen, reply;
    const respond = (r) => { reply = r; if (keptOpen === true) res({ keptOpen, reply }); };
    keptOpen = onMessage(msg, sender, respond);
    if (keptOpen !== true) setTimeout(() => res({ keptOpen, reply }), 5);
  });
  return { M, bg: M.bg, net, browser, send, tick: (ms) => { clock += ms; }, now: () => clock };
}

// ── Scans, Caches, Benchmark & Price Repair ──

test("scan sends shown pools, isolates DAMM v1, holds pending skeleton, manages 1.2s/5s/60s & session restart", async () => {
  const t1 = setup();
  let releaseDex;
  t1.net.holdDex = new Promise((r) => { releaseDex = r; });
  let reply = null;
  const served = t1.bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 }).then((r) => { reply = r; });
  await until(() => t1.net.settledSearches === 3, "search settled");
  await wait(20);
  assert.equal(reply, null);
  releaseDex(); await served;
  assert.deepEqual(addresses(reply.data), [DLMM_SEARCH_ONLY, DLMM_LISTED, DAMM_UNLABELLED].sort());
  assert.equal(t1.browser.sent.length, 0);

  // Within 1.2s reuses cache; past 1.2s returns stale + pushes fresh; 5s reuses Meteora search; session mirror persists SW restart & seq monotonicity
  const asked = t1.net.calls.length;
  assert.equal((await t1.bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 })).data.stale, undefined);
  assert.equal(t1.net.calls.length, asked);
  t1.tick(1300);
  const stale = await t1.bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 });
  assert.equal(stale.data.stale, true);
  await until(() => t1.browser.sent.some((s) => s.msg.type === "metagent_pools_enriched"), "push");
  assert.equal(t1.browser.sent.find((s) => s.msg.type === "metagent_pools_enriched").tabId, 7);

  t1.tick(3800);
  await t1.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(t1.net, "pools?query="), 6);

  await until(() => t1.browser.data.session.metagent_warm_cache && t1.browser.data.session.metagent_recent_results, "session saves");
  const t2 = setup({ session: t1.browser.data.session });
  t2.tick(-3600_000);
  const swReply = await t2.bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 });
  assert.equal(swReply.data.stale, true);
  assert.ok((await t2.bg.getPools(MINT, { addressKind: "mint" })).seq > reply.data.seq);

  // Quick Fill reuses scanner-cached immutable pool tokens
  const callsBeforeQf = t1.net.calls.length;
  const qfInfo = await t1.bg.quickFillPoolInfo("dlmm", DLMM_LISTED);
  assert.equal(t1.net.calls.length, callsBeforeQf);
  assert.equal(qfInfo.binStep, 80); assert.equal(qfInfo.tokenY.decimals, 9);

  // DAMM v1 never distorts benchmark even with 0 enrichments + >6th unlabelled pool still verified
  const dammV1 = setup({ routes: { "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [
    dexPair("meteora", ["DLMM"], DLMM_LISTED),
    dexPair("meteora", ["DYN"], DAMM_V1, { priceUsd: "0.0015", volume: { h24: 9_000_000 }, liquidity: { usd: 50_000_000 }, marketCap: 1_500_000 }),
  ] } } } });
  const dv1Data = await dammV1.bg.getPools(MINT, { addressKind: "mint" });
  near(dv1Data.benchmarkPrice, 0.001);
  assert.equal(dv1Data.marketCap, 1_000_000);

  const sixLabelled = Array.from({ length: 6 }, (_, i) => dexPair("meteora", ["DLMM"], `${i + 1}1111111111111111111111111111111111111111111`.slice(0, 44), { volume: { h24: 100_000 - i * 1000 } }));
  const t7 = setup({ routes: { "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [...sixLabelled, dexPair("meteora", [], DAMM_UNLABELLED, { volume: { h24: 10 }, liquidity: { usd: 500 } })] } }, "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [] } } } });
  assert.ok(addresses(await t7.bg.getPools(MINT, { addressKind: "mint" })).includes(DAMM_UNLABELLED));
  const tPro = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [] } },
      "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [] } },
      "dlmm-pro.datapi.meteora.ag/pools?query=": { json: { data: [
        { address: DLMM_SEARCH_ONLY, current_price: 0.00001, tvl: "15000", fees: { "24h": "45" }, fee_tvl_ratio: { "24h": "0.3" }, pool_config: { tick_spacing: 10, base_fee_pct: 0.2 }, volume: { "24h": 22500 }, token_x: { address: MINT, symbol: "TKN", price: 0.001, decimals: 6 }, token_y: { address: SOL, symbol: "SOL", price: 100, decimals: 9 } },
      ] } },
    },
  });
  const proData = await tPro.bg.getPools(MINT, { addressKind: "mint" });
  assert.deepEqual(proData.allPairs.map((p) => [p.pairAddress, p._meteoraData.verifiedType, p._meteoraData.binStep]), [[DLMM_SEARCH_ONLY, "DLMM Pro", 10]]);
});

test("failures (503/403), 15s misses, pair lookup abort & justSettled sharing behave cleanly", async () => {
  let down = true;
  const f1 = setup({ routes: { "dlmm.datapi.meteora.ag/pools?query=": () => (down ? { status: 503, json: {} } : { json: { data: [] } }) } });
  assert.equal((await f1.bg.getPools(MINT, { addressKind: "mint" })).partial, true);
  down = false; f1.tick(1300);
  assert.equal((await f1.bg.getPools(MINT, { addressKind: "mint" })).partial, false);

  const f403 = setup({ routes: { "api.dexscreener.com/latest/dex/tokens/": { status: 403, json: {} }, "dlmm.datapi.meteora.ag/pools?query=": { status: 403, json: {} }, "damm-v2.datapi.meteora.ag/pools?query=": { status: 403, json: {} } } });
  assert.equal((await f403.bg.getPools(MINT, { addressKind: "mint" })).partial, true);
  const c0 = f403.net.calls.length;
  await f403.bg.getPools(MINT, { addressKind: "mint" });
  assert.ok(f403.net.calls.length > c0);

  const fMiss = setup();
  await fMiss.bg.getPools(MINT, { addressKind: "mint" });
  fMiss.tick(5000); await fMiss.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(fMiss.net, `dlmm.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`), 1);
  fMiss.tick(11_000); await fMiss.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(fMiss.net, `dlmm.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`), 2);

  // Pair URL resolves mint, shares justSettled, and aborts wasted pair search / isolates speculative errors
  const pShare = setup({ routes: { [`api.dexscreener.com/latest/dex/pairs/solana/${DLMM_LISTED}`]: { json: { pair: dexPair("meteora", ["DLMM"], DLMM_LISTED) } } } });
  assert.equal((await pShare.bg.getPools(DLMM_LISTED, { addressKind: "pair" })).tokenMint, MINT);
  const nAfterPair = pShare.net.calls.length;
  await pShare.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(pShare.net.calls.length, nAfterPair);

  let aborted = false;
  const abortFetch = async (url, init = {}) => {
    if (url.includes(`pools?query=${DLMM_LISTED}`) || url.includes(`/pairs/solana/${MINT}`)) {
      return new Promise((_, rej) => { const onAb = () => { aborted = true; rej(Object.assign(new Error("Aborted"), { name: "AbortError" })); }; if (init.signal?.aborted) onAb(); else init.signal?.addEventListener("abort", onAb, { once: true }); });
    }
    if (url.includes(`/tokens/${DLMM_LISTED}`)) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ pairs: [] }) };
    if (url.includes(`/pairs/solana/${DLMM_LISTED}`)) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ pair: dexPair("meteora", ["DLMM"], DLMM_LISTED) }) };
    if (url.includes(`/tokens/${MINT}`)) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ pairs: [dexPair("meteora", ["DLMM"], DLMM_LISTED)] }) };
    if (url.includes(`dlmm.datapi.meteora.ag/pools?query=${MINT}`)) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [] }) };
    if (url.includes(`dlmm-pro.datapi.meteora.ag/pools?query=${MINT}`)) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [] }) };
    if (url.includes(`damm-v2.datapi.meteora.ag/pools?query=${MINT}`)) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [] }) };
    if (url.includes("publicnode.com")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ result: { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { type: "mint", info: {} } } } } }) };
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  const unkPair = await loadBackground({ fetch: abortFetch }).bg.getPools(DLMM_LISTED, { addressKind: "unknown" });
  assert.equal(unkPair.tokenMint, MINT); assert.equal(aborted, true);
  aborted = false;
  const unkMint = await loadBackground({ fetch: abortFetch }).bg.getPools(MINT, { addressKind: "unknown" });
  assert.equal(unkMint.partial, false); assert.equal(aborted, true);

  // Repeat live polls don't rewrite session storage
  const pPoll = setup();
  let sWrites = 0; const origSS = pPoll.browser.api.storage.session.set;
  pPoll.browser.api.storage.session.set = (o) => { sWrites++; return origSS(o); };
  await pPoll.bg.getPools(MINT, { addressKind: "mint" });
  await until(() => pPoll.browser.data.session.metagent_warm_cache && pPoll.browser.data.session.metagent_recent_results, "mirrors");
  const w0 = sWrites;
  for (let i = 0; i < 3; i++) { pPoll.tick(1500); await pPoll.bg.getPools(MINT, { addressKind: "mint" }); }
  await wait(1100);
  assert.equal(sWrites, w0);
});

// ── Router, Security Senders & Timeout Budgets ──

test("router validates inputs, isolates privileged routes to extension pages, and checks LP_BINS & TIMEOUTS", async () => {
  const { M, send, net } = setup({ router: true });
  assert.deepEqual(plain(await send({ type: "METAGENT_PING" })), { keptOpen: false, reply: { alive: true } });
  assert.deepEqual(plain(await send({ type: "get_tab_id" })), { keptOpen: false, reply: { tabId: 7 } });
  assert.deepEqual(plain(await send({ type: "constructor" })), { keptOpen: false });
  assert.equal((await send({ type: "METAGENT_FETCH_POOLS", address: "../../etc" })).reply.success, false);
  const secret = "4".repeat(88);
  assert.deepEqual(plain((await send({ type: "METAGENT_WALLET_BALANCE", wallet: secret, mint: MINT })).reply), { success: false, error: "Invalid address" });
  assert.equal((await send({ type: "METAGENT_POOL_INFO", kind: "damm-v1", pool: DLMM_LISTED })).reply.success, false);
  assert.equal((await send({ action: "METAGENT_FETCH_POOLS", address: MINT })).keptOpen, false);
  assert.equal(net.calls.length, 0);

  const goodPos = { address: "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u", pool: "7qZPiJ2Lvwh9DV9gUBH2EwConBE3RUrAvGRjpN8vTjtT", lowerBinId: 1, upperBinId: 2 };
  for (const positions of [[], [{ ...goodPos, pool: "bad" }], [{ ...goodPos, lowerBinId: 1.5 }], [{ ...goodPos, upperBinId: 0 }], [{ ...goodPos, upperBinId: 1 + M.LP_BINS_MAX_WIDTH }], Array.from({ length: 21 }, () => goodPos)]) {
    assert.deepEqual(plain((await send({ type: M.MSG.FETCH_LP_BINS, positions })).reply), { success: false, error: "Invalid positions" });
  }

  for (const sender of [{ tab: { id: 7 }, url: "https://dexscreener.com/solana/abc" }, {}, { tab: { id: 7 } }]) {
    for (const type of [M.MSG.ACCOUNT_GET, M.MSG.ACCOUNT_KEY, M.MSG.SETTINGS_SYNC_GET, M.MSG.TEST_TELEGRAM, M.MSG.TEST_DISCORD]) {
      assert.deepEqual(plain(await send({ type }, sender)), { keptOpen: false, reply: { ok: false, error: "denied" } });
    }
    for (const type of [M.MSG.GET_STATS, M.MSG.FETCH_TOKEN_LOGOS, M.MSG.DISCOVERY_POOLS, M.MSG.FETCH_WALLET_HOLDINGS, M.MSG.FETCH_WALLET_LIMIT_ORDERS]) {
      assert.deepEqual(plain(await send({ type, wallet: MINT, mints: [MINT] }, sender)), { keptOpen: false, reply: { success: false, error: "denied" } });
    }
  }
  for (const sender of [{ url: "chrome-extension://test-ext-id/popup.html" }, { tab: { id: 7 }, url: "chrome-extension://test-ext-id/popup.html?view=tab" }]) {
    const r = await send({ type: M.MSG.ACCOUNT_CACHED }, sender);
    assert.equal(r.keptOpen, true);
    assert.notDeepEqual(plain(r.reply), { ok: false, error: "denied" });
  }

  // TIMEOUTS invariant + FETCH_TOKEN_META doesn't trigger watchlist alert
  const T = M.bg.TIMEOUTS;
  assert.ok(T.rpc + 350 < T.dexscreener && T.coingecko + 2500 <= T.pairRecheck && Math.max(T.dexscreener * 2 + T.poolDetail, T.dexscreener * 2 + T.pairRecheck + T.poolDetail) < M.SCAN_REPLY_TIMEOUT_MS);

  const metaSim = setup({ router: true, local: { [WATCHLIST]: [{ mint: MINT, symbol: "", name: "", poolType: "all", tabId: 7, addedAt: 0 }] } });
  const mr = await metaSim.send({ type: M.MSG.FETCH_TOKEN_META, mint: MINT });
  assert.deepEqual(plain(mr.reply), { success: true, tokenSymbol: "TKN", tokenName: "Token", failed: false });
  await wait(20);
  assert.equal(metaSim.browser.sent.length, 0);
});

// ── HTTP Rate Limits, RPC Failover, Cache, Quote Repair, Epoch Info & Rug Signals ──

test("fetchJson, rateRoom, RPC failover, createCache, repairQuotePrices, benchmark & Token-2022 epoch cache work", async () => {
  const now = Date.UTC(2026, 10, 8, 12), reset = String(now / 1000 + 5);
  const { bg, net, tick } = setup({ routes: {
    "x.test/ok": { json: { a: 1 } }, "x.test/404": { status: 404, json: {} }, "x.test/500": { status: 500, json: {} },
    "x.test/garbled": { json: undefined }, "x.test/off": new TypeError("down"),
    "capped.test/a": { status: 429, json: {}, headers: { "Retry-After": "86400" } }, "capped.test/b": { json: { ok: 1 } },
    "limited.test": { status: 429, json: {}, headers: { "X-RateLimit-Reset": reset } },
    "counted.test": { json: { ok: 1 }, headers: { "X-RateLimit-Remaining": "42", "X-RateLimit-Reset": reset } },
  } });
  const ask = async (p) => { const m = { failed: false }; return [await bg.fetchJson(`https://x.test/${p}`, { timeout: 1000, meta: m }), m.failed]; };
  assert.deepEqual(await ask("ok"), [{ a: 1 }, false]);
  assert.deepEqual(await ask("404"), [null, false]);
  for (const p of ["500", "garbled", "off"]) assert.deepEqual(await ask(p), [null, true]);

  await bg.fetchJson("https://capped.test/a", { timeout: 1000 });
  assert.equal(await bg.fetchJson("https://capped.test/b", { timeout: 1000 }), null);
  tick(121_000);
  assert.deepEqual(await bg.fetchJson("https://capped.test/b", { timeout: 1000 }), { ok: 1 });

  const rlSetup = setup({ routes: {
    "limited.test": { status: 429, json: {}, headers: { "X-RateLimit-Reset": reset } },
    "counted.test": { json: { ok: 1 }, headers: { "X-RateLimit-Remaining": "42", "X-RateLimit-Reset": reset } },
    "ms-limited.test": { status: 429, json: {}, headers: { "X-RateLimit-Reset": String(now + 5000) } },
  } });
  await rlSetup.bg.fetchJson("https://limited.test/a", { timeout: 1000 });
  assert.equal(rlSetup.bg.pausedMs("https://limited.test/"), 5000);
  await rlSetup.bg.fetchJson("https://ms-limited.test/a", { timeout: 1000 });
  assert.equal(rlSetup.bg.pausedMs("https://ms-limited.test/"), 5000);
  await rlSetup.bg.fetchJson("https://counted.test/a", { timeout: 1000 });
  assert.deepEqual(plain(rlSetup.bg.rateRoom("https://counted.test/b")), { remaining: 42, resetMs: 5000 });
  assert.equal(rlSetup.bg.rateRoom("https://x.test/ok"), null);
  rlSetup.tick(6000);
  assert.equal(rlSetup.bg.pausedMs("https://limited.test/"), 0);

  // RPC error codes (-32602 final vs -32011 backup + 403 pause) & postJson AbortError
  const tRpc = setup({ routes: { "solana-rpc.publicnode.com": { status: 403, json: {} }, "api.mainnet-beta.solana.com": { json: { result: { ok: 1 } } } } });
  assert.deepEqual(plain(await tRpc.bg.rpcResult("getTransaction", ["a"])), { ok: 1 });
  assert.deepEqual(plain(await tRpc.bg.rpcResult("getTransaction", ["b"])), { ok: 1 });
  assert.equal(urls(tRpc.net, "publicnode"), 1);
  const tFinal = setup({ routes: { "solana-rpc.publicnode.com": { json: { jsonrpc: "2.0", id: 1, error: { code: -32602 } } }, "api.mainnet-beta.solana.com": { json: { result: { ok: 1 } } } } });
  assert.equal(await tFinal.bg.rpcResult("getTransaction", ["sig"]), null);
  assert.equal(urls(tFinal.net, "mainnet-beta"), 0);

  const abortBg = loadBackground({ fetch: async (_u, init) => ({ ok: true, status: 200, headers: { get: () => null }, json: () => new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(Object.assign(new Error("Aborted"), { name: "AbortError" })))) }) }).bg;
  await assert.rejects(abortBg.postJson("https://api.telegram.org/bot123:abc/sendMessage", { a: 1 }, { timeout: 25 }), (e) => e?.name === "AbortError");

  // createCache LRU, shared rows, primitive TTLs
  const c = bg.createCache({ ttl: (v) => (v ? 10_000 : 100), max: 2 });
  c.set("a", 1); c.set("b", 2); c.get("a"); c.set("c", 3);
  assert.equal(c.get("b"), undefined); assert.equal(c.get("a"), 1);
  const t = Date.UTC(2026, 10, 8, 12);
  c.restore([[["old"], 9, t + 5000]]);
  assert.equal(c.get("old"), undefined);
  const cPrim = bg.createCache({ ttl: () => 500 });
  cPrim.set("x", true); tick(200); cPrim.set("y", true);
  assert.notEqual(cPrim.rows()[0][2], cPrim.rows()[1][2]);

  // meteoraData, estimateMeteoraData, targetMintOfPair, searchPairs, repairQuotePrices, benchmark, rugSignals, Token-2022 epoch cache
  assert.equal(bg.estimateMeteoraData({ volume: { h24: 10_000 }, liquidity: { usd: 5000 } }, "DLMM").baseFeePct, null);
  assert.equal(bg.estimateMeteoraData({ volume: { h24: 10_000 }, liquidity: { usd: 5000 }, _meteoraData: { baseFeePct: 2 } }, "DAMM v2").fee24h, 200);
  assert.equal(bg.meteoraData({}, "DAMM v2").baseFeePct, null);
  assert.equal(bg.targetMintOfPair({ pair: { baseToken: { address: SOL }, quoteToken: { address: MINT } } }).mint, MINT);
  assert.equal(bg.searchPairs({ data: [{ address: DLMM_LISTED, tvl: "1000", fees: {}, pool_config: {}, token_x: { address: MINT }, token_y: { address: SOL } }] }, "DLMM", MINT)[0].pair._meteoraData.fee24h, null);
  assert.equal(bg.rugSignals(MINT, [{ token_x: { address: MINT, holders: null }, token_y: { address: SOL } }, { token_x: { address: MINT, holders: "" }, token_y: { address: SOL } }], [], []).holders, null);

  const quoteSide = { chainId: "solana", dexId: "raydium", pairAddress: RAYDIUM, baseToken: sol, quoteToken: token, priceUsd: "100", priceNative: "100000", liquidity: { usd: 500_000 }, volume: { h24: 900_000 }, marketCap: 8e10, fdv: 8e10 };
  const baseSide = { chainId: "solana", dexId: "meteora", labels: ["DLMM"], pairAddress: DLMM_LISTED, baseToken: token, quoteToken: sol, priceUsd: "0.001", priceNative: "0.00001", liquidity: { usd: 21_000 }, volume: { h24: 5000 }, marketCap: -100, fdv: 1_250_000, _meteoraData: { isExact: true, tvl: 21_000, quoteMint: USDC, quoteUsd: 1 } };
  const repaired = { baseToken: token, quoteToken: { address: USDC, symbol: "USDC" }, priceUsd: "100", priceNative: "1", liquidity: { usd: 21_000 }, volume: { h24: 1_000_000 }, marketCap: 10_000_000, _meteoraData: { isExact: true, tvl: 21_000, quoteMint: USDC, quoteUsd: 1 } };
  bg.repairQuotePrices([repaired], MINT);
  assert.equal(repaired.liquidity.usd, 21_000);
  near(repaired.volume.h24, 10_000);
  // Quote USD reference comes from highest-TVL pool, ignoring low-TVL outlier first in array
  const lowOutlier = { baseToken: token, quoteToken: { address: SOL, symbol: "SOL" }, priceUsd: "2", priceNative: "0.002", liquidity: { usd: 50 }, _meteoraData: { isExact: true, tvl: 50, quoteMint: SOL, quoteUsd: 1000 } };
  const deepRef = { baseToken: token, quoteToken: { address: SOL, symbol: "SOL" }, priceUsd: "1", priceNative: "0.005", liquidity: { usd: 500_000 }, _meteoraData: { isExact: true, tvl: 500_000, quoteMint: SOL, quoteUsd: 200 } };
  const brokenPool = { baseToken: token, quoteToken: { address: SOL, symbol: "SOL" }, priceUsd: "0.05", priceNative: "0.005", liquidity: { usd: 1000 }, volume: { h24: 100 } };
  bg.repairQuotePrices([lowOutlier, deepRef, brokenPool], MINT);
  near(Number(brokenPool.priceUsd), 1);
  assert.equal(bg.benchmark([quoteSide, baseSide], MINT).marketCap, 1_250_000);
  assert.equal(bg.benchmark([quoteSide], MINT).marketCap, null);

  // Token-2022 getEpochInfo lazy + cached
  const t22Mint = { owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", data: { parsed: { type: "mint", info: { extensions: [{ extension: "transferFeeConfig", state: { olderTransferFee: { epoch: 700, transferFeeBasisPoints: 5000 }, newerTransferFee: { epoch: 702, transferFeeBasisPoints: 0 } } }] } } } };
  const ep = setup({ routes: { "solana-rpc.publicnode.com": (_u, init) => JSON.parse(init.body).method === "getEpochInfo" ? { json: { result: { epoch: 700 } } } : { json: { result: { value: t22Mint } } } } });
  const r1 = await ep.bg.getPools(MINT, { addressKind: "mint" });
  await ep.bg.getPools(OTHER, { addressKind: "mint" });
  assert.equal(r1.rugTelemetry.mintMeta.transferFeePct, 50);
  assert.equal(ep.net.calls.filter((c) => c.body?.method === "getEpochInfo").length, 1);
});

// ── Watchlist Alerts, Telegram/Discord, CoinGecko Proxy ──

test("alerts migrate sync settings, deliver multi-channel with retry/fallback, validate creds, and invalidate feedTracker", async () => {
  const mig = setup({ sync: telegramOn, local: { metagent_tg_chat_id: "99" }, router: true });
  await until(() => Object.keys(mig.browser.data.sync).length === 0, "sync cleanup");
  assert.equal(mig.browser.data.local.metagent_tg_chat_id, "99");

  // Multi-channel TG + Discord: Discord fails once -> keeps entry with sent:["telegram"] -> retries only Discord
  let dcFail = true;
  const mc = setup({
    local: { [WATCHLIST]: [{ mint: MINT, symbol: "TKN", name: "Token", poolType: "dlmm", tabId: 7, addedAt: 0 }], ...telegramOn, ...discordOn },
    routes: {
      "api.telegram.org": { json: { ok: true } },
      "discord.com/api/v10/users/@me/channels": { json: { id: "111111111111111111", type: 1 } },
      "discord.com/api/v10/channels/111111111111111111/messages": () => (dcFail ? { status: 500, json: { message: "Internal Error" } } : { json: { id: "222222222222222222" } }),
    },
  });
  const d0 = await mc.bg.getPools(MINT, { addressKind: "mint" });
  await until(() => mc.browser.sent.some((s) => s.msg.type === "metagent_dc_error"), "dc err");
  assert.deepEqual(mc.browser.data.local[WATCHLIST][0].sent, ["telegram"]);
  dcFail = false; mc.tick(60_000);
  assert.equal(await mc.bg.alertFromPools(d0), true);
  assert.equal(urls(mc.net, "api.telegram.org"), 1);
  assert.equal(mc.browser.data.local[WATCHLIST].length, 0);

  // poolType: "all" preserves sent channels across pool type switches on retry (no duplicate Telegram alert)
  let dcFailAll = true;
  const mcAll = setup({
    local: { [WATCHLIST]: [{ mint: MINT, symbol: "TKN", name: "Token", poolType: "all", tabId: 7, addedAt: 0 }], ...telegramOn, ...discordOn },
    routes: {
      "api.telegram.org": { json: { ok: true } },
      "discord.com/api/v10/users/@me/channels": { json: { id: "111111111111111111", type: 1 } },
      "discord.com/api/v10/channels/111111111111111111/messages": () => (dcFailAll ? { status: 500, json: { message: "err" } } : { json: { id: "222222222222222222" } }),
    },
  });
  await mcAll.bg.alertFromPools({ tokenMint: MINT, allPairs: [dexPair("dlmm", ["DLMM"], DLMM_LISTED, { liquidity: { usd: 50_000 }, _meteoraData: { isExact: true, tvl: 50_000, binStep: 80, baseFeePct: 1 } })] });
  await until(() => mcAll.browser.sent.some((s) => s.msg.type === "metagent_dc_error"), "dc err all");
  dcFailAll = false; mcAll.tick(60_000);
  await mcAll.bg.alertFromPools({ tokenMint: MINT, allPairs: [dexPair("meteora", ["DAMM v2", "DYN2"], DAMM_UNLABELLED, { liquidity: { usd: 90_000 }, _meteoraData: { isExact: true, tvl: 90_000, baseFeePct: 0.25 } })] });
  assert.equal(urls(mcAll.net, "api.telegram.org"), 1);
  assert.equal(mcAll.browser.data.local[WATCHLIST].length, 0);

  // Telegram HTML parse fallback + concurrent alert serialization
  let tgTry = 0;
  const tgFb = setup({ local: { [WATCHLIST]: [{ mint: MINT, symbol: "A\\_<B>&", poolType: "dlmm", tabId: 7 }], ...telegramOn }, routes: { "api.telegram.org": () => (++tgTry === 1 ? { status: 400, json: { ok: false, description: "can't parse entities" } } : { json: { ok: true } }) } });
  await tgFb.bg.getPools(MINT, { addressKind: "mint" });
  await until(() => tgFb.browser.data.local[WATCHLIST].length === 0, "plain-text retry");
  assert.equal(tgFb.net.calls.filter((c) => c.url.includes("api.telegram.org"))[1].body.parse_mode, undefined);

  const conc = setup({ local: { [WATCHLIST]: [{ mint: MINT, poolType: "dlmm", tabId: 7 }, { mint: OTHER, poolType: "dlmm", tabId: 7 }] } });
  const oGet = conc.browser.api.storage.local.get;
  conc.browser.api.storage.local.get = (k) => new Promise((r) => setTimeout(() => r(oGet(k)), 10));
  const mkP = (m, addr) => ({ tokenMint: m, allPairs: [{ chainId: "solana", dexId: "meteora", pairAddress: addr, labels: ["DLMM"], baseToken: { address: m, symbol: "T" }, quoteToken: sol, _meteoraData: { isExact: true, binStep: 80, baseFeePct: 1 } }] });
  await Promise.all([conc.bg.alertFromPools(mkP(MINT, DLMM_LISTED)), conc.bg.alertFromPools(mkP(OTHER, DLMM_SEARCH_ONLY))]);
  assert.deepEqual(conc.browser.data.local[WATCHLIST], []);

  // Watchlist batch concurrency 3 + setTarget feedTracker invalidation + TEST_TELEGRAM/DISCORD validation + sendToTab(null)
  const { M, bg, send } = setup({ router: true });
  const pop = { url: "chrome-extension://test-ext-id/popup.html" };
  assert.deepEqual(plain((await send({ type: M.MSG.TEST_DISCORD, dcToken: "bad", dcUserId: "123456789012345678" }, pop)).reply), { ok: false, error: "That isn't a Discord bot token" });
  assert.deepEqual(plain((await send({ type: M.MSG.TEST_TELEGRAM, tgToken: "123:short", tgChat: "42" }, pop)).reply), { ok: false, error: "That isn't a Telegram bot token" });
  assert.equal(M.isTelegramBotToken("123:abc/../x"), false); assert.equal(M.isTelegramChatId("-100123"), true);
  bg.sendToTab(null, { type: "X" });

  // CoinGecko scan, 502 1m fallback, 3-timeout skip, /info rug telemetry & batched fetchTokenMeta
  const cgPool = (addr, dex, extra = {}) => ({ id: `solana_${addr}`, type: "pool", attributes: { address: addr, base_token_price_usd: "0.001", base_token_price_quote_token: "0.00001", volume_usd: { h24: "5000" }, reserve_in_usd: "20000", market_cap_usd: "1000000", pool_created_at: "2026-11-01T00:00:00Z", ...extra }, relationships: { base_token: { data: { id: `solana_${MINT}`, type: "token" } }, quote_token: { data: { id: `solana_${SOL}`, type: "token" } }, dex: { data: { id: dex, type: "dex" } } } });
  const cgRoutes = (over = {}) => ({
    [`${PROXY}/v1/token/${MINT}/info`]: { json: { data: { attributes: { holders: { count: 5000, distribution_percentage: { top_10: "26.08" } }, mint_authority: "no", freeze_authority: "no", is_honeypot: "unknown", gt_score: 69.5 } } } },
    [`${PROXY}/v1/token/${MINT}/pools`]: { json: { data: [cgPool(DLMM_LISTED, "meteora"), cgPool(DAMM_UNLABELLED, "meteora-damm-v2"), cgPool(DAMM_V1, "meteora", { reserve_in_usd: "900000" })], included: [{ id: `solana_${MINT}`, type: "token", attributes: token }, { id: `solana_${SOL}`, type: "token", attributes: sol }] } },
    [`${PROXY}/v1/token/${MINT}/launch`]: { json: { mint: MINT, launchpad: "pump", matches: ["proxima", "<b>bad</b>"], createdAt: 1766000000, creator: "x" } },
    [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { market_cap_usd: "950000" } } } },
    ...over,
  });
  const cg = setup({ routes: cgRoutes() });
  assert.equal(cg.bg.poolToPair({ attributes: {} }, new Map()), null);
  assert.equal(cg.bg.parseTokenInfo(null), null);
  assert.equal(cg.bg.parseTokenInfo({ mint_authority: "yes", is_honeypot: "yes" }).honeypot, true);
  assert.equal(cg.bg.parseLaunch(null), null);
  assert.equal(cg.bg.parseLaunch({ launchpad: "raydium" }), null);
  assert.deepEqual(plain(cg.bg.parseLaunch({ launchpad: "other", matches: "proxima", createdAt: -5 })), { launchpad: "other", matches: [], createdAt: null });
  const cgData = await cg.bg.getPools(MINT, { addressKind: "mint" });
  assert.deepEqual(plain(cgData.rugTelemetry.launch), { launchpad: "pump", matches: ["proxima"], createdAt: 1766000000 });
  assert.equal(urls(cg.net, "/launch"), 1);
  assert.equal(cgData.dataSource, "coingecko"); assert.equal(cgData.marketCap, 950_000); assert.equal(cgData.rugTelemetry.holders, 5000);
  assert.equal(urls(cg.net, "api.dexscreener.com"), 0); assert.ok(!addresses(cgData).includes(DAMM_V1));

  const cg502 = setup({ routes: cgRoutes({ [`${PROXY}/v1/token/${MINT}/pools`]: { status: 502, json: {} }, [`${PROXY}/v1/token/${MINT}`]: { status: 502, json: {} } }) });
  assert.equal((await cg502.bg.getPools(MINT, { addressKind: "mint" })).dataSource, "dexscreener");
  const cgCalls = urls(cg502.net, PROXY);
  cg502.tick(61_000); await cg502.bg.getPools(MINT, { addressKind: "mint" });
  assert.ok(urls(cg502.net, PROXY) > cgCalls);

  // Batch fetchTokenMeta + scanForWatchlist + setTarget feedTracker invalidation
  const sw = setup({
    local: { [WATCHLIST]: [{ mint: MINT, symbol: "TKN", name: "Token", poolType: "damm", addedAt: Date.UTC(2026, 10, 8, 12), tabId: 7 }] },
    routes: { [`${PROXY}/v1/new-meteora-pools`]: { json: { data: [{ attributes: { address: "OtherP" }, relationships: { base_token: { data: { id: `solana_${OTHER}` } }, quote_token: { data: { id: `solana_${SOL}` } } } }] } }, "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [dexPair("meteora", ["DLMM"], DLMM_LISTED)] } }, "damm-v2.datapi.meteora.ag/pools?query=": { json: { data: [] } } },
  });
  await sw.bg.checkWatchlist();
  const cAfter1 = urls(sw.net, "dlmm.datapi.meteora.ag");
  sw.tick(60_000); await sw.bg.checkWatchlist();
  assert.equal(urls(sw.net, "dlmm.datapi.meteora.ag"), cAfter1);
  await sw.bg.mutateWatchlist({ op: "setTarget", mint: MINT, poolType: "dlmm" });
  sw.tick(60_000); await sw.bg.checkWatchlist();
  await until(() => sw.browser.data.local[WATCHLIST].length === 0, "alert after setTarget");
});

test("top10 holder refinement excludes AMM pools, lockers, burns, and program-owned accounts", async () => {
  const EOAS = [
    "4Be9CvxqHW6BYiRAxW9Q3xu1ycTMWaL5z8NX4HR3ha7t",
    "9cPGDA74ggHtazRzUKEtkk6Mf31nhcxZMemD6RrT5Vq5",
    "jU2hfkkbAMYjuDUAXJPhEFEHLJkxA6LWKdma1dDAyZB",
    "HQvWb1WyZMxa5TcVJmnA2jU7x6CXPEQW2qHLQpmSxTTZ",
    "FZH752Co9Nh1sUBrJEuBiwFnhXCYP7LZPYvoGemiNBjv",
    "F7Ppv16T6yRAh7cyxjfdPpRfKfCL6PtdPdB2sJMapKfa",
    "CXReQEb2p5BTtLYzaLmQrVQMsuuvDgytR7JCR1WaepJb",
    "6a6QGdukL1xpVp2r2Hde2x29xqKw3kq9wW1jDKMZQDms",
    "4ZQzZZsHN2Nkqtjs7WxVxVgWeU29FzvzM2yr1NzPBvC3",
    "81cyWDnEL5PoSEkdeHcbEwBvgCPTs3Lq4RXtrTC2FpS4",
    "FQpu9hW7C5p7irsXYRDHjtBKFc6ooNWni2TX1S6VHxRz",
    "DzCpGZ4Yey4Lr6rr2bdMmhugQsgTbR1J4Nh1QsxeGjk9",
  ];
  const POOL_PDA = "FVVPSei9zhTewfs4zWcq8mjoQBT1MrycFJd7L2hRZT2M";
  const LOCKER_PDA = "GBZPFRrcP8te2zYLaUomQHgS2oTs9FHQMRe9Csbf8fLd";
  const KEYPAIR_POOL = "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u";
  const INCINERATOR = "1nc1nerator11111111111111111111111111111111";
  const SYSTEM = "11111111111111111111111111111111";
  const ZEROFI = "ZERor4xhbUycZ6gb9ntrhqscUcZmAbQDjEAtCf4hbZY";

  const { bg: b0 } = setup();
  assert.equal(b0.parseTopHolders(null), null);
  assert.equal(b0.parseTopHolders({ holders: [] }), null);
  assert.deepEqual(
    plain(b0.parseTopHolders({ holders: [{ address: EOAS[1], percentage: "2.5", label: "  " }, { address: EOAS[0], percentage: "10.0", label: "Wallet 1" }] })),
    [{ address: EOAS[0], pct: 10, label: "Wallet 1" }, { address: EOAS[1], pct: 2.5, label: null }]
  );
  assert.equal(b0.isNonSellableHolder({ address: POOL_PDA, label: null }), true);
  assert.equal(b0.isNonSellableHolder({ address: LOCKER_PDA, label: null }), true);
  assert.equal(b0.isNonSellableHolder({ address: INCINERATOR, label: null }), true);
  assert.equal(b0.isNonSellableHolder({ address: EOAS[0], label: "Raydium Liquidity Pool" }), true);
  assert.equal(b0.isNonSellableHolder({ address: EOAS[0], label: "Streamflow Vesting" }), true);
  assert.equal(b0.isNonSellableHolder({ address: EOAS[0], label: null }, new Set([EOAS[0]])), true);
  assert.equal(b0.isNonSellableHolder({ address: EOAS[0], label: "Wallet 1" }), false);
  assert.equal(b0.isNonSellableHolder({ address: EOAS[0], label: "Creator" }), false);
  assert.equal(b0.isNonSellableHolder({ address: EOAS[0], label: "Binance Hot Wallet" }), false);

  const cgPool = (addr, dex) => ({ id: `solana_${addr}`, type: "pool", attributes: { address: addr, base_token_price_usd: "0.001", base_token_price_quote_token: "0.00001", volume_usd: { h24: "5000" }, reserve_in_usd: "20000", market_cap_usd: "500000", pool_created_at: "2026-11-01T00:00:00Z" }, relationships: { base_token: { data: { id: `solana_${MINT}`, type: "token" } }, quote_token: { data: { id: `solana_${SOL}`, type: "token" } }, dex: { data: { id: dex, type: "dex" } } } });
  const rpcMint = { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, decimals: 6, supply: "1" } } } };

  // 2. End-to-end: raw top_10 = 59.52% includes PumpSwap PDA, Streamflow PDA & keypair AMM pool; 10 real EOAs total 22.05%
  const eoaPcts = [3.07, 2.92, 2.38, 2.37, 2.08, 2.06, 2.01, 1.87, 1.78, 1.51, 1.48, 1.33];
  const topHolderRows = [
    { address: POOL_PDA, label: null, percentage: "38.06" },
    { address: LOCKER_PDA, label: null, percentage: "10.38" },
    { address: KEYPAIR_POOL, label: null, percentage: "4.00" },
    ...EOAS.map((address, i) => ({ address, label: i === 5 ? "Creator" : null, percentage: String(eoaPcts[i]) })),
  ];
  const batchSizes = [];
  const tRefined = setup({
    routes: {
      [`${PROXY}/v1/token/${MINT}/info`]: { json: { data: { attributes: { holders: { count: 279, distribution_percentage: { top_10: "59.5199" } }, mint_authority: "no", freeze_authority: "no", is_honeypot: "unknown", gt_score: 46, launchpad_details: { migrated_destination_pool_address: POOL_PDA } } } } },
      [`${PROXY}/v1/token/${MINT}/top-holders`]: { json: { data: { attributes: { holders: topHolderRows } } } },
      [`${PROXY}/v1/token/${MINT}/pools`]: { json: { data: [cgPool(DLMM_LISTED, "meteora")], included: [{ id: `solana_${MINT}`, type: "token", attributes: token }, { id: `solana_${SOL}`, type: "token", attributes: sol }] } },
      [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { market_cap_usd: "500000" } } } },
      "solana-rpc.publicnode.com": (_u, init) => {
        const body = JSON.parse(init.body);
        if (body.method === "getMultipleAccounts") {
          const addrs = body.params[0];
          batchSizes.push(addrs.length);
          return { json: { result: { value: addrs.map((a) => ({ owner: a === KEYPAIR_POOL ? ZEROFI : SYSTEM, lamports: 1, executable: false, space: 0 })) } } };
        }
        return { json: { result: { value: rpcMint } } };
      },
    },
  });
  const dRefined = await tRefined.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(dRefined.rugTelemetry.coingeckoInfo.top10Pct, 22.05);
  assert.ok(batchSizes.length >= 2 && batchSizes.every((n) => n <= 10));
  const rugSafe = tRefined.M.evaluateTokenRugRisk({ ...dRefined.rugTelemetry, mint: MINT, fdvUsd: 500000, poolAgeHours: 48 });
  assert.equal(rugSafe.status, "safe");
  assert.deepEqual(plain(rugSafe.cautionFlags), []);

  // 3. True concentration: 10 real EOAs holding 65% after excluding AMM pool still triggers caution
  const concRows = [
    { address: POOL_PDA, label: null, percentage: "25.0" },
    ...EOAS.slice(0, 10).map((address) => ({ address, label: null, percentage: "6.5" })),
  ];
  const tConc = setup({
    routes: {
      [`${PROXY}/v1/token/${MINT}/info`]: { json: { data: { attributes: { holders: { count: 279, distribution_percentage: { top_10: "83.5" } }, mint_authority: "no", freeze_authority: "no" } } } },
      [`${PROXY}/v1/token/${MINT}/top-holders`]: { json: { data: { attributes: { holders: concRows } } } },
      [`${PROXY}/v1/token/${MINT}/pools`]: { json: { data: [cgPool(DLMM_LISTED, "meteora")], included: [{ id: `solana_${MINT}`, type: "token", attributes: token }, { id: `solana_${SOL}`, type: "token", attributes: sol }] } },
      [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { market_cap_usd: "500000" } } } },
      "solana-rpc.publicnode.com": (_u, init) => {
        const body = JSON.parse(init.body);
        if (body.method === "getMultipleAccounts") {
          return { json: { result: { value: body.params[0].map(() => ({ owner: SYSTEM })) } } };
        }
        return { json: { result: { value: rpcMint } } };
      },
    },
  });
  const dConc = await tConc.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(dConc.rugTelemetry.coingeckoInfo.top10Pct, 65);
  const rugConc = tConc.M.evaluateTokenRugRisk({ ...dConc.rugTelemetry, mint: MINT, fdvUsd: 500000, poolAgeHours: 48 });
  assert.equal(rugConc.status, "caution");
  assert.deepEqual(plain(rugConc.cautionFlags.map((f) => f.code)), ["top10_concentration"]);

  // 4. Fallback when /top-holders returns 404 or 502: keeps raw top10Pct & never trips circuit breaker
  for (const status of [404, 502]) {
    const tFb = setup({
      routes: {
        [`${PROXY}/v1/token/${MINT}/info`]: { json: { data: { attributes: { holders: { count: 279, distribution_percentage: { top_10: "59.5199" } } } } } },
        [`${PROXY}/v1/token/${MINT}/top-holders`]: { status, json: {} },
        [`${PROXY}/v1/token/${MINT}/pools`]: { json: { data: [cgPool(DLMM_LISTED, "meteora")], included: [{ id: `solana_${MINT}`, type: "token", attributes: token }, { id: `solana_${SOL}`, type: "token", attributes: sol }] } },
        [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { market_cap_usd: "500000" } } } },
      },
    });
    const dFb = await tFb.bg.getPools(MINT, { addressKind: "mint" });
    assert.equal(dFb.rugTelemetry.coingeckoInfo.top10Pct, 59.5199);
    assert.equal(dFb.dataSource, "coingecko");
    const dNext = await tFb.bg.getPools(OTHER, { addressKind: "mint" });
    assert.ok(urls(tFb.net, `${PROXY}/v1/token/${OTHER}`) >= 1);
    assert.equal(dNext.tokenMint, OTHER);
  }

  // 5. Below concentration threshold (top_10 <= 50): still refines out AMM pool & skips when top_10 is null
  const lowRows = [
    { address: POOL_PDA, label: "LP", percentage: "16.327" },
    ...EOAS.slice(0, 10).map((address, i) => ({ address, label: null, percentage: String([4.6738, 3.2458, 3.0841, 2.4696, 2.4317, 2.1566, 2.1179, 1.8209, 1.7933, 1.6108][i]) })),
  ];
  const tLow = setup({
    routes: {
      [`${PROXY}/v1/token/${MINT}/info`]: { json: { data: { attributes: { holders: { count: 871, distribution_percentage: { top_10: "40.1207" } }, mint_authority: "no", freeze_authority: "no" } } } },
      [`${PROXY}/v1/token/${MINT}/top-holders`]: { json: { data: { attributes: { holders: lowRows } } } },
      [`${PROXY}/v1/token/${MINT}/pools`]: { json: { data: [cgPool(DLMM_LISTED, "meteora")], included: [{ id: `solana_${MINT}`, type: "token", attributes: token }, { id: `solana_${SOL}`, type: "token", attributes: sol }] } },
      [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { market_cap_usd: "500000" } } } },
      "solana-rpc.publicnode.com": (_u, init) => {
        const body = JSON.parse(init.body);
        if (body.method === "getMultipleAccounts") {
          return { json: { result: { value: body.params[0].map(() => ({ owner: SYSTEM })) } } };
        }
        return { json: { result: { value: rpcMint } } };
      },
    },
  });
  const dLow = await tLow.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(dLow.rugTelemetry.coingeckoInfo.top10Pct, 25.4045);
  assert.equal(urls(tLow.net, "/top-holders"), 1);
  const rugLowSafe = tLow.M.evaluateTokenRugRisk({ ...dLow.rugTelemetry, mint: MINT, fdvUsd: 500000, poolAgeHours: 48 });
  assert.equal(rugLowSafe.status, "safe");
  assert.deepEqual(plain(rugLowSafe.cautionFlags), []);

  const tNoTop10 = setup({
    routes: {
      [`${PROXY}/v1/token/${MINT}/info`]: { json: { data: { attributes: { holders: { count: 279 } } } } },
      [`${PROXY}/v1/token/${MINT}/pools`]: { json: { data: [cgPool(DLMM_LISTED, "meteora")], included: [{ id: `solana_${MINT}`, type: "token", attributes: token }, { id: `solana_${SOL}`, type: "token", attributes: sol }] } },
      [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { market_cap_usd: "500000" } } } },
    },
  });
  const dNoTop10 = await tNoTop10.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(dNoTop10.rugTelemetry.coingeckoInfo.top10Pct, null);
  assert.equal(urls(tNoTop10.net, "/top-holders"), 0);

  // 6. All-excluded safety guard (10+ holders all off-curve -> fallback to raw top10Pct instead of 0)
  const allOffCurve = Array.from({ length: 10 }, () => ({ address: POOL_PDA, label: null, percentage: "7.0" }));
  const tGuard = setup({
    routes: {
      [`${PROXY}/v1/token/${MINT}/info`]: { json: { data: { attributes: { holders: { count: 279, distribution_percentage: { top_10: "70.0" } } } } } },
      [`${PROXY}/v1/token/${MINT}/top-holders`]: { json: { data: { attributes: { holders: allOffCurve } } } },
      [`${PROXY}/v1/token/${MINT}/pools`]: { json: { data: [cgPool(DLMM_LISTED, "meteora")], included: [{ id: `solana_${MINT}`, type: "token", attributes: token }, { id: `solana_${SOL}`, type: "token", attributes: sol }] } },
      [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { market_cap_usd: "500000" } } } },
    },
  });
  const dGuard = await tGuard.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(dGuard.rugTelemetry.coingeckoInfo.top10Pct, 70);
});

// ── Scan Controller, Poll Timings, Holdings, Discovery & Logos ──

test("scan controller handles seq, pushes, filter deferrals, focus/backoff polling, DOM reveal & stale rejection", async () => {
  const payload = (seq, pools, extra = {}) => ({ tokenMint: MINT, tokenSymbol: "TKN", allPairs: Array.from({ length: pools }, (_, i) => dexPair("meteora", ["DLMM"], `Pool${i}`, { _meteoraData: { isExact: true, verifiedType: "DLMM", tvl: 1000, fee24h: 1, baseFeePct: 1 } })), benchmarkPrice: 1, marketCap: 1, rugTelemetry: {}, partial: false, seq, ...extra });
  const Ms = loadMetAgent([...CORE, "src/widget/controls.js", "src/scan/controller.js"]);
  const shown = [];
  Ms.renderPoolsView = () => shown.push(Ms.state.cachedAllPools.length);
  Ms.renderNoPools = () => shown.push(0); Ms.setStatus = () => {}; Ms.startAutoPoll = () => {};
  Ms.state.currentMint = MINT;
  Ms.applyPoolsResult(Ms.normalizePoolsPayload(payload(10, 2)), MINT);
  Ms.applyPoolsResult(Ms.normalizePoolsPayload(payload(9, 3)), MINT);
  Ms.applyPoolsResult(Ms.normalizePoolsPayload(payload(10, 3)), MINT);
  Ms.applyPoolsResult(Ms.normalizePoolsPayload(payload(11, 0)), MINT);
  assert.deepEqual(shown, [2, 0]);

  Ms.state.isFilterMenuOpen = true;
  Ms.receivePoolsPush({ type: Ms.MSG.POOLS_ENRICHED, requestedAddr: MINT, data: payload(12, 3) });
  assert.deepEqual(shown, [2, 0]);
  Ms.state.isFilterMenuOpen = false; Ms.applyDeferredResult();
  assert.deepEqual(shown, [2, 0, 3]);
  Ms.state.dexListingWaitUntil = Date.now() + 5000;
  assert.equal(Ms.poolWaitsForDexListing({ awaitingDexListing: true }), true);
  assert.equal(Ms.normalizePair({ ...dexPair("meteora", ["DLMM"], "P"), _fromMeteoraSearch: true }, MINT, 1).awaitingDexListing, true);

  // Poll timings & stale rejection isolation
  const rejectors = [], statusCalls = [];
  let timerFn = null;
  const doc = { hidden: false, hasFocus: () => true };
  const Mpoll = loadMetAgent([...CORE, "src/widget/controls.js", "src/scan/controller.js"], {
    extApi: { runtime: { id: "test", sendMessage: () => new Promise((_, r) => rejectors.push(r)) } },
    globals: { document: doc, setTimeout: (fn) => { timerFn = fn; return 1; }, clearTimeout: () => {} },
  });
  Mpoll.setStatus = (t, ty) => statusCalls.push({ t, ty }); Mpoll.renderPoolsView = () => {}; Mpoll.renderNoPools = () => {};
  Mpoll.state.currentMint = MINT; Mpoll.startAutoPoll();
  const infA = timerFn();
  Mpoll.stopScanController(); Mpoll.state.currentMint = OTHER; Mpoll.state.pollFailures = 0;
  Mpoll.startAutoPoll(); const infB = timerFn();
  rejectors[0](new Error("timeout")); await infA;
  assert.deepEqual([Mpoll.state.pollFailures, Mpoll.state.isRefreshing, statusCalls.length], [0, true, 0]);
  Mpoll.stopScanController(); rejectors[1](new Error("cancel")); await infB;

  // Render reveal on #metagent-content
  const loading = { style: { display: "none" } }, mkNode = () => ({ nodeType: 1, nextElementSibling: null, remove() {} });
  const content = { style: { display: "none" }, scrollTop: 0, children: [], childNodes: [], get firstChild() { return this.children[0] || null; }, get firstElementChild() { return this.children[0] || null; }, set innerHTML(v) { this.children = v ? [mkNode()] : []; this.childNodes = [...this.children]; }, insertBefore(n) { this.children.push(n); this.childNodes = [...this.children]; }, querySelector: () => null, querySelectorAll: () => [] };
  const Mr = loadMetAgent([...CORE, "src/ui/shadow.js", "src/widget/controls.js", "src/cards/render.js"], { globals: { document: { getElementById: (id) => (id === "metagent-loading" ? loading : id === "metagent-content" ? content : null), querySelectorAll: () => [], createElement: () => ({ content: { firstElementChild: null }, set innerHTML(v) { this.content.firstElementChild = v ? mkNode() : null; } }) } } });
  Mr.useDocumentRoot(); Mr.showLoading(true); assert.equal(loading.style.display, "flex");
  Mr.renderNoPools(null, null, null, null); assert.equal(content.style.display, "flex");
  Mr.renderError("err"); assert.equal(content.style.display, "flex");
});

test("walletHoldings, discovery loader/ranking, token logos, savedDiscovery & sanitizeSnapshots work", async () => {
  const WALLET = "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u";
  const Mh = loadBackground();
  Mh.bg.rpc = async () => ({ value: [{ lamports: 12_345_000_000 }, { data: { parsed: { info: { tokenAmount: { amount: "250000000", decimals: 6 } } } } }, { data: { parsed: { info: { tokenAmount: { amount: "1500000", decimals: 6 } } } } }] });
  assert.deepEqual(plain(await Mh.bg.walletHoldings(WALLET)), { sol: 12.345, usdc: 251.5 });
  assert.equal(await Mh.bg.walletHoldings("bad"), null);

  // Discovery rankLpPools & createDiscoveryLoader
  assert.match(LP_POOLS_QUERY, /sort_by=fee_tvl_ratio_24h:desc/);
  const NOW = Date.parse("2026-12-12T12:00:00Z");
  const lp = (c, ratio = 10, extra = {}) => ({ address: c.repeat(43).slice(0, 43), tvl: 50_000, created_at: NOW - 30 * 86_400_000, volume: { "24h": 200_000 }, fees: { "24h": 5000 }, fee_tvl_ratio: { "24h": ratio }, is_blacklisted: false, token_x: { address: c.toLowerCase().repeat(43).slice(0, 43), symbol: `T${c}`, holders: 5000, freeze_authority_disabled: true, market_cap: 2e6 }, token_y: { address: SOL, symbol: "SOL" }, ...extra });
  const ranked = rankLpPools({ dlmm: { data: [lp("A", 5), lp("B", 20)] }, dlmmPro: { data: [lp("E", 25)] }, damm: { data: [lp("C", 20), lp("D", 30)] } }, { now: NOW });
  assert.deepEqual(ranked.map((p) => [p.baseSymbol, p.type]), [["TD", "DAMM v2"], ["TE", "DLMM Pro"], ["TB", "DLMM"], ["TC", "DAMM v2"], ["TA", "DLMM"]]);
  assert.equal(rankLpPools({ dlmm: { data: [lp("A", 5, { token_x: { address: "a".repeat(43), symbol: "TA", freeze_authority_disabled: false } })] } }, { now: NOW })[0].risk, "high");
  // Verified issuer with freeze authority still gets caution for low holders/fdv/age, and "low" when healthy
  assert.equal(rankLpPools({ dlmm: { data: [lp("V", 5, { token_x: { address: "v".repeat(43), symbol: "TV", is_verified: true, freeze_authority_disabled: false, holders: 20, market_cap: 2e6 } })] } }, { now: NOW })[0].risk, "caution");
  assert.equal(rankLpPools({ dlmm: { data: [lp("H", 5, { token_x: { address: "h".repeat(43), symbol: "TH", is_verified: true, freeze_authority_disabled: false, holders: 5000, market_cap: 2e6 } })] } }, { now: NOW })[0].risk, "low");

  const icon = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;
  globalThis.fetch = async (u) => { const ms = new URL(String(u)).searchParams.get("mints").split(","); return Response.json({ logos: Object.fromEntries(ms.map((m) => [m, icon(m)])) }); };
  resetTokenLogos();
  assert.equal(jupiterLogoUrl(` ${icon(SOL)} `), icon(SOL));
  assert.equal(jupiterLogoUrl("javascript:alert(1)"), null);
  assert.deepEqual(logoMints([SOL, SOL, "bad", USDC]), [SOL, USDC]);
  assert.deepEqual(await tokenLogos([SOL, USDC]), { [SOL]: icon(SOL), [USDC]: icon(USDC) });
  await wait(260);
  resetTokenLogos();
  assert.deepEqual(await tokenLogos([SOL, USDC]), { [SOL]: icon(SOL), [USDC]: icon(USDC) });
  assert.equal(shownLogoUrl("https://evil.example/a.png"), null);
  assert.equal(savedLogos({ a: { logo: icon("a"), expires: 2000 }, b: { logo: icon("b"), expires: 10 } }, 1000).size, 1);

  const [filled] = await fillMissingLogos([{ baseMint: SOL, quoteMint: USDC, baseLogo: "https://coin-images.coingecko.com/coins/images/1/small/x.png", quoteLogo: null }]);
  assert.equal(filled.quoteLogo, icon(USDC));

  const loader = createDiscoveryLoader({ listPools: async (t) => ({ data: [lp(t === "DLMM" ? "A" : t === "DLMM Pro" ? "P" : "B")] }), fillLogos: async (ps) => ps.map((p) => ({ ...p, baseLogo: icon(p.baseMint) })) });
  const [da, db] = await Promise.all([loader(), loader()]);
  assert.equal(da, db); assert.equal(da.pools.length, 3);

  // Partial failure is returned immediately but NOT cached for reuseMs
  let dammUp = false;
  let partialCalls = 0;
  const partialLoader = createDiscoveryLoader({
    listPools: async (t) => {
      partialCalls++;
      if (t === "DAMM v2" && !dammUp) throw new Error("down");
      return { data: [lp(t === "DLMM" ? "A" : t === "DLMM Pro" ? "P" : "B")] };
    },
    fillLogos: async (ps) => ps,
  });
  const firstPartial = await partialLoader();
  assert.equal(firstPartial.pools.length, 2);
  dammUp = true;
  const secondFull = await partialLoader();
  assert.equal(secondFull.pools.length, 3);
  assert.equal(partialCalls, 6);

  assert.equal(savedDiscovery({ at: NOW - 25 * 3600e3, pools: [{ address: DLMM_LISTED }] }, NOW), null);
  const dlmmPos = dlmmLpPosition({ positionAddress: "a" }, dlmmPoolMeta({ poolAddress: "p", tokenXMint: JUP, tokenYMint: SOL }));
  assert.deepEqual([dlmmPos.mintX, dlmmPos.mintY], [JUP, SOL]);
  assert.equal(dammLpPosition({ position_address: "b", token_x: { address: SOL } }, false).mintX, SOL);
  const W = "6WSMC4SkHfYEM3HVaDUuuwyg8t9YUusDupWHP96mvgt2";
  const snap = sanitizeSnapshots({ [W]: { at: Date.now(), positions: [{ address: W, pool: "p", type: "DLMM", name: "A / SOL", status: "open", mintX: SOL, mintY: USDC }, { address: W, pool: "p", type: "DLMM", name: "A / SOL", status: "open", mintX: "<x>", mintY: 5 }] } }, [{ address: W, name: "W" }]);
  assert.equal(snap.get(W).positions[0].mintY, USDC);
  assert.equal("mintX" in snap.get(W).positions[1], false);
});

test("walletLimitOrders merges DLMM & DLMM Pro open limit orders and reports partial/total failures", async () => {
  const WALLET = "6WSMC4SkHfYEM3HVaDUuuwyg8t9YUusDupWHP96mvgt2";
  const DLMM_POOL = "7qZPiJ2Lvwh9DV9gUBH2EwConBE3RUrAvGRjpN8vTjtT";
  const PRO_POOL = "3CcaBcYgdZ21GRtr7QXGs4CQfWavk6t7FNUFJdxDiTuR";
  const O1 = "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u";
  const O2 = "HZuhGSMV23XDX8dTzk2zXJvXaqnd6RBsxZwPoS6nCvhG";

  const dlmmPool = { pool_address: DLMM_POOL, token_x: "TKN", token_x_mint: MINT, token_y: "SOL", token_y_mint: SOL, bin_step: 80, base_fee: "0.25" };
  const proPool = { pool_address: PRO_POOL, token_x: "JUP", token_x_mint: JUP, token_y: "USDC", token_y_mint: USDC, tick_spacing: 1, base_fee: "0.01" };

  const mappedDlmm = limitOrderPosition({
    limit_order_address: O1, is_ask_side: true, input_token: "TKN", output_token: "SOL",
    input_amount: "100", output_amount_expected: "2", input_amount_usd: "100", input_amount_sol: "1",
    total_unfilled_amount: "50", total_unfilled_amount_usd: "55", total_unfilled_amount_sol: "0.55",
    total_filled_amount: "1", total_filled_amount_usd: "50", total_filled_amount_sol: "0.5",
    total_bonus_usd: "1.5", total_bonus_sol: "0.015", total_bonus_x: "0.5", total_bonus_y: "0",
    unrealized_pnl_usd: "6.5", unrealized_pnl_pct_usd: "6.5", unrealized_pnl_sol: "0.065", unrealized_pnl_pct_sol: "6.5",
    filled_pct: "50", lower_pool_price: 0.018, upper_pool_price: 0.022, opened_at: 1700000000,
    bin_distribution: [{ bin_id: 1, fill_status: "partial_filled" }],
  }, dlmmPool, "DLMM", { activePrice: "0.02" });
  assert.deepEqual([mappedDlmm.type, mappedDlmm.protocol, mappedDlmm.valueUsd, mappedDlmm.unclaimedUsd, mappedDlmm.fillStatus, mappedDlmm.meteoraUrl],
    ["Limit Orders", "DLMM", 106.5, 1.5, "partial", meteoraPoolUrl("DLMM", DLMM_POOL)]);

  const mappedPro = limitOrderPosition({
    limit_order_address: O2, is_ask_side: false, input_amount: "200", output_amount_expected: "200",
    input_amount_usd: "200", input_amount_sol: "2",
    total_unfilled_amount: "0", total_unfilled_amount_usd: "0", total_unfilled_amount_sol: "0",
    total_filled_amount: "200", total_filled_amount_usd: "200", total_filled_amount_sol: "2",
    total_fee_usd: "0.4", total_fee_sol: "0.004", total_fee_x: "0", total_fee_y: "0.4",
    unrealized_pnl_usd: "0.4", unrealized_pnl_pct_usd: "0.2", unrealized_pnl_sol: "0.004", unrealized_pnl_pct_sol: "0.2",
    filled_pct: "100", lower_pool_price: "0.99", upper_pool_price: "0.99", opened_at: 1700001000,
    tick_distribution: [{ tick_id: -5, fill_status: "fulfilled" }],
  }, proPool, "DLMM Pro", { activePrice: "1.0" });
  assert.deepEqual([mappedPro.type, mappedPro.protocol, mappedPro.valueUsd, mappedPro.unclaimedUsd, mappedPro.fillStatus, mappedPro.meteoraUrl],
    ["Limit Orders", "DLMM Pro", 200.4, 0.4, "filled", `https://app.meteora.ag/dlmm-pro/${PRO_POOL}`]);

  let failDlmm = false, failPro = false;
  const sim = setup({
    router: true,
    routes: {
      [`dlmm.datapi.meteora.ag/wallets/${WALLET}/limit_orders/open/pools?page=1&page_size=100`]: () =>
        failDlmm ? { status: 500, json: {} } : { json: { total: 1, pages: 1, current_page: 1, page_size: 100, data: [{ pool: dlmmPool }] } },
      [`dlmm.datapi.meteora.ag/wallets/${WALLET}/limit_orders/open/pools/${DLMM_POOL}?page=1&page_size=100`]: {
        json: { pool: dlmmPool, current_pool_price: "0.02", total: 1, pages: 1, current_page: 1, page_size: 100, data: [{ limit_order_address: O1, is_ask_side: true, input_amount: "100", output_amount_expected: "2", input_amount_usd: "100", total_unfilled_amount_usd: "55", total_filled_amount_usd: "50", total_bonus_usd: "1.5", filled_pct: "50", lower_pool_price: 0.018, upper_pool_price: 0.022 }] },
      },
      [`dlmm-pro.datapi.meteora.ag/wallets/${WALLET}/limit_orders/open/pools?page=1&page_size=100`]: () =>
        failPro ? { status: 500, json: {} } : { json: { total: 1, pages: 1, current_page: 1, page_size: 100, data: [{ pool: proPool }] } },
      [`dlmm-pro.datapi.meteora.ag/wallets/${WALLET}/limit_orders/open/pools/${PRO_POOL}?page=1&page_size=100`]: {
        json: { pool: proPool, current_pool_price: "1.0", total: 1, pages: 1, current_page: 1, page_size: 100, data: [{ limit_order_address: O2, is_ask_side: false, input_amount: "200", output_amount_expected: "200", input_amount_usd: "200", total_unfilled_amount_usd: "0", total_filled_amount_usd: "200", total_fee_usd: "0.4", filled_pct: "100", lower_pool_price: "0.99", upper_pool_price: "0.99" }] },
      },
    },
  });
  const extSender = { url: "chrome-extension://test-ext-id/popup.html" };
  const bad = plain((await sim.send({ type: sim.M.MSG.FETCH_WALLET_LIMIT_ORDERS, wallet: "bad" }, extSender)).reply);
  assert.deepEqual(bad, { success: false, error: "Invalid address" });

  const both = plain((await sim.send({ type: sim.M.MSG.FETCH_WALLET_LIMIT_ORDERS, wallet: WALLET, fresh: true }, extSender)).reply);
  assert.equal(both.success, true);
  assert.deepEqual(both.failed, []);
  assert.deepEqual(both.orders.map((o) => [o.address, o.protocol]), [[O2, "DLMM Pro"], [O1, "DLMM"]]);

  failDlmm = true;
  const partial = plain((await sim.send({ type: sim.M.MSG.FETCH_WALLET_LIMIT_ORDERS, wallet: WALLET, fresh: true }, extSender)).reply);
  assert.deepEqual(partial.failed, ["DLMM limit orders"]);
  assert.deepEqual(partial.orders.map((o) => o.address), [O2]);

  failPro = true;
  const none = plain((await sim.send({ type: sim.M.MSG.FETCH_WALLET_LIMIT_ORDERS, wallet: WALLET, fresh: true }, extSender)).reply);
  assert.deepEqual(none.failed, ["Limit Orders"]);
  assert.deepEqual(none.orders, []);
});
