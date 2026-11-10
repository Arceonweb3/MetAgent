/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: token bar
   Address + copy, rug pill and drawer, market cap, pool count,
   and the rug banner under the bar
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Every value in html`` is escaped (token names, symbols and URLs come from token creators)
const html = MetAgent.html;

MetAgent.formatPoolAge = function(hours) {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return "—";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours / 24)}d`;
};

MetAgent.renderRugPillHtml = function(rugCheck, isOpen, isPending = false) {
  if (!rugCheck) {
    return isPending
      ? html`<span class="metagent-rug-pill metagent-rug-pending">Checking…</span>`
      : "";
  }
  const expanded = isOpen ? "true" : "false";
  if (rugCheck.status === "danger") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-danger ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Risk (${rugCheck.hardFlags.length})</button>`;
  }
  if (rugCheck.status === "caution") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-caution ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Warn (${rugCheck.cautionFlags.length})</button>`;
  }
  // On-chain checks couldn't run: never "Safe". The drawer says what is missing.
  if (rugCheck.status === "unknown") {
    return html`<button type="button" class="metagent-rug-pill metagent-rug-unknown ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}" title="Freeze authority and transfer tax couldn't be read on-chain">Unchecked</button>`;
  }
  return html`<button type="button" class="metagent-rug-pill metagent-rug-safe ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}">Safe ✓</button>`;
};

MetAgent.renderRugDrawerHtml = function(rugCheck) {
  if (!rugCheck) return "";
  const m = rugCheck.metrics || {};
  const T = MetAgent.RUG_THRESHOLDS;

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
    if (m.transferFeePct > T.MAX_TRANSFER_FEE_PCT) {
      taxVal = `${m.transferFeePct.toFixed(1)}% ✕`;
      taxCls = "metagent-red";
    } else if (m.transferFeePct > 0) {
      taxVal = `${m.transferFeePct.toFixed(2)}%`;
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
    const baseAge = MetAgent.formatPoolAge(m.poolAgeHours);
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

  const notes = [
    ...rugCheck.hardFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-danger">• ${f.detail}</div>`),
    ...rugCheck.cautionFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-caution">• ${f.detail}</div>`),
    ...rugCheck.infoFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-info">• ${f.detail}</div>`),
  ];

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
      ${notes.length ? html`<div class="metagent-rug-notes">${notes}</div>` : ""}
    </div>
  `;
};

MetAgent.renderTokenBarHtml = function({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap, poolCount = null }) {
  const mintShort = MetAgent.truncateAddr(tokenMint);
  return html`
    <div class="metagent-token-bar">
      <span class="metagent-token-addr" id="metagent-copy-mint">
        <span class="metagent-token-addr-label">${tokenSymbol ? html`<strong>${tokenSymbol}</strong><span>·</span>` : ""}<span>${mintShort}</span></span>
        <svg class="metagent-token-copy-icon" width="9" height="9" viewBox="0 0 12 12" fill="none" opacity="0.6">
          <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
          <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
        </svg>
      </span>
      <div class="metagent-token-bar-right">
        ${MetAgent.renderRugPillHtml(rugCheck, isRugDrawerOpen, MetAgent.state.cachedRugPending)}
        ${marketCap != null ? html`<span class="metagent-market-ref">mc: <strong>${MetAgent.formatUSD(marketCap)}</strong></span>` : ""}
        ${poolCount != null ? html`<span class="metagent-pool-count">${poolCount} pool${poolCount !== 1 ? "s" : ""}</span>` : ""}
      </div>
    </div>
    ${isRugDrawerOpen ? MetAgent.renderRugDrawerHtml(rugCheck) : ""}
  `;
};

MetAgent.renderTokenRugBannerHtml = function(rugCheck, { showRelock = false } = {}) {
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
};

// Adds a click handler once per element: elements kept across renders (see patchContent) are already wired
MetAgent.onClickOnce = function(el, handler) {
  if (!el || el._metagentBound) return;
  el._metagentBound = true;
  el.addEventListener("click", handler);
};

MetAgent.bindTokenBarEvents = function(tokenMint, onDrawerToggle) {
  MetAgent.onClickOnce(MetAgent.$("metagent-rug-pill"), (e) => {
    e.stopPropagation();
    MetAgent.state.isRugDrawerOpen = !MetAgent.state.isRugDrawerOpen;
    onDrawerToggle();
  });

  MetAgent.onClickOnce(MetAgent.$("metagent-copy-mint"), () => {
    if (!tokenMint) return;
    MetAgent.copyText(tokenMint, {
      el: MetAgent.$("metagent-copy-mint"),
      show: (el) => { MetAgent.setHtml(el, html`<strong>Copied!</strong>`); },
      ms: 1200,
    });
  });
};

})();
