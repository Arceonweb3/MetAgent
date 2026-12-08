// Hidden benchmark assets-folder-move: npx playwright test --config "$HOME/.metagent-bench/assets-folder-move/playwright.config.js"
export default {
  testDir: ".",
  testMatch: /.*\.bench\.js$/,
  workers: 3,
  timeout: 120_000,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./test-results",
  projects: [{ name: "mocked", use: { viewport: { width: 1280, height: 800 } } }],
};
