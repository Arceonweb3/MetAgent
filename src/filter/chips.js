/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: chips
   Multi-select values, the bin step and base fee chip grids, the
   yield slider's fill
   ────────────────────────────────────────────────────────────── */

import { html, setHtml } from "../config.js";
import { iconHtml } from "../ui/icons.js";

// Checkmark inside an active chip's checkbox
const TICK = iconHtml("tick", { size: 7.5 });

export function poolsForFilterType(pools, poolType) {
  if (poolType === "damm") return (pools || []).filter((p) => p.type === "DAMM v2");
  if (poolType === "dlmm") return (pools || []).filter((p) => p.type === "DLMM");
  if (poolType === "v4") return (pools || []).filter((p) => p.type === "Uniswap V4");
  if (poolType === "v3") return (pools || []).filter((p) => p.type === "Uniswap V3");
  return pools || [];
}

export function toggleMultiSelectValue(list, val) {
  const cur = Array.isArray(list) ? list : ["all"];
  if (val === "all") return ["all"];
  const next = cur.filter((v) => v !== "all");
  const idx = next.indexOf(val);
  if (idx >= 0) next.splice(idx, 1);
  else next.push(val);
  return next.length > 0 ? next : ["all"];
}

function pruneMultiSelect(list, isValidFn) {
  if (!Array.isArray(list) || list.includes("all")) return list;
  const valid = list.filter(isValidFn);
  return valid.length > 0 ? valid : ["all"];
}

export function paintRatioSliderBg(el, val) {
  const pct = (Math.min(10, val) / 10) * 100;
  el.style.background = `linear-gradient(90deg, var(--metagent-tertiary, #FF5A1F) 0%, var(--metagent-accent, #D946EF) ${pct}%, rgba(255, 255, 255, 0.1) ${pct}%)`;
}

// One multi-select chip grid (bin steps or base fees): "All", the standard values and every value
// the token's pools use, with a dot on values that have pools. restrict: values without a pool are
// disabled and dropped from the selection. Returns the (possibly pruned) selection.
export function renderChipGrid(container, { kind, attr, standard, poolValues, selected, restrict, suffix = "" }) {
  const values = new Set(standard);
  const counts = new Map();
  for (const v of poolValues) {
    values.add(v);
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  if (restrict) selected = pruneMultiSelect(selected, (v) => (counts.get(Number(v)) || 0) > 0);

  const cur = selected || ["all"];
  cur.forEach((v) => {
    if (v !== "all" && !isNaN(Number(v))) values.add(Number(v));
  });
  const isAll = cur.includes("all") || cur.length === 0;

  const allChip = html`
      <button class="metagent-${kind}-chip metagent-chip ${isAll ? "active" : ""}" ${attr}="all">
        <span class="metagent-checkbox-box ${isAll ? "checked" : ""}">
          ${isAll ? TICK : ""}
        </span>
        <span class="metagent-${kind}-val">All</span>
      </button>
    `;
  const valueChips = Array.from(values).sort((a, b) => a - b).map((v) => {
    const isActive = !isAll && cur.includes(String(v));
    const poolCount = counts.get(v) || 0;
    const isDisabled = restrict && poolCount === 0;
    return html`
        <button class="metagent-${kind}-chip metagent-chip ${isActive ? "active" : ""} ${poolCount > 0 ? "has-pools" : ""} ${isDisabled ? "is-disabled" : ""}" ${attr}="${v}" ${isDisabled ? "disabled" : ""}>
          <span class="metagent-checkbox-box ${isActive ? "checked" : ""}">
            ${isActive ? TICK : ""}
          </span>
          <span class="metagent-${kind}-val">${v}${suffix}</span>
          ${poolCount > 0 ? html`<span class="metagent-${kind}-pool-dot"></span>` : ""}
        </button>
      `;
  });
  setHtml(container, html`${allChip}${valueChips}`);
  return selected;
}
