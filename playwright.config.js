// @ts-check
// E2E tests for the unpacked extension (tests/e2e/). Unit tests stay on `npm test` (node:test).
//   npm run test:e2e        mocked APIs: deterministic, no external requests
//   npm run test:e2e:live   real DexScreener / Meteora / Solana RPC (Telegram stays mocked)
const { defineConfig } = require("@playwright/test");

const sizes = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 375, height: 812 },
};

module.exports = defineConfig({
  testDir: "./tests/e2e",
  testMatch: /.*\.spec\.js$/,
  // Every test starts its own browser with the extension: keep the machine responsive
  workers: 2,
  timeout: 60_000,
  retries: 0,
  reporter: [["list"]],
  outputDir: "test-results",
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}{ext}",
  projects: [
    { name: "mocked", grepInvert: /@live|@mobile/, use: { viewport: sizes.desktop } },
    { name: "mocked-mobile", grep: /@mobile/, use: { viewport: sizes.mobile } },
    { name: "live", grep: /@live/, use: { viewport: sizes.desktop } },
  ],
});
