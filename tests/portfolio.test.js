import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_WALLETS, NAME_MAX, shortAddress, walletLabel, sanitizeWallets, addWallet, removeWallet, selectedIn,
  portfolioTotals, walletMonogram, renameWallet, groupByType, groupByPool, limitOrderPoolStats, sanitizeSnapshots, SNAPSHOT_MAX_AGE_MS,
} from "../src/popup/portfolio-store.js";
import { binStrip, binBars, nowLabelSide, priceShare } from "../src/popup/portfolio-bins.js";
import { sanitizeOpenPools, MAX_WALLETS as OPEN_POOLS_MAX_WALLETS } from "../src/bg/wallet/open-pools.js";
import { meteoraPoolUrl } from "../src/shared/pools.js";
import { dlmmLpPosition, dammLpPosition } from "../src/bg/wallet/mappers.js";
import { loadMetAgent } from "./load.js";

const A = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const B = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const KEYS = [
  "11111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", "SysvarRent111111111111111111111111111111111", "SysvarC1ock11111111111111111111111111111111",
  A, B,
];

test("wallet list validation, limits, labels, monogram, rename, and selection fallback work", () => {
  assert.equal(addWallet([], "").ok, false);
  assert.equal(addWallet([], "bad").ok, false);
  const one = addWallet([], `  ${A} `, "  Main ");
  assert.deepEqual(one.list, [{ address: A, name: "Main" }]);
  assert.match(addWallet(one.list, A).error, /already/);
  assert.equal("group" in one.wallet, false);

  let list = [];
  for (const k of KEYS.slice(0, MAX_WALLETS)) list = addWallet(list, k).list;
  assert.equal(list.length, MAX_WALLETS);
  assert.match(addWallet(list, KEYS[MAX_WALLETS]).error, /up to 10/);

  assert.equal(addWallet([], A, "x".repeat(40)).list[0].name.length, NAME_MAX);
  assert.equal(shortAddress(A), "9WzD…AWWM");
  assert.equal(walletLabel({ address: A, name: "" }), "9WzD…AWWM");
  assert.equal(walletLabel({ address: A, name: "Main" }), "Main");

  assert.deepEqual(sanitizeWallets(null), []);
  assert.deepEqual(sanitizeWallets([{ address: A, name: 5 }, { address: A }, { address: "bad" }, "junk", { address: B, name: " B ", group: "tracker" }]),
    [{ address: A, name: "" }, { address: B, name: "B" }]);
  assert.equal(sanitizeWallets(KEYS.map((address) => ({ address }))).length, MAX_WALLETS);
  assert.ok(sanitizeWallets([...KEYS.slice(0, 6).map((a) => ({ address: a, group: "mine" })), ...KEYS.slice(6).map((a) => ({ address: a, name: "W", group: "tracker" }))]).every((w) => !("group" in w)));

  const two = [{ address: A, name: "" }, { address: B, name: "" }];
  assert.deepEqual(removeWallet(two, A), [{ address: B, name: "" }]);
  assert.equal(selectedIn(two, B), B);
  assert.equal(selectedIn(removeWallet(two, B), B), A);
  assert.equal(selectedIn(two, "all"), A);
  assert.equal(selectedIn([], A), "");

  for (const [w, out] of [[{ name: "Main wallet", address: A }, "MW"], [{ name: "degen", address: A }, "DE"], [{ name: "x", address: A }, "X"], [{ name: "🐳 Whale", address: A }, "🐳W"], [{ name: "👨‍👩‍👧 fam", address: A }, "👨‍👩‍👧F"], [{ name: "", address: B }, "7X"], [null, ""]]) {
    assert.equal(walletMonogram(w), out);
  }
  const ren = renameWallet(two, A, "  New name ");
  assert.deepEqual(ren.list, [{ address: A, name: "New name" }, { address: B, name: "" }]);
  assert.equal(renameWallet(two, A, "x".repeat(NAME_MAX + 5)).wallet.name.length, NAME_MAX);
  assert.equal(renameWallet(two, "nope", "X").ok, false);
});

test("portfolioTotals, groupByType, groupByPool and position mappers compute USD/SOL/fees cleanly", () => {
  assert.deepEqual(portfolioTotals([]), { value: 0, pnl: 0, fees: 0, pct: null, fee24hPct: null, mood: "up" });
  const t = portfolioTotals([
    { valueUsd: 120, pnlUsd: 20, pnlPct: 20, depositUsd: 100, withdrawUsd: 0 },
    { valueUsd: 80, pnlUsd: -30, pnlPct: -15, depositUsd: 200, withdrawUsd: 50 },
    { valueUsd: 50, pnlUsd: 0, pnlPct: 4, depositUsd: null, withdrawUsd: null },
  ]);
  assert.equal(t.value, 250); assert.equal(t.pnl, -10); assert.equal(t.mood, "down");
  assert.ok(Math.abs((t.pct ?? 0) - -800 / 350) < 1e-9);
  assert.equal(portfolioTotals([{ valueUsd: 5, pnlUsd: 1, pnlPct: null, depositUsd: 5 }]).pct, null);
  assert.equal(portfolioTotals([{ valueUsd: 0, pnlUsd: 1, pnlPct: 5, depositUsd: 0 }]).pct, null);

  const tSol = portfolioTotals([
    { valueSol: 10, pnlSol: 1, pnlSolPct: 10, depositSol: 10, unclaimedSol: 0.5, fee24hPct: 0.5, valueUsd: 999 },
    { valueSol: 30, pnlSol: -0.5, pnlSolPct: -2, depositSol: 30, unclaimedSol: 0.25, fee24hPct: 0.1 },
  ], "sol");
  assert.deepEqual([tSol.value, tSol.pnl, tSol.fees, tSol.mood], [40, 0.5, 0.75, "up"]);
  assert.ok(Math.abs((tSol.fee24hPct ?? 0) - (10 * 0.5 + 30 * 0.1) / 40) < 1e-9);

  const pos = (address, type, valueUsd, extra = {}) => ({ address, pool: "P1", type, name: "SOL / HYPE", valueUsd, pnlUsd: 1, unclaimedUsd: 0.5, ...extra });
  const gType = groupByType([
    pos("d1", "DAMM v2", 500), pos("p1", "DLMM Pro", 200),
    pos("lo1", "Limit Orders", 50, { protocol: "DLMM" }), pos("lo2", "Limit Orders", 150, { protocol: "DLMM Pro" }),
    pos("a1", "DLMM", 10), pos("b1", "DLMM", 100), pos("a2", "DLMM", 50),
  ]);
  assert.deepEqual(gType.map((g) => g.type), ["DLMM", "DLMM Pro", "DAMM v2", "Limit Orders"]);
  assert.deepEqual(gType[0].positions.map((p) => p.address), ["b1", "a2", "a1"]);
  assert.deepEqual(gType[3].positions.map((p) => p.address), ["lo2", "lo1"]);
  assert.deepEqual(groupByType([pos("x", "DLMM", 100, { valueSol: 1 }), pos("y", "DLMM", 1, { valueSol: 5 })], "sol")[0].positions.map((p) => p.address), ["y", "x"]);

  const gPool = groupByPool([pos("a1", "DLMM", 10, { pool: "P1", activePrice: 0.98, binStep: 4 }), pos("b1", "DLMM", 100, { pool: "P2" }), pos("a2", "DLMM", 50, { pool: "P1" })]);
  assert.deepEqual(gPool.map((g) => g.pool), ["P2", "P1"]);
  assert.equal(gPool[1].totals.value, 60); assert.equal(gPool[1].activePrice, 0.98);

  const loStats = limitOrderPoolStats([
    { isAsk: false, fillStatus: "filled", filledPct: 100, filledUsd: 100, unfilledUsd: 0, depositUsd: 100 },
    { isAsk: true, fillStatus: "open", filledPct: 0, filledUsd: 0, unfilledUsd: 300, depositUsd: 300 },
  ]);
  assert.deepEqual(loStats, { buys: 1, sells: 1, fullyFilled: 1, filledPct: 25 });

  const meta = { pool: "P", x: { mint: "mx", symbol: "SOL" }, y: { mint: "my", symbol: "HYPE" }, binStep: 4, baseFeePct: 0.04, lastClosedAt: null };
  const dlmm = dlmmLpPosition({ positionAddress: "pos", isClosed: false, createdAt: 1, feePerTvl24h: "0.48", unrealizedPnl: { balances: 100, balancesSol: "1", balanceTokenX: { amount: "3.5", usd: "50", amountSol: "0.5" }, balanceTokenY: { amount: "6", usd: "50", amountSol: "0.5" }, unclaimedFeeTokenX: { amount: "0.01", usd: "1", amountSol: "0.01" }, unclaimedFeeTokenY: { amount: "0.02", usd: "2", amountSol: "0.02" } } }, meta);
  assert.deepEqual([dlmm.unclaimedUsd, dlmm.fee24hPct], [3, 0.48]);
  assert.equal(dlmmLpPosition({ positionAddress: "c", isClosed: true, feePerTvl24h: "0.48" }, meta).fee24hPct, null);
  const damm = dammLpPosition({ position_address: "d", pool_address: "Q", fee_per_tvl_24h: 0.15, token_x: { address: "mx", symbol: "SOL" }, token_y: { address: "my", symbol: "BONK" }, current_position: { current_deposits: { amount_x: 2, amount_x_usd: 300, amount_x_sol: 2, amount_y: 1e6, amount_y_usd: 20, amount_y_sol: 0.13 }, unclaimed_fees: { amount_x: 0.1, amount_x_usd: 15, amount_x_sol: 0.1, amount_y: 0, amount_y_usd: 0, amount_y_sol: 0 } } }, false);
  assert.deepEqual([damm.unclaimedUsd, damm.fee24hPct], [15, 0.15]);
  assert.equal(dammLpPosition({ position_address: "e" }, true).unclaimedX, null);
});

test("snapshots & openPools sanitize wallets, timestamps, caps, meteoraUrls, and corrupt inputs", () => {
  const now = 1_800_000_000_000, wallets = [{ address: A, name: "" }];
  const openPos = (address, extra = {}) => ({ address, pool: B, type: "DLMM", name: "JUP / SOL", status: "open", valueUsd: 10, base: { symbol: "JUP" }, ...extra });
  const got = sanitizeSnapshots({ [A]: { at: now - 1000, positions: [openPos(B), openPos("bad"), openPos(A, { status: "closed" }), openPos(A, { type: "DAMM v1" }), "junk"] }, [B]: { at: now - 1000, positions: [openPos(A)] } }, wallets, now);
  assert.deepEqual([...got.keys()], [A]);
  assert.deepEqual(got.get(A)?.positions.map((p) => p.address), [B]);
  assert.equal(sanitizeSnapshots({ [A]: { at: now - SNAPSHOT_MAX_AGE_MS - 1, positions: [openPos(B)] } }, wallets, now).size, 0);
  assert.equal(sanitizeSnapshots({ [A]: { at: now + 3_600_000, positions: [openPos(B)] } }, wallets, now).size, 0);
  for (const bad of [null, "x", [], { [A]: null }, { [A]: { at: "1", positions: [] } }]) assert.equal(sanitizeSnapshots(bad, wallets, now).size, 0);

  const validDlmm = `https://app.meteora.ag/dlmm/${B}?referral_code=9AY32DUVFD`;
  const validPro = `https://app.meteora.ag/dlmm-pro/${B}`;
  const sanUrls = sanitizeSnapshots({ [A]: { at: now, positions: [
    openPos(B, { meteoraUrl: validDlmm, valueUsd: "12" }),
    openPos(B, { type: "DLMM", pool: A, meteoraUrl: "javascript:alert(1)" }),
    openPos(B, { pool: "bad", meteoraUrl: `https://evil.example/dammv2/${B}` }),
    openPos(B, { type: "DLMM Pro", meteoraUrl: validPro, proBins: { lowerBinId: 0, upperBinId: 1, activeBinId: 0, bins: [[1, 1], [1, 0]] } }),
    openPos(B, { type: "Limit Orders", protocol: "DLMM Pro", pool: A, inputSymbol: "CASH", outputSymbol: "USDC", fillStatus: "partial" }),
    openPos(B, { type: "Limit Orders", protocol: "DAMM v2", pool: A }),
  ] } }, wallets, now).get(A)?.positions || [];
  assert.equal(sanUrls[0].meteoraUrl, validDlmm);
  assert.equal(sanUrls[0].valueUsd, undefined);
  assert.equal(sanUrls[1].meteoraUrl, meteoraPoolUrl("DLMM", A));
  assert.equal(sanUrls[2].meteoraUrl, undefined);
  assert.deepEqual([sanUrls[3].type, sanUrls[3].meteoraUrl, sanUrls[3].proBins.bins.length], ["DLMM Pro", validPro, 2]);
  assert.deepEqual([sanUrls[4].type, sanUrls[4].protocol, sanUrls[4].meteoraUrl], ["Limit Orders", "DLMM Pro", meteoraPoolUrl("DLMM Pro", A)]);
  assert.equal(sanUrls.length, 5);
  assert.equal(sanitizeSnapshots({ [A]: { at: now, positions: Array.from({ length: 60 }, () => openPos(B)) } }, wallets, now).get(A)?.positions.length, 50);

  assert.deepEqual(sanitizeOpenPools(null), []);
  assert.deepEqual(sanitizeOpenPools({ bad: { at: 1, pools: [A] }, [A]: { at: 2, pools: [B, B, "x", 5] }, [B]: { at: 1, pools: "x" } }), [[A, { at: 2, pools: [B] }]]);
  const manyW = [..."ABCDEFGHJKLMNPQRSTUVWXYZa"].map((c) => A.slice(0, -1) + c);
  const kept = sanitizeOpenPools(Object.fromEntries(manyW.map((w, i) => [w, { at: i, pools: [] }])));
  assert.equal(kept.length, OPEN_POOLS_MAX_WALLETS);
  assert.deepEqual(kept.map(([w]) => w), manyW.slice(-OPEN_POOLS_MAX_WALLETS));
});

test("portfolio binStrip, binBars, nowLabelSide and priceShare lay out centered proportional bars", () => {
  for (const dpr of [1, 1.5, 2, 3]) {
    for (const count of [1, 5, 69, 131, 400, 1400]) {
      for (const css of [300, 371.5, 394, 396]) {
        const s = binStrip(count, css, dpr), width = Math.round(css * dpr);
        assert.ok(Number.isInteger(s.barPx) && Number.isInteger(s.gapPx) && Number.isInteger(s.offsetPx));
        assert.equal(s.totalPx, s.bars * s.barPx + (s.bars - 1) * s.gapPx);
        assert.ok(s.totalPx <= width && Math.abs((width - s.offsetPx - s.totalPx) - s.offsetPx) <= 1);
      }
    }
  }
  const s = binStrip(1400, 394, 1);
  assert.ok(s.gapPx === 1 && s.per > 1 && Math.ceil(1400 / (s.per - 1)) * 3 - 1 > 394);
  assert.equal(binStrip(0, 394, 1).bars, 0);

  const lp = { lowerBinId: 10, upperBinId: 15, activeBinId: 13, bins: [[0, 4], [0, 2], [0, 0], [1, 1], [3, 0], [8, 0]] };
  assert.deepEqual(binBars(lp, 1).map((b) => b.h), [50, 25, 0, 25, 38, 100]);
  assert.deepEqual(binBars(lp, 2).map((b) => b.lit), [false, true, false]);
  assert.deepEqual(binBars({ lowerBinId: 10, upperBinId: 14, activeBinId: 10, bins: [[0, 4], [0, 4], [0, 4], [0, 4], [0, 4]] }, 2).map((b) => [b.y, b.h]), [[8, 100], [8, 100], [4, 50]]);
  assert.equal(binBars({ ...lp, bins: [[0, 1], [0, 1000]] }, 1)[0].h, 10);
  assert.ok(binBars({ ...lp, activeBinId: 99 }, 1).every((b) => !b.lit));
  assert.deepEqual(binBars(null, 1), []);

  const m = { nowWidth: 40, minWidth: 30, maxWidth: 30, width: 390, gap: 6 };
  assert.deepEqual([195, 40, 370, 56].map((nowCenter) => nowLabelSide({ ...m, nowCenter })), ["middle", "left", "right", "middle"]);
  assert.deepEqual([priceShare(1, 1, 4), priceShare(2, 1, 4), priceShare(8, 1, 4), priceShare(null, 1, 4), priceShare(1, 2, 2)], [0, 0.5, 1, null, null]);
});

test("loadLogos retries failed requests instead of marking mints permanently asked", async () => {
  let ok = false, calls = 0, paints = 0;
  const icon = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;
  const Mp = loadMetAgent(["src/popup/portfolio/loader.js"], {
    extApi: {
      runtime: {
        id: "t",
        sendMessage: async () => {
          calls++;
          return ok ? { success: true, logos: { [A]: icon(A) } } : { success: false };
        },
      },
    },
  });
  const view = { logos: new Map(), logosAsked: new Set() };
  const loader = Mp.createPortfolioLoader(view, { onPaint: () => paints++, onDrawerPaint: () => {} });
  loader.loadLogos([{ mintX: A, mintY: B }]);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls, 1);
  assert.equal(view.logosAsked.size, 0);
  ok = true;
  loader.loadLogos([{ mintX: A, mintY: B }]);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls, 2);
  assert.equal(view.logos.get(A), icon(A));
  assert.equal(view.logosAsked.has(B), true);
  assert.equal(paints, 1);
});
