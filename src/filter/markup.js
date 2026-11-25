/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: markup
   The window's fixed layout, built with h(). updateFilterModalUI
   (sync.js) adapts labels, segments, granularity chips, fee tiers
   and quote hints to the active chain's venue (Meteora vs Delta).
   ────────────────────────────────────────────────────────────── */

import { PRICE_GAP_WARN_PCT, h, html } from "../config.js";
import { icon, svg } from "../ui/icons.js";

// The filter window's card (header, controls, footer), as an element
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
            h("div", { class: "metagent-modal-subtitle", id: "metagent-filter-subtitle", text: "Configure pool view and liquidity guards" })
          )
        ),
        h("button", { class: "metagent-btn-icon metagent-modal-close-btn", id: "metagent-close-modal", "aria-label": "Close Filter Dialog" },
          icon("close", { size: 8 })
        )
      ),
      // Modal Body
      h("div", { class: "metagent-modal-body metagent-stagger" },
        // 2-Column Row: Pool Type + Top N
        h("div", { class: "metagent-modal-grid-2" },
          h("div", { class: "metagent-fsection" },
            h("div", { class: "metagent-flabel", id: "metagent-pooltype-label", text: "Pool Architecture" }),
            h("div", { class: "metagent-fgroup", "data-group": "poolType" },
              h("button", { class: "metagent-fbtn active", "data-val": "all", text: "All" }),
              h("button", { class: "metagent-fbtn", id: "metagent-pooltype-opt1", "data-val": "dlmm", text: "DLMM" }),
              h("button", { class: "metagent-fbtn", id: "metagent-pooltype-opt2", "data-val": "damm", text: "DAMM v2" })
            )
          ),
          h("div", { class: "metagent-fsection" },
            h("div", { class: "metagent-flabel", text: "Pools Shown" }),
            h("div", { class: "metagent-fgroup", "data-group": "topN" },
              h("button", { class: "metagent-fbtn active", "data-val": "3", text: "Top 3" }),
              h("button", { class: "metagent-fbtn", "data-val": "5", text: "Top 5" }),
              h("button", { class: "metagent-fbtn", "data-val": "10", text: "Top 10" }),
              h("button", { class: "metagent-fbtn", "data-val": "all", text: "All" })
            )
          )
        ),
        // Section: Sort By
        h("div", { class: "metagent-fsection" },
          h("div", { class: "metagent-flabel", text: "Sort By" }),
          h("div", { class: "metagent-fgroup", "data-group": "sortBy" },
            h("button", { class: "metagent-fbtn active", "data-val": "volume", text: "Volume" }),
            h("button", { class: "metagent-fbtn", "data-val": "fees", text: "24h Fees" }),
            h("button", { class: "metagent-fbtn", "data-val": "ratio", text: "Fees/TVL" }),
            h("button", { class: "metagent-fbtn", "data-val": "tvl", text: "TVL" })
          )
        ),
        // Section: Specific Bin Step (Meteora) / Tick Spacing (Delta) Filter
        h("div", { class: "metagent-filter-card", id: "metagent-binstep-card" },
          h("div", { class: "metagent-flabel-row" },
            h("div", { class: "metagent-flabel-wrap" },
              h("span", { class: "metagent-flabel", id: "metagent-granularity-label", text: "Bin Step" }),
              " ",
              h("span", { class: "metagent-flabel-hint", text: "Multi-select" })
            ),
            h("span", { class: "metagent-flabel-sub", id: "metagent-binstep-active-txt", text: "All Steps" })
          ),
          h("div", { class: "metagent-binstep-grid", id: "metagent-chips-binstep" })
        ),
        // Section: Base Fee Tier (Meteora) / Fee Tier (Delta)
        h("div", { class: "metagent-filter-card", id: "metagent-basefee-card" },
          h("div", { class: "metagent-flabel-row" },
            h("div", { class: "metagent-flabel-wrap" },
              h("span", { class: "metagent-flabel", id: "metagent-basefee-label", text: "Base Fee Tier" }),
              " ",
              h("span", { class: "metagent-flabel-hint", text: "Multi-select" })
            ),
            h("span", { class: "metagent-flabel-sub", id: "metagent-basefee-active-txt", text: "All Fees" })
          ),
          h("div", { class: "metagent-fee-grid", id: "metagent-chips-basefee" })
        ),
        // Section: Min 24h Fees / TVL Yield (Interactive Slider + Real-Time Match Counter)
        h("div", { class: "metagent-filter-card", id: "metagent-ratio-card" },
          h("div", { class: "metagent-flabel-row" },
            h("div", { class: "metagent-flabel-wrap" },
              h("span", { class: "metagent-flabel", text: "Min 24h Fees / TVL" }),
              " ",
              h("span", { class: "metagent-ratio-match-badge", id: "metagent-ratio-match-badge", text: "All pools match" })
            ),
            h("div", { class: "metagent-ratio-stat-wrap" },
              h("span", { class: "metagent-flabel-sub", id: "metagent-ratio-active-txt", text: "Any Yield" }),
              " ",
              h("span", { class: "metagent-ratio-apr-sub", id: "metagent-ratio-apr-txt" })
            )
          ),
          // Linear Slider Range Input (0% to 10%, evenly spaced ticks)
          h("div", { class: "metagent-slider-wrap" },
            h("input", { type: "range", class: "metagent-range-slider", id: "metagent-slider-ratio", min: "0", max: "10", step: "0.05", value: "0", "aria-label": "Minimum 24h fees / TVL, in percent", "aria-describedby": "metagent-ratio-active-txt" }),
            h("div", { class: "metagent-slider-ticks" },
              h("span", { text: "0%" }),
              " ",
              h("span", { text: "2%" }),
              " ",
              h("span", { text: "4%" }),
              " ",
              h("span", { text: "6%" }),
              " ",
              h("span", { text: "8%" }),
              " ",
              h("span", { text: "10%+" })
            )
          ),
          // Realistic Quick-Snap Presets
          h("div", { class: "metagent-preset-group metagent-ratio-presets", id: "metagent-chips-minratio" },
            h("button", { class: "metagent-preset-btn metagent-chip active", "data-minratio": "0", text: "Any" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.05", text: "0.05%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.1", text: "0.1%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.25", text: "0.25%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "0.5", text: "0.5%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "1", text: "1.0%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "2", text: "2.0%" }),
            h("button", { class: "metagent-preset-btn metagent-chip", "data-minratio": "5", text: "5.0%" })
          )
        ),
        // Section: Min 24h Volume
        h("div", { class: "metagent-filter-card" },
          h("div", { class: "metagent-flabel-row" },
            h("span", { class: "metagent-flabel", text: "Min 24h Volume" }),
            " ",
            h("span", { class: "metagent-flabel-sub", id: "metagent-vol-active-txt", text: "Any Volume" })
          ),
          h("div", { class: "metagent-filter-control-row" },
            h("div", { class: "metagent-preset-group", id: "metagent-chips-minvol" },
              h("button", { class: "metagent-preset-btn metagent-chip active", "data-minvol": "0", text: "Any" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "1000", text: "$1K+" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "10000", text: "$10K+" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "50000", text: "$50K+" }),
              h("button", { class: "metagent-preset-btn metagent-chip", "data-minvol": "100000", text: "$100K+" })
            ),
            h("div", { class: "metagent-custom-input-wrap" },
              h("span", { class: "metagent-custom-prefix", text: "$" }),
              h("input", { type: "number", class: "metagent-custom-input", id: "metagent-input-minvol", placeholder: "Custom", min: "0", step: "1000", "aria-label": "Custom minimum 24h volume, in USD" })
            )
          )
        ),
        // Section: Safety & Conditions
        h("div", { class: "metagent-fsection" },
          h("div", { class: "metagent-flabel", text: "Safety & Liquidity Guards" }),
          h("div", { class: "metagent-conditions-grid" },
            h("label", { class: "metagent-condition-card" },
              h("input", { type: "checkbox", id: "metagent-chk-tvl" }),
              h("span", { class: "metagent-check-custom" }),
              " ",
              h("span", { class: "metagent-condition-text" },
                h("strong", { text: "Only Active Liquidity" }),
                " ",
                h("span", { text: "Exclude dust (TVL ≥ $1)" })
              )
            ),
            h("label", { class: "metagent-condition-card" },
              h("input", { type: "checkbox", id: "metagent-chk-gapped" }),
              h("span", { class: "metagent-check-custom" }),
              " ",
              h("span", { class: "metagent-condition-text" },
                h("strong", { text: "Hide Gapped Pools" }),
                " ",
                h("span", { text: `Filter >${PRICE_GAP_WARN_PCT}% price diff` })
              )
            ),
            h("label", { class: "metagent-condition-card metagent-condition-card-wide", id: "metagent-card-quotes" },
              h("input", { type: "checkbox", id: "metagent-chk-quotes" }),
              h("span", { class: "metagent-check-custom" }),
              " ",
              h("span", { class: "metagent-condition-text" },
                h("strong", { text: "Verified Quotes Only" }),
                " ",
                h("span", { id: "metagent-quotes-hint", text: "SOL, USD stablecoins, EURC or staked SOL" })
              )
            )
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
