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
          When viewing a token with no pools, tap <b>"Notify me"</b> to schedule an alert for DLMM, DAMM v2, or both.
        </div>
      </div>
    `;
    return;
  }

  listEl.innerHTML = items.map((p, idx) => {
    const ticker = p.symbol ? `$${MetAgent.escapeHtml(String(p.symbol).toUpperCase())}` : "TOKEN";
    const coinName = MetAgent.escapeHtml(p.name || "");
    const shortAddr = MetAgent.escapeHtml(MetAgent.truncateAddr ? MetAgent.truncateAddr(p.mint) : p.mint);
    const safeMint = MetAgent.escapeHtml(p.mint);
    const poolType = (p.poolType || "all").toLowerCase();
    const typeLabel = poolType === "dlmm" ? "DLMM" : poolType === "damm" ? "DAMM v2" : "Both";

    return `
      <div class="metagent-watchlist-item" data-mint="${safeMint}">
        <div style="min-width: 0; flex: 1;">
          <div style="display: flex; align-items: baseline; gap: 7px; margin-bottom: 4px; overflow: hidden;">
            <span class="metagent-watchlist-pill">${ticker}</span>
            ${coinName ? `<span style="color: #E4E4E7; font-size: 11px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${coinName}">${coinName}</span>` : ""}
          </div>
          <div class="metagent-copy-notif-addr" data-mint="${safeMint}" role="button" tabindex="0" style="display: inline-flex; align-items: center; gap: 5px; color: #71717A; font-family: monospace; font-size: 9.5px; cursor: pointer; user-select: text; max-width: 100%; transition: color 0.15s ease;" title="Click to copy full address (${safeMint})">
            <span class="metagent-notif-addr-text" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${shortAddr}</span>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="opacity: 0.7; flex-shrink: 0; pointer-events: none;">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
          </div>
        </div>
        <div style="display: flex; align-items: center; gap: 6px;">
          <button class="metagent-watchlist-type-chip is-${poolType}" data-mint="${safeMint}" data-type="${poolType}" title="Click to cycle alert target: Both → DLMM → DAMM v2">
            ${typeLabel}
          </button>
          <button class="metagent-watchlist-del-btn metagent-del-notif-btn" data-mint="${safeMint}" data-idx="${idx}" title="Remove from watchlist">
            ✕
          </button>
        </div>
      </div>
    `;
  }).join("");

  // Attach copy listeners for address chips
  listEl.querySelectorAll('.metagent-copy-notif-addr').forEach(el => {
    el.addEventListener('mouseenter', () => { el.style.color = '#C4B5FD'; });
    el.addEventListener('mouseleave', () => { el.style.color = '#71717A'; });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const mintToCopy = el.getAttribute('data-mint');
      if (!mintToCopy) return;

      const copyPromise = (navigator.clipboard && navigator.clipboard.writeText)
        ? navigator.clipboard.writeText(mintToCopy)
        : new Promise((resolve, reject) => {
            try {
              const ta = document.createElement("textarea");
              ta.value = mintToCopy;
              ta.style.position = "fixed";
              ta.style.opacity = "0";
              document.body.appendChild(ta);
              ta.select();
              document.execCommand("copy");
              document.body.removeChild(ta);
              resolve();
            } catch (err) { reject(err); }
          });

      copyPromise.then(() => {
        const textSpan = el.querySelector('.metagent-notif-addr-text');
        const origText = textSpan ? textSpan.textContent : '';
        if (textSpan) {
          textSpan.textContent = 'Copied ✓';
          textSpan.style.color = '#10B981';
          textSpan.style.fontWeight = 'bold';
        }
        MetAgent.setStatus(`Copied ${mintToCopy.slice(0, 4)}...${mintToCopy.slice(-4)}`, "success");
        setTimeout(() => {
          if (textSpan) {
            textSpan.textContent = origText;
            textSpan.style.color = '';
            textSpan.style.fontWeight = '';
          }
        }, 1400);
      }).catch(() => {
        MetAgent.setStatus("Failed to copy", "error");
      });
    });
  });

  // Attach cycle listeners for pool type chips
  listEl.querySelectorAll('.metagent-watchlist-type-chip').forEach(chip => {
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetMint = chip.getAttribute('data-mint');
      if (!targetMint) return;
      const currentType = chip.getAttribute('data-type') || 'all';
      const nextType = currentType === 'all' ? 'dlmm' : currentType === 'dlmm' ? 'damm' : 'all';

      if (api && api.storage) {
        api.storage.local.get(['metagent_pending_notifs'], (res) => {
          const currentPending = res.metagent_pending_notifs || [];
          const item = currentPending.find(p => p.mint === targetMint || (p.mint && p.mint.toLowerCase() === targetMint.toLowerCase()));
          if (item) {
            item.poolType = nextType;
            api.storage.local.set({ metagent_pending_notifs: currentPending }, () => {
              MetAgent.renderWatchlist(currentPending);
              if (MetAgent.syncNotifyButtonState) {
                MetAgent.syncNotifyButtonState(currentPending);
              }
              const label = nextType === 'dlmm' ? 'DLMM' : nextType === 'damm' ? 'DAMM v2' : 'Both';
              MetAgent.setStatus(`Alert set to ${label} ✓`, "success");
            });
          }
        });
      }
    });
  });

  // Attach delete item listeners
  listEl.querySelectorAll('.metagent-del-notif-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetMint = btn.getAttribute('data-mint');
      if (!targetMint) return;
      MetAgent.removeWatchlistItem(targetMint);
    });
  });

  // Asynchronously resolve missing ticker/name for older entries
  const missing = items.filter(item => !item.symbol && !item.name);
  if (missing.length > 0 && api?.runtime) {
    missing.forEach(item => {
      api.runtime.sendMessage({ type: "METAGENT_FETCH_POOLS", address: item.mint }, (resp) => {
        if (resp?.success && (resp.data?.tokenSymbol || resp.data?.tokenName)) {
          let changed = false;
          if (resp.data.tokenSymbol && !item.symbol) { item.symbol = resp.data.tokenSymbol; changed = true; }
          if (resp.data.tokenName && !item.name) { item.name = resp.data.tokenName; changed = true; }
          if (changed && api?.storage?.local) {
            api.storage.local.get(['metagent_pending_notifs'], (freshRes) => {
              const freshPending = freshRes?.metagent_pending_notifs || [];
              const target = freshPending.find(p => p.mint === item.mint || (p.mint && p.mint.toLowerCase() === item.mint.toLowerCase()));
              if (target) {
                if (item.symbol) target.symbol = item.symbol;
                if (item.name) target.name = item.name;
                api.storage.local.set({ metagent_pending_notifs: freshPending }, () => {
                  if (MetAgent.state.isNotificationsOpen && MetAgent.loadNotificationsData) {
                    MetAgent.loadNotificationsData();
                  }
                });
              }
            });
          }
        }
      });
    });
  }
};

// Remove a single item from active watchlist
MetAgent.removeWatchlistItem = function(targetMint, callback) {
  const api = MetAgent.extApi;
  if (!api?.storage?.local) return;

  api.storage.local.get(['metagent_pending_notifs'], (storageRes) => {
    const currentPending = storageRes.metagent_pending_notifs || [];
    const updated = currentPending.filter(item => 
      item.mint !== targetMint && 
      item.mint?.toLowerCase() !== targetMint?.toLowerCase()
    );
    api.storage.local.set({ metagent_pending_notifs: updated }, () => {
      if (MetAgent.loadNotificationsData) {
        MetAgent.loadNotificationsData();
      }
      if (MetAgent.syncNotifyButtonState) {
        MetAgent.syncNotifyButtonState(updated);
      }
      MetAgent.setStatus("Removed notification", "idle");
      if (callback) callback(updated);
    });
  });
};

// Clear all active watchlist items
MetAgent.clearWatchlist = function(callback) {
  const api = MetAgent.extApi;
  if (!api?.storage?.local) return;

  api.storage.local.set({ metagent_pending_notifs: [] }, () => {
    if (MetAgent.loadNotificationsData) {
      MetAgent.loadNotificationsData();
    }
    if (MetAgent.syncNotifyButtonState) {
      MetAgent.syncNotifyButtonState([]);
    }
    MetAgent.setStatus("Watchlist cleared", "idle");
    if (callback) callback();
  });
};
