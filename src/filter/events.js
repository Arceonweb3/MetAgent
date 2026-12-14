/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: events and lifecycle
   Builds the window, wires its controls to the draft filter state
   and exposes open / close / toggle
   ────────────────────────────────────────────────────────────── */

import { state, cloneFilterState, resetDraftFilterState } from "../state.js";
import { overlayWindow } from "../ui/window.js";
import { $ } from "../ui/shadow.js";
import { renderPoolsView } from "../cards/render.js";
import { toggleMultiSelectValue, paintRatioSliderBg } from "./chips.js";
import { filterWindowCard } from "./markup.js";
import { pruneDraftFilterState, updateFilterModalUI } from "./sync.js";

// Opens one accordion section (by its data-section key) and closes the others; null closes all.
// Only what is shown changes, never a filter value.
function openSection(modalEl, key) {
  modalEl.querySelectorAll(".metagent-facc").forEach((sec) => {
    const open = sec.getAttribute("data-section") === key;
    sec.classList.toggle("is-open", open);
    sec.querySelector(".metagent-facc-head")?.setAttribute("aria-expanded", String(open));
    const panel = sec.querySelector(".metagent-facc-panel");
    if (panel) panel.hidden = !open;
  });
  if (key) revealSection(modalEl, key);
}

// The section list keeps the height of the closed list: the window never grows, the lines below
// an opened section move down inside it. Measured once per opening of the window, all closed.
function fitListToClosed(modalEl) {
  const list = modalEl.querySelector(".metagent-facc-list");
  if (!list) return;
  list.style.height = "";
  list.style.height = `${list.scrollHeight}px`;
}

// Scrolls the list (its scrollbar is hidden) so the opened section's header and panel are in
// view; a section taller than the list starts at its top
function revealSection(modalEl, key) {
  const list = modalEl.querySelector(".metagent-facc-list");
  const sec = modalEl.querySelector(`.metagent-facc[data-section="${key}"]`);
  if (!list || !sec) return;
  const lr = list.getBoundingClientRect();
  const sr = sec.getBoundingClientRect();
  const top = sr.top - lr.top + list.scrollTop;
  const bottom = top + sr.height;
  let target = list.scrollTop;
  if (sr.height > list.clientHeight || top < list.scrollTop) target = top;
  else if (bottom > list.scrollTop + list.clientHeight) target = bottom - list.clientHeight;
  if (Math.abs(target - list.scrollTop) < 1) return;
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  list.scrollTo({ top: target, behavior: reduced ? "auto" : "smooth" });
}

// Fills the filter window's overlay (created by overlayWindow) and returns its card
function buildFilterWindow(modalEl) {
  modalEl.replaceChildren(filterWindowCard());

  // Accordion: a header opens its section (closing any other); the open one's header closes it
  modalEl.querySelectorAll(".metagent-facc-head").forEach((head) => {
    head.addEventListener("click", () => {
      const sec = head.closest(".metagent-facc");
      openSection(modalEl, head.getAttribute("aria-expanded") === "true" ? null : sec?.getAttribute("data-section"));
    });
  });

  // Modal event listeners
  modalEl.querySelector("#metagent-close-modal")?.addEventListener("click", () => closeFilterModal());

  modalEl.querySelector("#metagent-btn-fapply")?.addEventListener("click", () => {
    state.filterState = cloneFilterState(state.draftFilterState);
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
          pruneDraftFilterState();
        } else {
          state.draftFilterState[groupName] = val;
        }
        updateFilterModalUI();
      });
    });
  });

  // Bin step chips (multi-select toggle via event delegation - DLMM only)
  modalEl.querySelector("#metagent-chips-binstep")?.addEventListener("click", (e) => {
    if (state.draftFilterState.poolType === "damm") return;
    const chip = e.target.closest(".metagent-chip");
    if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
    const val = chip.getAttribute("data-binstep");
    if (!val) return;
    state.draftFilterState.binSteps = toggleMultiSelectValue(state.draftFilterState.binSteps, val);
    updateFilterModalUI();
  });

  // Base fee chips (multi-select toggle via event delegation)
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
      if (field === "onlyTrustedQuotes") pruneDraftFilterState();
      updateFilterModalUI();
    });
  }

  return modalEl.querySelector("#metagent-modal-card");
}

// Edits go to draftFilterState; Apply copies it to filterState, closing without Apply drops it
export const filterWindow = overlayWindow({
  id: "metagent-modal-overlay",
  flag: "isFilterMenuOpen",
  label: "Filter & Sort Pools",
  returnFocus: "#metagent-btn-filter",
  build: buildFilterWindow,
  onOpen({ alreadyOpen = false } = {}) {
    // Every section starts closed: the window opens as a short list
    const overlay = $("metagent-modal-overlay");
    if (overlay && !alreadyOpen) {
      openSection(overlay, null);
      // Measured on the next frame: the overlay is shown only after onOpen. All sections are
      // closed, so the list already has this height and nothing jumps.
      requestAnimationFrame(() => fitListToClosed(overlay));
    }
    state.draftFilterState = cloneFilterState(state.filterState);
    pruneDraftFilterState();
    updateFilterModalUI();
  },
  onClose() {
    state.draftFilterState = cloneFilterState(state.filterState);
  },
});

export const closeFilterModal = () => filterWindow.close();
export const toggleFilterModal = () => filterWindow.toggle();
