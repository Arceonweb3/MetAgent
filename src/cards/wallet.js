/* ──────────────────────────────────────────────────────────────
   MetAgent — The wallet view (LP history)
   On a wallet or profile page the main window shows that wallet's
   Meteora LP positions: a summary of what the filters select, a
   filter bar (search by ticker, token CA or pool address; Open or
   Closed; USD or SOL; hidden tokens in a dropdown; time range), 5
   positions per page as cards (status, range, strategy, PnL, size,
   fees, time; open DLMM cards add a bin chart), and a pager. The frame (header and filter inputs) is
   built once per wallet, so typing keeps its focus; summary, list
   and pager are repainted from MetAgent.state.walletView. Loading
   pages is src/scan/wallet.js: it passes its actions in as handlers.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Every value in html`` is escaped (pool and token names come from token creators)
const html = MetAgent.html;

// After a row's hide button: the position of that row, so the focus can go to the row that takes its
// place once the list has reloaded (instead of jumping to the top)
let rowFocusAfterHide = null;
const TOKEN_DEBOUNCE_MS = 400;
// Same rule as the background (src/bg/wallet.js): letters and digits of any script, plus . _ -
const SYMBOL_RE = /^[\p{L}\p{N}._-]{1,20}$/u;
const RANGES = [["24h", "24H", "the last 24 hours"], ["7d", "7D", "the last 7 days"], ["30d", "30D", "the last 30 days"], ["90d", "90D", "the last 90 days"], ["all", "All", ""]];
const STATUSES = [["open", "Open"], ["closed", "Closed"]];
const UNITS = [["usd", "USD"], ["sol", "SOL"]];
const HINT = "Type dates as DD.MM.YYYY (15.11 means this year). Leave one side empty for an open end.";

/* ── Formatting ──────────────────────────────────────────────── */

// Below this a PnL shows as zero and isn't coloured as a gain or a loss
const DUST = { usd: 0.01, sol: 0.0001 };

function formatSol(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a < DUST.sol) return "0 SOL";
  const digits = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return `${v < 0 ? "-" : ""}${a.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} SOL`;
}

// An amount in the unit on screen: "$1.23K" / "0.42 SOL" / "—"
const money = (v, unit) => (unit === "sol" ? formatSol(v) : MetAgent.formatUSD(v));

// "+$1.23K" / "-0.200 SOL" / "$0.00" / "—"
function signed(v, unit) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < DUST[unit]) return unit === "sol" ? "0 SOL" : "$0.00";
  return `${v < 0 ? "-" : "+"}${money(Math.abs(v), unit)}`;
}

function signedPct(v) {
  if (v == null || !Number.isFinite(v)) return "";
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  if (Math.abs(v) < 0.5 * 10 ** -digits) return "0.00%";
  return `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(digits)}%`;
}

const pnlClass = (v, unit) => (v == null || Math.abs(v) < DUST[unit] ? "" : v > 0 ? "metagent-green" : "metagent-red");

// A position's or summary's field in the unit on screen: pnl → pnlUsd / pnlSol
const inUnit = (o, field, unit) => o?.[`${field}${unit === "sol" ? "Sol" : "Usd"}`] ?? null;
const pctInUnit = (p, unit) => (unit === "sol" ? p.pnlSolPct : p.pnlPct);

// "45s", "12m", "3h 5m", "4d 2h"
MetAgent.formatDuration = function(sec) {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "—";
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
};

const ago = (unix) => (unix == null ? "—" : `${MetAgent.formatDuration(Date.now() / 1000 - unix)} ago`);
// "YYYY-MM-DD" in local time, for the date inputs
const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
// Typed dates: day first ("15.11.2026", "15/11/26", "15.11" for this year, "15112026") or ISO ("2026-11-15").
// Returns "YYYY-MM-DD", "" for an empty field, or null when it isn't a real day.
MetAgent.parseWalletDay = function(text, now = new Date()) {
  const t = String(text || "").trim();
  if (!t) return "";
  let d, m, y;
  let match = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [, y, m, d] = match;
  else if ((match = t.match(/^(\d{1,2})[.\/\- ](\d{1,2})(?:[.\/\- ](\d{2}|\d{4}))?\.?$/))) [, d, m, y] = match;
  else if ((match = t.match(/^(\d{2})(\d{2})(\d{4})$/))) [, d, m, y] = match;
  else return null;
  y = y == null ? now.getFullYear() : Number(y) + (String(y).length === 2 ? 2000 : 0);
  const date = new Date(y, Number(m) - 1, Number(d));
  if (date.getFullYear() !== y || date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) return null;
  return isoDay(date);
};
// "YYYY-MM-DD" as the fields show it: "15.11.2026"
MetAgent.walletDayText = (value) => (value ? value.split("-").reverse().join(".") : "");
const shortDay = (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
const rangePct = (v) => (Math.abs(v) < 0.05 ? "0%" : `${v < 0 ? "−" : "+"}${Math.abs(v) >= 100 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}%`);

/* ── Position cards ──────────────────────────────────────────── */

function statusOf(p) {
  if (p.status === "closed") return { key: "closed", text: "Closed" };
  if (p.inRange === true) return { key: "in", text: "In range" };
  if (p.inRange === false) return { key: "out", text: "Out of range" };
  return { key: "open", text: "Open" };
}

// The strategy: "Bid-Ask", or a mix with its shares ("Bid-Ask 70% · Spot 30%"), a shimmer while it loads
function strategyHtml(p, strategy) {
  if (p.type !== "DLMM") return "";
  if (strategy === "loading") return html`<span class="metagent-skel metagent-wallet-strategy-skel" aria-label="Strategy loading"></span>`;
  if (!strategy?.label) return html`<span class="metagent-wallet-strategy is-unknown">Strategy —</span>`;
  const mixed = strategy.mix.length > 1;
  const text = mixed ? strategy.mix.map((m) => `${m.shape} ${m.pct}%`).join(" · ") : strategy.mix[0].shape;
  return html`<span class="metagent-wallet-strategy${mixed ? " is-mixed" : ""}">${text}</span>`;
}

// The entry bin: the first deposit's active bin (its transaction), else the price paid for what
// was deposited (Meteora's deposit totals), else the pool's price at the opening (5m candles;
// approx when the price moved during that candle). undefined while the strategy loads.
function entryOf(p, strategy) {
  if (strategy === "loading") return undefined;
  const exactBin = strategy?.entryBin ?? p.depositEntryBin ?? null;
  const candleBin = exactBin != null ? null : MetAgent.lpBinOfPrice(p, strategy?.entryPrice);
  return { bin: exactBin ?? candleBin, approx: candleBin != null && strategy.entryExact !== true };
}

// The range line: how far below and above the entry price the range reaches
function rangeHtml(p, strategy) {
  if (p.type !== "DLMM") return html`<span class="metagent-wallet-range-label">Range</span><span class="metagent-wallet-range-none">— (DAMM v2)</span>`;
  const entry = entryOf(p, strategy);
  const r = entry ? MetAgent.lpRangeFromEntry(p, entry.bin) : null;
  const near = entry?.approx ? "≈" : "";
  // Without any entry (only the quote token was deposited): the range's width, from its own min and max
  const width = !r && entry ? MetAgent.lpRangeFrom(p, p.minPrice) : null;
  const ends = r
    ? html`<span class="metagent-wallet-range-down">↓ ${near}${rangePct(r.downPct)}</span><span class="metagent-wallet-range-up">↑ ${near}${rangePct(r.upPct)}</span>`
    : width
      ? html`<span class="metagent-wallet-range-up">↕ ${rangePct(width.upPct)}</span><span class="metagent-wallet-range-from">wide</span>`
      : html`<span class="metagent-wallet-range-none">${entry === undefined ? "…" : "↓ — ↑ —"}</span>`;
  return html`<span class="metagent-wallet-range-label">Range</span>${ends}`;
}

// At most this many bars: wider positions add up neighbouring bins, so a bar stays a few px wide
const MAX_BARS = 70;

/**
 * The bars of a bin chart: LpBins.bins grouped into at most `maxBars`, each { x, y } (the X and Y
 * parts, valued in Y) and `h`, its height in % of the tallest bar (0 for an empty one, else at least 4).
 */
MetAgent.walletBinBars = function(lpBins, maxBars = MAX_BARS) {
  const bins = lpBins?.bins || [];
  const size = Math.max(1, Math.ceil(bins.length / maxBars));
  const bars = [];
  for (let i = 0; i < bins.length; i += size) {
    let x = 0, y = 0;
    for (const [bx, by] of bins.slice(i, i + size)) {
      x += Number.isFinite(bx) && bx > 0 ? bx : 0;
      y += Number.isFinite(by) && by > 0 ? by : 0;
    }
    bars.push({ x, y });
  }
  const max = Math.max(0, ...bars.map((b) => b.x + b.y));
  for (const b of bars) b.h = max > 0 && b.x + b.y > 0 ? Math.max(4, Math.round(((b.x + b.y) / max) * 100)) : 0;
  return bars;
};

// Where a bin sits along the chart, 0–100 (the middle of its bar), clamped to the edges
const binPct = (bins, id) => Math.min(100, Math.max(0, ((id - bins.lowerBinId + 0.5) / bins.bins.length) * 100));

// An open position's chart row: the bins (Meteora's liquidity chart), a shimmer while they load, the
// plain bar from min to max when they couldn't be read, or a note for DAMM v2 (one price curve, no bins)
function chartHtml(p, strategy, bins) {
  if (p.type !== "DLMM") return html`<span class="metagent-wallet-bins-none">No bins in DAMM v2</span>`;
  if (bins === "loading") return html`<span class="metagent-skel metagent-wallet-bins-skel" aria-hidden="true"></span>`;
  const entry = entryOf(p, strategy);
  if (!bins?.bins?.length) return barHtml(p, entry);
  const [xName, yName] = String(p.name || "").split(" / ");
  const n = bins.bins.length;
  const active = bins.activeBinId;
  const below = active < bins.lowerBinId;
  const above = active > bins.upperBinId;
  const where = below ? "below the range" : above ? "above the range"
    : `${Math.round(binPct(bins, active))}% of the way up the range`;
  const label = `Liquidity in ${n} bin${n === 1 ? "" : "s"}: ${yName || "quote"} below the price, ${xName || "token"} above. Price now ${where}.`;
  const bars = MetAgent.walletBinBars(bins);
  // Everything withdrawn, the position account still open: nothing to draw
  if (!bars.some((b) => b.h)) return html`<span class="metagent-wallet-bins-none">No liquidity left in the range</span>`;
  const binBar = (b) => {
    if (!b.h) return html`<span class="metagent-wallet-bin is-empty"></span>`;
    const ySide = b.y / (b.x + b.y);
    const cls = ySide >= 0.995 ? "is-y" : ySide <= 0.005 ? "is-x" : "is-mixed";
    const style = cls === "is-mixed" ? `height: ${b.h}%; --metagent-wallet-bin-y-share: ${(ySide * 100).toFixed(0)}%` : `height: ${b.h}%`;
    return html`<span class="metagent-wallet-bin ${cls}" style="${style}"></span>`;
  };
  const entryBin = entry?.bin;
  const showEntry = Number.isInteger(entryBin) && entryBin >= bins.lowerBinId && entryBin <= bins.upperBinId;
  return html`
    <span class="metagent-wallet-bins${below || above ? " is-out" : ""}" role="img" aria-label="${label}">
      <span class="metagent-wallet-bins-bars">${bars.map(binBar)}</span>
      ${showEntry ? html`<span class="metagent-wallet-bins-entry" style="${`left: ${binPct(bins, entryBin).toFixed(1)}%`}"></span>` : ""}
      <span class="metagent-wallet-bins-now${below ? " is-below" : above ? " is-above" : ""}" style="${`left: ${binPct(bins, active).toFixed(1)}%`}"></span>
    </span>`;
}

// The plain bar from min to max with the entry (tick) and the price now (dot), when the bins are unknown
function barHtml(p, entry) {
  const r = entry ? MetAgent.lpRangeFromEntry(p, entry.bin) : null;
  const nowPct = r ? r.nowPct : MetAgent.lpRangeFromEntry(p, p.lowerBinId)?.nowPct ?? null;
  if (nowPct == null) return "";
  const where = nowPct <= 0 ? "at or below the range's low end" : nowPct >= 100 ? "at or above the range's high end" : `${Math.round(nowPct)}% of the way up the range`;
  return html`
    <span class="metagent-wallet-range-bar${p.inRange === false ? " is-out" : ""}" role="img" aria-label="${`Price now: ${where}`}">
      ${r?.entryPct != null ? html`<span class="metagent-wallet-range-entry" style="${`left: ${r.entryPct.toFixed(1)}%`}"></span>` : ""}
      <span class="metagent-wallet-range-now" style="${`left: ${nowPct.toFixed(1)}%`}"></span>
    </span>`;
}

function factsText(p, unit) {
  const closed = p.status === "closed";
  const size = closed
    ? `In ${money(inUnit(p, "deposit", unit), unit)} → out ${money(inUnit(p, "withdraw", unit), unit)}`
    : `In ${money(inUnit(p, "deposit", unit), unit)} → now ${money(inUnit(p, "value", unit), unit)}`;
  const pool = p.type === "DLMM"
    ? `bin ${p.binStep ?? "—"} · ${p.baseFeePct != null ? `${Number(p.baseFeePct.toFixed(4))}%` : "—"}`
    : "";
  return [size, `Fees ${money(inUnit(p, "fees", unit), unit)}`, pool].filter(Boolean).join(" · ");
}

function timeText(p) {
  if (p.status === "closed") return `Closed ${ago(p.closedAt)} · held ${MetAgent.formatDuration(p.holdSec)}`;
  return `Opened ${ago(p.createdAt)}`;
}

function rowHtml(p, strategy, unit, bins) {
  const status = statusOf(p);
  const pnl = inUnit(p, "pnl", unit);
  const cls = pnlClass(pnl, unit);
  return html`
    <li class="metagent-wallet-row">
      <article class="metagent-wallet-card" aria-label="${`${p.name}, ${p.type}`}">
        <div class="metagent-wallet-line metagent-wallet-line-top">
          <span class="metagent-wallet-pair">${p.name}</span>
          <span class="metagent-type-badge ${p.type === "DLMM" ? "metagent-badge-dlmm" : "metagent-badge-damm-v2"}">${p.type}</span>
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
    </li>
  `;
}

const skeletonRows = () => Array.from({ length: MetAgent.WALLET_LP_PER_PAGE_VIEW }, () => html`
  <li class="metagent-wallet-row metagent-wallet-row-skel" aria-hidden="true">
    <span class="metagent-skel metagent-wallet-skel-top"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
  </li>
`);

/* ── Summary ─────────────────────────────────────────────────── */

const stat = (label, value, cls = "", sub = "") => html`
  <div class="metagent-wallet-stat">
    <span class="metagent-wallet-stat-label">${label}</span>
    <span class="metagent-wallet-stat-value ${cls}">${value}</span>
    <span class="metagent-wallet-stat-sub">${sub || " "}</span>
  </div>
`;

function rangeShort(f) {
  if (f.range === "custom") return "range";
  return RANGES.find(([value]) => value === f.range)?.[1] || "All";
}

// "counting… 37%" while the summary is read on (progress: closed pools read / listed), "partial" once
// counting stopped early
function countingText(s, stopped) {
  if (stopped) return "partial";
  const p = s.progress;
  return p?.total ? `counting… ${Math.min(99, Math.floor((p.done / p.total) * 100))}%` : "counting…";
}

function summaryHtml(s, f, unit, stopped = false) {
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
  const noSol = (v) => unit === "sol" && v == null && s.count > 0;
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

/**
 * The page numbers the pager shows: 1, then four in a row from the page before `page`, moved back
 * when they would pass `pages` (how many pages have positions; null: no limit). null marks a gap
 * ("…"). [] when there is only page 1. Page 1 → [1, 2, 3, 4, 5]; page 6 → [1, null, 5, 6, 7, 8].
 */
MetAgent.walletPageNumbers = function(page, pages) {
  const end = Math.min(pages ?? MetAgent.WALLET_LP_MAX_PAGE, MetAgent.WALLET_LP_MAX_PAGE);
  if (end <= 1) return [];
  const hi = Math.min(end, Math.max(2, page - 1) + 3);
  const lo = Math.max(2, hi - 3);
  const numbers = [1];
  if (lo > 2) numbers.push(null);
  for (let n = lo; n <= hi; n++) numbers.push(n);
  return numbers;
};

// How many pages have positions: the last page once a reply knows it, else the most any reply has seen
function pagesWithPositions(v) {
  const replies = Object.values(v.pages);
  const last = replies.find((r) => r?.lastPage != null)?.lastPage;
  return last ?? Math.max(v.page, ...replies.map((r) => r?.pagesKnown || 1));
}

// The footer is always there: while nothing is known yet (first load, a new filter) or the history
// has one page, it shows just the current page between the disabled steps
function pagerHtml(v) {
  const current = v.pages[v.page];
  const known = Object.keys(v.pages).length ? MetAgent.walletPageNumbers(v.page, pagesWithPositions(v)) : [];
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

// Filters beyond the tab: a search, hidden tokens, a time range
const isFiltered = (f) => !!f.token || !!f.hide?.length || f.range !== "all";

function progressText(v) {
  if (v.pages[v.page]) return "Reading older positions…"; // a page cut short, asked for again
  if (!v.progress?.total) return "Loading positions…";
  return `Reading open pools ${v.progress.done} / ${v.progress.total}…`;
}

function listHtml(v) {
  const reply = v.pages[v.page];
  const unit = v.unit;
  if (v.error && !reply) {
    return emptyHtml("Couldn't load the LP history", v.error, html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-retry">Retry</button>`);
  }
  const progress = () => html`<li class="metagent-wallet-progress" id="metagent-wallet-progress" role="status">${progressText(v)}</li>`;
  if (!reply) return html`${progress()}${skeletonRows()}`;
  const rows = () => reply.positions.map((p) => rowHtml(p, v.strategies[p.address], unit, v.bins[p.address]));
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
    if (isFiltered(v.filter)) {
      return emptyHtml(`No ${which} positions match these filters`, `A ticker or token CA matches the base token only, never the quote (SOL, USDC…). A pool address matches that pool.${v.filter.hide?.length ? " Hidden tokens are left out." : ""}`,
        html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-clear-empty">Clear filters</button>`);
    }
    return emptyHtml(`No ${which} Meteora LP positions`, which === "open" ? "This wallet has no open DLMM or DAMM v2 positions." : "No closed DLMM or DAMM v2 positions in the last 12 months.");
  }
  return rows();
}

const keepSearchingButton = () => html`<button type="button" class="metagent-wallet-btn" id="metagent-wallet-more">Keep searching</button>`;

function noteHtml(v) {
  const reply = v.pages[v.page];
  const notes = [];
  if (v.error && reply) notes.push(v.error);
  if (reply?.failed?.length) notes.push(`${reply.failed.join(" and ")} data didn't load, so positions may be missing.`);
  if (reply?.scanCapped) notes.push("This wallet has more pools and positions than MetAgent reads (the newest 250 closed and 200 open DLMM pools, 500 DAMM v2 positions each), so some may be missing.");
  if (v.unit === "sol" && reply?.positions?.some((p) => p.type === "DAMM v2" && p.depositSol == null)) notes.push("Some DAMM v2 positions come without SOL amounts: those show “—”.");
  if (v.summaryStopped) notes.push("The summary stopped counting before the end of this range (Meteora's data API limits how fast it can be read): its numbers are those read so far. Refresh to count again.");
  return html`${notes.map((n) => html`<p class="metagent-wallet-note">${n}</p>`)}`;
}

/* ── Frame and events ────────────────────────────────────────── */

const segHtml = (label, buttons) => html`<div class="metagent-wallet-seg" role="group" aria-label="${label}">${buttons}</div>`;
const statusSeg = () => segHtml("Position status", STATUSES.map(([value, text]) => html`<button type="button" class="metagent-wallet-seg-btn" data-status="${value}" aria-pressed="false">${text}</button>`));
const unitSeg = () => segHtml("Amounts in", UNITS.map(([value, text]) => html`<button type="button" class="metagent-wallet-seg-btn" data-unit="${value}" aria-pressed="false">${text}</button>`));

function frameHtml(wallet) {
  return html`
    <section class="metagent-wallet" aria-label="Wallet LP history">
      <div class="metagent-wallet-head">
        <span class="metagent-wallet-kicker">LP history</span>
        <button type="button" class="metagent-wallet-addr" id="metagent-wallet-copy" aria-label="Copy wallet address">
          <span class="metagent-wallet-addr-text">${MetAgent.truncateAddr(wallet)}</span>${MetAgent.iconHtml("copy", { size: 10 })}
        </button>
        <a class="metagent-wallet-btn metagent-wallet-ext" href="https://solscan.io/account/${wallet}" target="_blank" rel="noopener noreferrer" aria-label="Open the wallet on Solscan">Solscan ↗</a>
        <button type="button" class="metagent-btn-icon metagent-wallet-refresh" id="metagent-wallet-refresh" aria-label="Refresh LP history">
          ${MetAgent.iconHtml("refresh", { size: 11 })}
        </button>
      </div>
      <div class="metagent-wallet-summary" id="metagent-wallet-summary" aria-live="polite"></div>
      <div class="metagent-wallet-filters" id="metagent-wallet-filters" role="search" aria-label="Filter positions">
        <input class="metagent-wallet-input metagent-wallet-search" id="metagent-wallet-token" type="search" maxlength="45"
          placeholder="Ticker, token or pool CA" aria-label="Search by ticker, token contract address or pool address"
          autocomplete="off" spellcheck="false">
        <div class="metagent-wallet-filter-row">
          ${statusSeg()}
          ${unitSeg()}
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
            ${MetAgent.iconHtml("calendar", { size: 10 })}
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
      <!-- tabindex -1: the focus waits here while a reload replaces the card it was on -->
      <ol class="metagent-wallet-list" id="metagent-wallet-list" aria-label="LP positions, newest first" tabindex="-1"></ol>
      <div class="metagent-wallet-notes" id="metagent-wallet-notes" aria-live="polite"></div>
      <!-- The footer: pinned to the bottom of the window (sticky), so it never moves with the rows -->
      <nav class="metagent-wallet-pager" id="metagent-wallet-pager" aria-label="LP history pages"></nav>
    </section>
  `;
}

// The search box's value as a filter term: "" (none), the text (valid), or null (invalid)
function tokenInput(value) {
  const text = value.trim().replace(/^\$/, "");
  if (!text) return "";
  return MetAgent.solana.isPublicKey(text) || SYMBOL_RE.test(text) ? text : null;
}

// Paints the controls (pressed buttons, custom panel, hidden list) from the view; the inputs keep their text
function paintControls(v) {
  const f = v.filter;
  for (const btn of MetAgent.$$(".metagent-wallet-seg-btn[data-status]")) btn.setAttribute("aria-pressed", String(btn.dataset.status === f.status));
  for (const btn of MetAgent.$$(".metagent-wallet-seg-btn[data-unit]")) btn.setAttribute("aria-pressed", String(btn.dataset.unit === v.unit));
  for (const btn of MetAgent.$$(".metagent-wallet-chip")) btn.setAttribute("aria-pressed", String(btn.dataset.range === f.range));
  const label = MetAgent.$("metagent-wallet-custom-label");
  if (label) {
    label.textContent = f.range !== "custom" ? "Dates"
      : f.from && f.to ? `${shortDay(f.from)} – ${shortDay(f.to)}`
        : f.from ? `From ${shortDay(f.from)}` : f.to ? `Until ${shortDay(f.to)}` : "Dates";
  }
  const hideList = f.hide || [];
  const count = MetAgent.$("metagent-wallet-hide-count");
  if (count) count.textContent = `Hidden · ${hideList.length}`;
  MetAgent.$("metagent-wallet-hide-btn")?.classList.toggle("is-active", hideList.length > 0);
  const empty = MetAgent.$("metagent-wallet-hidden-empty");
  if (empty) empty.hidden = hideList.length > 0;
  const all = MetAgent.$("metagent-wallet-unhide-all");
  if (all) all.hidden = hideList.length === 0;
  const hidden = MetAgent.$("metagent-wallet-hidden");
  // Repainted only when the list changed, so a chip button keeps its focus otherwise
  if (hidden && hidden.dataset.hide !== JSON.stringify(hideList)) {
    hidden.dataset.hide = JSON.stringify(hideList);
    // A chip's × button with focus is replaced: keep the focus in the list (or on the input when it's empty)
    const active = MetAgent.activeElement();
    const hadFocus = !!active?.closest?.("#metagent-wallet-hidden");
    MetAgent.setHtml(hidden, html`${hideList.map((h) => html`
      <li class="metagent-wallet-hidden-chip">
        <span class="metagent-wallet-hidden-label">${h.label}</span>
        <button type="button" class="metagent-wallet-unhide" data-term="${h.term}" aria-label="Show ${h.label} again">${MetAgent.iconHtml("close", { size: 8 })}</button>
      </li>`)}`);
    hidden.hidden = !hideList.length;
    if (hadFocus) (hidden.querySelector("button") || MetAgent.$("metagent-wallet-hide"))?.focus();
  }
  const hideEmpty = MetAgent.$("metagent-wallet-hide-empty");
  if (hideEmpty) hideEmpty.checked = !f.showEmpty;
  const emptyCount = MetAgent.$("metagent-wallet-empty-count");
  const emptyHidden = !f.showEmpty && f.status === "open" ? v.summary?.emptyHidden || 0 : 0;
  if (emptyCount) emptyCount.textContent = emptyHidden ? `(${emptyHidden})` : "";
}

function bindFrame(section, wallet, handlers) {
  let debounce = null;
  const view = () => MetAgent.state.walletView || MetAgent.newWalletView();
  const current = () => ({ ...view().filter });
  const apply = (changes) => {
    const f = { ...current(), ...changes };
    paintControls({ ...view(), filter: f });
    handlers.onFilter(f);
  };
  const customPanel = MetAgent.$("metagent-wallet-custom");
  const customBtn = MetAgent.$("metagent-wallet-custom-btn");
  const hint = MetAgent.$("metagent-wallet-custom-hint");
  const fromEl = MetAgent.$("metagent-wallet-from");
  const toEl = MetAgent.$("metagent-wallet-to");
  const showCustom = (open) => {
    if (customPanel) customPanel.hidden = !open;
    customBtn?.setAttribute("aria-expanded", String(open));
  };

  // Typing in MetAgent's inputs must not trigger the page's own shortcuts ("/" search, etc.)
  const filters = MetAgent.$("metagent-wallet-filters");
  for (const type of ["keydown", "keyup", "keypress"]) filters?.addEventListener(type, (e) => e.stopPropagation());

  const token = MetAgent.$("metagent-wallet-token");
  const applyToken = () => {
    clearTimeout(debounce);
    const value = tokenInput(token?.value || "");
    if (value === null) {
      token?.setAttribute("aria-invalid", "true");
      return;
    }
    token?.removeAttribute("aria-invalid");
    apply({ token: value });
  };
  token?.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(applyToken, TOKEN_DEBOUNCE_MS);
  });
  token?.addEventListener("keydown", (e) => { if (e.key === "Enter") applyToken(); });

  // Hidden tokens: a dropdown with the "hide" input and a chip per token, so the bar never grows
  const hideBtn = MetAgent.$("metagent-wallet-hide-btn");
  const hidePanel = MetAgent.$("metagent-wallet-hide-panel");
  const hideInput = MetAgent.$("metagent-wallet-hide");
  const showHidePanel = (open, { focus = true } = {}) => {
    if (!hidePanel) return;
    hidePanel.hidden = !open;
    hideBtn?.setAttribute("aria-expanded", String(open));
    if (open && focus) hideInput?.focus();
  };
  hideBtn?.addEventListener("click", () => showHidePanel(hidePanel?.hidden !== false));
  hidePanel?.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    showHidePanel(false);
    hideBtn?.focus();
  });
  // A click anywhere else in the window closes it
  section.addEventListener("pointerdown", (e) => {
    const target = MetAgent.eventTarget(e);
    if (hidePanel && !hidePanel.hidden && !target?.closest?.(".metagent-wallet-hide-wrap")) showHidePanel(false, { focus: false });
  });

  const hideToken = (term, label) => {
    const hide = current().hide || [];
    const key = (t) => (MetAgent.solana.isPublicKey(t) ? t : t.toLowerCase());
    if (hide.some((h) => key(h.term) === key(term)) || hide.length >= MetAgent.WALLET_LP_MAX_HIDDEN) return false;
    apply({ hide: [...hide, { term, label }] });
    return true;
  };
  const unhideToken = (term) => apply({ hide: (current().hide || []).filter((h) => h.term !== term) });
  hideInput?.addEventListener("input", () => hideInput.removeAttribute("aria-invalid"));
  hideInput?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const value = tokenInput(hideInput.value);
    if (!value) {
      if (value === null) hideInput.setAttribute("aria-invalid", "true");
      return;
    }
    const label = MetAgent.solana.isPublicKey(value) ? MetAgent.truncateAddr(value) : value.toUpperCase();
    if (!hideToken(value, label) && (current().hide || []).length >= MetAgent.WALLET_LP_MAX_HIDDEN) {
      hideInput.setAttribute("aria-invalid", "true");
      return;
    }
    hideInput.value = "";
  });
  MetAgent.$("metagent-wallet-unhide-all")?.addEventListener("click", () => {
    apply({ hide: [] });
    hideInput?.focus();
  });

  for (const btn of MetAgent.$$(".metagent-wallet-seg-btn[data-status]")) {
    btn.addEventListener("click", () => apply({ status: btn.dataset.status }));
  }
  for (const btn of MetAgent.$$(".metagent-wallet-seg-btn[data-unit]")) {
    btn.addEventListener("click", () => handlers.onUnit(btn.dataset.unit));
  }
  for (const btn of MetAgent.$$(".metagent-wallet-chip")) {
    btn.addEventListener("click", () => {
      if (btn.dataset.range === "custom") {
        const open = customPanel?.hidden !== false;
        showCustom(open);
        if (open) {
          // A starting point: the last 7 days, or the range already applied
          const f = current();
          if (fromEl && !fromEl.value) fromEl.value = MetAgent.walletDayText(f.range === "custom" ? f.from : isoDay(new Date(Date.now() - 7 * 86400e3)));
          if (toEl && !toEl.value) toEl.value = MetAgent.walletDayText(f.range === "custom" ? f.to : isoDay(new Date()));
          fromEl?.focus();
          fromEl?.select(); // typing replaces the whole date
        }
        return;
      }
      showCustom(false);
      apply({ range: btn.dataset.range, from: "", to: "" });
    });
  }

  const fail = (text, el) => {
    if (hint) hint.textContent = text;
    hint?.classList.add("is-error");
    el?.setAttribute("aria-invalid", "true");
    el?.focus();
  };
  const applyCustom = () => {
    const from = MetAgent.parseWalletDay(fromEl?.value);
    const to = MetAgent.parseWalletDay(toEl?.value);
    const today = isoDay(new Date());
    hint?.classList.remove("is-error");
    fromEl?.removeAttribute("aria-invalid");
    toEl?.removeAttribute("aria-invalid");
    if (from === null) return fail("The start date isn't a real day. Type it as DD.MM.YYYY.", fromEl);
    if (to === null) return fail("The end date isn't a real day. Type it as DD.MM.YYYY.", toEl);
    if (from > today) return fail("The start date is in the future.", fromEl);
    if (!from && !to) return fail("Type a start date, an end date, or both.", fromEl);
    if (from && to && from > to) return fail("The start date is after the end date.", fromEl);
    if (hint) hint.textContent = HINT;
    showCustom(false);
    apply({ range: "custom", from, to });
    customBtn?.focus();
  };
  MetAgent.$("metagent-wallet-apply")?.addEventListener("click", applyCustom);
  for (const el of [fromEl, toEl]) {
    el?.addEventListener("keydown", (e) => { if (e.key === "Enter") applyCustom(); });
    // Leaving a field writes the day it was read as ("1.11" → "01.11.2026"), so a typo shows before Apply
    el?.addEventListener("blur", () => {
      const day = MetAgent.parseWalletDay(el.value);
      if (day) el.value = MetAgent.walletDayText(day);
    });
  }

  // Clear (the empty result's button): the filters beyond the tab (the tab, the unit and "hide empty" stay)
  const clear = () => {
    clearTimeout(debounce);
    const f = { ...MetAgent.newWalletView().filter, status: current().status, showEmpty: current().showEmpty };
    if (token) token.value = "";
    token?.removeAttribute("aria-invalid");
    if (hideInput) hideInput.value = "";
    hideInput?.removeAttribute("aria-invalid");
    if (fromEl) fromEl.value = "";
    if (toEl) toEl.value = "";
    showCustom(false);
    showHidePanel(false, { focus: false });
    paintControls({ ...view(), filter: f });
    handlers.onFilter(f);
  };
  MetAgent.$("metagent-wallet-hide-empty")?.addEventListener("change", (e) => apply({ showEmpty: !e.target.checked }));

  const copy = MetAgent.$("metagent-wallet-copy");
  copy?.addEventListener("click", () => MetAgent.copyText(wallet, { el: copy.querySelector(".metagent-wallet-addr-text"), show: "Copied" }));
  MetAgent.$("metagent-wallet-refresh")?.addEventListener("click", handlers.onRefresh);

  // List and pager are repainted, so their buttons are handled here once
  section.addEventListener("click", (e) => {
    const target = MetAgent.eventTarget(e);
    const pageBtn = target?.closest?.(".metagent-wallet-page");
    if (pageBtn && !pageBtn.disabled) {
      const n = Number(pageBtn.dataset.page);
      if (Number.isInteger(n) && n >= 1) handlers.onPage(n);
      return;
    }
    const rowHide = target?.closest?.(".metagent-wallet-row-hide");
    if (rowHide) {
      if (!MetAgent.solana.isPublicKey(rowHide.dataset.hide)) return;
      const rows = [...section.querySelectorAll(".metagent-wallet-row-hide")];
      rowFocusAfterHide = Math.max(0, rows.indexOf(rowHide));
      hideToken(rowHide.dataset.hide, rowHide.dataset.label || MetAgent.truncateAddr(rowHide.dataset.hide));
      return;
    }
    const unhide = target?.closest?.(".metagent-wallet-unhide");
    if (unhide) {
      unhideToken(unhide.dataset.term);
      return;
    }
    if (target?.closest?.("#metagent-wallet-retry")) handlers.onRetry();
    else if (target?.closest?.("#metagent-wallet-more")) handlers.onMore();
    else if (target?.closest?.("#metagent-wallet-clear-empty")) clear();
  });
}

/* ── Entry points ────────────────────────────────────────────── */

// Cards on one page (the background's bg.WALLET_LP_PER_PAGE), for the loading placeholders
MetAgent.WALLET_LP_PER_PAGE_VIEW = 5;

/**
 * Shows the wallet view for `wallet` in the widget's content area, building its frame when another
 * view (or another wallet) is there.
 * handlers: { onFilter(filter), onUnit(unit), onPage(n), onRefresh(), onRetry(), onMore() }.
 */
MetAgent.renderWalletView = function(wallet, handlers) {
  const content = MetAgent.$("metagent-content");
  if (!content) return;
  const section = content.querySelector(".metagent-wallet");
  if (!section || section.dataset.wallet !== wallet) {
    MetAgent.setHtml(content, frameHtml(wallet));
    // The token views compare their markup with this to skip a repaint: it isn't theirs now
    content._metagentHtml = null;
    const built = content.querySelector(".metagent-wallet");
    built.dataset.wallet = wallet;
    const f = MetAgent.state.walletView?.filter || MetAgent.newWalletView().filter;
    const token = MetAgent.$("metagent-wallet-token");
    if (token) token.value = f.token;
    if (f.range === "custom") {
      MetAgent.$("metagent-wallet-from").value = MetAgent.walletDayText(f.from);
      MetAgent.$("metagent-wallet-to").value = MetAgent.walletDayText(f.to);
    }
    bindFrame(built, wallet, handlers);
  }
  MetAgent.showLoading(false);
  MetAgent.paintWalletView();
};

// Just the progress line of a page that is loading (no repaint of the list)
MetAgent.paintWalletProgress = function() {
  const v = MetAgent.state.walletView;
  const el = MetAgent.$("metagent-wallet-progress");
  if (v && el) el.textContent = progressText(v);
};

// Repaints summary, list, notes and pager from MetAgent.state.walletView
MetAgent.paintWalletView = function() {
  const v = MetAgent.state.walletView;
  const list = MetAgent.$("metagent-wallet-list");
  if (!v || !list) return;
  // A pager button with focus is replaced below: give focus back to the same button afterwards
  const active = MetAgent.activeElement();
  const pagerFocus = active?.closest?.("#metagent-wallet-pager") ? active.getAttribute("aria-label") : null;
  // The list is rebuilt below (a reload, the strategies arriving, the unit): the focus goes back to
  // the same control of the card at the same position, so it never jumps to the top
  const listFocus = !!active?.closest?.("#metagent-wallet-list");
  const cards = () => [...list.querySelectorAll(".metagent-wallet-card")];
  const focusedCard = listFocus ? cards().indexOf(active.closest?.(".metagent-wallet-card")) : -1;
  const focusedKind = active?.classList?.contains("metagent-wallet-row-hide") ? ".metagent-wallet-row-hide" : ".metagent-wallet-open";
  const reply = v.pages[v.page];
  MetAgent.setHtml(MetAgent.$("metagent-wallet-summary"), summaryHtml(v.summary, v.filter, v.unit, v.summaryStopped));
  list.setAttribute("aria-busy", v.loading ? "true" : "false");
  // Open cards are taller (the bin chart): the list keeps room for 5 of the tab's height
  list.dataset.status = v.filter.status === "open" ? "open" : "closed";
  MetAgent.setHtml(list, html`${listHtml(v)}`);
  // Another page: when the list's top is scrolled out of view, bring the new page's first row up
  if (list.dataset.page !== String(v.page)) {
    const seen = list.dataset.page != null;
    list.dataset.page = String(v.page);
    const content = list.closest(".metagent-content");
    const above = content ? list.getBoundingClientRect().top - content.getBoundingClientRect().top - 6 : 0;
    if (seen && above < 0) content.scrollTop += above;
  }
  MetAgent.setHtml(MetAgent.$("metagent-wallet-notes"), noteHtml(v));
  const pager = MetAgent.$("metagent-wallet-pager");
  MetAgent.setHtml(pager, pagerHtml(v));
  if (pagerFocus) {
    const buttons = [...pager.querySelectorAll("button")];
    const same = buttons.find((b) => b.getAttribute("aria-label") === pagerFocus && !b.disabled);
    (same || pager.querySelector("[aria-current='page']") || list.querySelector("a"))?.focus();
  } else if (listFocus && !list.contains(MetAgent.activeElement())) {
    const now = cards();
    const card = focusedCard >= 0 && now.length ? now[Math.min(focusedCard, now.length - 1)] : null;
    (card?.querySelector(focusedKind) || card?.querySelector("a") || list.querySelector("a, button") || list)?.focus();
  }
  // A row was hidden: once the list has reloaded, the card now in its place (or the last one) gets the
  // focus, unless the user has moved on from where the reload left it
  if (rowFocusAfterHide != null && !v.loading && reply) {
    const now = cards();
    const at = MetAgent.activeElement();
    const parked = !at || at === document.body || list.contains(at);
    if (parked && now.length) {
      const card = now[Math.min(rowFocusAfterHide, now.length - 1)];
      (card.querySelector(".metagent-wallet-row-hide") || card.querySelector("a"))?.focus();
    }
    rowFocusAfterHide = null;
  }
  paintControls(v);
};
})();
