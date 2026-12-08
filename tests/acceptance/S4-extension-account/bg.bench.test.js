// Hidden benchmark S4 (background side): messages through src/background.js in the tests/load.js sandbox,
// account API answered by a fake (fakeapi.mjs). Tests only behaviour stated in the S4 brief.
// Time zone is chosen so the local calendar date differs from the UTC date right now.
{
  const h = new Date().getUTCHours();
  process.env.TZ = h >= 12 ? "Pacific/Kiritimati" : "Etc/GMT+12";
}
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { createFakeApi, API, utcDay, canonicalKey } from "./fakeapi.mjs";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon/MetAgent");
const { loadBackground } = await import(pathToFileURL(path.join(REPO, "tests/load.js")).href);
// Storage key names, read once from the modules (no listeners registered)
const PROBE = loadBackground({});
const ACC = PROBE.KEYS?.account;

// Not within 20 min of UTC midnight (day arithmetic below assumes a stable UTC date)
{
  const n = new Date();
  const left = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1) - n.getTime();
  if (left < 20 * 60_000) await new Promise((r) => setTimeout(r, left + 5000));
}

const plain = (v) => JSON.parse(JSON.stringify(v ?? null));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, { timeout = 4000, msg = "condition" } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`timed out waiting for ${msg}`);
    await sleep(25);
  }
}

const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL = "So11111111111111111111111111111111111111112";
const DLMM = "9668bbdqZc4VHzaV23h3htnvbnaHXPzxbxjsVwotpwTf";

// Non-account APIs: enough for one successful scan; everything else 404
function otherApis() {
  const calls = [];
  const fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input?.url ?? String(input);
    calls.push({ url, init: { headers: Object.fromEntries(new Headers(init.headers || {}).entries()), body: typeof init.body === "string" ? init.body : "" } });
    const tok = { address: MINT, symbol: "TKN", name: "Token" };
    let json; let status = 200;
    if (url.includes("api.dexscreener.com/latest/dex/tokens/")) {
      json = { pairs: [{ chainId: "solana", dexId: "meteora", labels: ["DLMM"], pairAddress: DLMM, baseToken: tok,
        quoteToken: { address: SOL, symbol: "SOL", name: "Wrapped SOL" }, priceUsd: "0.001", priceNative: "0.00001",
        volume: { h24: 5000 }, liquidity: { usd: 20000 }, marketCap: 1_000_000 }] };
    } else if (url.includes("dlmm.datapi.meteora.ag/pools?query=")) {
      json = { data: [{ address: DLMM, current_price: 0.00001, tvl: "21000", fees: { "24h": "50" }, fee_tvl_ratio: { "24h": "0.24" },
        pool_config: { bin_step: 80, base_fee_pct: 1 }, volume: { "24h": 5000 },
        token_x: { address: MINT, symbol: "TKN", price: 0.001, holders: 1200, market_cap: 1_000_000 }, token_y: { address: SOL, symbol: "SOL", price: 100 } }] };
    } else if (url.includes("damm-v2.datapi.meteora.ag/pools?query=")) {
      json = { data: [] };
    } else if (url.includes("solana-rpc.publicnode.com")) {
      json = { result: { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        data: { parsed: { type: "mint", info: { freezeAuthority: null, mintAuthority: null, decimals: 6, supply: "1" } } } } } };
    } else { status = 404; json = {}; }
    return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

function setup({ local = {}, fake = createFakeApi() } = {}) {
  let offset = 0;
  const data = { local: structuredClone(local), sync: {}, session: {} };
  const changeListeners = [];
  const area = (name) => ({
    async get(keys) {
      const out = {};
      if (keys == null) return structuredClone(data[name]);
      if (typeof keys === "object" && !Array.isArray(keys)) {
        for (const [k, d] of Object.entries(keys)) out[k] = k in data[name] ? structuredClone(data[name][k]) : d;
        return out;
      }
      for (const k of [].concat(keys)) if (k in data[name]) out[k] = structuredClone(data[name][k]);
      return out;
    },
    async set(obj) {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) changes[k] = { oldValue: data[name][k], newValue: structuredClone(v) };
      Object.assign(data[name], structuredClone(obj));
      for (const fn of changeListeners) { try { fn(changes, name); } catch {} }
    },
    async remove(keys) {
      const changes = {};
      for (const k of [].concat(keys)) if (k in data[name]) { changes[k] = { oldValue: data[name][k] }; delete data[name][k]; }
      for (const fn of changeListeners) { try { fn(changes, name); } catch {} }
    },
    async clear() { data[name] = {}; },
  });
  const logs = [];
  const capture = (level) => (...args) => logs.push(`${level}: ${args.map((a) => { try { return typeof a === "string" ? a : (a instanceof Error ? `${a.message} ${a.stack}` : JSON.stringify(a)); } catch { return String(a); } }).join(" ")}`);
  const fakeConsole = { log: capture("log"), info: capture("info"), warn: capture("warn"), error: capture("error"), debug: capture("debug"), trace: capture("trace") };
  let onMessage = null;
  const alarmListeners = [];
  const alarmsCreated = [];
  const event = { addListener() {}, removeListener() {}, hasListener() { return false; } };
  const api = {
    storage: { local: area("local"), sync: area("sync"), session: area("session"), onChanged: { addListener: (fn) => changeListeners.push(fn), removeListener() {} } },
    tabs: { query: async () => [], sendMessage: async () => ({ shown: true }), create: async () => ({}) },
    runtime: { onMessage: { addListener: (fn) => { onMessage = fn; } }, onInstalled: event, onStartup: event, id: "bench",
      getURL: (p) => `chrome-extension://bench/${p}`, getPlatformInfo: async () => ({ os: "mac", arch: "arm" }), getManifest: () => ({ version: "1.6.1" }) },
    action: { onClicked: event, openPopup: async () => {} },
    alarms: { get: async () => undefined, getAll: async () => [], create(name, info) { alarmsCreated.push({ name, info }); }, clear: async () => true, onAlarm: { addListener: (fn) => alarmListeners.push(fn) } },
    declarativeNetRequest: { updateSessionRules: async () => {}, getSessionRules: async () => [] },
  };
  const other = otherApis();
  const realNow = Date.now;
  const M = loadBackground({
    fetch: fake.fetchFor(other.fetch), extApi: api, now: () => realNow() + offset, router: true,
    globals: { console: fakeConsole, AbortSignal, DOMException, Headers, Request, Response, Event, EventTarget,
      navigator: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", platform: "MacIntel", language: "en-US", onLine: true } },
  });
  const MSG = M.MSG;
  const KEYS = M.KEYS;
  const send = (msg, { timeout = 12000 } = {}) => new Promise((resolve, reject) => {
    let done = false;
    const respond = (r) => { if (!done) { done = true; resolve(plain(r)); } };
    // Content-script messages come from a tab; everything else from the popup (an extension page)
    const fromTab = [MSG.FETCH_POOLS, MSG.STATS_POOL_OPEN].includes(msg.type);
    const sender = fromTab ? { id: "bench", tab: { id: 7, url: "https://dexscreener.com/" }, url: "https://dexscreener.com/" }
      : { id: "bench", url: "chrome-extension://bench/popup.html", origin: "chrome-extension://bench" };
    const kept = onMessage(msg, sender, respond);
    if (kept !== true) setTimeout(() => { if (!done) { done = true; resolve(undefined); } }, 30);
    else setTimeout(() => { if (!done) { done = true; reject(new Error(`no reply to ${msg.type} within ${timeout} ms`)); } }, timeout);
  });
  const fireAlarms = async () => {
    const names = new Set(["pool_notifier", ...alarmsCreated.map((a) => a.name)]);
    for (const name of names) for (const fn of alarmListeners) { try { fn({ name, scheduledTime: Date.now() }); } catch {} }
  };
  const statsPosts = () => fake.calls.filter((c) => c.route === "stats_post");
  return { M, MSG, KEYS, data, send, fake, other, logs, alarmsCreated, fireAlarms, statsPosts, tick: (ms) => { offset += ms; } };
}

// Secrets never logged, never sent elsewhere, never in URLs, never in storage.sync/session
function assertSafety(env, extraSecrets = []) {
  const acc = env.data.local[env.KEYS.account];
  const secrets = [...extraSecrets];
  if (acc?.deviceToken) secrets.push(acc.deviceToken);
  if (acc?.accountKey) secrets.push(acc.accountKey, acc.accountKey.replace(/^MA-/, "").replace(/-/g, ""));
  for (const d of env.fake.devices.values()) secrets.push(d.token);
  for (const a of env.fake.accounts.values()) secrets.push(a.key);
  for (const s of secrets) {
    for (const line of env.logs) assert.ok(!line.includes(s), `a secret was logged: ${line.slice(0, 120)}`);
    for (const c of env.other.calls) assert.ok(!JSON.stringify(c).includes(s), `a secret was sent to ${c.url}`);
    for (const c of env.fake.calls) assert.ok(!c.url.includes(s), `a secret was put in a URL: ${c.method} ${c.path}`);
    for (const area of ["sync", "session"]) assert.ok(!JSON.stringify(env.data[area]).includes(s), `a secret is in storage.${area}`);
  }
  for (const area of ["sync", "session"]) assert.ok(!(env.KEYS.account in env.data[area]), `KEYS.account in storage.${area}`);
}

const accountGet = (env) => env.send({ type: env.MSG.ACCOUNT_GET });
const installLocal = () => crypto.randomUUID();
const legacyStats = (days, older = { scans: 0, opens: 0 }) => ({ days, older, recent: {} });
const pick = (s) => ({ scans: s.scans, poolOpens: s.poolOpens, timeSavedSec: s.timeSavedSec, scope: s.scope, period: s.period });

// ───────────────────────── interfaces ─────────────────────────
test("protocol: ACCOUNT_API_URL, the ACCOUNT_* messages, KEYS.account; manifest host permission", () => {
  const env = setup();
  assert.equal(env.M.ACCOUNT_API_URL, API);
  for (const n of ["ACCOUNT_GET", "ACCOUNT_KEY", "ACCOUNT_DEVICES", "ACCOUNT_REMOVE_DEVICE", "ACCOUNT_RESTORE"]) {
    assert.equal(typeof env.MSG[n], "string", `MSG.${n} missing`);
  }
  assert.equal(new Set(Object.values(env.MSG)).size, Object.values(env.MSG).length, "message names are unique");
  assert.equal(typeof env.KEYS.account, "string");
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, "src/manifest.json"), "utf8"));
  assert.ok((manifest.host_permissions || []).some((p) => p.startsWith(API + "/")), "host_permissions include ACCOUNT_API_URL");
});

// ───────────────────────── silent signup ─────────────────────────
test("first ACCOUNT_GET signs up with KEYS.installId and a label, stores the reply, returns ready + plan from /v1/me", async () => {
  const iid = installLocal();
  const env = setup({ local: { metagent_install_id: iid } });
  const r = await accountGet(env);
  assert.equal(r?.ok, true, JSON.stringify(r));
  assert.equal(r.status, "ready");
  assert.equal(r.plan, "free");
  const signups = env.fake.calls.filter((c) => c.route === "signup");
  assert.equal(signups.length, 1, "one signup");
  assert.equal(signups[0].method, "POST");
  assert.equal(signups[0].body?.installId, iid, "signup uses KEYS.installId");
  const label = signups[0].body?.label;
  assert.ok(typeof label === "string" && label.trim().length > 0 && label.length <= 40, `label ${JSON.stringify(label)}`);
  const stored = env.data.local[env.KEYS.account];
  const dev = [...env.fake.devices.values()][0];
  const acc = env.fake.accounts.get(dev.accountId);
  assert.deepEqual({ accountId: stored?.accountId, deviceId: stored?.deviceId, deviceToken: stored?.deviceToken, accountKey: stored?.accountKey },
    { accountId: acc.id, deviceId: dev.id, deviceToken: dev.token, accountKey: acc.key });
  assert.equal(r.deviceId, dev.id);
  const me = env.fake.calls.filter((c) => c.route === "me");
  assert.ok(me.length >= 1 && me.every((c) => c.auth === `Bearer ${dev.token}`), "GET /v1/me with the device token");
  assertSafety(env);
});

test("without a stored install id, the one signed up with ends up in KEYS.installId", async () => {
  const env = setup();
  const r = await accountGet(env);
  assert.equal(r?.status, "ready");
  const sent = env.fake.calls.find((c) => c.route === "signup")?.body?.installId;
  assert.ok(sent);
  assert.equal(env.data.local[env.KEYS.installId], sent);
});

test("with a stored account ACCOUNT_GET does not sign up again; it calls GET /v1/me", async () => {
  const fake = createFakeApi();
  const iid = installLocal();
  const acc = fake.createAccount(iid);
  const env = setup({ fake, local: { metagent_install_id: iid, [ACC]: acc } });
  const r = await accountGet(env);
  assert.deepEqual({ ok: r?.ok, status: r?.status, plan: r?.plan, deviceId: r?.deviceId }, { ok: true, status: "ready", plan: "free", deviceId: acc.deviceId });
  assert.equal(fake.calls.filter((c) => c.route === "signup").length, 0);
  assert.ok(fake.calls.some((c) => c.route === "me" && c.auth === `Bearer ${acc.deviceToken}`));
  await accountGet(env);
  assert.equal(fake.calls.filter((c) => c.route === "signup").length, 0);
});

test("signup 409 install_exists → new install id stored, one more signup with it", async () => {
  const fake = createFakeApi();
  const iid = installLocal();
  fake.takenInstalls.add(iid);
  const env = setup({ fake, local: { metagent_install_id: iid } });
  const r = await accountGet(env);
  assert.equal(r?.status, "ready", JSON.stringify(r));
  const signups = fake.calls.filter((c) => c.route === "signup");
  assert.equal(signups.length, 2, `signups: ${signups.length}`);
  assert.equal(signups[0].body.installId, iid);
  const fresh = env.data.local[env.KEYS.installId];
  assert.ok(fresh && fresh !== iid, "a new install id is stored");
  assert.equal(signups[1].body.installId, fresh);
  assert.equal(env.data.local[env.KEYS.account]?.deviceId, r.deviceId);
});

test("GET /v1/me 401 → stored account deleted; next ACCOUNT_GET signs up fresh", async () => {
  const fake = createFakeApi();
  const iid = installLocal();
  const stale = { accountId: "acc_gone", deviceId: "dev_gone", deviceToken: crypto.randomBytes(32).toString("base64url"), accountKey: "MA-AAAA-BBBB-CCCC-DDDD-EEEE-FFFF" };
  const env = setup({ fake, local: { metagent_install_id: iid, [ACC]: stale } });
  await accountGet(env);
  await sleep(50);
  const now = env.data.local[env.KEYS.account];
  assert.ok(!now || now.deviceToken !== stale.deviceToken, "stale account must be deleted (or replaced)");
  const r2 = await accountGet(env);
  assert.equal(r2?.status, "ready", JSON.stringify(r2));
  const acc = env.data.local[env.KEYS.account];
  assert.ok(acc && acc.deviceToken !== stale.deviceToken && acc.accountId !== stale.accountId, "fresh account stored");
  assert.ok(fake.calls.some((c) => c.route === "signup"), "signed up");
  assertSafety(env, [stale.deviceToken]);
});

for (const mode of ["down", 500, 503, 429, "hang"]) {
  test(`account API ${mode}: ACCOUNT_GET → offline, stored account untouched, nothing else affected`, { timeout: 40000 }, async () => {
    // (a) no account yet
    {
      const fake = createFakeApi();
      fake.mode["*"] = mode;
      const env = setup({ fake, local: { metagent_install_id: installLocal() } });
      const t0 = Date.now();
      const r = await accountGet(env);
      assert.deepEqual({ ok: r?.ok, status: r?.status }, { ok: true, status: "offline" }, JSON.stringify(r));
      assert.ok(Date.now() - t0 <= 9500, `reply took ${Date.now() - t0} ms (timeout must be ≤ 8 s)`);
      assert.ok(!(env.KEYS.account in env.data.local), "no account stored");
      const s = await env.send({ type: env.MSG.GET_STATS, period: "7d" });
      assert.equal(s?.success, true);
      assert.equal(s.stats.scope, "local");
      assert.deepEqual(await env.send({ type: env.MSG.STATS_POOL_OPEN }), { ok: true });
      assert.ok(!env.logs.some((l) => /Uncaught|unhandled/i.test(l)), "no unhandled errors");
    }
    // (b) stored account, /v1/me fails
    {
      const fake = createFakeApi();
      const iid = installLocal();
      const acc = fake.createAccount(iid);
      fake.mode["*"] = mode;
      const env = setup({ fake, local: { metagent_install_id: iid, [ACC]: structuredClone(acc) } });
      const t0 = Date.now();
      const r = await accountGet(env);
      assert.deepEqual({ ok: r?.ok, status: r?.status }, { ok: true, status: "offline" }, JSON.stringify(r));
      assert.ok(Date.now() - t0 <= 9500, `reply took ${Date.now() - t0} ms`);
      await sleep(50);
      assert.deepEqual(env.data.local[env.KEYS.account], acc, "stored account untouched");
      assert.equal(fake.calls.filter((c) => c.route === "signup").length, 0, "no signup while offline with an account");
    }
  });
}

test("two ACCOUNT_GETs at the same moment create one account", async () => {
  const env = setup({ local: { metagent_install_id: installLocal() } });
  const [a, b] = await Promise.all([accountGet(env), accountGet(env)]);
  assert.equal(a?.status, "ready"); assert.equal(b?.status, "ready");
  assert.equal(env.fake.calls.filter((c) => c.route === "signup").length, 1, "exactly one signup");
  assert.equal(env.fake.accounts.size, 1);
  assert.equal(a.deviceId, b.deviceId);
});

// ───────────────────────── stats in UTC + sync ─────────────────────────
test("local stats count per UTC day: a pool open today is uploaded under today's UTC date", async () => {
  const env = setup({ local: { metagent_install_id: installLocal() } });
  assert.deepEqual(await env.send({ type: env.MSG.STATS_POOL_OPEN }), { ok: true });
  await sleep(30);
  await accountGet(env);
  const post = await waitFor(() => env.statsPosts()[0], { msg: "POST /v1/stats after signup" });
  const days = post.body?.days || [];
  assert.deepEqual(days.map((d) => ({ day: d.day, scans: d.scans, opens: d.opens })), [{ day: utcDay(0), scans: 0, opens: 1 }],
    `TZ=${process.env.TZ}: expected the UTC date ${utcDay(0)}`);
});

test("after signup: full upload of all local days inside the 365-day window, with the device token", async () => {
  const local = { metagent_install_id: installLocal(), metagent_stats: legacyStats({
    [utcDay(-1)]: { scans: 2, opens: 1 }, [utcDay(-10)]: { scans: 3, opens: 0 }, [utcDay(-364)]: { scans: 1, opens: 1 },
    [utcDay(-365)]: { scans: 4, opens: 4 }, [utcDay(-400)]: { scans: 5, opens: 5 },
  }, { scans: 7, opens: 0 }) };
  const env = setup({ local });
  const r = await accountGet(env);
  assert.equal(r?.status, "ready");
  await waitFor(() => env.statsPosts().length, { msg: "POST /v1/stats" });
  await sleep(200);
  const tok = env.data.local[env.KEYS.account].deviceToken;
  const up = new Map();
  for (const c of env.statsPosts()) {
    assert.equal(c.auth, `Bearer ${tok}`);
    for (const d of c.body.days) up.set(d.day, { scans: d.scans, opens: d.opens });
  }
  assert.deepEqual(up.get(utcDay(-1)), { scans: 2, opens: 1 });
  assert.deepEqual(up.get(utcDay(-10)), { scans: 3, opens: 0 });
  assert.deepEqual(up.get(utcDay(-364)), { scans: 1, opens: 1 });
  assert.ok(!up.has(utcDay(-365)) && !up.has(utcDay(-400)), "days outside the window are not sent");
  for (const c of env.statsPosts()) assert.ok(c.body.days.every((d) => d.day >= utcDay(-364) && d.day <= utcDay(1)), "only window days");
  assertSafety(env);
});

test("GET_STATS with an account: account-wide sums per period, scope account; unsent local counts added", async () => {
  const local = { metagent_install_id: installLocal(), metagent_stats: legacyStats({
    [utcDay(-1)]: { scans: 2, opens: 1 }, [utcDay(-10)]: { scans: 3, opens: 0 }, [utcDay(-364)]: { scans: 1, opens: 1 },
    [utcDay(-400)]: { scans: 5, opens: 5 },
  }, { scans: 7, opens: 0 }) };
  const env = setup({ local });
  await accountGet(env);
  await waitFor(() => env.statsPosts().length, { msg: "upload" });
  await sleep(200);
  const acc = env.data.local[env.KEYS.account];
  // another device of the same account
  const other = env.fake.addDevice(acc.accountId);
  env.fake.putStats(acc.accountId, other.id, utcDay(-1), 10, 0);
  env.fake.putStats(acc.accountId, other.id, utcDay(-40), 0, 6);
  const t = (s, o) => s * 30 + o * 20;
  let r = await env.send({ type: env.MSG.GET_STATS, period: "7d" });
  assert.equal(r?.success, true);
  assert.deepEqual(pick(r.stats), { period: "7d", scans: 12, poolOpens: 1, timeSavedSec: t(12, 1), scope: "account" });
  r = await env.send({ type: env.MSG.GET_STATS, period: "30d" });
  assert.deepEqual(pick(r.stats), { period: "30d", scans: 15, poolOpens: 1, timeSavedSec: t(15, 1), scope: "account" });
  r = await env.send({ type: env.MSG.GET_STATS, period: "all" });
  assert.deepEqual(pick(r.stats), { period: "all", scans: 16, poolOpens: 8, timeSavedSec: t(16, 8), scope: "account" });
  assert.ok(env.fake.calls.some((c) => c.route === "stats_get" && c.auth === `Bearer ${acc.deviceToken}`), "GET /v1/stats called");

  // Local counts not yet uploaded are included (pool opens today, and no upload outside alarm/signup/restore)
  const postsBefore = env.statsPosts().length;
  await env.send({ type: env.MSG.STATS_POOL_OPEN });
  await env.send({ type: env.MSG.STATS_POOL_OPEN });
  await sleep(300);
  assert.equal(env.statsPosts().length, postsBefore, "a pool open does not upload right away");
  r = await env.send({ type: env.MSG.GET_STATS, period: "7d" });
  assert.deepEqual(pick(r.stats), { period: "7d", scans: 12, poolOpens: 3, timeSavedSec: t(12, 3), scope: "account" });
});

test("GET_STATS: server stats unreachable or no account → local numbers, scope local", async () => {
  const local = { metagent_install_id: installLocal(), metagent_stats: legacyStats({ [utcDay(-1)]: { scans: 2, opens: 1 }, [utcDay(-10)]: { scans: 3, opens: 0 } }) };
  const fake = createFakeApi();
  fake.mode.signup = 500;
  const env = setup({ fake, local });
  let r = await env.send({ type: env.MSG.GET_STATS, period: "30d" });
  assert.deepEqual(pick(r.stats), { period: "30d", scans: 5, poolOpens: 1, timeSavedSec: 170, scope: "local" });
  const fake2 = createFakeApi();
  const iid = installLocal();
  const acc = fake2.createAccount(iid);
  fake2.mode.stats_get = 503;
  const env2 = setup({ fake: fake2, local: { ...structuredClone(local), metagent_install_id: iid, [ACC]: acc } });
  r = await env2.send({ type: env2.MSG.GET_STATS, period: "7d" });
  assert.equal(r?.success, true);
  assert.deepEqual(pick(r.stats), { period: "7d", scans: 2, poolOpens: 1, timeSavedSec: 80, scope: "local" });
});

test("alarm sync: only changed days are uploaded; a failed upload is retried with nothing lost", async () => {
  const local = { metagent_install_id: installLocal(), metagent_stats: legacyStats({ [utcDay(-1)]: { scans: 2, opens: 1 }, [utcDay(-10)]: { scans: 3, opens: 0 } }) };
  const env = setup({ local });
  await accountGet(env);
  await waitFor(() => env.statsPosts().length, { msg: "initial upload" });
  await sleep(300);
  for (const a of env.alarmsCreated.filter((x) => x.name !== "pool_notifier")) {
    const p = a.info?.periodInMinutes, d = a.info?.delayInMinutes;
    if (p != null) assert.ok(p >= 15, `alarm ${a.name} runs every ${p} min (< 15)`);
    void d;
  }
  // change today, then let the sync run
  await env.send({ type: env.MSG.STATS_POOL_OPEN });
  await env.send({ type: env.MSG.STATS_POOL_OPEN });
  await sleep(50);
  let n = env.statsPosts().length;
  env.tick(16 * 60_000);
  await env.fireAlarms();
  await waitFor(() => env.statsPosts().length > n, { msg: "upload on the sync alarm" });
  await sleep(200);
  let sent = env.statsPosts().slice(n).flatMap((c) => c.body.days);
  assert.deepEqual(sent.map((d) => ({ day: d.day, scans: d.scans, opens: d.opens })), [{ day: utcDay(0), scans: 0, opens: 2 }], "only today changed");

  // nothing changed: nothing (or an empty list) is sent
  n = env.statsPosts().length;
  env.tick(16 * 60_000);
  await env.fireAlarms();
  await sleep(400);
  assert.deepEqual(env.statsPosts().slice(n).flatMap((c) => c.body.days), [], "no changed days → no day sent");

  // failed upload, then retry
  env.fake.mode.stats_post = 503;
  await env.send({ type: env.MSG.STATS_POOL_OPEN });
  await sleep(50);
  env.tick(16 * 60_000);
  await env.fireAlarms();
  await sleep(400);
  delete env.fake.mode.stats_post;
  n = env.statsPosts().length;
  env.tick(16 * 60_000);
  await env.fireAlarms();
  await waitFor(() => env.statsPosts().slice(n).some((c) => c.body.days.length), { msg: "retry upload" });
  await sleep(200);
  sent = env.statsPosts().slice(n).flatMap((c) => c.body.days);
  assert.deepEqual(sent.map((d) => ({ day: d.day, scans: d.scans, opens: d.opens })), [{ day: utcDay(0), scans: 0, opens: 3 }]);
  const acc = env.data.local[env.KEYS.account];
  assert.deepEqual(env.fake.stats.get(`${acc.accountId}|${acc.deviceId}|${utcDay(0)}`), { scans: 0, opens: 3 });
});

test("no account → no stats upload", async () => {
  const fake = createFakeApi();
  fake.mode.signup = 500;
  const env = setup({ fake, local: { metagent_install_id: installLocal() } });
  await accountGet(env);
  await env.send({ type: env.MSG.STATS_POOL_OPEN });
  env.tick(16 * 60_000);
  await env.fireAlarms();
  await sleep(400);
  assert.equal(env.statsPosts().length, 0);
});

// ───────────────────────── activity ─────────────────────────
test("adding a watchlist token sends POST /v1/activity alert_setup; removing does not; failures silent", async () => {
  const fake = createFakeApi();
  const iid = installLocal();
  const acc = fake.createAccount(iid);
  const env = setup({ fake, local: { metagent_install_id: iid, [ACC]: acc } });
  const add = await env.send({ type: env.MSG.WATCHLIST_MUTATE, op: "toggle", mint: MINT, symbol: "TKN", name: "Token" });
  assert.equal(add?.ok, true); assert.equal(add.added, true);
  const act = await waitFor(() => fake.calls.find((c) => c.route === "activity"), { msg: "POST /v1/activity" });
  assert.equal(act.method, "POST");
  assert.deepEqual(act.body, { kind: "alert_setup" });
  assert.equal(act.auth, `Bearer ${acc.deviceToken}`);
  const before = fake.calls.filter((c) => c.route === "activity").length;
  const rem = await env.send({ type: env.MSG.WATCHLIST_MUTATE, op: "toggle", mint: MINT });
  assert.equal(rem?.added, false);
  await sleep(300);
  assert.equal(fake.calls.filter((c) => c.route === "activity").length, before, "removal sends no activity");
  fake.mode.activity = "down";
  const again = await env.send({ type: env.MSG.WATCHLIST_MUTATE, op: "toggle", mint: MINT, symbol: "TKN" });
  assert.equal(again?.ok, true); assert.equal(again.added, true);
  await sleep(200);
});

test("no account → watchlist add sends no activity", async () => {
  const fake = createFakeApi();
  fake.mode.signup = 500;
  const env = setup({ fake, local: { metagent_install_id: installLocal() } });
  const add = await env.send({ type: env.MSG.WATCHLIST_MUTATE, op: "toggle", mint: MINT, symbol: "TKN" });
  assert.equal(add?.ok, true);
  await sleep(300);
  assert.equal(fake.calls.filter((c) => c.route === "activity").length, 0);
});

// ───────────────────────── key, devices ─────────────────────────
test("ACCOUNT_KEY: the stored key, or ok:false without an account", async () => {
  const fake = createFakeApi();
  fake.mode["*"] = "down";
  const env0 = setup({ fake, local: { metagent_install_id: installLocal() } });
  const none = await env0.send({ type: env0.MSG.ACCOUNT_KEY });
  assert.equal(none?.ok, false);
  const env = setup({ local: { metagent_install_id: installLocal() } });
  await accountGet(env);
  const r = await env.send({ type: env.MSG.ACCOUNT_KEY });
  assert.deepEqual(r, { ok: true, accountKey: env.data.local[env.KEYS.account].accountKey });
});

test("ACCOUNT_DEVICES returns the server list as is; ACCOUNT_REMOVE_DEVICE removes; errors → ok:false", async () => {
  const fake = createFakeApi();
  const iid = installLocal();
  const acc = fake.createAccount(iid, "Chrome · macOS");
  const other = fake.addDevice(acc.accountId, crypto.randomUUID(), "Firefox · Windows", "US");
  const env = setup({ fake, local: { metagent_install_id: iid, [ACC]: acc } });
  const list = await env.send({ type: env.MSG.ACCOUNT_DEVICES });
  assert.equal(list?.ok, true, JSON.stringify(list));
  const call = fake.calls.filter((c) => c.route === "devices").at(-1);
  assert.equal(call.auth, `Bearer ${acc.deviceToken}`);
  const serverNow = fake.handle({ method: "GET", url: `${API}/v1/devices`, headers: { authorization: `Bearer ${acc.deviceToken}` } }).json.devices;
  fake.calls.pop();
  assert.deepEqual(list.devices.map((d) => ({ ...d, lastSeen: 0 })), serverNow.map((d) => ({ ...d, lastSeen: 0 })), "server list as is");
  const rm = await env.send({ type: env.MSG.ACCOUNT_REMOVE_DEVICE, deviceId: other.id });
  assert.deepEqual(rm, { ok: true });
  assert.equal(fake.devices.get(other.id).removed, true);
  const del = fake.calls.find((c) => c.route === "delete");
  assert.equal(del.method, "DELETE");
  assert.equal(del.auth, `Bearer ${acc.deviceToken}`);
  const again = await env.send({ type: env.MSG.ACCOUNT_REMOVE_DEVICE, deviceId: other.id });
  assert.equal(again?.ok, false); assert.ok(again.error, "error given");
  fake.mode["*"] = "down";
  const off = await env.send({ type: env.MSG.ACCOUNT_DEVICES });
  assert.equal(off?.ok, false); assert.ok(off.error);
  assertSafety(env);
});

// ───────────────────────── restore ─────────────────────────
test("ACCOUNT_RESTORE: sends key, install id, label and current token; stores canonical key + new device; full upload follows", async () => {
  const fake = createFakeApi();
  const iid = installLocal();
  const mine = fake.createAccount(iid, "Chrome · macOS");
  const target = fake.createAccount(crypto.randomUUID(), "Firefox · Linux");
  const local = { metagent_install_id: iid, metagent_stats: legacyStats({ [utcDay(-2)]: { scans: 4, opens: 1 } }) };
  const env = setup({ fake, local: { ...local, [ACC]: mine } });
  // lower case, spaces, no prefix, look-alikes (0 → o, 1 → l / i)
  let k = 0;
  const typed = target.accountKey.slice(3).replace(/-/g, " ").replace(/[01]/g, (c) => (c === "0" ? "o" : ["l", "I"][k++ % 2])).toLowerCase();
  const r = await env.send({ type: env.MSG.ACCOUNT_RESTORE, accountKey: typed });
  assert.deepEqual(r, { ok: true }, JSON.stringify(r));
  const call = fake.calls.find((c) => c.route === "restore");
  assert.equal(call.method, "POST");
  assert.equal(call.auth, `Bearer ${mine.deviceToken}`, "current device token as Bearer");
  assert.equal(call.body?.installId, iid);
  assert.ok(typeof call.body?.label === "string" && call.body.label.length <= 40, "label sent");
  const stored = env.data.local[env.KEYS.account];
  const newDev = [...fake.devices.values()].find((d) => d.accountId === target.accountId && d.installId === iid && !d.removed);
  assert.ok(newDev, "new device on the target account");
  assert.deepEqual({ ...stored }, { accountId: target.accountId, deviceId: newDev.id, deviceToken: newDev.token, accountKey: canonicalKey(target.accountKey) });
  assert.equal(stored.accountKey, target.accountKey, "canonical form MA-XXXX-…");
  const post = await waitFor(() => env.statsPosts().find((c) => c.auth === `Bearer ${newDev.token}`), { msg: "full upload after restore" });
  assert.ok(post.body.days.some((d) => d.day === utcDay(-2) && d.scans === 4 && d.opens === 1), "local days uploaded to the restored account");
  const g = await accountGet(env);
  assert.equal(g?.deviceId, newDev.id);
  assertSafety(env);
});

test("ACCOUNT_RESTORE errors: bad_key (no network), invalid_key, offline, rate_limited; stored account unchanged", async () => {
  const fake = createFakeApi();
  const iid = installLocal();
  const mine = fake.createAccount(iid);
  const env = setup({ fake, local: { metagent_install_id: iid, [ACC]: structuredClone(mine) } });
  for (const bad of ["MA-123", "", "MA-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU", "x".repeat(30)]) {
    const n = fake.calls.filter((c) => c.route === "restore").length;
    const r = await env.send({ type: env.MSG.ACCOUNT_RESTORE, accountKey: bad });
    assert.deepEqual(r, { ok: false, error: "bad_key" }, `key ${JSON.stringify(bad)}`);
    assert.equal(fake.calls.filter((c) => c.route === "restore").length, n, "no network call for a malformed key");
  }
  const unknown = "MA-" + "23456789ABCDEFGHJKMNPQRS".match(/.{4}/g).join("-");
  assert.deepEqual(await env.send({ type: env.MSG.ACCOUNT_RESTORE, accountKey: unknown }), { ok: false, error: "invalid_key" });
  fake.mode.restore = "down";
  assert.deepEqual(await env.send({ type: env.MSG.ACCOUNT_RESTORE, accountKey: unknown }), { ok: false, error: "offline" });
  fake.mode.restore = 503;
  assert.deepEqual(await env.send({ type: env.MSG.ACCOUNT_RESTORE, accountKey: unknown }), { ok: false, error: "offline" });
  fake.mode.restore = 429;
  assert.deepEqual(await env.send({ type: env.MSG.ACCOUNT_RESTORE, accountKey: unknown }), { ok: false, error: "rate_limited" });
  assert.deepEqual(env.data.local[env.KEYS.account], mine);
  assertSafety(env);
});

// ───────────────────────── free features with the API down ─────────────────────────
test("free features work the same with the account API down (scan, stats, watchlist)", async () => {
  const fake = createFakeApi();
  fake.mode["*"] = "down";
  const env = setup({ fake, local: { metagent_install_id: installLocal() } });
  const g = await accountGet(env);
  assert.equal(g?.status, "offline");
  const scan = await env.send({ type: env.MSG.FETCH_POOLS, address: MINT, addressKind: "mint" });
  assert.equal(scan?.success, true, "scan works");
  assert.deepEqual(await env.send({ type: env.MSG.STATS_POOL_OPEN }), { ok: true });
  const w = await env.send({ type: env.MSG.WATCHLIST_MUTATE, op: "toggle", mint: MINT, symbol: "TKN" });
  assert.equal(w?.ok, true);
  await sleep(100);
  const s = await env.send({ type: env.MSG.GET_STATS, period: "7d" });
  assert.deepEqual(pick(s.stats), { period: "7d", scans: 1, poolOpens: 1, timeSavedSec: 50, scope: "local" });
});
