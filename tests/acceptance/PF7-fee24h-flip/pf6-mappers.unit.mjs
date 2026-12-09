// Hidden benchmark PF6-meteora-rows: per-token detail in dlmmLpPosition / dammLpPosition (black-box).
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const M = await import(pathToFileURL(path.join(REPO, "src/bg/wallet/mappers.js")).href);

const WSOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const POP = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const DMM = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const POOL = "5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6";
const NOW = Math.floor(Date.now() / 1000);
const meta = { pool: POOL, x: { mint: POP, symbol: "POP" }, y: { mint: WSOL, symbol: "SOL" }, binStep: 80, baseFeePct: 0.8, lastClosedAt: null };
const close = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${msg}: expected ${b}, got ${a}`);
const NULL_KEYS = ["balanceX", "balanceY", "unclaimedX", "unclaimedY", "unclaimedUsd", "unclaimedSol"];

function dlmmRow(extra = {}) {
  return {
    positionAddress: "PoS1111111111111111111111111111111111111111", isClosed: false, isOutOfRange: false, createdAt: NOW - 7200,
    minPrice: "1.5", maxPrice: "2.5", lowerBinId: -10, upperBinId: 10, poolActivePrice: "2",
    pnlUsd: "5", pnlPctChange: "4", pnlSol: "0.03", pnlSolPctChange: "3",
    allTimeDeposits: { total: { usd: "125", sol: "0.85" } },
    allTimeWithdrawals: { total: { usd: "0", sol: "0" } },
    allTimeFees: { total: { usd: "1", sol: "0.007" } },
    unrealizedPnl: {
      balances: "130", balancesSol: "0.9",
      balanceTokenX: { amount: "12.5", usd: "100", amountSol: "0.6667" },
      balanceTokenY: { amount: "0.2", usd: "30", amountSol: "0.2" },
      unclaimedFeeTokenX: { amount: "3.25", usd: "1.5", amountSol: "0.01" },
      unclaimedFeeTokenY: { amount: "0.004", usd: "0.6", amountSol: "0.004" },
    },
    ...extra,
  };
}

test("DLMM open: balanceX/Y and unclaimedX/Y = { symbol, amount, usd, sol } as numbers", () => {
  const p = M.dlmmLpPosition(dlmmRow(), meta);
  assert.deepEqual(p.balanceX, { symbol: "POP", amount: 12.5, usd: 100, sol: 0.6667 });
  assert.deepEqual(p.balanceY, { symbol: "SOL", amount: 0.2, usd: 30, sol: 0.2 });
  assert.deepEqual(p.unclaimedX, { symbol: "POP", amount: 3.25, usd: 1.5, sol: 0.01 });
  assert.deepEqual(p.unclaimedY, { symbol: "SOL", amount: 0.004, usd: 0.6, sol: 0.004 });
  close(p.unclaimedUsd, 2.1, "unclaimedUsd = 1.5 + 0.6");
  close(p.unclaimedSol, 0.014, "unclaimedSol = 0.01 + 0.004");
});

test("DLMM open: existing fields keep their meaning", () => {
  const p = M.dlmmLpPosition(dlmmRow(), meta);
  assert.equal(p.status, "open");
  assert.equal(p.type, "DLMM");
  assert.equal(p.name, "POP / SOL");
  assert.equal(p.pool, POOL);
  assert.equal(p.valueUsd, 130);
  assert.equal(p.valueSol, 0.9);
  assert.equal(p.pnlUsd, 5);
  assert.equal(p.pnlPct, 4);
  assert.equal(p.pnlSol, 0.03);
  assert.equal(p.depositUsd, 125);
  assert.equal(p.minPrice, 1.5);
  assert.equal(p.maxPrice, 2.5);
  assert.equal(p.binStep, 80);
  assert.equal(p.baseFeePct, 0.8);
  assert.equal(p.activePrice, 2);
  assert.equal(p.inRange, true);
});

test("DLMM open: only token X fee known → unclaimedUsd/Sol = X's; no fee tokens → null", () => {
  const r1 = dlmmRow();
  delete r1.unrealizedPnl.unclaimedFeeTokenY;
  const p1 = M.dlmmLpPosition(r1, meta);
  close(p1.unclaimedUsd, 1.5, "unclaimedUsd with only X");
  close(p1.unclaimedSol, 0.01, "unclaimedSol with only X");
  const r2 = dlmmRow();
  delete r2.unrealizedPnl.unclaimedFeeTokenY;
  delete r2.unrealizedPnl.unclaimedFeeTokenX;
  const p2 = M.dlmmLpPosition(r2, meta);
  assert.equal(p2.unclaimedUsd, null);
  assert.equal(p2.unclaimedSol, null);
});

test("DLMM: missing/garbage token values → null numbers, symbol still from the pool", () => {
  const r = dlmmRow();
  r.unrealizedPnl.balanceTokenX = { amount: "x", usd: null };
  const p = M.dlmmLpPosition(r, meta);
  assert.equal(p.balanceX.symbol, "POP");
  assert.equal(p.balanceX.amount, null);
  assert.equal(p.balanceX.usd, null);
  assert.equal(p.balanceX.sol, null);
});

test("DLMM closed: all per-token fields and unclaimed sums are null", () => {
  const p = M.dlmmLpPosition(dlmmRow({ isClosed: true, closedAt: NOW - 60 }), meta);
  assert.equal(p.status, "closed");
  for (const k of NULL_KEYS) assert.equal(p[k], null, `${k} null when closed`);
});

function dammRow(extra = {}) {
  return {
    position_address: "DaMM111111111111111111111111111111111111111", pool_address: "DaMMPooL11111111111111111111111111111111111",
    token_x: { address: DMM, symbol: "DMM" }, token_y: { address: USDC, symbol: "USDC" }, created_at: NOW - 3600,
    total_deposits: { amount_x_usd: "25", amount_y_usd: "25", amount_x_sol: "0.16", amount_y_sol: "0.17" },
    total_withdraws: { amount_x_usd: "0", amount_y_usd: "0" },
    total_claimed_fees: { amount_x_usd: "0", amount_y_usd: "0" },
    current_position: {
      current_deposits: { amount_x: "50", amount_x_usd: "20", amount_x_sol: "0.13", amount_y: "30", amount_y_usd: "30", amount_y_sol: "0.2" },
      unclaimed_fees: { amount_x: "1", amount_x_usd: "0.4", amount_x_sol: "0.0026", amount_y: "0.5", amount_y_usd: "0.5", amount_y_sol: "0.0033" },
    },
    unrealized_pnl: "2", unrealized_pnl_change_pct: "4", pnl_sol: "0.01", pnl_sol_pct_change: "1",
    ...extra,
  };
}

test("DAMM v2 open: balance and unclaimed per token from current_deposits / unclaimed_fees", () => {
  const p = M.dammLpPosition(dammRow(), false);
  assert.deepEqual(p.balanceX, { symbol: "DMM", amount: 50, usd: 20, sol: 0.13 });
  assert.deepEqual(p.balanceY, { symbol: "USDC", amount: 30, usd: 30, sol: 0.2 });
  assert.deepEqual(p.unclaimedX, { symbol: "DMM", amount: 1, usd: 0.4, sol: 0.0026 });
  assert.deepEqual(p.unclaimedY, { symbol: "USDC", amount: 0.5, usd: 0.5, sol: 0.0033 });
  close(p.unclaimedUsd, 0.9, "DAMM unclaimedUsd");
  close(p.unclaimedSol, 0.0059, "DAMM unclaimedSol");
  // existing fields
  assert.equal(p.type, "DAMM v2");
  assert.equal(p.name, "DMM / USDC");
  close(p.valueUsd, 50, "valueUsd");
  assert.equal(p.binStep, null);
  assert.equal(p.minPrice, null);
});

test("DAMM v2 open: no unclaimed_fees → unclaimedUsd/Sol null", () => {
  const r = dammRow();
  delete r.current_position.unclaimed_fees;
  const p = M.dammLpPosition(r, false);
  assert.equal(p.unclaimedUsd, null);
  assert.equal(p.unclaimedSol, null);
});

test("DAMM v2 closed: per-token fields and unclaimed sums null", () => {
  const p = M.dammLpPosition(dammRow({ closed_at: NOW - 30, pnl: "3", pnl_change_pct: "5" }), true);
  assert.equal(p.status, "closed");
  for (const k of NULL_KEYS) assert.equal(p[k], null, `${k} null when closed`);
});
