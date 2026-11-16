// Guards the parts of the architecture that nothing else checks: the script lists in
// manifest.json, load order, and that every MetAgent.x / qf.x the code uses exists.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

// ── A browser where nothing async ever runs ──
// Storage reads, messages and timers never answer, so only the code that runs while a
// script loads is exercised. That is exactly where a load-order mistake would throw.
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
  };
}

function browserContext(url) {
  const noop = () => {};
  let timerId = 0;
  const timer = () => ++timerId;
  const ValueElement = class { get value() { return ""; } set value(v) {} };
  const sandbox = {
    console, URL, URLSearchParams, AbortController, Promise, TextEncoder, performance, crypto: globalThis.crypto,
    setTimeout: timer, clearTimeout: noop, setInterval: timer, clearInterval: noop,
    requestAnimationFrame: timer, requestIdleCallback: timer,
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

const run = (context, file) => vm.runInContext(read(file), context, { filename: file });

// ── Tests ──

test("background.scripts (Firefox) and importScripts (Chrome) load the same shared files in the same order", () => {
  const scripts = manifest.background.scripts;
  assert.equal(scripts.at(-1), manifest.background.service_worker, "background.js comes last");
  const call = read(manifest.background.service_worker).match(/importScripts\(([^)]*)\)/);
  assert.ok(call, "background.js calls importScripts");
  const imported = [...call[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imported, scripts.slice(0, -1));
});

test("the background loads the way Chrome loads it (importScripts first)", () => {
  const context = browserContext("chrome-extension://test/background.js");
  // Chrome's service worker has no window, only self
  delete context.window;
  context.importScripts = (...files) => files.forEach((file) => run(context, file));
  assert.doesNotThrow(() => run(context, manifest.background.service_worker));
  assert.equal(typeof context.MetAgent.MSG, "object");
});

test("each content-script entry loads in manifest order without errors", () => {
  const pages = ["https://dexscreener.com/solana/So11111111111111111111111111111111111111112", "https://app.meteora.ag/dlmm/So11111111111111111111111111111111111111112"];
  manifest.content_scripts.forEach((entry, i) => {
    const context = browserContext(pages[i]);
    for (const file of entry.js) {
      assert.doesNotThrow(() => run(context, file), `content_scripts[${i}]: ${file}`);
    }
  });
});

test("every content-script entry starts with the protocol file", () => {
  for (const entry of manifest.content_scripts) assert.equal(entry.js[0], "src/shared/protocol.js");
  assert.equal(manifest.background.scripts[0], "src/shared/protocol.js");
});

// The names one file defines and uses: MetAgent.x, qf.x (Quick Fill) and bg.x (background).
// References written as optional (`MetAgent.state?.x`, `typeof MetAgent.x`) may come from another
// entry and are skipped.
function namesIn(file) {
  const defined = [];
  const used = [];
  // In the background's own files `M` is MetAgent and `bg` is MetAgent.bg
  const isBackground = file === "background.js" || file.startsWith("src/bg/");
  // Comments don't count (a URL's "//" follows a ":", so strings with URLs stay)
  const src = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  // `(?<![\w$.])` skips e.g. `sw.qf.wallet`
  for (const m of src.matchAll(/(?<![\w$.])(MetAgent\.qf|MetAgent\.bg|MetAgent|qf|bg|M)\??\.([A-Za-z_$][\w$]*)(\s*=(?!=))?(\?\.)?/g)) {
    const [, owner, name, assigns, optional] = m;
    if ((owner === "M" || owner === "bg") && !isBackground) continue;
    if ((owner === "MetAgent" || owner === "M") && (name === "qf" || name === "bg")) continue;
    const ns = owner.endsWith("qf") ? "qf" : owner.endsWith("bg") ? "bg" : "MetAgent";
    if (assigns) defined.push(`${ns}.${name}`);
    else if (!optional && !/typeof\s+$/.test(src.slice(Math.max(0, m.index - 8), m.index))) used.push(`${ns}.${name}`);
  }
  return { defined, used };
}

// Every name that `files` use must be defined by one of them
function undefinedRefs(files) {
  const scanned = files.map((file) => ({ file, ...namesIn(file) }));
  const defined = new Set(scanned.flatMap((s) => s.defined));
  return [...new Set(scanned.flatMap((s) => s.used.filter((n) => !defined.has(n)).map((n) => `${n}  (${s.file})`)))];
}

// Names a file uses that only a file loaded after it defines (a call "backwards" in load order)
function laterRefs(files) {
  const defined = new Set();
  const out = [];
  for (const file of files) {
    const { defined: own, used } = namesIn(file);
    own.forEach((n) => defined.add(n));
    for (const n of used) if (!defined.has(n)) out.push(`${n}  (${file})`);
  }
  return [...new Set(out)];
}

test("every MetAgent.x and qf.x used in the extension is defined somewhere", () => {
  const files = [...new Set([...manifest.background.scripts, ...manifest.content_scripts.flatMap((e) => e.js)])];
  assert.deepEqual(undefinedRefs(files), []);
});

test("each entry (background, scanner, Quick Fill) defines everything its own files use", () => {
  assert.deepEqual(undefinedRefs(manifest.background.scripts), [], "background");
  manifest.content_scripts.forEach((entry, i) => assert.deepEqual(undefinedRefs(entry.js), [], `content_scripts[${i}]`));
});

// A file may only call what it or a file loaded before it defines, so the load order is the
// dependency order and nothing calls "backwards". A later file that needs to hear from an earlier
// one registers a listener or passes a callback. Optional refs (`MetAgent.x?.()`) are allowed.
test("each entry's files only use what they or earlier files define (no calls backwards)", () => {
  assert.deepEqual(laterRefs(manifest.background.scripts), [], "background");
  manifest.content_scripts.forEach((entry, i) => assert.deepEqual(laterRefs(entry.js), [], `content_scripts[${i}]`));
});

test("every MetAgent.state field the code uses is declared in src/state.js", () => {
  const stateSrc = read("src/state.js");
  const block = stateSrc.slice(stateSrc.indexOf("MetAgent.state = {"));
  const declared = new Set([...block.slice(0, block.indexOf("\n};")).matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]));
  const used = new Set();
  for (const file of new Set(manifest.content_scripts.flatMap((e) => e.js))) {
    const src = read(file);
    // MetAgent.state.x, and `const s = MetAgent.state;` aliases (s.x)
    const owners = ["MetAgent\\.state", ...[...src.matchAll(/const (\w+) = MetAgent\.state;/g)].map((m) => `\\b${m[1]}`)];
    for (const owner of owners) {
      for (const m of src.matchAll(new RegExp(`${owner}\\??\\.([A-Za-z_]\\w*)`, "g"))) used.add(m[1]);
    }
    // Open/closed flags of the overlay windows (src/ui/window.js sets MetAgent.state[flag])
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

const shadowStyles = () => {
  const context = browserContext("https://dexscreener.com/");
  for (const file of ["src/shared/protocol.js", "src/ui/shadow.js"]) run(context, file);
  return context.MetAgent.UI_STYLES;
};
// Every sheet the windows load, in both entries
const STYLES = [...new Set(Object.values(shadowStyles()).flat())];
const scriptFiles = () => [...new Set(manifest.content_scripts.flatMap((entry) => entry.js))];

// The windows load their sheets inside the shadow root (src/ui/shadow.js) as <link>s to extension
// URLs, which only works for files listed in web_accessible_resources.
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
  assert.doesNotMatch(read("background.js"), /insertCSS/);
});

test("base.css comes first in both entries", () => {
  for (const list of Object.values(shadowStyles())) assert.equal(list[0], "styles/base.css");
});

// MetAgent's windows live in the shadow root, where a lookup on document finds nothing
test("MetAgent's own elements are never looked up on document", () => {
  const onDocument = /document\.(getElementById\(\s*[`"']metagent-|querySelector(All)?\(\s*[`"'][#.]metagent-)/;
  const offenders = scriptFiles().filter((file) => onDocument.test(read(file)));
  assert.deepEqual(offenders, []);
});

// ── Markup sinks ──
// All markup goes through MetAgent.setHtml, which takes only html`` / rawHtml() results.
const allScripts = () => {
  const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".js") ? [`${dir}/${e.name}`] : []));
  return [...walk("src"), ...fs.readdirSync(ROOT).filter((f) => /^content.*\.js$/.test(f))];
};

// innerHTML = `…${value}…`: a plain template, so nothing escapes the value. A tagged html`…` doesn't match.
const templateInnerHtml = (source) => /\binnerHTML\s*\+?=\s*`(?:[^`\\]|\\.)*?\$\{/.test(source);

test("templateInnerHtml finds a plain template with a value, and nothing else", () => {
  assert.equal(templateInnerHtml("el.innerHTML = `<b>${name}</b>`;"), true);
  assert.equal(templateInnerHtml("el.innerHTML += `\n <b>\n${name}</b>`;"), true);
  assert.equal(templateInnerHtml("el.innerHTML = `<b>static</b>`; const a = `${b}`;"), false);
  assert.equal(templateInnerHtml("el.innerHTML = html`<b>${name}</b>`;"), false);
  assert.equal(templateInnerHtml("MetAgent.setHtml(el, html`<b>${name}</b>`);"), false);
});

test("no innerHTML is assigned a template literal with a value", () => {
  const ALLOWED = new Set(); // file paths; add one only with a comment saying why it is safe
  assert.deepEqual(allScripts().filter((file) => !ALLOWED.has(file) && templateInnerHtml(read(file))), []);
});

test("only MetAgent.setHtml writes markup", () => {
  const SINK = /\.innerHTML\s*\+?=[^=]|\.outerHTML\s*=[^=]|insertAdjacentHTML\s*\(/g;
  const writes = allScripts().flatMap((file) => (read(file).match(SINK) || []).map(() => file));
  assert.deepEqual(writes, ["src/config.js"]);
});

// Every click on Meteora's page goes through dom.safeClick, which refuses submit, wallet, swap and lock
// controls, or dom.startPosition (auto-start, opt-in), which clicks only the position form's own submit
// button. Their two el.click() calls are the only direct ones, and startPosition has a single caller.
test("Quick Fill clicks the page only through dom.safeClick and dom.startPosition", () => {
  const files = allScripts().filter((file) => file.startsWith("src/quickfill/") || file === "content-quickfill.js");
  const direct = files.flatMap((file) =>
    read(file).split("\n").flatMap((line, i) => (/\.click\(\s*\)/.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [])));
  assert.deepEqual(direct.map((line) => line.replace(/:\d+:/, ":")), ["src/quickfill/selectors.js: el.click();", "src/quickfill/selectors.js: el.click();"]);
  const starters = allScripts().flatMap((file) => (read(file).match(/\bdom\.startPosition\(/g) || []).map(() => file));
  assert.deepEqual(starters, ["src/quickfill/fill.js"]);
});

// Storage keys, message names and URL parameters (all `metagent_…`) are written only in protocol.js
test("metagent_ names are written only in src/shared/protocol.js", () => {
  const files = [...allScripts(), "background.js"].filter((file) => file !== "src/shared/protocol.js");
  // Comments may name a key for the reader: blank them (keeping line numbers), then search the code
  const code = (file) => read(file)
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const literals = files.flatMap((file) =>
    code(file).split("\n").flatMap((line, i) => (/metagent_[a-z]/.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [])));
  assert.deepEqual(literals, []);
});

// Content scripts message the background only through MetAgent.ask / MetAgent.tell (promise form,
// timeout, a gone extension handled in one place). The background's tabs.sendMessage is separate.
test("content scripts call runtime.sendMessage only inside MetAgent.ask", () => {
  const files = allScripts().filter((file) => !file.startsWith("src/bg/") && file !== "background.js");
  const direct = files.flatMap((file) =>
    read(file).split("\n").flatMap((line, i) => (/runtime\.sendMessage\(/.test(line) ? [`${file}:${i + 1}`] : [])));
  assert.deepEqual(direct, ["src/shared/protocol.js:27"]);
});

// Content scripts use storage.local only through MetAgent.extStorage (promise form; src/shared/store.js),
// directly or via MetAgent.createStore. A callback on Firefox's browser.* isn't documented.
test("content scripts call storage.local only inside MetAgent.extStorage", () => {
  const files = allScripts().filter((file) => !file.startsWith("src/bg/") && file !== "background.js");
  const direct = files.flatMap((file) =>
    read(file).split("\n").flatMap((line, i) => (/storage\.local\s*[.[]/.test(line) ? [`${file}:${i + 1}`] : [])));
  // One call, inside extStorage (checked by file, so a comment edit above it doesn't break the test)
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
  const context = browserContext("https://dexscreener.com/");
  for (const file of ["src/shared/protocol.js", "src/shared/pools.js", "src/shared/solana.js", "src/shared/store.js", "src/config.js", "src/theme.js"]) run(context, file);
  const M = context.MetAgent;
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

test("src/bg files only define functions while loading: no browser listeners outside background.js", () => {
  for (const file of manifest.background.scripts.filter((f) => f.startsWith("src/bg/"))) {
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
    "styles/filter.css .metagent-binstep-chip.is-disabled .metagent-checkbox-box { border-color }",
    "styles/quickfill.css .metagent-qf-icon-btn { color }",
    "styles/quickfill.css .metagent-qf-icon-btn:hover { color }",
    "styles/settings/forms.css .metagent-sw-input-mono { font-family }",
    "styles/settings/forms.css .metagent-sw-input[aria-invalid=\"true\"], .metagent-sw-select-trigger[aria-invalid=\"true\"] { border-color }",
  ].sort());
});
