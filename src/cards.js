/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool Cards & Views
   Renders top Meteora pool cards, primary metrics, price warnings,
   token bar, and empty/error states
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.renderNoPools = function(mint) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  content.innerHTML = `
    <div class="metagent-empty">
      <div class="metagent-empty-icon">
        <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
          <circle cx="16" cy="16" r="12" stroke="#5c5c5c" stroke-width="1.5" stroke-dasharray="4 3"/>
          <path d="M12 20L20 12M12 12L20 20" stroke="#5c5c5c" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <p class="metagent-empty-title">${mint ? "No Meteora Pools Found" : "No Token Detected"}</p>
      <p class="metagent-empty-sub">${mint ? MetAgent.truncateAddr(mint) : "Navigate to a token or screener page"}</p>
      ${mint ? `<a class="metagent-action-btn" href="https://app.meteora.ag/pools?search=${encodeURIComponent(mint)}" target="_blank" rel="noopener noreferrer">
        Search on Meteora ↗
      </a>` : `
      <a class="metagent-action-btn" href="https://app.meteora.ag" target="_blank" rel="noopener noreferrer">
        Explore Meteora ↗
      </a>
      `}
    </div>
  `;
  MetAgent.showLoading(false);
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) filterDot.style.display = MetAgent.isFilterActive() ? "inline-block" : "none";
};

MetAgent.renderPoolsView = function() {
  const content = document.getElementById("metagent-content");
  if (!content) return;

  const { cachedAllPools, currentMint, cachedBenchmarkPrice, cachedMarketCap, filterState } = MetAgent.state;
  if (!cachedAllPools || cachedAllPools.length === 0) {
    MetAgent.renderNoPools(currentMint);
    return;
  }

  const resolvedMint = cachedAllPools[0]?._tokenMint || currentMint;
  const tokenSymbol = cachedAllPools[0]?.baseToken?.symbol || "";
  const mintShort = MetAgent.truncateAddr(resolvedMint);
  const totalCount = cachedAllPools.length;

  // Resolve token market cap from state or pool data
  const resolvedMarketCap = cachedMarketCap || cachedAllPools.find((p) => p.marketCap || p.fdv)?.marketCap || cachedAllPools.find((p) => p.fdv)?.fdv || null;

  const filteredPools = MetAgent.getFilteredAndSortedPools();
  const displayPools = filteredPools.slice(0, filterState.topN);

  // Update active filter indicator dot
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) {
    filterDot.style.display = MetAgent.isFilterActive() ? "block" : "none";
  }

  let html = `
    <div class="metagent-token-bar">
      <span class="metagent-token-addr" id="metagent-copy-mint" title="Click to copy mint: ${resolvedMint}">
        ${tokenSymbol ? `<strong>${tokenSymbol}</strong> · ` : ""}${mintShort}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" opacity="0.6">
          <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
          <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
        </svg>
      </span>
      <div class="metagent-token-bar-right">
        ${resolvedMarketCap != null ? `<span class="metagent-market-ref" title="Token Market Capitalization">mc: <strong>${MetAgent.formatUSD(resolvedMarketCap)}</strong></span>` : ""}
        <span class="metagent-pool-count">${totalCount} pool${totalCount !== 1 ? "s" : ""}</span>
      </div>
    </div>
  `;

  // If filters are currently active, show a subtle 1-line hint with a quick reset link
  if (MetAgent.isFilterActive()) {
    html += `
      <div class="metagent-active-filter-strip">
        <span>Showing <strong>${displayPools.length}</strong> of ${filteredPools.length} pools</span>
        <button class="metagent-strip-filter-link" id="metagent-open-filter-strip">Edit Filters</button>
      </div>
    `;
  }

  if (displayPools.length === 0) {
    html += `
      <div class="metagent-empty">
        <p class="metagent-empty-title">No pools match current filters</p>
        <p class="metagent-empty-sub">Try changing pool type or disabling filters</p>
        <button class="metagent-action-btn" id="metagent-clear-filters">Reset Filters</button>
      </div>
    `;
  } else {
    displayPools.forEach((pool, i) => {
      const feeRateStr = pool.fee24hPct != null && pool.fee24hPct > 0 ? MetAgent.formatFeeRate(pool.fee24hPct) : "—";
      const feeUsdStr = MetAgent.formatUSD(pool.fee24h);
      const volStr = MetAgent.formatUSD(pool.volume24h);
      const tvlStr = MetAgent.formatUSD(pool.tvl);
      const priceStr = MetAgent.formatPrice(pool.price);
      const changeStr = MetAgent.formatPctChange(pool.priceChange24h);

      const isTop = i === 0;
      const badgeSlug = pool.type.toLowerCase().replace(/\s+/g, "-");
      const gapSign = pool.priceGapPct != null ? (pool.priceGapPct > 0 ? "+" : "") : "";
      const gapStr = pool.priceGapPct != null ? `${gapSign}${pool.priceGapPct.toFixed(1)}%` : "0.0%";

      let priceDiffTileClass = "";
      let priceDiffColorClass = "";
      if (pool.priceWarning === "severe") {
        priceDiffTileClass = "metagent-tile-warning-severe";
        priceDiffColorClass = "metagent-gap-severe-text";
      } else if (pool.priceWarning === "mild") {
        priceDiffTileClass = "metagent-tile-warning-mild";
        priceDiffColorClass = "metagent-gap-mild-text";
      }

      html += `
        <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-card-addr="${pool.address}">
          <!-- Card Header: Title + Type + Top Badge + Address + Price + Trade Button -->
          <div class="metagent-card-head">
            <div class="metagent-head-left">
              <div class="metagent-head-title-row">
                <span class="metagent-pool-name" title="${pool.name}">${pool.name}</span>
                <span class="metagent-type-badge metagent-badge-${badgeSlug}">${pool.type}</span>
                ${isTop ? '<span class="metagent-top-badge">TOP</span>' : ""}
              </div>
              <div class="metagent-head-sub-row">
                <span class="metagent-card-addr" data-copy-addr="${pool.address}" title="Click to copy pool address: ${pool.address}">
                  <span>${MetAgent.truncateAddr(pool.address)}</span>
                  <svg width="7.5" height="7.5" viewBox="0 0 12 12" fill="none" opacity="0.6">
                    <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
                    <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
                  </svg>
                </span>
                <span class="metagent-head-price" title="Pool token price">${priceStr}</span>
              </div>
            </div>
            <div class="metagent-head-right">
              <a class="metagent-quick-trade" href="${pool.meteoraUrl}" target="_blank" rel="noopener noreferrer" title="Open pool on Meteora">
                <span>Trade</span>
                <svg width="7.5" height="7.5" viewBox="0 0 10 10" fill="none">
                  <path d="M2 8L8 2M8 2H3.5M8 2V6.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </a>
            </div>
          </div>

          <!-- Price Dislocation Alert Banner (Shown when severe/mild gap detected) -->
          ${pool.priceWarning !== "none" ? `
            <div class="metagent-warning-banner metagent-warning-${pool.priceWarning}" title="${pool.priceWarningText}">
              <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
                <path d="M8 1L1 14h14L8 1zm0 3.5l4.5 8.5H3.5L8 4.5zM7.25 7h1.5v3h-1.5V7zm0 4h1.5v1.5h-1.5V11z"/>
              </svg>
              <span>Price gap: <strong>${gapStr}</strong> vs benchmark</span>
            </div>
          ` : ""}

          <!-- Bento Metric Tiles: 4 Columns x 2 Rows (Harmonized with Filter Window) -->
          <div class="metagent-bento-grid">
            <!-- Row 1: Core Yield & Volume Performance -->
            <div class="metagent-tile metagent-tile-yield" title="24h Fee to TVL ratio (Daily yield %)">
              <span class="metagent-tile-lbl">24H FEES/TVL</span>
              <span class="metagent-tile-val metagent-yield-color">${feeRateStr}</span>
            </div>
            <div class="metagent-tile" title="Total USD fees collected in past 24 hours">
              <span class="metagent-tile-lbl">24H FEES</span>
              <span class="metagent-tile-val metagent-fees-color">${feeUsdStr}</span>
            </div>
            <div class="metagent-tile" title="24h Trading Volume">
              <span class="metagent-tile-lbl">VOLUME</span>
              <span class="metagent-tile-val">${volStr}</span>
            </div>
            <div class="metagent-tile" title="Total Value Locked">
              <span class="metagent-tile-lbl">TVL</span>
              <span class="metagent-tile-val">${tvlStr}</span>
            </div>

            <!-- Row 2: Architecture & Market Dynamics -->
            <div class="metagent-tile" title="Base pool fee tier">
              <span class="metagent-tile-lbl">BASE FEE</span>
              <span class="metagent-tile-val">${pool.feeTierPct != null ? `${pool.feeTierPct}%` : "—"}</span>
            </div>
            <div class="metagent-tile metagent-tile-binstep" title="DLMM price bin step">
              <span class="metagent-tile-lbl">BIN STEP</span>
              <span class="metagent-tile-val metagent-bin-color">${pool.binStep != null ? pool.binStep : "—"}</span>
            </div>
            <div class="metagent-tile" title="24h Price Change">
              <span class="metagent-tile-lbl">24H CHANGE</span>
              <span class="metagent-tile-val ${pool.priceChange24h > 0 ? "metagent-green" : pool.priceChange24h < 0 ? "metagent-red" : ""}">${changeStr || "—"}</span>
            </div>
            <div class="metagent-tile ${priceDiffTileClass}" title="Pool price difference vs market benchmark">
              <span class="metagent-tile-lbl">PRICE DIFF</span>
              <span class="metagent-tile-val ${priceDiffColorClass}">${gapStr}</span>
            </div>
          </div>
        </div>
      `;
    });
  }

  content.innerHTML = html;
  MetAgent.showLoading(false);

  // Copy pool address handlers inside cards
  content.querySelectorAll("[data-copy-addr]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const addr = el.getAttribute("data-copy-addr");
      if (addr) {
        navigator.clipboard.writeText(addr).then(() => {
          const original = el.innerHTML;
          el.innerHTML = `<span>Copied!</span>`;
          setTimeout(() => {
            el.innerHTML = original;
          }, 1200);
        });
      }
    });
  });

  // Edit filters link handler
  document.getElementById("metagent-open-filter-strip")?.addEventListener("click", MetAgent.openFilterModal);

  // Reset filters handler
  document.getElementById("metagent-clear-filters")?.addEventListener("click", () => {
    MetAgent.resetFilterState();
    MetAgent.updateFilterModalUI();
    MetAgent.renderPoolsView();
  });

  // Copy Token Mint
  document.getElementById("metagent-copy-mint")?.addEventListener("click", () => {
    navigator.clipboard.writeText(resolvedMint).then(() => {
      const addrEl = document.getElementById("metagent-copy-mint");
      if (addrEl) {
        const original = addrEl.innerHTML;
        addrEl.innerHTML = `<strong>Copied!</strong>`;
        setTimeout(() => {
          addrEl.innerHTML = original;
        }, 1200);
      }
    });
  });
};

MetAgent.renderError = function(err) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  content.innerHTML = `
    <div class="metagent-empty">
      <p class="metagent-empty-title" style="color:#F43F5E;">Error</p>
      <p class="metagent-empty-sub">${err}</p>
      <button class="metagent-action-btn" id="metagent-retry">Retry Scan</button>
    </div>
  `;
  MetAgent.showLoading(false);
  document.getElementById("metagent-retry")?.addEventListener("click", () => {
    const s = MetAgent.state;
    s.currentMint = null;
    s.cachedAllPools = [];
    s.cachedBenchmarkPrice = null;
    MetAgent.scan();
  });
};
