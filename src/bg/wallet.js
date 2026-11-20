/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: a wallet's LP history
   The wallet view (src/cards/wallet.js) shows a wallet's Meteora
   LP positions, DLMM and DAMM v2, open or closed, newest event
   first, 5 per page. Each page is loaded only when asked for, plus
   enough positions to tell which pages the pager can offer.

   Sources (Meteora's public data APIs, OpenAPI at /api-docs/openapi.json):
     DLMM    /portfolio/open?user=      pools with open positions
             /portfolio?user=           pools with closed positions, newest close first
             /positions/<pool>/pnl?user= the positions in one pool (status=open / closed)
             /portfolio/total?user=     all-time totals (PnL, count; no fees)
     DAMM v2 /wallets/<w>/open_positions, /closed_positions (cursor), /total

   DLMM has no "every position of a wallet" call, so a page merges
   streams: the open positions (every open pool is read first: an
   open position's sort key is its open time, which no list gives),
   the closed pools one by one in the order of their last close, and
   DAMM v2's closed list. Each stream knows the newest sort key it
   can still yield; a page is complete once 10·page positions are at
   least that new.

   Sort key: a position's last event, its close time, or its open
   time while it is still open.

   Speed (measured on a wallet with 80 open pools, 15 Nov 2026): the
   open pools dominate the first page (one request each), so they are
   read 16 at a time and the tab hears the progress; "Closed" skips
   them. Later pages usually need no request at all.

   Summary of closed positions: unfiltered, it needs no position at
   all (the all-time totals, plus fees and deposits added up from the
   closed-pool list's per-pool totals: 1000 pools per request). A time
   range, search or hidden token needs every matching position: one
   request per closed pool (a busy wallet: 1600 pools in 90 days,
   checked 20 Nov 2026; 30 days, 530 pools: 73s at 3 at a time). The
   data APIs allow 300 requests per 10s window per host, so counting
   (countAll) reads 8 pools at a time, stops a round while fewer than
   RATE_RESERVE are left and says how long to wait (waitMs), and a
   request that failed for a passing reason is asked again.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

(function() {
  const M = MetAgent;
  const bg = M.bg = M.bg || {};

  const DLMM_API = "https://dlmm.datapi.meteora.ag";
  const DAMM_API = "https://damm-v2.datapi.meteora.ag";
  // Positions per page (the view shows each as a card)
  const PER_PAGE = bg.WALLET_LP_PER_PAGE = 5;
  const POOL_LIST_SIZE = 50;      // DLMM /portfolio and /portfolio/open: page_size maximum
  const POOL_ROWS_SIZE = 100;     // DLMM /positions/<pool>/pnl: page_size maximum
  const DAMM_PAGE_SIZE = 100;     // DAMM v2 open and closed positions: limit used
  // A query reads at most this many pages of the DLMM pool list and of DAMM v2's closed list
  // (250 pools, 500 positions). A token search on a busy wallet stops there and says so.
  bg.WALLET_LP_SCAN_PAGES = 5;
  const OPEN_POOL_PAGES = 4;      // open pools read at most (200 pools); more sets scanCapped
  // Requests per page request, after the first round. A reply cut short by it says settled: false and
  // the view asks again (the same query reads on): it keeps one answer from taking too long.
  bg.WALLET_LP_REQUESTS_PER_REPLY = 16;
  // Requests per countAll reply: the summary of a time range reads the whole range, a round at a time
  bg.WALLET_LP_SUMMARY_REQUESTS = 48;
  const CONCURRENCY = 3;          // closed pools at once (fetched only as far as the page needs)
  const COUNT_CONCURRENCY = 8;    // closed pools at once while counting a summary (countAll)
  // countAll reads past the scan cap, up to this many pages of each closed list (10,000 DLMM pools)
  const COUNT_LIST_PAGES = 200;
  // countAll leaves this many requests of a host's rate-limit window for everything else (pages, candles)
  const RATE_RESERVE = 60;
  const MAX_TRIES = 3;            // tries per request that failed for a passing reason (not counting a paused host)
  const ROUND_MS = 20000;         // one reply reads at most this long (the view's reply timeout is 30s)
  // Summary fees and deposits from the per-pool totals: rows per request, requests per list at most
  const FEE_LIST_SIZE = 1000;     // /portfolio and DAMM v2 closed_positions accept it (checked 20 Nov 2026)
  const FEE_LIST_PAGES = 20;
  const DAMM_FEE_DAYS = 1000;     // covers DAMM v2's whole life (its start_time window is ~1500 days)
  bg.WALLET_LP_OPEN_CONCURRENCY = 16; // open pools at once (all are needed for page 1; 16 and 24 measured without a 429)
  const DAY = 86400;
  const MAX_DAYS = 365;           // DLMM's days_back maximum; DAMM v2 is asked for the same span
  const STATUSES = new Set(["all", "open", "closed"]);

  const nowSec = () => Math.floor(Date.now() / 1000);
  const num = (v) => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const int = (v) => {
    const n = num(v);
    return n == null ? null : Math.floor(n);
  };
  const sum = (...values) => {
    const known = values.filter((v) => v != null);
    return known.length ? known.reduce((a, b) => a + b, 0) : null;
  };
  const str = (v) => (typeof v === "string" ? v : "");
  // DAMM v2 amounts: { amount_x_usd, amount_y_usd } (amount_usd in some answers)
  const usdOf = (t) => (t ? num(t.amount_usd) ?? sum(num(t.amount_x_usd), num(t.amount_y_usd)) : null);
  const solOf = (t) => (t ? num(t.amount_sol) ?? sum(num(t.amount_x_sol), num(t.amount_y_sol)) : null);
  const tokenOf = (mint, symbol) => ({ mint: str(mint), symbol: str(symbol).trim() || "?" });

  /* ── The request ─────────────────────────────────────────────── */

  // Letters and digits of any script, plus . _ - (a leading $ is dropped)
  const SYMBOL_RE = /^[\p{L}\p{N}._-]{1,20}$/u;

  /**
   * Checks a FETCH_WALLET_LP message. Returns { wallet, page, fresh, readOn, countAll, filter } or null.
   * filter: { token: an address (token mint or pool), or a lowercased ticker, or "", tokenIsAddress,
   *           exclude: hidden tokens, each an address (token mint or pool) or a lowercased ticker,
   *           status: "all" | "open" | "closed", from, to (unix seconds or null),
   *           showEmpty: true keeps open positions with nothing left in them (bg.isEmptyLp) }
   */
  bg.parseWalletLpRequest = function(msg) {
    if (!msg || !M.solana.isPublicKey(msg.wallet)) return null;
    const page = msg.page ?? 1;
    if (!Number.isInteger(page) || page < 1 || page > M.WALLET_LP_MAX_PAGE) return null;
    const f = msg.filter && typeof msg.filter === "object" ? msg.filter : {};
    let token = typeof f.token === "string" ? f.token.trim() : "";
    if (token.startsWith("$")) token = token.slice(1);
    const tokenIsAddress = !!token && M.solana.isPublicKey(token);
    if (token && !tokenIsAddress && !SYMBOL_RE.test(token)) return null;
    // Hidden tokens: addresses as they are, tickers lowercased, no duplicates
    const hidden = f.exclude ?? [];
    if (!Array.isArray(hidden) || hidden.length > M.WALLET_LP_MAX_HIDDEN) return null;
    const exclude = new Set();
    for (const item of hidden) {
      if (typeof item !== "string") return null;
      const term = item.trim().replace(/^\$/, "");
      if (M.solana.isPublicKey(term)) exclude.add(term);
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
      filter: { token: tokenIsAddress ? token : token.toLowerCase(), tokenIsAddress, exclude: [...exclude].sort(), status, from, to,
        showEmpty: f.showEmpty === true },
    };
  };

  /* ── Positions (pure) ────────────────────────────────────────── */

  function finish(p) {
    const end = p.status === "closed" ? p.closedAt : nowSec();
    p.holdSec = p.createdAt != null && end != null && end >= p.createdAt ? end - p.createdAt : null;
    p.meteoraUrl = M.meteoraPoolUrl(p.type, p.pool);
    return p;
  }

  // A DLMM pool from /portfolio or /portfolio/open
  bg.dlmmPoolMeta = function(item) {
    return {
      pool: str(item?.poolAddress),
      x: tokenOf(item?.tokenXMint, item?.tokenX),
      y: tokenOf(item?.tokenYMint, item?.tokenY),
      binStep: num(item?.binStep),
      baseFeePct: num(item?.baseFee), // already in percent (bin step 4: 0.04)
      lastClosedAt: int(item?.lastClosedAt),
    };
  };

  // One row of DLMM /positions/<pool>/pnl, with its pool from bg.dlmmPoolMeta
  bg.dlmmLpPosition = function(row, meta) {
    const closed = row?.isClosed === true;
    const range = { minPrice: num(row?.minPrice), lowerBinId: int(row?.lowerBinId), binStep: meta.binStep };
    const live = row?.unrealizedPnl || {};
    // Trading fees only, like DAMM v2: farm rewards are left out
    const unclaimed = closed ? null : sum(num(live.unclaimedFeeTokenX?.usd), num(live.unclaimedFeeTokenY?.usd));
    const unclaimedSol = closed ? null : sum(num(live.unclaimedFeeTokenX?.amountSol), num(live.unclaimedFeeTokenY?.amountSol));
    const fees = row?.allTimeFees?.total;
    return finish({
      address: str(row?.positionAddress),
      pool: meta.pool,
      type: "DLMM",
      name: `${meta.x.symbol} / ${meta.y.symbol}`,
      base: M.baseTokenOf(meta.x, meta.y),
      status: closed ? "closed" : "open",
      inRange: closed || row?.isOutOfRange == null ? null : !row.isOutOfRange,
      createdAt: int(row?.createdAt),
      closedAt: closed ? int(row?.closedAt) : null,
      depositUsd: num(row?.allTimeDeposits?.total?.usd),
      depositSol: num(row?.allTimeDeposits?.total?.sol),
      withdrawUsd: num(row?.allTimeWithdrawals?.total?.usd),
      withdrawSol: num(row?.allTimeWithdrawals?.total?.sol),
      feesUsd: sum(num(fees?.usd), unclaimed),
      feesSol: sum(num(fees?.sol), unclaimedSol),
      valueUsd: closed ? null : num(live.balances),
      valueSol: closed ? null : num(live.balancesSol),
      pnlUsd: num(row?.pnlUsd),
      pnlPct: num(row?.pnlPctChange),
      pnlSol: num(row?.pnlSol),
      pnlSolPct: num(row?.pnlSolPctChange),
      minPrice: num(row?.minPrice),
      maxPrice: num(row?.maxPrice),
      lowerBinId: int(row?.lowerBinId),
      upperBinId: int(row?.upperBinId),
      activePrice: closed ? null : num(row?.poolActivePrice),
      binStep: meta.binStep,
      baseFeePct: meta.baseFeePct ?? null,
      // The entry when the first deposit's transaction can't be read (average of all deposits)
      depositEntryBin: M.lpEntryBinFromDeposits(range, row?.allTimeDeposits, meta.y.mint),
    });
  };

  // One row of DAMM v2 open_positions (closed = false) or closed_positions (closed = true)
  bg.dammLpPosition = function(row, closed) {
    const x = tokenOf(row?.token_x?.address, row?.token_x?.symbol);
    const y = tokenOf(row?.token_y?.address, row?.token_y?.symbol);
    const unclaimed = closed ? null : usdOf(row?.current_position?.unclaimed_fees);
    const unclaimedSol = closed ? null : solOf(row?.current_position?.unclaimed_fees);
    return finish({
      address: str(row?.position_address),
      pool: str(row?.pool_address),
      type: "DAMM v2",
      name: x.symbol !== "?" || y.symbol !== "?" ? `${x.symbol} / ${y.symbol}` : str(row?.pool_name) || "? / ?",
      base: M.baseTokenOf(x, y),
      status: closed ? "closed" : "open",
      inRange: null,
      createdAt: int(row?.created_at),
      closedAt: closed ? int(row?.closed_at) : null,
      depositUsd: usdOf(row?.total_deposits),
      depositSol: solOf(row?.total_deposits), // the amount_*_sol fields (live, 20 Nov 2026; not in the OpenAPI schema)
      withdrawUsd: usdOf(row?.total_withdraws),
      withdrawSol: solOf(row?.total_withdraws),
      feesUsd: sum(usdOf(row?.total_claimed_fees), unclaimed),
      feesSol: sum(solOf(row?.total_claimed_fees), unclaimedSol),
      valueUsd: closed ? null : usdOf(row?.current_position?.current_deposits),
      valueSol: closed ? null : solOf(row?.current_position?.current_deposits),
      pnlUsd: num(closed ? row?.pnl : row?.unrealized_pnl),
      pnlPct: num(closed ? row?.pnl_change_pct : row?.unrealized_pnl_change_pct),
      pnlSol: num(row?.pnl_sol),
      pnlSolPct: num(row?.pnl_sol_pct_change),
      minPrice: null,
      maxPrice: null,
      lowerBinId: null,
      upperBinId: null,
      activePrice: null,
      binStep: null,
      baseFeePct: null,
    });
  };

  // An open position whose liquidity is all withdrawn while its account stays open (bots leave many):
  // the API's value is $0.00. Hidden unless the filter says showEmpty. Unknown value (null): not empty.
  // Its on-chain bins agree: no liquidity in any of them (src/bg/bins.js, checked on 25 live positions).
  bg.isEmptyLp = (p) => p.status === "open" && typeof p.valueUsd === "number" && p.valueUsd < 0.005;

  bg.lpSortKey = (p) => (p.status === "closed" ? p.closedAt ?? p.createdAt : p.createdAt) ?? 0;

  // A term matches the pool's base token (never the quote side) by ticker or mint, or the pool address
  const termMatches = (base, pool, term) => (M.solana.isPublicKey(term)
    ? base.mint === term || pool === term
    : base.symbol.toLowerCase() === term);

  // The pool matches the search term (if any) and none of the hidden ones
  const poolMatches = (base, pool, f) => (!f.token || termMatches(base, pool, f.token))
    && !(f.exclude || []).some((term) => termMatches(base, pool, term));

  // A position matches when its pool matches, its status is the one asked for, and its sort key is in
  // [from, to]: an open position opened in the range, a closed one closed in it. The summary adds up
  // the same positions, so its numbers are those of the range.
  bg.lpMatchesFilter = function(p, f) {
    if (!poolMatches(p.base, p.pool, f)) return false;
    if (f.status && f.status !== "all" && p.status !== f.status) return false;
    const at = bg.lpSortKey(p);
    if (f.from != null && at < f.from) return false;
    if (f.to != null && at > f.to) return false;
    return true;
  };

  /* ── Requests ────────────────────────────────────────────────── */

  // The same URL asked again within 60s (the summary and the first page, a filter change) shares one
  // answer. A failure is not kept. `gen` changes on Refresh, so a refresh never reads an old answer.
  const answers = bg.createCache({ ttl: 60000, max: 300 });
  const generations = new Map(); // wallet -> refresh count

  const fetchAnswer = async (url) => {
    const json = await bg.fetchJson(url, { timeout: bg.TIMEOUTS.walletLp });
    if (json == null || typeof json !== "object") throw new Error("No answer");
    return json;
  };

  function get(q, url) {
    return answers.load(`${q.gen}|${url}`, () => fetchAnswer(url));
  }

  // A closed pool's positions, kept across queries (90D then 30D, another search, Refresh): they can
  // only change when the pool closes another position, which moves its `lastClosedAt`, part of the key.
  // Counting a time range reads one per closed pool (1600 on a busy wallet), so the next range reuses them.
  const closedPools = bg.createCache({ ttl: 30 * 60 * 1000, max: 5000 });
  const closedPoolKey = (meta, url) => (meta.lastClosedAt == null ? null : `${meta.lastClosedAt}|${url}`);
  const dlmmPoolUrl = (q, meta, status, page) =>
    `${DLMM_API}/positions/${encodeURIComponent(meta.pool)}/pnl?user=${q.wallet}&status=${status}&page=${page}&page_size=${POOL_ROWS_SIZE}`;
  // Whether a pool's closed positions are already kept (asking for them makes no request)
  const closedPoolKept = (q, meta) => {
    const key = closedPoolKey(meta, dlmmPoolUrl(q, meta, "closed", 1));
    return key != null && closedPools.has(key);
  };

  async function attempt(q, source, fn, onFail) {
    try {
      await fn();
    } catch {
      q.failed.add(source);
      onFail?.();
    }
  }

  async function mapLimit(items, limit, fn) {
    const queue = [...items];
    const worker = async () => {
      while (queue.length) await fn(queue.shift());
    };
    await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
  }

  const daysBack = (f) => (f.from == null ? MAX_DAYS : Math.min(MAX_DAYS, Math.max(1, Math.ceil((nowSec() - f.from) / DAY))));
  const wants = (q, status) => q.filter.status === "all" || q.filter.status === status;

  /* ── A query: one wallet + filter, its pages loaded so far ───── */

  function newQuery(wallet, filter, gen) {
    return {
      wallet, filter, gen,
      started: false,
      onProgress: null,
      positions: [],          // matching positions, any order (sorted when a page is read)
      emptyHidden: 0,         // matching open positions left out because they are empty (bg.isEmptyLp)
      seen: new Set(),        // position addresses already read
      failed: new Set(),      // "DLMM" | "DAMM v2"
      scanCapped: false,      // the open lists were cut (the closed ones: dlmmListCapped, dammCapped)
      uncapped: false,        // countAll: the closed lists are read past the scan cap
      tries: new Map(),       // request key -> failed tries (MAX_TRIES)
      waitMs: 0,              // the last fill stopped for the rate limit: ms until the host may be asked
      feeTotals: null,        // promise of closedFeeTotals (unfiltered closed summary)
      feeTotalsFailed: false,
      closedFetched: new Set(), // closed-list pools whose closed positions were asked for
      dlmmQueue: [],          // closed-list pools not asked for yet, newest close first
      dlmmListPage: 0,
      dlmmListDone: false,
      dlmmListCapped: false,
      dlmmListTotal: null,    // pools in the closed list (its totalCount), for the counting progress
      dlmmListBound: Infinity, // newest close a pool not listed yet can have
      dlmmMore: new Map(),    // pool -> { meta, status, page, bound }: a pool with more than one page of positions
      dammCursor: null,
      dammPages: 0,
      dammDone: false,
      dammCapped: false,
      dammBound: Infinity,
      chain: Promise.resolve(),
    };
  }

  function add(q, p) {
    if (!p.address || q.seen.has(p.address)) return;
    q.seen.add(p.address);
    if (!bg.lpMatchesFilter(p, q.filter)) return;
    if (!q.filter.showEmpty && bg.isEmptyLp(p)) q.emptyHidden++;
    else q.positions.push(p);
  }

  // A request that failed is asked again later, up to MAX_TRIES. A failure while the host is paused
  // (after a 429) doesn't count: it never reached the host.
  function again(q, key, url) {
    if (bg.pausedMs(url) > 0) return true;
    const tries = (q.tries.get(key) || 0) + 1;
    q.tries.set(key, tries);
    return tries < MAX_TRIES;
  }

  // Pages of a closed list a query reads: the scan cap, or far more while counting a summary
  const listPages = (q) => (q.uncapped ? COUNT_LIST_PAGES : bg.WALLET_LP_SCAN_PAGES);

  // countAll: read the closed lists on past the scan cap
  function uncap(q) {
    if (q.uncapped) return;
    q.uncapped = true;
    if (q.dlmmListCapped) Object.assign(q, { dlmmListCapped: false, dlmmListDone: false });
    if (q.dammCapped) Object.assign(q, { dammCapped: false, dammDone: false });
  }

  // One pool's open or closed positions
  async function fetchDlmmPool(q, meta, status, page = 1) {
    const url = dlmmPoolUrl(q, meta, status, page);
    const kept = status === "closed" ? closedPoolKey(meta, url) : null;
    const data = await (kept ? closedPools.load(kept, () => fetchAnswer(url)) : get(q, url));
    const rows = Array.isArray(data.positions) ? data.positions : [];
    const list = rows.map((row) => bg.dlmmLpPosition(row, meta));
    list.forEach((p) => add(q, p));
    const key = `${status}|${meta.pool}`;
    if (data.hasNext === true && list.length) {
      q.dlmmMore.set(key, { meta, status, page: page + 1, bound: status === "open" ? Infinity : Math.min(...list.map(bg.lpSortKey)) });
    } else {
      q.dlmmMore.delete(key);
    }
    return list.length;
  }

  function takePoolList(q, items) {
    for (const item of items) {
      const meta = bg.dlmmPoolMeta(item);
      if (meta.lastClosedAt != null) q.dlmmListBound = meta.lastClosedAt;
      if (!M.solana.isPublicKey(meta.pool) || q.closedFetched.has(meta.pool)) continue;
      if (!poolMatches(M.baseTokenOf(meta.x, meta.y), meta.pool, q.filter)) continue;
      q.dlmmQueue.push(meta);
    }
  }

  // The next page of the closed-pool list. With a search, every page up to the cap is read at once
  // after the first (its total says how many there are): the matches can be anywhere in the list.
  async function fetchDlmmPoolList(q) {
    if (q.dlmmListPage >= listPages(q)) {
      q.dlmmListDone = true;
      q.dlmmListCapped = true;
      return 1;
    }
    const url = (page) => `${DLMM_API}/portfolio?user=${q.wallet}&page=${page}&page_size=${POOL_LIST_SIZE}&days_back=${daysBack(q.filter)}`;
    const first = ++q.dlmmListPage;
    let data;
    try {
      data = await get(q, url(first));
    } catch (err) {
      // Asked again later (the caller marks DLMM failed once the tries are used up)
      q.dlmmListPage--;
      if (again(q, `list|${first}`, DLMM_API)) return 1;
      throw err;
    }
    if (first === 1) q.dlmmListTotal = num(data.totalCount);
    const items = Array.isArray(data.pools) ? data.pools : [];
    takePoolList(q, items);
    if (data.hasNext !== true || !items.length) {
      q.dlmmListDone = true;
      return 1;
    }
    if (!q.filter.token || first !== 1) return 1;
    const pages = Math.ceil((num(data.totalCount) || 0) / (num(data.pageSize) || POOL_LIST_SIZE));
    // No usable total: read on page by page
    if (pages <= 1) return 1;
    const last = Math.min(pages, listPages(q));
    const rest = [];
    for (let page = 2; page <= last; page++) rest.push(page);
    // A page that fails doesn't throw away the ones that arrived: DLMM is reported as incomplete
    const answers = await Promise.allSettled(rest.map((page) => get(q, url(page))));
    for (const a of answers) {
      if (a.status === "fulfilled") takePoolList(q, Array.isArray(a.value?.pools) ? a.value.pools : []);
      else q.failed.add("DLMM");
    }
    q.dlmmListPage = last;
    q.dlmmListDone = true;
    if (pages > last) q.dlmmListCapped = true;
    return 1 + rest.length;
  }

  // The next few closed-list pools, in parallel. Returns how many requests it made: pools already
  // kept (closedPools) are taken along without counting, so a round reads on past them.
  async function fetchQueuedPools(q) {
    const size = q.uncapped ? COUNT_CONCURRENCY : CONCURRENCY;
    const batch = [];
    let requests = 0;
    while (q.dlmmQueue.length && requests < size) {
      const meta = q.dlmmQueue.shift();
      if (q.closedFetched.has(meta.pool)) continue;
      batch.push(meta);
      if (!closedPoolKept(q, meta)) requests++;
    }
    batch.forEach((meta) => q.closedFetched.add(meta.pool));
    const retry = [];
    await Promise.all(batch.map(async (meta) => {
      try {
        await fetchDlmmPool(q, meta, "closed");
      } catch {
        // Back to the front of the queue (it is among the newest left), unless its tries are used up
        if (again(q, `closed|${meta.pool}`, DLMM_API)) {
          q.closedFetched.delete(meta.pool);
          retry.push(meta);
        } else {
          q.failed.add("DLMM");
        }
      }
    }));
    q.dlmmQueue.unshift(...retry);
    return requests;
  }

  // Every open DAMM v2 position (of one pool, when `pool` is given), following next_cursor up to the
  // scan cap like the closed list
  async function fetchDammOpen(q, pool = null) {
    let cursor = null;
    for (let n = 0; n < bg.WALLET_LP_SCAN_PAGES; n++) {
      let url = `${DAMM_API}/wallets/${q.wallet}/open_positions?limit=${DAMM_PAGE_SIZE}`;
      if (pool) url += `&pool=${pool}`;
      else if (q.filter.tokenIsAddress) url += `&token_mint=${q.filter.token}`;
      if (cursor) url += `&next_cursor=${encodeURIComponent(cursor)}`;
      const data = await get(q, url);
      const rows = Array.isArray(data.data) ? data.data : [];
      rows.forEach((row) => add(q, bg.dammLpPosition(row, false)));
      cursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
      if (!cursor || !rows.length) return;
    }
    q.scanCapped = true;
  }

  // DAMM v2 closed_positions without start_time picks its own range: ask for the same span as DLMM
  const dammClosedStart = (q) => q.filter.from ?? nowSec() - MAX_DAYS * DAY;

  async function fetchDammClosed(q) {
    if (q.dammPages >= listPages(q)) {
      q.dammDone = true;
      q.dammCapped = true;
      return 1;
    }
    q.dammPages++;
    let url = `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=${DAMM_PAGE_SIZE}&start_time=${dammClosedStart(q)}`;
    if (q.poolOnly) url += `&pool=${q.filter.token}`;
    if (q.dammCursor) url += `&next_cursor=${encodeURIComponent(q.dammCursor)}`;
    try {
      const data = await get(q, url);
      const rows = Array.isArray(data.data) ? data.data : [];
      const list = rows.map((row) => bg.dammLpPosition(row, true));
      list.forEach((p) => add(q, p));
      q.dammCursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
      if (!q.dammCursor || !list.length) q.dammDone = true;
      else q.dammBound = Math.min(...list.map(bg.lpSortKey));
    } catch {
      q.dammPages--;
      if (!again(q, `damm|${q.dammPages}`, DAMM_API)) {
        q.failed.add("DAMM v2");
        q.dammDone = true;
      }
    }
    return 1;
  }

  // Every open DLMM pool, all its pages: page 1 tells how many there are, the rest come at once
  async function fetchDlmmOpenPools(q) {
    const f = q.filter;
    const mintParam = f.tokenIsAddress && !q.poolOnly ? `&token_mint=${f.token}` : "";
    const url = (page) => `${DLMM_API}/portfolio/open?user=${q.wallet}&page=${page}&page_size=${POOL_LIST_SIZE}${mintParam}`;
    const first = await get(q, url(1));
    const lists = [first];
    const total = Math.ceil((num(first.totalCount) || 0) / (num(first.pageSize) || POOL_LIST_SIZE));
    const pages = Math.min(OPEN_POOL_PAGES, total);
    // More pages than are read (or more, with no usable total): the open positions are incomplete
    if (first.hasNext === true && (total > OPEN_POOL_PAGES || pages <= 1)) q.scanCapped = true;
    if (first.hasNext === true && pages > 1) {
      lists.push(...await Promise.all(Array.from({ length: pages - 1 }, (_, i) => get(q, url(i + 2)))));
    }
    const metas = lists.flatMap((d) => (Array.isArray(d.pools) ? d.pools : [])).map(bg.dlmmPoolMeta)
      .filter((meta) => M.solana.isPublicKey(meta.pool) && poolMatches(M.baseTokenOf(meta.x, meta.y), meta.pool, f));
    let done = 0;
    q.onProgress?.({ done, total: metas.length });
    await mapLimit(metas, bg.WALLET_LP_OPEN_CONCURRENCY, async (meta) => {
      await attempt(q, "DLMM", () => fetchDlmmPool(q, meta, "open"));
      q.onProgress?.({ done: ++done, total: metas.length });
    });
  }

  // A search for an address: is it a pool this wallet used? Then only that pool is read.
  async function checkPoolAddress(q) {
    const pool = q.filter.token;
    const meta = { pool, x: tokenOf("", "?"), y: tokenOf("", "?"), binStep: null, lastClosedAt: null };
    // DAMM v2 has no "any status" list: a pool where every position is closed shows only in the closed one
    const [dlmm, dammOpen, dammClosed] = await Promise.all([
      get(q, `${DLMM_API}/positions/${pool}/pnl?user=${q.wallet}&status=all&page_size=1`).catch(() => null),
      get(q, `${DAMM_API}/wallets/${q.wallet}/open_positions?limit=1&pool=${pool}`).catch(() => null),
      get(q, `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=1&start_time=${dammClosedStart(q)}&pool=${pool}`).catch(() => null),
    ]);
    const rowsOf = (answer, key) => (Array.isArray(answer?.[key]) ? answer[key].length : 0);
    const dlmmRows = rowsOf(dlmm, "positions");
    const dammRows = rowsOf(dammOpen, "data") + rowsOf(dammClosed, "data");
    if (!dlmmRows && !dammRows) return false;
    q.poolOnly = true;
    if (dlmmRows) {
      // Its tokens: the pool list item would be best, but the open list (by mint) and the
      // position rows don't carry them; the pool itself does
      const info = await get(q, `${DLMM_API}/pools/${pool}`).catch(() => null);
      if (info) {
        meta.x = tokenOf(info.token_x?.address, info.token_x?.symbol);
        meta.y = tokenOf(info.token_y?.address, info.token_y?.symbol);
        meta.binStep = num(info.pool_config?.bin_step);
      }
      const statuses = q.filter.status === "all" ? ["open", "closed"] : [q.filter.status];
      await Promise.all(statuses.map((status) => attempt(q, "DLMM", () => fetchDlmmPool(q, meta, status))));
    }
    q.dlmmListDone = true;
    if (wants(q, "open")) await attempt(q, "DAMM v2", () => fetchDammOpen(q, pool));
    if (wants(q, "closed")) await fetchDammClosed(q);
    else q.dammDone = true;
    return true;
  }

  // Open positions first (every one is needed for the newest-first order), plus the first page of
  // each closed list
  async function firstRound(q) {
    const f = q.filter;
    if (f.tokenIsAddress && await checkPoolAddress(q)) return;
    const jobs = [];
    if (wants(q, "open")) {
      jobs.push(attempt(q, "DLMM", () => fetchDlmmOpenPools(q)));
      jobs.push(attempt(q, "DAMM v2", () => fetchDammOpen(q)));
    }
    if (wants(q, "closed")) {
      jobs.push(fetchDammClosed(q));
      jobs.push(attempt(q, "DLMM", () => fetchDlmmPoolList(q), () => { q.dlmmListDone = true; }));
    } else {
      q.dammDone = true;
      q.dlmmListDone = true;
    }
    await Promise.all(jobs);
  }

  // The streams that may still hold positions, each with the newest sort key it can still yield
  function pending(q) {
    const list = [];
    if (!q.dammDone) list.push({ bound: q.dammBound, host: DAMM_API, run: () => fetchDammClosed(q) });
    for (const [key, more] of q.dlmmMore) {
      list.push({
        bound: more.bound,
        host: DLMM_API,
        run: async () => {
          q.dlmmMore.delete(key);
          try {
            await fetchDlmmPool(q, more.meta, more.status, more.page);
          } catch {
            if (again(q, `more|${key}|${more.page}`, DLMM_API)) q.dlmmMore.set(key, more);
            else q.failed.add("DLMM");
          }
          return 1;
        },
      });
    }
    if (q.dlmmQueue.length) {
      list.push({ bound: q.dlmmQueue[0].lastClosedAt ?? Infinity, host: DLMM_API, run: () => fetchQueuedPools(q) });
    } else if (!q.dlmmListDone) {
      list.push({
        bound: q.dlmmListBound,
        host: DLMM_API,
        run: async () => {
          let n = 1;
          await attempt(q, "DLMM", async () => { n = await fetchDlmmPoolList(q); }, () => { q.dlmmListDone = true; });
          return n;
        },
      });
    }
    return list;
  }

  // The newest sort key a position not loaded yet can have; -Infinity when everything is loaded.
  // Only closed positions are still unloaded, and one that closed before `from` can't match.
  function frontier(q) {
    // A position newer than `to` doesn't match, so the newest one that still can is at most `to`
    const top = Math.min(Math.max(-Infinity, ...pending(q).map((s) => s.bound)), q.filter.to ?? Infinity);
    return q.filter.from != null && top < q.filter.from ? -Infinity : top;
  }

  // ms to wait before asking the host: paused after a 429, or (reserve > 0) fewer than `reserve`
  // requests left in its rate-limit window
  function hostWait(url, reserve) {
    const paused = bg.pausedMs(url);
    if (paused > 0) return paused;
    const room = reserve > 0 ? bg.rateRoom(url) : null;
    return room && room.remaining <= reserve ? room.resetMs + 250 : 0;
  }

  // Loads until `target` positions are certainly the newest and at least `count` are loaded (so the
  // pager knows which pages exist), or every stream is read, or `budget` requests were made, or
  // ROUND_MS passed. Stops early when the next request's host must wait (q.waitMs says how long).
  async function fill(q, target, count = target, budget = bg.WALLET_LP_REQUESTS_PER_REPLY, { reserve = 0 } = {}) {
    if (!q.started) {
      q.started = true;
      await firstRound(q);
    }
    q.waitMs = 0;
    const until = Date.now() + ROUND_MS;
    let requests = 0;
    while (requests < budget && Date.now() <= until) {
      const top = frontier(q);
      if (top === -Infinity) break;
      // Strictly newer than anything unread: the same test as `settled` in pageOf (a tie could still sort in)
      if (q.positions.length >= count && q.positions.filter((p) => bg.lpSortKey(p) > top).length >= target) break;
      const next = pending(q).reduce((a, b) => (b.bound > a.bound ? b : a));
      const wait = hostWait(next.host, reserve);
      if (wait > 0) {
        q.waitMs = wait;
        break;
      }
      requests += (await next.run()) || 1;
    }
  }

  // settled: the page can't change any more. Either everything is read, or the page is full and its
  // oldest row is newer than any position still unread. An unsettled page may gain rows (or have
  // rows pushed to the next page) once more is read: the view doesn't keep it and asks again.
  function pageOf(q, page) {
    q.positions.sort((a, b) => bg.lpSortKey(b) - bg.lpSortKey(a) || (a.address < b.address ? -1 : 1));
    const start = (page - 1) * PER_PAGE;
    const positions = q.positions.slice(start, start + PER_PAGE);
    const top = frontier(q);
    return {
      positions,
      settled: top === -Infinity || (positions.length === PER_PAGE && bg.lpSortKey(positions[PER_PAGE - 1]) > top),
      hasMore: q.positions.length > start + PER_PAGE || top !== -Infinity,
      lastPage: top === -Infinity ? Math.max(1, Math.ceil(q.positions.length / PER_PAGE)) : null,
      pagesKnown: Math.max(1, Math.ceil(q.positions.length / PER_PAGE)),
      failed: [...q.failed].sort(),
      scanCapped: q.scanCapped || q.dlmmListCapped || q.dammCapped,
      waitMs: q.waitMs,
    };
  }

  /* ── Summary: the positions of the query ───────────────────── */

  // A sum over positions; null when any of them lacks the value (DAMM v2 has no SOL amounts), so
  // a total is never shown short
  const total = (list, key) => (list.every((p) => p[key] != null) ? list.reduce((a, p) => a + p[key], 0) : null);

  // The unfiltered all-time totals of closed positions (exact and cheap: two requests). A search,
  // hidden tokens or a time range need the positions themselves.
  function allTimeClosed(q) {
    const w = q.wallet;
    return Promise.all([
      get(q, `${DLMM_API}/portfolio/total?user=${w}`).catch(() => null),
      get(q, `${DAMM_API}/wallets/${w}/total`).catch(() => null),
    ]).then(([dlmm, damm]) => {
      const both = (a, b) => (a == null || b == null ? null : a + b);
      return {
        count: both(int(dlmm?.totalClosedPositions), int(damm?.total_closed_positions)),
        pnlUsd: both(num(dlmm?.totalPnlUsd), num(damm?.total_pnl_usd)),
        pnlSol: both(num(dlmm?.totalPnlSol), num(damm?.total_pnl_sol)),
      };
    });
  }

  const unfiltered = (f) => !f.token && !f.exclude?.length && f.from == null && f.to == null;

  // A sum over rows; null when any row lacks the value
  const addUp = (rows, value) => {
    const values = rows.map(value);
    return values.every((v) => v != null) ? values.reduce((a, b) => a + b, 0) : null;
  };

  async function answer(url) {
    const data = await bg.fetchJson(url, { timeout: bg.TIMEOUTS.walletLp });
    if (data == null || typeof data !== "object") throw new Error("No answer");
    return data;
  }

  // DLMM: the closed-pool list, 1000 pools a request. Each pool's totalFee / totalFeeSol and
  // totalDeposit / totalDepositSol are those of its closed positions (open ones left out; checked
  // against the positions' own sums, 20 Nov 2026). Not cached with `get`: the pages are large.
  async function dlmmClosedTotals(q) {
    const url = (page) => `${DLMM_API}/portfolio?user=${q.wallet}&page=${page}&page_size=${FEE_LIST_SIZE}&days_back=${MAX_DAYS}`;
    const first = await answer(url(1));
    const size = num(first.pageSize) || FEE_LIST_SIZE;
    const pages = first.hasNext === true ? Math.ceil((num(first.totalCount) || 0) / size) : 1;
    if (first.hasNext === true && pages <= 1) throw new Error("No usable total");
    if (pages > FEE_LIST_PAGES) throw new Error("Too many pools to add up");
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => answer(url(i + 2))));
    const pools = new Map();
    for (const data of [first, ...rest]) {
      for (const item of Array.isArray(data.pools) ? data.pools : []) pools.set(str(item?.poolAddress), item);
    }
    const rows = [...pools.values()];
    return {
      count: int(first.totalPositions),
      depositUsd: addUp(rows, (r) => num(r.totalDeposit)),
      depositSol: addUp(rows, (r) => num(r.totalDepositSol)),
      feesUsd: addUp(rows, (r) => num(r.totalFee)),
      feesSol: addUp(rows, (r) => num(r.totalFeeSol)),
    };
  }

  // DAMM v2: every closed position, 1000 a request
  async function dammClosedTotals(q) {
    const rows = new Map();
    let cursor = null;
    for (let n = 0; n < FEE_LIST_PAGES; n++) {
      let url = `${DAMM_API}/wallets/${q.wallet}/closed_positions?limit=${FEE_LIST_SIZE}&start_time=${nowSec() - DAMM_FEE_DAYS * DAY}`;
      if (cursor) url += `&next_cursor=${encodeURIComponent(cursor)}`;
      const data = await answer(url);
      const list = Array.isArray(data.data) ? data.data : [];
      list.forEach((row) => rows.set(str(row?.position_address), row));
      cursor = typeof data.next_cursor === "string" && data.next_cursor ? data.next_cursor : null;
      if (!cursor || !list.length) {
        const all = [...rows.values()];
        return {
          count: all.length,
          depositUsd: addUp(all, (r) => usdOf(r.total_deposits)),
          depositSol: addUp(all, (r) => solOf(r.total_deposits)),
          feesUsd: addUp(all, (r) => usdOf(r.total_claimed_fees)),
          feesSol: addUp(all, (r) => solOf(r.total_claimed_fees)),
        };
      }
    }
    throw new Error("Too many positions to add up");
  }

  // The closed positions' fees and deposits, both protocols, without reading a position (unfiltered
  // closed summary). null when either list failed or is too long; read once per query.
  function closedFeeTotals(q) {
    if (q.feeTotalsFailed) return Promise.resolve(null);
    q.feeTotals ??= Promise.all([dlmmClosedTotals(q), dammClosedTotals(q)]).then(([dlmm, damm]) => {
      const both = (key) => (dlmm[key] == null || damm[key] == null ? null : dlmm[key] + damm[key]);
      // Without the USD fees (a list without the per-pool totals) the positions are counted instead
      if (both("feesUsd") == null) return null;
      return {
        count: dlmm.count == null ? null : dlmm.count + damm.count,
        depositUsd: both("depositUsd"),
        depositSol: both("depositSol"),
        feesUsd: both("feesUsd"),
        feesSol: both("feesSol"),
      };
    }).catch(() => {
      q.feeTotalsFailed = true;
      return null;
    });
    return q.feeTotals;
  }

  // How far counting a summary got: closed-list pools read / listed (DLMM, which is nearly all the
  // requests). Only without a search or hidden tokens, where every listed pool is read.
  function countProgress(q) {
    const f = q.filter;
    if (f.status === "open" || f.token || f.exclude?.length || !q.dlmmListTotal) return null;
    return { done: Math.min(q.closedFetched.size, q.dlmmListTotal), total: q.dlmmListTotal };
  }

  /**
   * The summary of a query (WalletLpSummary, src/shared/protocol.js): the positions that match its
   * filter, added up. complete: false while some are unread (the numbers are those read so far).
   */
  async function summaryOf(q) {
    const list = q.positions;
    // A closed list cut at the scan cap isn't the whole range: counting (countAll) reads it on
    const complete = frontier(q) === -Infinity && !q.dlmmListCapped && !q.dammCapped;
    const out = {
      status: q.filter.status,
      complete,
      count: list.length,
      pnlUsd: total(list, "pnlUsd"),
      pnlSol: total(list, "pnlSol"),
      depositUsd: total(list, "depositUsd"),
      depositSol: total(list, "depositSol"),
      feesUsd: total(list, "feesUsd"),
      feesSol: total(list, "feesSol"),
      valueUsd: q.filter.status === "open" ? total(list, "valueUsd") : null,
      valueSol: q.filter.status === "open" ? total(list, "valueSol") : null,
      inRange: list.filter((p) => p.inRange === true).length,
      rangeKnown: list.filter((p) => p.inRange != null).length,
      winsUsd: list.filter((p) => p.pnlUsd > 0).length,
      winsSol: list.filter((p) => p.pnlSol > 0).length,
      emptyHidden: q.emptyHidden,
      progress: countProgress(q),
    };
    // Closed, all time, nothing filtered: PnL and count come from the APIs' own totals, fees and
    // deposits from the per-pool totals: every number is known without reading the positions
    if (q.filter.status === "closed" && unfiltered(q.filter)) {
      const [exact, totals] = await Promise.all([allTimeClosed(q), closedFeeTotals(q)]);
      if (exact.count != null) {
        Object.assign(out, exact, { exact: true });
        if (totals) {
          Object.assign(out, {
            complete: true,
            depositUsd: totals.depositUsd,
            depositSol: totals.depositSol,
            feesUsd: totals.feesUsd,
            feesSol: totals.feesSol,
            // Fees and deposits reach back 365 days (DLMM's list); the all-time count says if that's all
            feesPartial: totals.count == null || totals.count < exact.count,
            // Wins need every position: not counted here
            winsUsd: null,
            winsSol: null,
            progress: null,
          });
        }
      }
    }
    return out;
  }

  /* ── Entry point ─────────────────────────────────────────────── */

  const queries = bg.createCache({ ttl: 5 * 60 * 1000, max: 20 });

  /**
   * One page of a wallet's LP history (request from bg.parseWalletLpRequest). Resolves a
   * WalletLpReply (src/shared/protocol.js). onProgress({ done, total }) hears the open pools read.
   * readOn: the view asks again for a page cut short (settled: false), so the query continues.
   * countAll: the summary isn't complete yet; read on toward the end of the history (one more
   * round of requests), so the view can ask until it is.
   */
  bg.walletLpHistory = async function({ wallet, page, filter, fresh, readOn = false, countAll = false, onProgress = null }) {
    if (fresh) generations.set(wallet, (generations.get(wallet) || 0) + 1);
    const gen = generations.get(wallet) || 0;
    const key = `${gen}|${wallet}|${filter.token}|${(filter.exclude || []).join(",")}|${filter.status}|${filter.from ?? ""}|${filter.to ?? ""}|${filter.showEmpty ? "empty" : ""}`;
    let q = queries.get(key);
    // Page 1 again after a failure (Retry, not reading on): start over, so the source that failed is asked again
    if (!q || (page === 1 && q.failed.size && !readOn)) {
      q = newQuery(wallet, filter, gen);
      queries.set(key, q);
    }
    // One page at a time per query: a second request waits, then reads what the first one loaded
    const run = q.chain.then(async () => {
      q.onProgress = onProgress;
      // The unfiltered closed summary's totals load alongside the page
      if (filter.status === "closed" && unfiltered(filter)) closedFeeTotals(q);
      try {
        // Enough positions to show this page, and to tell whether the pager's last number has any
        const reach = (M.walletPagerReach(page) - 1) * PER_PAGE + 1;
        await fill(q, page * PER_PAGE, reach);
        if (countAll) {
          uncap(q);
          await fill(q, Infinity, Infinity, bg.WALLET_LP_SUMMARY_REQUESTS, { reserve: RATE_RESERVE });
        }
        return { page, ...pageOf(q, page), summary: await summaryOf(q) };
      } finally {
        q.onProgress = null;
      }
    });
    q.chain = run.catch(() => {});
    const reply = await run;
    if (reply.failed.length === 2 && !reply.positions.length) {
      queries.delete(key);
      return { success: false, error: "Meteora's data API didn't answer. Try again shortly." };
    }
    return { success: true, ...reply };
  };
})();
