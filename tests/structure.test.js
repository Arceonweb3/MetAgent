import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import esbuild from "esbuild";
import { ROOT, loadMetAgent } from "./load.js";
import { createDeterministicZip, dosDateTime, sha256Hex } from "../scripts/package.js";
import { transformManifest } from "../scripts/build.js";

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const walk = (dir, ext = ".js") => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
  (e.isDirectory() ? walk(`${dir}/${e.name}`, ext) : e.name.endsWith(ext) ? [`${dir}/${e.name}`] : []));
const allScripts = () => walk("src");
const contentScripts = () => allScripts().filter((f) => !f.startsWith("src/bg/") && f !== "src/background.js");

const never = () => new Promise(() => {});
function inert() {
  return new Proxy(function() {}, {
    get(_, k) { return k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : k === "then" ? undefined : k === "length" ? 0 : inert(); },
    apply: () => inert(),
    construct: () => inert(),
  });
}

function browserContext(url) {
  const noop = () => {};
  let tid = 0;
  const timer = () => ++tid;
  const ValEl = class { get value() { return ""; } set value(v) {} };
  const area = { get: never, set: never, remove: never };
  const ev = { addListener() {}, removeListener() {} };
  const chrome = {
    runtime: { id: "test", lastError: undefined, sendMessage: never, onMessage: ev, getManifest: () => manifest, getURL: (p) => p },
    storage: { local: area, sync: area, session: area, onChanged: ev },
    tabs: { query: never, sendMessage: never },
    alarms: { get: never, create() {}, clear: never, onAlarm: ev },
    action: { onClicked: ev },
    scripting: { executeScript: never, insertCSS: never },
    declarativeNetRequest: { updateSessionRules: never },
  };
  const sandbox = {
    console, URL, URLSearchParams, AbortController, Promise, TextEncoder, TextDecoder,
    atob, btoa, performance, crypto: globalThis.crypto, structuredClone,
    setTimeout: timer, clearTimeout: noop, setInterval: timer, clearInterval: noop,
    requestAnimationFrame: timer, cancelAnimationFrame: noop, requestIdleCallback: timer, cancelIdleCallback: noop,
    addEventListener: noop, removeEventListener: noop,
    document: inert(), navigator: inert(), getComputedStyle: inert, matchMedia: inert,
    innerWidth: 1280, innerHeight: 800,
    sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    HTMLElement: class {}, HTMLInputElement: ValEl, HTMLTextAreaElement: ValEl,
    HTMLSelectElement: class {}, HTMLButtonElement: class {}, Element: class {}, Node: class {},
    Event: class {}, KeyboardEvent: class {}, InputEvent: class {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    chrome,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.location = new URL(url);
  return vm.createContext(sandbox);
}

function bundleEntry(entryFile) {
  const res = esbuild.buildSync({
    entryPoints: [path.join(ROOT, entryFile)],
    bundle: true, format: "iife", platform: "browser", target: ["chrome120", "firefox140"], write: false,
  });
  assert.deepEqual(res.warnings, [], `${entryFile} esbuild warnings`);
  return res.outputFiles[0].text;
}

// ── Bundles, Manifest, Assets, Fonts & Deterministic Packaging ──

test("manifest and bundles load cleanly in service-worker and browser sandboxes", () => {
  assert.equal(manifest.background.service_worker, "background.js");
  assert.deepEqual(manifest.background.scripts, ["background.js"]);
  assert.deepEqual(manifest.browser_specific_settings?.gecko?.data_collection_permissions, { required: ["browsingActivity", "websiteContent"], optional: ["authenticationInfo", "technicalAndInteraction"] });
  // Older Firefox has no built-in consent screen, so it must not get this version
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "140.0");
  const chromeMf = transformManifest(manifest, "chrome");
  assert.equal(chromeMf.browser_specific_settings, undefined);
  assert.equal(chromeMf.background.scripts, undefined);
  assert.equal(chromeMf.background.service_worker, "background.js");
  const fxMf = transformManifest(manifest, "firefox");
  assert.equal(fxMf.background.service_worker, undefined);
  assert.deepEqual(fxMf.background.scripts, ["background.js"]);
  assert.equal(fxMf.web_accessible_resources.some((w) => "use_dynamic_url" in w), false);
  assert.deepEqual(manifest.content_scripts[0].js, ["content.js"]);
  assert.deepEqual(manifest.content_scripts[1].js, ["content-quickfill.js"]);
  assert.equal(manifest.action.default_popup, "popup.html");

  const swCtx = browserContext("chrome-extension://test/background.js");
  for (const k of ["window", "document", "sessionStorage", "MutationObserver", "ResizeObserver"]) delete swCtx[k];
  assert.doesNotThrow(() => vm.runInContext(bundleEntry("src/background.js"), swCtx, { filename: "dist/background.js" }));
  assert.equal(typeof swCtx.MetAgent.MSG, "object");
  assert.equal(typeof swCtx.MetAgent.bg.checkWatchlist, "function");

  for (const [entry, url] of [
    ["src/content.js", "https://dexscreener.com/solana/So11111111111111111111111111111111111111112"],
    ["src/content-quickfill.js", "https://app.meteora.ag/dlmm/So11111111111111111111111111111111111111112"],
    ["src/popup/popup.js", "chrome-extension://test/popup.html"],
  ]) {
    assert.doesNotThrow(() => vm.runInContext(bundleEntry(entry), browserContext(url), { filename: entry }), entry);
  }
});

test("runtime asset folders, icons, bundled WOFF2 fonts, and font registration work", async () => {
  for (const old of ["icons", "design", "assets/design"]) assert.equal(fs.existsSync(path.join(ROOT, old)), false, old);
  for (const dir of ["assets/icons", "assets/fonts"]) assert.ok(fs.existsSync(path.join(ROOT, dir)), dir);

  for (const p of [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]) {
    assert.match(p, /^assets\/icons\//);
    assert.ok(fs.existsSync(path.join(ROOT, p)), p);
  }
  const war = manifest.web_accessible_resources.flatMap((w) => w.resources);
  assert.ok(war.includes("assets/icons/logos/default.png") && war.includes("assets/fonts/*.woff2"));
  assert.ok(!war.some((r) => r.startsWith("icons/")));

  const buildSrc = read("scripts/build.js");
  const dirs = buildSrc.match(/STATIC_DIRS = \[([^\]]*)\]/)[1];
  assert.match(dirs, /"assets\/icons"/);
  assert.match(dirs, /"assets\/fonts"/);
  assert.doesNotMatch(dirs, /"assets"|"assets\/design"|"icons"/);
  assert.match(read("scripts/package.js"), /INPUTS = \[[^\]]*"assets\/fonts"/);

  const fontFiles = ["MonaSans", "NotoSansSC", "NotoSansTC", "NotoSansJP", "NotoSansKR", "NotoSansThai"];
  const families = ["Mona Sans", "Noto Sans SC", "Noto Sans TC", "Noto Sans JP", "Noto Sans KR", "Noto Sans Thai"].map((n) => `MetAgent ${n}`);
  for (const name of fontFiles) {
    assert.equal(fs.readFileSync(path.join(ROOT, "assets/fonts", `${name}.woff2`)).subarray(0, 4).toString("latin1"), "wOF2", name);
  }
  const licences = fs.readdirSync(path.join(ROOT, "assets/fonts")).filter((f) => /^OFL.*\.txt$/.test(f));
  assert.ok(licences.length >= 1);
  for (const f of licences) assert.match(read(`assets/fonts/${f}`), /SIL Open Font License, Version 1\.1/);

  const stack = read("styles/base.css").match(/--metagent-font-ticker:([^;]+);/)[1]
    .split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
  assert.deepEqual(stack.slice(0, 6), families);
  assert.ok(stack.includes("sans-serif") && stack.includes("Apple Color Emoji"));

  class StubFontFace {
    constructor(family, source, desc) { Object.assign(this, { family, source, ...desc, status: "unloaded" }); }
    load() { throw new Error("registerFonts must not load faces"); }
  }
  const stubDoc = () => {
    const faces = [];
    return { faces, fonts: { add: (f) => faces.push(f), forEach: (cb) => faces.forEach(cb) } };
  };
  globalThis.chrome = { runtime: { id: "test", getURL: (p) => `chrome-extension://test/${p}` } };
  globalThis.FontFace = /** @type {any} */ (StubFontFace);
  const { registerFonts } = await import("../src/ui/shadow.js");

  const doc = stubDoc();
  assert.equal(registerFonts(/** @type {any} */ (doc)), true);
  assert.deepEqual(doc.faces.map((f) => f.family), families);
  assert.ok(doc.faces.every((f) => f.status === "unloaded"));
  assert.match(doc.faces[0].source, /chrome-extension:\/\/test\/assets\/fonts\/MonaSans\.woff2/);
  assert.equal(doc.faces[0].stretch, "75% 125%");
  registerFonts(/** @type {any} */ (doc));
  assert.equal(doc.faces.length, 6);

  const doc2 = stubDoc();
  doc2.faces.push(new StubFontFace("MetAgent Mona Sans", "x", {}));
  registerFonts(/** @type {any} */ (doc2));
  assert.equal(doc2.faces.length, 6);
  assert.equal(registerFonts(/** @type {any} */ ({})), false);
  assert.equal(registerFonts(/** @type {any} */ (null)), false);
});

test("deterministic ZIP packaging produces byte-identical extractable archives", () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-zip-a-"));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-zip-b-"));
  try {
    fs.mkdirSync(path.join(dirA, "styles"), { recursive: true });
    fs.writeFileSync(path.join(dirA, "manifest.json"), '{"name":"MetAgent"}\n');
    fs.writeFileSync(path.join(dirA, "styles/base.css"), ":root { --a: 1; }\n".repeat(40));
    fs.writeFileSync(path.join(dirA, ".DS_Store"), "noise");
    fs.utimesSync(path.join(dirA, "manifest.json"), 1_600_000_000, 1_600_000_000);

    fs.mkdirSync(path.join(dirB, "styles"), { recursive: true });
    fs.writeFileSync(path.join(dirB, "styles/base.css"), ":root { --a: 1; }\n".repeat(40));
    fs.writeFileSync(path.join(dirB, "manifest.json"), '{"name":"MetAgent"}\n');
    fs.utimesSync(path.join(dirB, "manifest.json"), 1_750_000_000, 1_750_000_000);

    const a = createDeterministicZip(dirA, { mtimeSec: 1730000000 });
    const b = createDeterministicZip(dirB, { mtimeSec: 1730000000 });
    assert.deepEqual(a.files, ["manifest.json", "styles/base.css"]);
    assert.deepEqual(b.files, ["manifest.json", "styles/base.css"]);
    assert.equal(sha256Hex(a.buffer), sha256Hex(b.buffer));
    assert.equal(Buffer.compare(a.buffer, b.buffer), 0);

    if (process.platform !== "win32") {
      const zipFile = path.join(dirA, "out.zip");
      const outDir = path.join(dirA, "extracted");
      fs.writeFileSync(zipFile, a.buffer);
      execFileSync("unzip", ["-tq", zipFile]);
      execFileSync("unzip", ["-q", zipFile, "-d", outDir]);
      assert.equal(fs.readFileSync(path.join(outDir, "manifest.json"), "utf8"), '{"name":"MetAgent"}\n');
    }
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
  assert.deepEqual(dosDateTime(0), dosDateTime(315532800));
  const { time, date } = dosDateTime(Date.UTC(2026, 10, 21, 12, 34, 56) / 1000);
  assert.deepEqual([(date >> 9) + 1980, (date >> 5) & 0xf, date & 0x1f, (time >> 11) & 0x1f, (time >> 5) & 0x3f, (time & 0x1f) * 2], [2026, 11, 21, 12, 34, 56]);
});

// ── State, Stylesheets, Security Sinks & Graph Hygiene ──

test("no legacy globals and every state field is declared in src/state.js sub-stores", () => {
  assert.deepEqual(allScripts().filter((file) => /\bvar MetAgent\b|\bwindow\.MetAgent\b/.test(read(file))), []);
  const stateSrc = read("src/state.js");
  const declared = new Set();
  for (const name of ["scanState", "walletState", "uiState"]) {
    const start = stateSrc.indexOf(`export const ${name} = {`);
    assert.ok(start >= 0, `missing ${name}`);
    const block = stateSrc.slice(start);
    for (const m of block.slice(0, block.indexOf("\n};")).matchAll(/^ {2}(\w+):/gm)) {
      assert.equal(declared.has(m[1]), false, `duplicate ${m[1]}`);
      declared.add(m[1]);
    }
  }
  const mod = loadMetAgent(["src/state.js"]);
  assert.deepEqual(Object.keys(mod.state).sort(), [...declared].sort());
  mod.scanState.currentMint = "m"; assert.equal(mod.state.currentMint, "m");
  mod.walletState.mode = "wallet"; assert.equal(mod.state.mode, "wallet");
  mod.uiState.isCollapsed = true; assert.equal(mod.state.isCollapsed, true);

  const used = new Set();
  for (const file of contentScripts()) {
    const src = read(file);
    if (/import\s*\{[^}]*\b(?:state|scanState|walletState|uiState)\b[^}]*\}\s*from\s*["'][^"']*state\.js["']/.test(src)) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/^\s*import\s[\s\S]*?from\s+["'][^"']+["'];?/gm, "");
      const owners = ["\\bstate", "\\bscanState", "\\bwalletState", "\\buiState", ...[...code.matchAll(/const (\w+) = state;/g)].map((m) => `\\b${m[1]}`)];
      for (const owner of owners) for (const m of code.matchAll(new RegExp(`(?<!\\.)${owner}\\??\\.([A-Za-z_]\\w*)`, "g"))) used.add(m[1]);
    }
    for (const m of src.matchAll(/\bflag: "(\w+)"/g)) used.add(m[1]);
  }
  assert.deepEqual([...used].filter((f) => !declared.has(f)).sort(), []);
});

test("stylesheet wiring, scoping, tokens, !important allowlist, and accent tokens", () => {
  const shadowStyles = loadMetAgent(["src/ui/shadow.js"]).UI_STYLES;
  const styles = [...new Set(Object.values(shadowStyles).flat())];
  const popupStyles = [...loadMetAgent(["src/ui/style-list.js"]).POPUP_STYLES];
  const allStyles = [...new Set([...styles, ...popupStyles])];

  assert.ok(styles.length >= 5 && styles.includes("styles/cards.css"));
  assert.ok(popupStyles.length >= 8 && popupStyles.includes("styles/popup.css"));
  assert.equal(popupStyles[0], "styles/base.css");
  assert.deepEqual(popupStyles.filter((f) => !fs.existsSync(path.join(ROOT, f))), []);
  assert.deepEqual([...read("src/popup/popup.html").matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map((m) => m[1]), ["styles/popup-bundle.css"]);

  const exposed = new Set(manifest.web_accessible_resources.flatMap((w) => w.resources));
  assert.deepEqual([...shadowStyles.scanner, ...shadowStyles.quickfill].filter((f) => !exposed.has(f) || !fs.existsSync(path.join(ROOT, f))), []);
  assert.deepEqual(manifest.content_scripts.filter((e) => e.css), []);
  assert.doesNotMatch(read("src/background.js"), /insertCSS/);
  for (const list of Object.values(shadowStyles)) assert.equal(list[0], "styles/base.css");

  const splitSel = (sel) => {
    const out = [];
    let d = 0, start = 0;
    for (let i = 0; i < sel.length; i++) {
      if (sel[i] === "(") d++;
      else if (sel[i] === ")" && d > 0) d--;
      else if (sel[i] === "," && d === 0) { out.push(sel.slice(start, i).trim()); start = i + 1; }
    }
    return [...out, sel.slice(start).trim()];
  };
  const cssRules = (file) => [...read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => [m[1].trim().replace(/^@media[^{]*$/, ""), m[2]]).filter(([sel]) => sel && !sel.startsWith("@"));

  const shared = new Set();
  for (const [sel] of cssRules("styles/base.css")) for (const o of splitSel(sel)) for (const m of o.matchAll(/\.(metagent-[\w-]+)/g)) shared.add(m[1]);
  shared.delete("metagent-root");
  const leaks = [];
  for (const file of allStyles.filter((f) => f !== "styles/base.css")) {
    for (const [sel] of cssRules(file)) {
      for (const o of splitSel(sel)) {
        if (/[\s>+~]/.test(o.replace(/\([^)]*\)/g, ""))) continue;
        for (const m of o.matchAll(/\.(metagent-[\w-]+)/g)) if (shared.has(m[1])) leaks.push(`${file}: ${o}`);
      }
    }
  }
  assert.deepEqual(leaks, []);

  const SET_INLINE = new Set(["--metagent-wallet-bin-y-share", "--metagent-select-row", "--metagent-qf-dock-left", "--metagent-qf-dock-width"]);
  const inCss = new Set(), usedVars = [], importants = [];
  for (const file of allStyles) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/(--metagent-[\w-]+)\s*:/g)) inCss.add(m[1]);
    for (const m of css.matchAll(/var\((--metagent-[\w-]+)\s*(,)?/g)) usedVars.push({ name: m[1], fallback: !!m[2], file });
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const sel = m[1].trim().replace(/\s+/g, " ");
      for (const d of m[2].split(";")) if (/!\s*important/.test(d)) importants.push(`${file} ${sel} { ${d.split(":")[0].trim()} }`);
    }
  }
  assert.deepEqual([...new Set(usedVars.filter((u) => (u.fallback ? !inCss.has(u.name) && !SET_INLINE.has(u.name) : !inCss.has(u.name))).map((u) => `${u.name} ${u.file}`))], []);
  assert.deepEqual(importants.sort(), [
    "styles/quickfill.css .metagent-qf-icon-btn { color }",
    "styles/quickfill.css .metagent-qf-icon-btn:hover { color }",
    "styles/settings.css .metagent-sw-input-mono { font-family }",
    "styles/settings.css .metagent-sw-input[aria-invalid=\"true\"], .metagent-sw-select-trigger[aria-invalid=\"true\"], .metagent-sw-input.is-invalid, .metagent-sw-input.is-invalid:focus { border-color }",
  ].sort());

  const ACCENT_HEX = /#(8B5CF6|C4B5FD|FF5A1F|FFA066|D946EF)\b/i;
  const accentHits = [];
  for (const f of ["styles/widget.css", "styles/cards.css", ...fs.readdirSync(path.join(ROOT, "styles/cards")).map((x) => `styles/cards/${x}`)]) {
    read(f).split("\n").forEach((line, i) => { if (ACCENT_HEX.test(line) && !line.includes("--metagent-wallet-bin-")) accentHits.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(accentHits, []);
  assert.match(read("styles/widget.css"), /#metagent-widget\.metagent-root \{[^}]*--metagent-ui-accent: #FC880B;/);
});

test("markup sinks, DOM lookup isolation, Quick Fill click guards, messaging/storage/bg/import hygiene", () => {
  const onDoc = /document\.(getElementById\(\s*[`"']metagent-|querySelector(All)?\(\s*[`"'][#.]metagent-)/;
  assert.deepEqual(contentScripts().filter((file) => {
    if (file.startsWith("src/popup/") || file === "src/ui/shadow.js") return false;
    const src = read(file);
    if (onDoc.test(src)) return true;
    const ids = [...src.matchAll(/\bconst\s+([A-Za-z_$]\w*)\s*=\s*[`"']([#.]?metagent-[^`"']*)[`"']/g)].map((m) => m[1]);
    return ids.some((name) => new RegExp(`document\\.(?:getElementById|querySelector(?:All)?)\\(\\s*${name}\\b`).test(src));
  }), []);

  const templateInnerHtml = (s) => /\binnerHTML\s*\+?=\s*`(?:[^`\\]|\\.)*?\$\{/.test(s);
  assert.equal(templateInnerHtml("el.innerHTML = `<b>${x}</b>`;"), true);
  assert.equal(templateInnerHtml("el.innerHTML = `<b>static</b>`;"), false);
  assert.equal(templateInnerHtml("setHtml(el, html`<b>${x}</b>`);"), false);
  assert.deepEqual(allScripts().filter((f) => templateInnerHtml(read(f))), []);
  assert.deepEqual(allScripts().flatMap((f) => (read(f).match(/\.innerHTML\s*\+?=[^=]|\.outerHTML\s*=[^=]|insertAdjacentHTML\s*\(/g) || []).map(() => f)), ["src/config.js"]);

  const qfFiles = allScripts().filter((f) => f.startsWith("src/quickfill/") || f === "src/content-quickfill.js");
  assert.deepEqual(qfFiles.flatMap((f) => read(f).split("\n").flatMap((l) => (/\.click\(\s*\)/.test(l) ? [`${f}: ${l.trim()}`] : []))), [
    "src/quickfill/selectors.js: el.click();", "src/quickfill/selectors.js: el.click();",
  ]);
  assert.deepEqual(allScripts().flatMap((f) => (read(f).match(/\bdom\.startPosition\(/g) || []).map(() => f)), ["src/quickfill/fill.js"]);

  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  assert.deepEqual(allScripts().filter((f) => f !== "src/shared/protocol.js").flatMap((f) => stripComments(read(f)).split("\n").flatMap((l, i) => (/metagent_[a-z]/.test(l) ? [`${f}:${i + 1}`] : []))), []);
  assert.deepEqual(contentScripts().filter((f) => /runtime\.sendMessage\(/.test(read(f))), ["src/shared/protocol.js"]);
  assert.deepEqual(contentScripts().filter((f) => /storage\.local\s*[.[]/.test(read(f))), ["src/shared/store.js"]);
  for (const f of allScripts().filter((f) => f.startsWith("src/bg/"))) assert.doesNotMatch(read(f), /\.(onMessage|onClicked|onAlarm|onInstalled)\.addListener|alarms\.create/, f);

  const files = allScripts().sort();
  const graph = new Map(files.map((f) => {
    const src = read(f), deps = new Set();
    for (const m of src.matchAll(/\bfrom\s+["'](\.[^"']+)["']|^\s*import\s+["'](\.[^"']+)["']/gm)) deps.add(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1] || m[2])));
    return [f, [...deps]];
  }));
  const cycles = [];
  for (const start of files) {
    const stack = [[start, [start]]];
    while (stack.length) {
      const [u, trail] = stack.pop();
      for (const v of graph.get(u) || []) {
        if (v === start) cycles.push([...trail, v].join(" -> "));
        else if (v > start && !trail.includes(v)) stack.push([v, [...trail, v]]);
      }
    }
  }
  assert.deepEqual(cycles, []);

  const srcTexts = files.map((f) => ({ f, txt: read(f) }));
  const testTexts = walk("tests").map((f) => read(f));
  const unused = [];
  for (const { f, txt } of srcTexts) {
    txt.split("\n").forEach((line, i) => {
      const m = line.match(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
      if (!m) return;
      const re = new RegExp(`(?<![A-Za-z0-9_$])${m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_$])`);
      if (!srcTexts.some((o) => o.f !== f && re.test(o.txt)) && !testTexts.some((t) => re.test(t))) unused.push(`${f}:${i + 1} ${m[1]}`);
    });
  }
  assert.deepEqual(unused, []);
});
