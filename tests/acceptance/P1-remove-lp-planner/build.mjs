// Builds the repo's extension into this bench folder (isolated from dist/).
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "dist");
fs.rmSync(out, { recursive: true, force: true });
const { buildExtension } = await import(pathToFileURL(path.join(REPO, "scripts", "build.js")).href);
await buildExtension({ outDir: out, silent: true });
console.log("built");
