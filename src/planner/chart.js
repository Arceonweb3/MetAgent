/* ──────────────────────────────────────────────────────────────
   MetAgent — LP Planner: price chart (new feature, built from
   1 Dec 2026 for the CoinGecko hackathon)
   CoinGecko candles drawn as SVG without a library: candles, the
   current price as a line, and the planned range as a band. The
   price axis is logarithmic, so the range (symmetric in log price)
   looks symmetric. The SVG stretches to the window's width (strokes
   keep their width), so prices are shown in HTML beside it, not as
   SVG text. Pure: returns html`` markup, every value escaped.
   Colours come from the theme variables in styles/planner.css.
   ────────────────────────────────────────────────────────────── */

import { html } from "../config.js";

const W = 560;
const H = 200;
const PAD = { top: 8, right: 4, bottom: 8, left: 4 };

/**
 * A price for people (pure): 5 significant digits, no exponent for normal pool prices.
 * @param {number | null | undefined} p
 */
export function formatPrice(p) {
  if (!(typeof p === "number" && Number.isFinite(p) && p > 0)) return "—";
  if (p >= 1000) return p.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const digits = Math.max(0, 4 - Math.floor(Math.log10(p)));
  return p.toFixed(Math.min(digits, 12)).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1");
}

const r1 = (n) => Math.round(n * 10) / 10;

/**
 * The chart's markup (pure).
 * @param {import("../bg/coingecko.js").Candle[]} candles  oldest first
 * @param {{ price: number | null, lower?: number | null, upper?: number | null, label: string, max?: number }} opts
 *   label: what the chart shows, for screen readers; max: newest candles to draw (default 120)
 */
export function chartSvg(candles, { price, lower = null, upper = null, label, max = 120 }) {
  const shown = (candles || []).slice(-max);
  if (!shown.length) return html``;
  const values = shown.flatMap((c) => [c.low, c.high]);
  for (const v of [price, lower, upper]) if (typeof v === "number" && v > 0) values.push(v);
  let lo = Math.log(Math.min(...values));
  let hi = Math.log(Math.max(...values));
  if (hi - lo < 1e-9) { lo -= 0.01; hi += 0.01; }
  const margin = (hi - lo) * 0.06;
  lo -= margin;
  hi += margin;

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const y = (p) => r1(PAD.top + ((hi - Math.log(p)) / (hi - lo)) * plotH);
  const slot = plotW / shown.length;
  const body = Math.max(1, Math.min(8, slot * 0.6));
  const right = W - PAD.right;

  const candleMarks = shown.map((c, i) => {
    const x = r1(PAD.left + slot * (i + 0.5));
    const up = c.close >= c.open;
    const top = y(Math.max(c.open, c.close));
    const height = Math.max(1, r1(y(Math.min(c.open, c.close)) - top));
    return html`<g class="${up ? "metagent-plan-up" : "metagent-plan-down"}"><line x1="${x}" x2="${x}" y1="${y(c.high)}" y2="${y(c.low)}"/><rect x="${r1(x - body / 2)}" y="${top}" width="${r1(body)}" height="${height}"/></g>`;
  });

  const band = lower != null && upper != null && lower > 0 && upper > 0
    ? html`<rect class="metagent-plan-band" x="${PAD.left}" y="${y(upper)}" width="${plotW}" height="${Math.max(1, r1(y(lower) - y(upper)))}"/><line class="metagent-plan-edge" x1="${PAD.left}" x2="${right}" y1="${y(upper)}" y2="${y(upper)}"/><line class="metagent-plan-edge" x1="${PAD.left}" x2="${right}" y1="${y(lower)}" y2="${y(lower)}"/>`
    : "";
  const now = price != null && price > 0
    ? html`<line class="metagent-plan-now" x1="${PAD.left}" x2="${right}" y1="${y(price)}" y2="${y(price)}"/>`
    : "";

  return html`<svg class="metagent-plan-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${label}">${band}${candleMarks}${now}</svg>`;
}
