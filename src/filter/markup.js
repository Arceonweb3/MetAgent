/* ──────────────────────────────────────────────────────────────
   MetAgent — Filter window: markup
   The window's fixed layout. updateFilterModalUI (sync.js) fills
   the chips and sets every control's state
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Private scope (body not re-indented): helpers here stay out of the global scope all content scripts share
(function() {

// Every value in html`` is escaped
const html = MetAgent.html;

MetAgent.filterWindowHtml = function() {
  return html`
    <div class="metagent-modal-card" id="metagent-modal-card">
      <!-- Modal Header -->
      <div class="metagent-modal-header">
        <div class="metagent-modal-title-wrap">
          <div class="metagent-modal-icon-badge">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M2.5 4h11M4.5 8h7M6.5 12h3" class="metagent-filter-icon-path" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <div>
            <div class="metagent-modal-title">Filter &amp; Sort Pools</div>
            <div class="metagent-modal-subtitle">Configure pool view and liquidity guards</div>
          </div>
        </div>
        <button class="metagent-btn-icon metagent-modal-close-btn" id="metagent-close-modal" aria-label="Close Filter Dialog">
          ${MetAgent.iconHtml("close", { size: 8 })}
        </button>
      </div>

      <!-- Modal Body -->
      <div class="metagent-modal-body metagent-stagger">
        <!-- 2-Column Row: Pool Type + Top N -->
        <div class="metagent-modal-grid-2">
          <div class="metagent-fsection">
            <div class="metagent-flabel">Pool Architecture</div>
            <div class="metagent-fgroup" data-group="poolType">
              <button class="metagent-fbtn active" data-val="all">All</button>
              <button class="metagent-fbtn" data-val="dlmm">DLMM</button>
              <button class="metagent-fbtn" data-val="damm_v2">DAMM v2</button>
            </div>
          </div>
          <div class="metagent-fsection">
            <div class="metagent-flabel">Pools Shown</div>
            <div class="metagent-fgroup" data-group="topN">
              <button class="metagent-fbtn active" data-val="3">Top 3</button>
              <button class="metagent-fbtn" data-val="5">Top 5</button>
              <button class="metagent-fbtn" data-val="10">Top 10</button>
              <button class="metagent-fbtn" data-val="all">All</button>
            </div>
          </div>
        </div>

        <!-- Section: Sort By -->
        <div class="metagent-fsection">
          <div class="metagent-flabel">Sort By</div>
          <div class="metagent-fgroup" data-group="sortBy">
            <button class="metagent-fbtn active" data-val="volume">Volume</button>
            <button class="metagent-fbtn" data-val="fees">24h Fees</button>
            <button class="metagent-fbtn" data-val="ratio">Fees/TVL</button>
            <button class="metagent-fbtn" data-val="tvl">TVL</button>
          </div>
        </div>

        <!-- Section: Specific Bin Step Filter -->
        <div class="metagent-filter-card" id="metagent-binstep-card">
          <div class="metagent-flabel-row">
            <div class="metagent-flabel-wrap">
              <span class="metagent-flabel">Bin Step</span>
              <span class="metagent-flabel-hint">Multi-select</span>
            </div>
            <span class="metagent-flabel-sub" id="metagent-binstep-active-txt">All Steps</span>
          </div>
          <div class="metagent-binstep-grid" id="metagent-chips-binstep">
            <!-- Dynamically populated in updateFilterModalUI with 5x2 checkbox tiles -->
          </div>
        </div>

        <!-- Section: Base Fee Tier (Multi-select Grid) -->
        <div class="metagent-filter-card" id="metagent-basefee-card">
          <div class="metagent-flabel-row">
            <div class="metagent-flabel-wrap">
              <span class="metagent-flabel">Base Fee Tier</span>
              <span class="metagent-flabel-hint">Multi-select</span>
            </div>
            <span class="metagent-flabel-sub" id="metagent-basefee-active-txt">All Fees</span>
          </div>
          <div class="metagent-fee-grid" id="metagent-chips-basefee">
            <!-- Dynamically populated in updateFilterModalUI with Meteora DLMM tiers -->
          </div>
        </div>

        <!-- Section: Min 24h Fees / TVL Yield (Interactive Slider + Real-Time Match Counter) -->
        <div class="metagent-filter-card" id="metagent-ratio-card">
          <div class="metagent-flabel-row">
            <div class="metagent-flabel-wrap">
              <span class="metagent-flabel">Min 24h Fees / TVL</span>
              <span class="metagent-ratio-match-badge" id="metagent-ratio-match-badge">All pools match</span>
            </div>
            <div class="metagent-ratio-stat-wrap">
              <span class="metagent-flabel-sub" id="metagent-ratio-active-txt">Any Yield</span>
              <span class="metagent-ratio-apr-sub" id="metagent-ratio-apr-txt"></span>
            </div>
          </div>

          <!-- Slider Range Input -->
          <div class="metagent-slider-wrap">
            <input
              type="range"
              class="metagent-range-slider"
              id="metagent-slider-ratio"
              min="0"
              max="10"
              step="0.05"
              value="0"
              aria-label="Minimum 24h fees / TVL, in percent"
              aria-describedby="metagent-ratio-active-txt"
            />
            <div class="metagent-slider-ticks">
              <span>0%</span>
              <span>0.25%</span>
              <span>0.5%</span>
              <span>1%</span>
              <span>2%</span>
              <span>5%</span>
              <span>10%+</span>
            </div>
          </div>

          <!-- Realistic Quick-Snap Presets -->
          <div class="metagent-preset-group metagent-ratio-presets" id="metagent-chips-minratio">
            <button class="metagent-preset-btn metagent-chip active" data-minratio="0">Any</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.05">0.05%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.1">0.1%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.25">0.25%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="0.5">0.5%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="1">1.0%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="2">2.0%</button>
            <button class="metagent-preset-btn metagent-chip" data-minratio="5">5.0%</button>
          </div>
        </div>

        <!-- Section: Min 24h Volume -->
        <div class="metagent-filter-card">
          <div class="metagent-flabel-row">
            <span class="metagent-flabel">Min 24h Volume</span>
            <span class="metagent-flabel-sub" id="metagent-vol-active-txt">Any Volume</span>
          </div>
          <div class="metagent-filter-control-row">
            <div class="metagent-preset-group" id="metagent-chips-minvol">
              <button class="metagent-preset-btn metagent-chip active" data-minvol="0">Any</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="1000">$1K+</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="10000">$10K+</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="50000">$50K+</button>
              <button class="metagent-preset-btn metagent-chip" data-minvol="100000">$100K+</button>
            </div>
            <div class="metagent-custom-input-wrap">
              <span class="metagent-custom-prefix">$</span>
              <input type="number" class="metagent-custom-input" id="metagent-input-minvol" placeholder="Custom" min="0" step="1000" aria-label="Custom minimum 24h volume, in USD" />
            </div>
          </div>
        </div>

        <!-- Section: Safety & Conditions -->
        <div class="metagent-fsection">
          <div class="metagent-flabel">Safety &amp; Liquidity Guards</div>
          <div class="metagent-conditions-grid">
            <label class="metagent-condition-card">
              <input type="checkbox" id="metagent-chk-tvl" />
              <span class="metagent-check-custom"></span>
              <span class="metagent-condition-text">
                <strong>Only Active Liquidity</strong>
                <span>Exclude dust (TVL &ge; $1)</span>
              </span>
            </label>
            <label class="metagent-condition-card">
              <input type="checkbox" id="metagent-chk-gapped" />
              <span class="metagent-check-custom"></span>
              <span class="metagent-condition-text">
                <strong>Hide Gapped Pools</strong>
                <span>Filter &gt;${MetAgent.PRICE_GAP_WARN_PCT}% price diff</span>
              </span>
            </label>
            <label class="metagent-condition-card metagent-condition-card-wide" id="metagent-card-quotes">
              <input type="checkbox" id="metagent-chk-quotes" />
              <span class="metagent-check-custom"></span>
              <span class="metagent-condition-text">
                <strong>Verified Quotes Only (SOL, USDC, USDT)</strong>
                <span>Filter out scam tokens &amp; unusual quote assets</span>
              </span>
            </label>
          </div>
        </div>
      </div>

      <!-- Modal Footer -->
      <div class="metagent-modal-footer">
        <button class="metagent-btn-freset" id="metagent-btn-freset">Reset Defaults</button>
        <button class="metagent-btn-fapply" id="metagent-btn-fapply">Apply Filters</button>
      </div>
    </div>
  `;
};

})();
