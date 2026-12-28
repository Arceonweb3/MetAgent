import test from "node:test";
import assert from "node:assert/strict";
import { createAccountClient, deviceLabel } from "../src/bg/account.js";
import { VAULT_CONFIG, validatePassword, isVaultBlob, sealVault, resealVault, openVault } from "../src/bg/vault.js";
import { createStatsStore, timeSavedSeconds, STATS_CONFIG, STATS_PERIODS } from "../src/bg/stats.js";
import { SETTINGS_SYNC_CONFIG, SECTIONS, SECTION_KEYS, SYNCED_KEYS, settingsKey, encryptSettings, decryptSettings, sectionEntries, createSettingsSync } from "../src/bg/settings-sync.js";
import { isMeteoraPoolUrl } from "../src/shared/pools.js";
import { KEYS, ACCOUNT_API_URL, canonicalAccountKey } from "../src/shared/protocol.js";
import { formatDuration } from "../src/popup/stats-view.js";

const KEY = ["MA", "ABCD", "EFGH", "JKMN", "PQRS", "TVWX", "YZ01"].join("-");
const KEY2 = ["MA", "ZZZZ", "YYYY", "XXXX", "WWWW", "VVVV", "TTTT"].join("-");
const TOKEN = "t".repeat(43);
const TG_A = "111111:" + "A".repeat(35);
const TG_B = "222222:" + "B".repeat(35);
const DC_USER = "1".repeat(9) + "2".repeat(9);
const DAY = 86_400_000;
const NOON = new Date(2026, 11, 7, 12, 0, 0).getTime();

const sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
function memArea(initial = {}) {
  const data = { ...initial };
  const area = {
    data, onChange: null, pending: [],
    get: async (k) => (typeof k === "string" ? (k in data ? { [k]: structuredClone(data[k]) } : {}) : Object.fromEntries([].concat(k).filter((x) => x in data).map((x) => [x, structuredClone(data[x])]))),
    set: async (items) => {
      const ch = {};
      for (const [k, v] of Object.entries(items)) { data[k] = sorted(structuredClone(v)); ch[k] = { newValue: v }; }
      if (area.onChange) area.pending.push(Promise.resolve().then(() => area.onChange?.(ch)));
    },
    remove: async (keys) => { for (const k of [].concat(keys)) delete data[k]; },
  };
  return area;
}

function accClient({ routes, area = memArea(), stats = createStatsStore(memArea()), installIds = ["install-1111-aaaa"], now, syncArea, allowed } = {}) {
  const ids = [...installIds], calls = [];
  const impl = async (url, init) => {
    const path = url.replace(ACCOUNT_API_URL, "");
    const call = { method: init.method, path, auth: init.headers?.Authorization || null, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const handler = routes[`${init.method} ${path}`] || routes[`${init.method} *`];
    if (!handler) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    const [status, body] = await handler(call);
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  const c = createAccountClient({
    area, statsStore: stats, fetchImpl: impl, getInstallId: async () => ids[0],
    replaceInstallId: async () => { ids.unshift(`install-new-${ids.length}`); return ids[0]; },
    label: () => "Chrome · macOS", ...(now ? { now } : {}), ...(syncArea ? { syncArea } : {}), ...(allowed ? { allowed } : {}),
  });
  return { c, calls, area, stats, ids };
}

const signupOk = () => [201, { accountId: "acc_1", accountKey: KEY, deviceId: "dev_1", deviceToken: TOKEN }];
const meOk = () => [200, { accountId: "acc_1", deviceId: "dev_1", plan: "free", planExpiresAt: null }];
const restoreOk = () => [201, { accountId: "acc_b", deviceId: "dev_b", deviceToken: TOKEN }];
const uploadOk = () => [200, { stored: 0, ignored: 0 }];
const devicesOk = () => [200, { devices: [{ id: "dev_1", label: "Chrome · macOS", current: true }, { id: "dev_2", label: "Firefox · Linux" }] }];
const statsOk = () => [200, { from: "2025-12-09", days: [{ day: new Date().toISOString().slice(0, 10), scans: 5, opens: 2 }] }];
const storedArea = () => memArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY } });
const backupOf = (accountId, accountKey) => ({ [KEYS.accountBackup]: { v: 1, accountId, accountKey, at: 1 } });
const countGet = (calls, p) => calls.filter((c) => c.method === "GET" && c.path === p).length;

// ── Stats & Duration Formatting ──

test("statsStore records deduped scans, local date windows, old day folding, parallel writes & corruption recovery", async () => {
  assert.equal(timeSavedSeconds(2, 3), 2 * STATS_CONFIG.scanSeconds + 3 * STATS_CONFIG.poolOpenSeconds);
  assert.equal(timeSavedSeconds(-1, NaN), 0);
  assert.deepEqual([...STATS_PERIODS], ["7d", "30d", "all"]);

  const s = createStatsStore(memArea());
  assert.equal(await s.recordScan("MintA", NOON), true);
  assert.equal(await s.recordScan("MintA", NOON + STATS_CONFIG.scanDedupeMs - 1), false);
  assert.equal(await s.recordScan("MintB", NOON + 1), true);
  assert.equal(await s.recordScan("MintA", NOON + STATS_CONFIG.scanDedupeMs), true);
  assert.equal(await s.recordScan("", NOON), false);
  assert.equal((await s.read("7d", NOON + STATS_CONFIG.scanDedupeMs)).scans, 3);

  const s2 = createStatsStore(memArea());
  for (const d of [0, 6, 7, 29, 30, 500]) await s2.recordPoolOpen(NOON - d * DAY);
  assert.deepEqual(await s2.read("7d", NOON), { period: "7d", scans: 0, poolOpens: 2, timeSavedSec: 40 });
  assert.equal((await s2.read("30d", NOON)).poolOpens, 4);
  assert.equal((await s2.read("all", NOON)).poolOpens, 6);
  assert.equal((await s2.read("bogus", NOON)).period, "7d");

  const foldArea = memArea();
  const s3 = createStatsStore(foldArea);
  await s3.recordPoolOpen(NOON - (STATS_CONFIG.keepDays + 10) * DAY);
  await s3.recordScan("MintA", NOON);
  assert.equal(foldArea.data[KEYS.stats].older.opens, 1);
  assert.equal((await s3.read("all", NOON)).poolOpens, 1);
  await s3.recordPoolOpen(NOON + STATS_CONFIG.scanDedupeMs);
  assert.deepEqual(Object.keys(foldArea.data[KEYS.stats].recent), []);

  await Promise.all(Array.from({ length: 50 }, () => s2.recordPoolOpen(NOON)));
  assert.equal((await s2.read("7d", NOON)).poolOpens, 52);

  for (const bad of ["x", [], { days: { "2026-12-07": { scans: -5, opens: "7" }, nope: 1 }, older: null, recent: [] }]) {
    const sc = createStatsStore(memArea({ [KEYS.stats]: bad }));
    assert.deepEqual(await sc.read("all", NOON), { period: "all", scans: 0, poolOpens: 0, timeSavedSec: 0 });
    await sc.recordPoolOpen(NOON);
    assert.equal((await sc.read("all", NOON)).poolOpens, 1);
  }
  assert.equal((await createStatsStore({ get: async () => { throw new Error("gone"); }, set: async () => {} }).read("7d", NOON)).scans, 0);

  const addr = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
  assert.equal(isMeteoraPoolUrl(`https://app.meteora.ag/dlmm/${addr}?referral_code=X`), true);
  assert.equal(isMeteoraPoolUrl(`https://app.meteora.ag/dlmm-pro/${addr}`), true);
  assert.equal(isMeteoraPoolUrl(`https://app.meteora.ag/dammv2/${addr}`), true);
  for (const bad of ["https://app.meteora.ag/create/dlmm/standard", `http://app.meteora.ag/dlmm/${addr}`, `https://app.meteora.ag.evil.com/dlmm/${addr}`, null]) assert.equal(isMeteoraPoolUrl(bad), false);
  for (const [sec, out] of [[0, "0 s"], [NaN, "0 s"], [59, "59 s"], [60, "1 min"], [3599, "59 min"], [3660, "1 h 1 min"], [38_814_000, "10,781 h 40 min"]]) assert.equal(formatDuration(sec), out);
});

// ── Anonymous Account, Sync, Caching & Key Backup ──

test("account key normalization, device labels, signup/409/401, stats sync, restore, devices & caching", async () => {
  for (const v of [KEY, KEY.toLowerCase(), KEY.replace(/-/g, " "), KEY.slice(3).replace(/-/g, ""), `MA\u2013${KEY.slice(3).replace(/-/g, "\u2014")}`]) assert.equal(canonicalAccountKey(v), KEY);
  assert.equal(canonicalAccountKey("MABC-DEFG-HJKM-NPQR-STVW-XYZ0"), "MA-MABC-DEFG-HJKM-NPQR-STVW-XYZ0");
  assert.equal(canonicalAccountKey("MA-OOOO-IIII-LLLL-0000-1111-2222"), "MA-0000-1111-1111-0000-1111-2222");
  for (const bad of ["", "MA-ABCD", KEY + "X", "MA-UUUU-EFGH-JKMN-PQRS-TVWX-YZ01", null, 42]) assert.equal(canonicalAccountKey(/** @type {any} */ (bad)), null);
  assert.equal(deviceLabel("Mozilla/5.0 (Macintosh) Chrome/131.0 Safari/537.36", false), "Chrome · macOS");
  assert.equal(deviceLabel("Mozilla/5.0 (Macintosh) Chrome/131.0", true), "Brave · macOS");
  assert.equal(deviceLabel("Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0", false), "Firefox · Linux");
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0) Chrome/131 Edg/131.0", false), "Edge · Windows");
  assert.equal(deviceLabel("", false), "Browser");

  // First get + parallel dedupe + warm + key
  const c1 = accClient({ routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "GET /v1/devices": devicesOk, "GET /v1/stats": statsOk, "POST /v1/stats": uploadOk } });
  await Promise.all([c1.c.get(), c1.c.get(), c1.c.devices(), c1.c.readStats("7d")]);
  assert.equal(c1.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 1);
  assert.equal(c1.area.data[KEYS.account].deviceToken, TOKEN);
  assert.deepEqual(await c1.c.key(), { ok: true, accountKey: KEY });
  assert.deepEqual(await accClient({ routes: {} }).c.key(), { ok: false });

  // Cached works across restarts without token leak
  const cAfter = accClient({ area: c1.area, routes: {} });
  const gotCached = await cAfter.c.cached();
  assert.equal(cAfter.calls.length, 0);
  assert.deepEqual([gotCached.ok, gotCached.plan, gotCached.devices.length], [true, "free", 2]);
  assert.ok(!JSON.stringify(c1.area.data[KEYS.accountView]).includes(TOKEN));

  // 409 rotates install ID; 5xx/429 stay offline without writing; warm skips offline
  let tries = 0;
  const c409 = accClient({ routes: { "POST /v1/auth/anonymous": () => (tries++ === 0 ? [409, {}] : signupOk()), "GET /v1/me": meOk } });
  assert.equal((await c409.c.get()).status, "ready");
  assert.equal(c409.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 2);
  for (const h of [() => { throw new Error("net"); }, () => [503, {}], () => [429, {}]]) {
    const off = accClient({ routes: { "POST /v1/auth/anonymous": h } });
    assert.deepEqual(await off.c.get(), { ok: true, status: "offline" });
    assert.equal(off.area.data[KEYS.account], undefined);
  }
  const offWarm = accClient({ area: storedArea(), routes: { "GET /v1/me": () => [503, {}], "GET /v1/devices": devicesOk } });
  assert.equal((await offWarm.c.warm()).status, "offline");
  assert.equal(countGet(offWarm.calls, "/v1/devices"), 0);

  // Sync retries, date filters (7d/30d/all), restore, devices, activity, 401 forget
  const st = createStatsStore(memArea());
  const t = Date.UTC(2026, 5, 20, 12, 0, 0);
  await st.recordScan("MintToday", t);
  await st.recordScan("Mint8d", t - 8 * DAY);
  let failUp = true;
  const cs = accClient({ area: storedArea(), stats: st, now: () => t, routes: {
    "POST /v1/stats": () => (failUp ? [503, {}] : [200, { stored: 2, ignored: 0 }]),
    "GET /v1/stats": () => [200, { from: "2026-01-01", days: [
      { day: "2026-06-21", scans: 50, opens: 5 }, { day: "2026-06-20", scans: 2, opens: 1 },
      { day: "2026-06-14", scans: 3, opens: 0 }, { day: "2026-06-13", scans: 10, opens: 2 },
      { day: "2026-05-22", scans: 4, opens: 1 }, { day: "2026-05-20", scans: 100, opens: 5 },
    ] }],
  } });
  await cs.c.sync();
  assert.deepEqual([(await cs.c.readStats("7d")).scans, (await cs.c.readStats("30d")).scans, (await cs.c.readStats("all")).scans], [6, 21, 121]);
  failUp = false; await cs.c.sync();
  const nBefore = cs.calls.length; await cs.c.sync(); assert.equal(cs.calls.length, nBefore);

  // 30s memo + local unuploaded delta + 401 wipe + restore + devices + activity
  let clock = t, meCalls = 0, devList = devicesOk;
  const cm = accClient({ area: storedArea(), stats: st, now: () => clock, routes: {
    "GET /v1/me": () => (meCalls++ === 99 ? [401, {}] : meOk()),
    "GET /v1/devices": () => devList(),
    "DELETE *": (call) => (call.path === "/v1/devices/dev_2" ? [204] : [404, { error: "not_found" }]),
    "POST /v1/auth/restore": restoreOk,
    "POST /v1/stats": () => (meCalls === 50 ? [401, {}] : uploadOk()),
    "POST /v1/activity": () => { throw new Error("down"); },
  } });
  await cm.c.activity("alert_setup");
  await Promise.all([cm.c.get(), cm.c.devices()]);
  clock += 31_000;
  await cm.c.get();
  assert.equal(countGet(cm.calls, "/v1/me"), 2);
  assert.equal((await cm.c.removeDevice("dev_2")).ok, true);
  assert.equal((await cm.c.removeDevice("../x")).error, "bad_request");
  assert.equal((await cm.c.restore("bad")).error, "bad_key");
  assert.equal((await cm.c.restore(KEY)).ok, true);
  devList = () => [401, {}];
  await cm.c.devices();
  assert.equal(cm.area.data[KEYS.account], undefined);
});

test("account backup joins on fresh install, switches only signup accounts, handles 401/off/errors", async () => {
  const s1 = memArea();
  const c1 = accClient({ syncArea: s1, routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/auth/restore": restoreOk, "POST /v1/stats": uploadOk } });
  await c1.c.get();
  assert.equal(s1.data[KEYS.accountBackup].accountKey, KEY);
  assert.equal((await c1.c.backupStatus()).state, "saved");

  // Join existing backup without signup
  const c2 = accClient({ syncArea: memArea(backupOf("acc_b", KEY2)), routes: { "POST /v1/auth/restore": restoreOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  await Promise.all([c2.c.get(), c2.c.get()]);
  assert.equal(c2.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 0);
  assert.equal(c2.area.data[KEYS.account].origin, "backup");

  // Refused backup key (401) falls back to fresh signup
  const sBad = memArea(backupOf("acc_b", KEY2));
  const cBad = accClient({ syncArea: sBad, routes: { "POST /v1/auth/restore": () => [401, {}], "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  await cBad.c.get();
  assert.equal(cBad.area.data[KEYS.account].origin, "signup");
  assert.equal(sBad.data[KEYS.accountBackup].accountKey, KEY);

  // Late backup switches signup account via backupChanged / checkBackup; after 401 doesn't rejoin
  await c1.c.backupChanged(backupOf("acc_b", KEY2)[KEYS.accountBackup]);
  assert.equal(c1.area.data[KEYS.account].accountId, "acc_b");
  await c1.c.backupChanged(backupOf("acc_c", KEY)[KEYS.accountBackup]);
  assert.equal(c1.area.data[KEYS.account].accountId, "acc_b");

  await c1.c.setBackupEnabled(false);
  assert.equal(s1.data[KEYS.accountBackup], undefined);
  assert.equal((await c1.c.backupStatus()).state, "off");
  await c1.c.setBackupEnabled(true);
  assert.equal(s1.data[KEYS.accountBackup].accountId, "acc_b");
  assert.equal((await c1.c.setBackupEnabled("yes")).error, "bad_input");

  // checkBackup merges sleeping backup & fills missing backup; 401 from /v1/stats sets skip flag
  const s3 = memArea(backupOf("acc_b", KEY2));
  const cSleep = accClient({ area: memArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY, origin: "signup" } }), syncArea: s3, routes: { "POST /v1/auth/restore": restoreOk, "POST /v1/stats": uploadOk } });
  await cSleep.c.checkBackup();
  assert.equal(cSleep.area.data[KEYS.account].accountId, "acc_b");

  const stFail = createStatsStore(memArea());
  await stFail.recordScan("MintA");
  const c401 = accClient({ area: storedArea(), stats: stFail, routes: { "POST /v1/stats": () => [401, {}] } });
  await c401.c.sync();
  assert.equal(c401.area.data[KEYS.account], undefined);
  assert.equal(c401.area.data[KEYS.accountBackupSkip], "acc_1");

  const broken = { get: async () => { throw new Error("sync down"); }, set: async () => { throw new Error("x"); }, remove: async () => {} };
  const cBroken = accClient({ syncArea: broken, routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk } });
  assert.equal((await cBroken.c.get()).status, "ready");
  assert.equal((await cBroken.c.backupStatus()).state, "unavailable");
  await cBroken.c.checkBackup();
});

// ── End-to-End Encrypted Settings Sync ──

const ACCOUNT = { accountId: "acc-1", deviceToken: TOKEN, accountKey: KEY };
function fakeSyncServer(baseUrl = ACCOUNT_API_URL) {
  const s = { revision: 0, blob: null, calls: [], status: 200 };
  s.fetchImpl = async (url, init) => {
    assert.equal(url, `${baseUrl}/v1/settings`);
    const body = init.body ? JSON.parse(init.body) : undefined;
    s.calls.push({ method: init.method, auth: init.headers.Authorization, body });
    if (s.status !== 200) return new Response("{}", { status: s.status });
    if (init.method === "GET") return Response.json({ revision: s.revision, blob: s.blob, updatedAt: s.revision ? 1 : null });
    if (body.baseRevision !== s.revision) return Response.json({ error: "conflict" }, { status: 409 });
    s.revision += 1; s.blob = body.blob;
    return Response.json({ revision: s.revision });
  };
  return s;
}
async function syncSetup({ account = ACCOUNT, server = null, baseUrl = ACCOUNT_API_URL } = {}) {
  const area = memArea(), srv = server || fakeSyncServer(baseUrl), dropped = [];
  let clock = 1_000_000;
  const sync = createSettingsSync({ area, fetchImpl: (...a) => srv.fetchImpl(...a), now: () => (clock += 1000), baseUrl, currentAccount: async () => account, dropToken: async (t) => dropped.push(t) });
  area.onChange = (c) => sync.onStorageChanged(c);
  const settle = async () => { while (area.pending.length) await area.pending.shift(); };
  return { area, server: srv, sync, dropped, settle };
}
const sKey = () => settingsKey(KEY, ACCOUNT.accountId);
const puts = (srv) => srv.calls.filter((c) => c.method === "PUT");
const remoteSec = async (srv) => (await decryptSettings(srv.blob, await sKey(), ACCOUNT.accountId))?.sections;

test("settings sync encrypts blobs, never syncs tokens, merges 2-way/409/restore, and debounces", async () => {
  assert.deepEqual(SECTIONS, ["quickfill", "hotkeys", "telegram", "discord"]);
  assert.deepEqual(SYNCED_KEYS, Object.values(SECTION_KEYS).flat());
  assert.ok(!SYNCED_KEYS.includes(KEYS.tgToken) && !SYNCED_KEYS.includes(KEYS.dcToken) && !SYNCED_KEYS.includes(KEYS.settingsSync));

  const k = await sKey(), sample = { v: 1, sections: { telegram: { at: 5, data: { token: TG_A, chatId: "1", enabled: true } } } };
  const encA = await encryptSettings(sample, k, ACCOUNT.accountId), encB = await encryptSettings(sample, k, ACCOUNT.accountId);
  assert.match(encA, /^v1\.[\w-]+\.[\w-]+$/); assert.notEqual(encA, encB); assert.ok(!encA.includes("AAAA"));
  assert.deepEqual(await decryptSettings(encA, k, ACCOUNT.accountId), sample);
  assert.equal(await decryptSettings(encA, k, "acc-2"), null);
  assert.equal(await decryptSettings(null, k, ACCOUNT.accountId), null);

  assert.deepEqual(sectionEntries("telegram", { token: TG_A, chatId: "1", enabled: true }), { [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  for (const bad of [["telegram", { chatId: "x<y", enabled: true }], ["discord", { userId: "x<script>", enabled: true }], ["quickfill", [1]], ["other", {}]]) {
    assert.equal(sectionEntries(bad[0], bad[1]), null);
  }

  // Concurrent 2-way merge + token protection + token-only no-op
  const srv = fakeSyncServer();
  const devA = await syncSetup({ server: srv }), devB = await syncSetup({ server: srv });
  await devA.area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1111", [KEYS.tgEnabled]: true }); await devA.settle();
  await devB.area.set({ [KEYS.dcUserId]: DC_USER, [KEYS.dcEnabled]: true }); await devB.settle();
  await devA.sync.syncNow(); await devB.sync.syncNow(); await devB.settle(); await devA.sync.syncNow(); await devA.settle();
  assert.equal(devA.area.data[KEYS.dcUserId], DC_USER);
  assert.equal(devB.area.data[KEYS.tgChatId], "1111");
  assert.ok(!JSON.stringify(await remoteSec(srv)).includes("AAAA"));
  const beforeTok = puts(srv).length;
  await devA.area.set({ [KEYS.tgToken]: TG_B }); await devA.settle(); await devA.sync.syncNow();
  assert.equal(puts(srv).length, beforeTok);

  // 409 conflict cap at maxTries + unreadable remote blob protection + restore override + off/errors/401
  let bumps = Infinity;
  const inner = srv.fetchImpl;
  srv.fetchImpl = async (url, init) => {
    if (init.method === "PUT" && bumps-- > 0) { srv.blob = await encryptSettings({ v: 1, sections: {} }, await sKey(), ACCOUNT.accountId); srv.revision++; }
    return inner(url, init);
  };
  srv.calls.length = 0;
  await devA.area.set({ [KEYS.tgChatId]: "2" }); await devA.settle(); await devA.sync.syncNow();
  assert.equal(puts(srv).length, SETTINGS_SYNC_CONFIG.maxTries);
  assert.equal((await devA.sync.status()).status, "pending");

  const cErr = await syncSetup();
  cErr.server.revision = 3; cErr.server.blob = "v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAA";
  await cErr.area.set({ [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true }); await cErr.settle(); await cErr.sync.syncNow();
  assert.equal(puts(cErr.server).length, 0); assert.equal((await cErr.sync.status()).status, "error");

  const cRest = await syncSetup();
  cRest.server.blob = await encryptSettings({ v: 1, sections: { telegram: { at: 1, data: { chatId: "2", enabled: true } } } }, await sKey(), ACCOUNT.accountId);
  cRest.server.revision = 1;
  await cRest.area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true }); await cRest.settle();
  await cRest.sync.joined("restore");
  assert.equal(cRest.area.data[KEYS.tgChatId], "2"); assert.equal(cRest.area.data[KEYS.tgToken], TG_A);

  await cRest.sync.setEnabled(false);
  assert.equal((await cRest.sync.status()).status, "off");
  await cRest.sync.setEnabled(true);
  const c401 = await syncSetup(); c401.server.status = 401; await c401.sync.sync();
  assert.deepEqual(c401.dropped, [ACCOUNT.deviceToken]);
  assert.equal((await (await syncSetup({ account: null })).sync.status()).status, "no_account");

  // Sync in-flight local edit is not clobbered by older remote data + poisoned remote timestamp clamped
  let releaseGet = null;
  const infSrv = fakeSyncServer();
  infSrv.blob = await encryptSettings({ v: 1, sections: { telegram: { at: 1_000_500, data: { chatId: "111", enabled: true } }, discord: { at: 1e20, data: { userId: DC_USER, enabled: true } } } }, await sKey(), ACCOUNT.accountId);
  infSrv.revision = 1;
  const innerInf = infSrv.fetchImpl;
  let holdNextGet = false;
  infSrv.fetchImpl = async (url, init) => {
    if (init.method === "GET" && holdNextGet) {
      holdNextGet = false;
      await new Promise((r) => { releaseGet = r; });
    }
    return innerInf(url, init);
  };
  const cInf = await syncSetup({ server: infSrv });
  await cInf.area.set({ [KEYS.tgChatId]: "111", [KEYS.tgEnabled]: true }); await cInf.settle();
  await cInf.sync.syncNow();
  // Poisoned remote timestamp clamped locally and repaired remotely
  assert.equal((await remoteSec(infSrv)).discord.at < 1e15, true);
  const tick = () => new Promise((r) => setTimeout(r, 1));
  // Concurrent edit while GET is in flight survives both merge & restore/accountWins
  for (const mode of ["merge", "accountWins"]) {
    holdNextGet = true;
    const syncP = mode === "accountWins" ? cInf.sync.joined("restore") : cInf.sync.sync();
    while (!releaseGet) await tick();
    const wanted = mode === "accountWins" ? "7777" : "8888";
    await cInf.area.set({ [KEYS.tgChatId]: wanted });
    const unlock = releaseGet; releaseGet = null; unlock();
    await syncP;
    await cInf.settle();
    assert.equal(cInf.area.data[KEYS.tgChatId], wanted);
    assert.equal((await remoteSec(infSrv)).telegram.data.chatId, wanted);
  }

  // Account restore while sync() is in flight never writes old device's sync cursor
  const oldSt = createStatsStore(memArea());
  const curMs = Date.UTC(2026, 5, 20, 12, 0, 0);
  await oldSt.recordScan("OldMint1", curMs - 400 * DAY);
  await oldSt.recordPoolOpen(curMs - 400 * DAY);
  await oldSt.recordScan("CurMint1", curMs);
  let releaseStatsPost = null;
  let postCall = 0;
  const TOKEN_B = "b".repeat(43);
  const cRace = accClient({ area: storedArea(), stats: oldSt, now: () => curMs, routes: {
    "POST /v1/stats": () => {
      postCall++;
      if (postCall === 1) return new Promise((r) => { releaseStatsPost = () => r([200, { stored: 1, ignored: 0 }]); });
      return [200, { stored: 1, ignored: 0 }];
    },
    "POST /v1/auth/restore": () => [201, { accountId: "acc_2", deviceId: "dev_B", deviceToken: TOKEN_B }],
    "GET /v1/stats": () => [200, { from: "2026-01-01", days: [{ day: "2026-06-20", scans: 1, opens: 0 }] }],
    "GET /v1/me": meOk,
  } });
  const racingSync = cRace.c.sync();
  while (!releaseStatsPost) await tick();
  const restorePromise = cRace.c.restore(KEY2);
  while (cRace.area.data[KEYS.account]?.deviceId !== "dev_B") await tick();
  releaseStatsPost();
  await Promise.all([racingSync, restorePromise]);
  assert.equal(cRace.area.data[KEYS.accountSync]?.deviceId, "dev_B");
  assert.equal(postCall, 2);
  assert.equal((await cRace.c.readStats("all")).scans, 2);
  assert.equal((await cRace.c.readStats("all")).poolOpens, 1);
  assert.equal((await cRace.c.readStats("7d")).scans, 1);
  await cRace.c.get();
  const cRaceCached = accClient({ area: cRace.area, stats: oldSt, now: () => curMs, routes: {} });
  assert.equal((await cRaceCached.c.cached()).stats.all.scans, 2);

  // Debounce verification
  const cDeb = await syncSetup();
  await cDeb.sync.sync();
  const origST = globalThis.setTimeout, origCT = globalThis.clearTimeout, timers = new Map();
  let cleared = 0, resolveSynced;
  const syncedP = new Promise((r) => { resolveSynced = r; });
  const origSet = cDeb.area.set;
  cDeb.area.set = async (items) => { await origSet(items); if (items[KEYS.settingsSync]?.status === "synced") resolveSynced(); };
  globalThis.setTimeout = /** @type {any} */ ((fn, delay, ...a) => (delay === SETTINGS_SYNC_CONFIG.debounceMs ? (timers.set(fn, () => fn(...a)), fn) : origST(fn, delay, ...a)));
  globalThis.clearTimeout = /** @type {any} */ ((id) => (timers.delete(id) ? (cleared++, undefined) : origCT(id)));
  try {
    await cDeb.area.set({ [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true }); await cDeb.settle();
    await cDeb.area.set({ [KEYS.tgChatId]: "2" }); await cDeb.settle();
    assert.equal(cleared, 1); assert.equal(timers.size, 1); assert.equal(puts(cDeb.server).length, 0);
    const [fire] = [...timers.values()]; timers.clear(); fire(); await syncedP;
    assert.equal(puts(cDeb.server).length, 1);
  } finally { globalThis.setTimeout = origST; globalThis.clearTimeout = origCT; }
});

test("account checkup: fresh backup auto-join, primary protection, idempotent restore, 401 recovery, readStats & syncIfStale", async () => {
  // 1. Fresh install with storage.sync backup joins automatically via checkBackup() / backupChanged()
  const sFresh = memArea(backupOf("acc_b", KEY2));
  const cFresh = accClient({ syncArea: sFresh, routes: { "POST /v1/auth/restore": restoreOk, "POST /v1/stats": uploadOk } });
  await cFresh.c.checkBackup();
  assert.equal(cFresh.area.data[KEYS.account]?.accountId, "acc_b");
  assert.equal(cFresh.area.data[KEYS.account]?.origin, "backup");
  assert.equal(cFresh.calls.filter((x) => x.path === "/v1/auth/anonymous").length, 0);

  // 2. Established signup account with createdAt resists newer backup, yields only to strictly older backup
  let t = 5_000_000;
  const sPrimary = memArea();
  const cPrimary = accClient({
    syncArea: sPrimary,
    now: () => t,
    routes: { "POST /v1/auth/anonymous": signupOk, "GET /v1/me": meOk, "POST /v1/auth/restore": restoreOk, "POST /v1/stats": uploadOk },
  });
  await cPrimary.c.get();
  assert.equal(cPrimary.area.data[KEYS.account].createdAt, 5_000_000);
  await cPrimary.c.backupChanged({ v: 1, accountId: "acc_newer", accountKey: KEY2, at: 5_000_100 });
  assert.equal(cPrimary.area.data[KEYS.account].accountId, "acc_1");
  await cPrimary.c.backupChanged({ v: 1, accountId: "acc_b", accountKey: KEY2, at: 4_000_000 });
  assert.equal(cPrimary.area.data[KEYS.account].accountId, "acc_b");

  // 3. Legacy signup account without createdAt backfills createdAt from matching backup during fillBackup()
  const legacyArea = memArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY, origin: "signup" } });
  const sLegacy = memArea({ [KEYS.accountBackup]: { v: 1, accountId: "acc_1", accountKey: KEY, at: 2_000_000 } });
  const cLegacy = accClient({ area: legacyArea, syncArea: sLegacy, routes: { "POST /v1/auth/restore": restoreOk } });
  await cLegacy.c.fillBackup();
  assert.equal(legacyArea.data[KEYS.account].createdAt, 2_000_000);
  await cLegacy.c.backupChanged({ v: 1, accountId: "acc_newer", accountKey: KEY2, at: 3_000_000 });
  assert.equal(legacyArea.data[KEYS.account].accountId, "acc_1");

  // 4. Restoring the same key verifies /v1/me without rotating device or wiping accountSync; awaits onJoined("restore")
  let joinedFinished = false;
  let releaseJoined;
  const syncSt = createStatsStore(memArea());
  await syncSt.recordScan("MintSame", NOON);
  const sameArea = memArea({
    [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY, origin: "signup" },
    [KEYS.accountSync]: { deviceId: "dev_1", sent: { "2026-12-07": [1, 0] } },
  });
  const sameCalls = [];
  const cSame = createAccountClient({
    area: sameArea,
    statsStore: syncSt,
    getInstallId: async () => "install-same",
    replaceInstallId: async () => "install-same-2",
    onJoined: async () => { await new Promise((r) => { releaseJoined = r; }); joinedFinished = true; },
    fetchImpl: async (url, init) => {
      const path = url.replace(ACCOUNT_API_URL, "");
      sameCalls.push(`${init.method} ${path}`);
      if (path === "/v1/me") return new Response(JSON.stringify(meOk()[1]), { status: 200 });
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    },
  });
  const sameP = cSame.restore(KEY);
  while (!releaseJoined) await new Promise((r) => setTimeout(r, 1));
  assert.equal(joinedFinished, false);
  releaseJoined();
  assert.deepEqual(await sameP, { ok: true });
  assert.equal(joinedFinished, true);
  assert.deepEqual(sameCalls, ["GET /v1/me"]);
  assert.equal(sameArea.data[KEYS.account].deviceId, "dev_1");
  assert.equal(sameArea.data[KEYS.account].origin, "restore");
  assert.deepEqual(sameArea.data[KEYS.accountSync], { deviceId: "dev_1", sent: { "2026-12-07": [1, 0] } });

  // 5. Revoked device (401 on GET /v1/me) forgets old device, sets skip flag, and recovers cleanly onto a fresh account
  const TOKEN2 = "u".repeat(43);
  const revArea = memArea({ [KEYS.account]: { accountId: "acc_1", deviceId: "dev_1", deviceToken: TOKEN, accountKey: KEY, origin: "signup" } });
  const cRev = accClient({
    area: revArea,
    routes: {
      "GET /v1/me": (call) => (call.auth === `Bearer ${TOKEN}` ? [401, { error: "unauthorized" }] : [200, { accountId: "acc_new", deviceId: "dev_new", plan: "free" }]),
      "POST /v1/auth/anonymous": () => [201, { accountId: "acc_new", accountKey: KEY2, deviceId: "dev_new", deviceToken: TOKEN2 }],
      "POST /v1/stats": uploadOk,
    },
  });
  const [g1, g2] = await Promise.all([cRev.c.get(), cRev.c.get()]);
  assert.deepEqual(g1, { ok: true, status: "ready", plan: "free", deviceId: "dev_new" });
  assert.deepEqual(g2, { ok: true, status: "ready", plan: "free", deviceId: "dev_new" });
  assert.equal(revArea.data[KEYS.accountBackupSkip], "acc_1");
  assert.equal(revArea.data[KEYS.account].accountId, "acc_new");

  // 6. readStats() awaits an in-flight ensure() so first-install Stats returns scope: "account"
  let releaseSignup;
  const statsInFlight = createStatsStore(memArea());
  await statsInFlight.recordScan("MintFirst", NOON);
  const cStats = createAccountClient({
    area: memArea(),
    statsStore: statsInFlight,
    now: () => NOON,
    getInstallId: async () => "install-first",
    replaceInstallId: async () => "install-first-2",
    fetchImpl: async (url) => {
      const path = url.replace(ACCOUNT_API_URL, "");
      if (path === "/v1/auth/anonymous") {
        await new Promise((r) => { releaseSignup = r; });
        return new Response(JSON.stringify(signupOk()[1]), { status: 201 });
      }
      if (path === "/v1/me") return new Response(JSON.stringify(meOk()[1]), { status: 200 });
      if (path === "/v1/stats") return new Response(JSON.stringify({ from: "2026-01-01", days: [] }), { status: 200 });
      return new Response(JSON.stringify({}), { status: 200 });
    },
  });
  const getP = cStats.get();
  while (!releaseSignup) await new Promise((r) => setTimeout(r, 1));
  const readP = cStats.readStats("7d");
  releaseSignup();
  await getP;
  const stRes = await readP;
  assert.equal(stRes.scope, "account");
  assert.equal(stRes.scans, 1);

  // 7. settingsSync.syncIfStale() skips fresh sync and syncs when stale; joined() clears pending debounce timer
  let syncClock = 100_000;
  const syncSrv = fakeSyncServer();
  const syncArea = memArea();
  const ss = createSettingsSync({
    area: syncArea,
    fetchImpl: (...a) => syncSrv.fetchImpl(...a),
    now: () => syncClock,
    currentAccount: async () => ACCOUNT,
    dropToken: async () => {},
  });
  await ss.syncNow();
  const getsBefore = syncSrv.calls.length;
  await ss.syncIfStale(30_000);
  assert.equal(syncSrv.calls.length, getsBefore);
  syncClock += 35_000;
  await ss.syncIfStale(30_000);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(syncSrv.calls.length, getsBefore + 1);

  syncArea.onChange = (c) => ss.onStorageChanged(c);
  await syncArea.set({ [KEYS.tgChatId]: "123", [KEYS.tgEnabled]: true });
  await new Promise((r) => setTimeout(r, 5));
  await ss.joined("restore");
  assert.equal((await ss.status()).status, "synced");
});

test("vault crypto: validation, seal/open, tamper/wrong-password rejection & reseal", async () => {
  assert.equal(validatePassword(/** @type {any} */ (null)), "bad_password");
  assert.equal(validatePassword("short"), "password_short");
  assert.equal(validatePassword("x".repeat(VAULT_CONFIG.maxPasswordLen + 1)), "password_long");
  assert.equal(validatePassword("validPass1"), null);

  const acc = { accountId: "acc_v", deviceId: "dev_v", deviceToken: TOKEN, accountKey: KEY, origin: "signup", createdAt: 12345 };
  const { vault, sessionMaterial } = await sealVault(acc, "secretPass1", { iterations: 1000 });
  assert.equal(isVaultBlob(vault), true);
  assert.ok(!JSON.stringify(vault).includes(TOKEN));
  assert.ok(!JSON.stringify(vault).includes(KEY));
  assert.equal(await openVault(vault, "wrongPass1"), null);

  const tampered = { ...vault, ct: vault.ct.slice(0, -2) + (vault.ct.endsWith("AA") ? "BB" : "AA") };
  assert.equal(await openVault(tampered, "secretPass1"), null);

  const opened = await openVault(vault, "secretPass1");
  assert.deepEqual(opened?.account, acc);

  const updated = { ...acc, accountId: "acc_v2", deviceId: "dev_v2" };
  const resealed = await resealVault(updated, sessionMaterial);
  const opened2 = await openVault(resealed, "secretPass1");
  assert.deepEqual(opened2?.account, updated);
});

test("wallet vault lifecycle: create, restart lock, unlock, auto-lock, password change/migration, import, restore & reset", async () => {
  let clock = 1_000_000;
  const lockEvents = [];
  const syncArea = memArea();
  const sessArea = memArea();
  const localArea = memArea();
  const st = createStatsStore(memArea());
  await st.recordScan("MintVault1", clock);

  let routes = {
    "POST /v1/auth/anonymous": signupOk,
    "GET /v1/me": meOk,
    "POST /v1/stats": uploadOk,
    "GET /v1/stats": () => [200, { from: "2026-01-01", days: [{ day: new Date(clock).toISOString().slice(0, 10), scans: 5, opens: 1 }] }],
    "POST /v1/auth/restore": restoreOk,
  };
  const makeClient = (customRoutes = routes, a = localArea, s = sessArea, sy = syncArea) => {
    const calls = [];
    const c = createAccountClient({
      area: a,
      sessionArea: s,
      syncArea: sy,
      statsStore: st,
      vaultIterations: 1000,
      now: () => clock,
      getInstallId: async () => "install-vault-1",
      replaceInstallId: async () => "install-vault-2",
      onLockChanged: (locked, min) => lockEvents.push({ locked, min }),
      fetchImpl: async (url, init) => {
        const path = url.replace(ACCOUNT_API_URL, "");
        calls.push({ method: init.method, path, auth: init.headers?.Authorization || null });
        const h = customRoutes[`${init.method} ${path}`];
        if (!h) return new Response("{}", { status: 404 });
        const [status, body] = await h({ method: init.method, path, auth: init.headers?.Authorization || null });
        return new Response(body === undefined ? null : JSON.stringify(body), { status });
      },
    });
    return { c, calls };
  };

  const v1 = makeClient();
  assert.deepEqual(await v1.c.state(), { ok: true, state: "needs_setup", hasBackup: false, autoLockMin: 0 });
  assert.equal((await v1.c.get()).status, "needs_setup");
  assert.equal(v1.calls.length, 0);

  // Create vault account: encrypted vault stored, NO plaintext account stored
  assert.equal((await v1.c.create("short")).error, "password_short");
  const created = await v1.c.create("myPassword1");
  assert.deepEqual(created, { ok: true, accountKey: KEY });
  assert.equal(localArea.data[KEYS.account], undefined);
  assert.equal(isVaultBlob(localArea.data[KEYS.accountVault]), true);
  assert.ok(sessArea.data[KEYS.accountSession]);
  assert.equal((await v1.c.get()).hasPassword, true);
  assert.equal((await v1.c.state()).state, "unlocked");

  // Simulate browser restart (session cleared): account is locked, zero network calls, local stats still work
  const restarted = makeClient(routes, localArea, memArea());
  assert.equal((await restarted.c.state()).state, "locked");
  assert.deepEqual(await restarted.c.get(), { ok: true, status: "locked" });
  assert.equal(restarted.calls.length, 0);
  assert.equal((await restarted.c.readStats("7d")).scope, "local");
  assert.equal((await restarted.c.cached()).ok, false);
  assert.equal((await restarted.c.key()).ok, false);

  // Wrong password fails; correct password unlocks
  assert.equal((await restarted.c.unlock("wrongPass1")).error, "wrong_password");
  assert.equal((await restarted.c.unlock("myPassword1")).ok, true);
  assert.equal((await restarted.c.get()).status, "ready");
  assert.equal((await restarted.c.readStats("7d")).scope, "account");

  // Manual lock wipes session & accountView
  await restarted.c.lock();
  assert.equal((await restarted.c.state()).state, "locked");
  assert.equal(localArea.data[KEYS.accountView], undefined);

  // Auto-lock timer expiration
  await restarted.c.unlock("myPassword1");
  assert.equal((await restarted.c.setAutoLock(15)).autoLockMin, 15);
  assert.equal((await restarted.c.setAutoLock(99)).error, "bad_input");
  clock += 14 * 60_000;
  assert.equal((await restarted.c.state()).state, "unlocked");
  clock += 2 * 60_000;
  assert.equal((await restarted.c.state()).state, "locked");

  // Change password (wrong current fails; new password works, old fails)
  await restarted.c.unlock("myPassword1");
  assert.equal((await restarted.c.setPassword({ currentPassword: "nope", newPassword: "newPassword2" })).error, "wrong_password");
  assert.equal((await restarted.c.setPassword({ currentPassword: "myPassword1", newPassword: "newPassword2" })).ok, true);
  await restarted.c.lock();
  assert.equal((await restarted.c.unlock("myPassword1")).error, "wrong_password");
  assert.equal((await restarted.c.unlock("newPassword2")).ok, true);

  // Restore while unlocked keeps password vault (re-seals new account with active session key)
  assert.equal((await restarted.c.restore(KEY2)).ok, true);
  const afterRestart = makeClient(routes, localArea, memArea());
  assert.equal((await afterRestart.c.unlock("newPassword2")).ok, true);
  assert.equal((await afterRestart.c.current())?.accountId, "acc_b");

  // Reset locked vault clears back to needs_setup; skipSetup marks skipped
  await afterRestart.c.lock();
  assert.equal((await afterRestart.c.reset()).ok, true);
  assert.equal((await afterRestart.c.state()).state, "needs_setup");
  await afterRestart.c.skipSetup();
  assert.equal((await afterRestart.c.state()).state, "skipped");

  // Import from manual key & from synced backup
  const impArea = memArea(), impSess = memArea(), impSync = memArea(backupOf("acc_b", KEY2));
  const cImp = makeClient(routes, impArea, impSess, impSync);
  assert.equal((await cImp.c.state()).hasBackup, true);
  assert.equal((await cImp.c.importAccount({ useBackup: true, password: "backupPass1" })).ok, true);
  assert.equal((await cImp.c.current())?.origin, "backup");
  assert.equal((await cImp.c.importAccount({ accountKey: KEY, password: "manualPass1" })).ok, true);
  assert.equal((await cImp.c.current())?.origin, "restore");
  assert.equal(impArea.data[KEYS.account], undefined);

  // Legacy plaintext account migration via setPassword()
  const legArea = storedArea(), legSess = memArea();
  const cLeg = makeClient(routes, legArea, legSess);
  assert.equal((await cLeg.c.state()).state, "legacy");
  assert.equal((await cLeg.c.get()).hasPassword, false);
  assert.equal((await cLeg.c.setPassword({ newPassword: "migratedPass1" })).ok, true);
  assert.equal(legArea.data[KEYS.account], undefined);
  assert.equal(isVaultBlob(legArea.data[KEYS.accountVault]), true);
  assert.equal((await cLeg.c.state()).state, "unlocked");

  // Remote 401 on unlocked vault clears vault & session and returns signed_out
  const revRoutes = { ...routes, "GET /v1/me": () => [401, { error: "unauthorized" }] };
  const cRevVault = makeClient(revRoutes, legArea, legSess);
  assert.deepEqual(await cRevVault.c.get(), { ok: true, status: "signed_out" });
  assert.equal(legArea.data[KEYS.accountVault], undefined);
  assert.equal(legArea.data[KEYS.accountBackupSkip], "acc_1");
});

test("Firefox consent: no sign-in data means no account request; no technical data means a neutral name, no counts and no sync", async () => {
  const only = (...types) => async (t) => types.includes(t);
  const routes = { "POST /v1/auth/anonymous": signupOk, "POST /v1/auth/restore": restoreOk, "GET /v1/me": meOk, "POST /v1/stats": uploadOk, "POST /v1/activity": () => [200, {}] };
  const none = accClient({ routes, area: storedArea(), allowed: only("technicalAndInteraction") });
  await none.c.restore(KEY).catch(() => {});
  await none.c.activity("alert_setup");
  assert.equal(none.calls.length, 0);

  const stats = createStatsStore(memArea());
  await stats.recordScan("mint1");
  const auth = accClient({ routes, stats, allowed: only("authenticationInfo") });
  assert.equal((await auth.c.create("correct horse")).ok, true);
  await auth.c.sync();
  await auth.c.activity("alert_setup");
  assert.deepEqual([...new Set(auth.calls.map((c) => c.path))].filter((p) => p !== "/v1/me"), ["/v1/auth/anonymous"]);
  assert.equal(auth.calls[0].body.label, "Browser");
  assert.match(auth.calls[0].body.installId, /^[0-9a-f-]{36}$/);
  assert.notEqual(auth.calls[0].body.installId, auth.ids[0]);

  const calls = [];
  const sync = createSettingsSync({ area: memArea(), currentAccount: async () => ({ accountId: "acc_1", accountKey: KEY, deviceToken: TOKEN }), dropToken: async () => {}, fetchImpl: async (u) => { calls.push(u); return new Response("{}"); }, allowed: only("authenticationInfo") });
  await sync.sync();
  assert.equal(calls.length, 0);
  assert.deepEqual([(await sync.status()).enabled, (await sync.status()).status], [false, "off"]);
});
