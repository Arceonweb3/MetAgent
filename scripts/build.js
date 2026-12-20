import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UI_STYLES, POPUP_STYLES } from "../src/ui/style-list.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY_POINTS = {
  background: path.join(ROOT, "src/background.js"),
  content: path.join(ROOT, "src/content.js"),
  "content-quickfill": path.join(ROOT, "src/content-quickfill.js"),
  popup: path.join(ROOT, "src/popup/popup.js"),
};
const STATIC_FILES = [
  ["src/manifest.json", "manifest.json"],
  ["src/popup/popup.html", "popup.html"],
  ["README.md", "README.md"],
  ["RELEASE_NOTES.md", "RELEASE_NOTES.md"],
  ["PRIVACY.md", "PRIVACY.md"],
  ["LICENSE", "LICENSE"],
];
const STATIC_DIRS = ["styles", "assets/icons", "assets/fonts"];

export function transformManifest(manifest, target = "universal") {
  const out = structuredClone(manifest);
  if (target === "chrome") {
    delete out.browser_specific_settings;
    if (out.background) delete out.background.scripts;
  } else if (target === "firefox") {
    if (out.background) delete out.background.service_worker;
    for (const entry of out.web_accessible_resources || []) delete entry.use_dynamic_url;
  } else if (target !== "universal") {
    throw new Error(`Unknown manifest target: ${target}`);
  }
  return out;
}

function readCssConcat(files) {
  return files.map((rel) => `/* === ${rel} === */\n${fs.readFileSync(path.join(ROOT, rel), "utf8")}`).join("\n");
}

function inlineCssBundlesPlugin() {
  const target = path.join(ROOT, "src/ui/style-bundles.js");
  return {
    name: "inline-css-bundles",
    setup(build) {
      build.onLoad({ filter: /style-bundles\.js$/ }, (args) => {
        if (path.resolve(args.path) !== target) return null;
        return {
          contents: [
            `export const BASE_CSS = ${JSON.stringify(readCssConcat([UI_STYLES.scanner[0]]))};`,
            `export const SCANNER_CSS = ${JSON.stringify(readCssConcat(UI_STYLES.scanner.slice(1)))};`,
            `export const QUICKFILL_CSS = ${JSON.stringify(readCssConcat(UI_STYLES.quickfill.slice(1)))};`,
          ].join("\n"),
          loader: "js",
          watchFiles: [...new Set([...UI_STYLES.scanner, ...UI_STYLES.quickfill])].map((rel) => path.join(ROOT, rel)),
        };
      });
    },
  };
}

function copyRecursive(src, dest) {
  if (fs.statSync(src).isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry !== ".DS_Store" && entry !== "Thumbs.db") copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyStaticAssets(outDir, target = "universal") {
  for (const [srcRel, destRel] of STATIC_FILES) {
    const src = path.join(ROOT, srcRel);
    if (fs.existsSync(src)) copyRecursive(src, path.join(outDir, destRel));
  }
  if (target !== "universal") {
    const manifestPath = path.join(outDir, "manifest.json");
    const next = transformManifest(JSON.parse(fs.readFileSync(manifestPath, "utf8")), target);
    fs.writeFileSync(manifestPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  }
  for (const dir of STATIC_DIRS) {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) copyRecursive(src, path.join(outDir, dir));
  }
  const popupBundlePath = path.join(outDir, "styles/popup-bundle.css");
  fs.mkdirSync(path.dirname(popupBundlePath), { recursive: true });
  fs.writeFileSync(popupBundlePath, readCssConcat(POPUP_STYLES), "utf8");
}

export function verifyManifestAssets(outDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, "manifest.json"), "utf8"));
  const named = [
    ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...(manifest.background?.scripts || []),
    manifest.background?.service_worker,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    manifest.action?.default_popup,
    ...(manifest.web_accessible_resources || []).flatMap((w) => w.resources || []),
  ].filter((p) => typeof p === "string");

  const missing = named.filter((rel) => {
    if (!rel.includes("*")) return !fs.existsSync(path.join(outDir, rel));
    const dir = path.join(outDir, path.dirname(rel));
    const rx = new RegExp(`^${path.basename(rel).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
    return !fs.existsSync(dir) || !fs.readdirSync(dir).some((f) => rx.test(f));
  });
  if (missing.length) throw new Error(`Manifest references missing built files: ${missing.join(", ")}`);

  for (const field of ["host_permissions", "optional_host_permissions"]) {
    const bad = (manifest[field] || []).filter(
      (p) => typeof p !== "string" || !(p === "<all_urls>" || /^(https?|file|ftp|urn|\*):\/\/[^/]+\//.test(p))
    );
    if (bad.length) throw new Error(`Manifest contains invalid Chromium ${field}: ${bad.join(", ")}`);
  }
}

export async function buildExtension({ outDir = path.join(ROOT, "dist"), watch = false, silent = false, target = "universal" } = {}) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  copyStaticAssets(outDir, target);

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
    plugins: [inlineCssBundlesPlugin()],
  };

  if (watch) {
    const syncStatic = (msg) => {
      try {
        copyStaticAssets(outDir, target);
        verifyManifestAssets(outDir);
        if (!silent) console.log(msg);
      } catch (err) {
        console.error(`[MetAgent] ${err.message}`);
      }
    };
    const ctx = await esbuild.context({
      ...buildOptions,
      plugins: [inlineCssBundlesPlugin(), {
        name: "copy-static",
        setup(build) {
          build.onEnd((r) => { if (!r.errors.length) syncStatic(`[MetAgent] Rebuilt ${path.relative(ROOT, outDir) || outDir}`); });
        },
      }],
    });
    await ctx.watch();
    const watchers = [];
    let staticTimer = null;
    const onFs = () => {
      if (staticTimer) clearTimeout(staticTimer);
      staticTimer = setTimeout(() => { staticTimer = null; syncStatic(`[MetAgent] Synced static assets -> ${path.relative(ROOT, outDir) || outDir}/`); }, 100);
    };
    const watchTree = (target) => {
      if (!fs.existsSync(target)) return;
      try { watchers.push(fs.watch(target, { recursive: true }, onFs)); } catch {
        watchers.push(fs.watch(target, onFs));
        if (fs.statSync(target).isDirectory()) {
          for (const e of fs.readdirSync(target, { withFileTypes: true })) if (e.isDirectory()) watchTree(path.join(target, e.name));
        }
      }
    };
    for (const dir of STATIC_DIRS) watchTree(path.join(ROOT, dir));
    for (const [srcRel] of STATIC_FILES) watchTree(path.join(ROOT, srcRel));
    const origDispose = ctx.dispose.bind(ctx);
    ctx.dispose = async () => {
      if (staticTimer) clearTimeout(staticTimer);
      for (const w of watchers) try { w.close(); } catch {}
      return origDispose();
    };
    if (!silent) console.log(`[MetAgent] Watching src/, styles/, assets/icons/, assets/fonts/, manifest -> ${path.relative(ROOT, outDir)}/`);
    return ctx;
  }

  await esbuild.build(buildOptions);
  verifyManifestAssets(outDir);
  if (!silent) {
    const sizes = Object.keys(ENTRY_POINTS)
      .map((n) => `${n}.js (${Math.round(fs.statSync(path.join(outDir, `${n}.js`)).size / 1024)} KB)`)
      .join(", ");
    console.log(`[MetAgent] Built ${path.relative(ROOT, outDir) || outDir}/: ${sizes}`);
  }
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildExtension({ watch: process.argv.includes("--watch") }).catch((err) => { console.error(err); process.exit(1); });
}
