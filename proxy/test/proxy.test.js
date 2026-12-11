import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker, { resetForTests, isAllowedOrigin } from "../src/index.js";
import { matchRoute, BadRequest } from "../src/routes.js";

const KEY = "CG-" + "fake".repeat(6); // fake, built at runtime so secret scanners do not flag it
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const POOL = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";
const ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const INSTALL = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
const env = { CG_API_KEY: KEY, ALLOWED_ORIGINS: "chrome-extension://*,moz-extension://*" };
const ctx = { waitUntil() {} };

/** @type {{ url: string, headers: Record<string, string> }[]} */
let calls;
let upstream; // (url) => Response

beforeEach(() => {
  resetForTests();
  calls = [];
  upstream = () => new Response(JSON.stringify({ data: { ok: true } }), { status: 200 });
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: { ...(init.headers || {}) } });
    return upstream(String(url));
  };
});

const get = (path, { origin = ORIGIN, install = INSTALL, method = "GET", envOverride = env } = {}) => {
  const headers = {};
  if (origin) headers.origin = origin;
  if (install) headers["x-metagent-install"] = install;
  return worker.fetch(new Request(`https://proxy.test${path}`, { method, headers }), envOverride, ctx);
};

test("forwards an allowlisted route with the key in a header only", async () => {
  const res = await get(`/v1/token/${JUP}/pools`);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}/pools?include=base_token,quote_token,dex&page=1`);
  assert.equal(calls[0].headers["x-cg-pro-api-key"], KEY);
  assert.ok(!calls[0].url.includes(KEY));
  assert.equal(res.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(res.headers.get("x-data-source"), "CoinGecko");
});

test("never returns the key in any response", async () => {
  const statuses = [200, 401, 404, 429, 500];
  for (const status of statuses) {
    resetForTests();
    upstream = () => new Response(`upstream said ${KEY}`, { status });
    const res = await get(`/v1/token/${JUP}`);
    const text = await res.text();
    assert.ok(!JSON.stringify([...res.headers]).includes(KEY), `header leak on ${status}`);
    if (status !== 200) assert.ok(!text.includes(KEY), `body leak on ${status}`);
  }
});

test("second request is served from memory without calling CoinGecko", async () => {
  await get(`/v1/token/${JUP}/info`);
  const res = await get(`/v1/token/${JUP}/info`);
  assert.equal(res.headers.get("x-cache"), "HIT-MEMORY");
  assert.equal(calls.length, 1);
});

test("simultaneous identical requests share one upstream call", async () => {
  let release;
  upstream = () => new Promise((r) => { release = () => r(new Response("{}", { status: 200 })); });
  const a = get(`/v1/pool/${POOL}`);
  const b = get(`/v1/pool/${POOL}`);
  await new Promise((r) => setTimeout(r, 10));
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.status, 200);
  assert.equal(rb.status, 200);
  assert.equal(calls.length, 1);
});

test("refuses unknown routes, other origins and missing install ids", async () => {
  assert.equal((await get("/v1/search?q=x")).status, 404);
  assert.equal((await get("/api/v3/ping")).status, 404);
  assert.equal((await get(`/v1/token/${JUP}`, { origin: "https://evil.example" })).status, 403);
  assert.equal((await get(`/v1/token/${JUP}`, { origin: null, install: null })).status, 403, "no origin and no install id");
  assert.equal((await get(`/v1/token/${JUP}`, { origin: null, install: "not-a-uuid" })).status, 403);
  assert.equal((await get(`/v1/token/${JUP}`, { install: null })).status, 400);
  assert.equal((await get(`/v1/token/${JUP}`, { install: "not-a-uuid" })).status, 400);
  assert.equal((await get(`/v1/token/${JUP}`, { method: "POST" })).status, 405);
  assert.equal(calls.length, 0);
});

// Chrome's extension service worker sends no Origin for hosts in host_permissions (seen 4 Dec 2026 in
// the live e2e tests: every proxy call was refused until this)
test("a request without Origin but with a valid install id is the extension's service worker: allowed", async () => {
  const res = await get(`/v1/token/${JUP}/pools`, { origin: null });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), null, "no Origin, so no CORS header to send");
  assert.equal(calls.length, 1);
});

test("rejects bad input before calling CoinGecko", async () => {
  for (const path of [
    "/v1/token/not-an-address",
    `/v1/token/${JUP}0OIl`, // characters outside base58
    `/v1/pool/${POOL}/ohlcv/week`,
    `/v1/pool/${POOL}/ohlcv/hour?aggregate=7`,
    `/v1/pool/${POOL}/ohlcv/hour?limit=5000`,
    `/v1/token/${JUP}/pools?page=-1`,
    "/v1/tokens",
    `/v1/tokens?mints=${Array(51).fill(0).map((_, i) => JUP.slice(0, -2) + String(i).padStart(2, "1")).join(",")}`,
  ]) {
    assert.equal((await get(path)).status, 400, path);
  }
  assert.equal(calls.length, 0);
});

test("drops query parameters the route does not know", () => {
  const r = matchRoute(new URL(`https://p/v1/pool/${POOL}/trades?x_cg_pro_api_key=steal&min_usd=100`));
  assert.equal(r.upstream, `/onchain/networks/solana/pools/${POOL}/trades?trade_volume_in_usd_greater_than=100`);
});

test("multi-token route sorts and removes duplicates so the cache key is stable", () => {
  const other = "So11111111111111111111111111111111111111112";
  const a = matchRoute(new URL(`https://p/v1/tokens?mints=${JUP},${other},${JUP}`));
  const b = matchRoute(new URL(`https://p/v1/tokens?mints=${other},${JUP}`));
  assert.equal(a.upstream, b.upstream);
});

test("ohlcv route builds the expected upstream query", () => {
  const r = matchRoute(new URL(`https://p/v1/pool/${POOL}/ohlcv/hour?limit=1000&before_timestamp=1796331600`));
  assert.equal(r.upstream, `/onchain/networks/solana/pools/${POOL}/ohlcv/hour?aggregate=1&limit=1000&before_timestamp=1796331600&token=base&currency=usd`);
  assert.throws(() => matchRoute(new URL(`https://p/v1/pool/${POOL}/ohlcv/day?aggregate=4`)), BadRequest);
  const inToken = matchRoute(new URL(`https://p/v1/pool/${POOL}/ohlcv/day?currency=token&limit=1000`));
  assert.equal(inToken.upstream, `/onchain/networks/solana/pools/${POOL}/ohlcv/day?aggregate=1&limit=1000&token=base&currency=token`);
  assert.throws(() => matchRoute(new URL(`https://p/v1/pool/${POOL}/ohlcv/day?currency=eur`)), BadRequest);
});

test("new Meteora pools route: one fixed upstream query, whatever the caller adds", async () => {
  const plain = matchRoute(new URL("https://p/v1/new-meteora-pools"));
  const extra = matchRoute(new URL("https://p/v1/new-meteora-pools?since=1&networks=eth&dexes=raydium"));
  assert.equal(plain.upstream, "/onchain/pools/megafilter?networks=solana&dexes=meteora,meteora-damm-v2&sort=pool_created_at_desc&page=1");
  assert.equal(extra.upstream, plain.upstream); // same cache entry for every install
  assert.equal(plain.ttl, 30);
  assert.equal(matchRoute(new URL("https://p/v1/new-meteora-pools/x")), null);
  const res = await get("/v1/new-meteora-pools");
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, "https://pro-api.coingecko.com/api/v3" + plain.upstream);
});

test("top Meteora pools route: one fixed upstream query, whatever the caller adds", async () => {
  const plain = matchRoute(new URL("https://p/v1/top-meteora-pools"));
  const extra = matchRoute(new URL("https://p/v1/top-meteora-pools?sort=pool_created_at_desc&dexes=raydium&page=9"));
  assert.equal(plain.name, "top_meteora_pools");
  assert.equal(plain.upstream, "/onchain/pools/megafilter?networks=solana&dexes=meteora,meteora-damm-v2&sort=h24_volume_usd_desc&page=1&include=base_token,quote_token");
  assert.equal(extra.upstream, plain.upstream); // same cache entry for every install
  assert.equal(plain.ttl, 30);
  assert.equal(matchRoute(new URL("https://p/v1/top-meteora-pools/x")), null);
  const res = await get("/v1/top-meteora-pools");
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, "https://pro-api.coingecko.com/api/v3" + plain.upstream);
});

test("maps CoinGecko errors to safe responses", async () => {
  upstream = () => new Response("", { status: 404 });
  assert.equal((await get(`/v1/token/${JUP}`)).status, 404);
  resetForTests();
  upstream = () => new Response("", { status: 429, headers: { "retry-after": "12" } });
  const limited = await get(`/v1/token/${JUP}`);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "12");
  resetForTests();
  upstream = () => new Response("", { status: 401 });
  const body = await (await get(`/v1/token/${JUP}`)).json();
  assert.deepEqual(body, { error: "upstream_error", message: "CoinGecko request failed" });
});

test("caches a 404 briefly so missing tokens do not burn calls", async () => {
  upstream = () => new Response("", { status: 404 });
  await get(`/v1/token/${JUP}`);
  await get(`/v1/token/${JUP}`);
  assert.equal(calls.length, 1);
});

test("returns 429 when a rate limiter says no, without calling CoinGecko", async () => {
  const limited = { ...env, RL_INSTALL: { limit: async () => ({ success: false }) } };
  const res = await get(`/v1/token/${JUP}`, { envOverride: limited });
  assert.equal(res.status, 429);
  assert.equal(calls.length, 0);
});

test("refuses to run without a key", async () => {
  const res = await get(`/v1/token/${JUP}`, { envOverride: { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS } });
  assert.equal(res.status, 500);
  assert.equal(calls.length, 0);
});

test("origin allowlist: prefix entries and exact entries", () => {
  const e = { ALLOWED_ORIGINS: "chrome-extension://abc,moz-extension://*" };
  assert.equal(isAllowedOrigin("chrome-extension://abc", e), true);
  assert.equal(isAllowedOrigin("chrome-extension://abcd", e), false);
  assert.equal(isAllowedOrigin("moz-extension://1234", e), true);
  assert.equal(isAllowedOrigin(null, e), false);
  assert.equal(isAllowedOrigin(null, e, INSTALL), true, "no Origin + a valid install id");
  assert.equal(isAllowedOrigin(null, e, "nope"), false);
  assert.equal(isAllowedOrigin("https://evil.example", e, INSTALL), false, "a page's Origin is still checked");
  assert.equal(isAllowedOrigin(null, { ...e, ALLOW_NO_ORIGIN: "true" }), true);
});

test("CORS preflight answers for allowed origins", async () => {
  const res = await get(`/v1/token/${JUP}`, { method: "OPTIONS", install: null });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-headers"), "x-metagent-install");
});

test("Server-Timing reports each step's duration and nothing else", async () => {
  const miss = await get(`/v1/token/${JUP}/pools`);
  const missTiming = miss.headers.get("server-timing");
  assert.match(missTiming, /^rl;dur=\d+, cg;dur=\d+, total;dur=\d+$/);
  const hit = await get(`/v1/token/${JUP}/pools`);
  assert.match(hit.headers.get("server-timing"), /^rl;dur=\d+, total;dur=\d+$/);
  for (const t of [missTiming, hit.headers.get("server-timing")]) {
    assert.ok(!t.includes(JUP) && !t.includes(KEY), "no address or key in the header");
  }
});

// ── #11 /v1/token-logos (Jupiter) ──
const SOL = "So11111111111111111111111111111111111111112";
const jupIcon = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;

test("token-logos asks Jupiter keyless and keeps only icons on Jupiter's image host", async () => {
  upstream = () => Response.json([
    { id: SOL, icon: ` ${jupIcon(SOL)} ` },
    { id: JUP, icon: "https://ipfs.io/ipfs/abc" },
    { id: POOL, icon: jupIcon(POOL) }, // not asked: ignored
  ]);
  const res = await get(`/v1/token-logos?mints=${SOL},${JUP},${SOL}`, { envOverride: { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { logos: { [SOL]: jupIcon(SOL), [JUP]: null } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://lite-api.jup.ag/tokens/v2/search?query=${JUP},${SOL}`);
  assert.equal(calls[0].headers["x-api-key"], undefined);
  assert.equal(res.headers.get("x-data-source"), "Jupiter");
  assert.equal(res.headers.get("cache-control"), "max-age=86400");
  // Same set in another order: from memory
  await get(`/v1/token-logos?mints=${JUP},${SOL}`, { envOverride: { ALLOWED_ORIGINS: env.ALLOWED_ORIGINS } });
  assert.equal(calls.length, 1);
});

test("token-logos uses the keyed Jupiter host when JUP_API_KEY is set, never echoing the key", async () => {
  const jupKey = "jup-" + "fake".repeat(5);
  upstream = () => new Response(`bad key ${jupKey}`, { status: 500 });
  const res = await get(`/v1/token-logos?mints=${SOL}`, { envOverride: { ...env, JUP_API_KEY: jupKey } });
  assert.equal(res.status, 502);
  assert.ok(calls[0].url.startsWith("https://api.jup.ag/tokens/v2/search?query="));
  assert.equal(calls[0].headers["x-api-key"], jupKey);
  assert.ok(!(await res.text()).includes(jupKey));
});

test("token-logos: bad input is 400; a non-array answer is 502 and not cached", async () => {
  for (const q of ["", "mints=", "mints=nope", `mints=${Array.from({ length: 101 }, (_, i) => `${SOL.slice(0, 40)}${String(i).padStart(3, "1")}`).join(",")}`]) {
    assert.equal((await get(`/v1/token-logos?${q}`)).status, 400, q.slice(0, 30));
  }
  upstream = () => Response.json({ error: "oops" });
  assert.equal((await get(`/v1/token-logos?mints=${SOL}`)).status, 502);
  upstream = () => Response.json([{ id: SOL, icon: jupIcon(SOL) }]);
  assert.equal((await get(`/v1/token-logos?mints=${SOL}`)).status, 200);
  assert.equal(calls.length, 2);
});
