import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_WALLETS, NAME_MAX, shortAddress, walletLabel, sanitizeWallets, addWallet, removeWallet, selectedIn, portfolioTotals, walletMonogram,
  renameWallet, groupByType, groupByPool, sanitizeSnapshots, SNAPSHOT_MAX_AGE_MS,
} from "../src/popup/portfolio-store.js";
import { sanitizeOpenPools, MAX_WALLETS as OPEN_POOLS_MAX_WALLETS } from "../src/bg/wallet/open-pools.js";

const A = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const B = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
// Valid public keys for the cap test: the system program and friends
const KEYS = [
  "11111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", "SysvarRent111111111111111111111111111111111", "SysvarC1ock11111111111111111111111111111111",
  A, B,
];

test("a wallet is a valid Solana address, trimmed, never twice, at most MAX_WALLETS", () => {
  assert.equal(addWallet([], "").ok, false);
  assert.equal(addWallet([], "not-an-address").ok, false);
  const one = addWallet([], `  ${A} `, "  Main ");
  assert.ok(one.ok);
  assert.deepEqual(one.list, [{ address: A, name: "Main" }]);
  assert.match(addWallet(one.list ?? [], A).error ?? "", /already/);

  let list = [];
  for (const k of KEYS.slice(0, MAX_WALLETS)) list = addWallet(list, k).list ?? list;
  assert.equal(list.length, MAX_WALLETS);
  const over = addWallet(list, KEYS[MAX_WALLETS]);
  assert.equal(over.ok, false);
  assert.match(over.error ?? "", /up to 10/);
});

test("names are cut to NAME_MAX; without one the short address shows", () => {
  const res = addWallet([], A, "x".repeat(40));
  assert.equal(res.list?.[0].name.length, NAME_MAX);
  assert.equal(shortAddress(A), "9WzD…AWWM");
  assert.equal(walletLabel({ address: A, name: "" }), "9WzD…AWWM");
  assert.equal(walletLabel({ address: A, name: "Main" }), "Main");
});

test("a stored list is cleaned: bad entries, repeats and extras dropped", () => {
  assert.deepEqual(sanitizeWallets(null), []);
  const got = sanitizeWallets([{ address: A, name: 5 }, { address: A }, { address: "bad" }, "junk", { address: B, name: " B ", group: "tracker" }]);
  assert.deepEqual(got, [{ address: A, name: "" }, { address: B, name: "B" }]);
  assert.equal(sanitizeWallets(KEYS.map((address) => ({ address }))).length, MAX_WALLETS);
});

test("removing a wallet; a removed selection falls back to the first wallet, none left: empty", () => {
  /** @type {import("../src/popup/portfolio-store.js").Wallet[]} */
  const list = [{ address: A, name: "" }, { address: B, name: "" }];
  assert.deepEqual(removeWallet(list, A), [{ address: B, name: "" }]);
  assert.equal(selectedIn(list, B), B);
  assert.equal(selectedIn(removeWallet(list, B), B), A);
  assert.equal(selectedIn(list, 42), A);
  assert.equal(selectedIn(list, "all"), A); // stored from when wallets could be summed
  assert.equal(selectedIn([], A), "");
});

test("totals: value and PnL summed, % over the net deposit, mood down only below 0", () => {
  assert.deepEqual(portfolioTotals([]), { value: 0, pnl: 0, fees: 0, pct: null, fee24hPct: null, mood: "up" });
  const t = portfolioTotals([
    { valueUsd: 120, pnlUsd: 20, pnlPct: 20, depositUsd: 100, withdrawUsd: 0 },
    { valueUsd: 80, pnlUsd: -30, pnlPct: -15, depositUsd: 200, withdrawUsd: 50 },
    { valueUsd: 50, pnlUsd: 0, pnlPct: 4, depositUsd: null, withdrawUsd: null },
    { valueUsd: null, pnlUsd: null, pnlPct: null, depositUsd: null, withdrawUsd: null },
  ]);
  assert.equal(t.value, 250);
  assert.equal(t.pnl, -10);
  // Meteora's % weighted by deposit (value when no deposit): (2000 − 3000 + 200) / 350
  assert.ok(Math.abs((t.pct ?? 0) - -800 / 350) < 1e-9);
  assert.equal(t.mood, "down");
  assert.equal(portfolioTotals([{ valueUsd: 5, pnlUsd: 1, pnlPct: 20, depositUsd: 5, withdrawUsd: 9 }]).pct, 20);
  assert.equal(portfolioTotals([{ valueUsd: 5, pnlUsd: 1, pnlPct: null, depositUsd: 5 }]).pct, null);
  assert.equal(portfolioTotals([{ valueUsd: 0, pnlUsd: 1, pnlPct: 5, depositUsd: 0 }]).pct, null);
});

test("one list: old two-group entries load as plain wallets, 10 in total", () => {
  const old = [...KEYS.slice(0, 6).map((address) => ({ address, group: "mine" })), ...KEYS.slice(6).map((address) => ({ address, name: "W", group: "tracker" }))];
  const got = sanitizeWallets(old);
  assert.equal(got.length, MAX_WALLETS);
  assert.ok(got.every((w) => !("group" in w)));
  assert.deepEqual(got[0], { address: KEYS[0], name: "" });
  assert.deepEqual(got[6], { address: KEYS[6], name: "W" });
  assert.equal("group" in (addWallet([], A).wallet ?? {}), false);
});

test("monogram: first letters of two words, else the first two letters; no name: the address", () => {
  assert.equal(walletMonogram({ name: "Main wallet", address: A }), "MW");
  assert.equal(walletMonogram({ name: "degen", address: A }), "DE");
  assert.equal(walletMonogram({ name: "x", address: A }), "X");
  assert.equal(walletMonogram({ name: "  lo   fi ", address: A }), "LF");
  assert.equal(walletMonogram({ name: "🐳 Whale", address: A }), "🐳W");
  assert.equal(walletMonogram({ name: "👨‍👩‍👧 fam", address: A }), "👨‍👩‍👧F");
  assert.equal(walletMonogram({ name: "", address: B }), "7X");
  assert.equal(walletMonogram({ name: "   ", address: B }), "7X");
  assert.equal(walletMonogram(null), "");
});

test("renaming a wallet: trimmed, cut to NAME_MAX, empty allowed; list not changed; unknown address refused", () => {
  const list = [{ address: A, name: "Old" }, { address: B, name: "" }];
  const res = renameWallet(list, A, "  New name ");
  assert.equal(res.ok, true);
  assert.deepEqual(res.list, [{ address: A, name: "New name" }, { address: B, name: "" }]);
  assert.deepEqual(list[0], { address: A, name: "Old" });
  assert.equal(renameWallet(list, A, "x".repeat(NAME_MAX + 5)).wallet?.name.length, NAME_MAX);
  assert.equal(renameWallet(list, A, "").wallet?.name, "");
  assert.equal(renameWallet(list, "nope", "X").ok, false);
});

test("totals in SOL use the SOL fields; fees are the unclaimed fees", () => {
  const t = portfolioTotals([
    { valueSol: 10, pnlSol: 1, pnlSolPct: 10, depositSol: 10, unclaimedSol: 0.5, valueUsd: 999, pnlUsd: -99, unclaimedUsd: 7 },
    { valueSol: 30, pnlSol: -0.5, pnlSolPct: -2, depositSol: 30, unclaimedSol: 0.25 },
  ], "sol");
  assert.equal(t.value, 40);
  assert.equal(t.pnl, 0.5);
  assert.equal(t.fees, 0.75);
  assert.ok(Math.abs((t.pct ?? 0) - (100 - 60) / 40) < 1e-9);
  assert.equal(t.mood, "up");
  assert.equal(portfolioTotals([{ valueUsd: 1, unclaimedUsd: 2 }]).fees, 2);
});

test("grouped by type: DLMM first, then DAMM v2, biggest position first, sums per group", () => {
  const pos = (address, type, valueUsd, extra = {}) => ({ address, type, name: "SOL / HYPE", valueUsd, pnlUsd: 1, unclaimedUsd: 0.5, ...extra });
  const groups = groupByType([
    pos("d1", "DAMM v2", 500),
    pos("a1", "DLMM", 10),
    pos("b1", "DLMM", 100),
    pos("a2", "DLMM", 50),
  ]);
  assert.deepEqual(groups.map((g) => g.type), ["DLMM", "DAMM v2"]);
  assert.deepEqual(groups[0].positions.map((p) => p.address), ["b1", "a2", "a1"]);
  assert.equal(groups[0].totals.value, 160);
  assert.equal(groups[0].totals.pnl, 3);
  assert.equal(groups[0].totals.fees, 1.5);
  assert.deepEqual(groupByType([]), []);
  // A type without positions has no group
  assert.deepEqual(groupByType([pos("d", "DAMM v2", 1)]).map((g) => g.type), ["DAMM v2"]);
  // In SOL the order follows the SOL values
  const sol = groupByType([pos("x", "DLMM", 100, { valueSol: 1 }), pos("y", "DLMM", 1, { valueSol: 5 })], "sol");
  assert.deepEqual(sol[0].positions.map((p) => p.address), ["y", "x"]);
});

test("grouped by pool: biggest pool first, biggest position first inside, sums per pool", () => {
  const pos = (address, pool, valueUsd, extra = {}) => ({ address, pool, type: "DLMM", name: "SOL / HYPE", binStep: 4, baseFeePct: 0.04, valueUsd, pnlUsd: 1, ...extra });
  const groups = groupByPool([
    pos("a1", "P1", 10, { activePrice: 0.98 }),
    pos("b1", "P2", 100),
    pos("a2", "P1", 50),
  ]);
  assert.deepEqual(groups.map((g) => g.pool), ["P2", "P1"]);
  assert.deepEqual(groups[1].positions.map((p) => p.address), ["a2", "a1"]);
  assert.equal(groups[1].totals.value, 60);
  assert.equal(groups[1].totals.pnl, 2);
  assert.equal(groups[1].activePrice, 0.98);
  assert.equal(groups[1].binStep, 4);
  assert.deepEqual(groupByPool([]), []);
  const sol = groupByPool([pos("x", "P1", 100, { valueSol: 1 }), pos("y", "P2", 1, { valueSol: 5 })], "sol");
  assert.deepEqual(sol.map((g) => g.pool), ["P2", "P1"]);
});

test("open positions carry each token's balance and unclaimed fees; closed ones don't", async () => {
  const { dlmmLpPosition, dammLpPosition } = await import("../src/bg/wallet/mappers.js");
  const meta = { pool: "P", x: { mint: "mx", symbol: "SOL" }, y: { mint: "my", symbol: "HYPE" }, binStep: 4, baseFeePct: 0.04, lastClosedAt: null };
  const dlmm = dlmmLpPosition({
    positionAddress: "pos", isClosed: false, createdAt: 1,
    unrealizedPnl: {
      balances: 100, balancesSol: "1",
      balanceTokenX: { amount: "3.5", usd: "50", amountSol: "0.5" },
      balanceTokenY: { amount: "6", usd: "50", amountSol: "0.5" },
      unclaimedFeeTokenX: { amount: "0.01", usd: "1", amountSol: "0.01" },
      unclaimedFeeTokenY: { amount: "0.02", usd: "2", amountSol: "0.02" },
    },
  }, meta);
  assert.deepEqual(dlmm.balanceX, { symbol: "SOL", amount: 3.5, usd: 50, sol: 0.5 });
  assert.deepEqual(dlmm.unclaimedY, { symbol: "HYPE", amount: 0.02, usd: 2, sol: 0.02 });
  assert.equal(dlmm.unclaimedUsd, 3);
  assert.ok(Math.abs((dlmm.unclaimedSol ?? 0) - 0.03) < 1e-12);
  assert.equal(dlmmLpPosition({ positionAddress: "c", isClosed: true }, meta).balanceX, null);
  assert.equal(dlmmLpPosition({ positionAddress: "f", isClosed: false, feePerTvl24h: "0.48" }, meta).fee24hPct, 0.48);
  assert.equal(dlmmLpPosition({ positionAddress: "g", isClosed: true, feePerTvl24h: "0.48" }, meta).fee24hPct, null);
  assert.equal(dammLpPosition({ position_address: "h", fee_per_tvl_24h: 0.15 }, false).fee24hPct, 0.15);

  const damm = dammLpPosition({
    position_address: "d", pool_address: "Q", token_x: { address: "mx", symbol: "SOL" }, token_y: { address: "my", symbol: "BONK" },
    current_position: {
      current_deposits: { amount_x: 2, amount_x_usd: 300, amount_x_sol: 2, amount_y: 1e6, amount_y_usd: 20, amount_y_sol: 0.13 },
      unclaimed_fees: { amount_x: 0.1, amount_x_usd: 15, amount_x_sol: 0.1, amount_y: 0, amount_y_usd: 0, amount_y_sol: 0 },
    },
  }, false);
  assert.deepEqual(damm.balanceY, { symbol: "BONK", amount: 1e6, usd: 20, sol: 0.13 });
  assert.equal(damm.unclaimedUsd, 15);
  assert.equal(dammLpPosition({ position_address: "e" }, true).unclaimedX, null);
});

test("Fee/24h: the positions' values weigh their %; positions without one or without value are left out", () => {
  const t = portfolioTotals([
    { valueSol: 9.61, fee24hPct: 0.48 },
    { valueSol: 46.31, fee24hPct: 0.15 },
    { valueSol: 5, fee24hPct: null },
    { valueSol: 0, fee24hPct: 9 },
  ], "sol");
  assert.ok(Math.abs((t.fee24hPct ?? 0) - (9.61 * 0.48 + 46.31 * 0.15) / 55.92) < 1e-9); // ≈ 0.2067, Meteora's 0.2%
  assert.equal(portfolioTotals([{ valueUsd: 5 }]).fee24hPct, null);
  assert.equal(groupByType([{ type: "DLMM", valueUsd: 10, fee24hPct: 0.3 }])[0].totals.fee24hPct, 0.3);
});

// ── Snapshots of the last open positions (PERF1) ──

const openPos = (address, extra = {}) => ({ address, pool: B, type: "DLMM", name: "JUP / SOL", status: "open", valueUsd: 10, base: { symbol: "JUP" }, ...extra });

test("snapshots: only listed wallets, not older than 24h, only valid open positions", () => {
  const now = 1_800_000_000_000;
  const wallets = [{ address: A, name: "" }];
  const raw = {
    [A]: { at: now - 1000, positions: [openPos(B), openPos("bad"), openPos(A, { status: "closed" }), openPos(A, { type: "DAMM v1" }), "junk"] },
    [B]: { at: now - 1000, positions: [openPos(A)] }, // not in the list
  };
  const got = sanitizeSnapshots(raw, wallets, now);
  assert.deepEqual([...got.keys()], [A]);
  assert.equal(got.get(A)?.at, now - 1000);
  assert.deepEqual(got.get(A)?.positions.map((p) => p.address), [B]);

  assert.equal(sanitizeSnapshots({ [A]: { at: now - SNAPSHOT_MAX_AGE_MS - 1, positions: [openPos(B)] } }, wallets, now).size, 0);
  assert.equal(sanitizeSnapshots({ [A]: { at: now + 3_600_000, positions: [openPos(B)] } }, wallets, now).size, 0, "a time in the future");
  for (const bad of [null, "x", [], { [A]: null }, { [A]: { at: "1", positions: [] } }, { [A]: { at: now, positions: "x" } }]) {
    assert.equal(sanitizeSnapshots(bad, wallets, now).size, 0);
  }
});

test("snapshots: a text where a number belongs is dropped, at most 50 positions", () => {
  const now = Date.now();
  const got = sanitizeSnapshots({ [A]: { at: now, positions: [openPos(B, { valueUsd: "12", pnlUsd: Infinity, name: 5 })] } }, [{ address: A, name: "" }], now);
  const p = got.get(A)?.positions[0];
  assert.equal(p?.valueUsd, undefined);
  assert.equal(p?.pnlUsd, undefined);
  assert.equal(p?.name, undefined);
  assert.deepEqual(p?.base, { symbol: "JUP" });
  const many = Array.from({ length: 60 }, () => openPos(B));
  assert.equal(sanitizeSnapshots({ [A]: { at: now, positions: many } }, [{ address: A, name: "" }], now).get(A)?.positions.length, 50);
});

test("remembered open pools: valid addresses, no repeats, the newest wallets only", () => {
  assert.deepEqual(sanitizeOpenPools(null), []);
  assert.deepEqual(sanitizeOpenPools([]), []);
  assert.deepEqual(sanitizeOpenPools({ bad: { at: 1, pools: [A] }, [A]: { at: 2, pools: [B, B, "x", 5] }, [B]: { at: 1, pools: "x" } }), [[A, { at: 2, pools: [B] }]]);
  // 25 distinct addresses: A with its last character changed
  const wallets = [..."ABCDEFGHJKLMNPQRSTUVWXYZa"].map((c) => A.slice(0, -1) + c);
  const many = Object.fromEntries(wallets.map((w, i) => [w, { at: i, pools: [] }]));
  const kept = sanitizeOpenPools(many);
  assert.equal(kept.length, OPEN_POOLS_MAX_WALLETS);
  assert.deepEqual(kept.map(([w]) => w), wallets.slice(-OPEN_POOLS_MAX_WALLETS), "the newest are kept");
  const order = sanitizeOpenPools({ [A]: { at: 5, pools: [] }, [B]: { at: 1, pools: [] } }).map(([w]) => w);
  assert.deepEqual(order, [B, A], "oldest first, so the newest are kept");
});
