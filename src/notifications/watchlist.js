import { MSG, ask, isContextAlive } from "../shared/protocol.js";
import { NOTIFY_TYPE_LABELS, normalizeAlertTarget } from "../shared/pools.js";
import { h, html, setHtml } from "../config.js";
import { truncateAddr } from "../formatters.js";
import { $ } from "../ui/shadow.js";
import { icon, iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { watchlist } from "./storage.js";

const ALERT_TARGETS = Object.keys(NOTIFY_TYPE_LABELS);
const META_CONCURRENCY = 2, META_DONE_MAX = 500, META_TIMEOUT_MS = 15_000;
const metaDone = new Set(), metaInFlight = new Set(), metaQueue = [];
let metaRunning = 0;

function drainMetaQueue() {
  while (metaRunning < META_CONCURRENCY && metaQueue.length > 0) {
    if (!isContextAlive()) { metaQueue.length = 0; return; }
    const mint = metaQueue.shift();
    if (!mint || metaDone.has(mint) || metaInFlight.has(mint)) continue;
    metaInFlight.add(mint);
    metaRunning++;
    ask({ type: MSG.FETCH_TOKEN_META, mint }, { timeoutMs: META_TIMEOUT_MS })
      .then((resp) => {
        if (!resp?.success) return;
        if (resp.tokenSymbol || resp.tokenName) watchlist.fillMeta(mint, { symbol: resp.tokenSymbol, name: resp.tokenName });
        if (!resp.failed) {
          if (metaDone.size >= META_DONE_MAX) metaDone.delete(metaDone.values().next().value);
          metaDone.add(mint);
        }
      }, () => {})
      .finally(() => { metaInFlight.delete(mint); metaRunning--; drainMetaQueue(); });
  }
}

export function renderWatchlist(pending) {
  const listEl = $("metagent-pending-notifs-list"), headerText = $("metagent-watchlist-header-text"), clearBtn = $("metagent-btn-clear-watchlist");
  const items = pending || [];
  if (headerText) headerText.textContent = `Active Watchlist (${items.length})`;
  if (clearBtn) clearBtn.style.display = items.length > 0 ? "" : "none";
  if (!listEl) return;

  if (!items.length) {
    setHtml(listEl, html`
      <div class="metagent-watchlist-empty">
        <div class="metagent-watchlist-empty-icon">${iconHtml("bellOutline", { size: 22 })}</div>
        <div class="metagent-watchlist-empty-title">No Tokens Watched</div>
        <div class="metagent-watchlist-empty-desc">
          When a token has no pool yet, tap <b>"Notify me"</b> or the bell of a pool type in the widget to get an alert when one is created.
        </div>
      </div>`);
    return;
  }

  listEl.replaceChildren(...items.map((p) => {
    const ticker = p.symbol ? `$${String(p.symbol).toUpperCase()}` : "TOKEN";
    const poolType = normalizeAlertTarget(p.poolType);
    return h("div", { class: "metagent-watchlist-item", "data-mint": p.mint },
      h("div", { class: "metagent-watchlist-main" },
        h("div", { class: "metagent-watchlist-head" },
          h("span", { class: "metagent-watchlist-pill", text: ticker }),
          p.name && h("span", { class: "metagent-watchlist-name", text: p.name })),
        h("div", { class: "metagent-copy-notif-addr", "data-mint": p.mint, role: "button", tabindex: "0", "aria-label": "Copy token address" },
          h("span", { class: "metagent-notif-addr-text", text: truncateAddr(p.mint) }),
          icon("copy", { size: 10, className: "metagent-watchlist-copy-icon" }))),
      h("div", { class: "metagent-watchlist-actions" },
        h("button", { class: `metagent-watchlist-type-chip is-${poolType}`, "data-mint": p.mint, "data-type": poolType, text: NOTIFY_TYPE_LABELS[poolType] }),
        h("button", { class: "metagent-watchlist-del-btn metagent-del-notif-btn", "data-mint": p.mint, "aria-label": "Remove from watchlist", text: "✕" })));
  }));

  listEl.querySelectorAll(".metagent-copy-notif-addr").forEach((el) => {
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.click(); } });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const mint = el.getAttribute("data-mint");
      if (mint) copyText(mint, { el: el.querySelector(".metagent-notif-addr-text"), show: (span) => { span.textContent = "Copied ✓"; span.classList.add("is-copied"); }, ms: 1400 });
    });
  });

  listEl.querySelectorAll(".metagent-watchlist-type-chip").forEach((chip) => chip.addEventListener("click", (e) => {
    e.stopPropagation();
    const mint = chip.getAttribute("data-mint");
    if (!mint) return;
    const cur = chip.getAttribute("data-type") || "all";
    watchlist.setTarget(mint, ALERT_TARGETS[(ALERT_TARGETS.indexOf(cur) + 1) % ALERT_TARGETS.length]);
  }));

  listEl.querySelectorAll(".metagent-del-notif-btn").forEach((btn) => btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const mint = btn.getAttribute("data-mint");
    if (mint) watchlist.remove(mint);
  }));

  for (const item of items) {
    if (!item.symbol && !item.name && !metaDone.has(item.mint) && !metaInFlight.has(item.mint) && !metaQueue.includes(item.mint)) metaQueue.push(item.mint);
  }
  drainMetaQueue();
}
