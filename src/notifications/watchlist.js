/* ──────────────────────────────────────────────────────────────
   MetAgent — Watchlist State & DOM Renderer
   Chain-aware watched tokens across Solana (Meteora) and all 5
   Delta Liquidity EVM chains. Handles copy-address chips, per-venue
   pool-type cycling, removal, clear all, and metadata backfill.
   ────────────────────────────────────────────────────────────── */

import { MSG, ask } from "../shared/protocol.js";
import { getChain, normalizeChainSlug } from "../shared/chains.js";
import { NOTIFY_TYPE_LABELS, normalizeAlertTarget } from "../shared/pools.js";
import { h, html, setHtml } from "../config.js";
import { truncateAddr } from "../formatters.js";
import { $ } from "../ui/shadow.js";
import { icon, iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { watchlist } from "./storage.js";

// Remember (chain, address) pairs we already tried resolving metadata for
const metaAttempted = new Set();

// Render active watchlist items in the Watchlist tab pane
export function renderWatchlist(pending) {
  const listEl = $("metagent-pending-notifs-list");
  const badgeEl = $("metagent-notif-tab-badge");
  const headerText = $("metagent-watchlist-header-text");
  const clearBtn = $("metagent-btn-clear-watchlist");

  const items = pending || [];
  if (badgeEl) badgeEl.textContent = String(items.length);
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
          When a token has no DLMM, DAMM v2, Uniswap V4, or V3 pool yet, tap <b>"Notify me"</b> in the widget to get an alert when it is created.
        </div>
      </div>
    `);
    return;
  }

  // Built with DOM calls: symbols and names come from token creators
  listEl.replaceChildren(...items.map((p) => {
    const addr = p.address || p.mint;
    const chainSlug = normalizeChainSlug(p.chain) || "solana";
    const chainObj = getChain(chainSlug);
    const ticker = p.symbol ? `$${String(p.symbol).toUpperCase()}` : "TOKEN";
    const poolType = normalizeAlertTarget(p.poolType); // also maps legacy "damm_v2"
    return h("div", { class: "metagent-watchlist-item", "data-addr": addr, "data-mint": addr, "data-chain": chainSlug },
      h("div", { class: "metagent-watchlist-main" },
        h("div", { class: "metagent-watchlist-head" },
          h("span", { class: `metagent-chain-badge is-${chainSlug}`, text: chainObj?.badge || "SOL" }),
          h("span", { class: "metagent-watchlist-pill", text: ticker }),
          p.name && h("span", { class: "metagent-watchlist-name", text: p.name }),
        ),
        h("div", {
          class: "metagent-copy-notif-addr", "data-addr": addr, "data-mint": addr, role: "button", tabindex: "0", "aria-label": "Copy token address",
        },
          h("span", { class: "metagent-notif-addr-text", text: truncateAddr(addr) }),
          icon("copy", { size: 10, className: "metagent-watchlist-copy-icon" }),
        ),
      ),
      h("div", { class: "metagent-watchlist-actions" },
        h("button", { class: `metagent-watchlist-type-chip is-${poolType}`, "data-addr": addr, "data-mint": addr, "data-chain": chainSlug, "data-type": poolType, text: NOTIFY_TYPE_LABELS[poolType] }),
        h("button", { class: "metagent-watchlist-del-btn metagent-del-notif-btn", "data-addr": addr, "data-mint": addr, "data-chain": chainSlug, "aria-label": "Remove from watchlist", text: "✕" }),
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
      const addrToCopy = el.getAttribute("data-addr") || el.getAttribute("data-mint");
      if (!addrToCopy) return;

      copyText(addrToCopy, {
        el: el.querySelector(".metagent-notif-addr-text"),
        show: (span) => {
          span.textContent = "Copied ✓";
          span.classList.add("is-copied");
        },
        ms: 1400,
      });
    });
  });

  // Attach cycle listeners for pool type chips (per-venue cycle; re-renders via watchlist.watch)
  listEl.querySelectorAll(".metagent-watchlist-type-chip").forEach((chip) => {
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetAddr = chip.getAttribute("data-addr") || chip.getAttribute("data-mint");
      const targetChain = chip.getAttribute("data-chain") || "solana";
      if (!targetAddr) return;
      const currentType = chip.getAttribute("data-type") || "all";
      const isDelta = getChain(targetChain)?.venue === "delta";
      const nextType = isDelta
        ? (currentType === "all" ? "v4" : currentType === "v4" ? "v3" : "all")
        : (currentType === "all" ? "dlmm" : currentType === "dlmm" ? "damm" : "all");

      watchlist.setTarget(targetAddr, targetChain, nextType);
    });
  });

  // Attach delete item listeners
  listEl.querySelectorAll(".metagent-del-notif-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetAddr = btn.getAttribute("data-addr") || btn.getAttribute("data-mint");
      const targetChain = btn.getAttribute("data-chain") || "solana";
      if (!targetAddr) return;
      watchlist.remove(targetAddr, targetChain);
    });
  });

  // Asynchronously resolve missing ticker/name for older entries (once per (chain, addr) per session)
  const missing = items.filter((item) => {
    const addr = item.address || item.mint;
    const chainSlug = normalizeChainSlug(item.chain) || "solana";
    return addr && !item.symbol && !item.name && !metaAttempted.has(`${chainSlug}:${addr.toLowerCase()}`);
  });
  for (const item of missing) {
    const addr = item.address || item.mint;
    const chainSlug = normalizeChainSlug(item.chain) || "solana";
    const isDelta = getChain(chainSlug)?.venue === "delta";
    metaAttempted.add(`${chainSlug}:${addr.toLowerCase()}`);
    // fast:false = one fresh final answer: no cached reply, nothing pushed to this tab later
    ask({
      type: MSG.FETCH_POOLS,
      address: addr,
      chain: chainSlug,
      addressKind: isDelta ? "token" : "mint",
      fast: false,
    }).then((resp) => {
      if (resp?.success && (resp.data?.tokenSymbol || resp.data?.tokenName)) {
        watchlist.fillMeta(addr, chainSlug, { symbol: resp.data.tokenSymbol, name: resp.data.tokenName });
      }
    }, () => {});
  }
}
