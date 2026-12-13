import test from "node:test";
import assert from "node:assert/strict";
import {
  SETTINGS_SYNC_CONFIG, SECTIONS, SECTION_KEYS, SYNCED_KEYS, settingsKey, encryptSettings, decryptSettings,
  sectionEntries, createSettingsSync,
} from "../src/bg/settings-sync.js";
import { KEYS } from "../src/shared/protocol.js";

// Made-up credentials, built from parts so secret scanners don't mistake them for real ones
const KEY = ["MA", "ABCD", "EFGH", "JKMN", "PQRS", "TVWX", "YZ01"].join("-");
const ACCOUNT = { accountId: "acc-1", deviceToken: "t".repeat(43), accountKey: KEY };
const TG_A = "111111:" + "A".repeat(35);
const TG_B = "222222:" + "B".repeat(35);
const DC_USER = "1".repeat(9) + "2".repeat(9);

/** Deep copy with object keys sorted, the way chrome.storage hands values back */
const sorted = (x) => Array.isArray(x) ? x.map(sorted)
  : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;

/** storage.local stand-in; its change events go to `sync.onStorageChanged` once wired */
function memoryArea() {
  const data = {};
  const area = {
    data,
    onChange: /** @type {null | ((c: object) => any)} */ (null),
    pending: /** @type {Promise<any>[]} */ ([]),
    get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
    set: async (items) => {
      const changes = {};
      for (const [k, v] of Object.entries(items)) { data[k] = sorted(structuredClone(v)); changes[k] = { newValue: v }; }
      if (area.onChange) area.pending.push(Promise.resolve().then(() => area.onChange?.(changes)));
    },
  };
  return area;
}

/** The settings server: one blob per account, optimistic locking by revision */
function fakeServer() {
  const s = { revision: 0, blob: /** @type {string | null} */ (null), calls: /** @type {any[]} */ ([]), status: 200 };
  s.fetchImpl = async (_url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    s.calls.push({ method: init.method, auth: init.headers.Authorization, body });
    if (s.status !== 200) return new Response("{}", { status: s.status });
    if (init.method === "GET") return Response.json({ revision: s.revision, blob: s.blob, updatedAt: s.revision ? 1 : null });
    if (body.baseRevision !== s.revision) return Response.json({ error: "conflict" }, { status: 409 });
    s.revision += 1;
    s.blob = body.blob;
    return Response.json({ revision: s.revision });
  };
  return s;
}

async function setup({ account = ACCOUNT } = {}) {
  const area = memoryArea();
  const server = fakeServer();
  const dropped = [];
  let clock = 1_000_000;
  const sync = createSettingsSync({
    area, fetchImpl: (...a) => server.fetchImpl(...a), now: () => (clock += 1000),
    currentAccount: async () => account, dropToken: async (t) => { dropped.push(t); },
  });
  area.onChange = (c) => sync.onStorageChanged(c);
  const settle = async () => { while (area.pending.length) await area.pending.shift(); };
  return { area, server, sync, dropped, settle };
}

const key = () => settingsKey(KEY, ACCOUNT.accountId);
const serverSections = async (server) => (await decryptSettings(server.blob, await key(), ACCOUNT.accountId))?.sections;
async function putRemote(server, sections) {
  server.blob = await encryptSettings({ v: 1, sections }, await key(), ACCOUNT.accountId);
  server.revision += 1;
}
const puts = (server) => server.calls.filter((c) => c.method === "PUT");

test("the exported config and key lists cover the four sections", () => {
  assert.deepEqual(SECTIONS, ["quickfill", "hotkeys", "telegram", "discord"]);
  assert.equal(SETTINGS_SYNC_CONFIG.maxTries, 3);
  assert.ok(SETTINGS_SYNC_CONFIG.debounceMs <= 10_000);
  assert.deepEqual(SYNCED_KEYS, Object.values(SECTION_KEYS).flat());
  for (const k of [KEYS.quickfill, KEYS.hotkeys, KEYS.tgChatId, KEYS.dcUserId]) assert.ok(SYNCED_KEYS.includes(k));
  // Bot tokens never follow the account
  for (const k of [KEYS.tgToken, KEYS.dcToken]) assert.ok(!SYNCED_KEYS.includes(k));
  assert.ok(!SYNCED_KEYS.includes(KEYS.settingsSync));
});

test("a blob decrypts only with the same account key and id, and a fresh IV is used each time", async () => {
  const plain = { v: 1, sections: { telegram: { at: 5, data: { token: TG_A, chatId: "1", enabled: true } } } };
  const k = await key();
  const a = await encryptSettings(plain, k, ACCOUNT.accountId);
  const b = await encryptSettings(plain, k, ACCOUNT.accountId);
  assert.match(a, /^v1\.[\w-]+\.[\w-]+$/);
  assert.notEqual(a, b);
  assert.ok(!a.includes("AAAA"));
  assert.deepEqual(await decryptSettings(a, k, ACCOUNT.accountId), plain);
  assert.equal(await decryptSettings(a, k, "acc-2"), null);
  assert.equal(await decryptSettings(a, await settingsKey(KEY.replace("ABCD", "ABCE"), ACCOUNT.accountId), ACCOUNT.accountId), null);
  const parts = a.split(".");
  const flipped = parts[2][0] === "A" ? "B" + parts[2].slice(1) : "A" + parts[2].slice(1);
  assert.equal(await decryptSettings(`v1.${parts[1]}.${flipped}`, k, ACCOUNT.accountId), null);
  assert.equal(await decryptSettings("v2.x.y", k, ACCOUNT.accountId), null);
  assert.equal(await decryptSettings(null, k, ACCOUNT.accountId), null);
});

test("sectionEntries accepts valid server data and refuses bad shapes", () => {
  assert.deepEqual(sectionEntries("telegram", { chatId: "-100123", enabled: true }),
    { [KEYS.tgChatId]: "-100123", [KEYS.tgEnabled]: true });
  assert.deepEqual(sectionEntries("telegram", { chatId: "", enabled: false }),
    { [KEYS.tgChatId]: "", [KEYS.tgEnabled]: false });
  // A token in an old blob is ignored, never written
  assert.deepEqual(sectionEntries("telegram", { token: TG_A, chatId: "1", enabled: true }),
    { [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  assert.equal(sectionEntries("telegram", { chatId: "1" }), null);
  assert.equal(sectionEntries("telegram", { chatId: "x<y", enabled: true }), null);
  assert.equal(sectionEntries("discord", { token: "", userId: "x<script>", enabled: true }), null);
  assert.equal(sectionEntries("quickfill", [1, 2]), null);
  assert.equal(sectionEntries("hotkeys", "x"), null);
  assert.ok(sectionEntries("hotkeys", {})?.[KEYS.hotkeys]);
  assert.equal(sectionEntries("other", {}), null);
});

test("a local edit uploads encrypted; the stored sync state holds no plaintext", async () => {
  const { area, server, sync, settle } = await setup();
  await sync.sync();
  assert.equal(puts(server).length, 0, "nothing set → nothing uploaded");
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "4242", [KEYS.tgEnabled]: true });
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer
  assert.equal(puts(server).length, 1);
  assert.deepEqual(Object.keys(puts(server)[0].body).sort(), ["baseRevision", "blob"]);
  assert.equal(puts(server)[0].auth, `Bearer ${ACCOUNT.deviceToken}`);
  assert.deepEqual((await serverSections(server)).telegram.data, { chatId: "4242", enabled: true });
  assert.ok(!JSON.stringify(await serverSections(server)).includes("AAAA"), "the bot token never goes up");
  const state = JSON.stringify(area.data[KEYS.settingsSync]);
  assert.ok(!state.includes("AAAA") && !state.includes("4242"), state);
  assert.equal((await sync.status()).status, "synced");
});

test("a newer section from another device is applied without uploading it back", async () => {
  const { area, server, sync, settle } = await setup();
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer
  const qf = { zeta: 1, dlmm: [], alpha: { z: 1, a: 2 } }; // keys come back sorted from storage
  const later = 10_000_000;
  await putRemote(server, {
    ...(await serverSections(server)),
    telegram: { at: later, data: { token: TG_B, chatId: "2", enabled: false } },
    quickfill: { at: later, data: qf },
  });
  const before = puts(server).length;
  await sync.sync();
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer
  await settle();
  assert.equal(area.data[KEYS.tgToken], TG_A, "an old blob's token never replaces the local one");
  assert.equal(area.data[KEYS.tgChatId], "2");
  assert.equal(area.data[KEYS.tgEnabled], false);
  // The blob held a token: one token-free upload, then quiet
  assert.equal(puts(server).length, before + 1);
  assert.ok(!("token" in (await serverSections(server)).telegram.data));
  const after = puts(server).length;
  await sync.syncNow();
  assert.equal(puts(server).length, after, "no ping-pong");
  assert.ok(area.data[KEYS.quickfill]);
});

test("sections merge one by one: the newer edit wins each section", async () => {
  const { area, server, sync, settle } = await setup();
  await putRemote(server, { telegram: { at: 1, data: { token: TG_B, chatId: "2", enabled: true } },
    discord: { at: 99_000_000, data: { token: "", userId: DC_USER, enabled: true } } });
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer // first sync: local values count as very old → account wins
  assert.equal(area.data[KEYS.tgChatId], "2");
  assert.equal(area.data[KEYS.tgToken], TG_A);
  await area.set({ [KEYS.tgChatId]: "77" });
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer
  const remote = await serverSections(server);
  assert.equal(remote.telegram.data.chatId, "77");
  assert.equal(remote.discord.data.userId, DC_USER);
  assert.equal(area.data[KEYS.dcUserId], DC_USER);
});

test("a 409 fetches, merges and retries, at most maxTries times", async () => {
  const { area, server, sync, settle } = await setup();
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  await settle();
  const inner = server.fetchImpl;
  let bumps = 1;
  server.fetchImpl = async (url, init) => {
    if (init.method === "PUT" && bumps-- > 0) await putRemote(server, (await serverSections(server)) || {}); // someone wrote meanwhile
    return inner(url, init);
  };
  await sync.syncNow();
  assert.equal(puts(server).length, 2);
  assert.equal(server.revision, 2);
  // Always conflicting: stops after maxTries
  server.calls.length = 0;
  bumps = Infinity;
  await area.set({ [KEYS.tgChatId]: "2" });
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer
  assert.equal(puts(server).length, SETTINGS_SYNC_CONFIG.maxTries);
  assert.equal((await sync.status()).status, "pending");
});

test("a blob this account can't read is never overwritten", async () => {
  const { area, server, sync, settle } = await setup();
  server.revision = 3;
  server.blob = "v1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAA";
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer
  assert.equal(puts(server).length, 0);
  assert.equal((await sync.status()).status, "error");
});

test("after a restore the account's sections replace this browser's", async () => {
  const { area, server, sync, settle } = await setup();
  await putRemote(server, { telegram: { at: 1, data: { token: TG_B, chatId: "2", enabled: true } } });
  // A local value newer than the account's, but a restore lets the account win
  await area.set({ [KEYS.settingsSync]: { accountId: ACCOUNT.accountId, revision: 0, at: { telegram: 50_000_000 }, known: {} } });
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  await settle();
  await sync.joined("restore");
  assert.equal(area.data[KEYS.tgChatId], "2");
  assert.equal(area.data[KEYS.tgToken], TG_A, "the local bot token stays");
});

test("sync off: no traffic; on again: syncs at once", async () => {
  const { area, server, sync, settle } = await setup();
  await sync.setEnabled(false);
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  await settle();
  await sync.syncNow(); // also drops the listener's debounce timer
  assert.equal(server.calls.length, 0);
  assert.deepEqual(await sync.status(), { ok: true, enabled: false, status: "off", lastSyncAt: null });
  await sync.setEnabled(true);
  assert.equal(puts(server).length, 1);
});

test("offline and server errors leave settings alone; a 401 drops the device token", async () => {
  const { area, server, sync, dropped, settle } = await setup();
  await area.set({ [KEYS.tgToken]: TG_A, [KEYS.tgChatId]: "1", [KEYS.tgEnabled]: true });
  await settle();
  server.status = 503;
  await sync.sync();
  assert.equal((await sync.status()).status, "pending");
  server.fetchImpl = async () => { throw new TypeError("offline"); };
  await sync.sync();
  assert.equal((await sync.status()).status, "offline");
  assert.equal(area.data[KEYS.tgToken], TG_A);
  const s2 = fakeServer();
  s2.status = 401;
  const area2 = memoryArea();
  const sync2 = createSettingsSync({ area: area2, fetchImpl: s2.fetchImpl, currentAccount: async () => ACCOUNT, dropToken: async (t) => { dropped.push(t); } });
  await sync2.sync();
  assert.deepEqual(dropped, [ACCOUNT.deviceToken]);
});

test("no account: nothing is sent", async () => {
  const { server, sync } = await setup({ account: null });
  await sync.sync();
  assert.equal(server.calls.length, 0);
  assert.equal((await sync.status()).status, "no_account");
});

test("a token-only edit uploads nothing", async () => {
  const { area, server, sync, settle } = await setup();
  await area.set({ [KEYS.tgChatId]: "4242", [KEYS.tgEnabled]: true });
  await settle();
  await sync.syncNow();
  const before = puts(server).length;
  await area.set({ [KEYS.tgToken]: TG_A });
  await settle();
  await sync.syncNow();
  assert.equal(puts(server).length, before);
});
