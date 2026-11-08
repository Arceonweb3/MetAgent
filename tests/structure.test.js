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

// Every MetAgent.x / qf.x that `files` use must be defined by one of them. References written as
// optional (`MetAgent.state?.x`, `typeof MetAgent.x`) may come from another entry and are skipped.
function undefinedRefs(files) {
  const defined = { MetAgent: new Set(), qf: new Set() };
  const used = [];
  for (const file of files) {
    // Line comments don't count (a URL's "//" follows a ":", so strings with URLs stay)
    const src = read(file).replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
    // `M.` is background.js's alias for MetAgent; `(?<![\w$.])` skips e.g. `sw.qf.wallet`
    for (const m of src.matchAll(/(?<![\w$.])(MetAgent\.qf|MetAgent|qf|M)\??\.([A-Za-z_$][\w$]*)(\s*=(?!=))?(\?\.)?/g)) {
      const [, owner, name, assigns, optional] = m;
      if (owner === "M" && file !== "background.js") continue;
      if (owner === "MetAgent" && name === "qf") continue;
      const ns = owner === "qf" || owner === "MetAgent.qf" ? "qf" : "MetAgent";
      if (assigns) defined[ns].add(name);
      else if (!optional && !/typeof\s+$/.test(src.slice(Math.max(0, m.index - 8), m.index))) used.push({ ns, name, file });
    }
  }
  return [...new Set(used.filter((u) => !defined[u.ns].has(u.name)).map((u) => `${u.ns}.${u.name}  (${u.file})`))];
}

test("every MetAgent.x and qf.x used in the extension is defined somewhere", () => {
  const files = [...new Set([...manifest.background.scripts, ...manifest.content_scripts.flatMap((e) => e.js)])];
  assert.deepEqual(undefinedRefs(files), []);
});

test("each entry (background, scanner, Quick Fill) defines everything its own files use", () => {
  assert.deepEqual(undefinedRefs(manifest.background.scripts), [], "background");
  manifest.content_scripts.forEach((entry, i) => assert.deepEqual(undefinedRefs(entry.js), [], `content_scripts[${i}]`));
});
