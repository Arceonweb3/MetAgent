/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: the views
   Puts the pool list, the no-pools view and the error view into
   the widget's content area and wires their buttons
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Every value in html`` is escaped (token names, symbols and URLs come from token creators)
const html = MetAgent.html;

// Replaces only the top-level blocks (token bar, each card, notify bar) whose markup changed. Unchanged
// blocks keep their DOM, so a live refresh doesn't reset hover, focus or copy feedback on them.
function patchContent(container, view) {
  const tpl = document.createElement("template");
  MetAgent.setHtml(tpl, view);
  const next = Array.from(tpl.content.children);
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType !== 1) node.remove();
  }
  const prev = Array.from(container.children);
  next.forEach((el, i) => {
    const markup = el.outerHTML; // read only: compared with the block on screen
    const old = prev[i];
    if (old && old._metagentHtml === markup) return;
    el._metagentHtml = markup;
    if (old) old.replaceWith(el);
    else container.appendChild(el);
  });
  for (let i = next.length; i < prev.length; i++) prev[i].remove();
}

MetAgent.renderNoPools = function(mint, symbol, name, otherChain) {
  const content = MetAgent.$("metagent-content");
  if (!content) return;
  const tokenMint = otherChain ? "" : (mint || MetAgent.state.currentTokenMint || MetAgent.state.currentMint || "");
  const tokenSymbol = otherChain ? "" : (symbol || MetAgent.state.currentTokenSymbol || "");
  const tokenName = otherChain ? "" : (name || MetAgent.state.currentTokenName || "");
  const rugCheck = tokenMint ? (MetAgent.state.cachedRugCheck || null) : null;
  const isRugDrawerOpen = !!(tokenMint && MetAgent.state.isRugDrawerOpen);
  const resolvedMarketCap = tokenMint ? (MetAgent.state.cachedMarketCap || null) : null;

  let view;
  if (tokenMint) {
    view = html`
      <div class="metagent-no-pools-view">
        ${MetAgent.renderTokenBarHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap: resolvedMarketCap })}
        ${MetAgent.renderTokenRugBannerHtml(rugCheck)}
        ${MetAgent.missingPoolCardHtml(tokenMint, tokenSymbol, tokenName, ["all", "dlmm", "damm"])}
      </div>
    `;
  } else {
    const emptySub = otherChain
      ? "No Meteora pool: Meteora only supports Solana"
      : "Navigate to a token or screener page";

    view = html`
      <div class="metagent-empty">
        <div class="metagent-empty-icon">
          <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
            <circle cx="16" cy="16" r="12" stroke="#5c5c5c" stroke-width="1.5" stroke-dasharray="4 3"/>
            <path d="M12 20L20 12M12 12L20 20" stroke="#5c5c5c" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </div>
        <p class="metagent-empty-title">${otherChain ? `${otherChain.toUpperCase()} Token Detected` : "No Token Detected"}</p>
        <p class="metagent-empty-sub">${emptySub}</p>
        ${otherChain ? "" : html`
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
  const markup = String(view);
  if (content._metagentHtml === markup) return;
  MetAgent.setHtml(content, view);
  content._metagentHtml = markup;

  if (tokenMint) {
    MetAgent.bindNotifyCard(content, tokenMint, tokenSymbol, tokenName);
    MetAgent.bindTokenBarEvents(tokenMint, () => MetAgent.renderNoPools(mint, symbol, name, otherChain));
  }
};

MetAgent.renderPoolsView = function() {
  const content = MetAgent.$("metagent-content");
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

  const parts = [MetAgent.renderTokenBarHtml({
    tokenMint: resolvedMint,
    tokenSymbol,
    rugCheck,
    isRugDrawerOpen,
    marketCap: resolvedMarketCap,
    poolCount: totalCount,
  })];

  if (isGated && rugCheck) {
    parts.push(MetAgent.rugGateHtml(rugCheck, totalCount));
  } else {
    parts.push(MetAgent.renderTokenRugBannerHtml(rugCheck, { showRelock: true }));

    if (displayPools.length === 0) {
      parts.push(html`
        <div class="metagent-empty">
          <p class="metagent-empty-title">No pools match current filters</p>
          <p class="metagent-empty-sub">Try changing pool type or disabling filters</p>
          <button class="metagent-action-btn" id="metagent-clear-filters">Reset Filters</button>
        </div>
      `);
    } else {
      displayPools.forEach((pool, i) => parts.push(MetAgent.poolCardHtml(pool, i === 0)));
    }

    // Offer an alert for pool types this token doesn't have yet (also when filters hide every pool)
    if (notifyTargets.length > 0 && resolvedMint) {
      const tokenName = MetAgent.state.currentTokenName || "";
      parts.push(notifyTargets.length === 1
        ? MetAgent.missingPoolBarHtml(resolvedMint, tokenSymbol, tokenName, notifyTargets[0])
        : MetAgent.missingPoolCardHtml(resolvedMint, tokenSymbol, tokenName, notifyTargets));
    }
  }

  // Read layout before any style write, so the browser doesn't have to lay out the page twice
  const scrollTop = content.scrollTop;
  MetAgent.showLoading(false);
  // Auto-refresh often returns identical data: keep the DOM (hover, focus, copy feedback) untouched then
  const view = html`${parts}`;
  const markup = String(view);
  if (content._metagentHtml === markup) return;
  patchContent(content, view);
  content._metagentHtml = markup;
  if (content.scrollTop !== scrollTop) content.scrollTop = scrollTop;

  if (!isGated && notifyTargets.length > 0 && resolvedMint) {
    MetAgent.bindNotifyCard(content, resolvedMint, tokenSymbol, MetAgent.state.currentTokenName || "");
  }

  MetAgent.bindTokenBarEvents(resolvedMint, () => MetAgent.renderPoolsView());

  // Option B: Bypass protective rug warning gate for the active token
  MetAgent.onClickOnce(MetAgent.$("metagent-rug-bypass"), () => {
    MetAgent.state.rugGateDismissedMint = resolvedMint;
    MetAgent.renderPoolsView();
  });

  // Re-lock pools behind protective rug warning gate
  MetAgent.onClickOnce(MetAgent.$("metagent-rug-relock"), () => {
    MetAgent.state.rugGateDismissedMint = null;
    MetAgent.renderPoolsView();
  });

  // Reset filters handler
  MetAgent.onClickOnce(MetAgent.$("metagent-clear-filters"), () => {
    MetAgent.resetFilterState();
    MetAgent.renderPoolsView();
  });
};

// onRetry: what the Retry button does (the scan passes it in; this view never calls back into the scan itself)
MetAgent.renderError = function(err, { onRetry } = {}) {
  const content = MetAgent.$("metagent-content");
  if (!content) return;
  const view = html`
    <div class="metagent-empty">
      <p class="metagent-empty-title metagent-empty-title-error">Error</p>
      <p class="metagent-empty-sub">${err}</p>
      <button class="metagent-action-btn" id="metagent-retry">Retry Scan</button>
    </div>
  `;
  MetAgent.showLoading(false);
  // Polls can repeat the same error: keep the DOM (and focus on Retry) when nothing changed
  const markup = String(view);
  if (content._metagentHtml === markup) return;
  MetAgent.setHtml(content, view);
  content._metagentHtml = markup;
  if (onRetry) MetAgent.$("metagent-retry")?.addEventListener("click", onRetry);
};
})();
