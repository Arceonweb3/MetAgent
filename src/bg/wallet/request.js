// Wallet LP request parsing, filter matching, sort key & tunable scan config
import { WALLET_LP_PER_PAGE, WALLET_LP_MAX_PAGE, WALLET_LP_MAX_HIDDEN, DAY_SEC, SYMBOL_RE, toFiniteNumber as num } from "../../shared/protocol.js";
import { isPublicKey } from "../../shared/solana.js";

export const PER_PAGE = WALLET_LP_PER_PAGE;
export const POOL_LIST_SIZE = 50, POOL_ROWS_SIZE = 100, PRO_LIST_SIZE = 100, DAMM_PAGE_SIZE = 100, OPEN_POOL_PAGES = 4;
export const CONCURRENCY = 6, FIRST_BATCH_MAX = 24, COUNT_CONCURRENCY = 12, COUNT_LIST_PAGES = 200;
export const RATE_RESERVE = 60, MAX_TRIES = 3, ROUND_MS = 20000;
export const FEE_LIST_SIZE = 1000, FEE_LIST_PAGES = 20, DAMM_FEE_DAYS = 1000, DAY = DAY_SEC, MAX_DAYS = 365;
const STATUSES = new Set(["all", "open", "closed"]);

export const walletConfig = { scanPages: 5, requestsPerReply: 24, summaryRequests: 48, openConcurrency: 50, feeTotalsWaitMs: 250 };

export const nowSec = () => Math.floor(Date.now() / 1000);
export const int = (v) => { const n = num(v); return n == null ? null : Math.floor(n); };
export const sum = (...values) => { const known = values.filter((v) => v != null); return known.length ? known.reduce((a, b) => a + b, 0) : null; };
export const str = (v) => (typeof v === "string" ? v : "");
export const usdOf = (t) => (t ? num(t.amount_usd) ?? sum(num(t.amount_x_usd), num(t.amount_y_usd)) : null);
export const solOf = (t) => (t ? num(t.amount_sol) ?? sum(num(t.amount_x_sol), num(t.amount_y_sol)) : null);
export const tokenOf = (mint, symbol) => ({ mint: str(mint), symbol: str(symbol).trim() || "?" });

export function parseWalletLpRequest(msg) {
  if (!msg || !isPublicKey(msg.wallet)) return null;
  const page = msg.page ?? 1;
  if (!Number.isInteger(page) || page < 1 || page > WALLET_LP_MAX_PAGE) return null;
  const f = msg.filter && typeof msg.filter === "object" ? msg.filter : {};
  let token = typeof f.token === "string" ? f.token.trim().replace(/^\$/, "") : "";
  const tokenIsAddress = !!token && isPublicKey(token);
  if (token && !tokenIsAddress && !SYMBOL_RE.test(token)) return null;
  const hidden = f.exclude ?? [];
  if (!Array.isArray(hidden) || hidden.length > WALLET_LP_MAX_HIDDEN) return null;
  const exclude = new Set();
  for (const item of hidden) {
    if (typeof item !== "string") return null;
    const term = item.trim().replace(/^\$/, "");
    if (isPublicKey(term)) exclude.add(term);
    else if (SYMBOL_RE.test(term)) exclude.add(term.toLowerCase());
    else return null;
  }
  const status = f.status ?? "all";
  if (!STATUSES.has(status)) return null;
  const time = (v) => (v == null ? null : Number.isInteger(v) && v >= 0 && v <= 4e9 ? v : undefined);
  const from = time(f.from), to = time(f.to);
  if (from === undefined || to === undefined || (from != null && to != null && from > to)) return null;
  return {
    wallet: msg.wallet, page, fresh: msg.fresh === true, readOn: msg.readOn === true, countAll: msg.countAll === true,
    filter: { token: tokenIsAddress ? token : token.toLowerCase(), tokenIsAddress, exclude: [...exclude].sort(), status, from, to, showEmpty: f.showEmpty === true },
  };
}

export const isEmptyLp = (p) => p.status === "open" && typeof p.valueUsd === "number" && p.valueUsd < 0.005;
export const lpSortKey = (p) => (p.status === "closed" ? p.closedAt ?? p.createdAt : p.createdAt) ?? 0;

const termMatches = (base, pool, term) => (term.length >= 32 && isPublicKey(term) ? base.mint === term || pool === term : base.symbol.toLowerCase() === term);
export const poolMatches = (base, pool, f) => (!f.token || termMatches(base, pool, f.token)) && !(f.exclude || []).some((t) => termMatches(base, pool, t));

export function lpMatchesFilter(p, f) {
  if (!poolMatches(p.base, p.pool, f)) return false;
  if (f.status && f.status !== "all" && p.status !== f.status) return false;
  const at = lpSortKey(p);
  return (f.from == null || at >= f.from) && (f.to == null || at <= f.to);
}

export const unfiltered = (f) => !f.token && !f.exclude?.length && f.from == null && f.to == null;
