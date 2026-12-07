// Hidden benchmark for task 3a-local-stats: messages handled by src/background.js.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";

if (!process.env.TZ) process.env.TZ = "America/New_York";
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon/MetAgent");
const { loadBackground } = await import(pathToFileURL(path.join(REPO, "tests/load.js")).href);

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const MINT2 = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";
const DLMM = "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf";
const KEY = "metagent_stats";

const plain = (v) => JSON.parse(JSON.stringify(v ?? null));

function fakeFetch({ down = false } = {}) {
  const tokenFor = (url) => (url.includes(MINT2) ? MINT2 : MINT);
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const mint = tokenFor(url);
    const tok = { address: mint, symbol: "TKN", name: "Token" };
    let json; let status = 200;
    if (url.includes("api.dexscreener.com/latest/dex/tokens/") && down) {
      json = { pairs: [null] }; // makes this build's scan reply { success: false }
    } else if (url.includes("api.dexscreener.com/latest/dex/tokens/")) {
      json = { pairs: [{ chainId: "solana", dexId: "meteora", labels: ["DLMM"], pairAddress: DLMM, baseToken: tok,
        quoteToken: { address: SOL, symbol: "SOL", name: "Wrapped SOL" }, priceUsd: "0.001", priceNative: "0.00001",
        volume: { h24: 5000 }, liquidity: { usd: 20000 }, marketCap: 1_000_000 }] };
    } else if (url.includes("dlmm.datapi.meteora.ag/pools?query=")) {
      json = { data: [{ address: DLMM, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" }, fee_tvl_ratio: { "24h": "0.24" },
        pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 },
        token_x: { address: mint, symbol: "TKN", price: 0.001, holders: 1200, market_cap: 1_000_000 }, token_y: { address: SOL, symbol: "SOL", price: 100 } }] };
    } else if (url.includes("damm-v2.datapi.meteora.ag/pools?query=")) {
      json = { data: [] };
    } else if (url.includes("solana-rpc.publicnode.com")) {
      json = { result: { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, decimals: 6, supply: "1" } } } } } };
    } else { status = 404; json = {}; }
    return { ok: status === 200, status, headers: { get: () => null }, json: async () => structuredClone(json) };
  };
  return { fetch, calls };
}

function setup({ local = {}, down = false } = {}) {
  let clock = new Date(2026, 11, 10, 12).getTime();
  const data = { local: structuredClone(local), sync: {}, session: {} };
  const area = (name) => ({
    async get(keys) {
      const out = {};
      for (const k of [].concat(keys ?? Object.keys(data[name]))) if (k in data[name]) out[k] = structuredClone(data[name][k]);
      return out;
    },
    async set(obj) { Object.assign(data[name], structuredClone(obj)); },
    async remove(keys) { for (const k of [].concat(keys)) delete data[name][k]; },
  });
  let onMessage = null;
  const event = { addListener() {} };
  const api = {
    storage: { local: area("local"), sync: area("sync"), session: area("session"), onChanged: event },
    tabs: { query: async () => [], sendMessage: async () => ({ shown: true }) },
    runtime: { onMessage: { addListener: (fn) => { onMessage = fn; } }, id: "bench" },
    action: { onClicked: event },
    alarms: { get: async () => ({}), create() {}, onAlarm: event },
  };
  const net = fakeFetch({ down });
  const M = loadBackground({ fetch: net.fetch, extApi: api, now: () => clock, router: true });
  const send = (msg, sender = { tab: { id: 7, url: "https://dexscreener.com/" } }) => new Promise((resolve) => {
    let keptOpen; let done = false;
    const respond = (r) => { if (!done) { done = true; resolve({ reply: r }); } };
    keptOpen = onMessage(msg, sender, respond);
    if (keptOpen !== true) setTimeout(() => { if (!done) { done = true; resolve({ reply: undefined }); } }, 20);
  });
  const stats = async (period = "all") => {
    const { reply } = await send({ type: "metagent_get_stats", period });
    return plain(reply);
  };
  return { M, data, send, stats, net, tick: (ms) => { clock += ms; } };
}

const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

test("GET_STATS on a fresh install answers zeros in the agreed shape", async () => {
  const { stats } = setup();
  assert.deepEqual(await stats("7d"), { success: true, stats: { period: "7d", scans: 0, poolOpens: 0, timeSavedSec: 0 } });
  assert.deepEqual(await stats("30d"), { success: true, stats: { period: "30d", scans: 0, poolOpens: 0, timeSavedSec: 0 } });
  assert.deepEqual(await stats("all"), { success: true, stats: { period: "all", scans: 0, poolOpens: 0, timeSavedSec: 0 } });
});

test("GET_STATS with a missing or unknown period answers 7d", async () => {
  const { send } = setup();
  for (const msg of [{}, { period: "1y" }, { period: 5 }, { period: "__proto__" }]) {
    const { reply } = await send({ type: "metagent_get_stats", ...msg });
    assert.equal(reply?.success, true, JSON.stringify(msg));
    assert.equal(reply.stats.period, "7d", JSON.stringify(msg));
  }
});

test("STATS_POOL_OPEN answers { ok: true } and counts one pool open each, stored under metagent_stats", async () => {
  const { send, stats, data } = setup();
  const { reply } = await send({ type: "metagent_stats_pool_open" });
  assert.deepEqual(plain(reply), { ok: true });
  await send({ type: "metagent_stats_pool_open" });
  await settle(30);
  assert.deepEqual((await stats("7d")).stats, { period: "7d", scans: 0, poolOpens: 2, timeSavedSec: 40 });
  assert.ok(KEY in data.local, "stats are in chrome.storage.local under metagent_stats");
});

test("parallel STATS_POOL_OPEN messages are all counted", async () => {
  const { send, stats } = setup();
  await Promise.all(Array.from({ length: 25 }, () => send({ type: "metagent_stats_pool_open" })));
  await settle(50);
  assert.equal((await stats()).stats.poolOpens, 25);
});

test("a successful FETCH_POOLS counts one scan, deduped for the same address", async () => {
  const { send, stats, tick } = setup();
  const first = await send({ type: "METAGENT_FETCH_POOLS", address: MINT, addressKind: "mint" });
  assert.equal(first.reply?.success, true, "the mocked scan itself succeeds");
  await settle();
  assert.deepEqual((await stats("all")).stats, { period: "all", scans: 1, poolOpens: 0, timeSavedSec: 30 });

  // A rescan of the same token right away (poll or reopen) is not a new scan
  const again = await send({ type: "METAGENT_FETCH_POOLS", address: MINT, addressKind: "mint", fast: false });
  assert.equal(again.reply?.success, true);
  await settle();
  assert.equal((await stats("all")).stats.scans, 1);

  // Another token counts
  const other = await send({ type: "METAGENT_FETCH_POOLS", address: MINT2, addressKind: "mint" });
  assert.equal(other.reply?.success, true);
  await settle();
  assert.equal((await stats("all")).stats.scans, 2);

  // The same token after the dedupe window counts again
  tick(11 * 60_000);
  const later = await send({ type: "METAGENT_FETCH_POOLS", address: MINT, addressKind: "mint", fast: false });
  assert.equal(later.reply?.success, true);
  await settle();
  assert.equal((await stats("all")).stats.scans, 3);
});

test("a rejected FETCH_POOLS (invalid address) does not count", async () => {
  const { send, stats } = setup();
  for (const address of ["../../etc", "", 123, null]) {
    const { reply } = await send({ type: "METAGENT_FETCH_POOLS", address });
    assert.equal(reply?.success, false);
  }
  await settle(50);
  assert.equal((await stats()).stats.scans, 0);
});

test("a failed FETCH_POOLS (success: false) does not count", async (t) => {
  const { send, stats } = setup({ down: true });
  const { reply } = await send({ type: "METAGENT_FETCH_POOLS", address: MINT, addressKind: "mint", fast: false });
  if (reply?.success !== false) {
    // No way left to make this build's scan fail: nothing to assert here
    t.skip("could not provoke a failed scan in this build");
    return;
  }
  await settle();
  assert.equal((await stats()).stats.scans, 0);
});

test("corrupt stored stats do not break the messages", async () => {
  const { send, stats } = setup({ local: { [KEY]: "corrupt" } });
  assert.deepEqual((await stats("all")).stats, { period: "all", scans: 0, poolOpens: 0, timeSavedSec: 0 });
  const { reply } = await send({ type: "metagent_stats_pool_open" });
  assert.deepEqual(plain(reply), { ok: true });
  await settle(30);
  assert.equal((await stats("all")).stats.poolOpens, 1);
});

test("stats messages make no network requests", async () => {
  const { send, stats, net } = setup();
  await settle(50);
  const before = net.calls.length;
  await send({ type: "metagent_stats_pool_open" });
  await stats("30d");
  await settle(30);
  assert.equal(net.calls.length, before);
});
