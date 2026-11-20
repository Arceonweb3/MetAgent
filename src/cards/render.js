/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: the views
   Puts the pool list, the no-pools view and the error view into
   the widget's content area and wires their buttons
   ────────────────────────────────────────────────────────────── */

import { html, setHtml } from "../config.js";
import { $ } from "../ui/shadow.js";
import { state, resetFilterState, isRugGateBlocking } from "../state.js";
import { showLoading, syncFilterDot } from "../widget/status.js";
import { visiblePools, getFilteredAndSortedPools } from "../filter/apply.js";
import { notifyTargetsFor, missingPoolCardHtml, missingPoolBarHtml, bindNotifyCard } from "./notify.js";
import { renderTokenBarHtml, renderTokenRugBannerHtml, onClickOnce, bindTokenBarEvents } from "./token-bar.js";
import { rugGateHtml, poolCardHtml } from "./pool-card.js";

// Replaces only the top-level blocks (token bar, each card, notify bar) whose markup changed. Unchanged
// blocks keep their DOM, so a live refresh doesn't reset hover, focus or copy feedback on them.
function patchContent(container, view) {
  const tpl = document.createElement("template");
  setHtml(tpl, view);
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

export function renderNoPools(mint, symbol, name, otherChain) {
  const content = $("metagent-content");
  if (!content) return;
  const tokenMint = otherChain ? "" : (mint || state.currentTokenMint || state.currentMint || "");
  const tokenSymbol = otherChain ? "" : (symbol || state.currentTokenSymbol || "");
  const tokenName = otherChain ? "" : (name || state.currentTokenName || "");
  const rugCheck = tokenMint ? (state.cachedRugCheck || null) : null;
  const isRugDrawerOpen = !!(tokenMint && state.isRugDrawerOpen);
  const resolvedMarketCap = tokenMint ? (state.cachedMarketCap || null) : null;

  let view;
  if (tokenMint) {
    view = html`
      <div class="metagent-no-pools-view">
        ${renderTokenBarHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap: resolvedMarketCap })}
        ${renderTokenRugBannerHtml(rugCheck)}
        ${missingPoolCardHtml(tokenMint, tokenSymbol, tokenName)}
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
            <circle cx="16" cy="16" r="12" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 3"/>
            <path d="M12 20L20 12M12 12L20 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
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

  showLoading(false);
  syncFilterDot();
  // Auto-refresh of a token without pools returns the same view: keep the DOM (and its listeners) as is
  const markup = String(view);
  if (content._metagentHtml === markup) return;
  setHtml(content, view);
  content._metagentHtml = markup;

  if (tokenMint) {
    bindNotifyCard(content, tokenMint, tokenSymbol, tokenName);
    bindTokenBarEvents(tokenMint, () => renderNoPools(mint, symbol, name, otherChain));
  }
}

export function renderPoolsView() {
  const content = $("metagent-content");
  if (!content) return;

  const { currentMint, cachedMarketCap, filterState } = state;
  // Pools hidden by "Verified quotes only" count as non-existent: the window looks as if they were never there
  const cachedAllPools = visiblePools();
  if (cachedAllPools.length === 0) {
    renderNoPools(state.currentTokenMint || currentMint, state.currentTokenSymbol, state.currentTokenName);
    return;
  }

  const resolvedMint = state.currentTokenMint || cachedAllPools[0]?._tokenMint || currentMint;
  // The token may be the quote side of the first pool, so prefer the resolved token symbol
  const tokenSymbol = state.currentTokenSymbol || cachedAllPools[0]?.baseToken?.symbol || "";
  const notifyTargets = notifyTargetsFor(cachedAllPools);
  const totalCount = cachedAllPools.length;

  // background already falls back to any pair's market cap / FDV
  const resolvedMarketCap = cachedMarketCap || null;

  const filteredPools = getFilteredAndSortedPools();
  const displayPools = filteredPools.slice(0, filterState.topN);

  syncFilterDot();

  const rugCheck = state.cachedRugCheck || null;
  const isRugDrawerOpen = !!state.isRugDrawerOpen;
  const isGated = isRugGateBlocking();

  const parts = [renderTokenBarHtml({
    tokenMint: resolvedMint,
    tokenSymbol,
    rugCheck,
    isRugDrawerOpen,
    marketCap: resolvedMarketCap,
    poolCount: totalCount,
  })];

  if (isGated && rugCheck) {
    parts.push(rugGateHtml(rugCheck, totalCount));
  } else {
    parts.push(renderTokenRugBannerHtml(rugCheck, { showRelock: true }));

    if (displayPools.length === 0) {
      parts.push(html`
        <div class="metagent-empty">
          <p class="metagent-empty-title">No pools match current filters</p>
          <p class="metagent-empty-sub">Try changing pool type or disabling filters</p>
          <button class="metagent-action-btn" id="metagent-clear-filters">Reset Filters</button>
        </div>
      `);
    } else {
      displayPools.forEach((pool, i) => parts.push(poolCardHtml(pool, i === 0)));
    }

    // Offer an alert for the one pool type this token doesn't have yet (also when filters hide every pool)
    if (notifyTargets.length === 1 && resolvedMint) {
      parts.push(missingPoolBarHtml(resolvedMint, tokenSymbol, state.currentTokenName || "", notifyTargets[0]));
    }
  }

  // Read layout before any style write, so the browser doesn't have to lay out the page twice
  const scrollTop = content.scrollTop;
  showLoading(false);
  // Auto-refresh often returns identical data: keep the DOM (hover, focus, copy feedback) untouched then
  const view = html`${parts}`;
  const markup = String(view);
  if (content._metagentHtml === markup) return;
  patchContent(content, view);
  content._metagentHtml = markup;
  if (content.scrollTop !== scrollTop) content.scrollTop = scrollTop;

  if (!isGated && notifyTargets.length === 1 && resolvedMint) {
    bindNotifyCard(content, resolvedMint, tokenSymbol, state.currentTokenName || "");
  }

  bindTokenBarEvents(resolvedMint, () => renderPoolsView());

  // Option B: Bypass protective rug warning gate for the active token
  onClickOnce($("metagent-rug-bypass"), () => {
    state.rugGateDismissedMint = resolvedMint;
    renderPoolsView();
  });

  // Re-lock pools behind protective rug warning gate
  onClickOnce($("metagent-rug-relock"), () => {
    state.rugGateDismissedMint = null;
    renderPoolsView();
  });

  // Reset filters handler
  onClickOnce($("metagent-clear-filters"), () => {
    resetFilterState();
    renderPoolsView();
  });
}

// onRetry: what the Retry button does (the scan passes it in; this view never calls back into the scan itself)
export function renderError(err, { onRetry } = {}) {
  const content = $("metagent-content");
  if (!content) return;
  const view = html`
    <div class="metagent-empty">
      <p class="metagent-empty-title metagent-empty-title-error">Error</p>
      <p class="metagent-empty-sub">${err}</p>
      <button class="metagent-action-btn" id="metagent-retry">Retry Scan</button>
    </div>
  `;
  showLoading(false);
  // Polls can repeat the same error: keep the DOM (and focus on Retry) when nothing changed
  const markup = String(view);
  if (content._metagentHtml === markup) return;
  setHtml(content, view);
  content._metagentHtml = markup;
  if (onRetry) $("metagent-retry")?.addEventListener("click", onRetry);
}
