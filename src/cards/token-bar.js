/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: token bar
   Address + copy, rug pill and drawer, market cap, pool count,
   and the rug banner under the bar
   ────────────────────────────────────────────────────────────── */

import { RUG_THRESHOLDS } from "../shared/rugcheck.js";
import { html, setHtml } from "../config.js";
import { truncateAddr, formatUSD } from "../formatters.js";
import { $ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { state } from "../state.js";

// Where CoinGecko credits link to (the pool list's "Powered by CoinGecko API" and the drawer's Beta label)
export const COINGECKO_CREDIT_URL = "https://www.coingecko.com/en/api/";

function formatPoolAge(hours) {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return "—";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours / 24)}d`;
}

function renderRugPillHtml(rugCheck, isOpen) {
  if (!rugCheck) return "";
  const expanded = isOpen ? "true" : "false";
  if (rugCheck.status === "danger") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-danger ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Risk (${rugCheck.hardFlags.length})</button>`;
  }
  if (rugCheck.status === "caution") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-caution ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Warn (${rugCheck.cautionFlags.length})</button>`;
  }
  // On-chain checks couldn't run: never "Safe". The drawer says what is missing.
  if (rugCheck.status === "unknown") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-unknown ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Unchecked</button>`;
  }
  return html`<button type="button" class="metagent-rug-pill metagent-rug-safe ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Safe ✓</button>`;
}

export function renderRugDrawerHtml(rugCheck) {
  if (!rugCheck) return "";
  const m = rugCheck.metrics || {};
  const T = RUG_THRESHOLDS;

  let freezeVal = "—";
  let freezeCls = "";
  if (m.freezeActive && !m.isWhitelistedFreeze) {
    freezeVal = "Active ✕";
    freezeCls = "metagent-red";
  } else if (m.freezeActive && m.isWhitelistedFreeze) {
    freezeVal = "Issuer ✓";
    freezeCls = "metagent-green";
  } else if (m.rpcChecked || m.freezeKnown) {
    freezeVal = "Disabled ✓";
    freezeCls = "metagent-green";
  }

  let taxVal = "—";
  let taxCls = "";
  if (m.rpcChecked) {
    const active = Number(m.transferFeePct) || 0;
    const pending = m.pendingTransferFeePct != null ? Number(m.pendingTransferFeePct) : null;
    const peak = Math.max(active, pending ?? 0);
    if (pending != null) {
      taxVal = `${active.toFixed(1)}% → ${pending.toFixed(1)}%${peak > T.MAX_TRANSFER_FEE_PCT ? " ✕" : ""}`;
      if (peak > T.MAX_TRANSFER_FEE_PCT) taxCls = "metagent-red";
    } else if (active > T.MAX_TRANSFER_FEE_PCT) {
      taxVal = `${active.toFixed(1)}% ✕`;
      taxCls = "metagent-red";
    } else if (active > 0) {
      taxVal = `${active.toFixed(2)}%`;
    } else {
      taxVal = m.isToken2022 ? "0% (T-22) ✓" : "0% (SPL) ✓";
      taxCls = "metagent-green";
    }
  }

  let holdersVal = "—";
  let holdersCls = "";
  if (m.holders != null) {
    const enough = m.holders >= T.MIN_HOLDERS;
    holdersVal = `${m.holders.toLocaleString("en-US")} ${enough ? "✓" : "!"}`;
    holdersCls = enough ? "metagent-green" : "metagent-gap-mild-text";
  }

  let ageVal = "—";
  let ageCls = "";
  if (m.poolAgeHours != null) {
    const baseAge = formatPoolAge(m.poolAgeHours);
    if (m.poolAgeHours < m.effectiveMinAgeHours) {
      ageVal = `${baseAge} !`;
      ageCls = "metagent-gap-mild-text";
    } else if (m.isAccelerated && m.poolAgeHours < T.MIN_AGE_HOURS) {
      ageVal = `${baseAge} Fast ✓`;
      ageCls = "metagent-green";
    } else {
      ageVal = `${baseAge} ✓`;
      ageCls = "metagent-green";
    }
  }

  let mintAuthVal = "—";
  let mintAuthCls = "";
  if (m.rpcChecked) {
    if (m.mintAuthority) {
      mintAuthVal = "Active (Info)";
    } else {
      mintAuthVal = "Renounced ✓";
      mintAuthCls = "metagent-green";
    }
  }

  let extVal = "—";
  let extCls = "";
  if (m.rpcChecked) {
    const extFlags = [];
    if (m.permanentDelegate && !m.isWhitelistedPermanentDelegate) extFlags.push("Delegate");
    if (m.defaultAccountStateFrozen) extFlags.push("Frozen");
    if (m.transferHookProgramId) extFlags.push("Hook");
    if (extFlags.length > 0) {
      extVal = extFlags.length === 1 ? `${extFlags[0]} ✕` : `${extFlags.length} Flags ✕`;
      extCls = "metagent-red";
    } else if (m.isWhitelistedPermanentDelegate) {
      extVal = "Issuer ✓";
      extCls = "metagent-green";
    } else {
      extVal = "Clean ✓";
      extCls = "metagent-green";
    }
  }

  // CoinGecko holder signals (Beta): one more row, only when CoinGecko knew the token
  /** @type {any} */
  let cgRow = "";
  if (m.coingeckoChecked) {
    let top10Val = "—";
    let top10Cls = "";
    if (m.top10Pct != null) {
      const flagged = rugCheck.cautionFlags.some((f) => f.code === "top10_concentration");
      top10Val = `${m.top10Pct.toFixed(1)}% ${flagged ? "!" : "✓"}`;
      top10Cls = flagged ? "metagent-gap-mild-text" : "metagent-green";
    }
    let devVal = "—";
    let devCls = "";
    if (m.devHoldingPct != null) {
      const flagged = rugCheck.cautionFlags.some((f) => f.code === "dev_holding");
      devVal = `${m.devHoldingPct.toFixed(1)}% ${flagged ? "!" : "✓"}`;
      devCls = flagged ? "metagent-gap-mild-text" : "metagent-green";
    }
    const gtVal = m.gtScore != null ? `${Math.round(m.gtScore)}/100` : "—";
    cgRow = html`
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">TOP 10</span>
          <span class="metagent-tile-val ${top10Cls}">${top10Val}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">DEV HOLDS</span>
          <span class="metagent-tile-val ${devCls}">${devVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">GT SCORE</span>
          <span class="metagent-tile-val">${gtVal}</span>
        </div>`;
  }
  const cgFields = [m.holdersSource === "coingecko" ? "Holders" : "", m.coingeckoChecked ? "top 10, dev & GT Score" : ""]
    .filter(Boolean).join(", ");
  const cgLabel = cgFields
    ? html`<p class="metagent-rug-source">${cgFields}: Beta (<a href="${COINGECKO_CREDIT_URL}" target="_blank" rel="noopener noreferrer">CoinGecko</a>)</p>`
    : "";

  const notes = [
    ...rugCheck.hardFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-danger">• ${f.detail}</div>`),
    ...rugCheck.cautionFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-caution">• ${f.detail}</div>`),
    ...rugCheck.infoFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-info">• ${f.detail}</div>`),
  ];

  return html`
    <div class="metagent-rug-drawer" id="metagent-rug-drawer" data-patch-key="rug-drawer">
      <div class="metagent-rug-grid">
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">FREEZE AUTH</span>
          <span class="metagent-tile-val ${freezeCls}">${freezeVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">TRANSFER TAX</span>
          <span class="metagent-tile-val ${taxCls}">${taxVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">T-22 EXT</span>
          <span class="metagent-tile-val ${extCls}">${extVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">HOLDERS</span>
          <span class="metagent-tile-val ${holdersCls}">${holdersVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">POOL AGE</span>
          <span class="metagent-tile-val ${ageCls}">${ageVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">MINT AUTH</span>
          <span class="metagent-tile-val ${mintAuthCls}">${mintAuthVal}</span>
        </div>
        ${cgRow}
      </div>
      ${cgLabel}
      ${notes.length ? html`<div class="metagent-rug-notes">${notes}</div>` : ""}
    </div>
  `;
}

/**
 * @param {{ tokenMint: string, tokenSymbol: string, rugCheck: any, isRugDrawerOpen: boolean, marketCap: number | null, poolCount?: number | null }} opts
 */
export function renderTokenBarOnlyHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap, poolCount = null }) {
  const mintShort = truncateAddr(tokenMint);
  return html`
    <div class="metagent-token-bar" data-patch-key="token-bar">
      <button type="button" class="metagent-token-addr" id="metagent-copy-mint" aria-label="Copy token address">
        <span class="metagent-token-addr-label">${tokenSymbol ? html`<strong>${tokenSymbol}</strong><span>·</span>` : ""}<span>${mintShort}</span></span>
        ${iconHtml("copy", { size: 9, className: "metagent-token-copy-icon" })}
      </button>
      <div class="metagent-token-bar-right">
        ${renderRugPillHtml(rugCheck, isRugDrawerOpen)}
        ${marketCap != null ? html`<span class="metagent-market-ref">mc: <strong>${formatUSD(marketCap)}</strong></span>` : ""}
        ${poolCount != null ? html`<span class="metagent-pool-count">${poolCount} pool${poolCount !== 1 ? "s" : ""}</span>` : ""}
      </div>
    </div>
  `;
}

/**
 * @param {{ tokenMint: string, tokenSymbol: string, rugCheck: any, isRugDrawerOpen: boolean, marketCap: number | null, poolCount?: number | null }} opts
 */
export function renderTokenBarHtml(opts) {
  return html`
    ${renderTokenBarOnlyHtml(opts)}
    ${opts.isRugDrawerOpen ? renderRugDrawerHtml(opts.rugCheck) : ""}
  `;
}

export function renderTokenRugBannerHtml(rugCheck, { showRelock = false } = {}) {
  if (rugCheck?.status === "danger") {
    return html`
      <div class="metagent-warning-banner metagent-warning-severe metagent-token-rug-banner" data-patch-key="rug-banner" role="status">
        <span class="metagent-warning-level">High Risk</span>
        <span class="metagent-rug-banner-text">${rugCheck.hardFlags.map((f) => f.short).join(" · ")}</span>
        ${showRelock ? html`<button type="button" class="metagent-rug-relock-btn" id="metagent-rug-relock">Hide</button>` : ""}
      </div>
    `;
  }
  if (rugCheck?.status === "caution") {
    return html`
      <div class="metagent-warning-banner metagent-warning-mild metagent-token-rug-banner" data-patch-key="rug-banner" role="status">
        <span class="metagent-warning-level">Caution</span>
        <span class="metagent-rug-banner-text">${rugCheck.cautionFlags.map((f) => f.short).join(" · ")}</span>
      </div>
    `;
  }
  return "";
}

// Adds a click handler once per element: elements kept across renders (see patchContent) are already wired
export function onClickOnce(el, handler) {
  if (!el || el._metagentBound) return;
  el._metagentBound = true;
  el.addEventListener("click", handler);
}

export function bindTokenBarEvents(tokenMint, onDrawerToggle) {
  onClickOnce($("metagent-rug-pill"), (e) => {
    e.stopPropagation();
    state.isRugDrawerOpen = !state.isRugDrawerOpen;
    onDrawerToggle();
  });

  onClickOnce($("metagent-copy-mint"), () => {
    const mint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint || tokenMint;
    if (!mint) return;
    copyText(mint, {
      el: $("metagent-copy-mint"),
      show: (el) => { setHtml(el, html`<strong>Copied!</strong>`); },
      ms: 1200,
    });
  });
}
