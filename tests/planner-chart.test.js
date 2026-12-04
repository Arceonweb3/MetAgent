// LP Planner chart (src/planner/chart.js): SVG markup from candles, pure.
import test from "node:test";
import assert from "node:assert/strict";
import { chartSvg, formatPrice } from "../src/planner/chart.js";

const candle = (t, open, close, low = Math.min(open, close), high = Math.max(open, close)) => ({ t, open, high, low, close, volume: 1 });

test("prices keep 5 significant digits and no exponent", () => {
  assert.equal(formatPrice(0.003466115329527114), "0.0034661");
  assert.equal(formatPrice(288.94), "288.94");
  assert.equal(formatPrice(1), "1");
  assert.equal(formatPrice(12345.678), "12,345.68");
  assert.equal(formatPrice(0.00000123456), "0.0000012346");
  assert.equal(formatPrice(null), "—");
  assert.equal(formatPrice(0), "—");
});

test("one candle mark per candle, up and down coloured apart, range band and price line", () => {
  const svg = String(chartSvg([candle(0, 1, 2), candle(3600, 2, 1.5), candle(7200, 1.5, 1.6)],
    { price: 1.6, lower: 1.2, upper: 2.2, label: "Hourly price" }));
  assert.equal((svg.match(/<g class="metagent-plan-up">/g) || []).length, 2);
  assert.equal((svg.match(/<g class="metagent-plan-down">/g) || []).length, 1);
  assert.equal((svg.match(/metagent-plan-band/g) || []).length, 1);
  assert.equal((svg.match(/metagent-plan-edge/g) || []).length, 2);
  assert.equal((svg.match(/metagent-plan-now/g) || []).length, 1);
  assert.match(svg, /role="img" aria-label="Hourly price"/);
  // Log scale: the upper edge (2.2) sits above the price line (1.6), which sits above the lower edge (1.2)
  const ys = [...svg.matchAll(/class="metagent-plan-(edge|now)"[^>]*y1="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]);
  const [upperEdge, lowerEdge] = ys.filter(([k]) => k === "edge").map(([, y]) => y);
  const now = ys.find(([k]) => k === "now")[1];
  assert.ok(upperEdge < now && now < lowerEdge, JSON.stringify(ys));
});

test("only the newest candles are drawn, no range means no band, and the label is escaped", () => {
  const many = Array.from({ length: 300 }, (_, i) => candle(i * 3600, 1, 1.01));
  const svg = String(chartSvg(many, { price: 1, label: `<script>"x"</script>`, max: 168 }));
  assert.equal((svg.match(/<g class=/g) || []).length, 168);
  assert.ok(!svg.includes("metagent-plan-band"));
  assert.ok(!svg.includes("<script>") && svg.includes("&lt;script&gt;"));
  assert.equal(String(chartSvg([], { price: 1, label: "x" })), "");
});
