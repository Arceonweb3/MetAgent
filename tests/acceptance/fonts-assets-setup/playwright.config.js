// Hidden benchmark for fonts-assets-setup. Run from the repo after `npm run build`:
//   bash "$HOME/.metagent-bench/fonts-assets-setup/run.sh"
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
