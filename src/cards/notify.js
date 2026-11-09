/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: notify card
   The Notify me / Scheduled button, its pool-type pills, the
   no-pools card and the slim missing-pool bar
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Every value in html`` is escaped (token names, symbols and URLs come from token creators)
const html = MetAgent.html;

// Icon in front of the Notify / Scheduled label
const BUTTON_ICON = (name) => MetAgent.iconHtml(name, { size: 11, className: "metagent-notify-btn-icon" });

MetAgent.syncNotifyButtonState = function(pendingList) {
  const notifyBtn = MetAgent.$$('.metagent-notify-btn')[0];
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
    const pillContainer = notifyBtn.closest('.metagent-notify-card') || MetAgent.$$('.metagent-notify-pills')[0];
    if (pillContainer) {
      pillContainer.querySelectorAll('button.metagent-type-pill').forEach(pill => {
        const type = pill.getAttribute('data-type') || 'all';
        pill.classList.toggle('active', type === poolType);
      });
    }

    const typeLabel = MetAgent.NOTIFY_TYPE_LABELS[MetAgent.normalizeAlertTarget(poolType)];

    if (isScheduled) {
      MetAgent.setHtml(notifyBtn, html`
        ${BUTTON_ICON("check")}
        <span>Scheduled (${typeLabel})</span>
      `);
    } else {
      MetAgent.setHtml(notifyBtn, html`
        ${BUTTON_ICON("bell")}
        <span>Notify me (${typeLabel})</span>
      `);
    }
  };

  if (Array.isArray(pendingList)) {
    update(pendingList);
  } else {
    MetAgent.watchlist.load().then(update);
  }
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
  return html`
    <div class="metagent-notify-card metagent-notify-card-embedded">
      ${showTypes ? html`<div class="metagent-notify-pills" role="radiogroup" aria-label="Notification pool type">
        ${targets.map((t) => html`<button type="button" class="metagent-type-pill${t === selected ? " active" : ""}" data-type="${t}">${MetAgent.NOTIFY_TYPE_LABELS[t]}</button>`)}
      </div>` : ""}
      <button class="metagent-action-btn metagent-notify-btn" type="button" data-mint="${tokenMint}" data-symbol="${tokenSymbol}" data-name="${tokenName}" data-type="${selected}">
        ${BUTTON_ICON("bell")}
        <span>Notify me (${MetAgent.NOTIFY_TYPE_LABELS[selected]})</span>
      </button>
    </div>
  `;
};

function createPoolLinksHtml(types, tokenMint) {
  return types.map((t) => {
    const label = MetAgent.NOTIFY_TYPE_LABELS[t];
    return html`<a class="metagent-create-pool-btn" data-type="${t}" href="${MetAgent.meteoraCreatePoolUrl(t === "dlmm" ? "DLMM" : "DAMM v2", tokenMint)}" target="_blank" rel="noopener noreferrer">Create ${label}</a>`;
  });
}

// Card for a token without pools: title, Notify block (type choice + button) and create links
MetAgent.missingPoolCardHtml = function(tokenMint, tokenSymbol, tokenName, targets) {
  const createTypes = targets.length > 1 ? ["dlmm", "damm"] : targets;
  const title = targets.length > 1 ? "No Meteora pools yet" : `No ${MetAgent.NOTIFY_TYPE_LABELS[targets[0]]} pool yet`;
  const createLinks = createPoolLinksHtml(createTypes, tokenMint);
  return html`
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
  return html`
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
  MetAgent.watchlist.fillMeta(tokenMint, { symbol: tokenSymbol, name: tokenName });

  // Pill click listeners (switch between Both, DLMM, and DAMM v2)
  pillButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const selectedType = btn.getAttribute('data-type') || 'all';
      pillButtons.forEach(b => b.classList.toggle('active', b === btn));
      notifyBtn.setAttribute('data-type', selectedType);
      // Remember the choice so the 1.5s auto-refresh doesn't reset it
      MetAgent.state.notifyDraft = { mint: tokenMint, type: selectedType };

      // If this token is already scheduled, its alert switches to the new type
      MetAgent.watchlist.setTarget(tokenMint, selectedType).then((list) => list && MetAgent.syncNotifyButtonState(list));
    });
  });

  // Notify / Scheduled toggle button listener (click once to schedule, click again to cancel)
  notifyBtn.addEventListener('click', () => {
    const targetMint = notifyBtn.getAttribute('data-mint') || tokenMint;
    const targetSymbol = notifyBtn.getAttribute('data-symbol') || MetAgent.state.currentTokenSymbol || "";
    const targetName = notifyBtn.getAttribute('data-name') || MetAgent.state.currentTokenName || "";
    const targetType = notifyBtn.getAttribute('data-type') || 'all';
    if (!targetMint) return;

    // Click once to schedule, again to cancel
    MetAgent.watchlist.toggle({
      mint: targetMint, symbol: targetSymbol, name: targetName, poolType: targetType, tabId: MetAgent.state.tabId,
    }).then((result) => {
      if (!result) return;
      MetAgent.syncNotifyButtonState(result.list);
      if (result.added) api.runtime.sendMessage({ type: MetAgent.MSG.CHECK_NOW });
    });
  });
};

})();
