// Hidden benchmark PF7-fee24h-flip: fee24hPct in the mappers and portfolioTotals / groupByPool (black-box).
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

globalThis.chrome = { runtime: { id: "bench" }, storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} } } };
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const M = await import(pathToFileURL(path.join(REPO, "src/bg/wallet/mappers.js")).href);
const S = await import(pathToFileURL(path.join(REPO, "src/popup/portfolio-store.js")).href);

const WSOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const POP = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const NOW = Math.floor(Date.now() / 1000);
const meta = { pool: "5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6", x: { mint: POP, symbol: "POP" }, y: { mint: WSOL, symbol: "SOL" }, binStep: 80, baseFeePct: 0.8, lastClosedAt: null };
const near = (a, b, msg, eps = 1e-6) => assert.ok(a != null && Math.abs(a - b) < eps, `${msg}: expected ≈${b}, got ${a}`);

const dlmm = (extra) => ({ positionAddress: "PoS1111111111111111111111111111111111111111", isClosed: false, isOutOfRange: false, createdAt: NOW - 100,
  minPrice: "1", maxPrice: "2", poolActivePrice: "1.5", unrealizedPnl: { balances: "10", balancesSol: "0.1" }, ...extra });
const damm = (extra) => ({ position_address: "DaMM111111111111111111111111111111111111111", pool_address: "DaMMPooL11111111111111111111111111111111111",
  token_x: { address: POP, symbol: "POP" }, token_y: { address: USDC, symbol: "USDC" }, created_at: NOW - 100,
  current_position: { current_deposits: { amount_x_usd: "5", amount_y_usd: "5" } }, ...extra });

test("DLMM fee24hPct from feePerTvl24h (string, percent); missing/garbage → null; closed → null", () => {
  assert.equal(M.dlmmLpPosition(dlmm({ feePerTvl24h: "0.48" }), meta).fee24hPct, 0.48);
  assert.equal(M.dlmmLpPosition(dlmm({ feePerTvl24h: "0" }), meta).fee24hPct, 0);
  assert.equal(M.dlmmLpPosition(dlmm({}), meta).fee24hPct, null);
  assert.equal(M.dlmmLpPosition(dlmm({ feePerTvl24h: "abc" }), meta).fee24hPct, null);
  assert.equal(M.dlmmLpPosition(dlmm({ feePerTvl24h: "0.48", isClosed: true, closedAt: NOW }), meta).fee24hPct, null);
});

test("DAMM v2 fee24hPct from fee_per_tvl_24h (number); missing → null; closed → null", () => {
  assert.equal(M.dammLpPosition(damm({ fee_per_tvl_24h: 0.15 }), false).fee24hPct, 0.15);
  assert.equal(M.dammLpPosition(damm({ fee_per_tvl_24h: "0.15" }), false).fee24hPct, 0.15);
  assert.equal(M.dammLpPosition(damm({}), false).fee24hPct, null);
  assert.equal(M.dammLpPosition(damm({ fee_per_tvl_24h: 0.15, closed_at: NOW }), true).fee24hPct, null);
});

test("portfolioTotals usd: fee24hPct weighted by valueUsd (example ≈0.2067)", () => {
  const t = S.portfolioTotals([{ valueUsd: 9.61, fee24hPct: 0.48 }, { valueUsd: 46.31, fee24hPct: 0.15 }], "usd");
  near(t.fee24hPct, (9.61 * 0.48 + 46.31 * 0.15) / 55.92, "weighted");
  near(t.fee24hPct, 0.2067, "≈0.2067", 1e-4);
  near(S.portfolioTotals([{ valueUsd: 9.61, fee24hPct: 0.48 }, { valueUsd: 46.31, fee24hPct: 0.15 }]).fee24hPct, 0.2067, "default unit usd", 1e-4);
});

test("portfolioTotals: skips null fee / non-positive value; null when none left", () => {
  const t = S.portfolioTotals([
    { valueUsd: 10, fee24hPct: 0.5 },
    { valueUsd: 100, fee24hPct: null },
    { valueUsd: 0, fee24hPct: 9 },
    { valueUsd: -5, fee24hPct: 9 },
    { valueUsd: null, fee24hPct: 9 },
  ], "usd");
  near(t.fee24hPct, 0.5, "only the first counts");
  assert.equal(S.portfolioTotals([{ valueUsd: 10, fee24hPct: null }], "usd").fee24hPct, null);
  assert.equal(S.portfolioTotals([], "usd").fee24hPct, null);
  assert.equal(S.portfolioTotals([{ valueUsd: 0, fee24hPct: 1 }]).fee24hPct, null);
});

test("portfolioTotals sol: weighted by valueSol", () => {
  const ps = [{ valueUsd: 9.61, valueSol: 0.1, fee24hPct: 0.48 }, { valueUsd: 46.31, valueSol: 0.9, fee24hPct: 0.15 }];
  near(S.portfolioTotals(ps, "sol").fee24hPct, 0.183, "sol weights");
  // valueSol null → left out in SOL
  near(S.portfolioTotals([{ valueUsd: 50, valueSol: null, fee24hPct: 2 }, { valueUsd: 1, valueSol: 1, fee24hPct: 1 }], "sol").fee24hPct, 1, "null valueSol skipped");
});

test("groupByPool totals carry fee24hPct per group", () => {
  const P = (pool, valueUsd, valueSol, fee24hPct) => ({ pool, type: "DLMM", name: "A / SOL", binStep: 80, baseFeePct: 0.8, activePrice: 1, valueUsd, valueSol, fee24hPct, address: `${pool}${valueUsd}` });
  const g = S.groupByPool([P("p1", 9.61, 0.1, 0.48), P("p1", 46.31, 0.9, 0.15), P("p2", 5, 0.05, null)]);
  near(g[0].totals.fee24hPct, 0.2067, "p1 usd", 1e-4);
  assert.equal(g[1].totals.fee24hPct, null);
  const gs = S.groupByPool([P("p1", 9.61, 0.1, 0.48), P("p1", 46.31, 0.9, 0.15)], "sol");
  near(gs[0].totals.fee24hPct, 0.183, "p1 sol");
});
