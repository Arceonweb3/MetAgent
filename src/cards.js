/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool Cards & Views
   Renders top Meteora pool cards, primary metrics, price warnings,
   token bar, and empty/error states
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.syncNotifyButtonState = function(pendingList) {
  const notifyBtn = document.querySelector('.metagent-notify-btn');
  if (!notifyBtn) return;
  const targetMint = notifyBtn.getAttribute('data-mint');
  if (!targetMint) return;
  const removeLink = document.querySelector('.metagent-remove-notif-link');

  const update = (pending) => {
    const list = pending || [];
    const scheduledItem = list.find(p => {
      if (!p || !p.mint) return false;
      const pMint = p.mint.toLowerCase();
      return pMint === targetMint.toLowerCase() ||
             (MetAgent.state.currentTokenMint && pMint === MetAgent.state.currentTokenMint.toLowerCase()) ||
             (MetAgent.state.currentMint && pMint === MetAgent.state.currentMint.toLowerCase());
    });

    const isScheduled = !!scheduledItem;
    const poolType = scheduledItem ? (scheduledItem.poolType || "all") : (notifyBtn.getAttribute('data-type') || "all");
    notifyBtn.setAttribute('data-type', poolType);

    // Synchronize selector pills in card
    const pillContainer = notifyBtn.closest('.metagent-notify-card') || document.querySelector('.metagent-notify-pills');
    if (pillContainer) {
      pillContainer.querySelectorAll('.metagent-type-pill').forEach(pill => {
        const type = pill.getAttribute('data-type') || 'all';
        pill.classList.toggle('active', type === poolType);
      });
    }

    if (removeLink) {
      removeLink.style.display = isScheduled ? "inline-block" : "none";
    }

    const typeLabel = poolType === "dlmm" ? "DLMM" : poolType === "damm" ? "DAMM v2" : "Both";

    if (isScheduled) {
      notifyBtn.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="margin-right: 6px; vertical-align: text-bottom;">
          <path d="M13.5 4.5L6.5 11.5L3 8" stroke="#10b981" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Scheduled (${typeLabel}) ✓</span>
      `;
      notifyBtn.style.opacity = "0.85";
      notifyBtn.style.color = "#10b981";
      notifyBtn.style.borderColor = "rgba(16, 185, 129, 0.35)";
      notifyBtn.style.background = "rgba(16, 185, 129, 0.12)";
      notifyBtn.disabled = true;
      notifyBtn.style.cursor = "default";
    } else {
      const btnSuffix = poolType === "dlmm" ? " (DLMM)" : poolType === "damm" ? " (DAMM v2)" : " (Both)";
      notifyBtn.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="margin-right: 6px; vertical-align: text-bottom;">
          <path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        </svg>
        <span>Notify me${btnSuffix}</span>
      `;
      notifyBtn.style.opacity = "";
      notifyBtn.style.color = "#C4B5FD";
      notifyBtn.style.borderColor = "rgba(139, 92, 246, 0.3)";
      notifyBtn.style.background = "rgba(139, 92, 246, 0.15)";
      notifyBtn.disabled = false;
      notifyBtn.style.cursor = "pointer";
    }
  };

  if (Array.isArray(pendingList)) {
    update(pendingList);
  } else {
    const api = MetAgent.extApi;
    api?.storage?.local?.get(['metagent_pending_notifs'], (res) => {
      update(res?.metagent_pending_notifs || []);
    });
  }
};

MetAgent.renderNoPools = function(mint, symbol, name) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  const tokenMint = mint || MetAgent.state.currentTokenMint || MetAgent.state.currentMint || "";
  const tokenSymbol = symbol || MetAgent.state.currentTokenSymbol || "";
  const tokenName = name || MetAgent.state.currentTokenName || "";

  content.innerHTML = `
    <div class="metagent-empty">
      <div class="metagent-empty-icon">
        <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
          <circle cx="16" cy="16" r="12" stroke="#5c5c5c" stroke-width="1.5" stroke-dasharray="4 3"/>
          <path d="M12 20L20 12M12 12L20 20" stroke="#5c5c5c" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </div>
      <p class="metagent-empty-title">${tokenMint ? (tokenSymbol ? `No Pools for $${MetAgent.escapeHtml(tokenSymbol)}` : "No Meteora Pools Found") : "No Token Detected"}</p>
      <p class="metagent-empty-sub">${tokenName ? `${MetAgent.escapeHtml(tokenName)} · ` : ""}${tokenMint ? MetAgent.escapeHtml(MetAgent.truncateAddr(tokenMint)) : "Navigate to a token or screener page"}</p>
      ${tokenMint ? `
      <div class="metagent-empty-actions">
        <a class="metagent-action-btn metagent-search-meteora-btn" href="https://app.meteora.ag/?search=${encodeURIComponent(tokenMint)}" target="_blank" rel="noopener noreferrer">
          Search on Meteora ↗
        </a>
        <div class="metagent-notify-card">
          <div class="metagent-notify-choice-row">
            <span class="metagent-notify-label">Alert on</span>
            <div class="metagent-notify-pills" role="radiogroup" aria-label="Notification pool type">
              <button type="button" class="metagent-type-pill active" data-type="all" title="Notify on either DLMM or DAMM v2 pool">Both</button>
              <button type="button" class="metagent-type-pill" data-type="dlmm" title="Notify only when a DLMM pool is created">DLMM</button>
              <button type="button" class="metagent-type-pill" data-type="damm" title="Notify only when a DAMM v2 pool is created">DAMM v2</button>
            </div>
          </div>
          <button class="metagent-action-btn metagent-notify-btn" data-mint="${MetAgent.escapeHtml(tokenMint)}" data-symbol="${MetAgent.escapeHtml(tokenSymbol)}" data-name="${MetAgent.escapeHtml(tokenName)}" data-type="all">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" style="margin-right: 6px; vertical-align: text-bottom;">
              <path d="M8 15a2 2 0 002-2H6a2 2 0 002 2zM14 11V7a6 6 0 10-12 0v4l-2 2v1h16v-1l-2-2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
            </svg>
            <span class="metagent-notify-btn-text">Notify me (Both)</span>
          </button>
          <button class="metagent-remove-notif-link" type="button" data-mint="${MetAgent.escapeHtml(tokenMint)}" style="display: none;">
            Remove alert
          </button>
        </div>
      </div>` : `
      <a class="metagent-action-btn" href="https://app.meteora.ag" target="_blank" rel="noopener noreferrer">
        Explore Meteora ↗
      </a>
      `}
    </div>
  `;
  
  const notifyBtn = content.querySelector('.metagent-notify-btn');
  const removeLink = content.querySelector('.metagent-remove-notif-link');
  const pillButtons = content.querySelectorAll('.metagent-type-pill');
  const api = MetAgent.extApi;

  if (tokenMint) {
    // Initial sync against storage
    MetAgent.syncNotifyButtonState();

    // Backfill symbol/name in storage if missing
    if (api && api.storage) {
      api.storage.local.get(['metagent_pending_notifs'], (res) => {
        const pending = res.metagent_pending_notifs || [];
        const existing = pending.find(p => p.mint === tokenMint || (p.mint && p.mint.toLowerCase() === tokenMint.toLowerCase()));
        if (existing && ((!existing.symbol && tokenSymbol) || (!existing.name && tokenName))) {
          existing.symbol = existing.symbol || tokenSymbol;
          existing.name = existing.name || tokenName;
          api.storage.local.set({ metagent_pending_notifs: pending });
        }
      });
    }

    // Pill click listeners (switch between Both, DLMM, and DAMM v2)
    pillButtons.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const selectedType = btn.getAttribute('data-type') || 'all';
        pillButtons.forEach(b => b.classList.toggle('active', b === btn));
        if (notifyBtn) {
          notifyBtn.setAttribute('data-type', selectedType);
        }

        // If this token is already scheduled, update storage directly
        if (api && api.storage) {
          api.storage.local.get(['metagent_pending_notifs'], (res) => {
            const pending = res.metagent_pending_notifs || [];
            const existing = pending.find(p => p.mint === tokenMint || (p.mint && p.mint.toLowerCase() === tokenMint.toLowerCase()));
            if (existing) {
              existing.poolType = selectedType;
              api.storage.local.set({ metagent_pending_notifs: pending }, () => {
                MetAgent.syncNotifyButtonState(pending);
                const typeLabel = selectedType === 'dlmm' ? 'DLMM' : selectedType === 'damm' ? 'DAMM v2' : 'Both';
                MetAgent.setStatus(`Alert set to ${typeLabel} ✓`, "success");
                if (MetAgent.state.isNotificationsOpen && MetAgent.loadNotificationsData) {
                  MetAgent.loadNotificationsData();
                }
              });
            } else {
              MetAgent.syncNotifyButtonState(pending);
            }
          });
        }
      });
    });

    // Remove alert link listener
    if (removeLink) {
      removeLink.addEventListener('click', (e) => {
        e.stopPropagation();
        if (MetAgent.removeWatchlistItem) {
          MetAgent.removeWatchlistItem(tokenMint, (remaining) => {
            MetAgent.syncNotifyButtonState(remaining);
            MetAgent.setStatus("Alert removed", "idle");
          });
        }
      });
    }

    // Notify me button listener
    if (notifyBtn) {
      notifyBtn.addEventListener('click', () => {
        const targetMint = notifyBtn.getAttribute('data-mint') || tokenMint;
        const targetSymbol = notifyBtn.getAttribute('data-symbol') || MetAgent.state.currentTokenSymbol || "";
        const targetName = notifyBtn.getAttribute('data-name') || MetAgent.state.currentTokenName || "";
        const targetType = notifyBtn.getAttribute('data-type') || 'all';
        if (!targetMint) return;

        if (api && api.storage) {
          api.storage.local.get(['metagent_pending_notifs', 'metagent_tg_token', 'metagent_tg_chat_id', 'metagent_browser_notifs_enabled'], (res) => {
            const pending = res.metagent_pending_notifs || [];
            const tgToken = res.metagent_tg_token || MetAgent.DEFAULT_TELEGRAM_BOT_TOKEN || "";
            const tgChat = res.metagent_tg_chat_id || MetAgent.DEFAULT_TELEGRAM_CHAT_ID || "";
            const hasTg = !!(tgToken && tgChat);
            const browserEnabled = res.metagent_browser_notifs_enabled !== false; // Default true!

            const existingIndex = pending.findIndex(p => p.mint === targetMint || (p.mint && p.mint.toLowerCase() === targetMint.toLowerCase()));
            if (existingIndex === -1) {
              pending.push({
                mint: targetMint,
                symbol: targetSymbol,
                name: targetName,
                poolType: targetType,
                addedAt: Date.now(),
                tabId: MetAgent.state.tabId
              });
              
              const updates = { metagent_pending_notifs: pending };
              if (res.metagent_browser_notifs_enabled === undefined) {
                updates.metagent_browser_notifs_enabled = true;
              }

              api.storage.local.set(updates, () => {
                MetAgent.syncNotifyButtonState(pending);
                const typeLabel = targetType === 'dlmm' ? 'DLMM' : targetType === 'damm' ? 'DAMM v2' : 'Both';
                MetAgent.setStatus(`Scheduled ${typeLabel} ✓`, "success");
                
                if (MetAgent.state.isNotificationsOpen) {
                  MetAgent.loadNotificationsData();
                }
                
                // Trigger immediate background check
                api.runtime?.sendMessage?.({ action: "check_now" });

                // If user has explicitly disabled browser notifs OR notifications are blocked in browser settings, and has no Telegram, prompt settings
                const isPermissionBlocked = MetAgent.state.notificationPermission === "denied";
                if (!hasTg && (!browserEnabled || isPermissionBlocked)) {
                  MetAgent.openNotificationsModal();
                  if (isPermissionBlocked) {
                    MetAgent.setStatus("⚠️ Unblock notifications in browser settings", "error");
                  } else {
                    MetAgent.setStatus("Enable alerts below", "info");
                  }
                } else if (isPermissionBlocked && browserEnabled) {
                  MetAgent.setStatus(`Scheduled ${typeLabel} ✓ (Note: Browser alerts blocked in settings)`, "info");
                }
              });
            } else {
              // Already scheduled: update pool type and metadata
              pending[existingIndex].poolType = targetType;
              if ((!pending[existingIndex].symbol && targetSymbol) || (!pending[existingIndex].name && targetName)) {
                pending[existingIndex].symbol = pending[existingIndex].symbol || targetSymbol;
                pending[existingIndex].name = pending[existingIndex].name || targetName;
              }
              api.storage.local.set({ metagent_pending_notifs: pending }, () => {
                if (MetAgent.state.isNotificationsOpen) MetAgent.loadNotificationsData();
                MetAgent.syncNotifyButtonState(pending);
              });
            }
          });
        }
      });
    }
  }

  MetAgent.showLoading(false);
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) filterDot.style.display = MetAgent.isFilterActive() ? "inline-block" : "none";
};

MetAgent.renderPoolsView = function() {
  const content = document.getElementById("metagent-content");
  if (!content) return;

  const { cachedAllPools, currentMint, cachedBenchmarkPrice, cachedMarketCap, filterState } = MetAgent.state;
  if (!cachedAllPools || cachedAllPools.length === 0) {
    MetAgent.renderNoPools(MetAgent.state.currentTokenMint || currentMint, MetAgent.state.currentTokenSymbol, MetAgent.state.currentTokenName);
    return;
  }

  const resolvedMint = cachedAllPools[0]?._tokenMint || currentMint;
  const tokenSymbol = cachedAllPools[0]?.baseToken?.symbol || "";
  const mintShort = MetAgent.truncateAddr(resolvedMint);
  const totalCount = cachedAllPools.length;

  // Resolve token market cap from state or pool data
  let resolvedMarketCap = cachedMarketCap || null;
  if (!resolvedMarketCap && Array.isArray(cachedAllPools)) {
    const withMc = cachedAllPools.find((p) => (p.marketCap != null && p.marketCap > 0) || (p.fdv != null && p.fdv > 0));
    if (withMc) resolvedMarketCap = withMc.marketCap || withMc.fdv || null;
  }

  const filteredPools = MetAgent.getFilteredAndSortedPools();
  const displayPools = filteredPools.slice(0, filterState.topN);

  // Update active filter indicator dot
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) {
    filterDot.style.display = MetAgent.isFilterActive() ? "block" : "none";
  }

  let html = `
    <div class="metagent-token-bar">
      <span class="metagent-token-addr" id="metagent-copy-mint" title="Click to copy mint: ${MetAgent.escapeHtml(resolvedMint)}">
        ${tokenSymbol ? `<strong>${MetAgent.escapeHtml(tokenSymbol)}</strong> · ` : ""}${MetAgent.escapeHtml(mintShort)}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" opacity="0.6">
          <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
          <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
        </svg>
      </span>
      <div class="metagent-token-bar-right">
        ${resolvedMarketCap != null ? `<span class="metagent-market-ref" title="Token Market Capitalization">mc: <strong>${MetAgent.formatUSD(resolvedMarketCap)}</strong></span>` : ""}
        <span class="metagent-pool-count">${totalCount} pool${totalCount !== 1 ? "s" : ""}</span>
      </div>
    </div>
  `;

  // If filters are currently active, show a subtle 1-line hint with a quick reset link
  if (MetAgent.isFilterActive()) {
    html += `
      <div class="metagent-active-filter-strip">
        <span>Showing <strong>${displayPools.length}</strong> of ${filteredPools.length} pools</span>
        <button class="metagent-strip-filter-link" id="metagent-open-filter-strip">Edit Filters</button>
      </div>
    `;
  }

  if (displayPools.length === 0) {
    html += `
      <div class="metagent-empty">
        <p class="metagent-empty-title">No pools match current filters</p>
        <p class="metagent-empty-sub">Try changing pool type or disabling filters</p>
        <button class="metagent-action-btn" id="metagent-clear-filters">Reset Filters</button>
      </div>
    `;
  } else {
    displayPools.forEach((pool, i) => {
      const feeRateStr = pool.fee24hPct != null && pool.fee24hPct > 0 ? MetAgent.formatFeeRate(pool.fee24hPct) : "—";
      const feeUsdStr = MetAgent.formatUSD(pool.fee24h);
      const volStr = MetAgent.formatUSD(pool.volume24h);
      const tvlStr = MetAgent.formatUSD(pool.tvl);
      const priceStr = MetAgent.formatPrice(pool.price);
      const changeStr = MetAgent.formatPctChange(pool.priceChange24h);

      const isTop = i === 0;
      const badgeSlug = pool.type.toLowerCase().replace(/\s+/g, "-");
      const gapSign = pool.priceGapPct != null ? (pool.priceGapPct > 0 ? "+" : "") : "";
      const gapStr = pool.priceGapPct != null ? `${gapSign}${pool.priceGapPct.toFixed(1)}%` : "0.0%";

      let priceDiffTileClass = "";
      let priceDiffColorClass = "";
      if (pool.priceWarning === "severe") {
        priceDiffTileClass = "metagent-tile-warning-severe";
        priceDiffColorClass = "metagent-gap-severe-text";
      } else if (pool.priceWarning === "mild") {
        priceDiffTileClass = "metagent-tile-warning-mild";
        priceDiffColorClass = "metagent-gap-mild-text";
      }

      html += `
        <div class="metagent-pool-card ${isTop ? "metagent-pool-top" : ""}" data-card-addr="${MetAgent.escapeHtml(pool.address)}">
          <!-- Card Header: Title + Type + Top Badge + Address + Price + Trade Button -->
          <div class="metagent-card-head">
            <div class="metagent-head-left">
              <div class="metagent-head-title-row">
                <span class="metagent-pool-name" title="${MetAgent.escapeHtml(pool.name)}">${MetAgent.escapeHtml(pool.name)}</span>
                <span class="metagent-type-badge metagent-badge-${badgeSlug}">${pool.type}</span>
                ${isTop ? '<span class="metagent-top-badge">TOP</span>' : ""}
              </div>
              <div class="metagent-head-sub-row">
                <span class="metagent-card-addr" data-copy-addr="${MetAgent.escapeHtml(pool.address)}" title="Click to copy pool address: ${MetAgent.escapeHtml(pool.address)}">
                  <span>${MetAgent.escapeHtml(MetAgent.truncateAddr(pool.address))}</span>
                  <svg width="7.5" height="7.5" viewBox="0 0 12 12" fill="none" opacity="0.6">
                    <rect x="3.5" y="3.5" width="6" height="6" rx="1" stroke="currentColor" stroke-width="1.2"/>
                    <path d="M2.5 8.5H2C1.44772 8.5 1 8.05228 1 7.5V2C1 1.44772 1.44772 1 2 1H7.5C8.05228 1 8.5 1.44772 8.5 2V2.5" stroke="currentColor" stroke-width="1.2"/>
                  </svg>
                </span>
                <span class="metagent-head-price" title="Pool token price">${priceStr}</span>
              </div>
            </div>
            <div class="metagent-head-right">
              <a class="metagent-quick-trade" href="${MetAgent.escapeHtml(pool.meteoraUrl)}" target="_blank" rel="noopener noreferrer" title="Open pool on Meteora">
                <span>Trade</span>
                <svg width="7.5" height="7.5" viewBox="0 0 10 10" fill="none">
                  <path d="M2 8L8 2M8 2H3.5M8 2V6.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </a>
            </div>
          </div>

          <!-- Price Dislocation Alert Banner (Shown when severe/mild gap detected) -->
          ${pool.priceWarning !== "none" ? `
            <div class="metagent-warning-banner metagent-warning-${pool.priceWarning}" title="${MetAgent.escapeHtml(pool.priceWarningText)}">
              <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
                <path d="M8 1L1 14h14L8 1zm0 3.5l4.5 8.5H3.5L8 4.5zM7.25 7h1.5v3h-1.5V7zm0 4h1.5v1.5h-1.5V11z"/>
              </svg>
              <span>Price gap: <strong>${gapStr}</strong> vs benchmark</span>
            </div>
          ` : ""}

          <!-- Bento Metric Tiles: 4 Columns x 2 Rows -->
          <div class="metagent-bento-grid">
            <!-- Row 1: Core Yield & Volume Performance -->
            <div class="metagent-tile metagent-tile-yield" title="24h Fee to TVL ratio (Daily yield %)">
              <span class="metagent-tile-lbl">24H FEES/TVL</span>
              <span class="metagent-tile-val metagent-yield-color">${feeRateStr}</span>
            </div>
            <div class="metagent-tile" title="Total USD fees collected in past 24 hours">
              <span class="metagent-tile-lbl">24H FEES</span>
              <span class="metagent-tile-val metagent-fees-color">${feeUsdStr}</span>
            </div>
            <div class="metagent-tile" title="24h Trading Volume">
              <span class="metagent-tile-lbl">VOLUME</span>
              <span class="metagent-tile-val">${volStr}</span>
            </div>
            <div class="metagent-tile" title="Total Value Locked">
              <span class="metagent-tile-lbl">TVL</span>
              <span class="metagent-tile-val">${tvlStr}</span>
            </div>

            <!-- Row 2: Architecture & Market Dynamics -->
            <div class="metagent-tile" title="Base pool fee tier">
              <span class="metagent-tile-lbl">BASE FEE</span>
              <span class="metagent-tile-val">${pool.feeTierPct != null ? `${MetAgent.escapeHtml(pool.feeTierPct)}%` : "—"}</span>
            </div>
            <div class="metagent-tile metagent-tile-binstep" title="DLMM price bin step">
              <span class="metagent-tile-lbl">BIN STEP</span>
              <span class="metagent-tile-val metagent-bin-color">${pool.binStep != null ? MetAgent.escapeHtml(pool.binStep) : "—"}</span>
            </div>
            <div class="metagent-tile" title="24h Price Change">
              <span class="metagent-tile-lbl">24H CHANGE</span>
              <span class="metagent-tile-val ${pool.priceChange24h > 0 ? "metagent-green" : pool.priceChange24h < 0 ? "metagent-red" : ""}">${changeStr || "—"}</span>
            </div>
            <div class="metagent-tile ${priceDiffTileClass}" title="Pool price difference vs market benchmark">
              <span class="metagent-tile-lbl">PRICE DIFF</span>
              <span class="metagent-tile-val ${priceDiffColorClass}">${gapStr}</span>
            </div>
          </div>
        </div>
      `;
    });
  }

  content.innerHTML = html;
  MetAgent.showLoading(false);

  // Copy pool address handlers inside cards
  content.querySelectorAll("[data-copy-addr]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const addr = el.getAttribute("data-copy-addr");
      if (addr && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(addr).then(() => {
          const original = el.innerHTML;
          el.innerHTML = `<span>Copied!</span>`;
          setTimeout(() => {
            el.innerHTML = original;
          }, 1200);
        }).catch(() => {});
      }
    });
  });

  // Edit filters link handler
  document.getElementById("metagent-open-filter-strip")?.addEventListener("click", MetAgent.openFilterModal);

  // Reset filters handler
  document.getElementById("metagent-clear-filters")?.addEventListener("click", () => {
    MetAgent.resetFilterState();
    MetAgent.updateFilterModalUI();
    MetAgent.renderPoolsView();
  });

  // Copy Token Mint
  document.getElementById("metagent-copy-mint")?.addEventListener("click", () => {
    if (resolvedMint && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(resolvedMint).then(() => {
        const addrEl = document.getElementById("metagent-copy-mint");
        if (addrEl) {
          const original = addrEl.innerHTML;
          addrEl.innerHTML = `<strong>Copied!</strong>`;
          setTimeout(() => {
            addrEl.innerHTML = original;
          }, 1200);
        }
      }).catch(() => {});
    }
  });
};

MetAgent.renderError = function(err) {
  const content = document.getElementById("metagent-content");
  if (!content) return;
  content.innerHTML = `
    <div class="metagent-empty">
      <p class="metagent-empty-title" style="color:#F43F5E;">Error</p>
      <p class="metagent-empty-sub">${MetAgent.escapeHtml(err)}</p>
      <button class="metagent-action-btn" id="metagent-retry">Retry Scan</button>
    </div>
  `;
  MetAgent.showLoading(false);
  document.getElementById("metagent-retry")?.addEventListener("click", () => {
    const s = MetAgent.state;
    s.currentMint = null;
    s.cachedAllPools = [];
    s.cachedBenchmarkPrice = null;
    MetAgent.scan();
  });
};
