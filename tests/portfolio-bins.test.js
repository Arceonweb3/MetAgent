import { test } from "node:test";
import assert from "node:assert/strict";
import { binStrip, binBars, mergeBins, nowLabelSide, priceShare } from "../src/popup/portfolio-bins.js";

test("every bar is as wide as the next: whole device pixels, strip centred", () => {
  for (const dpr of [1, 1.5, 2, 3]) {
    for (const count of [1, 5, 69, 131, 400, 1400]) {
      for (const css of [300, 371.5, 394, 396]) {
        const s = binStrip(count, css, dpr);
        const width = Math.round(css * dpr);
        assert.ok(Number.isInteger(s.barPx) && Number.isInteger(s.gapPx) && Number.isInteger(s.offsetPx));
        assert.equal(s.bars, Math.ceil(count / s.per));
        assert.equal(s.totalPx, s.bars * s.barPx + (s.bars - 1) * s.gapPx);
        assert.ok(s.totalPx <= width, `${count} bins in ${css}px @${dpr}`);
        const right = width - s.offsetPx - s.totalPx;
        assert.ok(Math.abs(right - s.offsetPx) <= 1);
        // Bars stay at least 2 CSS px wide where they fit
        assert.ok(s.barPx >= Math.round(2 * dpr) || s.bars === 1);
      }
    }
  }
});

test("wide positions add neighbouring bins into one bar, as few per bar as fits", () => {
  const s = binStrip(1400, 394, 1);
  assert.equal(s.gapPx, 1);
  assert.ok(s.per > 1);
  // One bin fewer per bar would not fit
  assert.ok(Math.ceil(1400 / (s.per - 1)) * 3 - 1 > 394);
  assert.equal(binStrip(69, 394, 1).per, 1);
  assert.deepEqual(binStrip(0, 394, 1).bars, 0);
  assert.deepEqual(binStrip(10, 0, 2).bars, 0);
});

test("bars: summed parts, heights from the tallest, the bar holding the price lit", () => {
  const lp = { lowerBinId: 10, upperBinId: 15, activeBinId: 13, bins: [[0, 4], [0, 2], [0, 0], [1, 1], [3, 0], [8, 0]] };
  const one = binBars(lp, 1);
  assert.deepEqual(one.map((b) => b.h), [50, 25, 0, 25, 38, 100]);
  assert.deepEqual(one.map((b) => b.lit), [false, false, false, true, false, false]);
  const two = binBars(lp, 2);
  assert.deepEqual(two.map((b) => [b.x, b.y]), [[0, 6], [1, 1], [11, 0]]);
  assert.deepEqual(two.map((b) => b.lit), [false, true, false]);
  // Small but not empty: at least 10%
  assert.equal(binBars({ ...lp, bins: [[0, 1], [0, 1000]] }, 1)[0].h, 10);
  // Out of range: nothing lit
  assert.ok(binBars({ ...lp, activeBinId: 99 }, 1).every((b) => !b.lit));
  assert.deepEqual(binBars(null, 1), []);
});

test("the now label sits in the middle when it fits, else joins the nearer edge label", () => {
  const m = { nowWidth: 40, minWidth: 30, maxWidth: 30, width: 390, gap: 6 };
  assert.equal(nowLabelSide({ ...m, nowCenter: 195 }), "middle");
  assert.equal(nowLabelSide({ ...m, nowCenter: 40 }), "left");
  assert.equal(nowLabelSide({ ...m, nowCenter: 370 }), "right");
  assert.equal(nowLabelSide({ ...m, nowCenter: 0 }), "left");
  assert.equal(nowLabelSide({ ...m, nowCenter: 390 }), "right");
  assert.equal(nowLabelSide({ ...m, nowCenter: 56 }), "middle"); // starts exactly min + gap
});

test("price share follows the bins' log scale", () => {
  assert.equal(priceShare(1, 1, 4), 0);
  assert.equal(priceShare(2, 1, 4), 0.5);
  assert.equal(priceShare(8, 1, 4), 1);
  assert.equal(priceShare(null, 1, 4), null);
  assert.equal(priceShare(1, 2, 2), null);
});

test("a pool's chart adds its positions per bin id; a gap between them stays empty; any unknown: none", () => {
  const a = { lowerBinId: 10, upperBinId: 12, activeBinId: 11, bins: [[0, 1], [1, 1], [2, 0]] };
  const b = { lowerBinId: 12, upperBinId: 15, activeBinId: 11, bins: [[3, 0], [0, 0], [0, 0], [4, 0]] };
  const c = { lowerBinId: 20, upperBinId: 20, activeBinId: 11, bins: [[5, 0]] };
  const m = mergeBins([a, b, c]);
  assert.equal(m?.lowerBinId, 10);
  assert.equal(m?.upperBinId, 20);
  assert.equal(m?.activeBinId, 11);
  assert.deepEqual(m?.bins, [[0, 1], [1, 1], [5, 0], [0, 0], [0, 0], [4, 0], [0, 0], [0, 0], [0, 0], [0, 0], [5, 0]]);
  assert.equal(mergeBins([a, null]), null);
  assert.equal(mergeBins([a, undefined]), null);
  assert.equal(mergeBins([]), null);
});
