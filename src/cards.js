/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool Cards & Views
   Renders top Meteora pool cards, primary metrics, price warnings,
   token bar, and empty/error states
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.syncNotifyButtonState = function(pendingList) {
  const notifyBtn = document.querySelector('.metagent-notify-btn');
  if (!notifyBtn) return;
  const targetMint = notifyBtn.getAttribute('data-mint');
  if (!targetMint) return;

  const update = (pending) => {
    const list = pending || [];
    const scheduledItem = list.find(p => {
      if (!p || !p.mint) return false;
      const pMint = p.mint.toLowerCase();
      return pMint === targetMint.toLowerCase() ||
             (MetAgent.state.currentTokenMint && pMint === MetAgent.state.currentTokenMint.toLowerCase()) ||
             (MetAgent.state.currentMint && pMint === MetAgent.state.currentMint.toLowerCase());
    });

    const isScheduled = !!scheduledItem;
    const poolType = scheduledItem ? (scheduledItem.poolType || "all") : (notifyBtn.getAttribute('data-type') || "all");
    notifyBtn.setAttribute('data-type', poolType);
    notifyBtn.classList.toggle('is-scheduled', isScheduled);
    notifyBtn.disabled = false;

    // Synchronize selector pills in card
    const pillContainer = notifyBtn.closest('.metagent-notify-card') || document.querySelector('.metagent-notify-pills');
    if (pillContainer) {
      pillContainer.querySelectorAll('button.metagent-type-pill').forEach(pill => {
        const type = pill.getAttribute('data-type') || 'all';
        pill.classList.toggle('active', type === poolType);
      });
    }

    const typeLabel = MetAgent.NOTIFY_TYPE_LABELS[MetAgent.normalizeAlertTarget(poolType)];

    if (isScheduled) {
      notifyBtn.title = "Click to cancel scheduled alert";
      notifyBtn.innerHTML = `
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" style="margin-right: 5px; flex-shrink: 0;">
          <path d="M13.5 4.5L6.5 11.5L3 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Scheduled (${typeLabel})</span>
      `;
    } else {
      notifyBtn.title = `Schedule alert for ${typeLabel}`;
      notifyBtn.innerHTML = `
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" style="margin-right: 5px; flex-shrink: 0;">
          <path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        </svg>
        <span>Notify me (${typeLabel})</span>
      `;
    }
  };

  if (Array.isArray(pendingList)) {
    update(pendingList);
  } else {
    const api = MetAgent.extApi;
    api?.storage?.local?.get(['metagent_pending_notifs'], (res) => {
      update(res?.metagent_pending_notifs || []);
    });
  }
};

MetAgent.NOTIFY_TYPE_LABELS = { all: "Both", dlmm: "DLMM", damm: "DAMM v2" };
MetAgent.NOTIFY_TYPE_TITLES = {
  all: "Notify on either DLMM or DAMM v2 pool",
  dlmm: "Notify only when a DLMM pool is created",
  damm: "Notify only when a DAMM v2 pool is created",
};

// Alert targets the notify card offers: all three when the token has no pools,
// otherwise only the pool type it is still missing ("Both" makes no sense then).
MetAgent.notifyTargetsFor = function(pools) {
  const missing = MetAgent.getMissingPoolTypes(pools);
  return missing.length === 2 ? ["all", "dlmm", "damm"] : missing;
};

// Markup for the "Notify me" card. targets: subset of ["all", "dlmm", "damm"].
MetAgent.notifyCardHtml = function(tokenMint, tokenSymbol, tokenName, targets, { compact = false } = {}) {
  const draft = MetAgent.state.notifyDraft;
  const selected = draft && MetAgent.isSameMint(draft.mint, tokenMint) && targets.includes(draft.type) ? draft.type : targets[0];
  const pills = targets.length > 1
    ? `<div class="metagent-notify-pills" role="radiogroup" aria-label="Notification pool type">
        ${targets.map((t) => `<button type="button" class="metagent-type-pill${t === selected ? " active" : ""}" data-type="${t}" title="${MetAgent.NOTIFY_TYPE_TITLES[t]}">${MetAgent.NOTIFY_TYPE_LABELS[t]}</button>`).join("")}
      </div>`
    : (compact ? "" : `<span class="metagent-type-pill active" data-type="${selected}">${MetAgent.NOTIFY_TYPE_LABELS[selected]}</span>`);
  const label = compact ? `No ${MetAgent.NOTIFY_TYPE_LABELS[selected]} pool yet` : "Alert on";

  return `
    <div class="metagent-notify-card${compact ? " metagent-notify-card-compact" : ""}">
      <div class="metagent-notify-choice-row">
        <span class="metagent-notify-label">${label}</span>
        ${pills}
      </div>
      <button class="metagent-action-btn metagent-notify-btn" type="button" data-mint="${MetAgent.escapeHtml(tokenMint)}" data-symbol="${MetAgent.escapeHtml(tokenSymbol)}" data-name="${MetAgent.escapeHtml(tokenName)}" data-type="${selected}">
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" style="margin-right: 5px; flex-shrink: 0;">
          <path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        </svg>
        <span class="metagent-notify-btn-text">Notify me (${MetAgent.NOTIFY_TYPE_LABELS[selected]})</span>
      </button>
    </div>
  `;
};

// Wires the notify card inside `container` (pills and toggleable Notify / Scheduled button)
MetAgent.bindNotifyCard = function(container, tokenMint, tokenSymbol, tokenName) {
  const notifyBtn = container.querySelector('.metagent-notify-btn');
  const pillButtons = container.querySelectorAll('button.metagent-type-pill');
  const api = MetAgent.extApi;
  if (!notifyBtn) return;

  // Initial sync against storage
  MetAgent.syncNotifyButtonState();

  // Backfill symbol/name in storage if missing
  MetAgent.updateWatchlist((pending) => {
    const existing = MetAgent.findWatchlistItem(pending, tokenMint);
    if (!existing || !((!existing.symbol && tokenSymbol) || (!existing.name && tokenName))) return false;
    existing.symbol = existing.symbol || tokenSymbol;
    existing.name = existing.name || tokenName;
  });

  // Pill click listeners (switch between Both, DLMM, and DAMM v2)
  pillButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const selectedType = btn.getAttribute('data-type') || 'all';
      pillButtons.forEach(b => b.classList.toggle('active', b === btn));
      notifyBtn.setAttribute('data-type', selectedType);
      // Remember the choice so the 5s auto-refresh doesn't reset it
      MetAgent.state.notifyDraft = { mint: tokenMint, type: selectedType };

      // If this token is already scheduled, update storage directly
      MetAgent.updateWatchlist((pending) => {
        const existing = MetAgent.findWatchlistItem(pending, tokenMint);
        if (!existing) return false;
        existing.poolType = selectedType;
      }, (pending, saved) => {
        MetAgent.syncNotifyButtonState(pending);
        if (!saved) return;
        if (MetAgent.state.isNotificationsOpen && MetAgent.loadNotificationsData) {
          MetAgent.loadNotificationsData();
        }
      });
    });
  });

  // Notify / Scheduled toggle button listener (click once to schedule, click again to cancel)
  notifyBtn.addEventListener('click', () => {
    const targetMint = notifyBtn.getAttribute('data-mint') || tokenMint;
    const targetSymbol = notifyBtn.getAttribute('data-symbol') || MetAgent.state.currentTokenSymbol || "";
    const targetName = notifyBtn.getAttribute('data-name') || MetAgent.state.currentTokenName || "";
    const targetType = notifyBtn.getAttribute('data-type') || 'all';
    if (!targetMint) return;

    let added = false;
    MetAgent.updateWatchlist((pending) => {
      const idx = pending.findIndex((item) => MetAgent.isSameMint(item?.mint, targetMint));
      if (idx !== -1) {
        // Already scheduled: clicking the button again reverts/removes the alert
        pending.splice(idx, 1);
        return;
      }
      added = true;
      pending.push({
        mint: targetMint,
        symbol: targetSymbol,
        name: targetName,
        poolType: targetType,
        addedAt: Date.now(),
        tabId: MetAgent.state.tabId
      });
    }, (pending) => {
      MetAgent.syncNotifyButtonState(pending);
      if (MetAgent.state.isNotificationsOpen && MetAgent.loadNotificationsData) {
        MetAgent.loadNotificationsData();
      }
      if (added) {
        api?.runtime?.sendMessage?.({ action: "check_now" });
      }
    });
  });
};

MetAgent.formatPoolAge = function(hours) {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return "—";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours / 24)}d`;
};

MetAgent.renderRugPillHtml = function(rugCheck, isOpen) {
  if (!rugCheck) return "";
  const expanded = isOpen ? "true" : "false";
  if (rugCheck.status === "danger") {
    return `<button type="button" class="metagent-rug-pill metagent-rug-danger ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}" title="High rug risk detected — click for details">Risk (${rugCheck.hardFlags.length})</button>`;
  }
  if (rugCheck.status === "caution") {
    return `<button type="button" class="metagent-rug-pill metagent-rug-caution ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}" title="Early maturity caution — click for details">Warn (${rugCheck.cautionFlags.length})</button>`;
  }
  return `<button type="button" class="metagent-rug-pill metagent-rug-safe ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${expanded}" title="Passed Stage 1 Anti-Rug checks — click for breakdown">Safe ✓</button>`;
};

MetAgent.renderRugDrawerHtml = function(rugCheck) {
  if (!rugCheck) return "";
  const m = rugCheck.metrics || {};

  let freezeVal = "—";
  let freezeCls = "";
  if (m.freezeActive && !m.isWhitelistedFreeze) {
    freezeVal = "Active ✕";
    freezeCls = "metagent-red";
  } else if (m.freezeActive && m.isWhitelistedFreeze) {
    freezeVal = "Issuer ✓";
    freezeCls = "metagent-green";
  } else if (m.rpcChecked || m.freezeActive === false) {
    freezeVal = "Disabled ✓";
    freezeCls = "metagent-green";
  }

  let taxVal = "—";
  let taxCls = "";
  if (m.rpcChecked) {
    if (m.transferFeePct > 7.5) {
      taxVal = `${m.transferFeePct.toFixed(1)}% ✕`;
      taxCls = "metagent-red";
    } else if (m.transferFeePct > 0) {
      taxVal = `${m.transferFeePct.toFixed(2)}%`;
    } else {
      taxVal = m.isToken2022 ? "0% (T-22) ✓" : "0% (SPL) ✓";
      taxCls = "metagent-green";
    }
  }

  let cvVal = "N/A";
  let cvCls = "";
  if (m.volCv5m != null) {
    if (m.volCv5m < 0.35) {
      cvVal = `${m.volCv5m.toFixed(2)} Wash ✕`;
      cvCls = "metagent-red";
    } else {
      cvVal = `${m.volCv5m.toFixed(2)} ✓`;
      cvCls = "metagent-green";
    }
  }

  let holdersVal = "—";
  let holdersCls = "";
  if (m.holders != null) {
    holdersVal = m.holders >= 100
      ? `${m.holders.toLocaleString("en-US")} ✓`
      : `${m.holders.toLocaleString("en-US")} !`;
    holdersCls = m.holders >= 100 ? "metagent-green" : "metagent-gap-mild-text";
  }

  let ageVal = "—";
  let ageCls = "";
  if (m.poolAgeHours != null) {
    const baseAge = MetAgent.formatPoolAge(m.poolAgeHours);
    if (m.poolAgeHours < m.effectiveMinAgeHours) {
      ageVal = `${baseAge} !`;
      ageCls = "metagent-gap-mild-text";
    } else if (m.isAccelerated && m.poolAgeHours < 1.0) {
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
    ...rugCheck.hardFlags.map((f) => `<div class="metagent-rug-note metagent-rug-note-danger">• ${MetAgent.escapeHtml(f.detail)}</div>`),
    ...rugCheck.cautionFlags.map((f) => `<div class="metagent-rug-note metagent-rug-note-caution">• ${MetAgent.escapeHtml(f.detail)}</div>`),
    ...rugCheck.infoFlags.map((f) => `<div class="metagent-rug-note metagent-rug-note-info">• ${MetAgent.escapeHtml(f.detail)}</div>`),
  ].join("");

  return `
    <div class="metagent-rug-drawer" id="metagent-rug-drawer">
      <div class="metagent-rug-grid">
        <div class="metagent-tile" title="Solana Freeze Authority status (active non-issuer freeze authority can lock LP tokens)">
          <span class="metagent-tile-lbl">FREEZE AUTH</span>
          <span class="metagent-tile-val ${freezeCls}">${MetAgent.escapeHtml(freezeVal)}</span>
        </div>
        <div class="metagent-tile" title="Token-2022 transfer fee (> 7.5% flagged as honeypot tax)">
          <span class="metagent-tile-lbl">TRANSFER TAX</span>
          <span class="metagent-tile-val ${taxCls}">${MetAgent.escapeHtml(taxVal)}</span>
        </div>
        <div class="metagent-tile" title="5-minute candle volume Coefficient of Variation (< 0.35 indicates wash trading)">
          <span class="metagent-tile-lbl">5M VOL CV</span>
          <span class="metagent-tile-val ${cvCls}">${MetAgent.escapeHtml(cvVal)}</span>
        </div>
        <div class="metagent-tile" title="Unique token holders (>= 100 recommended)">
          <span class="metagent-tile-lbl">HOLDERS</span>
          <span class="metagent-tile-val ${holdersCls}">${MetAgent.escapeHtml(holdersVal)}</span>
        </div>
        <div class="metagent-tile" title="Pool age (>= 60m standard, or >= 24m fast-track with >= 200 holders & >= $20K FDV)">
          <span class="metagent-tile-lbl">POOL AGE</span>
          <span class="metagent-tile-val ${ageCls}">${MetAgent.escapeHtml(ageVal)}</span>
        </div>
        <div class="metagent-tile" title="Solana Mint Authority (informational only — common on LSTs, bridges, and emissions)">
          <span class="metagent-tile-lbl">MINT AUTH</span>
          <span class="metagent-tile-val ${mintAuthCls}">${MetAgent.escapeHtml(mintAuthVal)}</span>
        </div>
      </div>
      ${notes ? `<div class="metagent-rug-notes">${notes}</div>` : ""}
    </div>
  `;
};

MetAgent.renderNoPools = function(mint, symbol, name, otherChain) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  content._metagentHtml = null;
  const tokenMint = mint || MetAgent.state.currentTokenMint || MetAgent.state.currentMint || "";
  const tokenSymbol = symbol || MetAgent.state.currentTokenSymbol || "";
  const tokenName = name || MetAgent.state.currentTokenName || "";
  const rugCheck = tokenMint && !otherChain ? MetAgent.state.cachedRugCheck : null;
  const noPoolDangerBanner = rugCheck?.status === "danger"
    ? `<div class="metagent-warning-banner metagent-warning-severe metagent-no-pool-rug-warn" role="status">
         <span class="metagent-warning-level">High Risk</span>
         <span>${MetAgent.escapeHtml(rugCheck.hardFlags.map((f) => f.short).join(" · "))}</span>
       </div>`
    : "";

  content.innerHTML = `
    <div class="metagent-empty">
      <div class="metagent-empty-icon">
        <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
          <circle cx="16" cy="16" r="12" stroke="#5c5c5c" stroke-width="1.5" stroke-dasharray="4 3"/>
          <path d="M12 20L20 12M12 12L20 20" stroke="#5c5c5c" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <p class="metagent-empty-title">${otherChain ? `${MetAgent.escapeHtml(otherChain.toUpperCase())} Token Detected` : tokenMint ? (tokenSymbol ? `No Pools for $${MetAgent.escapeHtml(tokenSymbol)}` : "No Meteora Pools Found") : "No Token Detected"}</p>
      <p class="metagent-empty-sub">${otherChain ? "No Meteora pool: Meteora only supports Solana" : `${tokenName ? `${MetAgent.escapeHtml(tokenName)} · ` : ""}${tokenMint ? MetAgent.escapeHtml(MetAgent.truncateAddr(tokenMint)) : "Navigate to a token or screener page"}`}</p>
      ${noPoolDangerBanner}
      ${tokenMint ? `
      <div class="metagent-empty-actions">
        <a class="metagent-action-btn metagent-search-meteora-btn" href="https://app.meteora.ag/?search=${encodeURIComponent(tokenMint)}" target="_blank" rel="noopener noreferrer">
          Search on Meteora ↗
        </a>
        ${MetAgent.notifyCardHtml(tokenMint, tokenSymbol, tokenName, ["all", "dlmm", "damm"])}
      </div>` : otherChain ? "" : `
      <a class="metagent-action-btn" href="https://app.meteora.ag" target="_blank" rel="noopener noreferrer">
        Explore Meteora ↗
      </a>
      `}
    </div>
  `;

  if (tokenMint) MetAgent.bindNotifyCard(content, tokenMint, tokenSymbol, tokenName);

  MetAgent.showLoading(false);
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) filterDot.style.display = MetAgent.isFilterActive() ? "inline-block" : "none";
};

MetAgent.renderPoolsView = function() {
  const content = document.getElementById("metagent-content");
  if (!content) return;

  const { cachedAllPools, currentMint, cachedBenchmarkPrice, cachedMarketCap, filterState } = MetAgent.state;
  if (!cachedAllPools || cachedAllPools.length === 0) {
    MetAgent.renderNoPools(MetAgent.state.currentTokenMint || currentMint, MetAgent.state.currentTokenSymbol, MetAgent.state.currentTokenName);
    return;
  }

  const resolvedMint = MetAgent.state.currentTokenMint || cachedAllPools[0]?._tokenMint || currentMint;
  // The token may be the quote side of the first pool, so prefer the resolved token symbol
  const tokenSymbol = MetAgent.state.currentTokenSymbol || cachedAllPools[0]?.baseToken?.symbol || "";
  const notifyTargets = MetAgent.notifyTargetsFor(cachedAllPools);
  const mintShort = MetAgent.truncateAddr(resolvedMint);
  const totalCount = cachedAllPools.length;

  // Resolve token market cap from state or pool data
  let resolvedMarketCap = cachedMarketCap || null;
  if (!resolvedMarketCap && Array.isArray(cachedAllPools)) {
    const withMc = cachedAllPools.find((p) => (p.marketCap != null && p.marketCap > 0) || (p.fdv != null && p.fdv > 0));
    if (withMc) resolvedMarketCap = withMc.marketCap || withMc.fdv || null;
  }

  const filteredPools = MetAgent.getFilteredAndSortedPools();
  const displayPools = filteredPools.slice(0, filterState.topN);

  // Update active filter indicator dot
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) {
    filterDot.style.display = MetAgent.isFilterActive() ? "block" : "none";
  }

  const rugCheck = MetAgent.state.cachedRugCheck || null;
  const isRugDrawerOpen = !!MetAgent.state.isRugDrawerOpen;
  const isGated = !!(MetAgent.isRugGateBlocking && MetAgent.isRugGateBlocking());

  let html = `
    <div class="metagent-token-bar">
      <span class="metagent-token-addr" id="metagent-copy-mint" title="Click to copy mint: ${MetAgent.escapeHtml(resolvedMint)}">
        <span class="metagent-token-addr-label">${tokenSymbol ? `<strong>${MetAgent.escapeHtml(tokenSymbol)}</strong><span>·</span>` : ""}<span>${MetAgent.escapeHtml(mintShort)}</span></span>
        <svg class="metagent-token-copy-icon" width="9" height="9" viewBox="0 0 12 12" fill="none" opacity="0.6">
          <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
          <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
        </svg>
      </span>
      <div class="metagent-token-bar-right">
        ${MetAgent.renderRugPillHtml(rugCheck, isRugDrawerOpen)}
        ${resolvedMarketCap != null ? `<span class="metagent-market-ref" title="Token Market Capitalization">mc: <strong>${MetAgent.formatUSD(resolvedMarketCap)}</strong></span>` : ""}
        <span class="metagent-pool-count">${totalCount} pool${totalCount !== 1 ? "s" : ""}</span>
      </div>
    </div>
    ${isRugDrawerOpen ? MetAgent.renderRugDrawerHtml(rugCheck) : ""}
  `;

  if (isGated && rugCheck) {
    const hardItems = rugCheck.hardFlags
      .map((f) => `<li class="metagent-rug-gate-flag metagent-rug-gate-hard">${MetAgent.escapeHtml(f.detail)}</li>`)
      .join("");
    const cautionItems = rugCheck.cautionFlags
      .map((f) => `<li class="metagent-rug-gate-flag metagent-rug-gate-caution">${MetAgent.escapeHtml(f.detail)}</li>`)
      .join("");

    html += `
      <div class="metagent-rug-gate" role="alert">
        <div class="metagent-rug-gate-head">
          <div class="metagent-rug-gate-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
              <path d="M10 2L2.5 5.4V9.8C2.5 14.35 5.7 18.45 10 19.5C14.3 18.45 17.5 14.35 17.5 9.8V5.4L10 2Z" stroke="#F43F5E" stroke-width="1.5" fill="rgba(244,63,94,0.12)"/>
              <path d="M10 6.5V10.8" stroke="#FDA4AF" stroke-width="1.6" stroke-linecap="round"/>
              <circle cx="10" cy="13.8" r="0.95" fill="#FDA4AF"/>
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
  } else {
    if (rugCheck?.status === "danger") {
      html += `
        <div class="metagent-warning-banner metagent-warning-severe metagent-token-rug-banner" role="status">
          <span class="metagent-warning-level">High Risk</span>
          <span class="metagent-rug-banner-text">${MetAgent.escapeHtml(rugCheck.hardFlags.map((f) => f.short).join(" · "))}</span>
          <button type="button" class="metagent-rug-relock-btn" id="metagent-rug-relock" title="Hide pools behind warning screen again">Hide</button>
        </div>
      `;
    } else if (rugCheck?.status === "caution") {
      html += `
        <div class="metagent-warning-banner metagent-warning-mild metagent-token-rug-banner" role="status">
          <span class="metagent-warning-level">Caution</span>
          <span class="metagent-rug-banner-text">${MetAgent.escapeHtml(rugCheck.cautionFlags.map((f) => f.short).join(" · "))}</span>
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
        <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-card-addr="${MetAgent.escapeHtml(pool.address)}">
          <!-- Card Header: Title + Type + Top Badge + Address + Price + Trade Button -->
          <div class="metagent-card-head">
            <div class="metagent-head-left">
              <div class="metagent-head-title-row">
                <span class="metagent-pool-name" title="${MetAgent.escapeHtml(pool.name)}">${MetAgent.escapeHtml(pool.name)}</span>
                <span class="metagent-type-badge metagent-badge-${badgeSlug}">${pool.type}</span>
                ${isTop ? '<span class="metagent-top-badge">TOP</span>' : ""}
              </div>
              <div class="metagent-head-sub-row">
                <span class="metagent-card-addr" data-copy-addr="${MetAgent.escapeHtml(pool.address)}" title="Click to copy pool address: ${MetAgent.escapeHtml(pool.address)}">
                  <span>${MetAgent.escapeHtml(MetAgent.truncateAddr(pool.address))}</span>
                  <svg width="7.5" height="7.5" viewBox="0 0 12 12" fill="none" opacity="0.6">
                    <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
                    <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
                  </svg>
                </span>
                <span class="metagent-head-price" title="Pool token price">${priceStr}</span>
              </div>
            </div>
            <div class="metagent-head-right">
              <a class="metagent-quick-trade" href="${MetAgent.escapeHtml(pool.meteoraUrl)}" target="_blank" rel="noopener noreferrer" title="Open pool on Meteora">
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
              <span class="metagent-tile-val">${pool.feeTierPct != null ? `${MetAgent.escapeHtml(pool.feeTierPct)}%` : "—"}</span>
            </div>
            <div class="metagent-tile metagent-tile-binstep" title="DLMM price bin step">
              <span class="metagent-tile-lbl">BIN STEP</span>
              <span class="metagent-tile-val metagent-bin-color">${pool.binStep != null ? MetAgent.escapeHtml(pool.binStep) : "—"}</span>
            </div>
            <div class="metagent-tile" title="24h Price Change">
              <span class="metagent-tile-lbl">24H CHANGE</span>
              <span class="metagent-tile-val ${pool.priceChange24h > 0 ? "metagent-green" : pool.priceChange24h < 0 ? "metagent-red" : ""}">${changeStr || "—"}</span>
            </div>
            <div class="metagent-tile ${priceDiffTileClass}" title="${MetAgent.escapeHtml(pool.priceWarningText || "Pool price difference vs market benchmark")}">
              <span class="metagent-tile-lbl metagent-tile-lbl-row">
                <span>PRICE DIFF</span>
                ${pool.priceWarning !== "none" ? `<svg class="metagent-tile-warn-icon" width="7.5" height="7.5" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1L1 14h14L8 1zm0 3.5l4.5 8.5H3.5L8 4.5zM7.25 7h1.5v3h-1.5V7zm0 4h1.5v1.5h-1.5V11z"/></svg>` : ""}
              </span>
              <span class="metagent-tile-val ${priceDiffColorClass}">${gapStr}</span>
            </div>
          </div>
        </div>
      `;
      });
    }

    // Offer an alert for pool types this token doesn't have yet (also when filters hide every pool)
    if (notifyTargets.length > 0 && resolvedMint) {
      html += MetAgent.notifyCardHtml(resolvedMint, tokenSymbol, MetAgent.state.currentTokenName || "", notifyTargets, { compact: true });
    }
  }

  MetAgent.showLoading(false);
  // Auto-refresh often returns identical data: keep the DOM (hover, focus, copy feedback) untouched then
  if (content._metagentHtml === html) return;
  const scrollTop = content.scrollTop;
  content.innerHTML = html;
  content._metagentHtml = html;
  content.scrollTop = scrollTop;

  if (!isGated && notifyTargets.length > 0 && resolvedMint) {
    MetAgent.bindNotifyCard(content, resolvedMint, tokenSymbol, MetAgent.state.currentTokenName || "");
  }

  // Toggle Anti-Rug breakdown drawer
  document.getElementById("metagent-rug-pill")?.addEventListener("click", (e) => {
    e.stopPropagation();
    MetAgent.state.isRugDrawerOpen = !MetAgent.state.isRugDrawerOpen;
    MetAgent.renderPoolsView();
  });

  // Option B: Bypass protective rug warning gate for the active token
  document.getElementById("metagent-rug-bypass")?.addEventListener("click", () => {
    MetAgent.state.rugGateDismissedMint = resolvedMint;
    MetAgent.renderPoolsView();
  });

  // Re-lock pools behind protective rug warning gate
  document.getElementById("metagent-rug-relock")?.addEventListener("click", () => {
    MetAgent.state.rugGateDismissedMint = null;
    MetAgent.renderPoolsView();
  });

  // Copy pool address handlers inside cards
  content.querySelectorAll("[data-copy-addr]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const addr = el.getAttribute("data-copy-addr");
      if (addr && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(addr).then(() => {
          const original = el.innerHTML;
          el.innerHTML = `<span>Copied!</span>`;
          setTimeout(() => {
            el.innerHTML = original;
          }, 1200);
        }).catch(() => {});
      }
    });
  });

  // Edit filters link handler

  // Reset filters handler
  document.getElementById("metagent-clear-filters")?.addEventListener("click", () => {
    MetAgent.resetFilterState();
    MetAgent.updateFilterModalUI();
    MetAgent.renderPoolsView();
  });

  // Copy Token Mint
  document.getElementById("metagent-copy-mint")?.addEventListener("click", () => {
    if (resolvedMint && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(resolvedMint).then(() => {
        const addrEl = document.getElementById("metagent-copy-mint");
        if (addrEl) {
          const original = addrEl.innerHTML;
          addrEl.innerHTML = `<strong>Copied!</strong>`;
          setTimeout(() => {
            addrEl.innerHTML = original;
          }, 1200);
        }
      }).catch(() => {});
    }
  });
};

MetAgent.renderError = function(err) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  content._metagentHtml = null;
  content.innerHTML = `
    <div class="metagent-empty">
      <p class="metagent-empty-title" style="color:#F43F5E;">Error</p>
      <p class="metagent-empty-sub">${MetAgent.escapeHtml(err)}</p>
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
