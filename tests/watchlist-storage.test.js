import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, fakeStorage, CORE } from "./load.js";

const FILES = [...CORE, "src/notifications/storage.js"];
const KEY = "metagent_pending_notifs";

// Wires content-script extApi.runtime.sendMessage to the real background router sharing fake.storage.local
function fakeWatchlistApi(initial = {}) {
  const fake = fakeStorage(initial);
  let onMessage = null;
  const noopEvent = { addListener() {} };
  const bgApi = {
    storage: {
      local: fake.storage.local,
      sync: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      onChanged: fake.storage.onChanged,
    },
    runtime: { onMessage: { addListener: (fn) => { onMessage = fn; } } },
    action: { onClicked: noopEvent },
    alarms: { get: async () => ({}), create() {}, onAlarm: noopEvent },
    tabs: { query: async () => [], sendMessage: async () => ({}) },
  };
  loadBackground({ extApi: bgApi, router: true });
  fake.runtime = {
    id: "test",
    sendMessage(msg) {
      return new Promise((resolve) => {
        let settled = false;
        const respond = (reply) => {
          if (settled) return;
          settled = true;
          resolve(reply);
        };
        const keptOpen = onMessage(msg, { tab: { id: 1 } }, respond);
        if (keptOpen !== true && !settled) resolve(undefined);
      });
    },
  };
  return fake;
}

test("quick watchlist changes don't overwrite each other", async () => {
  const fake = fakeWatchlistApi({ [KEY]: [] });
  const M = loadMetAgent(FILES, { extApi: fake });
  const mints = Array.from({ length: 20 }, (_, i) => `mint${i}`);
  await Promise.all(mints.map((mint) => M.watchlist.toggle({ mint })));
  assert.deepEqual(fake.data[KEY].map((n) => n.mint).sort(), [...mints].sort());
});

test("findWatchlistItem matches mints in any case", () => {
  const M = loadMetAgent(FILES);
  const list = [{ mint: "AbC" }, { mint: "xyz" }];
  assert.equal(M.findWatchlistItem(list, "abc"), list[0]);
  assert.equal(M.findWatchlistItem(list, "nope"), undefined);
});

test("watchlist.toggle adds a token, and removes it on the second call", async () => {
  const fake = fakeWatchlistApi({ [KEY]: [] });
  const M = loadMetAgent(FILES, { extApi: fake });

  const first = await M.watchlist.toggle({ mint: "MintA", symbol: "AAA", poolType: "damm_v2", tabId: 3 });
  assert.equal(first.added, true);
  const [entry] = fake.data[KEY];
  assert.equal(entry.mint, "MintA");
  assert.equal(entry.poolType, "damm", "legacy damm_v2 is stored as damm");
  assert.equal(entry.tabId, 3);
  assert.equal(typeof entry.addedAt, "number");

  const second = await M.watchlist.toggle({ mint: "minta" });
  assert.equal(second.added, false, "same mint in another case counts as watched");
  assert.deepEqual(fake.data[KEY], []);
});

test("watchlist.setTarget, fillMeta, remove and clear change only what they name", async () => {
  const fake = fakeWatchlistApi({ [KEY]: [
    { mint: "A", symbol: "", name: "Kept", poolType: "all" },
    { mint: "B", symbol: "BBB", name: "", poolType: "dlmm" },
  ] });
  const M = loadMetAgent(FILES, { extApi: fake });

  await Promise.all([
    M.watchlist.setTarget("A", "dlmm"),
    M.watchlist.fillMeta("A", { symbol: "AAA", name: "Overwritten?" }),
    M.watchlist.setTarget("missing", "damm"),
  ]);
  const [a, b] = fake.data[KEY];
  assert.equal(a.poolType, "dlmm");
  assert.equal(a.symbol, "AAA");
  assert.equal(a.name, "Kept", "an existing name is never overwritten");
  assert.equal(b.poolType, "dlmm");

  await M.watchlist.remove("a");
  assert.deepEqual(fake.data[KEY].map((n) => n.mint), ["B"]);
  await M.watchlist.clear();
  assert.deepEqual(fake.data[KEY], []);
});

test("broken watchlist entries in storage are dropped, and load never fails", async () => {
  const fake = fakeWatchlistApi({ [KEY]: [{ mint: "A" }, null, "x", { symbol: "no mint" }, { mint: 5 }] });
  const M = loadMetAgent(FILES, { extApi: fake });
  assert.deepEqual(Array.from(await M.watchlist.load(), (n) => n.mint), ["A"]);
  const offline = loadMetAgent(FILES, { extApi: {
    storage: { local: { get() { throw new Error("context invalidated"); } } },
    runtime: { sendMessage() { throw new Error("context invalidated"); } },
  } });
  assert.deepEqual(Array.from(await offline.watchlist.load()), []);
  assert.equal(await offline.watchlist.remove("A"), null, "a failed change resolves null instead of throwing");
});

// ── Telegram settings ──
const TG = { token: "metagent_tg_token", chat: "metagent_tg_chat_id", enabled: "metagent_tg_enabled" };
const getTg = (M) => M.getNotificationSettings();
const saveTg = (M, settings) => M.saveNotificationSettings(settings);
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("saving unchanged Telegram settings writes nothing", async () => {
  const fake = fakeStorage({ [TG.token]: "1:a", [TG.chat]: "42", [TG.enabled]: true });
  const M = loadMetAgent(FILES, { extApi: fake });
  await getTg(M);
  let writes = 0;
  const set = fake.storage.local.set;
  fake.storage.local.set = (obj) => { writes++; return set(obj); };
  await saveTg(M, { token: "1:a", chatId: "42", enabled: true });
  assert.equal(writes, 0);
  await saveTg(M, { token: "1:a", chatId: "43", enabled: true });
  assert.equal(writes, 1);
  assert.equal(fake.data[TG.chat], "43");
});

test("watchlist.setTarget clears delivered channel state (`sent`) when target changes", async () => {
  const fake = fakeWatchlistApi({ [KEY]: [{ mint: "A", symbol: "AAA", poolType: "dlmm", sent: ["telegram"], sentForType: "DLMM" }] });
  const M = loadMetAgent(FILES, { extApi: fake });
  await M.watchlist.setTarget("A", "dlmm");
  assert.deepEqual(fake.data[KEY][0].sent, ["telegram"], "same target preserves sent");
  await M.watchlist.setTarget("A", "damm");
  assert.equal(fake.data[KEY][0].poolType, "damm");
  assert.equal(fake.data[KEY][0].sent, undefined, "changing target clears sent");
  assert.equal(fake.data[KEY][0].sentForType, undefined);
});

test("a Telegram change from another tab doesn't stop this tab from writing the old value back", async () => {
  const fake = fakeStorage({ [TG.token]: "1:a", [TG.chat]: "777", [TG.enabled]: true });
  const M = loadMetAgent(FILES, { extApi: fake });
  const exported = await getTg(M); // e.g. the backup export read
  await fake.storage.local.set({ [TG.chat]: "changed" }); // another tab
  await settle();
  await saveTg(M, exported); // the backup import
  assert.equal(fake.data[TG.chat], "777");
});
