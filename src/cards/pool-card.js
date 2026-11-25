/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: one pool card and the rug gate
   Both return markup; src/cards/render.js puts them on screen.
   Supports both Meteora (DLMM / DAMM v2) and Delta (Uni V4 / V3).
   ────────────────────────────────────────────────────────────── */

import { getChain } from "../shared/chains.js";
import { v4HookPermissions } from "../shared/evm.js";
import { html, rawHtml } from "../config.js";
import { iconHtml } from "../ui/icons.js";
import { formatFeeRate, formatUSD, formatPctChange } from "../formatters.js";
import { poolWaitsForDexListing } from "../state.js";

// A data box's value: while it is still on its way, a shimmer instead of the "—" for "unknown"
const orSkeleton = (value, pending) =>
  value === "—" && pending ? html`<span class="metagent-skel metagent-skel-val" role="img" aria-label="Loading"></span>` : value;

const deltaSkel = () =>
  html`<span class="metagent-skel metagent-skel-val" role="img" aria-label="Indexing on DexScreener…" title="Indexing on DexScreener…"></span>`;

// What a V4 hook may do to an LP, in the order that matters for entering the pool
const HOOK_NOTES = [
  ["canBlockRemove", "runs on liquidity removal — it can revert or tax a withdrawal"],
  ["takesFees", "keeps part of each swap, so the pool's fee tier is not the LP's yield"],
];

/**
 * A badge for a Uniswap V4 pool's hook. Hooks are the one EVM-only way LP funds get trapped or
 * taxed, so a hooked pool says so on the card, and a hook that can run on withdrawals is called
 * out in the warning colour. Pools without a hook show nothing.
 */
function hookBadge(pool) {
  const perms = v4HookPermissions(pool?.hooks);
  if (!perms) return "";
  const notes = HOOK_NOTES.filter(([flag]) => perms[flag]).map(([, text]) => `• The hook ${text}`);
  if (pool?.dynamicFee) notes.push("• The pool's fee is dynamic: the hook sets it per swap");
  const title = [
    `Uniswap V4 hook ${pool.hooks}`,
    ...notes,
    notes.length ? "" : "• No swap or liquidity permissions encoded in its address",
  ].filter(Boolean).join("\n");
  const cls = perms.canBlockRemove ? " metagent-hook-badge-warn" : "";
  return html`<span class="metagent-hook-badge${cls}" title="${title}">HOOK</span>`;
}

// What replaces the pool list on a token with a danger result, until the user dismisses it
export function rugGateHtml(rugCheck, totalCount, chain = "solana") {
  const venueName = getChain(chain)?.venue === "delta" ? "Delta" : "Meteora";
  const hardItems = rugCheck.hardFlags
    .map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-hard">${f.detail}</li>`);
  const cautionItems = rugCheck.cautionFlags
    .map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-caution">${f.detail}</li>`);

  return html`
    <div class="metagent-rug-gate" role="alert">
      <div class="metagent-rug-gate-head">
        <div class="metagent-rug-gate-icon" aria-hidden="true">
          ${iconHtml("rugShield", { size: 18 })}
        </div>
        <div class="metagent-rug-gate-titles">
          <p class="metagent-rug-gate-title">High Rug Risk Detected</p>
          <p class="metagent-rug-gate-sub">${totalCount} ${venueName} pool${totalCount !== 1 ? "s" : ""} hidden to prevent accidental entry</p>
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

// One pool: header with the Trade button, then the 4x2 grid of metric tiles
export function poolCardHtml(pool, isTop) {
  const isDelta = pool.venue === "delta" || pool.type === "Uniswap V4" || pool.type === "Uniswap V3";
  const feeRateStr = formatFeeRate(pool.fee24hPct, {
    allowZero: isDelta && pool.feeTierPct != null && pool.tvl != null && pool.tvl >= 1,
  });
  const feeUsdStr = formatUSD(pool.fee24h);
  const volStr = formatUSD(pool.volume24h);
  const tvlStr = formatUSD(pool.tvl);
  // formatPctChange returns its own <span> markup with the colour class (green / red): the one source of that colour
  const changeStr = formatPctChange(pool.priceChange24h);

  // Meteora: shimmer DexScreener-only boxes (24h change + price diff) until dexListingWaitUntil expires.
  // Delta: on-chain pools discovered before DexScreener indexes them get a NEW badge and shimmer row-1 metrics + 24h change.
  const waitingForDex = !isDelta && poolWaitsForDexListing(pool);
  const deltaPending = isDelta && !!pool.awaitingDexListing;

  let badgeSlug;
  let badgeLabel;
  if (pool.type === "Uniswap V4") {
    badgeSlug = "v4";
    badgeLabel = "Uni V4";
  } else if (pool.type === "Uniswap V3") {
    badgeSlug = "v3";
    badgeLabel = "Uni V3";
  } else {
    badgeSlug = pool.type.toLowerCase().replace(/\s+/g, "-");
    badgeLabel = pool.type;
  }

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

  const href = pool.poolUrl || pool.meteoraUrl || "";

  return html`
    <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-card-addr="${pool.address}">
      <!-- Card Header: Title + Type + Top Badge + Trade Button -->
      <div class="metagent-card-head">
        <div class="metagent-head-left">
          <div class="metagent-head-title-row">
            <span class="metagent-pool-name">${pool.name}</span>
            <span class="metagent-type-badge metagent-badge-${badgeSlug}">${badgeLabel}</span>
            ${deltaPending ? html`<span class="metagent-new-badge" title="Discovered on-chain before DexScreener indexing">NEW</span>` : ""}
            ${hookBadge(pool)}
            ${isTop ? html`<span class="metagent-top-badge">TOP</span>` : ""}
          </div>
        </div>
        <div class="metagent-head-right">
          <a class="metagent-quick-trade" href="${href}" target="_blank" rel="noopener noreferrer">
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
          <span class="metagent-tile-val metagent-yield-color">${deltaPending ? deltaSkel() : feeRateStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">24H FEES</span>
          <span class="metagent-tile-val metagent-fees-color">${deltaPending ? deltaSkel() : feeUsdStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">VOLUME</span>
          <span class="metagent-tile-val">${deltaPending ? deltaSkel() : volStr}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">TVL</span>
          <span class="metagent-tile-val">${deltaPending ? deltaSkel() : tvlStr}</span>
        </div>

        <!-- Row 2: Architecture & Market Dynamics -->
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">${isDelta ? "FEE TIER" : "BASE FEE"}</span>
          <span class="metagent-tile-val">${pool.feeTierPct != null ? `${pool.feeTierPct}%` : "—"}</span>
        </div>
        ${isDelta
          ? html`
        <div class="metagent-tile metagent-tile-tickspace">
          <span class="metagent-tile-lbl">TICK SPACE</span>
          <span class="metagent-tile-val metagent-tick-color">${pool.tickSpacing ?? "—"}</span>
        </div>`
          : html`
        <div class="metagent-tile metagent-tile-binstep">
          <span class="metagent-tile-lbl">BIN STEP</span>
          <span class="metagent-tile-val metagent-bin-color">${pool.binStep ?? "—"}</span>
        </div>`}
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">24H CHANGE</span>
          <span class="metagent-tile-val">${deltaPending ? deltaSkel() : (changeStr ? rawHtml(changeStr) : orSkeleton("—", waitingForDex))}</span>
        </div>
        <div class="metagent-tile ${priceDiffTileClass}">
          <span class="metagent-tile-lbl metagent-tile-lbl-row">
            <span>PRICE DIFF</span>
            ${pool.priceWarning !== "none" ? iconHtml("warnTriangle", { size: 7.5, className: "metagent-tile-warn-icon" }) : ""}
          </span>
          <span class="metagent-tile-val ${priceDiffColorClass}">${isDelta ? gapStr : orSkeleton(gapStr, waitingForDex)}</span>
        </div>
      </div>
    </div>
  `;
}
