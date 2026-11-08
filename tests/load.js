// Loads the extension's content scripts into an isolated sandbox that mimics
// the browser globals they use, and returns the shared MetAgent namespace.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const PROTOCOL = "src/shared/protocol.js";

function loadMetAgent(files, { url = "https://example.com/", extApi = null } = {}) {
  const sandbox = { console, setTimeout, clearTimeout, URL, URLSearchParams, AbortController, Promise, TextEncoder, crypto: globalThis.crypto };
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

// Fake chrome.storage.local with async callbacks, like the real API
function fakeStorage(initial = {}) {
  const data = { ...initial };
  const later = (fn) => setTimeout(fn, Math.random() * 5);
  return {
    data,
    storage: {
      local: {
        get(keys, cb) {
          later(() => cb(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]))));
        },
        set(obj, cb) {
          later(() => { Object.assign(data, structuredClone(obj)); if (cb) cb(); });
        },
      },
    },
  };
}

const CORE = ["src/shared/pools.js", "src/shared/rugcheck.js", "src/shared/hotkey.js", "src/config.js", "src/state.js", "src/formatters.js", "src/api.js"];

// A Quick Fill-only backup file (the older format the importer still reads)
function quickFillBackup(qf, settings) {
  return JSON.stringify({ format: qf.EXPORT_FORMAT, ...settings, version: qf.SETTINGS_VERSION }, null, 2);
}

module.exports = { loadMetAgent, fakeStorage, quickFillBackup, CORE };
