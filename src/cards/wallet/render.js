import { WALLET_LP_PER_PAGE } from "../../shared/protocol.js";
import { html } from "../../config.js";
import { truncateAddr, formatBaseFee } from "../../formatters.js";
import { iconHtml } from "../../ui/icons.js";
import {
  RANGES, STATUSES, UNITS, HINT,
  money, signed, signedPct, pnlClass, inUnit, pctInUnit,
  formatDuration, ago, isFiltered, rangeShort, joinList, countingText, walletPageNumbers,
} from "./format.js";
import { strategyHtml, rangeHtml, chartHtml } from "./bins.js";

function statusOf(p) {
  if (p.status === "closed") return { key: "closed", text: "Closed" };
  if (p.inRange === true) return { key: "in", text: "In range" };
  if (p.inRange === false) return { key: "out", text: "Out of range" };
  return { key: "open", text: "Open" };
}

function factsText(p, unit) {
  const closed = p.status === "closed";
  const size = `In ${money(inUnit(p, "deposit", unit), unit)} → ${closed ? `out ${money(inUnit(p, "withdraw", unit), unit)}` : `now ${money(inUnit(p, "value", unit), unit)}`}`;
  const pool = p.type === "DLMM" ? `bin ${p.binStep ?? "—"} · ${formatBaseFee(p.baseFeePct)}`
    : p.type === "DLMM Pro" ? `tick ${p.binStep ?? "—"} · ${formatBaseFee(p.baseFeePct)}` : "";
  return [size, `Fees ${money(inUnit(p, "fees", unit), unit)}`, pool].filter(Boolean).join(" · ");
}

const timeText = (p) => (p.status === "closed" ? `Closed ${ago(p.closedAt)} · held ${formatDuration(p.holdSec)}` : `Opened ${ago(p.createdAt)}`);

function rowHtml(p, strategy, unit, bins) {
  const status = statusOf(p), pnl = inUnit(p, "pnl", unit), cls = pnlClass(pnl, unit);
  const badgeSlug = p.type.toLowerCase().replace(/\s+/g, "-");
  return html`
    <li class="metagent-wallet-row">
      <article class="metagent-wallet-card" aria-label="${`${p.name}, ${p.type}`}">
        <div class="metagent-wallet-line metagent-wallet-line-top">
          <span class="metagent-wallet-pair">${p.name}</span>
          <span class="metagent-type-badge metagent-badge-${badgeSlug}">${p.type}</span>
          <span class="metagent-wallet-pnl ${cls}"><span class="metagent-sr-only">PnL </span>${signed(pnl, unit)}</span>
        </div>
        <div class="metagent-wallet-line">
          <span class="metagent-wallet-status metagent-wallet-status-${status.key}">${status.text}</span>
          ${strategyHtml(p, strategy)}
          <span class="metagent-wallet-pct ${cls}">${signedPct(pctInUnit(p, unit))}</span>
        </div>
        <div class="metagent-wallet-line metagent-wallet-range">${rangeHtml(p, strategy)}</div>
        ${p.status === "open" ? html`<div class="metagent-wallet-line metagent-wallet-chart">${chartHtml(p, strategy, bins)}</div>` : ""}
        <div class="metagent-wallet-line metagent-wallet-facts">${factsText(p, unit)}</div>
        <div class="metagent-wallet-line metagent-wallet-foot">
          <span class="metagent-wallet-time-ago">${timeText(p)}</span>
          ${p.base?.mint ? html`<button type="button" class="metagent-wallet-btn metagent-wallet-row-hide" data-hide="${p.base.mint}" data-label="${p.base.symbol}" aria-label="Hide ${p.base.symbol} positions">Hide</button>` : ""}
          <a class="metagent-wallet-btn metagent-wallet-open" href="${p.meteoraUrl}" target="_blank" rel="noopener noreferrer" aria-label="Open ${p.name} on Meteora">Meteora ↗</a>
        </div>
      </article>
    </li>`;
}

const skeletonRows = () => Array.from({ length: WALLET_LP_PER_PAGE }, () => html`
  <li class="metagent-wallet-row metagent-wallet-row-skel" aria-hidden="true">
    <span class="metagent-skel metagent-wallet-skel-top"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
  </li>`);

const stat = (label, value, cls = "", sub = "") => html`
  <div class="metagent-wallet-stat">
    <span class="metagent-wallet-stat-label">${label}</span>
    <span class="metagent-wallet-stat-value ${cls}">${value}</span>
    <span class="metagent-wallet-stat-sub">${sub || " "}</span>
  </div>`;

export function summaryHtml(s, f, unit, stopped = false) {
  if (!s) return html`${[0, 1, 2].map(() => stat("…", "—"))}`;
  const count = (n) => (n == null ? "—" : n.toLocaleString("en-US"));
  const pnl = inUnit(s, "pnl", unit), deposit = inUnit(s, "deposit", unit);
  const scope = f.range === "all" ? "all time" : rangeShort(f);
  const counting = !s.complete, countSub = countingText(s, stopped);
  const pct = !counting && !s.feesPartial && pnl != null && deposit > 0 ? signedPct((pnl / deposit) * 100) : "";
  const pnlSub = counting && !s.exact ? countSub : [pct, scope].filter(Boolean).join(" · ");
  const fees = inUnit(s, "fees", unit);
  const noSol = (v) => unit === "sol" && v == null && s.count > 0;
  if (s.status === "open") {
    const value = inUnit(s, "value", unit);
    return html`
      ${stat("Unrealized", signed(pnl, unit), pnlClass(pnl, unit), pnlSub)}
      ${stat("Value now", money(value, unit), "", noSol(value) ? "no SOL data for DAMM v2" : `${count(s.count)} open · fees ${money(fees, unit)}`)}
      ${stat("In range", s.rangeKnown ? `${s.inRange}/${s.rangeKnown}` : "—", s.rangeKnown && s.inRange < s.rangeKnown ? "metagent-wallet-warn" : "", s.count > s.rangeKnown ? `${s.count - s.rangeKnown} without range data` : "DLMM positions")}`;
  }
  const wins = unit === "sol" ? s.winsSol : s.winsUsd;
  const feesSub = counting ? countSub : noSol(fees) ? "no SOL data for DAMM v2" : s.feesPartial ? "last 12 months" : "trading fees";
  const winsSub = !s.count ? "" : wins == null ? scope : `${count(wins)} won in ${unit.toUpperCase()}`;
  return html`
    ${stat("Realized", signed(pnl, unit), pnlClass(pnl, unit), pnlSub)}
    ${stat("Fees earned", noSol(fees) && counting ? "…" : money(fees, unit), "", feesSub)}
    ${stat("Positions", count(s.count), "", counting && !s.exact ? countSub : winsSub)}`;
}

const emptyHtml = (title, sub, button) => html`
  <li class="metagent-wallet-empty">
    ${title ? html`<p class="metagent-wallet-empty-title">${title}</p>` : ""}
    ${sub ? html`<p class="metagent-wallet-empty-sub">${sub}</p>` : ""}
    ${button || ""}
  </li>`;

function pagesWithPositions(v) {
  const replies = Object.values(v.pages);
  return replies.find((r) => r?.lastPage != null)?.lastPage ?? Math.max(v.page, ...replies.map((r) => r?.pagesKnown || 1));
}

export function pagerHtml(v) {
  const current = v.pages[v.page];
  const known = Object.keys(v.pages).length ? walletPageNumbers(v.page, pagesWithPositions(v)) : [];
  const numbers = (known.length ? known : [v.page]).map((n) => (n == null
    ? html`<span class="metagent-wallet-page-gap" aria-hidden="true">…</span>`
    : html`<button type="button" class="metagent-wallet-page${n === v.page ? " is-current" : ""}" data-page="${n}" aria-label="Page ${n}" ${n === v.page ? html`aria-current="page"` : ""}>${n}</button>`));
  const canOlder = !v.loading && !!current?.hasMore;
  return html`
    <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${v.page - 1}" ${v.page <= 1 || v.loading ? html`disabled` : ""} aria-label="Newer positions">‹ Newer</button>
    <span class="metagent-wallet-pages">${numbers}</span>
    <button type="button" class="metagent-wallet-page metagent-wallet-page-step" data-page="${v.page + 1}" ${canOlder ? "" : html`disabled`} aria-label="Older positions">Older ›</button>`;
}

export function progressText(v) {
  if (v.pages[v.page]) return "Reading older positions…";
  return v.progress?.total ? `Reading open pools ${v.progress.done} / ${v.progress.total}…` : "Loading positions…";
}

const keepSearchingBtn = () => html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-more">Keep searching</button>`;

export function listHtml(v) {
  const reply = v.pages[v.page];
  if (v.error && !reply) return emptyHtml("Couldn't load the LP history", v.error, html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-retry">Retry</button>`);
  const progress = () => html`<li class="metagent-wallet-progress" id="metagent-wallet-progress" role="status">${progressText(v)}</li>`;
  if (!reply) return html`${progress()}${skeletonRows()}`;
  const rows = () => reply.positions.map((p) => rowHtml(p, v.strategies[p.address], v.unit, v.bins[p.address]));
  if (!reply.settled) {
    if (v.loading) return reply.positions.length ? html`${rows()}${progress()}` : html`${progress()}${skeletonRows()}`;
    return reply.positions.length
      ? html`${rows()}${emptyHtml("", "Stopped reading older history: this page may be missing positions, or show some that belong on a later page.", keepSearchingBtn())}`
      : emptyHtml("Still searching", "This wallet has a long history and this page isn't complete yet.", keepSearchingBtn());
  }
  if (!reply.positions.length) {
    if (v.page > 1) return emptyHtml("No older positions", "");
    const which = v.filter.status === "open" ? "open" : "closed";
    if (isFiltered(v.filter)) {
      return emptyHtml(`No ${which} positions match these filters`, `A ticker or token CA matches the base token only, never the quote (SOL, USDC…). A pool address matches that pool.${v.filter.hide?.length ? " Hidden tokens are left out." : ""}`,
        html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-clear-empty">Clear filters</button>`);
    }
    return emptyHtml(`No ${which} Meteora LP positions`, which === "open" ? "This wallet has no open DLMM, DLMM Pro, or DAMM v2 positions." : "No closed DLMM, DLMM Pro, or DAMM v2 positions in the last 12 months.");
  }
  return rows();
}

export function noteHtml(v) {
  const reply = v.pages[v.page], notes = [];
  if (v.error && reply) notes.push(v.error);
  if (reply?.failed?.length) notes.push(`${joinList(reply.failed)} data didn't load, so positions may be missing.`);
  if (reply?.scanCapped) notes.push("This wallet has more pools and positions than MetAgent's scan limit reads, so some may be missing.");
  if (v.unit === "sol" && reply?.positions?.some((p) => p.type === "DAMM v2" && p.depositSol == null)) notes.push("Some DAMM v2 positions come without SOL amounts: those show “—”.");
  if (v.summaryStopped) notes.push("The summary stopped counting before the end of this range (Meteora's data API limits how fast it can be read): its numbers are those read so far. Refresh to count again.");
  return html`${notes.map((n) => html`<p class="metagent-wallet-note">${n}</p>`)}`;
}

const segHtml = (label, attr, items) => html`
  <div class="metagent-wallet-seg" role="group" aria-label="${label}">
    ${items.map(([v, text]) => html`<button type="button" class="metagent-wallet-seg-btn" ${attr === "status" ? html`data-status="${v}"` : html`data-unit="${v}"`} aria-pressed="false">${text}</button>`)}
  </div>`;

export function frameHtml(wallet) {
  return html`
    <section class="metagent-wallet" aria-label="Wallet LP history">
      <div class="metagent-wallet-head">
        <span class="metagent-wallet-kicker">LP history</span>
        <button type="button" class="metagent-wallet-addr" id="metagent-wallet-copy" aria-label="Copy wallet address">
          <span class="metagent-wallet-addr-text">${truncateAddr(wallet)}</span>${iconHtml("copy", { size: 10 })}
        </button>
        <a class="metagent-wallet-btn metagent-wallet-ext" href="https://solscan.io/account/${wallet}" target="_blank" rel="noopener noreferrer" aria-label="Open the wallet on Solscan">Solscan ↗</a>
        <button type="button" class="metagent-btn-icon metagent-wallet-refresh" id="metagent-wallet-refresh" aria-label="Refresh LP history">
          ${iconHtml("refresh", { size: 11 })}
        </button>
      </div>
      <div class="metagent-wallet-summary" id="metagent-wallet-summary" aria-live="polite"></div>
      <div class="metagent-wallet-filters" id="metagent-wallet-filters" role="search" aria-label="Filter positions">
        <input class="metagent-wallet-input metagent-wallet-search" id="metagent-wallet-token" type="search" maxlength="45"
          placeholder="Ticker, token or pool CA" aria-label="Search by ticker, token contract address or pool address"
          autocomplete="off" spellcheck="false">
        <div class="metagent-wallet-filter-row">
          ${segHtml("Position status", "status", STATUSES)}
          ${segHtml("Amounts in", "unit", UNITS)}
          <div class="metagent-wallet-hide-wrap">
            <button type="button" class="metagent-wallet-btn metagent-wallet-hide-btn" id="metagent-wallet-hide-btn"
              aria-expanded="false" aria-controls="metagent-wallet-hide-panel">
              <span id="metagent-wallet-hide-count">Hidden · 0</span><span aria-hidden="true">▾</span>
            </button>
            <div class="metagent-wallet-hide-panel" id="metagent-wallet-hide-panel" role="group" aria-label="Hidden positions" hidden>
              <label class="metagent-wallet-empty-toggle">
                <input type="checkbox" id="metagent-wallet-hide-empty" checked>
                <span>Hide empty positions <span class="metagent-wallet-empty-count" id="metagent-wallet-empty-count"></span></span>
              </label>
              <input class="metagent-wallet-input" id="metagent-wallet-hide" type="text" maxlength="45"
                placeholder="Hide ticker or CA, then Enter" aria-label="Hide a token: ticker, token contract address or pool address, then Enter"
                autocomplete="off" spellcheck="false">
              <ul class="metagent-wallet-hidden" id="metagent-wallet-hidden" aria-label="Hidden tokens"></ul>
              <p class="metagent-wallet-hidden-empty" id="metagent-wallet-hidden-empty">Nothing hidden. A card's Hide button adds its token here.</p>
              <button type="button" class="metagent-wallet-btn" id="metagent-wallet-unhide-all" hidden>Show all</button>
            </div>
          </div>
        </div>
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
      </div>
      <ol class="metagent-wallet-list" id="metagent-wallet-list" aria-label="LP positions, newest first" tabindex="-1"></ol>
      <div class="metagent-wallet-notes" id="metagent-wallet-notes" aria-live="polite"></div>
      <nav class="metagent-wallet-pager" id="metagent-wallet-pager" aria-label="LP history pages"></nav>
    </section>`;
}
