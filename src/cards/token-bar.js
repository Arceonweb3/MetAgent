/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: token bar
   Chain badge (SOL / RH / BASE / BNB / ARC / ELY), address + copy,
   anti-rug pill & chain-aware 5-tile drawer, market cap, pool count,
   and the rug banner under the bar.
   ────────────────────────────────────────────────────────────── */

import { RUG_THRESHOLDS } from "../shared/rugcheck.js";
import { CHAINS, getChain, isEvmChain } from "../shared/chains.js";
import { html, setHtml } from "../config.js";
import { truncateAddr, formatUSD } from "../formatters.js";
import { $ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { state } from "../state.js";

function formatPoolAge(hours) {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return "—";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours / 24)}d`;
}

function renderRugPillHtml(rugCheck, isOpen, chain = "solana") {
  if (!rugCheck) return "";
  const expanded = isOpen ? "true" : "false";
  const isEvm = isEvmChain(chain);
  const isFallback = rugCheck.metrics?.source === "onchain-fallback";
  if (rugCheck.status === "danger") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-danger ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Risk (${rugCheck.hardFlags.length})</button>`;
  }
  if (rugCheck.status === "caution") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-caution ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Warn (${rugCheck.cautionFlags.length})</button>`;
  }
  // On-chain / contract checks couldn't run: never "Safe". The drawer says what is missing.
  if (rugCheck.status === "unknown") {
    const unknownTitle = isEvm
      ? "Contract security flags couldn't be verified"
      : "Freeze authority and transfer tax couldn't be read on-chain";
    return html`<button type="button" class="metagent-rug-pill metagent-rug-unknown ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}" title="${unknownTitle}">Unchecked</button>`;
  }
  if (isFallback) {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-unknown ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}" title="Direct on-chain RPC check (proxy, owner, paused, bytecode). Honeypot & exact tax not indexed by GoPlus.">RPC Basic ✓</button>`;
  }
  return html`<button type="button" class="metagent-rug-pill metagent-rug-safe ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Safe ✓</button>`;
}

function renderRugNotesHtml(rugCheck) {
  const notes = [
    ...rugCheck.hardFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-danger">• ${f.detail}</div>`),
    ...rugCheck.cautionFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-caution">• ${f.detail}</div>`),
    ...rugCheck.infoFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-info">• ${f.detail}</div>`),
  ];
  return notes.length ? html`<div class="metagent-rug-notes">${notes}</div>` : "";
}

function renderHoldersAndAge(m, T) {
  let holdersVal = "—";
  let holdersCls = "";
  if (m.holdersStale) {
    holdersVal = "Syncing";
  } else if (m.holders != null) {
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
  return { holdersVal, holdersCls, ageVal, ageCls };
}

function renderSolanaRugDrawerHtml(rugCheck) {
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

  const { holdersVal, holdersCls, ageVal, ageCls } = renderHoldersAndAge(m, T);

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

  return html`
    <div class="metagent-rug-drawer" id="metagent-rug-drawer">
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
      </div>
      ${renderRugNotesHtml(rugCheck)}
    </div>
  `;
}

function renderEvmRugDrawerHtml(rugCheck) {
  const m = rugCheck.metrics || {};
  const T = RUG_THRESHOLDS;
  const maxTax = T.MAX_TAX_PCT ?? T.MAX_TRANSFER_FEE_PCT;
  const isFallback = m.source === "onchain-fallback";

  let hpVal = "—";
  let hpCls = "";
  if (m.checked && !isFallback) {
    if (m.isHoneypot) {
      hpVal = "Honeypot ✕";
      hpCls = "metagent-red";
    } else if (m.cannotBuy) {
      hpVal = "Buys Off ✕";
      hpCls = "metagent-red";
    } else {
      hpVal = "Clear ✓";
      hpCls = "metagent-green";
    }
  } else if (isFallback) {
    hpVal = "RPC only";
  }

  let taxVal = "—";
  let taxCls = "";
  if (m.checked && !isFallback && (m.buyTaxPct != null || m.sellTaxPct != null)) {
    const buy = Number(m.buyTaxPct) || 0;
    const sell = Number(m.sellTaxPct) || 0;
    const peak = Math.max(buy, sell);
    if (peak > maxTax) {
      taxVal = `${buy.toFixed(1)}% / ${sell.toFixed(1)}% ✕`;
      taxCls = "metagent-red";
    } else if (peak > 0) {
      taxVal = `${buy.toFixed(1)}% / ${sell.toFixed(1)}%`;
    } else {
      taxVal = "0% / 0% ✓";
      taxCls = "metagent-green";
    }
  } else if (isFallback) {
    taxVal = "RPC only";
  }

  let contractVal = "—";
  let contractCls = "";
  if (m.checked) {
    if (m.isPausedNow && !m.isInstitutional) {
      contractVal = "Paused ✕";
      contractCls = "metagent-red";
    } else if ((m.transferPausable || m.isBlacklisted) && !m.isInstitutional) {
      if (isFallback && m.ownerRenounced) {
        contractVal = "Renounced ✓";
        contractCls = "metagent-green";
      } else if (isFallback) {
        contractVal = m.transferPausable ? "Pausable !" : "Blacklist !";
        contractCls = "metagent-gap-mild-text";
      } else {
        contractVal = m.transferPausable ? "Pausable ✕" : "Blacklist ✕";
        contractCls = "metagent-red";
      }
    } else if (m.isInstitutional && (m.transferPausable || m.isBlacklisted)) {
      contractVal = "Issuer ✓";
      contractCls = "metagent-green";
    } else if (m.isOpenSource === false) {
      contractVal = "Unverified !";
      contractCls = "metagent-gap-mild-text";
    } else if (m.isProxy && !m.isInstitutional) {
      contractVal = "Proxy !";
      contractCls = "metagent-gap-mild-text";
    } else {
      contractVal = isFallback ? "RPC Basic ✓" : (m.isOpenSource ? "Verified ✓" : "Clean ✓");
      contractCls = "metagent-green";
    }
  }

  const { holdersVal, holdersCls, ageVal, ageCls } = renderHoldersAndAge(m, T);

  return html`
    <div class="metagent-rug-drawer" id="metagent-rug-drawer">
      <div class="metagent-rug-grid">
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">HONEYPOT</span>
          <span class="metagent-tile-val ${hpCls}">${hpVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">BUY / SELL TAX</span>
          <span class="metagent-tile-val ${taxCls}">${taxVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">CONTRACT</span>
          <span class="metagent-tile-val ${contractCls}">${contractVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">HOLDERS</span>
          <span class="metagent-tile-val ${holdersCls}">${holdersVal}</span>
        </div>
        <div class="metagent-tile">
          <span class="metagent-tile-lbl">POOL AGE</span>
          <span class="metagent-tile-val ${ageCls}">${ageVal}</span>
        </div>
      </div>
      ${renderRugNotesHtml(rugCheck)}
    </div>
  `;
}

function renderRugDrawerHtml(rugCheck, chain = "solana") {
  if (!rugCheck) return "";
  return isEvmChain(chain) ? renderEvmRugDrawerHtml(rugCheck) : renderSolanaRugDrawerHtml(rugCheck);
}

/**
 * Markers for the other enabled chains this same token also has pools on. Only one chain's pools
 * can be listed at a time, so without these the others vanish without a trace — and the same
 * address is routinely deployed across EVM chains.
 * @param {readonly string[]} slugs
 */
function otherChainBadges(slugs) {
  const others = (Array.isArray(slugs) ? slugs : [])
    .map((slug) => getChain(slug))
    .filter((c) => !!c);
  if (!others.length) return "";
  const names = others.map((c) => c.label).join(", ");
  return html`<span
    class="metagent-chain-badge-other"
    title="This token also has pools on ${names}. Open it on that chain's page to see them."
  >+${others.map((c) => c.badge).join(" +")}</span>`;
}

export function renderTokenBarHtml({ chain = "solana", tokenAddr, tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap, poolCount = null, otherChains = [] }) {
  const addr = tokenAddr || tokenMint || "";
  const addrShort = truncateAddr(addr);
  const chainInfo = getChain(chain) || CHAINS.solana;
  return html`
    <div class="metagent-token-bar">
      <div class="metagent-token-bar-left">
        <span class="metagent-chain-badge is-${chainInfo.slug}" title="${chainInfo.label}">${chainInfo.badge}</span>
        ${otherChainBadges(otherChains)}
        <button type="button" class="metagent-token-addr" id="metagent-copy-mint" aria-label="Copy token address">
          <span class="metagent-token-addr-label">${tokenSymbol ? html`<strong>${tokenSymbol}</strong><span>·</span>` : ""}<span>${addrShort}</span></span>
          ${iconHtml("copy", { size: 9, className: "metagent-token-copy-icon" })}
        </button>
      </div>
      <div class="metagent-token-bar-right">
        ${renderRugPillHtml(rugCheck, isRugDrawerOpen, chainInfo.slug)}
        ${marketCap != null ? html`<span class="metagent-market-ref">mc: <strong>${formatUSD(marketCap)}</strong></span>` : ""}
        ${poolCount != null ? html`<span class="metagent-pool-count">${poolCount} pool${poolCount !== 1 ? "s" : ""}</span>` : ""}
      </div>
    </div>
    ${isRugDrawerOpen ? renderRugDrawerHtml(rugCheck, chainInfo.slug) : ""}
  `;
}

export function renderTokenRugBannerHtml(rugCheck, { showRelock = false } = {}) {
  if (rugCheck?.status === "danger") {
    return html`
      <div class="metagent-warning-banner metagent-warning-severe metagent-token-rug-banner" role="status">
        <span class="metagent-warning-level">High Risk</span>
        <span class="metagent-rug-banner-text">${rugCheck.hardFlags.map((f) => f.short).join(" · ")}</span>
        ${showRelock ? html`<button type="button" class="metagent-rug-relock-btn" id="metagent-rug-relock">Hide</button>` : ""}
      </div>
    `;
  }
  if (rugCheck?.status === "caution") {
    return html`
      <div class="metagent-warning-banner metagent-warning-mild metagent-token-rug-banner" role="status">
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

export function bindTokenBarEvents(tokenAddr, onDrawerToggle) {
  onClickOnce($("metagent-rug-pill"), (e) => {
    e.stopPropagation();
    state.isRugDrawerOpen = !state.isRugDrawerOpen;
    onDrawerToggle();
  });

  onClickOnce($("metagent-copy-mint"), () => {
    if (!tokenAddr) return;
    copyText(tokenAddr, {
      el: $("metagent-copy-mint"),
      show: (el) => { setHtml(el, html`<strong>Copied!</strong>`); },
      ms: 1200,
    });
  });
}
