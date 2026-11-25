// Loads the extension's ES modules into an isolated vm sandbox that mimics the browser
// globals they use, and returns a namespace object matching the module exports.
import esbuild from "esbuild";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
const PROTOCOL = "src/shared/protocol.js";

// The background's modules, without src/background.js (which registers browser listeners)
const BACKGROUND = [
  "src/shared/protocol.js", "src/shared/pools.js", "src/shared/solana.js", "src/shared/rugcheck.js",
  "src/bg/http.js", "src/bg/cache.js", "src/bg/tabs.js", "src/bg/parse.js",
  "src/bg/pools.js", "src/bg/discord.js", "src/bg/alerts.js", "src/bg/quickfill.js",
  "src/bg/wallet.js", "src/bg/strategy.js", "src/bg/bins.js",
];

const bundleCache = new Map();

function bundleModules(files, { includeRouter = false } = {}) {
  const unique = [...new Set(files)];
  const key = `${includeRouter ? "R|" : ""}${unique.join("|")}`;
  const cached = bundleCache.get(key);
  if (cached) return cached;

  const lines = [];
  if (includeRouter) lines.push(`import "./src/background.js";`);
  unique.forEach((file, i) => lines.push(`import * as m${i} from "./${file}";`));
  lines.push(`const M = globalThis.MetAgent || (globalThis.MetAgent = {});`);
  if (unique.some((f) => f.startsWith("src/bg/"))) lines.push(`M.bg = M.bg || {};`);
  if (unique.some((f) => f.startsWith("src/quickfill/"))) lines.push(`M.qf = M.qf || {};`);

  unique.forEach((file, i) => {
    const mod = `m${i}`;
    if (file.startsWith("src/bg/")) {
      lines.push(`for (const [k, v] of Object.entries(${mod})) { if (!(k in M.bg)) M.bg[k] = v; }`);
      if (file === "src/bg/http.js") {
        lines.push(`Object.defineProperty(M.bg, "rpc", { get: () => ${mod}.httpHooks.rpc, set: (v) => { ${mod}.httpHooks.rpc = v; }, configurable: true, enumerable: true });`);
      }
      if (file === "src/bg/discord.js") {
        lines.push(`Object.defineProperty(M.bg, "discordGatewayLogin", { get: () => ${mod}.discordHooks.gatewayLogin, set: (v) => { ${mod}.discordHooks.gatewayLogin = v; }, configurable: true, enumerable: true });`);
      }
      if (file === "src/bg/wallet.js" && !includeRouter) {
        lines.push(`for (const [pub, cfg] of [["WALLET_LP_SCAN_PAGES", "scanPages"], ["WALLET_LP_REQUESTS_PER_REPLY", "requestsPerReply"], ["WALLET_LP_SUMMARY_REQUESTS", "summaryRequests"], ["WALLET_LP_OPEN_CONCURRENCY", "openConcurrency"]]) {
          Object.defineProperty(M.bg, pub, { get: () => ${mod}.walletConfig[cfg], set: (v) => { ${mod}.walletConfig[cfg] = v; }, configurable: true, enumerable: true });
        }`);
      }
    } else if (file.startsWith("src/quickfill/")) {
      lines.push(`Object.assign(M.qf, ${mod});`);
      if (file === "src/quickfill/store.js") lines.push(`M.qf.store = ${mod}.qfStore;`);
    } else if (file === "src/scan/controller.js") {
      lines.push(`Object.assign(M, ${mod});`);
      lines.push(`for (const hook of ["renderPoolsView", "renderNoPools", "setStatus", "startAutoPoll"]) {
        Object.defineProperty(M, hook, { get: () => ${mod}.scanHooks[hook], set: (v) => { ${mod}.scanHooks[hook] = v; }, configurable: true, enumerable: true });
      }`);
    } else {
      lines.push(`Object.assign(M, ${mod});`);
    }
  });

  const built = esbuild.buildSync({
    stdin: { contents: lines.join("\n"), resolveDir: ROOT, loader: "js" },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["chrome120", "firefox121"],
    write: false,
  });
  const code = built.outputFiles[0].text;
  bundleCache.set(key, code);
  return code;
}

// `globals` adds or replaces sandbox globals (e.g. a fake `document` or `setTimeout`)
export function loadMetAgent(files, { url = "https://example.com/", extApi = null, globals = {} } = {}) {
  const noop = () => {};
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: noop, removeEventListener: noop,
    URL, URLSearchParams, AbortController, Promise, TextEncoder, TextDecoder,
    atob, btoa, performance, crypto: globalThis.crypto,
    ...globals,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.location = new URL(url);
  if (extApi) sandbox.chrome = extApi;
  vm.createContext(sandbox);
  const all = files.includes(PROTOCOL) ? files : [PROTOCOL, ...files];
  vm.runInContext(bundleModules(all), sandbox, { filename: all.join("+") });
  return sandbox.MetAgent;
}

// Loads the background's scripts (src/shared + src/bg) like the service worker does: `self` is the
// global, there is no window. `fetch` and `extApi` (the chrome.* API) are fakes from the test;
// `now` replaces Date.now, so a test can move past cache lifetimes without waiting. `globals` adds
// sandbox globals (e.g. a fake WebSocket).
// `router` also runs src/background.js, which registers its listeners on extApi.
export function loadBackground({ fetch = null, extApi = null, now = null, router = false, globals = {} } = {}) {
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, AbortController, Promise, TextEncoder, TextDecoder,
    atob, btoa, performance, crypto: globalThis.crypto, fetch,
    ...globals,
  };
  sandbox.self = sandbox;
  if (extApi) sandbox.chrome = extApi;
  vm.createContext(sandbox);
  if (now) vm.runInContext("Date", sandbox).now = now;
  vm.runInContext(bundleModules(BACKGROUND, { includeRouter: router }), sandbox, {
    filename: router ? "background+router" : "background",
  });
  return sandbox.MetAgent;
}

// Fake chrome.storage.local in promise form (answers after a random few ms) with storage.onChanged.
// Passing a callback throws: the pages use the promise form only (extStorage).
export function fakeStorage(initial = {}) {
  const data = { ...initial };
  const listeners = [];
  const later = (fn) => new Promise((resolve) => setTimeout(() => resolve(fn()), Math.random() * 5));
  const noCallback = (cb) => { if (cb !== undefined) throw new TypeError("storage.local: use the promise form, not a callback"); };
  const write = (changes) => listeners.forEach((fn) => fn(changes, "local"));
  return {
    data,
    storage: {
      local: {
        get(keys, cb) {
          noCallback(cb);
          return later(() => Object.fromEntries([].concat(keys).filter((k) => k in data).map((k) => [k, structuredClone(data[k])])));
        },
        set(obj, cb) {
          noCallback(cb);
          return later(() => {
            const changes = {};
            for (const [k, v] of Object.entries(obj)) changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
            Object.assign(data, structuredClone(obj));
            write(changes);
          });
        },
        remove(keys, cb) {
          noCallback(cb);
          return later(() => {
            const changes = {};
            for (const k of [].concat(keys)) if (k in data) { changes[k] = { oldValue: data[k] }; delete data[k]; }
            if (Object.keys(changes).length) write(changes);
          });
        },
      },
      onChanged: {
        addListener: (fn) => listeners.push(fn),
        removeListener: (fn) => {
          const i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        },
        _listeners: listeners,
      },
    },
  };
}

export const CORE = [
  "src/shared/pools.js", "src/shared/solana.js", "src/shared/rugcheck.js",
  "src/shared/hotkey.js", "src/shared/store.js", "src/config.js", "src/state.js",
  "src/formatters.js", "src/url.js", "src/scan/payload.js", "src/filter/apply.js",
];

// A Quick Fill-only backup file (the older format the importer still reads)
export function quickFillBackup(qf, settings) {
  return JSON.stringify({ format: qf.EXPORT_FORMAT, ...settings, version: qf.SETTINGS_VERSION }, null, 2);
}
