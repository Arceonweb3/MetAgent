import { lpBinOfPrice, lpRangeFromEntry, lpRangeFrom } from "../../shared/pools.js";
import { html } from "../../config.js";
import { rangePct } from "./format.js";

const MAX_BARS = 70;

export function strategyHtml(p, strategy) {
  if (p.type === "DLMM Pro") {
    if (!p.proStrategy?.label) return "";
    const mixed = p.proStrategy.mix.length > 1;
    const text = mixed ? p.proStrategy.mix.map((m) => `${m.shape} ${m.pct}%`).join(" · ") : p.proStrategy.mix[0].shape;
    return html`<span class="metagent-wallet-strategy${mixed ? " is-mixed" : ""}">${text}</span>`;
  }
  if (p.type !== "DLMM") return "";
  if (strategy === "loading") return html`<span class="metagent-skel metagent-wallet-strategy-skel" aria-label="Strategy loading"></span>`;
  if (!strategy?.label) return html`<span class="metagent-wallet-strategy is-unknown">Strategy —</span>`;
  const mixed = strategy.mix.length > 1;
  const text = mixed ? strategy.mix.map((m) => `${m.shape} ${m.pct}%`).join(" · ") : strategy.mix[0].shape;
  return html`<span class="metagent-wallet-strategy${mixed ? " is-mixed" : ""}">${text}</span>`;
}

function entryOf(p, strategy) {
  if (strategy === "loading") return undefined;
  const exactBin = strategy?.entryBin ?? p.depositEntryBin ?? null;
  const candleBin = exactBin != null ? null : lpBinOfPrice(p, strategy?.entryPrice);
  return { bin: exactBin ?? candleBin, approx: candleBin != null && strategy.entryExact !== true };
}

export function rangeHtml(p, strategy) {
  if (p.type === "DAMM v2") return html`<span class="metagent-wallet-range-label">Range</span><span class="metagent-wallet-range-none">— (DAMM v2)</span>`;
  if (p.type === "DLMM Pro") {
    const width = lpRangeFrom(p, p.minPrice);
    const ends = width
      ? html`<span class="metagent-wallet-range-up">↕ ${rangePct(width.upPct)}</span><span class="metagent-wallet-range-from">wide</span>`
      : html`<span class="metagent-wallet-range-none">↓ — ↑ —</span>`;
    return html`<span class="metagent-wallet-range-label">Range</span>${ends}`;
  }
  const entry = entryOf(p, strategy);
  const r = entry ? lpRangeFromEntry(p, entry.bin) : null;
  const near = entry?.approx ? "≈" : "";
  const width = !r && entry ? lpRangeFrom(p, p.minPrice) : null;
  const ends = r
    ? html`<span class="metagent-wallet-range-down">↓ ${near}${rangePct(r.downPct)}</span><span class="metagent-wallet-range-up">↑ ${near}${rangePct(r.upPct)}</span>`
    : width
      ? html`<span class="metagent-wallet-range-up">↕ ${rangePct(width.upPct)}</span><span class="metagent-wallet-range-from">wide</span>`
      : html`<span class="metagent-wallet-range-none">${entry === undefined ? "…" : "↓ — ↑ —"}</span>`;
  return html`<span class="metagent-wallet-range-label">Range</span>${ends}`;
}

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

const binPct = (bins, id) => Math.min(100, Math.max(0, ((id - bins.lowerBinId + 0.5) / bins.bins.length) * 100));

function barHtml(p, entry) {
  const r = entry ? lpRangeFromEntry(p, entry.bin) : null;
  let nowPct = r ? r.nowPct : lpRangeFromEntry(p, p.lowerBinId)?.nowPct ?? null;
  if (nowPct == null && p.activePrice > 0 && p.minPrice > 0 && p.maxPrice > p.minPrice) {
    nowPct = Math.min(100, Math.max(0, (Math.log(p.activePrice / p.minPrice) / Math.log(p.maxPrice / p.minPrice)) * 100));
  }
  if (nowPct == null) return "";
  const where = nowPct <= 0 ? "at or below the range's low end" : nowPct >= 100 ? "at or above the range's high end" : `${Math.round(nowPct)}% of the way up the range`;
  return html`
    <span class="metagent-wallet-range-bar${p.inRange === false ? " is-out" : ""}" role="img" aria-label="${`Price now: ${where}`}">
      ${r?.entryPct != null ? html`<span class="metagent-wallet-range-entry" style="${`left: ${r.entryPct.toFixed(1)}%`}"></span>` : ""}
      <span class="metagent-wallet-range-now" style="${`left: ${nowPct.toFixed(1)}%`}"></span>
    </span>`;
}

export function chartHtml(p, strategy, bins) {
  if (p.type === "DAMM v2") return html`<span class="metagent-wallet-bins-none">No bins in DAMM v2</span>`;
  if (p.type === "DLMM Pro") {
    const proBins = p.proBins || null;
    if (!proBins?.bins?.length) return barHtml(p, null);
    bins = proBins;
  } else if (bins === "loading") return html`<span class="metagent-skel metagent-wallet-bins-skel" aria-hidden="true"></span>`;
  const entry = p.type === "DLMM Pro" ? null : entryOf(p, strategy);
  if (!bins?.bins?.length) return barHtml(p, entry);
  const bars = walletBinBars(bins);
  if (!bars.some((b) => b.h)) return html`<span class="metagent-wallet-bins-none">No liquidity left in the range</span>`;
  const [xName, yName] = String(p.name || "").split(" / ");
  const n = bins.bins.length, active = bins.activeBinId;
  const below = active < bins.lowerBinId, above = active > bins.upperBinId;
  const where = below ? "below the range" : above ? "above the range" : `${Math.round(binPct(bins, active))}% of the way up the range`;
  const label = `Liquidity in ${n} bin${n === 1 ? "" : "s"}: ${yName || "quote"} below the price, ${xName || "token"} above. Price now ${where}.`;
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
