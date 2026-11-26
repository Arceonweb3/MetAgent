/* ──────────────────────────────────────────────────────────────
   MetAgent — Extension build script (esbuild + static assets)
   Bundles the 3 ES-module entrypoints (src/background.js,
   src/content.js, src/content-quickfill.js) into unminified IIFE
   files in dist/, copies manifest.json, styles/, icons/ and docs,
   and checks that every asset referenced by manifest.json exists.
   Run with `npm run build` or `npm run watch`.
   ────────────────────────────────────────────────────────────── */

import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");

const ENTRY_POINTS = {
  background: path.join(ROOT, "src/background.js"),
  content: path.join(ROOT, "src/content.js"),
  "content-quickfill": path.join(ROOT, "src/content-quickfill.js"),
};

const STATIC_FILES = [
  ["src/manifest.json", "manifest.json"],
  ["README.md", "README.md"],
  ["RELEASE_NOTES.md", "RELEASE_NOTES.md"],
  ["LICENSE", "LICENSE"],
];
const STATIC_DIRS = ["styles", "icons"];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === ".DS_Store" || entry === "Thumbs.db") continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyStaticAssets(outDir) {
  for (const [srcRel, destRel] of STATIC_FILES) {
    const src = path.join(ROOT, srcRel);
    if (fs.existsSync(src)) copyRecursive(src, path.join(outDir, destRel));
  }
  for (const dir of STATIC_DIRS) {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) copyRecursive(src, path.join(outDir, dir));
  }
}

export function verifyManifestAssets(outDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "manifest.json"), "utf8"));
  const named = [
    ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...(manifest.background?.scripts || []),
    manifest.background?.service_worker,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.web_accessible_resources || []).flatMap((w) => w.resources || []),
  ].filter((p) => typeof p === "string");

  const missing = [];
  for (const rel of named) {
    if (rel.includes("*")) {
      const dir = path.join(outDir, path.dirname(rel));
      const pattern = new RegExp(`^${path.basename(rel).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      const hasMatch = fs.existsSync(dir) && fs.readdirSync(dir).some((f) => pattern.test(f));
      if (!hasMatch) missing.push(rel);
    } else if (!fs.existsSync(path.join(outDir, rel))) {
      missing.push(rel);
    }
  }
  if (missing.length) {
    throw new Error(`Manifest references missing built files: ${missing.join(", ")}`);
  }

  for (const field of ["host_permissions", "optional_host_permissions"]) {
    const badHostPerms = (manifest[field] || []).filter(
      (p) => typeof p !== "string" || !(p === "<all_urls>" || /^(https?|file|ftp|urn|\*):\/\/[^/]+\//.test(p))
    );
    if (badHostPerms.length) {
      throw new Error(`Manifest contains invalid Chromium ${field}: ${badHostPerms.join(", ")}`);
    }
  }
}

export async function buildExtension({ outDir = path.join(ROOT, "dist"), watch = false, silent = false } = {}) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  copyStaticAssets(outDir);

  const buildOptions = {
    entryPoints: ENTRY_POINTS,
    outdir: outDir,
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["chrome120", "firefox121"],
    // Keep output readable for reviewers and store audits (no minification/obfuscation)
    minify: false,
    charset: "utf8",
    logLevel: silent ? "silent" : "info",
  };

  if (watch) {
    const ctx = await esbuild.context({
      ...buildOptions,
      plugins: [{
        name: "copy-static",
        setup(build) {
          build.onEnd((result) => {
            if (result.errors.length) return;
            copyStaticAssets(outDir);
            try {
              verifyManifestAssets(outDir);
              if (!silent) console.log(`[MetAgent] Rebuilt ${path.relative(ROOT, outDir) || outDir}`);
            } catch (err) {
              console.error(`[MetAgent] ${err.message}`);
            }
          });
        },
      }],
    });
    await ctx.watch();
    const watchers = [];
    let staticTimer = null;
    const syncStatic = () => {
      if (staticTimer) clearTimeout(staticTimer);
      staticTimer = setTimeout(() => {
        staticTimer = null;
        try {
          copyStaticAssets(outDir);
          verifyManifestAssets(outDir);
          if (!silent) console.log(`[MetAgent] Synced static assets → ${path.relative(ROOT, outDir) || outDir}/`);
        } catch (err) {
          console.error(`[MetAgent] ${err.message}`);
        }
      }, 100);
    };
    const watchTree = (target) => {
      if (!fs.existsSync(target)) return;
      try {
        watchers.push(fs.watch(target, { recursive: true }, syncStatic));
      } catch {
        watchers.push(fs.watch(target, syncStatic));
        if (fs.statSync(target).isDirectory()) {
          for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
            if (entry.isDirectory()) watchTree(path.join(target, entry.name));
          }
        }
      }
    };
    for (const dir of STATIC_DIRS) watchTree(path.join(ROOT, dir));
    for (const [srcRel] of STATIC_FILES) watchTree(path.join(ROOT, srcRel));
    const origDispose = ctx.dispose.bind(ctx);
    ctx.dispose = async () => {
      if (staticTimer) clearTimeout(staticTimer);
      for (const w of watchers) {
        try { w.close(); } catch {}
      }
      return origDispose();
    };
    if (!silent) console.log(`[MetAgent] Watching src/, styles/, icons/, manifest → ${path.relative(ROOT, outDir)}/`);
    return ctx;
  }

  await esbuild.build(buildOptions);
  verifyManifestAssets(outDir);
  if (!silent) {
    const sizes = Object.keys(ENTRY_POINTS)
      .map((name) => `${name}.js (${Math.round(fs.statSync(path.join(outDir, `${name}.js`)).size / 1024)} KB)`)
      .join(", ");
    console.log(`[MetAgent] Built ${path.relative(ROOT, outDir) || outDir}/: ${sizes}`);
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const watch = process.argv.includes("--watch");
  buildExtension({ watch }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
