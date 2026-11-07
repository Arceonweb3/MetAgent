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

// Markup for the "Notify me" block: type buttons joined on top of the Notify button.
// targets: subset of ["all", "dlmm", "damm"]. showTypes: false leaves only the Notify button.
MetAgent.notifyCardHtml = function(tokenMint, tokenSymbol, tokenName, targets, { showTypes = true } = {}) {
  const draft = MetAgent.state.notifyDraft;
  const selected = draft && MetAgent.isSameMint(draft.mint, tokenMint) && targets.includes(draft.type) ? draft.type : targets[0];
  return `
    <div class="metagent-notify-card metagent-notify-card-embedded">
      ${showTypes ? `<div class="metagent-notify-pills" role="radiogroup" aria-label="Notification pool type">
        ${targets.map((t) => `<button type="button" class="metagent-type-pill${t === selected ? " active" : ""}" data-type="${t}" title="${MetAgent.NOTIFY_TYPE_TITLES[t]}">${MetAgent.NOTIFY_TYPE_LABELS[t]}</button>`).join("")}
      </div>` : ""}
      <button class="metagent-action-btn metagent-notify-btn" type="button" data-mint="${MetAgent.escapeHtml(tokenMint)}" data-symbol="${MetAgent.escapeHtml(tokenSymbol)}" data-name="${MetAgent.escapeHtml(tokenName)}" data-type="${selected}">
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" style="margin-right: 5px; flex-shrink: 0;">
          <path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        </svg>
        <span class="metagent-notify-btn-text">Notify me (${MetAgent.NOTIFY_TYPE_LABELS[selected]})</span>
      </button>
    </div>
  `;
};

function createPoolLinksHtml(types, tokenMint) {
  return types.map((t) => {
    const label = MetAgent.NOTIFY_TYPE_LABELS[t];
    return `<a class="metagent-create-pool-btn" data-type="${t}" href="${MetAgent.escapeHtml(MetAgent.meteoraCreatePoolUrl(t === "dlmm" ? "DLMM" : "DAMM v2", tokenMint))}" target="_blank" rel="noopener noreferrer" title="No ${label} pool yet: create a standard ${label} pool on Meteora">Create ${label}</a>`;
  }).join("");
}

// Card for a token without pools: title, Notify block (type choice + button) and create links
MetAgent.missingPoolCardHtml = function(tokenMint, tokenSymbol, tokenName, targets) {
  const createTypes = targets.length > 1 ? ["dlmm", "damm"] : targets;
  const title = targets.length > 1 ? "No Meteora pools yet" : `No ${MetAgent.NOTIFY_TYPE_LABELS[targets[0]]} pool yet`;
  const createLinks = createPoolLinksHtml(createTypes, tokenMint);
  return `
    <div class="metagent-empty-card">
      <p class="metagent-empty-title">${title}</p>
      ${MetAgent.notifyCardHtml(tokenMint, tokenSymbol, tokenName, targets)}
      <div class="metagent-create-pool-links">${createLinks}</div>
    </div>
  `;
};

// Slim bar pinned to the bottom of the pool list for the one pool type the token is missing:
// [Notify me (DLMM)] [Create DLMM], visible without scrolling past the pool cards
MetAgent.missingPoolBarHtml = function(tokenMint, tokenSymbol, tokenName, missingType) {
  return `
    <div class="metagent-missing-pool-bar">
      ${MetAgent.notifyCardHtml(tokenMint, tokenSymbol, tokenName, [missingType], { showTypes: false })}
      ${createPoolLinksHtml([missingType], tokenMint)}
    </div>
  `;
};

// Wires the notify card inside `container` (pills and toggleable Notify / Scheduled button)
MetAgent.bindNotifyCard = function(container, tokenMint, tokenSymbol, tokenName) {
  const notifyBtn = container.querySelector('.metagent-notify-btn');
  const pillButtons = container.querySelectorAll('button.metagent-type-pill');
  const api = MetAgent.extApi;
  // A notify card kept from the previous render is already wired and synced
  if (!notifyBtn || notifyBtn._metagentBound) return;
  notifyBtn._metagentBound = true;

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
      // Remember the choice so the 1.5s auto-refresh doesn't reset it
      MetAgent.state.notifyDraft = { mint: tokenMint, type: selectedType };

      // If this token is already scheduled, update storage directly
      MetAgent.updateWatchlist((pending) => {
        const existing = MetAgent.findWatchlistItem(pending, tokenMint);
        if (!existing) return false;
        existing.poolType = selectedType;
      }, (pending) => {
        // Saved changes also reach the watchlist view via storage.onChanged (content.js)
        MetAgent.syncNotifyButtonState(pending);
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

MetAgent.renderRugPillHtml = function(rugCheck, isOpen, isPending = false) {
  if (!rugCheck) {
    return isPending
      ? `<span class="metagent-rug-pill metagent-rug-pending" title="Safety check still running">Checking…</span>`
      : "";
  }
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
        <div class="metagent-tile" title="Token-2022 transfer fee (> ${T.MAX_TRANSFER_FEE_PCT}% flagged as honeypot tax)">
          <span class="metagent-tile-lbl">TRANSFER TAX</span>
          <span class="metagent-tile-val ${taxCls}">${MetAgent.escapeHtml(taxVal)}</span>
        </div>
        <div class="metagent-tile" title="Unique token holders (>= ${T.MIN_HOLDERS} recommended)">
          <span class="metagent-tile-lbl">HOLDERS</span>
          <span class="metagent-tile-val ${holdersCls}">${MetAgent.escapeHtml(holdersVal)}</span>
        </div>
        <div class="metagent-tile" title="Pool age (>= ${Math.round(T.MIN_AGE_HOURS * 60)}m standard, or >= ${Math.round(T.ACCEL_MIN_AGE_HOURS * 60)}m fast-track with >= ${T.ACCEL_MIN_HOLDERS} holders & >= $${T.ACCEL_MIN_FDV_USD / 1000}K FDV)">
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

function renderTokenBarHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap, poolCount = null }) {
  const mintShort = MetAgent.truncateAddr(tokenMint);
  return `
    <div class="metagent-token-bar">
      <span class="metagent-token-addr" id="metagent-copy-mint" title="Click to copy mint: ${MetAgent.escapeHtml(tokenMint)}">
        <span class="metagent-token-addr-label">${tokenSymbol ? `<strong>${MetAgent.escapeHtml(tokenSymbol)}</strong><span>·</span>` : ""}<span>${MetAgent.escapeHtml(mintShort)}</span></span>
        <svg class="metagent-token-copy-icon" width="9" height="9" viewBox="0 0 12 12" fill="none" opacity="0.6">
          <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
          <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
        </svg>
      </span>
      <div class="metagent-token-bar-right">
        ${MetAgent.renderRugPillHtml(rugCheck, isRugDrawerOpen, MetAgent.state.cachedRugPending)}
        ${marketCap != null ? `<span class="metagent-market-ref" title="Token Market Capitalization">mc: <strong>${MetAgent.formatUSD(marketCap)}</strong></span>` : ""}
        ${poolCount != null ? `<span class="metagent-pool-count">${poolCount} pool${poolCount !== 1 ? "s" : ""}</span>` : ""}
      </div>
    </div>
    ${isRugDrawerOpen ? MetAgent.renderRugDrawerHtml(rugCheck) : ""}
  `;
}

function renderTokenRugBannerHtml(rugCheck, { showRelock = false } = {}) {
  if (rugCheck?.status === "danger") {
    return `
      <div class="metagent-warning-banner metagent-warning-severe metagent-token-rug-banner" role="status">
        <span class="metagent-warning-level">High Risk</span>
        <span class="metagent-rug-banner-text">${MetAgent.escapeHtml(rugCheck.hardFlags.map((f) => f.short).join(" · "))}</span>
        ${showRelock ? '<button type="button" class="metagent-rug-relock-btn" id="metagent-rug-relock" title="Hide pools behind warning screen again">Hide</button>' : ""}
      </div>
    `;
  }
  if (rugCheck?.status === "caution") {
    return `
      <div class="metagent-warning-banner metagent-warning-mild metagent-token-rug-banner" role="status">
        <span class="metagent-warning-level">Caution</span>
        <span class="metagent-rug-banner-text">${MetAgent.escapeHtml(rugCheck.cautionFlags.map((f) => f.short).join(" · "))}</span>
      </div>
    `;
  }
  return "";
}

// Adds a click handler once per element: elements kept across renders (see patchContent) are already wired
function onClickOnce(el, handler) {
  if (!el || el._metagentBound) return;
  el._metagentBound = true;
  el.addEventListener("click", handler);
}

// Replaces only the top-level blocks (token bar, each card, notify bar) whose markup changed. Unchanged
// blocks keep their DOM, so a live refresh doesn't reset hover, focus or copy feedback on them.
function patchContent(container, html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const next = Array.from(tpl.content.children);
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType !== 1) node.remove();
  }
  const prev = Array.from(container.children);
  next.forEach((el, i) => {
    const markup = el.outerHTML;
    const old = prev[i];
    if (old && old._metagentHtml === markup) return;
    el._metagentHtml = markup;
    if (old) old.replaceWith(el);
    else container.appendChild(el);
  });
  for (let i = next.length; i < prev.length; i++) prev[i].remove();
}

function bindTokenBarEvents(tokenMint, onDrawerToggle) {
  onClickOnce(document.getElementById("metagent-rug-pill"), (e) => {
    e.stopPropagation();
    MetAgent.state.isRugDrawerOpen = !MetAgent.state.isRugDrawerOpen;
    onDrawerToggle();
  });

  onClickOnce(document.getElementById("metagent-copy-mint"), () => {
    if (tokenMint && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(tokenMint).then(() => {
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
}

MetAgent.renderNoPools = function(mint, symbol, name, otherChain) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  const tokenMint = otherChain ? "" : (mint || MetAgent.state.currentTokenMint || MetAgent.state.currentMint || "");
  const tokenSymbol = otherChain ? "" : (symbol || MetAgent.state.currentTokenSymbol || "");
  const tokenName = otherChain ? "" : (name || MetAgent.state.currentTokenName || "");
  const rugCheck = tokenMint ? (MetAgent.state.cachedRugCheck || null) : null;
  const isRugDrawerOpen = !!(tokenMint && MetAgent.state.isRugDrawerOpen);
  const resolvedMarketCap = tokenMint ? (MetAgent.state.cachedMarketCap || null) : null;

  let html = "";
  if (tokenMint) {
    html = `
      <div class="metagent-no-pools-view">
        ${renderTokenBarHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap: resolvedMarketCap })}
        ${renderTokenRugBannerHtml(rugCheck)}
        ${MetAgent.missingPoolCardHtml(tokenMint, tokenSymbol, tokenName, ["all", "dlmm", "damm"])}
      </div>
    `;
  } else {
    const emptySub = otherChain
      ? "No Meteora pool: Meteora only supports Solana"
      : "Navigate to a token or screener page";

    html = `
      <div class="metagent-empty">
        <div class="metagent-empty-icon">
          <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
            <circle cx="16" cy="16" r="12" stroke="#5c5c5c" stroke-width="1.5" stroke-dasharray="4 3"/>
            <path d="M12 20L20 12M12 12L20 20" stroke="#5c5c5c" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
        <p class="metagent-empty-title">${otherChain ? `${MetAgent.escapeHtml(otherChain.toUpperCase())} Token Detected` : "No Token Detected"}</p>
        <p class="metagent-empty-sub">${emptySub}</p>
        ${otherChain ? "" : `
        <a class="metagent-action-btn" href="https://app.meteora.ag" target="_blank" rel="noopener noreferrer">
          Explore Meteora ↗
        </a>
        `}
      </div>
    `;
  }

  MetAgent.showLoading(false);
  MetAgent.syncFilterDot();
  // Auto-refresh of a token without pools returns the same view: keep the DOM (and its listeners) as is
  if (content._metagentHtml === html) return;
  content.innerHTML = html;
  content._metagentHtml = html;

  if (tokenMint) {
    MetAgent.bindNotifyCard(content, tokenMint, tokenSymbol, tokenName);
    bindTokenBarEvents(tokenMint, () => MetAgent.renderNoPools(mint, symbol, name, otherChain));
  }
};

MetAgent.renderPoolsView = function() {
  const content = document.getElementById("metagent-content");
  if (!content) return;

  const { cachedAllPools: allPools, currentMint, cachedMarketCap, filterState } = MetAgent.state;
  // Pools hidden by "Verified quotes only" count as non-existent: the window looks as if they were never there
  const cachedAllPools = allPools && filterState.onlyTrustedQuotes ? allPools.filter((p) => p.isTrustedQuote) : allPools;
  if (!cachedAllPools || cachedAllPools.length === 0) {
    MetAgent.renderNoPools(MetAgent.state.currentTokenMint || currentMint, MetAgent.state.currentTokenSymbol, MetAgent.state.currentTokenName);
    return;
  }

  const resolvedMint = MetAgent.state.currentTokenMint || cachedAllPools[0]?._tokenMint || currentMint;
  // The token may be the quote side of the first pool, so prefer the resolved token symbol
  const tokenSymbol = MetAgent.state.currentTokenSymbol || cachedAllPools[0]?.baseToken?.symbol || "";
  // Early Phase 1 lists only DexScreener's pools: a type missing there may still come from the Meteora
  // search, so the "Notify / Create" offer waits for the full result
  const notifyTargets = MetAgent.state.cachedRugPending ? [] : MetAgent.notifyTargetsFor(cachedAllPools);
  const totalCount = cachedAllPools.length;

  // background.js already falls back to any pair's market cap / FDV
  const resolvedMarketCap = cachedMarketCap || null;

  const filteredPools = MetAgent.getFilteredAndSortedPools();
  const displayPools = filteredPools.slice(0, filterState.topN);

  MetAgent.syncFilterDot();

  const rugCheck = MetAgent.state.cachedRugCheck || null;
  const isRugDrawerOpen = !!MetAgent.state.isRugDrawerOpen;
  const isGated = MetAgent.isRugGateBlocking();

  let html = renderTokenBarHtml({
    tokenMint: resolvedMint,
    tokenSymbol,
    rugCheck,
    isRugDrawerOpen,
    marketCap: resolvedMarketCap,
    poolCount: totalCount,
  });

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
              <path d="M10 2L2.5 5.4V9.8C2.5 14.35 5.7 18.45 10 19.5C14.3 18.45 17.5 14.35 17.5 9.8V5.4L10 2Z" stroke="#F43F5E" fill="rgba(244,63,94,0.12)" stroke-width="1.5" style="stroke:var(--metagent-danger, #F43F5E);fill:color-mix(in srgb, var(--metagent-danger, #F43F5E) 12%, transparent)"/>
              <path d="M10 6.5V10.8" stroke="#FDA4AF" style="stroke:var(--metagent-danger-text, #FDA4AF)" stroke-width="1.6" stroke-linecap="round"/>
              <circle cx="10" cy="13.8" r="0.95" fill="#FDA4AF" style="fill:var(--metagent-danger-text, #FDA4AF)"/>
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
    html += renderTokenRugBannerHtml(rugCheck, { showRelock: true });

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
        const changeStr = MetAgent.formatPctChange(pool.priceChange24h);

        const isTop = i === 0;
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

        html += `
          <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-card-addr="${MetAgent.escapeHtml(pool.address)}">
            <!-- Card Header: Title + Type + Top Badge + Trade Button -->
            <div class="metagent-card-head">
              <div class="metagent-head-left">
                <div class="metagent-head-title-row">
                  <span class="metagent-pool-name" title="${MetAgent.escapeHtml(pool.name)}">${MetAgent.escapeHtml(pool.name)}</span>
                  <span class="metagent-type-badge metagent-badge-${badgeSlug}">${pool.type}</span>
                  ${isTop ? '<span class="metagent-top-badge">TOP</span>' : ""}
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
                <span class="metagent-tile-val ${pool.priceChange24h > 0 ? "metagent-change-up" : pool.priceChange24h < 0 ? "metagent-red" : ""}">${changeStr || "—"}</span>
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
      const tokenName = MetAgent.state.currentTokenName || "";
      html += notifyTargets.length === 1
        ? MetAgent.missingPoolBarHtml(resolvedMint, tokenSymbol, tokenName, notifyTargets[0])
        : MetAgent.missingPoolCardHtml(resolvedMint, tokenSymbol, tokenName, notifyTargets);
    }
  }

  // Read layout before any style write, so the browser doesn't have to lay out the page twice
  const scrollTop = content.scrollTop;
  MetAgent.showLoading(false);
  // Auto-refresh often returns identical data: keep the DOM (hover, focus, copy feedback) untouched then
  if (content._metagentHtml === html) return;
  patchContent(content, html);
  content._metagentHtml = html;
  if (content.scrollTop !== scrollTop) content.scrollTop = scrollTop;

  if (!isGated && notifyTargets.length > 0 && resolvedMint) {
    MetAgent.bindNotifyCard(content, resolvedMint, tokenSymbol, MetAgent.state.currentTokenName || "");
  }

  bindTokenBarEvents(resolvedMint, () => MetAgent.renderPoolsView());

  // Option B: Bypass protective rug warning gate for the active token
  onClickOnce(document.getElementById("metagent-rug-bypass"), () => {
    MetAgent.state.rugGateDismissedMint = resolvedMint;
    MetAgent.renderPoolsView();
  });

  // Re-lock pools behind protective rug warning gate
  onClickOnce(document.getElementById("metagent-rug-relock"), () => {
    MetAgent.state.rugGateDismissedMint = null;
    MetAgent.renderPoolsView();
  });

  // Reset filters handler
  onClickOnce(document.getElementById("metagent-clear-filters"), () => {
    MetAgent.resetFilterState();
    MetAgent.renderPoolsView();
  });
};

MetAgent.renderError = function(err) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  content._metagentHtml = null;
  content.innerHTML = `
    <div class="metagent-empty">
      <p class="metagent-empty-title" style="color:var(--metagent-danger, #F43F5E);">Error</p>
      <p class="metagent-empty-sub">${MetAgent.escapeHtml(err)}</p>
      <button class="metagent-action-btn" id="metagent-retry">Retry Scan</button>
    </div>
  `;
  MetAgent.showLoading(false);
  document.getElementById("metagent-retry")?.addEventListener("click", () => {
    // A cleared currentMint makes scan() reset the token session and fetch again
    MetAgent.state.currentMint = null;
    MetAgent.scan();
  });
};
