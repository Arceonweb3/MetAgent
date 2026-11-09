/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: events and lifecycle
   Builds the window, wires its controls to the draft filter state
   and exposes open / close / toggle
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Fills the filter window's overlay (created by MetAgent.overlayWindow) and returns its card
function buildFilterWindow(modalEl) {
  MetAgent.setHtml(modalEl, MetAgent.filterWindowHtml());

  // Modal event listeners
  modalEl.querySelector("#metagent-close-modal")?.addEventListener("click", () => MetAgent.closeFilterModal());

  modalEl.querySelector("#metagent-btn-fapply")?.addEventListener("click", () => {
    const s = MetAgent.state;
    s.filterState = MetAgent.cloneFilterState(s.draftFilterState);
    MetAgent.closeFilterModal();
    MetAgent.renderPoolsView();
  });

  modalEl.querySelector("#metagent-btn-freset")?.addEventListener("click", () => {
    MetAgent.resetDraftFilterState();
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
          }
          if (val === "damm_v2" || val === "dlmm") {
            const scopedPools = MetAgent.poolsForFilterType(s.cachedAllPools, val);
            const activeFees = new Set(
              scopedPools
                .filter((p) => p.feeTierPct != null && !isNaN(p.feeTierPct))
                .map((p) => String(Number(parseFloat(p.feeTierPct).toFixed(4))))
            );
            s.draftFilterState.baseFees = MetAgent.pruneMultiSelect(s.draftFilterState.baseFees, (f) => activeFees.has(String(f)));
            if (val === "dlmm") {
              const activeBins = new Set(
                scopedPools
                  .filter((p) => p.binStep != null && !isNaN(p.binStep))
                  .map((p) => String(Number(p.binStep)))
              );
              s.draftFilterState.binSteps = MetAgent.pruneMultiSelect(s.draftFilterState.binSteps, (b) => activeBins.has(String(b)));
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
    s.draftFilterState.binSteps = MetAgent.toggleMultiSelectValue(s.draftFilterState.binSteps, val);
    MetAgent.updateFilterModalUI();
  });

  // Base fee chips (multi-select toggle via event delegation)
  modalEl.querySelector("#metagent-chips-basefee")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".metagent-chip");
    if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
    const val = chip.getAttribute("data-basefee");
    if (!val) return;
    const s = MetAgent.state;
    s.draftFilterState.baseFees = MetAgent.toggleMultiSelectValue(s.draftFilterState.baseFees, val);
    MetAgent.updateFilterModalUI();
  });

  // Min 24h Fees/TVL Yield % range slider
  modalEl.querySelector("#metagent-slider-ratio")?.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value) || 0;
    MetAgent.state.draftFilterState.minFeeTvlRatio = val;
    MetAgent.paintRatioSliderBg(e.target, val);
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

  return modalEl.querySelector("#metagent-modal-card");
}

// Edits go to draftFilterState; Apply copies it to filterState, closing without Apply drops it
const filterWindow = MetAgent.overlayWindow({
  id: "metagent-modal-overlay",
  flag: "isFilterMenuOpen",
  label: "Filter & Sort Pools",
  returnFocus: "#metagent-btn-filter",
  build: buildFilterWindow,
  onOpen() {
    const s = MetAgent.state;
    s.draftFilterState = MetAgent.cloneFilterState(s.filterState);
    MetAgent.updateFilterModalUI();
  },
  onClose() {
    const s = MetAgent.state;
    s.draftFilterState = MetAgent.cloneFilterState(s.filterState);
  },
});

// The window itself, for files loaded later (the scan shows updates that arrived while it was open
// once it closes: filterWindow.addCloseListener in content.js)
MetAgent.filterWindow = filterWindow;
MetAgent.createFilterModal = () => filterWindow.create();
MetAgent.openFilterModal = () => filterWindow.open();
MetAgent.closeFilterModal = () => filterWindow.close();
MetAgent.toggleFilterModal = () => filterWindow.toggle();

})();
