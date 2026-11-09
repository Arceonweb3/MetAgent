/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: one pool card and the rug gate
   Both return markup; src/cards/render.js puts them on screen
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Every value in html`` is escaped (token names, symbols and URLs come from token creators)
const html = MetAgent.html;

// A data box's value: while it is still on its way, a shimmer instead of the "—" for "unknown"
const orSkeleton = (value, pending) =>
  value === "—" && pending ? html`<span class="metagent-skel metagent-skel-val" role="img" aria-label="Loading"></span>` : value;

// What replaces the pool list on a token with a danger result, until the user dismisses it
MetAgent.rugGateHtml = function(rugCheck, totalCount) {
  const hardItems = rugCheck.hardFlags
    .map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-hard">${f.detail}</li>`);
  const cautionItems = rugCheck.cautionFlags
    .map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-caution">${f.detail}</li>`);


  return html`
    <div class="metagent-rug-gate" role="alert">
      <div class="metagent-rug-gate-head">
        <div class="metagent-rug-gate-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
            <path d="M10 2L2.5 5.4V9.8C2.5 14.35 5.7 18.45 10 19.5C14.3 18.45 17.5 14.35 17.5 9.8V5.4L10 2Z" class="metagent-rug-gate-shield" stroke-width="1.5"/>
            <path d="M10 6.5V10.8" class="metagent-rug-gate-mark" stroke-width="1.6" stroke-linecap="round"/>
            <circle cx="10" cy="13.8" r="0.95" class="metagent-rug-gate-dot"/>
          </svg>
        </div>
        <div class="metagent-rug-gate-titles">
          <p class="metagent-rug-gate-title">High Rug Risk Detected</p>
          <p class="metagent-rug-gate-sub">${totalCount} Meteora pool${totalCount !== 1 ? "s" : ""} hidden to prevent accidental entry</p>
        </div>
      </div>
      <ul class="metagent-rug-gate-list">
        ${hardItems}
        ${cautionItems}
      </ul>
      <button type="button" class="metagent-rug-bypass-btn" id="metagent-rug-bypass">
        Show ${totalCount} Pool${totalCount !== 1 ? "s" : ""} Anyway
      </button>
    </div>
  `;
};

// One pool: header with the Trade button, then the 4x2 grid of metric tiles
MetAgent.poolCardHtml = function(pool, isTop) {
  const feeRateStr = pool.fee24hPct != null && pool.fee24hPct > 0 ? MetAgent.formatFeeRate(pool.fee24hPct) : "—";
  const feeUsdStr = MetAgent.formatUSD(pool.fee24h);
  const volStr = MetAgent.formatUSD(pool.volume24h);
  const tvlStr = MetAgent.formatUSD(pool.tvl);
  // formatPctChange returns its own <span> markup (a number with a fixed class)
  const changeStr = MetAgent.formatPctChange(pool.priceChange24h);

  const waitingForDex = MetAgent.poolWaitsForDexListing(pool);
  const badgeSlug = pool.type.toLowerCase().replace(/\s+/g, "-");
  const cleanGap = pool.priceGapPct != null
    ? (Math.abs(pool.priceGapPct) < 0.05 ? 0 : pool.priceGapPct)
    : null;
  const gapSign = cleanGap != null && cleanGap > 0 ? "+" : "";
  const gapStr = cleanGap != null ? `${gapSign}${cleanGap.toFixed(1)}%` : "—";

  let priceDiffTileClass = "";
  let priceDiffColorClass = "";
  if (pool.priceWarning === "severe") {
    priceDiffTileClass = "metagent-tile-warning-severe";
    priceDiffColorClass = "metagent-gap-severe-text";
  } else if (pool.priceWarning === "mild") {
    priceDiffTileClass = "metagent-tile-warning-mild";
    priceDiffColorClass = "metagent-gap-mild-text";
  }

  return html`
    <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-card-addr="${pool.address}">
      <!-- Card Header: Title + Type + Top Badge + Trade Button -->
      <div class="metagent-card-head">
        <div class="metagent-head-left">
          <div class="metagent-head-title-row">
            <span class="metagent-pool-name">${pool.name}</span>
            <span class="metagent-type-badge metagent-badge-${badgeSlug}">${pool.type}</span>
            ${isTop ? html`<span class="metagent-top-badge">TOP</span>` : ""}
          </div>
        </div>
        <div class="metagent-head-right">
          <a class="metagent-quick-trade" href="${pool.meteoraUrl}" target="_blank" rel="noopener noreferrer">
            <span>Trade</span>
            <svg width="7.5" height="7.5" viewBox="0 0 10 10" fill="none">
              <path d="M2 8L8 2M8 2H3.5M8 2V6.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </a>
        </div>
      </div>

      <!-- Bento Metric Tiles: 4 Columns x 2 Rows -->
      <div class="metagent-bento-grid">
        <!-- Row 1: Core Yield & Volume Performance -->
        <div class="metagent-tile metagent-tile-yield">
          <span class="metagent-tile-lbl">24H FEES/TVL</span>
          <span class="metagent-tile-val metagent-yield-color">${feeRateStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">24H FEES</span>
          <span class="metagent-tile-val metagent-fees-color">${feeUsdStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">VOLUME</span>
          <span class="metagent-tile-val">${volStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">TVL</span>
          <span class="metagent-tile-val">${tvlStr}</span>
        </div>

        <!-- Row 2: Architecture & Market Dynamics -->
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">BASE FEE</span>
          <span class="metagent-tile-val">${pool.feeTierPct != null ? `${pool.feeTierPct}%` : "—"}</span>
        </div>
        <div class="metagent-tile metagent-tile-binstep">
          <span class="metagent-tile-lbl">BIN STEP</span>
          <span class="metagent-tile-val metagent-bin-color">${pool.binStep ?? "—"}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">24H CHANGE</span>
          <span class="metagent-tile-val ${pool.priceChange24h > 0 ? "metagent-change-up" : pool.priceChange24h < 0 ? "metagent-red" : ""}">${changeStr ? MetAgent.rawHtml(changeStr) : orSkeleton("—", waitingForDex)}</span>
        </div>
        <div class="metagent-tile ${priceDiffTileClass}">
          <span class="metagent-tile-lbl metagent-tile-lbl-row">
            <span>PRICE DIFF</span>
            ${pool.priceWarning !== "none" ? html`<svg class="metagent-tile-warn-icon" width="7.5" height="7.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1L1 14h14L8 1zm0 3.5l4.5 8.5H3.5L8 4.5zM7.25 7h1.5v3h-1.5V7zm0 4h1.5v1.5h-1.5V11z"/></svg>` : ""}
          </span>
          <span class="metagent-tile-val ${priceDiffColorClass}">${orSkeleton(gapStr, waitingForDex)}</span>
        </div>
      </div>
    </div>
  `;
};

})();
