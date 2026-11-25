/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: events and lifecycle
   Builds the window, wires its controls to the draft filter state,
   persists applied filters per chain, and exposes open / close / toggle.
   ────────────────────────────────────────────────────────────── */

import { getChain } from "../shared/chains.js";
import { state, cloneFilterState, resetDraftFilterState } from "../state.js";
import { saveChainFilter } from "../widget/filters-store.js";
import { overlayWindow } from "../ui/window.js";
import { renderPoolsView } from "../cards/render.js";
import { toggleMultiSelectValue, paintRatioSliderBg } from "./chips.js";
import { filterWindowCard } from "./markup.js";
import { updateFilterModalUI } from "./sync.js";

// Fills the filter window's overlay (created by overlayWindow) and returns its card
function buildFilterWindow(modalEl) {
  modalEl.replaceChildren(filterWindowCard());

  // Modal event listeners
  modalEl.querySelector("#metagent-close-modal")?.addEventListener("click", () => closeFilterModal());

  modalEl.querySelector("#metagent-btn-fapply")?.addEventListener("click", () => {
    const chain = state.currentChain || "solana";
    state.filterState = cloneFilterState(state.draftFilterState);
    saveChainFilter(chain, state.filterState);
    closeFilterModal();
    renderPoolsView();
  });

  modalEl.querySelector("#metagent-btn-freset")?.addEventListener("click", () => {
    resetDraftFilterState();
    updateFilterModalUI();
  });

  // Segmented button click listeners in filter modal
  modalEl.querySelectorAll(".metagent-fgroup").forEach((group) => {
    const groupName = group.getAttribute("data-group");
    group.querySelectorAll(".metagent-fbtn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-val");
        if (groupName === "topN") {
          state.draftFilterState.topN = val === "all" ? 999 : parseInt(val, 10);
        } else if (groupName === "poolType") {
          state.draftFilterState.poolType = val;
          if (val === "damm") state.draftFilterState.binSteps = ["all"];
          if (val === "v4") state.draftFilterState.tickSpacings = ["all"];
          // updateFilterModalUI() prunes granularity / baseFees to the scoped pools via renderChipGrid
        } else {
          state.draftFilterState[groupName] = val;
        }
        updateFilterModalUI();
      });
    });
  });

  // Granularity chips (Meteora bin steps or Delta tick spacings, multi-select via event delegation)
  modalEl.querySelector("#metagent-chips-binstep")?.addEventListener("click", (e) => {
    const isDelta = getChain(state.currentChain)?.venue === "delta";
    if (isDelta && state.draftFilterState.poolType === "v4") return;
    if (!isDelta && state.draftFilterState.poolType === "damm") return;
    const chip = e.target.closest(".metagent-chip");
    if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
    if (isDelta) {
      const val = chip.getAttribute("data-tickspace");
      if (!val) return;
      state.draftFilterState.tickSpacings = toggleMultiSelectValue(state.draftFilterState.tickSpacings, val);
    } else {
      const val = chip.getAttribute("data-binstep");
      if (!val) return;
      state.draftFilterState.binSteps = toggleMultiSelectValue(state.draftFilterState.binSteps, val);
    }
    updateFilterModalUI();
  });

  // Base fee / fee tier chips (multi-select toggle via event delegation)
  modalEl.querySelector("#metagent-chips-basefee")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".metagent-chip");
    if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
    const val = chip.getAttribute("data-basefee");
    if (!val) return;
    state.draftFilterState.baseFees = toggleMultiSelectValue(state.draftFilterState.baseFees, val);
    updateFilterModalUI();
  });

  // Min 24h Fees/TVL Yield % range slider
  modalEl.querySelector("#metagent-slider-ratio")?.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value) || 0;
    state.draftFilterState.minFeeTvlRatio = val;
    paintRatioSliderBg(e.target, val);
    updateFilterModalUI();
  });

  // Min 24h Fees/TVL Yield % presets delegation
  modalEl.querySelector("#metagent-chips-minratio")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".metagent-chip, .metagent-preset-btn");
    if (!chip) return;
    state.draftFilterState.minFeeTvlRatio = parseFloat(chip.getAttribute("data-minratio")) || 0;
    updateFilterModalUI();
  });

  // Min volume input
  modalEl.querySelector("#metagent-input-minvol")?.addEventListener("input", (e) => {
    state.draftFilterState.minVolume = Math.max(0, parseFloat(e.target.value) || 0);
    updateFilterModalUI();
  });

  // Min volume presets delegation
  modalEl.querySelector("#metagent-chips-minvol")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".metagent-chip, .metagent-preset-btn");
    if (!chip) return;
    state.draftFilterState.minVolume = parseFloat(chip.getAttribute("data-minvol")) || 0;
    updateFilterModalUI();
  });

  // Checkboxes inside filter modal
  // Like every other control: the draft changes, then the window shows it (the match badge counts it)
  for (const [id, field] of [["metagent-chk-tvl", "onlyWithTvl"], ["metagent-chk-gapped", "hideGapped"], ["metagent-chk-quotes", "onlyTrustedQuotes"]]) {
    modalEl.querySelector(`#${id}`)?.addEventListener("change", (e) => {
      state.draftFilterState[field] = e.target.checked;
      updateFilterModalUI();
    });
  }

  return modalEl.querySelector("#metagent-modal-card");
}

// Edits go to draftFilterState; Apply copies it to filterState + persists per chain, closing without Apply drops it
export const filterWindow = overlayWindow({
  id: "metagent-modal-overlay",
  flag: "isFilterMenuOpen",
  label: "Filter & Sort Pools",
  returnFocus: "#metagent-btn-filter",
  build: buildFilterWindow,
  onOpen() {
    state.draftFilterState = cloneFilterState(state.filterState);
    updateFilterModalUI();
  },
  onClose() {
    state.draftFilterState = cloneFilterState(state.filterState);
  },
});

export const createFilterModal = () => filterWindow.create();
export const closeFilterModal = () => filterWindow.close();
export const toggleFilterModal = () => filterWindow.toggle();
