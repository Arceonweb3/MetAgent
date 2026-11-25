/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: state to screen
   Sets every chip, label, slider and checkbox from the draft,
   switching venue labels, pool types, granularity chips, fee
   ladders and quote hints between Meteora (Solana) and Delta (EVM).
   ────────────────────────────────────────────────────────────── */

import { getChain } from "../shared/chains.js";
import { html, setHtml } from "../config.js";
import { $, $$, activeElement } from "../ui/shadow.js";
import { state } from "../state.js";
import { poolsForFilterType, paintRatioSliderBg, renderChipGrid } from "./chips.js";

const METEORA_BIN_STEPS = [10, 20, 25, 50, 80, 100, 125, 200, 400];
const METEORA_FEE_TIERS = [0.01, 0.02, 0.03, 0.04, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.8, 1, 1.5, 2, 3, 5];
const DELTA_TICK_SPACINGS = [1, 10, 60, 200];
const DELTA_FEE_TIERS = [0.01, 0.05, 0.25, 0.3, 1, 2, 3, 4];

export function updateFilterModalUI() {
  const overlay = $("metagent-modal-overlay");
  if (!overlay) return;
  const { draftFilterState, cachedAllPools } = state;
  const isDelta = getChain(state.currentChain)?.venue === "delta";

  // Switch venue-specific labels, segmented buttons and quotes hint
  const subtitle = $("metagent-filter-subtitle");
  if (subtitle) {
    subtitle.textContent = isDelta
      ? "Configure Uniswap V4 / V3 view and liquidity guards"
      : "Configure pool view and liquidity guards";
  }

  const poolTypeLabel = $("metagent-pooltype-label");
  if (poolTypeLabel) poolTypeLabel.textContent = isDelta ? "Pool Version" : "Pool Architecture";

  const opt1 = $("metagent-pooltype-opt1");
  const opt2 = $("metagent-pooltype-opt2");
  if (opt1) {
    opt1.setAttribute("data-val", isDelta ? "v4" : "dlmm");
    opt1.textContent = isDelta ? "Uni V4" : "DLMM";
  }
  if (opt2) {
    opt2.setAttribute("data-val", isDelta ? "v3" : "damm");
    opt2.textContent = isDelta ? "Uni V3" : "DAMM v2";
  }

  const granLabel = $("metagent-granularity-label");
  if (granLabel) granLabel.textContent = isDelta ? "Tick Spacing" : "Bin Step";

  const feeLabel = $("metagent-basefee-label");
  if (feeLabel) feeLabel.textContent = isDelta ? "Fee Tier" : "Base Fee Tier";

  const quotesHint = $("metagent-quotes-hint");
  if (quotesHint) {
    quotesHint.textContent = isDelta
      ? "ETH, BNB, HYPE, USDG, USDC, USDT & chain majors"
      : "SOL, USD stablecoins, EURC or staked SOL";
  }

  const isDammV2 = !isDelta && draftFilterState.poolType === "damm";
  const isDlmm = !isDelta && draftFilterState.poolType === "dlmm";
  const isV4 = isDelta && draftFilterState.poolType === "v4";
  const isV3 = isDelta && draftFilterState.poolType === "v3";
  const isGranDisabled = isDammV2 || isV4;

  // Apply draft quote filter first so chip indicators, disabled states, and match counts stay consistent
  const quotePools = draftFilterState.onlyTrustedQuotes ? cachedAllPools.filter((p) => p.isTrustedQuote) : cachedAllPools;
  const scopedPools = poolsForFilterType(quotePools, draftFilterState.poolType);

  const granCard = $("metagent-binstep-card");
  if (granCard) granCard.classList.toggle("is-disabled", isGranDisabled);

  const granHint = $$("#metagent-binstep-card .metagent-flabel-hint")[0];
  if (granHint) {
    if (isDelta) {
      granHint.textContent = isV4 ? "Uni V3 Only" : (isV3 ? "Active V3" : "Multi-select");
    } else {
      granHint.textContent = isDammV2 ? "DLMM Only" : (isDlmm ? "Active DLMM" : "Multi-select");
    }
  }

  // Granularity chips: Meteora Bin Step (DLMM only) or Delta Tick Spacing (Uni V3 only)
  const granChipsContainer = $("metagent-chips-binstep");
  if (granChipsContainer) {
    granChipsContainer.className = isDelta ? "metagent-tickspace-grid" : "metagent-binstep-grid";
    if (isDelta) {
      draftFilterState.tickSpacings = renderChipGrid(granChipsContainer, {
        kind: "tickspace",
        attr: "data-tickspace",
        standard: DELTA_TICK_SPACINGS,
        poolValues: (isV4 ? [] : scopedPools).filter((p) => p.tickSpacing != null && !isNaN(p.tickSpacing)).map((p) => Number(p.tickSpacing)),
        selected: draftFilterState.tickSpacings,
        restrict: isV3,
      });
    } else {
      draftFilterState.binSteps = renderChipGrid(granChipsContainer, {
        kind: "binstep",
        attr: "data-binstep",
        standard: METEORA_BIN_STEPS,
        poolValues: (isDammV2 ? [] : scopedPools).filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)),
        selected: draftFilterState.binSteps,
        restrict: isDlmm,
      });
    }
  }

  const granTxt = $("metagent-binstep-active-txt");
  if (granTxt) {
    if (isDelta) {
      if (isV4) {
        setHtml(granTxt, html`<span class="metagent-disabled-tag">N/A (Uni V3 Only)</span>`);
      } else if (isV3 && scopedPools.length === 0) {
        setHtml(granTxt, html`<span class="metagent-disabled-tag">0 Uni V3 Pools</span>`);
      } else {
        const cur = draftFilterState.tickSpacings || ["all"];
        if (cur.includes("all") || cur.length === 0) {
          granTxt.textContent = "All Spacings";
        } else if (cur.length === 1) {
          granTxt.textContent = `Tick ${cur[0]}`;
        } else {
          const sorted = [...cur].map(Number).sort((a, b) => a - b);
          granTxt.textContent = `Ticks (${sorted.length}): ${sorted.join(", ")}`;
        }
      }
    } else if (isDammV2) {
      setHtml(granTxt, html`<span class="metagent-disabled-tag">N/A (DLMM Only)</span>`);
    } else if (isDlmm && scopedPools.length === 0) {
      setHtml(granTxt, html`<span class="metagent-disabled-tag">0 DLMM Pools</span>`);
    } else {
      const curBins = draftFilterState.binSteps || ["all"];
      if (curBins.includes("all") || curBins.length === 0) {
        granTxt.textContent = "All Steps";
      } else if (curBins.length === 1) {
        granTxt.textContent = `Bin ${curBins[0]}`;
      } else {
        const sorted = [...curBins].map(Number).sort((a, b) => a - b);
        granTxt.textContent = `Bins (${sorted.length}): ${sorted.join(", ")}`;
      }
    }
  }

  // Fee tiers: Meteora DLMM ladder or Delta Uniswap ladder + the token's own
  const baseFeeContainer = $("metagent-chips-basefee");
  if (baseFeeContainer) {
    draftFilterState.baseFees = renderChipGrid(baseFeeContainer, {
      kind: "fee",
      attr: "data-basefee",
      standard: isDelta ? DELTA_FEE_TIERS : METEORA_FEE_TIERS,
      poolValues: scopedPools.filter((p) => p.feeTierPct != null && !isNaN(p.feeTierPct)).map((p) => Number(parseFloat(p.feeTierPct).toFixed(4))),
      selected: draftFilterState.baseFees,
      restrict: isDammV2 || isDlmm || isV4 || isV3,
      suffix: "%",
    });
  }

  // Fee card header hint & active label
  const baseFeeHint = $$("#metagent-basefee-card .metagent-flabel-hint")[0];
  if (baseFeeHint) {
    if (isDelta) {
      baseFeeHint.textContent = isV4 ? "Active V4" : (isV3 ? "Active V3" : "Multi-select");
    } else {
      baseFeeHint.textContent = isDammV2 ? "Active DAMM v2" : (isDlmm ? "Active DLMM" : "Multi-select");
    }
  }

  const activeTypeLabel = isV4 ? "Uni V4" : (isV3 ? "Uni V3" : (isDammV2 ? "DAMM v2" : "DLMM"));
  const baseFeeActiveTxt = $("metagent-basefee-active-txt");
  if (baseFeeActiveTxt) {
    const curBaseFees = draftFilterState.baseFees || ["all"];
    const isAllBaseFee = curBaseFees.includes("all") || curBaseFees.length === 0;
    if ((isDammV2 || isDlmm || isV4 || isV3) && scopedPools.length === 0) {
      setHtml(baseFeeActiveTxt, html`<span class="metagent-disabled-tag">0 ${activeTypeLabel} Pools</span>`);
    } else if (isAllBaseFee) {
      baseFeeActiveTxt.textContent = "All Fees";
    } else if (curBaseFees.length === 1) {
      baseFeeActiveTxt.textContent = `${curBaseFees[0]}% ${isDelta ? "Fee Tier" : "Base Fee"}`;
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
    ratioMatchBadge.textContent = draftFilterState.poolType !== "all" ? `0 ${activeTypeLabel} pools` : "No pools";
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
