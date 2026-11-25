/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: the views
   Puts the pool list, the no-pools view and the error view into
   the widget's content area and wires their buttons
   ────────────────────────────────────────────────────────────── */

import {
  METEORA_APP_ORIGIN,
  DELTA_APP_ORIGIN,
  EVM_CHAIN_SLUGS,
  getChain,
  isChainEnabled,
} from "../shared/chains.js";
import { html, setHtml } from "../config.js";
import { $ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { state, rugGateKey, isRugGateBlocking } from "../state.js";
import { getEnabledChains } from "../widget/chains-store.js";
import { resetAndSaveChainFilter } from "../widget/filters-store.js";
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

function renderExploreLinksHtml() {
  const enabled = getEnabledChains();
  const showMeteora = isChainEnabled("solana", enabled);
  const showDelta = EVM_CHAIN_SLUGS.some((slug) => isChainEnabled(slug, enabled));
  if (!showMeteora && !showDelta) return "";
  return html`
    <div class="metagent-explore-links">
      ${showMeteora ? html`<a class="metagent-action-btn" href="${METEORA_APP_ORIGIN}" target="_blank" rel="noopener noreferrer">Explore Meteora ↗</a>` : ""}
      ${showDelta ? html`<a class="metagent-action-btn" href="${DELTA_APP_ORIGIN}/pools" target="_blank" rel="noopener noreferrer">Explore Delta ↗</a>` : ""}
    </div>
  `;
}

export function renderNoPools(addr, symbol, name, otherChain, chain) {
  const content = $("metagent-content");
  if (!content) return;
  const tokenAddr = otherChain ? "" : (addr || state.currentTokenAddr || state.currentAddr || "");
  const tokenChain = otherChain ? "" : (chain || state.currentChain || "solana");
  const tokenSymbol = otherChain ? "" : (symbol || state.currentTokenSymbol || "");
  const tokenName = otherChain ? "" : (name || state.currentTokenName || "");
  const rugCheck = tokenAddr ? (state.cachedRugCheck || null) : null;
  const isRugDrawerOpen = !!(tokenAddr && state.isRugDrawerOpen);
  const resolvedMarketCap = tokenAddr ? (state.cachedMarketCap || null) : null;

  let view;
  if (tokenAddr) {
    view = html`
      <div class="metagent-no-pools-view">
        ${renderTokenBarHtml({ chain: tokenChain, tokenAddr, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap: resolvedMarketCap })}
        ${renderTokenRugBannerHtml(rugCheck)}
        ${missingPoolCardHtml(tokenChain, tokenAddr, tokenSymbol, tokenName)}
      </div>
    `;
  } else {
    const isDisabledChain = !!(otherChain && getChain(otherChain));
    const emptySub = otherChain
      ? (isDisabledChain
        ? "Chain disabled in Settings › Chains"
        : "Supported: Solana, Robinhood, Base, BNB, Arc, Elysium")
      : "Navigate to a token or screener page";

    view = html`
      <div class="metagent-empty">
        <div class="metagent-empty-icon">
          ${iconHtml("emptyCircle", { size: 26 })}
        </div>
        <p class="metagent-empty-title">${otherChain ? `${otherChain.toUpperCase()} Token Detected` : "No Token Detected"}</p>
        <p class="metagent-empty-sub">${emptySub}</p>
        ${otherChain ? "" : renderExploreLinksHtml()}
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

  if (tokenAddr) {
    bindNotifyCard(content, tokenChain, tokenAddr, tokenSymbol, tokenName);
    bindTokenBarEvents(tokenAddr, () => renderNoPools(addr, symbol, name, otherChain, chain));
  }
}

export function renderPoolsView() {
  const content = $("metagent-content");
  if (!content) return;

  const { currentAddr, currentChain, cachedMarketCap, filterState } = state;
  // Pools hidden by "Verified quotes only" count as non-existent: the window looks as if they were never there
  const cachedAllPools = visiblePools();
  if (cachedAllPools.length === 0) {
    renderNoPools(state.currentTokenAddr || currentAddr, state.currentTokenSymbol, state.currentTokenName, null, currentChain);
    return;
  }

  const resolvedChain = currentChain || cachedAllPools[0]?.chain || "solana";
  const isDelta = getChain(resolvedChain)?.venue === "delta";
  const resolvedAddr = state.currentTokenAddr || cachedAllPools[0]?._tokenAddress || currentAddr;
  // The token may be the quote side of the first pool, so prefer the resolved token symbol
  const tokenSymbol = state.currentTokenSymbol || cachedAllPools[0]?.baseToken?.symbol || "";
  const notifyTargets = notifyTargetsFor(cachedAllPools, resolvedChain);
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
    chain: resolvedChain,
    tokenAddr: resolvedAddr,
    tokenSymbol,
    rugCheck,
    isRugDrawerOpen,
    marketCap: resolvedMarketCap,
    poolCount: totalCount,
    otherChains: state.cachedOtherChains,
  })];

  if (isGated && rugCheck) {
    parts.push(rugGateHtml(rugCheck, totalCount, resolvedChain));
  } else {
    parts.push(renderTokenRugBannerHtml(rugCheck, { showRelock: true }));

    if (displayPools.length === 0) {
      parts.push(html`
        <div class="metagent-empty">
          <p class="metagent-empty-title">No pools match current filters</p>
          <p class="metagent-empty-sub">Try changing ${isDelta ? "pool version" : "pool type"} or disabling filters</p>
          <button class="metagent-action-btn" id="metagent-clear-filters">Reset Filters</button>
        </div>
      `);
    } else {
      displayPools.forEach((pool, i) => parts.push(poolCardHtml(pool, i === 0)));
    }

    // Offer an alert for the one pool type this token doesn't have yet (also when filters hide every pool)
    if (notifyTargets.length === 1 && resolvedAddr) {
      parts.push(missingPoolBarHtml(resolvedChain, resolvedAddr, tokenSymbol, state.currentTokenName || "", notifyTargets[0]));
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

  if (!isGated && notifyTargets.length === 1 && resolvedAddr) {
    bindNotifyCard(content, resolvedChain, resolvedAddr, tokenSymbol, state.currentTokenName || "");
  }

  bindTokenBarEvents(resolvedAddr, () => renderPoolsView());

  const gateKey = rugGateKey(resolvedChain, resolvedAddr);
  // Option B: Bypass protective rug warning gate for the active token
  onClickOnce($("metagent-rug-bypass"), () => {
    state.rugGateDismissedKey = gateKey;
    renderPoolsView();
  });

  // Re-lock pools behind protective rug warning gate
  onClickOnce($("metagent-rug-relock"), () => {
    state.rugGateDismissedKey = null;
    renderPoolsView();
  });

  // Reset filters handler (resets only the active chain and persists)
  onClickOnce($("metagent-clear-filters"), () => {
    resetAndSaveChainFilter(resolvedChain);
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
