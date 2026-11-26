/* ──────────────────────────────────────────────────────────────
   MetAgent — Watchlist State & DOM Renderer
   Handles active watchlist items, copy-address chips,
   item removal, clear all, and async token metadata resolution.
   ────────────────────────────────────────────────────────────── */

import { MSG, ask, isContextAlive } from "../shared/protocol.js";
import { NOTIFY_TYPE_LABELS, normalizeAlertTarget } from "../shared/pools.js";
import { h, html, setHtml } from "../config.js";
import { truncateAddr } from "../formatters.js";
import { $ } from "../ui/shadow.js";
import { icon, iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { watchlist } from "./storage.js";

// Bounded metadata backfill: only mints that resolved cleanly stay in metaDone so transient
// errors can retry later, while metaInFlight prevents duplicate concurrent lookups.
const META_CONCURRENCY = 2;
const META_DONE_MAX = 500;
const META_TIMEOUT_MS = 15_000;
const metaDone = new Set();
const metaInFlight = new Set();
const metaQueue = [];
let metaRunning = 0;

function drainMetaQueue() {
  while (metaRunning < META_CONCURRENCY && metaQueue.length > 0) {
    if (!isContextAlive()) {
      metaQueue.length = 0;
      return;
    }
    const mint = metaQueue.shift();
    if (!mint || metaDone.has(mint) || metaInFlight.has(mint)) continue;
    metaInFlight.add(mint);
    metaRunning++;
    ask({ type: MSG.FETCH_TOKEN_META, mint }, { timeoutMs: META_TIMEOUT_MS })
      .then((resp) => {
        if (resp?.success) {
          if (resp.tokenSymbol || resp.tokenName) {
            watchlist.fillMeta(mint, { symbol: resp.tokenSymbol, name: resp.tokenName });
          }
          // Only suppress further retries this session when the lookup actually succeeded
          if (!resp.failed) {
            if (metaDone.size >= META_DONE_MAX) metaDone.delete(metaDone.values().next().value);
            metaDone.add(mint);
          }
        }
      }, () => {})
      .finally(() => {
        metaInFlight.delete(mint);
        metaRunning--;
        drainMetaQueue();
      });
  }
}

// Render active watchlist items in the Watchlist tab pane
export function renderWatchlist(pending) {
  const listEl = $("metagent-pending-notifs-list");
  const badgeEl = $("metagent-notif-tab-badge");
  const headerText = $("metagent-watchlist-header-text");
  const clearBtn = $("metagent-btn-clear-watchlist");

  const items = pending || [];
  if (badgeEl) badgeEl.textContent = items.length;
  if (headerText) headerText.textContent = `Active Watchlist (${items.length})`;
  if (clearBtn) clearBtn.style.display = items.length > 0 ? "" : "none";

  if (!listEl) return;

  if (items.length === 0) {
    setHtml(listEl, html`
      <div class="metagent-watchlist-empty">
        <div class="metagent-watchlist-empty-icon">
          ${iconHtml("bellOutline", { size: 22 })}
        </div>
        <div class="metagent-watchlist-empty-title">No Tokens Watched</div>
        <div class="metagent-watchlist-empty-desc">
          When a token has no DLMM or no DAMM v2 pool yet, tap <b>"Notify me"</b> in the widget to get an alert when it is created.
        </div>
      </div>
    `);
    return;
  }

  // Built with DOM calls: symbols and names come from token creators
  listEl.replaceChildren(...items.map((p) => {
    const ticker = p.symbol ? `$${String(p.symbol).toUpperCase()}` : "TOKEN";
    const poolType = normalizeAlertTarget(p.poolType); // also maps legacy "damm_v2"
    return h("div", { class: "metagent-watchlist-item", "data-mint": p.mint },
      h("div", { class: "metagent-watchlist-main" },
        h("div", { class: "metagent-watchlist-head" },
          h("span", { class: "metagent-watchlist-pill", text: ticker }),
          p.name && h("span", { class: "metagent-watchlist-name", text: p.name }),
        ),
        h("div", {
          class: "metagent-copy-notif-addr", "data-mint": p.mint, role: "button", tabindex: "0", "aria-label": "Copy token address",
        },
          h("span", { class: "metagent-notif-addr-text", text: truncateAddr(p.mint) }),
          icon("copy", { size: 10, className: "metagent-watchlist-copy-icon" }),
        ),
      ),
      h("div", { class: "metagent-watchlist-actions" },
        h("button", { class: `metagent-watchlist-type-chip is-${poolType}`, "data-mint": p.mint, "data-type": poolType, text: NOTIFY_TYPE_LABELS[poolType] }),
        h("button", { class: "metagent-watchlist-del-btn metagent-del-notif-btn", "data-mint": p.mint, "aria-label": "Remove from watchlist", text: "✕" }),
      ),
    );
  }));

  // Attach copy listeners for address chips
  listEl.querySelectorAll(".metagent-copy-notif-addr").forEach((el) => {
    // role="button": Enter and Space work like a click
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      el.click();
    });
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const mintToCopy = el.getAttribute("data-mint");
      if (!mintToCopy) return;

      copyText(mintToCopy, {
        el: el.querySelector(".metagent-notif-addr-text"),
        show: (span) => {
          span.textContent = "Copied ✓";
          span.classList.add("is-copied");
        },
        ms: 1400,
      });
    });
  });

  // Attach cycle listeners for pool type chips (the list re-renders via watchlist.watch in src/runtime/listeners.js)
  listEl.querySelectorAll(".metagent-watchlist-type-chip").forEach((chip) => {
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetMint = chip.getAttribute("data-mint");
      if (!targetMint) return;
      const currentType = chip.getAttribute("data-type") || "all";
      const nextType = currentType === "all" ? "dlmm" : currentType === "dlmm" ? "damm" : "all";

      watchlist.setTarget(targetMint, nextType);
    });
  });

  // Attach delete item listeners
  listEl.querySelectorAll(".metagent-del-notif-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetMint = btn.getAttribute("data-mint");
      if (!targetMint) return;
      watchlist.remove(targetMint);
    });
  });

  // Asynchronously resolve missing ticker/name with bounded concurrency (never triggers alerts)
  const missing = items.filter((item) => !item.symbol && !item.name && !metaDone.has(item.mint) && !metaInFlight.has(item.mint));
  for (const item of missing) {
    if (!metaQueue.includes(item.mint)) metaQueue.push(item.mint);
  }
  drainMetaQueue();
}
