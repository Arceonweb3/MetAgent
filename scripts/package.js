/* ──────────────────────────────────────────────────────────────
   MetAgent — Release packager
   Builds MetAgent-v<manifest version>.zip in the repo root from
   a clean esbuild output of the committed source + static assets,
   so end users can unzip and Load Unpacked with zero Node/build
   steps. design/, tests/ and node_modules/ are never included.
   Run with `npm run package`.
   ────────────────────────────────────────────────────────────── */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, buildExtension } from "./build.js";

// Tracked inputs that affect the packaged extension
const INPUTS = ["src", "styles", "icons", "scripts", "package.json", "package-lock.json", "README.md", "RELEASE_NOTES.md", "LICENSE"];

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));

const dirty = git("status", "--porcelain", "--", ...INPUTS).trim();
if (dirty) {
  console.error(`Commit these first (the release zip is built from clean source):\n${dirty}`);
  process.exit(1);
}

const outName = `MetAgent-v${manifest.version_name || manifest.version}.zip`;
const outPath = path.join(ROOT, outName);
const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-pkg-"));

function countFiles(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    count += entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1;
  }
  return count;
}

try {
  await buildExtension({ outDir: stageDir, silent: true });
  fs.rmSync(outPath, { force: true });
  if (process.platform === "win32") {
    execFileSync(
      "powershell",
      ["-NoProfile", "-Command", 'Compress-Archive -Path "$env:METAGENT_STAGE\\*" -DestinationPath "$env:METAGENT_OUT"'],
      { stdio: "inherit", env: { ...process.env, METAGENT_STAGE: stageDir, METAGENT_OUT: outPath } }
    );
  } else {
    execFileSync("zip", ["-rq", outPath, "."], { cwd: stageDir, stdio: "inherit" });
  }
  const files = countFiles(stageDir);
  const sizeKb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(`${outName}: ${files} files, ${sizeKb} KB`);
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
