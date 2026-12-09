// Hidden benchmark PF3: portfolioTotals(positions) black-box checks. Run: node --test totals.unit.mjs
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const { portfolioTotals } = await import(pathToFileURL(path.join(REPO, "src/popup/portfolio-store.js")).href);

const close = (got, want, msg) => assert.ok(typeof got === "number" && Math.abs(got - want) < 1e-9, `${msg}: expected ${want}, got ${got}`);
const pctOf = (list) => portfolioTotals(list).pct;

test("brief example 1: size-weighted average, deposit first then value as weight", () => {
  const r = portfolioTotals([
    { pnlPct: 8.25, depositUsd: 400, withdrawUsd: 0, valueUsd: 420, pnlUsd: 33 },
    { pnlPct: -1.5, depositUsd: 200, withdrawUsd: 0, valueUsd: 197, pnlUsd: -3 },
    { pnlPct: 3, depositUsd: null, withdrawUsd: 0, valueUsd: 120, pnlUsd: 3.6 },
  ]);
  close(r.pct, 3360 / 720, "pct");
  close(r.value, 737, "value");
  close(r.pnl, 33.6, "pnl");
  assert.equal(r.mood, "up");
});

test("brief example 2: withdrawUsd does not affect pct", () => {
  close(pctOf([{ pnlPct: -20, depositUsd: 100, withdrawUsd: 150, valueUsd: 0, pnlUsd: 30 }]), -20, "pct");
  close(pctOf([{ pnlPct: -20, depositUsd: 100, withdrawUsd: 99.9, valueUsd: 5, pnlUsd: -253 }]), -20, "pct with huge withdraw");
  // changing withdrawUsd alone never changes pct
  const base = [{ pnlPct: 12, depositUsd: 300, valueUsd: 10, pnlUsd: 1 }, { pnlPct: -4, depositUsd: 100, valueUsd: 10, pnlUsd: 1 }];
  const a = pctOf(base.map((p) => ({ ...p, withdrawUsd: 0 })));
  const b = pctOf(base.map((p, i) => ({ ...p, withdrawUsd: i ? 5000 : 290 })));
  close(a, 8, "pct no withdraw");
  close(b, 8, "pct with withdraw");
});

test("brief example 3/4 and empty list: null when no position qualifies", () => {
  assert.equal(pctOf([{ pnlPct: null, depositUsd: 100, valueUsd: 100, pnlUsd: 5 }]), null);
  assert.equal(pctOf([{ pnlPct: 5, depositUsd: 0, valueUsd: 0, pnlUsd: 5 }]), null);
  assert.equal(pctOf([]), null);
  const e = portfolioTotals([]);
  assert.equal(e.value, 0);
  assert.equal(e.pnl, 0);
  assert.equal(e.mood, "up");
});

test("pnlPct that is not a finite number is skipped", () => {
  for (const bad of [null, undefined, NaN, Infinity, -Infinity, "5"]) {
    assert.equal(pctOf([{ pnlPct: bad, depositUsd: 100, valueUsd: 100 }]), null, `only pnlPct=${String(bad)}`);
    close(pctOf([{ pnlPct: bad, depositUsd: 1000, valueUsd: 1000 }, { pnlPct: 7, depositUsd: 10 }]), 7, `pnlPct=${String(bad)} next to a good one`);
  }
  // a position with no pnlPct field at all
  close(pctOf([{ depositUsd: 1000, valueUsd: 1000 }, { pnlPct: -3.5, depositUsd: 10 }]), -3.5, "missing pnlPct");
});

test("pnlPct of 0 counts with its weight", () => {
  close(pctOf([{ pnlPct: 0, depositUsd: 100 }, { pnlPct: 10, depositUsd: 100 }]), 5, "pct");
  close(pctOf([{ pnlPct: 0, depositUsd: 50 }]), 0, "single zero");
});

test("weight falls back from depositUsd to valueUsd unless deposit is a finite number > 0", () => {
  const two = (dep, val) => pctOf([{ pnlPct: 10, depositUsd: dep, valueUsd: val }, { pnlPct: 0, depositUsd: 100 }]);
  // weight from value 300 → (3000 + 0) / 400 = 7.5
  for (const dep of [null, undefined, 0, -50, NaN, Infinity, "400"]) close(two(dep, 300), 7.5, `depositUsd=${String(dep)}`);
  // deposit 300 wins over value 1
  close(two(300, 1), 7.5, "deposit preferred over value");
  close(two(300, null), 7.5, "deposit with no value");
});

test("no usable weight: position skipped", () => {
  for (const [dep, val] of [[null, null], [0, 0], [-1, -1], [null, -20], [undefined, undefined], [NaN, NaN], [null, Infinity], ["10", "10"]]) {
    assert.equal(pctOf([{ pnlPct: 50, depositUsd: dep, valueUsd: val }]), null, `only dep=${String(dep)} val=${String(val)}`);
    close(pctOf([{ pnlPct: 50, depositUsd: dep, valueUsd: val }, { pnlPct: 2, depositUsd: 10 }]), 2, `dep=${String(dep)} val=${String(val)} next to a good one`);
  }
});

test("weighted, not plain average; large values", () => {
  close(pctOf([{ pnlPct: 100, depositUsd: 1 }, { pnlPct: -10, depositUsd: 99 }]), (100 - 990) / 100, "pct");
  close(pctOf([{ pnlPct: 250, depositUsd: 1000 }, { pnlPct: 50, valueUsd: 1000 }]), 150, "pct ≥ 100");
  close(pctOf([{ pnlPct: -99.5, depositUsd: 1e6 }, { pnlPct: -99.5, depositUsd: 0.01 }]), -99.5, "pct");
});

test("value, pnl and mood unchanged: sums, non-numbers count as 0, mood follows pnl", () => {
  const r = portfolioTotals([
    { valueUsd: 100, pnlUsd: -40, pnlPct: 90, depositUsd: 100 },
    { valueUsd: null, pnlUsd: undefined, pnlPct: 1, depositUsd: 100 },
    { valueUsd: "50", pnlUsd: "60", pnlPct: 1, depositUsd: 100 },
    { valueUsd: 25.5, pnlUsd: 10, pnlPct: 1, depositUsd: 100 },
  ]);
  close(r.value, 125.5, "value");
  close(r.pnl, -30, "pnl");
  assert.equal(r.mood, "down", "pnl < 0 → down even though pct is positive");
  close(r.pct, 93 / 4, "pct");
  const z = portfolioTotals([{ valueUsd: 10, pnlUsd: 0, pnlPct: -5, depositUsd: 10 }]);
  assert.equal(z.mood, "up", "pnl 0 → up");
  close(z.pct, -5, "pct");
  for (const k of ["value", "pnl", "pct", "mood"]) assert.ok(k in r, `has ${k}`);
});
