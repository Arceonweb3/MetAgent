import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, fakeStorage, CORE } from "./load.js";

const FILES = [...CORE, "src/notifications/storage.js"];
const KEY = "metagent_pending_notifs";
const EVM_ADDR = "0x1234567890abcdef1234567890abcdef12345678";

test("quick watchlist changes don't overwrite each other", async () => {
  const fake = fakeStorage({ [KEY]: [] });
  const M = loadMetAgent(FILES, { extApi: fake });
  const mints = Array.from({ length: 20 }, (_, i) => `mint${i}`);
  await Promise.all(mints.map((mint) => M.watchlist.toggle({ mint })));
  assert.deepEqual(fake.data[KEY].map((n) => n.address).sort(), [...mints].sort());
  assert.ok(fake.data[KEY].every((n) => n.chain === "solana"));
});

test("findWatchlistItem matches addresses in any case and scopes by chain", () => {
  const M = loadMetAgent(FILES);
  const list = [
    { mint: "AbC" },
    { chain: "base", address: EVM_ADDR },
    { chain: "bsc", address: EVM_ADDR },
  ];
  assert.equal(M.findWatchlistItem(list, "abc"), list[0]);
  assert.equal(M.findWatchlistItem(list, "abc", "solana"), list[0]);
  assert.equal(M.findWatchlistItem(list, "abc", "base"), undefined);
  assert.equal(M.findWatchlistItem(list, EVM_ADDR.toUpperCase(), "bsc"), list[2]);
  assert.equal(M.findWatchlistItem(list, "nope"), undefined);
});

test("watchlist.toggle adds a token, and removes it on the second call", async () => {
  const fake = fakeStorage({ [KEY]: [] });
  const M = loadMetAgent(FILES, { extApi: fake });

  const first = await M.watchlist.toggle({ mint: "MintA", symbol: "AAA", poolType: "damm_v2", tabId: 3 });
  assert.equal(first.added, true);
  const [entry] = fake.data[KEY];
  assert.equal(entry.chain, "solana");
  assert.equal(entry.address, "MintA");
  assert.equal(entry.poolType, "damm", "legacy damm_v2 is stored as damm");
  assert.equal(entry.tabId, 3);
  assert.equal(typeof entry.addedAt, "number");

  const second = await M.watchlist.toggle({ mint: "minta" });
  assert.equal(second.added, false, "same mint in another case counts as watched");
  assert.deepEqual(fake.data[KEY], []);
});

test("watchlist isolates identical EVM addresses across chains", async () => {
  const fake = fakeStorage({ [KEY]: [] });
  const M = loadMetAgent(FILES, { extApi: fake });

  await M.watchlist.toggle({ chain: "base", address: EVM_ADDR, symbol: "BASETOK", poolType: "v4" });
  await M.watchlist.toggle({ chain: "bsc", address: EVM_ADDR, symbol: "BSCTOK", poolType: "v3" });
  assert.equal(fake.data[KEY].length, 2);

  await M.watchlist.setTarget(EVM_ADDR, "base", "all");
  assert.equal(fake.data[KEY].find((e) => e.chain === "base").poolType, "all");
  assert.equal(fake.data[KEY].find((e) => e.chain === "bsc").poolType, "v3");

  await M.watchlist.remove(EVM_ADDR, "base");
  assert.equal(fake.data[KEY].length, 1);
  assert.equal(fake.data[KEY][0].chain, "bsc");
});

test("watchlist.setTarget, fillMeta, remove and clear change only what they name (including legacy entries)", async () => {
  const fake = fakeStorage({ [KEY]: [
    { mint: "A", symbol: "", name: "Kept", poolType: "all" },
    { mint: "B", symbol: "BBB", name: "", poolType: "dlmm" },
  ] });
  const M = loadMetAgent(FILES, { extApi: fake });

  // Legacy entries normalize on read to { chain: "solana", address }
  const loaded = await M.watchlist.load();
  assert.equal(loaded[0].chain, "solana");
  assert.equal(loaded[0].address, "A");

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
  assert.deepEqual(fake.data[KEY].map((n) => n.address), ["B"]);
  await M.watchlist.clear();
  assert.deepEqual(fake.data[KEY], []);
});

test("broken watchlist entries in storage are dropped, and load never fails", async () => {
  const fake = fakeStorage({ [KEY]: [
    { mint: "A" },
    { chain: "base", address: EVM_ADDR },
    { address: EVM_ADDR }, // EVM address missing chain -> dropped
    { chain: "invalidchain", address: EVM_ADDR },
    null,
    "x",
    { symbol: "no mint" },
    { mint: 5 },
  ] });
  const M = loadMetAgent(FILES, { extApi: fake });
  assert.deepEqual(Array.from(await M.watchlist.load(), (n) => `${n.chain}:${n.address}`), [
    "solana:A",
    `base:${EVM_ADDR}`,
  ]);
  const offline = loadMetAgent(FILES, { extApi: { storage: { local: { get() { throw new Error("context invalidated"); } } } } });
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

test("a Telegram change from another tab doesn't stop this tab from writing the old value back", async () => {
  const fake = fakeStorage({ [TG.token]: "1:a", [TG.chat]: "777", [TG.enabled]: true });
  const M = loadMetAgent(FILES, { extApi: fake });
  const exported = await getTg(M); // e.g. the backup export read
  await fake.storage.local.set({ [TG.chat]: "changed" }); // another tab
  await settle();
  await saveTg(M, exported); // the backup import
  assert.equal(fake.data[TG.chat], "777");
});
