/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: finding a token's pools
   One scan (resolveAndFetchPools) per token address:
   1. resolve the address (token mint or pair) and ask DexScreener,
      the Meteora search and the Solana RPC at once (Round 1);
   2. fetch exact details for pools that still lack them (Phase 2).
   A widget gets a payload each time the picture improves, then
   the final result. Results are reused for 1.2s (live polls) and
   kept 60s for an instant answer when a token is opened again.
   Every fresh final result goes to bg.onFreshPools listeners
   (src/bg/alerts.js checks it against the watchlist).
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

(function() {
  const M = MetAgent;
  const bg = M.bg = M.bg || {};
  const T = bg.TIMEOUTS;

  const DEXSCREENER = "https://api.dexscreener.com/latest/dex";
  const DATAPI = { "DLMM": "https://dlmm.datapi.meteora.ag", "DAMM v2": "https://damm-v2.datapi.meteora.ag" };
  const POOL_TYPES = ["DLMM", "DAMM v2"];
  // Pools per Meteora `pools?query=<mint>` search. The API sorts by TVL, and many $0 pools tie, so their
  // order changes between requests: a page that cuts off inside that tail returns a different set each poll
  // (an empty SOL pool appearing and disappearing made the "missing DAMM v2" bar flicker). Ask for all of them.
  const SEARCH_PAGE_SIZE = 100;
  // Pools per scan whose exact details are fetched (highest volume first); the rest are estimated
  const DETAILED_POOLS = 6;
  // Minimum gap between progress updates while Phase 2 pool details arrive
  const PROGRESS_THROTTLE_MS = 150;

  // ── Caches ──
  // Every cache below that is listed in `warm` is kept across service worker restarts
  const save = () => warm.save();

  // Remembered between scans so polling skips the "is this a pair address?" request
  const knownMints = bg.createCache({ max: 500, onChange: save });   // mint -> true
  const pairMints = bg.createCache({ max: 500, onChange: save });    // pair address -> its token's mint
  // On-chain mint data for the safety check. A failed RPC answer is kept 30s so polling doesn't hammer the RPCs.
  const mintSecurity = bg.createCache({ ttl: (d) => (d.rpcFailed ? 30e3 : 5 * 60e3), max: 200, onChange: save });
  // Recent final results by address and by mint: shown at once when a token is opened again
  // (stale-while-revalidate). Incomplete results are never kept: the next poll should retry.
  const recentResults = bg.createCache({ ttl: 60e3, max: 25, onChange: save });
  // A final result from the last 1.2s is reused as is (live polls ask every 1.5s, sometimes from several tabs)
  const justSettled = bg.createCache({ ttl: 1200, max: 50 });
  // Raw Meteora Data API pool details, shared by scans, alerts and Quick Fill. Fresh for 4s (fees and
  // TVL move). A pool the API doesn't know (not indexed yet, or not this type) is cached as null for 15s,
  // so polling doesn't ask again every time. A failed request caches nothing.
  const datapiPools = bg.createCache({ ttl: (info) => (info ? 4e3 : 15e3), max: 200 });

  const warm = bg.sessionMirror(M.KEYS.warmCache, {
    mints: { cache: knownMints },
    pairs: { cache: pairMints },
    mintSecurity: { cache: mintSecurity },
    results: { cache: recentResults, rows: 10 }, // the large ones: only the newest
  });

  const rememberMint = (addr) => {
    if (!knownMints.has(addr)) knownMints.set(addr, true);
  };
  const rememberPair = (pairAddr, mint) => {
    if (pairMints.get(pairAddr) !== mint) pairMints.set(pairAddr, mint);
  };

  /**
   * One pool's Meteora Data API details, or null when the API doesn't know it. Rejects when the
   * request failed (timeout, 429, 5xx), so a caller can tell "unknown" from "not there".
   * `retryMiss` asks again even if the pool was missing a moment ago (Quick Fill: users open brand-new pools).
   */
  bg.datapiPool = function(type, address, { timeout = T.poolDetail, retryMiss = false } = {}) {
    const key = `${type}:${address}`;
    if (retryMiss && datapiPools.get(key) === null) datapiPools.delete(key);
    return datapiPools.load(key, async () => {
      const meta = { failed: false };
      const info = await bg.fetchJson(`${DATAPI[type]}/pools/${encodeURIComponent(address)}`, { timeout, meta });
      if (!info && meta.failed) throw new Error("Meteora Data API unavailable");
      return info;
    });
  };

  const NO_MINT_ACCOUNT = { exists: false, freezeAuthority: null, mintAuthority: null, transferFeeBps: 0, transferFeePct: 0, isToken2022: false };

  // Freeze/mint authority and Token-2022 transfer fee of `mint`, read on-chain
  function fetchMintSecurity(mint) {
    return mintSecurity.load(mint, async () => {
      const answer = await bg.rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
      return answer
        ? { ...M.parseMintAccountRpc(answer.value), rpcFailed: false }
        : { ...NO_MINT_ACCOUNT, rpcFailed: true };
    });
  }

  /**
   * Phase 2: exact details for the Meteora pools that lack them, highest volume first. The rest
   * get an estimate; an unlabelled pool the Data API doesn't know as DLMM or DAMM v2 is rejected
   * (never shown). A pool whose request failed keeps its estimate and marks the result partial.
   */
  async function enrichMeteoraPools(pairs, mint, { meta, onPoolDone }) {
    const todo = pairs
      .filter((p) => M.isSupportedMeteoraPair(p) && !p._meteoraData?.isExact)
      .sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0));
    const estimate = (p, type) => {
      p._meteoraData = type ? bg.estimateMeteoraData(p, type) : { isRejected: true };
    };

    for (const p of todo.slice(DETAILED_POOLS)) estimate(p, M.classifyPoolType(p));

    await Promise.allSettled(todo.slice(0, DETAILED_POOLS).map(async (p) => {
      const labelled = M.classifyPoolType(p);
      if (!M.solana.isPublicKey(p.pairAddress)) return estimate(p, labelled);
      // An unlabelled pool is asked as both types at once
      let failed = false;
      const answers = await Promise.all((labelled ? [labelled] : ["DAMM v2", "DLMM"]).map((type) =>
        bg.datapiPool(type, p.pairAddress).then(
          (info) => (info ? { info, type } : null),
          () => { failed = true; return null; }
        )
      ));
      const found = answers.find(Boolean);
      if (found) {
        p._meteoraData = bg.meteoraData(found.info, found.type, mint);
        if (p._meteoraData.tvl != null) p.liquidity = { ...(p.liquidity || {}), usd: p._meteoraData.tvl };
      } else {
        estimate(p, labelled);
        if (failed) meta.failed = true;
      }
      onPoolDone?.();
    }));
  }

  // Payloads carry an increasing number so the content script can drop an update that arrives after a
  // newer one (the first reply and later pushes travel on different channels). Time-based, so it keeps
  // increasing across service worker restarts.
  let lastSeq = 0;
  const nextSeq = () => (lastSeq = Math.max(Date.now(), lastSeq + 1));

  // A copy, so a payload already sent doesn't change while Phase 2 fills in the pools
  const copyPair = (p) => (p._meteoraData ? { ...p, _meteoraData: { ...p._meteoraData } } : { ...p });

  // The payload for the widget (PoolsPayload in src/shared/protocol.js). Only shown pools are sent.
  function makePayload({ tokenMint, pairs, names, prices, rugTelemetry, rugPending, partial, phase }) {
    return {
      tokenMint,
      tokenSymbol: names.tokenSymbol,
      tokenName: names.tokenName,
      allPairs: pairs.filter(M.isShownPool).map(copyPair),
      benchmarkPrice: prices.benchmarkPrice,
      marketCap: prices.marketCap,
      rugTelemetry,
      rugPending,
      partial,
      phase,
      seq: nextSeq(),
    };
  }

  /**
   * One scan of `addr` (a token mint or a pair address). With `onUpdate`, a payload goes out each
   * time the picture improves: first pools (~50-300ms, safety check pending) → Round 1 merged →
   * each Phase 2 pool and the RPC answer (throttled). Resolves the final payload.
   */
  async function resolveAndFetchPools(addr, { addressKind = "unknown", onUpdate = null } = {}) {
    await warm.ready;
    const meta = { failed: false };
    let tokenMint = addr;
    let allPairs = [];
    let searches = [null, null]; // Meteora search answers, in POOL_TYPES order

    // ── Progress updates (only when the caller passes onUpdate) ──
    let emitted = false;
    let finished = false;
    let lastEmitAt = 0;
    let emitTimer = null;
    const emit = (payload) => {
      if (!onUpdate || finished) return;
      emitted = true;
      lastEmitAt = Date.now();
      onUpdate(payload);
    };

    // DexScreener answers in ~50ms and already labels Meteora pools as DLMM / DAMM v2 (DYN2). The Meteora
    // search takes ~300ms but also knows pools DexScreener hasn't indexed yet. Whichever shows a pool
    // first goes out right away; the safety check is pending (rugPending) until the RPC answers.
    const emitEarly = (pairs) => {
      if (!onUpdate || emitted || !pairs.some(M.isShownPool)) return;
      bg.repairQuotePrices(pairs, tokenMint);
      emit(makePayload({
        tokenMint,
        pairs,
        names: bg.tokenNames(pairs, tokenMint),
        prices: bg.benchmark(pairs, tokenMint),
        rugTelemetry: null,
        rugPending: true,
        partial: false,
        phase: 1,
      }));
    };

    // ── Round 1 requests ──
    const pairsOf = (answer) => (Array.isArray(answer?.pairs) ? answer.pairs : []);
    const fetchDexTokens = (mint) =>
      bg.fetchJson(`${DEXSCREENER}/tokens/${mint}`, { timeout: T.dexscreener, meta }).then((answer) => {
        emitEarly(pairsOf(answer));
        return answer;
      });
    const fetchDexPair = (timeout) => bg.fetchJson(`${DEXSCREENER}/pairs/solana/${addr}`, { timeout, meta });
    const searchMeteora = (mint) =>
      Promise.all(POOL_TYPES.map((type) =>
        bg.fetchJson(`${DATAPI[type]}/pools?query=${encodeURIComponent(mint)}&page_size=${SEARCH_PAGE_SIZE}`, { timeout: T.meteoraSearch, meta })
      )).then((answers) => {
        if (onUpdate && !emitted) {
          emitEarly(POOL_TYPES.flatMap((type, i) => bg.searchPairs(answers[i], type, mint).map((e) => e.pair)));
        }
        return answers;
      });

    // The RPC safety check is started here but not awaited: pools are shown before it answers
    let mintCheck = null; // { mint, promise }
    const startMintCheck = (mint) => {
      mintCheck = M.solana.isPublicKey(mint) ? { mint, promise: fetchMintSecurity(mint) } : null;
    };
    const mintExists = async () => !!(await mintCheck?.promise)?.exists;
    const fetchByMint = async (mint, fallbackPair = null) => {
      startMintCheck(mint);
      const [tokens, answers] = await Promise.all([fetchDexTokens(mint), searchMeteora(mint)]);
      searches = answers;
      allPairs = pairsOf(tokens);
      if (allPairs.length === 0 && fallbackPair) allPairs = [fallbackPair];
    };
    const switchToMint = async (mint, pair) => {
      tokenMint = mint;
      rememberPair(addr, mint);
      await fetchByMint(mint, pair);
    };

    // ── Which token is `addr`? ──
    const knownMint = knownMints.has(addr);
    const knownPairMint = pairMints.get(addr);

    if (addressKind === "pair" && !knownPairMint && !knownMint) {
      // Lowercased DexScreener pair URL: resolve pair → mint first, then ask everything about the mint
      const { pair, mint } = bg.targetMintOfPair(await fetchDexPair(T.dexscreener));
      if (mint) await switchToMint(mint, pair);
    } else if (knownMint || knownPairMint || addressKind === "mint") {
      // Known mint, or a URL that only holds mints: DexScreener, the Meteora search and the RPC all start at once
      tokenMint = knownPairMint || addr;
      await fetchByMint(tokenMint);
      const hasAnyPool = allPairs.length > 0 || searches.some((s) => s?.data?.length > 0);
      // Only a token without any pool waits for the RPC here (an existing mint account proves a mint)
      if (hasAnyPool || (await mintExists())) {
        if (!knownPairMint) rememberMint(addr);
      } else if (!knownMint && !knownPairMint) {
        // Safety net: a pair address in a /token/-style URL
        const { pair, mint } = bg.targetMintOfPair(await fetchDexPair(T.pairRecheck));
        if (mint && mint !== tokenMint) await switchToMint(mint, pair);
      }
    } else {
      // Ambiguous address: the token and pair lookups, the Meteora search and the RPC all start at once
      startMintCheck(addr);
      const [tokens, pairAnswer, answers] = await Promise.all([fetchDexTokens(addr), fetchDexPair(T.dexscreener), searchMeteora(addr)]);
      searches = answers;
      allPairs = pairsOf(tokens);
      // An existing mint account also proves a mint: zero-pool tokens then skip the pair lookup on later polls
      if (allPairs.length > 0 || (await mintExists())) {
        rememberMint(addr);
      } else if (pairAnswer) {
        const { pair, mint } = bg.targetMintOfPair(pairAnswer);
        if (mint && mint !== addr) {
          await switchToMint(mint, pair);
        } else if (mint) {
          rememberPair(addr, mint);
          if (allPairs.length === 0 && pair) allPairs = [pair];
        }
      }
    }

    // ── Merge the Meteora search: new pools are added, pools DexScreener listed get the exact data ──
    POOL_TYPES.forEach((type, i) => {
      for (const { pair, exact } of bg.searchPairs(searches[i], type, tokenMint)) {
        const existing = allPairs.find((p) => p.pairAddress === pair.pairAddress);
        if (!existing) {
          allPairs.push(pair);
        } else if (M.isMeteoraDex(existing.dexId) && !M.isDammV1(existing)) {
          existing._meteoraData = exact;
          if (exact.tvl != null) existing.liquidity = { ...(existing.liquidity || {}), usd: exact.tvl };
        }
      }
    });

    bg.repairQuotePrices(allPairs, tokenMint);
    let prices = bg.benchmark(allPairs, tokenMint);
    const names = bg.tokenNames(allPairs, tokenMint);
    const signals = bg.rugSignals(tokenMint, searches[0]?.data, searches[1]?.data, allPairs);

    // Only a resolved mint gets a safety check: an unresolved pair address has no mint account to read.
    // A cached RPC answer is used right away; otherwise the safety result follows as its own update.
    let mintMeta = mintCheck ? mintSecurity.get(mintCheck.mint) ?? null : null;
    let rugPending = !!mintCheck && !mintMeta;

    const payload = (phase) => makePayload({
      tokenMint,
      pairs: allPairs,
      names,
      prices,
      rugTelemetry: {
        mintMeta,
        holders: signals.holders,
        fdvUsd: signals.fdvUsd ?? prices.marketCap,
        createdAtMs: signals.createdAtMs,
        freezeAuthorityDisabledHint: signals.freezeAuthorityDisabledHint,
        isBlacklistedPool: signals.isBlacklistedPool,
      },
      rugPending,
      partial: meta.failed,
      phase,
    });

    // A snapshot of the pools so far. Skipped while no pool is shown yet: that avoids flashing
    // "No pools" before Phase 2 verifies unlabelled pools (the final result decides).
    const emitProgress = () => {
      if (allPairs.some(M.isShownPool)) emit(payload(1));
    };
    const scheduleEmit = () => {
      if (!onUpdate || finished || emitTimer) return;
      emitTimer = setTimeout(() => {
        emitTimer = null;
        emitProgress();
      }, Math.max(0, PROGRESS_THROTTLE_MS - (Date.now() - lastEmitAt)));
    };

    const mintMetaReady = mintCheck
      ? mintCheck.promise.then((data) => {
          mintMeta = data;
          if (rugPending) {
            rugPending = false;
            scheduleEmit();
          }
        }).catch(() => { rugPending = false; })
      : Promise.resolve();

    // Phase 2 is only needed when some Meteora pools still lack exact details
    const needsEnrich = allPairs.some((p) => M.isSupportedMeteoraPair(p) && !p._meteoraData?.isExact);

    // Round 1 is in: send it unless the final result is already complete
    if (needsEnrich || rugPending) emitProgress();

    // ── Phase 2: each finished pool is sent as an update, while the RPC finishes ──
    await Promise.all([
      needsEnrich
        ? enrichMeteoraPools(allPairs, tokenMint, { meta, onPoolDone: scheduleEmit })
            .catch((e) => console.warn("[MetAgent Background] Error enriching Meteora pools:", e.message))
        : null,
      mintMetaReady,
    ]);
    finished = true;
    clearTimeout(emitTimer);

    if (needsEnrich) {
      // DAMM v1 and rejected pools don't count toward the final benchmark
      const counted = allPairs.filter((p) => !(p.chainId === "solana" && M.isMeteoraDex(p.dexId) &&
        (M.isDammV1(p) || p._meteoraData?.isRejected)));
      bg.repairQuotePrices(counted, tokenMint); // enriched pools may know more quote prices now
      prices = bg.benchmark(counted, tokenMint);
    }
    return payload(2);
  }

  // ── Serving results ──
  const scans = new Map(); // addr -> { promise, last (latest progress payload), listeners }
  const freshListeners = [];

  // fn(payload) runs for every fresh final result (not for results reused from a cache)
  bg.onFreshPools = function(fn) {
    freshListeners.push(fn);
  };

  /**
   * The final payload for `addr`: one that settled within 1.2s, the scan already running for it,
   * or a new scan. `onUpdate` gets the scan's progress payloads; a caller that joins a running
   * scan first gets the latest one.
   */
  bg.getPools = function(addr, { addressKind = "unknown", onUpdate = null } = {}) {
    const settled = justSettled.get(addr);
    if (settled) return Promise.resolve(settled);

    const running = scans.get(addr);
    if (running) {
      if (onUpdate) {
        if (running.last) {
          try { onUpdate(running.last); } catch {}
        }
        running.listeners.push(onUpdate);
      }
      return running.promise;
    }

    const scan = { promise: null, last: null, listeners: onUpdate ? [onUpdate] : [] };
    const end = () => {
      if (scans.get(addr) === scan) scans.delete(addr);
    };
    scan.promise = resolveAndFetchPools(addr, {
      addressKind,
      onUpdate: (update) => {
        scan.last = update;
        for (const fn of scan.listeners) {
          try { fn(update); } catch {}
        }
      },
    }).then(
      (data) => {
        end();
        if (!data.partial) {
          justSettled.set(addr, data);
          recentResults.set(addr, data);
          if (data.tokenMint && data.tokenMint !== addr) recentResults.set(data.tokenMint, data);
        }
        for (const fn of freshListeners) {
          Promise.resolve().then(() => fn(data)).catch((e) => console.warn("[MetAgent Background] Pool result listener failed:", e.message));
        }
        return data;
      },
      (err) => {
        end();
        throw err;
      }
    );
    scans.set(addr, scan);
    return scan.promise;
  };

  /**
   * Answers a widget's FETCH_POOLS request. Resolves the reply ({ success, data } or { success: false, error }).
   *   fast false (the silent 1.5s polls): only the final result.
   *   fast true: a result that just settled (<2ms); else a recent one marked `stale`, refreshed and
   *   pushed to the tab; else the first progress update, with every later one pushed to the tab.
   */
  bg.servePools = function(addr, { addressKind = "unknown", fast = true, tabId = null } = {}) {
    const ok = (data) => ({ success: true, data });
    const fail = (err) => {
      console.error("[MetAgent Background] Error resolving pools:", err);
      return { success: false, error: err?.message || "Failed to fetch pools" };
    };
    const push = (data) => {
      if (data) bg.sendToTab(tabId, { type: M.MSG.POOLS_ENRICHED, requestedAddr: addr, data });
    };

    if (!fast) return bg.getPools(addr, { addressKind }).then(ok, fail);

    return new Promise((reply) => {
      // After a service worker restart the saved caches are restored first (a few ms)
      warm.whenReady(() => {
        const settled = justSettled.get(addr);
        if (settled) return reply(ok(settled));

        const recent = recentResults.get(addr) ?? (pairMints.has(addr) ? recentResults.get(pairMints.get(addr)) : undefined);
        if (recent) {
          reply(ok({ ...recent, stale: true }));
          // Only the final result is pushed: early updates have less than the cached result on screen
          bg.getPools(addr, { addressKind }).then(push, () => {});
          return;
        }

        // The first update is the reply; every later one (and the final result) is pushed
        let replied = false;
        const deliver = (data) => {
          if (replied) return push(data);
          replied = true;
          reply(ok(data));
        };
        bg.getPools(addr, { addressKind, onUpdate: deliver }).then(deliver, (err) => {
          if (replied) return;
          replied = true;
          reply(fail(err));
        });
      });
    });
  };
})();
