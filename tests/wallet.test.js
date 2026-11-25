// The wallet view's LP history: wallet URLs, the base token, request checks, and the background's
// page-by-page merge of DLMM and DAMM v2 positions against fake API answers.
import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, loadBackground, CORE } from "./load.js";

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";

// A valid public key (32 bytes, base58) from a seed number
function key(seed) {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (let i = 0; i < 32; i++) n = (n << 8n) | BigInt((seed * 31 + i * 7 + 1) % 256);
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  return out;
}

const WALLET = key(1);
const BONK = key(2);
const WIF = key(3);

/* ── URLs ──────────────────────────────────────────────────────── */

const M = loadMetAgent([...CORE, "src/cards/wallet.js", "src/scan/wallet.js", "src/shared/chains.js", "src/shared/wallet-model.js"]);

test("extractWalletFromURL reads the wallet on the wallet pages checked on the live sites", () => {
  const cases = [
    `https://gmgn.ai/sol/address/${WALLET}`,
    `https://gmgn.ai/sol/address/abc123_${WALLET}?tab=activity`,
    `https://pump.fun/profile/${WALLET}`,
    `https://pump.fun/profile/${WALLET}?tab=coins`,
    `https://solscan.io/account/${WALLET}`,
    `https://solscan.io/account/${WALLET}#portfolio`,
    `https://jup.ag/portfolio/${WALLET}`,
  ];
  for (const url of cases) assert.equal(M.extractWalletFromURL(url), WALLET, url);
});

test("extractWalletFromURL finds no wallet on token pages, other chains and unchecked sites", () => {
  for (const url of [
    `https://gmgn.ai/sol/token/${MINT}`,
    `https://gmgn.ai/bsc/address/${WALLET}`,
    `https://pump.fun/coin/${MINT}`,
    `https://solscan.io/token/${MINT}`,
    `https://jup.ag/tokens/${MINT}`,
    `https://axiom.trade/t/${MINT}`,
    `https://birdeye.so/profile/${WALLET}`,
    // Axiom's portfolio and tracker don't show the wallet in the URL; these shapes don't exist there
    `https://axiom.trade/portfolio?wallet=${WALLET}`,
    `https://axiom.trade/tracker?wallet=${WALLET}`,
    `https://example.com/wallet/${WALLET}`,
    `https://solscan.io/account/not-an-address`,
    `https://solscan.io/account/11111111111111111111111111111111`,
  ]) {
    assert.equal(M.extractWalletFromURL(url), null, url);
  }
});

test("pumpProfileName reads the username of a pump.fun profile addressed by name", () => {
  assert.equal(M.pumpProfileName("https://pump.fun/profile/someuser"), "someuser");
  assert.equal(M.pumpProfileName("https://pump.fun/profile/someuser?tab=coins"), "someuser");
  assert.equal(M.pumpProfileName("https://pump.fun/profile/some%20user/"), "some user");
  for (const url of [
    `https://pump.fun/profile/${WALLET}`, // a wallet URL: extractWalletFromURL reads it
    `https://pump.fun/coin/${MINT}`,
    "https://pump.fun/profile/",
    "https://pump.fun/profile/someuser/followers",
    "https://pump.fun/profile/%E0%A4%A",
    "https://gmgn.ai/profile/someuser",
    "https://notpump.fun/profile/someuser",
  ]) {
    assert.equal(M.pumpProfileName(url), null, url);
  }
  // A profile by name is not a token page
  assert.deepEqual([...M.extractAddressesFromURL("https://pump.fun/profile/someuser")], []);
});

// The parts of pump.fun's profile page walletFromPumpProfile reads (shape checked on the live site).
// `testid` is the header's container: the current three-column layout, or the band it replaced.
function profilePage({ h1 = "someuser", alt, band = true, testid = "profile-identity-column" } = {}) {
  const img = alt === undefined ? null : { getAttribute: (name) => (name === "alt" ? alt : null) };
  const header = {
    querySelector(sel) {
      if (sel === "h1") return h1 == null ? null : { textContent: ` ${h1} ` };
      if (sel === '[data-testid="profile-avatar-lightbox-trigger"] img[alt]') return img;
      return null;
    },
  };
  return { querySelector: (sel) => (band && sel === `[data-testid="${testid}"]` ? header : null) };
}

test("walletFromPumpProfile reads the owner's wallet from the profile picture, in any page language", () => {
  assert.equal(M.walletFromPumpProfile(profilePage({ alt: `Profilbild von ${WALLET}` }), "someuser"), WALLET);
  assert.equal(M.walletFromPumpProfile(profilePage({ alt: `Profile picture of ${WALLET}` }), "someuser"), WALLET);
  assert.equal(M.walletFromPumpProfile(profilePage({ alt: WALLET }), "someuser"), WALLET);
});

test("walletFromPumpProfile reads both the current profile layout and the band it replaced", () => {
  for (const testid of ["profile-identity-column", "profile-identity-band"]) {
    assert.equal(M.walletFromPumpProfile(profilePage({ testid, alt: `Profilbild von ${WALLET}` }), "someuser"), WALLET, testid);
  }
  // Any other container: the header is not one MetAgent knows
  assert.equal(M.walletFromPumpProfile(profilePage({ testid: "profile-identity-slab", alt: `Profilbild von ${WALLET}` }), "someuser"), null);
});

test("walletFromPumpProfile reads nothing from another profile's header or an unclear picture", () => {
  const cases = [
    [profilePage({ h1: "otheruser", alt: `Profilbild von ${WALLET}` }), "header of the previous profile"],
    [profilePage({ h1: null, alt: `Profilbild von ${WALLET}` }), "no name in the header"],
    [profilePage({ band: false, alt: `Profilbild von ${WALLET}` }), "header not rendered yet"],
    [profilePage(), "no avatar button"],
    [profilePage({ alt: "Profilbild" }), "no address in the alt text"],
    [profilePage({ alt: `${WALLET} ${BONK}` }), "two addresses"],
    [profilePage({ alt: "Profilbild von 11111111111111111111111111111111" }), "not a usable wallet"],
  ];
  for (const [doc, why] of cases) assert.equal(M.walletFromPumpProfile(doc, "someuser"), null, why);
});

test("rules that take any address in the path no longer read a wallet path as a token", () => {
  for (const url of [
    `https://neo.bullx.io/wallet/${WALLET}`,
    `https://photon-sol.tinyastro.io/en/profile/${WALLET}`,
    `https://raydium.io/portfolio/${WALLET}`,
    `https://www.defined.fi/sol/wallet/${WALLET}`,
  ]) {
    assert.deepEqual([...M.extractAddressesFromURL(url)], [], url);
  }
  // Their token pages still work
  assert.deepEqual([...M.extractAddressesFromURL(`https://photon-sol.tinyastro.io/en/lp/${MINT}`)], [MINT]);
  assert.deepEqual([...M.extractAddressesFromURL(`https://www.defined.fi/token/sol/${MINT}`)], [MINT]);
});

test("baseTokenOf picks the side that isn't a quote, by address", () => {
  const t = (mint, symbol) => ({ mint, symbol });
  assert.equal(M.baseTokenOf(t(MINT, "TKN"), t(SOL, "SOL")).symbol, "TKN");
  assert.equal(M.baseTokenOf(t(SOL, "SOL"), t(MINT, "TKN")).symbol, "TKN");
  assert.equal(M.baseTokenOf(t(SOL, "SOL"), t(USDC, "USDC")).symbol, "SOL", "SOL is the base against a stablecoin");
  assert.equal(M.baseTokenOf(t(USDC, "USDC"), t(SOL, "SOL")).symbol, "SOL");
  // A fake "USDC" (another mint) is a token like any other: equal rank, token X wins
  assert.equal(M.baseTokenOf(t(BONK, "USDC"), t(MINT, "TKN")).symbol, "USDC");
});

test("walletRequestFilter turns presets and dates into unix seconds", () => {
  const now = Date.UTC(2026, 10, 15, 12, 0, 0);
  const sec = now / 1000;
  const plain = M.walletRequestFilter({ token: "", range: "all" }, now);
  assert.deepEqual({ ...plain, exclude: [...plain.exclude] }, { token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false }, "Open is the default tab");
  assert.equal(M.walletRequestFilter({ token: "", range: "all", showEmpty: true }, now).showEmpty, true);
  const hidden = M.walletRequestFilter({ token: "", hide: [{ term: "BONK", label: "BONK" }, { term: MINT, label: "x" }], range: "all" }, now);
  assert.deepEqual([...hidden.exclude], ["BONK", MINT], "hidden tokens go as their terms");
  assert.equal(M.walletRequestFilter({ token: "", status: "closed", range: "90d" }, now).from, sec - 90 * 86400);
  assert.equal(M.walletRequestFilter({ token: "", status: "closed", range: "90d" }, now).status, "closed");
  assert.equal(M.walletRequestFilter({ token: "", range: "24h" }, now).from, sec - 86400);
  assert.equal(M.walletRequestFilter({ token: "", range: "7d" }, now).from, sec - 7 * 86400);
  const custom = M.walletRequestFilter({ token: "BONK", range: "custom", from: "2026-11-01", to: "2026-11-03" }, now);
  assert.equal(custom.token, "BONK");
  assert.ok(custom.to - custom.from > 2 * 86400 && custom.to - custom.from < 3 * 86400);
  const swapped = M.walletRequestFilter({ token: "", range: "custom", from: "2026-11-03", to: "2026-11-01" }, now);
  assert.deepEqual([swapped.from, swapped.to], [custom.from, custom.to], "dates the wrong way round are swapped");
  assert.equal(M.walletRequestFilter({ token: "", range: "custom", from: "nope", to: "" }, now).from, null);
});

test("lpRangeFromEntry: down and up from the entry price, and where entry and price now sit on the range", () => {
  // Bin step 100 (1% per bin), bins -10 … 9: min 1, max 1.01^19
  const p = { minPrice: 1, maxPrice: 1.01 ** 19, lowerBinId: -10, binStep: 100, activePrice: 1.01 ** 5 };
  const r = M.lpRangeFromEntry(p, 0); // entry at bin 0: price 1.01^10
  assert.ok(Math.abs(r.entry - 1.01 ** 10) < 1e-12);
  assert.ok(Math.abs(r.downPct - (1 / 1.01 ** 10 - 1) * 100) < 1e-9 && r.downPct < 0);
  assert.ok(Math.abs(r.upPct - (1.01 ** 9 - 1) * 100) < 1e-9 && r.upPct > 0);
  assert.ok(Math.abs(r.entryPct - (10 / 19) * 100) < 1e-9, "on a log scale, like the bins");
  assert.ok(Math.abs(r.nowPct - (5 / 19) * 100) < 1e-9);
  assert.equal(M.lpRangeFromEntry({ ...p, activePrice: 0.5 }, 0).nowPct, 0, "below the range: clamped");
  assert.equal(M.lpRangeFromEntry({ ...p, activePrice: null }, 0).nowPct, null, "closed: no price now");
  for (const bad of [[p, null], [{ ...p, minPrice: null }, 0], [{ ...p, binStep: 0 }, 0], [{ ...p, maxPrice: 0.5 }, 0], [null, 0]]) {
    assert.equal(M.lpRangeFromEntry(...bad), null);
  }
});

test("walletPageNumbers: 1, then four pages from the one before the current, up to five numbers", () => {
  const nums = (page, last) => Array.from(M.walletPageNumbers(page, last));
  assert.deepEqual(nums(1, null), [1, 2, 3, 4, 5], "end unknown: pages ahead are offered");
  assert.deepEqual(nums(2, null), [1, 2, 3, 4, 5]);
  assert.deepEqual(nums(3, null), [1, 2, 3, 4, 5]);
  assert.deepEqual(nums(4, null), [1, null, 3, 4, 5, 6], "page 2 is skipped: a gap");
  assert.deepEqual(nums(6, null), [1, null, 5, 6, 7, 8], "a gap after 1");
  assert.deepEqual(nums(7, 7), [1, null, 4, 5, 6, 7], "at the known end the window moves back");
  assert.deepEqual(nums(5, 6), [1, null, 3, 4, 5, 6]);
  assert.deepEqual(nums(1, 3), [1, 2, 3]);
  assert.deepEqual(nums(2, 2), [1, 2]);
  assert.deepEqual(nums(1, 1), [], "one page: no pager");
  assert.deepEqual(nums(M.WALLET_LP_MAX_PAGE, null).slice(-1), [M.WALLET_LP_MAX_PAGE], "never past the background's limit");
  // The same page gives the same numbers whatever was visited before
  assert.deepEqual(nums(1, null), nums(1, null));
});

test("formatDuration", () => {
  assert.equal(M.formatDuration(42), "42s");
  assert.equal(M.formatDuration(15 * 60), "15m");
  assert.equal(M.formatDuration(3 * 3600 + 5 * 60), "3h 5m");
  assert.equal(M.formatDuration(4 * 86400 + 2 * 3600), "4d 2h");
  assert.equal(M.formatDuration(null), "—");
});

/* ── Background ────────────────────────────────────────────────── */

const T = 1_800_000_000; // "now" in the background tests (unix seconds)
const OPEN_POOL = key(10);
const closedPool = (i) => key(20 + i);
// Closed-list pools, newest close first. Pool 2 is BONK / USDC, pool 4 WIF / SOL, pool 5 SOL / USDC.
const CLOSED_POOLS = [0, 1, 2, 3, 4, 5].map((i) => ({
  i,
  pool: closedPool(i),
  x: i === 2 ? [BONK, "BONK"] : i === 4 ? [WIF, "WIF"] : i === 5 ? [SOL, "SOL"] : [MINT, "TKN"],
  y: i === 2 || i === 5 ? [USDC, "USDC"] : [SOL, "SOL"],
  lastClosedAt: T - 10000 * (i + 1),
}));

const dlmmRow = (address, { createdAt, closedAt = null, pnl = 1 }) => ({
  positionAddress: address, isClosed: closedAt != null, createdAt, closedAt, isOutOfRange: false,
  minPrice: "1", maxPrice: "1.1", lowerBinId: -10, upperBinId: 9, poolActivePrice: "1.05", pnlUsd: String(pnl), pnlPctChange: "0.5",
  pnlSol: String(-pnl / 100), pnlSolPctChange: "-0.4",
  allTimeDeposits: { total: { usd: "100", sol: "1" } }, allTimeWithdrawals: { total: { usd: "90", sol: "0.95" } }, allTimeFees: { total: { usd: "2", sol: "0.02" } },
  unrealizedPnl: closedAt == null ? { balances: 50, balancesSol: "0.5", unclaimedFeeTokenX: { usd: "0.5", amountSol: "0.005" }, unclaimedFeeTokenY: { usd: "0.25", amountSol: "0.0025" }, unclaimedRewardTokenX: { usd: "9" } } : undefined,
});

// Every position of the fixture as [address, sort key, base symbol, lifetime end], for the expected order
const ALL = [];
const OPEN_POOL_ROWS = [
  dlmmRow("dlmm-open", { createdAt: T - 100 }),
  dlmmRow("dlmm-open-pool-closed", { createdAt: T - 6000, closedAt: T - 5000 }),
];
ALL.push(["dlmm-open", T - 100, "TKN", T], ["dlmm-open-pool-closed", T - 5000, "TKN", T - 5000]);
const POOL_ROWS = {};
for (const p of CLOSED_POOLS) {
  POOL_ROWS[p.pool] = [0, 1, 2].map((k) => {
    const closedAt = p.lastClosedAt - 100 * k;
    ALL.push([`dlmm-${p.i}-${k}`, closedAt, p.x[1] === "SOL" ? "SOL" : p.x[1], closedAt]);
    return dlmmRow(`dlmm-${p.i}-${k}`, { createdAt: closedAt - 500, closedAt, pnl: k === 1 ? -1 : 1 });
  });
}
const tokenObj = ([address, symbol]) => ({ address, symbol, name: symbol, decimals: 6, icon: "" });
const dammRow = (address, { createdAt, closedAt = null }) => ({
  position_address: address, pool_address: key(90), is_closed: closedAt != null, created_at: createdAt, closed_at: closedAt,
  token_x: tokenObj([MINT, "TKN"]), token_y: tokenObj([SOL, "SOL"]),
  total_deposits: { amount_x_usd: 60, amount_y_usd: 40, amount_x_sol: 0.6, amount_y_sol: 0.4 },
  total_withdraws: { amount_x_usd: 50, amount_y_usd: 45, amount_x_sol: 0.5, amount_y_sol: 0.45 },
  total_claimed_fees: { amount_x_usd: 1, amount_y_usd: 1, amount_x_sol: 0.01, amount_y_sol: 0.01 }, pnl: 2, pnl_change_pct: 2, pnl_sol: 0.02,
  unrealized_pnl: 3, unrealized_pnl_change_pct: 3,
  current_position: closedAt == null ? {
    current_deposits: { amount_x_usd: 70, amount_y_usd: 30, amount_x_sol: 0.7, amount_y_sol: 0.3 },
    unclaimed_fees: { amount_x_usd: 0.5, amount_y_usd: 0.5, amount_x_sol: 0.005, amount_y_sol: 0.005 },
  } : undefined,
});
const DAMM_OPEN = [dammRow("damm-open", { createdAt: T - 50 })];
ALL.push(["damm-open", T - 50, "TKN", T]);
// Three pages of closed DAMM v2 positions, 4 each, newest close first
const DAMM_CLOSED = Array.from({ length: 12 }, (_, k) => {
  const closedAt = T - 1500 - 3000 * k;
  ALL.push([`damm-${k}`, closedAt, "TKN", closedAt]);
  return dammRow(`damm-${k}`, { createdAt: closedAt - 700, closedAt });
});
const expectedOrder = (rows = ALL) => [...rows].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map((r) => r[0]);

// extraDammClosed / extraDammOpen: more DAMM v2 rows after the fixture's own. manyOpenPools: the open
// pool list says it has 10 pages (more than are read). poolListPageSize: pools per closed-list page;
// failPoolListPage: that page of the closed list fails. failOnce: URLs containing one of these
// strings fail the first time they are asked. rateHeaders(url): X-RateLimit-* headers for an answer.
// dlmmTotalCount: /portfolio/total's totalClosedPositions.
function walletFetch({ failDamm = false, failAll = false, extraDammClosed = [], extraDammOpen = [], manyOpenPools = false,
  poolListPageSize = 4, failPoolListPage = null, failOnce = [], rateHeaders = null, dlmmTotalCount = 19 } = {}) {
  const calls = [];
  const failed = new Set();
  let headersOf = () => ({ get: () => null });
  const reply = (json) => ({ ok: true, status: 200, headers: headersOf(), json: async () => structuredClone(json) });
  const fetch = async (url) => {
    calls.push(url);
    const u = new URL(url);
    const rate = rateHeaders?.(url) || {};
    headersOf = () => ({ get: (name) => rate[name.toLowerCase()] ?? null });
    const once = failOnce.find((part) => url.includes(part) && !failed.has(part));
    if (once) {
      failed.add(once);
      return { ok: false, status: 503, headers: headersOf(), json: async () => ({}) };
    }
    if (failAll || (failDamm && u.host.startsWith("damm"))) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) };
    const p = u.pathname;
    if (p === "/portfolio/open") {
      const mint = u.searchParams.get("token_mint");
      const pools = !mint || mint === MINT ? [{ poolAddress: OPEN_POOL, tokenX: "TKN", tokenXMint: MINT, tokenY: "SOL", tokenYMint: SOL, binStep: 80 }] : [];
      if (manyOpenPools) return reply({ pools, total: { totalPositions: 1, pnl: "0.5", balances: "50" }, hasNext: true, totalCount: 500, pageSize: 50 });
      return reply({ pools, total: { totalPositions: 1, pnl: "0.5", balances: "50" }, hasNext: false });
    }
    if (p === "/portfolio") {
      // 4 pools per page (the real page size is 50); the open pool is listed too: it has a closed position
      const all = [{ pool: OPEN_POOL, x: [MINT, "TKN"], y: [SOL, "SOL"], lastClosedAt: T - 5000 }, ...CLOSED_POOLS];
      const page = Number(u.searchParams.get("page"));
      if (page === failPoolListPage) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) };
      // The real API honours page_size (the fee totals ask for 1000 a page)
      const size = Number(u.searchParams.get("page_size")) === 1000 ? 1000 : poolListPageSize;
      const list = all.slice((page - 1) * size, page * size);
      // Per-pool totals of its closed positions, like the live API
      const closedRows = (pool) => (pool === OPEN_POOL ? OPEN_POOL_ROWS : POOL_ROWS[pool]).filter((r) => r.isClosed);
      const totals = (pool) => {
        const n = closedRows(pool).length;
        return { totalFee: String(2 * n), totalFeeSol: String(0.02 * n), totalDeposit: String(100 * n), totalDepositSol: String(n) };
      };
      return reply({ hasNext: page * size < all.length, totalCount: all.length, pageSize: size,
        totalPositions: all.reduce((n, c) => n + closedRows(c.pool).length, 0), pools: list.map((c) => ({
          poolAddress: c.pool, tokenXMint: c.x[0], tokenX: c.x[1], tokenYMint: c.y[0], tokenY: c.y[1], binStep: "100", baseFee: 1, lastClosedAt: c.lastClosedAt,
          ...totals(c.pool),
        })) });
    }
    if (p === "/portfolio/total") return reply({ totalPnlUsd: "12.5", totalPnlSol: "0.25", totalClosedPositions: dlmmTotalCount });
    const pnl = p.match(/^\/positions\/(\w+)\/pnl$/);
    if (pnl) {
      const status = u.searchParams.get("status") || "all";
      const rows = (pnl[1] === OPEN_POOL ? OPEN_POOL_ROWS : POOL_ROWS[pnl[1]] || [])
        .filter((r) => status === "all" || (status === "closed") === r.isClosed);
      return reply({ hasNext: false, positions: rows });
    }
    if (p.startsWith("/pools/")) return reply({ token_x: { address: MINT, symbol: "TKN" }, token_y: { address: SOL, symbol: "SOL" }, pool_config: { bin_step: 80, base_fee_pct: 0.2 } });
    // DAMM v2 lists filter by `pool` like the real API
    const inPool = (rows) => rows.filter((r) => !u.searchParams.get("pool") || r.pool_address === u.searchParams.get("pool"));
    if (p.endsWith("/open_positions")) {
      // 4 per page, like the closed list here
      const page = Number(u.searchParams.get("next_cursor") || 0);
      const rows = inPool([...DAMM_OPEN, ...extraDammOpen]);
      return reply({ data: rows.slice(page * 4, page * 4 + 4), total: { pnl: 1, balances: 100 }, total_positions: rows.length,
        next_cursor: rows.length > (page + 1) * 4 ? String(page + 1) : null });
    }
    if (p.endsWith("/closed_positions")) {
      const page = Number(u.searchParams.get("next_cursor") || 0);
      const rows = inPool([...DAMM_CLOSED, ...extraDammClosed]);
      return reply({ data: rows.slice(page * 4, page * 4 + 4), next_cursor: page < 2 && rows.length > (page + 1) * 4 ? String(page + 1) : null });
    }
    if (p.endsWith("/total")) return reply({ total_pnl_usd: "2.5", total_pnl_sol: 0.5, total_closed_positions: 12 });
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  return { fetch, calls };
}

// Position addresses as a plain array (the sandbox's arrays come from another realm)
const addrs = (r) => Array.from(r.positions, (p) => p.address);
const PER = 5; // bg.WALLET_LP_PER_PAGE

// Every position of a filter, page after page
async function readAll(page, filter = {}) {
  const out = [];
  for (let n = 1; n < 20; n++) {
    const r = await page(n, filter);
    out.push(...addrs(r));
    if (!r.hasMore) break;
  }
  return out;
}

function walletBackground(opts) {
  const net = walletFetch(opts);
  const bg = loadBackground({ fetch: net.fetch, now: () => T * 1000 }).bg;
  const page = (n, filter = {}, extra = {}) => bg.walletLpHistory(bg.parseWalletLpRequest({ wallet: WALLET, page: n, filter, ...extra }));
  return { bg, net, page };
}

test("parseWalletLpRequest checks the wallet, the page and the filter", () => {
  const { bg } = walletBackground();
  const ok = bg.parseWalletLpRequest({ wallet: WALLET, page: 2, filter: { token: "$Bonk", from: T - 100, to: T } });
  assert.deepEqual({ ...ok.filter, exclude: [...ok.filter.exclude] }, { token: "bonk", tokenIsAddress: false, exclude: [], status: "all", from: T - 100, to: T, showEmpty: false });
  assert.equal(bg.parseWalletLpRequest({ wallet: WALLET, filter: { showEmpty: "yes" } }).filter.showEmpty, false, "only true shows them");
  assert.equal(bg.parseWalletLpRequest({ wallet: WALLET, filter: { token: MINT } }).filter.token, MINT, "a mint keeps its case");
  const hide = bg.parseWalletLpRequest({ wallet: WALLET, filter: { exclude: ["$Bonk", "BONK", MINT] } });
  assert.deepEqual([...hide.filter.exclude], [MINT, "bonk"].sort(), "tickers lowercased, duplicates dropped, mints keep their case");
  for (const bad of [
    { wallet: "nope" },
    { wallet: WALLET, page: 0 },
    { wallet: WALLET, page: 101 },
    { wallet: WALLET, page: 1.5 },
    { wallet: WALLET, filter: { token: "<img src=x>" } },
    { wallet: WALLET, filter: { token: "a".repeat(21) } },
    { wallet: WALLET, filter: { from: -1 } },
    { wallet: WALLET, filter: { status: "pending" } },
    { wallet: WALLET, filter: { from: T, to: T - 1 } },
    { wallet: WALLET, filter: { exclude: "BONK" } },
    { wallet: WALLET, filter: { exclude: ["<img src=x>"] } },
    { wallet: WALLET, filter: { exclude: [42] } },
    { wallet: WALLET, filter: { exclude: Array.from({ length: 11 }, (_, i) => `T${i}`) } },
  ]) {
    assert.equal(bg.parseWalletLpRequest(bad), null, JSON.stringify(bad));
  }
});

test("page 1 is the 5 newest positions of DLMM and DAMM v2, merged by their last event", async () => {
  const { bg, page, net } = walletBackground();
  assert.equal(bg.WALLET_LP_PER_PAGE, PER);
  const r = await page(1);
  assert.equal(r.success, true);
  assert.deepEqual(addrs(r), expectedOrder().slice(0, PER));
  assert.equal(r.hasMore, true);
  assert.deepEqual([...r.failed], []);
  // Page 1 also reads far enough to tell whether pages 2–5 exist (this history has 7)
  assert.ok(r.pagesKnown >= 5);
  assert.ok(net.calls.length > 0);
});

test("the Open summary adds up every open position that matches, and is complete from page 1", async () => {
  const { page } = walletBackground();
  const s = (await page(1, { status: "open" })).summary;
  // dlmm-open (PnL 1, -0.01 SOL, $50 / 0.5 SOL, in range) + damm-open (PnL 3, 0.02 SOL, $100, no SOL value)
  assert.deepEqual([s.status, s.complete, s.count, s.pnlUsd, s.valueUsd, s.inRange, s.rangeKnown], ["open", true, 2, 4, 150, 1, 1]);
  assert.ok(Math.abs(s.pnlSol - 0.01) < 1e-9, "SOL PnL is the API's own, summed");
  assert.ok(Math.abs(s.valueSol - 1.5) < 1e-9, "DLMM 0.5 SOL + DAMM v2 1 SOL");
  const bonk = (await page(1, { status: "open", token: "bonk" })).summary;
  assert.deepEqual([bonk.count, bonk.pnlUsd], [0, 0], "the search narrows the summary too");
});

test("the Closed summary, unfiltered, uses the APIs' all-time totals for PnL and count", async () => {
  const { page } = walletBackground();
  const s = (await page(1, { status: "closed" })).summary;
  assert.deepEqual([s.status, s.exact, s.count, s.pnlUsd, s.pnlSol], ["closed", true, 31, 15, 0.75]);
});

test("the unfiltered Closed summary adds up fees and deposits from the per-pool totals, complete at once", async () => {
  const { page, net } = walletBackground();
  const s = (await page(1, { status: "closed" })).summary;
  // DLMM: 19 closed positions at $2 / 0.02 SOL fees and $100 / 1 SOL deposit; DAMM v2: 12 at $2 / 0.02 SOL and $100 / 1 SOL
  assert.equal(s.complete, true, "nothing is left to count");
  assert.deepEqual([s.feesUsd, s.depositUsd, s.feesPartial], [62, 3100, false]);
  assert.ok(Math.abs(s.feesSol - 0.62) < 1e-9 && Math.abs(s.depositSol - 31) < 1e-9, "the SOL totals too");
  assert.deepEqual([s.winsUsd, s.winsSol], [null, null], "wins need every position: not counted");
  const pnlReads = net.calls.filter((u) => u.includes("/pnl?")).length;
  assert.ok(pnlReads < 7, "the summary reads no pool's positions: only page 1's newest pools are read, not all 7");
  const before = net.calls.length;
  await page(2, { status: "closed" });
  assert.equal(net.calls.filter((u, i) => i >= before && u.includes("page_size=1000")).length, 0, "the totals are read once per query");
});

test("fees that cover fewer positions than the all-time count are marked as the last 12 months", async () => {
  const s = (await walletBackground({ dlmmTotalCount: 25 }).page(1, { status: "closed" })).summary;
  assert.deepEqual([s.count, s.feesPartial, s.feesUsd], [37, true, 62]);
});

test("a failed fee total falls back to counting the positions", async () => {
  const { page } = walletBackground({ failOnce: ["page_size=1000"] });
  const s = (await page(1, { status: "closed" })).summary;
  assert.equal(s.exact, true, "PnL and count are still the APIs' totals");
  assert.equal(s.complete, false, "fees are counted from the positions instead");
});

test("a closed pool that fails once is asked again, so counting misses nothing", async () => {
  const { page } = walletBackground({ failOnce: [`/positions/${closedPool(1)}/pnl`, "/closed_positions?limit=100"] });
  const filter = { status: "closed", from: T - 12000 * 10 };
  let r = await page(1, filter);
  for (let round = 0; !r.summary.complete; round++) {
    assert.ok(round < 30, "ends");
    r = await page(1, filter, { countAll: true });
  }
  assert.deepEqual(Array.from(r.failed), [], "a passing failure isn't reported");
  const closedAll = ALL.filter(([a, key]) => key >= filter.from && !["dlmm-open", "damm-open"].includes(a));
  assert.equal(r.summary.count, closedAll.length, "dlmm-1-* and the first DAMM v2 page are counted");
});

test("a pool that keeps failing is given up after its tries and reported", async () => {
  const net = walletFetch();
  const fetch = (url) => (url.includes(`/positions/${closedPool(1)}/pnl`) ? { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) } : net.fetch(url));
  const bg = loadBackground({ fetch, now: () => T * 1000 }).bg;
  const page = (n, filter, extra = {}) => bg.walletLpHistory(bg.parseWalletLpRequest({ wallet: WALLET, page: n, filter, ...extra }));
  const filter = { status: "closed", from: T - 120000 };
  let r = await page(1, filter);
  for (let round = 0; !r.summary.complete; round++) {
    assert.ok(round < 30, "ends");
    r = await page(1, filter, { countAll: true });
  }
  assert.deepEqual(Array.from(r.failed), ["DLMM"]);
});

test("counting reads past the scan cap that pages stop at", async () => {
  const { bg, page } = walletBackground();
  bg.WALLET_LP_SCAN_PAGES = 1;
  const filter = { status: "closed", from: T - 120000 };
  let r = await page(1, filter);
  assert.equal(r.scanCapped, true, "pages alone stop at the cap");
  assert.equal(r.summary.complete, false, "a capped list isn't the whole range");
  for (let round = 0; !r.summary.complete; round++) {
    assert.ok(round < 30, "ends");
    r = await page(1, filter, { countAll: true });
  }
  assert.equal(r.scanCapped, false, "counting read the whole list");
  assert.equal(r.summary.count, ALL.filter(([a, key]) => key >= filter.from && !["dlmm-open", "damm-open"].includes(a)).length);
  assert.ok(r.summary.progress.done === r.summary.progress.total && r.summary.progress.total === 7, "progress: every listed pool read");
});

test("counting stops a round while the rate limit's room is low and says how long to wait", async () => {
  // The DLMM host reports 10 requests left, resetting 30s from now
  const rateHeaders = (url) => (url.includes("dlmm") ? { "x-ratelimit-remaining": "10", "x-ratelimit-reset": String(T + 30) } : null);
  const { page, net } = walletBackground({ rateHeaders });
  const filter = { status: "closed", from: T - 120000 };
  const first = await page(1, filter);
  assert.equal(first.summary.complete, false);
  const before = net.calls.length;
  const r = await page(1, filter, { countAll: true });
  assert.equal(r.summary.complete, false, "it didn't read on");
  assert.ok(r.waitMs >= 30000 && r.waitMs <= 31000, `waitMs ${r.waitMs}`);
  assert.equal(net.calls.slice(before).filter((u) => u.includes("dlmm")).length, 0, "no DLMM request while the room is low");
});

test("a time range's summary is that range's positions only, complete once countAll has read the range", async () => {
  const { page } = walletBackground();
  const from = T - 12000;
  const filter = { status: "closed", from };
  let r = await page(1, filter);
  for (let round = 0; !r.summary.complete; round++) {
    assert.ok(round < 30, "each countAll round reads on, so it ends");
    r = await page(1, filter, { countAll: true });
  }
  const inRange = ALL.filter(([a, key]) => key >= from && !["dlmm-open", "damm-open"].includes(a));
  assert.equal(r.summary.count, inRange.length);
  assert.equal(r.summary.exact, undefined, "a time range never uses the all-time totals");
  const pnlOf = (a) => (a.startsWith("damm") ? 2 : a.endsWith("-1") ? -1 : 1);
  assert.equal(r.summary.pnlUsd, inRange.reduce((sum, [a]) => sum + pnlOf(a), 0));
  assert.equal(r.summary.winsUsd, inRange.filter(([a]) => pnlOf(a) > 0).length);
});

test("a narrower time range after a counted one reuses the closed pools already read", async () => {
  const { page, net } = walletBackground();
  const count = async (filter) => {
    let r = await page(1, filter);
    for (let round = 0; !r.summary.complete; round++) {
      assert.ok(round < 30, "ends");
      r = await page(1, filter, { countAll: true });
    }
    return r;
  };
  await count({ status: "closed", from: T - 120000 });
  const before = net.calls.length;
  const r = await count({ status: "closed", from: T - 30000 });
  assert.equal(net.calls.slice(before).filter((u) => u.includes("/pnl?") && u.includes("status=closed")).length, 0, "no closed pool is asked for again");
  assert.equal(r.summary.count, ALL.filter(([a, key]) => key >= T - 30000 && !["dlmm-open", "damm-open"].includes(a)).length);
});

test("a closed pool that closed another position since is read again", async () => {
  const { page, net } = walletBackground();
  const filter = { status: "closed", from: T - 120000 };
  await page(1, filter);
  const pnlCalls = (from, pool) => net.calls.slice(from).filter((u) => u.includes(`/positions/${pool}/pnl?`) && u.includes("status=closed")).length;
  const before = net.calls.length;
  assert.equal(pnlCalls(0, closedPool(1)), 1, "page 1 read pool 1");
  const pool = CLOSED_POOLS[0];
  const was = pool.lastClosedAt;
  pool.lastClosedAt = was + 1; // the list now says the pool closed another position
  try {
    await page(1, filter, { fresh: true });
  } finally {
    pool.lastClosedAt = was;
  }
  assert.equal(pnlCalls(before, pool.pool), 1, "the pool whose lastClosedAt moved is read again");
  assert.equal(pnlCalls(before, closedPool(1)), 0, "an unchanged pool comes from what was kept, even after Refresh");
});

test("the positions carry what the view shows", async () => {
  const { page } = walletBackground();
  const r = await page(1);
  const open = r.positions.find((p) => p.address === "dlmm-open");
  assert.equal(open.status, "open");
  assert.equal(open.inRange, true);
  assert.equal(open.feesUsd, 2.75, "claimed + unclaimed fees, farm rewards left out");
  assert.equal(open.valueUsd, 50);
  assert.equal(open.holdSec, 100);
  assert.equal(open.base.symbol, "TKN");
  assert.deepEqual([open.minPrice, open.maxPrice, open.lowerBinId, open.upperBinId, open.activePrice], [1, 1.1, -10, 9, 1.05]);
  assert.deepEqual([open.depositSol, open.withdrawSol, open.valueSol, open.pnlSol, open.pnlSolPct], [1, 0.95, 0.5, -0.01, -0.4]);
  assert.ok(Math.abs(open.feesSol - 0.0275) < 1e-9, "claimed + unclaimed fees in SOL");
  assert.equal(open.pnlUsd > 0 && open.pnlSol < 0, true, "USD and SOL PnL can differ in sign");
  assert.equal(open.binStep, 80);
  assert.match(open.meteoraUrl, new RegExp(`^https://app\\.meteora\\.ag/dlmm/${OPEN_POOL}`));
  const damm = r.positions.find((p) => p.address === "damm-open");
  assert.deepEqual([damm.type, damm.name, damm.valueUsd, damm.feesUsd, damm.pnlUsd, damm.depositUsd], ["DAMM v2", "TKN / SOL", 100, 3, 3, 100]);
  assert.deepEqual([damm.pnlSol, damm.depositSol, damm.minPrice], [0.02, 1, null], "DAMM v2: SOL amounts from amount_*_sol");
  assert.ok(Math.abs(damm.feesSol - 0.03) < 1e-9 && Math.abs(damm.valueSol - 1) < 1e-9, "claimed + unclaimed fees, value, in SOL");
  const all = await readAll(page);
  assert.ok(all.includes("damm-0"));
  const closedPage = await page(1, { status: "closed" });
  const closed = closedPage.positions.find((p) => p.address === "damm-0");
  assert.deepEqual([closed.status, closed.pnlUsd, closed.withdrawUsd, closed.holdSec, closed.inRange], ["closed", 2, 95, 700, null]);
  const dlmmClosed = closedPage.positions.find((p) => p.type === "DLMM");
  assert.deepEqual([dlmmClosed.activePrice, dlmmClosed.valueSol, dlmmClosed.baseFeePct, dlmmClosed.binStep], [null, null, 1, 100]);
});

test("later pages continue in order, and a page already loaded costs no request", async () => {
  const { page, net } = walletBackground();
  const all = expectedOrder();
  const seen = [];
  for (let n = 1; ; n++) {
    const r = await page(n);
    seen.push(...Array.from(r.positions, (p) => p.address));
    if (!r.hasMore) break;
    assert.ok(n < 20, "ends");
  }
  assert.deepEqual(seen, all);
  const before = net.calls.length;
  const again = await page(1);
  assert.deepEqual(addrs(again), all.slice(0, PER));
  assert.equal(net.calls.length, before, "no request for a page already loaded");
  const last = Math.ceil(all.length / PER);
  const past = await page(last + 1);
  assert.deepEqual([past.positions.length, past.hasMore], [0, false]);
  assert.equal(past.lastPage, last, "once everything is read, the last page is known");
});

test("a page cut short by the request budget says so, and asking again completes it", async () => {
  const { bg, page } = walletBackground();
  bg.WALLET_LP_REQUESTS_PER_REPLY = 1;
  const all = expectedOrder();
  let cutShort = 0;
  for (let n = 1; n <= Math.ceil(all.length / PER); n++) {
    let r = await page(n);
    for (let round = 0; !r.settled; round++) {
      cutShort++;
      assert.ok(round < 30, "each reply reads on, so it ends");
      r = await page(n);
    }
    // A settled page is final: what a complete read shows on that page
    assert.deepEqual(addrs(r), all.slice((n - 1) * PER, n * PER), `page ${n}`);
  }
  assert.ok(cutShort > 0, "the budget did cut a reply short");
});

test("reading on after a failure continues the scan instead of starting it over", async () => {
  const { bg, page } = walletBackground({ failDamm: true });
  bg.WALLET_LP_REQUESTS_PER_REPLY = 1;
  let r = await page(1);
  for (let round = 0; !r.settled; round++) {
    assert.ok(round < 30, "each reply reads on, so it ends");
    r = await page(1, {}, { readOn: true });
  }
  assert.deepEqual(Array.from(r.failed), ["DAMM v2"]);
  assert.deepEqual(addrs(r), expectedOrder(ALL.filter(([a]) => !a.startsWith("damm"))).slice(0, PER));
});

test("a filtered history knows its pages from page 1", async () => {
  const { page } = walletBackground();
  const r = await page(1, { status: "open" });
  assert.deepEqual([r.pagesKnown, r.lastPage, r.hasMore], [1, 1, false]);
});

test("hidden tokens are left out by symbol, mint or pool, and their pools aren't read", async () => {
  const { page, net } = walletBackground();
  const all = expectedOrder();
  const noBonk = expectedOrder(ALL.filter((r) => r[2] !== "BONK"));
  const read = async (filter) => {
    const out = [];
    for (let n = 1; n < 10; n++) {
      const r = await page(n, filter);
      out.push(...addrs(r));
      if (!r.hasMore) break;
    }
    return out;
  };
  assert.deepEqual(await read({ exclude: ["bonk"] }), noBonk);
  assert.ok(!net.calls.some((u) => u.includes(`/positions/${closedPool(2)}/`)), "the hidden pool is never read");
  assert.deepEqual(await read({ exclude: [BONK] }), noBonk, "by mint");
  assert.deepEqual(await read({ exclude: [closedPool(2)] }), noBonk, "by pool address");
  // A quote token never hides a pool it's the quote of: SOL hides SOL / USDC only
  assert.deepEqual(await read({ exclude: ["SOL"] }), expectedOrder(ALL.filter((r) => r[2] !== "SOL")));
  assert.equal(all.length - noBonk.length, 3);
  // Search and hide together: nothing left when the searched token is hidden
  const both = await page(1, { token: "bonk", exclude: ["bonk"] });
  assert.deepEqual([both.positions.length, both.hasMore], [0, false]);
});

test("the token filter matches the base token only, by symbol or mint", async () => {
  const { page } = walletBackground();
  const bonk = await page(1, { token: "bonk" });
  assert.deepEqual(addrs(bonk), ["dlmm-2-0", "dlmm-2-1", "dlmm-2-2"]);
  const byMint = await page(1, { token: BONK });
  assert.deepEqual(addrs(byMint), ["dlmm-2-0", "dlmm-2-1", "dlmm-2-2"]);
  // SOL is the base of SOL / USDC only, never of TKN / SOL
  const sol = await page(1, { token: "SOL" });
  assert.deepEqual(addrs(sol), ["dlmm-5-0", "dlmm-5-1", "dlmm-5-2"]);
  const usdc = await page(1, { token: "USDC" });
  assert.deepEqual([usdc.positions.length, usdc.hasMore], [0, false]);
});

test("the time filter keeps an open position opened in the range and a closed one closed in it", async () => {
  const { page } = walletBackground();
  const from = T - 12000;
  const to = T - 4000;
  const expected = expectedOrder(ALL.filter(([, key]) => key >= from && key <= to));
  assert.deepEqual(await readAll(page, { from, to }), expected);
  // Open positions: by the time they were opened (both open ones are newer than `to`)
  assert.deepEqual(await readAll(page, { status: "open", from, to }), []);
  assert.deepEqual(await readAll(page, { status: "open", from: T - 75 }), ["damm-open"]);
});

test("a token search stops after the scan cap and says so", async () => {
  const { bg, page } = walletBackground();
  bg.WALLET_LP_SCAN_PAGES = 1;
  const r = await page(1, { token: "WIF" }); // WIF's pool is on the second page of the pool list
  assert.deepEqual([r.positions.length, r.scanCapped], [0, true]);
});

test("every open DAMM v2 position is read, page by page, and a cut list says so", async () => {
  const extraDammOpen = Array.from({ length: 6 }, (_, k) => dammRow(`damm-open-${k}`, { createdAt: T - 60 - k }));
  const { page } = walletBackground({ extraDammOpen });
  const r = await page(1, { status: "open" });
  const all = await readAll(page, { status: "open" });
  assert.deepEqual(all.filter((a) => a.startsWith("damm")).sort(), ["damm-open", ...extraDammOpen.map((row) => row.position_address)].sort());
  assert.equal(r.summary.count, 8, "the summary counts every open position, not just page 1");
  assert.equal(r.scanCapped, false);
  const capped = walletBackground({ extraDammOpen });
  capped.bg.WALLET_LP_SCAN_PAGES = 1;
  assert.equal((await capped.page(1, { status: "open" })).scanCapped, true);
});

test("more open DLMM pools than are read is a cut list too", async () => {
  const { page } = walletBackground({ manyOpenPools: true });
  assert.equal((await page(1, { status: "open" })).scanCapped, true);
  assert.equal((await walletBackground().page(1, { status: "open" })).scanCapped, false);
});

test("a search keeps the pool-list pages that arrived when another one fails", async () => {
  // 2 pools per page: [open, 0] [1, 2] [3, 4] [5]. Page 4 fails; TKN's pools 1 and 3 are on pages 2 and 3.
  const { page } = walletBackground({ poolListPageSize: 2, failPoolListPage: 4 });
  const seen = [];
  let r;
  for (let n = 1; n < 10; n++) {
    r = await page(n, { token: "tkn" });
    seen.push(...addrs(r));
    if (!r.hasMore) break;
  }
  for (const a of ["dlmm-1-0", "dlmm-3-0"]) assert.ok(seen.includes(a), `${a} is shown`);
  assert.ok(Array.from(r.failed).includes("DLMM"), "the missing page is reported");
});

test("a failed source is named and the other one still shows; both failing is an error", async () => {
  const partial = await walletBackground({ failDamm: true }).page(1);
  assert.equal(partial.success, true);
  assert.deepEqual([...partial.failed], ["DAMM v2"]);
  assert.ok(partial.positions.length > 0 && partial.positions.every((p) => p.type === "DLMM"));
  const closed = await walletBackground({ failDamm: true }).page(1, { status: "closed" });
  assert.equal(closed.summary.exact, undefined, "the all-time totals need both sources");
  const none = await walletBackground({ failAll: true }).page(1);
  assert.equal(none.success, false);
});

test("Refresh (fresh) asks the APIs again", async () => {
  const { page, net } = walletBackground();
  await page(1);
  const before = net.calls.length;
  await page(1, {}, { fresh: true });
  assert.ok(net.calls.length > before);
});

test("the router answers FETCH_WALLET_LP and rejects a bad request", async () => {
  const net = walletFetch();
  let listener;
  const extApi = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } }, getManifest: () => ({ content_scripts: [{ js: [] }] }) },
    action: { onClicked: { addListener() {} } },
    alarms: { get: async () => ({}), create() {}, onAlarm: { addListener() {} } },
    storage: { local: { get: async () => ({}), set: async () => {}, remove: async () => {} }, session: { get: async () => ({}), set: async () => {} },
      sync: { get: async () => ({}), remove: async () => {} }, onChanged: { addListener() {} } },
    tabs: { query: async () => [], sendMessage: async () => {} },
  };
  const M2 = loadBackground({ fetch: net.fetch, extApi, router: true, now: () => T * 1000 });
  const ask = (msg) => new Promise((resolve) => { if (!listener(msg, {}, resolve)) resolve(undefined); });
  const bad = await ask({ type: M2.MSG.FETCH_WALLET_LP, wallet: "x" });
  assert.equal(bad.success, false);
  const good = await ask({ type: M2.MSG.FETCH_WALLET_LP, wallet: WALLET, page: 1, filter: {} });
  assert.equal(good.success, true);
  assert.equal(good.positions.length, PER);
});

test("the status filter: Closed never reads the open pools, Open shows open positions only", async () => {
  const closed = walletBackground();
  const r = await closed.page(1, { status: "closed" });
  assert.ok(r.positions.length > 0 && Array.from(r.positions).every((p) => p.status === "closed"));
  // Only the all-time summary reads the open totals (page 1 of each list); no open pool's positions are read
  assert.ok(!closed.net.calls.some((u) => u.includes("status=open") || /portfolio\/open\?.*page=2/.test(u)), "no open-pool positions read");
  const open = await walletBackground().page(1, { status: "open" });
  assert.deepEqual(addrs(open), ["damm-open", "dlmm-open"]);
  assert.equal(open.hasMore, false);
});

test("an address in the search can be a pool: then only that pool is read", async () => {
  const { page, net } = walletBackground();
  const r = await page(1, { token: closedPool(2) });
  assert.deepEqual(addrs(r), ["dlmm-2-0", "dlmm-2-1", "dlmm-2-2"]);
  assert.ok(!net.calls.some((u) => /\/portfolio\?/.test(u)), "the pool list isn't scanned");
});

test("a DAMM v2 pool with only closed positions is found as a pool too", async () => {
  const pool = key(91);
  const row = { ...dammRow("damm-closed-only", { createdAt: T - 90000, closedAt: T - 80000 }), pool_address: pool };
  const { page, net } = walletBackground({ extraDammClosed: [row] });
  const r = await page(1, { token: pool });
  assert.deepEqual(addrs(r), ["damm-closed-only"]);
  assert.ok(!net.calls.some((u) => /\/portfolio\?/.test(u)), "the pool list isn't scanned");
  assert.ok(!net.calls.some((u) => u.includes(`token_mint=${pool}`)), "the pool isn't sent as a token mint");
});

test("page 1 reports how many open pools it has read", async () => {
  const { bg } = walletBackground();
  const seen = [];
  const req = bg.parseWalletLpRequest({ wallet: WALLET, page: 1, filter: {} });
  await bg.walletLpHistory({ ...req, onProgress: (p) => seen.push(`${p.done}/${p.total}`) });
  assert.deepEqual(seen, ["0/1", "1/1"]);
});

/* ── Strategies ────────────────────────────────────────────────── */

const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const POSITION = key(70);

const base58 = (bytes) => M.solana.base58Encode(bytes);

// Little-endian writer for instruction data
function writer() {
  const bytes = [];
  const int = (v, n) => { let x = BigInt.asUintN(n * 8, BigInt(v)); for (let i = 0; i < n; i++) { bytes.push(Number(x & 0xffn)); x >>= 8n; } };
  return { bytes, u8: (v) => int(v, 1), u16: (v) => int(v, 2), u32: (v) => int(v, 4), i32: (v) => int(v, 4), u64: (v) => int(v, 8), raw: (list) => bytes.push(...list) };
}

// rebalance_liquidity with one removal and `adds` [{ minD, maxD, x0, y0, dx, dy, favorX }] (signed values)
function rebalanceData(adds) {
  const w = writer();
  w.raw([92, 4, 176, 193, 119, 185, 83, 9]);
  w.i32(-500); w.u16(10); w.u8(1); w.u8(0);
  for (let i = 0; i < 4; i++) w.u64(1000);
  w.u8(0); w.raw(new Array(31).fill(0));
  w.u32(1); w.u8(1); w.i32(-510); w.u8(0); w.u16(10000); w.raw(new Array(16).fill(0));
  w.u32(adds.length);
  for (const a of adds) {
    const flag = (a.x0 < 0 ? 1 : 0) | (a.y0 < 0 ? 2 : 0) | (a.dx < 0 ? 4 : 0) | (a.dy < 0 ? 8 : 0);
    w.i32(a.minD); w.i32(a.maxD);
    for (const v of [a.x0, a.y0, a.dx, a.dy]) w.u64(Math.abs(v));
    w.u8(flag); w.u8(a.favorX ? 1 : 0); w.raw(new Array(16).fill(0));
  }
  return Uint8Array.from(w.bytes);
}

function byStrategyData(type, amountX, amountY) {
  const w = writer();
  w.raw([7, 3, 150, 127, 148, 40, 61, 200]);
  w.u64(amountX); w.u64(amountY); w.i32(100); w.i32(5); w.i32(90); w.i32(110); w.u8(type); w.raw(new Array(64).fill(0));
  return Uint8Array.from(w.bytes);
}

const shapes = (list) => Array.from(list, (s) => `${s.shape}:${s.side}`);

test("decodeDlmmAdd reads the shape of each side of a rebalance", () => {
  const { bg } = walletBackground();
  // Spot: flat on both sides; Curve: the bid side falls to 0 at its far end; Bid-Ask: grows away from the price
  assert.deepEqual(shapes(bg.decodeDlmmAdd(rebalanceData([{ minD: -10, maxD: 10, x0: 50, y0: 50, dx: 0, dy: 0 }]))), ["Spot:y", "Spot:x"]);
  assert.deepEqual(shapes(bg.decodeDlmmAdd(rebalanceData([{ minD: -10, maxD: 0, x0: 0, y0: 100, dx: 0, dy: -10 }]))), ["Curve:y"]);
  assert.deepEqual(shapes(bg.decodeDlmmAdd(rebalanceData([{ minD: 1, maxD: 20, x0: 0, y0: 0, dx: 5, dy: 0 }]))), ["Bid-Ask:x"]);
  // Two adds in one rebalance: Spot on the bid side, Bid-Ask on the ask side
  assert.deepEqual(shapes(bg.decodeDlmmAdd(rebalanceData([
    { minD: -10, maxD: 0, x0: 0, y0: 30, dx: 0, dy: 0 },
    { minD: 1, maxD: 10, x0: 1, y0: 0, dx: 4, dy: 0 },
  ]))), ["Spot:y", "Bid-Ask:x"]);
  assert.deepEqual(Array.from(bg.decodeDlmmAdd(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]))), [], "another instruction");
  assert.throws(() => bg.decodeDlmmAdd(rebalanceData([{ minD: -1, maxD: 1, x0: 1, y0: 1, dx: 0, dy: 0 }]).subarray(0, 60)), /too short/);
});

test("decodeDlmmAdd reads add_liquidity_by_strategy's StrategyType (one-sided, balanced, imbalanced)", () => {
  const { bg } = walletBackground();
  assert.deepEqual(shapes(bg.decodeDlmmAdd(byStrategyData(3, 10, 10))), ["Spot:both"]);   // SpotBalanced
  assert.deepEqual(shapes(bg.decodeDlmmAdd(byStrategyData(7, 10, 10))), ["Curve:both"]);  // CurveImBalanced
  assert.deepEqual(shapes(bg.decodeDlmmAdd(byStrategyData(2, 0, 10))), ["Bid-Ask:y"]);   // BidAskOneSide, SOL only
});

test("decodeDlmmAdd keeps the active bin each add was signed for (the entry price)", () => {
  const { bg } = walletBackground();
  assert.deepEqual(Array.from(bg.decodeDlmmAdd(byStrategyData(3, 10, 10)), (s) => s.activeId), [100]);
  assert.deepEqual(Array.from(bg.decodeDlmmAdd(rebalanceData([{ minD: -10, maxD: 10, x0: 50, y0: 50, dx: 0, dy: 0 }])), (s) => s.activeId), [-500, -500]);
});

test("combineShapes weights each shape by the USD it deposited, and names a mix", () => {
  const { bg } = walletBackground();
  const r = bg.combineShapes([
    { shapes: [{ shape: "Spot", side: "y" }], usdX: 0, usdY: 600 },
    { shapes: [{ shape: "Bid-Ask", side: "x" }, { shape: "Bid-Ask", side: "y" }], usdX: 200, usdY: 200 },
    { shapes: [], usdX: 50, usdY: 50 }, // a transaction that couldn't be read
  ]);
  assert.equal(r.label, "Spot + Bid-Ask");
  assert.deepEqual(Array.from(r.mix, (m) => `${m.shape} ${m.pct}`), ["Spot 60", "Bid-Ask 40"]);
  assert.deepEqual([r.adds, r.read], [3, 2]);
  // A shape below 10% isn't named
  const small = bg.combineShapes([{ shapes: [{ shape: "Curve", side: "y" }], usdX: 0, usdY: 950 }, { shapes: [{ shape: "Spot", side: "x" }], usdX: 50, usdY: 0 }]);
  assert.equal(small.label, "Curve");
  assert.equal(bg.combineShapes([{ shapes: [], usdX: 1, usdY: 1 }]), null);
});

test("shapesInTransaction reads DLMM instructions for that position only, also inner ones", () => {
  const { bg } = walletBackground();
  const ix = (data, accounts = [POSITION]) => ({ programId: DLMM_PROGRAM, accounts, data: base58(data) });
  const tx = {
    transaction: { message: { instructions: [
      { programId: "ComputeBudget111111111111111111111111111111", accounts: [], data: "3" },
      ix(rebalanceData([{ minD: -5, maxD: 0, x0: 0, y0: 10, dx: 0, dy: 0 }]), [key(71)]), // another position
    ] } },
    meta: { innerInstructions: [{ index: 1, instructions: [ix(byStrategyData(5, 10, 10))] }] }, // BidAskBalanced via a bot
  };
  assert.deepEqual(shapes(bg.shapesInTransaction(tx, POSITION)), ["Bid-Ask:both"]);
});

test("lpStrategies reads a position's add transactions once, and keeps a closed position's result", async () => {
  const sigs = ["sigA", "sigB"];
  const txs = {
    sigA: rebalanceData([{ minD: -10, maxD: 0, x0: 0, y0: 50, dx: 0, dy: 0 }]),          // Spot, $300
    sigB: rebalanceData([{ minD: -10, maxD: 0, x0: 0, y0: 1, dx: 0, dy: 10 }]),         // Bid-Ask, $100
  };
  // Most DLMM transactions are version 1 now (SIMD-0385)
  const versions = { sigA: 0, sigB: 1 };
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push(url);
    const ok = (json) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => structuredClone(json) });
    if (url.includes("/historical")) {
      return ok({ events: [
        { eventType: "add", signature: "sigA", amountXUsd: "0", amountYUsd: "300" },
        { eventType: "add", signature: "sigB", amountXUsd: "0", amountYUsd: "100" },
      ] });
    }
    if (url.includes("solana-rpc")) {
      const body = JSON.parse(init.body);
      const sig = body.params[0];
      // Like the real RPC: a transaction newer than maxSupportedTransactionVersion is an error (HTTP 200)
      if (versions[sig] > (body.params[1]?.maxSupportedTransactionVersion ?? -1)) {
        return ok({ jsonrpc: "2.0", id: 1, error: { code: -32015, message: `Transaction version (${versions[sig]}) is not supported by the requesting client` } });
      }
      return ok({ jsonrpc: "2.0", id: 1, result: { version: versions[sig], transaction: { message: { instructions: [{ programId: DLMM_PROGRAM, accounts: [POSITION], data: base58(txs[sig]) }] } }, meta: {} } });
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  const bg = loadBackground({ fetch, now: () => T * 1000 }).bg;
  const res = await bg.lpStrategies([{ address: POSITION, closed: true }]);
  const s = res[POSITION];
  assert.equal(s.label, "Spot + Bid-Ask");
  assert.deepEqual(Array.from(s.mix, (m) => `${m.shape} ${m.pct}`), ["Spot 75", "Bid-Ask 25"]);
  assert.equal(s.entryBin, -500, "the active bin of the oldest add (events are newest first)");
  assert.equal(calls.filter((u) => u.includes("solana-rpc")).length, sigs.length);
  const before = calls.length;
  await bg.lpStrategies([{ address: POSITION, closed: true }]);
  assert.equal(calls.length, before, "a closed position's strategy is kept");
});

test("lpStrategies marks a result with a failed transaction read as retry and doesn't keep it", async () => {
  let rpcUp = false;
  let rpcCalls = 0;
  const fetch = async (url) => {
    const ok = (json) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => structuredClone(json) });
    if (url.includes("/historical")) {
      return ok({ events: [{ eventType: "add", signature: "sigA", amountXUsd: "0", amountYUsd: "300" }] });
    }
    if (url.includes("solana") || url.includes("rpc")) {
      rpcCalls++;
      if (!rpcUp) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({}) };
      const data = rebalanceData([{ minD: -10, maxD: 0, x0: 0, y0: 50, dx: 0, dy: 0 }]);
      return ok({ jsonrpc: "2.0", id: 1, result: { transaction: { message: { instructions: [{ programId: DLMM_PROGRAM, accounts: [POSITION], data: base58(data) }] } }, meta: {} } });
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  const bg = loadBackground({ fetch, now: () => T * 1000 }).bg;
  const first = (await bg.lpStrategies([{ address: POSITION, closed: false }]))[POSITION];
  assert.equal(first.retry, true, "the add couldn't be read");
  assert.equal(first.label, null);
  assert.equal(first.entryBin, null);
  rpcUp = true;
  const before = rpcCalls;
  const second = (await bg.lpStrategies([{ address: POSITION, closed: false }]))[POSITION];
  assert.ok(rpcCalls > before, "a retry result isn't served from the cache");
  assert.equal(second.retry, false);
  assert.equal(second.label, "Spot");
  assert.equal(second.entryBin, -500);
});

test("lpRangeFrom: the range below and above a price, null without the range", () => {
  // M: the pages loaded at the top of this file
  const r = M.lpRangeFrom({ minPrice: 0.9, maxPrice: 1.2 }, 1);
  assert.equal(Math.round(r.downPct), -10);
  assert.equal(Math.round(r.upPct), 20);
  assert.equal(M.lpRangeFrom({ minPrice: null, maxPrice: 1.2 }, 1), null);
  assert.equal(M.lpRangeFrom({ minPrice: 0.9, maxPrice: 1.2 }, null), null);
});

test("lpEntryBinFromDeposits: the price paid for X in Y, snapped to a bin", () => {
  // KLED / USDC, bin step 50: 1000 KLED worth $8.84 deposited, range 0.0088426 -> 0.0124749
  const kled = { minPrice: 0.008842558100836067, lowerBinId: -2333, binStep: 50 };
  const deposits = { tokenX: { amount: "999.999999964", usd: "8.84001303011422", amountSol: "0.1213" }, tokenY: { amount: "0", usd: "0", amountSol: "0" } };
  const bin = M.lpEntryBinFromDeposits(kled, deposits, M.MINTS.USDC);
  assert.equal(bin, -2333, "a token-only deposit starts at the range's low end");
  const r = M.lpRangeFromEntry({ ...kled, maxPrice: 0.012474874443930629 }, bin);
  assert.equal(Math.round(r.downPct * 10) / 10, 0);
  assert.equal(Math.round(r.upPct), 41);
  // SOL quote: the SOL value per X token, here 0.001 SOL with min 0.001 at bin 0, bin step 100
  const sol = { minPrice: 0.001, lowerBinId: 0, binStep: 100 };
  const xOnly = { tokenX: { amount: "1000", usd: "150", amountSol: "1.0201" }, tokenY: { amount: "0" } };
  assert.equal(M.lpEntryBinFromDeposits(sol, xOnly, M.MINTS.WSOL), 2, "1.0201e-3 = 0.001 * 1.01^2");
  // Unknown quote with no Y deposited: Y's price is unknown
  assert.equal(M.lpEntryBinFromDeposits(sol, xOnly, "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"), null);
  // Only Y deposited: no X price
  assert.equal(M.lpEntryBinFromDeposits(sol, { tokenX: { amount: "0" }, tokenY: { amount: "5", amountSol: "5" } }, M.MINTS.WSOL), null);
});

test("priceAtFromCandles: the price at an opening from 5-minute candles", () => {
  const bg = loadBackground({}).bg;
  // A copy in this realm (the background runs in its own vm context)
  const at = (...args) => { const r = bg.priceAtFromCandles(...args); return r && { ...r }; };
  const c = (timestamp, open, close, low = Math.min(open, close), high = Math.max(open, close)) => ({ timestamp, open, close, low, high });
  // Nothing traded in the candle holding the opening: the close before it, exact
  assert.deepEqual(at([c(0, 1, 1.01), c(600, 2, 2)], 400, 50), { price: 1.01, exact: true });
  // A flat candle (within half a bin) holds it: its close, exact
  assert.deepEqual(at([c(300, 1.0, 1.001)], 400, 50), { price: 1.001, exact: true });
  // The price moved in that candle: its open, not exact
  assert.deepEqual(at([c(300, 1.0, 1.1)], 400, 50), { price: 1.0, exact: false });
  // No candle at or before it
  assert.equal(bg.priceAtFromCandles([c(600, 1, 1)], 400, 50), null);
  assert.equal(bg.priceAtFromCandles(null, 400, 50), null);
});

test("lpBinOfPrice: the nearest bin to a price", () => {
  const range = { minPrice: 0.001, lowerBinId: 10, binStep: 100 };
  assert.equal(M.lpBinOfPrice(range, 0.001 * 1.01 ** 3), 13);
  assert.equal(M.lpBinOfPrice(range, 0.001 / 1.01), 9, "above the range's top or below its bottom is fine");
  assert.equal(M.lpBinOfPrice(range, 0), null);
});

test("empty open positions ($0 left) are left out and counted, unless the filter shows them", async () => {
  const empty = (address, createdAt) => {
    const row = dammRow(address, { createdAt });
    row.current_position = { current_deposits: { amount_x_usd: 0, amount_y_usd: 0 }, unclaimed_fees: { amount_x_usd: 0, amount_y_usd: 0 } };
    return row;
  };
  const { bg, page } = walletBackground({ extraDammOpen: [empty("damm-empty-1", T - 10), empty("damm-empty-2", T - 20)] });
  assert.equal(bg.isEmptyLp({ status: "open", valueUsd: 0.004 }), true);
  assert.equal(bg.isEmptyLp({ status: "open", valueUsd: null }), false, "an unknown value isn't empty");
  assert.equal(bg.isEmptyLp({ status: "closed", valueUsd: 0 }), false);

  const hidden = await page(1, { status: "open" });
  assert.deepEqual(addrs(hidden), ["damm-open", "dlmm-open"]);
  assert.equal(hidden.summary.emptyHidden, 2);
  assert.equal(hidden.summary.count, 2);

  const shown = await page(1, { status: "open", showEmpty: true });
  assert.deepEqual(addrs(shown), ["damm-empty-1", "damm-empty-2", "damm-open", "dlmm-open"]);
  assert.equal(shown.summary.emptyHidden, 0);
  assert.equal(shown.summary.count, 4);
});

/* ── Typed dates in the custom range ───────────────────────────── */

test("parseWalletDay reads a typed day, day first or ISO, and refuses days that don't exist", () => {
  const now = new Date(2026, 10, 20);
  const cases = [
    ["15.11.2026", "2026-11-15"], ["1.2.2026", "2026-02-01"], ["15/11/2026", "2026-11-15"], ["15-11-26", "2026-11-15"],
    ["15.11", "2026-11-15"], ["15.11.", "2026-11-15"], ["15112026", "2026-11-15"], ["2026-11-15", "2026-11-15"], [" 3.1.2025 ", "2025-01-03"],
    ["", ""], ["   ", ""],
    ["31.02.2026", null], ["29.02.2025", null], ["0.1.2026", null], ["1.13.2026", null], ["yesterday", null], ["15.11.2026x", null], ["<b>", null],
  ];
  for (const [text, want] of cases) assert.equal(M.parseWalletDay(text, now), want, text);
  assert.equal(M.parseWalletDay("29.02.2028", now), "2028-02-29");
  assert.equal(M.walletDayText("2026-02-01"), "01.02.2026");
  assert.equal(M.walletDayText(""), "");
});

test("combineShapes: single-sided add with $0 on the unused side is not diluted by a phantom $1 weight", () => {
  const bg = loadBackground({}).bg;
  // Two-sided shape entry where X had $0 and Y had $1000: only Y's shape should get weight
  const result = bg.combineShapes([
    { shapes: [{ shape: "Spot", side: "x" }, { shape: "Bid-Ask", side: "y" }], usdX: 0, usdY: 1000 },
  ]);
  assert.equal(result.label, "Bid-Ask");
  assert.deepEqual(structuredClone(result.mix), [{ shape: "Bid-Ask", pct: 100 }]);
});

test("searching by a DLMM pool address populates baseFeePct and skips unnecessary DAMM pool detail fetch", async () => {
  const { page, net } = walletBackground();
  const dlmmPool = key(10);
  const res = await page(1, { status: "open", token: dlmmPool });
  assert.equal(res.positions.length, 1);
  assert.equal(res.positions[0].pool, dlmmPool);
  assert.equal(res.positions[0].baseFeePct, 0.2);
  const dammPoolCalls = net.calls.filter((u) => u.includes(`damm-v2.datapi.meteora.ag/pools/${dlmmPool}`));
  assert.equal(dammPoolCalls.length, 0, "DAMM pool detail should not be fetched when DAMM has 0 positions in this pool");
});

test("DAMM-only closed positions without SOL PnL report winsSol: null instead of 0 won in SOL", async () => {
  const dammPool = key(99);
  const noSolRow = {
    ...dammRow("damm-no-sol", { createdAt: T - 900, closedAt: T - 300 }),
    pool_address: dammPool,
    pnl_sol: null,
  };
  const { page } = walletBackground({ extraDammClosed: [noSolRow] });
  const res = await page(1, { status: "closed", token: dammPool });
  assert.equal(res.positions.length, 1);
  assert.equal(res.summary.pnlSol, null);
  assert.equal(res.summary.winsSol, null);
  assert.equal(res.summary.winsUsd, 1);
});

test("cached closed pools cost 0 requests and do not burn the per-reply budget", async () => {
  const { bg, page } = walletBackground();
  // Warm closedPools cache with a broad range
  let r = await page(1, { status: "closed", from: T - 120000 }, { countAll: true });
  while (!r.summary.complete) r = await page(1, { status: "closed", from: T - 120000 }, { countAll: true });

  // Tight budget (2 requests): a new narrower range must still finish reading all cached closed pools
  // without stalling on 0-request cache hits (which `|| 1` used to charge as 1 request each)
  bg.WALLET_LP_SUMMARY_REQUESTS = 4;
  const narrowed = await page(1, { status: "closed", from: T - 30000 }, { countAll: true });
  assert.equal(narrowed.summary.complete, true, "cached pools should not consume the request budget");
});

/* ── Shared WalletView model & EVM (Delta / Uniswap) Wallet Adapter ── */

const EVM_WALLET = "0x23805c96b6a53073c28528f2bd41f9668a22cafe";
const EVM_TOKEN_A = "0x1111111111111111111111111111111111111111";
const WETH_BASE = "0x4200000000000000000000000000000000000006";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const V3_POOL = "0x5555555555555555555555555555555555555555";

const w256 = (n) => BigInt(n).toString(16).padStart(64, "0");
const wAddr = (a) => a.replace(/^0x/i, "").toLowerCase().padStart(64, "0");
const wInt24 = (n) => (n < 0 ? (1n << 256n) + BigInt(n) : BigInt(n)).toString(16).padStart(64, "0");

function encodeMcResults(items) {
  const n = items.length;
  const tuples = items.map(({ success, data }) => {
    const raw = data.replace(/^0x/, "");
    const byteLen = raw.length / 2;
    const padded = raw.padEnd(Math.ceil(raw.length / 64) * 64, "0");
    return w256(success ? 1 : 0) + w256(64) + w256(byteLen) + padded;
  });
  let off = n * 32;
  const offsets = [];
  for (const t of tuples) {
    offsets.push(w256(off));
    off += t.length / 2;
  }
  return "0x" + w256(32) + w256(n) + offsets.join("") + tuples.join("");
}

const E = loadMetAgent([
  "src/shared/evm.js",
  "src/shared/chains.js",
  "src/shared/wallet-model.js",
  "src/config.js",
  "src/formatters.js",
  "src/url.js",
  "src/cards/wallet.js",
]);

test("Solana walletLpHistory emits canonical shared WalletView model with 1-year coverage", async () => {
  const { page } = walletBackground();
  const r = await page(1, { status: "open" });
  assert.ok(r.walletView, "reply carries shared walletView");
  assert.equal(r.walletView.chain, "solana");
  assert.equal(r.walletView.address, WALLET);
  assert.equal(r.walletView.positions.length, 2);
  assert.equal(r.walletView.coverage.label, "1 year");
  assert.match(r.walletView.coverage.text, /1 year/);
  const dlmm = r.walletView.positions.find((p) => p.type === "DLMM");
  assert.equal(dlmm.venue, "meteora");
  assert.equal(dlmm.chain, "solana");
  assert.equal(dlmm.tokens.base.symbol, "TKN");
  assert.equal(dlmm.value.usd, 50);
  assert.equal(dlmm.pnl.usd, 1);
  assert.equal(dlmm.range.kind, "bins");
  assert.equal(dlmm.range.binStep, 80);
  assert.ok(dlmm.poolUrl.includes("referral_code=9AY32DUVFD"));
});

test("walletOpenPositions resolves direct V3 NFTs + live unclaimed fees + Multicall3 + shared WalletView without Delta APIs", async () => {
  const seenUrls = [];
  const Q128 = 1n << 128n;
  const v3PosHex = "0x" +
    w256(0) + wAddr(E.ZERO_ADDRESS) +
    wAddr(EVM_TOKEN_A) + wAddr(USDC_BASE) +
    w256(3000) + wInt24(-600) + wInt24(600) +
    w256(1_000_000_000_000_000_000n) + w256(1n * Q128) + w256(0) + w256(0) + w256(0);
  const slot0Hex = "0x" + w256(1n << 96n) + wInt24(0);
  const tickLowerHex = "0x" + w256(0) + w256(0) + w256(1n * Q128) + w256(0);
  const tickUpperHex = "0x" + w256(0) + w256(0) + w256(2n * Q128) + w256(0);
  const symHex = "0x" + w256(32) + w256(4) + "54455354".padEnd(64, "0"); // "TEST"

  const mockFetch = async (url, opts) => {
    seenUrls.push(url);
    if (url.includes("api.dexscreener.com/latest/dex/tokens/")) {
      return {
        ok: true,
        json: async () => ({
          pairs: [
            { chainId: "base", baseToken: { address: EVM_TOKEN_A, symbol: "TEST" }, quoteToken: { address: USDC_BASE, symbol: "USDC" }, priceUsd: "2.00", liquidity: { usd: 100_000 } },
            { chainId: "base", baseToken: { address: WETH_BASE, symbol: "WETH" }, quoteToken: { address: USDC_BASE, symbol: "USDC" }, priceUsd: "3000.00", liquidity: { usd: 5_000_000 } },
          ],
        }),
      };
    }
    const body = JSON.parse(opts.body);
    if (body.method === "eth_blockNumber") return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x3aa0000" }) };
    if (body.method === "eth_getLogs") return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: [] }) };
    if (body.method === "eth_call") {
      const to = body.params[0].to.toLowerCase();
      const data = body.params[0].data.toLowerCase();
      if (data.startsWith("0x70a08231")) {
        const isWallet = data.endsWith(EVM_WALLET.slice(2).toLowerCase());
        return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x" + w256(isWallet ? 1 : 0) }) };
      }
      if (to === "0xca11bde05977b3631167028862be2a173976ca11") {
        if (data.includes("2f745c59")) return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([{ success: true, data: "0x" + w256(42) }]) }) };
        if (data.includes("99fbab88")) return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([{ success: true, data: v3PosHex }]) }) };
        if (data.includes("1698ee82")) return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([{ success: true, data: "0x" + wAddr(V3_POOL) }]) }) };
        if (data.includes("3850c7bd")) {
          return {
            ok: true,
            json: async () => ({
              jsonrpc: "2.0", id: 1,
              result: encodeMcResults([
                { success: true, data: slot0Hex },
                { success: true, data: "0x" + w256(6n * Q128) },
                { success: true, data: "0x" + w256(0n) },
              ]),
            }),
          };
        }
        if (data.includes("f30dba93")) {
          return {
            ok: true,
            json: async () => ({
              jsonrpc: "2.0", id: 1,
              result: encodeMcResults([{ success: true, data: tickLowerHex }, { success: true, data: tickUpperHex }]),
            }),
          };
        }
        if (data.includes("95d89b41")) {
          return {
            ok: true,
            json: async () => ({
              jsonrpc: "2.0", id: 1,
              result: encodeMcResults([{ success: true, data: symHex }, { success: true, data: "0x" + w256(18) }]),
            }),
          };
        }
        return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([]) }) };
      }
    }
    throw new Error(`Unexpected RPC/fetch: ${url} ${opts?.body}`);
  };

  const bg = loadBackground({ fetch: mockFetch }).bg;
  const res = await bg.walletOpenPositions(EVM_WALLET, { chain: "base", refresh: true });

  assert.ok(res);
  assert.equal(res.chain, "base");
  assert.equal(res.positions.length, 1);
  const pos = res.positions[0];
  assert.equal(pos.pairName, "TEST / USDC");
  assert.equal(pos.venue, "delta");
  assert.equal(pos.version, "v3");
  assert.equal(pos.inRange, true);
  assert.equal(pos.feeTierPct, 0.3);
  assert.equal(pos.pnl, null, "EVM on-chain positions report pnl: null");
  assert.equal(pos.range.kind, "rungs");
  assert.ok(pos.value.usd > 0);
  assert.ok(!pos.poolUrl.includes("referral"), "Delta URLs carry zero referral params");
  assert.ok(Math.abs(pos.unclaimedBase - 2.0) < 1e-6);
  assert.ok(Math.abs(pos.unclaimedUsd - 4.0) < 1e-4);
  assert.ok(Math.abs(res.summary.totalUnclaimedUsd - 4.0) < 1e-4);
  assert.equal(res.chainNativePrices.base, 3000);
  assert.equal(res.walletView.chain, "base");
  assert.equal(res.walletView.address, EVM_WALLET);
  assert.equal(res.walletView.coverage.kind, "blocks");
  // The label states the span the scan really covered (mocked head is far above Base's
  // fromBlock, so the whole configured window is scanned), not a hard-coded block count.
  const baseWindow = M.CHAINS.base.logsConfig.maxRange * M.CHAINS.base.logsConfig.chunks;
  assert.equal(res.walletView.coverage.blocks, baseWindow);
  assert.match(res.walletView.coverage.label, new RegExp(`last ${baseWindow.toLocaleString("en-US")} blocks`));
  assert.equal(seenUrls.some((u) => u.includes("deltaliquidity.app")), false);
});

test("classifyLadderShape distinguishes Spot, Curve, and Bid-Ask from live rung distributions", () => {
  const bg = loadBackground({ fetch: async () => ({ ok: true, json: async () => ({}) }) }).bg;
  assert.equal(bg.classifyLadderShape([{ tickLower: -100, tickUpper: 0, usd0: 10, usd1: 0 }], 0), null);
  const spotRungs = [-300, -200, -100, 0, 100, 200].map((t) => ({ tickLower: t, tickUpper: t + 100, usd0: 50, usd1: 50 }));
  assert.equal(bg.classifyLadderShape(spotRungs, 0), "Spot");
  const curveWeights = [10, 40, 120, 120, 40, 10];
  const curveRungs = [-300, -200, -100, 0, 100, 200].map((t, i) => ({ tickLower: t, tickUpper: t + 100, usd0: curveWeights[i], usd1: 0 }));
  assert.equal(bg.classifyLadderShape(curveRungs, 0), "Curve");
  const baWeights = [120, 40, 10, 10, 40, 120];
  const baRungs = [-300, -200, -100, 0, 100, 200].map((t, i) => ({ tickLower: t, tickUpper: t + 100, usd0: baWeights[i], usd1: 0 }));
  assert.equal(bg.classifyLadderShape(baRungs, 0), "Bid-Ask");
});

test("walletOpenPositions groups recent PositionClosed + FeesCollected LadderManager logs into closed positions", async () => {
  const txHash = "0x" + "aa".repeat(32);
  const v3ClosedPosHex = "0x" +
    w256(0) + wAddr(E.ZERO_ADDRESS) +
    wAddr(EVM_TOKEN_A) + wAddr(USDC_BASE) +
    w256(10000) + wInt24(-1200) + wInt24(1200) +
    w256(0) + w256(0) + w256(0) + w256(0) + w256(0);
  const symHex = "0x" + w256(32) + w256(4) + "54455354".padEnd(64, "0");

  const mockFetch = async (url, opts) => {
    if (url.includes("api.dexscreener.com/latest/dex/tokens/")) {
      return {
        ok: true,
        json: async () => ({
          pairs: [{ chainId: "base", baseToken: { address: EVM_TOKEN_A, symbol: "TEST" }, quoteToken: { address: USDC_BASE, symbol: "USDC" }, priceUsd: "1.50", liquidity: { usd: 50_000 } }],
        }),
      };
    }
    const body = JSON.parse(opts.body);
    if (body.method === "eth_blockNumber") return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x3aa0000" }) };
    if (body.method === "eth_getLogs") {
      const addr = String(body.params[0]?.address || "").toLowerCase();
      if (addr === "0x17425c9e2e4f2ef88736e9df578c169153444da4") {
        return {
          ok: true,
          json: async () => ({
            jsonrpc: "2.0",
            id: 1,
            result: [
              {
                address: addr,
                topics: [E.TOPICS.POSITION_CLOSED, E.padTopicAddress(EVM_WALLET)],
                data: "0x" + w256(1) + w256(77) + w256(10_000_000_000_000_000_000n) + w256(25_000_000n),
                transactionHash: txHash,
                blockNumber: "0x3a9fff0",
              },
              {
                address: addr,
                topics: [E.TOPICS.FEES_COLLECTED, E.padTopicAddress(EVM_WALLET)],
                data: "0x" + w256(1) + w256(77) + w256(0n) + w256(2_000_000n) + w256(0n) + w256(100_000n),
                transactionHash: txHash,
                blockNumber: "0x3a9fff0",
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: [] }) };
    }
    if (body.method === "eth_call") {
      const data = body.params[0].data.toLowerCase();
      if (data.startsWith("0x70a08231")) return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x" + w256(0) }) };
      if (data.includes("dda1e651") && data.includes("99fbab88")) {
        return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([{ success: true, data: "0x" + wAddr(E.ZERO_ADDRESS) }, { success: true, data: v3ClosedPosHex }]) }) };
      }
      if (data.includes("99fbab88")) return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([{ success: true, data: v3ClosedPosHex }]) }) };
      if (data.includes("1698ee82")) return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([{ success: true, data: "0x" + wAddr(V3_POOL) }]) }) };
      if (data.includes("95d89b41")) return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([{ success: true, data: symHex }, { success: true, data: "0x" + w256(18) }]) }) };
      return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: encodeMcResults([]) }) };
    }
    return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: null }) };
  };

  const bg = loadBackground({ fetch: mockFetch }).bg;
  const res = await bg.walletOpenPositions(EVM_WALLET, { chain: "base", refresh: true });

  assert.equal(res.positions.length, 0);
  assert.equal(res.recentClosed.length, 1);
  const c = res.recentClosed[0];
  assert.equal(c.pairName, "TEST / USDC");
  assert.equal(c.status, "closed");
  assert.equal(c.eventKind, "closed");
  assert.equal(c.rungCount, 1);
  assert.equal(c.pnl, null);
  assert.ok(Math.abs(c.withdrawnUsd - 40) < 1e-4);
  assert.ok(Math.abs(c.feesUsd - 2) < 1e-4);
  assert.ok(Math.abs(c.valueUsd - 42) < 1e-4);
});

test("router validates FETCH_WALLET_POSITIONS synchronously and enforces the chain allowlist", async () => {
  let listener;
  let storageData = {};
  const fetches = [];
  const extApi = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } }, getManifest: () => ({ content_scripts: [{ js: [] }] }) },
    action: { onClicked: { addListener() {} } },
    alarms: { get: async () => ({}), create() {}, onAlarm: { addListener() {} } },
    storage: {
      local: { get: async () => storageData, set: async () => {}, remove: async () => {} },
      session: { get: async () => ({}), set: async () => {} },
      sync: { get: async () => ({}), remove: async () => {} },
      onChanged: { addListener() {} },
    },
    tabs: { query: async () => [], sendMessage: async () => {} },
  };
  const mockFetch = async (url, opts) => {
    fetches.push(url);
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (body?.method === "eth_blockNumber") return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x100" }) };
    if (body?.method === "eth_getLogs") return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: [] }) };
    if (body?.method === "eth_call") return { ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x" + w256(0) }) };
    return { ok: true, json: async () => ({ pairs: [] }) };
  };
  const M2 = loadBackground({ fetch: mockFetch, extApi, router: true });
  const dispatch = (msg) => new Promise((resolve) => {
    let reply;
    let done = false;
    const keptOpen = listener(msg, {}, (r) => {
      reply = r;
      if (done) resolve({ keptOpen: true, reply });
    });
    done = true;
    if (!keptOpen) resolve({ keptOpen: false, reply });
  });

  // Invalid address and unsupported chain reject synchronously with zero fetches
  const badAddr = await dispatch({ type: M2.MSG.FETCH_WALLET_POSITIONS, wallet: "not-evm", chain: "base" });
  assert.deepEqual([badAddr.keptOpen, badAddr.reply.success], [false, false]);
  const zeroAddr = await dispatch({ type: M2.MSG.FETCH_WALLET_POSITIONS, wallet: E.ZERO_ADDRESS, chain: "base" });
  assert.deepEqual([zeroAddr.keptOpen, zeroAddr.reply.success], [false, false]);
  const badChain = await dispatch({ type: M2.MSG.FETCH_WALLET_POSITIONS, wallet: EVM_WALLET, chain: "solana" });
  assert.deepEqual([badChain.keptOpen, badChain.reply.success], [false, false]);
  assert.equal(fetches.length, 0);

  // Disabled chain is blocked at router boundary
  storageData = { metagent_enabled_chains: { solana: true, robinhood: true, base: false, bsc: true, arc: true, elysium: true } };
  const disabled = await dispatch({ type: M2.MSG.FETCH_WALLET_POSITIONS, wallet: EVM_WALLET, chain: "base" });
  assert.equal(disabled.reply.success, false);
  assert.match(disabled.reply.error, /disabled/i);
  assert.equal(fetches.length, 0);

  // "all" skips disabled chains (base RPC is never queried)
  const allRes = await dispatch({ type: M2.MSG.FETCH_WALLET_POSITIONS, wallet: EVM_WALLET, chain: "all", refresh: true });
  assert.equal(allRes.reply.success, true);
  assert.equal(allRes.reply.data.chainsScanned.includes("base"), false);
  assert.equal(fetches.some((u) => u.includes("base")), false);
});

test("EVM wallet UI filters (hideDust, hiddenTokens, shape) and USD/Native formatting work accurately", () => {
  const list = [
    { baseAddr: "0xaaa", baseSymbol: "AAA", pairName: "AAA / ETH", valueUsd: 120, inRange: true, version: "v4", source: "ladder", shape: "Curve" },
    { baseAddr: "0xbbb", baseSymbol: "DUST", pairName: "DUST / ETH", valueUsd: 0.25, inRange: false, version: "v3", source: "direct", shape: null },
    { baseAddr: "0xccc", baseSymbol: "SPAM", pairName: "SPAM / USDC", valueUsd: 50, inRange: true, version: "v4", source: "ladder", shape: "Spot" },
  ];
  assert.equal(E.filterEvmWalletPositions(list, {}, { hideDust: true }).length, 2);
  assert.equal(E.filterEvmWalletPositions(list, {}, { hideDust: true, hiddenTokens: [{ term: "0xccc", label: "SPAM" }] }).length, 1);
  assert.equal(E.filterEvmWalletPositions(list, { token: "curve" }).length, 1);

  assert.equal(E.formatMoneyValue(3000, { unit: "native", chainSlug: "base", chainNativePrices: { base: 3000 } }), "1.000 ETH");
  assert.equal(E.formatMoneyValue(600, { unit: "native", chainSlug: "bsc", chainNativePrices: { bsc: 600 }, signed: true }), "+1.000 BNB");
  assert.equal(E.formatMoneyValue(50, { unit: "native", chainSlug: "arc", chainNativePrices: {} }), "50.000 USDC");

  assert.deepEqual([...E.evmPageNumbers(1, 8)], [1, 2, 3, 4, null, 8]);
  assert.deepEqual([...E.evmPageNumbers(5, 8)], [1, null, 4, 5, 6, null, 8]);
  assert.deepEqual([...E.evmPageNumbers(8, 8)], [1, null, 5, 6, 7, 8]);
});

test("EVM coverage only claims all-time when a scan reached the first Delta block with every chunk answered", () => {
  const cfg = M.CHAINS.base.logsConfig;
  const full = cfg.maxRange * cfg.chunks;

  // No live window reported: fall back to describing the configured one.
  const configured = M.evmCoverageNote("base", ["base"]);
  assert.equal(configured.kind, "blocks");
  assert.equal(configured.blocks, full);
  assert.match(configured.label, /^last [\d,]+ blocks \(~\d+[dhm]\)$/);
  assert.equal(configured.label.includes("all-time"), false);

  // A scan that walked back to the chain's first Delta block with nothing refused is all-time.
  const reached = M.evmCoverageNote("base", ["base"], {
    base: { from: cfg.fromBlock, to: cfg.fromBlock + 1000, reachedStart: true },
  });
  assert.equal(reached.label, "all-time");
  assert.match(reached.text, /all-time on Base/);

  // The same span with a refused chunk is NOT all-time: missing history is not empty history.
  const refused = M.evmCoverageNote("base", ["base"], {
    base: { from: cfg.fromBlock, to: cfg.fromBlock + 1000, reachedStart: false },
  });
  assert.equal(refused.label.includes("all-time"), false);
  assert.equal(refused.blocks, 1001);

  // Multi-chain: each chain states its own reach.
  const mixed = M.evmCoverageNote("all", ["base", "elysium"], {
    base: { from: 1, to: 50_000, reachedStart: false },
    elysium: { from: 1, to: 9_000_000, reachedStart: true },
  });
  assert.match(mixed.text, /BASE ~/);
  assert.match(mixed.text, /ELY all-time/);
});
