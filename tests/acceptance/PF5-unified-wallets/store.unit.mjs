// Hidden benchmark PF5-unified-wallets: the wallet store (src/popup/portfolio-store.js), black-box.
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const S = await import(pathToFileURL(path.join(REPO, "src/popup/portfolio-store.js")).href);

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  return out;
}
const A = (seed) => { const b = crypto.createHash("sha256").update(`pf5:${seed}`).digest(); b[0] = b[0] || 9; return base58(b); };

test("exports: MAX_WALLETS is 10, inGroup gone, the rest still there", () => {
  assert.equal(S.MAX_WALLETS, 10);
  assert.equal("inGroup" in S, false, "inGroup is no longer exported");
  for (const k of ["shortAddress", "walletLabel", "walletMonogram", "removeWallet", "selectedIn", "portfolioTotals", "NAME_MAX",
    "loadPortfolio", "saveWallets", "saveSelected", "addWallet", "sanitizeWallets"]) assert.ok(k in S, `${k} exported`);
});

test("addWallet returns { ok, list, wallet } with wallet = { address, name } and no group", () => {
  const a = A(1);
  const r = S.addWallet([], a, "Main");
  assert.equal(r.ok, true);
  assert.deepEqual(r.wallet, { address: a, name: "Main" });
  assert.equal("group" in r.wallet, false);
  assert.deepEqual(r.list, [{ address: a, name: "Main" }]);
  for (const w of r.list) assert.equal("group" in w, false);
  // a 4th arg (old group param) must not sneak a group back in
  const r2 = S.addWallet(r.list, A(2), "Whale", "tracker");
  assert.equal(r2.ok, true);
  assert.equal("group" in r2.wallet, false, "a passed 'tracker' does not create a group key");
  assert.equal(r2.list.length, 2);
  // input list not mutated
  assert.equal(r.list.length, 1);
});

test("addWallet: duplicate → error with 'already'; regardless of old group of the stored entry", () => {
  const a = A(3);
  const list = S.addWallet([], a, "X").list;
  const r = S.addWallet(list, a, "Y");
  assert.equal(r.ok, false);
  assert.match(r.error, /already/i);
  const legacy = [{ address: a, name: "T", group: "tracker" }];
  const r3 = S.addWallet(legacy, a, "Z");
  assert.equal(r3.ok, false);
  assert.match(r3.error, /already/i);
});

test("addWallet: 10 in total; the 11th fails with a message mentioning 10", () => {
  let list = [];
  for (let i = 0; i < 10; i++) {
    const r = S.addWallet(list, A(`cap${i}`), `W${i}`);
    assert.equal(r.ok, true, `wallet ${i + 1} accepted`);
    list = r.list;
  }
  const r = S.addWallet(list, A("cap10"), "Eleventh");
  assert.equal(r.ok, false);
  assert.match(r.error, /\b10\b/);
  // mixed legacy groups count together too: 5 mine + 5 tracker = full
  const mixed = Array.from({ length: 10 }, (_, i) => ({ address: A(`mx${i}`), name: "", group: i % 2 ? "tracker" : "mine" }));
  const r2 = S.addWallet(mixed, A("mx10"), "");
  assert.equal(r2.ok, false, "5 'mine' + 5 'tracker' already fill the 10");
  assert.match(r2.error, /\b10\b/);
});

test("addWallet: invalid / empty address still refused", () => {
  assert.equal(S.addWallet([], "nope", "x").ok, false);
  assert.equal(S.addWallet([], "", "x").ok, false);
});

test("sanitizeWallets: drops group, keeps tracker and mine entries, de-duplicates, invalid dropped", () => {
  const a = A("s1"), b = A("s2"), c = A("s3");
  const out = S.sanitizeWallets([
    { address: a, name: "Mine", group: "mine" },
    { address: b, name: "Whale", group: "tracker" },
    { address: a, name: "Dup", group: "tracker" },
    { address: "bad", name: "Bad" },
    { address: c, name: "Old" },
    null,
  ]);
  assert.deepEqual(out, [{ address: a, name: "Mine" }, { address: b, name: "Whale" }, { address: c, name: "Old" }]);
  for (const w of out) assert.deepEqual(Object.keys(w).sort(), ["address", "name"]);
  assert.deepEqual(S.sanitizeWallets("x"), []);
  assert.deepEqual(S.sanitizeWallets(undefined), []);
});

test("sanitizeWallets: 12 stored (mixed groups) → only the first 10 kept, in order", () => {
  const raw = Array.from({ length: 12 }, (_, i) => ({ address: A(`t12-${i}`), name: `N${i}`, group: i % 3 === 0 ? "tracker" : "mine" }));
  const out = S.sanitizeWallets(raw);
  assert.equal(out.length, 10);
  assert.deepEqual(out.map((w) => w.address), raw.slice(0, 10).map((w) => w.address));
  // trackers first then mine: still first 10 overall
  const raw2 = [...Array.from({ length: 6 }, (_, i) => ({ address: A(`tr-${i}`), name: "", group: "tracker" })),
    ...Array.from({ length: 6 }, (_, i) => ({ address: A(`mi-${i}`), name: "", group: "mine" }))];
  const out2 = S.sanitizeWallets(raw2);
  assert.deepEqual(out2.map((w) => w.address), raw2.slice(0, 10).map((w) => w.address));
});

test("sanitizeWallets: names trimmed and cut to NAME_MAX", () => {
  const out = S.sanitizeWallets([{ address: A("nm"), name: `  ${"x".repeat(S.NAME_MAX + 10)}  `, group: "tracker" }]);
  assert.equal(out[0].name, "x".repeat(S.NAME_MAX));
});

test("unchanged helpers", () => {
  const a = A("h1"), b = A("h2");
  assert.equal(S.shortAddress(a), `${a.slice(0, 4)}…${a.slice(-4)}`);
  assert.equal(S.walletLabel({ address: a, name: "" }), S.shortAddress(a));
  assert.equal(S.walletLabel({ address: a, name: "Bob" }), "Bob");
  assert.equal(S.walletMonogram({ address: a, name: "Main wallet" }), "MW");
  assert.equal(S.walletMonogram({ address: a, name: "degen" }), "DE");
  const list = [{ address: a, name: "" }, { address: b, name: "" }];
  assert.deepEqual(S.removeWallet(list, a), [{ address: b, name: "" }]);
  assert.equal(S.selectedIn(list, b), b);
  assert.equal(S.selectedIn(list, A("zz")), "all");
  assert.equal(S.selectedIn(list, "all"), "all");
  const t = S.portfolioTotals([{ valueUsd: 100, pnlUsd: -5, pnlPct: -5, depositUsd: 105 }]);
  assert.equal(t.value, 100);
  assert.equal(t.pnl, -5);
  assert.equal(t.mood, "down");
});
