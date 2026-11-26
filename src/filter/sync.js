/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: state to screen
   Sets every chip, label, slider and checkbox from the draft
   ────────────────────────────────────────────────────────────── */

import { html, setHtml } from "../config.js";
import { $, $$, activeElement } from "../ui/shadow.js";
import { state } from "../state.js";
import { poolsForFilterType, pruneMultiSelect, paintRatioSliderBg, renderChipGrid } from "./chips.js";

function scopedPoolsForDraft(draftFilterState, cachedAllPools) {
  const quotePools = draftFilterState.onlyTrustedQuotes ? cachedAllPools.filter((p) => p.isTrustedQuote) : cachedAllPools;
  return poolsForFilterType(quotePools, draftFilterState.poolType);
}

// Explicitly prunes draft binSteps/baseFees when the pool scope narrows (open, poolType, quote toggle),
// keeping updateFilterModalUI() side-effect free.
export function pruneDraftFilterState() {
  const { draftFilterState, cachedAllPools } = state;
  const isDammV2 = draftFilterState.poolType === "damm";
  const isDlmm = draftFilterState.poolType === "dlmm";
  const scopedPools = scopedPoolsForDraft(draftFilterState, cachedAllPools);
  if (isDammV2) {
    draftFilterState.binSteps = ["all"];
  } else if (isDlmm) {
    const binSet = new Set(scopedPools.filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)));
    draftFilterState.binSteps = pruneMultiSelect(draftFilterState.binSteps, (v) => binSet.has(Number(v)));
  }
  if (isDammV2 || isDlmm) {
    const feeSet = new Set(scopedPools.filter((p) => p.feeTierPct != null && !isNaN(p.feeTierPct)).map((p) => Number(parseFloat(p.feeTierPct).toFixed(4))));
    draftFilterState.baseFees = pruneMultiSelect(draftFilterState.baseFees, (v) => feeSet.has(Number(v)));
  }
}

export function updateFilterModalUI() {
  const overlay = $("metagent-modal-overlay");
  if (!overlay) return;
  const { draftFilterState, cachedAllPools } = state;

  // Update active bin step label (supports multi-select & DLMM-only check)
  const isDammV2 = draftFilterState.poolType === "damm";
  const isDlmm = draftFilterState.poolType === "dlmm";
  // Apply draft quote filter first so chip indicators, disabled states, and match counts stay consistent
  const scopedPools = scopedPoolsForDraft(draftFilterState, cachedAllPools);

  const binStepCard = $("metagent-binstep-card");
  if (binStepCard) {
    binStepCard.classList.toggle("is-disabled", isDammV2);
  }

  const binStepHint = $$("#metagent-binstep-card .metagent-flabel-hint")[0];
  if (binStepHint) {
    binStepHint.textContent = isDammV2 ? "DLMM Only" : (isDlmm ? "Active DLMM" : "Multi-select");
  }

  // Bin steps (DLMM only): 5-column checkbox tiles + live pool indicators
  const binChipsContainer = $("metagent-chips-binstep");
  if (binChipsContainer) {
    renderChipGrid(binChipsContainer, {
      kind: "binstep",
      attr: "data-binstep",
      standard: [10, 20, 25, 50, 80, 100, 125, 200, 400],
      poolValues: (isDammV2 ? [] : scopedPools).filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)),
      selected: draftFilterState.binSteps,
      restrict: isDlmm,
    });
  }

  const binStepTxt = $("metagent-binstep-active-txt");
  if (binStepTxt) {
    if (isDammV2) {
      setHtml(binStepTxt, html`<span class="metagent-disabled-tag">N/A (DLMM Only)</span>`);
    } else if (isDlmm && scopedPools.length === 0) {
      setHtml(binStepTxt, html`<span class="metagent-disabled-tag">0 DLMM Pools</span>`);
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

  // Base fees: Meteora's standard DLMM tiers + the token's own
  const baseFeeContainer = $("metagent-chips-basefee");
  if (baseFeeContainer) {
    renderChipGrid(baseFeeContainer, {
      kind: "fee",
      attr: "data-basefee",
      standard: [0.01, 0.02, 0.03, 0.04, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.8, 1, 1.5, 2, 3, 5],
      poolValues: scopedPools.filter((p) => p.feeTierPct != null && !isNaN(p.feeTierPct)).map((p) => Number(parseFloat(p.feeTierPct).toFixed(4))),
      selected: draftFilterState.baseFees,
      restrict: isDammV2 || isDlmm,
      suffix: "%",
    });
  }

  // Base Fee card header hint & active label
  const baseFeeHint = $$("#metagent-basefee-card .metagent-flabel-hint")[0];
  if (baseFeeHint) {
    baseFeeHint.textContent = isDammV2 ? "Active DAMM v2" : (isDlmm ? "Active DLMM" : "Multi-select");
  }

  const baseFeeActiveTxt = $("metagent-basefee-active-txt");
  if (baseFeeActiveTxt) {
    const curBaseFees = draftFilterState.baseFees || ["all"];
    const isAllBaseFee = curBaseFees.includes("all") || curBaseFees.length === 0;
    if ((isDammV2 || isDlmm) && scopedPools.length === 0) {
      setHtml(baseFeeActiveTxt, html`<span class="metagent-disabled-tag">0 ${isDammV2 ? "DAMM v2" : "DLMM"} Pools</span>`);
    } else if (isAllBaseFee) {
      baseFeeActiveTxt.textContent = "All Fees";
    } else if (curBaseFees.length === 1) {
      baseFeeActiveTxt.textContent = `${curBaseFees[0]}% Base Fee`;
    } else {
      const sorted = [...curBaseFees].map(Number).sort((a, b) => a - b);
      baseFeeActiveTxt.textContent = `${sorted.map((f) => `${f}%`).join(", ")}`;
    }
  }

  // Min 24h Fees/TVL Yield (Ratio) slider, presets, active label & real-time pool match counter
  const ratioVal = draftFilterState.minFeeTvlRatio || 0;
  const ratioActiveTxt = $("metagent-ratio-active-txt");
  const ratioAprTxt = $("metagent-ratio-apr-txt");
  const ratioSlider = $("metagent-slider-ratio");
  const ratioMatchBadge = $("metagent-ratio-match-badge");

  if (ratioActiveTxt) {
    ratioActiveTxt.textContent = ratioVal > 0 ? `≥ ${ratioVal.toFixed(2)}%/d` : "Any Yield";
  }
  if (ratioAprTxt) {
    ratioAprTxt.textContent = ratioVal > 0 ? `(≈ ${(ratioVal * 365).toFixed(0)}% APR)` : "";
  }

  if (ratioSlider && activeElement() !== ratioSlider) {
    ratioSlider.value = Math.min(10, ratioVal);
    paintRatioSliderBg(ratioSlider, ratioVal);
  }

  // Real-time pool match feedback, among the pools the draft's quote & type filters keep
  if (scopedPools.length > 0) {
    const matchingCount = scopedPools.filter((p) => (p.fee24hPct || 0) >= ratioVal).length;
    if (ratioMatchBadge) {
      if (ratioVal === 0) {
        ratioMatchBadge.textContent = `All ${scopedPools.length} pools match`;
        ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-neutral";
      } else if (matchingCount > 0) {
        ratioMatchBadge.textContent = `${matchingCount} of ${scopedPools.length} qualify`;
        ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-match";
      } else {
        ratioMatchBadge.textContent = "0 qualify (too high)";
        ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-zero";
      }
    }
  } else if (ratioMatchBadge) {
    ratioMatchBadge.textContent = draftFilterState.poolType !== "all" ? `0 ${isDammV2 ? "DAMM v2" : "DLMM"} pools` : "No pools";
    ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-neutral";
  }

  // Highlight active snap preset button
  $$("#metagent-chips-minratio .metagent-chip, #metagent-chips-minratio .metagent-preset-btn").forEach((chip) => {
    const val = parseFloat(chip.getAttribute("data-minratio")) || 0;
    const isSnapActive = Math.abs(ratioVal - val) < 0.01;
    chip.classList.toggle("active", isSnapActive);
  });

  // Min volume input, presets & active label
  const volActiveTxt = $("metagent-vol-active-txt");
  if (volActiveTxt) {
    volActiveTxt.textContent = draftFilterState.minVolume > 0
      ? `$${draftFilterState.minVolume.toLocaleString("en-US")}+`
      : "Any Volume";
  }
  const inputVol = $("metagent-input-minvol");
  if (inputVol && activeElement() !== inputVol) {
    inputVol.value = draftFilterState.minVolume > 0 ? draftFilterState.minVolume : "";
  }
  const inputVolWrap = inputVol?.closest(".metagent-custom-input-wrap");
  const isPresetVol = [0, 1000, 10000, 50000, 100000].includes(draftFilterState.minVolume);
  if (inputVolWrap) {
    inputVolWrap.classList.toggle("has-value", draftFilterState.minVolume > 0 && !isPresetVol);
  }
  $$("#metagent-chips-minvol .metagent-chip, #metagent-chips-minvol .metagent-preset-btn").forEach((chip) => {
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
  const chkTvl = $("metagent-chk-tvl");
  if (chkTvl) chkTvl.checked = draftFilterState.onlyWithTvl;

  const chkGapped = $("metagent-chk-gapped");
  if (chkGapped) chkGapped.checked = draftFilterState.hideGapped;

  const chkQuotes = $("metagent-chk-quotes");
  if (chkQuotes) chkQuotes.checked = !!draftFilterState.onlyTrustedQuotes;
}
