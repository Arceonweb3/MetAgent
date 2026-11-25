/* ──────────────────────────────────────────────────────────────
   MetAgent — Wallet view: unified frame, summary, position list
   & pager markup for Solana (Meteora) and EVM (Delta Liquidity).
   Pure html`` template builders reading the shared WalletView /
   WalletPosition model, consumed by src/cards/wallet.js.
   ────────────────────────────────────────────────────────────── */

import { WALLET_LP_PER_PAGE } from "../../shared/protocol.js";
import { CHAINS, EVM_CHAIN_SLUGS, getChain, isChainEnabled, explorerAddressUrl } from "../../shared/chains.js";
import { CHAIN_LOG_WINDOW_LABELS, filterEvmWalletPositions, solanaCoverageNote } from "../../shared/wallet-model.js";
import { html } from "../../config.js";
import { formatFeeRate, truncateAddr } from "../../formatters.js";
import { iconHtml } from "../../ui/icons.js";
import {
  RANGES, STATUSES, UNITS, HINT, EXPLORER_NAMES,
  money, signed, signedPct, pnlClass, inUnit, pctInUnit,
  formatMoneyValue, formatTokenQty, formatDuration, ago,
  isFiltered, rangeShort, countingText, walletPageNumbers, evmPageNumbers,
} from "./format.js";
import { strategyHtml, rangeHtml, chartHtml } from "./bins.js";

function statusOf(p) {
  if (p.status === "closed") {
    if (p.eventKind === "fees") return { key: "in", text: "Claimed fees" };
    if (p.eventKind === "decreased") return { key: "closed", text: "Decreased" };
    return { key: "closed", text: "Closed" };
  }
  if (p.inRange === true) return { key: "in", text: "In range" };
  if (p.inRange === false) return { key: "out", text: "Out of range" };
  return { key: "open", text: "Open" };
}

function typeBadgeOf(p) {
  if (p.type === "DLMM") return { cls: "metagent-badge-dlmm", text: "DLMM" };
  if (p.type === "DAMM v2") return { cls: "metagent-badge-damm-v2", text: "DAMM v2" };
  if (p.type === "Uniswap V4" || p.version === "v4") return { cls: "metagent-badge-v4", text: "Uni V4" };
  return { cls: "metagent-badge-v3", text: "Uni V3" };
}

function factsText(p, unit) {
  if (p.venue === "delta") {
    const feePct = p.range?.feeTierPct ?? p.feeTierPct;
    const feeTxt = feePct != null ? formatFeeRate(feePct, { allowZero: true }) : null;
    const baseSym = p.tokens?.base?.symbol || p.baseSymbol || "?";
    const quoteSym = p.tokens?.quote?.symbol || p.quoteSymbol || "?";
    const baseAmt = p.tokens?.base?.amount ?? p.baseAmount ?? 0;
    const quoteAmt = p.tokens?.quote?.amount ?? p.quoteAmount ?? 0;

    if (p.status === "closed") {
      const wParts = [];
      if (baseAmt > 0) wParts.push(`${formatTokenQty(baseAmt)} ${baseSym}`);
      if (quoteAmt > 0) wParts.push(`${formatTokenQty(quoteAmt)} ${quoteSym}`);
      const feeBase = p.value?.feeBase ?? p.feeBase ?? 0;
      const feeQuote = p.value?.feeQuote ?? p.feeQuote ?? 0;
      const fParts = [];
      if (feeBase > 0) fParts.push(`${formatTokenQty(feeBase)} ${baseSym}`);
      if (feeQuote > 0) fParts.push(`${formatTokenQty(feeQuote)} ${quoteSym}`);
      return [
        wParts.length ? `Out ${wParts.join(" + ")}` : null,
        fParts.length ? `Fees ${fParts.join(" + ")}` : null,
        feeTxt,
      ].filter(Boolean).join(" · ") || "LadderManager event";
    }

    const qtyParts = [];
    if (baseAmt > 0) qtyParts.push(`${formatTokenQty(baseAmt)} ${baseSym}`);
    if (quoteAmt > 0) qtyParts.push(`${formatTokenQty(quoteAmt)} ${quoteSym}`);
    const rungs = p.range?.rungCount || p.rungCount || 1;
    const source = p.range?.source || p.source;
    return [
      qtyParts.join(" + ") || "Fees / dust only",
      feeTxt,
      rungs > 1 ? `${rungs} ${source === "ladder" ? "rungs" : "pos"}` : null,
    ].filter(Boolean).join(" · ");
  }

  const closed = p.status === "closed";
  const size = closed
    ? `In ${money(inUnit(p, "deposit", unit), unit)} → out ${money(inUnit(p, "withdraw", unit), unit)}`
    : `In ${money(inUnit(p, "deposit", unit), unit)} → now ${money(inUnit(p, "value", unit), unit)}`;
  const pool = p.type === "DLMM"
    ? `bin ${p.binStep ?? "—"} · ${p.baseFeePct != null ? `${Number(p.baseFeePct.toFixed(4))}%` : "—"}`
    : "";
  return [size, `Fees ${money(inUnit(p, "fees", unit), unit)}`, pool].filter(Boolean).join(" · ");
}

function footLeftHtml(p) {
  if (p.venue === "delta") {
    // EVM rows are dated from the block their open or close event sits in, when that block's
    // timestamp was resolvable. Without one they keep the plain "what this is" caption.
    if (p.status === "closed") {
      const chainInfo = getChain(p.chain);
      const when = p.closedAt != null
        ? `Closed ${ago(p.closedAt)}${p.holdSec != null ? ` · held ${formatDuration(p.holdSec)}` : ""}`
        : "Recent log";
      if (chainInfo && p.txHash) {
        const txUrl = `${chainInfo.explorer}/tx/${encodeURIComponent(p.txHash)}`;
        return html`<span class="metagent-wallet-time-ago">${when}</span>
          <a class="metagent-wallet-tx-link" href="${txUrl}" target="_blank" rel="noopener noreferrer" title="Open this transaction on ${chainInfo.name}">Tx ${truncateAddr(p.txHash)} ↗</a>`;
      }
      return html`<span class="metagent-wallet-time-ago">${when}</span>`;
    }
    const rungs = p.range?.rungCount || p.rungCount || 1;
    const source = p.range?.source || p.source;
    const caption = source === "ladder"
      ? `Delta Ladder · ${rungs} rung${rungs === 1 ? "" : "s"}`
      : (rungs > 1 ? `Direct LP · ${rungs} positions` : "Direct LP");
    const age = p.openedAt != null ? ` · ${formatDuration(Math.max(0, Date.now() / 1000 - p.openedAt))}` : "";
    return html`<span class="metagent-wallet-time-ago">${caption}${age}</span>`;
  }
  const text = p.status === "closed"
    ? `Closed ${ago(p.closedAt)} · held ${formatDuration(p.holdSec)}`
    : `Opened ${ago(p.openedAt ?? p.createdAt)}`;
  return html`<span class="metagent-wallet-time-ago">${text}</span>`;
}

function rowHtml(p, { strategy = null, unit = "usd", bins = null, showChainBadge = false, chainNativePrices = null }) {
  const status = statusOf(p);
  const badge = typeBadgeOf(p);
  const isDelta = p.venue === "delta";
  const pairName = p.tokens?.name || p.name || "? / ?";
  const chainInfo = showChainBadge ? getChain(p.chain) : null;

  let topValueHtml;
  let line2RightHtml = "";
  if (isDelta) {
    const valTxt = formatMoneyValue(p.value?.usd ?? p.valueUsd, { unit, chainSlug: p.chain, chainNativePrices });
    topValueHtml = html`<span class="metagent-wallet-pnl"><span class="metagent-sr-only">Value </span>${valTxt}</span>`;
    const feesUsd = p.value?.feesUsd ?? (p.status === "closed" ? p.feesUsd : p.unclaimedUsd);
    const hasFees = feesUsd != null && feesUsd >= (p.status === "closed" ? 0.0001 : 0.005);
    const feePct = p.range?.feeTierPct ?? p.feeTierPct;
    const feeTxt = feePct != null ? formatFeeRate(feePct, { allowZero: true }) : null;
    const rightTxt = hasFees
      ? `${formatMoneyValue(feesUsd, { unit, chainSlug: p.chain, chainNativePrices, signed: true })} fees`
      : (p.status === "open" && ((p.value?.unclaimedBase || 0) > 0 || (p.value?.unclaimedQuote || 0) > 0)
        ? "<$0.01 fees"
        : (feeTxt ? `${feeTxt} fee` : "PnL —"));
    line2RightHtml = rightTxt
      ? html`<span class="metagent-wallet-pct ${hasFees ? "metagent-green" : "metagent-wallet-muted-val"}">${rightTxt}</span>`
      : "";
  } else {
    const pnl = inUnit(p, "pnl", unit);
    const cls = pnlClass(pnl, unit);
    topValueHtml = html`<span class="metagent-wallet-pnl ${cls}"><span class="metagent-sr-only">PnL </span>${signed(pnl, unit)}</span>`;
    line2RightHtml = html`<span class="metagent-wallet-pct ${cls}">${signedPct(pctInUnit(p, unit))}</span>`;
  }

  const hideKey = isDelta
    ? (p.tokens?.base?.address || p.tokens?.base?.symbol || "")
    : (p.tokens?.base?.address || p.base?.mint || "");
  const hideLabel = p.tokens?.base?.symbol || p.base?.symbol || truncateAddr(hideKey);
  const openUrl = p.poolUrl || p.meteoraUrl || p.deltaUrl || "#";
  const venueLabel = isDelta ? "Delta" : "Meteora";
  const showRangeRow = !isDelta || p.status === "open";

  return html`
    <li class="metagent-wallet-row">
      <article class="metagent-wallet-card" aria-label="${`${pairName}, ${isDelta ? badge.text : p.type}`}">
        <div class="metagent-wallet-line metagent-wallet-line-top">
          ${chainInfo ? html`<span class="metagent-chain-badge is-${chainInfo.slug}">${chainInfo.shortName}</span>` : ""}
          <span class="metagent-wallet-pair">${pairName}</span>
          <span class="metagent-type-badge ${badge.cls}">${badge.text}</span>
          ${topValueHtml}
        </div>
        <div class="metagent-wallet-line">
          <span class="metagent-wallet-status metagent-wallet-status-${status.key}">${status.text}</span>
          ${strategyHtml(p, strategy)}
          ${line2RightHtml}
        </div>
        ${showRangeRow ? html`<div class="metagent-wallet-line metagent-wallet-range">${rangeHtml(p, strategy)}</div>` : ""}
        ${p.status === "open" ? html`<div class="metagent-wallet-line metagent-wallet-chart">${chartHtml(p, strategy, bins)}</div>` : ""}
        <div class="metagent-wallet-line metagent-wallet-facts">${factsText(p, unit)}</div>
        <div class="metagent-wallet-line metagent-wallet-foot">
          ${footLeftHtml(p)}
          ${hideKey ? html`<button type="button" class="metagent-wallet-btn metagent-wallet-row-hide" data-hide="${hideKey}" data-label="${hideLabel}" aria-label="Hide ${hideLabel} positions">Hide</button>` : ""}
          <a class="metagent-wallet-btn metagent-wallet-open" href="${openUrl}" target="_blank" rel="noopener noreferrer" aria-label="Open ${pairName} on ${venueLabel}">${venueLabel} ↗</a>
        </div>
      </article>
    </li>
  `;
}

const skeletonRows = () => Array.from({ length: WALLET_LP_PER_PAGE }, () => html`
  <li class="metagent-wallet-row metagent-wallet-row-skel" aria-hidden="true">
    <span class="metagent-skel metagent-wallet-skel-top"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
  </li>
`);

const stat = (label, value, cls = "", sub = "") => html`
  <div class="metagent-wallet-stat">
    <span class="metagent-wallet-stat-label">${label}</span>
    <span class="metagent-wallet-stat-value ${cls}">${value}</span>
    <span class="metagent-wallet-stat-sub">${sub || " "}</span>
  </div>
`;

// Computes filtered EVM list + dust count once per paint
export function evmFilteredState(v) {
  const tab = v.filter.status === "closed" ? "closed" : "open";
  const raw = tab === "closed" ? (v.data?.recentClosed || []) : (v.data?.positions || []);
  const withoutDust = filterEvmWalletPositions(raw, v.filter, { status: tab, hideDust: false, hiddenTokens: v.filter.hide || [] });
  const filtered = filterEvmWalletPositions(raw, v.filter, { status: tab, hideDust: !!v.filter.hideDust, hiddenTokens: v.filter.hide || [] });
  const dustHidden = v.filter.hideDust ? Math.max(0, withoutDust.length - filtered.length) : 0;
  return { tab, raw, filtered, dustHidden };
}

function evmSummaryHtml(v) {
  const { tab, filtered } = evmFilteredState(v);
  const singleChain = v.chain && v.chain !== "all" ? v.chain : null;
  const chainInfo = singleChain ? getChain(singleChain) : null;
  const chainNativePrices = v.data?.chainNativePrices || null;
  const summaryMoney = (usd, isSigned = false) =>
    formatMoneyValue(usd, { unit: singleChain ? v.unit : "usd", chainSlug: singleChain, chainNativePrices, signed: isSigned });
  const loading = v.loading && !v.data;

  if (tab === "open") {
    const filteredUsd = filtered.some((p) => (p.value?.usd ?? p.valueUsd) != null)
      ? filtered.reduce((sum, p) => sum + (p.value?.usd ?? p.valueUsd ?? 0), 0)
      : null;
    const filteredFees = filtered.some((p) => (p.value?.feesUsd ?? p.unclaimedUsd) != null)
      ? filtered.reduce((sum, p) => sum + (p.value?.feesUsd ?? p.unclaimedUsd ?? 0), 0)
      : null;
    const filteredIn = filtered.filter((p) => p.inRange).length;
    const outCount = filtered.length - filteredIn;
    const scannedCount = v.data?.chainsScanned?.length || EVM_CHAIN_SLUGS.length;
    const scopeLabel = chainInfo ? chainInfo.name : `${scannedCount} chains`;
    return html`
      ${stat("Unrealized", "—", "", "PnL unavailable")}
      ${stat("Value now", loading ? "…" : summaryMoney(filteredUsd), "", `${filtered.length} open · fees ${filteredFees != null ? summaryMoney(filteredFees) : "—"}`)}
      ${stat("In range", loading ? "…" : (filtered.length ? `${filteredIn}/${filtered.length}` : "—"), outCount > 0 ? "metagent-wallet-warn" : "", outCount > 0 ? `${outCount} out of range` : scopeLabel)}
    `;
  }

  const withdrawnUsd = filtered.some((p) => (p.value?.withdrawUsd ?? p.withdrawnUsd) != null)
    ? filtered.reduce((sum, p) => sum + (p.value?.withdrawUsd ?? p.withdrawnUsd ?? 0), 0)
    : null;
  const feesUsd = filtered.some((p) => (p.value?.feesUsd ?? p.feesUsd) != null)
    ? filtered.reduce((sum, p) => sum + (p.value?.feesUsd ?? p.feesUsd ?? 0), 0)
    : null;
  const totalRungs = filtered.reduce((sum, p) => sum + (p.range?.rungCount || p.rungCount || 1), 0);
  const windowLbl = singleChain ? (CHAIN_LOG_WINDOW_LABELS[singleChain] || "recent") : "RPC window";
  return html`
    ${stat("Realized", "—", "", withdrawnUsd != null ? `out ${summaryMoney(withdrawnUsd)}` : "PnL unavailable")}
    ${stat("Fees earned", loading ? "…" : (feesUsd != null ? summaryMoney(feesUsd, true) : "—"), feesUsd && feesUsd > 0 ? "metagent-green" : "", `claimed · ${windowLbl}`)}
    ${stat("Positions", loading ? "…" : String(filtered.length), "", `${totalRungs} rung${totalRungs === 1 ? "" : "s"}`)}
  `;
}

export function summaryHtml(v) {
  if (v.chainKind === "evm") return evmSummaryHtml(v);
  const s = v.summary;
  const f = v.filter;
  const unit = v.unit;
  const stopped = v.summaryStopped;
  if (!s) return html`${[0, 1, 2].map(() => stat("…", "—"))}`;
  const count = (n) => (n == null ? "—" : n.toLocaleString("en-US"));
  const pnl = inUnit(s, "pnl", unit);
  const deposit = inUnit(s, "deposit", unit);
  const scope = f.range === "all" ? "all time" : rangeShort(f);
  // Sums so far while the rest of the range is read (counting); the APIs' totals are exact at once
  const counting = !s.complete;
  const countSub = countingText(s, stopped);
  // Fees and deposits of the last 365 days only (feesPartial) make no PnL % with an all-time PnL
  const pct = !counting && !s.feesPartial && pnl != null && deposit > 0 ? signedPct((pnl / deposit) * 100) : "";
  const pnlSub = counting && !s.exact ? countSub : [pct, scope].filter(Boolean).join(" · ");
  const fees = inUnit(s, "fees", unit);
  // A SOL sum is unknown when a position in it lacks SOL amounts (DAMM v2 rows without them)
  const noSol = (val) => unit === "sol" && val == null && s.count > 0;
  if (s.status === "open") {
    const value = inUnit(s, "value", unit);
    return html`
      ${stat("Unrealized", signed(pnl, unit), pnlClass(pnl, unit), pnlSub)}
      ${stat("Value now", money(value, unit), "", noSol(value) ? "no SOL data for DAMM v2" : `${count(s.count)} open · fees ${money(fees, unit)}`)}
      ${stat("In range", s.rangeKnown ? `${s.inRange}/${s.rangeKnown}` : "—", s.rangeKnown && s.inRange < s.rangeKnown ? "metagent-wallet-warn" : "", s.count > s.rangeKnown ? `${s.count - s.rangeKnown} without range data` : "DLMM positions")}
    `;
  }
  const wins = unit === "sol" ? s.winsSol : s.winsUsd;
  // While counting: the fees read so far, growing
  const feesSub = counting ? countSub : noSol(fees) ? "no SOL data for DAMM v2" : s.feesPartial ? "last 12 months" : "trading fees";
  // Wins need every position read; the unfiltered totals don't read them (wins: null)
  const winsSub = !s.count ? "" : wins == null ? scope : `${count(wins)} won in ${unit.toUpperCase()}`;
  return html`
    ${stat("Realized", signed(pnl, unit), pnlClass(pnl, unit), pnlSub)}
    ${stat("Fees earned", noSol(fees) && counting ? "…" : money(fees, unit), "", feesSub)}
    ${stat("Positions", count(s.count), "", counting && !s.exact ? countSub : winsSub)}
  `;
}

function emptyHtml(title, sub, button) {
  return html`
    <li class="metagent-wallet-empty">
      ${title ? html`<p class="metagent-wallet-empty-title">${title}</p>` : ""}
      ${sub ? html`<p class="metagent-wallet-empty-sub">${sub}</p>` : ""}
      ${button || ""}
    </li>
  `;
}

// How many pages have positions: the last page once a reply knows it, else the most any reply has seen
function pagesWithPositions(v) {
  const replies = Object.values(v.pages);
  const last = replies.find((r) => r?.lastPage != null)?.lastPage;
  return last ?? Math.max(v.page, ...replies.map((r) => r?.pagesKnown || 1));
}

// The footer is always there: while nothing is known yet (first load, a new filter) or the history
// has one page, it shows just the current page between the disabled steps
export function pagerHtml(v) {
  if (v.chainKind === "evm") {
    const { filtered } = evmFilteredState(v);
    const totalPages = Math.max(1, Math.ceil(filtered.length / WALLET_LP_PER_PAGE));
    const page = Math.max(1, Math.min(v.page || 1, totalPages));
    const disabledAll = !!(v.loading && !v.data) || !!(v.error && !v.data);
    const nums = disabledAll ? [1] : evmPageNumbers(page, totalPages);
    const numbers = nums.map((n) => (n == null
      ? html`<span class="metagent-wallet-page-gap" aria-hidden="true">…</span>`
      : html`<button type="button" class="metagent-wallet-page${n === page ? " is-current" : ""}" data-page="${n}" ${disabledAll ? html`disabled` : ""} aria-label="Page ${n}" ${n === page ? html`aria-current="page"` : ""}>${n}</button>`));
    return html`
      <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${page - 1}" ${disabledAll || page <= 1 ? html`disabled` : ""} aria-label="Previous page">‹ Prev</button>
      <span class="metagent-wallet-pages">${numbers}</span>
      <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${page + 1}" ${disabledAll || page >= totalPages ? html`disabled` : ""} aria-label="Next page">Next ›</button>
    `;
  }

  const current = v.pages[v.page];
  const known = Object.keys(v.pages).length ? walletPageNumbers(v.page, pagesWithPositions(v)) : [];
  const numbers = (known.length ? known : [v.page]).map((n) => (n == null
    ? html`<span class="metagent-wallet-page-gap" aria-hidden="true">…</span>`
    : html`<button type="button" class="metagent-wallet-page${n === v.page ? " is-current" : ""}" data-page="${n}" aria-label="Page ${n}" ${n === v.page ? html`aria-current="page"` : ""}>${n}</button>`));
  const canOlder = !v.loading && !!current?.hasMore;
  return html`
    <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${v.page - 1}" ${v.page <= 1 || v.loading ? html`disabled` : ""} aria-label="Newer positions">‹ Newer</button>
    <span class="metagent-wallet-pages">${numbers}</span>
    <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${v.page + 1}" ${canOlder ? "" : html`disabled`} aria-label="Older positions">Older ›</button>
  `;
}

export function progressText(v) {
  if (v.chainKind === "evm") {
    const chainInfo = v.chain && v.chain !== "all" ? getChain(v.chain) : null;
    const scopeName = chainInfo ? chainInfo.name : "enabled EVM chains";
    return `Scanning V3, V4 & Delta Ladders on ${scopeName}…`;
  }
  if (v.pages[v.page]) return "Reading older positions…"; // a page cut short, asked for again
  if (!v.progress?.total) return "Loading positions…";
  return `Reading open pools ${v.progress.done} / ${v.progress.total}…`;
}

const keepSearchingButton = () => html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-more">Keep searching</button>`;

function evmListHtml(v, enabledChains) {
  const { tab, filtered } = evmFilteredState(v);
  if (v.loading && !v.data) {
    return html`<li class="metagent-wallet-progress" id="metagent-wallet-progress" role="status">${progressText(v)}</li>${skeletonRows()}`;
  }
  if (v.error && !v.data) {
    return emptyHtml("Couldn't load LP positions", v.error, html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-retry">Retry</button>`);
  }
  if (!filtered.length) {
    const singleChain = v.chain && v.chain !== "all" ? v.chain : null;
    const chainInfo = singleChain ? getChain(singleChain) : null;
    const enabledEvmCount = EVM_CHAIN_SLUGS.filter((slug) => isChainEnabled(slug, enabledChains)).length;
    const hasFilter = isFiltered(v.filter, "evm");
    const title = hasFilter
      ? `No ${tab === "closed" ? "closed positions" : "open positions"} match these filters`
      : (tab === "closed" ? "No recent closed ladders in RPC window" : "No open Delta / Uniswap LP positions");
    const sub = hasFilter
      ? "Try clearing your search, dust toggle, or hidden tokens."
      : (tab === "closed"
        ? (v.coverage?.text || "Closed events track Delta LadderManager closes & fee claims in public RPC log windows.")
        : (singleChain
          ? `No active positions on ${chainInfo?.name || singleChain}.${enabledEvmCount > 1 ? " Try switching to All chains above." : ""}`
          : "No active Uniswap V3/V4 or Delta Ladder positions found across enabled EVM chains."));
    const btn = hasFilter
      ? html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-clear-empty">Clear filters</button>`
      : (singleChain && enabledEvmCount > 1
        ? html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-scan-all">Scan all chains</button>`
        : "");
    return emptyHtml(title, sub, btn);
  }
  const totalPages = Math.max(1, Math.ceil(filtered.length / WALLET_LP_PER_PAGE));
  const page = Math.max(1, Math.min(v.page || 1, totalPages));
  const start = (page - 1) * WALLET_LP_PER_PAGE;
  const slice = filtered.slice(start, start + WALLET_LP_PER_PAGE);
  const showChainBadge = !v.chain || v.chain === "all";
  const chainNativePrices = v.data?.chainNativePrices || null;
  return html`${slice.map((p) => rowHtml(p, { unit: v.unit, showChainBadge, chainNativePrices }))}`;
}

export function listHtml(v, enabledChains = null) {
  if (v.chainKind === "evm") return evmListHtml(v, enabledChains);
  const reply = v.pages[v.page];
  const unit = v.unit;
  if (v.error && !reply) {
    return emptyHtml("Couldn't load the LP history", v.error, html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-retry">Retry</button>`);
  }
  const progress = () => html`<li class="metagent-wallet-progress" id="metagent-wallet-progress" role="status">${progressText(v)}</li>`;
  if (!reply) return html`${progress()}${skeletonRows()}`;
  const rows = () => reply.positions.map((p) => rowHtml(p, { strategy: v.strategies[p.address], unit, bins: v.bins[p.address] }));
  // Cut short (settled: false): the rows found so far may still change, and none found isn't "none"
  if (!reply.settled) {
    if (v.loading) return reply.positions.length ? html`${rows()}${progress()}` : html`${progress()}${skeletonRows()}`;
    if (!reply.positions.length) return emptyHtml("Still searching", "This wallet has a long history and this page isn't complete yet.", keepSearchingButton());
    // Right under the rows: the notes below the list are out of sight when a page has few rows
    return html`${rows()}${emptyHtml("", "Stopped reading older history: this page may be missing positions, or show some that belong on a later page.", keepSearchingButton())}`;
  }
  if (!reply.positions.length) {
    if (v.page > 1) return emptyHtml("No older positions", "");
    const which = v.filter.status === "open" ? "open" : "closed";
    if (isFiltered(v.filter, "sol")) {
      return emptyHtml(`No ${which} positions match these filters`, `A ticker or token CA matches the base token only, never the quote (SOL, USDC…). A pool address matches that pool.${v.filter.hide?.length ? " Hidden tokens are left out." : ""}`,
        html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-clear-empty">Clear filters</button>`);
    }
    return emptyHtml(`No ${which} Meteora LP positions`, which === "open" ? "This wallet has no open DLMM or DAMM v2 positions." : "No closed DLMM or DAMM v2 positions in the last 12 months.");
  }
  return rows();
}

export function noteHtml(v) {
  if (v.chainKind === "evm") {
    if (!v.data && !v.error) return html``;
    const notes = [];
    if (v.error && v.data) notes.push({ text: v.error, info: false });
    if (v.filter.status === "closed") {
      const cov = v.coverage?.text || v.data?.coverage?.text;
      if (cov) notes.push({ text: cov, info: true });
    } else if (v.data) {
      notes.push({
        text: v.data.partialLogs
          ? "Direct V3: all-time · V4 & Ladders: recent blocks · Live unclaimed fees via on-chain Multicall3."
          : "On-chain via public EVM RPC + Multicall3 (includes live unclaimed V3/V4 fees).",
        info: true,
      });
    }
    return html`${notes.map((n) => html`<p class="metagent-wallet-note${n.info ? " is-info" : ""}">${n.text}</p>`)}`;
  }

  const reply = v.pages[v.page];
  /** @type {Array<{ text: string, info: boolean }>} */
  const notes = [];
  if (v.filter.status === "closed" && reply) {
    const cov = v.coverage?.text || reply.coverage?.text || solanaCoverageNote().text;
    notes.push({ text: cov, info: true });
  }
  if (v.error && reply) notes.push({ text: v.error, info: false });
  if (reply?.failed?.length) notes.push({ text: `${reply.failed.join(" and ")} data didn't load, so positions may be missing.`, info: false });
  if (reply?.scanCapped) notes.push({ text: "This wallet has more pools and positions than MetAgent reads (the newest 250 closed and 200 open DLMM pools, 500 DAMM v2 positions each), so some may be missing.", info: false });
  if (v.unit === "sol" && reply?.positions?.some((p) => p.type === "DAMM v2" && p.depositSol == null)) notes.push({ text: "Some DAMM v2 positions come without SOL amounts: those show “—”.", info: false });
  if (v.summaryStopped) notes.push({ text: "The summary stopped counting before the end of this range (Meteora's data API limits how fast it can be read): its numbers are those read so far. Refresh to count again.", info: false });
  return html`${notes.map((n) => html`<p class="metagent-wallet-note${n.info ? " is-info" : ""}">${n.text}</p>`)}`;
}

const segHtml = (label, buttons, { id = "", hidden = false } = {}) => html`
  <div class="metagent-wallet-seg" ${id ? html`id="${id}"` : ""} role="group" aria-label="${label}" ${hidden ? html`hidden` : ""}>${buttons}</div>
`;
const statusSeg = () => segHtml("Position status", STATUSES.map(([value, text]) => html`<button type="button" class="metagent-wallet-seg-btn" data-status="${value}" aria-pressed="false">${text}</button>`));
const unitSeg = (isEvm, chainSlug) => {
  const items = isEvm
    ? [["usd", "USD"], ["native", (chainSlug && chainSlug !== "all" ? getChain(chainSlug)?.nativeSymbol : null) || "NAT"]]
    : UNITS;
  return segHtml("Amounts in", items.map(([value, text]) => html`<button type="button" class="metagent-wallet-seg-btn" data-unit="${value}" aria-pressed="false">${text}</button>`), { id: "metagent-wallet-unit-seg" });
};

export function explorerForWallet(chainKind, chainSlug, enabledChains) {
  if (chainKind !== "evm") {
    return { chain: "solana", name: EXPLORER_NAMES.solana };
  }
  const single = chainSlug && chainSlug !== "all" ? chainSlug : null;
  const firstEnabled = EVM_CHAIN_SLUGS.find((slug) => isChainEnabled(slug, enabledChains)) || "robinhood";
  const expChain = single || firstEnabled;
  return { chain: expChain, name: EXPLORER_NAMES[expChain] || "Explorer" };
}

export function frameHtml(wallet, { chainKind = "sol", chain = "solana", enabledChains = null } = {}) {
  const isEvm = chainKind === "evm";
  const exp = explorerForWallet(chainKind, chain, enabledChains);
  const expHref = explorerAddressUrl(exp.chain, wallet);
  const evmChains = isEvm ? EVM_CHAIN_SLUGS.filter((slug) => isChainEnabled(slug, enabledChains)) : [];
  const chainTabs = isEvm
    ? [
      ...(evmChains.length > 1 ? [{ id: "all", label: "All" }] : []),
      ...evmChains.map((slug) => ({ id: slug, label: CHAINS[slug].shortName })),
    ]
    : [];

  return html`
    <section class="metagent-wallet" aria-label="Wallet LP history">
      <div class="metagent-wallet-head">
        <span class="metagent-wallet-kicker">LP history</span>
        <button type="button" class="metagent-wallet-addr" id="metagent-wallet-copy" aria-label="Copy wallet address">
          <span class="metagent-wallet-addr-text">${truncateAddr(wallet)}</span>${iconHtml("copy", { size: 10 })}
        </button>
        <a class="metagent-wallet-btn metagent-wallet-ext" id="metagent-wallet-explorer" href="${expHref}" target="_blank" rel="noopener noreferrer" aria-label="Open the wallet on ${exp.name}">${exp.name} ↗</a>
        <button type="button" class="metagent-btn-icon metagent-wallet-refresh" id="metagent-wallet-refresh" aria-label="Refresh LP history">
          ${iconHtml("refresh", { size: 11 })}
        </button>
      </div>
      <div class="metagent-wallet-summary" id="metagent-wallet-summary" aria-live="polite"></div>
      <div class="metagent-wallet-filters" id="metagent-wallet-filters" role="search" aria-label="Filter positions">
        <input class="metagent-wallet-input metagent-wallet-search" id="metagent-wallet-token" type="search" maxlength="${isEvm ? "66" : "45"}"
          placeholder="${isEvm ? "Ticker, token, shape or pool CA" : "Ticker, token or pool CA"}"
          aria-label="${isEvm ? "Search by ticker, strategy shape, token or pool address" : "Search by ticker, token contract address or pool address"}"
          autocomplete="off" spellcheck="false">
        <div class="metagent-wallet-filter-row">
          ${statusSeg()}
          ${unitSeg(isEvm, chain)}
          <div class="metagent-wallet-hide-wrap">
            <button type="button" class="metagent-wallet-btn metagent-wallet-hide-btn" id="metagent-wallet-hide-btn"
              aria-expanded="false" aria-controls="metagent-wallet-hide-panel">
              <span id="metagent-wallet-hide-count">Hidden · 0</span><span aria-hidden="true">▾</span>
            </button>
            <div class="metagent-wallet-hide-panel" id="metagent-wallet-hide-panel" role="group" aria-label="Hidden positions" hidden>
              <label class="metagent-wallet-empty-toggle">
                <input type="checkbox" id="metagent-wallet-hide-empty" ${isEvm ? "" : html`checked`}>
                <span>${isEvm ? "Hide dust (<$1)" : "Hide empty positions"} <span class="metagent-wallet-empty-count" id="metagent-wallet-empty-count"></span></span>
              </label>
              <input class="metagent-wallet-input" id="metagent-wallet-hide" type="text" maxlength="${isEvm ? "66" : "45"}"
                placeholder="Hide ticker or CA, then Enter" aria-label="Hide a token: ticker, token contract address or pool address, then Enter"
                autocomplete="off" spellcheck="false">
              <ul class="metagent-wallet-hidden" id="metagent-wallet-hidden" aria-label="Hidden tokens"></ul>
              <p class="metagent-wallet-hidden-empty" id="metagent-wallet-hidden-empty">Nothing hidden. A card's Hide button adds its token here.</p>
              <button type="button" class="metagent-wallet-btn" id="metagent-wallet-unhide-all" hidden>Show all</button>
            </div>
          </div>
        </div>
        ${isEvm ? html`
          <div class="metagent-wallet-time" id="metagent-wallet-chains" role="group" aria-label="Chain">
            ${chainTabs.map((t) => html`<button type="button" class="metagent-wallet-chip" data-chain="${t.id}" aria-pressed="${String(chain === t.id)}">${t.label}</button>`)}
          </div>
          <div class="metagent-wallet-filter-row metagent-wallet-filter-segs">
            ${segHtml("Range status", [["all", "All"], ["in", "In"], ["out", "Out"]].map(([v, label]) => html`<button type="button" class="metagent-wallet-seg-btn" data-range-filter="${v}" aria-pressed="false">${label}</button>`), { id: "metagent-wallet-range-seg" })}
            ${segHtml("Event type", [["all", "All"], ["closed", "Closed"], ["fees", "Fees"]].map(([v, label]) => html`<button type="button" class="metagent-wallet-seg-btn" data-closed-kind="${v}" aria-pressed="false">${label}</button>`), { id: "metagent-wallet-closed-seg", hidden: true })}
            ${segHtml("Pool type", [["all", "All"], ["v4", "V4"], ["v3", "V3"], ["ladder", "Ladders"]].map(([v, label]) => html`<button type="button" class="metagent-wallet-seg-btn" data-kind="${v}" aria-pressed="false">${label}</button>`), { id: "metagent-wallet-kind-seg" })}
          </div>
        ` : html`
          <div class="metagent-wallet-time" role="group" aria-label="Time range">
            ${RANGES.map(([value, label, text]) => html`<button type="button" class="metagent-wallet-chip" data-range="${value}" aria-pressed="false" aria-label="${text ? `In ${text}` : "Any time"}">${label}</button>`)}
            <button type="button" class="metagent-wallet-chip metagent-wallet-chip-custom" data-range="custom" id="metagent-wallet-custom-btn" aria-pressed="false" aria-expanded="false" aria-controls="metagent-wallet-custom" aria-label="Custom date range">
              ${iconHtml("calendar", { size: 10 })}
              <span id="metagent-wallet-custom-label">Dates</span>
            </button>
          </div>
          <div class="metagent-wallet-custom" id="metagent-wallet-custom" hidden>
            <label class="metagent-wallet-date"><span>From</span><input class="metagent-wallet-input" id="metagent-wallet-from" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="10" placeholder="DD.MM.YYYY" aria-describedby="metagent-wallet-custom-hint"></label>
            <label class="metagent-wallet-date"><span>To</span><input class="metagent-wallet-input" id="metagent-wallet-to" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="10" placeholder="DD.MM.YYYY" aria-describedby="metagent-wallet-custom-hint"></label>
            <button type="button" class="metagent-wallet-apply" id="metagent-wallet-apply">Apply</button>
            <p class="metagent-wallet-custom-hint" id="metagent-wallet-custom-hint">${HINT}</p>
          </div>
        `}
      </div>
      <!-- tabindex -1: the focus waits here while a reload replaces the card it was on -->
      <ol class="metagent-wallet-list" id="metagent-wallet-list" aria-label="LP positions, newest first" tabindex="-1"></ol>
      <div class="metagent-wallet-notes" id="metagent-wallet-notes" aria-live="polite"></div>
      <!-- The footer: pinned to the bottom of the window (sticky), so it never moves with the rows -->
      <nav class="metagent-wallet-pager" id="metagent-wallet-pager" aria-label="LP history pages"></nav>
    </section>
  `;
}
