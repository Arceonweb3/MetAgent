import { h } from "../../config.js";
import { binStrip, binBars, nowLabelSide, priceShare } from "../portfolio-bins.js";

const BINS_H = 18, LABEL_GAP = 6;

export function num(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return a >= 1 ? v.toLocaleString("en-US", { maximumFractionDigits: 4 }) : v.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

export const inverse = (v) => (v == null || !Number.isFinite(v) || v === 0 ? null : 1 / v);

export function priceSide(p, lp) {
  if (lp && Number.isInteger(lp.activeBinId)) return lp.activeBinId < lp.lowerBinId ? "below" : lp.activeBinId > lp.upperBinId ? "above" : "in";
  const { activePrice: now, minPrice: lo, maxPrice: hi } = p;
  if ([now, lo, hi].every((v) => Number.isFinite(v))) return now < lo ? "below" : now > hi ? "above" : "in";
  return p.inRange === true ? "in" : null;
}

export const shownSide = (side, flipped) => (!flipped ? side : side === "below" ? "above" : side === "above" ? "below" : side);
const chartData = new WeakMap();

export function binChart(range, lp, name, pv, { mini = false } = {}) {
  const side = shownSide(priceSide(range, lp), pv.flipped), out = side === "below" || side === "above";
  const [lo, hi] = pv.flipped ? [inverse(range.maxPrice), inverse(range.minPrice)] : [range.minPrice, range.maxPrice], now = pv.price(range.activePrice);
  const where = side === "below" ? "below the range" : side === "above" ? "above the range" : side === "in" ? "inside the range" : "unknown";
  const label = lp?.bins?.length ? `Liquidity in ${lp.bins.length} bin${lp.bins.length === 1 ? "" : "s"} of ${name}: ${pv.flipped ? pv.base : pv.quote} side on the left. Price now ${where}.` : `Price range of ${name}. Price now ${where}.`;
  const chart = h("div", { class: `metagent-portfolio-chart${out ? " is-out" : ""}${pv.flipped ? " is-flipped" : ""}${mini ? " is-mini" : ""}` },
    lp?.bins?.length ? h("canvas", { class: "metagent-portfolio-bins", role: "img", "aria-label": label }) : h("span", { class: "metagent-portfolio-track", role: "img", "aria-label": label }),
    h("span", { class: `metagent-portfolio-bins-arrow${out ? " is-out" : ""}`, "aria-hidden": "true" }),
    h("span", { class: "metagent-portfolio-prices" },
      h("span", { class: "metagent-portfolio-price-min" }, h("span", { class: "metagent-sr-only", text: "Lowest price " }), num(lo)),
      mini ? null : h("span", { class: "metagent-portfolio-price-now" }, h("span", { class: "metagent-portfolio-price-now-word", text: "now " }), h("span", { class: "metagent-portfolio-price-now-value", text: num(now) })),
      h("span", { class: "metagent-portfolio-price-max" }, h("span", { class: "metagent-sr-only", text: "Highest price " }), num(hi))));
  chartData.set(chart, { lp, side, flipped: pv.flipped, range: { lo, hi, now } });
  return chart;
}

function drawBins(canvas, strip, bars, widthPx, palette) {
  const dpr = window.devicePixelRatio || 1, heightPx = Math.round(BINS_H * dpr);
  canvas.width = widthPx;
  canvas.height = heightPx;
  canvas.style.width = `${widthPx / dpr}px`;
  Object.assign(canvas.dataset, { bars: String(strip.bars), per: String(strip.per), barPx: String(strip.barPx), gapPx: String(strip.gapPx), offsetPx: String(strip.offsetPx) });
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { ySide, xSide, now } = palette, out = !bars.some((b) => b.lit);
  ctx.clearRect(0, 0, widthPx, heightPx);
  bars.forEach((b, i) => {
    const pct = b.lit ? Math.max(b.h, 10) : b.h;
    if (!pct) return;
    const barH = Math.max(1, Math.round((pct / 100) * heightPx));
    ctx.globalAlpha = b.lit ? 1 : out ? 0.4 : 0.6;
    ctx.fillStyle = b.lit ? now : b.ySide ? ySide : xSide;
    ctx.fillRect(strip.offsetPx + i * (strip.barPx + strip.gapPx), heightPx - barH, strip.barPx, barH);
  });
  ctx.globalAlpha = 1;
}

export function layoutCharts(root) {
  const charts = /** @type {HTMLElement[]} */ ([...root.querySelectorAll(".metagent-portfolio-chart")]);
  if (!charts.length) return;
  const dpr = window.devicePixelRatio || 1;
  const css = getComputedStyle(charts.find((c) => c.querySelector("canvas.metagent-portfolio-bins"))?.querySelector("canvas.metagent-portfolio-bins") || root);
  const colour = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const palette = { ySide: colour("--pf-bin-y", "#38BDF8"), xSide: colour("--pf-bin-x", "#8B5CF6"), now: colour("--pf-bin-now", "#FFFFFF") };
  const items = [];
  for (const chart of charts) {
    const data = chartData.get(chart), width = chart.clientWidth;
    if (!data || !width) continue;
    items.push({
      data, width, canvas: /** @type {HTMLCanvasElement | null} */ (chart.querySelector("canvas.metagent-portfolio-bins")),
      arrow: /** @type {HTMLElement} */ (chart.querySelector(".metagent-portfolio-bins-arrow")),
      min: /** @type {HTMLElement} */ (chart.querySelector(".metagent-portfolio-price-min")),
      max: /** @type {HTMLElement} */ (chart.querySelector(".metagent-portfolio-price-max")),
      now: /** @type {HTMLElement | null} */ (chart.querySelector(".metagent-portfolio-price-now")),
      start: 0, end: width, arrowX: /** @type {number | null} */ (null), minW: 0, maxW: 0, middleW: 0,
      where: /** @type {"left" | "middle" | "right" | null} */ (null), joinedW: 0,
    });
  }
  if (!items.length) return;
  for (const it of items) {
    const { lp, side, flipped, range } = it.data;
    if (it.canvas && lp?.bins?.length) {
      const strip = binStrip(lp.bins.length, it.width, dpr), pool = binBars(lp, strip.per), lit = pool.findIndex((b) => b.lit), above = lp.activeBinId > lp.upperBinId;
      const bars = pool.map((b, k) => ({ ...b, ySide: lit >= 0 ? k < lit : above || (lp.activeBinId >= lp.lowerBinId && b.y >= b.x) }));
      if (flipped) bars.reverse();
      drawBins(it.canvas, strip, bars, Math.round(it.width * dpr), palette);
      it.start = strip.offsetPx / dpr;
      it.end = (strip.offsetPx + strip.totalPx) / dpr;
      const at = bars.findIndex((b) => b.lit);
      if (side === "below") it.arrowX = it.start;
      else if (side === "above") it.arrowX = it.end;
      else if (at >= 0) it.arrowX = (strip.offsetPx + at * (strip.barPx + strip.gapPx) + strip.barPx / 2) / dpr;
    } else {
      const share = side === "below" ? 0 : side === "above" ? 1 : priceShare(range.now, range.lo, range.hi);
      it.arrowX = share == null ? null : share * it.width;
    }
    it.arrow.hidden = it.arrowX == null;
    if (it.arrowX != null) it.arrow.style.left = `${it.arrowX}px`;
    if (it.now) { it.now.hidden = it.arrowX == null || range.now == null; it.now.classList.remove("is-joined-left", "is-joined-right"); }
  }
  for (const it of items) { it.minW = it.min.offsetWidth; it.maxW = it.max.offsetWidth; it.middleW = it.now ? it.now.offsetWidth : 0; }
  const joined = [];
  for (const it of items) {
    it.min.style.left = `${it.start}px`;
    it.max.style.left = `${it.end - it.maxW}px`;
    if (!it.now || it.now.hidden || it.arrowX == null) continue;
    const where = nowLabelSide({ nowCenter: it.arrowX - it.start, nowWidth: it.middleW, minWidth: it.minW, maxWidth: it.maxW, width: it.end - it.start, gap: LABEL_GAP });
    it.where = where;
    if (where === "middle") { it.now.style.left = `${it.arrowX - it.middleW / 2}px`; continue; }
    it.now.classList.add(where === "left" ? "is-joined-left" : "is-joined-right");
    joined.push(it);
  }
  for (const it of joined) if (it.now) it.joinedW = it.now.offsetWidth;
  for (const it of joined) if (it.now) it.now.style.left = it.where === "left" ? `${it.start + it.minW + LABEL_GAP}px` : `${it.end - it.maxW - LABEL_GAP - it.joinedW}px`;
}
