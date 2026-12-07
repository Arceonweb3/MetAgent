// Hidden benchmark for task 3c-popup-subpages. Run:
//   node "$HOME/.metagent-bench/3c-popup-subpages/build.mjs" &&
//   (cd "$HOME/MetAgent-hackathon/MetAgent" && npx playwright test --config "$HOME/.metagent-bench/3c-popup-subpages/playwright.config.js")
export default {
  testDir: ".",
  testMatch: /.*\.bench\.js$/,
  workers: 2,
  timeout: 90_000,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./test-results",
  projects: [{ name: "bench", use: { viewport: { width: 1280, height: 800 } } }],
};
