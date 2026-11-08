/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: reading API answers
   Pure functions (no requests, no state) that turn Meteora Data
   API and DexScreener answers into MetAgent's shapes: the one
   Data API pool parser (`_meteoraData`), Meteora search results
   as pairs, the estimate for pools without details, token names,
   safety signals, and the benchmark price. Covered by
   tests/background.test.js.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

(function() {
  const M = MetAgent;
  const bg = M.bg = M.bg || {};

  // A finite number from a number or numeric string, else null
  const num = bg.num = function(v) {
    const n = v == null ? NaN : parseFloat(v);
    return Number.isFinite(n) ? n : null;
  };

  // The side of a Meteora Data API pool that holds `mint`: { token, other, isX }, or null
  bg.mintSide = function(mPool, mint) {
    const m = String(mint || "").toLowerCase();
    if (!m || !mPool) return null;
    if (mPool.token_x?.address?.toLowerCase() === m) return { token: mPool.token_x, other: mPool.token_y, isX: true };
    if (mPool.token_y?.address?.toLowerCase() === m) return { token: mPool.token_y, other: mPool.token_x, isX: false };
    return null;
  };

  /**
   * The live USD price of `tokenMint` in a Meteora Data API pool, from its `current_price`
   * (token_y per 1 token_x) and the quote token's USD price, plus the token's own USD oracle
   * price (`tokenOracleUsd`) from the same snapshot.
   */
  bg.meteoraPoolUsdPrice = function(mPool, tokenMint) {
    const side = bg.mintSide(mPool, tokenMint);
    if (!side) return { poolUsdPrice: null, tokenOracleUsd: null };
    const oracle = num(side.token?.price);
    const tokenOracleUsd = oracle > 0 ? oracle : null;

    const current = num(mPool.current_price);
    if (!(current > 0)) return { poolUsdPrice: null, tokenOracleUsd };
    let quoteUsd = num(side.other?.price);
    if (!(quoteUsd > 0) && M.STABLE_USD_MINTS_LOWER.has(String(side.other?.address || "").toLowerCase())) quoteUsd = 1;
    if (!(quoteUsd > 0)) return { poolUsdPrice: null, tokenOracleUsd };

    const price = side.isX ? current * quoteUsd : quoteUsd / current;
    return { poolUsdPrice: Number.isFinite(price) && price > 0 ? price : null, tokenOracleUsd };
  };

  /**
   * A Meteora Data API pool (`/pools/<address>` or a search result) as the `_meteoraData` that
   * src/api.js normalizePair reads. The only parser of that API's pool fields.
   *   type: "DLMM" | "DAMM v2"   tokenMint: the watched token (for its price in this pool), optional
   */
  bg.meteoraData = function(info, type, tokenMint = null) {
    const { poolUsdPrice, tokenOracleUsd } = bg.meteoraPoolUsdPrice(info, tokenMint);
    return {
      fee24h: num(info.fees?.["24h"]),
      feeTvlRatio24h: num(info.fee_tvl_ratio?.["24h"]),
      tvl: num(info.tvl), // dust TVL (< $0.001) is zeroed in normalizePair
      baseFeePct: num(info.pool_config?.base_fee_pct),
      binStep: num(info.pool_config?.bin_step ?? info.bin_step),
      apr: num(info.apr),
      poolUsdPrice,
      tokenOracleUsd,
      verifiedType: type,
      isDlmm: type === "DLMM",
      isDammV2: type === "DAMM v2",
      isExact: true,
      // On-chain token order, for the pool name (see MetAgent.poolDisplayName)
      tokenXSymbol: info.token_x?.symbol || null,
      tokenYSymbol: info.token_y?.symbol || null,
    };
  };

  /**
   * `_meteoraData` estimated from a pair's DexScreener numbers, for a pool whose exact details
   * aren't loaded. An unknown fee tier or bin step stays null (shown as "—"), never a guess, so
   * fees are only estimated from volume when the fee tier is known.
   */
  bg.estimateMeteoraData = function(p, type) {
    const isDlmm = type === "DLMM";
    const baseFeePct = p._meteoraData?.baseFeePct ?? null;
    const tvl = Math.max(0, num(p._meteoraData?.tvl ?? p.liquidity?.usd) ?? 0);
    const fee24h = baseFeePct != null ? ((p.volume?.h24 || 0) * baseFeePct) / 100 : null;
    const feeTvlRatio24h = fee24h != null && tvl >= 1 ? (fee24h / tvl) * 100 : null;
    return {
      fee24h,
      feeTvlRatio24h,
      tvl,
      baseFeePct,
      binStep: p._meteoraData?.binStep ?? null,
      apr: feeTvlRatio24h,
      verifiedType: type,
      isDlmm,
      isDammV2: !isDlmm,
      isExact: false,
    };
  };

  /**
   * The pools of a Meteora `pools?query=<mint>` answer that contain `mint`, as DexScreener-style
   * pairs with the watched token on the base side. Returns [{ pair, exact }]; `exact` is the pool's
   * `_meteoraData`, for when DexScreener already listed the same pool.
   */
  bg.searchPairs = function(answer, type, mint) {
    if (!Array.isArray(answer?.data)) return [];
    const isDlmm = type === "DLMM";
    const out = [];
    for (const mPool of answer.data) {
      const side = bg.mintSide(mPool, mint);
      if (!side || !M.solana.isPublicKey(mPool.address)) continue;
      const exact = bg.meteoraData(mPool, type, mint);
      const tvl = num(mPool.tvl) ?? 0;
      const oracle = num(side.token?.price);
      const price = exact.poolUsdPrice ?? (oracle > 0 ? oracle : null);
      const token = (t) => ({ address: t?.address, name: t?.name, symbol: t?.symbol });
      out.push({
        exact,
        pair: {
          chainId: "solana",
          dexId: isDlmm ? "dlmm" : "meteora",
          pairAddress: mPool.address,
          labels: isDlmm ? ["DLMM"] : ["DAMM v2", "DYN2"],
          baseToken: token(side.token),
          quoteToken: token(side.other),
          priceUsd: price != null ? String(price) : null,
          volume: { h24: mPool.volume?.["24h"] || 0 },
          liquidity: { usd: tvl },
          marketCap: side.token?.market_cap || null,
          _tokenMint: mint,
          // Built from the Meteora search, not listed by DexScreener: `priceUsd` is Meteora's own
          // pool price, so normalizePair must not treat it as a DexScreener snapshot
          _fromMeteoraSearch: true,
          _meteoraData: { ...exact, fee24h: exact.fee24h ?? 0, tvl },
        },
      });
    }
    return out;
  };

  /**
   * Token-level safety signals from the Meteora search pools of `mint` (holders, FDV, freeze hint,
   * blacklist) and the earliest pool creation time from those plus DexScreener's pairs.
   */
  bg.rugSignals = function(mint, dlmmList, dammList, pairs) {
    let holders = null;
    let fdvUsd = null;
    let freezeAuthorityDisabledHint = null;
    let earliestCreatedMs = null;
    let matched = 0;
    let blacklisted = 0;
    const noteCreated = (ms) => {
      if (ms != null && (earliestCreatedMs == null || ms < earliestCreatedMs)) earliestCreatedMs = ms;
    };

    for (const list of [dlmmList, dammList]) {
      if (!Array.isArray(list)) continue;
      for (const p of list) {
        const side = bg.mintSide(p, mint);
        if (!side) continue;
        matched++;
        if (p.is_blacklisted === true) blacklisted++;
        const tok = side.token;
        if (tok) {
          const h = Number(tok.holders);
          if (Number.isFinite(h) && h >= 0 && (holders == null || h > holders)) holders = h;
          const mc = Number(tok.market_cap);
          if (Number.isFinite(mc) && mc > 0 && (fdvUsd == null || mc > fdvUsd)) fdvUsd = mc;
          if (typeof tok.freeze_authority_disabled === "boolean") {
            if (tok.freeze_authority_disabled === false) freezeAuthorityDisabledHint = false;
            else if (freezeAuthorityDisabledHint == null) freezeAuthorityDisabledHint = true;
          }
        }
        noteCreated(M.normalizeEpochMs(p.created_at));
      }
    }
    for (const p of pairs || []) noteCreated(M.normalizeEpochMs(p?.pairCreatedAt));

    return {
      holders,
      fdvUsd,
      createdAtMs: earliestCreatedMs,
      freezeAuthorityDisabledHint,
      isBlacklistedPool: matched > 0 && blacklisted === matched,
    };
  };

  // Token symbol and name of `mint` from DexScreener-style pairs
  bg.tokenNames = function(pairs, mint) {
    const m = String(mint || "").toLowerCase();
    let tokenSymbol = null;
    let tokenName = null;
    for (const p of pairs) {
      if (p.baseToken?.address?.toLowerCase() === m) {
        tokenSymbol = p.baseToken.symbol || tokenSymbol;
        tokenName = p.baseToken.name || tokenName;
      } else if (p.quoteToken?.address?.toLowerCase() === m) {
        tokenSymbol = p.quoteToken.symbol || tokenSymbol;
        tokenName = p.quoteToken.name || tokenName;
      }
      if (tokenSymbol && tokenName) break;
    }
    if (!tokenSymbol && pairs[0]?.baseToken?.symbol) {
      tokenSymbol = pairs[0].baseToken.symbol;
      tokenName = pairs[0].baseToken.name || tokenName;
    }
    return { tokenSymbol, tokenName };
  };

  /**
   * The pair from a DexScreener `/pairs/solana/<address>` answer and the mint of the token it
   * trades: the base token, unless the base is a quote asset (SOL, USDC, …) and the quote isn't.
   */
  bg.targetMintOfPair = function(answer) {
    const pair = answer?.pair || answer?.pairs?.[0] || null;
    if (!pair) return { pair: null, mint: null };
    const isQuoteAsset = (t) => M.TRUSTED_QUOTE_MINTS_LOWER.has(String(t?.address || "").toLowerCase());
    const target = isQuoteAsset(pair.baseToken) && !isQuoteAsset(pair.quoteToken) && pair.quoteToken?.address
      ? pair.quoteToken
      : pair.baseToken;
    return { pair, mint: M.solana.isPublicKey(target?.address) ? target.address : null };
  };

  /**
   * The token's benchmark price and market cap across its liquid Solana markets (PumpSwap,
   * pump.fun pairs, Raydium, Meteora, …): a liquidity + volume weighted median of the top 5.
   * Pool price gaps on the cards are measured against it.
   */
  bg.benchmark = function(pairs, mint) {
    if (!pairs || pairs.length === 0) return { benchmarkPrice: null, marketCap: null };
    let benchmarkPrice = null;
    let marketCap = null;

    // SOL's USD price from any SOL pair, for pairs that only quote a price in SOL
    let solPrice = null;
    for (const p of pairs) {
      if (!M.SOL_MINTS_LOWER.has((p?.quoteToken?.address || "").toLowerCase())) continue;
      const usd = parseFloat(p.priceUsd);
      const native = parseFloat(p.priceNative);
      if (Number.isFinite(usd) && usd > 0 && Number.isFinite(native) && native > 0) {
        solPrice = usd / native;
        break;
      }
    }

    const scored = [];
    for (const p of pairs) {
      const price = M.tokenUsdPrice(p, mint, solPrice);
      if (price == null || price <= 0) continue;
      const tvl = Math.max(parseFloat(p?._meteoraData?.tvl) || 0, parseFloat(p?.liquidity?.usd) || 0);
      const vol = Math.max(0, parseFloat(p?.volume?.h24) || 0);
      // Skip dead or graduated pump.fun bonding curves with no liquidity or activity
      if ((p?.dexId || "").toLowerCase() === "pumpfun" && tvl < 50 && vol < 100) continue;
      scored.push({ pair: p, price, tvl, vol, weight: Math.sqrt(Math.max(tvl, 1) * Math.max(vol, 100)) });
    }

    if (scored.length > 0) {
      // Pools with real depth first (TVL >= $500 or 24h volume >= $1,000), then active ones
      // (TVL >= $50 or volume >= $100), then any
      const tier1 = scored.filter((s) => s.tvl >= 500 || s.vol >= 1000);
      const tier2 = scored.filter((s) => s.tvl >= 50 || s.vol >= 100);
      const set = tier1.length > 0 ? tier1 : (tier2.length > 0 ? tier2 : scored);

      set.sort((a, b) => b.weight - a.weight);
      const top = set.slice(0, 5);
      const totalWeight = top.reduce((sum, s) => sum + s.weight, 0);
      let cumulative = 0;
      for (const s of [...top].sort((a, b) => a.price - b.price)) {
        cumulative += s.weight;
        if (cumulative >= totalWeight * 0.5) {
          benchmarkPrice = s.price;
          break;
        }
      }
      if (benchmarkPrice == null) benchmarkPrice = top[0].price;
      marketCap = top[0].pair.marketCap || top[0].pair.fdv || null;
    }

    if (!marketCap) {
      const withMc = pairs.find((p) => (p.marketCap != null && p.marketCap > 0) || (p.fdv != null && p.fdv > 0));
      if (withMc) marketCap = withMc.marketCap || withMc.fdv || null;
    }
    return { benchmarkPrice, marketCap };
  };
})();
