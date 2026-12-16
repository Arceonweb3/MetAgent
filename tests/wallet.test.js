import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, CORE, wait } from "./load.js";

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const LIVE_POOL = "7qZPiJ2Lvwh9DV9gUBH2EwConBE3RUrAvGRjpN8vTjtT";
const LIVE_ARRAY_114 = "9swRAxS1KvFX8WNbUiNkNAfFB32pSnAG82HhLVU4sz3m";
const LIVE_POS = "2aH4dWmt6iiFB3AtFFLvSxeQTfNfvyx5LQ4eQsjWTK3u";

function key(seed) {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n, out = "";
  for (let i = 0; i < 32; i++) n = (n << 8n) | BigInt((seed * 31 + i * 7 + 1) % 256);
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  return out;
}
const WALLET = key(1), BONK = key(2), WIF = key(3), POSITION = key(70);
const same = (a, b, msg) => assert.deepEqual(structuredClone(a), b, msg);
const M = loadMetAgent([...CORE, "src/cards/wallet.js", "src/scan/wallet.js"]);
const base58 = (bytes) => M.solana.base58Encode(bytes);

// ── Wallet URLs, Profiles, Filters, Entry Math & Dates ──

test("wallet URL extraction, pump.fun profiles, baseTokenOf, filter parsing, pager & date helpers work", () => {
  for (const url of [
    `https://gmgn.ai/sol/address/${WALLET}`, `https://gmgn.ai/sol/address/abc_${WALLET}?tab=activity`,
    `https://pump.fun/profile/${WALLET}?tab=coins`, `https://solscan.io/account/${WALLET}#portfolio`, `https://jup.ag/portfolio/${WALLET}`,
  ]) assert.equal(M.extractWalletFromURL(url), WALLET);

  for (const url of [
    `https://gmgn.ai/sol/token/${MINT}`, `https://gmgn.ai/bsc/address/${WALLET}`, `https://birdeye.so/profile/${WALLET}`,
    `https://axiom.trade/portfolio?wallet=${WALLET}`, `https://solscan.io/account/11111111111111111111111111111111`,
  ]) assert.equal(M.extractWalletFromURL(url), null);

  for (const url of [
    `https://neo.bullx.io/wallet/${WALLET}`, `https://photon-sol.tinyastro.io/en/profile/${WALLET}`,
    `https://raydium.io/portfolio/${WALLET}`, `https://www.defined.fi/sol/wallet/${WALLET}`,
  ]) assert.deepEqual([...M.extractAddressesFromURL(url)], []);

  assert.equal(M.pumpProfileName("https://pump.fun/profile/some%20user/"), "some user");
  assert.equal(M.pumpProfileName(`https://pump.fun/profile/${WALLET}`), null);
  assert.equal(M.pumpProfileName("https://notpump.fun/profile/someuser"), null);

  const prof = ({ h1 = "someuser", alt, band = true, testid = "profile-identity-column" } = {}) => ({
    querySelector: (s) => (band && s === `[data-testid="${testid}"]` ? {
      querySelector: (q) => q === "h1" ? (h1 == null ? null : { textContent: ` ${h1} ` }) : q.includes("img[alt]") && alt !== undefined ? { getAttribute: (n) => (n === "alt" ? alt : null) } : null,
    } : null),
  });
  for (const tid of ["profile-identity-column", "profile-identity-band"]) {
    assert.equal(M.walletFromPumpProfile(prof({ testid: tid, alt: `Profilbild von ${WALLET}` }), "someuser"), WALLET);
  }
  for (const bad of [prof({ testid: "other", alt: WALLET }), prof({ h1: "other", alt: WALLET }), prof({ band: false, alt: WALLET }), prof({ alt: `${WALLET} ${BONK}` })]) {
    assert.equal(M.walletFromPumpProfile(bad, "someuser"), null);
  }

  const t = (mint, symbol) => ({ mint, symbol });
  assert.equal(M.baseTokenOf(t(SOL, "SOL"), t(USDC, "USDC")).symbol, "SOL");
  assert.equal(M.baseTokenOf(t(BONK, "USDC"), t(MINT, "TKN")).symbol, "USDC");

  const now = Date.UTC(2026, 10, 15, 12, 0, 0);
  const f = M.walletRequestFilter({ token: "", hide: [{ term: "BONK" }, { term: MINT }], status: "closed", range: "90d" }, now);
  assert.deepEqual([[...f.exclude], f.status, f.from], [["BONK", MINT], "closed", now / 1000 - 90 * 86400]);
  const c1 = M.walletRequestFilter({ token: "", range: "custom", from: "2026-11-01", to: "2026-11-03" }, now);
  const c2 = M.walletRequestFilter({ token: "", range: "custom", from: "2026-11-03", to: "2026-11-01" }, now);
  assert.deepEqual([c2.from, c2.to], [c1.from, c1.to]);
  const clamped = M.walletRequestFilter({ token: "", range: "custom", from: "1970-01-01", to: "2096-10-02" });
  assert.ok(clamped.from >= 0 && clamped.to <= 4e9 && loadBackground().bg.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: clamped }));

  // Range/entry/bin math, pager, duration & typed dates
  const rng = M.lpRangeFromEntry({ minPrice: 1, maxPrice: 1.01 ** 19, lowerBinId: -10, binStep: 100, activePrice: 1.01 ** 5 }, 0);
  assert.ok(Math.abs(rng.entry - 1.01 ** 10) < 1e-12 && rng.downPct < 0 && rng.upPct > 0);
  assert.equal(M.lpRangeFromEntry({ minPrice: 1, maxPrice: 2, lowerBinId: 0, binStep: 100, activePrice: 0.5 }, 0).nowPct, 0);
  assert.equal(M.lpRangeFrom({ minPrice: 0.9, maxPrice: 1.2 }, 1).downPct < 0, true);
  assert.equal(M.lpEntryBinFromDeposits({ minPrice: 0.001, lowerBinId: 0, binStep: 100 }, { tokenX: { amount: "1000", usd: "150", amountSol: "1.0201" }, tokenY: { amount: "0" } }, M.MINTS.WSOL), 2);
  assert.equal(M.lpEntryBinFromDeposits({ minPrice: 0.0088425581, lowerBinId: -2333, binStep: 50 }, { tokenX: { amount: "1000", usd: "8.84", amountSol: "0.12" }, tokenY: { amount: "0", usd: "0", amountSol: "0" } }, M.MINTS.USDC), -2333);
  assert.equal(M.lpBinOfPrice({ minPrice: 0.001, lowerBinId: 10, binStep: 100 }, 0.001 * 1.01 ** 3), 13);

  assert.deepEqual([...M.walletPageNumbers(4, null)], [1, null, 3, 4, 5, 6]);
  assert.deepEqual([...M.walletPageNumbers(7, 7)], [1, null, 4, 5, 6, 7]);
  assert.deepEqual([...M.walletPageNumbers(1, 1)], []);
  assert.equal(M.walletPageNumbers(M.WALLET_LP_MAX_PAGE, null).at(-1), M.WALLET_LP_MAX_PAGE);

  assert.deepEqual([42, 900, 11100, 352800, null].map((s) => M.formatDuration(s)), ["42s", "15m", "3h 5m", "4d 2h", "—"]);
  const dayNow = new Date(2026, 10, 20);
  for (const [txt, want] of [["15.11.2026", "2026-11-15"], ["15-11-26", "2026-11-15"], ["15112026", "2026-11-15"], ["31.02.2026", null], ["<b>", null], ["29.02.2028", "2028-02-29"]]) {
    assert.equal(M.parseWalletDay(txt, dayNow), want);
  }
  assert.equal(M.walletDayText("2026-02-01"), "01.02.2026");

  const bgCandles = loadBackground({}).bg;
  const c = (ts, o, cl) => ({ timestamp: ts, open: o, close: cl, low: Math.min(o, cl), high: Math.max(o, cl) });
  same(bgCandles.priceAtFromCandles([c(0, 1, 1.01), c(600, 2, 2)], 400, 50), { price: 1.01, exact: true });
  same(bgCandles.priceAtFromCandles([c(300, 1.0, 1.1)], 400, 50), { price: 1.0, exact: false });
  assert.equal(bgCandles.priceAtFromCandles([c(600, 1, 1)], 400, 50), null);
});

// ── On-Chain DLMM Bins, Decoding & Bar Layout ──

const DISC = { position: [117, 176, 212, 199, 245, 180, 133, 182], binArray: [92, 142, 92, 220, 5, 148, 70, 181], lbPair: [33, 11, 49, 98, 181, 101, 177, 13] };
const u128 = (buf, at, v) => { buf.writeBigUInt64LE(BigInt(v) & ((1n << 64n) - 1n), at); buf.writeBigUInt64LE(BigInt(v) >> 64n, at + 8); };
function positionBytes(Mb, pool, lower, shares, disc = DISC.position) {
  const buf = Buffer.alloc(8120 + Math.max(0, shares.length - 70) * 112);
  Buffer.from(disc).copy(buf, 0); Buffer.from(Mb.solana.base58Decode(pool)).copy(buf, 8);
  shares.forEach((s, i) => u128(buf, i < 70 ? 72 + i * 16 : 8120 + (i - 70) * 112, s));
  buf.writeInt32LE(lower, 7912); buf.writeInt32LE(lower + shares.length - 1, 7916);
  return buf;
}
function binArrayBytes(Mb, pool, index, bins) {
  const buf = Buffer.alloc(56 + 70 * 144);
  Buffer.from(DISC.binArray).copy(buf, 0); buf.writeBigInt64LE(BigInt(index), 8); Buffer.from(Mb.solana.base58Decode(pool)).copy(buf, 24);
  for (const [id, b] of Object.entries(bins)) { const at = 56 + (Number(id) - index * 70) * 144; buf.writeBigUInt64LE(BigInt(b.x), at); buf.writeBigUInt64LE(BigInt(b.y), at + 8); u128(buf, at + 32, b.supply); }
  return buf;
}
function lbPairBytes(activeId, binStep) {
  const buf = Buffer.alloc(904); Buffer.from(DISC.lbPair).copy(buf, 0); buf.writeInt32LE(activeId, 76); buf.writeUInt16LE(binStep, 80); return buf;
}

test("DLMM bin arrays, base64, position decoding, overflow/underflow guards, lpBins & walletBinBars work", async () => {
  const Mb = loadBackground();
  same([0, 69, 70, 139, -1, -70, -71].map(Mb.bg.binArrayIndex), [0, 0, 1, 1, -1, -1, -2]);
  for (const n of [0, 1, 3, 100]) { const b = Buffer.from(Array.from({ length: n }, (_, i) => i * 37)); assert.deepEqual(Buffer.from(Mb.bg.base64Bytes(b.toString("base64"))), b); }
  assert.equal(Mb.bg.base64Bytes("a$b"), null);

  const shares = Array.from({ length: 75 }, (_, i) => (BigInt(i + 1) << 70n) + 5n);
  const posBytes = positionBytes(Mb, LIVE_POOL, -10, shares);
  same(Mb.bg.decodePosition(new Uint8Array(posBytes), Mb.solana.base58Decode(LIVE_POOL)).shares, shares);
  assert.equal(Mb.bg.decodePosition(new Uint8Array(posBytes), Mb.solana.base58Decode(LIVE_POS)), null);
  assert.equal(Mb.bg.decodePosition(new Uint8Array(posBytes.subarray(0, 8120))), null);

  const p69 = Mb.bg.decodePosition(new Uint8Array(positionBytes(Mb, LIVE_POOL, 69, [1n, 2n, 0n])));
  const a0 = Mb.bg.decodeBinArray(new Uint8Array(binArrayBytes(Mb, LIVE_POOL, 0, { 69: { x: 0, y: 1000, supply: 4 } })));
  const a1 = Mb.bg.decodeBinArray(new Uint8Array(binArrayBytes(Mb, LIVE_POOL, 1, { 70: { x: 600, y: 300, supply: 6 } })));
  const pb = Mb.bg.positionBins(p69, { activeId: 70, binStep: 100 }, new Map([[0, a0], [1, a1]]));
  same(pb.bins[0], [0, 250]); same(pb.bins[2], [0, 0]);
  assert.ok(Math.abs(pb.bins[1][0] - 200 * 1.01 ** 70) < 1e-6);

  // Overflow (0*Inf ok vs non-zero null), zero-share missing BinArray tolerated, negative underflow rejected
  const hi = 50000, hiIdx = Mb.bg.binArrayIndex(hi), hiArr = []; hiArr[hi - hiIdx * 70] = { x: 0n, y: 123n, supply: 1n };
  same(Mb.bg.positionBins({ pool: LIVE_POOL, lower: hi, upper: hi, shares: [1n] }, { activeId: hi, binStep: 200 }, new Map([[hiIdx, { bins: hiArr }]])).bins, [[0, 123]]);
  hiArr[hi - hiIdx * 70] = { x: 10n, y: 0n, supply: 1n };
  assert.equal(Mb.bg.positionBins({ pool: LIVE_POOL, lower: hi, upper: hi, shares: [1n] }, { activeId: hi, binStep: 200 }, new Map([[hiIdx, { bins: hiArr }]])), null);
  same(Mb.bg.positionBins(Mb.bg.decodePosition(new Uint8Array(positionBytes(Mb, LIVE_POOL, 69, [1n, 0n]))), { activeId: 69, binStep: 100 }, new Map([[0, a0]])).bins, [[0, 250], [0, 0]]);
  const lo = -50000, loIdx = Mb.bg.binArrayIndex(lo), loArr = []; loArr[lo - loIdx * 70] = { x: 10n, y: 0n, supply: 1n };
  assert.equal(Mb.bg.positionBins({ pool: LIVE_POOL, lower: lo, upper: lo, shares: [1n] }, { activeId: lo, binStep: 200 }, new Map([[loIdx, { bins: loArr }]])), null);

  // lpBins batching, cache, RPC failure not kept & moved-range second call
  const accts = new Map();
  const put = (addr, buf) => accts.set(addr, { data: [buf.toString("base64"), "base64"] });
  put(LIVE_POS, positionBytes(Mb, LIVE_POOL, 8019, [10n, 10n, 10n]));
  put(LIVE_POOL, lbPairBytes(8020, 10));
  put(LIVE_ARRAY_114, binArrayBytes(Mb, LIVE_POOL, 114, { 8019: { x: 0, y: 50, supply: 10 }, 8020: { x: 5, y: 5, supply: 10 }, 8021: { x: 50, y: 0, supply: 10 } }));
  let calls = 0, lists = [];
  Mb.bg.rpc = async (_m, [list]) => { calls++; lists.push(list); return { value: list.map((a) => accts.get(a) ?? null) }; };
  const first = (await Mb.bg.lpBins([{ address: LIVE_POS, pool: LIVE_POOL, lowerBinId: 8019, upperBinId: 8021 }]))[LIVE_POS];
  assert.equal(first.activeBinId, 8020);
  await Mb.bg.lpBins([{ address: LIVE_POS, pool: LIVE_POOL, lowerBinId: 8019, upperBinId: 8021 }]);
  assert.equal(calls, 1); same(lists[0], [LIVE_POS, LIVE_POOL, LIVE_ARRAY_114]);

  const Mb2 = loadBackground();
  put(LIVE_POS, positionBytes(Mb2, LIVE_POOL, 8050, [1n])); put(LIVE_POOL, lbPairBytes(8050, 10));
  const addr115 = await Mb2.solana.findProgramAddress([new TextEncoder().encode("bin_array"), Mb2.solana.base58Decode(LIVE_POOL), new Uint8Array(new BigInt64Array([115n]).buffer)], Mb2.solana.base58Decode(DLMM_PROGRAM));
  put(addr115, binArrayBytes(Mb2, LIVE_POOL, 115, { 8050: { x: 7, y: 7, supply: 1 } }));
  const lists2 = []; Mb2.bg.rpc = async (_m, [list]) => { lists2.push(list); return { value: list.map((a) => accts.get(a) ?? null) }; };
  const moved = (await Mb2.bg.lpBins([{ address: LIVE_POS, pool: LIVE_POOL, lowerBinId: 7990, upperBinId: 8000 }]))[LIVE_POS];
  assert.equal(moved.lowerBinId, 8050); same(lists2[1], [addr115]);

  const Mb3 = loadBackground();
  const wideAccts = new Map();
  const putWide = (addr, buf) => wideAccts.set(addr, { data: [buf.toString("base64"), "base64"] });
  putWide(LIVE_POOL, lbPairBytes(0, 10));
  const widePositions = [];
  for (let i = 0; i < 3; i++) {
    const posAddr = key(40 + i);
    const lower = i * 280; // 4 bin arrays each => 12 bin arrays + 3 positions + 1 pool = 16 unique accounts (> 10)
    const sharesWide = new Array(211).fill(0n); sharesWide[0] = 1n;
    putWide(posAddr, positionBytes(Mb3, LIVE_POOL, lower, sharesWide));
    const idx = Mb3.bg.binArrayIndex(lower);
    const arrAddr = await Mb3.solana.findProgramAddress([new TextEncoder().encode("bin_array"), Mb3.solana.base58Decode(LIVE_POOL), new Uint8Array(new BigInt64Array([BigInt(idx)]).buffer)], Mb3.solana.base58Decode(DLMM_PROGRAM));
    putWide(arrAddr, binArrayBytes(Mb3, LIVE_POOL, idx, { [lower]: { x: 0, y: 10 + i, supply: 1 } }));
    widePositions.push({ address: posAddr, pool: LIVE_POOL, lowerBinId: lower, upperBinId: lower + 210 });
  }
  const lists3 = [];
  Mb3.bg.rpc = async (_m, [list]) => { lists3.push(list); return { value: list.map((a) => wideAccts.get(a) ?? null) }; };
  const wideOut = await Mb3.bg.lpBins(widePositions);
  assert.ok(lists3.length >= 2 && lists3.every((l) => l.length <= 10));
  for (const p of widePositions) assert.equal(wideOut[p.address]?.bins.length, 211);

  const bins = (n, f) => ({ lowerBinId: 0, upperBinId: n - 1, activeBinId: 0, bins: Array.from({ length: n }, (_, i) => f(i)) });
  same(M.walletBinBars(bins(4, (i) => [i, 0])).map((b) => b.h), [0, 33, 67, 100]);
  assert.equal(M.walletBinBars(bins(475, () => [0, 1])).length, 68);
  same(M.walletBinBars(bins(5, () => [0, 4]), 3).map((b) => [b.y, b.h]), [[8, 100], [8, 100], [4, 50]]);
  same(M.walletBinBars(bins(2, (i) => (i ? [1000, 0] : [1, 0]))).map((b) => b.h), [4, 100]);
});

// ── Wallet LP History Pagination, Summaries, Filters & Caching ──

const T = 1_800_000_000, OPEN_POOL = key(10), closedPool = (i) => key(20 + i);
const CLOSED_POOLS = [0, 1, 2, 3, 4, 5].map((i) => ({ i, pool: closedPool(i), x: i === 2 ? [BONK, "BONK"] : i === 4 ? [WIF, "WIF"] : i === 5 ? [SOL, "SOL"] : [MINT, "TKN"], y: i === 2 || i === 5 ? [USDC, "USDC"] : [SOL, "SOL"], lastClosedAt: T - 10000 * (i + 1) }));
const dlmmRow = (address, { createdAt, closedAt = null, pnl = 1 }) => ({
  positionAddress: address, isClosed: closedAt != null, createdAt, closedAt, isOutOfRange: false,
  minPrice: "1", maxPrice: "1.1", lowerBinId: -10, upperBinId: 9, poolActivePrice: "1.05", pnlUsd: String(pnl), pnlPctChange: "0.5", pnlSol: String(-pnl / 100), pnlSolPctChange: "-0.4",
  allTimeDeposits: { total: { usd: "100", sol: "1" } }, allTimeWithdrawals: { total: { usd: "90", sol: "0.95" } }, allTimeFees: { total: { usd: "2", sol: "0.02" } },
  unrealizedPnl: closedAt == null ? { balances: 50, balancesSol: "0.5", unclaimedFeeTokenX: { usd: "0.5", amountSol: "0.005" }, unclaimedFeeTokenY: { usd: "0.25", amountSol: "0.0025" }, unclaimedRewardTokenX: { usd: "9" } } : undefined,
});
const ALL = [];
const OPEN_POOL_ROWS = [dlmmRow("dlmm-open", { createdAt: T - 100 }), dlmmRow("dlmm-open-pool-closed", { createdAt: T - 6000, closedAt: T - 5000 })];
ALL.push(["dlmm-open", T - 100, "TKN", T], ["dlmm-open-pool-closed", T - 5000, "TKN", T - 5000]);
const POOL_ROWS = {};
for (const p of CLOSED_POOLS) {
  POOL_ROWS[p.pool] = [0, 1, 2].map((k) => { const closedAt = p.lastClosedAt - 100 * k; ALL.push([`dlmm-${p.i}-${k}`, closedAt, p.x[1], closedAt]); return dlmmRow(`dlmm-${p.i}-${k}`, { createdAt: closedAt - 500, closedAt, pnl: k === 1 ? -1 : 1 }); });
}
const tokObj = ([address, symbol]) => ({ address, symbol, name: symbol, decimals: 6, icon: "" });
const dammRow = (address, { createdAt, closedAt = null }) => ({
  position_address: address, pool_address: key(90), is_closed: closedAt != null, created_at: createdAt, closed_at: closedAt, token_x: tokObj([MINT, "TKN"]), token_y: tokObj([SOL, "SOL"]),
  total_deposits: { amount_x_usd: 60, amount_y_usd: 40, amount_x_sol: 0.6, amount_y_sol: 0.4 }, total_withdraws: { amount_x_usd: 50, amount_y_usd: 45, amount_x_sol: 0.5, amount_y_sol: 0.45 },
  total_claimed_fees: { amount_x_usd: 1, amount_y_usd: 1, amount_x_sol: 0.01, amount_y_sol: 0.01 }, pnl: 2, pnl_change_pct: 2, pnl_sol: 0.02, unrealized_pnl: 3, unrealized_pnl_change_pct: 3,
  current_position: closedAt == null ? { current_deposits: { amount_x_usd: 70, amount_y_usd: 30, amount_x_sol: 0.7, amount_y_sol: 0.3 }, unclaimed_fees: { amount_x_usd: 0.5, amount_y_usd: 0.5, amount_x_sol: 0.005, amount_y_sol: 0.005 } } : undefined,
});
const DAMM_OPEN = [dammRow("damm-open", { createdAt: T - 50 })]; ALL.push(["damm-open", T - 50, "TKN", T]);
const DAMM_CLOSED = Array.from({ length: 12 }, (_, k) => { const closedAt = T - 1500 - 3000 * k; ALL.push([`damm-${k}`, closedAt, "TKN", closedAt]); return dammRow(`damm-${k}`, { createdAt: closedAt - 700, closedAt }); });
const expectedOrder = (rows = ALL) => [...rows].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map((r) => r[0]);
const addrs = (r) => Array.from(r.positions, (p) => p.address);
const PER = 5;

function walletFetch({ failDamm = false, failPro = false, failAll = false, extraDammClosed = [], extraDammOpen = [], proOpen = [], proClosed = [], proInfo = {}, manyOpenPools = false, poolListPageSize = 4, failPoolListPage = null, failOnce = [], rateHeaders = null, dlmmTotalCount = 19, failTotal = false } = {}) {
  const calls = [], failed = new Set();
  const reply = (json, h = () => null) => ({ ok: true, status: 200, headers: { get: h }, json: async () => structuredClone(json) });
  const fetch = async (url) => {
    calls.push(url); const u = new URL(url), rate = rateHeaders?.(url) || {}, h = (n) => rate[n.toLowerCase()] ?? null;
    const once = failOnce.find((part) => url.includes(part) && !failed.has(part));
    if (once) { failed.add(once); return { ok: false, status: 503, headers: { get: h }, json: async () => ({}) }; }
    if (failAll || (failDamm && u.host.startsWith("damm")) || (failPro && u.host.startsWith("dlmm-pro"))) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) };
    const p = u.pathname;
    if (u.host === "dlmm-pro.datapi.meteora.ag") {
      if (p.endsWith("/positions/pools")) {
        const st = u.searchParams.get("status"), pg = Number(u.searchParams.get("page") || 1), size = Number(u.searchParams.get("page_size") || 20);
        const list = st === "open" ? proOpen : proClosed;
        const pages = list.length ? Math.ceil(list.length / size) : 0;
        return reply({ total: list.length, pages, current_page: pg, page_size: size, data: list.slice((pg - 1) * size, pg * size).map((x) => x.poolMeta) }, h);
      }
      const pm = p.match(/^\/wallets\/[^/]+\/positions\/pools\/([^/]+)$/);
      if (pm) {
        const st = u.searchParams.get("status"), pg = Number(u.searchParams.get("page") || 1), size = Number(u.searchParams.get("page_size") || 20);
        const hit = [...proOpen, ...proClosed].find((x) => x.poolMeta.pool_address === pm[1]);
        const rows = (hit ? hit.rows : []).filter((r) => !st || (st === "closed") === r.is_closed);
        return reply({ total: rows.length, pages: rows.length ? Math.ceil(rows.length / size) : 0, current_page: pg, page_size: size, data: rows.slice((pg - 1) * size, pg * size) }, h);
      }
      if (p.startsWith("/pools/")) {
        const pool = p.slice(7);
        return reply(proInfo[pool] || { address: pool, token_x: { address: MINT, symbol: "TKN" }, token_y: { address: SOL, symbol: "SOL" }, current_price: 100, tick_current_id: 0, pool_config: { tick_spacing: 10, base_fee_pct: 0.25 } }, h);
      }
    }
    if (p === "/portfolio/open") {
      const mint = u.searchParams.get("token_mint"), pools = !mint || mint === MINT ? [{ poolAddress: OPEN_POOL, tokenX: "TKN", tokenXMint: MINT, tokenY: "SOL", tokenYMint: SOL, binStep: 80 }] : [];
      return reply(manyOpenPools ? { pools, total: { totalPositions: 1, pnl: "0.5", balances: "50" }, hasNext: true, totalCount: 500, pageSize: 50 } : { pools, total: { totalPositions: 1, pnl: "0.5", balances: "50" }, hasNext: false }, h);
    }
    if (p === "/portfolio") {
      const all = [{ pool: OPEN_POOL, x: [MINT, "TKN"], y: [SOL, "SOL"], lastClosedAt: T - 5000 }, ...CLOSED_POOLS];
      const page = Number(u.searchParams.get("page")), size = Number(u.searchParams.get("page_size")) === 1000 ? 1000 : poolListPageSize;
      if (page === failPoolListPage) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) };
      const closedN = (pool) => (pool === OPEN_POOL ? OPEN_POOL_ROWS : POOL_ROWS[pool]).filter((r) => r.isClosed).length;
      return reply({
        hasNext: page * size < all.length, totalCount: all.length, pageSize: size, totalPositions: all.reduce((n, c) => n + closedN(c.pool), 0),
        pools: all.slice((page - 1) * size, page * size).map((c) => { const n = closedN(c.pool); return { poolAddress: c.pool, tokenXMint: c.x[0], tokenX: c.x[1], tokenYMint: c.y[0], tokenY: c.y[1], binStep: "100", baseFee: 1, lastClosedAt: c.lastClosedAt, totalFee: String(2 * n), totalFeeSol: String(0.02 * n), totalDeposit: String(100 * n), totalDepositSol: String(n) }; }),
      }, h);
    }
    if (p === "/portfolio/total") return failTotal ? { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) } : reply({ totalPnlUsd: "12.5", totalPnlSol: "0.25", totalClosedPositions: dlmmTotalCount }, h);
    const pnl = p.match(/^\/positions\/(\w+)\/pnl$/);
    if (pnl) {
      const st = u.searchParams.get("status") || "all";
      return reply({ hasNext: false, positions: (pnl[1] === OPEN_POOL ? OPEN_POOL_ROWS : POOL_ROWS[pnl[1]] || []).filter((r) => st === "all" || (st === "closed") === r.isClosed) }, h);
    }
    if (p.startsWith("/pools/")) return reply({ token_x: { address: MINT, symbol: "TKN" }, token_y: { address: SOL, symbol: "SOL" }, pool_config: { bin_step: 80, base_fee_pct: 0.2 } }, h);
    const inPool = (rows) => rows.filter((r) => !u.searchParams.get("pool") || r.pool_address === u.searchParams.get("pool"));
    if (p.endsWith("/open_positions")) { const pg = Number(u.searchParams.get("next_cursor") || 0), rows = inPool([...DAMM_OPEN, ...extraDammOpen]); return reply({ data: rows.slice(pg * 4, pg * 4 + 4), total: { pnl: 1, balances: 100 }, total_positions: rows.length, next_cursor: rows.length > (pg + 1) * 4 ? String(pg + 1) : null }, h); }
    if (p.endsWith("/closed_positions")) { const pg = Number(u.searchParams.get("next_cursor") || 0), rows = inPool([...DAMM_CLOSED, ...extraDammClosed]); return reply({ data: rows.slice(pg * 4, pg * 4 + 4), next_cursor: pg < 2 && rows.length > (pg + 1) * 4 ? String(pg + 1) : null }, h); }
    if (p.endsWith("/total")) return reply({ total_pnl_usd: "2.5", total_pnl_sol: 0.5, total_closed_positions: 12 }, h);
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  return { fetch, calls };
}
function walletBg(opts) {
  const net = walletFetch(opts), bg = loadBackground({ fetch: net.fetch, now: () => T * 1000 }).bg;
  return { bg, net, page: (n, filter = {}, extra = {}) => bg.walletLpHistory(bg.parseWalletLpRequest({ wallet: WALLET, page: n, filter, ...extra })) };
}

test("walletLpHistory merges pages chronologically, validates requests, computes summaries & handles budgets/caps", async () => {
  const { bg, page, net } = walletBg();
  assert.equal(bg.parseWalletLpRequest({ wallet: WALLET, filter: { token: "<img src=x>" } }), null);
  assert.equal(bg.parseWalletLpRequest({ wallet: WALLET, page: 101 }), null);

  const p1 = await page(1), all = expectedOrder();
  assert.deepEqual(addrs(p1), all.slice(0, PER));
  assert.equal(p1.positions.find((p) => p.address === "dlmm-open").feesUsd, 2.75);
  assert.equal(p1.positions.find((p) => p.address === "damm-open").valueSol, 1);

  const seen = [];
  for (let n = 1; ; n++) { const r = await page(n); seen.push(...addrs(r)); if (!r.hasMore) break; }
  assert.deepEqual(seen, all);
  const c0 = net.calls.length; await page(1); assert.equal(net.calls.length, c0);
  await page(1, {}, { fresh: true }); assert.ok(net.calls.length > c0);

  // Open & unfiltered Closed summaries + slow feeTotals + failed allTimeClosed fallback
  const sOpen = (await page(1, { status: "open" })).summary;
  assert.deepEqual([sOpen.complete, sOpen.count, sOpen.pnlUsd, sOpen.valueUsd], [true, 2, 4, 150]);
  const sClosed = (await page(1, { status: "closed" })).summary;
  assert.deepEqual([sClosed.exact, sClosed.count, sClosed.pnlUsd, sClosed.feesUsd, sClosed.complete, sClosed.countable], [true, 31, 15, 62, true, false]);
  assert.equal((await walletBg({ dlmmTotalCount: 25 }).page(1, { status: "closed" })).summary.feesPartial, true);

  const base = walletFetch(); let relFees; const feeGate = new Promise((r) => { relFees = r; });
  const slowBg = loadBackground({ fetch: async (u, i) => (u.includes("page_size=1000") ? (await feeGate, base.fetch(u, i)) : base.fetch(u, i)), now: () => T * 1000 }).bg;
  slowBg.walletConfig.feeTotalsWaitMs = 15;
  const slowP1 = await slowBg.walletLpHistory(slowBg.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: { status: "closed" } }));
  assert.equal(slowP1.positions.length, PER); assert.equal(slowP1.summary.complete, false);
  relFees();
  assert.equal((await slowBg.walletLpHistory(slowBg.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: { status: "closed" }, countAll: true }))).summary.complete, true);

  const noTotal = walletBg({ failTotal: true });
  let rt = await noTotal.page(1, { status: "closed" });
  while (!rt.summary.complete) rt = await noTotal.page(1, { status: "closed" }, { countAll: true });
  assert.equal(rt.summary.count, 31);

  // Filters: exclude skips hidden pool fetch, token base/pool search, showEmpty, time ranges, rate waitMs & frontier
  assert.ok(!(await (async () => { const wb = walletBg(); await wb.page(1, { exclude: ["bonk"] }); return wb.net.calls; })()).some((u) => u.includes(closedPool(2))));
  assert.deepEqual(addrs(await page(1, { token: "SOL" })), ["dlmm-5-0", "dlmm-5-1", "dlmm-5-2"]);
  const poolHit = walletBg();
  const rPool = await poolHit.page(1, { status: "open", token: OPEN_POOL });
  assert.equal(rPool.positions[0].baseFeePct, 0.2);
  assert.ok(!poolHit.net.calls.some((u) => u.includes(`damm-v2.datapi.meteora.ag/pools/${OPEN_POOL}`)));
  const dammOnlyPool = key(91);
  assert.deepEqual(addrs(await walletBg({ extraDammClosed: [{ ...dammRow("dc1", { createdAt: T - 90000, closedAt: T - 80000 }), pool_address: dammOnlyPool }] }).page(1, { token: dammOnlyPool })), ["dc1"]);

  const noSolPnl = await walletBg({ extraDammClosed: [{ ...dammRow("d1", { createdAt: T - 900, closedAt: T - 200 }), pool_address: key(98), pnl_sol: null }, { ...dammRow("d2", { createdAt: T - 900, closedAt: T - 250 }), pool_address: key(98), pnl_sol: 0.05 }] }).page(1, { status: "closed", token: key(98) });
  assert.deepEqual([noSolPnl.summary.winsUsd, noSolPnl.summary.winsSol], [2, null]);

  const emp = (a, c) => ({ ...dammRow(a, { createdAt: c }), current_position: { current_deposits: { amount_x_usd: 0, amount_y_usd: 0 }, unclaimed_fees: { amount_x_usd: 0, amount_y_usd: 0 } } });
  const wbEmp = walletBg({ extraDammOpen: [emp("e1", T - 10)] });
  assert.equal(wbEmp.bg.isEmptyLp({ status: "open", valueUsd: 0.004 }), true);
  assert.equal((await wbEmp.page(1, { status: "open" })).summary.emptyHidden, 1);
  assert.equal((await wbEmp.page(1, { status: "open", showEmpty: true })).positions.length, 3);

  // Router, failure reporting, days_back anchor, lastClosedAt invalidation, rateHeaders & countAll cache
  let listener;
  const routeM = loadBackground({ fetch: walletFetch().fetch, extApi: { runtime: { onMessage: { addListener: (fn) => { listener = fn; } }, getManifest: () => ({ content_scripts: [{ js: [] }] }) }, action: { onClicked: { addListener() {} } }, alarms: { get: async () => ({}), create() {}, onAlarm: { addListener() {} } }, storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}), set: async () => {} }, sync: { get: async () => ({}), remove: async () => {} }, onChanged: { addListener() {} } }, tabs: { query: async () => [], sendMessage: async () => {} } }, router: true, now: () => T * 1000 });
  const ask = (msg) => new Promise((res) => { if (!listener(msg, {}, res)) res(undefined); });
  assert.equal((await ask({ type: routeM.MSG.FETCH_WALLET_LP, wallet: "x" })).success, false);
  assert.equal((await ask({ type: routeM.MSG.FETCH_WALLET_LP, wallet: WALLET, page: 1, filter: {} })).positions.length, PER);

  const partial = await walletBg({ failDamm: true }).page(1);
  assert.deepEqual([...partial.failed], ["DAMM v2"]);
  assert.equal((await walletBg({ failAll: true }).page(1)).success, false);
  const rl = await walletBg({ rateHeaders: (u) => (u.includes("dlmm") ? { "x-ratelimit-remaining": "10", "x-ratelimit-reset": String(T + 30) } : null) }).page(1, { status: "closed", from: T - 120000 }, { countAll: true });
  assert.ok(rl.waitMs >= 30000);
  const capped = walletBg({ manyOpenPools: true });
  assert.equal((await capped.page(1, { status: "open" })).summary.countable, false);

  // days_back stays anchored & closed pool cache reuse + lastClosedAt invalidation + budget resume
  let clk = T * 1000; const netDays = walletFetch({ poolListPageSize: 2 });
  const bgDays = loadBackground({ fetch: netDays.fetch, now: () => clk }).bg;
  await bgDays.walletLpHistory(bgDays.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: { status: "closed", from: T - 7 * 86400 } }));
  clk += 5000;
  await bgDays.walletLpHistory(bgDays.parseWalletLpRequest({ wallet: WALLET, page: 3, filter: { status: "closed", from: T - 7 * 86400 } }));
  assert.ok(netDays.calls.filter((u) => u.includes("/portfolio?") && !u.includes("page_size=1000")).every((u) => new URL(u).searchParams.get("days_back") === "7"));

  const progBg = walletBg().bg, seenProg = [];
  await progBg.walletLpHistory({ ...progBg.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: {} }), onProgress: (p) => seenProg.push(`${p.done}/${p.total}`) });
  assert.deepEqual(seenProg, ["0/1", "1/1"]);
});

// ── Re-queued Frontier, DLMM Strategy Decoding & RPC Wave-0 ──

function writer() {
  const bytes = [];
  const int = (v, n) => { let x = BigInt.asUintN(n * 8, BigInt(v)); for (let i = 0; i < n; i++) { bytes.push(Number(x & 0xffn)); x >>= 8n; } };
  return { bytes, u8: (v) => int(v, 1), u16: (v) => int(v, 2), u32: (v) => int(v, 4), i32: (v) => int(v, 4), u64: (v) => int(v, 8), raw: (l) => bytes.push(...l) };
}
function rebalanceData(adds) {
  const w = writer(); w.raw([92, 4, 176, 193, 119, 185, 83, 9]); w.i32(-500); w.u16(10); w.u8(1); w.u8(0);
  for (let i = 0; i < 4; i++) w.u64(1000); w.u8(0); w.raw(new Array(31).fill(0));
  w.u32(1); w.u8(1); w.i32(-510); w.u8(0); w.u16(10000); w.raw(new Array(16).fill(0)); w.u32(adds.length);
  for (const a of adds) {
    const fl = (a.x0 < 0 ? 1 : 0) | (a.y0 < 0 ? 2 : 0) | (a.dx < 0 ? 4 : 0) | (a.dy < 0 ? 8 : 0);
    w.i32(a.minD); w.i32(a.maxD); for (const v of [a.x0, a.y0, a.dx, a.dy]) w.u64(Math.abs(v));
    w.u8(fl); w.u8(a.favorX ? 1 : 0); w.raw(new Array(16).fill(0));
  }
  return Uint8Array.from(w.bytes);
}
function byStrategyData(type, ax, ay) {
  const w = writer(); w.raw([7, 3, 150, 127, 148, 40, 61, 200]); w.u64(ax); w.u64(ay); w.i32(100); w.i32(5); w.i32(90); w.i32(110); w.u8(type); w.raw(new Array(64).fill(0));
  return Uint8Array.from(w.bytes);
}
const shapes = (l) => Array.from(l, (s) => `${s.shape}:${s.side}`);

test("re-queued DLMM pools keep newest-first frontier and budget cache stays free", async () => {
  const base = walletFetch(); let f0 = false, f1 = false;
  const bg = loadBackground({ fetch: async (url, init) => {
    if (url.includes("/closed_positions")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: DAMM_CLOSED.slice(0, 4), next_cursor: null }) };
    if (url.includes(`/positions/${closedPool(1)}/pnl`) && !f1) { f1 = true; return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) }; }
    if (url.includes(`/positions/${closedPool(0)}/pnl`) && !f0) { f0 = true; await wait(15); return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) }; }
    return base.fetch(url, init);
  }, now: () => T * 1000 }).bg;
  bg.WALLET_LP_REQUESTS_PER_REPLY = 3;
  const req = (extra = {}) => bg.walletLpHistory(bg.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: { status: "closed", from: T - 35000 }, ...extra }));
  assert.equal((await req()).settled, false);
  const done = await req({ readOn: true });
  assert.equal(done.settled, true);
  assert.ok(addrs(done).includes("dlmm-0-0"));

  // Cached closed pools cost 0 requests on narrower countAll
  bg.WALLET_LP_REQUESTS_PER_REPLY = 2; bg.WALLET_LP_SUMMARY_REQUESTS = 2;
  const wb = walletBg();
  let r = await wb.page(1, { status: "closed", from: T - 120000 }, { countAll: true });
  while (!r.summary.complete) r = await wb.page(1, { status: "closed", from: T - 120000 }, { countAll: true });
  wb.bg.WALLET_LP_REQUESTS_PER_REPLY = 2; wb.bg.WALLET_LP_SUMMARY_REQUESTS = 2;
  assert.equal((await wb.page(1, { status: "closed", from: T - 30000 }, { countAll: true })).summary.complete, true);

  // closed_at: null fallback to created_at doesn't collapse dammBound, and out-of-order DLMM pool list preserves newest frontier
  const oooPools = [closedPool(2), closedPool(0), closedPool(1)];
  const nullRow = dammRow("damm-null-close", { createdAt: T - 500_000, closedAt: null });
  nullRow.is_closed = true;
  const oooBg = loadBackground({ fetch: async (url) => {
    const u = String(url);
    if (u.includes("dlmm-pro")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ total: 0, pages: 0, current_page: 1, page_size: 100, data: [] }) };
    if (u.includes("/closed_positions")) {
      const page2 = u.includes("next_cursor=p2");
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => page2
        ? { data: [dammRow("damm-newer-p2", { createdAt: T - 2000, closedAt: T - 1000 })], next_cursor: null }
        : { data: [nullRow], next_cursor: "p2" } };
    }
    if (u.includes("/portfolio/open")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ pools: [], totalCount: 0 }) };
    if (u.includes("/open_positions")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [], next_cursor: null }) };
    if (u.includes("/portfolio?")) {
      const p = Number(new URL(u).searchParams.get("page"));
      const page1Pools = oooPools.map((pool, i) => ({ poolAddress: pool, tokenXMint: MINT, tokenXSymbol: "TKN", tokenYMint: SOL, tokenYSymbol: "SOL", binStep: 80, baseFeePct: 0.25, lastClosedAt: [T - 30000, T - 10000, T - 20000][i] }));
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => p === 1
        ? { pools: page1Pools, totalCount: 4, pageSize: 3, totalPositions: 4, hasNext: true }
        : { pools: [{ poolAddress: closedPool(3), tokenXMint: MINT, tokenXSymbol: "TKN", tokenYMint: SOL, tokenYSymbol: "SOL", binStep: 80, baseFeePct: 0.25, lastClosedAt: T - 5000 }], totalCount: 4, pageSize: 3, totalPositions: 4, hasNext: false } };
    }
    const pool = oooPools.find((x) => u.includes(x)) || closedPool(3);
    const ts = pool === closedPool(0) ? T - 10000 : pool === closedPool(1) ? T - 20000 : pool === closedPool(3) ? T - 5000 : T - 30000;
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ positions: [dlmmRow(`pos-${pool.slice(-4)}`, { createdAt: ts - 500, closedAt: ts })], hasNext: false }) };
  }, now: () => T * 1000 }).bg;
  oooBg.WALLET_LP_REQUESTS_PER_REPLY = 2;
  const oooReq = (extra = {}) => oooBg.walletLpHistory(oooBg.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: { status: "closed" }, ...extra }));
  const firstStep = await oooReq();
  assert.equal(firstStep.settled, false);
  let fullOoo = await oooReq({ readOn: true });
  for (let i = 0; i < 4 && !fullOoo.settled; i++) fullOoo = await oooReq({ readOn: true });
  assert.equal(fullOoo.settled, true);
  const gotIds = addrs(fullOoo);
  assert.ok(gotIds.includes("damm-newer-p2"));
  assert.ok(gotIds.includes(`pos-${closedPool(3).slice(-4)}`));
});

test("DLMM strategy decoders, combineShapes, ALT shapesInTransaction, concurrency cap & wave-0 priority work", async () => {
  const { bg } = walletBg();
  same(shapes(bg.decodeDlmmAdd(rebalanceData([{ minD: -10, maxD: 10, x0: 50, y0: 50, dx: 0, dy: 0 }]))), ["Spot:y", "Spot:x"]);
  same(shapes(bg.decodeDlmmAdd(rebalanceData([{ minD: -10, maxD: 0, x0: 0, y0: 100, dx: 0, dy: -10 }]))), ["Curve:y"]);
  same(shapes(bg.decodeDlmmAdd(rebalanceData([{ minD: 1, maxD: 20, x0: 0, y0: 0, dx: 5, dy: 0 }]))), ["Bid-Ask:x"]);
  same(shapes(bg.decodeDlmmAdd(byStrategyData(7, 10, 10))), ["Curve:both"]);
  same(shapes(bg.decodeDlmmAdd(byStrategyData(2, 0, 10))), ["Bid-Ask:y"]);

  const oneSide = writer(); oneSide.raw([94, 155, 103, 151, 70, 95, 220, 165]); oneSide.u64(359256354); oneSide.i32(-6546); oneSide.i32(3); oneSide.u32(2); oneSide.i32(-6545); oneSide.u16(32760); oneSide.i32(-6544); oneSide.u16(32774);
  same(shapes(bg.decodeDlmmAdd(Uint8Array.from(oneSide.bytes))), ["Spot:x"]);
  const bw2 = writer(); bw2.raw([209, 59, 63, 91, 111, 200, 153, 228]); bw2.u64(0); bw2.u64(500); bw2.i32(100); bw2.i32(5); bw2.u32(2); bw2.i32(99); bw2.u16(100); bw2.i32(98); bw2.u16(500);
  same(shapes(bg.decodeDlmmAdd(Uint8Array.from(bw2.bytes))), ["Bid-Ask:y"]);
  const p = writer(); p.raw([161, 194, 103, 84, 171, 71, 250, 154]); p.u32(3); p.i32(10); p.u32(100); p.i32(11); p.u32(200); p.i32(12); p.u32(500); p.u64(1);
  same(shapes(bg.decodeDlmmAdd(Uint8Array.from(p.bytes))), ["Bid-Ask:x", "Curve:y"]);

  assert.equal(bg.combineShapes([{ shapes: [{ shape: "Spot", side: "y" }], usdX: 0, usdY: 600 }, { shapes: [{ shape: "Bid-Ask", side: "x" }], usdX: 200, usdY: 200 }]).label, "Spot + Bid-Ask");
  assert.equal(bg.combineShapes([{ shapes: [{ shape: "Spot", side: "x" }, { shape: "Bid-Ask", side: "y" }], usdX: 0, usdY: 1000 }]).label, "Bid-Ask");

  same(shapes(bg.shapesInTransaction({
    transaction: { message: { accountKeys: [key(70), DLMM_PROGRAM], instructions: [{ programIdIndex: 1, accounts: [3], data: base58(rebalanceData([{ minD: -5, maxD: 0, x0: 0, y0: 10, dx: 0, dy: 0 }])) }] } },
    meta: { loadedAddresses: { writable: [POSITION], readonly: [key(71)] }, innerInstructions: [{ index: 0, instructions: [{ programIdIndex: 1, accounts: [2], data: base58(byStrategyData(5, 10, 10)) }] }] },
  }, POSITION)), ["Bid-Ask:both"]);

  // Wave-0 priority + >5d skips PublicNode + parallel candles >12 adds + concurrency <=6 + candle retry key
  const oldTs = T - 10 * 86400;
  let clk = T * 1000, peak = 0, inflight = 0, pnCalls = 0, mainnetCalls = 0, candleStartedEarly = false, rpcDone = false, failCandles = true, batchSize = 6;
  const positions = [key(220), key(221), key(222)], ok = (j) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => structuredClone(j) });
  const bgWave = loadBackground({ fetch: async (url, init = {}) => {
    if (url.includes("/historical")) {
      const addr = positions.find((p2) => url.includes(p2)) || POSITION;
      return ok({ events: Array.from({ length: batchSize }, (_, i) => ({ eventType: "add", signature: `${addr.slice(0, 6)}_sig${i}`, blockTime: oldTs, amountXUsd: "0", amountYUsd: String(100 - i) })) });
    }
    if (url.includes("/ohlcv")) { if (!rpcDone) candleStartedEarly = true; return failCandles ? { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) } : ok({ data: [{ timestamp: oldTs - 60, open: 2, high: 2, low: 2, close: 2 }] }); }
    if (url.includes("publicnode")) { pnCalls++; return ok({ jsonrpc: "2.0", id: 1, result: null }); }
    const callNum = ++mainnetCalls;
    inflight++; peak = Math.max(peak, inflight); await wait(4); inflight--; rpcDone = true;
    const body = JSON.parse(init.body), pos = positions.find((p2) => body.params[0].startsWith(p2.slice(0, 6))) || key(225);
    return callNum > 3 && batchSize === 6 ? { ok: false, status: 429, headers: { get: () => null }, json: async () => ({}) } : ok({ jsonrpc: "2.0", id: body.id, result: { transaction: { message: { accountKeys: [DLMM_PROGRAM, pos], instructions: [{ programIdIndex: 0, accounts: [1], data: base58(rebalanceData([{ minD: -10, maxD: 0, x0: 0, y0: 50, dx: 0, dy: 0 }])) }] } }, meta: {} } });
  }, now: () => clk }).bg;

  const wOut = await bgWave.lpStrategies(positions.map((address) => ({ address, closed: true })));
  for (const pos of positions) assert.deepEqual([wOut[pos].label, wOut[pos].entryBin], ["Spot", -500]);
  assert.ok(pnCalls === 0 && wOut[positions[0]].retry === true);

  clk += 60_000;
  batchSize = 13; rpcDone = false;
  const w13 = (await bgWave.lpStrategies([{ address: key(225), closed: true, price: { pool: LIVE_POOL, createdAt: oldTs, binStep: 80 } }]))[key(225)];
  assert.ok(candleStartedEarly && peak <= 6 && w13.retry === true);
  failCandles = false;
  const retried = (await bgWave.lpStrategies([{ address: key(225), closed: true, price: { pool: LIVE_POOL, createdAt: oldTs, binStep: 80 } }]))[key(225)];
  assert.equal(retried.entryPrice, 2);
});

test("dlmmProPoolMeta, dlmmProLpPosition, proBins/proStrategy & walletLpHistory DLMM Pro integration work", async () => {
  const PRO_POOL = key(150), PRO_CLOSED_POOL = key(151), PRO_TOK = key(152);
  const { bg } = loadMetAgent(["src/bg/wallet/mappers.js"]);
  const poolInfo = { address: PRO_POOL, token_x: { address: PRO_TOK, symbol: "PRO" }, token_y: { address: SOL, symbol: "SOL" }, current_price: 0.5, tick_current_id: 50, pool_config: { tick_spacing: 10, base_fee_pct: 0.3 } };
  const meta = bg.dlmmProPoolMeta({ pool_address: PRO_POOL, token_x: "", token_y: "", last_activity_at: T - 10 }, poolInfo);
  assert.deepEqual([meta.x.symbol, meta.y.symbol, meta.tickSpacing, meta.baseFeePct], ["PRO", "SOL", 10, 0.3]);

  const spotPos = bg.dlmmProLpPosition({
    position_address: key(153), pool_address: PRO_POOL, token_x: "", token_y: "", is_closed: false, created_at: T - 100, out_of_range: false,
    current_ranges: [
      { lower_tick_id: 30, upper_tick_id: 40, min_price: 0.4, max_price: 0.45, liquidity: 100 },
      { lower_tick_id: 40, upper_tick_id: 50, min_price: 0.45, max_price: 0.5, liquidity: 100 },
      { lower_tick_id: 50, upper_tick_id: 60, min_price: 0.5, max_price: 0.55, liquidity: 100 },
      { lower_tick_id: 60, upper_tick_id: 70, min_price: 0.55, max_price: 0.6, liquidity: 100 },
    ],
    all_time_deposits: { total: { usd: 200, sol: 2 } }, all_time_fees: { total: { usd: 4, sol: 0.04 } },
    pnl_usd: null, pnl_sol: null, unrealized_pnl: null,
  }, meta);
  assert.deepEqual([spotPos.type, spotPos.name, spotPos.valueUsd, spotPos.feesUsd, spotPos.binStep, spotPos.proStrategy?.label], ["DLMM Pro", "PRO / SOL", null, 4, 10, "Spot"]);
  assert.equal(spotPos.proBins.bins.length, 4);
  assert.equal(spotPos.proBins.activeBinId, 2);
  assert.equal(spotPos.meteoraUrl, `https://app.meteora.ag/dlmm-pro/${PRO_POOL}`);

  const curvePos = bg.dlmmProLpPosition({
    position_address: key(154), pool_address: PRO_POOL, is_closed: false, created_at: T - 100, out_of_range: true,
    current_ranges: [
      { lower_tick_id: 10, upper_tick_id: 20, min_price: 0.1, max_price: 0.2, liquidity: 10 },
      { lower_tick_id: 20, upper_tick_id: 30, min_price: 0.2, max_price: 0.3, liquidity: 40 },
      { lower_tick_id: 30, upper_tick_id: 40, min_price: 0.3, max_price: 0.4, liquidity: 100 },
    ],
    unrealized_pnl: {
      balances: 150, balances_sol: 1.5,
      balance_token_x: { amount: 0, usd: 0, amount_sol: 0 }, balance_token_y: { amount: 1.5, usd: 150, amount_sol: 1.5 },
      unclaimed_fee_token_x: { amount: 0.1, usd: 1, amount_sol: 0.01 }, unclaimed_fee_token_y: { amount: 0.02, usd: 2, amount_sol: 0.02 },
    },
    all_time_deposits: { total: { usd: 140, sol: 1.4 } }, all_time_fees: { total: { usd: 1, sol: 0.01 } },
    pnl_usd: 14, pnl_sol: 0.14, pnl_pct_change: 10, pnl_sol_pct_change: 10,
  }, meta);
  assert.deepEqual([curvePos.proBins.activeBinId, curvePos.proStrategy?.label, curvePos.feesUsd, curvePos.valueUsd], [3, "Curve", 4, 150]);

  const bidAskPos = bg.dlmmProLpPosition({
    position_address: key(155), pool_address: PRO_POOL, is_closed: false, created_at: T - 100,
    current_ranges: [
      { lower_tick_id: 50, upper_tick_id: 60, min_price: 0.5, max_price: 0.55, liquidity: 20 },
      { lower_tick_id: 60, upper_tick_id: 70, min_price: 0.55, max_price: 0.6, liquidity: 50 },
      { lower_tick_id: 70, upper_tick_id: 80, min_price: 0.6, max_price: 0.65, liquidity: 120 },
    ],
  }, meta);
  assert.equal(bidAskPos.proStrategy?.label, "Bid-Ask");

  // Full walletLpHistory merge + pool address lookup + closed totals + partial failure
  const proRow = (addr, { closed = false, createdAt = T - 30, closedAt = null } = {}) => ({
    position_address: addr, pool_address: closed ? PRO_CLOSED_POOL : PRO_POOL, token_x: "", token_y: "", is_closed: closed,
    created_at: createdAt, closed_at: closedAt, out_of_range: false,
    opening_ranges: [{ lower_tick_id: 40, upper_tick_id: 60, min_price: 0.45, max_price: 0.55 }],
    current_ranges: closed ? [] : [{ lower_tick_id: 40, upper_tick_id: 50, min_price: 0.45, max_price: 0.5, liquidity: 50 }, { lower_tick_id: 50, upper_tick_id: 60, min_price: 0.5, max_price: 0.55, liquidity: 50 }],
    all_time_deposits: { total: { usd: 100, sol: 1 } }, all_time_withdrawals: { total: { usd: closed ? 105 : 0, sol: closed ? 1.05 : 0 } },
    all_time_fees: { total: { usd: 2, sol: 0.02 } }, pnl_usd: closed ? 7 : 5, pnl_sol: closed ? 0.07 : 0.05, pnl_pct_change: 7, pnl_sol_pct_change: 7,
    unrealized_pnl: closed ? null : { balances: 103, balances_sol: 1.03, balance_token_x: { amount: 1, usd: 50, amount_sol: 0.5 }, balance_token_y: { amount: 0.53, usd: 53, amount_sol: 0.53 }, unclaimed_fee_token_x: { amount: 0, usd: 0, amount_sol: 0 }, unclaimed_fee_token_y: { amount: 0.02, usd: 2, amount_sol: 0.02 } },
  });
  const wbPro = walletBg({
    proInfo: { [PRO_POOL]: poolInfo, [PRO_CLOSED_POOL]: { ...poolInfo, address: PRO_CLOSED_POOL } },
    proOpen: [{ poolMeta: { pool_address: PRO_POOL, token_x: "", token_y: "", positions_open: 1, positions_closed: 0, last_activity_at: T - 10, pool: { tick_spacing: 10, base_fee_pct: 0.3, pool_price: 0.5, tick_current_id: 50 } }, rows: [proRow("pro-open", { createdAt: T - 30 })] }],
    proClosed: [{ poolMeta: { pool_address: PRO_CLOSED_POOL, token_x: PRO_TOK, token_y: SOL, positions_open: 0, positions_closed: 1, last_activity_at: T - 100, pnl_usd: 7, pnl_sol: 0.07, all_time_deposits: { total: { usd: 100, sol: 1 } }, all_time_fees: { total: { usd: 2, sol: 0.02 } } }, rows: [proRow("pro-closed-1", { createdAt: T - 200, closedAt: T - 100, closed: true })] }],
  });
  const openMerged = await wbPro.page(1, { status: "open" });
  same(openMerged.positions.map((p) => [p.address, p.type]), [["pro-open", "DLMM Pro"], ["damm-open", "DAMM v2"], ["dlmm-open", "DLMM"]]);
  assert.deepEqual([openMerged.summary.count, openMerged.summary.valueUsd, openMerged.summary.inRange, openMerged.summary.rangeKnown], [3, 253, 2, 2]);
  const proPoolLookup = await walletBg({
    proInfo: { [PRO_POOL]: poolInfo },
    proOpen: [{ poolMeta: { pool_address: PRO_POOL, token_x: "", token_y: "", positions_open: 1, positions_closed: 0, last_activity_at: T - 10, pool: { tick_spacing: 10, base_fee_pct: 0.3, pool_price: 0.5, tick_current_id: 50 } }, rows: [proRow("pro-open", { createdAt: T - 30 })] }],
  }).page(1, { status: "open", token: PRO_POOL });
  same(proPoolLookup.positions.map((p) => [p.address, p.name]), [["pro-open", "PRO / SOL"]]);
  const closedMerged = await wbPro.page(1, { status: "closed" });
  assert.equal(closedMerged.positions[0].address, "pro-closed-1");
  assert.deepEqual([closedMerged.summary.exact, closedMerged.summary.count, closedMerged.summary.pnlUsd, closedMerged.summary.feesUsd], [true, 32, 22, 64]);
  assert.deepEqual([...(await walletBg({ failPro: true }).page(1)).failed], ["DLMM Pro"]);
});
