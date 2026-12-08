// Hidden benchmark assets-folder-move (node part): source tree, build output, manifest, stale refs,
// release packaging (in a clean throwaway copy), poses.mjs regeneration.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { REPO, DIST, HERE, BASE_ICONS, PRESETS, sha, listFiles } from "./common.js";

const git = (args, cwd = REPO) => execFileSync("git", args, { cwd, encoding: "utf8" });
const headBlobs = fs.readFileSync(path.join(HERE, "baseline/head-blobs.txt"), "utf8").trim().split("\n").map((l) => l.split(" "));

test("source: icons/ and design/ gone, contents under assets/ with identical bytes", () => {
  assert.ok(!fs.existsSync(path.join(REPO, "icons")), "MetAgent/icons/ still exists");
  assert.ok(!fs.existsSync(path.join(REPO, "design")), "MetAgent/design/ still exists");
  for (const [blob, rel] of headBlobs) {
    const p = path.join(REPO, "assets", rel);
    assert.ok(fs.existsSync(p), `missing assets/${rel}`);
    if (rel.endsWith("poses.mjs")) continue; // the generator script may change its paths; its output is checked below
    assert.equal(git(["hash-object", p]).trim(), blob, `assets/${rel} bytes changed`);
  }
  // runtime icons incl. the (formerly untracked) mascot art: same set and bytes as before
  const want = listFiles(BASE_ICONS);
  assert.deepEqual(listFiles(path.join(REPO, "assets/icons")), want, "assets/icons file set differs from old icons/");
  for (const rel of want) assert.equal(sha(path.join(REPO, "assets/icons", rel)), sha(path.join(BASE_ICONS, rel)), `assets/icons/${rel} bytes`);
  assert.ok(fs.existsSync(path.join(REPO, "assets/design/mascot/mascot-style-guide.md")), "assets/design/mascot/mascot-style-guide.md missing");
  // fonts unchanged
  for (const line of fs.readFileSync(path.join(HERE, "baseline/fonts.sha"), "utf8").trim().split("\n")) {
    const [h, rel] = line.split(/\s+/);
    assert.equal(sha(path.join(REPO, rel)), h, `${rel} changed`);
  }
});

test("build: dist/assets/icons + fonts, no dist/icons, no design files, manifest verification passes", async () => {
  const r = spawnSync("npm", ["run", "build", "--silent"], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0, `npm run build failed:\n${r.stdout}\n${r.stderr}`);
  assert.ok(!fs.existsSync(path.join(DIST, "icons")), "dist/icons/ exists");
  assert.ok(!fs.existsSync(path.join(DIST, "design")), "dist/design/ exists");
  assert.ok(!fs.existsSync(path.join(DIST, "assets/design")), "dist/assets/design/ exists");
  const want = listFiles(BASE_ICONS);
  assert.deepEqual(listFiles(path.join(DIST, "assets/icons")), want, "dist/assets/icons file set");
  for (const rel of want) assert.equal(sha(path.join(DIST, "assets/icons", rel)), sha(path.join(BASE_ICONS, rel)), `dist/assets/icons/${rel} bytes`);
  const fonts = listFiles(path.join(DIST, "assets/fonts")).filter((f) => f.endsWith(".woff2"));
  assert.equal(fonts.length, 6, `dist/assets/fonts woff2 count: ${fonts}`);
  const designNames = new Set(headBlobs.filter(([, rel]) => rel.startsWith("design/")).map(([, rel]) => path.basename(rel)).concat("mascot-style-guide.md"));
  const leaked = listFiles(DIST).filter((f) => designNames.has(path.basename(f)));
  assert.deepEqual(leaked, [], "design files copied into dist");
  const { verifyManifestAssets } = await import(pathToFileURL(path.join(REPO, "scripts/build.js")).href);
  assert.doesNotThrow(() => verifyManifestAssets(DIST));
});

test("dist/manifest.json points at assets/icons and assets/fonts", () => {
  const m = JSON.parse(fs.readFileSync(path.join(DIST, "manifest.json"), "utf8"));
  const icons = { 16: "assets/icons/icon16.png", 48: "assets/icons/icon48.png", 128: "assets/icons/icon128.png" };
  assert.deepEqual(m.icons, icons);
  assert.deepEqual(m.action.default_icon, icons);
  const res = m.web_accessible_resources.flatMap((w) => w.resources);
  assert.ok(res.includes("assets/icons/logos/*.png"), `wars: ${res}`);
  assert.ok(res.includes("assets/fonts/*.woff2"), `wars: ${res}`);
  const strings = [];
  (function walk(v) { if (typeof v === "string") strings.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); })(m);
  assert.deepEqual(strings.filter((s) => /^(\.\/)?(icons|design)\//.test(s) || s.includes("design/")), [], "old paths in manifest");
});

test("no stale icons/ or design/ path references in src, styles, scripts, docs", () => {
  const files = git(["ls-files", "-co", "--exclude-standard", "src", "styles", "scripts", "README.md", "CODEMAP.md", "CONTRIBUTING.md"])
    .trim().split("\n").filter((f) => f && fs.existsSync(path.join(REPO, f)) && /\.(js|mjs|css|html|json|md)$/.test(f));
  const hits = [];
  for (const f of files) {
    fs.readFileSync(path.join(REPO, f), "utf8").split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/(^|[^A-Za-z0-9_-])(icons|design)\//g)) {
        const before = line.slice(0, m.index + m[1].length);
        if (/assets\/$/.test(before)) continue;
        if (/https?:\/\/\S*$/.test(before)) continue; // part of a URL
        hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 140)}`);
      }
    });
  }
  assert.deepEqual(hits, []);
});

// ── clean throwaway copy of the working tree, committed, for packaging + poses ──
let COPY;
function makeCopy() {
  if (COPY) return COPY;
  COPY = fs.mkdtempSync(path.join(os.tmpdir(), "mg-bench-afm-"));
  const files = git(["ls-files", "-co", "--exclude-standard"]).trim().split("\n")
    .filter((f) => f && !f.split("/").includes("node_modules") && !f.startsWith("dist/") && !/^MetAgent-v.*\.zip/.test(f));
  for (const f of files) {
    const src = path.join(REPO, f);
    let st; try { st = fs.lstatSync(src); } catch { continue; }
    if (!st.isFile()) continue;
    fs.mkdirSync(path.dirname(path.join(COPY, f)), { recursive: true });
    fs.copyFileSync(src, path.join(COPY, f));
  }
  fs.symlinkSync(path.join(REPO, "node_modules"), path.join(COPY, "node_modules"));
  if (fs.existsSync(path.join(REPO, ".gitignore"))) fs.copyFileSync(path.join(REPO, ".gitignore"), path.join(COPY, ".gitignore"));
  const g = (...a) => git(["-c", "user.name=bench", "-c", "user.email=bench@example.invalid", "-c", "commit.gpgsign=false", ...a], COPY);
  g("init", "-q"); g("add", "-A"); g("commit", "-q", "-m", "bench snapshot");
  return COPY;
}
const pkg = (cwd) => spawnSync(process.execPath, ["scripts/package.js"], { cwd, encoding: "utf8", env: { ...process.env, SOURCE_DATE_EPOCH: "1704067200" } });
function zipEntries(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  const n = buf.readUInt16LE(e + 10); let off = buf.readUInt32LE(e + 16); const out = [];
  for (let i = 0; i < n; i++) { const len = buf.readUInt16LE(off + 28); out.push(buf.toString("utf8", off + 46, off + 46 + len)); off += 46 + len + buf.readUInt16LE(off + 30) + buf.readUInt16LE(off + 32); }
  return out;
}

test("package: zip has assets/icons + assets/fonts, nothing from assets/design, tests, node_modules", () => {
  const dir = makeCopy();
  const r = pkg(dir);
  assert.equal(r.status, 0, `npm run package failed on clean source:\n${r.stdout}\n${r.stderr}`);
  const zip = fs.readdirSync(dir).find((f) => /^MetAgent-v.*\.zip$/.test(f));
  assert.ok(zip, "no zip written");
  const names = zipEntries(fs.readFileSync(path.join(dir, zip)));
  for (const rel of listFiles(BASE_ICONS)) assert.ok(names.includes(`assets/icons/${rel}`), `zip lacks assets/icons/${rel}`);
  assert.equal(names.filter((n) => /^assets\/fonts\/.*\.woff2$/.test(n)).length, 6, "zip woff2 count");
  assert.deepEqual(names.filter((n) => /^(icons|design|tests|node_modules)\//.test(n) || n.startsWith("assets/design/") || n.includes("node_modules")), []);
  assert.ok(names.includes("manifest.json"));
});

for (const [label, rel, mutate] of [
  ["modified assets/icons logo", "assets/icons/logos/default.png", (p) => fs.appendFileSync(p, Buffer.from([0]))],
  ["new untracked file in assets/icons", "assets/icons/bench-extra.png", (p) => fs.writeFileSync(p, "x")],
  ["modified assets/fonts woff2", "assets/fonts/MonaSans.woff2", (p) => fs.appendFileSync(p, Buffer.from([0]))],
]) {
  test(`package refuses with uncommitted change: ${label}`, () => {
    const dir = makeCopy();
    const p = path.join(dir, rel);
    for (const f of fs.readdirSync(dir).filter((f) => /^MetAgent-v.*\.zip/.test(f))) fs.rmSync(path.join(dir, f));
    mutate(p);
    try {
      const r = pkg(dir);
      assert.notEqual(r.status, 0, `package succeeded despite uncommitted ${rel}`);
      assert.equal(fs.readdirSync(dir).filter((f) => /^MetAgent-v.*\.zip$/.test(f)).length, 0, "zip written despite dirty source");
    } finally {
      git(["checkout", "-q", "--", "."], dir); git(["clean", "-fdq", "assets"], dir);
    }
  });
}

test("poses.mjs regenerates the mascot poses into assets/design/mascot and src/popup", () => {
  const dir = makeCopy();
  const mdir = path.join(dir, "assets/design/mascot");
  const svgs = fs.readdirSync(mdir).filter((f) => /^metagent-mascot-.*\.svg$/.test(f));
  assert.equal(svgs.length, 6);
  const before = Object.fromEntries([...svgs.map((f) => [path.join(mdir, f), fs.readFileSync(path.join(mdir, f))]),
    [path.join(dir, "src/popup/mascot-poses.js"), fs.readFileSync(path.join(dir, "src/popup/mascot-poses.js"))]]);
  for (const p of Object.keys(before)) fs.rmSync(p);
  const r = spawnSync(process.execPath, ["assets/design/mascot/poses.mjs"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, `poses.mjs failed:\n${r.stdout}\n${r.stderr}`);
  for (const [p, buf] of Object.entries(before)) {
    assert.ok(fs.existsSync(p), `not regenerated: ${path.relative(dir, p)}`);
    assert.ok(fs.readFileSync(p).equals(buf), `regenerated ${path.relative(dir, p)} differs from the committed file`);
  }
  for (const stray of ["design", "assets/src", "src/src", "assets/design/src"]) assert.ok(!fs.existsSync(path.join(dir, stray)), `stray output dir ${stray}`);
  assert.equal(git(["status", "--porcelain", "--", "assets", "src"], dir).trim(), "", "poses.mjs left changes/untracked files");
});

test.after(() => { if (COPY) fs.rmSync(COPY, { recursive: true, force: true }); });
