// Hidden benchmark S4 (popup). Run from the repo dir: see run.sh
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
process.env.METAGENT_EXTENSION_PATH ||= path.join(dir, "dist");
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
export default {
  testDir: dir,
  testMatch: /.*\.bench\.js$/,
  workers: 3,
  timeout: 90_000,
  retries: 0,
  reporter: [["list"]],
  outputDir: path.join(dir, "test-results"),
  projects: [{ name: "bench", use: { viewport: { width: 1280, height: 800 } } }],
};
