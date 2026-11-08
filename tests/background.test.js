// The background (src/bg/) against fake API answers: scans, caches, the 429 pause, alerts.
// Each test loads its own copy, so no state leaks between tests.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadBackground } = require("./load");

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL = "So11111111111111111111111111111111111111112";
const DLMM_LISTED = "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf";      // on DexScreener and in the Meteora search
const DLMM_SEARCH_ONLY = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";  // only in the Meteora search
const DAMM_UNLABELLED = "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG";   // DexScreener has no label; the Data API knows it
const RAYDIUM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const DAMM_V1 = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const WATCHLIST = "metagent_pending_notifs";

const token = { address: MINT, symbol: "TKN", name: "Token" };
const sol = { address: SOL, symbol: "SOL", name: "Wrapped SOL" };
const dexPair = (dexId, labels, pairAddress, extra = {}) => ({
  chainId: "solana", dexId, labels, pairAddress, baseToken: token, quoteToken: sol,
  priceUsd: "0.001", priceNative: "0.00001", volume: { h24: 5000 }, liquidity: { usd: 20000 }, marketCap: 1_000_000, ...extra,
});

// Answers by URL part; anything else is a 404. `calls` records every URL asked.
function fakeFetch(overrides = {}) {
  const routes = {
    "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [
      dexPair("meteora", ["DLMM"], DLMM_LISTED),
      dexPair("raydium", [], RAYDIUM, { volume: { h24: 90000 }, liquidity: { usd: 50000 } }),
      dexPair("meteora", ["DYN"], DAMM_V1),
      dexPair("meteora", [], DAMM_UNLABELLED, { volume: { h24: 3000 }, liquidity: { usd: 1000 } }),
    ] } },
    "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [
      { address: DLMM_LISTED, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" }, fee_tvl_ratio: { "24h": "0.24" },
        pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 },
        token_x: { address: MINT, symbol: "TKN", price: 0.001, holders: 1200, market_cap: 1_000_000 }, token_y: { address: SOL, symbol: "SOL", price: 100 } },
      { address: DLMM_SEARCH_ONLY, current_price: 100000, tvl: "800", fees: { "24h": "2" },
        pool_config: { bin_step: 100, base_fee_pct: 2 }, volume: { "24h": 300 },
        token_x: { address: SOL, symbol: "SOL", price: 100 }, token_y: { address: MINT, symbol: "TKN", price: 0.001 } },
    ] } },
    "damm-v2.datapi.meteora.ag/pools?query=": { json: { data: [] } },
    [`damm-v2.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`]: { json: {
      address: DAMM_UNLABELLED, tvl: "1100", fees: { "24h": "3" }, pool_config: { base_fee_pct: 0.25 },
      token_x: { address: MINT, symbol: "TKN" }, token_y: { address: SOL, symbol: "SOL" } } },
    "solana-rpc.publicnode.com": { json: { result: { value: {
      owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, decimals: 6, supply: "1" } } } } } } },
    ...overrides,
  };
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    const key = Object.keys(routes).find((part) => url.includes(part));
    const route = key ? (typeof routes[key] === "function" ? routes[key](url, init) : routes[key]) : { status: 404, json: {} };
    if (route instanceof Error) throw route;
    const { status = 200, json, headers = {} } = route;
    return { ok: status >= 200 && status < 300, status, headers: { get: (h) => headers[h] ?? null },
      // A fresh copy each time, like a real response (a scan fills in the pair objects it gets)
      json: async () => { if (json === undefined) throw new SyntaxError("not JSON"); return structuredClone(json); } };
  };
  return { fetch, calls };
}

// chrome.* with storage and tab messages; `sent` records every message to a tab
function fakeBrowser(local = {}, session = {}) {
  const data = { local: structuredClone(local), sync: {}, session };
  const sent = [];
  const area = (name) => ({
    async get(keys) {
      const out = {};
      for (const k of [].concat(keys ?? Object.keys(data[name]))) if (k in data[name]) out[k] = structuredClone(data[name][k]);
      return out;
    },
    async set(obj) { Object.assign(data[name], structuredClone(obj)); },
  });
  return {
    data, sent,
    api: {
      storage: { local: area("local"), sync: area("sync"), session: area("session") },
      tabs: { query: async () => [{ id: 1 }, { id: 2 }], sendMessage: async (tabId, msg) => { sent.push({ tabId, msg }); } },
    },
  };
}

function setup({ local = {}, session = {}, routes = {}, router = false } = {}) {
  let clock = Date.UTC(2026, 10, 8, 12);
  const net = fakeFetch(routes);
  const browser = fakeBrowser(local, session);
  let onMessage = null;
  if (router) {
    const event = { addListener() {} };
    Object.assign(browser.api, {
      runtime: { onMessage: { addListener: (fn) => { onMessage = fn; } } },
      action: { onClicked: event },
      alarms: { get: async () => ({}), create() {}, onAlarm: event },
    });
  }
  const M = loadBackground({ fetch: net.fetch, extApi: browser.api, now: () => clock, router });
  // Sends a message the way a tab does; resolves { keptOpen, reply }
  const send = (msg, sender = { tab: { id: 7, url: "https://dexscreener.com/" } }) => new Promise((resolve) => {
    let keptOpen;
    let reply;
    const respond = (r) => {
      reply = r;
      if (keptOpen === true) resolve({ keptOpen, reply });
    };
    keptOpen = onMessage(msg, sender, respond);
    // A synchronous reply (or none) is complete once the listener returned
    if (keptOpen !== true) setTimeout(() => resolve({ keptOpen, reply }), 5);
  });
  return { M, bg: M.bg, net, browser, send, tick: (ms) => { clock += ms; } };
}

// Waits until `check()` is true (background work that nobody awaits, like an alert)
async function until(check, what) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
}

// Objects from the sandbox have another realm's prototypes: compare plain copies
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));
const addresses = (payload) => Array.from(payload.allPairs, (p) => p.pairAddress).sort();
const urls = (net, part) => net.calls.filter((c) => c.url.includes(part)).length;

// ── A scan ──

test("a scan sends only shown pools, with exact Meteora data, the safety check and the benchmark", async () => {
  const { bg, net } = setup();
  const updates = [];
  const data = await bg.getPools(MINT, { addressKind: "mint", onUpdate: (u) => updates.push(u) });

  assert.deepEqual(addresses(data), [DLMM_SEARCH_ONLY, DLMM_LISTED, DAMM_UNLABELLED].sort(), "Raydium and DAMM v1 are not sent");
  assert.equal(data.phase, 2);
  assert.equal(data.partial, false);
  assert.equal(data.rugPending, false);
  assert.equal(data.rugTelemetry.mintMeta.exists, true);
  assert.equal(data.rugTelemetry.holders, 1200);
  assert.equal(data.tokenSymbol, "TKN");
  assert.ok(Math.abs(data.benchmarkPrice - 0.001) < 1e-9);

  const byAddr = Object.fromEntries(Array.from(data.allPairs, (p) => [p.pairAddress, p]));
  assert.equal(byAddr[DLMM_LISTED]._meteoraData.isExact, true, "the search's exact data replaces DexScreener's");
  assert.equal(byAddr[DLMM_LISTED]._meteoraData.binStep, 80);
  assert.equal(byAddr[DLMM_LISTED].liquidity.usd, 21000);
  assert.equal(byAddr[DAMM_UNLABELLED]._meteoraData.verifiedType, "DAMM v2", "Phase 2 verified the unlabelled pool");
  assert.equal(byAddr[DAMM_UNLABELLED]._meteoraData.baseFeePct, 0.25);
  assert.equal(byAddr[DLMM_SEARCH_ONLY]._fromMeteoraSearch, true);
  assert.equal(byAddr[DLMM_SEARCH_ONLY].baseToken.address, MINT, "the watched token is on the base side");

  // Progress: the first update has pools but no safety verdict yet; seq only grows
  assert.ok(updates.length >= 1);
  assert.equal(updates[0].phase, 1);
  assert.equal(updates[0].rugPending, true);
  const seqs = [...updates, data].map((u) => u.seq);
  assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b));
  assert.equal(new Set(seqs).size, seqs.length);

  // A mint URL needs no pair lookup, and the Meteora search runs once per type
  assert.equal(urls(net, "/pairs/solana/"), 0);
  assert.equal(urls(net, "pools?query="), 2);
});

test("a result is reused for 1.2s, then a recent one answers at once (stale) and the fresh one is pushed", async () => {
  const { bg, net, browser, tick } = setup();
  await bg.getPools(MINT, { addressKind: "mint" });
  const asked = net.calls.length;

  const again = await bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 });
  assert.equal(again.success, true);
  assert.equal(again.data.stale, undefined);
  assert.equal(net.calls.length, asked, "no new requests within 1.2s");

  tick(1300);
  const stale = await bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 });
  assert.equal(stale.data.stale, true, "answered from the 60s cache");
  await until(() => browser.sent.some((s) => s.msg.type === "metagent_pools_enriched"), "the fresh result push");
  const push = browser.sent.find((s) => s.msg.type === "metagent_pools_enriched");
  assert.equal(push.tabId, 7, "pushed only to the asking tab");
  assert.equal(push.msg.data.stale, undefined);
});

test("a failed detail request marks the result partial and isn't kept, so the next poll retries", async () => {
  const { bg, net } = setup({ routes: {
    [`damm-v2.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`]: { status: 503, json: {} },
  } });
  const first = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(first.partial, true);
  assert.ok(!addresses(first).includes(DAMM_UNLABELLED), "an unverified unlabelled pool isn't shown");

  const before = urls(net, `/pools/${DAMM_UNLABELLED}`);
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.ok(urls(net, `/pools/${DAMM_UNLABELLED}`) > before, "asked again");
});

test("a pool the Data API doesn't know is asked again after 15s, not on every poll", async () => {
  const { bg, net, tick } = setup();
  await bg.getPools(MINT, { addressKind: "mint" });
  const dlmmMiss = () => urls(net, `dlmm.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`);
  assert.equal(dlmmMiss(), 1, "the unlabelled pool was asked as DLMM too (and wasn't found)");

  tick(5000);
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, `damm-v2.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`), 2, "found details are refreshed after 4s");
  assert.equal(dlmmMiss(), 1, "the miss is still cached");
  tick(11_000);
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(dlmmMiss(), 2);
});

test("after a service worker restart, the saved caches answer a recent token at once", async () => {
  const first = setup();
  await first.bg.getPools(MINT, { addressKind: "mint" });
  await until(() => first.browser.data.session.metagent_warm_cache, "the session save (~1s)");

  // A new worker with the same storage.session
  const second = setup({ session: first.browser.data.session });
  const reply = await second.bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 });
  assert.equal(reply.data.stale, true);
  assert.deepEqual(addresses(reply.data), addresses(await first.bg.getPools(MINT)));
});

// ── Alerts ──

const watchEntry = (poolType) => ({ mint: MINT, symbol: "TKN", name: "Token", poolType, tabId: 7, addedAt: 0 });
const telegramOn = { metagent_tg_token: "123:TEST", metagent_tg_chat_id: "42", metagent_tg_enabled: true };

test("a scan of a watched token alerts and removes it from the watchlist (Telegram off)", async () => {
  const { bg, browser } = setup({ local: { [WATCHLIST]: [watchEntry("dlmm"), { ...watchEntry("all"), mint: SOL }] } });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 1, "the watchlist update");
  assert.equal(browser.data.local[WATCHLIST][0].mint, SOL, "only the alerted entry leaves");
  const created = browser.sent.filter((s) => s.msg.type === "metagent_pool_created");
  assert.equal(created.length, 2, "every tab hears about it");
  assert.equal(created[0].msg.poolType, "DLMM");
});

test("a watched token whose target type has no pool yet isn't alerted", async () => {
  const { bg, browser } = setup({ local: { [WATCHLIST]: [watchEntry("damm")] }, routes: {
    [`damm-v2.datapi.meteora.ag/pools/${DAMM_UNLABELLED}`]: { status: 404, json: {} },
  } });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(await bg.alertFromPools(data), false);
  assert.equal(browser.data.local[WATCHLIST].length, 1);
});

test("Telegram: the alert names the pool; a failed send keeps the entry, tells its tab, and waits before retrying", async () => {
  let telegramAnswer = { ok: false, description: "Bad Request: chat not found" };
  const { bg, net, browser } = setup({
    local: { [WATCHLIST]: [watchEntry("dlmm")], ...telegramOn },
    routes: { "api.telegram.org": () => ({ json: telegramAnswer }) },
  });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.sent.some((s) => s.msg.type === "metagent_tg_error"), "the error message");

  const error = browser.sent.find((s) => s.msg.type === "metagent_tg_error");
  assert.equal(error.tabId, 7, "only the tab that created the entry");
  assert.equal(error.msg.source, "alert");
  assert.match(error.msg.error, /chat not found \(alert kept, will retry\)/);
  assert.equal(browser.data.local[WATCHLIST].length, 1, "kept");

  const sent = net.calls.find((c) => c.url.includes("api.telegram.org"));
  assert.match(sent.body.text, /^🚨 \$TKN · new DLMM pool · /);
  assert.equal(sent.body.chat_id, "42");

  // Within the retry wait nothing is sent again, even for a fresh result
  telegramAnswer = { ok: true };
  assert.equal(await bg.alertFromPools(data), false);
  assert.equal(urls(net, "api.telegram.org"), 1);
});

test("Telegram: a delivered alert removes the entry", async () => {
  const { bg, browser } = setup({
    local: { [WATCHLIST]: [watchEntry("all")], ...telegramOn },
    routes: { "api.telegram.org": { json: { ok: true } } },
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 0, "the watchlist update");
});

test("the watchlist check scans each watched token (the same alert path as a widget)", async () => {
  const { bg, browser, net } = setup({ local: { [WATCHLIST]: [watchEntry("all")] } });
  await bg.checkWatchlist();
  await until(() => browser.data.local[WATCHLIST].length === 0, "the alert");
  assert.equal(urls(net, "pools?query="), 2, "one Meteora search per type, not a second one of its own");
});

// ── Router (background.js) ──

test("router: checks every input before any request, and replies on the right channel", async () => {
  const { send, net } = setup({ router: true });
  assert.deepEqual(plain(await send({ type: "METAGENT_PING" })), { keptOpen: false, reply: { alive: true } });
  assert.deepEqual(plain(await send({ type: "get_tab_id" })), { keptOpen: false, reply: { tabId: 7 } });
  assert.deepEqual(plain(await send({ type: "unknown" })), { keptOpen: false });
  assert.deepEqual(plain(await send({ type: "constructor" })), { keptOpen: false }, "no inherited names");

  const bad = await send({ type: "METAGENT_FETCH_POOLS", address: "../../etc" });
  assert.equal(bad.reply.success, false);
  // A private key is 64 bytes: never a public address, and never echoed back
  const secret = "4".repeat(88);
  const wallet = await send({ type: "METAGENT_WALLET_BALANCE", wallet: secret, mint: MINT });
  assert.deepEqual(plain(wallet.reply), { success: false, error: "Invalid address" });
  assert.equal((await send({ type: "METAGENT_POOL_INFO", kind: "damm-v1", pool: DLMM_LISTED })).reply.success, false);
  assert.equal(net.calls.length, 0, "nothing was fetched for a rejected request");

  const pools = await send({ action: "METAGENT_FETCH_POOLS", address: MINT, addressKind: "mint" });
  assert.equal(pools.keptOpen, true, "async reply; the older `action` name still works");
  assert.equal(pools.reply.success, true);
  assert.ok(pools.reply.data.allPairs.length > 0);
});

test("router: Quick Fill pool lookup, asked again while a brand-new pool isn't indexed yet", async () => {
  let indexed = false;
  const { send } = setup({ router: true, routes: {
    [`dlmm.datapi.meteora.ag/pools/${DLMM_LISTED}`]: () => (indexed
      ? { json: { address: DLMM_LISTED, token_x: { address: MINT, symbol: "TKN", decimals: 6 }, token_y: { address: SOL, symbol: "SOL", decimals: 9, is_verified: true } } }
      : { status: 404, json: {} }),
  } });
  const ask = () => send({ type: "METAGENT_POOL_INFO", kind: "dlmm", pool: DLMM_LISTED });
  assert.deepEqual(plain((await ask()).reply), { success: false, error: "Pool not found" });
  indexed = true;
  const { reply } = await ask();
  assert.equal(reply.success, true);
  assert.deepEqual(plain(reply.data.tokenY), { mint: SOL, symbol: "SOL", decimals: 9, verified: true });
});

// ── Requests ──

test("fetchJson tells 'not there' from 'we don't know'", async () => {
  const { bg } = setup({ routes: {
    "x.test/found": { json: { a: 1 } },
    "x.test/missing": { status: 404, json: {} },
    "x.test/broken": { status: 500, json: {} },
    "x.test/garbled": { json: undefined },
    "x.test/offline": new TypeError("network down"),
  } });
  const ask = async (path) => {
    const meta = { failed: false };
    const value = await bg.fetchJson(`https://x.test/${path}`, { timeout: 1000, meta });
    return [value, meta.failed];
  };
  assert.deepEqual(await ask("found"), [{ a: 1 }, false]);
  assert.deepEqual(await ask("missing"), [null, false]);
  assert.deepEqual(await ask("broken"), [null, true]);
  assert.deepEqual(await ask("garbled"), [null, true]);
  assert.deepEqual(await ask("offline"), [null, true]);
});

test("a host that answers 429 is paused for its Retry-After; other hosts aren't", async () => {
  const { bg, net, tick } = setup({ routes: {
    "slow.test": { status: 429, json: {}, headers: { "Retry-After": "10" } },
    "fine.test": { json: { ok: 1 } },
  } });
  const meta = { failed: false };
  await bg.fetchJson("https://slow.test/a", { timeout: 1000, meta });
  assert.equal(meta.failed, true);
  await bg.fetchJson("https://slow.test/b", { timeout: 1000 });
  assert.equal(urls(net, "slow.test"), 1, "the paused host isn't asked");
  assert.deepEqual(await bg.fetchJson("https://fine.test/", { timeout: 1000 }), { ok: 1 });
  tick(11_000);
  await bg.fetchJson("https://slow.test/c", { timeout: 1000 });
  assert.equal(urls(net, "slow.test"), 2, "asked again after Retry-After");
});

// ── Caches ──

test("createCache: expiry per value, size cap, shared loads, failed loads keep nothing", async () => {
  let clock = 0;
  const { bg } = loadBackground({ now: () => clock });
  const c = bg.createCache({ ttl: (v) => (v ? 100 : 10), max: 2 });
  c.set("hit", "x");
  c.set("miss", null);
  assert.equal(c.get("miss"), null, "null is a cached value");
  clock = 50;
  assert.equal(c.get("miss"), undefined, "a miss expires sooner");
  assert.equal(c.get("hit"), "x");
  c.set("b", "y");
  c.set("c", "z");
  assert.equal(c.get("hit"), undefined, "the oldest is dropped past `max`");

  let loads = 0;
  const loader = async () => { loads++; return "v"; };
  const [a, b] = await Promise.all([c.load("k", loader), c.load("k", loader)]);
  assert.equal(a, "v");
  assert.equal(b, "v");
  assert.equal(loads, 1, "two callers, one load");

  await assert.rejects(c.load("bad", async () => { throw new Error("down"); }));
  assert.equal(await c.load("bad", async () => "ok"), "ok", "a failed load isn't cached");
});

test("createCache rows survive JSON (storage.session) and share one row per value", () => {
  let clock = 1000;
  const { bg } = loadBackground({ now: () => clock });
  const results = bg.createCache({ ttl: 60_000 });
  const forever = bg.createCache();
  const payload = { pools: [1, 2] };
  results.set("pairAddr", payload);
  results.set("mintAddr", payload);
  results.set("old", { pools: [] });
  forever.set("m1", true);
  forever.set("m2", true);

  assert.equal(results.rows().length, 2, "the payload under two keys is one row");
  assert.equal(results.rows(1).length, 1, "a limit keeps the newest");
  assert.equal(forever.rows().length, 1);

  const saved = JSON.parse(JSON.stringify({ results: results.rows(), forever: forever.rows() }));
  const results2 = bg.createCache({ ttl: 60_000 });
  const forever2 = bg.createCache();
  results2.restore(saved.results);
  forever2.restore(saved.forever);
  assert.equal(results2.get("pairAddr"), results2.get("mintAddr"), "still one shared object");
  assert.equal(forever2.get("m2"), true, "no expiry survives JSON");
  clock += 61_000;
  results2.restore(saved.results);
  const results3 = bg.createCache({ ttl: 60_000 });
  results3.restore(saved.results);
  assert.equal(results3.get("pairAddr"), undefined, "expired rows aren't restored");
});

// ── Reading API answers ──

test("an estimate never guesses the fee tier; fees are estimated only from a known one", () => {
  const { bg } = loadBackground();
  const unknown = bg.estimateMeteoraData({ volume: { h24: 10_000 }, liquidity: { usd: 5000 } }, "DLMM");
  assert.equal(unknown.baseFeePct, null);
  assert.equal(unknown.fee24h, null);
  assert.equal(unknown.feeTvlRatio24h, null);
  assert.equal(unknown.tvl, 5000);
  assert.equal(unknown.isExact, false);

  const known = bg.estimateMeteoraData({ volume: { h24: 10_000 }, liquidity: { usd: 5000 }, _meteoraData: { baseFeePct: 2 } }, "DAMM v2");
  assert.equal(known.fee24h, 200);
  assert.equal(known.feeTvlRatio24h, 4);
  assert.equal(known.isDammV2, true);
});

test("meteoraData reads every Data API pool field once, the same for search results and details", () => {
  const { bg } = loadBackground();
  const d = bg.meteoraData({
    tvl: "1234.5", apr: "3", fees: { "24h": "10" }, fee_tvl_ratio: { "24h": "0.8" }, bin_step: 25,
    pool_config: { base_fee_pct: "0.5" }, token_x: { symbol: "SOL" }, token_y: { symbol: "TKN" },
  }, "DLMM");
  assert.equal(d.tvl, 1234.5);
  assert.equal(d.fee24h, 10);
  assert.equal(d.feeTvlRatio24h, 0.8);
  assert.equal(d.baseFeePct, 0.5);
  assert.equal(d.binStep, 25);
  assert.equal(d.tokenXSymbol, "SOL");
  assert.equal(d.isExact, true);
  assert.equal(bg.meteoraData({}, "DAMM v2").baseFeePct, null, "missing stays null");
});

test("a pair URL resolves to the traded token, not the quote asset", () => {
  const { bg } = loadBackground();
  const solFirst = { pair: { baseToken: { address: SOL }, quoteToken: { address: MINT } } };
  assert.equal(bg.targetMintOfPair(solFirst).mint, MINT);
  assert.equal(bg.targetMintOfPair({ pairs: [{ baseToken: { address: MINT }, quoteToken: { address: SOL } }] }).mint, MINT);
  assert.equal(bg.targetMintOfPair(null).mint, null);
  assert.equal(bg.targetMintOfPair({ pair: { baseToken: { address: "not-an-address" } } }).mint, null);
});
