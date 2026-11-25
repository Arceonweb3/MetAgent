// The background (src/bg/) against fake API answers: scans, caches, the 429 pause, alerts.
// Each test loads its own copy, so no state leaks between tests.
import test from "node:test";
import assert from "node:assert/strict";
import { loadBackground } from "./load.js";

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
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null, headers: init.headers || null });
    const key = Object.keys(routes).find((part) => url.includes(part));
    const route = key ? (typeof routes[key] === "function" ? routes[key](url, init) : routes[key]) : { status: 404, json: {} };
    if (route instanceof Error) throw route;
    if (net.holdDex && url.includes("api.dexscreener.com")) await net.holdDex;
    const { status = 200, json, headers = {} } = route;
    if (url.includes("pools?query=")) net.settledSearches++;
    return { ok: status >= 200 && status < 300, status, headers: { get: (h) => headers[h] ?? null },
      // A fresh copy each time, like a real response (a scan fills in the pair objects it gets)
      json: async () => { if (json === undefined) throw new SyntaxError("not JSON"); return structuredClone(json); } };
  };
  // holdDex: a promise that delays DexScreener's answers until it resolves
  const net = { fetch, calls, holdDex: null, settledSearches: 0 };
  return net;
}

// chrome.* with storage and tab messages; `sent` records every message a tab took.
// `tabs`: { id, active?, lastAccessed?, metagent? }. A MetAgent tab answers like the scanner does
// ({ shown: true }); any other tab rejects, like a tab without a listener.
const DEFAULT_TABS = [{ id: 1, metagent: true }, { id: 2, metagent: true }, { id: 7, metagent: true }];
function fakeBrowser(local = {}, session = {}, sync = {}, tabs = DEFAULT_TABS) {
  const data = { local: structuredClone(local), sync: structuredClone(sync), session };
  const sent = [];
  const area = (name) => ({
    async get(keys) {
      const out = {};
      for (const k of [].concat(keys ?? Object.keys(data[name]))) if (k in data[name]) out[k] = structuredClone(data[name][k]);
      return out;
    },
    async set(obj) { Object.assign(data[name], structuredClone(obj)); },
    async remove(keys) { for (const k of [].concat(keys)) delete data[name][k]; },
  });
  return {
    data, sent,
    api: {
      storage: { local: area("local"), sync: area("sync"), session: area("session") },
      tabs: {
        list: tabs,
        query: async () => tabs.map(({ metagent, ...tab }) => tab),
        sendMessage: async (tabId, msg) => {
          if (!tabs.find((t) => t.id === tabId)?.metagent) throw new Error("Could not establish connection. Receiving end does not exist.");
          sent.push({ tabId, msg });
          return { shown: true };
        },
      },
    },
  };
}

function setup({ local = {}, session = {}, sync = {}, routes = {}, router = false, tabs } = {}) {
  let clock = Date.UTC(2026, 10, 8, 12);
  const net = fakeFetch(routes);
  const browser = fakeBrowser(local, session, sync, tabs);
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
  const data = await bg.getPools(MINT, { addressKind: "mint" });

  assert.deepEqual(addresses(data), [DLMM_SEARCH_ONLY, DLMM_LISTED, DAMM_UNLABELLED].sort(), "Raydium and DAMM v1 are not sent");
  assert.equal(data.partial, false);
  assert.ok(data.seq > 0);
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

  // A mint URL needs no pair lookup, and the Meteora search runs once per type
  assert.equal(urls(net, "/pairs/solana/"), 0);
  assert.equal(urls(net, "pools?query="), 2);
});

test("DAMM v1 never counts toward the price, also when no pool needs enriching", async () => {
  // Every supported Meteora pool is exact from the search, so phase 2 doesn't run. A deep DAMM v1 pool
  // 50% off (too close for the oracle safety net) would otherwise set the benchmark and the market cap.
  const { bg, net } = setup({ routes: { "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [
    dexPair("meteora", ["DLMM"], DLMM_LISTED),
    dexPair("meteora", ["DYN"], DAMM_V1, { priceUsd: "0.0015", priceNative: "0.000015", volume: { h24: 9_000_000 }, liquidity: { usd: 50_000_000 }, marketCap: 1_500_000 }),
  ] } } } });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, `pools/${DAMM_UNLABELLED}`), 0, "no enrich request: every Meteora pool was exact");
  assert.ok(Math.abs(data.benchmarkPrice - 0.001) < 1e-9, `benchmark ${data.benchmarkPrice}`);
  assert.equal(data.marketCap, 1_000_000);
});

test("a new token's first reply is the final result: nothing goes to the tab while data is missing", async () => {
  const { bg, net, browser } = setup();
  let releaseDex;
  net.holdDex = new Promise((resolve) => { releaseDex = resolve; });
  let reply = null;
  const served = bg.servePools(MINT, { addressKind: "mint", fast: true, tabId: 7 }).then((r) => { reply = r; });

  await until(() => net.settledSearches === 2, "the Meteora search answers");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(reply, null, "the skeleton stays up while DexScreener is pending");

  releaseDex();
  await served;
  // Everything arrives together: pools from both sources and the on-chain safety data
  assert.deepEqual(addresses(reply.data), [DLMM_SEARCH_ONLY, DLMM_LISTED, DAMM_UNLABELLED].sort());
  assert.equal(reply.data.rugTelemetry.mintMeta.exists, true);
  assert.equal(browser.sent.length, 0, "no partial pushes");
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

test("the Meteora search answer is reused for 5s, DexScreener is asked every poll", async () => {
  const { bg, net, tick } = setup();
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, "pools?query="), 2);

  tick(1300); // past the 1.2s result cache: a full scan, but the search answers are still fresh
  const second = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, "pools?query="), 2, "no new search within 5s");
  assert.equal(urls(net, "dexscreener.com/latest/dex/tokens/"), 2, "DexScreener is asked again");
  assert.deepEqual(addresses(second), [DLMM_SEARCH_ONLY, DLMM_LISTED, DAMM_UNLABELLED].sort(), "the reused answer gives the same pools");
  assert.equal(second.partial, false);

  tick(3800); // 5.1s after the first search
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, "pools?query="), 4, "searched again once 5s have passed");
});

test("a failed Meteora search isn't kept: the result is partial and the next poll searches again", async () => {
  let down = true;
  const { bg, net, tick } = setup({ routes: {
    "dlmm.datapi.meteora.ag/pools?query=": () => (down ? { status: 503, json: {} } : { json: { data: [] } }),
  } });
  const first = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(first.partial, true);
  assert.equal(urls(net, "dlmm.datapi.meteora.ag/pools?query="), 1);

  down = false;
  tick(1300);
  const second = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, "dlmm.datapi.meteora.ag/pools?query="), 2, "asked again on the next poll");
  assert.equal(second.partial, false);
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
const TG_TOKEN = "123456789:FAKE_test_token_not_a_real_bot_00";
const telegramOn = { metagent_tg_token: TG_TOKEN, metagent_tg_chat_id: "42", metagent_tg_enabled: true };

test("old Telegram settings in browser sync are moved to local storage and deleted from sync", async () => {
  // background.js runs it at start-up (router: true loads it)
  const { browser } = setup({ sync: telegramOn, local: { metagent_tg_chat_id: "99" }, router: true });
  await until(() => Object.keys(browser.data.sync).length === 0, "the sync cleanup");
  assert.equal(browser.data.local.metagent_tg_token, TG_TOKEN, "a token only in sync is kept locally");
  assert.equal(browser.data.local.metagent_tg_chat_id, "99", "local values win");
});

test("a scan of a watched token alerts and removes it from the watchlist (Telegram off)", async () => {
  const { bg, browser } = setup({ local: { [WATCHLIST]: [watchEntry("dlmm"), { ...watchEntry("all"), mint: SOL }] } });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 1, "the watchlist update");
  assert.equal(browser.data.local[WATCHLIST][0].mint, SOL, "only the alerted entry leaves");
  const created = browser.sent.filter((s) => s.msg.type === "metagent_pool_created");
  assert.equal(created.length, 1, "one tab shows it");
  assert.equal(created[0].tabId, 7, "the tab that set the entry, while it is open");
  assert.equal(created[0].msg.poolType, "DLMM");
});

test("the browser alert goes to the tab in use when the entry's tab is gone (or has no MetAgent)", async () => {
  const tabs = [
    { id: 3, lastAccessed: 100, metagent: true },
    { id: 4, active: true, lastAccessed: 50, metagent: false }, // e.g. a page MetAgent doesn't run on
    { id: 5, active: true, lastAccessed: 90, metagent: true },
  ];
  const { bg, browser } = setup({ local: { [WATCHLIST]: [watchEntry("dlmm")] }, tabs });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 0, "the alert");
  assert.deepEqual(browser.sent.filter((s) => s.msg.type === "metagent_pool_created").map((s) => s.tabId), [5]);
});

test("Telegram off and no MetAgent tab open: the alert waits on the watchlist until a tab can show it", async () => {
  const tabs = [{ id: 9, active: true, metagent: false }];
  const { bg, browser } = setup({ local: { [WATCHLIST]: [watchEntry("dlmm")] }, tabs });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(await bg.alertFromPools(data), false, "not delivered");
  assert.equal(browser.data.local[WATCHLIST].length, 1, "kept");

  tabs.push({ id: 10, metagent: true }); // the user opens a trading page
  assert.equal(await bg.alertFromPools(data), true);
  assert.equal(browser.data.local[WATCHLIST].length, 0);
  assert.equal(browser.sent.find((s) => s.msg.type === "metagent_pool_created").tabId, 10);
});

test("Telegram on: a delivered alert leaves the watchlist even with no MetAgent tab open", async () => {
  const { bg, browser } = setup({
    local: { [WATCHLIST]: [watchEntry("dlmm")], ...telegramOn },
    routes: { "api.telegram.org": { json: { ok: true } } },
    tabs: [],
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 0, "the watchlist update");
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
  assert.match(sent.body.text, /^🚨 \[Solana\] \$TKN · new DLMM pool · /);
  assert.equal(sent.body.chat_id, "42");

  // Within the retry wait nothing is sent again, even for a fresh result
  telegramAnswer = { ok: true };
  assert.equal(await bg.alertFromPools(data), false);
  assert.equal(urls(net, "api.telegram.org"), 1);
});

test("Telegram: a failed alert's error reaches an open tab when the entry's tab was closed", async () => {
  const { browser, bg } = setup({
    local: { [WATCHLIST]: [watchEntry("dlmm")], ...telegramOn },
    routes: { "api.telegram.org": { json: { ok: false, description: "Forbidden: bot was blocked by the user" } } },
    tabs: [{ id: 2, active: true, metagent: true }],
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.sent.some((s) => s.msg.type === "metagent_tg_error"), "the error message");
  const errors = browser.sent.filter((s) => s.msg.type === "metagent_tg_error");
  assert.deepEqual(errors.map((s) => s.tabId), [2], "one tab, not lost and not every tab");
});

test("Telegram: a delivered alert removes the entry", async () => {
  const { bg, browser } = setup({
    local: { [WATCHLIST]: [watchEntry("all")], ...telegramOn },
    routes: { "api.telegram.org": { json: { ok: true } } },
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 0, "the watchlist update");
});

test("the watchlist check scans up to 3 watched tokens at a time, each once", async () => {
  const { base58Encode } = setup().M.solana;
  const mints = Array.from({ length: 7 }, (_, i) => base58Encode(new Uint8Array(32).fill(i + 1)));
  const entry = (mint) => ({ mint, symbol: "", name: "", poolType: "all", addedAt: 0 });
  // A duplicate entry and an invalid one are skipped
  const fresh = setup({ local: { [WATCHLIST]: [...mints.map(entry), entry(mints[0]), entry("not-a-mint")] } });

  let release;
  fresh.net.holdDex = new Promise((resolve) => { release = resolve; });
  const tokenLookups = () => new Set(fresh.net.calls.filter((c) => c.url.includes("/latest/dex/tokens/")).map((c) => c.url)).size;
  const done = fresh.bg.checkWatchlist();
  await until(() => tokenLookups() === 3, "three scans started");
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(tokenLookups(), 3, "no fourth scan while three are running");

  release();
  await done;
  assert.equal(tokenLookups(), 7, "every watched token scanned once");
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

  // Messages are routed by `type` only
  const unnamed = await send({ action: "METAGENT_FETCH_POOLS", address: MINT, addressKind: "mint" });
  assert.equal(unnamed.keptOpen, false);
  assert.equal(unnamed.reply, undefined);

  const pools = await send({ type: "METAGENT_FETCH_POOLS", address: MINT, addressKind: "mint" });
  assert.equal(pools.keptOpen, true, "async reply");
  assert.equal(pools.reply.success, true);
  assert.ok(pools.reply.data.allPairs.length > 0);
});

test("router: Quick Fill pool lookup, asked again while a brand-new pool isn't indexed yet", async () => {
  let indexed = false;
  const { send } = setup({ router: true, routes: {
    [`dlmm.datapi.meteora.ag/pools/${DLMM_LISTED}`]: () => (indexed
      ? { json: { address: DLMM_LISTED, token_x: { address: MINT, symbol: "TKN", decimals: 6 }, token_y: { address: SOL, symbol: "SOL", decimals: 9, is_verified: true }, pool_config: { bin_step: 80 } } }
      : { status: 404, json: {} }),
  } });
  const ask = () => send({ type: "METAGENT_POOL_INFO", kind: "dlmm", pool: DLMM_LISTED });
  assert.deepEqual(plain((await ask()).reply), { success: false, error: "Pool not found" });
  indexed = true;
  const { reply } = await ask();
  assert.equal(reply.success, true);
  assert.deepEqual(plain(reply.data.tokenY), { mint: SOL, symbol: "SOL", decimals: 9, verified: true });
  assert.equal(reply.data.binStep, 80, "Quick Fill checks the range against the bin size");
});

// ── Requests ──

test("fetchJson tells 'not there' from 'we don't know'", async () => {
  const { bg } = setup({ routes: {
    "x.test/found": { json: { a: 1 } },
    "x.test/missing": { status: 404, json: {} },
    "x.test/badreq": { status: 400, json: {} },
    "x.test/unauth": { status: 401, json: {} },
    "x.test/waf": { status: 403, json: {} },
    "x.test/timeout": { status: 408, json: {} },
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
  assert.deepEqual(await ask("badreq"), [null, true]);
  assert.deepEqual(await ask("unauth"), [null, true]);
  assert.deepEqual(await ask("waf"), [null, true]);
  assert.deepEqual(await ask("timeout"), [null, true]);
  assert.deepEqual(await ask("broken"), [null, true]);
  assert.deepEqual(await ask("garbled"), [null, true]);
  assert.deepEqual(await ask("offline"), [null, true]);
});

test("a 403 from DexScreener or Meteora marks the scan partial instead of caching 0 pools", async () => {
  const { bg, net } = setup({ routes: {
    "api.dexscreener.com/latest/dex/tokens/": { status: 403, json: {} },
    "dlmm.datapi.meteora.ag/pools?query=": { status: 403, json: {} },
    "damm-v2.datapi.meteora.ag/pools?query=": { status: 403, json: {} },
  } });
  const first = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(first.partial, true);
  assert.equal(first.allPairs.length, 0);
  const callsAfterFirst = net.calls.length;
  // Not cached: a follow-up scan tries the APIs again instead of serving stale 0 pools
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.ok(net.calls.length > callsAfterFirst, "partial 403 result must not be cached");
});

test("Retry-After pause is capped at 120s", async () => {
  const { bg, net, tick } = setup({ routes: {
    "capped.test/a": { status: 429, json: {}, headers: { "Retry-After": "86400" } },
    "capped.test/b": { json: { ok: 1 } },
  } });
  await bg.fetchJson("https://capped.test/a", { timeout: 1000 });
  assert.equal(await bg.fetchJson("https://capped.test/b", { timeout: 1000 }), null);
  tick(121_000);
  assert.deepEqual(await bg.fetchJson("https://capped.test/b", { timeout: 1000 }), { ok: 1 });
  assert.equal(urls(net, "capped.test"), 2);
});

test("an RPC request error is final; a node's own error goes to the backup RPC", async () => {
  const rpcError = (code) => ({ json: { jsonrpc: "2.0", id: 1, error: { code, message: "x" } } });
  // Invalid params (HTTP 200): the backup would refuse the same request
  let t = setup({ routes: { "solana-rpc.publicnode.com": rpcError(-32602), "api.mainnet-beta.solana.com": { json: { result: { ok: 1 } } } } });
  assert.equal(await t.bg.rpcResult("getTransaction", ["sig"]), null);
  assert.equal(urls(t.net, "mainnet-beta"), 0, "not sent again");
  // Unsupported transaction version: the same
  t = setup({ routes: { "solana-rpc.publicnode.com": rpcError(-32015), "api.mainnet-beta.solana.com": { json: { result: { ok: 1 } } } } });
  assert.equal(await t.bg.rpcResult("getTransaction", ["sig"]), null);
  assert.equal(urls(t.net, "mainnet-beta"), 0);
  // The node doesn't have it (history, slot): the backup may
  t = setup({ routes: { "solana-rpc.publicnode.com": rpcError(-32011), "api.mainnet-beta.solana.com": { json: { result: { ok: 1 } } } } });
  assert.deepEqual(plain(await t.bg.rpcResult("getTransaction", ["sig"])), { ok: 1 });
});

test("an RPC that answers 403 is paused like a 429", async () => {
  const { bg, net } = setup({ routes: {
    "solana-rpc.publicnode.com": { status: 403, json: {} },
    "api.mainnet-beta.solana.com": { json: { result: { ok: 1 } } },
  } });
  assert.deepEqual(plain(await bg.rpcResult("getTransaction", ["a"])), { ok: 1 });
  assert.deepEqual(plain(await bg.rpcResult("getTransaction", ["b"])), { ok: 1 });
  assert.equal(urls(net, "publicnode"), 1, "the refusing RPC isn't asked again right away");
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

test("a 429 without Retry-After pauses until X-RateLimit-Reset; rateRoom keeps each host's window", async () => {
  const now = Date.UTC(2026, 10, 8, 12);
  const reset = String(now / 1000 + 5); // unix seconds, like Meteora's data APIs
  const { bg, net, tick } = setup({ routes: {
    "limited.test": { status: 429, json: {}, headers: { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": reset } },
    "counted.test": { json: { ok: 1 }, headers: { "X-RateLimit-Remaining": "42", "X-RateLimit-Reset": reset } },
  } });
  await bg.fetchJson("https://limited.test/a", { timeout: 1000 });
  assert.equal(bg.pausedMs("https://limited.test/"), 5000, "paused until the window resets, not 30s");
  await bg.fetchJson("https://counted.test/a", { timeout: 1000 });
  assert.deepEqual(plain(bg.rateRoom("https://counted.test/b")), { remaining: 42, resetMs: 5000 });
  assert.equal(bg.rateRoom("https://fine.test/"), null, "no headers: unknown");
  tick(6000);
  assert.equal(bg.pausedMs("https://limited.test/"), 0);
  assert.equal(bg.rateRoom("https://counted.test/"), null, "a window that's over says nothing");
  await bg.fetchJson("https://limited.test/b", { timeout: 1000 });
  assert.equal(urls(net, "limited.test"), 2, "asked again after the reset");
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

// ── Bad DexScreener USD prices (METCAT, 4yFh2v…: a METCAT/MET pair at ~4,700x the real price) ──

const METCAT = "4yFh2vMdY99TWv7uEaDBP16Ar3qmNaU4HtMbD6n3FVcg";
const MET = "METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL";
const metcat = { address: METCAT, symbol: "METCAT", name: "METCAT" };
const met = { address: MET, symbol: "MET", name: "Meteora" };
// DexScreener's answer for METCAT on 2026-11-09 (MET was $0.301, METCAT $0.0000176 per Jupiter)
const metcatPairs = (meteoraMet = {}, meteoraSol = {}) => [
  { chainId: "solana", dexId: "raydium", labels: ["CPMM"], pairAddress: "DK24KWogiwJyvFmbnm8VcwxmyDYeegBMnUuDLLtiiW9Y",
    baseToken: metcat, quoteToken: met, priceUsd: "0.08437", priceNative: "0.00005905",
    liquidity: { usd: 73779367.75 }, volume: { h24: 471132.21 }, marketCap: 84379933, fdv: 84379933 },
  { chainId: "solana", dexId: "meteora", labels: ["DYN2"], pairAddress: "CM65CcVq7crCHiZiN7h3GT7vXiAWfjmfgdJSHqhHbUi7",
    baseToken: metcat, quoteToken: met, priceUsd: "0.00001865", priceNative: "0.00005959",
    liquidity: { usd: 56.39 }, volume: { h24: 0.04 }, marketCap: 18658, fdv: 18658, ...meteoraMet },
  { chainId: "solana", dexId: "meteora", labels: ["DLMM"], pairAddress: "Bbby6kxAwzC68DuuLNeb2V83jiSju5bJN1cbFCvWWTn7",
    baseToken: metcat, quoteToken: sol, priceUsd: "0.00001779", priceNative: "0.0000001994",
    liquidity: { usd: 1026.14 }, volume: { h24: 0.32 }, marketCap: 17799, fdv: 17799, ...meteoraSol },
];
const meteoraMetData = { _meteoraData: { quoteMint: MET, quoteUsd: 0.301, tokenOracleUsd: 0.0000176, poolUsdPrice: 0.0000179 } };
const meteoraSolData = { _meteoraData: { quoteMint: SOL, quoteUsd: 89.2, tokenOracleUsd: 0.0000176, poolUsdPrice: 0.0000178 } };
const near = (actual, expected, factor = 1.1) => assert.ok(actual / expected < factor && expected / actual < factor, `${actual} vs ${expected}`);

test("meteoraData keeps the other token's mint and Meteora USD price", () => {
  const M = loadBackground();
  const md = M.bg.meteoraData({
    current_price: 0.0000595, tvl: 56,
    token_x: { address: METCAT, price: 0.0000176 }, token_y: { address: MET, price: 0.301 },
  }, "DAMM v2", METCAT);
  assert.equal(md.quoteMint, MET);
  assert.equal(md.quoteUsd, 0.301);
  near(md.poolUsdPrice, 0.0000179);
});

test("repairQuotePrices rescales a pair priced with a wrong USD price for its quote token", () => {
  const M = loadBackground();
  const pairs = metcatPairs(meteoraMetData, meteoraSolData);
  M.bg.repairQuotePrices(pairs, METCAT);
  const ray = pairs[0];
  assert.equal(ray._priceRepaired, true);
  near(parseFloat(ray.priceUsd), 0.00005905 * 0.301, 1.001);
  near(ray.liquidity.usd, 73779367.75 * (0.00005905 * 0.301) / 0.08437, 1.001);
  near(ray.marketCap, 84379933 * (0.00005905 * 0.301) / 0.08437, 1.001);
  // The Meteora pairs were already right (within 1.5x) and stay untouched
  assert.equal(pairs[1].priceUsd, "0.00001865");
  assert.equal(pairs[1]._priceRepaired, undefined);
  // Running it again changes nothing
  const once = plain(pairs);
  M.bg.repairQuotePrices(pairs, METCAT);
  assert.deepEqual(plain(pairs), once);
});

test("repairQuotePrices leaves pairs alone when the quote token's price is unknown", () => {
  const M = loadBackground();
  const pairs = metcatPairs();
  M.bg.repairQuotePrices(pairs, METCAT);
  assert.equal(pairs[0].priceUsd, "0.08437");
  assert.equal(pairs[0]._priceRepaired, undefined);
});

test("repairQuotePrices checks pairs where the watched token is the quote token", () => {
  const M = loadBackground();
  // MET/METCAT: priceUsd is MET's price, claimed $1,428 instead of $0.301
  const pairs = [
    { chainId: "solana", dexId: "raydium", pairAddress: "DK24KWogiwJyvFmbnm8VcwxmyDYeegBMnUuDLLtiiW9Y",
      baseToken: met, quoteToken: metcat, priceUsd: "1428", priceNative: "16934", liquidity: { usd: 1e6 } },
    { chainId: "solana", dexId: "meteora", pairAddress: "CM65CcVq7crCHiZiN7h3GT7vXiAWfjmfgdJSHqhHbUi7",
      baseToken: metcat, quoteToken: met, priceUsd: "0.0000179", priceNative: "0.0000595", ...meteoraMetData },
  ];
  M.bg.repairQuotePrices(pairs, METCAT);
  near(parseFloat(pairs[0].priceUsd), 0.301, 1.001);
  near(M.tokenUsdPrice(pairs[0], METCAT), 0.301 / 16934, 1.001);
});

test("benchmark of METCAT after repair matches the real price, so its pools show no gap", () => {
  const M = loadBackground();
  const pairs = metcatPairs(meteoraMetData, meteoraSolData);
  M.bg.repairQuotePrices(pairs, METCAT);
  const { benchmarkPrice, marketCap } = M.bg.benchmark(pairs, METCAT);
  near(benchmarkPrice, 0.0000178);
  near(marketCap, 17800, 1.2);
});

test("benchmark falls back to the oracle when a bad price slips through and live pools agree with the oracle", () => {
  const M = loadBackground();
  // No quote prices to repair with, but the oracle and the live pool prices are known
  const md = { _meteoraData: { tokenOracleUsd: 0.0000176, poolUsdPrice: 0.0000179 } };
  const pairs = metcatPairs(md, md);
  M.bg.repairQuotePrices(pairs, METCAT);
  const { benchmarkPrice, marketCap } = M.bg.benchmark(pairs, METCAT);
  assert.equal(benchmarkPrice, 0.0000176);
  assert.ok(marketCap < 100000, `market cap ${marketCap}`);
});

test("benchmark keeps a far-off price when the live pools agree with it, not with the oracle", () => {
  const M = loadBackground();
  const md = { _meteoraData: { tokenOracleUsd: 0.0000176, poolUsdPrice: 0.08 } };
  const { benchmarkPrice } = M.bg.benchmark(metcatPairs(md, md), METCAT);
  assert.equal(benchmarkPrice, 0.08437);
});

test("the widget waits longer for a scan than the slowest scan can take", () => {
  const M = loadBackground();
  const T = M.bg.TIMEOUTS;
  // RPC answers (≤ 350ms hedge + one RPC timeout) overlap the DexScreener lookups, so they add nothing
  assert.ok(M.bg.TIMEOUTS.rpc + 350 < T.dexscreener, "the mint check finishes inside the first lookup");
  const slowest = Math.max(
    T.dexscreener + T.dexscreener + T.poolDetail,                 // lowercased pair URL: pair → mint lookups → details
    T.dexscreener + T.pairRecheck + T.dexscreener + T.poolDetail, // a pair in a token-style URL (safety net)
  );
  assert.ok(slowest < M.SCAN_REPLY_TIMEOUT_MS,
    `slowest scan ${slowest}ms must stay under SCAN_REPLY_TIMEOUT_MS (${M.SCAN_REPLY_TIMEOUT_MS}ms)`);
});

test("FETCH_LP_BINS refuses positions it can't check, before any request", async () => {
  const { M, send, net } = setup({ router: true });
  const type = M.MSG.FETCH_LP_BINS;
  const good = { address: "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u", pool: "7qZPiJ2Lvwh9DV9gUBH2EwConBE3RUrAvGRjpN8vTjtT", lowerBinId: 1, upperBinId: 2 };
  const bad = [[], [{ ...good, pool: "not-a-key" }], [{ ...good, lowerBinId: 1.5 }], [{ ...good, upperBinId: 0 }],
    [{ ...good, upperBinId: 1 + M.bg.LP_BINS_MAX_WIDTH }], Array.from({ length: 21 }, () => good)];
  for (const positions of bad) {
    assert.deepEqual(structuredClone((await send({ type, positions })).reply), { success: false, error: "Invalid positions" });
  }
  assert.equal(net.calls.length, 0);
});

// ── Alerts to Telegram and Discord ──

const DC_TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.GfakeX.fake_discord_token_not_a_real_bot_00";
const discordOn = {
  metagent_dc_token: DC_TOKEN,
  metagent_dc_user_id: "123456789012345678",
  metagent_dc_enabled: true,
  metagent_dc_identified: [DC_TOKEN.split(".")[0]], // logged in before: no Gateway in the test
};
const DC_CHANNEL = "111111111111111111";

test("Telegram and Discord: one fails, the entry stays, and the retry goes only to the channel that failed", async () => {
  let discordAnswer = { status: 500, json: { message: "Internal Server Error", code: 0 } };
  const { bg, net, browser, tick } = setup({
    local: { [WATCHLIST]: [watchEntry("dlmm")], ...telegramOn, ...discordOn },
    routes: {
      "api.telegram.org": { json: { ok: true } },
      "discord.com/api/v10/users/@me/channels": { json: { id: DC_CHANNEL, type: 1 } },
      [`discord.com/api/v10/channels/${DC_CHANNEL}/messages`]: () => discordAnswer,
    },
  });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.sent.some((s) => s.msg.type === "metagent_dc_error"), "the Discord error");

  const error = browser.sent.find((s) => s.msg.type === "metagent_dc_error");
  assert.equal(error.tabId, 7);
  assert.equal(error.msg.source, "alert");
  assert.match(error.msg.error, /Internal Server Error \(alert kept, will retry\)/);
  assert.equal(browser.sent.some((s) => s.msg.type === "metagent_pool_created"), false, "no browser alert yet");
  await until(() => browser.data.local[WATCHLIST][0]?.sent, "the delivered channel recorded");
  assert.deepEqual(browser.data.local[WATCHLIST][0].sent, ["telegram"]);
  assert.equal(urls(net, "api.telegram.org"), 1);
  const discordMessage = net.calls.find((c) => c.url.endsWith("/messages"));
  assert.equal(discordMessage.headers.Authorization, `Bot ${DC_TOKEN}`);
  assert.match(discordMessage.body.content, /^🚨 \[Solana\] \$TKN · new DLMM pool · /);
  assert.deepEqual(discordMessage.body.allowed_mentions, { parse: [] });

  // After the retry wait: only Discord is sent again, then the entry goes and the browser alert shows
  discordAnswer = { json: { id: "222222222222222222" } };
  tick(60 * 1000);
  assert.equal(await bg.alertFromPools(data), true);
  assert.equal(urls(net, "api.telegram.org"), 1, "Telegram isn't sent twice");
  assert.equal(net.calls.filter((c) => c.url.endsWith("/messages")).length, 2);
  assert.equal(browser.data.local[WATCHLIST].length, 0);
  assert.ok(browser.sent.some((s) => s.msg.type === "metagent_pool_created"));
});

test("Discord with a malformed user ID isn't a channel: nothing is sent to Discord", async () => {
  const { bg, net, browser } = setup({
    local: { [WATCHLIST]: [watchEntry("dlmm")], ...discordOn, metagent_dc_user_id: "@me" },
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 0, "the browser-only alert");
  assert.equal(urls(net, "discord.com"), 0);
});

test("TEST_DISCORD refuses malformed credentials before any request and answers the tab that asked", async () => {
  const { send, net, browser } = setup({ router: true });
  await send({ type: "metagent_test_discord", dcToken: "not a token", dcUserId: "123456789012345678" });
  await send({ type: "metagent_test_discord", dcToken: DC_TOKEN, dcUserId: "12" });
  await until(() => browser.sent.filter((s) => s.msg.type === "metagent_dc_error").length === 2, "two answers");
  assert.deepEqual(browser.sent.map((s) => [s.tabId, s.msg.error]), [
    [7, "That isn't a Discord bot token"],
    [7, "The user ID is 17–20 digits"],
  ]);
  assert.equal(urls(net, "discord.com"), 0);
});

test("isTelegramBotToken and isTelegramChatId validate credential shapes strictly", () => {
  const M = loadBackground();
  assert.equal(M.isTelegramBotToken(TG_TOKEN), true);
  for (const bad of ["", "123:TEST", "not-a-token", "123:abc/../../sendMessage", "abc:1234567890123456789012345"]) {
    assert.equal(M.isTelegramBotToken(bad), false, bad);
  }
  for (const good of ["42", "-1001234567890", "@my_channel_123"]) {
    assert.equal(M.isTelegramChatId(good), true, good);
  }
  for (const bad of ["", "abc def", "@ab", "@bad-dash", "123abc"]) {
    assert.equal(M.isTelegramChatId(bad), false, bad);
  }
});

test("TEST_TELEGRAM refuses malformed credentials before any request and answers the tab that asked", async () => {
  const { M, send, net, browser } = setup({ router: true });
  await send({ type: M.MSG.TEST_TELEGRAM, tgToken: "123:short", tgChat: "42" });
  await send({ type: M.MSG.TEST_TELEGRAM, tgToken: TG_TOKEN, tgChat: "not a chat" });
  await until(() => browser.sent.filter((s) => s.msg.type === M.MSG.TG_ERROR).length === 2, "two answers");
  assert.deepEqual(browser.sent.map((s) => [s.tabId, s.msg.error]), [
    [7, "That isn't a Telegram bot token"],
    [7, "Check the chat ID (a number or @channel)"],
  ]);
  assert.equal(urls(net, "api.telegram.org"), 0);
});

test("Telegram with a malformed stored token isn't treated as a channel: nothing is sent to Telegram", async () => {
  const { bg, net, browser } = setup({
    local: { [WATCHLIST]: [watchEntry("dlmm")], metagent_tg_token: "123:bad/path", metagent_tg_chat_id: "42", metagent_tg_enabled: true },
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 0, "the browser-only alert");
  assert.equal(urls(net, "api.telegram.org"), 0);
});

test("Token-2022 transferFeeConfig fetches getEpochInfo lazily, caches it, and distinguishes active vs historical fees", async () => {
  // Normal SPL mint: never asks for getEpochInfo
  const plainSetup = setup();
  await plainSetup.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(plainSetup.net.calls.filter((c) => c.body?.method === "getEpochInfo").length, 0);

  const mintValue = {
    owner: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    data: {
      parsed: {
        type: "mint",
        info: {
          freezeAuthority: null,
          mintAuthority: null,
          extensions: [{
            extension: "transferFeeConfig",
            state: {
              olderTransferFee: { epoch: 700, transferFeeBasisPoints: 5000 },
              newerTransferFee: { epoch: 702, transferFeeBasisPoints: 0 },
            },
          }],
        },
      },
    },
  };

  const rpcRoute = (epoch) => (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.method === "getEpochInfo") {
      return { json: { result: { epoch, slotIndex: 1000, slotsInEpoch: 432000 } } };
    }
    return { json: { result: { value: mintValue } } };
  };

  // Active 50% honeypot scheduling 0% for epoch 702 while cluster is at epoch 700
  const active = setup({ routes: { "solana-rpc.publicnode.com": rpcRoute(700) } });
  const r1 = await active.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(r1.rugTelemetry.mintMeta.transferFeePct, 50);
  assert.equal(r1.rugTelemetry.mintMeta.pendingTransferFeePct, 0);
  assert.equal(r1.rugTelemetry.mintMeta.pendingTransferFeeEpoch, 702);
  assert.equal(active.net.calls.filter((c) => c.body?.method === "getEpochInfo").length, 1);

  // Second Token-2022 mint reuses the cached epoch instead of issuing another getEpochInfo
  const MINT2 = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const r2 = await active.bg.getPools(MINT2, { addressKind: "mint" });
  assert.equal(r2.rugTelemetry.mintMeta.transferFeePct, 50);
  assert.equal(active.net.calls.filter((c) => c.body?.method === "getEpochInfo").length, 1);

  // Once cluster reaches epoch 702, olderTransferFee is historical -> 0%, no pending change
  const settled = setup({ routes: { "solana-rpc.publicnode.com": rpcRoute(702) } });
  const r3 = await settled.bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(r3.rugTelemetry.mintMeta.transferFeePct, 0);
  assert.equal(r3.rugTelemetry.mintMeta.pendingTransferFeePct, null);
});

test("concurrent watchlist alert deliveries serialize storage writes without resurrecting removed mints", async () => {
  const MINT_A = MINT;
  const MINT_B = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const { bg, browser } = setup({
    local: {
      [WATCHLIST]: [
        { mint: MINT_A, symbol: "AAA", poolType: "dlmm", tabId: 7 },
        { mint: MINT_B, symbol: "BBB", poolType: "dlmm", tabId: 7 },
      ],
    },
  });
  // Make storage.local.get yield a macrotask so unserialized concurrent reads overlap deterministically
  const origGet = browser.api.storage.local.get;
  browser.api.storage.local.get = (keys) => new Promise((r) => setTimeout(() => r(origGet(keys)), 10));

  const payloadFor = (mint, poolAddr) => ({
    tokenMint: mint,
    allPairs: [{
      chainId: "solana",
      dexId: "meteora",
      pairAddress: poolAddr,
      labels: ["DLMM"],
      baseToken: { address: mint, symbol: "TKN" },
      quoteToken: { address: SOL, symbol: "SOL" },
      _meteoraData: { isExact: true, binStep: 80, baseFeePct: 1 },
    }],
  });

  const [a, b] = await Promise.all([
    bg.alertFromPools(payloadFor(MINT_A, DLMM_LISTED)),
    bg.alertFromPools(payloadFor(MINT_B, DLMM_SEARCH_ONLY)),
  ]);
  assert.equal(a, true);
  assert.equal(b, true);
  assert.deepEqual(browser.data.local[WATCHLIST], []);
});

test("rugSignals ignores null and empty-string holder counts instead of coercing them to 0", () => {
  const { bg } = setup();
  const s = bg.rugSignals(MINT, [
    { token_x: { address: MINT, holders: null }, token_y: { address: SOL } },
    { token_x: { address: MINT, holders: "" }, token_y: { address: SOL } },
  ], [], []);
  assert.equal(s.holders, null);
});

test("createCache.rows() keeps independent TTLs for keys storing identical primitive values", () => {
  let now = 1000;
  const M = loadBackground({ now: () => now });
  const c = M.bg.createCache({ ttl: (v) => (v === true ? 500 : 1000) });
  c.set("a", true);
  now += 200;
  c.set("b", true);
  const rows = c.rows();
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0][2], rows[1][2]);
});

// ── EVM / Delta pool pipeline & router allowlist ──

const EVM_TOK = "0x1234567890abcdef1234567890abcdef12345678";
const EVM_V3_PAIR = "0x2222222222222222222222222222222222222222";
const EVM_V4_ID = "0x" + "aa".repeat(32);
const BASE_WETH = "0x4200000000000000000000000000000000000006";
const makeWord = (n) => BigInt(n).toString(16).padStart(64, "0");

function buildDeltaMcResult() {
  const r0 = makeWord(1) + makeWord(64) + makeWord(32) + makeWord(3000);
  const r1 = makeWord(1) + makeWord(64) + makeWord(32) + makeWord(60);
  const s0Body = makeWord(1000000n) + makeWord(0n) + makeWord(0n) + makeWord(10000n);
  const r2 = makeWord(1) + makeWord(64) + makeWord(128) + s0Body;
  return "0x" + makeWord(32) + makeWord(3) + makeWord(96) + makeWord(96 + 128) + makeWord(96 + 256) + r0 + r1 + r2;
}

test("EVM getPools resolves DexScreener + GoPlus + Multicall3 V3 & V4 fees without touching Delta servers", async () => {
  const { bg, net } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": {
        json: {
          pairs: [
            {
              chainId: "base", dexId: "uniswap", labels: ["v3"], pairAddress: EVM_V3_PAIR,
              baseToken: { address: EVM_TOK, symbol: "BTK", name: "Base Token" },
              quoteToken: { address: BASE_WETH, symbol: "WETH" },
              priceUsd: "2.50", volume: { h24: 200_000 }, liquidity: { usd: 80_000 }, fdv: 2_500_000,
              pairCreatedAt: Date.now() - 5 * 3600_000,
            },
            {
              chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: EVM_V4_ID,
              baseToken: { address: EVM_TOK, symbol: "BTK", name: "Base Token" },
              quoteToken: { address: BASE_WETH, symbol: "WETH" },
              priceUsd: "2.51", volume: { h24: 150_000 }, liquidity: { usd: 60_000 },
            },
          ],
        },
      },
      "api.gopluslabs.io/api/v1/token_security/8453": {
        json: {
          code: 1,
          result: {
            [EVM_TOK.toLowerCase()]: {
              is_honeypot: "0", buy_tax: "0", sell_tax: "0", is_open_source: "1", holder_count: "420",
            },
          },
        },
      },
      "base-rpc.publicnode.com": { json: { jsonrpc: "2.0", id: 1, result: buildDeltaMcResult() } },
    },
  });

  const payload = await bg.getPools(EVM_TOK, { chain: "base", addressKind: "token" });
  assert.equal(payload.chain, "base");
  assert.equal(payload.tokenAddress, EVM_TOK);
  assert.equal(payload.tokenSymbol, "BTK");
  assert.equal(payload.allPairs.length, 2);

  const v3 = payload.allPairs.find((p) => p.pairAddress === EVM_V3_PAIR);
  const v4 = payload.allPairs.find((p) => p.pairAddress === EVM_V4_ID);
  assert.equal(v3._deltaData.feeTierPct, 0.3);
  assert.equal(v3._deltaData.tickSpacing, 60);
  assert.equal(v3._deltaData.fee24h, 600);
  assert.equal(v4._deltaData.feeTierPct, 1);
  assert.equal(v4._deltaData.fee24h, 1500);
  assert.equal(payload.rugTelemetry.holders, 420);
  assert.equal(net.calls.some((c) => c.url.includes("deltaliquidity.app")), false, "never calls Delta servers");
});

test("evmRpc and evmCall fall through to fallback RPC when primary returns JSON-RPC -32602", async () => {
  const { bg, net } = setup({
    routes: {
      "base-rpc.publicnode.com": { json: { jsonrpc: "2.0", id: 1, error: { code: -32602, message: "block range too wide" } } },
      "mainnet.base.org": { json: { jsonrpc: "2.0", id: 1, result: "0x01" } },
    },
  });
  const logs = await bg.evmRpc("base", "eth_getLogs", [{}]);
  assert.equal(logs, "0x01");
  const called = await bg.evmCall("base", EVM_TOK, "0x06fdde03");
  assert.equal(called, "0x01");
  assert.equal(net.calls.some((c) => c.url.includes("mainnet.base.org")), true);
});

test("FETCH_POOLS router rejects unsupported chains, invalid addresses, and disabled chains before fetching", async () => {
  const { M, send, net } = setup({
    router: true,
    local: { metagent_enabled_chains: { solana: true, robinhood: true, base: false, bsc: true, arc: true, elysium: true } },
  });

  const disabled = await send({ type: M.MSG.FETCH_POOLS, address: EVM_TOK, chain: "base" });
  assert.deepEqual(plain(disabled.reply), { success: false, error: "Chain disabled" });

  const unsupported = await send({ type: M.MSG.FETCH_POOLS, address: EVM_TOK, chain: "ethereum" });
  assert.equal(unsupported.keptOpen, false);
  assert.deepEqual(plain(unsupported.reply), { success: false, error: "Unsupported chain" });

  const badSol = await send({ type: M.MSG.FETCH_POOLS, address: EVM_TOK, chain: "solana" });
  assert.equal(badSol.keptOpen, false);
  assert.deepEqual(plain(badSol.reply), { success: false, error: "Invalid token address" });

  const badEvm = await send({ type: M.MSG.FETCH_POOLS, address: MINT, chain: "robinhood" });
  assert.equal(badEvm.keptOpen, false);
  assert.deepEqual(plain(badEvm.reply), { success: false, error: "Invalid token address" });

  assert.equal(net.calls.length, 0, "no outbound fetches on rejected router calls");
});

test("EVM GoPlus 2022 on Elysium falls back to on-chain RPC security audit", async () => {
  const WHYPE = "0xba876237b0f021a6c6d852d6c26e107997cc5e81";
  const s0Body = makeWord(1000000n) + makeWord(0n) + makeWord(0n) + makeWord(10000n);
  const elyMcHex = "0x" + makeWord(32) + makeWord(1) + makeWord(32) + makeWord(1) + makeWord(64) + makeWord(128) + s0Body;
  const emptyMc = "0x" + makeWord(32) + makeWord(3) + makeWord(96) + makeWord(192) + makeWord(288)
    + (makeWord(0) + makeWord(64) + makeWord(0)).repeat(3);

  const { bg } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": {
        json: {
          pairs: [{
            chainId: "elysium", dexId: "uniswap", labels: ["v4"], pairAddress: EVM_V4_ID,
            baseToken: { address: EVM_TOK, symbol: "ELYT", name: "Elysium Token" },
            quoteToken: { address: WHYPE, symbol: "WHYPE" },
            priceUsd: "2.0", volume: { h24: 80_000 }, liquidity: { usd: 40_000 },
          }],
        },
      },
      "api.gopluslabs.io/api/v1/token_security/99901": {
        json: { code: 2022, message: "The main chain is not supported", result: null },
      },
      "rpc.elysium.kinetiq.xyz": (_url, init) => {
        const body = JSON.parse(init.body);
        if (body.method === "eth_getCode") return { json: { jsonrpc: "2.0", id: 1, result: "0x60806040" } };
        if (body.method === "eth_getStorageAt") return { json: { jsonrpc: "2.0", id: 1, result: "0x" + "0".repeat(64) } };
        if (body.params?.[0]?.data?.includes("c815641c")) return { json: { jsonrpc: "2.0", id: 1, result: elyMcHex } };
        return { json: { jsonrpc: "2.0", id: 1, result: emptyMc } };
      },
    },
  });

  const ely = await bg.getPools(EVM_TOK, { chain: "elysium", addressKind: "token" });
  assert.equal(ely.chain, "elysium");
  assert.equal(ely.allPairs.length, 1);
  assert.equal(ely.allPairs[0]._deltaData.feeTierPct, 1);
  assert.equal(ely.rugTelemetry.security.source, "onchain-fallback");
  assert.equal(ely.rugTelemetry.security.chainUnsupported, true);
  assert.equal(ely.rugTelemetry.security.checked, true);
});

test("multi-chain watchlist: checkWatchlist alerts Base EVM token, skips disabled chains and keeps paused entries", async () => {
  const WETH_BASE = "0x4200000000000000000000000000000000000006";
  const s0Body = makeWord(1000000n) + makeWord(0n) + makeWord(0n) + makeWord(10000n);
  const mcHex = "0x" + makeWord(32) + makeWord(1) + makeWord(32) + makeWord(1) + makeWord(64) + makeWord(128) + s0Body;

  const { bg, browser, net } = setup({
    local: {
      metagent_enabled_chains: { solana: false, base: true, bsc: false, robinhood: true, arc: true, elysium: true },
      [WATCHLIST]: [
        { mint: MINT, symbol: "SOLT", name: "Sol Token", poolType: "all", tabId: 7, addedAt: 1 },
        { chain: "base", address: EVM_TOK, symbol: "BASET", name: "Base Token", poolType: "v4", tabId: 7, addedAt: 2 },
        { chain: "bsc", address: EVM_TOK, symbol: "BSCT", name: "Bsc Token", poolType: "v4", tabId: 7, addedAt: 3 },
      ],
      ...telegramOn,
    },
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": (url) => {
        if (url.toLowerCase().includes(EVM_TOK)) {
          return {
            json: {
              pairs: [{
                chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: EVM_V4_ID,
                baseToken: { address: EVM_TOK, symbol: "BASET", name: "Base Token" },
                quoteToken: { address: WETH_BASE, symbol: "WETH" },
                priceUsd: "1.5", volume: { h24: 50_000 }, liquidity: { usd: 80_000 },
              }],
            },
          };
        }
        return { json: { pairs: [] } };
      },
      "api.gopluslabs.io/api/v1/token_security/8453": {
        json: { code: 1, result: { [EVM_TOK]: { is_honeypot: "0", buy_tax: "0", sell_tax: "0", is_open_source: "1", holder_count: "400" } } },
      },
      "base-rpc.publicnode.com": { json: { jsonrpc: "2.0", id: 1, result: mcHex } },
      "api.telegram.org": { json: { ok: true } },
    },
  });

  await bg.checkWatchlist();
  await until(() => browser.data.local[WATCHLIST].length === 2, "Base entry alerted and removed");

  // Solana and BSC entries stayed paused in storage, untouched
  const remaining = browser.data.local[WATCHLIST];
  assert.equal(remaining.length, 2);
  assert.ok(remaining.some((e) => (e.address || e.mint) === MINT), "disabled Solana entry kept");
  assert.ok(remaining.some((e) => e.chain === "bsc" && e.address === EVM_TOK), "disabled BSC entry kept");
  assert.equal(urls(net, "dlmm.datapi.meteora.ag"), 0, "disabled Solana chain was not scanned");

  // Telegram alert sent for Base with Open on Delta button and zero referral params
  const tgCall = net.calls.find((c) => c.url.includes("api.telegram.org"));
  assert.ok(tgCall, "Telegram alert sent");
  assert.match(tgCall.body.text, /^🚨 \[Base\] \$BASET · new Uniswap V4 pool · /);
  assert.equal(tgCall.body.reply_markup.inline_keyboard[0][0].text, "Open on Delta");
  assert.ok(!tgCall.body.reply_markup.inline_keyboard[0][0].url.includes("referral"));

  // Browser alert carries chain + address
  const created = browser.sent.find((s) => s.msg.type === "metagent_pool_created");
  assert.equal(created.msg.chain, "base");
  assert.equal(created.msg.address, EVM_TOK);
  assert.equal(created.msg.poolType, "Uniswap V4");
});

test("router: EVM WALLET_BALANCE and TOKEN_META validate addresses, respect allowlist, and read via Multicall3", async () => {
  const WALLET_EVM = "0x1111111111111111111111111111111111111111";
  // Multicall3 return for [balanceOf = 500_000_000 (6 dec), decimals = 6]
  const balRet = makeWord(500_000_000n);
  const decRet = makeWord(6n);
  // ABI-encoded string "TKN"
  const symRet = makeWord(32) + makeWord(3) + Buffer.from("TKN").toString("hex").padEnd(64, "0");
  const packMc = (items) => {
    const headSize = items.length * 32;
    let body = "";
    const offsets = [];
    let cur = headSize;
    for (const data of items) {
      offsets.push(cur);
      const byteLen = data.length / 2;
      const entry = makeWord(1) + makeWord(64) + makeWord(byteLen) + data;
      body += entry;
      cur += entry.length / 2;
    }
    return "0x" + makeWord(32) + makeWord(items.length) + offsets.map((o) => makeWord(o)).join("") + body;
  };
  const balMc = packMc([balRet, decRet]);
  const metaMc = packMc([symRet, decRet]);

  const { M, send, net } = setup({
    router: true,
    local: { metagent_enabled_chains: { solana: true, base: true, bsc: false, robinhood: true, arc: true, elysium: true } },
    routes: {
      "base-rpc.publicnode.com": (_url, init) => {
        const body = JSON.parse(init.body);
        if (body.method === "eth_getBalance") return { json: { jsonrpc: "2.0", id: 1, result: "0xde0b6b3a7640000" } }; // 1 ETH
        const data = body.params?.[0]?.data || "";
        return { json: { jsonrpc: "2.0", id: 1, result: data.includes("70a08231") ? balMc : metaMc } };
      },
    },
  });

  // Invalid EVM private key rejected synchronously without network requests
  const badKey = await send({ type: M.MSG.WALLET_BALANCE, chain: "base", wallet: "0x" + "ab".repeat(32), token: EVM_TOK });
  assert.equal(badKey.keptOpen, false);
  assert.equal(badKey.reply.success, false);
  const badMeta = await send({ type: M.MSG.TOKEN_META, chain: "base", token: "not-hex" });
  assert.equal(badMeta.keptOpen, false);
  assert.equal(badMeta.reply.success, false);
  assert.equal(net.calls.length, 0);

  // Disabled chain blocked
  const disabled = await send({ type: M.MSG.WALLET_BALANCE, chain: "bsc", wallet: WALLET_EVM, token: EVM_TOK });
  assert.deepEqual(plain(disabled.reply), { success: false, error: "Chain disabled" });

  // Native ETH balance
  const nativeBal = await send({ type: M.MSG.WALLET_BALANCE, chain: "base", wallet: WALLET_EVM, token: "0x0000000000000000000000000000000000000000" });
  assert.deepEqual(plain(nativeBal.reply), { success: true, raw: "1000000000000000000", decimals: 18 });

  // ERC-20 balance
  const ercBal = await send({ type: M.MSG.WALLET_BALANCE, chain: "base", wallet: WALLET_EVM, token: EVM_TOK });
  assert.deepEqual(plain(ercBal.reply), { success: true, raw: "500000000", decimals: 6 });

  // Token metadata (symbol + decimals)
  const meta = await send({ type: M.MSG.TOKEN_META, chain: "base", token: EVM_TOK });
  assert.deepEqual(plain(meta.reply), { success: true, data: { address: EVM_TOK, symbol: "TKN", decimals: 6 } });
});

test("evmWalletBalance decodes minimal-length eth_getBalance hex quantities for native gas tokens", async () => {
  const WALLET_EVM = "0xcae9a05eb7d57a862bf408258e044a413267f53d";
  const responses = ["0x5ce3a0808833294", "0x0"];
  const { bg } = setup({
    routes: {
      "base-rpc.publicnode.com": () => ({ json: { jsonrpc: "2.0", id: 1, result: responses.shift() } }),
    },
  });
  const bal = await bg.evmWalletBalance("base", WALLET_EVM, "0x0000000000000000000000000000000000000000");
  assert.deepEqual(plain(bal), { raw: "418335621569000084", decimals: 18 });
  const zero = await bg.evmWalletBalance("base", WALLET_EVM, null);
  assert.deepEqual(plain(zero), { raw: "0", decimals: 18 });
});

test("discoverOnChainPools finds pre-DexScreener V4 pools, prices quote-only wrapped native, and clones cached results", async () => {
  const NEW_TOK = "0x2222222222222222222222222222222222222222";
  const WETH_RH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
  const USDG_RH = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
  const evm = loadBackground().evm || (await import("../src/shared/evm.js"));
  const targetV4 = evm.computeV4PoolId(NEW_TOK, evm.ZERO_ADDRESS, 10000, 200);
  const v4Slot0Hex = "0x" + makeWord(1n << 96n) + makeWord(0) + makeWord(0) + makeWord(10000);
  const symHex = "0x" + makeWord(32) + makeWord(4) + "4e455754".padEnd(64, "0"); // "NEWT"
  const packMc = (items) => {
    const encoded = items.map(({ ok, data }) => {
      const hex = (data || "").replace(/^0x/, "");
      const byteLen = hex.length / 2;
      const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64, "0");
      return makeWord(ok ? 1 : 0) + makeWord(64) + makeWord(byteLen) + padded;
    });
    let off = items.length * 32;
    const offsets = [];
    for (const c of encoded) {
      offsets.push(makeWord(off));
      off += c.length / 2;
    }
    return "0x" + makeWord(32) + makeWord(items.length) + offsets.join("") + encoded.join("");
  };

  const { bg } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": {
        json: {
          pairs: [{
            chainId: "robinhood",
            baseToken: { address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", symbol: "ALT" },
            quoteToken: { address: WETH_RH, symbol: "WETH" },
            priceUsd: "2.50",
            priceNative: "0.001", // implies WETH = $2500 via quote-only fallback
            liquidity: { usd: 1_000_000 },
          }],
        },
      },
      "rpc.mainnet.chain.robinhood.com": (_url, init) => {
        const data = JSON.parse(init.body).params[0].data.toLowerCase();
        if (data.includes("c815641c")) {
          const calls = [];
          // The V3 factory probes come first: Robinhood's 2 non-native trusted quotes x every fee
          // tier in V3_PROBE_FEES (src/bg/pools/delta.js: 100, 200, 500, 3000, 10000). All miss.
          const V3_PROBE_FEE_COUNT = 5;
          for (let i = 0; i < 2 * V3_PROBE_FEE_COUNT; i++) calls.push({ ok: true, data: "0x" + "0".repeat(64) });
          const v4Quotes = [evm.ZERO_ADDRESS, USDG_RH];
          const tiers = [[500, 10], [3000, 60], [10000, 200], [20000, 200], [30000, 200], [40000, 200], [50000, 200], [100000, 200]];
          for (const q of v4Quotes) {
            for (const [f, ts] of tiers) {
              const k = evm.computeV4PoolId(NEW_TOK, q, f, ts);
              calls.push({ ok: true, data: k.poolId === targetV4.poolId ? v4Slot0Hex : "0x" + "0".repeat(256) });
            }
          }
          return { json: { jsonrpc: "2.0", id: 1, result: packMc(calls) } };
        }
        return {
          json: {
            jsonrpc: "2.0", id: 1,
            result: packMc([
              { ok: true, data: symHex },
              { ok: true, data: symHex },
              { ok: true, data: "0x" + makeWord(18) },
              { ok: true, data: "0x" + makeWord(5_000_000n) },
            ]),
          },
        };
      },
    },
  });

  const found = await bg.discoverOnChainPools(NEW_TOK, "robinhood", []);
  assert.equal(found.length, 1);
  assert.equal(found[0].pairAddress, targetV4.poolId);
  assert.equal(found[0].awaitingDexListing, true);
  assert.equal(found[0]._deltaData.verifiedType, "Uniswap V4");
  assert.equal(found[0]._deltaData.feeTierPct, 1);
  assert.equal(found[0]._deltaData.tickSpacing, 200);
  assert.equal(found[0]._deltaData.onChainLiquidity, true);
  assert.equal(Number(found[0].priceUsd), 2500);

  // Cache returns cloned entries so caller mutations never corrupt subsequent reads
  found[0].priceUsd = "999999";
  found[0]._deltaData.feeTierPct = 99;
  const cached = await bg.discoverOnChainPools(NEW_TOK, "robinhood", []);
  assert.notEqual(cached[0].priceUsd, "999999");
  assert.notEqual(cached[0]._deltaData.feeTierPct, 99);
});

test("dropRpcOrigin strips Origin on background requests for Solana mainnet-beta and all EVM RPC hosts", async () => {
  const rules = [];
  const M = loadBackground({
    extApi: {
      declarativeNetRequest: {
        updateSessionRules: async (arg) => { rules.push(arg); },
      },
    },
  });
  const ok = await M.bg.dropRpcOrigin();
  assert.equal(ok, true);
  assert.equal(rules.length, 1);
  const added = rules[0].addRules[0];
  assert.deepEqual(plain(added.condition.tabIds), [-1]);
  assert.deepEqual(plain(added.action.requestHeaders), [{ header: "origin", operation: "remove" }]);
  const domains = new Set(added.condition.requestDomains);
  for (const expected of [
    "api.mainnet-beta.solana.com",
    "rpc.mainnet.chain.robinhood.com",
    "base-rpc.publicnode.com",
    "mainnet.base.org",
    "bsc-rpc.publicnode.com",
    "bsc-dataseed.bnbchain.org",
    "rpc.mainnet.arc.io",
    "rpc.drpc.mainnet.arc.io",
    "rpc.blockdaemon.mainnet.arc.io",
    "rpc.elysium.kinetiq.xyz",
  ]) {
    assert.ok(domains.has(expected), `missing DNR domain: ${expected}`);
  }
});

test("EVM Multicall3 failure marks payload partial (uncached), retries on next poll, and keeps last-known fee tiers across TTL expiry", async () => {
  let rpcDown = true;
  let rpcCalls = 0;
  const basePairs = [
    {
      chainId: "base", dexId: "uniswap", labels: ["v3"], pairAddress: EVM_V3_PAIR,
      baseToken: { address: EVM_TOK, symbol: "BTK", name: "Base Token" },
      quoteToken: { address: BASE_WETH, symbol: "WETH" },
      priceUsd: "2.50", volume: { h24: 200_000 }, liquidity: { usd: 80_000 }, fdv: 2_500_000,
    },
    {
      chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: EVM_V4_ID,
      baseToken: { address: EVM_TOK, symbol: "BTK", name: "Base Token" },
      quoteToken: { address: BASE_WETH, symbol: "WETH" },
      priceUsd: "2.51", volume: { h24: 150_000 }, liquidity: { usd: 60_000 },
    },
  ];
  const rpcRoute = () => {
    rpcCalls++;
    return rpcDown
      ? { status: 503, json: {} }
      : { json: { jsonrpc: "2.0", id: 1, result: buildDeltaMcResult() } };
  };
  const { bg, tick } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: basePairs } },
      "api.gopluslabs.io/api/v1/token_security/8453": {
        json: { code: 1, result: { [EVM_TOK.toLowerCase()]: { is_honeypot: "0", buy_tax: "0", sell_tax: "0", is_open_source: "1", holder_count: "420" } } },
      },
      "base-rpc.publicnode.com": rpcRoute,
      "mainnet.base.org": rpcRoute,
    },
  });

  // 1. Initial scan while RPC is down: partial=true so it is NOT cached in justSettled/recentResults
  const first = await bg.getPools(EVM_TOK, { chain: "base", addressKind: "token" });
  assert.equal(first.partial, true);
  assert.equal(first.allPairs.find((p) => p.pairAddress === EVM_V4_ID)._deltaData.feeTierPct, null);
  assert.equal(first.allPairs.find((p) => p.pairAddress === EVM_V4_ID)._deltaData.feeTvlRatio24h, null);

  // 2. Immediate retry (within 1.2s) hits RPC again because partial wasn't cached, and recovers Fees/TVL
  rpcDown = false;
  const second = await bg.getPools(EVM_TOK, { chain: "base", addressKind: "token" });
  assert.equal(second.partial, false);
  const v4Ok = second.allPairs.find((p) => p.pairAddress === EVM_V4_ID);
  assert.equal(v4Ok._deltaData.feeTierPct, 1);
  assert.equal(v4Ok._deltaData.feeTvlRatio24h, 2.5);

  // 3. After 30s (within the 2-minute V4 cache TTL), live poll needs zero new RPC calls
  const callsAfterOk = rpcCalls;
  tick(30_000);
  const cachedV4 = await bg.getPools(EVM_TOK, { chain: "base", addressKind: "token" });
  assert.equal(cachedV4.partial, false);
  assert.equal(rpcCalls, callsAfterOk, "V4 fee stays cached past old 15s TTL");
  assert.equal(cachedV4.allPairs.find((p) => p.pairAddress === EVM_V4_ID)._deltaData.feeTvlRatio24h, 2.5);

  // 4. After 2 minutes (past V4 cache TTL) with RPC failing again: partial=true, yet last-known fee & Fees/TVL stay intact
  tick(2 * 60_000 + 1000);
  rpcDown = true;
  const degraded = await bg.getPools(EVM_TOK, { chain: "base", addressKind: "token" });
  assert.equal(degraded.partial, true);
  const v4Kept = degraded.allPairs.find((p) => p.pairAddress === EVM_V4_ID);
  assert.equal(v4Kept._deltaData.feeTierPct, 1, "last-known feeTierPct preserved during RPC blip");
  assert.equal(v4Kept._deltaData.feeTvlRatio24h, 2.5, "Fees/TVL stays computed during RPC blip");
});

test("EVM pool fee Multicall3 fires in parallel without waiting for a slow GoPlus response", async () => {
  let releaseGoPlus;
  let mcStartedBeforeGoPlusDone = false;
  const goPlusGate = new Promise((resolve) => { releaseGoPlus = resolve; });
  const { bg } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": {
        json: {
          pairs: [{
            chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: EVM_V4_ID,
            baseToken: { address: EVM_TOK, symbol: "BTK", name: "Base Token" },
            quoteToken: { address: BASE_WETH, symbol: "WETH" },
            priceUsd: "2.51", volume: { h24: 150_000 }, liquidity: { usd: 60_000 },
          }],
        },
      },
      "api.gopluslabs.io/api/v1/token_security/8453": () => goPlusGate.then(() => ({
        json: { code: 1, result: { [EVM_TOK.toLowerCase()]: { is_honeypot: "0", buy_tax: "0", sell_tax: "0", is_open_source: "1", holder_count: "420" } } },
      })),
      "base-rpc.publicnode.com": () => {
        mcStartedBeforeGoPlusDone = true;
        const s0Body = makeWord(1000000n) + makeWord(0n) + makeWord(0n) + makeWord(10000n);
        const mcHex = "0x" + makeWord(32) + makeWord(1) + makeWord(32) + makeWord(1) + makeWord(64) + makeWord(128) + s0Body;
        return { json: { jsonrpc: "2.0", id: 1, result: mcHex } };
      },
    },
  });

  const scanPromise = bg.getPools(EVM_TOK, { chain: "base", addressKind: "token" });
  await until(() => mcStartedBeforeGoPlusDone, "Multicall3 started while GoPlus is still pending");
  releaseGoPlus();
  const payload = await scanPromise;
  assert.equal(payload.partial, false);
  assert.equal(payload.allPairs[0]._deltaData.feeTierPct, 1);
  assert.equal(payload.allPairs[0]._deltaData.feeTvlRatio24h, 2.5);
});

test("EVM getPools resolves exact Uniswap V4 tickSpacing via keccak256 PoolId match (incl. native ETH reported as WETH)", async () => {
  const evm = await import("../src/shared/evm.js");
  const realNativeV4 = evm.computeV4PoolId(EVM_TOK, evm.ZERO_ADDRESS, 10000, 200).poolId;
  const hookedV4 = evm.computeV4PoolId(EVM_TOK, BASE_WETH, 3000, 60, "0x1111111111111111111111111111111111111111").poolId;
  const s0Native = makeWord(1000000n) + makeWord(0n) + makeWord(0n) + makeWord(10000n);
  const s0Hooked = makeWord(1000000n) + makeWord(0n) + makeWord(0n) + makeWord(3000n);
  const r0 = makeWord(1) + makeWord(64) + makeWord(128) + s0Native;
  const r1 = makeWord(1) + makeWord(64) + makeWord(128) + s0Hooked;
  const mcHex = "0x" + makeWord(32) + makeWord(2) + makeWord(64) + makeWord(64 + 224) + r0 + r1;

  const { bg } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": {
        json: {
          pairs: [
            {
              chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: realNativeV4,
              baseToken: { address: EVM_TOK, symbol: "BTK", name: "Base Token" },
              quoteToken: { address: BASE_WETH, symbol: "WETH" },
              priceUsd: "2.50", volume: { h24: 150_000 }, liquidity: { usd: 60_000 },
            },
            {
              chainId: "base", dexId: "uniswap", labels: ["v4"], pairAddress: hookedV4,
              baseToken: { address: EVM_TOK, symbol: "BTK", name: "Base Token" },
              quoteToken: { address: BASE_WETH, symbol: "WETH" },
              priceUsd: "2.50", volume: { h24: 100_000 }, liquidity: { usd: 50_000 },
            },
          ],
        },
      },
      "api.gopluslabs.io/api/v1/token_security/8453": {
        json: { code: 1, result: { [EVM_TOK.toLowerCase()]: { is_honeypot: "0", buy_tax: "0", sell_tax: "0", is_open_source: "1", holder_count: "420" } } },
      },
      "base-rpc.publicnode.com": { json: { jsonrpc: "2.0", id: 1, result: mcHex } },
    },
  });

  const payload = await bg.getPools(EVM_TOK, { chain: "base", addressKind: "token" });
  const nativePool = payload.allPairs.find((p) => p.pairAddress === realNativeV4);
  const hookedPool = payload.allPairs.find((p) => p.pairAddress === hookedV4);
  assert.equal(nativePool._deltaData.feeTierPct, 1);
  assert.equal(nativePool._deltaData.tickSpacing, 200, "hookless native ETH V4 pool resolves exact tickSpacing=200");
  assert.equal(hookedPool._deltaData.feeTierPct, 0.3);
  assert.equal(hookedPool._deltaData.tickSpacing, null, "hooked V4 pool stays null instead of guessing");
});

test("EVM tokenSecurity refreshes low GoPlus holder counts after 45s, passes buys24h, and skips GoPlus for unresolved failed pair lookups", async () => {
  const WBNB = "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c";
  let gpHolders = "6";
  let gpCalls = 0;
  let dexDown = false;
  const s0Body = makeWord(1000000n) + makeWord(0n) + makeWord(0n) + makeWord(10000n);
  const mcHex = "0x" + makeWord(32) + makeWord(1) + makeWord(32) + makeWord(1) + makeWord(64) + makeWord(128) + s0Body;

  const { bg, tick } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": () => (dexDown
        ? { status: 503, json: {} }
        : {
            json: {
              pairs: [{
                chainId: "bsc", dexId: "uniswap", labels: ["v4"], pairAddress: EVM_V4_ID,
                baseToken: { address: EVM_TOK, symbol: "BNBT", name: "BNB Token" },
                quoteToken: { address: WBNB, symbol: "WBNB" },
                priceUsd: "1.0", volume: { h24: 100_000 }, liquidity: { usd: 50_000 },
                txns: { h24: { buys: 320, sells: 210 } },
              }],
            },
          }),
      "api.dexscreener.com/latest/dex/pairs/": () => (dexDown ? { status: 503, json: {} } : { status: 404, json: {} }),
      "api.gopluslabs.io/api/v1/token_security/56": () => {
        gpCalls++;
        return {
          json: {
            code: 1,
            result: {
              [EVM_TOK.toLowerCase()]: {
                is_honeypot: "0", buy_tax: "0", sell_tax: "0", is_open_source: "1", holder_count: gpHolders,
              },
            },
          },
        };
      },
      "bsc-rpc.publicnode.com": { json: { jsonrpc: "2.0", id: 1, result: mcHex } },
    },
  });

  // 1. Initial scan gets GoPlus holder_count="6" and sums DexScreener buys24h=320
  const first = await bg.getPools(EVM_TOK, { chain: "bsc", addressKind: "token" });
  assert.equal(first.rugTelemetry.holders, 6);
  assert.equal(first.rugTelemetry.buys24h, 320);
  assert.equal(gpCalls, 1);

  // 2. After 46s (< old 5m TTL), GoPlus is re-queried because holderCount < 200 and picks up 450 holders
  gpHolders = "450";
  tick(46_000);
  const refreshed = await bg.getPools(EVM_TOK, { chain: "bsc", addressKind: "token" });
  assert.equal(gpCalls, 2);
  assert.equal(refreshed.rugTelemetry.holders, 450);

  // 3. Unresolved ambiguous address when DexScreener fails must NOT query GoPlus
  dexDown = true;
  const UNRESOLVED_PAIR = "0x9999999999999999999999999999999999999999";
  const failed = await bg.getPools(UNRESOLVED_PAIR, { chain: "bsc", addressKind: "unknown" });
  assert.equal(failed.partial, true);
  assert.equal(gpCalls, 2, "must not pass an unresolved pair address to GoPlus when DexScreener failed");
});
