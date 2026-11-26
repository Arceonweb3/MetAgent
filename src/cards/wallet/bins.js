/* ──────────────────────────────────────────────────────────────
   MetAgent — Wallet view: DLMM strategy, range & bin chart markup
   Pure markup helpers for open/closed DLMM position range lines
   and open DLMM liquidity bin histograms.
   ────────────────────────────────────────────────────────────── */

import { lpBinOfPrice, lpRangeFromEntry, lpRangeFrom } from "../../shared/pools.js";
import { html } from "../../config.js";
import { rangePct } from "./format.js";

// The strategy: "Bid-Ask", or a mix with its shares ("Bid-Ask 70% · Spot 30%"), a shimmer while it loads
export function strategyHtml(p, strategy) {
  if (p.type !== "DLMM") return "";
  if (strategy === "loading") return html`<span class="metagent-skel metagent-wallet-strategy-skel" aria-label="Strategy loading"></span>`;
  if (!strategy?.label) return html`<span class="metagent-wallet-strategy is-unknown">Strategy —</span>`;
  const mixed = strategy.mix.length > 1;
  const text = mixed ? strategy.mix.map((m) => `${m.shape} ${m.pct}%`).join(" · ") : strategy.mix[0].shape;
  return html`<span class="metagent-wallet-strategy${mixed ? " is-mixed" : ""}">${text}</span>`;
}

// The entry bin: the first deposit's active bin (its transaction), else the price paid for what
// was deposited (Meteora's deposit totals), else the pool's price at the opening (5m candles;
// approx when the price moved during that candle). undefined while the strategy loads.
function entryOf(p, strategy) {
  if (strategy === "loading") return undefined;
  const exactBin = strategy?.entryBin ?? p.depositEntryBin ?? null;
  const candleBin = exactBin != null ? null : lpBinOfPrice(p, strategy?.entryPrice);
  return { bin: exactBin ?? candleBin, approx: candleBin != null && strategy.entryExact !== true };
}

// The range line: how far below and above the entry price the range reaches
export function rangeHtml(p, strategy) {
  if (p.type !== "DLMM") return html`<span class="metagent-wallet-range-label">Range</span><span class="metagent-wallet-range-none">— (DAMM v2)</span>`;
  const entry = entryOf(p, strategy);
  const r = entry ? lpRangeFromEntry(p, entry.bin) : null;
  const near = entry?.approx ? "≈" : "";
  // Without any entry (only the quote token was deposited): the range's width, from its own min and max
  const width = !r && entry ? lpRangeFrom(p, p.minPrice) : null;
  const ends = r
    ? html`<span class="metagent-wallet-range-down">↓ ${near}${rangePct(r.downPct)}</span><span class="metagent-wallet-range-up">↑ ${near}${rangePct(r.upPct)}</span>`
    : width
      ? html`<span class="metagent-wallet-range-up">↕ ${rangePct(width.upPct)}</span><span class="metagent-wallet-range-from">wide</span>`
      : html`<span class="metagent-wallet-range-none">${entry === undefined ? "…" : "↓ — ↑ —"}</span>`;
  return html`<span class="metagent-wallet-range-label">Range</span>${ends}`;
}

// At most this many bars: wider positions add up neighbouring bins, so a bar stays a few px wide
const MAX_BARS = 70;

/**
 * The bars of a bin chart: LpBins.bins grouped into at most `maxBars`, each { x, y } (the X and Y
 * parts, valued in Y) and `h`, its height in % of the tallest bar (0 for an empty one, else at least 4).
 */
export function walletBinBars(lpBins, maxBars = MAX_BARS) {
  const bins = lpBins?.bins || [];
  const size = Math.max(1, Math.ceil(bins.length / maxBars));
  const bars = [];
  for (let i = 0; i < bins.length; i += size) {
    let x = 0, y = 0;
    for (const [bx, by] of bins.slice(i, i + size)) {
      x += Number.isFinite(bx) && bx > 0 ? bx : 0;
      y += Number.isFinite(by) && by > 0 ? by : 0;
    }
    bars.push({ x, y });
  }
  const max = Math.max(0, ...bars.map((b) => b.x + b.y));
  for (const b of bars) b.h = max > 0 && b.x + b.y > 0 ? Math.max(4, Math.round(((b.x + b.y) / max) * 100)) : 0;
  return bars;
}

// Where a bin sits along the chart, 0–100 (the middle of its bar), clamped to the edges
const binPct = (bins, id) => Math.min(100, Math.max(0, ((id - bins.lowerBinId + 0.5) / bins.bins.length) * 100));

// The plain bar from min to max with the entry (tick) and the price now (dot), when the bins are unknown
function barHtml(p, entry) {
  const r = entry ? lpRangeFromEntry(p, entry.bin) : null;
  const nowPct = r ? r.nowPct : lpRangeFromEntry(p, p.lowerBinId)?.nowPct ?? null;
  if (nowPct == null) return "";
  const where = nowPct <= 0 ? "at or below the range's low end" : nowPct >= 100 ? "at or above the range's high end" : `${Math.round(nowPct)}% of the way up the range`;
  return html`
    <span class="metagent-wallet-range-bar${p.inRange === false ? " is-out" : ""}" role="img" aria-label="${`Price now: ${where}`}">
      ${r?.entryPct != null ? html`<span class="metagent-wallet-range-entry" style="${`left: ${r.entryPct.toFixed(1)}%`}"></span>` : ""}
      <span class="metagent-wallet-range-now" style="${`left: ${nowPct.toFixed(1)}%`}"></span>
    </span>`;
}

// An open position's chart row: the bins (Meteora's liquidity chart), a shimmer while they load, the
// plain bar from min to max when they couldn't be read, or a note for DAMM v2 (one price curve, no bins)
export function chartHtml(p, strategy, bins) {
  if (p.type !== "DLMM") return html`<span class="metagent-wallet-bins-none">No bins in DAMM v2</span>`;
  if (bins === "loading") return html`<span class="metagent-skel metagent-wallet-bins-skel" aria-hidden="true"></span>`;
  const entry = entryOf(p, strategy);
  if (!bins?.bins?.length) return barHtml(p, entry);
  const [xName, yName] = String(p.name || "").split(" / ");
  const n = bins.bins.length;
  const active = bins.activeBinId;
  const below = active < bins.lowerBinId;
  const above = active > bins.upperBinId;
  const where = below ? "below the range" : above ? "above the range"
    : `${Math.round(binPct(bins, active))}% of the way up the range`;
  const label = `Liquidity in ${n} bin${n === 1 ? "" : "s"}: ${yName || "quote"} below the price, ${xName || "token"} above. Price now ${where}.`;
  const bars = walletBinBars(bins);
  // Everything withdrawn, the position account still open: nothing to draw
  if (!bars.some((b) => b.h)) return html`<span class="metagent-wallet-bins-none">No liquidity left in the range</span>`;
  const binBar = (b) => {
    if (!b.h) return html`<span class="metagent-wallet-bin is-empty"></span>`;
    const ySide = b.y / (b.x + b.y);
    const cls = ySide >= 0.995 ? "is-y" : ySide <= 0.005 ? "is-x" : "is-mixed";
    const style = cls === "is-mixed" ? `height: ${b.h}%; --metagent-wallet-bin-y-share: ${(ySide * 100).toFixed(0)}%` : `height: ${b.h}%`;
    return html`<span class="metagent-wallet-bin ${cls}" style="${style}"></span>`;
  };
  const entryBin = entry?.bin;
  const showEntry = Number.isInteger(entryBin) && entryBin >= bins.lowerBinId && entryBin <= bins.upperBinId;
  return html`
    <span class="metagent-wallet-bins${below || above ? " is-out" : ""}" role="img" aria-label="${label}">
      <span class="metagent-wallet-bins-bars">${bars.map(binBar)}</span>
      ${showEntry ? html`<span class="metagent-wallet-bins-entry" style="${`left: ${binPct(bins, entryBin).toFixed(1)}%`}"></span>` : ""}
      <span class="metagent-wallet-bins-now${below ? " is-below" : above ? " is-above" : ""}" style="${`left: ${binPct(bins, active).toFixed(1)}%`}"></span>
    </span>`;
}
