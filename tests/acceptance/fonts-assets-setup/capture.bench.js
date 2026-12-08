// Run once against the pre-change build (baseline-dist) to record computed fonts. Skipped otherwise.
import fs from "node:fs";
import { fx, captureAll, BASELINE_FILE } from "./shared-pw.js";
const { test } = fx;
test("capture baseline fonts", async ({ context, page, extensionId }) => {
  test.skip(process.env.BENCH_CAPTURE !== "1", "baseline capture only");
  const { widget, popup } = await captureAll(context, page, extensionId);
  fs.writeFileSync(BASELINE_FILE, JSON.stringify({ widget, popup }, null, 1));
});
