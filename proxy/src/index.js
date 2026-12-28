import { matchRoute, BadRequest } from "./routes.js";
import { lookupLaunch } from "./launch.js";
import { lookupScore } from "./score.js";
import { fetchJupiter, fetchNewPools } from "./market.js";

const MEMORY_CACHE_MAX = 500, NOT_FOUND_TTL = 30;
// When a source fails or is rate limited, an answer up to this much past its TTL is still served
const STALE_MAX_MS = 10 * 60_000, STALE_TTL = 15;
const SOURCE_NAMES = { jupiter: "Jupiter", meteora: "Meteora", coingecko: "CoinGecko", helius: "Helius", retired: "" };
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** @type {Map<string, { expires: number, status: number, body: string }>} */ const memory = new Map();
/** @type {Map<string, Promise<{ status: number, body: string, retryAfter?: string }>>} */ const inFlight = new Map();

export function resetForTests() { memory.clear(); inFlight.clear(); }

/** Chromium sends no Origin from the background, so those requests must say they are MetAgent's. @param {string | null} origin @param {Record<string, any>} env @param {boolean} [marked] */
export function isAllowedOrigin(origin, env, marked = false) {
  if (!origin) return marked || env.ALLOW_NO_ORIGIN === "true";
  return (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean)
    .some((e) => (e.endsWith("*") ? origin.startsWith(e.slice(0, -1)) : origin === e));
}

function stepTimer() {
  const started = Date.now();
  /** @type {string[]} */ const steps = [];
  return {
    /** @template T @param {string} name @param {() => Promise<T> | T} fn @returns {Promise<T>} */
    async time(name, fn) {
      const t = Date.now();
      try { return await fn(); } finally { steps.push(`${name};dur=${Date.now() - t}`); }
    },
    header: () => [...steps, `total;dur=${Date.now() - started}`].join(", "),
  };
}

function json(status, data, origin, extra = {}) {
  const h = new Headers({
    "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer", "content-security-policy": "default-src 'none'; frame-ancestors 'none'", vary: "Origin",
  });
  if (origin) h.set("access-control-allow-origin", origin);
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(typeof data === "string" ? data : JSON.stringify(data), { status, headers: h });
}

const errorBody = (error, message) => ({ error, message });
function rememberInMemory(key, entry) {
  if (memory.has(key)) memory.delete(key);
  else if (memory.size >= MEMORY_CACHE_MAX) memory.delete(memory.keys().next().value);
  memory.set(key, entry);
}

/** @param {import("./routes.js").Route} route @param {Record<string, any>} env */
function fetchUpstream(route, env) {
  const existing = inFlight.get(route.key);
  if (existing) return existing;
  const started = Date.now();
  const p = (async () => {
    const answer = await (route.source === "meteora" ? fetchNewPools() : fetchJupiter(route, env));
    console.log(JSON.stringify({ event: "upstream", route: route.name, status: answer.status, ms: Date.now() - started }));
    return answer;
  })().finally(() => inFlight.delete(route.key));
  inFlight.set(route.key, p);
  return p;
}

/** @param {import("./routes.js").Route} route @param {Record<string, any>} env */
function isConfigured(route, env) {
  if (route.source === "helius") return Boolean(env.HELIUS_API_KEY && env.LAUNCH_CACHE);
  if (route.source === "coingecko") return Boolean(env.CG_DEMO_API_KEY && env.LAUNCH_CACHE);
  return true;
}

async function rateLimited(env, request, installId) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (env.RL_IP && !(await env.RL_IP.limit({ key: `ip:${ip}` })).success) return true;
  if (installId && env.RL_INSTALL && !(await env.RL_INSTALL.limit({ key: `install:${installId}` })).success) return true;
  return false;
}

export default {
  /** @param {Request} request @param {Record<string, any>} env @param {{ waitUntil(p: Promise<any>): void }} ctx */
  async fetch(request, env, ctx) {
    const url = new URL(request.url), origin = request.headers.get("origin");
    // Versions up to 1.9.0 send a random ID per install; newer ones only the fixed client header
    const sentId = request.headers.get("x-metagent-install") || "", installId = INSTALL_ID.test(sentId) ? sentId : "";
    const marked = !!installId || request.headers.get("x-metagent-client") === "1";
    const allowed = isAllowedOrigin(origin, env, marked), corsOrigin = allowed ? origin : null;
    if (url.pathname === "/health") return json(200, { ok: true }, corsOrigin);
    if (!allowed) return json(403, errorBody("forbidden", "origin not allowed"), null);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin || "", "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "x-metagent-client, x-metagent-install", "access-control-max-age": "86400", vary: "Origin",
        },
      });
    }
    if (request.method !== "GET") return json(405, errorBody("method_not_allowed", "only GET"), corsOrigin, { allow: "GET, OPTIONS" });

    let route;
    try { route = matchRoute(url); } catch (err) {
      if (err instanceof BadRequest) return json(400, errorBody("bad_request", err.message), corsOrigin);
      throw err;
    }
    if (!route) return json(404, errorBody("not_found", "unknown route"), corsOrigin);
    if (route.source === "retired") return json(404, errorBody("not_found", "route retired"), corsOrigin, { "cache-control": `max-age=${route.ttl}` });
    const upstreamName = SOURCE_NAMES[route.source];
    if (!isConfigured(route, env)) return json(500, errorBody("not_configured", "proxy is not configured"), corsOrigin);

    const timer = stepTimer(), timing = () => ({ "server-timing": timer.header() });
    if (await timer.time("rl", () => rateLimited(env, request, installId))) {
      return json(429, errorBody("rate_limited", "too many requests"), corsOrigin, { "retry-after": "60", ...timing() });
    }
    if (route.source === "helius" || route.source === "coingecko") {
      const lookup = route.source === "helius" ? lookupLaunch : lookupScore;
      const found = await timer.time(route.source === "helius" ? "launch" : "score", () => lookup(/** @type {string} */ (route.mint), env, ctx));
      if (found.ok) return json(200, found.body, corsOrigin, { "cache-control": `max-age=${route.ttl}`, "x-cache": found.source, "x-data-source": upstreamName, ...timing() });
      if (found.status === 429) return json(429, errorBody("rate_limited", `${upstreamName} rate limit reached`), corsOrigin, { "retry-after": "30", ...timing() });
      if (found.status === 504) return json(504, errorBody("upstream_timeout", `${upstreamName} did not answer in time`), corsOrigin, timing());
      return json(502, errorBody("upstream_error", `${upstreamName} request failed`), corsOrigin, timing());
    }
    const served = (entry, source, ttl = route.ttl) => entry.status === 200
      ? json(200, entry.body, corsOrigin, { "cache-control": `max-age=${ttl}`, "x-cache": source, "x-data-source": upstreamName, ...timing() })
      : json(404, errorBody("not_found", `not found on ${upstreamName}`), corsOrigin, { "x-cache": source, ...timing() });

    const now = Date.now(), hit = memory.get(route.key);
    if (hit && hit.expires > now) {
      const remTtl = Math.min(route.ttl, Math.max(1, Math.ceil((hit.expires - now) / 1000)));
      return served(hit, "HIT-MEMORY", remTtl);
    }

    const edge = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request(`${url.origin}/__cache${route.key}`);
    if (edge) {
      const cached = await timer.time("edge", () => edge.match(cacheKey));
      if (cached) {
        const ageSec = Math.max(0, parseInt(cached.headers.get("age") || "0", 10) || 0);
        const remTtl = Math.max(1, route.ttl - ageSec);
        const entry = { status: 200, body: await timer.time("read", () => cached.text()), expires: now + remTtl * 1000 };
        rememberInMemory(route.key, entry);
        return served(entry, "HIT-EDGE", remTtl);
      }
    }

    // Token data only: a stale pool feed would look complete and hide new pools from the alerts
    const stale = () => (route.source === "jupiter" && hit?.status === 200 && Date.now() - hit.expires < STALE_MAX_MS ? served(hit, "STALE", STALE_TTL) : null);
    let upstream;
    try { upstream = await timer.time("upstream", () => fetchUpstream(route, env)); }
    catch { return stale() ?? json(504, errorBody("upstream_timeout", `${upstreamName} did not answer in time`), corsOrigin, timing()); }

    if (upstream.status === 200) {
      const entry = { status: 200, body: upstream.body, expires: Date.now() + route.ttl * 1000 };
      rememberInMemory(route.key, entry);
      if (edge) ctx.waitUntil(edge.put(cacheKey, new Response(upstream.body, { headers: { "content-type": "application/json", "cache-control": `max-age=${route.ttl}` } })));
      return served(entry, "MISS");
    }
    if (upstream.status === 404) {
      const entry = { status: 404, body: "", expires: Date.now() + NOT_FOUND_TTL * 1000 };
      rememberInMemory(route.key, entry);
      return served(entry, "MISS");
    }
    const old = stale();
    if (old) return old;
    if (upstream.status === 429) return json(429, errorBody("rate_limited", `${upstreamName} rate limit reached`), corsOrigin, { "retry-after": upstream.retryAfter || "30", ...timing() });
    return json(502, errorBody("upstream_error", `${upstreamName} request failed`), corsOrigin, timing());
  },
};
