// @ts-check
/* Shared Playwright fixtures for the MetAgent E2E tests.
   - Loads the unpacked extension (built dist/) into a fresh Chromium profile per test.
   - Host pages (dexscreener.com, meteora.ag, ...) are stubbed, so the content scripts inject
     without bot walls or the real sites' JS.
   - Mocked mode answers DexScreener, the Meteora Data API, the Solana RPC and Telegram from a
     scenario object (see `scenario()` below). Live mode only stubs the host pages and Telegram. */

import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import { loadBackground } from "../load.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The unpacked extension: built dist/, or a release package unzipped elsewhere (METAGENT_EXTENSION_PATH)
const EXTENSION_PATH = process.env.METAGENT_EXTENSION_PATH ? path.resolve(process.env.METAGENT_EXTENSION_PATH) : path.resolve(__dirname, "../../dist");
const WSOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SPL_TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

// ── Addresses ──
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
  return out;
}
// A valid 32-byte address, the same for the same seed (stable fixtures)
function address(seed) {
  const bytes = crypto.createHash("sha256").update(String(seed)).digest();
  bytes[0] = bytes[0] || 1;
  return base58(bytes);
}

// ── Scenario: what the mocked APIs know about tokens ──
/**
 * pools: [{ type: "DLMM"|"DAMM v2", quote: "SOL"|"USDC"|mint, tvl, volume, fee24h, baseFee, binStep,
 *           onDex (listed on DexScreener, default true), symbolX/Y overrides }]
 */
function token({ seed, symbol = "TEST", name = "Test Token", pools = [], freezeAuthority = null,
  holders = 5000, marketCap = 2_000_000, createdHoursAgo = 72, price = 0.01 }) {
  const mint = address(`mint:${seed}`);
  const built = pools.map((p, i) => {
    const quoteMint = p.quote === "USDC" ? USDC : p.quote && p.quote !== "SOL" ? p.quote : WSOL;
    const quoteSymbol = p.quote === "USDC" ? "USDC" : p.quote && p.quote !== "SOL" ? (p.quoteSymbol || "ODD") : "SOL";
    const quoteUsd = quoteMint === USDC ? 1 : quoteMint === WSOL ? 150 : (p.quoteUsd ?? 2);
    return {
      ...p,
      address: address(`pool:${seed}:${i}`),
      quoteMint, quoteSymbol, quoteUsd,
      onDex: p.onDex !== false,
      tvl: p.tvl ?? 50_000 / (i + 1),
      volume: p.volume ?? 200_000 / (i + 1),
      fee24h: p.fee24h === undefined ? 500 / (i + 1) : p.fee24h,
      baseFee: p.baseFee === undefined ? 0.25 : p.baseFee,
      binStep: p.type === "DLMM" ? ("binStep" in p ? p.binStep : 80) : null,
      price: p.price ?? price,
    };
  });
  return { seed, mint, symbol, name, pools: built, freezeAuthority, holders, marketCap, createdHoursAgo, price };
}

function datapiPool(t, p) {
  const tokenSide = { address: t.mint, symbol: t.symbol, name: t.name, decimals: 6, price: p.price,
    holders: t.holders, market_cap: t.marketCap, freeze_authority_disabled: !t.freezeAuthority, is_verified: true };
  const quoteSide = { address: p.quoteMint, symbol: p.quoteSymbol, name: p.quoteSymbol, decimals: p.quoteMint === USDC ? 6 : 9,
    price: p.quoteUsd, is_verified: true };
  const ratio = p.tvl > 0 && p.fee24h != null ? (p.fee24h / p.tvl) * 100 : 0;
  return {
    address: p.address,
    name: `${t.symbol}-${p.quoteSymbol}`,
    token_x: tokenSide,
    token_y: quoteSide,
    created_at: Math.floor(Date.now() / 1000 - t.createdHoursAgo * 3600),
    pool_config: p.type === "DLMM"
      ? { bin_step: p.binStep, base_fee_pct: p.baseFee }
      : { base_fee_pct: p.baseFee },
    tvl: p.tvl,
    current_price: p.price / p.quoteUsd,
    apr: ratio,
    fee_tvl_ratio: { "24h": ratio },
    fees: { "24h": p.fee24h },
    volume: { "24h": p.volume },
    is_blacklisted: p.isBlacklisted === true,
  };
}

function dexPair(t, p) {
  return {
    chainId: "solana",
    dexId: "meteora",
    labels: p.type === "DLMM" ? ["DLMM"] : p.type === "DAMM v1" ? ["DYN"] : ["DYN2"],
    pairAddress: p.address,
    baseToken: { address: t.mint, name: t.name, symbol: t.symbol },
    quoteToken: { address: p.quoteMint, name: p.quoteSymbol, symbol: p.quoteSymbol },
    priceNative: String(p.price / p.quoteUsd),
    priceUsd: String(p.price),
    volume: { h24: p.volume },
    priceChange: { h24: p.change ?? 4.2 },
    liquidity: { usd: p.tvl },
    marketCap: t.marketCap,
    fdv: t.marketCap,
    pairCreatedAt: Date.now() - t.createdHoursAgo * 3600e3,
  };
}

/**
 * A wallet with LP history (the wallet view, src/bg/wallet/): one open DLMM position, `closed`
 * closed DLMM positions (4 per pool, newest first), one open and three closed DAMM v2 positions.
 * symbols: the closed pools' base tokens in turn (default "TEST"); pool i's base is symbols[i % length].
 * empty: open DLMM positions with nothing left in them ($0 value), newer than the open one.
 */
function wallet({ seed, closed = 24, symbols = ["TEST"], empty = 0, extraOpen = 0 }) {
  const now = Math.floor(Date.now() / 1000);
  const addr = address(`wallet:${seed}`);
  // Bins -510 … -490 at bin step 80 (0.8% per bin): the strategy's rebalance names active bin -500
  // (rebalanceInstruction), so the entry is 1.008^10 and the range reaches -7.7% / +8.3% from it.
  // The open position gained in USD but lost in SOL (SOL fell while it was open).
  const row = (id, { createdAt, closedAt = null, pnl = 1.5, pnlSol = pnl / 100, value = 120 }) => ({
    positionAddress: address(`position:${seed}:${id}`), isClosed: closedAt != null, createdAt, closedAt,
    isOutOfRange: false, minPrice: "1", maxPrice: String(1.008 ** 20), lowerBinId: -510, upperBinId: -490, poolActivePrice: "1.05",
    pnlUsd: String(pnl), pnlPctChange: String(pnl / 2), pnlSol: String(pnlSol), pnlSolPctChange: String(pnlSol * 50), feePerTvl24h: String(value / 250),
    allTimeDeposits: { total: { usd: "250", sol: "1.7" } }, allTimeWithdrawals: { total: { usd: "240", sol: "1.65" } }, allTimeFees: { total: { usd: "3.2", sol: "0.022" } },
    unrealizedPnl: closedAt == null ? {
      balances: value, balancesSol: String(value / 150),
      balanceTokenX: { amount: String(value / 2), usd: String(value / 2), amountSol: String(value / 300) },
      balanceTokenY: { amount: String(value / 300), usd: String(value / 2), amountSol: String(value / 300) },
      unclaimedFeeTokenX: { amount: "0.4", usd: "0.4", amountSol: "0.003" },
    } : undefined,
  });
  const meta = (pool, symbol, mint, extra = {}) => ({ poolAddress: pool, tokenX: symbol, tokenXMint: mint, tokenY: "SOL", tokenYMint: WSOL, binStep: 80, baseFee: 0.8, ...extra });
  const openPool = address(`wallet-pool:${seed}:open`);
  const closedPools = [];
  for (let i = 0; i * 4 < closed; i++) {
    const symbol = symbols[i % symbols.length];
    const lastClosedAt = now - 3600 * (i + 1);
    const rows = [];
    for (let k = 0; k < 4 && i * 4 + k < closed; k++) {
      const closedAt = lastClosedAt - 300 * k;
      rows.push(row(`${i}:${k}`, { createdAt: closedAt - 1800, closedAt, pnl: k === 1 ? -0.8 : 1.5 }));
    }
    closedPools.push({ meta: meta(address(`wallet-pool:${seed}:${i}`), symbol, address(`wallet-mint:${symbol}`), { lastClosedAt }), rows });
  }
  const damm = (id, { createdAt, closedAt = null }) => ({
    position_address: address(`damm-position:${seed}:${id}`), pool_address: address(`damm-pool:${seed}`), is_closed: closedAt != null,
    created_at: createdAt, closed_at: closedAt, token_x: { address: address("wallet-mint:DAMMY"), symbol: "DAMMY" }, token_y: { address: WSOL, symbol: "SOL" },
    total_deposits: { amount_x_usd: 50, amount_y_usd: 50 }, total_withdraws: { amount_x_usd: 45, amount_y_usd: 50 },
    total_claimed_fees: { amount_x_usd: 1, amount_y_usd: 1 }, pnl: -2, pnl_change_pct: -2, pnl_sol: -0.02, pnl_sol_pct_change: -2,
    unrealized_pnl: 0.5, unrealized_pnl_change_pct: 0.5,
    current_position: closedAt == null ? {
      // No amount_*_sol fields: the wallet view shows its SOL amounts as "—"
      current_deposits: { amount_x: 6000, amount_x_usd: 60, amount_y: 0.27, amount_y_usd: 40 },
      unclaimed_fees: { amount_x: 20, amount_x_usd: 0.2, amount_y: 0.0007, amount_y_usd: 0.1 },
    } : undefined,
  });
  return {
    address: addr,
    dlmmOpen: { meta: meta(openPool, "TEST", address("wallet-mint:TEST")), rows: [row("open", { createdAt: now - 600, pnlSol: -0.012 }),
      ...Array.from({ length: extraOpen }, (_, k) => row(`open:${k}`, { createdAt: now - 86400 * (k + 1), value: 40 + k })),
      ...Array.from({ length: empty }, (_, k) => row(`empty:${k}`, { createdAt: now - 60 * (k + 1), value: 0 }))] },
    dlmmClosed: closedPools,
    dammOpen: [damm("open", { createdAt: now - 900 })],
    dammClosed: [0, 1, 2].map((k) => damm(k, { createdAt: now - 7000 * (k + 1) - 900, closedAt: now - 7000 * (k + 1) })),
  };
}

// A DLMM rebalance_liquidity instruction (src/bg/strategy.js) adding one bid-side shape:
// Spot (flat) or Bid-Ask (growing away from the price)
const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
function rebalanceInstruction(shape) {
  const b = [];
  const int = (v, n) => { let x = BigInt.asUintN(n * 8, BigInt(v)); for (let i = 0; i < n; i++) { b.push(Number(x & 0xffn)); x >>= 8n; } };
  b.push(92, 4, 176, 193, 119, 185, 83, 9);
  int(-500, 4); int(10, 2); int(0, 1); int(0, 1);
  for (let i = 0; i < 4; i++) int(0, 8);
  int(0, 1); b.push(...new Array(31).fill(0));
  int(0, 4); // no removes
  int(1, 4); // one add: bid side, delta ids -20..0
  int(-20, 4); int(0, 4);
  int(0, 8); int(shape === "Bid-Ask" ? 1 : 100, 8); int(0, 8); int(shape === "Bid-Ask" ? 10 : 0, 8);
  int(0, 1); int(0, 1); b.push(...new Array(16).fill(0));
  return base58(Uint8Array.from(b));
}

// Every position's add event points at a transaction "sig:<position>"; even closed pools used Bid-Ask
function strategyAnswers(wallets) {
  const shapes = new Map();
  for (const w of wallets) {
    for (const row of w.dlmmOpen.rows) shapes.set(row.positionAddress, "Spot");
    w.dlmmClosed.forEach((c, i) => c.rows.forEach((row) => shapes.set(row.positionAddress, i % 2 ? "Spot" : "Bid-Ask")));
  }
  return {
    events: (position) => (shapes.has(position)
      ? { events: [{ eventType: "add", signature: `sig:${position}`, amountXUsd: "0", amountYUsd: "250", positionAddress: position }] }
      : null),
    transaction: (signature) => {
      const position = signature.slice(4);
      if (!shapes.has(position)) return null;
      return { transaction: { message: { instructions: [{ programId: DLMM_PROGRAM, accounts: [position], data: rebalanceInstruction(shapes.get(position)) }] } }, meta: { innerInstructions: [] } };
    },
  };
}

// The on-chain accounts of each wallet's open DLMM position (src/bg/bins.js): the position, its pool
// (active bin -504, the API's price 1.05 on bins -510 … -490 at bin step 80) and its two bin arrays.
// Bid-Ask: each side's bins grow away from the active bin; the active bin holds both tokens.
const ACTIVE_BIN = -504;
let solanaHelpers = null;
async function binAccounts(wallets) {
  solanaHelpers ||= loadBackground().solana;
  const { findProgramAddress, base58Decode } = solanaHelpers;
  const out = new Map();
  const u128 = (buf, at, v) => { buf.writeBigUInt64LE(BigInt(v) & ((1n << 64n) - 1n), at); buf.writeBigUInt64LE(BigInt(v) >> 64n, at + 8); };
  for (const w of wallets) {
    const pool = w.dlmmOpen.meta.poolAddress;
    const position = w.dlmmOpen.rows[0].positionAddress;
    const lower = -510, upper = -490;
    const pos = Buffer.alloc(8120);
    Buffer.from([117, 176, 212, 199, 245, 180, 133, 182]).copy(pos, 0);
    Buffer.from(base58Decode(pool)).copy(pos, 8);
    for (let i = 0; i <= upper - lower; i++) u128(pos, 72 + i * 16, 1000);
    pos.writeInt32LE(lower, 7912);
    pos.writeInt32LE(upper, 7916);
    out.set(position, pos);
    const pair = Buffer.alloc(904);
    Buffer.from([33, 11, 49, 98, 181, 101, 177, 13]).copy(pair, 0);
    pair.writeInt32LE(ACTIVE_BIN, 76);
    pair.writeUInt16LE(80, 80);
    out.set(pool, pair);
    for (const index of [-8, -7]) {
      const arr = Buffer.alloc(56 + 70 * 144);
      Buffer.from([92, 142, 92, 220, 5, 148, 70, 181]).copy(arr, 0);
      arr.writeBigInt64LE(BigInt(index), 8);
      Buffer.from(base58Decode(pool)).copy(arr, 24);
      for (let id = Math.max(lower, index * 70); id <= Math.min(upper, index * 70 + 69); id++) {
        const at = 56 + (id - index * 70) * 144;
        const value = 1000 * (1 + Math.abs(id - ACTIVE_BIN) * 0.15); // in Y lamports
        const x = id >= ACTIVE_BIN ? Math.round((id === ACTIVE_BIN ? value / 2 : value) / 1.008 ** id) : 0;
        const y = id <= ACTIVE_BIN ? Math.round(id === ACTIVE_BIN ? value / 2 : value) : 0;
        arr.writeBigUInt64LE(BigInt(x), at);
        arr.writeBigUInt64LE(BigInt(y), at + 8);
        u128(arr, at + 32, 1000);
      }
      const seed = [new TextEncoder().encode("bin_array"), base58Decode(pool), new Uint8Array(new BigInt64Array([BigInt(index)]).buffer)];
      out.set(await findProgramAddress(seed, base58Decode(DLMM_PROGRAM)), arr);
    }
  }
  return out;
}

// Answers the wallet endpoints of the Meteora data APIs, or returns null for another path
function walletAnswer(wallets, type, url) {
  const p = url.pathname;
  const events = type === "DLMM" && p.match(/^\/positions\/([^/]+)\/historical$/)?.[1];
  if (events) return strategyAnswers(wallets).events(events) || { events: [] };
  const user = url.searchParams.get("user") || p.match(/^\/wallets\/([^/]+)\//)?.[1];
  const w = wallets.find((x) => x.address === user);
  if (type === "DLMM") {
    if (p === "/portfolio/open") return { pools: w ? [w.dlmmOpen.meta] : [], total: { totalPositions: w ? 1 : 0, pnl: "1.5", balances: "120" }, hasNext: false };
    if (p === "/portfolio") {
      const page = Number(url.searchParams.get("page") || 1);
      const size = Number(url.searchParams.get("page_size") || 20);
      const list = w ? w.dlmmClosed.slice((page - 1) * size, page * size) : [];
      // Each pool's totals of its closed positions, like the live API
      const closedSum = (c, value) => String(c.rows.filter((r) => r.isClosed).reduce((n, r) => n + Number(value(r) || 0), 0));
      const withTotals = (c) => ({ ...c.meta,
        totalFee: closedSum(c, (r) => r.allTimeFees?.total?.usd), totalFeeSol: closedSum(c, (r) => r.allTimeFees?.total?.sol),
        totalDeposit: closedSum(c, (r) => r.allTimeDeposits?.total?.usd), totalDepositSol: closedSum(c, (r) => r.allTimeDeposits?.total?.sol) });
      const all = w ? w.dlmmClosed : [];
      return { pools: list.map(withTotals), hasNext: page * size < all.length, totalCount: all.length, pageSize: size,
        totalPositions: all.reduce((n, c) => n + c.rows.filter((r) => r.isClosed).length, 0) };
    }
    if (p === "/portfolio/total") return { totalPnlUsd: w ? "42.5" : "0", totalPnlSol: w ? "0.3" : "0", totalClosedPositions: w ? w.dlmmClosed.reduce((n, c) => n + c.rows.length, 0) : 0 };
    const pool = p.match(/^\/positions\/([^/]+)\/pnl$/)?.[1];
    if (pool && w) {
      const hit = pool === w.dlmmOpen.meta.poolAddress ? w.dlmmOpen : w.dlmmClosed.find((c) => c.meta.poolAddress === pool);
      const status = url.searchParams.get("status") || "all";
      const rows = (hit ? hit.rows : []).filter((r) => status === "all" || (status === "closed") === r.isClosed);
      return { positions: rows, hasNext: false };
    }
    return null;
  }
  if (p.endsWith("/open_positions")) return { data: w ? w.dammOpen : [], total: { pnl: 0.5, balances: 100 }, total_positions: w ? w.dammOpen.length : 0, next_cursor: null };
  if (p.endsWith("/closed_positions")) return { data: w ? w.dammClosed : [], next_cursor: null };
  if (p.match(/^\/wallets\/[^/]+\/total$/)) return { total_pnl_usd: "-6", total_pnl_sol: -0.06, total_closed_positions: w ? w.dammClosed.length : 0 };
  return null;
}

function mintAccount(t) {
  return {
    owner: SPL_TOKEN,
    data: { parsed: { type: "mint", info: { freezeAuthority: t.freezeAuthority, mintAuthority: null, decimals: 6, supply: "1000000000" } } },
  };
}

/**
 * Installs the mocked APIs on a browser context. Returns a recorder with every API request made.
 *   tokens: token() results
 *   opts.fail: { dexscreener?: number (status), meteora?: number, rpc?: boolean }
 *   opts.coingecko: the mocked CoinGecko proxy knows the tokens' market data
 *   opts.coingeckoInfo: attributes the proxy's /v1/token/:mint/info answers for every known token
 *   opts.delayMs: added to every API answer
 *   opts.wallets: wallet() results the wallet endpoints know
 */
async function mockApis(context, tokens, opts = {}) {
  const calls = [];
  const byMint = new Map(tokens.map((t) => [t.mint, t]));
  const byPool = new Map();
  for (const t of tokens) for (const p of t.pools) byPool.set(p.address, { t, p });
  const delay = () => (opts.delayMs ? new Promise((r) => setTimeout(r, opts.delayMs)) : null);
  const json = (route, body, status = 200, headers = {}) =>
    route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", ...headers }, body: JSON.stringify(body) });

  // The CoinGecko proxy answers "not found" in mocked tests, so the scan falls back to the DexScreener
  // mock below and the existing fixtures keep driving the pool cards. Never reaches the real proxy.
  // opts.coingecko: the proxy also knows each token's market data (/v1/token/:mint), so the widget
  // shows CoinGecko's market cap and its credit.
  await context.route("https://metagent-proxy.metagent.workers.dev/**", async (route) => {
    const url = new URL(route.request().url());
    calls.push({ api: "coingecko", path: url.pathname, at: Date.now() });
    const [, kind, mint, sub] = url.pathname.split("/").filter(Boolean);
    if (opts.coingeckoInfo && kind === "token" && sub === "info" && byMint.has(mint)) {
      return json(route, { data: { attributes: { address: mint, ...opts.coingeckoInfo } } });
    }
    if (opts.coingecko && kind === "token" && !sub && byMint.has(mint)) {
      return json(route, { data: { attributes: { address: mint, price_usd: "0.001", market_cap_usd: "4200000", fdv_usd: "5000000" } } });
    }
    return json(route, { error: "not_found" }, 404);
  });
  await context.route("https://api.dexscreener.com/**", async (route) => {
    const url = new URL(route.request().url());
    calls.push({ api: "dexscreener", path: url.pathname, at: Date.now() });
    await delay();
    if (opts.fail?.dexscreener) return json(route, { error: "fail" }, opts.fail.dexscreener, opts.fail.retryAfter ? { "retry-after": String(opts.fail.retryAfter) } : {});
    const tokenMatch = url.pathname.match(/\/tokens\/([^/]+)$/);
    if (tokenMatch) {
      const t = byMint.get(tokenMatch[1]);
      return json(route, { schemaVersion: "1.0.0", pairs: t ? t.pools.filter((p) => p.onDex).map((p) => dexPair(t, p)) : null });
    }
    const pairMatch = url.pathname.match(/\/pairs\/solana\/([^/]+)$/);
    if (pairMatch) {
      const hit = byPool.get(pairMatch[1]);
      return json(route, { pairs: hit ? [dexPair(hit.t, hit.p)] : null, pair: hit ? dexPair(hit.t, hit.p) : null });
    }
    return json(route, { pairs: null });
  });

  for (const [host, type] of [["dlmm.datapi.meteora.ag", "DLMM"], ["damm-v2.datapi.meteora.ag", "DAMM v2"]]) {
    await context.route(`https://${host}/**`, async (route) => {
      const url = new URL(route.request().url());
      calls.push({ api: type, path: url.pathname + url.search, at: Date.now() });
      await delay();
      if (opts.fail?.meteora) return json(route, { error: "fail" }, opts.fail.meteora);
      const walletReply = walletAnswer(opts.wallets || [], type, url);
      if (walletReply) return json(route, walletReply);
      if (url.pathname === "/pools") {
        const t = byMint.get(url.searchParams.get("query"));
        const data = t ? t.pools.filter((p) => p.type === type).map((p) => datapiPool(t, p)) : [];
        return json(route, { total: data.length, pages: 1, current_page: 1, page_size: 100, data });
      }
      const m = url.pathname.match(/^\/pools\/([^/]+)$/);
      const hit = m && byPool.get(m[1]);
      if (hit && hit.p.type === type) return json(route, datapiPool(hit.t, hit.p));
      return json(route, { error: "not found" }, 404);
    });
  }

  for (const rpcHost of ["https://solana-rpc.publicnode.com/**", "https://api.mainnet-beta.solana.com/**"]) {
    await context.route(rpcHost, async (route) => {
      const body = route.request().postDataJSON();
      calls.push({ api: "rpc", path: body?.method, at: Date.now() });
      await delay();
      if (opts.fail?.rpc) return json(route, { error: "fail" }, 503);
      if (body?.method === "getAccountInfo") {
        const t = byMint.get(body.params[0]);
        return json(route, { jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: t ? mintAccount(t) : null } });
      }
      if (body?.method === "getTransaction") {
        const tx = strategyAnswers(opts.wallets || []).transaction(body.params[0]);
        return json(route, { jsonrpc: "2.0", id: body.id, result: tx });
      }
      if (body?.method === "getMultipleAccounts") {
        // base64: the bin chart's accounts (src/bg/bins.js); jsonParsed: Quick Fill's token accounts (none)
        const accounts = body.params[1]?.encoding === "base64" ? await binAccounts(opts.wallets || []) : new Map();
        const value = body.params[0].map((a) => (accounts.has(a)
          ? { data: [accounts.get(a).toString("base64"), "base64"], owner: DLMM_PROGRAM, lamports: 1, executable: false }
          : null));
        return json(route, { jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value } });
      }
      return json(route, { jsonrpc: "2.0", id: body?.id, error: { code: -32601, message: "not mocked" } });
    });
  }

  await mockTelegram(context, calls, opts);
  await mockDiscord(context, calls, opts);
  return { calls };
}

// Telegram is always mocked: no real message ever leaves the test.
// opts.telegramError (read per request): answer like Telegram does for a failed send, e.g. "Bad Request: chat not found"
async function mockTelegram(context, calls = [], opts = {}) {
  await context.route("https://api.telegram.org/**", async (route) => {
    const req = route.request();
    calls.push({ api: "telegram", path: "sendMessage", body: req.postDataJSON(), at: Date.now() });
    const body = opts.telegramError
      ? { ok: false, error_code: 400, description: opts.telegramError }
      : { ok: true, result: { message_id: 1 } };
    await route.fulfill({ status: opts.telegramError ? 400 : 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  return calls;
}

// Discord's REST API is always mocked too (DM channel, message). Playwright can't route the service
// worker's WebSockets, so a Discord test marks its bot as logged in (metagent_dc_identified) and the
// Gateway is never contacted.
// opts.discordError (read per request): { status, code, message } for a refused message, e.g. DMs closed (50007)
const DISCORD_DM_CHANNEL = "111111111111111111";
async function mockDiscord(context, calls = [], opts = {}) {
  await context.route("https://discord.com/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api\/v\d+/, "");
    calls.push({ api: "discord", path, auth: req.headers().authorization || "", body: req.postDataJSON(), at: Date.now() });
    let status = 200;
    let body;
    if (path === "/users/@me/channels") body = { id: DISCORD_DM_CHANNEL, type: 1 };
    else if (path === `/channels/${DISCORD_DM_CHANNEL}/messages` && opts.discordError) {
      status = opts.discordError.status;
      body = { code: opts.discordError.code, message: opts.discordError.message };
    } else if (path === `/channels/${DISCORD_DM_CHANNEL}/messages`) body = { id: "222222222222222222" };
    else [status, body] = [404, { code: 0, message: "404: Not Found" }];
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return calls;
}

// ── Host pages ──
// A small SPA: links change the URL with pushState, like the real trading sites
function hostPageHtml(title) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px system-ui;margin:0;padding:24px;min-height:200vh;background:#fff;color:#111}</style></head>
<body><h1 id="page-title">${title}</h1><nav id="links"></nav>
<script>
  window.go = (p) => { history.pushState({}, "", p); document.getElementById("page-title").textContent = p; };
</script></body></html>`;
}

// Hosts the extension itself fetches (src/manifest.json host_permissions). The host-page stub below
// matches any subdomain of the trading sites, which also covers `api.dexscreener.com` — answering it
// with a 204 silently removed DexScreener from the live suite, which still passed because the Meteora
// search alone fills the pool cards. These hosts are never answered by the host-page stub: mocked
// tests mock them explicitly (mockApis, registered later, so it runs first), live tests reach the
// real API.
const EXTENSION_API_HOSTS = /^https?:\/\/(metagent-proxy\.metagent\.workers\.dev|api\.dexscreener\.com|[a-z0-9-]+\.datapi\.meteora\.ag|solana-rpc\.publicnode\.com|api\.mainnet-beta\.solana\.com|api\.telegram\.org|discord\.com)\//;

async function stubHostPages(context) {
  const hosts = /^https?:\/\/(?:[a-z0-9-]+\.)*(dexscreener\.com|birdeye\.so|gmgn\.ai|pump\.fun|jup\.ag|solscan\.io|axiom\.trade)\//;
  await context.route(hosts, (route) => {
    const req = route.request();
    if (EXTENSION_API_HOSTS.test(req.url())) return route.fallback();
    if (req.resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
    return route.fulfill({ status: 200, contentType: "text/html", body: hostPageHtml(new URL(req.url()).hostname) });
  });
}

// ── Account API (src/bg/account.js) ──
// A small in-memory stand-in for metagent-api, installed on every test context so no test ever
// reaches the real server. opts.down: every call fails with 503. Returns the state for assertions;
// call it again in a test to replace it (Playwright uses the newest matching route first).
async function fakeAccountApi(context, opts = {}) {
  const state = { accounts: new Map(), devices: new Map(), stats: new Map(), calls: [], down: !!opts.down };
  const rand = (n) => Array.from({ length: n }, () => "ABCDEFGHJKMNPQRSTVWXYZ0123456789"[Math.floor(Math.random() * 32)]).join("");
  const token = () => Array.from({ length: 43 }, () => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"[Math.floor(Math.random() * 64)]).join("");
  const core = (k) => String(k || "").toUpperCase().replace(/[\s-]/g, "").replace(/^MA/, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  const today = () => new Date().toISOString().slice(0, 10);
  const newDevice = (accountId, installId, label) => {
    const d = { id: "dev_" + rand(16), accountId, installId, label: label || null, token: token(), firstSeen: Date.now(), lastSeen: Date.now(), country: "DE", removed: false };
    state.devices.set(d.id, d);
    return d;
  };
  const byToken = (req) => {
    const m = /^Bearer (.+)$/.exec(req.headers()["authorization"] || "");
    return m ? [...state.devices.values()].find((d) => d.token === m[1] && !d.removed) || null : null;
  };
  await context.route("https://metagent-api.metagent.workers.dev/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const body = (() => { try { return JSON.parse(req.postData() || "null"); } catch { return null; } })();
    state.calls.push({ method: req.method(), path: url.pathname, body, at: Date.now() });
    const json = (status, data) => route.fulfill({ status, contentType: "application/json", body: data === undefined ? "" : JSON.stringify(data) });
    if (state.down) return json(503, { error: "internal" });
    const p = url.pathname;
    if (p === "/v1/auth/anonymous") {
      if ([...state.devices.values()].some((d) => d.installId === body?.installId && !d.removed)) return json(409, { error: "install_exists" });
      const accountKey = "MA-" + rand(24).match(/.{4}/g).join("-");
      const acc = { id: "acc_" + rand(16), key: core(accountKey), plan: "free" };
      state.accounts.set(acc.id, acc);
      const d = newDevice(acc.id, body?.installId, body?.label);
      return json(201, { accountId: acc.id, accountKey, deviceId: d.id, deviceToken: d.token });
    }
    if (p === "/v1/auth/restore") {
      const acc = [...state.accounts.values()].find((a) => a.key === core(body?.accountKey));
      if (!acc) return json(401, { error: "invalid_key" });
      const caller = byToken(req);
      const taken = [...state.devices.values()].find((d) => d.installId === body?.installId && !d.removed);
      if (taken && taken !== caller) return json(409, { error: "install_exists" });
      if (taken) taken.removed = true;
      const d = newDevice(acc.id, body?.installId, body?.label);
      return json(201, { accountId: acc.id, deviceId: d.id, deviceToken: d.token });
    }
    const dev = byToken(req);
    if (!dev) return json(401, { error: "unauthorized" });
    dev.lastSeen = Date.now();
    if (p === "/v1/me") return json(200, { accountId: dev.accountId, deviceId: dev.id, plan: state.accounts.get(dev.accountId)?.plan || "free", planExpiresAt: null });
    if (p === "/v1/stats" && req.method() === "POST") {
      for (const e of body?.days || []) {
        const k = `${dev.accountId}|${dev.id}|${e.day}`;
        const old = state.stats.get(k) || { scans: 0, opens: 0 };
        state.stats.set(k, { scans: Math.max(old.scans, e.scans), opens: Math.max(old.opens, e.opens) });
      }
      return json(200, { stored: (body?.days || []).length, ignored: 0 });
    }
    if (p === "/v1/stats") {
      const sums = new Map();
      for (const [k, v] of state.stats) {
        const [acc, , day] = k.split("|");
        if (acc !== dev.accountId) continue;
        const cur = sums.get(day) || { day, scans: 0, opens: 0 };
        cur.scans += v.scans; cur.opens += v.opens;
        sums.set(day, cur);
      }
      const days = [...sums.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
      const total = days.reduce((t, d) => ({ scans: t.scans + d.scans, opens: t.opens + d.opens }), { scans: 0, opens: 0 });
      const from = new Date(Date.now() - 364 * 86400000).toISOString().slice(0, 10);
      return json(200, { from, to: today(), days, total });
    }
    if (p === "/v1/activity") return route.fulfill({ status: 204 });
    if (p === "/v1/devices") {
      const list = [...state.devices.values()].filter((d) => d.accountId === dev.accountId && !d.removed)
        .sort((a, b) => b.lastSeen - a.lastSeen)
        .map((d) => ({ id: d.id, label: d.label, firstSeen: d.firstSeen, lastSeen: d.lastSeen, country: d.country, current: d.id === dev.id }));
      return json(200, { devices: list });
    }
    const m = p.match(/^\/v1\/devices\/([^/]+)$/);
    if (m && req.method() === "DELETE") {
      const d = state.devices.get(m[1]);
      if (!d || d.removed || d.accountId !== dev.accountId) return json(404, { error: "not_found" });
      d.removed = true;
      return route.fulfill({ status: 204 });
    }
    return json(404, { error: "not_found" });
  });
  return state;
}

// ── Fixtures ──
const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use, testInfo) => {
    process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
    const viewport = testInfo.project.use.viewport || { width: 1280, height: 800 };
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      viewport,
      colorScheme: testInfo.project.use.colorScheme || "light",
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await stubHostPages(context);
    context.accountApi = await fakeAccountApi(context); // never the real account server
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker");
    await use(sw);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(serviceWorker.url().split("/")[2]);
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] || (await context.newPage());
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
    page.metagentErrors = errors;
    await use(page);
  },
});

// ── Helpers working inside the shadow root ──
const HOST = "metagent-host";

// [actual, expected] computed values of `prop` on the element: expected is `cssValue` (e.g. a var() with
// its fallback) resolved by a probe placed next to the element, so it follows the active preset
const computedVsExpected = (locator, prop, cssValue) => locator.evaluate((el, [prop, cssValue]) => {
  const probe = document.createElement("span");
  probe.style.setProperty(prop, cssValue);
  el.parentNode.append(probe);
  const expected = getComputedStyle(probe).getPropertyValue(prop);
  probe.remove();
  return [getComputedStyle(el).getPropertyValue(prop), expected];
}, [prop, cssValue]);
const inShadow = (page, selector) => page.locator(`${HOST} ${selector}`); // Playwright CSS pierces open shadow roots

// Ready means usable, not just present: the widget slides in, and while the host's visibility flips
// to visible after its stylesheets load, the header buttons (transition: all) are still visibility:
// hidden for a moment, so focus() on one silently does nothing. Wait until both have settled.
async function waitForWidget(page) {
  await expect(inShadow(page, "#metagent-widget")).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => {
    const root = document.querySelector("metagent-host")?.shadowRoot;
    const widget = root?.getElementById("metagent-widget");
    if (!widget) return false;
    const settled = widget.getAnimations().every((a) => a.playState !== "running");
    return settled && [...root.querySelectorAll("#metagent-header button")].every((b) => getComputedStyle(b).visibility === "visible");
  }, null, { timeout: 15000 });
}

// The toolbar popup, opened as its own page at its real size (420 × 600). `tab` clicks a nav tab,
// `section` then a row of the Settings or Alerts list.
// Shows a popup page: a nav tab, Stats through its row in Account, Alerts through its row in Settings
async function showPopupTab(popup, tab) {
  const navTab = tab === "stats" ? "account" : tab === "alerts" ? "settings" : tab;
  await popup.locator(`#metagent-popup-tab-${navTab}`).click();
  if (tab === "stats") await popup.locator("#metagent-popup-account-row-stats").click();
  if (tab === "alerts") await popup.locator("#metagent-popup-row-alerts").click();
  await expect(popup.locator(`#metagent-popup-tab-${navTab}`)).toHaveAttribute("aria-selected", "true");
}

// Collects errors like the page fixture (popup.metagentErrors).
async function openPopup(context, extensionId, { tab = null, section = null, query = "" } = {}) {
  const popup = await context.newPage();
  const errors = [];
  popup.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  popup.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  popup.metagentErrors = errors;
  await popup.setViewportSize({ width: 420, height: 600 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html${query}`);
  await expect(popup.locator("#metagent-popup-tab-account")).toBeVisible();
  if (tab) await showPopupTab(popup, tab);
  // Settings and Alerts show a list first; `section` opens one of its rows
  if (section) await popup.locator(`#metagent-popup-row-${section}`).click();
  return popup;
}

async function storageGet(serviceWorker, keys) {
  return serviceWorker.evaluate((k) => chrome.storage.local.get(k), keys);
}
async function storageSet(serviceWorker, values) {
  return serviceWorker.evaluate((v) => chrome.storage.local.set(v), values);
}

export {
  test, expect, token, wallet, mockApis, fakeAccountApi, mockTelegram, mockDiscord, address, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet, openPopup, showPopupTab,
  datapiPool, dexPair, WSOL, USDC,
};
