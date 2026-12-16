import { roundBaseFee } from "../shared/protocol.js";
import { $, $$, activeElement } from "../ui/shadow.js";
import { state } from "../state.js";
import { poolsForFilterType } from "./apply.js";
import { pruneMultiSelect, paintRatioSliderBg, renderChipGrid } from "./markup.js";

const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
const scopedPoolsForDraft = (f, all) => poolsForFilterType(f.onlyTrustedQuotes ? all.filter((p) => p.isTrustedQuote) : all, f.poolType);

export function pruneDraftFilterState() {
  const { draftFilterState: f, cachedAllPools: all } = state;
  const isDammV2 = f.poolType === "damm", isDlmm = f.poolType === "dlmm", isDlmmPro = f.poolType === "dlmmPro";
  const scoped = scopedPoolsForDraft(f, all);
  if (isDammV2) f.binSteps = ["all"];
  else if (isDlmm || isDlmmPro) {
    const binSet = new Set(scoped.filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)));
    f.binSteps = pruneMultiSelect(f.binSteps, (v) => binSet.has(Number(v)));
  }
  if (isDammV2 || isDlmm || isDlmmPro) {
    const feeSet = new Set(scoped.map((p) => roundBaseFee(p.feeTierPct)).filter((v) => v != null));
    f.baseFees = pruneMultiSelect(f.baseFees, (v) => feeSet.has(Number(v)));
  }
}

function syncRatioSection(f, scopedPools, typeLabel) {
  const ratioVal = f.minFeeTvlRatio || 0;
  setText("metagent-ratio-active-txt", ratioVal > 0 ? `≥ ${ratioVal.toFixed(2)}%` : "Any");
  setText("metagent-ratio-apr-txt", ratioVal > 0 ? `≈ ${(ratioVal * 365).toFixed(0)}% APR` : "");
  const ratioSlider = $("metagent-slider-ratio");
  if (ratioSlider && activeElement() !== ratioSlider) {
    ratioSlider.value = Math.min(10, ratioVal);
    paintRatioSliderBg(ratioSlider, ratioVal);
  }
  const badge = $("metagent-ratio-match-badge");
  if (badge) {
    if (scopedPools.length > 0) {
      const n = scopedPools.filter((p) => (p.fee24hPct || 0) >= ratioVal).length;
      badge.textContent = ratioVal === 0 ? `All ${scopedPools.length} pools match` : n > 0 ? `${n} of ${scopedPools.length} qualify` : "0 qualify (too high)";
      badge.className = `metagent-ratio-match-badge ${ratioVal === 0 ? "metagent-badge-neutral" : n > 0 ? "metagent-badge-match" : "metagent-badge-zero"}`;
    } else {
      badge.textContent = f.poolType !== "all" ? `0 ${typeLabel} pools` : "No pools";
      badge.className = "metagent-ratio-match-badge metagent-badge-neutral";
    }
  }
  $$("#metagent-chips-minratio .metagent-chip, #metagent-chips-minratio .metagent-preset-btn").forEach((chip) => {
    chip.classList.toggle("active", Math.abs(ratioVal - (parseFloat(chip.getAttribute("data-minratio")) || 0)) < 0.01);
  });
}

function syncMinVolumeSection(f) {
  setText("metagent-vol-active-txt", f.minVolume > 0 ? `$${f.minVolume.toLocaleString("en-US")}+` : "Any");
  const inputVol = $("metagent-input-minvol");
  if (inputVol && activeElement() !== inputVol) inputVol.value = f.minVolume > 0 ? f.minVolume : "";
  inputVol?.closest(".metagent-custom-input-wrap")?.classList.toggle(
    "has-value",
    f.minVolume > 0 && ![0, 1000, 10000, 50000, 100000].includes(f.minVolume),
  );
  $$("#metagent-chips-minvol .metagent-chip, #metagent-chips-minvol .metagent-preset-btn").forEach((chip) => {
    chip.classList.toggle("active", f.minVolume === (parseFloat(chip.getAttribute("data-minvol")) || 0));
  });
}

const poolTypeLabel = (poolType) => (poolType === "damm" ? "DAMM v2" : poolType === "dlmmPro" ? "DLMM Pro" : "DLMM");

export function updateRatioUI() {
  if (!$("metagent-modal-overlay")) return;
  const { draftFilterState: f, cachedAllPools } = state;
  syncRatioSection(f, scopedPoolsForDraft(f, cachedAllPools), poolTypeLabel(f.poolType));
}

export function updateMinVolumeUI() {
  if ($("metagent-modal-overlay")) syncMinVolumeSection(state.draftFilterState);
}

export function updateFilterModalUI() {
  const overlay = $("metagent-modal-overlay");
  if (!overlay) return;
  const { draftFilterState: f, cachedAllPools } = state;
  const isDammV2 = f.poolType === "damm", isDlmm = f.poolType === "dlmm", isDlmmPro = f.poolType === "dlmmPro";
  const typeLabel = poolTypeLabel(f.poolType), isStepScoped = isDlmm || isDlmmPro, isTypeScoped = isDammV2 || isStepScoped;
  const scoped = scopedPoolsForDraft(f, cachedAllPools);

  $("metagent-binstep-card")?.classList.toggle("is-disabled", isDammV2);
  const binHint = $$("#metagent-binstep-card .metagent-flabel-hint")[0];
  if (binHint) binHint.textContent = isDammV2 ? "DLMM Only" : isStepScoped ? `Active ${typeLabel}` : "Multi-select";
  const binContainer = $("metagent-chips-binstep");
  if (binContainer) {
    renderChipGrid(binContainer, {
      kind: "binstep", attr: "data-binstep", standard: [10, 20, 25, 50, 80, 100, 125, 200, 400],
      poolValues: (isDammV2 ? [] : scoped).filter((p) => p.binStep != null && !isNaN(p.binStep)).map((p) => Number(p.binStep)),
      selected: f.binSteps, restrict: isStepScoped,
    });
  }
  const curBins = f.binSteps || ["all"];
  setText("metagent-binstep-active-txt", isDammV2 ? "N/A · DLMM only" : curBins.includes("all") || !curBins.length ? "All" : [...curBins].map(Number).sort((a, b) => a - b).join(", "));
  setText("metagent-binstep-note", isDammV2 ? "DAMM v2 pools have no bin step" : isStepScoped && !scoped.length ? `0 ${typeLabel} pools` : "");

  const feeContainer = $("metagent-chips-basefee");
  if (feeContainer) {
    renderChipGrid(feeContainer, {
      kind: "fee", attr: "data-basefee", standard: [0.01, 0.02, 0.03, 0.04, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.8, 1, 1.5, 2, 3, 5],
      poolValues: scoped.map((p) => roundBaseFee(p.feeTierPct)).filter((v) => v != null),
      selected: f.baseFees, restrict: isTypeScoped, suffix: "%",
    });
  }
  const feeHint = $$("#metagent-basefee-card .metagent-flabel-hint")[0];
  if (feeHint) feeHint.textContent = isTypeScoped ? `Active ${typeLabel}` : "Multi-select";
  const curFees = f.baseFees || ["all"];
  setText("metagent-basefee-active-txt", curFees.includes("all") || !curFees.length ? "All" : [...curFees].map(Number).sort((a, b) => a - b).map((v) => `${v}%`).join(", "));
  setText("metagent-basefee-note", isTypeScoped && !scoped.length ? `0 ${typeLabel} pools` : "");

  syncRatioSection(f, scoped, typeLabel);
  syncMinVolumeSection(f);

  overlay.querySelectorAll(".metagent-fgroup").forEach((group) => {
    const name = group.getAttribute("data-group");
    group.querySelectorAll(".metagent-fbtn").forEach((btn) => {
      const val = btn.getAttribute("data-val");
      btn.classList.toggle("active", name === "topN" ? (val === "all" && f.topN === 999) || parseInt(val, 10) === f.topN : f[name] === val);
    });
  });

  const segText = (group) => overlay.querySelector(`.metagent-fgroup[data-group="${group}"] .metagent-fbtn.active`)?.textContent || "";
  setText("metagent-pooltype-txt", segText("poolType"));
  setText("metagent-topn-txt", segText("topN"));
  setText("metagent-sort-txt", segText("sortBy"));
  setText("metagent-guards-txt", `${[f.onlyWithTvl, f.hideGapped, f.onlyTrustedQuotes].filter(Boolean).length} of 3 on`);

  for (const [id, val] of [["metagent-chk-tvl", f.onlyWithTvl], ["metagent-chk-gapped", f.hideGapped], ["metagent-chk-quotes", !!f.onlyTrustedQuotes]]) {
    const el = $(id);
    if (el) el.checked = val;
  }
}
