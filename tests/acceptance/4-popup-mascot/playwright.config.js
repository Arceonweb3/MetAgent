// Hidden benchmark for task 4-popup-mascot. Run from the repo after `npm run build`:
//   npx playwright test --config "$HOME/.metagent-bench/4-popup-mascot/playwright.config.js"
// METAGENT_EXTENSION_PATH may point at another built dist/.
export default {
  testDir: ".",
  testMatch: /.*\.bench\.js$/,
  workers: 3,
  timeout: 120_000,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./test-results",
  projects: [{ name: "bench", use: { viewport: { width: 1280, height: 800 } } }],
};
