/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: state to screen
   Sets every chip, label, slider and checkbox from the draft
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Every value in html`` is escaped
const html = MetAgent.html;

MetAgent.updateFilterModalUI = function() {
  const overlay = MetAgent.$("metagent-modal-overlay");
  if (!overlay) return;
  const { draftFilterState, cachedAllPools } = MetAgent.state;

  // Update active bin step label (supports multi-select & DLMM-only check)
  const isDammV2 = draftFilterState.poolType === "damm_v2";
  const isDlmm = draftFilterState.poolType === "dlmm";
  const scopedPools = MetAgent.poolsForFilterType(cachedAllPools, draftFilterState.poolType);

  const binStepCard = MetAgent.$("metagent-binstep-card");
  if (binStepCard) {
    binStepCard.classList.toggle("is-disabled", isDammV2);
  }

  const binStepHint = MetAgent.$$("#metagent-binstep-card .metagent-flabel-hint")[0];
  if (binStepHint) {
    binStepHint.textContent = isDammV2 ? "DLMM Only" : (isDlmm ? "Active DLMM" : "Multi-select");
  }

  // Bin steps (DLMM only): 5-column checkbox tiles + live pool indicators
  const binChipsContainer = MetAgent.$("metagent-chips-binstep");
  if (binChipsContainer) {
    draftFilterState.binSteps = MetAgent.renderChipGrid(binChipsContainer, {
      kind: "binstep",
      attr: "data-binstep",
      standard: [10, 20, 25, 50, 80, 100, 125, 200, 400],
      poolValues: (isDammV2 ? [] : scopedPools).filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)),
      selected: draftFilterState.binSteps,
      restrict: isDlmm,
    });
  }

  const binStepTxt = MetAgent.$("metagent-binstep-active-txt");
  if (binStepTxt) {
    if (isDammV2) {
      MetAgent.setHtml(binStepTxt, html`<span class="metagent-disabled-tag">N/A (DLMM Only)</span>`);
    } else if (isDlmm && scopedPools.length === 0) {
      MetAgent.setHtml(binStepTxt, html`<span class="metagent-disabled-tag">0 DLMM Pools</span>`);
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
  const baseFeeContainer = MetAgent.$("metagent-chips-basefee");
  if (baseFeeContainer) {
    draftFilterState.baseFees = MetAgent.renderChipGrid(baseFeeContainer, {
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
  const baseFeeHint = MetAgent.$$("#metagent-basefee-card .metagent-flabel-hint")[0];
  if (baseFeeHint) {
    baseFeeHint.textContent = isDammV2 ? "Active DAMM v2" : (isDlmm ? "Active DLMM" : "Multi-select");
  }

  const baseFeeActiveTxt = MetAgent.$("metagent-basefee-active-txt");
  if (baseFeeActiveTxt) {
    const curBaseFees = draftFilterState.baseFees || ["all"];
    const isAllBaseFee = curBaseFees.includes("all") || curBaseFees.length === 0;
    if ((isDammV2 || isDlmm) && scopedPools.length === 0) {
      MetAgent.setHtml(baseFeeActiveTxt, html`<span class="metagent-disabled-tag">0 ${isDammV2 ? "DAMM v2" : "DLMM"} Pools</span>`);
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
  const ratioActiveTxt = MetAgent.$("metagent-ratio-active-txt");
  const ratioAprTxt = MetAgent.$("metagent-ratio-apr-txt");
  const ratioSlider = MetAgent.$("metagent-slider-ratio");
  const ratioMatchBadge = MetAgent.$("metagent-ratio-match-badge");

  if (ratioActiveTxt) {
    ratioActiveTxt.textContent = ratioVal > 0 ? `≥ ${ratioVal.toFixed(2)}%/d` : "Any Yield";
  }
  if (ratioAprTxt) {
    ratioAprTxt.textContent = ratioVal > 0 ? `(≈ ${(ratioVal * 365).toFixed(0)}% APR)` : "";
  }

  if (ratioSlider && MetAgent.activeElement() !== ratioSlider) {
    ratioSlider.value = Math.min(10, ratioVal);
    MetAgent.paintRatioSliderBg(ratioSlider, ratioVal);
  }

  // Real-time pool match feedback, among the pools the draft's quote filter keeps
  const ratioPools = draftFilterState.onlyTrustedQuotes ? scopedPools.filter((p) => p.isTrustedQuote) : scopedPools;
  if (ratioPools.length > 0) {
    const matchingCount = ratioPools.filter((p) => (p.fee24hPct || 0) >= ratioVal).length;
    if (ratioMatchBadge) {
      if (ratioVal === 0) {
        ratioMatchBadge.textContent = `All ${ratioPools.length} pools match`;
        ratioMatchBadge.className = "metagent-ratio-match-badge metagent-badge-neutral";
      } else if (matchingCount > 0) {
        ratioMatchBadge.textContent = `${matchingCount} of ${ratioPools.length} qualify`;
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
  MetAgent.$$("#metagent-chips-minratio .metagent-chip, #metagent-chips-minratio .metagent-preset-btn").forEach((chip) => {
    const val = parseFloat(chip.getAttribute("data-minratio")) || 0;
    const isSnapActive = Math.abs(ratioVal - val) < 0.01;
    chip.classList.toggle("active", isSnapActive);
  });

  // Min volume input, presets & active label
  const volActiveTxt = MetAgent.$("metagent-vol-active-txt");
  if (volActiveTxt) {
    volActiveTxt.textContent = draftFilterState.minVolume > 0
      ? `$${draftFilterState.minVolume.toLocaleString("en-US")}+`
      : "Any Volume";
  }
  const inputVol = MetAgent.$("metagent-input-minvol");
  if (inputVol && MetAgent.activeElement() !== inputVol) {
    inputVol.value = draftFilterState.minVolume > 0 ? draftFilterState.minVolume : "";
  }
  const inputVolWrap = inputVol?.closest(".metagent-custom-input-wrap");
  const isPresetVol = [0, 1000, 10000, 50000, 100000].includes(draftFilterState.minVolume);
  if (inputVolWrap) {
    inputVolWrap.classList.toggle("has-value", draftFilterState.minVolume > 0 && !isPresetVol);
  }
  MetAgent.$$("#metagent-chips-minvol .metagent-chip, #metagent-chips-minvol .metagent-preset-btn").forEach((chip) => {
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
  const chkTvl = MetAgent.$("metagent-chk-tvl");
  if (chkTvl) chkTvl.checked = draftFilterState.onlyWithTvl;

  const chkGapped = MetAgent.$("metagent-chk-gapped");
  if (chkGapped) chkGapped.checked = draftFilterState.hideGapped;

  const chkQuotes = MetAgent.$("metagent-chk-quotes");
  if (chkQuotes) chkQuotes.checked = !!draftFilterState.onlyTrustedQuotes;

  MetAgent.syncFilterDot();
};

})();
