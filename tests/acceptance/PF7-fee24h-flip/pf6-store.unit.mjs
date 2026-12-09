// Hidden benchmark PF6-meteora-rows: the portfolio store (src/popup/portfolio-store.js), black-box.
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

// A fake storage.local, installed before the module (and its extApi) loads
const mem = new Map();
const writes = [];
globalThis.chrome = {
  runtime: { id: "bench", sendMessage: () => Promise.resolve(), onMessage: { addListener() {} } },
  storage: {
    local: {
      get: async (keys) => {
        const list = keys == null ? [...mem.keys()] : Array.isArray(keys) ? keys : typeof keys === "string" ? [keys] : Object.keys(keys);
        return Object.fromEntries(list.filter((k) => mem.has(k)).map((k) => [k, structuredClone(mem.get(k))]));
      },
      set: async (values) => { writes.push(structuredClone(values)); for (const [k, v] of Object.entries(values)) mem.set(k, structuredClone(v)); },
      remove: async (keys) => { for (const k of [].concat(keys)) mem.delete(k); },
    },
    onChanged: { addListener() {}, removeListener() {} },
  },
};

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const S = await import(pathToFileURL(path.join(REPO, "src/popup/portfolio-store.js")).href);

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  return out;
}
const A = (seed) => { const b = crypto.createHash("sha256").update(`pf6:${seed}`).digest(); b[0] = b[0] || 9; return base58(b); };
const near = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${msg}: expected ${b}, got ${a}`);

test("exports exist", () => {
  for (const k of ["selectedIn", "renameWallet", "portfolioTotals", "groupByPool", "loadPortfolio", "saveUnit", "NAME_MAX"]) assert.ok(k in S, `${k} exported`);
});

test("selectedIn: kept if in list, else first wallet, '' for empty list; 'all' → first", () => {
  const a = A(1), b = A(2);
  const list = [{ address: a, name: "" }, { address: b, name: "" }];
  assert.equal(S.selectedIn(list, b), b);
  assert.equal(S.selectedIn(list, a), a);
  assert.equal(S.selectedIn(list, "all"), a);
  assert.equal(S.selectedIn(list, A("zz")), a);
  assert.equal(S.selectedIn(list, undefined), a);
  assert.equal(S.selectedIn(list, null), a);
  assert.equal(S.selectedIn([], "all"), "");
  assert.equal(S.selectedIn([], a), "");
  assert.equal(S.selectedIn([], undefined), "");
});

test("renameWallet: renames, trims, cuts to NAME_MAX, does not mutate; empty allowed", () => {
  const a = A("r1"), b = A("r2");
  const list = [{ address: a, name: "Old" }, { address: b, name: "Other" }];
  const snap = structuredClone(list);
  const r = S.renameWallet(list, a, "  New name  ");
  assert.equal(r.ok, true);
  assert.deepEqual(r.wallet, { address: a, name: "New name" });
  assert.deepEqual(r.list, [{ address: a, name: "New name" }, { address: b, name: "Other" }]);
  assert.deepEqual(list, snap, "input list not mutated");
  const long = S.renameWallet(list, b, "y".repeat(S.NAME_MAX + 7));
  assert.equal(long.ok, true);
  assert.equal(long.wallet.name, "y".repeat(S.NAME_MAX));
  assert.equal(long.list[1].name, "y".repeat(S.NAME_MAX));
  assert.equal(long.list.length, 2);
  const empty = S.renameWallet(list, a, "   ");
  assert.equal(empty.ok, true);
  assert.equal(empty.wallet.name, "");
  assert.equal(empty.list[0].name, "");
});

test("renameWallet: unknown address → { ok: false, error }", () => {
  const r = S.renameWallet([{ address: A("x1"), name: "X" }], A("nope"), "Y");
  assert.equal(r.ok, false);
  assert.equal(typeof r.error, "string");
  assert.ok(r.error.length > 0);
  const r2 = S.renameWallet([], A("nope"), "Y");
  assert.equal(r2.ok, false);
});

test("portfolioTotals usd (default): value, pnl, deposit-weighted pct, fees, mood", () => {
  const ps = [
    { valueUsd: 300, pnlUsd: 30, pnlPct: 10, depositUsd: 300, unclaimedUsd: 1.25, valueSol: 2, pnlSol: -0.1, pnlSolPct: -5, depositSol: 2, unclaimedSol: 0.01 },
    { valueUsd: 100, pnlUsd: -10, pnlPct: -10, depositUsd: 100, unclaimedUsd: 0.75, valueSol: 0.5, pnlSol: 0.02, pnlSolPct: 4, depositSol: 1, unclaimedSol: 0.005 },
  ];
  for (const t of [S.portfolioTotals(ps), S.portfolioTotals(ps, "usd")]) {
    near(t.value, 400, "value");
    near(t.pnl, 20, "pnl");
    near(t.pct, 5, "pct weighted by depositUsd");
    near(t.fees, 2, "fees usd");
    assert.equal(t.mood, "up");
  }
});

test("portfolioTotals sol: valueSol, pnlSol, pnlSolPct weighted by depositSol, fees in SOL, mood from SOL pnl", () => {
  const ps = [
    { valueUsd: 300, pnlUsd: 30, pnlPct: 10, depositUsd: 300, unclaimedUsd: 1.25, valueSol: 2, pnlSol: -0.1, pnlSolPct: -5, depositSol: 2, unclaimedSol: 0.01 },
    { valueUsd: 100, pnlUsd: -10, pnlPct: -10, depositUsd: 100, unclaimedUsd: 0.75, valueSol: 0.5, pnlSol: 0.02, pnlSolPct: 4, depositSol: 1, unclaimedSol: 0.005 },
  ];
  const t = S.portfolioTotals(ps, "sol");
  near(t.value, 2.5, "value sol");
  near(t.pnl, -0.08, "pnl sol");
  near(t.pct, (-5 * 2 + 4 * 1) / 3, "pct weighted by depositSol");
  near(t.fees, 0.015, "fees sol");
  assert.equal(t.mood, "down", "SOL pnl < 0 → down even though USD pnl is up");
});

test("portfolioTotals sol: no depositSol → weighted by valueSol; null SOL values skipped", () => {
  const ps = [
    { valueSol: 3, pnlSol: 0.3, pnlSolPct: 10, depositSol: null },
    { valueSol: 1, pnlSol: -0.1, pnlSolPct: -10, depositSol: null },
    { valueSol: null, pnlSol: null, pnlSolPct: null, depositSol: null, valueUsd: 999 },
  ];
  const t = S.portfolioTotals(ps, "sol");
  near(t.value, 4, "value sol");
  near(t.pnl, 0.2, "pnl sol");
  near(t.pct, 5, "pct weighted by valueSol");
  assert.equal(t.mood, "up");
  assert.equal(S.portfolioTotals([], "sol").pct, null);
  assert.equal(S.portfolioTotals([{ valueUsd: 10, pnlUsd: 0, pnlPct: 0, depositUsd: 10 }]).mood, "up", "pnl 0 → up");
});

const P = (pool, type, valueUsd, valueSol, extra = {}) => ({
  pool, type, name: `${pool.slice(0, 3)} / SOL`, binStep: type === "DLMM" ? 80 : null, baseFeePct: type === "DLMM" ? 0.8 : null,
  activePrice: type === "DLMM" ? 2 : null, valueUsd, valueSol, pnlUsd: 1, pnlPct: 1, depositUsd: valueUsd, pnlSol: 0.01, pnlSolPct: 1, depositSol: valueSol,
  unclaimedUsd: 0.5, unclaimedSol: 0.003, address: `${pool}-${valueUsd}`, ...extra,
});

test("groupByPool usd: one group per pool, sorted by total value; positions by value", () => {
  const p1 = A("pool1"), p2 = A("pool2"), p3 = A("pool3");
  const ps = [P(p1, "DLMM", 10, 1), P(p2, "DLMM", 50, 0.2), P(p1, "DLMM", 30, 0.5), P(p3, "DAMM v2", 5, 0.03)];
  const g = S.groupByPool(ps);
  assert.equal(g.length, 3);
  assert.deepEqual(g.map((x) => x.pool), [p2, p1, p3]);
  const g1 = g[1];
  assert.equal(g1.type, "DLMM");
  assert.equal(g1.name, ps[0].name);
  assert.equal(g1.binStep, 80);
  assert.equal(g1.baseFeePct, 0.8);
  assert.equal(g1.activePrice, 2);
  assert.deepEqual(g1.positions.map((p) => p.valueUsd), [30, 10]);
  assert.deepEqual(g1.totals, S.portfolioTotals(g1.positions, "usd"));
  near(g1.totals.value, 40, "group value");
  near(g1.totals.fees, 1, "group fees");
  assert.equal(g[2].type, "DAMM v2");
  assert.equal(g[2].binStep, null);
  assert.deepEqual(S.groupByPool([]), []);
  assert.deepEqual(S.groupByPool(ps, "usd").map((x) => x.pool), [p2, p1, p3]);
});

test("groupByPool sol: order and inner order by SOL value; totals in SOL", () => {
  const p1 = A("pool1"), p2 = A("pool2");
  const ps = [P(p1, "DLMM", 30, 0.5), P(p2, "DLMM", 50, 0.2), P(p1, "DLMM", 10, 1)];
  const g = S.groupByPool(ps, "sol");
  assert.deepEqual(g.map((x) => x.pool), [p1, p2]);
  assert.deepEqual(g[0].positions.map((p) => p.valueSol), [1, 0.5]);
  near(g[0].totals.value, 1.5, "SOL group value");
  assert.deepEqual(g[0].totals, S.portfolioTotals(g[0].positions, "sol"));
});

test("loadPortfolio: unit from metagent_portfolio_unit (sol/usd, else usd); 'all' → first; empty → ''", async () => {
  const a = A("l1"), b = A("l2");
  mem.clear();
  mem.set("metagent_portfolio_wallets", [{ address: a, name: "A" }, { address: b, name: "B" }]);
  mem.set("metagent_portfolio_selected", "all");
  mem.set("metagent_portfolio_unit", "sol");
  let r = await S.loadPortfolio();
  assert.equal(r.unit, "sol");
  assert.equal(r.selected, a);
  assert.equal(r.wallets.length, 2);
  mem.set("metagent_portfolio_selected", b);
  mem.set("metagent_portfolio_unit", "usd");
  r = await S.loadPortfolio();
  assert.equal(r.unit, "usd");
  assert.equal(r.selected, b);
  for (const bad of ["eur", "SOL", 5, null]) {
    mem.set("metagent_portfolio_unit", bad);
    assert.equal((await S.loadPortfolio()).unit, "usd", `stored ${JSON.stringify(bad)} → usd`);
  }
  mem.delete("metagent_portfolio_unit");
  assert.equal((await S.loadPortfolio()).unit, "usd");
  mem.clear();
  r = await S.loadPortfolio();
  assert.deepEqual(r.wallets, []);
  assert.equal(r.selected, "");
  assert.equal(r.unit, "usd");
});

test("saveUnit writes metagent_portfolio_unit", async () => {
  mem.clear();
  writes.length = 0;
  await S.saveUnit("sol");
  assert.equal(mem.get("metagent_portfolio_unit"), "sol");
  await S.saveUnit("usd");
  assert.equal(mem.get("metagent_portfolio_unit"), "usd");
  assert.ok(writes.every((w) => Object.keys(w).every((k) => k === "metagent_portfolio_unit")), "only the unit key written");
});
