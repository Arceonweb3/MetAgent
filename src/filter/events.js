import { state, cloneFilterState, resetDraftFilterState } from "../state.js";
import { overlayWindow } from "../ui/window.js";
import { $ } from "../ui/shadow.js";
import { renderPoolsView } from "../cards/render.js";
import { filterWindowCard, toggleMultiSelectValue, paintRatioSliderBg } from "./markup.js";
import { pruneDraftFilterState, updateFilterModalUI, updateRatioUI, updateMinVolumeUI } from "./sync.js";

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

function fitListToClosed(modalEl) {
  const list = modalEl.querySelector(".metagent-facc-list");
  if (!list) return;
  list.style.height = "";
  list.style.height = `${list.scrollHeight}px`;
}

function revealSection(modalEl, key) {
  const list = modalEl.querySelector(".metagent-facc-list");
  const sec = modalEl.querySelector(`.metagent-facc[data-section="${key}"]`);
  if (!list || !sec) return;
  const lr = list.getBoundingClientRect(), sr = sec.getBoundingClientRect();
  const top = sr.top - lr.top + list.scrollTop, bottom = top + sr.height;
  let target = list.scrollTop;
  if (sr.height > list.clientHeight || top < list.scrollTop) target = top;
  else if (bottom > list.scrollTop + list.clientHeight) target = bottom - list.clientHeight;
  if (Math.abs(target - list.scrollTop) < 1) return;
  list.scrollTo({ top: target, behavior: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function buildFilterWindow(modalEl) {
  modalEl.replaceChildren(filterWindowCard());
  modalEl.querySelectorAll(".metagent-facc-head").forEach((head) => head.addEventListener("click", () => {
    const sec = head.closest(".metagent-facc");
    openSection(modalEl, head.getAttribute("aria-expanded") === "true" ? null : sec?.getAttribute("data-section"));
  }));
  modalEl.querySelector("#metagent-close-modal")?.addEventListener("click", closeFilterModal);
  modalEl.querySelector("#metagent-btn-fapply")?.addEventListener("click", () => {
    state.filterState = cloneFilterState(state.draftFilterState);
    closeFilterModal();
    renderPoolsView();
  });
  modalEl.querySelector("#metagent-btn-freset")?.addEventListener("click", () => { resetDraftFilterState(); updateFilterModalUI(); });

  modalEl.querySelectorAll(".metagent-fgroup").forEach((group) => {
    const name = group.getAttribute("data-group");
    group.querySelectorAll(".metagent-fbtn").forEach((btn) => btn.addEventListener("click", () => {
      const val = btn.getAttribute("data-val");
      if (name === "topN") state.draftFilterState.topN = val === "all" ? 999 : parseInt(val, 10);
      else if (name === "poolType") { state.draftFilterState.poolType = val; pruneDraftFilterState(); }
      else state.draftFilterState[name] = val;
      updateFilterModalUI();
    }));
  });

  for (const [id, attr, field, dlmmOnly] of [["#metagent-chips-binstep", "data-binstep", "binSteps", true], ["#metagent-chips-basefee", "data-basefee", "baseFees", false]]) {
    modalEl.querySelector(id)?.addEventListener("click", (e) => {
      if (dlmmOnly && state.draftFilterState.poolType === "damm") return;
      const chip = e.target.closest(".metagent-chip");
      if (!chip || chip.classList.contains("is-disabled") || chip.disabled) return;
      const val = chip.getAttribute(attr);
      if (val) { state.draftFilterState[field] = toggleMultiSelectValue(state.draftFilterState[field], val); updateFilterModalUI(); }
    });
  }

  modalEl.querySelector("#metagent-slider-ratio")?.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value) || 0;
    state.draftFilterState.minFeeTvlRatio = val;
    paintRatioSliderBg(e.target, val);
    updateRatioUI();
  });
  modalEl.querySelector("#metagent-input-minvol")?.addEventListener("input", (e) => {
    state.draftFilterState.minVolume = Math.max(0, parseFloat(e.target.value) || 0);
    updateMinVolumeUI();
  });
  /** @type {Array<[string, string, string, () => void]>} */
  const presetBindings = [
    ["#metagent-chips-minratio", "data-minratio", "minFeeTvlRatio", updateRatioUI],
    ["#metagent-chips-minvol", "data-minvol", "minVolume", updateMinVolumeUI],
  ];
  for (const [id, attr, field, refresh] of presetBindings) {
    modalEl.querySelector(id)?.addEventListener("click", (e) => {
      const chip = e.target.closest(".metagent-chip, .metagent-preset-btn");
      if (!chip) return;
      state.draftFilterState[field] = parseFloat(chip.getAttribute(attr)) || 0;
      refresh();
    });
  }

  for (const [id, field] of [["metagent-chk-tvl", "onlyWithTvl"], ["metagent-chk-gapped", "hideGapped"], ["metagent-chk-quotes", "onlyTrustedQuotes"]]) {
    modalEl.querySelector(`#${id}`)?.addEventListener("change", (e) => {
      state.draftFilterState[field] = e.target.checked;
      if (field === "onlyTrustedQuotes") pruneDraftFilterState();
      updateFilterModalUI();
    });
  }
  return modalEl.querySelector("#metagent-modal-card");
}

export const filterWindow = overlayWindow({
  id: "metagent-modal-overlay",
  flag: "isFilterMenuOpen",
  label: "Filter & Sort Pools",
  returnFocus: "#metagent-btn-filter",
  build: buildFilterWindow,
  onOpen({ alreadyOpen = false } = {}) {
    const overlay = $("metagent-modal-overlay");
    if (overlay && !alreadyOpen) {
      openSection(overlay, null);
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
