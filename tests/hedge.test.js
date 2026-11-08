const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, loadBackground, CORE } = require("./load");

// hedgedFirst races the Solana RPCs (src/bg/http.js)
const M = loadBackground().bg;

// Starter that resolves `value` after `ms`, and records whether it was started and aborted
function starter(value, ms, log, name) {
  return (signal) => {
    log.push(`start ${name}`);
    signal.addEventListener("abort", () => log.push(`abort ${name}`));
    return new Promise((resolve) => setTimeout(() => resolve(value), ms));
  };
}

test("hedgedFirst: a fast first answer never starts the backup", async () => {
  const log = [];
  const result = await M.hedgedFirst([starter("a", 5, log, "a"), starter("b", 5, log, "b")], 50);
  assert.equal(result, "a");
  assert.deepEqual(log, ["start a", "abort a"]);
});

test("hedgedFirst: a slow first answer starts the backup, and the faster one wins", async () => {
  const log = [];
  const result = await M.hedgedFirst([starter("a", 200, log, "a"), starter("b", 5, log, "b")], 20);
  assert.equal(result, "b");
  assert.ok(log.includes("start b"));
  assert.ok(log.includes("abort a"), "the slow request is aborted");
});

test("hedgedFirst: a failure starts the next one right away", async () => {
  const log = [];
  const t0 = Date.now();
  const failing = (signal) => { log.push("start a"); return Promise.reject(new Error("down")); };
  const result = await M.hedgedFirst([failing, starter("b", 5, log, "b")], 1000);
  assert.equal(result, "b");
  assert.ok(Date.now() - t0 < 500, "didn't wait for the hedge delay");
});

test("hedgedFirst: null when every request fails, or when there is none", async () => {
  const log = [];
  assert.equal(await M.hedgedFirst([starter(null, 5, log, "a"), starter(null, 5, log, "b")], 1), null);
  assert.equal(await M.hedgedFirst([], 1), null);
});

test("extractAddressesFromURL reads a passed destination URL instead of the current page", () => {
  const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
  const C = loadMetAgent(CORE, { url: "https://gmgn.ai/" });
  assert.deepEqual(Array.from(C.extractAddressesFromURL()), []);
  assert.deepEqual(Array.from(C.extractAddressesFromURL(`https://gmgn.ai/sol/token/${MINT}`)), [MINT]);
  assert.equal(C.detectAddressKindFromURL(MINT, `https://gmgn.ai/sol/token/${MINT}`), "mint");
});
