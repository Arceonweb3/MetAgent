import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker, { resetForTests, isAllowedOrigin } from "../src/index.js";
import { matchRoute } from "../src/routes.js";
import { mergeNewPools } from "../src/market.js";

const KEY = "jup-" + "fake".repeat(6), CG_KEY = "CG-" + "fake".repeat(6);
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const SOL = "So11111111111111111111111111111111111111112";
const ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const INSTALL = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
const env = { JUP_API_KEY: KEY, ALLOWED_ORIGINS: "chrome-extension://*,moz-extension://*" }, ctx = { waitUntil() {} };
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const uniqueMints = (base, n) => Array.from({ length: n }, (_, i) => base.slice(0, -2) + BASE58[Math.floor(i / 58)] + BASE58[i % 58]);
const jupIcon = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;

const jupToken = (id, extra = {}) => ({
  id, name: "Jupiter", symbol: "JUP", usdPrice: 0.187, mcap: 636390743, fdv: 1283603821, holderCount: 833611,
  audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: false, topHoldersPercentage: 14.53, devBalancePercentage: 0.78 }, ...extra,
});
const askedMints = (url) => (new URL(url).searchParams.get("query") || "").split(",");
/** @type {{ url: string, headers: Record<string, string> }[]} */ let calls;
let upstream;

beforeEach(() => {
  resetForTests();
  calls = [];
  upstream = (url) => Response.json(askedMints(url).map((m) => jupToken(m)));
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), headers: { ...(init.headers || {}) } }); return upstream(String(url)); };
});

const get = (path, { origin = ORIGIN, install = INSTALL, method = "GET", envOverride = env, ip } = {}) => {
  const headers = {};
  if (origin) headers.origin = origin;
  if (install) headers["x-metagent-install"] = install;
  if (ip) headers["cf-connecting-ip"] = ip;
  return worker.fetch(new Request(`https://proxy.test${path}`, { method, headers }), envOverride, ctx);
};

test("token data comes from Jupiter in the old shape; /token and /info share one cached call", async () => {
  const res = await get(`/v1/token/${JUP}/info`);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://api.jup.ag/tokens/v2/search?query=${JUP}`);
  assert.equal(calls[0].headers["x-api-key"], KEY);
  assert.ok(!calls[0].url.includes(KEY));
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(res.headers.get("x-data-source"), "Jupiter");
  assert.equal(res.headers.get("cache-control"), "max-age=60");
  assert.deepEqual((await res.json()).data.attributes, {
    address: JUP, name: "Jupiter", symbol: "JUP", price_usd: "0.187", market_cap_usd: "636390743", fdv_usd: "1283603821",
    holders: { count: 833611, distribution_percentage: { top_10: "14.53" } }, developer_holding_percentage: "0.78",
    mint_authority: "no", freeze_authority: "yes", is_honeypot: null, gt_score: null,
  });
  const hit = await get(`/v1/token/${JUP}`);
  assert.equal(hit.headers.get("x-cache"), "HIT-MEMORY");
  assert.equal(calls.length, 1);
  await get(`/v1/token/${SOL}`, { envOverride: { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS } });
  assert.ok(calls[1].url.startsWith("https://lite-api.jup.ag/"));
  assert.equal(calls[1].headers["x-api-key"], undefined);
});

test("Jupiter answers keep only the asked mints, tolerate missing fields, and an unknown mint is a 404", async () => {
  upstream = () => Response.json([null, { id: SOL }, jupToken(JUP), jupToken(POOL, { name: JUP })]);
  const multi = await (await get(`/v1/tokens?mints=${JUP},${SOL}`)).json();
  assert.deepEqual(multi.data.map((t) => t.attributes.address).sort(), [JUP, SOL].sort());
  const bare = multi.data.find((t) => t.attributes.address === SOL).attributes;
  assert.deepEqual([bare.symbol, bare.price_usd, bare.holders.count, bare.mint_authority], ["", null, null, null]);
  upstream = () => Response.json([jupToken(POOL)]);
  assert.equal((await get(`/v1/token/${JUP}`)).status, 404);
  upstream = () => new Response("not json", { status: 200 });
  assert.equal((await get(`/v1/token/${SOL}`)).status, 502);
  // One mint: names, logos and token data must not share a cache entry
  resetForTests();
  upstream = () => Response.json([jupToken(JUP, { icon: jupIcon(JUP) })]);
  assert.ok((await (await get(`/v1/token/${JUP}`)).json()).data.attributes);
  assert.ok(Array.isArray((await (await get(`/v1/tokens?mints=${JUP}`)).json()).data));
  assert.deepEqual(await (await get(`/v1/token-logos?mints=${JUP}`)).json(), { logos: { [JUP]: jupIcon(JUP) } });
});

test("retired CoinGecko pool routes answer 404 without any upstream call", async () => {
  for (const p of [`/v1/token/${JUP}/pools`, `/v1/token/${JUP}/top-holders`, `/v1/pool/${POOL}`]) assert.equal((await get(p)).status, 404, p);
  assert.equal(calls.length, 0);
});

test("a failing source serves the last token answer for 10 minutes, but never an old pool feed", async () => {
  const realNow = Date.now; let t = 1_700_000_000_000; Date.now = () => t;
  try {
    await get(`/v1/token/${JUP}`);
    t += 61_000; upstream = () => new Response("", { status: 429 });
    const old = await get(`/v1/token/${JUP}`);
    assert.deepEqual([old.status, old.headers.get("x-cache"), old.headers.get("cache-control")], [200, "STALE", "max-age=15"]);
    upstream = () => { throw new Error("timeout"); };
    assert.equal((await get(`/v1/token/${JUP}`)).headers.get("x-cache"), "STALE");
    t += 10 * 60_000;
    assert.equal((await get(`/v1/token/${JUP}`)).status, 504);
    upstream = () => Response.json({ data: [meteoraPool("P1", 1)] });
    assert.equal((await get("/v1/new-meteora-pools")).status, 200);
    t += 31_000; upstream = () => new Response("", { status: 500 });
    assert.equal((await get("/v1/new-meteora-pools")).status, 502);
  } finally { Date.now = realNow; }
});

const meteoraPool = (address, created_at) => ({ address, created_at, token_x: { address: JUP }, token_y: { address: SOL } });
test("new-pool feed merges all three Meteora programs, newest first, with no gap in the time it covers", async () => {
  upstream = (url) => Response.json({ data: [meteoraPool(new URL(url).hostname.split(".")[0], url.includes("damm") ? 3000 : 2000), { address: 5 }] });
  const res = await get("/v1/new-meteora-pools?networks=eth");
  assert.equal(res.headers.get("x-data-source"), "Meteora"); assert.equal(res.headers.get("cache-control"), "max-age=30");
  const { data } = await res.json();
  assert.deepEqual(data.map((p) => [p.attributes.address, p.relationships.dex.data.id]), [["damm-v2", "meteora-damm-v2"], ["dlmm", "meteora"], ["dlmm-pro", "meteora-dlmm-pro"]]);
  assert.deepEqual(data[0].relationships.base_token.data.id, `solana_${JUP}`);
  assert.equal(data[0].attributes.pool_created_at, new Date(3000).toISOString());
  assert.deepEqual(calls.map((c) => c.url), ["dlmm", "dlmm-pro", "damm-v2"].map((h) => `https://${h}.datapi.meteora.ag/pools?page=1&page_size=50&sort_by=pool_created_at:desc`));

  // A full page reaching back only to t=100 cuts older pools of the other lists
  const full = Array.from({ length: 50 }, (_, i) => meteoraPool(`A${i}`, 100 + i));
  const merged = mergeNewPools([{ dex: "meteora-damm-v2", pools: full }, { dex: "meteora", pools: [meteoraPool("new", 120), meteoraPool("old", 99)] }]);
  assert.equal(merged.length, 51); assert.ok(!merged.some((p) => p.attributes.address === "old"));

  // One failing list fails the feed: a partial one would hide new pools
  resetForTests();
  upstream = (url) => (url.includes("damm-v2") ? new Response("", { status: 503 }) : Response.json({ data: [] }));
  assert.equal((await get("/v1/new-meteora-pools")).status, 502);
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
  upstream = () => new Promise((r) => { release = () => r(Response.json([jupToken(JUP)])); });
  const a = get(`/v1/token/${JUP}`), b = get(`/v1/token/${JUP}/info`);
  await new Promise((r) => setTimeout(r, 10));
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.status, 200);
  assert.equal(rb.status, 200);
  assert.equal(calls.length, 1);
});

test("refuses unknown routes, disallowed or unmarked origins, and non-GET methods", async () => {
  const cases = [
    ["/v1/search?q=x", {}, 404], ["/api/v3/ping", {}, 404], ["/v1/top-meteora-pools", {}, 404],
    [`/v1/pool/${POOL}/ohlcv/hour`, {}, 404], [`/v1/pool/${POOL}/trades`, {}, 404],
    [`/v1/token/${JUP}`, { origin: "https://evil.example" }, 403],
    [`/v1/token/${JUP}`, { origin: null, install: null }, 403],
    [`/v1/token/${JUP}`, { origin: null, install: "not-a-uuid" }, 403],
    [`/v1/token/${JUP}`, { method: "POST" }, 405],
  ];
  for (const [path, opts, expected] of cases) assert.equal((await get(path, opts)).status, expected, path);
  assert.equal(calls.length, 0);
});

test("allows extension service worker without Origin when install id is valid", async () => {
  const res = await get(`/v1/token/${JUP}`, { origin: null });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.equal(calls.length, 1);
});

test("rejects bad input before any upstream call", async () => {
  for (const p of ["/v1/token/not-an-address", `/v1/token/${JUP}0OIl`, "/v1/token/nope/score", "/v1/pool/nope", "/v1/tokens"]) {
    assert.equal((await get(p)).status, 400, p);
  }
  assert.equal((await get("/v1/token/not-an-address/top-holders")).status, 400);
  const tooMany = await get(`/v1/tokens?mints=${uniqueMints(JUP, 51).join(",")}`);
  assert.equal(tooMany.status, 400);
  assert.match((await tooMany.json()).message, /at most 50/);
  assert.equal(calls.length, 0);
});

test("normalizes multi-token cache keys and ignores unknown query parameters", () => {
  const route = (path) => matchRoute(new URL(`https://p${path}`));
  assert.equal(route(`/v1/tokens?mints=${JUP},${SOL},${JUP}`).key, route(`/v1/tokens?mints=${SOL},${JUP}`).key);
  assert.equal(route(`/v1/token/${JUP}?x-api-key=steal`).upstream, `/tokens/v2/search?query=${JUP}`);
  assert.equal(route("/v1/new-meteora-pools/x"), null);
  assert.equal(route(`/v1/token/${JUP}/other`), null);
});

test("maps upstream errors safely and caches 404 briefly", async () => {
  upstream = () => Response.json([]); // how Jupiter says "unknown mint"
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
  assert.deepEqual(await (await get(`/v1/token/${JUP}`)).json(), { error: "upstream_error", message: "Jupiter request failed" });
});

test("enforces RL_INSTALL and RL_IP rate limits", async () => {
  const limited = { ...env, RL_INSTALL: { limit: async () => ({ success: false }) } };
  assert.equal((await get(`/v1/token/${JUP}`, { envOverride: limited })).status, 429);
  assert.equal((await get(`/v1/token/${JUP}`, { envOverride: limited, install: null })).status, 200); // no ID: only the IP limit
  assert.equal((await get(`/v1/token/${JUP}`, { envOverride: { ...env, RL_IP: limited.RL_INSTALL }, install: null })).status, 429);
  resetForTests(); calls.length = 0;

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

});

test("origin allowlist, CORS preflight, and Server-Timing headers", async () => {
  const e = { ALLOWED_ORIGINS: "chrome-extension://abc,moz-extension://*" };
  for (const [origin, id, expected] of [
    ["chrome-extension://abc", false, true], ["chrome-extension://abcd", true, false],
    ["moz-extension://1234", false, true], [null, false, false],
    [null, true, true], ["https://evil.example", true, false],
  ]) assert.equal(isAllowedOrigin(origin, e, id), expected);
  assert.equal(isAllowedOrigin(null, { ...e, ALLOW_NO_ORIGIN: "true" }), true);

  const preflight = await get(`/v1/token/${JUP}`, { method: "OPTIONS", install: null });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-headers"), "x-metagent-client, x-metagent-install");

  // Chromium sends no Origin: the fixed client header, or an older version's install ID, is then required
  const noOrigin = async (headers) => (await worker.fetch(new Request(`https://proxy.test/v1/token/${JUP}`, { headers }), env, waitCtx())).status;
  assert.deepEqual([await noOrigin({ "x-metagent-client": "1" }), await noOrigin({ "x-metagent-install": INSTALL }), await noOrigin({ "x-metagent-install": "nope" }), await noOrigin({})], [200, 200, 403, 403]);
  resetForTests();

  const miss = await get(`/v1/token/${JUP}`), hit = await get(`/v1/token/${JUP}`);
  assert.match(miss.headers.get("server-timing"), /^rl;dur=\d+, upstream;dur=\d+, total;dur=\d+$/);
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
    const url = `https://proxy.test/__cache/token/${JUP}`;
    stored.set(url, new Response(JSON.stringify({ data: { ok: true } }), { status: 200, headers: { age: "55" } }));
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
    tNow += 30_000;
    for (const m of mints.slice(1)) {
      const r = await get(`/v1/token/${m}`);
      assert.equal(r.status, 200);
    }
    // mints[0] expires at 61s (> 60s TTL) while mints[1..299] are 31s old (< 60s TTL)
    tNow += 31_000;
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

// --- /v1/token/:mint/score (CoinGecko Demo + KV) ---
test("score: one Demo call, then KV for everyone; unknown tokens are kept 1h; failures are never cached or leak the key", async () => {
  const scoreEnv = (kv) => ({ ...env, CG_DEMO_API_KEY: CG_KEY, LAUNCH_CACHE: kv });
  const ask = async (kv, path = `/v1/token/${JUP}/score`) => {
    const c = waitCtx();
    const res = await worker.fetch(new Request(`https://proxy.test${path}`, { headers: { origin: ORIGIN, "x-metagent-install": INSTALL } }), scoreEnv(kv), c);
    await Promise.all(c.pending);
    return res;
  };
  let kv = fakeKv();
  upstream = () => Response.json({ data: { attributes: { gt_score: 69.5, is_honeypot: "unknown", description: "x" } } });
  const res = await ask(kv);
  assert.deepEqual(await res.json(), { gtScore: 69.5, honeypot: null });
  assert.equal(res.headers.get("x-data-source"), "CoinGecko");
  assert.equal(calls[0].url, `https://api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}/info`);
  assert.equal(calls[0].headers["x-cg-demo-api-key"], CG_KEY);
  assert.equal(kv.store.get(`score:${JUP}`).options.expirationTtl, 6 * 3600);
  assert.equal((await ask(kv)).headers.get("x-cache"), "HIT-KV");
  assert.equal(calls.length, 1);

  for (const [raw, want] of [["yes", true], [true, true], ["no", false], [false, false], [null, null]]) {
    upstream = () => Response.json({ data: { attributes: { gt_score: "bad", is_honeypot: raw } } });
    assert.deepEqual(await (await ask(fakeKv())).json(), { gtScore: null, honeypot: want });
  }
  kv = fakeKv(); upstream = () => new Response("", { status: 404 });
  assert.equal((await ask(kv)).status, 200);
  assert.equal(kv.store.get(`score:${JUP}`).options.expirationTtl, 3600);
  for (const [reply, status] of [[() => new Response(CG_KEY, { status: 401 }), 502], [() => new Response("", { status: 429 }), 429], [() => new Response("x", { status: 200 }), 502], [() => { throw new Error("timeout"); }, 504]]) {
    kv = fakeKv(); upstream = reply;
    const failed = await ask(kv), text = await failed.text();
    assert.equal(failed.status, status); assert.equal(kv.store.size, 0);
    assert.ok(!text.includes(CG_KEY) && !JSON.stringify([...failed.headers]).includes(CG_KEY));
  }
  // A full KV quota doesn't fail the answer; without the Demo key only this route is off
  upstream = () => Response.json({ data: { attributes: { gt_score: 1 } } });
  assert.equal((await ask({ ...fakeKv(), get: async () => null, put: async () => { throw new Error("quota"); } })).status, 200);
  assert.equal((await get(`/v1/token/${JUP}/score`)).status, 500);
});
