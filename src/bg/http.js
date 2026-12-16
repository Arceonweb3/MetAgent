// Background network requests, per-host 429 cooldowns & hedged Solana RPCs (never logs URLs/headers: tokens!)
import { extApi } from "../shared/protocol.js";

export const TIMEOUTS = Object.freeze({
  coingecko: 2500,
  dexscreener: 6000,
  pairRecheck: 5000,
  meteoraSearch: 3000,
  poolDetail: 1500,
  alertPoolDetail: 2800,
  quickFillPool: 4000,
  walletLp: 8000,
  rpc: 3200,
  telegram: 10000,
  discoveryList: 5000,
  tokenLogos: 5000,
  discord: 10000,
});

const MAINNET_BETA_RPC = "https://api.mainnet-beta.solana.com";
const SOLANA_RPC_URLS = ["https://solana-rpc.publicnode.com", MAINNET_BETA_RPC];

// Strip extension Origin on mainnet-beta requests so cold starts don't 403 on older tx lookups
const RPC_ORIGIN_RULE_ID = 1;
/** @type {Promise<boolean>} */
let rpcOriginReady = Promise.resolve(false);

export function dropRpcOrigin() {
  const run = async () => {
    const dnr = extApi?.declarativeNetRequest;
    if (typeof dnr?.updateSessionRules !== "function") return false;
    try {
      await dnr.updateSessionRules({
        removeRuleIds: [RPC_ORIGIN_RULE_ID],
        addRules: [{
          id: RPC_ORIGIN_RULE_ID,
          priority: 1,
          action: { type: "modifyHeaders", requestHeaders: [{ header: "origin", operation: "remove" }] },
          condition: { requestDomains: ["api.mainnet-beta.solana.com"], tabIds: [-1], resourceTypes: ["xmlhttprequest"] },
        }],
      });
      return true;
    } catch (e) {
      console.warn("[MetAgent Background] Could not add the RPC header rule:", e?.message || e);
      return false;
    }
  };
  rpcOriginReady = run();
  return rpcOriginReady;
}

const RPC_HEDGE_MS = 350;
const pausedUntil = new Map();
const hostOf = (url) => new URL(url).host;
const isPaused = (url) => (pausedUntil.get(hostOf(url)) || 0) > Date.now();
const rateLimits = new Map();

function resetAtOf(headers) {
  const reset = parseInt(headers?.get?.("X-RateLimit-Reset"), 10);
  if (!Number.isFinite(reset) || reset < 0) return null;
  if (reset > 1e12) return reset;
  return reset > 1e9 ? reset * 1000 : Date.now() + reset * 1000;
}

function noteRateLimit(url, headers) {
  const remaining = parseInt(headers?.get?.("X-RateLimit-Remaining"), 10);
  const resetAt = resetAtOf(headers);
  if (Number.isFinite(remaining) && resetAt != null) rateLimits.set(hostOf(url), { remaining, resetAt });
}

export const pausedMs = (url) => Math.max(0, (pausedUntil.get(hostOf(url)) || 0) - Date.now());

export function rateRoom(url) {
  const r = rateLimits.get(hostOf(url));
  return !r || r.resetAt <= Date.now() ? null : { remaining: r.remaining, resetMs: r.resetAt - Date.now() };
}

export async function mapLimit(items, limit, fn) {
  const queue = [...items];
  const worker = async () => { while (queue.length) await fn(queue.shift()); };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}

/**
 * @param {string} url
 * @param {{ method?: string, body?: string | null, headers?: Record<string, string> | null, timeout: number, signal?: AbortSignal | null, pauseOn429?: boolean }} options
 */
export async function request(url, { method = "GET", body = null, headers = null, timeout, signal = null, pauseOn429 = true }) {
  if (signal?.aborted) {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }
  if (pauseOn429 && isPaused(url)) return { ok: false, status: 0, json: undefined, paused: true };
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeout);
  signal?.addEventListener("abort", abort);
  try {
    const res = await fetch(url, {
      method,
      headers: body != null || headers ? { ...(body != null ? { "Content-Type": "application/json" } : {}), ...(headers || {}) } : undefined,
      body,
      signal: controller.signal,
    });
    noteRateLimit(url, res.headers);
    if (res.status === 429 && pauseOn429) {
      const retryAfter = parseInt(res.headers?.get?.("Retry-After") || "", 10);
      const resetAt = resetAtOf(res.headers);
      const ms = retryAfter > 0 ? Math.min(120_000, retryAfter * 1000)
        : resetAt != null ? Math.min(60000, Math.max(1000, resetAt - Date.now())) : 30000;
      pausedUntil.set(hostOf(url), Date.now() + ms);
      console.warn(`[MetAgent Background] Rate limited by ${hostOf(url)}, pausing requests`);
    }
    let json;
    try { json = await res.json(); }
    catch (err) {
      if (controller.signal.aborted) throw err;
      json = undefined;
    }
    return { ok: res.ok, status: res.status, json };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/** @param {string} url @param {{ timeout?: number, meta?: { failed?: boolean } | null, signal?: AbortSignal | null }} [options] */
export async function fetchJson(url, { timeout = 8000, meta = null, signal = null } = {}) {
  /** @type {{ ok: boolean, status: number, json: any, paused?: boolean } | null} */
  let res = null;
  try { res = await request(url, { timeout, signal }); } catch {}
  if (signal?.aborted) return null;
  if (res?.ok && res.json !== undefined) return res.json;
  if (meta && (!res || res.paused || res.ok || res.status !== 404)) meta.failed = true;
  return null;
}

/** @param {string} url @param {any} payload @param {{ timeout?: number, headers?: Record<string, string> | null }} [options] */
export function postJsonResponse(url, payload, { timeout = 8000, headers = null } = {}) {
  return request(url, { method: "POST", body: JSON.stringify(payload), headers, timeout, pauseOn429: false });
}

/** @param {string} url @param {any} payload @param {{ timeout?: number, headers?: Record<string, string> | null }} [opts] */
export const postJson = (url, payload, opts) => postJsonResponse(url, payload, opts).then((r) => r.json ?? null);

export function hedgedFirst(starters, hedgeMs) {
  return new Promise((resolve) => {
    const controllers = [];
    let next = 0, running = 0, done = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let hedgeTimer = null;

    const finish = (value) => {
      if (done) return;
      done = true;
      if (hedgeTimer != null) clearTimeout(hedgeTimer);
      for (const c of controllers) c.abort();
      resolve(value);
    };

    const startNext = () => {
      if (hedgeTimer != null) clearTimeout(hedgeTimer);
      if (done || next >= starters.length) {
        if (!done && running === 0) finish(null);
        return;
      }
      const starter = starters[next++];
      const controller = new AbortController();
      controllers.push(controller);
      running++;
      Promise.resolve().then(() => starter(controller.signal)).catch(() => null).then((value) => {
        running--;
        if (value != null) finish(value);
        else startNext();
      });
      if (next < starters.length) hedgeTimer = setTimeout(startNext, hedgeMs);
    };
    startNext();
  });
}

const RPC_REQUEST_ERRORS = new Set([-32600, -32602, -32015]);
const REFUSED = Object.freeze({});
const RPC_403_PAUSE_MS = 60_000;

function rpcCall(method, params, pick, { preferMainnet = false, mainnetOnly = false } = {}) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const ordered = mainnetOnly ? [MAINNET_BETA_RPC] : preferMainnet ? [MAINNET_BETA_RPC, SOLANA_RPC_URLS[0]] : SOLANA_RPC_URLS;
  const starters = ordered.filter((url) => !isPaused(url)).map((url) => async (signal) => {
    if (url === MAINNET_BETA_RPC) await rpcOriginReady;
    if (signal?.aborted) return null;
    const res = await request(url, { method: "POST", body, timeout: TIMEOUTS.rpc, signal });
    if (res.status === 403 && !RPC_REQUEST_ERRORS.has(res.json?.error?.code)) pausedUntil.set(hostOf(url), Date.now() + RPC_403_PAUSE_MS);
    if (!res.ok) {
      if (RPC_REQUEST_ERRORS.has(res.json?.error?.code)) {
        console.warn(`[MetAgent Background] RPC refused ${method}: ${res.json.error.code}`);
        return REFUSED;
      }
      return null;
    }
    if (RPC_REQUEST_ERRORS.has(res.json?.error?.code)) {
      console.warn(`[MetAgent Background] RPC refused ${method}: ${res.json.error.code}`);
      return REFUSED;
    }
    return pick(res.json?.result);
  });
  const hedgeMs = preferMainnet || mainnetOnly ? TIMEOUTS.rpc : RPC_HEDGE_MS;
  return hedgedFirst(starters, hedgeMs).then((value) => (value === REFUSED ? null : value));
}

export const httpHooks = {
  rpc: (method, params) => rpcCall(method, params, (r) => (r && typeof r === "object" && "value" in r ? { value: r.value } : null)),
};

export const rpc = (method, params) => httpHooks.rpc(method, params);

/** @param {string} method @param {any[]} params @param {{ preferMainnet?: boolean, mainnetOnly?: boolean }} [opts] */
export const rpcResult = (method, params, opts = undefined) =>
  rpcCall(method, params, (r) => (r && typeof r === "object" ? r : null), opts);
