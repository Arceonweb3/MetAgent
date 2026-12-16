// Pool cards and rug gate HTML
import { html, rawHtml } from "../config.js";
import { iconHtml } from "../ui/icons.js";
import { formatFeeRate, formatBaseFee, formatUSD, formatPctChange, cleanZero } from "../formatters.js";
import { poolWaitsForDexListing } from "../state.js";

const orSkeleton = (value, pending) =>
  value === "—" && pending ? html`<span class="metagent-skel metagent-skel-val" role="img" aria-label="Loading"></span>` : value;

const tile = (label, value, { tileCls = "", valCls = "", warn = false } = {}) => html`
  <div class="metagent-tile${tileCls ? ` ${tileCls}` : ""}">
    <span class="metagent-tile-lbl${warn ? " metagent-tile-lbl-row" : ""}">
      ${warn ? html`<span>${label}</span>${iconHtml("warnTriangle", { size: 7.5, className: "metagent-tile-warn-icon" })}` : label}
    </span>
    <span class="metagent-tile-val${valCls ? ` ${valCls}` : ""}">${value}</span>
  </div>
`;

export function rugGateHtml(rugCheck, totalCount) {
  const plural = totalCount !== 1 ? "s" : "";
  return html`
    <div class="metagent-rug-gate" data-patch-key="rug-gate" role="alert">
      <div class="metagent-rug-gate-head">
        <div class="metagent-rug-gate-icon" aria-hidden="true">${iconHtml("rugShield", { size: 18 })}</div>
        <div class="metagent-rug-gate-titles">
          <p class="metagent-rug-gate-title">High Rug Risk Detected</p>
          <p class="metagent-rug-gate-sub">${totalCount} Meteora pool${plural} hidden to prevent accidental entry</p>
        </div>
      </div>
      <ul class="metagent-rug-gate-list">
        ${rugCheck.hardFlags.map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-hard">${f.detail}</li>`)}
        ${rugCheck.cautionFlags.map((f) => html`<li class="metagent-rug-gate-flag metagent-rug-gate-caution">${f.detail}</li>`)}
      </ul>
      <button type="button" class="metagent-rug-bypass-btn" id="metagent-rug-bypass">Show ${totalCount} Pool${plural} Anyway</button>
    </div>
  `;
}

export function poolCardHtml(pool, isTop) {
  const changeStr = formatPctChange(pool.priceChange24h), waitingForDex = poolWaitsForDexListing(pool);
  const badgeSlug = pool.type.toLowerCase().replace(/\s+/g, "-");
  const cleanGap = pool.priceGapPct != null ? cleanZero(pool.priceGapPct) : null;
  const gapStr = cleanGap != null ? `${cleanGap > 0 ? "+" : ""}${cleanGap.toFixed(1)}%` : "—";
  const warn = pool.priceWarning === "severe" || pool.priceWarning === "mild";
  const diffTileCls = warn ? `metagent-tile-warning-${pool.priceWarning}` : "";
  const diffValCls = warn ? `metagent-gap-${pool.priceWarning}-text` : "";

  return html`
    <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-patch-key="pool:${pool.address}">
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
          <a class="metagent-quick-trade" href="${pool.meteoraUrl}" target="_blank" rel="noopener noreferrer">
            <span>Trade</span>${iconHtml("arrowUpRight", { size: 7.5 })}
          </a>
        </div>
      </div>
      <div class="metagent-bento-grid">
        ${tile("24H FEES/TVL", formatFeeRate(pool.fee24hPct), { tileCls: "metagent-tile-yield", valCls: "metagent-yield-color" })}
        ${tile("24H FEES", formatUSD(pool.fee24h), { valCls: "metagent-fees-color" })}
        ${tile("VOLUME", formatUSD(pool.volume24h))}
        ${tile("TVL", formatUSD(pool.tvl))}
        ${tile("BASE FEE", formatBaseFee(pool.feeTierPct))}
        ${tile(pool.type === "DLMM Pro" ? "TICK SPACING" : "BIN STEP", pool.binStep ?? "—", { tileCls: "metagent-tile-binstep", valCls: "metagent-bin-color" })}
        ${tile("24H CHANGE", changeStr ? rawHtml(changeStr) : orSkeleton("—", waitingForDex))}
        ${tile("PRICE DIFF", orSkeleton(gapStr, waitingForDex), { tileCls: diffTileCls, valCls: diffValCls, warn })}
      </div>
    </div>
  `;
}
