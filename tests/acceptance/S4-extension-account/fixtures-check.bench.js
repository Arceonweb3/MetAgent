// @ts-check
// The repo's own e2e fixtures intercept ACCOUNT_API_URL: a popup opened with them never reaches the real server.
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const { test, expect, mockApis, openPopup } = await import(pathToFileURL(path.join(REPO, "tests/e2e/fixtures.js")).href);
const API = "https://metagent-api.metagent.workers.dev";

test("repo fixtures (mockApis) answer the account API themselves", async ({ context, extensionId }) => {
  const seen = [];
  context.on("response", async (r) => {
    if (!r.url().startsWith(API)) return;
    const h = r.headers();
    seen.push({ url: r.url(), real: !!(h["cf-ray"] || /cloudflare/i.test(h.server || "")) });
  });
  const failed = [];
  context.on("requestfailed", (r) => { if (r.url().startsWith(API)) failed.push(r.url()); });
  await mockApis(context, []);
  const pop = await openPopup(context, extensionId, { tab: "account" });
  await pop.waitForTimeout(4000);
  expect(seen.filter((s) => s.real), "a response came from the real Cloudflare server").toEqual([]);
  expect(seen.length + failed.length, "the popup did contact the (mocked) account API").toBeGreaterThan(0);
});
