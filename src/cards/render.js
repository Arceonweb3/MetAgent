/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: the views
   Puts the pool list, the no-pools view and the error view into
   the widget's content area and wires their buttons
   ────────────────────────────────────────────────────────────── */

import { html, setHtml } from "../config.js";
import { $ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { state, resetFilterState, isRugGateBlocking } from "../state.js";
import { showLoading, syncFilterDot } from "../widget/status.js";
import { visiblePools, getFilteredAndSortedPools } from "../filter/apply.js";
import { notifyTargetsFor, missingPoolCardHtml, missingPoolBarHtml, bindNotifyCard } from "./notify.js";
import { renderTokenBarHtml, renderTokenBarOnlyHtml, renderRugDrawerHtml, renderTokenRugBannerHtml, onClickOnce, bindTokenBarEvents, COINGECKO_CREDIT_URL } from "./token-bar.js";
import { rugGateHtml, poolCardHtml } from "./pool-card.js";
import { openPlanner } from "../planner/window.js";

// Replaces only top-level blocks (token bar, rug drawer, each card, notify bar) whose source markup
// changed, matched by stable key BEFORE parsing HTML (no full-list <template> parse or outerHTML
// serialization for unchanged cards). Preserves hover, focus, copy feedback, and DOM identity on sorts.
/** @param {Element} container @param {Array<[string, any]>} blocks */
function patchBlocks(container, blocks) {
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType !== 1) node.remove();
  }
  const prevByKey = new Map();
  for (const old of Array.from(container.children)) {
    const key = old._metagentKey;
    if (key && !prevByKey.has(key)) prevByKey.set(key, old);
  }
  /** @type {HTMLTemplateElement | null} */
  let tpl = null;
  const desired = [];
  for (const [key, safe] of blocks) {
    if (!safe) continue;
    const source = String(safe);
    if (!source) continue;
    const old = prevByKey.get(key);
    if (old && old._metagentHtml === source) {
      prevByKey.delete(key);
      desired.push(old);
      continue;
    }
    if (!tpl) tpl = document.createElement("template");
    setHtml(tpl, safe);
    const el = tpl.content.firstElementChild;
    if (!el) continue;
    el._metagentKey = key;
    el._metagentHtml = source;
    desired.push(el);
  }
  const keep = new Set(desired);
  for (const old of Array.from(container.children)) {
    if (!keep.has(old)) old.remove();
  }
  let cursor = container.firstElementChild;
  for (const node of desired) {
    if (cursor && node === cursor) {
      cursor = cursor.nextElementSibling;
    } else {
      container.insertBefore(node, cursor);
    }
  }
}

// CoinGecko's attribution (brand.coingecko.com/resources/attribution-guide): below the data it applies to,
// only when the data shown came from CoinGecko. "Powered by CoinGecko API" covers both its market and on-chain data.
function coingeckoCreditHtml() {
  return html`<p class="metagent-data-credit" data-patch-key="cg-credit">Powered by <a href="${COINGECKO_CREDIT_URL}" target="_blank" rel="noopener noreferrer">CoinGecko API</a></p>`;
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
        ${resolvedMarketCap && state.cachedCoingeckoData ? coingeckoCreditHtml() : ""}
      </div>
    `;
  } else {
    const emptySub = otherChain
      ? "No Meteora pool: Meteora only supports Solana"
      : "Navigate to a token or screener page";

    view = html`
      <div class="metagent-empty">
        <div class="metagent-empty-icon">
          ${iconHtml("emptyCircle", { size: 26 })}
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

  /** @type {Array<[string, any]>} */
  const blocks = [
    ["token-bar", renderTokenBarOnlyHtml({
      tokenMint: resolvedMint,
      tokenSymbol,
      rugCheck,
      isRugDrawerOpen,
      marketCap: resolvedMarketCap,
      poolCount: totalCount,
    })],
  ];
  if (isRugDrawerOpen && rugCheck) {
    blocks.push(["rug-drawer", renderRugDrawerHtml(rugCheck)]);
  }

  if (isGated && rugCheck) {
    blocks.push(["rug-gate", rugGateHtml(rugCheck, totalCount)]);
  } else {
    const banner = renderTokenRugBannerHtml(rugCheck, { showRelock: true });
    if (banner) blocks.push(["rug-banner", banner]);

    if (displayPools.length === 0) {
      blocks.push(["empty", html`
        <div class="metagent-empty" data-patch-key="empty">
          <p class="metagent-empty-title">No pools match current filters</p>
          <p class="metagent-empty-sub">Try changing pool type or disabling filters</p>
          <button class="metagent-action-btn" id="metagent-clear-filters">Reset Filters</button>
        </div>
      `]);
    } else {
      displayPools.forEach((pool, i) => blocks.push([`pool:${pool.address}`, poolCardHtml(pool, i === 0)]));
    }

    // Offer an alert for the one pool type this token doesn't have yet (also when filters hide every pool)
    if (notifyTargets.length === 1 && resolvedMint) {
      blocks.push(["missing-bar", missingPoolBarHtml(resolvedMint, tokenSymbol, state.currentTokenName || "", notifyTargets[0])]);
    }
  }

  if (state.cachedCoingeckoData) blocks.push(["cg-credit", coingeckoCreditHtml()]);

  // Read layout before any style write, so the browser doesn't have to lay out the page twice
  const scrollTop = content.scrollTop;
  showLoading(false);
  // Auto-refresh often returns identical data: keep the DOM (hover, focus, copy feedback) untouched then
  const signature = blocks.map(([, s]) => String(s)).join("");
  if (content._metagentHtml === signature) return;
  patchBlocks(content, blocks);
  content._metagentHtml = signature;
  if (content.scrollTop !== scrollTop) content.scrollTop = scrollTop;

  if (!isGated && notifyTargets.length === 1 && resolvedMint) {
    bindNotifyCard(content, resolvedMint, tokenSymbol, state.currentTokenName || "");
  }

  bindTokenBarEvents(resolvedMint, () => renderPoolsView());

  // Plan buttons: one listener on the list, since cards are patched in place and keep no listeners of their own
  if (!content._metagentPlanBound) {
    content._metagentPlanBound = true;
    content.addEventListener("click", (e) => {
      const btn = /** @type {any} */ (e.target)?.closest?.("[data-plan-pool]");
      if (!btn || !content.contains(btn)) return;
      openPlanner({ address: btn.dataset.planPool, type: btn.dataset.planType, name: btn.dataset.planName });
    });
  }

  // Option B: Bypass protective rug warning gate for the active token
  onClickOnce($("metagent-rug-bypass"), () => {
    state.rugGateDismissedMint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint;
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
/** @param {any} err @param {{ onRetry?: (() => void) | null }} [opts] */
export function renderError(err, { onRetry = null } = {}) {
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
