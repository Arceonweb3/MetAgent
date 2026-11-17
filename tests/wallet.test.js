// The wallet view's LP history: wallet URLs, the base token, request checks, and the background's
// page-by-page merge of DLMM and DAMM v2 positions against fake API answers.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent, loadBackground, CORE } = require("./load");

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

const M = loadMetAgent([...CORE, "src/cards/wallet.js", "src/scan/wallet.js"]);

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

// The parts of pump.fun's profile page walletFromPumpProfile reads (shape checked on the live site)
function profilePage({ h1 = "someuser", alt, band = true } = {}) {
  const img = alt === undefined ? null : { getAttribute: (name) => (name === "alt" ? alt : null) };
  const header = {
    querySelector(sel) {
      if (sel === "h1") return h1 == null ? null : { textContent: ` ${h1} ` };
      if (sel === '[data-testid="profile-avatar-lightbox-trigger"] img[alt]') return img;
      return null;
    },
  };
  return { querySelector: (sel) => (band && sel === '[data-testid="profile-identity-band"]' ? header : null) };
}

test("walletFromPumpProfile reads the owner's wallet from the profile picture, in any page language", () => {
  assert.equal(M.walletFromPumpProfile(profilePage({ alt: `Profilbild von ${WALLET}` }), "someuser"), WALLET);
  assert.equal(M.walletFromPumpProfile(profilePage({ alt: `Profile picture of ${WALLET}` }), "someuser"), WALLET);
  assert.equal(M.walletFromPumpProfile(profilePage({ alt: WALLET }), "someuser"), WALLET);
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
  assert.deepEqual({ ...plain, exclude: [...plain.exclude] }, { token: "", exclude: [], status: "all", from: null, to: null });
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
  minPrice: "1", maxPrice: "1.1", pnlUsd: String(pnl), pnlPctChange: "0.5", pnlSol: "0.01",
  allTimeDeposits: { total: { usd: "100" } }, allTimeWithdrawals: { total: { usd: "90" } }, allTimeFees: { total: { usd: "2" } },
  unrealizedPnl: closedAt == null ? { balances: 50, unclaimedFeeTokenX: { usd: "0.5" }, unclaimedFeeTokenY: { usd: "0.25" } } : undefined,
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
  total_deposits: { amount_x_usd: 60, amount_y_usd: 40 }, total_withdraws: { amount_x_usd: 50, amount_y_usd: 45 },
  total_claimed_fees: { amount_x_usd: 1, amount_y_usd: 1 }, pnl: 2, pnl_change_pct: 2, pnl_sol: 0.02,
  unrealized_pnl: 3, unrealized_pnl_change_pct: 3,
  current_position: closedAt == null ? { current_deposits: { amount_x_usd: 70, amount_y_usd: 30 }, unclaimed_fees: { amount_x_usd: 0.5, amount_y_usd: 0.5 } } : undefined,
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
// failPoolListPage: that page of the closed list fails
function walletFetch({ failDamm = false, failAll = false, extraDammClosed = [], extraDammOpen = [], manyOpenPools = false,
  poolListPageSize = 4, failPoolListPage = null } = {}) {
  const calls = [];
  const reply = (json) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => structuredClone(json) });
  const fetch = async (url) => {
    calls.push(url);
    const u = new URL(url);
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
      const size = poolListPageSize;
      const list = all.slice((page - 1) * size, page * size);
      return reply({ hasNext: page * size < all.length, totalCount: all.length, pageSize: size, pools: list.map((c) => ({
        poolAddress: c.pool, tokenXMint: c.x[0], tokenX: c.x[1], tokenYMint: c.y[0], tokenY: c.y[1], binStep: "100", lastClosedAt: c.lastClosedAt,
      })) });
    }
    if (p === "/portfolio/total") return reply({ totalPnlUsd: "12.5", totalClosedPositions: 18 });
    const pnl = p.match(/^\/positions\/(\w+)\/pnl$/);
    if (pnl) {
      const status = u.searchParams.get("status") || "all";
      const rows = (pnl[1] === OPEN_POOL ? OPEN_POOL_ROWS : POOL_ROWS[pnl[1]] || [])
        .filter((r) => status === "all" || (status === "closed") === r.isClosed);
      return reply({ hasNext: false, positions: rows });
    }
    if (p.startsWith("/pools/")) return reply({ token_x: { address: MINT, symbol: "TKN" }, token_y: { address: SOL, symbol: "SOL" }, pool_config: { bin_step: 80 } });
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
    if (p.endsWith("/total")) return reply({ total_pnl_usd: "2.5", total_closed_positions: 12 });
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  return { fetch, calls };
}

// Position addresses as a plain array (the sandbox's arrays come from another realm)
const addrs = (r) => Array.from(r.positions, (p) => p.address);

function walletBackground(opts) {
  const net = walletFetch(opts);
  const bg = loadBackground({ fetch: net.fetch, now: () => T * 1000 }).bg;
  const page = (n, filter = {}, extra = {}) => bg.walletLpHistory(bg.parseWalletLpRequest({ wallet: WALLET, page: n, filter, ...extra }));
  return { bg, net, page };
}

test("parseWalletLpRequest checks the wallet, the page and the filter", () => {
  const { bg } = walletBackground();
  const ok = bg.parseWalletLpRequest({ wallet: WALLET, page: 2, filter: { token: "$Bonk", from: T - 100, to: T } });
  assert.deepEqual({ ...ok.filter, exclude: [...ok.filter.exclude] }, { token: "bonk", tokenIsAddress: false, exclude: [], status: "all", from: T - 100, to: T });
  assert.equal(bg.parseWalletLpRequest({ wallet: WALLET, filter: { token: MINT } }).filter.token, MINT, "a mint keeps its case");
  const hide = bg.parseWalletLpRequest({ wallet: WALLET, filter: { exclude: ["$Bonk", "BONK", MINT] } });
  assert.deepEqual([...hide.filter.exclude], [MINT, "bonk"].sort(), "tickers lowercased, duplicates dropped, mints keep their case");
  for (const bad of [
    { wallet: "nope" },
    { wallet: WALLET, page: 0 },
    { wallet: WALLET, page: 51 },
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

test("page 1 is the 10 newest positions of DLMM and DAMM v2, merged by their last event", async () => {
  const { page, net } = walletBackground();
  const r = await page(1);
  assert.equal(r.success, true);
  assert.deepEqual(addrs(r), expectedOrder().slice(0, 10));
  assert.equal(r.hasMore, true);
  assert.deepEqual([...r.failed], []);
  // Page 1 also reads far enough to tell whether pages 2–5 exist: this history has 4
  assert.equal(r.pagesKnown, Math.ceil(expectedOrder().length / 10));
  assert.equal(r.lastPage, r.pagesKnown);
  assert.ok(net.calls.length > 0);
  const s = r.summary;
  assert.deepEqual([s.closedPnlUsd, s.closedCount, s.openPnlUsd, s.openCount, s.openValueUsd], [15, 30, 1.5, 2, 150]);
});

test("the positions carry what the view shows", async () => {
  const { page } = walletBackground();
  const r = await page(1);
  const open = r.positions.find((p) => p.address === "dlmm-open");
  assert.equal(open.status, "open");
  assert.equal(open.inRange, true);
  assert.equal(open.feesUsd, 2.75, "claimed + unclaimed");
  assert.equal(open.valueUsd, 50);
  assert.equal(open.holdSec, 100);
  assert.equal(open.base.symbol, "TKN");
  assert.equal(Math.round(open.rangeWidthPct), 10);
  assert.match(open.meteoraUrl, new RegExp(`^https://app\\.meteora\\.ag/dlmm/${OPEN_POOL}`));
  const damm = r.positions.find((p) => p.address === "damm-open");
  assert.deepEqual([damm.type, damm.name, damm.valueUsd, damm.feesUsd, damm.pnlUsd, damm.depositUsd], ["DAMM v2", "TKN / SOL", 100, 3, 3, 100]);
  const closed = r.positions.find((p) => p.address === "damm-0");
  assert.deepEqual([closed.status, closed.pnlUsd, closed.withdrawUsd, closed.holdSec, closed.inRange], ["closed", 2, 95, 700, null]);
});

test("later pages continue in order, and a page already loaded costs no request", async () => {
  const { page, net } = walletBackground();
  const all = expectedOrder();
  const seen = [];
  for (let n = 1; ; n++) {
    const r = await page(n);
    seen.push(...Array.from(r.positions, (p) => p.address));
    if (!r.hasMore) break;
    assert.ok(n < 10, "ends");
  }
  assert.deepEqual(seen, all);
  const before = net.calls.length;
  const again = await page(1);
  assert.deepEqual(addrs(again), all.slice(0, 10));
  assert.equal(net.calls.length, before, "no request for a page already loaded");
  const past = await page(5);
  assert.deepEqual([past.positions.length, past.hasMore], [0, false]);
  assert.equal(past.lastPage, Math.ceil(all.length / 10), "once everything is read, the last page is known");
});

test("a page cut short by the request budget says so, and asking again completes it", async () => {
  const { bg, page } = walletBackground();
  bg.WALLET_LP_REQUESTS_PER_REPLY = 1;
  const all = expectedOrder();
  let cutShort = 0;
  for (let n = 1; n <= Math.ceil(all.length / 10); n++) {
    let r = await page(n);
    for (let round = 0; !r.settled; round++) {
      cutShort++;
      assert.ok(round < 30, "each reply reads on, so it ends");
      r = await page(n);
    }
    // A settled page is final: what a complete read shows on that page
    assert.deepEqual(addrs(r), all.slice((n - 1) * 10, n * 10), `page ${n}`);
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
  assert.deepEqual(addrs(r), expectedOrder(ALL.filter(([a]) => !a.startsWith("damm"))).slice(0, 10));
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

test("the time filter keeps positions whose lifetime overlaps the range", async () => {
  const { page } = walletBackground();
  const from = T - 12000;
  const to = T - 4000;
  const r = await page(1, { from, to });
  const expected = expectedOrder(ALL.filter(([address, , , end]) => {
    const created = address === "dlmm-open" ? T - 100 : address === "damm-open" ? T - 50
      : address === "dlmm-open-pool-closed" ? T - 6000 : address.startsWith("damm") ? end - 700 : end - 500;
    return end >= from && created <= to;
  }));
  assert.deepEqual(addrs(r), expected.slice(0, 10));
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
  assert.deepEqual(addrs(r).filter((a) => a.startsWith("damm")).sort(), ["damm-open", ...extraDammOpen.map((row) => row.position_address)].sort());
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
  assert.equal(partial.summary.closedPnlUsd, null, "a total that needs the failed source is unknown");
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
  assert.equal(good.positions.length, 10);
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

function base58(bytes) {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
  return out;
}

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
  assert.equal(calls.filter((u) => u.includes("solana-rpc")).length, sigs.length);
  const before = calls.length;
  await bg.lpStrategies([{ address: POSITION, closed: true }]);
  assert.equal(calls.length, before, "a closed position's strategy is kept");
});
