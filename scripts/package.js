// Builds the release zip, MetAgent-v<manifest version>.zip in the repo root, from the committed files
// only (git archive): local leftovers and uncommitted edits can't slip in. design/, tests/ and
// node_modules/ are never part of it. Run with `npm run package`.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
// What the extension loads, plus the docs a store reviewer or user reads
const FILES = ["manifest.json", "background.js", "content.js", "content-quickfill.js", "src", "styles", "icons", "README.md", "RELEASE_NOTES.md", "LICENSE"];

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));

// Every file the manifest names must be in the package
const named = [
  ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
  ...(manifest.background?.scripts || []), manifest.background?.service_worker,
  ...Object.values(manifest.icons || {}), ...Object.values(manifest.action?.default_icon || {}),
  ...(manifest.web_accessible_resources || []).flatMap((w) => w.resources || []),
].filter((p) => typeof p === "string");
const outside = named.filter((p) => !FILES.some((f) => p === f || p.startsWith(`${f}/`)));
if (outside.length) {
  console.error(`The manifest names files outside the package list: ${outside.join(", ")}`);
  process.exit(1);
}

const dirty = git("status", "--porcelain", "--", ...FILES).trim();
if (dirty) {
  console.error(`Commit these first (the package is built from the last commit):\n${dirty}`);
  process.exit(1);
}

const out = `MetAgent-v${manifest.version}.zip`;
git("archive", "--format=zip", "-o", out, "HEAD", "--", ...FILES);
const listed = new Set(git("ls-tree", "-r", "--name-only", "HEAD", "--", ...FILES).split("\n"));
const missing = named.filter((p) => !p.includes("*") && !listed.has(p));
if (missing.length) {
  fs.rmSync(path.join(ROOT, out));
  console.error(`Not committed, so not packaged: ${missing.join(", ")}`);
  process.exit(1);
}
console.log(`${out}: ${listed.size - 1} files, ${Math.round(fs.statSync(path.join(ROOT, out)).size / 1024)} KB`);
