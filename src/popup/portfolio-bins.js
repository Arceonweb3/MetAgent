/** @returns {{ per: number, bars: number, barPx: number, gapPx: number, offsetPx: number, totalPx: number }} */
export function binStrip(binCount, cssWidth, dpr) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const width = Number.isFinite(cssWidth) ? Math.round(cssWidth * ratio) : 0;
  const gapPx = Math.max(1, Math.round(ratio));
  const count = Number.isFinite(binCount) ? Math.floor(binCount) : 0;
  if (count <= 0 || width <= 0) return { per: 0, bars: 0, barPx: 0, gapPx, offsetPx: 0, totalPx: 0 };
  const minBar = Math.max(1, Math.round(2 * ratio));
  const fit = Math.max(1, Math.floor((width + gapPx) / (minBar + gapPx)));
  const per = Math.ceil(count / fit), bars = Math.ceil(count / per);
  const barPx = Math.max(1, Math.floor((width + gapPx) / bars) - gapPx), totalPx = bars * barPx + (bars - 1) * gapPx;
  return { per, bars, barPx, gapPx, offsetPx: Math.max(0, Math.floor((width - totalPx) / 2)), totalPx };
}

const part = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
const activeInRange = (lp) => Number.isInteger(lp?.activeBinId) && lp.activeBinId >= lp.lowerBinId && lp.activeBinId <= lp.upperBinId;

/**
 * @param {{ lowerBinId: number, upperBinId: number, activeBinId: number, bins: Array<[number, number]> } | null | undefined} lp
 * @param {number} per
 */
export function binBars(lp, per) {
  const bins = Array.isArray(lp?.bins) ? lp.bins : [], size = Math.max(1, Math.floor(per) || 1);
  const litAt = lp && activeInRange(lp) ? Math.floor((lp.activeBinId - lp.lowerBinId) / size) : -1;
  /** @type {Array<{ x: number, y: number, h: number, lit: boolean }>} */
  const bars = [];
  for (let i = 0; i < bins.length; i += size) {
    let x = 0, y = 0;
    for (const bin of bins.slice(i, i + size)) { x += part(bin?.[0]); y += part(bin?.[1]); }
    bars.push({ x, y, h: 0, lit: bars.length === litAt });
  }
  const max = Math.max(0, ...bars.map((b) => b.x + b.y));
  for (const b of bars) b.h = max > 0 && b.x + b.y > 0 ? Math.min(100, Math.max(10, Math.round(((b.x + b.y) / max) * 100))) : 0;
  return bars;
}

/**
 * @param {{ nowCenter: number, nowWidth: number, minWidth: number, maxWidth: number, width: number, gap: number }} m
 * @returns {"left" | "middle" | "right"}
 */
export function nowLabelSide({ nowCenter, nowWidth, minWidth, maxWidth, width, gap }) {
  if (nowCenter - nowWidth / 2 >= minWidth + gap && nowCenter + nowWidth / 2 <= width - maxWidth - gap) return "middle";
  return nowCenter <= width / 2 ? "left" : "right";
}

export function priceShare(price, minPrice, maxPrice) {
  if (![price, minPrice, maxPrice].every((v) => Number.isFinite(v) && v > 0) || !(maxPrice > minPrice)) return null;
  return Math.min(1, Math.max(0, Math.log(price / minPrice) / Math.log(maxPrice / minPrice)));
}
