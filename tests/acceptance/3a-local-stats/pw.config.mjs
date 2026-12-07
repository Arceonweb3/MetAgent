// Playwright config for the 3a-local-stats hidden benchmark (run from the repo dir via run.sh)
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
export default {
  testDir: dir,
  testMatch: /.*\.bench\.spec\.js$/,
  workers: 2,
  timeout: 60_000,
  retries: 0,
  reporter: [["list"]],
  outputDir: path.join(dir, "test-results"),
  projects: [{ name: "mocked", use: { viewport: { width: 1280, height: 800 } } }],
};
