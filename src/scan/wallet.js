/* ──────────────────────────────────────────────────────────────
   MetAgent — Wallet view controller
   Loads the wallet's LP history from the background (FETCH_WALLET_LP,
   src/bg/wallet.js) one page at a time, only when asked: page 1 when
   the wallet opens, the next one when the user clicks it. Settled
   pages stay in MetAgent.state.walletView, so going back costs no
   request; a page cut short (settled: false) stays on screen while
   it is asked for again, and is never served from that cache.
   Asking for a page past the end shows the last page. A
   filter change starts again at page 1. Once a page is on
   screen, its DLMM positions' strategies (Spot / Curve / Bid-Ask,
   FETCH_LP_STRATEGIES, src/bg/strategy.js) and its open DLMM
   positions' bins (FETCH_LP_BINS, src/bg/bins.js) fill in, and a summary
   that isn't complete yet (a time range on a long history) is
   counted on in rounds (countAll) while the page stays usable.
   The view is src/cards/wallet.js; src/scan/controller.js calls
   MetAgent.walletScan when the URL is a wallet page.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const DAY = 86400;
  MetAgent.WALLET_RANGE_SECONDS = Object.freeze({ "24h": DAY, "7d": 7 * DAY, "30d": 30 * DAY, "90d": 90 * DAY });

  // The view's filter as the background takes it: { token, exclude, status, from, to } in unix seconds (local dates)
  MetAgent.walletRequestFilter = function(f, now = Date.now()) {
    const exclude = (f.hide || []).map((h) => h.term);
    const out = { token: f.token || "", exclude, status: f.status || "open", from: null, to: null, showEmpty: f.showEmpty === true };
    const seconds = MetAgent.WALLET_RANGE_SECONDS[f.range];
    if (seconds) {
      out.from = Math.floor(now / 1000) - seconds;
    } else if (f.range === "custom") {
      const day = (value, endOfDay) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
        const ms = new Date(`${value}T${endOfDay ? "23:59:59" : "00:00:00"}`).getTime();
        return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
      };
      out.from = day(f.from, false);
      out.to = day(f.to, true);
      // Dates entered the wrong way round: swap them rather than show nothing
      if (out.from != null && out.to != null && out.from > out.to) [out.from, out.to] = [day(f.to, false), day(f.from, true)];
    }
    return out;
  };

  const handlers = {
    onFilter: (filter) => setFilter(filter),
    // USD / SOL: every amount is in the replies already, so this only repaints
    onUnit: (unit) => {
      const v = MetAgent.state.walletView;
      if (!v || (unit !== "usd" && unit !== "sol") || v.unit === unit) return;
      v.unit = unit;
      paint();
    },
    onPage: (n) => loadPage(n),
    onRefresh: () => refresh(),
    onRetry: () => loadPage(MetAgent.state.walletView?.page || 1),
    // Keep searching: the page was cut short, so the background reads on (Retry would start over)
    onMore: () => loadPage(MetAgent.state.walletView?.page || 1, { readOn: true }),
  };

  function paint() {
    MetAgent.renderWalletView(MetAgent.state.wallet, handlers);
  }

  // A strategy that failed to load (or loaded only in part) is asked again after these waits. The
  // second outlasts the 30s an RPC that answered 429 is left alone (src/bg/http.js).
  const STRATEGY_RETRY_MS = [4000, 35000];

  // The bins of the open DLMM positions on the page on screen (the bin chart), read on-chain in one
  // call (src/bg/bins.js). Unknown → "loading" (shimmer) → LpBins, or null: the plain range bar. A null
  // is asked again after the strategy waits (an RPC that was down or rate limited).
  async function loadBins() {
    const s = MetAgent.state;
    const v = s.walletView;
    const reply = v?.pages[v.page];
    if (!reply) return;
    const wanted = reply.positions.filter((p) => p.type === "DLMM" && p.status === "open" &&
      Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) && v.bins[p.address] === undefined);
    if (!wanted.length) return;
    wanted.forEach((p) => { v.bins[p.address] = "loading"; });
    MetAgent.paintWalletView();
    let answer;
    try {
      answer = await MetAgent.ask({
        type: MetAgent.MSG.FETCH_LP_BINS,
        positions: wanted.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })),
      }, { timeoutMs: MetAgent.WALLET_LP_REPLY_TIMEOUT_MS });
    } catch {
      answer = null;
    }
    if (s.walletView !== v) return;
    let again = 0;
    for (const p of wanted) {
      const got = answer?.success ? answer.bins?.[p.address] ?? null : null;
      v.bins[p.address] = got;
      if (got) continue;
      const tries = (v.binTries[p.address] || 0) + 1;
      v.binTries[p.address] = tries;
      if (tries <= STRATEGY_RETRY_MS.length) again = Math.max(again, tries);
    }
    MetAgent.paintWalletView();
    if (again) {
      setTimeout(() => {
        if (s.walletView !== v) return;
        // Only the ones still missing (and not given up on) are asked again
        for (const p of wanted) if (v.bins[p.address] === null && v.binTries[p.address] <= STRATEGY_RETRY_MS.length) delete v.bins[p.address];
        loadBins();
      }, STRATEGY_RETRY_MS[again - 1]);
    }
  }

  // The strategies of the DLMM positions on the page on screen that aren't known yet, or are due
  // another try
  async function loadStrategies() {
    const s = MetAgent.state;
    const v = s.walletView;
    const reply = v?.pages[v.page];
    if (!reply) return;
    const wanted = reply.positions.filter((p) => p.type === "DLMM" &&
      (v.strategies[p.address] === undefined || v.strategyRetry.has(p.address)));
    if (!wanted.length) return;
    wanted.forEach((p) => {
      v.strategyRetry.delete(p.address);
      // A partial result stays on screen while the rest loads
      if (!v.strategies[p.address]?.retry) v.strategies[p.address] = "loading";
    });
    MetAgent.paintWalletView();
    let answer;
    try {
      answer = await MetAgent.ask({
        type: MetAgent.MSG.FETCH_LP_STRATEGIES,
        positions: wanted.map((p) => ({
          address: p.address,
          closed: p.status === "closed",
          // The deposits name no entry price (no X deposited): the pool's price at the opening
          wantPrice: p.depositEntryBin == null,
          pool: p.pool,
          createdAt: p.createdAt,
          binStep: p.binStep,
        })),
      }, { timeoutMs: MetAgent.WALLET_LP_REPLY_TIMEOUT_MS });
    } catch {
      answer = null;
    }
    if (s.walletView !== v) return;
    let again = 0;
    for (const p of wanted) {
      const tries = (v.strategyTries[p.address] || 0) + 1;
      v.strategyTries[p.address] = tries;
      // null: couldn't be told. retry: some of its transactions failed to load.
      const got = answer?.success ? answer.strategies?.[p.address] ?? null : null;
      if ((got === null || got.retry) && tries <= STRATEGY_RETRY_MS.length) {
        v.strategies[p.address] = got || "loading";
        v.strategyRetry.add(p.address);
        again = Math.max(again, tries);
      } else {
        v.strategies[p.address] = got; // shows "—" for what is still unknown
      }
    }
    MetAgent.paintWalletView();
    if (again) setTimeout(() => { if (s.walletView === v) loadStrategies(); }, STRATEGY_RETRY_MS[again - 1]);
  }

  // The view's filter as sent. Kept per filter: "30D" is now − 30 days when it was chosen (or on
  // Refresh), so every page and counting round is the same query in the background, which keys on it
  function requestFilter(v) {
    v.request ??= MetAgent.walletRequestFilter(v.filter);
    return v.request;
  }

  // Asks again for a page cut short at most this often in a row; then the user can ask for more
  const MAX_ROUNDS = 8;
  // Rounds of countAll for one summary (each reads up to bg.WALLET_LP_SUMMARY_REQUESTS more). A
  // 90-day range of a busy wallet is ~1600 pools: ~35 rounds plus any waits for the rate limit.
  const MAX_COUNT_ROUNDS = 300;
  // A round that failed (no answer, timeout) is tried again after a pause, this many times in a row
  const COUNT_RETRIES = 3;
  const COUNT_RETRY_MS = 5000;
  // The longest wait the background can ask for (Meteora's rate-limit window is 10s; a Retry-After may be longer)
  const MAX_WAIT_MS = 65000;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // The summary of the filter isn't complete: ask the background to read on, a round at a time, and
  // repaint as the numbers grow. Waits when the background says the API needs a rest (waitMs), tries
  // a failed round again, and says so when it stops early (summaryStopped). Ends when anything else
  // is asked for (seq) or a page is loading (its loadPage starts counting again).
  async function countSummary(seq) {
    const s = MetAgent.state;
    const v = s.walletView;
    const wallet = s.wallet;
    const gone = () => s.walletView !== v || s.wallet !== wallet || seq !== v.seq || v.loading;
    const stop = () => {
      v.summaryStopped = true;
      paint();
    };
    let errors = 0;
    v.summaryStopped = false;
    for (let round = 0; ; round++) {
      if (gone() || !v.summary || v.summary.complete) return;
      if (round >= MAX_COUNT_ROUNDS) return stop();
      let next = null;
      try {
        next = await MetAgent.ask({
          type: MetAgent.MSG.FETCH_WALLET_LP, wallet, page: v.page, filter: requestFilter(v), readOn: true, countAll: true,
        }, { timeoutMs: MetAgent.WALLET_LP_REPLY_TIMEOUT_MS });
      } catch {
        // no answer in time: tried again below
      }
      if (gone()) return;
      if (!next?.success) {
        if (++errors > COUNT_RETRIES) return stop();
        await sleep(COUNT_RETRY_MS);
        continue;
      }
      errors = 0;
      v.summary = next.summary;
      // Counting reads the page first, so it may settle a page cut short; it may also know more pages now
      if (next.settled) v.pages[next.page] = next;
      paint();
      if (next.waitMs > 0) await sleep(Math.min(next.waitMs, MAX_WAIT_MS));
    }
  }

  // readOn: continue a page cut short (settled: false); the automatic rounds after the first do too
  async function loadPage(page, { fresh = false, round = 0, readOn = round > 0 } = {}) {
    const s = MetAgent.state;
    const v = s.walletView;
    const wallet = s.wallet;
    if (!v || !wallet) return;
    // Already loaded for good: just show it
    if (!fresh && v.pages[page]?.settled) {
      v.page = page;
      v.error = null;
      paint();
      loadStrategies();
      loadBins();
      return;
    }
    const seq = ++v.seq;
    v.loading = true;
    v.progress = null;
    v.error = null;
    v.page = page;
    MetAgent.setStatus("Loading", "loading");
    paint();

    let reply;
    try {
      reply = await MetAgent.ask({
        type: MetAgent.MSG.FETCH_WALLET_LP,
        wallet,
        page,
        filter: requestFilter(v),
        fresh,
        readOn, // continues a page cut short: the background mustn't start over
      }, { timeoutMs: MetAgent.WALLET_LP_REPLY_TIMEOUT_MS });
    } catch (err) {
      reply = { success: false, error: err?.message || "No answer from MetAgent's background" };
    }
    // Another wallet, filter or page was asked for meanwhile: that one paints
    if (s.walletView !== v || s.wallet !== wallet || seq !== v.seq) return;
    // A page past the end (its number was offered before the end was known): show the last one instead
    if (reply?.success && reply.lastPage != null && page > reply.lastPage) {
      v.loading = false;
      loadPage(reply.lastPage);
      return;
    }
    // Cut short: show what is known and read on (the background's query continues where it stopped)
    const again = !!reply?.success && !reply.settled && round + 1 < MAX_ROUNDS;
    v.loading = again;
    v.progress = null;
    if (reply?.success) {
      v.pages[page] = reply;
      v.summary = reply.summary;
      if (!again) MetAgent.setStatus(reply.failed?.length ? `${reply.failed.join(" and ")} data unavailable` : "Active", reply.failed?.length ? "error" : "success");
    } else {
      v.error = reply?.error || "Request failed";
      MetAgent.setStatus(v.error, "error");
    }
    paint();
    if (reply?.success) {
      loadStrategies();
      loadBins();
    }
    if (again) {
      // The API is rate limited: ask again once it may be asked (the reply says when)
      const wait = Math.min(reply.waitMs || 0, MAX_WAIT_MS);
      if (wait > 0) setTimeout(() => { if (s.walletView === v && s.wallet === wallet && seq === v.seq) loadPage(page, { round: round + 1 }); }, wait);
      else loadPage(page, { round: round + 1 });
    } else if (reply?.success && !reply.summary?.complete) {
      countSummary(seq);
    }
  }

  // The background reads a wallet's open pools before page 1 can be sorted: show how far it got
  MetAgent.receiveWalletProgress = function(msg) {
    const v = MetAgent.state.walletView;
    if (!v?.loading || msg.wallet !== MetAgent.state.wallet) return;
    if (!Number.isInteger(msg.done) || !Number.isInteger(msg.total)) return;
    v.progress = { done: msg.done, total: msg.total };
    MetAgent.paintWalletProgress();
  };

  function setFilter(filter) {
    const v = MetAgent.state.walletView;
    if (!v) return;
    if (JSON.stringify(filter) === JSON.stringify(v.filter)) return;
    v.filter = { ...filter };
    v.request = null;
    v.pages = {};
    v.summary = null;
    v.summaryStopped = false;
    loadPage(1);
  }

  // Refresh: forget the loaded pages and ask the background to skip its caches
  function refresh() {
    const v = MetAgent.state.walletView;
    if (!v) return;
    v.pages = {};
    v.request = null; // a preset range moves to now
    v.summary = null;
    v.summaryStopped = false;
    v.strategies = {};
    v.strategyTries = {};
    v.strategyRetry.clear();
    v.bins = {};
    v.binTries = {};
    loadPage(1, { fresh: true });
  }

  /**
   * Shows `wallet`'s LP history in the widget (which must exist). The same wallet again keeps its
   * loaded pages and filter; another one starts fresh at page 1.
   */
  MetAgent.walletScan = function(wallet) {
    const s = MetAgent.state;
    s.mode = "wallet";
    if (s.widgetEl) s.widgetEl.dataset.mode = "wallet";
    if (s.wallet === wallet && s.walletView) {
      paint();
      if (!s.walletView.pages[s.walletView.page]?.settled && !s.walletView.loading) loadPage(s.walletView.page);
      return;
    }
    s.wallet = wallet;
    s.walletView = MetAgent.newWalletView();
    paint();
    loadPage(1);
  };

  // Back to the token views (another page than a wallet's)
  MetAgent.leaveWalletMode = function() {
    const s = MetAgent.state;
    s.mode = "token";
    s.wallet = null;
    s.walletView = null;
    if (s.widgetEl) delete s.widgetEl.dataset.mode;
  };
})();
