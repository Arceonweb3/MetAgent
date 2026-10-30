/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter & Sort Modal Component
   Centered popup modal, preset chips, dynamic bin step grid,
   threshold inputs, safety guards, and UI sync logic
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.createFilterModal = function() {
  const existing = document.getElementById("metagent-modal-overlay");
  if (existing) existing.remove();

  const modalEl = document.createElement("div");
  modalEl.id = "metagent-modal-overlay";
  modalEl.className = "metagent-modal-overlay";
  modalEl.style.display = "none";
  modalEl.innerHTML = `
    <div class="metagent-modal-card" id="metagent-modal-card">
      <!-- Modal Header -->
      <div class="metagent-modal-header">
        <div class="metagent-modal-title-wrap">
          <div class="metagent-modal-icon-badge">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M2.5 4h11M4.5 8h7M6.5 12h3" stroke="#FF5A1F" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <div>
            <div class="metagent-modal-title">Filter &amp; Sort Pools</div>
            <div class="metagent-modal-subtitle">Configure pool view and liquidity guards</div>
          </div>
        </div>
        <button class="metagent-btn-icon metagent-modal-close-btn" id="metagent-close-modal" title="Close Filter Dialog">
          <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
            <path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </button>
      </div>

      <!-- Modal Body -->
      <div class="metagent-modal-body">
        <!-- 2-Column Row: Pool Type + Top N -->
        <div class="metagent-modal-grid-2">
          <div class="metagent-fsection">
            <div class="metagent-flabel">Pool Architecture</div>
            <div class="metagent-fgroup" data-group="poolType">
              <button class="metagent-fbtn active" data-val="all">All</button>
              <button class="metagent-fbtn" data-val="dlmm">DLMM</button>
              <button class="metagent-fbtn" data-val="damm_v2">DAMM v2</button>
            </div>
          </div>
          <div class="metagent-fsection">
            <div class="metagent-flabel">Pools Shown</div>
            <div class="metagent-fgroup" data-group="topN">
              <button class="metagent-fbtn active" data-val="3">Top 3</button>
              <button class="metagent-fbtn" data-val="5">Top 5</button>
              <button class="metagent-fbtn" data-val="10">Top 10</button>
              <button class="metagent-fbtn" data-val="all">All</button>
            </div>
          </div>
        </div>

        <!-- Section: Sort By -->
        <div class="metagent-fsection">
          <div class="metagent-flabel">Sort By</div>
          <div class="metagent-fgroup" data-group="sortBy">
            <button class="metagent-fbtn active" data-val="volume">Volume</button>
            <button class="metagent-fbtn" data-val="fees">24h Fees</button>
            <button class="metagent-fbtn" data-val="ratio">Fees/TVL</button>
            <button class="metagent-fbtn" data-val="tvl">TVL</button>
          </div>
        </div>

        <!-- Section: Specific Bin Step Filter -->
        <div class="metagent-filter-card" id="metagent-binstep-card">
          <div class="metagent-flabel-row">
            <div class="metagent-flabel-wrap">
              <span class="metagent-flabel">Bin Step</span>
              <span class="metagent-flabel-hint">Multi-select</span>
            </div>
            <span class="metagent-flabel-sub" id="metagent-binstep-active-txt">All Steps</span>
          </div>
          <div class="metagent-binstep-grid" id="metagent-chips-binstep">
            <!-- Dynamically populated in updateFilterModalUI with 5x2 checkbox tiles -->
          </div>
        </div>

        <!-- Section: Base Fee Tier (Multi-select Grid) -->
        <div class="metagent-filter-card" id="metagent-basefee-card">
          <div class="metagent-flabel-row">
            <div class="metagent-flabel-wrap">
              <span class="metagent-flabel">Base Fee Tier</span>
              <span class="metagent-flabel-hint">Multi-select</span>
            </div>
            <span class="metagent-flabel-sub" id="metagent-basefee-active-txt">All Fees</span>
          </div>
          <div class="metagent-fee-grid" id="metagent-chips-basefee">
            <!-- Dynamically populated in updateFilterModalUI with Meteora DLMM tiers -->
          </div>
        </div>

        <!-- Section: Min 24h Fees / TVL Yield (Interactive Slider + Real-Time Match Counter) -->
        <div class="metagent-filter-card" id="metagent-ratio-card">
          <div class="metagent-flabel-row">
            <div class="metagent-flabel-wrap">
              <span class="metagent-flabel">Min 24h Fees / TVL</span>
              <span class="metagent-ratio-match-badge" id="metagent-ratio-match-badge">All pools match</span>
            </div>
            <div class="metagent-ratio-stat-wrap">
              <span class="metagent-flabel-sub" id="metagent-ratio-active-txt">Any Yield</span>
              <span class="metagent-ratio-apr-sub" id="metagent-ratio-apr-txt"></span>
            </div>
          </div>

          <!-- Slider Range Input -->
          <div class="metagent-slider-wrap">
            <input
              type="range"
              class="metagent-range-slider"
              id="metagent-slider-ratio"
              min="0"
              max="10"
              step="0.05"
              value="0"
            />
            <div class="metagent-slider-ticks">
              <span>0%</span>
              <span>0.25%</span>
              <span>0.5%</span>
              <span>1%</span>
              <span>2%</span>
              <span>5%</span>
              <span>10%+</span>
            </div>
          </div>

          <!-- Realistic Quick-Snap Presets -->
          <div class="metagent-preset-group metagent-ratio-presets" id="metagent-chips-minratio">
            <button class="metagent-preset-btn metagent-chip active" data-minratio="0">Any</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.05">0.05%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.1">0.1%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.25">0.25%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.5">0.5%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="1">1.0%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="2">2.0%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="5">5.0%</button>
          </div>
        </div>

        <!-- Section: Min 24h Volume -->
        <div class="metagent-filter-card">
          <div class="metagent-flabel-row">
            <span class="metagent-flabel">Min 24h Volume</span>
            <span class="metagent-flabel-sub" id="metagent-vol-active-txt">Any Volume</span>
          </div>
          <div class="metagent-filter-control-row">
            <div class="metagent-preset-group" id="metagent-chips-minvol">
              <button class="metagent-preset-btn metagent-chip active" data-minvol="0">Any</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="1000">$1K+</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="10000">$10K+</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="50000">$50K+</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="100000">$100K+</button>
            </div>
            <div class="metagent-custom-input-wrap" title="Enter custom minimum volume in USD">
              <span class="metagent-custom-prefix">$</span>
              <input type="number" class="metagent-custom-input" id="metagent-input-minvol" placeholder="Custom" min="0" step="1000" />
            </div>
          </div>
        </div>

        <!-- Section: Safety & Conditions -->
        <div class="metagent-fsection">
          <div class="metagent-flabel">Safety &amp; Liquidity Guards</div>
          <div class="metagent-conditions-grid">
            <label class="metagent-condition-card">
              <input type="checkbox" id="metagent-chk-tvl" />
              <span class="metagent-check-custom"></span>
              <span class="metagent-condition-text">
                <strong>Only Active Liquidity</strong>
                <span>Exclude dust (TVL &ge; $1)</span>
              </span>
            </label>
            <label class="metagent-condition-card">
              <input type="checkbox" id="metagent-chk-gapped" />
              <span class="metagent-check-custom"></span>
              <span class="metagent-condition-text">
                <strong>Hide Gapped Pools</strong>
                <span>Filter &gt;${MetAgent.PRICE_GAP_WARN_PCT}% price diff</span>
              </span>
            </label>
            <label class="metagent-condition-card metagent-condition-card-wide" id="metagent-card-quotes" title="Allow only pools paired with authentic SOL/WSOL, USDC, USDT or verified majors">
              <input type="checkbox" id="metagent-chk-quotes" />
              <span class="metagent-check-custom"></span>
              <span class="metagent-condition-text">
                <strong>Verified Quotes Only (SOL, USDC, USDT)</strong>
                <span>Filter out scam tokens &amp; unusual quote assets</span>
              </span>
            </label>
          </div>
        </div>
      </div>

      <!-- Modal Footer -->
      <div class="metagent-modal-footer">
        <button class="metagent-btn-freset" id="metagent-btn-freset">Reset Defaults</button>
        <button class="metagent-btn-fapply" id="metagent-btn-fapply">Apply Filters</button>
      </div>
    </div>
  `;

  document.body.appendChild(modalEl);
  MetAgent.state.modalOverlayEl = modalEl;

  // Modal event listeners
  modalEl.querySelector("#metagent-close-modal")?.addEventListener("click", MetAgent.closeFilterModal);

  modalEl.addEventListener("click", (e) => {
    if (e.target === modalEl) MetAgent.closeFilterModal();
  });

  modalEl.querySelector("#metagent-btn-fapply")?.addEventListener("click", () => {
    const s = MetAgent.state;
    s.filterState.poolType = s.draftFilterState.poolType;
    s.filterState.binSteps = [...(s.draftFilterState.binSteps || ["all"])];
    s.filterState.baseFees = [...(s.draftFilterState.baseFees || ["all"])];
    s.filterState.minVolume = s.draftFilterState.minVolume;
    s.filterState.minFeeTvlRatio = s.draftFilterState.minFeeTvlRatio;
    s.filterState.onlyWithTvl = s.draftFilterState.onlyWithTvl;
    s.filterState.hideGapped = s.draftFilterState.hideGapped;
    s.filterState.onlyTrustedQuotes = s.draftFilterState.onlyTrustedQuotes;
    s.filterState.sortBy = s.draftFilterState.sortBy;
    s.filterState.topN = s.draftFilterState.topN;
    MetAgent.closeFilterModal();
    MetAgent.renderPoolsView();
  });

  modalEl.querySelector("#metagent-btn-freset")?.addEventListener("click", () => {
    MetAgent.resetFilterState();
    MetAgent.updateFilterModalUI();
  });

  // Segmented button click listeners in filter modal
  modalEl.querySelectorAll(".metagent-fgroup").forEach((group) => {
    const groupName = group.getAttribute("data-group");
    group.querySelectorAll(".metagent-fbtn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-val");
        const s = MetAgent.state;
        if (groupName === "topN") {
          s.draftFilterState.topN = val === "all" ? 999 : parseInt(val, 10);
        } else if (groupName === "poolType") {
          s.draftFilterState.poolType = val;
          if (val === "damm_v2") {
            s.draftFilterState.binSteps = ["all"];
            // If baseFees contains fee tiers that don't have an active DAMM v2 pool, sanitize
            if (Array.isArray(s.draftFilterState.baseFees) && !s.draftFilterState.baseFees.includes("all")) {
              const dammPools = (s.cachedAllPools || []).filter((p) => p.type === "DAMM v2");
              const activeDammFees = new Set(
                dammPools
                  .filter((p) => p.feeTierPct != null && !isNaN(p.feeTierPct))
                  .map((p) => String(Number(parseFloat(p.feeTierPct).toFixed(4))))
              );
              s.draftFilterState.baseFees = s.draftFilterState.baseFees.filter((f) => activeDammFees.has(String(f)));
              if (s.draftFilterState.baseFees.length === 0) {
                s.draftFilterState.baseFees = ["all"];
              }
            }
          } else if (val === "dlmm") {
            const dlmmPools = (s.cachedAllPools || []).filter((p) => p.type === "DLMM");
            // If baseFees contains fee tiers that don't have an active DLMM pool, sanitize
            if (Array.isArray(s.draftFilterState.baseFees) && !s.draftFilterState.baseFees.includes("all")) {
              const activeDlmmFees = new Set(
                dlmmPools
                  .filter((p) => p.feeTierPct != null && !isNaN(p.feeTierPct))
                  .map((p) => String(Number(parseFloat(p.feeTierPct).toFixed(4))))
              );
              s.draftFilterState.baseFees = s.draftFilterState.baseFees.filter((f) => activeDlmmFees.has(String(f)));
              if (s.draftFilterState.baseFees.length === 0) {
                s.draftFilterState.baseFees = ["all"];
              }
            }
            // If binSteps contains bin steps that don't have an active DLMM pool, sanitize
            if (Array.isArray(s.draftFilterState.binSteps) && !s.draftFilterState.binSteps.includes("all")) {
              const activeDlmmBins = new Set(
                dlmmPools
                  .filter((p) => p.binStep != null && !isNaN(p.binStep))
                  .map((p) => String(Number(p.binStep)))
              );
              s.draftFilterState.binSteps = s.draftFilterState.binSteps.filter((b) => activeDlmmBins.has(String(b)));
              if (s.draftFilterState.binSteps.length === 0) {
                s.draftFilterState.binSteps = ["all"];
              }
            }
          }
        } else {
          s.draftFilterState[groupName] = val;
        }
        MetAgent.updateFilterModalUI();
      });
    });
  });

  // Bin step chips (multi-select toggle via event delegation - DLMM only)
  modalEl.querySelector("#metagent-chips-binstep")?.addEventListener("click", (e) => {
    const s = MetAgent.state;
    if (s.draftFilterState.poolType === "damm_v2") return;
    const chip = e.target.closest(".metagent-chip");
    if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
    const val = chip.getAttribute("data-binstep");
    if (!val) return;

    if (!Array.isArray(s.draftFilterState.binSteps)) {
      s.draftFilterState.binSteps = ["all"];
    }

    if (val === "all") {
      s.draftFilterState.binSteps = ["all"];
    } else {
      s.draftFilterState.binSteps = s.draftFilterState.binSteps.filter((b) => b !== "all");
      const idx = s.draftFilterState.binSteps.indexOf(val);
      if (idx >= 0) {
        s.draftFilterState.binSteps.splice(idx, 1);
      } else {
        s.draftFilterState.binSteps.push(val);
      }
      if (s.draftFilterState.binSteps.length === 0) {
        s.draftFilterState.binSteps = ["all"];
      }
    }

    MetAgent.updateFilterModalUI();
  });

  // Base fee chips (multi-select toggle via event delegation)
  modalEl.querySelector("#metagent-chips-basefee")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".metagent-chip");
    if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
    const val = chip.getAttribute("data-basefee");
    if (!val) return;
    const s = MetAgent.state;

    if (!Array.isArray(s.draftFilterState.baseFees)) {
      s.draftFilterState.baseFees = ["all"];
    }

    if (val === "all") {
      s.draftFilterState.baseFees = ["all"];
    } else {
      s.draftFilterState.baseFees = s.draftFilterState.baseFees.filter((b) => b !== "all");
      const idx = s.draftFilterState.baseFees.indexOf(val);
      if (idx >= 0) {
        s.draftFilterState.baseFees.splice(idx, 1);
      } else {
        s.draftFilterState.baseFees.push(val);
      }
      if (s.draftFilterState.baseFees.length === 0) {
        s.draftFilterState.baseFees = ["all"];
      }
    }

    MetAgent.updateFilterModalUI();
  });

  // Min 24h Fees/TVL Yield % range slider
  modalEl.querySelector("#metagent-slider-ratio")?.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value) || 0;
    MetAgent.state.draftFilterState.minFeeTvlRatio = val;
    const pct = (Math.min(10, val) / 10) * 100;
    e.target.style.background = `linear-gradient(90deg, #FF5A1F 0%, #D946EF ${pct}%, rgba(255, 255, 255, 0.1) ${pct}%)`;
    MetAgent.updateFilterModalUI();
  });

  // Min 24h Fees/TVL Yield % presets delegation
  modalEl.querySelector("#metagent-chips-minratio")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".metagent-chip, .metagent-preset-btn");
    if (!chip) return;
    MetAgent.state.draftFilterState.minFeeTvlRatio = parseFloat(chip.getAttribute("data-minratio")) || 0;
    MetAgent.updateFilterModalUI();
  });

  // Min volume input
  modalEl.querySelector("#metagent-input-minvol")?.addEventListener("input", (e) => {
    MetAgent.state.draftFilterState.minVolume = Math.max(0, parseFloat(e.target.value) || 0);
    MetAgent.updateFilterModalUI();
  });

  // Min volume presets delegation
  modalEl.querySelector("#metagent-chips-minvol")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".metagent-chip, .metagent-preset-btn");
    if (!chip) return;
    MetAgent.state.draftFilterState.minVolume = parseFloat(chip.getAttribute("data-minvol")) || 0;
    MetAgent.updateFilterModalUI();
  });

  // Checkboxes inside filter modal
  modalEl.querySelector("#metagent-chk-tvl")?.addEventListener("change", (e) => {
    MetAgent.state.draftFilterState.onlyWithTvl = e.target.checked;
  });

  modalEl.querySelector("#metagent-chk-gapped")?.addEventListener("change", (e) => {
    MetAgent.state.draftFilterState.hideGapped = e.target.checked;
  });

  modalEl.querySelector("#metagent-chk-quotes")?.addEventListener("change", (e) => {
    MetAgent.state.draftFilterState.onlyTrustedQuotes = e.target.checked;
  });

  // Close on Escape key (bound once: the modal is re-created with the widget)
  if (!MetAgent._filterEscBound) {
    MetAgent._filterEscBound = true;
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && MetAgent.state.isFilterMenuOpen) {
        MetAgent.closeFilterModal();
      }
    });
  }

  return modalEl;
};

MetAgent.openFilterModal = function() {
  const s = MetAgent.state;
  if (s.isSettingsOpen && MetAgent.closeSettingsModal) MetAgent.closeSettingsModal();
  if (s.isNotificationsOpen && MetAgent.closeNotificationsModal) MetAgent.closeNotificationsModal();
  s.isFilterMenuOpen = true;
  s.draftFilterState = {
    ...s.filterState,
    binSteps: [...(s.filterState.binSteps || ["all"])],
    baseFees: [...(s.filterState.baseFees || ["all"])],
  };
  const overlay = document.getElementById("metagent-modal-overlay") || MetAgent.createFilterModal();
  MetAgent.updateFilterModalUI();
  overlay.classList.add("metagent-modal-open");
  overlay.style.display = "flex";
};

MetAgent.closeFilterModal = function() {
  const s = MetAgent.state;
  s.isFilterMenuOpen = false;
  s.draftFilterState = {
    ...s.filterState,
    binSteps: [...(s.filterState.binSteps || ["all"])],
    baseFees: [...(s.filterState.baseFees || ["all"])],
  };
  const overlay = document.getElementById("metagent-modal-overlay");
  if (overlay) {
    overlay.classList.remove("metagent-modal-open");
    overlay.style.display = "none";
  }
};

MetAgent.toggleFilterModal = function() {
  if (MetAgent.state.isFilterMenuOpen) {
    MetAgent.closeFilterModal();
  } else {
    MetAgent.openFilterModal();
  }
};

MetAgent.updateFilterModalUI = function() {
  const overlay = document.getElementById("metagent-modal-overlay");
  if (!overlay) return;
  const { draftFilterState, cachedAllPools } = MetAgent.state;

  // Update active bin step label (supports multi-select & DLMM-only check)
  const isDammV2 = draftFilterState.poolType === "damm_v2";
  const isDlmm = draftFilterState.poolType === "dlmm";
  const binStepCard = document.getElementById("metagent-binstep-card");
  if (binStepCard) {
    binStepCard.classList.toggle("is-disabled", isDammV2);
  }

  const binStepHint = document.querySelector("#metagent-binstep-card .metagent-flabel-hint");
  if (binStepHint) {
    binStepHint.textContent = isDammV2 ? "DLMM Only" : (isDlmm ? "Active DLMM" : "Multi-select");
  }

  const binStepTxt = document.getElementById("metagent-binstep-active-txt");
  if (binStepTxt) {
    if (isDammV2) {
      binStepTxt.innerHTML = '<span class="metagent-disabled-tag">N/A (DLMM Only)</span>';
    } else if (isDlmm) {
      const dlmmPools = cachedAllPools.filter((p) => p.type === "DLMM");
      if (dlmmPools.length === 0) {
        binStepTxt.innerHTML = '<span class="metagent-disabled-tag">0 DLMM Pools</span>';
      } else {
        const curBins = draftFilterState.binSteps || ["all"];
        if (curBins.includes("all") || curBins.length === 0) {
          binStepTxt.textContent = "All Steps";
        } else if (curBins.length === 1) {
          binStepTxt.textContent = `Bin ${curBins[0]}`;
        } else {
          const sorted = [...curBins].map(Number).sort((a, b) => a - b);
          binStepTxt.textContent = `Bins (${sorted.length}): ${sorted.join(", ")}`;
        }
      }
    } else {
      const curBins = draftFilterState.binSteps || ["all"];
      if (curBins.includes("all") || curBins.length === 0) {
        binStepTxt.textContent = "All Steps";
      } else if (curBins.length === 1) {
        binStepTxt.textContent = `Bin ${curBins[0]}`;
      } else {
        const sorted = [...curBins].map(Number).sort((a, b) => a - b);
        binStepTxt.textContent = `Bins (${sorted.length}): ${sorted.join(", ")}`;
      }
    }
  }

  // Populate bin steps dynamically with 5-column checkbox tiles + live pool indicators
  const binChipsContainer = document.getElementById("metagent-chips-binstep");
  if (binChipsContainer) {
    const standardBins = [10, 20, 25, 50, 80, 100, 125, 200, 400];
    const poolBins = new Set(standardBins);
    const liveBinCounts = new Map();

    const binPools = isDammV2
      ? []
      : (isDlmm
        ? cachedAllPools.filter((p) => p.type === "DLMM")
        : cachedAllPools);

    binPools.forEach((p) => {
      if (p.binStep != null && !isNaN(p.binStep)) {
        const num = Number(p.binStep);
        poolBins.add(num);
        liveBinCounts.set(num, (liveBinCounts.get(num) || 0) + 1);
      }
    });

    // Auto-prune draft bin steps if any selected bin step is now invalid under DLMM
    if (isDlmm && Array.isArray(draftFilterState.binSteps) && !draftFilterState.binSteps.includes("all")) {
      const validBins = draftFilterState.binSteps.filter((b) => (liveBinCounts.get(Number(b)) || 0) > 0);
      if (validBins.length !== draftFilterState.binSteps.length) {
        draftFilterState.binSteps = validBins.length > 0 ? validBins : ["all"];
      }
    }

    const curBins = draftFilterState.binSteps || ["all"];
    curBins.forEach((b) => {
      if (b !== "all" && !isNaN(Number(b))) poolBins.add(Number(b));
    });
    const sortedBins = Array.from(poolBins).sort((a, b) => a - b);
    const isAllActive = curBins.includes("all") || curBins.length === 0;

    let html = `
      <button class="metagent-binstep-chip metagent-chip metagent-binstep-all ${isAllActive ? 'active' : ''}" data-binstep="all" title="Show all bin steps (no filter)">
        <span class="metagent-checkbox-box ${isAllActive ? 'checked' : ''}">
          ${isAllActive ? `<svg width="7.5" height="7.5" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.5L4.5 8.5L9.5 3.5" stroke="#FFA066" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` : ''}
        </span>
        <span class="metagent-binstep-val">All</span>
      </button>
    `;

    sortedBins.forEach((b) => {
      const isActive = !isAllActive && curBins.includes(String(b));
      const poolCount = liveBinCounts.get(b) || 0;
      const isDisabled = isDlmm && poolCount === 0;
      const title = isDisabled
        ? `Bin Step ${b} (No DLMM pools)`
        : `Bin Step ${b}${poolCount > 0 ? ` (${poolCount} active pool${poolCount === 1 ? '' : 's'})` : ''}`;

      html += `
        <button class="metagent-binstep-chip metagent-chip ${isActive ? 'active' : ''} ${poolCount > 0 ? 'has-pools' : ''} ${isDisabled ? 'is-disabled' : ''}" data-binstep="${b}" title="${title}" ${isDisabled ? 'disabled' : ''}>
          <span class="metagent-checkbox-box ${isActive ? 'checked' : ''}">
            ${isActive ? `<svg width="7.5" height="7.5" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.5L4.5 8.5L9.5 3.5" stroke="#FFA066" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` : ''}
          </span>
          <span class="metagent-binstep-val">${b}</span>
          ${poolCount > 0 ? `<span class="metagent-binstep-pool-dot" title="${poolCount} active pool(s)"></span>` : ''}
        </button>
      `;
    });

    binChipsContainer.innerHTML = html;
  }

  // Base Fee multi-select grid with Meteora DLMM official standard tiers
  const baseFeeContainer = document.getElementById("metagent-chips-basefee");
  if (baseFeeContainer) {
    // Official Meteora DLMM standard base fee tiers
    const standardBaseFees = [
      0.01, 0.02, 0.03, 0.04, 0.05,
      0.1, 0.15, 0.2, 0.25, 0.3,
      0.4, 0.5, 0.8, 1, 1.5, 2, 3, 5
    ];
    const poolBaseFees = new Set(standardBaseFees);
    const liveFeeCounts = new Map();

    const feePools = isDammV2
      ? cachedAllPools.filter((p) => p.type === "DAMM v2")
      : (isDlmm
        ? cachedAllPools.filter((p) => p.type === "DLMM")
        : cachedAllPools);

    feePools.forEach((p) => {
      if (p.feeTierPct != null && !isNaN(p.feeTierPct)) {
        const num = Number(parseFloat(p.feeTierPct).toFixed(4));
        poolBaseFees.add(num);
        liveFeeCounts.set(num, (liveFeeCounts.get(num) || 0) + 1);
      }
    });

    // Auto-prune draft base fees if any selected fee is now invalid under DAMM v2 or DLMM
    if ((isDammV2 || isDlmm) && Array.isArray(draftFilterState.baseFees) && !draftFilterState.baseFees.includes("all")) {
      const validFees = draftFilterState.baseFees.filter((f) => (liveFeeCounts.get(Number(f)) || 0) > 0);
      if (validFees.length !== draftFilterState.baseFees.length) {
        draftFilterState.baseFees = validFees.length > 0 ? validFees : ["all"];
      }
    }

    const curBaseFees = draftFilterState.baseFees || ["all"];
    curBaseFees.forEach((f) => {
      if (f !== "all" && !isNaN(Number(f))) poolBaseFees.add(Number(f));
    });
    const sortedBaseFees = Array.from(poolBaseFees).sort((a, b) => a - b);
    const isAllBaseFee = curBaseFees.includes("all") || curBaseFees.length === 0;

    let feeHtml = `
      <button class="metagent-fee-chip metagent-chip metagent-fee-all ${isAllBaseFee ? 'active' : ''}" data-basefee="all" title="Show all base fees (no filter)">
        <span class="metagent-checkbox-box ${isAllBaseFee ? 'checked' : ''}">
          ${isAllBaseFee ? `<svg width="7.5" height="7.5" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.5L4.5 8.5L9.5 3.5" stroke="#FFA066" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` : ''}
        </span>
        <span class="metagent-fee-val">All</span>
      </button>
    `;

    sortedBaseFees.forEach((fee) => {
      const isActive = !isAllBaseFee && curBaseFees.includes(String(fee));
      const poolCount = liveFeeCounts.get(fee) || 0;
      const isDisabled = (isDammV2 || isDlmm) && poolCount === 0;
      const title = isDisabled
        ? `Base Fee ${fee}% (No ${isDammV2 ? 'DAMM v2' : 'DLMM'} pools)`
        : `Base Fee ${fee}%${poolCount > 0 ? ` (${poolCount} active pool${poolCount === 1 ? '' : 's'})` : ''}`;

      feeHtml += `
        <button class="metagent-fee-chip metagent-chip ${isActive ? 'active' : ''} ${poolCount > 0 ? 'has-pools' : ''} ${isDisabled ? 'is-disabled' : ''}" data-basefee="${fee}" title="${title}" ${isDisabled ? 'disabled' : ''}>
          <span class="metagent-checkbox-box ${isActive ? 'checked' : ''}">
            ${isActive ? `<svg width="7.5" height="7.5" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.5L4.5 8.5L9.5 3.5" stroke="#FFA066" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` : ''}
          </span>
          <span class="metagent-fee-val">${fee}%</span>
          ${poolCount > 0 ? `<span class="metagent-fee-pool-dot" title="${poolCount} active pool(s)"></span>` : ''}
        </button>
      `;
    });

    baseFeeContainer.innerHTML = feeHtml;
  }

  // Base Fee card header hint & active label
  const baseFeeHint = document.querySelector("#metagent-basefee-card .metagent-flabel-hint");
  if (baseFeeHint) {
    baseFeeHint.textContent = isDammV2 ? "Active DAMM v2" : (isDlmm ? "Active DLMM" : "Multi-select");
  }

  const baseFeeActiveTxt = document.getElementById("metagent-basefee-active-txt");
  const curBaseFees = draftFilterState.baseFees || ["all"];
  const isAllBaseFee = curBaseFees.includes("all") || curBaseFees.length === 0;

  if (baseFeeActiveTxt) {
    if (isDammV2) {
      const dammPools = cachedAllPools.filter((p) => p.type === "DAMM v2");
      if (dammPools.length === 0) {
        baseFeeActiveTxt.innerHTML = '<span class="metagent-disabled-tag">0 DAMM v2 Pools</span>';
      } else if (isAllBaseFee) {
        baseFeeActiveTxt.textContent = "All Fees";
      } else if (curBaseFees.length === 1) {
        baseFeeActiveTxt.textContent = `${curBaseFees[0]}% Base Fee`;
      } else {
        const sorted = [...curBaseFees].map(Number).sort((a, b) => a - b);
        baseFeeActiveTxt.textContent = `${sorted.map((f) => `${f}%`).join(", ")}`;
      }
    } else if (isDlmm) {
      const dlmmPools = cachedAllPools.filter((p) => p.type === "DLMM");
      if (dlmmPools.length === 0) {
        baseFeeActiveTxt.innerHTML = '<span class="metagent-disabled-tag">0 DLMM Pools</span>';
      } else if (isAllBaseFee) {
        baseFeeActiveTxt.textContent = "All Fees";
      } else if (curBaseFees.length === 1) {
        baseFeeActiveTxt.textContent = `${curBaseFees[0]}% Base Fee`;
      } else {
        const sorted = [...curBaseFees].map(Number).sort((a, b) => a - b);
        baseFeeActiveTxt.textContent = `${sorted.map((f) => `${f}%`).join(", ")}`;
      }
    } else {
      if (isAllBaseFee) {
        baseFeeActiveTxt.textContent = "All Fees";
      } else if (curBaseFees.length === 1) {
        baseFeeActiveTxt.textContent = `${curBaseFees[0]}% Base Fee`;
      } else {
        const sorted = [...curBaseFees].map(Number).sort((a, b) => a - b);
        baseFeeActiveTxt.textContent = `${sorted.map((f) => `${f}%`).join(", ")}`;
      }
    }
  }

  // Min 24h Fees/TVL Yield (Ratio) slider, presets, active label & real-time pool match counter
  const ratioVal = draftFilterState.minFeeTvlRatio || 0;
  const ratioActiveTxt = document.getElementById("metagent-ratio-active-txt");
  const ratioAprTxt = document.getElementById("metagent-ratio-apr-txt");
  const ratioSlider = document.getElementById("metagent-slider-ratio");
  const ratioMatchBadge = document.getElementById("metagent-ratio-match-badge");

  if (ratioActiveTxt) {
    ratioActiveTxt.textContent = ratioVal > 0 ? `≥ ${ratioVal.toFixed(2)}%/d` : "Any Yield";
  }
  if (ratioAprTxt) {
    ratioAprTxt.textContent = ratioVal > 0 ? `(≈ ${(ratioVal * 365).toFixed(0)}% APR)` : "";
  }

  if (ratioSlider && document.activeElement !== ratioSlider) {
    ratioSlider.value = Math.min(10, ratioVal);
    const pct = (Math.min(10, ratioVal) / 10) * 100;
    ratioSlider.style.background = `linear-gradient(90deg, #FF5A1F 0%, #D946EF ${pct}%, rgba(255, 255, 255, 0.1) ${pct}%)`;
  }

  // Real-time pool match feedback
  const matchPools = draftFilterState.poolType === "damm_v2"
    ? cachedAllPools.filter((p) => p.type === "DAMM v2")
    : (draftFilterState.poolType === "dlmm"
      ? cachedAllPools.filter((p) => p.type === "DLMM")
      : cachedAllPools);

  if (matchPools.length > 0) {
    const matchingCount = matchPools.filter((p) => (p.fee24hPct || 0) >= ratioVal).length;
    if (ratioMatchBadge) {
      if (ratioVal === 0) {
        ratioMatchBadge.textContent = `All ${matchPools.length} pools match`;
        ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-neutral";
      } else if (matchingCount > 0) {
        ratioMatchBadge.textContent = `${matchingCount} of ${matchPools.length} qualify`;
        ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-match";
      } else {
        ratioMatchBadge.textContent = "0 qualify (too high)";
        ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-zero";
      }
    }
  } else {
    if (ratioMatchBadge) {
      ratioMatchBadge.textContent = draftFilterState.poolType !== "all" ? `0 ${draftFilterState.poolType === 'damm_v2' ? 'DAMM v2' : 'DLMM'} pools` : "No pools";
      ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-neutral";
    }
  }

  // Highlight active snap preset button
  document.querySelectorAll("#metagent-chips-minratio .metagent-chip, #metagent-chips-minratio .metagent-preset-btn").forEach((chip) => {
    const val = parseFloat(chip.getAttribute("data-minratio")) || 0;
    const isSnapActive = Math.abs(ratioVal - val) < 0.01;
    chip.classList.toggle("active", isSnapActive);
  });

  // Min volume input, presets & active label
  const volActiveTxt = document.getElementById("metagent-vol-active-txt");
  if (volActiveTxt) {
    volActiveTxt.textContent = draftFilterState.minVolume > 0
      ? `$${draftFilterState.minVolume.toLocaleString("en-US")}+`
      : "Any Volume";
  }
  const inputVol = document.getElementById("metagent-input-minvol");
  if (inputVol && document.activeElement !== inputVol) {
    inputVol.value = draftFilterState.minVolume > 0 ? draftFilterState.minVolume : "";
  }
  const inputVolWrap = inputVol?.closest(".metagent-custom-input-wrap");
  const isPresetVol = [0, 1000, 10000, 50000, 100000].includes(draftFilterState.minVolume);
  if (inputVolWrap) {
    inputVolWrap.classList.toggle("has-value", draftFilterState.minVolume > 0 && !isPresetVol);
  }
  document.querySelectorAll("#metagent-chips-minvol .metagent-chip, #metagent-chips-minvol .metagent-preset-btn").forEach((chip) => {
    const val = parseFloat(chip.getAttribute("data-minvol")) || 0;
    chip.classList.toggle("active", draftFilterState.minVolume === val);
  });

  // Segmented buttons (poolType, sortBy, topN)
  overlay.querySelectorAll(".metagent-fgroup").forEach((group) => {
    const groupName = group.getAttribute("data-group");
    group.querySelectorAll(".metagent-fbtn").forEach((btn) => {
      const val = btn.getAttribute("data-val");
      let active = false;
      if (groupName === "topN") {
        active = (val === "all" && draftFilterState.topN === 999) || (parseInt(val, 10) === draftFilterState.topN);
      } else {
        active = draftFilterState[groupName] === val;
      }
      btn.classList.toggle("active", active);
    });
  });

  // Checkboxes
  const chkTvl = document.getElementById("metagent-chk-tvl");
  if (chkTvl) chkTvl.checked = draftFilterState.onlyWithTvl;

  const chkGapped = document.getElementById("metagent-chk-gapped");
  if (chkGapped) chkGapped.checked = draftFilterState.hideGapped;

  const chkQuotes = document.getElementById("metagent-chk-quotes");
  if (chkQuotes) chkQuotes.checked = !!draftFilterState.onlyTrustedQuotes;

  // Filter indicator dot in header (reflects applied filters)
  const filterDot = document.getElementById("metagent-filter-dot");
  if (filterDot) {
    filterDot.style.display = MetAgent.isFilterActive() ? "block" : "none";
  }
};
