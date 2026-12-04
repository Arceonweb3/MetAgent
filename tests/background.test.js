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
  await until(() => first.browser.data.session.metagent_warm_cache && first.browser.data.session.metagent_recent_results, "the session saves (~1s)");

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
  assert.match(sent.body.text, /^🚨 \$TKN · new DLMM pool · /);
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
  // A lookup tries CoinGecko first; the DexScreener fallback gets the rest of the same budget (≥ 2500ms)
  assert.ok(T.coingecko + 2500 <= T.pairRecheck, "CoinGecko and its fallback fit inside one lookup's budget");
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
    [{ ...good, upperBinId: 1 + M.LP_BINS_MAX_WIDTH }], Array.from({ length: 21 }, () => good)];
  for (const positions of bad) {
    assert.deepEqual(structuredClone((await send({ type, positions })).reply), { success: false, error: "Invalid positions" });
  }
  assert.equal(net.calls.length, 0);
});

test("FETCH_LP_PLAN refuses a bad pool or type before any request, and lists what failed", async () => {
  const { M, send, net } = setup({ router: true, routes: {
    [`dlmm.datapi.meteora.ag/pools/${DLMM_LISTED}`]: { json: { address: DLMM_LISTED, current_price: 0.5,
      token_x: { address: MINT, symbol: "TKN", decimals: 6 }, token_y: { address: SOL, symbol: "SOL", decimals: 9 },
      pool_config: { bin_step: 80, base_fee_pct: 0.2 } } },
  } });
  const type = M.MSG.FETCH_LP_PLAN;
  for (const msg of [{ kind: "dlmm", pool: "not-a-key" }, { kind: "damm-v1", pool: DLMM_LISTED }, { pool: DLMM_LISTED }]) {
    assert.deepEqual(plain((await send({ type, ...msg })).reply), { success: false, error: "Invalid pool" });
  }
  assert.equal(net.calls.length, 0, "nothing was fetched for a rejected request");
  M.bg.rpc = async () => null; // RPC down
  const { keptOpen, reply } = await send({ type, kind: "dlmm", pool: DLMM_LISTED });
  assert.equal(keptOpen, true);
  assert.equal(reply.success, true);
  assert.deepEqual([reply.data.type, reply.data.binStep, reply.data.baseFeePct, reply.data.price], ["DLMM", 80, 0.2, 0.5]);
  assert.deepEqual(plain(reply.data.missing), ["hour", "day", "trades", "bins"], "CoinGecko and RPC failed; Meteora answered");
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
  assert.match(discordMessage.body.content, /^🚨 \$TKN · new DLMM pool · /);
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

test("TEST_DISCORD refuses malformed credentials before any request and replies directly", async () => {
  const { send, net, browser } = setup({ router: true });
  const r1 = await send({ type: "metagent_test_discord", dcToken: "not a token", dcUserId: "123456789012345678" });
  const r2 = await send({ type: "metagent_test_discord", dcToken: DC_TOKEN, dcUserId: "12" });
  assert.deepEqual(plain(r1.reply), { ok: false, error: "That isn't a Discord bot token" });
  assert.deepEqual(plain(r2.reply), { ok: false, error: "The user ID is 17–20 digits" });
  assert.equal(browser.sent.length, 0, "replies directly on ask(), no tab push");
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

test("TEST_TELEGRAM refuses malformed credentials before any request and replies directly", async () => {
  const { M, send, net, browser } = setup({ router: true });
  const r1 = await send({ type: M.MSG.TEST_TELEGRAM, tgToken: "123:short", tgChat: "42" });
  const r2 = await send({ type: M.MSG.TEST_TELEGRAM, tgToken: TG_TOKEN, tgChat: "not a chat" });
  assert.deepEqual(plain(r1.reply), { ok: false, error: "That isn't a Telegram bot token" });
  assert.deepEqual(plain(r2.reply), { ok: false, error: "Check the chat ID (a number or @channel)" });
  assert.equal(browser.sent.length, 0, "replies directly on ask(), no tab push");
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

test("each pool preserves isBlacklisted without escalating to a token-level rug blacklist flag", async () => {
  const { bg } = setup({
    routes: {
      "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [
        { address: DLMM_LISTED, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" },
          pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 }, is_blacklisted: true,
          token_x: { address: MINT, symbol: "TKN", price: 0.001, holders: 1200, market_cap: 1_000_000 },
          token_y: { address: SOL, symbol: "SOL", price: 100 } },
        { address: DLMM_SEARCH_ONLY, current_price: 100000, tvl: "5", fees: { "24h": "0" },
          pool_config: { bin_step: 100, base_fee_pct: 2 }, volume: { "24h": 0 }, is_blacklisted: false,
          token_x: { address: SOL, symbol: "SOL", price: 100 },
          token_y: { address: MINT, symbol: "TKN", price: 0.001 } },
      ] } },
    },
  });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(data.rugTelemetry.isBlacklistedPool, undefined, "blacklist stays pool-level, not token-level");
  const byAddr = Object.fromEntries(Array.from(data.allPairs, (p) => [p.pairAddress, p]));
  assert.equal(byAddr[DLMM_LISTED]._meteoraData.isBlacklisted, true);
  assert.equal(byAddr[DLMM_SEARCH_ONLY]._meteoraData.isBlacklisted, false);
});

test("Telegram sends HTML parse_mode and retries once as plain text on entity parse errors", async () => {
  let attempt = 0;
  const { bg, net, browser } = setup({
    local: { [WATCHLIST]: [{ ...watchEntry("dlmm"), symbol: "A\\_<B>&" }], ...telegramOn },
    routes: {
      "api.telegram.org": () => {
        attempt++;
        if (attempt === 1) return { status: 400, json: { ok: false, description: "Bad Request: can't parse entities: Unsupported start tag" } };
        return { json: { ok: true } };
      },
    },
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.local[WATCHLIST].length === 0, "watchlist removed after plain-text retry");
  const tgCalls = net.calls.filter((c) => c.url.includes("api.telegram.org"));
  assert.equal(tgCalls.length, 2);
  assert.equal(tgCalls[0].body.parse_mode, "HTML");
  assert.ok(tgCalls[0].body.text.includes("&lt;B&gt;&amp;"));
  assert.equal(tgCalls[1].body.parse_mode, undefined, "retry sends plain text with no parse_mode");
  assert.ok(tgCalls[1].body.text.includes("<B>&"));
  assert.ok(!tgCalls[1].body.text.includes("<code>"));
});

test("a pool address matching Meteora search query is not mistaken for a mint or stored in knownMints", async () => {
  const POOL_ADDR = DLMM_LISTED;
  const { bg, net } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": (url) => (
        url.endsWith(`/${POOL_ADDR}`)
          ? { json: { pairs: [] } }
          : { json: { pairs: [dexPair("meteora", ["DLMM"], POOL_ADDR)] } }
      ),
      [`api.dexscreener.com/latest/dex/pairs/solana/${POOL_ADDR}`]: { json: {
        pair: dexPair("meteora", ["DLMM"], POOL_ADDR),
      } },
      "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [
        { address: POOL_ADDR, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" },
          pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 },
          token_x: { address: MINT, symbol: "TKN", price: 0.001, holders: 1200, market_cap: 1_000_000 },
          token_y: { address: SOL, symbol: "SOL", price: 100 } },
      ] } },
      // RPC returns a non-mint (DLMM program account) for POOL_ADDR, and a real mint for MINT
      "solana-rpc.publicnode.com": (_url, init) => {
        const target = JSON.parse(init.body)?.params?.[0];
        if (target === POOL_ADDR) {
          return { json: { result: { value: { owner: "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", data: ["", "base64"] } } } };
        }
        return { json: { result: { value: {
          owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, decimals: 6, supply: "1" } } },
        } } } };
      },
    },
  });

  // Even on an ambiguous URL (or /token/-style URL), POOL_ADDR resolves to MINT via pair lookup
  const data = await bg.getPools(POOL_ADDR, { addressKind: "unknown" });
  assert.equal(data.tokenMint, MINT);
  assert.ok(addresses(data).includes(POOL_ADDR));
  assert.equal(urls(net, `/pairs/solana/${POOL_ADDR}`), 1);
});

test("sendToTab never broadcasts on null tabId, and sendToWatchTab skips tabs without an id", async () => {
  const { bg, browser } = setup({ tabs: [{ id: 1, metagent: true }, { id: 2, metagent: true }] });
  bg.sendToTab(null, { type: "SHOULD_NOT_BROADCAST" });
  bg.sendToTab(undefined, { type: "SHOULD_NOT_BROADCAST" });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(browser.sent.length, 0, "null/undefined tabId must never broadcast");

  browser.api.tabs.query = async () => [{ id: undefined }, { id: 1, active: true }];
  const shownIn = await bg.sendToWatchTab(999, { type: "TEST_WATCH" });
  assert.equal(shownIn, 1);
  assert.equal(browser.sent.length, 1);
});

test("repairQuotePrices rescales volume.h24 alongside price, liquidity, marketCap and fdv", () => {
  const { bg } = setup();
  const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const p = {
    baseToken: { address: MINT, symbol: "TKN" },
    quoteToken: { address: USDC, symbol: "USDC" },
    priceUsd: "100",       // 100x too high (implied quote price $100 instead of $1)
    priceNative: "1",
    liquidity: { usd: 500_000 },
    volume: { h24: 1_000_000 },
    marketCap: 10_000_000,
    fdv: 10_000_000,
  };
  bg.repairQuotePrices([p], MINT);
  assert.equal(p._priceRepaired, true);
  assert.ok(Math.abs(Number(p.priceUsd) - 1) < 1e-9);
  assert.ok(Math.abs(p.liquidity.usd - 5000) < 1e-6);
  assert.ok(Math.abs(p.volume.h24 - 10_000) < 1e-6);
  assert.ok(Math.abs(p.marketCap - 100_000) < 1e-6);
});

test("searchPairs keeps missing fee24h as null instead of coercing to 0", () => {
  const { bg } = setup();
  const out = bg.searchPairs({
    data: [{
      address: DLMM_LISTED,
      tvl: "1000",
      fees: {},
      pool_config: { bin_step: 80, base_fee_pct: 1 },
      token_x: { address: MINT, symbol: "TKN" },
      token_y: { address: SOL, symbol: "SOL" },
    }],
  }, "DLMM", MINT);
  assert.equal(out.length, 1);
  assert.equal(out[0].pair._meteoraData.fee24h, null);
});

test("postJson rejects on timeout AbortError during res.json() instead of returning null", async () => {
  const fetch = async (_url, init) => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: () => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        reject(err);
      });
    }),
  });
  const bg = loadBackground({ fetch }).bg;
  await assert.rejects(
    bg.postJson("https://api.telegram.org/bot123:abc/sendMessage", { a: 1 }, { timeout: 25 }),
    (err) => err?.name === "AbortError"
  );
});

test("unlabelled low-volume Meteora pools beyond top 6 are still verified instead of blindly rejected", async () => {
  // 6 high-volume labelled DLMM pools + 1 low-volume unlabelled DAMM v2 pool (7th by volume)
  const sixLabelled = Array.from({ length: 6 }, (_, i) =>
    dexPair("meteora", ["DLMM"], `${i + 1}1111111111111111111111111111111111111111111`.slice(0, 44), { volume: { h24: 100_000 - i * 1000 } })
  );
  const { bg } = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [
        ...sixLabelled,
        dexPair("meteora", [], DAMM_UNLABELLED, { volume: { h24: 10 }, liquidity: { usd: 500 } }),
      ] } },
      "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [] } },
    },
  });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.ok(addresses(data).includes(DAMM_UNLABELLED), "7th low-volume unlabelled pool was verified and kept");
});

test("FETCH_TOKEN_META resolves symbol/name without triggering watchlist alerts", async () => {
  const { M, send, browser } = setup({
    router: true,
    local: { [WATCHLIST]: [{ mint: MINT, symbol: "", name: "", poolType: "all", tabId: 7, addedAt: 0 }] },
  });
  const { reply } = await send({ type: M.MSG.FETCH_TOKEN_META, mint: MINT });
  assert.equal(reply.success, true);
  assert.equal(reply.tokenSymbol, "TKN");
  assert.equal(reply.tokenName, "Token");
  assert.equal(reply.failed, false);
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(browser.sent.filter((s) => s.msg.type === M.MSG.POOL_CREATED).length, 0, "metadata backfill must never trigger alerts");
  assert.equal(browser.data.local[WATCHLIST].length, 1, "watchlist entry remains untouched");
});

test("payload seq stays monotonic across SW restarts even if the system clock steps backward", async () => {
  const first = setup();
  const p1 = await first.bg.getPools(MINT, { addressKind: "mint" });
  await until(() => first.browser.data.session.metagent_warm_cache, "session warm cache saved");

  // Second SW starts with the saved session cache, but its clock stepped back by 1 hour
  const second = setup({ session: first.browser.data.session });
  second.tick(-3600_000);
  const p2 = await second.bg.getPools(MINT, { addressKind: "mint" });
  assert.ok(p2.seq > p1.seq, `expected seq ${p2.seq} > ${p1.seq} despite backward clock step`);
});

test("createCache uses LRU eviction and restore() never evicts newer in-memory entries", () => {
  const { bg, tick } = setup();
  const c = bg.createCache({ ttl: 10_000, max: 2 });
  c.set("a", 1);
  c.set("b", 2);
  // Touch "a" so "b" becomes least-recently-used
  assert.equal(c.get("a"), 1);
  c.set("c", 3);
  assert.equal(c.get("a"), 1, "recently read entry stays cached");
  assert.equal(c.get("b"), undefined, "least-recently-used entry evicted");
  assert.equal(c.get("c"), 3);

  // Restore older rows into a full cache: fresh in-memory entries must win
  const now = Date.now();
  c.restore([[["old1"], 100, now + 5000], [["old2"], 200, now + 5000]]);
  assert.equal(c.get("a"), 1, "fresh in-memory entry preserved after restore");
  assert.equal(c.get("c"), 3, "fresh in-memory entry preserved after restore");
  assert.equal(c.get("old1"), undefined, "older restored row does not evict newer entry");
  assert.equal(c.get("old2"), undefined, "older restored row does not evict newer entry");

  // Lazy expiry: expired entries are cleared once capacity is reached
  tick(11_000);
  c.set("d", 4);
  assert.equal(c.get("d"), 4);
  assert.equal(c.rows().length, 1);
});

test("repeat live polls of a cached token do not re-serialize metagent_warm_cache or recentResults every 1.5s", async () => {
  const { bg, browser, tick } = setup();
  let sessionWrites = 0;
  const origSet = browser.api.storage.session.set;
  browser.api.storage.session.set = async (obj) => {
    sessionWrites++;
    return origSet(obj);
  };
  await bg.getPools(MINT, { addressKind: "mint" });
  await until(() => browser.data.session.metagent_warm_cache && browser.data.session.metagent_recent_results, "initial mirrors saved");
  assert.equal(browser.data.session.metagent_warm_cache.results, undefined, "recentResults is separated from warmCache");
  const writesAfterFirst = sessionWrites;

  // Simulate 3 live polls 1.5s apart (4.5s total, well below the 15s recentResults mirror interval)
  for (let i = 0; i < 3; i++) {
    tick(1500);
    await bg.getPools(MINT, { addressKind: "mint" });
  }
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(sessionWrites, writesAfterFirst, "no extra storage.session writes during 1.5s repeat polling");
});

test("unknown pair URL aborts wasted Meteora pair search once DexScreener resolves the mint", async () => {
  const POOL_ADDR = DLMM_LISTED;
  let pairSearchAborted = false;
  let pairSearchSeen = false;
  const ok = (json) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => structuredClone(json) });
  const fetch = async (url, init = {}) => {
    if (url.includes(`pools?query=${POOL_ADDR}`)) {
      pairSearchSeen = true;
      return await new Promise((_resolve, reject) => {
        const onAbort = () => {
          pairSearchAborted = true;
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        };
        if (init.signal?.aborted) onAbort();
        else init.signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
    if (url.includes(`/latest/dex/tokens/${POOL_ADDR}`)) return ok({ pairs: [] });
    if (url.includes(`/latest/dex/pairs/solana/${POOL_ADDR}`)) return ok({ pair: dexPair("meteora", ["DLMM"], POOL_ADDR) });
    if (url.includes(`/latest/dex/tokens/${MINT}`)) return ok({ pairs: [dexPair("meteora", ["DLMM"], POOL_ADDR)] });
    if (url.includes(`dlmm.datapi.meteora.ag/pools?query=${MINT}`)) {
      return ok({ data: [{
        address: POOL_ADDR, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" },
        pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 },
        token_x: { address: MINT, symbol: "TKN", price: 0.001, decimals: 6 },
        token_y: { address: SOL, symbol: "SOL", price: 100, decimals: 9 },
      }] });
    }
    if (url.includes(`damm-v2.datapi.meteora.ag/pools?query=${MINT}`)) return ok({ data: [] });
    if (url.includes("solana-rpc.publicnode.com")) {
      return ok({ result: { value: {
        owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, decimals: 6, supply: "1" } } },
      } } });
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  const bg = loadBackground({ fetch }).bg;
  const data = await bg.getPools(POOL_ADDR, { addressKind: "unknown" });
  assert.equal(data.tokenMint, MINT);
  assert.equal(pairSearchSeen, true);
  assert.equal(pairSearchAborted, true, "wasted Meteora search for the pair address was aborted");
  assert.ok(addresses(data).includes(POOL_ADDR));
});

test("scanning a pair address shares justSettled cache with the resolved token mint", async () => {
  const POOL_ADDR = DLMM_LISTED;
  const { bg, net } = setup({
    routes: {
      [`api.dexscreener.com/latest/dex/pairs/solana/${POOL_ADDR}`]: { json: {
        pair: dexPair("meteora", ["DLMM"], POOL_ADDR),
      } },
    },
  });
  const first = await bg.getPools(POOL_ADDR, { addressKind: "pair" });
  assert.equal(first.tokenMint, MINT);
  const callsAfterPair = net.calls.length;
  const second = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(second.tokenMint, MINT);
  assert.equal(net.calls.length, callsAfterPair, "second tab scanning the mint reuses justSettled from the pair scan");
});

test("scanForWatchlist queries only the watched pool type and skips RPC when no pools exist", async () => {
  const empty = setup({
    routes: {
      "api.dexscreener.com/latest/dex/tokens/": { json: { pairs: [] } },
      "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [] } },
      "damm-v2.datapi.meteora.ag/pools?query=": { json: { data: [] } },
    },
  });
  const miss = await empty.bg.scanForWatchlist(MINT, "dlmm");
  assert.equal(miss, null, "no candidate pool -> early null return");
  assert.equal(urls(empty.net, "dlmm.datapi.meteora.ag"), 1);
  assert.equal(urls(empty.net, "damm-v2.datapi.meteora.ag"), 0, "single-target watchlist skips the other Meteora API");
  assert.equal(urls(empty.net, "solana-rpc.publicnode.com"), 0, "skips RPC mint check when no candidate pools exist");

  // Once a matching pool appears, RPC mint security runs and the pool is returned
  const hit = setup();
  const found = await hit.bg.scanForWatchlist(MINT, "dlmm");
  assert.ok(addresses(found).includes(DLMM_LISTED));
  assert.equal(urls(hit.net, "damm-v2.datapi.meteora.ag/pools?query="), 0);
  assert.equal(urls(hit.net, "solana-rpc.publicnode.com"), 1);
});

test("quickFillPoolInfo reuses pool token metadata cached by a scanner search without extra HTTP calls", async () => {
  const { bg, net } = setup({
    routes: {
      "dlmm.datapi.meteora.ag/pools?query=": { json: { data: [{
        address: DLMM_LISTED, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" },
        pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 },
        token_x: { address: MINT, symbol: "TKN", price: 0.001, decimals: 6, is_verified: true },
        token_y: { address: SOL, symbol: "SOL", price: 100, decimals: 9, is_verified: true },
      }] } },
    },
  });
  await bg.getPools(MINT, { addressKind: "mint" });
  const callsBefore = net.calls.length;
  const info = await bg.quickFillPoolInfo("dlmm", DLMM_LISTED);
  assert.equal(net.calls.length, callsBefore, "Quick Fill reuses scanner-populated immutable pool tokens");
  assert.equal(info.tokenX.mint, MINT);
  assert.equal(info.tokenX.decimals, 6);
  assert.equal(info.tokenY.decimals, 9);
  assert.equal(info.binStep, 80);
});

// ── CoinGecko through the proxy (src/bg/coingecko.js) ──

const PROXY = "metagent-proxy.metagent.workers.dev";
const cgToken = (address, symbol, name) => ({ id: `solana_${address}`, type: "token", attributes: { address, symbol, name } });
const cgPool = (address, dex, extra = {}) => ({
  id: `solana_${address}`, type: "pool",
  attributes: {
    address, base_token_price_usd: "0.001", base_token_price_quote_token: "0.00001",
    volume_usd: { h24: "5000" }, reserve_in_usd: "20000", price_change_percentage: { h24: "2.5" },
    market_cap_usd: "1000000", fdv_usd: "1200000", pool_created_at: "2026-11-01T00:00:00Z", ...extra,
  },
  relationships: {
    base_token: { data: { id: `solana_${MINT}`, type: "token" } },
    quote_token: { data: { id: `solana_${SOL}`, type: "token" } },
    dex: { data: { id: dex, type: "dex" } },
  },
});
const cgPoolsAnswer = { data: [
  cgPool(DLMM_LISTED, "meteora"),
  cgPool(RAYDIUM, "raydium", { volume_usd: { h24: "90000" }, reserve_in_usd: "50000" }),
  cgPool(DAMM_UNLABELLED, "meteora-damm-v2", { volume_usd: { h24: "3000" }, reserve_in_usd: "1000" }),
], included: [cgToken(MINT, "TKN", "Token"), cgToken(SOL, "SOL", "Wrapped SOL")] };
const cgRoutes = (extra = {}) => ({
  [`${PROXY}/v1/token/${MINT}/pools`]: { json: cgPoolsAnswer },
  [`${PROXY}/v1/token/${MINT}`]: { json: { data: { attributes: { price_usd: "0.001", market_cap_usd: "950000", fdv_usd: "1200000" } } } },
  ...extra,
});

test("CoinGecko pools become DexScreener-shaped pairs", () => {
  const { bg } = setup();
  const tokens = new Map([[`solana_${MINT}`, token], [`solana_${SOL}`, sol]]);
  const dlmm = bg.poolToPair(cgPool(DLMM_LISTED, "meteora"), tokens);
  assert.equal(dlmm.dexId, "meteora");
  assert.deepEqual(plain(dlmm.labels), [], "plain meteora stays unlabelled: the Meteora APIs decide DLMM or DAMM v1");
  assert.equal(dlmm.baseToken.symbol, "TKN");
  assert.equal(dlmm.priceUsd, "0.001");
  assert.equal(dlmm.priceNative, "0.00001");
  assert.equal(dlmm.volume.h24, 5000);
  assert.equal(dlmm.liquidity.usd, 20000);
  assert.equal(dlmm.marketCap, 1_000_000);
  assert.equal(dlmm.pairCreatedAt, Date.parse("2026-11-01T00:00:00Z"));
  assert.deepEqual(plain(bg.poolToPair(cgPool(DAMM_UNLABELLED, "meteora-damm-v2"), tokens).labels), ["DYN2"]);
  assert.deepEqual(plain(bg.poolToPair(cgPool(DAMM_V1, "meteora-dlmm-pro"), tokens).labels), ["DLMM Pro"]);
  assert.equal(bg.poolToPair(cgPool(RAYDIUM, "pump-fun"), tokens).dexId, "pumpfun");
  assert.equal(bg.poolToPair({ attributes: {} }, tokens), null);
});

test("a scan takes its pools from CoinGecko, with the install ID, and skips DexScreener", async () => {
  const { bg, net, browser } = setup({ routes: cgRoutes() });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(data.dataSource, "coingecko");
  assert.equal(urls(net, "api.dexscreener.com"), 0, "DexScreener is not asked");
  assert.deepEqual(addresses(data), [DLMM_SEARCH_ONLY, DLMM_LISTED, DAMM_UNLABELLED].sort());
  assert.equal(data.marketCap, 950_000, "CoinGecko's market cap is used");
  assert.equal(data.partial, false);

  const proxyCalls = net.calls.filter((c) => c.url.includes(PROXY));
  assert.ok(proxyCalls.length >= 2);
  const id = browser.data.local.metagent_install_id;
  assert.match(id, /^[0-9a-f-]{36}$/);
  for (const c of proxyCalls) assert.equal(c.headers["X-MetAgent-Install"], id);
});

test("a failing proxy falls back to DexScreener and is skipped for a minute", async () => {
  const fail = { status: 502, json: { error: "upstream_error" } };
  const { bg, net, tick } = setup({ routes: cgRoutes({ [`${PROXY}/v1/token/${MINT}/pools`]: fail, [`${PROXY}/v1/token/${MINT}`]: fail }) });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(data.dataSource, "dexscreener");
  assert.equal(data.partial, false, "a CoinGecko failure covered by the fallback is not a partial result");
  assert.deepEqual(addresses(data), [DLMM_SEARCH_ONLY, DLMM_LISTED, DAMM_UNLABELLED].sort());

  const asked = urls(net, PROXY);
  tick(5_000);
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, PROXY), asked, "the proxy is not asked again within a minute");

  tick(61_000);
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.ok(urls(net, PROXY) > asked, "after a minute CoinGecko is tried again");
});

test("CoinGecko's token price is the benchmark's safety net when Meteora has no oracle price", () => {
  const M = loadBackground();
  // A far-off price slipped through; the live Meteora pools sit near the real price, but Meteora has no oracle
  const md = { _meteoraData: { poolUsdPrice: 0.0000179 } };
  assert.ok(M.bg.benchmark(metcatPairs(md, md), METCAT).benchmarkPrice > 0.01, "without a reference the bad price stays");
  assert.equal(M.bg.benchmark(metcatPairs(md, md), METCAT, { refPrice: 0.0000176 }).benchmarkPrice, 0.0000176);
});

test("watchlist name lookups arriving together share one CoinGecko call", async () => {
  const OTHER = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
  const { bg, net } = setup({ routes: { [`${PROXY}/v1/tokens?mints=`]: { json: { data: [
    { attributes: { address: MINT, symbol: "TKN", name: "Token" } },
    { attributes: { address: OTHER, symbol: "JUP", name: "Jupiter" } },
  ] } } } });
  const [a, b] = await Promise.all([bg.fetchTokenMeta(MINT), bg.fetchTokenMeta(OTHER)]);
  assert.deepEqual(plain(a), { tokenSymbol: "TKN", tokenName: "Token", failed: false });
  assert.deepEqual(plain(b), { tokenSymbol: "JUP", tokenName: "Jupiter", failed: false });
  assert.equal(urls(net, "/v1/tokens?mints="), 1);
  assert.equal(urls(net, "api.dexscreener.com"), 0);
});

test("a slow proxy answer doesn't switch to DexScreener for a minute; three in a row do", async () => {
  const timeout = () => Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
  // Both CoinGecko requests of a scan (pools and market data) time out: 2 timeouts per scan
  const { bg, net, tick } = setup({ routes: { [`${PROXY}/v1/token/${MINT}`]: timeout } });
  // The token info request (/info) times out too, but never counts toward skipping CoinGecko
  const proxyCalls = () => urls(net, PROXY) - urls(net, "/info");
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(data.dataSource, "dexscreener", "a timed-out request falls back");
  assert.equal(proxyCalls(), 2);
  tick(2_000);
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(proxyCalls(), 4, "two timeouts were not enough to skip CoinGecko");
  tick(2_000);
  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(proxyCalls(), 4, "after three or more timeouts in a row CoinGecko is skipped");
});

test("an unlabelled CoinGecko meteora pool the Meteora search doesn't know is hidden without a Data API check", async () => {
  // DAMM_V1 arrives as plain `meteora` (CoinGecko uses that ID for DLMM and DAMM v1 alike) and isn't in the search
  const answer = structuredClone(cgPoolsAnswer);
  answer.data.push(cgPool(DAMM_V1, "meteora", { reserve_in_usd: "900000", volume_usd: { h24: "500000" } }));
  const { bg, net } = setup({ routes: cgRoutes({ [`${PROXY}/v1/token/${MINT}/pools`]: { json: answer } }) });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(data.dataSource, "coingecko");
  assert.ok(!addresses(data).includes(DAMM_V1), "the DAMM v1 pool is not shown");
  assert.equal(urls(net, `pools/${DAMM_V1}`), 0, "no Data API request for it");
  assert.ok(addresses(data).includes(DLMM_LISTED), "the unlabelled pool the search knows is still shown");
});

// ── CoinGecko token info for the rug check (#4) ──

const cgInfoAnswer = { data: { attributes: {
  address: MINT, holders: { count: 5000, distribution_percentage: { top_10: "26.0888", "11_20": "6.4" } },
  mint_authority: "no", freeze_authority: "no", is_honeypot: "unknown",
  developer_holding_percentage: "1.17", gt_score: 69.48,
} } };
// The /info route goes first: routes match by substring, and /v1/token/<mint> would match it too
const withInfo = (info) => ({ [`${PROXY}/v1/token/${MINT}/info`]: info, ...cgRoutes() });

test("CoinGecko token info parses into the rug check's fields", () => {
  const { bg } = setup();
  assert.deepEqual(plain(bg.parseTokenInfo(cgInfoAnswer.data.attributes)), {
    holders: 5000, top10Pct: 26.0888, devHoldingPct: 1.17, honeypot: null, gtScore: 69.48,
    mintAuthority: false, freezeAuthority: false,
  });
  // A brand-new token: no holder data, no GT Score yet
  assert.deepEqual(plain(bg.parseTokenInfo({ mint_authority: "yes", freeze_authority: null, is_honeypot: "yes", developer_holding_percentage: "0.17" })), {
    holders: null, top10Pct: null, devHoldingPct: 0.17, honeypot: true, gtScore: null,
    mintAuthority: true, freezeAuthority: null,
  });
  assert.equal(bg.parseTokenInfo(null), null);
});

test("a scan prefers CoinGecko's holder count and passes its token info to the rug check", async () => {
  const { bg, net, browser } = setup({ routes: withInfo({ json: cgInfoAnswer }) });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(data.rugTelemetry.holders, 5000, "CoinGecko's 5000 beats the Meteora search's 1200");
  assert.equal(data.rugTelemetry.holdersSource, "coingecko");
  assert.equal(data.rugTelemetry.coingeckoInfo.top10Pct, 26.0888);
  assert.equal(data.rugTelemetry.mintMeta.exists, true, "the RPC check still runs");
  assert.equal(data.coingeckoData, true);
  const infoCalls = net.calls.filter((c) => c.url.includes("/info"));
  assert.equal(infoCalls.length, 1);
  assert.equal(infoCalls[0].headers["X-MetAgent-Install"], browser.data.local.metagent_install_id);

  await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(urls(net, "/info"), 1, "token info is reused for minutes, not asked on every poll");
});

test("a failing token info lookup keeps Meteora's holders and never switches the pools to DexScreener", async () => {
  const { bg, net, tick } = setup({ routes: withInfo({ status: 502, json: { error: "upstream_error" } }) });
  const data = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(data.dataSource, "coingecko");
  assert.equal(data.rugTelemetry.holders, 1200);
  assert.equal(data.rugTelemetry.holdersSource, "meteora");
  assert.equal(data.rugTelemetry.coingeckoInfo, null);
  tick(5_000);
  const again = await bg.getPools(MINT, { addressKind: "mint" });
  assert.equal(again.dataSource, "coingecko", "CoinGecko's pools are still used after the info failure");
  assert.equal(urls(net, "api.dexscreener.com"), 0);
});
