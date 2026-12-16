import { html, setHtml } from "../config.js";
import { $ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { state, resetFilterState, isRugGateBlocking } from "../state.js";
import { showLoading, syncFilterDot } from "../widget/controls.js";
import { visiblePools, getFilteredAndSortedPools } from "../filter/apply.js";
import { notifyTargetsFor, missingPoolCardHtml, missingPoolBarHtml, bindNotifyCard } from "./notify.js";
import { renderTokenBarHtml, renderTokenBarOnlyHtml, renderRugDrawerHtml, renderTokenRugBannerHtml, onClickOnce, bindTokenBarEvents, COINGECKO_CREDIT_URL } from "./token-bar.js";
import { rugGateHtml, poolCardHtml } from "./pool-card.js";

/** @param {Element} container @param {Array<[string, any]>} blocks */
function patchBlocks(container, blocks) {
  for (const node of Array.from(container.childNodes)) if (node.nodeType !== 1) node.remove();
  const prevByKey = new Map();
  for (const old of Array.from(container.children)) {
    if (old._metagentKey && !prevByKey.has(old._metagentKey)) prevByKey.set(old._metagentKey, old);
  }
  /** @type {HTMLTemplateElement | null} */
  let tpl = null;
  const desired = [];
  for (const [key, safe] of blocks) {
    const source = safe ? String(safe) : "";
    if (!source) continue;
    const old = prevByKey.get(key);
    if (old && old._metagentHtml === source) {
      prevByKey.delete(key);
      desired.push(old);
      continue;
    }
    tpl ??= document.createElement("template");
    setHtml(tpl, safe);
    const el = tpl.content.firstElementChild;
    if (!el) continue;
    el._metagentKey = key;
    el._metagentHtml = source;
    desired.push(el);
  }
  const keep = new Set(desired);
  for (const old of Array.from(container.children)) if (!keep.has(old)) old.remove();
  let cursor = container.firstElementChild;
  for (const node of desired) {
    if (cursor && node === cursor) cursor = cursor.nextElementSibling;
    else container.insertBefore(node, cursor);
  }
}

const coingeckoCreditHtml = () => html`<p class="metagent-data-credit" data-patch-key="cg-credit">Powered by <a href="${COINGECKO_CREDIT_URL}" target="_blank" rel="noopener noreferrer">CoinGecko API</a></p>`;

export function renderNoPools(mint, symbol, name, otherChain) {
  const content = $("metagent-content");
  if (!content) return;
  const tokenMint = otherChain ? "" : (mint || state.currentTokenMint || state.currentMint || "");
  const tokenSymbol = otherChain ? "" : (symbol || state.currentTokenSymbol || "");
  const tokenName = otherChain ? "" : (name || state.currentTokenName || "");
  const rugCheck = tokenMint ? (state.cachedRugCheck || null) : null;
  const marketCap = tokenMint ? (state.cachedMarketCap || null) : null;

  const view = tokenMint
    ? html`
      <div class="metagent-no-pools-view">
        ${renderTokenBarHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen: !!state.isRugDrawerOpen, marketCap })}
        ${renderTokenRugBannerHtml(rugCheck)}
        ${missingPoolCardHtml(tokenMint, tokenSymbol, tokenName)}
        ${marketCap && state.cachedCoingeckoData ? coingeckoCreditHtml() : ""}
      </div>`
    : html`
      <div class="metagent-empty">
        <div class="metagent-empty-icon">${iconHtml("emptyCircle", { size: 26 })}</div>
        <p class="metagent-empty-title">${otherChain ? `${otherChain.toUpperCase()} Token Detected` : "No Token Detected"}</p>
        <p class="metagent-empty-sub">${otherChain ? "No Meteora pool: Meteora only supports Solana" : "Navigate to a token or screener page"}</p>
        ${otherChain ? "" : html`<a class="metagent-action-btn" href="https://app.meteora.ag" target="_blank" rel="noopener noreferrer">Explore Meteora ↗</a>`}
      </div>`;

  syncFilterDot();
  const markup = String(view);
  if (content._metagentHtml === markup) { showLoading(false); return; }
  setHtml(content, view);
  content._metagentHtml = markup;
  showLoading(false);
  if (tokenMint) {
    bindNotifyCard(content, tokenMint, tokenSymbol, tokenName);
    bindTokenBarEvents(tokenMint, () => renderNoPools(mint, symbol, name, otherChain));
  }
}

export function renderPoolsView() {
  const content = $("metagent-content");
  if (!content) return;
  const cachedAllPools = visiblePools();
  if (cachedAllPools.length === 0) {
    renderNoPools(state.currentTokenMint || state.currentMint, state.currentTokenSymbol, state.currentTokenName);
    return;
  }
  const resolvedMint = state.currentTokenMint || cachedAllPools[0]?._tokenMint || state.currentMint;
  const tokenSymbol = state.currentTokenSymbol || cachedAllPools[0]?.baseToken?.symbol || "";
  const notifyTargets = notifyTargetsFor(cachedAllPools);
  const totalCount = cachedAllPools.length;
  const displayPools = getFilteredAndSortedPools().slice(0, state.filterState.topN);
  syncFilterDot();

  const rugCheck = state.cachedRugCheck || null;
  const isRugDrawerOpen = !!state.isRugDrawerOpen;
  const isGated = isRugGateBlocking();
  /** @type {Array<[string, any]>} */
  const blocks = [
    ["token-bar", renderTokenBarOnlyHtml({ tokenMint: resolvedMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap: state.cachedMarketCap || null, poolCount: totalCount })],
  ];
  if (isRugDrawerOpen && rugCheck) blocks.push(["rug-drawer", renderRugDrawerHtml(rugCheck)]);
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
        </div>`]);
    } else {
      displayPools.forEach((pool, i) => blocks.push([`pool:${pool.address}`, poolCardHtml(pool, i === 0)]));
    }
    if (notifyTargets.length === 1 && resolvedMint) {
      blocks.push(["missing-bar", missingPoolBarHtml(resolvedMint, tokenSymbol, state.currentTokenName || "", notifyTargets[0])]);
    }
  }
  if (state.cachedCoingeckoData) blocks.push(["cg-credit", coingeckoCreditHtml()]);

  const scrollTop = content.scrollTop;
  const signature = blocks.map(([, s]) => String(s)).join("");
  if (content._metagentHtml === signature) { showLoading(false); return; }
  patchBlocks(content, blocks);
  content._metagentHtml = signature;
  showLoading(false);
  if (content.scrollTop !== scrollTop) content.scrollTop = scrollTop;

  if (!isGated && notifyTargets.length === 1 && resolvedMint) bindNotifyCard(content, resolvedMint, tokenSymbol, state.currentTokenName || "");
  bindTokenBarEvents(resolvedMint, () => renderPoolsView());
  onClickOnce($("metagent-rug-bypass"), () => {
    state.rugGateDismissedMint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint;
    renderPoolsView();
  });
  onClickOnce($("metagent-rug-relock"), () => { state.rugGateDismissedMint = null; renderPoolsView(); });
  onClickOnce($("metagent-clear-filters"), () => { resetFilterState(); renderPoolsView(); });
}

/** @param {any} err @param {{ onRetry?: (() => void) | null }} [opts] */
export function renderError(err, { onRetry = null } = {}) {
  const content = $("metagent-content");
  if (!content) return;
  const view = html`
    <div class="metagent-empty">
      <p class="metagent-empty-title metagent-empty-title-error">Error</p>
      <p class="metagent-empty-sub">${err}</p>
      <button class="metagent-action-btn" id="metagent-retry">Retry Scan</button>
    </div>`;
  const markup = String(view);
  if (content._metagentHtml === markup) { showLoading(false); return; }
  setHtml(content, view);
  content._metagentHtml = markup;
  showLoading(false);
  if (onRetry) $("metagent-retry")?.addEventListener("click", onRetry);
}
