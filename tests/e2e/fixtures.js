// @ts-check
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import { loadBackground } from "../load.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = process.env.METAGENT_EXTENSION_PATH ? path.resolve(process.env.METAGENT_EXTENSION_PATH) : path.resolve(__dirname, "../../dist");
const WSOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SPL_TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const EXTENSION_API_HOSTS = /^https?:\/\/(metagent-proxy\.metagent\.workers\.dev|api\.dexscreener\.com|[a-z0-9-]+\.datapi\.meteora\.ag|solana-rpc\.publicnode\.com|api\.mainnet-beta\.solana\.com|api\.telegram\.org|discord\.com)\//;
const HOST = "metagent-host";
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58(bytes) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")), out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
  return out;
}
function address(seed) {
  const b = crypto.createHash("sha256").update(String(seed)).digest();
  b[0] = b[0] || 1;
  return base58(b);
}

function token({ seed, symbol = "TEST", name = "Test Token", pools = [], freezeAuthority = null, holders = 5000, marketCap = 2_000_000, createdHoursAgo = 72, price = 0.01 }) {
  const mint = address(`mint:${seed}`);
  return {
    seed, mint, symbol, name, freezeAuthority, holders, marketCap, createdHoursAgo, price,
    pools: pools.map((p, i) => {
      const quoteMint = p.quote === "USDC" ? USDC : p.quote && p.quote !== "SOL" ? p.quote : WSOL;
      const quoteSymbol = p.quote === "USDC" ? "USDC" : p.quote && p.quote !== "SOL" ? (p.quoteSymbol || "ODD") : "SOL";
      const quoteUsd = quoteMint === USDC ? 1 : quoteMint === WSOL ? 150 : (p.quoteUsd ?? 2);
      return {
        ...p, address: address(`pool:${seed}:${i}`), quoteMint, quoteSymbol, quoteUsd, onDex: p.onDex !== false,
        tvl: p.tvl ?? 50_000 / (i + 1), volume: p.volume ?? 200_000 / (i + 1), fee24h: p.fee24h === undefined ? 500 / (i + 1) : p.fee24h,
        baseFee: p.baseFee === undefined ? 0.25 : p.baseFee, binStep: p.type === "DLMM" || p.type === "DLMM Pro" ? ("binStep" in p ? p.binStep : (p.type === "DLMM Pro" ? 10 : 80)) : null, price: p.price ?? price,
      };
    }),
  };
}

function datapiPool(t, p) {
  const ratio = p.tvl > 0 && p.fee24h != null ? (p.fee24h / p.tvl) * 100 : 0;
  return {
    address: p.address, name: `${t.symbol}-${p.quoteSymbol}`,
    token_x: { address: t.mint, symbol: t.symbol, name: t.name, decimals: 6, price: p.price, holders: t.holders, market_cap: t.marketCap, freeze_authority_disabled: !t.freezeAuthority, is_verified: true },
    token_y: { address: p.quoteMint, symbol: p.quoteSymbol, name: p.quoteSymbol, decimals: p.quoteMint === USDC ? 6 : 9, price: p.quoteUsd, is_verified: true },
    created_at: Math.floor(Date.now() / 1000 - t.createdHoursAgo * 3600),
    pool_config: p.type === "DLMM" ? { bin_step: p.binStep, base_fee_pct: p.baseFee } : p.type === "DLMM Pro" ? { tick_spacing: p.binStep, base_fee_pct: p.baseFee } : { base_fee_pct: p.baseFee },
    tvl: p.tvl, current_price: p.price / p.quoteUsd, apr: ratio, fee_tvl_ratio: { "24h": ratio }, fees: { "24h": p.fee24h }, volume: { "24h": p.volume }, is_blacklisted: p.isBlacklisted === true,
  };
}

function dexPair(t, p) {
  return {
    chainId: "solana", dexId: "meteora", labels: p.type === "DLMM" ? ["DLMM"] : p.type === "DLMM Pro" ? ["DLMM Pro"] : p.type === "DAMM v1" ? ["DYN"] : ["DYN2"],
    pairAddress: p.address, baseToken: { address: t.mint, name: t.name, symbol: t.symbol }, quoteToken: { address: p.quoteMint, name: p.quoteSymbol, symbol: p.quoteSymbol },
    priceNative: String(p.price / p.quoteUsd), priceUsd: String(p.price), volume: { h24: p.volume }, priceChange: { h24: p.change ?? 4.2 },
    liquidity: { usd: p.tvl }, marketCap: t.marketCap, fdv: t.marketCap, pairCreatedAt: Date.now() - t.createdHoursAgo * 3600e3,
  };
}

function wallet({ seed, closed = 24, symbols = ["TEST"], empty = 0, extraOpen = 0, proOpen = [], proClosed = [], proInfo = {}, dlmmLimitOrders = [], proLimitOrders = [] }) {
  const now = Math.floor(Date.now() / 1000), addr = address(`wallet:${seed}`);
  const row = (id, { createdAt, closedAt = null, pnl = 1.5, pnlSol = pnl / 100, value = 120 }) => ({
    positionAddress: address(`position:${seed}:${id}`), isClosed: closedAt != null, createdAt, closedAt, isOutOfRange: false,
    minPrice: "1", maxPrice: String(1.008 ** 20), lowerBinId: -510, upperBinId: -490, poolActivePrice: "1.05",
    pnlUsd: String(pnl), pnlPctChange: String(pnl / 2), pnlSol: String(pnlSol), pnlSolPctChange: String(pnlSol * 50), feePerTvl24h: String(value / 250),
    allTimeDeposits: { total: { usd: "250", sol: "1.7" } }, allTimeWithdrawals: { total: { usd: "240", sol: "1.65" } }, allTimeFees: { total: { usd: "3.2", sol: "0.022" } },
    unrealizedPnl: closedAt == null ? { balances: value, balancesSol: String(value / 150), balanceTokenX: { amount: String(value / 2), usd: String(value / 2), amountSol: String(value / 300) }, balanceTokenY: { amount: String(value / 300), usd: String(value / 2), amountSol: String(value / 300) }, unclaimedFeeTokenX: { amount: "0.4", usd: "0.4", amountSol: "0.003" } } : undefined,
  });
  const meta = (pool, symbol, mint, extra = {}) => ({ poolAddress: pool, tokenX: symbol, tokenXMint: mint, tokenY: "SOL", tokenYMint: WSOL, binStep: 80, baseFee: 0.8, ...extra });
  const closedPools = [];
  for (let i = 0; i * 4 < closed; i++) {
    const symbol = symbols[i % symbols.length], lastClosedAt = now - 3600 * (i + 1), rows = [];
    for (let k = 0; k < 4 && i * 4 + k < closed; k++) { const ca = lastClosedAt - 300 * k; rows.push(row(`${i}:${k}`, { createdAt: ca - 1800, closedAt: ca, pnl: k === 1 ? -0.8 : 1.5 })); }
    closedPools.push({ meta: meta(address(`wallet-pool:${seed}:${i}`), symbol, address(`wallet-mint:${symbol}`), { lastClosedAt }), rows });
  }
  const damm = (id, { createdAt, closedAt = null }) => ({
    position_address: address(`damm-position:${seed}:${id}`), pool_address: address(`damm-pool:${seed}`), is_closed: closedAt != null,
    created_at: createdAt, closed_at: closedAt, token_x: { address: address("wallet-mint:DAMMY"), symbol: "DAMMY" }, token_y: { address: WSOL, symbol: "SOL" },
    total_deposits: { amount_x_usd: 50, amount_y_usd: 50 }, total_withdraws: { amount_x_usd: 45, amount_y_usd: 50 }, total_claimed_fees: { amount_x_usd: 1, amount_y_usd: 1 },
    pnl: -2, pnl_change_pct: -2, pnl_sol: -0.02, pnl_sol_pct_change: -2, unrealized_pnl: 0.5, unrealized_pnl_change_pct: 0.5,
    current_position: closedAt == null ? { current_deposits: { amount_x: 6000, amount_x_usd: 60, amount_y: 0.27, amount_y_usd: 40 }, unclaimed_fees: { amount_x: 20, amount_x_usd: 0.2, amount_y: 0.0007, amount_y_usd: 0.1 } } : undefined,
  });
  return {
    address: addr,
    dlmmOpen: { meta: meta(address(`wallet-pool:${seed}:open`), "TEST", address("wallet-mint:TEST")), rows: [row("open", { createdAt: now - 600, pnlSol: -0.012 }), ...Array.from({ length: extraOpen }, (_, k) => row(`open:${k}`, { createdAt: now - 86400 * (k + 1), value: 40 + k })), ...Array.from({ length: empty }, (_, k) => row(`empty:${k}`, { createdAt: now - 60 * (k + 1), value: 0 }))] },
    dlmmClosed: closedPools, dammOpen: [damm("open", { createdAt: now - 900 })],
    dammClosed: [0, 1, 2].map((k) => damm(k, { createdAt: now - 7000 * (k + 1) - 900, closedAt: now - 7000 * (k + 1) })),
    proOpen, proClosed, proInfo, dlmmLimitOrders, proLimitOrders,
  };
}

function rebalanceInstruction(shape) {
  const b = [92, 4, 176, 193, 119, 185, 83, 9];
  const int = (v, n) => { let x = BigInt.asUintN(n * 8, BigInt(v)); for (let i = 0; i < n; i++) { b.push(Number(x & 0xffn)); x >>= 8n; } };
  int(-500, 4); int(10, 2); int(0, 1); int(0, 1); for (let i = 0; i < 4; i++) int(0, 8); int(0, 1); b.push(...new Array(31).fill(0));
  int(0, 4); int(1, 4); int(-20, 4); int(0, 4); int(0, 8); int(shape === "Bid-Ask" ? 1 : 100, 8); int(0, 8); int(shape === "Bid-Ask" ? 10 : 0, 8);
  int(0, 1); int(0, 1); b.push(...new Array(16).fill(0));
  return base58(Uint8Array.from(b));
}

function strategyAnswers(wallets) {
  const shapes = new Map();
  for (const w of wallets) {
    for (const r of w.dlmmOpen.rows) shapes.set(r.positionAddress, "Spot");
    w.dlmmClosed.forEach((c, i) => c.rows.forEach((r) => shapes.set(r.positionAddress, i % 2 ? "Spot" : "Bid-Ask")));
  }
  return {
    events: (pos) => (shapes.has(pos) ? { events: [{ eventType: "add", signature: `sig:${pos}`, amountXUsd: "0", amountYUsd: "250", positionAddress: pos }] } : null),
    transaction: (sig) => { const pos = sig.slice(4); return shapes.has(pos) ? { transaction: { message: { instructions: [{ programId: DLMM_PROGRAM, accounts: [pos], data: rebalanceInstruction(shapes.get(pos)) }] } }, meta: { innerInstructions: [] } } : null; },
  };
}

const ACTIVE_BIN = -504;
let solanaHelpers = null;
async function binAccounts(wallets) {
  solanaHelpers ||= loadBackground().solana;
  const { findProgramAddress, base58Decode } = solanaHelpers, out = new Map();
  const u128 = (buf, at, v) => { buf.writeBigUInt64LE(BigInt(v) & ((1n << 64n) - 1n), at); buf.writeBigUInt64LE(BigInt(v) >> 64n, at + 8); };
  for (const w of wallets) {
    const pool = w.dlmmOpen.meta.poolAddress, row0 = w.dlmmOpen.rows[0], posAddr = row0.positionAddress;
    const lower = Number.isInteger(row0.lowerBinId) ? row0.lowerBinId : -510, upper = Number.isInteger(row0.upperBinId) ? row0.upperBinId : -490;
    const pos = Buffer.alloc(8120); Buffer.from([117, 176, 212, 199, 245, 180, 133, 182]).copy(pos, 0); Buffer.from(base58Decode(pool)).copy(pos, 8);
    for (let i = 0; i <= upper - lower; i++) u128(pos, 72 + i * 16, 1000); pos.writeInt32LE(lower, 7912); pos.writeInt32LE(upper, 7916); out.set(posAddr, pos);
    const pair = Buffer.alloc(904); Buffer.from([33, 11, 49, 98, 181, 101, 177, 13]).copy(pair, 0); pair.writeInt32LE(ACTIVE_BIN, 76); pair.writeUInt16LE(80, 80); out.set(pool, pair);
    for (const index of new Set([Math.floor(lower / 70), Math.floor(upper / 70)])) {
      const arr = Buffer.alloc(56 + 70 * 144); Buffer.from([92, 142, 92, 220, 5, 148, 70, 181]).copy(arr, 0); arr.writeBigInt64LE(BigInt(index), 8); Buffer.from(base58Decode(pool)).copy(arr, 24);
      for (let id = Math.max(lower, index * 70); id <= Math.min(upper, index * 70 + 69); id++) {
        const at = 56 + (id - index * 70) * 144, val = 1000 * (1 + Math.abs(id - ACTIVE_BIN) * 0.15);
        arr.writeBigUInt64LE(BigInt(id >= ACTIVE_BIN ? Math.round((id === ACTIVE_BIN ? val / 2 : val) / 1.008 ** id) : 0), at);
        arr.writeBigUInt64LE(BigInt(id <= ACTIVE_BIN ? Math.round(id === ACTIVE_BIN ? val / 2 : val) : 0), at + 8);
        u128(arr, at + 32, 1000);
      }
      out.set(await findProgramAddress([new TextEncoder().encode("bin_array"), base58Decode(pool), new Uint8Array(new BigInt64Array([BigInt(index)]).buffer)], base58Decode(DLMM_PROGRAM)), arr);
    }
  }
  return out;
}

function limitOrderAnswer(groups, p, url) {
  const page = Number(url.searchParams.get("page") || 1), size = Number(url.searchParams.get("page_size") || 100);
  if (p.endsWith("/limit_orders/open/pools")) {
    const data = groups.slice((page - 1) * size, page * size).map((c) => ({ pool: c.pool, total_orders: c.rows.length }));
    return { total: groups.length, pages: Math.ceil(groups.length / size), current_page: page, page_size: size, data };
  }
  const poolAddr = p.match(/\/limit_orders\/open\/pools\/([^/]+)$/)?.[1];
  if (!poolAddr) return null;
  const hit = groups.find((c) => c.pool?.pool_address === poolAddr);
  const rows = hit ? hit.rows : [];
  return {
    pool: hit?.pool || null, current_pool_price: hit?.current_pool_price ?? null,
    total: rows.length, pages: Math.ceil(rows.length / size), current_page: page, page_size: size,
    data: rows.slice((page - 1) * size, page * size),
  };
}

function walletAnswer(wallets, type, url) {
  const p = url.pathname, ev = type === "DLMM" && p.match(/^\/positions\/([^/]+)\/historical$/)?.[1];
  if (ev) return strategyAnswers(wallets).events(ev) || { events: [] };
  const user = url.searchParams.get("user") || p.match(/^\/wallets\/([^/]+)\//)?.[1], w = wallets.find((x) => x.address === user);
  if (type === "DLMM") {
    if (p.includes("/limit_orders/")) return limitOrderAnswer(w?.dlmmLimitOrders || [], p, url);
    if (p === "/portfolio/open") return { pools: w ? [w.dlmmOpen.meta] : [], total: { totalPositions: w ? 1 : 0, pnl: "1.5", balances: "120" }, hasNext: false };
    if (p === "/portfolio") {
      const page = Number(url.searchParams.get("page") || 1), size = Number(url.searchParams.get("page_size") || 20), all = w ? w.dlmmClosed : [];
      const sum = (c, f) => String(c.rows.filter((r) => r.isClosed).reduce((n, r) => n + Number(f(r) || 0), 0));
      return {
        pools: all.slice((page - 1) * size, page * size).map((c) => ({ ...c.meta, totalFee: sum(c, (r) => r.allTimeFees?.total?.usd), totalFeeSol: sum(c, (r) => r.allTimeFees?.total?.sol), totalDeposit: sum(c, (r) => r.allTimeDeposits?.total?.usd), totalDepositSol: sum(c, (r) => r.allTimeDeposits?.total?.sol) })),
        hasNext: page * size < all.length, totalCount: all.length, pageSize: size, totalPositions: all.reduce((n, c) => n + c.rows.filter((r) => r.isClosed).length, 0),
      };
    }
    if (p === "/portfolio/total") return { totalPnlUsd: w ? "42.5" : "0", totalPnlSol: w ? "0.3" : "0", totalClosedPositions: w ? w.dlmmClosed.reduce((n, c) => n + c.rows.length, 0) : 0 };
    const pool = p.match(/^\/positions\/([^/]+)\/pnl$/)?.[1];
    if (pool && w) {
      const hit = pool === w.dlmmOpen.meta.poolAddress ? w.dlmmOpen : w.dlmmClosed.find((c) => c.meta.poolAddress === pool), st = url.searchParams.get("status") || "all";
      return { positions: (hit ? hit.rows : []).filter((r) => st === "all" || (st === "closed") === r.isClosed), hasNext: false };
    }
    return null;
  }
  if (type === "DLMM Pro") {
    if (p.includes("/limit_orders/")) return limitOrderAnswer(w?.proLimitOrders || [], p, url);
    if (p === `/wallets/${user}/positions/pools`) {
      const status = url.searchParams.get("status") || "open", page = Number(url.searchParams.get("page") || 1), size = Number(url.searchParams.get("page_size") || 100);
      const all = w ? (status === "closed" ? w.proClosed : w.proOpen) || [] : [];
      const data = all.slice((page - 1) * size, page * size).map((c) => c.meta);
      return { total: all.length, pages: Math.ceil(all.length / size), current_page: page, page_size: size, data };
    }
    const proPool = p.match(/^\/wallets\/[^/]+\/positions\/pools\/([^/]+)$/)?.[1];
    if (proPool && w) {
      const matched = [...(w.proOpen || []), ...(w.proClosed || [])].filter((c) => c.meta?.pool_address === proPool);
      const st = url.searchParams.get("status") || "all", page = Number(url.searchParams.get("page") || 1), size = Number(url.searchParams.get("page_size") || 100);
      const rows = matched.flatMap((c) => c.rows).filter((r) => st === "all" || (st === "closed") === (r.is_closed === true));
      const data = rows.slice((page - 1) * size, page * size);
      return { total: rows.length, pages: Math.ceil(rows.length / size), current_page: page, page_size: size, data };
    }
    const infoAddr = p.match(/^\/pools\/([^/]+)$/)?.[1];
    if (infoAddr) {
      const info = wallets.map((x) => x.proInfo?.[infoAddr]).find(Boolean);
      if (info) return info;
    }
    return null;
  }
  if (p.endsWith("/open_positions")) return { data: w ? w.dammOpen : [], total: { pnl: 0.5, balances: 100 }, total_positions: w ? w.dammOpen.length : 0, next_cursor: null };
  if (p.endsWith("/closed_positions")) return { data: w ? w.dammClosed : [], next_cursor: null };
  if (p.match(/^\/wallets\/[^/]+\/total$/)) return { total_pnl_usd: "-6", total_pnl_sol: -0.06, total_closed_positions: w ? w.dammClosed.length : 0 };
  return null;
}

async function mockApis(context, tokens, opts = {}) {
  const calls = [], byMint = new Map(tokens.map((t) => [t.mint, t])), byPool = new Map();
  for (const t of tokens) for (const p of t.pools) byPool.set(p.address, { t, p });
  const delay = () => (opts.delayMs ? new Promise((r) => setTimeout(r, opts.delayMs)) : null);
  const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", ...headers }, body: JSON.stringify(body) });

  await context.route("https://metagent-proxy.metagent.workers.dev/**", async (route) => {
    const url = new URL(route.request().url()), [, kind, mint, sub] = url.pathname.split("/").filter(Boolean);
    calls.push({ api: "coingecko", path: url.pathname, at: Date.now() });
    if (opts.coingeckoInfo && kind === "token" && sub === "info" && byMint.has(mint)) return json(route, { data: { attributes: { address: mint, ...opts.coingeckoInfo } } });
    if (opts.coingecko && kind === "token" && !sub && byMint.has(mint)) return json(route, { data: { attributes: { address: mint, price_usd: "0.001", market_cap_usd: "4200000", fdv_usd: "5000000" } } });
    return json(route, { error: "not_found" }, 404);
  });
  await context.route("https://api.dexscreener.com/**", async (route) => {
    const url = new URL(route.request().url()); calls.push({ api: "dexscreener", path: url.pathname, at: Date.now() }); await delay();
    if (opts.fail?.dexscreener) return json(route, { error: "fail" }, opts.fail.dexscreener, opts.fail.retryAfter ? { "retry-after": String(opts.fail.retryAfter) } : {});
    const tm = url.pathname.match(/\/tokens\/([^/]+)$/), pm = url.pathname.match(/\/pairs\/solana\/([^/]+)$/);
    if (tm) { const t = byMint.get(tm[1]); return json(route, { schemaVersion: "1.0.0", pairs: t ? t.pools.filter((p) => p.onDex).map((p) => dexPair(t, p)) : null }); }
    if (pm) { const h = byPool.get(pm[1]); return json(route, { pairs: h ? [dexPair(h.t, h.p)] : null, pair: h ? dexPair(h.t, h.p) : null }); }
    return json(route, { pairs: null });
  });
  for (const [host, type] of [["dlmm.datapi.meteora.ag", "DLMM"], ["dlmm-pro.datapi.meteora.ag", "DLMM Pro"], ["damm-v2.datapi.meteora.ag", "DAMM v2"]]) {
    await context.route(`https://${host}/**`, async (route) => {
      const url = new URL(route.request().url()); calls.push({ api: type, path: url.pathname + url.search, at: Date.now() }); await delay();
      if (opts.fail?.meteora) return json(route, { error: "fail" }, opts.fail.meteora);
      const wr = walletAnswer(opts.wallets || [], type, url);
      if (wr) return json(route, wr);
      if (url.pathname === "/pools") { const t = byMint.get(url.searchParams.get("query")), data = t ? t.pools.filter((p) => p.type === type).map((p) => datapiPool(t, p)) : []; return json(route, { total: data.length, pages: 1, current_page: 1, page_size: 100, data }); }
      const m = url.pathname.match(/^\/pools\/([^/]+)$/), hit = m && byPool.get(m[1]);
      return hit && hit.p.type === type ? json(route, datapiPool(hit.t, hit.p)) : json(route, { error: "not found" }, 404);
    });
  }
  for (const rpcHost of ["https://solana-rpc.publicnode.com/**", "https://api.mainnet-beta.solana.com/**"]) {
    await context.route(rpcHost, async (route) => {
      const body = route.request().postDataJSON(); calls.push({ api: "rpc", path: body?.method, at: Date.now() }); await delay();
      if (opts.fail?.rpc) return json(route, { error: "fail" }, 503);
      if (body?.method === "getAccountInfo") { const t = byMint.get(body.params[0]); return json(route, { jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: t ? { owner: SPL_TOKEN, data: { parsed: { type: "mint", info: { freezeAuthority: t.freezeAuthority, mintAuthority: null, decimals: 6, supply: "1000000000" } } } } : null } }); }
      if (body?.method === "getTransaction") return json(route, { jsonrpc: "2.0", id: body.id, result: strategyAnswers(opts.wallets || []).transaction(body.params[0]) });
      if (body?.method === "getMultipleAccounts") { const accts = body.params[1]?.encoding === "base64" ? await binAccounts(opts.wallets || []) : new Map(); return json(route, { jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: body.params[0].map((a) => (accts.has(a) ? { data: [accts.get(a).toString("base64"), "base64"], owner: DLMM_PROGRAM, lamports: 1, executable: false } : null)) } }); }
      return json(route, { jsonrpc: "2.0", id: body?.id, error: { code: -32601, message: "not mocked" } });
    });
  }
  await mockTelegram(context, calls, opts); await mockDiscord(context, calls, opts);
  return { calls };
}

async function mockTelegram(context, calls = [], opts = {}) {
  await context.route("https://api.telegram.org/**", async (route) => {
    calls.push({ api: "telegram", path: "sendMessage", body: route.request().postDataJSON(), at: Date.now() });
    await route.fulfill({ status: opts.telegramError ? 400 : 200, contentType: "application/json", body: JSON.stringify(opts.telegramError ? { ok: false, error_code: 400, description: opts.telegramError } : { ok: true, result: { message_id: 1 } }) });
  });
  return calls;
}

const DISCORD_DM_CHANNEL = "111111111111111111";
async function mockDiscord(context, calls = [], opts = {}) {
  await context.route("https://discord.com/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname.replace(/^\/api\/v\d+/, "");
    calls.push({ api: "discord", path: p, auth: req.headers().authorization || "", body: req.postDataJSON(), at: Date.now() });
    let status = 200, body;
    if (p === "/users/@me/channels") body = { id: DISCORD_DM_CHANNEL, type: 1 };
    else if (p === `/channels/${DISCORD_DM_CHANNEL}/messages` && opts.discordError) [status, body] = [opts.discordError.status, { code: opts.discordError.code, message: opts.discordError.message }];
    else if (p === `/channels/${DISCORD_DM_CHANNEL}/messages`) body = { id: "222222222222222222" };
    else [status, body] = [404, { code: 0, message: "404: Not Found" }];
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return calls;
}

async function stubHostPages(context) {
  await context.route(/^https?:\/\/(?:[a-z0-9-]+\.)*(dexscreener\.com|birdeye\.so|gmgn\.ai|pump\.fun|jup\.ag|solscan\.io|axiom\.trade)\//, (route) => {
    const req = route.request();
    if (EXTENSION_API_HOSTS.test(req.url())) return route.fallback();
    if (req.resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
    const title = new URL(req.url()).hostname;
    return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font:14px system-ui;margin:0;padding:24px;min-height:200vh;background:#fff;color:#111}</style></head><body><h1 id="page-title">${title}</h1><nav id="links"></nav><script>window.go=(p)=>{history.pushState({},"",p);document.getElementById("page-title").textContent=p;};</script></body></html>` });
  });
}

async function fakeAccountApi(context, opts = {}) {
  const state = { accounts: new Map(), devices: new Map(), stats: new Map(), settings: new Map(), calls: [], down: !!opts.down };
  const rand = (n) => Array.from({ length: n }, () => "ABCDEFGHJKMNPQRSTVWXYZ0123456789"[Math.floor(Math.random() * 32)]).join("");
  const tok = () => Array.from({ length: 43 }, () => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"[Math.floor(Math.random() * 64)]).join("");
  const core = (k) => String(k || "").toUpperCase().replace(/[\s-]/g, "").replace(/^MA/, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  const newDev = (accId, installId, label) => { const d = { id: "dev_" + rand(16), accountId: accId, installId, label: label || null, token: tok(), firstSeen: Date.now(), lastSeen: Date.now(), country: "DE", removed: false }; state.devices.set(d.id, d); return d; };
  const byTok = (req) => { const m = /^Bearer (.+)$/.exec(req.headers()["authorization"] || ""); return m ? [...state.devices.values()].find((d) => d.token === m[1] && !d.removed) || null : null; };
  await context.route("https://metagent-api.metagent.workers.dev/**", async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const body = (() => { try { return JSON.parse(req.postData() || "null"); } catch { return null; } })();
    state.calls.push({ method: req.method(), path: p, body, at: Date.now() });
    const json = (s, d) => route.fulfill({ status: s, contentType: "application/json", body: d === undefined ? "" : JSON.stringify(d) });
    if (state.down) return json(503, { error: "internal" });
    if (p === "/v1/auth/anonymous") {
      if ([...state.devices.values()].some((d) => d.installId === body?.installId && !d.removed)) return json(409, { error: "install_exists" });
      const accountKey = "MA-" + rand(24).match(/.{4}/g).join("-"), acc = { id: "acc_" + rand(16), key: core(accountKey), plan: "free" };
      state.accounts.set(acc.id, acc); const d = newDev(acc.id, body?.installId, body?.label);
      return json(201, { accountId: acc.id, accountKey, deviceId: d.id, deviceToken: d.token });
    }
    if (p === "/v1/auth/restore") {
      const acc = [...state.accounts.values()].find((a) => a.key === core(body?.accountKey));
      if (!acc) return json(401, { error: "invalid_key" });
      const caller = byTok(req), taken = [...state.devices.values()].find((d) => d.installId === body?.installId && !d.removed);
      if (taken && taken !== caller) return json(409, { error: "install_exists" });
      if (taken) taken.removed = true;
      const d = newDev(acc.id, body?.installId, body?.label);
      return json(201, { accountId: acc.id, deviceId: d.id, deviceToken: d.token });
    }
    const dev = byTok(req); if (!dev) return json(401, { error: "unauthorized" }); dev.lastSeen = Date.now();
    if (p === "/v1/me") return json(200, { accountId: dev.accountId, deviceId: dev.id, plan: state.accounts.get(dev.accountId)?.plan || "free", planExpiresAt: null });
    if (p === "/v1/stats" && req.method() === "POST") { for (const e of body?.days || []) { const k = `${dev.accountId}|${dev.id}|${e.day}`, o = state.stats.get(k) || { scans: 0, opens: 0 }; state.stats.set(k, { scans: Math.max(o.scans, e.scans), opens: Math.max(o.opens, e.opens) }); } return json(200, { stored: (body?.days || []).length, ignored: 0 }); }
    if (p === "/v1/stats") {
      const sums = new Map(); for (const [k, v] of state.stats) { const [a, , day] = k.split("|"); if (a === dev.accountId) { const cur = sums.get(day) || { day, scans: 0, opens: 0 }; cur.scans += v.scans; cur.opens += v.opens; sums.set(day, cur); } }
      const days = [...sums.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
      return json(200, { from: new Date(Date.now() - 364 * 86400000).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10), days, total: days.reduce((t, d) => ({ scans: t.scans + d.scans, opens: t.opens + d.opens }), { scans: 0, opens: 0 }) });
    }
    if (p === "/v1/activity") return route.fulfill({ status: 204 });
    if (p === "/v1/settings" && req.method() === "GET") { const cur = state.settings.get(dev.accountId) || { revision: 0, blob: null, updatedAt: null }; return json(200, cur); }
    if (p === "/v1/settings" && req.method() === "PUT") { const cur = state.settings.get(dev.accountId) || { revision: 0, blob: null, updatedAt: null }; if (!body || typeof body.blob !== "string" || !Number.isSafeInteger(body.baseRevision)) return json(400, { error: "bad_request" }); if (body.baseRevision !== cur.revision) return json(409, { error: "conflict", revision: cur.revision }); const next = { revision: cur.revision + 1, blob: body.blob, updatedAt: Date.now() }; state.settings.set(dev.accountId, next); return json(200, { revision: next.revision }); }
    if (p === "/v1/devices") return json(200, { devices: [...state.devices.values()].filter((d) => d.accountId === dev.accountId && !d.removed).sort((a, b) => b.lastSeen - a.lastSeen).map((d) => ({ id: d.id, label: d.label, firstSeen: d.firstSeen, lastSeen: d.lastSeen, country: d.country, current: d.id === dev.id })) });
    const m = p.match(/^\/v1\/devices\/([^/]+)$/);
    if (m && req.method() === "DELETE") { const d = state.devices.get(m[1]); if (!d || d.removed || d.accountId !== dev.accountId) return json(404, { error: "not_found" }); d.removed = true; return route.fulfill({ status: 204 }); }
    return json(404, { error: "not_found" });
  });
  return state;
}

const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use, testInfo) => {
    process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium", headless: true, viewport: testInfo.project.use.viewport || { width: 1280, height: 800 },
      colorScheme: testInfo.project.use.colorScheme || "light",
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await stubHostPages(context);
    context.accountApi = await fakeAccountApi(context);
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => { let [sw] = context.serviceWorkers(); if (!sw) sw = await context.waitForEvent("serviceworker"); await use(sw); },
  extensionId: async ({ serviceWorker }, use) => { await use(serviceWorker.url().split("/")[2]); },
  page: async ({ context }, use) => {
    const page = context.pages()[0] || (await context.newPage()), errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
    page.metagentErrors = errors;
    await use(page);
  },
});

const inShadow = (page, sel) => page.locator(`${HOST} ${sel}`);
const computedVsExpected = (locator, prop, cssValue) => locator.evaluate((el, [p, v]) => {
  const probe = document.createElement("span"); probe.style.setProperty(p, v); el.parentNode.append(probe);
  const expected = getComputedStyle(probe).getPropertyValue(p); probe.remove();
  return [getComputedStyle(el).getPropertyValue(p), expected];
}, [prop, cssValue]);

async function waitForWidget(page) {
  await expect(inShadow(page, "#metagent-widget")).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => {
    const root = document.querySelector("metagent-host")?.shadowRoot, widget = root?.getElementById("metagent-widget");
    return widget && widget.getAnimations().every((a) => a.playState !== "running") && [...root.querySelectorAll("#metagent-header button")].every((b) => getComputedStyle(b).visibility === "visible");
  }, null, { timeout: 15000 });
}

async function showPopupTab(popup, tab) {
  const navTab = tab === "stats" ? "account" : tab === "alerts" ? "settings" : tab;
  await popup.locator(`#metagent-popup-tab-${navTab}`).click();
  await expect(popup.locator(`#metagent-popup-tab-${navTab}`)).toHaveAttribute("aria-selected", "true");
}

async function openPopup(context, extensionId, { tab = null, section = null, query = "", onboarding = false } = {}) {
  if (!onboarding) {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker");
    await sw.evaluate(async () => {
      const got = await chrome.storage.local.get(["metagent_account_vault", "metagent_account", "metagent_account_setup"]);
      if (!got.metagent_account_vault && !got.metagent_account && !got.metagent_account_setup) {
        await chrome.storage.local.set({ metagent_account_setup: { skipped: true } });
      }
    });
  }
  const popup = await context.newPage(), errors = [];
  popup.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  popup.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  popup.metagentErrors = errors;
  await popup.setViewportSize({ width: 420, height: 600 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html${query}`);
  await expect(popup.locator(onboarding ? "#metagent-popup-onboarding" : "#metagent-popup-tab-account")).toBeVisible();
  if (tab) await showPopupTab(popup, tab);
  if (section) await popup.locator(`#metagent-popup-row-${section}`).click();
  return popup;
}

const storageGet = (sw, keys) => sw.evaluate((k) => chrome.storage.local.get(k), keys);
const storageSet = (sw, values) => sw.evaluate((v) => chrome.storage.local.set(v), values);

export { test, expect, token, wallet, mockApis, fakeAccountApi, mockTelegram, mockDiscord, address, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet, openPopup, showPopupTab, datapiPool, dexPair, WSOL, USDC };
