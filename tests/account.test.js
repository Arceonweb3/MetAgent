import test from "node:test";
import assert from "node:assert/strict";
import { createAccountClient, canonicalAccountKey, deviceLabel } from "../src/bg/account.js";
import { createStatsStore } from "../src/bg/stats.js";
import { KEYS, ACCOUNT_API_URL } from "../src/shared/protocol.js";

const TOKEN = "t".repeat(43);
// A made-up account key, built from groups so secret scanners don't mistake it for a real one
const KEY = ["MA", "ABCD", "EFGH", "JKMN", "PQRS", "TVWX", "YZ01"].join("-");

function memoryArea(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get: async (key) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
    set: async (items) => { Object.assign(data, structuredClone(items)); },
    remove: async (keys) => { for (const k of [].concat(keys)) delete data[k]; },
  };
}

/** fetch stand-in: routes "METHOD /path" to handlers returning [status, body] (or throwing for offline) */
function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    const path = url.replace(ACCOUNT_API_URL, "");
    const call = { method: init.method, path, auth: init.headers?.Authorization || null, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const handler = routes[`${init.method} ${path}`] || routes[`${init.method} *`];
    if (!handler) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    const [status, body] = await handler(call);
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  return { impl, calls };
}

function client({ routes, area = memoryArea(), stats = createStatsStore(memoryArea()), installIds = ["install-1111-aaaa"], now = undefined, syncArea = undefined } = {}) {
  const ids = [...installIds];
  const f = fakeFetch(routes);
  const c = createAccountClient({
    area,
    statsStore: stats,
    fetchImpl: f.impl,
    getInstallId: async () => ids[0],
    replaceInstallId: async () => { ids.unshift(`install-new-${ids.length}`); return ids[0]; },
    label: () => "Chrome · macOS",
    ...(now ? { now } : {}),
    ...(syncArea ? { syncArea } : {}),
  });
  return { c, f, area, stats, ids };
}

const signupOk = () => [201, { accountId: "acc_1", accountKey: KEY, deviceId: "dev_1", deviceToken: TOKEN }];
const meOk = () => [200, { accountId: "acc_1", deviceId: "dev_1", plan: "free", planExpiresAt: null }];

test("canonicalAccountKey accepts typing variations and rejects junk", () => {
  assert.equal(canonicalAccountKey(KEY), KEY);
  assert.equal(canonicalAccountKey(KEY.toLowerCase()), KEY);
  assert.equal(canonicalAccountKey(KEY.replace(/-/g, " ")), KEY);
  assert.equal(canonicalAccountKey(KEY.slice(3).replace(/-/g, "")), KEY);
  assert.equal(canonicalAccountKey("MA-OOOO-IIII-LLLL-0000-1111-2222"), "MA-0000-1111-1111-0000-1111-2222");
  for (const bad of ["", "MA-ABCD", KEY + "X", "MA-UUUU-EFGH-JKMN-PQRS-TVWX-YZ01", null, 42]) {
    assert.equal(canonicalAccountKey(/** @type {any} */ (bad)), null, String(bad));
  }
});

test("deviceLabel is coarse: browser · OS, never the full user agent", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
  assert.equal(deviceLabel(mac, false), "Chrome · macOS");
  assert.equal(deviceLabel(mac, true), "Brave · macOS");
  assert.equal(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", false), "Firefox · Linux");
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0", false), "Edge · Windows");
  assert.equal(deviceLabel("", false), "Browser");
});

test("first get signs up with the install id and label, stores the account, then reads the plan", async () => {
  const { c, f, area } = client({ routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/stats": () => [200, { stored: 0, ignored: 0 }] } });
  assert.deepEqual(await c.get(), { ok: true, status: "ready", plan: "free", deviceId: "dev_1" });
  assert.deepEqual(f.calls[0].body, { installId: "install-1111-aaaa", label: "Chrome · macOS" });
  assert.equal(area.data[KEYS.account].deviceToken, TOKEN);
  assert.equal(area.data[KEYS.account].accountKey, KEY);
  const me = f.calls.find((x) => x.path === "/v1/me");
  assert.equal(me.auth, `Bearer ${TOKEN}`);
  // A second get does not sign up again
  await c.get();
  assert.equal(f.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 1);
});

test("parallel gets make one account", async () => {
  const { c, f } = client({ routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk } });
  await Promise.all([c.get(), c.get(), c.get()]);
  assert.equal(f.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 1);
});

test("409 on sign-up: a fresh install id, once", async () => {
  let n = 0;
  const { c, f, ids } = client({ routes: { "POST /v1/auth/anonymous": () => (n++ === 0 ? [409, { error: "install_exists" }] : signupOk()), "GET /v1/me": meOk } });
  assert.equal((await c.get()).status, "ready");
  const signups = f.calls.filter((x) => x.path === "/v1/auth/anonymous");
  assert.equal(signups.length, 2);
  assert.notEqual(signups[1].body.installId, signups[0].body.installId);
  assert.equal(signups[1].body.installId, ids[0]);
});

test("server down, 5xx or 429: offline, nothing stored, no throw", async () => {
  for (const handler of [() => { throw new Error("net"); }, () => [503, {}], () => [429, { error: "rate_limited" }]]) {
    const { c, area } = client({ routes: { "POST /v1/auth/anonymous": handler } });
    assert.deepEqual(await c.get(), { ok: true, status: "offline" });
    assert.equal(area.data[KEYS.account], undefined);
  }
});

test("401 from /v1/me forgets the account; the next get signs up fresh", async () => {
  const area = memoryArea({ [KEYS.account]: { accountId: "acc_old", deviceId: "dev_old", deviceToken: "o".repeat(43), accountKey: KEY } });
  let meCalls = 0;
  const { c, f } = client({ area, routes: { "GET /v1/me": () => (meCalls++ === 0 ? [401, { error: "unauthorized" }] : meOk()), "POST /v1/auth/anonymous": signupOk } });
  assert.equal((await c.get()).status, "offline");
  assert.equal(area.data[KEYS.account], undefined);
  assert.equal((await c.get()).status, "ready");
  assert.equal(f.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 1);
});

test("sync uploads all days once, then only changed days; a failed upload is retried", async () => {
  const stats = createStatsStore(memoryArea());
  const now = Date.now();
  await stats.recordScan("MintA", now - 86_400_000);
  await stats.recordScan("MintB", now);
  const area = memoryArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY } });
  let fail = true;
  const { c, f } = client({ area, stats, routes: { "POST /v1/stats": () => (fail ? [503, {}] : [200, { stored: 1, ignored: 0 }]) } });

  await c.sync();
  assert.equal(f.calls.at(-1).body.days.length, 2);
  fail = false;
  await c.sync(); // retried: the same two days
  assert.equal(f.calls.at(-1).body.days.length, 2);
  const before = f.calls.length;
  await c.sync(); // nothing changed: no request
  assert.equal(f.calls.length, before);
  await stats.recordPoolOpen(now);
  await c.sync();
  assert.deepEqual(f.calls.at(-1).body.days.map((d) => d.opens), [1]);
});

test("account stats: server sums plus what this device hasn't uploaded yet", async () => {
  const stats = createStatsStore(memoryArea());
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  await stats.recordScan("MintA", now);
  await stats.recordScan("MintB", now);
  const area = memoryArea({
    [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY },
    [KEYS.accountSync]: { deviceId: "dev_1", sent: { [today]: [1, 0] } },
  });
  const { c } = client({ area, stats, routes: { "GET /v1/stats": () => [200, { from: "2025-12-09", to: today, days: [{ day: today, scans: 5, opens: 2 }], total: { scans: 5, opens: 2 } }] } });
  const s = await c.readStats("7d");
  assert.equal(s.scope, "account");
  assert.equal(s.scans, 6); // 5 on the server + (2 local − 1 uploaded)
  assert.equal(s.poolOpens, 2);
});

test("stats fall back to this browser without an account or when the server fails", async () => {
  const stats = createStatsStore(memoryArea());
  await stats.recordScan("MintA");
  assert.equal((await client({ stats, routes: {} }).c.readStats("7d")).scope, "local");
  const area = memoryArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY } });
  const r = await client({ area, stats, routes: { "GET /v1/stats": () => { throw new Error("down"); } } }).c.readStats("7d");
  assert.deepEqual([r.scope, r.scans], ["local", 1]);
});

test("restore: canonical key stored, current token sent, errors mapped", async () => {
  const area = memoryArea({ [KEYS.account]: { accountId: "acc_old", deviceId: "dev_old", deviceToken: "o".repeat(43), accountKey: "MA-0000-0000-0000-0000-0000-0000" } });
  const { c, f } = client({ area, routes: {
    "POST /v1/auth/restore": () => [201, { accountId: "acc_2", deviceId: "dev_2", deviceToken: TOKEN }],
    "POST /v1/stats": () => [200, { stored: 0, ignored: 0 }],
  } });
  assert.deepEqual(await c.restore(KEY.toLowerCase().replace(/-/g, " ")), { ok: true });
  const call = f.calls.find((x) => x.path === "/v1/auth/restore");
  assert.equal(call.auth, `Bearer ${"o".repeat(43)}`);
  assert.equal(call.body.accountKey, KEY);
  assert.deepEqual(area.data[KEYS.account], { accountId: "acc_2", deviceId: "dev_2", deviceToken: TOKEN, accountKey: KEY, origin: "restore" });

  assert.deepEqual(await c.restore("not a key"), { ok: false, error: "bad_key" });
  for (const [status, error] of [[401, "invalid_key"], [429, "rate_limited"], [503, "offline"]]) {
    const x = client({ routes: { "POST /v1/auth/restore": () => [status, {}] } });
    assert.deepEqual(await x.c.restore(KEY), { ok: false, error });
  }
});

test("devices and remove device pass the server's answers through", async () => {
  const area = memoryArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY } });
  const devices = [{ id: "dev_1", label: "Chrome · macOS", firstSeen: 1, lastSeen: 2, country: "DE", current: true }];
  const { c, f } = client({ area, routes: {
    "GET /v1/devices": () => [200, { devices }],
    "DELETE *": (call) => (call.path === "/v1/devices/dev_2" ? [204] : [404, { error: "not_found" }]),
  } });
  assert.deepEqual(await c.devices(), { ok: true, devices });
  assert.deepEqual(await c.removeDevice("dev_2"), { ok: true });
  assert.deepEqual(await c.removeDevice("dev_9"), { ok: false, error: "not_found" });
  assert.deepEqual(await c.removeDevice("../x"), { ok: false, error: "bad_request" });
  assert.ok(f.calls.every((x) => !x.path.includes("..")));
});

test("activity is sent only with an account and never throws", async () => {
  const none = client({ routes: {} });
  await none.c.activity("alert_setup");
  assert.equal(none.f.calls.length, 0);
  const area = memoryArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY } });
  const x = client({ area, routes: { "POST /v1/activity": () => { throw new Error("down"); } } });
  await x.c.activity("alert_setup");
  assert.deepEqual(x.f.calls[0].body, { kind: "alert_setup" });
});

/* ── Speed: kept server reads, the stored snapshot ─────────────── */

const stored = () => memoryArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY } });
const devicesOk = () => [200, { devices: [{ id: "dev_1", label: "Chrome · macOS", current: true }, { id: "dev_2", label: "Firefox · Linux" }] }];
const statsOk = () => [200, { from: "2025-12-09", days: [{ day: new Date().toISOString().slice(0, 10), scans: 5, opens: 2 }] }];
const count = (f, path) => f.calls.filter((c) => c.method === "GET" && c.path === path).length;

test("reads made together or within 30 s share one request each; after 30 s the server is asked again", async () => {
  let t = Date.now();
  const { c, f } = client({ area: stored(), now: () => t, routes: { "GET /v1/me": meOk, "GET /v1/devices": devicesOk, "GET /v1/stats": statsOk } });
  const first = await Promise.all([c.get(), c.get(), c.devices(), c.devices(), c.readStats("7d"), c.readStats("all")]);
  await Promise.all([c.get(), c.devices(), c.readStats("30d")]);
  assert.deepEqual([count(f, "/v1/me"), count(f, "/v1/devices"), count(f, "/v1/stats")], [1, 1, 1]);
  assert.deepEqual(first[0], { ok: true, status: "ready", plan: "free", deviceId: "dev_1" });
  assert.equal(first[2].devices.length, 2);
  assert.equal(first[4].scans, 5);
  t += 31_000;
  await Promise.all([c.get(), c.devices(), c.readStats("7d")]);
  assert.deepEqual([count(f, "/v1/me"), count(f, "/v1/devices"), count(f, "/v1/stats")], [2, 2, 2]);
});

test("a failed read is never kept: the next call asks again", async () => {
  let down = true;
  const { c, f } = client({ area: stored(), routes: {
    "GET /v1/me": () => (down ? [503, { error: "internal" }] : meOk()),
    "GET /v1/devices": () => (down ? [429, { error: "rate_limited" }] : devicesOk()),
  } });
  assert.equal((await c.get()).status, "offline");
  assert.equal((await c.devices()).error, "rate_limited");
  down = false;
  assert.equal((await c.get()).status, "ready");
  assert.equal((await c.devices()).ok, true);
  assert.deepEqual([count(f, "/v1/me"), count(f, "/v1/devices")], [2, 2]);
});

test("kept stats still add this browser's newest counts, and an upload meanwhile doesn't lose them", async () => {
  const stats = createStatsStore(memoryArea());
  const { c, f } = client({ area: stored(), stats, routes: { "GET /v1/stats": statsOk, "POST /v1/stats": () => [200, { stored: 1, ignored: 0 }] } });
  assert.equal((await c.readStats("7d")).scans, 5);
  await stats.recordScan("MintA");
  assert.equal((await c.readStats("7d")).scans, 6, "the new local scan counts at once");
  await c.sync(); // uploaded: the kept answer doesn't hold it, so it still counts as local
  assert.equal((await c.readStats("7d")).scans, 6);
  assert.equal(count(f, "/v1/stats"), 1);
});

test("removing a device, a restore and a 401 drop the kept values they make stale", async () => {
  const area = stored();
  let devices = devicesOk;
  const { c, f } = client({ area, routes: {
    "GET /v1/me": meOk, "GET /v1/devices": () => devices(), "DELETE *": () => [204],
    "POST /v1/auth/restore": () => [201, { accountId: "acc_2", deviceId: "dev_9", deviceToken: "u".repeat(43) }],
    "POST /v1/stats": () => [200, { stored: 0, ignored: 0 }],
  } });
  await Promise.all([c.get(), c.devices()]);
  assert.equal((await c.removeDevice("dev_2")).ok, true);
  devices = () => [200, { devices: [{ id: "dev_1", label: "Chrome · macOS", current: true }] }];
  assert.equal((await c.devices()).devices.length, 1);
  assert.equal(count(f, "/v1/devices"), 2, "asked again after the removal");
  assert.equal((await c.cached()).devices.length, 1, "the stored list lost it too");

  assert.equal((await c.restore(KEY)).ok, true);
  assert.equal(area.data[KEYS.accountView], undefined, "another account: nothing shown from the old one");
  await c.get();
  assert.equal(count(f, "/v1/me"), 2);

  devices = () => [401, { error: "unauthorized" }];
  await c.devices();
  assert.equal(area.data[KEYS.account], undefined);
  assert.equal(area.data[KEYS.accountView], undefined);
});

test("cached() gives the last answers without a request, also to a new background", async () => {
  const area = stored();
  const routes = { "GET /v1/me": meOk, "GET /v1/devices": devicesOk, "GET /v1/stats": statsOk };
  const before = client({ area, routes });
  assert.deepEqual(await before.c.cached(), { ok: false }, "nothing known yet");
  await Promise.all([before.c.get(), before.c.devices(), before.c.readStats("7d")]);
  const after = client({ area, routes }); // the service worker was stopped: memory is gone, storage stays
  const got = await after.c.cached();
  assert.equal(after.f.calls.length, 0);
  assert.deepEqual([got.ok, got.status, got.plan, got.devices.length], [true, "ready", "free", 2]);
  assert.deepEqual(Object.keys(got.stats).sort(), ["30d", "7d", "all"]);
  assert.equal(got.stats["7d"].scans, 5);
  assert.ok(!JSON.stringify(area.data[KEYS.accountView]).includes(TOKEN), "the token isn't in the snapshot");
});

// ── Key backup (storage.sync) ──

const KEY2 = ["MA", "ZZZZ", "YYYY", "XXXX", "WWWW", "VVVV", "TTTT"].join("-");
const backupOf = (accountId, accountKey) => ({ [KEYS.accountBackup]: { v: 1, accountId, accountKey, at: 1 } });
const restoreOk = () => [201, { accountId: "acc_b", deviceId: "dev_b", deviceToken: TOKEN }];
const uploadOk = () => [200, { stored: 0, ignored: 0 }];

test("backup: a silent sign-up writes only the account id and key to storage.sync", async () => {
  const syncArea = memoryArea();
  const { c } = client({ syncArea, routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  assert.equal((await c.get()).status, "ready");
  const b = syncArea.data[KEYS.accountBackup];
  assert.deepEqual(Object.keys(b).sort(), ["accountId", "accountKey", "at", "v"]);
  assert.equal(b.accountKey, KEY);
  assert.deepEqual(Object.keys(syncArea.data), [KEYS.accountBackup]);
  assert.deepEqual(await c.backupStatus(), { ok: true, enabled: true, state: "saved" });
});

test("backup: a fresh install joins the backed-up account instead of signing up", async () => {
  const syncArea = memoryArea(backupOf("acc_b", KEY2));
  const { c, f, area } = client({ syncArea, routes: { "POST /v1/auth/restore": restoreOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  await Promise.all([c.get(), c.get(), c.get()]);
  assert.equal(f.calls.filter((x) => x.path === "/v1/auth/restore").length, 1);
  assert.equal(f.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 0);
  assert.equal(area.data[KEYS.account].origin, "backup");
  assert.equal(area.data[KEYS.account].accountKey, KEY2);
});

test("backup: offline makes no second account; a refused key is removed and a sign-up follows", async () => {
  const off = client({ syncArea: memoryArea(backupOf("acc_b", KEY2)), routes: { "POST /v1/auth/restore": () => [503, {}] } });
  assert.equal((await off.c.get()).status, "offline");
  assert.equal(off.f.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 0);

  const syncArea = memoryArea(backupOf("acc_b", KEY2));
  const bad = client({ syncArea, routes: { "POST /v1/auth/restore": () => [401, {}], "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  assert.equal((await bad.c.get()).status, "ready");
  assert.equal(bad.area.data[KEYS.account].origin, "signup");
  assert.equal(syncArea.data[KEYS.accountBackup].accountKey, KEY, "the new account is backed up");
});

test("backup: a late backup switches only a silently made account", async () => {
  const syncArea = memoryArea();
  const { c, area } = client({ syncArea, routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/auth/restore": restoreOk, "POST /v1/stats": uploadOk } });
  await c.get();
  await c.backupChanged(backupOf("acc_b", KEY2)[KEYS.accountBackup]);
  assert.equal(area.data[KEYS.account].accountId, "acc_b");
  assert.equal(area.data[KEYS.account].origin, "backup");
  // Not a "signup" account any more: another backup doesn't move it
  await c.backupChanged(backupOf("acc_c", KEY)[KEYS.accountBackup]);
  assert.equal(area.data[KEYS.account].accountId, "acc_b");
});

test("backup: after a 401 this install doesn't rejoin that account by itself", async () => {
  const syncArea = memoryArea(backupOf("acc_1", KEY));
  const area = memoryArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY, origin: "backup" } });
  let me = 0;
  const { c, f } = client({ area, syncArea, routes: {
    "GET /v1/me": () => (me++ === 0 ? [401, {}] : meOk()),
    "POST /v1/auth/anonymous": () => [201, { accountId: "acc_n", accountKey: KEY2, deviceId: "dev_n", deviceToken: TOKEN }],
    "POST /v1/stats": uploadOk,
  } });
  await c.get(); // 401: dropped
  await c.get(); // signs up fresh, no restore
  assert.equal(f.calls.filter((x) => x.path === "/v1/auth/restore").length, 0);
  assert.equal(area.data[KEYS.account].accountId, "acc_n");
  assert.equal(syncArea.data[KEYS.accountBackup].accountId, "acc_1", "the other account's backup is kept");
  assert.equal((await c.backupStatus()).state, "other_account");
});

test("backup: off removes it and stops every write; on writes it again; bad input refused", async () => {
  const syncArea = memoryArea();
  const { c } = client({ syncArea, routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  await c.get();
  assert.deepEqual(await c.setBackupEnabled(false), { ok: true });
  assert.equal(syncArea.data[KEYS.accountBackup], undefined);
  await c.fillBackup();
  assert.equal(syncArea.data[KEYS.accountBackup], undefined);
  assert.deepEqual(await c.backupStatus(), { ok: true, enabled: false, state: "off" });
  await c.setBackupEnabled(true);
  assert.equal(syncArea.data[KEYS.accountBackup].accountKey, KEY);
  assert.deepEqual(await c.setBackupEnabled("yes"), { ok: false, error: "bad_input" });
});

test("backup: storage.sync failing leaves the account alone", async () => {
  const broken = { get: async () => { throw new Error("x"); }, set: async () => { throw new Error("x"); }, remove: async () => { throw new Error("x"); } };
  const { c, area } = client({ syncArea: broken, routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  assert.equal((await c.get()).status, "ready");
  assert.ok(area.data[KEYS.account]);
  assert.equal((await c.backupStatus()).state, "unavailable");
});

