// Guards the parts of the architecture that nothing else checks: esbuild bundling of all
// 3 entries, manifest wiring, state declarations, stylesheet invariants, markup sinks,
// Quick Fill click guards, storage/messaging boundaries, and zero legacy globals.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import esbuild from "esbuild";
import { ROOT, loadMetAgent } from "./load.js";

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

// ── A browser where nothing async ever runs ──
// Storage reads, messages and timers never answer, so only top-level module initialization runs.
const never = () => new Promise(() => {});

// Any DOM lookup returns an object whose every property and call gives another such object
function inert() {
  return new Proxy(function() {}, {
    get(_, key) {
      if (key === Symbol.toPrimitive) return () => "";
      if (key === Symbol.iterator) return function* () {};
      if (key === "then") return undefined; // not a promise
      if (key === "length") return 0;
      return inert();
    },
    apply: () => inert(),
    construct: () => inert(),
  });
}

function fakeExtensionApi() {
  const event = { addListener() {}, removeListener() {} };
  const area = { get: never, set: never, remove: never };
  return {
    runtime: { id: "test", lastError: undefined, sendMessage: never, onMessage: event, getManifest: () => manifest, getURL: (p) => p },
    storage: { local: area, sync: area, session: area, onChanged: event },
    tabs: { query: never, sendMessage: never },
    alarms: { get: never, create() {}, clear: never, onAlarm: event },
    action: { onClicked: event },
    scripting: { executeScript: never, insertCSS: never },
    declarativeNetRequest: { updateSessionRules: never },
  };
}

function browserContext(url) {
  const noop = () => {};
  let timerId = 0;
  const timer = () => ++timerId;
  const ValueElement = class { get value() { return ""; } set value(v) {} };
  const sandbox = {
    console, URL, URLSearchParams, AbortController, Promise, TextEncoder, TextDecoder,
    atob, btoa, performance, crypto: globalThis.crypto,
    setTimeout: timer, clearTimeout: noop, setInterval: timer, clearInterval: noop,
    requestAnimationFrame: timer, cancelAnimationFrame: noop, requestIdleCallback: timer,
    addEventListener: noop, removeEventListener: noop,
    document: inert(), navigator: inert(), getComputedStyle: inert, matchMedia: inert,
    innerWidth: 1280, innerHeight: 800,
    sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    HTMLElement: class {}, HTMLInputElement: ValueElement, HTMLTextAreaElement: ValueElement,
    HTMLSelectElement: class {}, HTMLButtonElement: class {}, Element: class {}, Node: class {},
    Event: class {}, KeyboardEvent: class {}, InputEvent: class {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    chrome: fakeExtensionApi(),
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.location = new URL(url);
  return vm.createContext(sandbox);
}

function bundleEntry(entryFile) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(ROOT, entryFile)],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["chrome120", "firefox121"],
    write: false,
  });
  return result.outputFiles[0].text;
}

const allScripts = () => {
  const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".js") ? [`${dir}/${e.name}`] : []));
  return walk("src");
};

const contentScripts = () => allScripts().filter((f) => !f.startsWith("src/bg/") && f !== "src/background.js");

// ── Bundles & Manifest ──

test("manifest names the four bundled entrypoints (background, content, content-quickfill, content-quickfill-delta)", () => {
  assert.equal(manifest.background.service_worker, "background.js");
  assert.deepEqual(manifest.background.scripts, ["background.js"]);
  assert.deepEqual(manifest.content_scripts[0].js, ["content.js"]);
  assert.deepEqual(manifest.content_scripts[1].js, ["content-quickfill.js"]);
  assert.deepEqual(manifest.content_scripts[2].js, ["content-quickfill-delta.js"]);
  assert.deepEqual(manifest.content_scripts[2].matches, ["https://deltaliquidity.app/*"]);
});

test("manifest host_permissions includes every Solana and EVM RPC origin plus GoPlus", () => {
  const chains = loadMetAgent(["src/shared/chains.js"]);
  const perms = new Set(manifest.host_permissions || []);
  assert.equal(manifest.optional_host_permissions, undefined);
  for (const origin of chains.EVM_HOST_PERMISSIONS) {
    assert.ok(perms.has(origin), `missing EVM host permission: ${origin}`);
  }
  for (const rpc of chains.CHAINS.solana.rpcs) {
    assert.ok(perms.has(`${new URL(rpc).origin}/*`), `missing Solana RPC host permission: ${rpc}`);
  }
});

test("the bundled background loads in a service-worker sandbox (no window)", () => {
  const code = bundleEntry("src/background.js");
  const context = browserContext("chrome-extension://test/background.js");
  delete context.window;
  assert.doesNotThrow(() => vm.runInContext(code, context, { filename: "dist/background.js" }));
  assert.equal(typeof context.MetAgent.MSG, "object");
  assert.equal(typeof context.MetAgent.bg.checkWatchlist, "function");
});

test("all three bundled content scripts load in a browser sandbox without errors", () => {
  const entries = [
    ["src/content.js", "https://dexscreener.com/solana/So11111111111111111111111111111111111111112"],
    ["src/content-quickfill.js", "https://app.meteora.ag/dlmm/So11111111111111111111111111111111111111112"],
    ["src/content-quickfill-delta.js", "https://deltaliquidity.app/base/pools/0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168"],
  ];
  for (const [entry, url] of entries) {
    const code = bundleEntry(entry);
    const context = browserContext(url);
    assert.doesNotThrow(() => vm.runInContext(code, context, { filename: entry }), entry);
  }
});

test("no source file uses legacy var MetAgent globals", () => {
  const offenders = allScripts().filter((file) => /\bvar MetAgent\b|\bwindow\.MetAgent\b/.test(read(file)));
  assert.deepEqual(offenders, []);
});

test("every state field the code uses is declared in src/state.js", () => {
  const stateSrc = read("src/state.js");
  const block = stateSrc.slice(stateSrc.indexOf("export const state = {"));
  const declared = new Set([...block.slice(0, block.indexOf("\n};")).matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]));
  const used = new Set();
  for (const file of contentScripts()) {
    const src = read(file);
    // Only check files that import `state` from state.js (or define overlayWindow flags)
    const importsState = /import\s*\{[^}]*\bstate\b[^}]*\}\s*from\s*["'][^"']*state\.js["']/.test(src);
    if (importsState) {
      const code = src
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
        .replace(/^\s*import\s[\s\S]*?from\s+["'][^"']+["'];?/gm, "");
      const owners = ["\\bstate", ...[...code.matchAll(/const (\w+) = state;/g)].map((m) => `\\b${m[1]}`)];
      for (const owner of owners) {
        for (const m of code.matchAll(new RegExp(`(?<!\\.)${owner}\\??\\.([A-Za-z_]\\w*)`, "g"))) used.add(m[1]);
      }
    }
    // Open/closed flags of the overlay windows (src/ui/window.js sets state[flag])
    for (const m of src.matchAll(/\bflag: "(\w+)"/g)) used.add(m[1]);
  }
  assert.deepEqual([...used].filter((f) => !declared.has(f)).sort(), []);
});

// ── Stylesheets ──
// [selector, declarations] of every style rule in a stylesheet (keyframe steps aside)
function cssRules(file) {
  const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => [m[1].trim().replace(/^@media[^{]*$/, ""), m[2]])
    .filter(([sel]) => sel && !sel.startsWith("@"));
}

const shadowStyles = () => loadMetAgent(["src/ui/shadow.js"]).UI_STYLES;
// Every sheet the windows load, in both entries
const STYLES = [...new Set(Object.values(shadowStyles()).flat())];

// The stylesheet tests below loop over STYLES: an empty list would pass them without checking anything
test("the stylesheet tests have sheets to check", () => {
  assert.ok(STYLES.length > 10 && STYLES.includes("styles/cards/rug.css"));
});

test("every shadow-root stylesheet is web-accessible", () => {
  const { scanner, quickfill } = shadowStyles();
  const exposed = new Set(manifest.web_accessible_resources.flatMap((w) => w.resources));
  assert.deepEqual([...scanner, ...quickfill].filter((f) => !exposed.has(f) || !fs.existsSync(path.join(ROOT, f))), []);
});

test("no MetAgent CSS is injected into the host page", () => {
  assert.deepEqual(manifest.content_scripts.filter((entry) => entry.css), []);
  assert.doesNotMatch(read("src/background.js"), /insertCSS/);
});

test("base.css comes first in both entries", () => {
  for (const list of Object.values(shadowStyles())) assert.equal(list[0], "styles/base.css");
});

// MetAgent's windows live in the shadow root, where a lookup on document finds nothing
test("MetAgent's own elements are never looked up on document", () => {
  const onDocument = /document\.(getElementById\(\s*[`"']metagent-|querySelector(All)?\(\s*[`"'][#.]metagent-)/;
  const offenders = contentScripts().filter((file) => onDocument.test(read(file)));
  assert.deepEqual(offenders, []);
});

// ── Markup sinks ──
// All markup goes through setHtml, which takes only html`` / rawHtml() results.
const templateInnerHtml = (source) => /\binnerHTML\s*\+?=\s*`(?:[^`\\]|\\.)*?\$\{/.test(source);

test("templateInnerHtml finds a plain template with a value, and nothing else", () => {
  assert.equal(templateInnerHtml("el.innerHTML = `<b>${name}</b>`;"), true);
  assert.equal(templateInnerHtml("el.innerHTML += `\n <b>\n${name}</b>`;"), true);
  assert.equal(templateInnerHtml("el.innerHTML = `<b>static</b>`; const a = `${b}`;"), false);
  assert.equal(templateInnerHtml("el.innerHTML = html`<b>${name}</b>`;"), false);
  assert.equal(templateInnerHtml("setHtml(el, html`<b>${name}</b>`);"), false);
});

test("no innerHTML is assigned a template literal with a value", () => {
  const ALLOWED = new Set();
  assert.deepEqual(allScripts().filter((file) => !ALLOWED.has(file) && templateInnerHtml(read(file))), []);
});

test("only setHtml in src/config.js writes markup", () => {
  const SINK = /\.innerHTML\s*\+?=[^=]|\.outerHTML\s*=[^=]|insertAdjacentHTML\s*\(/g;
  const writes = allScripts().flatMap((file) => (read(file).match(SINK) || []).map(() => file));
  assert.deepEqual(writes, ["src/config.js"]);
});

// Every click on Meteora's or Delta's page goes through dom.safeClick (refuses submit, wallet, swap,
// lock and approve controls) or dom.startPosition (opt-in auto-submit on pool/ladder pages only).
test("Quick Fill clicks the page only through dom.safeClick and dom.startPosition", () => {
  const files = allScripts().filter((file) =>
    file.startsWith("src/quickfill/") || file === "src/content-quickfill.js" || file === "src/content-quickfill-delta.js");
  const direct = files.flatMap((file) =>
    read(file).split("\n").flatMap((line, i) => (/\.click\(\s*\)/.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [])));
  assert.deepEqual(direct.map((line) => line.replace(/:\d+:/, ":")).sort(), [
    "src/quickfill/delta/selectors.js: el.click();",
    "src/quickfill/delta/selectors.js: el.click();",
    "src/quickfill/meteora/selectors.js: el.click();",
    "src/quickfill/meteora/selectors.js: el.click();",
  ]);
  const starters = allScripts().flatMap((file) => (read(file).match(/\bdom\.startPosition\(/g) || []).map(() => file));
  assert.deepEqual(starters.sort(), ["src/quickfill/delta/fill.js", "src/quickfill/meteora/fill.js"]);
});

// Delta Liquidity ToS & referral invariants
test("no source file calls Delta Liquidity's private /ix/ or /api/ endpoints", () => {
  const forbidden = /deltaliquidity\.app\/(?:ix|api)\b/i;
  const offenders = allScripts().filter((file) => forbidden.test(read(file)));
  assert.deepEqual(offenders, []);
});

test("referral parameters are scoped strictly to Meteora DLMM URLs and never appear on Delta URLs", () => {
  const chains = loadMetAgent(["src/shared/chains.js"]);
  const refFiles = allScripts().filter((file) => /referral_code=/i.test(read(file)));
  assert.deepEqual(refFiles, ["src/shared/chains.js"]);
  assert.ok(chains.meteoraPoolUrl("DLMM", "Pool111111111111111111111111111111111111111").includes("referral_code=9AY32DUVFD"));
  assert.ok(!chains.meteoraPoolUrl("DAMM v2", "Pool111111111111111111111111111111111111111").includes("referral"));
  for (const slug of ["robinhood", "base", "bsc", "arc", "elysium"]) {
    const tok = "0x1234567890abcdef1234567890abcdef12345678";
    const v4 = "0x" + "aa".repeat(32);
    assert.ok(!chains.deltaPoolUrl(slug, tok, v4, "Uniswap V4").includes("referral"), slug);
    assert.ok(!chains.deltaCreatePoolUrl(slug, tok).includes("referral"), slug);
  }
});

// Storage keys, message names and URL parameters (all `metagent_…`) are written only in protocol.js
test("metagent_ names are written only in src/shared/protocol.js", () => {
  const files = allScripts().filter((file) => file !== "src/shared/protocol.js");
  // Comments may name a key for the reader: blank them (keeping line numbers), then search the code
  const code = (file) => read(file)
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const literals = files.flatMap((file) =>
    code(file).split("\n").flatMap((line, i) => (/metagent_[a-z]/.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [])));
  assert.deepEqual(literals, []);
});

// Content scripts message the background only through ask / tell (promise form, timeout,
// a gone extension handled in one place). The background's tabs.sendMessage is separate.
test("content scripts call runtime.sendMessage only inside src/shared/protocol.js", () => {
  const direct = contentScripts().flatMap((file) =>
    read(file).split("\n").flatMap((line, i) => (/runtime\.sendMessage\(/.test(line) ? [`${file}:${i + 1}`] : [])));
  assert.deepEqual(direct.map((at) => at.split(":")[0]), ["src/shared/protocol.js"]);
});

// Content scripts use storage.local only through extStorage (promise form; src/shared/store.js),
// directly or via createStore. A callback on Firefox's browser.* isn't documented.
test("content scripts call storage.local only inside src/shared/store.js", () => {
  const direct = contentScripts().flatMap((file) =>
    read(file).split("\n").flatMap((line, i) => (/storage\.local\s*[.[]/.test(line) ? [`${file}:${i + 1}`] : [])));
  assert.deepEqual(direct.map((at) => at.split(":")[0]), ["src/shared/store.js"]);
});

// A part shared by several windows is styled in styles/base.css. Another stylesheet may adjust it
// only under a window's scope (an ancestor in the selector), never with a rule of its own that
// would reach every window (the old footer bug).
test("shared classes from base.css have no unscoped rule in another stylesheet", () => {
  const shared = new Set();
  for (const [sel] of cssRules("styles/base.css")) {
    for (const one of sel.split(",")) for (const m of one.matchAll(/\.(metagent-[\w-]+)/g)) shared.add(m[1]);
  }
  shared.delete("metagent-root");
  const leaks = [];
  for (const file of STYLES.filter((f) => f !== "styles/base.css")) {
    for (const [sel] of cssRules(file)) {
      for (const one of sel.split(",").map((s) => s.trim())) {
        if (/[\s>+~]/.test(one.replace(/\([^)]*\)/g, ""))) continue; // has an ancestor or sibling: scoped
        for (const m of one.matchAll(/\.(metagent-[\w-]+)/g)) if (shared.has(m[1])) leaks.push(`${file}: ${one}`);
      }
    }
  }
  assert.deepEqual(leaks, []);
});

// A token without a fallback must be defined in a stylesheet (base.css), or the property is dropped;
// one with a fallback must be set by some preset (src/theme.js) or stylesheet, or it is a typo.
test("every var(--metagent-…) in the stylesheets is defined", () => {
  const M = loadMetAgent(["src/theme.js"]);
  const fromPresets = new Set(M.themePresets.flatMap((p) => Object.keys(M.themeVars(p.id))));
  const inCss = new Set();
  const used = [];
  for (const file of STYLES) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/(--metagent-[\w-]+)\s*:/g)) inCss.add(m[1]);
    for (const m of css.matchAll(/var\((--metagent-[\w-]+)\s*(,)?/g)) used.push({ name: m[1], fallback: !!m[2], file });
  }
  const missing = used.filter((u) => (u.fallback ? !inCss.has(u.name) && !fromPresets.has(u.name) : !inCss.has(u.name)));
  assert.deepEqual([...new Set(missing.map((u) => `${u.name}${u.fallback ? " (with fallback)" : ""}  ${u.file}`))], []);
});

test("src/bg files only define functions while loading: no browser listeners outside src/background.js", () => {
  for (const file of allScripts().filter((f) => f.startsWith("src/bg/"))) {
    assert.doesNotMatch(read(file), /\.(onMessage|onClicked|onAlarm|onInstalled)\.addListener|alarms\.create/, file);
  }
});

// The stylesheets live in a shadow root, so page CSS can't reach them and !important is not needed
// against the host page. The 5 left beat a more specific rule (see CODEMAP); a new one needs a reason.
// Prefer raising the selector's specificity.
test("only the known !important declarations are in the stylesheets", () => {
  const found = [];
  for (const file of STYLES) {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const sel = m[1].trim().replace(/\s+/g, " ");
      for (const d of m[2].split(";")) if (/!\s*important/.test(d)) found.push(`${file} ${sel} { ${d.split(":")[0].trim()} }`);
    }
  }
  assert.deepEqual(found.sort(), [
    "styles/quickfill.css .metagent-qf-icon-btn { color }",
    "styles/quickfill.css .metagent-qf-icon-btn:hover { color }",
    "styles/settings/forms.css .metagent-sw-input-mono { font-family }",
    "styles/settings/forms.css .metagent-sw-input[aria-invalid=\"true\"], .metagent-sw-select-trigger[aria-invalid=\"true\"] { border-color }",
  ].sort());
});

// ── Static module graph hygiene ──

test("src/ has zero static circular imports", () => {
  const files = allScripts().sort();
  const graph = new Map();
  for (const f of files) {
    const src = read(f);
    const deps = new Set();
    for (const m of src.matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)) {
      deps.add(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
    }
    for (const m of src.matchAll(/^\s*import\s+["'](\.[^"']+)["']/gm)) {
      deps.add(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])));
    }
    graph.set(f, [...deps]);
  }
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
});

test("every export in src/ is used by another src/ file or in tests/", () => {
  const walkAll = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    (e.isDirectory() ? walkAll(`${dir}/${e.name}`) : e.name.endsWith(".js") ? [`${dir}/${e.name}`] : []));
  const srcFiles = allScripts().map((f) => ({ f, txt: read(f) }));
  const testTexts = walkAll("tests").map((f) => read(f));
  const unused = [];
  for (const { f, txt } of srcFiles) {
    const lines = txt.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
      if (!m) continue;
      const name = m[1];
      const re = new RegExp(`(?<![A-Za-z0-9_$])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_$])`);
      const usedInSrc = srcFiles.some((o) => o.f !== f && re.test(o.txt));
      if (usedInSrc) continue;
      if (!testTexts.some((t) => re.test(t))) unused.push(`${f}:${i + 1} ${name}`);
    }
  }
  assert.deepEqual(unused, []);
});
