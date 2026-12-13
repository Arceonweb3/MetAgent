/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: markup
   The window's fixed layout, built with h(): an accordion of eight
   sections. Each section is a header button (setting name + current
   value) and a panel with today's controls. updateFilterModalUI
   (sync.js) fills the chips, values and every control's state;
   events.js opens and closes the sections.
   ────────────────────────────────────────────────────────────── */

import { PRICE_GAP_WARN_PCT, h, html } from "../config.js";
import { icon, svg } from "../ui/icons.js";

// Chevron at the right of a section header; CSS turns it when the section is open
const chevron = () =>
  svg(html`<svg class="metagent-facc-chevron" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M2.5 4L5 6.5 7.5 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg>`);

// One accordion section: the header button names the setting and shows its value (valueId,
// filled by sync.js); the panel holds the controls and stays hidden until the header opens it
function section(key, label, valueId, ...panel) {
  const headId = `metagent-facc-head-${key}`;
  const panelId = `metagent-facc-panel-${key}`;
  return h("div", { class: "metagent-facc", "data-section": key },
    h("button", { type: "button", class: "metagent-facc-head", id: headId, "aria-expanded": "false", "aria-controls": panelId },
      h("span", { class: "metagent-facc-label", text: label }),
      h("span", { class: "metagent-facc-value", id: valueId }),
      chevron()
    ),
    h("div", { class: "metagent-facc-panel", id: panelId, role: "region", "aria-labelledby": headId, hidden: true }, ...panel)
  );
}

// A small line above a panel's controls (multi-select hint, pool count notes)
const hintRow = (...children) => h("div", { class: "metagent-facc-hint-row" }, ...children);

const segmented = (group, label, buttons) =>
  h("div", { class: "metagent-fgroup", "data-group": group, role: "group", "aria-label": label },
    ...buttons.map(([val, text], i) => h("button", { type: "button", class: `metagent-fbtn${i === 0 ? " active" : ""}`, "data-val": val, text }))
  );

const guard = (id, title, sub, extra = {}) =>
  h("label", { class: "metagent-condition-card", ...extra },
    h("input", { type: "checkbox", id }),
    h("span", { class: "metagent-check-custom" }),
    " ",
    h("span", { class: "metagent-condition-text" },
      h("strong", { text: title }),
      " ",
      h("span", { text: sub })
    )
  );

// The filter window's card (header, accordion, footer), as an element
export function filterWindowCard() {
  return (
    h("div", { class: "metagent-modal-card", id: "metagent-modal-card" },
      // Modal Header
      h("div", { class: "metagent-modal-header" },
        h("div", { class: "metagent-modal-title-wrap" },
          h("div", { class: "metagent-modal-icon-badge" },
            svg(html`<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2.5 4h11M4.5 8h7M6.5 12h3" class="metagent-filter-icon-path" stroke-width="2" stroke-linecap="round"></path></svg>`)
          ),
          h("div", null,
            h("div", { class: "metagent-modal-title", text: "Filter & Sort Pools" }),
            h("div", { class: "metagent-modal-subtitle", text: "Configure pool view and liquidity guards" })
          )
        ),
        h("button", { class: "metagent-btn-icon metagent-modal-close-btn", id: "metagent-close-modal", "aria-label": "Close Filter Dialog" },
          icon("close", { size: 8 })
        )
      ),
      // Modal Body: one section per setting, one open at a time
      h("div", { class: "metagent-modal-body metagent-facc-list metagent-stagger" },
        section("poolType", "Pool type", "metagent-pooltype-txt",
          segmented("poolType", "Pool type", [["all", "All"], ["dlmm", "DLMM"], ["damm", "DAMM v2"]])
        ),
        section("topN", "Pools shown", "metagent-topn-txt",
          segmented("topN", "Pools shown", [["3", "Top 3"], ["5", "Top 5"], ["10", "Top 10"], ["all", "All"]])
        ),
        section("sortBy", "Sort by", "metagent-sort-txt",
          segmented("sortBy", "Sort by", [["volume", "Volume"], ["fees", "24h Fees"], ["ratio", "Fees/TVL"], ["tvl", "TVL"]])
        ),
        section("binStep", "Bin step", "metagent-binstep-active-txt",
          h("div", { class: "metagent-facc-card", id: "metagent-binstep-card" },
            hintRow(
              h("span", { class: "metagent-flabel-hint", text: "Multi-select" }),
              h("span", { class: "metagent-facc-note", id: "metagent-binstep-note" })
            ),
            h("div", { class: "metagent-binstep-grid", id: "metagent-chips-binstep" }) /* Filled by updateFilterModalUI: 5x2 checkbox tiles */
          )
        ),
        section("baseFee", "Base fee tier", "metagent-basefee-active-txt",
          h("div", { class: "metagent-facc-card", id: "metagent-basefee-card" },
            hintRow(
              h("span", { class: "metagent-flabel-hint", text: "Multi-select" }),
              h("span", { class: "metagent-facc-note", id: "metagent-basefee-note" })
            ),
            h("div", { class: "metagent-fee-grid", id: "metagent-chips-basefee" }) /* Filled by updateFilterModalUI with Meteora DLMM tiers */
          )
        ),
        section("ratio", "Min 24h fees / TVL", "metagent-ratio-active-txt",
          hintRow(
            h("span", { class: "metagent-ratio-match-badge", id: "metagent-ratio-match-badge", text: "All pools match" }),
            h("span", { class: "metagent-ratio-apr-sub", id: "metagent-ratio-apr-txt" })
          ),
          // Linear Slider Range Input (0% to 10%, evenly spaced ticks)
          h("div", { class: "metagent-slider-wrap" },
            h("input", { type: "range", class: "metagent-range-slider", id: "metagent-slider-ratio", min: "0", max: "10", step: "0.05", value: "0", "aria-label": "Minimum 24h fees / TVL, in percent", "aria-describedby": "metagent-ratio-active-txt" }),
            h("div", { class: "metagent-slider-ticks", "aria-hidden": "true" },
              ...["0%", "2%", "4%", "6%", "8%", "10%+"].map((t) => h("span", { text: t }))
            )
          ),
          // Quick-snap presets
          h("div", { class: "metagent-preset-group metagent-ratio-presets", id: "metagent-chips-minratio" },
            ...[["0", "Any"], ["0.05", "0.05%"], ["0.1", "0.1%"], ["0.25", "0.25%"], ["0.5", "0.5%"], ["1", "1.0%"], ["2", "2.0%"], ["5", "5.0%"]].map(([v, t], i) =>
              h("button", { type: "button", class: `metagent-preset-btn metagent-chip${i === 0 ? " active" : ""}`, "data-minratio": v, text: t }))
          )
        ),
        section("minVol", "Min 24h volume", "metagent-vol-active-txt",
          h("div", { class: "metagent-filter-control-row" },
            h("div", { class: "metagent-preset-group", id: "metagent-chips-minvol" },
              ...[["0", "Any"], ["1000", "$1K+"], ["10000", "$10K+"], ["50000", "$50K+"], ["100000", "$100K+"]].map(([v, t], i) =>
                h("button", { type: "button", class: `metagent-preset-btn metagent-chip${i === 0 ? " active" : ""}`, "data-minvol": v, text: t }))
            ),
            h("div", { class: "metagent-custom-input-wrap" },
              h("span", { class: "metagent-custom-prefix", text: "$" }),
              h("input", { type: "number", class: "metagent-custom-input", id: "metagent-input-minvol", placeholder: "Custom", min: "0", step: "1000", "aria-label": "Custom minimum 24h volume, in USD" })
            )
          )
        ),
        section("guards", "Safety guards", "metagent-guards-txt",
          h("div", { class: "metagent-conditions-grid" },
            guard("metagent-chk-tvl", "Only Active Liquidity", "Exclude dust (TVL ≥ $1)"),
            guard("metagent-chk-gapped", "Hide Gapped Pools", `Filter >${PRICE_GAP_WARN_PCT}% price diff`),
            // Kinds, not a list: stays true when a quote token is added (QUOTE_TOKENS, src/shared/pools.js)
            guard("metagent-chk-quotes", "Verified Quotes Only", "SOL, USD stablecoins, EURC or staked SOL",
              { class: "metagent-condition-card metagent-condition-card-wide", id: "metagent-card-quotes" })
          )
        )
      ),
      // Modal Footer
      h("div", { class: "metagent-modal-footer" },
        h("button", { class: "metagent-btn-freset", id: "metagent-btn-freset", text: "Reset Defaults" }),
        h("button", { class: "metagent-btn-fapply", id: "metagent-btn-fapply", text: "Apply Filters" })
      )
    )
  );
}
