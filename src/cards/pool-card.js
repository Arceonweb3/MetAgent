/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: one pool card and the rug gate
   Both return markup; src/cards/render.js puts them on screen
   ────────────────────────────────────────────────────────────── */

import { html, rawHtml } from "../config.js";
import { iconHtml } from "../ui/icons.js";
import { formatFeeRate, formatBaseFee, formatUSD, formatPctChange, cleanZero } from "../formatters.js";
import { poolWaitsForDexListing } from "../state.js";

// A data box's value: while it is still on its way, a shimmer instead of the "—" for "unknown"
const orSkeleton = (value, pending) =>
  value === "—" && pending ? html`<span class="metagent-skel metagent-skel-val" role="img" aria-label="Loading"></span>` : value;

// What replaces the pool list on a token with a danger result, until the user dismisses it
export function rugGateHtml(rugCheck, totalCount) {
  const hardItems = rugCheck.hardFlags
    .map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-hard">${f.detail}</li>`);
  const cautionItems = rugCheck.cautionFlags
    .map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-caution">${f.detail}</li>`);

  return html`
    <div class="metagent-rug-gate" data-patch-key="rug-gate" role="alert">
      <div class="metagent-rug-gate-head">
        <div class="metagent-rug-gate-icon" aria-hidden="true">
          ${iconHtml("rugShield", { size: 18 })}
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
}

// One pool: header with the Plan (LP Planner) and Trade buttons, then the 4x2 grid of metric tiles
export function poolCardHtml(pool, isTop) {
  const feeRateStr = formatFeeRate(pool.fee24hPct);
  const feeUsdStr = formatUSD(pool.fee24h);
  const volStr = formatUSD(pool.volume24h);
  const tvlStr = formatUSD(pool.tvl);
  // formatPctChange returns its own <span> markup with the colour class (green / red): the one source of that colour
  const changeStr = formatPctChange(pool.priceChange24h);

  const waitingForDex = poolWaitsForDexListing(pool);
  const badgeSlug = pool.type.toLowerCase().replace(/\s+/g, "-");
  const cleanGap = pool.priceGapPct != null ? cleanZero(pool.priceGapPct) : null;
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
    <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-patch-key="pool:${pool.address}">
      <!-- Card Header: Title + Type + Top Badge + Trade Button -->
      <div class="metagent-card-head">
        <div class="metagent-head-left">
          <div class="metagent-head-title-row">
            <span class="metagent-pool-name">${pool.name}</span>
            <span class="metagent-type-badge metagent-badge-${badgeSlug}">${pool.type}</span>
            ${isTop ? html`<span class="metagent-top-badge">TOP</span>` : ""}
            ${pool.isBlacklisted ? html`<span class="metagent-blacklisted-badge">BLACKLISTED</span>` : ""}
          </div>
        </div>
        <div class="metagent-head-right">
          ${pool.type === "DLMM" || pool.type === "DAMM v2" ? html`<button type="button" class="metagent-quick-plan" data-plan-pool="${pool.address}" data-plan-type="${pool.type}" data-plan-name="${pool.name}" aria-label="Plan an LP range for ${pool.name}">Plan</button>` : ""}
          <a class="metagent-quick-trade" href="${pool.meteoraUrl}" target="_blank" rel="noopener noreferrer">
            <span>Trade</span>
            ${iconHtml("arrowUpRight", { size: 7.5 })}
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
          <span class="metagent-tile-val">${formatBaseFee(pool.feeTierPct)}</span>
        </div>
        <div class="metagent-tile metagent-tile-binstep">
          <span class="metagent-tile-lbl">BIN STEP</span>
          <span class="metagent-tile-val metagent-bin-color">${pool.binStep ?? "—"}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">24H CHANGE</span>
          <span class="metagent-tile-val">${changeStr ? rawHtml(changeStr) : orSkeleton("—", waitingForDex)}</span>
        </div>
        <div class="metagent-tile ${priceDiffTileClass}">
          <span class="metagent-tile-lbl metagent-tile-lbl-row">
            <span>PRICE DIFF</span>
            ${pool.priceWarning !== "none" ? iconHtml("warnTriangle", { size: 7.5, className: "metagent-tile-warn-icon" }) : ""}
          </span>
          <span class="metagent-tile-val ${priceDiffColorClass}">${orSkeleton(gapStr, waitingForDex)}</span>
        </div>
      </div>
    </div>
  `;
}
