// Builds the repo's extension into this bench folder (isolated from dist/).
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
const { buildExtension } = await import(pathToFileURL(path.join(REPO, "scripts", "build.js")).href);
await buildExtension({ outDir: path.join(path.dirname(new URL(import.meta.url).pathname), "dist"), silent: true });
console.log("built");
