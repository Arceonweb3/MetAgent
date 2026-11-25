/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: network requests, Solana & EVM JSON-RPC
   Every request the background makes goes through request():
   one timeout style (it covers reading the answer too), and a host
   that answers HTTP 429 (rate limited) is paused for its
   Retry-After, else until its X-RateLimit-Reset, else 30s. The
   X-RateLimit headers of every answer are kept (rateRoom), so
   bulk work can slow down before a host says 429. Content scripts
   never fetch: they ask the background (see src/background.js).
   Like every src/bg/ file, it registers no browser listeners.
   ────────────────────────────────────────────────────────────── */

import { extApi } from "../shared/protocol.js";
import { CHAINS, EVM_CHAIN_SLUGS, getChain } from "../shared/chains.js";
import { encodeAggregate3, decodeAggregate3 } from "../shared/evm.js";

// Request timeouts in ms. The slowest scan they add up to must stay under the widget's
// SCAN_REPLY_TIMEOUT_MS (src/shared/protocol.js; checked in tests/background.test.js).
export const TIMEOUTS = Object.freeze({
  dexscreener: 6000,     // token and pair lookups
  pairRecheck: 5000,     // the pair lookup for a "mint" that turned out to have no pools
  meteoraSearch: 3000,   // Meteora pools?query=<mint>
  poolDetail: 1500,      // one pool's details during a scan: a slow pool keeps its estimate
  alertPoolDetail: 2800, // a pool's bin step / base fee for a Telegram alert
  quickFillPool: 4000,   // a pool's tokens for Quick Fill
  walletLp: 8000,        // one wallet-history request (src/bg/wallet.js)
  rpc: 3200,             // one Solana RPC endpoint
  evmRpc: 3500,          // one EVM RPC endpoint
  goplus: 4500,          // GoPlus EVM security API
  telegram: 10000,
  discord: 10000,        // each Discord REST call; the one-time Gateway login has its own (src/bg/discord.js)
});

// Public Solana RPCs: PublicNode allows extension origins directly but keeps only a few days of
// transactions; mainnet-beta keeps the full history and is the fallback
const MAINNET_BETA_RPC = "https://api.mainnet-beta.solana.com";
const SOLANA_RPC_URLS = [
  "https://solana-rpc.publicnode.com",
  MAINNET_BETA_RPC,
];

// Public RPCs (Solana mainnet-beta and several EVM RPCs) reject or 403 requests whose Origin
// header names an extension (chrome-extension://, moz-extension://). This session rule removes
// that header from the extension's own background requests (tabIds -1: never a website's requests).
const RPC_ORIGIN_RULE_ID = 1;
const RPC_ORIGIN_STRIP_DOMAINS = Object.freeze([
  "api.mainnet-beta.solana.com",
  ...new Set(EVM_CHAIN_SLUGS.flatMap((slug) => CHAINS[slug].rpcs.map((u) => new URL(u).hostname))),
]);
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
          condition: { requestDomains: [...RPC_ORIGIN_STRIP_DOMAINS], tabIds: [-1], resourceTypes: ["xmlhttprequest"] },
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

// PublicNode usually answers in ~60ms; mainnet-beta is only asked too if it hasn't after this long
const RPC_HEDGE_MS = 350;
const EVM_RPC_HEDGE_MS = 400;

// Host -> time (ms) before which it isn't asked again, after an HTTP 429
const pausedUntil = new Map();
const hostOf = (url) => new URL(url).host;
const isPaused = (url) => (pausedUntil.get(hostOf(url)) || 0) > Date.now();
// Host -> { remaining, resetAt } from the last answer's X-RateLimit-* headers (Meteora's data APIs:
// 300 requests per 10s window per host, the reset as unix seconds; checked live 20 Nov 2026)
const rateLimits = new Map();

// X-RateLimit-Reset as a time in ms: unix seconds, or seconds from now when it's small; null if absent
function resetAtOf(headers) {
  const reset = parseInt(headers?.get?.("X-RateLimit-Reset"), 10);
  if (!Number.isFinite(reset) || reset < 0) return null;
  return reset > 1e9 ? reset * 1000 : Date.now() + reset * 1000;
}

function noteRateLimit(url, headers) {
  const remaining = parseInt(headers?.get?.("X-RateLimit-Remaining"), 10);
  const resetAt = resetAtOf(headers);
  if (Number.isFinite(remaining) && resetAt != null) rateLimits.set(hostOf(url), { remaining, resetAt });
}

// ms before the host may be asked again after a 429 (0: not paused)
export const pausedMs = (url) => Math.max(0, (pausedUntil.get(hostOf(url)) || 0) - Date.now());

// { remaining, resetMs }: requests the host still allows in its current window, and ms until the
// window resets. null when the host sent no X-RateLimit headers or that window is over.
export function rateRoom(url) {
  const r = rateLimits.get(hostOf(url));
  if (!r || r.resetAt <= Date.now()) return null;
  return { remaining: r.remaining, resetMs: r.resetAt - Date.now() };
}

// Runs `fn(item)` over `items` with at most `limit` in flight at once
export async function mapLimit(items, limit, fn) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await fn(queue.shift());
  };
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}

/**
 * fetch() with a timeout; `signal` (optional) aborts it from outside. Resolves
 * { ok, status, json, paused? } (json is undefined when the answer wasn't JSON). Rejects on
 * timeout or network error. Never logs the URL or the headers: a Telegram URL and a
 * Discord Authorization header hold a bot token.
 * @param {string} url
 * @param {{ method?: string, body?: string | null, headers?: Record<string, string> | null, timeout: number, signal?: AbortSignal | null, pauseOn429?: boolean }} options
 */
async function request(url, { method = "GET", body = null, headers = null, timeout, signal = null, pauseOn429 = true }) {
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
      // Retry-After (capped at 120s), else the window's reset (1–60s from now), else 30s
      const ms = retryAfter > 0 ? Math.min(120_000, retryAfter * 1000)
        : resetAt != null ? Math.min(60000, Math.max(1000, resetAt - Date.now())) : 30000;
      pausedUntil.set(hostOf(url), Date.now() + ms);
      console.warn(`[MetAgent Background] Rate limited by ${hostOf(url)}, pausing requests`);
    }
    let json;
    try {
      json = await res.json();
    } catch {
      json = undefined; // not JSON, or the timeout hit while reading it
    }
    return { ok: res.ok, status: res.status, json };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/**
 * GETs a JSON API. Resolves the parsed answer, or null when there is none.
 * `meta.failed` (optional) is set when the request failed for a reason other than "not found"
 * (timeout, network error, paused host, any non-404 error status, unreadable answer), so a
 * caller can tell "this doesn't exist" from "we don't know".
 * @param {string} url
 * @param {{ timeout?: number, meta?: { failed?: boolean } | null }} [options]
 */
export async function fetchJson(url, { timeout = 8000, meta = null } = {}) {
  /** @type {{ ok: boolean, status: number, json: any, paused?: boolean } | null} */
  let res = null;
  try {
    res = await request(url, { timeout });
  } catch {
    // timeout or network error
  }
  if (res?.ok && res.json !== undefined) return res.json;
  if (meta && (!res || res.paused || res.ok || res.status !== 404)) meta.failed = true;
  return null;
}

/**
 * POSTs JSON and resolves the JSON answer, also for an error status (Telegram explains errors
 * in it), or null when it wasn't JSON. Rejects on timeout or network error. Doesn't pause the
 * host on 429: the caller reads the answer's own retry time.
 * @param {string} url
 * @param {any} payload
 * @param {{ timeout?: number, headers?: Record<string, string> | null }} [options]
 */
export async function postJson(url, payload, { timeout = 8000, headers = null } = {}) {
  const res = await request(url, { method: "POST", body: JSON.stringify(payload), headers, timeout, pauseOn429: false });
  return res.json ?? null;
}

/**
 * Like postJson, but resolves { ok, status, json } (Discord answers some errors without a flag in the JSON)
 * @param {string} url
 * @param {any} payload
 * @param {{ timeout?: number, headers?: Record<string, string> | null }} [options]
 */
export function postJsonResponse(url, payload, { timeout = 8000, headers = null } = {}) {
  return request(url, { method: "POST", body: JSON.stringify(payload), headers, timeout, pauseOn429: false });
}

/**
 * Hedged request: runs `starters[0]`, and starts the next one if no result arrived within
 * `hedgeMs` (or right away when the current one fails). Resolves with the first non-null
 * result, or null when all fail. Each starter gets an AbortSignal; the losers are aborted.
 */
export function hedgedFirst(starters, hedgeMs) {
  return new Promise((resolve) => {
    const controllers = [];
    let next = 0;
    let running = 0;
    let done = false;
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
      Promise.resolve()
        .then(() => starter(controller.signal))
        .catch(() => null)
        .then((value) => {
          running--;
          if (value != null) finish(value);
          else startNext();
        });
      if (next < starters.length) hedgeTimer = setTimeout(startNext, hedgeMs);
    };

    startNext();
  });
}

// JSON-RPC errors about the request itself (invalid request, invalid params, unsupported transaction
// version): on Solana every node gives the same answer, so the backup RPC isn't asked. Other errors
// (rate limit, a slot or history this node doesn't have) may differ per node and go to the backup.
const RPC_REQUEST_ERRORS = new Set([-32600, -32602, -32015]);
const EVM_RPC_LOG_ERRORS = new Set([-32600, -32602]);
const REFUSED = Object.freeze({}); // "final, no result" for hedgedFirst, which moves on after null
// A public RPC that answers 403 (some refuse extension origins) is left alone for this long
const RPC_403_PAUSE_MS = 60_000;

function rpcCall(method, params, pick) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const starters = SOLANA_RPC_URLS
    .filter((url) => !isPaused(url))
    .map((url) => async (signal) => {
      // Wait for the Origin-stripping session rule before calling mainnet-beta so cold starts don't hit 403
      if (url === MAINNET_BETA_RPC) await rpcOriginReady;
      const res = await request(url, { method: "POST", body, timeout: TIMEOUTS.rpc, signal });
      if (res.status === 403) pausedUntil.set(hostOf(url), Date.now() + RPC_403_PAUSE_MS);
      if (!res.ok) return null;
      if (RPC_REQUEST_ERRORS.has(res.json?.error?.code)) {
        console.warn(`[MetAgent Background] RPC refused ${method}: ${res.json.error.code}`);
        return REFUSED;
      }
      return pick(res.json?.result);
    });
  return hedgedFirst(starters, RPC_HEDGE_MS).then((value) => (value === REFUSED ? null : value));
}

function rpcImpl(method, params) {
  return rpcCall(method, params, (result) =>
    (result && typeof result === "object" && "value" in result ? { value: result.value } : null));
}

/**
 * @param {string} chainSlug
 * @param {string} method
 * @param {any[]} params
 * @param {{ rpcs?: readonly string[] | null }} [opts]
 */
function evmRpcImpl(chainSlug, method, params, { rpcs = null } = {}) {
  const chain = getChain(chainSlug);
  if (!chain || chain.kind !== "evm" || !chain.rpcs.length) return Promise.resolve(null);
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  // `rpcs` reorders/limits the endpoints for one method (eth_getLogs block-range limits differ
  // wildly per provider). Only the chain's own registered RPCs are allowed, so host_permissions
  // and the Origin-stripping rules always still cover the request.
  const urls = Array.isArray(rpcs) && rpcs.length
    ? rpcs.filter((url) => chain.rpcs.includes(url))
    : chain.rpcs;
  const starters = (urls.length ? urls : chain.rpcs)
    .filter((url) => !isPaused(url))
    .map((url) => async (signal) => {
      // Wait for the Origin-stripping session rule before calling public EVM RPCs so cold starts don't hit 403
      await rpcOriginReady;
      const res = await request(url, { method: "POST", body, timeout: TIMEOUTS.evmRpc, signal });
      if (res.status === 403) pausedUntil.set(hostOf(url), Date.now() + RPC_403_PAUSE_MS);
      if (!res.ok) return null;
      if (EVM_RPC_LOG_ERRORS.has(res.json?.error?.code)) {
        console.warn(`[MetAgent Background] EVM RPC refused ${method}: ${res.json.error.code}`);
        // Return null (not REFUSED): EVM providers have differing block-range limits and a fallback RPC may succeed
        return null;
      }
      if (res.json?.error) return null;
      return res.json?.result ?? null;
    });
  if (!starters.length) return Promise.resolve(null);
  return hedgedFirst(starters, EVM_RPC_HEDGE_MS);
}

// Replaceable in tests (tests/bins.test.js)
export const httpHooks = { rpc: rpcImpl, evmRpc: evmRpcImpl };

/**
 * Calls a Solana JSON-RPC method on the public RPCs. Resolves { value } (value null = no such
 * account, which is still an answer), or null when every endpoint failed. The second endpoint
 * only starts if the first is slow or fails, so a fast RPC costs one request.
 */
export function rpc(method, params) {
  return httpHooks.rpc(method, params);
}

/**
 * Like rpc for methods whose result isn't { value } (getTransaction): resolves the result
 * object, or null when every endpoint failed or the node doesn't have it.
 */
export function rpcResult(method, params) {
  return rpcCall(method, params, (result) => (result && typeof result === "object" ? result : null));
}

/**
 * Calls an EVM JSON-RPC method on the chain's public RPCs (hedged). Resolves the JSON-RPC
 * `result`, or null when every endpoint failed. `opts.rpcs` narrows/reorders the endpoints for
 * this one call (used for `eth_getLogs`, whose block-range limits differ per provider); only the
 * chain's own registered RPCs are ever used.
 * @param {string} chainSlug
 * @param {string} method
 * @param {any[]} params
 * @param {{ rpcs?: readonly string[] | null }} [opts]
 */
export function evmRpc(chainSlug, method, params, opts) {
  return httpHooks.evmRpc(chainSlug, method, params, opts);
}

/**
 * Executes a single read-only EVM `eth_call` at `"latest"`.
 * @param {string} chainSlug
 * @param {string} to
 * @param {string} data
 */
export function evmCall(chainSlug, to, data) {
  return evmRpc(chainSlug, "eth_call", [{ to, data }, "latest"]);
}

/**
 * Batches multiple `eth_call` queries into a single Multicall3 `aggregate3` RPC call.
 * Resolves an array of `{ success, returnData }`, or null when the RPC failed.
 * @param {string} chainSlug
 * @param {Array<{ target: string, allowFailure?: boolean, callData: string }>} calls
 */
export async function evmMulticall(chainSlug, calls) {
  if (!Array.isArray(calls) || calls.length === 0) return [];
  const chain = getChain(chainSlug);
  const mc = chain?.contracts && "multicall3" in chain.contracts ? chain.contracts.multicall3 : null;
  if (!mc) return null;
  const data = encodeAggregate3(calls);
  const hex = await evmCall(chainSlug, mc, data);
  if (typeof hex !== "string") return null;
  return decodeAggregate3(hex);
}
