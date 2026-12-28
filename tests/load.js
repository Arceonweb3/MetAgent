import esbuild from "esbuild";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROTOCOL = "src/shared/protocol.js";

const BACKGROUND = [
  "src/shared/protocol.js", "src/shared/pools.js", "src/shared/solana.js", "src/shared/rugcheck.js",
  "src/bg/http.js", "src/bg/cache.js", "src/bg/tabs.js", "src/bg/misc.js", "src/bg/parse.js", "src/bg/newpools.js", "src/bg/token-data.js",
  "src/bg/pools/enrich.js", "src/bg/pools.js", "src/bg/discord.js", "src/bg/alerts.js",
  "src/bg/wallet.js", "src/bg/strategy.js", "src/bg/bins.js",
  "src/bg/stats.js", "src/bg/account.js",
];

const bundleCache = new Map();

function bundleModules(files, { includeRouter = false } = {}) {
  const unique = [...new Set(files)];
  const key = `${includeRouter ? "R|" : ""}${unique.join("|")}`;
  const cached = bundleCache.get(key);
  if (cached) return cached;

  const lines = includeRouter ? [`import "./src/background.js";`] : [];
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
      } else if (file === "src/bg/discord.js") {
        lines.push(`Object.defineProperty(M.bg, "discordGatewayLogin", { get: () => ${mod}.discordHooks.gatewayLogin, set: (v) => { ${mod}.discordHooks.gatewayLogin = v; }, configurable: true, enumerable: true });`);
      } else if (file === "src/bg/wallet.js" && !includeRouter) {
        lines.push(`for (const [pub, cfg] of [["WALLET_LP_SCAN_PAGES", "scanPages"], ["WALLET_LP_REQUESTS_PER_REPLY", "requestsPerReply"], ["WALLET_LP_SUMMARY_REQUESTS", "summaryRequests"], ["WALLET_LP_OPEN_CONCURRENCY", "openConcurrency"]]) Object.defineProperty(M.bg, pub, { get: () => ${mod}.walletConfig[cfg], set: (v) => { ${mod}.walletConfig[cfg] = v; }, configurable: true, enumerable: true });`);
      }
    } else if (file.startsWith("src/quickfill/")) {
      lines.push(`Object.assign(M.qf, ${mod});`);
      if (file === "src/quickfill/defaults.js") lines.push(`M.qf.store = ${mod}.qfStore;`);
    } else if (file === "src/scan/controller.js") {
      lines.push(`Object.assign(M, ${mod});`);
      lines.push(`for (const h of ["renderPoolsView", "renderNoPools", "setStatus", "startAutoPoll"]) Object.defineProperty(M, h, { get: () => ${mod}.scanHooks[h], set: (v) => { ${mod}.scanHooks[h] = v; }, configurable: true, enumerable: true });`);
    } else {
      lines.push(`Object.assign(M, ${mod});`);
    }
  });

  const code = esbuild.buildSync({
    stdin: { contents: lines.join("\n"), resolveDir: ROOT, loader: "js" },
    bundle: true, format: "iife", platform: "browser", target: ["chrome120", "firefox140"], write: false,
  }).outputFiles[0].text;
  bundleCache.set(key, code);
  return code;
}

export function loadMetAgent(files, { url = "https://example.com/", extApi = null, globals = {} } = {}) {
  const noop = () => {};
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: noop, removeEventListener: noop,
    URL, URLSearchParams, AbortController, Promise, TextEncoder, TextDecoder,
    atob, btoa, performance, crypto: globalThis.crypto, structuredClone,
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

export function loadBackground({ fetch = null, extApi = null, now = null, router = false, globals = {} } = {}) {
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    URL, URLSearchParams, AbortController, Promise, TextEncoder, TextDecoder,
    atob, btoa, performance, crypto: globalThis.crypto, structuredClone, fetch,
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
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
  };
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const plain = (v) => JSON.parse(JSON.stringify(v));

export const CORE = [
  "src/shared/pools.js", "src/shared/solana.js", "src/shared/rugcheck.js",
  "src/shared/hotkey.js", "src/shared/store.js", "src/config.js", "src/state.js",
  "src/formatters.js", "src/url.js", "src/scan/payload.js", "src/filter/apply.js",
];
