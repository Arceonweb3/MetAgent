/* ──────────────────────────────────────────────────────────────
   MetAgent — The wallet view (LP history)
   On a wallet or profile page the main window shows that wallet's
   Meteora LP positions: a summary, a filter bar (search by ticker,
   token CA or pool address; hide tokens; status; time range), 10
   positions per page with their strategy, and a pager. The frame (header and
   filter inputs) is built once per wallet, so typing keeps its
   focus; summary, list and pager are repainted from
   MetAgent.state.walletView. Loading pages is src/scan/wallet.js:
   it passes its actions in as handlers.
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
const STATUSES = [["all", "All"], ["open", "Open"], ["closed", "Closed"]];

/* ── Formatting ──────────────────────────────────────────────── */

// Less than a cent of PnL shows as $0.00 and isn't coloured as a gain or a loss
const CENT = 0.01;

// "+$1.23K" / "-$0.20" / "$0.00" / "—"
function signedUsd(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < CENT) return "$0.00";
  return `${v < 0 ? "-" : "+"}${MetAgent.formatUSD(Math.abs(v))}`;
}

function signedPct(v) {
  if (v == null || !Number.isFinite(v)) return "";
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  if (Math.abs(v) < 0.5 * 10 ** -digits) return "0.00%";
  return `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(digits)}%`;
}

const pnlClass = (v) => (v == null || Math.abs(v) < CENT ? "" : v > 0 ? "metagent-green" : "metagent-red");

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
const dateTime = (unix) => (unix == null ? "—" : new Date(unix * 1000).toLocaleString());
// "YYYY-MM-DD" in local time, for the date inputs
const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const shortDay = (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");

/* ── Pieces ──────────────────────────────────────────────────── */

function statusOf(p) {
  if (p.status === "closed") return { key: "closed", text: "Closed" };
  if (p.inRange === true) return { key: "in", text: "In range" };
  if (p.inRange === false) return { key: "out", text: "Out of range" };
  return { key: "open", text: "Open" };
}

// The strategy chip: "Bid-Ask", "Spot + Bid-Ask" (mixed by rebalances or top-ups), a shimmer while it loads
function strategyHtml(p, strategy) {
  if (p.type !== "DLMM") return "";
  if (strategy === "loading") return html`<span class="metagent-skel metagent-wallet-strategy-skel" aria-hidden="true"></span>`;
  if (!strategy?.label) return "";
  const mix = strategy.mix.map((m) => `${m.shape} ${m.pct}%`).join(" · ");
  const read = strategy.read < strategy.adds ? ` (newest ${strategy.read} of ${strategy.adds} deposits read)` : ` (${strategy.adds} deposit${strategy.adds === 1 ? "" : "s"})`;
  const mixed = strategy.mix.length > 1;
  return html`<span class="metagent-wallet-strategy${mixed ? " is-mixed" : ""}" title="${`Strategy by deposited value: ${mix}${read}`}">${strategy.mix.map((m) => m.shape).join(" + ")}</span>`;
}

function strategyText(strategy) {
  if (!strategy?.label) return "";
  return `, strategy ${strategy.mix.map((m) => `${m.shape} ${m.pct}%`).join(" and ")}`;
}

function rowHtml(p, strategy) {
  const status = statusOf(p);
  const closed = p.status === "closed";
  const details = [
    `Opened ${dateTime(p.createdAt)}`,
    closed && `Closed ${dateTime(p.closedAt)}`,
    p.depositUsd != null && `Deposited ${MetAgent.formatUSD(p.depositUsd)}, withdrawn ${MetAgent.formatUSD(p.withdrawUsd)}`,
    p.pnlSol != null && `PnL in SOL: ${p.pnlSol >= 0 ? "+" : ""}${p.pnlSol.toFixed(4)} SOL`,
    p.binStep != null && `Bin step ${p.binStep}`,
    p.rangeWidthPct != null && `Price range width ${p.rangeWidthPct.toFixed(1)}%`,
    `Pool ${p.pool}`,
    `Position ${p.address}`,
  ].filter(Boolean).join("\n");
  const size = closed
    ? `${MetAgent.formatUSD(p.depositUsd)} in`
    : `${MetAgent.formatUSD(p.valueUsd)} now`;
  const time = closed
    ? `held ${MetAgent.formatDuration(p.holdSec)} · ${ago(p.closedAt)}`
    : `open ${MetAgent.formatDuration(p.holdSec)}`;
  const label = `${p.name}, ${p.type}${strategyText(strategy)}, ${status.text}, PnL ${signedUsd(p.pnlUsd)} ${signedPct(p.pnlPct)}, ${size}, fees ${MetAgent.formatUSD(p.feesUsd)}, ${time}. Opens the pool on Meteora`;
  return html`
    <li class="metagent-wallet-row">
      <a class="metagent-wallet-row-link" href="${p.meteoraUrl}" target="_blank" rel="noopener noreferrer" title="${details}" aria-label="${label}">
        <span class="metagent-wallet-row-top">
          <span class="metagent-wallet-pair">${p.name}</span>
          <span class="metagent-type-badge ${p.type === "DLMM" ? "metagent-badge-dlmm" : "metagent-badge-damm-v2"}">${p.type}</span>
          ${strategyHtml(p, strategy)}
          <span class="metagent-wallet-pnl ${pnlClass(p.pnlUsd)}">${signedUsd(p.pnlUsd)}<span class="metagent-wallet-pct">${signedPct(p.pnlPct)}</span></span>
        </span>
        <span class="metagent-wallet-row-sub">
          <span class="metagent-wallet-status metagent-wallet-status-${status.key}">${status.text}</span>
          <span class="metagent-wallet-row-facts">${size} · fees ${MetAgent.formatUSD(p.feesUsd)} · ${time}</span>
        </span>
      </a>
      ${p.base?.mint ? html`<button type="button" class="metagent-wallet-row-hide" data-hide="${p.base.mint}" data-label="${p.base.symbol}" aria-label="Hide ${p.base.symbol} positions" title="Hide ${p.base.symbol}">${MetAgent.iconHtml("close", { size: 9 })}</button>` : ""}
    </li>
  `;
}

const skeletonRows = () => Array.from({ length: 7 }, () => html`
  <li class="metagent-wallet-row metagent-wallet-row-skel" aria-hidden="true">
    <span class="metagent-skel metagent-wallet-skel-top"></span>
    <span class="metagent-skel metagent-wallet-skel-sub"></span>
  </li>
`);

const stat = (label, value, cls = "", sub = "") => html`
  <div class="metagent-wallet-stat">
    <span class="metagent-wallet-stat-label">${label}</span>
    <span class="metagent-wallet-stat-value ${cls}">${value}</span>
    ${sub ? html`<span class="metagent-wallet-stat-sub">${sub}</span>` : ""}
  </div>
`;

function summaryHtml(summary, positions) {
  const s = summary || {};
  const count = (n) => (n == null ? "—" : n.toLocaleString("en-US"));
  // Win rate and hold time of the closed positions on this page (the list on screen)
  const closed = (positions || []).filter((p) => p.status === "closed" && p.pnlUsd != null);
  const wins = closed.filter((p) => p.pnlUsd > 0).length;
  const holds = closed.map((p) => p.holdSec).filter((v) => v != null).sort((a, b) => a - b);
  const median = holds.length ? holds[Math.floor((holds.length - 1) / 2)] : null;
  return html`
    ${stat("Closed PnL", signedUsd(s.closedPnlUsd), pnlClass(s.closedPnlUsd), `${count(s.closedCount)} closed`)}
    ${stat("Open PnL", signedUsd(s.openPnlUsd), pnlClass(s.openPnlUsd), `${count(s.openCount)} open · ${MetAgent.formatUSD(s.openValueUsd)}`)}
    ${stat("This page", closed.length ? `${wins}/${closed.length} won` : "—", "", median != null ? `median hold ${MetAgent.formatDuration(median)}` : "no closed positions")}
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

const isFiltered = (f) => !!f.token || !!f.hide?.length || f.range !== "all" || f.status !== "all";

// "Open · active in the last 7 days · “TTWO”": what the list shows now
function filterCaption(f) {
  const parts = [];
  if (f.status !== "all") parts.push(f.status === "open" ? "Open only" : "Closed only");
  const preset = RANGES.find(([value]) => value === f.range);
  if (preset?.[2]) parts.push(`active in ${preset[2]}`);
  if (f.range === "custom") {
    if (f.from && f.to) parts.push(`active ${shortDay(f.from)} – ${shortDay(f.to)}`);
    else if (f.from) parts.push(`active since ${shortDay(f.from)}`);
    else if (f.to) parts.push(`active until ${shortDay(f.to)}`);
  }
  if (f.token) parts.push(`“${f.token}”`);
  if (f.hide?.length) parts.push(`hiding ${f.hide.map((h) => h.label).join(", ")}`);
  return parts.join(" · ");
}

function progressText(v) {
  if (v.pages[v.page]) return "Reading older positions…"; // a page cut short, asked for again
  if (!v.progress?.total) return "Loading positions…";
  return `Reading open pools ${v.progress.done} / ${v.progress.total}…`;
}

function listHtml(v) {
  const reply = v.pages[v.page];
  if (v.error && !reply) {
    return emptyHtml("Couldn't load the LP history", v.error, html`<button type="button" class="metagent-action-btn" id="metagent-wallet-retry">Retry</button>`);
  }
  const progress = () => html`<li class="metagent-wallet-progress" id="metagent-wallet-progress" role="status">${progressText(v)}</li>`;
  if (!reply) return html`${progress()}${skeletonRows()}`;
  // Cut short (settled: false): the rows found so far may still change, and none found isn't "none"
  if (!reply.settled) {
    const found = reply.positions.map((p) => rowHtml(p, v.strategies[p.address]));
    if (v.loading) return reply.positions.length ? html`${found}${progress()}` : html`${progress()}${skeletonRows()}`;
    if (!reply.positions.length) return emptyHtml("Still searching", "This wallet has a long history and this page isn't complete yet.", keepSearchingButton());
    // Right under the rows: the notes below the list are out of sight when a page has few rows
    return html`${found}${emptyHtml("", "Stopped reading older history: this page may be missing positions, or show some that belong on a later page.", keepSearchingButton())}`;
  }
  if (!reply.positions.length) {
    if (v.page > 1) return emptyHtml("No older positions", "");
    if (isFiltered(v.filter)) {
      return emptyHtml("No positions match these filters", `A ticker or token CA matches the base token only, never the quote (SOL, USDC…). A pool address matches that pool.${v.filter.hide?.length ? " Hidden tokens are left out." : ""}`,
        html`<button type="button" class="metagent-action-btn" id="metagent-wallet-clear-empty">Clear filters</button>`);
    }
    return emptyHtml("No Meteora LP positions", "No DLMM or DAMM v2 positions for this wallet in the last 12 months.");
  }
  return reply.positions.map((p) => rowHtml(p, v.strategies[p.address]));
}

const keepSearchingButton = () => html`<button type="button" class="metagent-action-btn" id="metagent-wallet-more">Keep searching</button>`;

function noteHtml(v) {
  const reply = v.pages[v.page];
  const notes = [];
  if (v.error && reply) notes.push(v.error);
  if (reply?.failed?.length) notes.push(`${reply.failed.join(" and ")} data didn't load, so positions may be missing.`);
  if (reply?.scanCapped) notes.push("This wallet has more pools and positions than MetAgent reads (the newest 250 closed and 200 open DLMM pools, 500 DAMM v2 positions each), so some may be missing.");
  return html`${notes.map((n) => html`<p class="metagent-wallet-note">${n}</p>`)}`;
}

/* ── Frame and events ────────────────────────────────────────── */

function frameHtml(wallet) {
  const today = isoDay(new Date());
  return html`
    <section class="metagent-wallet" aria-label="Wallet LP history">
      <div class="metagent-wallet-head">
        <span class="metagent-wallet-kicker">LP history</span>
        <button type="button" class="metagent-wallet-addr" id="metagent-wallet-copy" title="${wallet}" aria-label="Copy wallet address">
          <span class="metagent-wallet-addr-text">${MetAgent.truncateAddr(wallet)}</span>${MetAgent.iconHtml("copy", { size: 10 })}
        </button>
        <a class="metagent-wallet-ext" href="https://solscan.io/account/${wallet}" target="_blank" rel="noopener noreferrer" aria-label="Open the wallet on Solscan">Solscan ↗</a>
        <button type="button" class="metagent-btn-icon metagent-wallet-refresh" id="metagent-wallet-refresh" aria-label="Refresh LP history">
          ${MetAgent.iconHtml("refresh", { size: 11 })}
        </button>
      </div>
      <div class="metagent-wallet-summary" id="metagent-wallet-summary"></div>
      <div class="metagent-wallet-filters" id="metagent-wallet-filters" role="search" aria-label="Filter positions">
        <div class="metagent-wallet-filter-row">
          <input class="metagent-wallet-input metagent-wallet-search" id="metagent-wallet-token" type="search" maxlength="45"
            placeholder="Ticker, token or pool CA" aria-label="Search by ticker, token contract address or pool address"
            autocomplete="off" spellcheck="false">
          <div class="metagent-wallet-seg" role="group" aria-label="Position status">
            ${STATUSES.map(([value, label]) => html`<button type="button" class="metagent-wallet-seg-btn" data-status="${value}" aria-pressed="false">${label}</button>`)}
          </div>
        </div>
        <div class="metagent-wallet-hide-row">
          <input class="metagent-wallet-input metagent-wallet-hide-input" id="metagent-wallet-hide" type="text" maxlength="45"
            placeholder="Hide ticker or CA" aria-label="Hide a token: ticker, token contract address or pool address, then Enter"
            aria-describedby="metagent-wallet-hidden" autocomplete="off" spellcheck="false">
          <ul class="metagent-wallet-hidden" id="metagent-wallet-hidden" aria-label="Hidden tokens"></ul>
        </div>
        <div class="metagent-wallet-time" role="group" aria-label="Positions active in">
          ${RANGES.map(([value, label, text]) => html`<button type="button" class="metagent-wallet-chip" data-range="${value}" aria-pressed="false" aria-label="${text ? `Active in ${text}` : "Any time"}">${label}</button>`)}
          <button type="button" class="metagent-wallet-chip metagent-wallet-chip-custom" data-range="custom" id="metagent-wallet-custom-btn" aria-pressed="false" aria-expanded="false" aria-controls="metagent-wallet-custom" aria-label="Custom date range">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
            <span id="metagent-wallet-custom-label">Dates</span>
          </button>
        </div>
        <div class="metagent-wallet-custom" id="metagent-wallet-custom" hidden>
          <label class="metagent-wallet-date"><span>From</span><input class="metagent-wallet-input" id="metagent-wallet-from" type="date" max="${today}"></label>
          <label class="metagent-wallet-date"><span>To</span><input class="metagent-wallet-input" id="metagent-wallet-to" type="date" max="${today}"></label>
          <button type="button" class="metagent-wallet-apply" id="metagent-wallet-apply">Apply</button>
          <p class="metagent-wallet-custom-hint" id="metagent-wallet-custom-hint">Positions that were open on any day in this range. Leave one side empty for an open end.</p>
        </div>
        <p class="metagent-wallet-filter-state" id="metagent-wallet-filter-state" hidden>
          <span class="metagent-wallet-filter-dot" aria-hidden="true"></span>
          <span class="metagent-wallet-filter-caption" id="metagent-wallet-filter-caption"></span>
          <button type="button" class="metagent-wallet-clear" id="metagent-wallet-clear">Clear</button>
        </p>
      </div>
      <ol class="metagent-wallet-list" id="metagent-wallet-list" aria-label="LP positions, newest first"></ol>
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

// Paints the controls (pressed chips, custom panel, caption) from a filter; the inputs keep their text
function paintControls(f) {
  for (const btn of MetAgent.$$(".metagent-wallet-seg-btn")) btn.setAttribute("aria-pressed", String(btn.dataset.status === f.status));
  for (const btn of MetAgent.$$(".metagent-wallet-chip")) btn.setAttribute("aria-pressed", String(btn.dataset.range === f.range));
  const label = MetAgent.$("metagent-wallet-custom-label");
  if (label) {
    label.textContent = f.range !== "custom" ? "Dates"
      : f.from && f.to ? `${shortDay(f.from)} – ${shortDay(f.to)}`
        : f.from ? `From ${shortDay(f.from)}` : f.to ? `Until ${shortDay(f.to)}` : "Dates";
  }
  const hidden = MetAgent.$("metagent-wallet-hidden");
  // Repainted only when the list changed, so a chip button keeps its focus otherwise
  if (hidden && hidden.dataset.hide !== JSON.stringify(f.hide || [])) {
    hidden.dataset.hide = JSON.stringify(f.hide || []);
    // A chip's × button with focus is replaced: keep the focus in the list (or on the input when it's empty)
    const active = MetAgent.activeElement();
    const hadFocus = !!active?.closest?.("#metagent-wallet-hidden");
    MetAgent.setHtml(hidden, html`${(f.hide || []).map((h) => html`
      <li class="metagent-wallet-hidden-chip" title="${h.term}">
        <span class="metagent-wallet-hidden-label">${h.label}</span>
        <button type="button" class="metagent-wallet-unhide" data-term="${h.term}" aria-label="Show ${h.label} again">${MetAgent.iconHtml("close", { size: 8 })}</button>
      </li>`)}`);
    hidden.hidden = !f.hide?.length;
    if (hadFocus) (hidden.querySelector("button") || MetAgent.$("metagent-wallet-hide"))?.focus();
  }
  const filtered = MetAgent.$("metagent-wallet-filter-state");
  if (filtered) filtered.hidden = !isFiltered(f);
  const caption = MetAgent.$("metagent-wallet-filter-caption");
  if (caption) caption.textContent = filterCaption(f);
}

function bindFrame(section, wallet, handlers) {
  let debounce = null;
  const current = () => ({ ...(MetAgent.state.walletView?.filter || MetAgent.newWalletView().filter) });
  const apply = (changes) => {
    const f = { ...current(), ...changes };
    paintControls(f);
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
  const hintText = "Positions that were open on any day in this range. Leave one side empty for an open end.";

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

  // Hiding a token: from the input (a ticker or CA) or a row's button (its base token's mint)
  const hideInput = MetAgent.$("metagent-wallet-hide");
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

  for (const btn of MetAgent.$$(".metagent-wallet-seg-btn")) {
    btn.addEventListener("click", () => apply({ status: btn.dataset.status }));
  }
  for (const btn of MetAgent.$$(".metagent-wallet-chip")) {
    btn.addEventListener("click", () => {
      if (btn.dataset.range === "custom") {
        const open = customPanel?.hidden !== false;
        showCustom(open);
        if (open) {
          // A starting point: the last 7 days, or the range already applied
          const f = current();
          if (fromEl && !fromEl.value) fromEl.value = f.range === "custom" ? f.from : isoDay(new Date(Date.now() - 7 * 86400e3));
          if (toEl && !toEl.value) toEl.value = f.range === "custom" ? f.to : isoDay(new Date());
          fromEl?.focus();
        }
        return;
      }
      showCustom(false);
      apply({ range: btn.dataset.range, from: "", to: "" });
    });
  }

  const applyCustom = () => {
    const from = fromEl?.value || "";
    const to = toEl?.value || "";
    hint?.classList.remove("is-error");
    if (!from && !to) {
      if (hint) hint.textContent = "Pick a start date, an end date, or both.";
      hint?.classList.add("is-error");
      return;
    }
    if (from && to && from > to) {
      if (hint) hint.textContent = "The start date is after the end date.";
      hint?.classList.add("is-error");
      return;
    }
    if (hint) hint.textContent = hintText;
    showCustom(false);
    apply({ range: "custom", from, to });
    customBtn?.focus();
  };
  MetAgent.$("metagent-wallet-apply")?.addEventListener("click", applyCustom);
  for (const el of [fromEl, toEl]) el?.addEventListener("keydown", (e) => { if (e.key === "Enter") applyCustom(); });

  const clear = () => {
    clearTimeout(debounce);
    const f = MetAgent.newWalletView().filter;
    if (token) token.value = "";
    token?.removeAttribute("aria-invalid");
    if (hideInput) hideInput.value = "";
    hideInput?.removeAttribute("aria-invalid");
    if (fromEl) fromEl.value = "";
    if (toEl) toEl.value = "";
    showCustom(false);
    paintControls(f);
    handlers.onFilter(f);
  };
  MetAgent.$("metagent-wallet-clear")?.addEventListener("click", clear);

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
    const hideBtn = target?.closest?.(".metagent-wallet-row-hide");
    if (hideBtn) {
      if (!MetAgent.solana.isPublicKey(hideBtn.dataset.hide)) return;
      const rows = [...section.querySelectorAll(".metagent-wallet-row-link")];
      rowFocusAfterHide = Math.max(0, rows.indexOf(hideBtn.closest(".metagent-wallet-row")?.querySelector(".metagent-wallet-row-link")));
      hideToken(hideBtn.dataset.hide, hideBtn.dataset.label || MetAgent.truncateAddr(hideBtn.dataset.hide));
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

/**
 * Shows the wallet view for `wallet` in the widget's content area, building its frame when another
 * view (or another wallet) is there. handlers: { onFilter(filter), onPage(n), onRefresh(), onRetry(), onMore() }.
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
      MetAgent.$("metagent-wallet-from").value = f.from;
      MetAgent.$("metagent-wallet-to").value = f.to;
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
  // The list is rebuilt below (a reload, the strategies arriving): the focus goes back to the row at
  // the same position, so it never jumps to the top
  const listFocus = !!active?.closest?.("#metagent-wallet-list");
  const rowLinks = () => [...list.querySelectorAll(".metagent-wallet-row-link")];
  const focusedRow = listFocus ? rowLinks().indexOf(active.closest?.(".metagent-wallet-row")?.querySelector(".metagent-wallet-row-link")) : -1;
  const reply = v.pages[v.page];
  const latest = reply || v.pages[Math.max(0, ...Object.keys(v.pages).map(Number))];
  MetAgent.setHtml(MetAgent.$("metagent-wallet-summary"), summaryHtml(latest?.summary, reply?.positions));
  list.setAttribute("aria-busy", v.loading ? "true" : "false");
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
    const links = rowLinks();
    const same = focusedRow >= 0 && links.length ? links[Math.min(focusedRow, links.length - 1)] : null;
    (same || list.querySelector("a, button") || MetAgent.$("metagent-wallet-hide"))?.focus();
  }
  // A row was hidden: once the list has reloaded, the row now in its place (or the last one) gets the
  // focus, unless the user has moved on from where the reload left it (the hide field, or nowhere)
  if (rowFocusAfterHide != null && !v.loading && reply) {
    const links = rowLinks();
    const now = MetAgent.activeElement();
    const parked = !now || now === document.body || now === MetAgent.$("metagent-wallet-hide") || list.contains(now);
    if (parked && links.length) links[Math.min(rowFocusAfterHide, links.length - 1)].focus();
    rowFocusAfterHide = null;
  }
  paintControls(v.filter);
};
})();
