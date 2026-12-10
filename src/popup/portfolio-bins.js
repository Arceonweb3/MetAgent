/* ──────────────────────────────────────────────────────────────
   MetAgent — Portfolio tab: the bin chart's maths (pure, no DOM)
   A DLMM card draws one bar per bin on a canvas. Bars must all be
   exactly as wide as each other, so the strip is laid out in whole
   DEVICE pixels: one bar width and one gap width for the whole
   strip, the strip centred in the canvas (the few pixels left over
   go to its two sides). A position wider than the canvas can show
   (about one bar per 3 CSS px) adds neighbouring bins into one bar.
   Under the bars sit three price labels: lowest, now, highest.
   nowLabelSide() says when "now" no longer fits between the other
   two and has to join one of them. mergeBins() adds a pool's
   positions into one chart for its collapsed card.
   Drawing and labels: src/popup/portfolio-view.js.
   ────────────────────────────────────────────────────────────── */

/**
 * The strip of bars, in device pixels (integers).
 * @param {number} binCount bins in the position
 * @param {number} cssWidth the canvas's width in CSS px
 * @param {number} dpr devicePixelRatio
 * @returns {{ per: number, bars: number, barPx: number, gapPx: number, offsetPx: number, totalPx: number }}
 */
export function binStrip(binCount, cssWidth, dpr) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const width = Number.isFinite(cssWidth) ? Math.round(cssWidth * ratio) : 0;
  const gapPx = Math.max(1, Math.round(ratio));
  const count = Number.isFinite(binCount) ? Math.floor(binCount) : 0;
  if (count <= 0 || width <= 0) return { per: 0, bars: 0, barPx: 0, gapPx, offsetPx: 0, totalPx: 0 };
  const minBar = Math.max(1, Math.round(2 * ratio)); // a bar is at least 2 CSS px wide
  const fit = Math.max(1, Math.floor((width + gapPx) / (minBar + gapPx)));
  const per = Math.ceil(count / fit);
  const bars = Math.ceil(count / per);
  // One bar width for all: whole device pixels, so no bar is drawn a pixel wider than the next
  const barPx = Math.max(1, Math.floor((width + gapPx) / bars) - gapPx);
  const totalPx = bars * barPx + (bars - 1) * gapPx;
  return { per, bars, barPx, gapPx, offsetPx: Math.max(0, Math.floor((width - totalPx) / 2)), totalPx };
}

const part = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

/** true when the active bin is inside the position's range */
const activeInRange = (lp) =>
  Number.isInteger(lp?.activeBinId) && lp.activeBinId >= lp.lowerBinId && lp.activeBinId <= lp.upperBinId;

/**
 * The bars of a position's bins, `per` bins to a bar: { x, y } summed (valued in the pool's Y
 * token), h its height in % of the tallest bar (0 when empty, else 10–100), lit for the bar that
 * holds the active bin (none when the price is outside the range).
 * @param {{ lowerBinId: number, upperBinId: number, activeBinId: number, bins: Array<[number, number]> } | null | undefined} lp
 * @param {number} per
 */
export function binBars(lp, per) {
  const bins = Array.isArray(lp?.bins) ? lp.bins : [];
  const size = Math.max(1, Math.floor(per) || 1);
  const litAt = lp && activeInRange(lp) ? Math.floor((lp.activeBinId - lp.lowerBinId) / size) : -1;
  /** @type {Array<{ x: number, y: number, h: number, lit: boolean }>} */
  const bars = [];
  for (let i = 0; i < bins.length; i += size) {
    let x = 0, y = 0;
    for (const bin of bins.slice(i, i + size)) {
      x += part(bin?.[0]);
      y += part(bin?.[1]);
    }
    bars.push({ x, y, h: 0, lit: bars.length === litAt });
  }
  const max = Math.max(0, ...bars.map((b) => b.x + b.y));
  for (const b of bars) b.h = max > 0 && b.x + b.y > 0 ? Math.min(100, Math.max(10, Math.round(((b.x + b.y) / max) * 100))) : 0;
  return bars;
}

/**
 * One chart for a whole pool: the bins of all its positions added per bin id, from the lowest bin
 * of any position to the highest (bins between two positions hold nothing). null when the list is
 * empty or a position's bins are unknown, so a pool never shows a chart with a position missing.
 * @param {Array<{ lowerBinId: number, upperBinId: number, activeBinId: number, bins: Array<[number, number]> } | null | undefined>} list
 */
export function mergeBins(list) {
  if (!Array.isArray(list) || !list.length || list.some((lp) => !lp || !Array.isArray(lp.bins))) return null;
  const all = /** @type {Array<{ lowerBinId: number, upperBinId: number, activeBinId: number, bins: Array<[number, number]> }>} */ (list);
  const lowerBinId = Math.min(...all.map((lp) => lp.lowerBinId));
  const upperBinId = Math.max(...all.map((lp) => lp.upperBinId));
  /** @type {Array<[number, number]>} */
  const bins = Array.from({ length: upperBinId - lowerBinId + 1 }, () => [0, 0]);
  for (const lp of all) {
    lp.bins.forEach((bin, i) => {
      const at = lp.lowerBinId + i - lowerBinId;
      if (at < 0 || at >= bins.length) return;
      bins[at][0] += part(bin?.[0]);
      bins[at][1] += part(bin?.[1]);
    });
  }
  return { lowerBinId, upperBinId, activeBinId: all[0].activeBinId, bins };
}

/**
 * Where the "now" price label goes (CSS px along the strip, 0 = its start, `width` its end):
 * "middle", centred under the arrow, when it fits between the lowest-price label (and `gap`) and
 * the highest-price label; else it joins the label on the side nearer the price.
 * @param {{ nowCenter: number, nowWidth: number, minWidth: number, maxWidth: number, width: number, gap: number }} m
 * @returns {"left" | "middle" | "right"}
 */
export function nowLabelSide({ nowCenter, nowWidth, minWidth, maxWidth, width, gap }) {
  const start = nowCenter - nowWidth / 2;
  const end = nowCenter + nowWidth / 2;
  if (start >= minWidth + gap && end <= width - maxWidth - gap) return "middle";
  return nowCenter <= width / 2 ? "left" : "right";
}

/**
 * Where the price now sits between minPrice and maxPrice, 0–1, on the bins' log scale (each bin
 * is the same step in price ratio); null when a price is missing. Used when the bins aren't known.
 */
export function priceShare(price, minPrice, maxPrice) {
  if (![price, minPrice, maxPrice].every((v) => Number.isFinite(v) && v > 0) || !(maxPrice > minPrice)) return null;
  const share = Math.log(price / minPrice) / Math.log(maxPrice / minPrice);
  return Math.min(1, Math.max(0, share));
}
