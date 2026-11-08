/* ──────────────────────────────────────────────────────────────
   MetAgent — Watchlist State & DOM Renderer
   Handles active watchlist items, copy-address chips,
   item removal, clear all, and async token metadata resolution.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Render active watchlist items in the Watchlist tab pane
MetAgent.renderWatchlist = function(pending) {
  const api = MetAgent.extApi;
  const listEl = document.getElementById("metagent-pending-notifs-list");
  const badgeEl = document.getElementById("metagent-notif-tab-badge");
  const headerText = document.getElementById("metagent-watchlist-header-text");
  const clearBtn = document.getElementById("metagent-btn-clear-watchlist");

  const items = pending || [];
  if (badgeEl) badgeEl.textContent = items.length;
  if (headerText) headerText.textContent = `Active Watchlist (${items.length})`;
  if (clearBtn) clearBtn.style.display = items.length > 0 ? "" : "none";

  if (!listEl) return;

  if (items.length === 0) {
    listEl.innerHTML = `
      <div class="metagent-watchlist-empty">
        <div class="metagent-watchlist-empty-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
          </svg>
        </div>
        <div class="metagent-watchlist-empty-title">No Tokens Watched</div>
        <div class="metagent-watchlist-empty-desc">
          When a token has no DLMM or no DAMM v2 pool yet, tap <b>"Notify me"</b> in the widget to get an alert when it is created.
        </div>
      </div>
    `;
    return;
  }

  // Built with DOM calls: symbols and names come from token creators
  const h = MetAgent.h;
  listEl.replaceChildren(...items.map((p) => {
    const ticker = p.symbol ? `$${String(p.symbol).toUpperCase()}` : "TOKEN";
    const poolType = MetAgent.normalizeAlertTarget(p.poolType); // also maps legacy "damm_v2"
    return h("div", { class: "metagent-watchlist-item", "data-mint": p.mint },
      h("div", { style: "min-width: 0; flex: 1;" },
        h("div", { style: "display: flex; align-items: baseline; gap: 7px; margin-bottom: 4px; overflow: hidden;" },
          h("span", { class: "metagent-watchlist-pill", text: ticker }),
          p.name && h("span", { style: "color: #E4E4E7; font-size: 11px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;", text: p.name }),
        ),
        h("div", {
          class: "metagent-copy-notif-addr", "data-mint": p.mint, role: "button", tabindex: "0", "aria-label": "Copy token address",
          style: "display: inline-flex; align-items: center; gap: 5px; color: #71717A; font-family: monospace; font-size: 9.5px; cursor: pointer; user-select: none; max-width: 100%; transition: color 0.15s ease;",
        },
          h("span", { class: "metagent-notif-addr-text", style: "overflow: hidden; text-overflow: ellipsis; white-space: nowrap;", text: MetAgent.truncateAddr(p.mint) }),
          MetAgent.icon("copy", { size: 10, style: "opacity: 0.7; flex-shrink: 0; pointer-events: none;" }),
        ),
      ),
      h("div", { style: "display: flex; align-items: center; gap: 6px;" },
        h("button", { class: `metagent-watchlist-type-chip is-${poolType}`, "data-mint": p.mint, "data-type": poolType, text: MetAgent.NOTIFY_TYPE_LABELS[poolType] }),
        h("button", { class: "metagent-watchlist-del-btn metagent-del-notif-btn", "data-mint": p.mint, "aria-label": "Remove from watchlist", text: "✕" }),
      ),
    );
  }));

  // Attach copy listeners for address chips
  listEl.querySelectorAll('.metagent-copy-notif-addr').forEach(el => {
    el.addEventListener('mouseenter', () => { el.style.color = 'var(--metagent-secondary-soft, #C4B5FD)'; });
    el.addEventListener('mouseleave', () => { el.style.color = '#71717A'; });
    // role="button": Enter and Space work like a click
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      el.click();
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const mintToCopy = el.getAttribute('data-mint');
      if (!mintToCopy) return;

      MetAgent.copyText(mintToCopy, {
        el: el.querySelector('.metagent-notif-addr-text'),
        show: (span) => {
          span.textContent = 'Copied ✓';
          span.style.color = 'var(--metagent-ok, #10B981)';
          span.style.fontWeight = 'bold';
        },
        ms: 1400,
      });
    });
  });

  // Attach cycle listeners for pool type chips (the list re-renders via MetAgent.watchlist.watch in src/runtime/listeners.js)
  listEl.querySelectorAll('.metagent-watchlist-type-chip').forEach(chip => {
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetMint = chip.getAttribute('data-mint');
      if (!targetMint) return;
      const currentType = chip.getAttribute('data-type') || 'all';
      const nextType = currentType === 'all' ? 'dlmm' : currentType === 'dlmm' ? 'damm' : 'all';

      MetAgent.watchlist.setTarget(targetMint, nextType);
    });
  });

  // Attach delete item listeners
  listEl.querySelectorAll('.metagent-del-notif-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetMint = btn.getAttribute('data-mint');
      if (!targetMint) return;
      MetAgent.watchlist.remove(targetMint);
    });
  });

  // Asynchronously resolve missing ticker/name for older entries
  const missing = items.filter(item => !item.symbol && !item.name);
  if (missing.length > 0) {
    missing.forEach(item => {
      // fast:false = one final answer, no progressive updates pushed to this tab
      api.runtime.sendMessage({ type: MetAgent.MSG.FETCH_POOLS, address: item.mint, addressKind: "mint", fast: false }, (resp) => {
        if (api.runtime.lastError) return;
        if (resp?.success && (resp.data?.tokenSymbol || resp.data?.tokenName)) {
          MetAgent.watchlist.fillMeta(item.mint, { symbol: resp.data.tokenSymbol, name: resp.data.tokenName });
        }
      });
    });
  }
};
