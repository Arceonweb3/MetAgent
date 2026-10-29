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
