import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker, { resetForTests, isAllowedOrigin } from "../src/index.js";
import { matchRoute } from "../src/routes.js";

const KEY = "CG-" + "fake".repeat(6);
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const SOL = "So11111111111111111111111111111111111111112";
const ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const INSTALL = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
const env = { CG_API_KEY: KEY, ALLOWED_ORIGINS: "chrome-extension://*,moz-extension://*" }, ctx = { waitUntil() {} };
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const uniqueMints = (base, n) => Array.from({ length: n }, (_, i) => base.slice(0, -2) + BASE58[Math.floor(i / 58)] + BASE58[i % 58]);
const jupIcon = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;

/** @type {{ url: string, headers: Record<string, string> }[]} */ let calls;
let upstream;

beforeEach(() => {
  resetForTests();
  calls = [];
  upstream = () => new Response(JSON.stringify({ data: { ok: true } }), { status: 200 });
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), headers: { ...(init.headers || {}) } }); return upstream(String(url)); };
});

const get = (path, { origin = ORIGIN, install = INSTALL, method = "GET", envOverride = env, ip } = {}) => {
  const headers = {};
  if (origin) headers.origin = origin;
  if (install) headers["x-metagent-install"] = install;
  if (ip) headers["cf-connecting-ip"] = ip;
  return worker.fetch(new Request(`https://proxy.test${path}`, { method, headers }), envOverride, ctx);
};

test("forwards allowlisted route with key in header only and caches in memory", async () => {
  const res = await get(`/v1/token/${JUP}/pools`);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}/pools?include=base_token,quote_token,dex&page=1`);
  assert.equal(calls[0].headers["x-cg-pro-api-key"], KEY);
  assert.ok(!calls[0].url.includes(KEY));
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(res.headers.get("x-data-source"), "CoinGecko");
  const hit = await get(`/v1/token/${JUP}/pools`);
  assert.equal(hit.headers.get("x-cache"), "HIT-MEMORY");
  assert.equal(calls.length, 1);
});

test("never leaks key in headers or error bodies across upstream statuses", async () => {
  for (const status of [200, 401, 404, 429, 500]) {
    resetForTests();
    upstream = () => new Response(`upstream said ${KEY}`, { status });
    const res = await get(`/v1/token/${JUP}`);
    const text = await res.text();
    assert.ok(!JSON.stringify([...res.headers]).includes(KEY), `header leak on ${status}`);
    if (status !== 200) assert.ok(!text.includes(KEY), `body leak on ${status}`);
  }
});

test("coalesces simultaneous identical requests", async () => {
  let release;
  upstream = () => new Promise((r) => { release = () => r(new Response("{}", { status: 200 })); });
  const a = get(`/v1/pool/${POOL}`), b = get(`/v1/pool/${POOL}`);
  await new Promise((r) => setTimeout(r, 10));
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.status, 200);
  assert.equal(rb.status, 200);
  assert.equal(calls.length, 1);
});

test("refuses unknown routes, disallowed origins, invalid install ids, and non-GET methods", async () => {
  const cases = [
    ["/v1/search?q=x", {}, 404], ["/api/v3/ping", {}, 404], ["/v1/top-meteora-pools", {}, 404],
    [`/v1/pool/${POOL}/ohlcv/hour`, {}, 404], [`/v1/pool/${POOL}/trades`, {}, 404],
    [`/v1/token/${JUP}`, { origin: "https://evil.example" }, 403],
    [`/v1/token/${JUP}`, { origin: null, install: null }, 403],
    [`/v1/token/${JUP}`, { origin: null, install: "not-a-uuid" }, 403],
    [`/v1/token/${JUP}`, { install: null }, 400],
    [`/v1/token/${JUP}`, { install: "not-a-uuid" }, 400],
    [`/v1/token/${JUP}`, { method: "POST" }, 405],
  ];
  for (const [path, opts, expected] of cases) assert.equal((await get(path, opts)).status, expected, path);
  assert.equal(calls.length, 0);
});

test("allows extension service worker without Origin when install id is valid", async () => {
  const res = await get(`/v1/token/${JUP}/pools`, { origin: null });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.equal(calls.length, 1);
});

test("rejects bad input before calling CoinGecko", async () => {
  for (const p of ["/v1/token/not-an-address", `/v1/token/${JUP}0OIl`, `/v1/token/${JUP}/top-holders`, `/v1/token/${JUP}/pools?page=-1`, `/v1/token/${JUP}/pools?page=11`, "/v1/tokens"]) {
    if (p.endsWith("/top-holders")) continue;
    assert.equal((await get(p)).status, 400, p);
  }
  assert.equal((await get("/v1/token/not-an-address/top-holders")).status, 400);
  const tooMany = await get(`/v1/tokens?mints=${uniqueMints(JUP, 51).join(",")}`);
  assert.equal(tooMany.status, 400);
  assert.match((await tooMany.json()).message, /at most 50/);
  assert.equal(calls.length, 0);
});

test("normalizes route queries, multi-token cache keys, and fixed new-meteora-pools path", async () => {
  assert.equal(matchRoute(new URL(`https://p/v1/token/${JUP}/pools?x_cg_pro_api_key=steal&page=2`)).upstream,
    `/onchain/networks/solana/tokens/${JUP}/pools?include=base_token,quote_token,dex&page=2`);
  const topHoldersRoute = matchRoute(new URL(`https://p/v1/token/${JUP}/top-holders?holders=99&extra=1`));
  assert.equal(topHoldersRoute.name, "token_top_holders");
  assert.equal(topHoldersRoute.upstream, `/onchain/networks/solana/tokens/${JUP}/top_holders?holders=30`);
  assert.equal(topHoldersRoute.ttl, 600);
  assert.equal(matchRoute(new URL(`https://p/v1/tokens?mints=${JUP},${SOL},${JUP}`)).upstream,
    matchRoute(new URL(`https://p/v1/tokens?mints=${SOL},${JUP}`)).upstream);
  const plain = matchRoute(new URL("https://p/v1/new-meteora-pools"));
  const extra = matchRoute(new URL("https://p/v1/new-meteora-pools?since=1&networks=eth&dexes=raydium"));
  assert.equal(plain.upstream, "/onchain/pools/megafilter?networks=solana&dexes=meteora,meteora-damm-v2&sort=pool_created_at_desc&page=1");
  assert.equal(extra.upstream, plain.upstream);
  assert.equal(plain.ttl, 30);
  assert.equal(matchRoute(new URL("https://p/v1/new-meteora-pools/x")), null);
  const res = await get("/v1/new-meteora-pools");
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, "https://pro-api.coingecko.com/api/v3" + plain.upstream);
  const topHoldersRes = await get(`/v1/token/${JUP}/top-holders?holders=5`);
  assert.equal(topHoldersRes.status, 200);
  assert.equal(topHoldersRes.headers.get("cache-control"), "max-age=600");
  assert.equal(calls[1].url, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}/top_holders?holders=30`);
});

test("maps upstream errors safely and caches 404 briefly", async () => {
  upstream = () => new Response("", { status: 404 });
  assert.equal((await get(`/v1/token/${JUP}`)).status, 404);
  assert.equal((await get(`/v1/token/${JUP}`)).status, 404);
  assert.equal(calls.length, 1);

  resetForTests();
  upstream = () => new Response("", { status: 429, headers: { "retry-after": "12" } });
  const limited = await get(`/v1/token/${JUP}`);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "12");

  resetForTests();
  upstream = () => new Response("", { status: 401 });
  assert.deepEqual(await (await get(`/v1/token/${JUP}`)).json(), { error: "upstream_error", message: "CoinGecko request failed" });
});

test("enforces RL_INSTALL and RL_IP rate limits and requires CG_API_KEY", async () => {
  const limited = { ...env, RL_INSTALL: { limit: async () => ({ success: false }) } };
  assert.equal((await get(`/v1/token/${JUP}`, { envOverride: limited })).status, 429);

  const makeLimiter = (max) => {
    const counts = new Map();
    return { async limit({ key }) { const n = (counts.get(key) || 0) + 1; counts.set(key, n); return { success: n <= max }; } };
  };
  const limitedEnv = { ...env, RL_IP: makeLimiter(2), RL_INSTALL: makeLimiter(2) };
  const installs = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
  const mints = uniqueMints(JUP, 3);
  assert.equal((await get(`/v1/token/${mints[0]}`, { install: installs[0], ip: "203.0.113.10", envOverride: limitedEnv })).status, 200);
  assert.equal((await get(`/v1/token/${mints[1]}`, { install: installs[1], ip: "203.0.113.10", envOverride: limitedEnv })).status, 200);
  const r3 = await get(`/v1/token/${mints[2]}`, { install: installs[2], ip: "203.0.113.10", envOverride: limitedEnv });
  assert.equal(r3.status, 429);
  assert.equal(r3.headers.get("retry-after"), "60");
  assert.equal(calls.length, 2);

  assert.equal((await get(`/v1/token/${JUP}`, { envOverride: { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS } })).status, 500);
  assert.equal(calls.length, 2);
});

test("origin allowlist, CORS preflight, and Server-Timing headers", async () => {
  const e = { ALLOWED_ORIGINS: "chrome-extension://abc,moz-extension://*" };
  for (const [origin, id, expected] of [
    ["chrome-extension://abc", "", true], ["chrome-extension://abcd", "", false],
    ["moz-extension://1234", "", true], [null, "", false],
    [null, INSTALL, true], [null, "nope", false], ["https://evil.example", INSTALL, false],
  ]) assert.equal(isAllowedOrigin(origin, e, id), expected);
  assert.equal(isAllowedOrigin(null, { ...e, ALLOW_NO_ORIGIN: "true" }), true);

  const preflight = await get(`/v1/token/${JUP}`, { method: "OPTIONS", install: null });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-headers"), "x-metagent-install");

  const miss = await get(`/v1/token/${JUP}/pools`), hit = await get(`/v1/token/${JUP}/pools`);
  assert.match(miss.headers.get("server-timing"), /^rl;dur=\d+, cg;dur=\d+, total;dur=\d+$/);
  assert.match(hit.headers.get("server-timing"), /^rl;dur=\d+, total;dur=\d+$/);
  for (const t of [miss.headers.get("server-timing"), hit.headers.get("server-timing")]) assert.ok(!t.includes(JUP) && !t.includes(KEY));
});

test("token-logos filters Jupiter icons, supports optional JUP_API_KEY, and rejects bad responses", async () => {
  upstream = () => Response.json([{ id: SOL, icon: ` ${jupIcon(SOL)} ` }, { id: JUP, icon: "https://ipfs.io/ipfs/abc" }, { id: POOL, icon: jupIcon(POOL) }]);
  const res = await get(`/v1/token-logos?mints=${SOL},${JUP},${SOL}`, { envOverride: { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { logos: { [SOL]: jupIcon(SOL), [JUP]: null } });
  assert.equal(calls[0].url, `https://lite-api.jup.ag/tokens/v2/search?query=${JUP},${SOL}`);
  assert.equal(res.headers.get("x-data-source"), "Jupiter");
  assert.equal(res.headers.get("cache-control"), "max-age=86400");
  await get(`/v1/token-logos?mints=${JUP},${SOL}`, { envOverride: { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS } });
  assert.equal(calls.length, 1);

  const jupKey = "jup-" + "fake".repeat(5);
  upstream = () => new Response(`bad key ${jupKey}`, { status: 500 });
  const keyed = await get(`/v1/token-logos?mints=${SOL}`, { envOverride: { ...env, JUP_API_KEY: jupKey } });
  assert.equal(keyed.status, 502);
  assert.ok(calls[1].url.startsWith("https://api.jup.ag/tokens/v2/search?query="));
  assert.equal(calls[1].headers["x-api-key"], jupKey);
  assert.ok(!(await keyed.text()).includes(jupKey));

  for (const q of ["", "mints=", "mints=nope"]) assert.equal((await get(`/v1/token-logos?${q}`)).status, 400, q);
  assert.equal((await get(`/v1/token-logos?mints=${uniqueMints(SOL, 101).join(",")}`)).status, 400);
  upstream = () => Response.json({ error: "oops" });
  assert.equal((await get(`/v1/token-logos?mints=${SOL}`)).status, 502);
  upstream = () => Response.json([{ id: SOL, icon: jupIcon(SOL) }]);
  assert.equal((await get(`/v1/token-logos?mints=${SOL}`)).status, 200);
  assert.equal(calls.length, 4);
});

test("HIT-EDGE preserves remaining TTL and memory cache refresh avoids evicting other entries", async () => {
  const prevCaches = globalThis.caches, realNow = Date.now;
  let tNow = 1_700_000_000_000;
  Date.now = () => tNow;
  const stored = new Map();
  globalThis.caches = /** @type {any} */ ({
    default: {
      match: async (req) => stored.get(req.url) || null,
      put: async (req, res) => { stored.set(req.url, res); },
    },
  });
  try {
    const path = `/v1/token/${JUP}`;
    const url = `https://proxy.test/__cache/onchain/networks/solana/tokens/${JUP}`;
    stored.set(url, new Response(JSON.stringify({ data: { ok: true } }), { status: 200, headers: { age: "25" } }));
    const edgeHit = await get(path);
    assert.equal(edgeHit.status, 200);
    assert.equal(edgeHit.headers.get("x-cache"), "HIT-EDGE");
    assert.equal(edgeHit.headers.get("cache-control"), "max-age=5");
    assert.equal((await get(path)).headers.get("x-cache"), "HIT-MEMORY");
    tNow += 6000;
    stored.delete(url);
    assert.equal((await get(path)).headers.get("x-cache"), "MISS");

    // Fill memory cache to capacity (300) and refresh an expired existing entry without evicting an unrelated entry
    resetForTests();
    globalThis.caches = undefined;
    const mints = [...uniqueMints(JUP, 299), SOL];
    const r0 = await get(`/v1/token/${mints[0]}`);
    assert.equal(r0.status, 200);
    tNow += 15_000;
    for (const m of mints.slice(1)) {
      const r = await get(`/v1/token/${m}`);
      assert.equal(r.status, 200);
    }
    // mints[0] expires at 31s (> 30s TTL) while mints[1..299] are 16s old (< 30s TTL)
    tNow += 16_000;
    assert.equal((await get(`/v1/token/${mints[0]}`)).headers.get("x-cache"), "MISS");
    // Refreshing existing key mints[0] at capacity must NOT evict mints[1]
    assert.equal((await get(`/v1/token/${mints[1]}`)).headers.get("x-cache"), "HIT-MEMORY");
  } finally {
    Date.now = realNow;
    globalThis.caches = prevCaches;
  }
});

// --- /v1/token/:mint/launch (Helius + KV), see docs/proxima-detection.md ---
const PROXIMA_MINT = "63Y1khPxWFSZFUsDsTAMhgB896hFZqmGuf1seR5zpump", PLAIN_MINT = "BHsNmwy5nMFHoJ9jn4GkTDHNYDgdW5Qpacjmd4pTpump";
const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", PROXIMA_LUT = "Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP";
const HELIUS_KEY = "00000000-1111-2222-3333-444444444444";
const createTx = (mint, { luts = [], log = "Program log: Instruction: CreateV2", err = null, program = PUMP } = {}) => ({
  blockTime: 1766000000, slot: 481454184, version: 0,
  meta: { err, logMessages: [`Program ${program} invoke [1]`, log], loadedAddresses: { writable: [], readonly: [] } },
  transaction: { signatures: ["5oH1mBWuVhgRMq9gSR2NVoZLCqwS5WK329GoZdQQJ"], message: { accountKeys: ["DA7SzEdwMzZ1wBuFCMLEep6iZQmA5pusB8bt6t2qQyt1", mint, program], addressTableLookups: luts.map((accountKey) => ({ accountKey, readonlyIndexes: [1], writableIndexes: [] })) } },
});
const heliusReply = (data) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { data, paginationToken: null } }), { status: 200 });
const fakeKv = () => {
  /** @type {Map<string, { value: string, options: any }>} */ const store = new Map();
  return { store, async get(k, type) { const e = store.get(k); return e ? (type === "json" ? JSON.parse(e.value) : e.value) : null; }, async put(k, value, options) { store.set(k, { value, options }); } };
};
const launchEnv = (kv) => ({ ...env, HELIUS_API_KEY: HELIUS_KEY, LAUNCH_CACHE: kv });
const waitCtx = () => { const pending = []; return { pending, waitUntil(p) { pending.push(p); } }; };
const getLaunch = async (mint, envOverride) => {
  const c = waitCtx();
  const headers = { origin: ORIGIN, "x-metagent-install": INSTALL };
  const res = await worker.fetch(new Request(`https://proxy.test/v1/token/${mint}/launch`, { headers }), envOverride, c);
  await Promise.all(c.pending);
  return res;
};

test("launch: Proxima lookup table → matches proxima, one Helius call, then served from KV forever", async () => {
  const kv = fakeKv();
  upstream = () => heliusReply([createTx(PROXIMA_MINT, { luts: [PROXIMA_LUT] })]);
  const res = await getLaunch(PROXIMA_MINT, launchEnv(kv));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.matches, ["proxima"]);
  assert.equal(body.launchpad, "pump");
  assert.equal(body.creator, "DA7SzEdwMzZ1wBuFCMLEep6iZQmA5pusB8bt6t2qQyt1");
  assert.equal(res.headers.get("x-cache"), "MISS");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith("https://mainnet.helius-rpc.com/"));
  assert.equal(kv.store.get(`launch:${PROXIMA_MINT}`).options.expirationTtl, undefined);
  const again = await getLaunch(PROXIMA_MINT, launchEnv(kv));
  assert.equal(again.headers.get("x-cache"), "HIT-KV");
  assert.equal(calls.length, 1);
});

test("launch: pump create without the table, non-pump first tx, and not-yet-indexed mint", async () => {
  let kv = fakeKv();
  upstream = () => heliusReply([createTx(PLAIN_MINT, { luts: ["HQ4G6FjmW8yZ15XGoiQdGDvbi5C7fJKktNg6pzCzdHg4"] })]);
  let body = await (await getLaunch(PLAIN_MINT, launchEnv(kv))).json();
  assert.deepEqual([body.launchpad, body.matches], ["pump", []]);

  kv = fakeKv();
  upstream = () => heliusReply([createTx(PLAIN_MINT, { luts: [PROXIMA_LUT], program: "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN", log: "Program log: Instruction: InitializeVirtualPoolWithSplToken" })]);
  body = await (await getLaunch(PLAIN_MINT, launchEnv(kv))).json();
  assert.deepEqual([body.launchpad, body.matches], ["other", []]);
  assert.equal(kv.store.get(`launch:${PLAIN_MINT}`).options.expirationTtl, 30 * 86400);

  kv = fakeKv();
  upstream = () => heliusReply([]);
  body = await (await getLaunch(PLAIN_MINT, launchEnv(kv))).json();
  assert.deepEqual([body.launchpad, body.matches], ["other", []]);
  assert.equal(kv.store.get(`launch:${PLAIN_MINT}`).options.expirationTtl, 300);

  kv = fakeKv();
  upstream = () => heliusReply([createTx(PLAIN_MINT, { luts: [PROXIMA_LUT], err: { InstructionError: [0, "Custom"] } })]);
  body = await (await getLaunch(PLAIN_MINT, launchEnv(kv))).json();
  assert.deepEqual([body.launchpad, body.matches], ["other", []]);
});

test("launch: Helius errors are never cached and never leak the key; requires key and KV; rejects bad mints", async () => {
  for (const [reply, status] of [
    [() => new Response(`bad key ${HELIUS_KEY}`, { status: 401 }), 502],
    [() => new Response("slow down", { status: 429 }), 429],
    [() => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: `plan ${HELIUS_KEY}` } }), { status: 200 }), 502],
    [() => new Response("not json", { status: 200 }), 502],
    [() => { throw new Error("timeout"); }, 504],
  ]) {
    resetForTests();
    const kv = fakeKv();
    upstream = reply;
    const res = await getLaunch(PROXIMA_MINT, launchEnv(kv));
    const text = await res.text();
    assert.equal(res.status, status);
    assert.equal(kv.store.size, 0);
    assert.ok(!text.includes(HELIUS_KEY) && !JSON.stringify([...res.headers]).includes(HELIUS_KEY));
  }
  calls = [];
  assert.equal((await getLaunch(PROXIMA_MINT, { ...env, LAUNCH_CACHE: fakeKv() })).status, 500);
  assert.equal((await getLaunch(PROXIMA_MINT, { ...env, HELIUS_API_KEY: HELIUS_KEY })).status, 500);
  assert.equal((await getLaunch("not-a-mint", launchEnv(fakeKv()))).status, 400);
  assert.equal(calls.length, 0);
});

test("launch: results cached under an older fingerprint version are recomputed", async () => {
  const kv = fakeKv();
  kv.store.set(`launch:${PROXIMA_MINT}`, { value: JSON.stringify({ mint: PROXIMA_MINT, launchpad: "pump", matches: [], fingerprintVersion: 0 }), options: {} });
  upstream = () => heliusReply([createTx(PROXIMA_MINT, { luts: [PROXIMA_LUT] })]);
  const body = await (await getLaunch(PROXIMA_MINT, launchEnv(kv))).json();
  assert.deepEqual(body.matches, ["proxima"]);
  assert.equal(calls.length, 1);
});
