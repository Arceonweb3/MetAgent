const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, fakeStorage, CORE } = require("./load");

const FILES = [...CORE, "src/notifications/storage.js"];

test("concurrent updateWatchlist calls do not overwrite each other", async () => {
  const fake = fakeStorage({ metagent_pending_notifs: [] });
  const M = loadMetAgent(FILES, { extApi: fake });

  const mints = Array.from({ length: 20 }, (_, i) => `mint${i}`);
  await Promise.all(mints.map((mint) => new Promise((resolve) => {
    M.updateWatchlist((list) => { list.push({ mint }); }, resolve);
  })));

  assert.deepEqual(fake.data.metagent_pending_notifs.map((n) => n.mint).sort(), [...mints].sort());
});

test("updateWatchlist returning false skips the write", async () => {
  const fake = fakeStorage({ metagent_pending_notifs: [{ mint: "a" }] });
  const M = loadMetAgent(FILES, { extApi: fake });
  let setCalled = false;
  const origSet = fake.storage.local.set;
  fake.storage.local.set = (...args) => { setCalled = true; origSet(...args); };

  const saved = await new Promise((resolve) => M.updateWatchlist(() => false, (_, s) => resolve(s)));
  assert.equal(saved, false);
  assert.equal(setCalled, false);
});

test("a throwing mutator does not block later updates", async () => {
  const fake = fakeStorage({ metagent_pending_notifs: [] });
  const M = loadMetAgent(FILES, { extApi: fake });
  M.updateWatchlist(() => { throw new Error("boom"); });
  await new Promise((resolve) => M.updateWatchlist((list) => { list.push({ mint: "ok" }); }, resolve));
  assert.deepEqual(fake.data.metagent_pending_notifs, [{ mint: "ok" }]);
});

test("findWatchlistItem matches mints", () => {
  const M = loadMetAgent(FILES);
  const list = [{ mint: "AbC" }, { mint: "xyz" }];
  assert.equal(M.findWatchlistItem(list, "AbC"), list[0]);
  assert.equal(M.findWatchlistItem(list, "nope"), undefined);
});

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

test("watchlist.toggle adds a token, and removes it on the second call", async () => {
  const fake = fakeStorage({ metagent_pending_notifs: [] });
  const M = loadMetAgent(FILES, { extApi: fake });

  const added = await new Promise((r) => M.watchlist.toggle({ mint: "MintA", symbol: "AAA", poolType: "damm_v2", tabId: 3 }, (_, a) => r(a)));
  assert.equal(added, true);
  const [entry] = fake.data.metagent_pending_notifs;
  assert.equal(entry.mint, "MintA");
  assert.equal(entry.poolType, "damm", "legacy damm_v2 is stored as damm");
  assert.equal(entry.tabId, 3);
  assert.equal(typeof entry.addedAt, "number");

  const addedAgain = await new Promise((r) => M.watchlist.toggle({ mint: "minta" }, (_, a) => r(a)));
  assert.equal(addedAgain, false, "same mint in another case counts as watched");
  assert.deepEqual(fake.data.metagent_pending_notifs, []);
});

test("watchlist.setTarget, fillMeta, remove and clear change only what they name", async () => {
  const fake = fakeStorage({ metagent_pending_notifs: [
    { mint: "A", symbol: "", name: "Kept", poolType: "all" },
    { mint: "B", symbol: "BBB", name: "", poolType: "dlmm" },
  ] });
  const M = loadMetAgent(FILES, { extApi: fake });

  M.watchlist.setTarget("A", "dlmm");
  M.watchlist.fillMeta("A", { symbol: "AAA", name: "Overwritten?" });
  M.watchlist.setTarget("missing", "damm");
  await wait();
  const [a, b] = fake.data.metagent_pending_notifs;
  assert.equal(a.poolType, "dlmm");
  assert.equal(a.symbol, "AAA");
  assert.equal(a.name, "Kept", "an existing name is never overwritten");
  assert.equal(b.poolType, "dlmm");

  M.watchlist.remove("a");
  await wait();
  assert.deepEqual(fake.data.metagent_pending_notifs.map((n) => n.mint), ["B"]);
  M.watchlist.clear();
  await wait();
  assert.deepEqual(fake.data.metagent_pending_notifs, []);
});
