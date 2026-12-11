/* ──────────────────────────────────────────────────────────────
   MetAgent — Background wallet LP: request parsing, filters & config
   Pure validation, filter matching, sort key, and tunable scan limits.
   ────────────────────────────────────────────────────────────── */

import {
  WALLET_LP_PER_PAGE, WALLET_LP_MAX_PAGE, WALLET_LP_MAX_HIDDEN,
  DAY_SEC, SYMBOL_RE, toFiniteNumber as num,
} from "../../shared/protocol.js";
import { isPublicKey } from "../../shared/solana.js";

export const PER_PAGE = WALLET_LP_PER_PAGE;
export const POOL_LIST_SIZE = 50;      // DLMM /portfolio and /portfolio/open: page_size maximum
export const POOL_ROWS_SIZE = 100;     // DLMM /positions/<pool>/pnl: page_size maximum
export const DAMM_PAGE_SIZE = 100;     // DAMM v2 open and closed positions: limit used
export const OPEN_POOL_PAGES = 4;      // open pools read at most (200 pools); more sets scanCapped
export const CONCURRENCY = 6;          // closed pools at once (fetched only as far as the page needs)
export const FIRST_BATCH_MAX = 24;     // closed pools at once when the page needs more positions than 6 pools hold
export const COUNT_CONCURRENCY = 12;   // sliding-window workers for closed pools while counting a summary (countAll)
// countAll reads past the scan cap, up to this many pages of each closed list (10,000 DLMM pools)
export const COUNT_LIST_PAGES = 200;
// countAll leaves this many requests of a host's rate-limit window for everything else (pages, candles)
export const RATE_RESERVE = 60;
export const MAX_TRIES = 3;            // tries per request that failed for a passing reason (not counting a paused host)
export const ROUND_MS = 20000;         // one reply reads at most this long (the view's reply timeout is 30s)
// Summary fees and deposits from the per-pool totals: rows per request, requests per list at most
export const FEE_LIST_SIZE = 1000;     // /portfolio and DAMM v2 closed_positions accept it (checked 20 Nov 2026)
export const FEE_LIST_PAGES = 20;
export const DAMM_FEE_DAYS = 1000;     // covers DAMM v2's whole life (its start_time window is ~1500 days)
export const DAY = DAY_SEC;
export const MAX_DAYS = 365;           // DLMM's days_back maximum; DAMM v2 is asked for the same span
const STATUSES = new Set(["all", "open", "closed"]);

// Tunable limits (adjusted in tests/wallet.test.js and tests/e2e/wallet.spec.js)
export const walletConfig = {
  // A query reads at most this many pages of the DLMM pool list and of DAMM v2's closed list
  // (250 pools, 500 positions). A token search on a busy wallet stops there and says so.
  scanPages: 5,
  // Requests per page request, after the first round. A reply cut short by it says settled: false and
  // the view asks again (the same query reads on): it keeps one answer from taking too long.
  requestsPerReply: 24,
  // Requests per countAll reply: the summary of a time range reads the whole range, a round at a time
  summaryRequests: 48,
  // Open pools at once (all are needed for page 1, so they go in one wave after the pool list; 50
  // measured live without a 429 or slower answers, 11 Dec 2026; the host allows 300 per 10s)
  openConcurrency: 50,
  // Grace window (ms) Page 1 waits for all-time closedFeeTotals after fill() finishes before
  // returning Page 1 cards immediately and letting countSummary finish the fees tile asynchronously
  feeTotalsWaitMs: 250,
};

export const nowSec = () => Math.floor(Date.now() / 1000);
export const int = (v) => {
  const n = num(v);
  return n == null ? null : Math.floor(n);
};
export const sum = (...values) => {
  const known = values.filter((v) => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};
export const str = (v) => (typeof v === "string" ? v : "");
// DAMM v2 amounts: { amount_x_usd, amount_y_usd } (amount_usd in some answers)
export const usdOf = (t) => (t ? num(t.amount_usd) ?? sum(num(t.amount_x_usd), num(t.amount_y_usd)) : null);
export const solOf = (t) => (t ? num(t.amount_sol) ?? sum(num(t.amount_x_sol), num(t.amount_y_sol)) : null);
export const tokenOf = (mint, symbol) => ({ mint: str(mint), symbol: str(symbol).trim() || "?" });

/**
 * Checks a FETCH_WALLET_LP message. Returns { wallet, page, fresh, readOn, countAll, filter } or null.
 * filter: { token: an address (token mint or pool), or a lowercased ticker, or "", tokenIsAddress,
 *           exclude: hidden tokens, each an address (token mint or pool) or a lowercased ticker,
 *           status: "all" | "open" | "closed", from, to (unix seconds or null),
 *           showEmpty: true keeps open positions with nothing left in them (isEmptyLp) }
 */
export function parseWalletLpRequest(msg) {
  if (!msg || !isPublicKey(msg.wallet)) return null;
  const page = msg.page ?? 1;
  if (!Number.isInteger(page) || page < 1 || page > WALLET_LP_MAX_PAGE) return null;
  const f = msg.filter && typeof msg.filter === "object" ? msg.filter : {};
  let token = typeof f.token === "string" ? f.token.trim() : "";
  if (token.startsWith("$")) token = token.slice(1);
  const tokenIsAddress = !!token && isPublicKey(token);
  if (token && !tokenIsAddress && !SYMBOL_RE.test(token)) return null;
  // Hidden tokens: addresses as they are, tickers lowercased, no duplicates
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
  const from = time(f.from);
  const to = time(f.to);
  if (from === undefined || to === undefined || (from != null && to != null && from > to)) return null;
  return {
    wallet: msg.wallet,
    page,
    fresh: msg.fresh === true,
    readOn: msg.readOn === true,
    countAll: msg.countAll === true,
    filter: {
      token: tokenIsAddress ? token : token.toLowerCase(),
      tokenIsAddress,
      exclude: [...exclude].sort(),
      status,
      from,
      to,
      showEmpty: f.showEmpty === true,
    },
  };
}

// An open position whose liquidity is all withdrawn while its account stays open (bots leave many):
// the API's value is $0.00. Hidden unless the filter says showEmpty. Unknown value (null): not empty.
// Its on-chain bins agree: no liquidity in any of them (src/bg/bins.js, checked on 25 live positions).
export const isEmptyLp = (p) => p.status === "open" && typeof p.valueUsd === "number" && p.valueUsd < 0.005;

export const lpSortKey = (p) => (p.status === "closed" ? p.closedAt ?? p.createdAt : p.createdAt) ?? 0;

// A term matches the pool's base token (never the quote side) by ticker or mint, or the pool address.
// Tickers are <= 20 chars (SYMBOL_RE), so checking length >= 32 skips isPublicKey on every ticker lookup.
const termMatches = (base, pool, term) => (term.length >= 32 && isPublicKey(term)
  ? base.mint === term || pool === term
  : base.symbol.toLowerCase() === term);

// The pool matches the search term (if any) and none of the hidden ones
export const poolMatches = (base, pool, f) => (!f.token || termMatches(base, pool, f.token))
  && !(f.exclude || []).some((term) => termMatches(base, pool, term));

// A position matches when its pool matches, its status is the one asked for, and its sort key is in
// [from, to]: an open position opened in the range, a closed one closed in it. The summary adds up
// the same positions, so its numbers are those of the range.
export function lpMatchesFilter(p, f) {
  if (!poolMatches(p.base, p.pool, f)) return false;
  if (f.status && f.status !== "all" && p.status !== f.status) return false;
  const at = lpSortKey(p);
  if (f.from != null && at < f.from) return false;
  if (f.to != null && at > f.to) return false;
  return true;
}

export const unfiltered = (f) => !f.token && !f.exclude?.length && f.from == null && f.to == null;
