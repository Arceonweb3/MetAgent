import { PRICE_GAP_WARN_PCT, h, html, setHtml } from "../config.js";
import { icon, iconHtml, svg } from "../ui/icons.js";
import { activeElement } from "../ui/shadow.js";

const TICK = iconHtml("tick", { size: 7.5 });
/** @type {WeakMap<Element, string>} */
const lastChipGridSig = new WeakMap();

export function toggleMultiSelectValue(list, val) {
  if (val === "all") return ["all"];
  const next = (Array.isArray(list) ? list : ["all"]).filter((v) => v !== "all");
  const idx = next.indexOf(val);
  if (idx >= 0) next.splice(idx, 1);
  else next.push(val);
  return next.length > 0 ? next : ["all"];
}

export function pruneMultiSelect(list, isValidFn) {
  if (!Array.isArray(list) || list.includes("all")) return list;
  const valid = list.filter(isValidFn);
  return valid.length > 0 ? valid : ["all"];
}

export function paintRatioSliderBg(el, val) {
  const pct = (Math.min(10, val) / 10) * 100;
  el.style.background = `linear-gradient(90deg, var(--metagent-ui-hot) 0%, var(--metagent-ui-accent-2) ${pct}%, rgba(255, 255, 255, 0.1) ${pct}%)`;
}

export function renderChipGrid(container, { kind, attr, standard, poolValues, selected, restrict, suffix = "" }) {
  const values = new Set(standard), counts = new Map();
  for (const v of poolValues) { values.add(v); counts.set(v, (counts.get(v) || 0) + 1); }
  const cur = selected || ["all"];
  for (const v of cur) if (v !== "all" && !isNaN(Number(v))) values.add(Number(v));
  const isAll = cur.includes("all") || cur.length === 0;
  const sortedValues = Array.from(values).sort((a, b) => a - b);
  const sig = `${kind}|${attr}|${suffix}|${restrict ? 1 : 0}|${isAll ? 1 : 0}|${sortedValues.map((v) => `${v}:${!isAll && cur.includes(String(v)) ? 1 : 0}:${(counts.get(v) || 0) > 0 ? 1 : 0}`).join(",")}`;
  if (container.childElementCount > 0 && lastChipGridSig.get(container) === sig) return;

  const focused = activeElement();
  const focusedVal = focused && container.contains(focused) ? focused.getAttribute(attr) : null;
  const allChip = html`
    <button class="metagent-${kind}-chip metagent-chip ${isAll ? "active" : ""}" ${attr}="all">
      <span class="metagent-checkbox-box ${isAll ? "checked" : ""}">${isAll ? TICK : ""}</span>
      <span class="metagent-${kind}-val">All</span>
    </button>`;
  const valueChips = sortedValues.map((v) => {
    const isActive = !isAll && cur.includes(String(v)), count = counts.get(v) || 0, disabled = restrict && count === 0;
    return html`
      <button class="metagent-${kind}-chip metagent-chip ${isActive ? "active" : ""} ${count > 0 ? "has-pools" : ""} ${disabled ? "is-disabled" : ""}" ${attr}="${v}" ${disabled ? "disabled" : ""}>
        <span class="metagent-checkbox-box ${isActive ? "checked" : ""}">${isActive ? TICK : ""}</span>
        <span class="metagent-${kind}-val">${v}${suffix}</span>
        ${count > 0 ? html`<span class="metagent-${kind}-pool-dot"></span>` : ""}
      </button>`;
  });
  setHtml(container, html`${allChip}${valueChips}`);
  lastChipGridSig.set(container, sig);

  if (focusedVal != null) {
    const esc = typeof CSS?.escape === "function" ? CSS.escape(focusedVal) : focusedVal.replace(/["\\]/g, "\\$&");
    const nextFocus = /** @type {HTMLElement | null} */ (container.querySelector(`button[${attr}="${esc}"]`));
    if (nextFocus && !nextFocus.hasAttribute("disabled")) nextFocus.focus?.({ preventScroll: true });
  }
}

const chevron = () =>
  svg(html`<svg class="metagent-facc-chevron" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M2.5 4L5 6.5 7.5 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg>`);

function section(key, label, valueId, ...panel) {
  const headId = `metagent-facc-head-${key}`, panelId = `metagent-facc-panel-${key}`;
  return h("div", { class: "metagent-facc", "data-section": key },
    h("button", { type: "button", class: "metagent-facc-head", id: headId, "aria-expanded": "false", "aria-controls": panelId },
      h("span", { class: "metagent-facc-label", text: label }),
      h("span", { class: "metagent-facc-value", id: valueId }),
      chevron()
    ),
    h("div", { class: "metagent-facc-panel", id: panelId, role: "region", "aria-labelledby": headId, hidden: true }, ...panel)
  );
}

const hintRow = (...children) => h("div", { class: "metagent-facc-hint-row" }, ...children);
const segmented = (group, label, buttons) =>
  h("div", { class: "metagent-fgroup", "data-group": group, role: "group", "aria-label": label },
    ...buttons.map(([val, text], i) => h("button", { type: "button", class: `metagent-fbtn${i === 0 ? " active" : ""}`, "data-val": val, text })));
const presets = (id, attr, items) =>
  h("div", { class: `metagent-preset-group${id === "metagent-chips-minratio" ? " metagent-ratio-presets" : ""}`, id },
    ...items.map(([v, text], i) => h("button", { type: "button", class: `metagent-preset-btn metagent-chip${i === 0 ? " active" : ""}`, [attr]: v, text })));
const guard = (id, title, sub, extra = {}) =>
  h("label", { class: "metagent-condition-card", ...extra },
    h("input", { type: "checkbox", id }),
    h("span", { class: "metagent-check-custom" }), " ",
    h("span", { class: "metagent-condition-text" }, h("strong", { text: title }), " ", h("span", { text: sub })));
const chipCard = (cardId, hint, noteId, gridClass, gridId) =>
  h("div", { class: "metagent-facc-card", id: cardId },
    hintRow(h("span", { class: "metagent-flabel-hint", text: hint }), h("span", { class: "metagent-facc-note", id: noteId })),
    h("div", { class: gridClass, id: gridId }));

export function filterWindowCard() {
  return h("div", { class: "metagent-modal-card", id: "metagent-modal-card" },
    h("div", { class: "metagent-modal-header" },
      h("div", { class: "metagent-modal-title-wrap" },
        h("div", { class: "metagent-modal-icon-badge" },
          svg(html`<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2.5 4h11M4.5 8h7M6.5 12h3" class="metagent-filter-icon-path" stroke-width="2" stroke-linecap="round"></path></svg>`)),
        h("div", null,
          h("div", { class: "metagent-modal-title", text: "Filter & Sort Pools" }),
          h("div", { class: "metagent-modal-subtitle", text: "Configure pool view and liquidity guards" }))),
      h("button", { class: "metagent-btn-icon metagent-modal-close-btn", id: "metagent-close-modal", "aria-label": "Close Filter Dialog" }, icon("close", { size: 8 }))),
    h("div", { class: "metagent-modal-body metagent-facc-list metagent-stagger" },
      section("poolType", "Pool type", "metagent-pooltype-txt", segmented("poolType", "Pool type", [["all", "All"], ["dlmm", "DLMM"], ["dlmmPro", "DLMM Pro"], ["damm", "DAMM v2"]])),
      section("topN", "Pools shown", "metagent-topn-txt", segmented("topN", "Pools shown", [["3", "Top 3"], ["5", "Top 5"], ["10", "Top 10"], ["all", "All"]])),
      section("sortBy", "Sort by", "metagent-sort-txt", segmented("sortBy", "Sort by", [["volume", "Volume"], ["fees", "24h Fees"], ["ratio", "Fees/TVL"], ["tvl", "TVL"]])),
      section("binStep", "Bin step", "metagent-binstep-active-txt", chipCard("metagent-binstep-card", "Multi-select", "metagent-binstep-note", "metagent-binstep-grid", "metagent-chips-binstep")),
      section("baseFee", "Base fee tier", "metagent-basefee-active-txt", chipCard("metagent-basefee-card", "Multi-select", "metagent-basefee-note", "metagent-fee-grid", "metagent-chips-basefee")),
      section("ratio", "Min 24h fees / TVL", "metagent-ratio-active-txt",
        hintRow(h("span", { class: "metagent-ratio-match-badge", id: "metagent-ratio-match-badge", text: "All pools match" }), h("span", { class: "metagent-ratio-apr-sub", id: "metagent-ratio-apr-txt" })),
        h("div", { class: "metagent-slider-wrap" },
          h("input", { type: "range", class: "metagent-range-slider", id: "metagent-slider-ratio", min: "0", max: "10", step: "0.05", value: "0", "aria-label": "Minimum 24h fees / TVL, in percent", "aria-describedby": "metagent-ratio-active-txt" }),
          h("div", { class: "metagent-slider-ticks", "aria-hidden": "true" }, ...["0%", "2%", "4%", "6%", "8%", "10%+"].map((t) => h("span", { text: t })))),
        presets("metagent-chips-minratio", "data-minratio", [["0", "Any"], ["0.05", "0.05%"], ["0.1", "0.1%"], ["0.25", "0.25%"], ["0.5", "0.5%"], ["1", "1.0%"], ["2", "2.0%"], ["5", "5.0%"]])),
      section("minVol", "Min 24h volume", "metagent-vol-active-txt",
        h("div", { class: "metagent-filter-control-row" },
          presets("metagent-chips-minvol", "data-minvol", [["0", "Any"], ["1000", "$1K+"], ["10000", "$10K+"], ["50000", "$50K+"], ["100000", "$100K+"]]),
          h("div", { class: "metagent-custom-input-wrap" },
            h("span", { class: "metagent-custom-prefix", text: "$" }),
            h("input", { type: "number", class: "metagent-custom-input", id: "metagent-input-minvol", placeholder: "Custom", min: "0", step: "1000", "aria-label": "Custom minimum 24h volume, in USD" })))),
      section("guards", "Safety guards", "metagent-guards-txt",
        h("div", { class: "metagent-conditions-grid" },
          guard("metagent-chk-tvl", "Only Active Liquidity", "Exclude dust (TVL ≥ $1)"),
          guard("metagent-chk-gapped", "Hide Gapped Pools", `Filter >${PRICE_GAP_WARN_PCT}% price diff`),
          guard("metagent-chk-quotes", "Verified Quotes Only", "SOL, USD stablecoins, EURC or staked SOL", { class: "metagent-condition-card metagent-condition-card-wide", id: "metagent-card-quotes" })))),
    h("div", { class: "metagent-modal-footer" },
      h("button", { class: "metagent-btn-freset", id: "metagent-btn-freset", text: "Reset Defaults" }),
      h("button", { class: "metagent-btn-fapply", id: "metagent-btn-fapply", text: "Apply Filters" }))
  );
}
