// Hidden benchmark for task 4c-picker-follows-storage. Run from the repo after `npm run build`:
//   npx playwright test --config "$HOME/.metagent-bench/4c-picker-follows-storage/playwright.config.js"
// METAGENT_EXTENSION_PATH may point at another built dist/.
export default {
  testDir: ".",
  testMatch: /.*\.bench\.js$/,
  workers: 3,
  timeout: 240_000,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./test-results",
  projects: [{ name: "mocked", use: { viewport: { width: 1280, height: 800 } } }],
};
