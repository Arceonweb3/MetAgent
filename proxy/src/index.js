// MetAgent CoinGecko proxy (Cloudflare Worker).
// Holds the CoinGecko API key, forwards only allowlisted routes, caches answers and rate-limits callers.
// The key never leaves this worker: it is not logged, not echoed in errors and not sent to the client.

import { matchRoute, BadRequest } from "./routes.js";

const UPSTREAM_BASE = "https://pro-api.coingecko.com/api/v3";
// Jupiter Tokens API (route token-logos). Keyless; with JUP_API_KEY set, the keyed host is used.
const JUPITER_BASE = "https://lite-api.jup.ag";
const JUPITER_KEYED_BASE = "https://api.jup.ag";
// Only icons on Jupiter's own image host are passed on (measured 11 Dec 2026: 231 of 240 working icons)
const LOGO_HOST = "static.datapi.jup.ag";
const UPSTREAM_TIMEOUT_MS = 10_000;
const MEMORY_CACHE_MAX = 500;
const NOT_FOUND_TTL = 30;
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Per-isolate memory cache and in-flight requests. Isolates are short-lived, so this is a best-effort first layer.
/** @type {Map<string, { expires: number, status: number, body: string }>} */
const memory = new Map();
/** @type {Map<string, Promise<{ status: number, body: string, retryAfter?: string }>>} */
const inFlight = new Map();

export function resetForTests() {
  memory.clear();
  inFlight.clear();
}

/**
 * Origin allowlist from ALLOWED_ORIGINS (comma-separated). An entry ending in "*" matches as a prefix.
 * No Origin at all: Chrome's extension service worker sends none for hosts in its host_permissions,
 * so such a request is let through when it carries a valid install id. A web page can't do the same:
 * the install id is a custom header, which makes the browser send a CORS preflight with the page's
 * Origin. Scripts outside a browser can send any header (including a fake Origin) either way; the
 * per-install and per-IP rate limits, not this check, are what bound them.
 * @param {string | null} origin
 * @param {Record<string, any>} env
 * @param {string} [installId]
 */
export function isAllowedOrigin(origin, env, installId = "") {
  if (!origin) return INSTALL_ID.test(installId) || env.ALLOW_NO_ORIGIN === "true";
  const entries = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return entries.some((e) => (e.endsWith("*") ? origin.startsWith(e.slice(0, -1)) : origin === e));
}

function baseHeaders(origin) {
  const h = new Headers({
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    vary: "Origin",
  });
  if (origin) h.set("access-control-allow-origin", origin);
  return h;
}

/**
 * Times the steps of one request for the Server-Timing header (durations only: no addresses, no key).
 * Example: "rl;dur=3, mem;dur=0, edge;dur=41, total;dur=45". Shown in curl -D - and browser devtools.
 */
function stepTimer() {
  const started = Date.now();
  /** @type {string[]} */
  const steps = [];
  return {
    /** @template T @param {string} name @param {() => Promise<T> | T} fn @returns {Promise<T>} */
    async time(name, fn) {
      const t = Date.now();
      try {
        return await fn();
      } finally {
        steps.push(`${name};dur=${Date.now() - t}`);
      }
    },
    header: () => [...steps, `total;dur=${Date.now() - started}`].join(", "),
  };
}

function json(status, data, origin, extra = {}) {
  const h = baseHeaders(origin);
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(typeof data === "string" ? data : JSON.stringify(data), { status, headers: h });
}

const errorBody = (code, message) => ({ error: code, message });

function rememberInMemory(key, entry) {
  if (memory.size >= MEMORY_CACHE_MAX) memory.delete(memory.keys().next().value); // drop the oldest
  memory.set(key, entry);
}

/** An icon URL as a logo we pass on: trimmed https on Jupiter's image host, else null. */
export function logoUrl(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  return u.protocol === "https:" && u.hostname === LOGO_HOST ? s : null;
}

/**
 * Jupiter's search answer (array of tokens) → `{ logos: { mint: url | null } }` with one key per asked
 * mint, or null when the answer is not a JSON array.
 * @param {string} body @param {string[]} mints
 */
export function logosBody(body, mints) {
  let list;
  try {
    list = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  /** @type {Record<string, string | null>} */
  const logos = Object.fromEntries(mints.map((m) => [m, null]));
  for (const t of list) {
    const id = t && typeof t === "object" ? t.id : null;
    if (typeof id === "string" && Object.hasOwn(logos, id) && logos[id] === null) logos[id] = logoUrl(t.icon);
  }
  return JSON.stringify({ logos });
}

/** Where a route's request goes, with which headers. The keys stay here. */
function upstreamRequest(route, env) {
  if (route.source === "jupiter") {
    const key = env.JUP_API_KEY ? String(env.JUP_API_KEY) : "";
    const headers = { accept: "application/json", "user-agent": "MetAgent-Proxy/1.0" };
    if (key) headers["x-api-key"] = key;
    return { url: (key ? JUPITER_KEYED_BASE : JUPITER_BASE) + route.upstream, headers, key };
  }
  const key = String(env.CG_API_KEY);
  return {
    url: UPSTREAM_BASE + route.upstream,
    headers: { accept: "application/json", "user-agent": "MetAgent-Proxy/1.0", "x-cg-pro-api-key": key },
    key,
  };
}

/** Calls the upstream once per cache key, even when several requests arrive at the same time. */
function fetchUpstream(route, env) {
  const existing = inFlight.get(route.upstream);
  if (existing) return existing;
  const started = Date.now();
  const p = (async () => {
    const { url, headers, key } = upstreamRequest(route, env);
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    let status = res.status;
    let body = res.ok ? await res.text() : "";
    if (route.source === "jupiter") {
      // Jupiter has no 404 for unknown tokens: any 2xx is reduced to the logos; a non-array body is an error
      const reduced = res.ok ? logosBody(body, route.mints) : null;
      if (res.ok) status = reduced === null ? 502 : 200;
      else if (status === 404) status = 502;
      body = reduced ?? "";
    }
    // Logs only: route name, status and, on failure, CoinGecko's error text with the key scrubbed out.
    // Never the key itself, never the upstream URL with its addresses. Nothing here goes to the client.
    const log = { event: "upstream", route: route.name, status: res.status, ms: Date.now() - started };
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      log.detail = key ? detail.split(key).join("[key]") : detail;
      if (route.source !== "jupiter") log.keyFormatOk = /^CG-[A-Za-z0-9]{20,40}$/.test(key); // true/false only: catches stray spaces or quotes
    }
    if (route.source === "jupiter") delete log.detail; // its error text may echo the asked mints
    console.log(JSON.stringify(log));
    return { status, body, retryAfter: res.headers.get("retry-after") || undefined };
  })().finally(() => inFlight.delete(route.upstream));
  inFlight.set(route.upstream, p);
  return p;
}

async function rateLimited(env, request, installId) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const checks = [];
  if (env.RL_INSTALL) checks.push(env.RL_INSTALL.limit({ key: `install:${installId}` }));
  if (env.RL_IP) checks.push(env.RL_IP.limit({ key: `ip:${ip}` }));
  const results = await Promise.all(checks);
  return results.some((r) => !r.success);
}

export default {
  /**
   * @param {Request} request
   * @param {Record<string, any>} env
   * @param {{ waitUntil(p: Promise<any>): void }} ctx
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const allowed = isAllowedOrigin(origin, env, request.headers.get("x-metagent-install") || "");
    const corsOrigin = allowed ? origin : null;

    if (url.pathname === "/health") return json(200, { ok: true }, corsOrigin);
    if (!allowed) return json(403, errorBody("forbidden", "origin not allowed"), null);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin || "",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "x-metagent-install",
          "access-control-max-age": "86400",
          vary: "Origin",
        },
      });
    }
    if (request.method !== "GET") return json(405, errorBody("method_not_allowed", "only GET"), corsOrigin, { allow: "GET, OPTIONS" });

    const installId = request.headers.get("x-metagent-install") || "";
    if (!INSTALL_ID.test(installId)) return json(400, errorBody("bad_request", "missing or invalid install id"), corsOrigin);

    let route;
    try {
      route = matchRoute(url);
    } catch (err) {
      if (err instanceof BadRequest) return json(400, errorBody("bad_request", err.message), corsOrigin);
      throw err;
    }
    if (!route) return json(404, errorBody("not_found", "unknown route"), corsOrigin);
    const jupiter = route.source === "jupiter";
    const upstreamName = jupiter ? "Jupiter" : "CoinGecko";
    if (!jupiter && !env.CG_API_KEY) return json(500, errorBody("not_configured", "proxy is not configured"), corsOrigin);

    const timer = stepTimer();
    const timing = () => ({ "server-timing": timer.header() });

    if (await timer.time("rl", () => rateLimited(env, request, installId))) {
      return json(429, errorBody("rate_limited", "too many requests"), corsOrigin, { "retry-after": "60", ...timing() });
    }

    const served = (entry, source) =>
      entry.status === 200
        ? json(200, entry.body, corsOrigin, { "cache-control": `max-age=${route.ttl}`, "x-cache": source, "x-data-source": upstreamName, ...timing() })
        : json(404, errorBody("not_found", "not found on CoinGecko"), corsOrigin, { "x-cache": source, ...timing() });

    // Layer 1: this isolate's memory.
    const now = Date.now();
    const hit = memory.get(route.upstream);
    if (hit && hit.expires > now) return served(hit, "HIT-MEMORY");

    // Layer 2: Cloudflare's cache in this data center (missing in tests and some environments).
    const edge = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request(`${url.origin}/__cache${route.upstream}`);
    if (edge) {
      const cached = await timer.time("edge", () => edge.match(cacheKey));
      if (cached) {
        const entry = { status: 200, body: await timer.time("read", () => cached.text()), expires: now + route.ttl * 1000 };
        rememberInMemory(route.upstream, entry);
        return served(entry, "HIT-EDGE");
      }
    }

    // Layer 3: CoinGecko.
    let upstream;
    try {
      upstream = await timer.time("cg", () => fetchUpstream(route, env));
    } catch {
      return json(504, errorBody("upstream_timeout", `${upstreamName} did not answer in time`), corsOrigin, timing());
    }

    if (upstream.status === 200) {
      const entry = { status: 200, body: upstream.body, expires: Date.now() + route.ttl * 1000 };
      rememberInMemory(route.upstream, entry);
      if (edge) {
        const toStore = new Response(upstream.body, { headers: { "content-type": "application/json", "cache-control": `max-age=${route.ttl}` } });
        ctx.waitUntil(edge.put(cacheKey, toStore));
      }
      return served(entry, "MISS");
    }
    if (upstream.status === 404) {
      const entry = { status: 404, body: "", expires: Date.now() + NOT_FOUND_TTL * 1000 };
      rememberInMemory(route.upstream, entry);
      return served(entry, "MISS");
    }
    if (upstream.status === 429) {
      return json(429, errorBody("rate_limited", `${upstreamName} rate limit reached`), corsOrigin, { "retry-after": upstream.retryAfter || "30", ...timing() });
    }
    // 401/403 here means the key is wrong or expired: report it generically, never with details.
    return json(502, errorBody("upstream_error", `${upstreamName} request failed`), corsOrigin, timing());
  },
};
