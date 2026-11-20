// Loads the extension's content scripts into an isolated sandbox that mimics
// the browser globals they use, and returns the shared MetAgent namespace.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const PROTOCOL = "src/shared/protocol.js";
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
// The background's scripts in load order, without background.js (it only registers browser listeners)
const BACKGROUND = manifest.background.scripts.filter((f) => f !== manifest.background.service_worker);

// `globals` adds or replaces sandbox globals (e.g. a fake `document` or `setTimeout`)
function loadMetAgent(files, { url = "https://example.com/", extApi = null, globals = {} } = {}) {
  const sandbox = { console, setTimeout, clearTimeout, URL, URLSearchParams, AbortController, Promise, TextEncoder, crypto: globalThis.crypto, ...globals };
  sandbox.window = sandbox;
  sandbox.location = new URL(url);
  if (extApi) sandbox.chrome = extApi;
  vm.createContext(sandbox);
  // Every manifest entry loads the protocol (message names, storage keys) first
  const all = files.includes(PROTOCOL) ? files : [PROTOCOL, ...files];
  for (const file of all) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), sandbox, { filename: file });
  }
  return sandbox.MetAgent;
}

// Loads the background's scripts (src/shared + src/bg) like the service worker does: `self` is the
// global, there is no window. `fetch` and `extApi` (the chrome.* API) are fakes from the test;
// `now` replaces Date.now, so a test can move past cache lifetimes without waiting. `globals` adds
// sandbox globals (e.g. a fake WebSocket).
// `router` also runs background.js, which registers its listeners on extApi.
function loadBackground({ fetch = null, extApi = null, now = null, router = false, globals = {} } = {}) {
  const sandbox = { console, setTimeout, clearTimeout, URL, URLSearchParams, AbortController, Promise, TextEncoder, crypto: globalThis.crypto, fetch, ...globals };
  sandbox.self = sandbox;
  if (extApi) sandbox.chrome = extApi;
  vm.createContext(sandbox);
  if (now) vm.runInContext("Date", sandbox).now = now;
  for (const file of router ? [...BACKGROUND, manifest.background.service_worker] : BACKGROUND) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), sandbox, { filename: file });
  }
  return sandbox.MetAgent;
}

// Fake chrome.storage.local in promise form (answers after a random few ms) with storage.onChanged.
// Passing a callback throws: the pages use the promise form only (MetAgent.extStorage).
function fakeStorage(initial = {}) {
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
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
  };
}

const CORE = ["src/shared/pools.js", "src/shared/solana.js", "src/shared/rugcheck.js", "src/shared/hotkey.js", "src/shared/store.js", "src/config.js", "src/state.js", "src/formatters.js", "src/url.js", "src/scan/payload.js", "src/filter/apply.js"];

// A Quick Fill-only backup file (the older format the importer still reads)
function quickFillBackup(qf, settings) {
  return JSON.stringify({ format: qf.EXPORT_FORMAT, ...settings, version: qf.SETTINGS_VERSION }, null, 2);
}

module.exports = { loadMetAgent, loadBackground, fakeStorage, quickFillBackup, CORE };
