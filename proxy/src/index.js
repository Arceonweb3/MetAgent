import { matchRoute, BadRequest } from "./routes.js";
import { lookupLaunch } from "./launch.js";

const UPSTREAM_BASE = "https://pro-api.coingecko.com/api/v3";
const JUPITER_BASE = "https://lite-api.jup.ag", JUPITER_KEYED_BASE = "https://api.jup.ag";
const LOGO_HOST = "static.datapi.jup.ag";
const UPSTREAM_TIMEOUT_MS = 10_000, MEMORY_CACHE_MAX = 500, NOT_FOUND_TTL = 30;
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** @type {Map<string, { expires: number, status: number, body: string }>} */ const memory = new Map();
/** @type {Map<string, Promise<{ status: number, body: string, retryAfter?: string }>>} */ const inFlight = new Map();

export function resetForTests() { memory.clear(); inFlight.clear(); }

/** @param {string | null} origin @param {Record<string, any>} env @param {string} [installId] */
export function isAllowedOrigin(origin, env, installId = "") {
  if (!origin) return INSTALL_ID.test(installId) || env.ALLOW_NO_ORIGIN === "true";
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

export function logoUrl(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  try { const u = new URL(s); return u.protocol === "https:" && u.hostname === LOGO_HOST ? s : null; } catch { return null; }
}

/** @param {string} body @param {string[]} mints */
export function logosBody(body, mints) {
  let list;
  try { list = JSON.parse(body); } catch { return null; }
  if (!Array.isArray(list)) return null;
  /** @type {Record<string, string | null>} */ const logos = Object.fromEntries(mints.map((m) => [m, null]));
  for (const t of list) {
    const id = t && typeof t === "object" ? t.id : null;
    if (typeof id === "string" && Object.hasOwn(logos, id) && logos[id] === null) logos[id] = logoUrl(t.icon);
  }
  return JSON.stringify({ logos });
}

function upstreamRequest(route, env) {
  if (route.source === "jupiter") {
    const key = env.JUP_API_KEY ? String(env.JUP_API_KEY) : "";
    const headers = { accept: "application/json", "user-agent": "MetAgent-Proxy/1.0" };
    if (key) headers["x-api-key"] = key;
    return { url: (key ? JUPITER_KEYED_BASE : JUPITER_BASE) + route.upstream, headers, key };
  }
  const key = String(env.CG_API_KEY);
  return { url: UPSTREAM_BASE + route.upstream, headers: { accept: "application/json", "user-agent": "MetAgent-Proxy/1.0", "x-cg-pro-api-key": key }, key };
}

function fetchUpstream(route, env) {
  const existing = inFlight.get(route.upstream);
  if (existing) return existing;
  const started = Date.now();
  const p = (async () => {
    const { url, headers, key } = upstreamRequest(route, env);
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    let status = res.status, body = res.ok ? await res.text() : "";
    if (route.source === "jupiter") {
      const reduced = res.ok ? logosBody(body, route.mints) : null;
      status = res.ok ? (reduced === null ? 502 : 200) : status === 404 ? 502 : status;
      body = reduced ?? "";
    }
    /** @type {Record<string, any>} */
    const log = { event: "upstream", route: route.name, status: res.status, ms: Date.now() - started };
    if (!res.ok && route.source !== "jupiter") {
      const raw = await res.text().catch(() => "");
      log.detail = (key ? raw.split(key).join("[key]") : raw).slice(0, 300);
      log.keyFormatOk = /^CG-[A-Za-z0-9]{20,40}$/.test(key);
    }
    console.log(JSON.stringify(log));
    return { status, body, retryAfter: res.headers.get("retry-after") || undefined };
  })().finally(() => inFlight.delete(route.upstream));
  inFlight.set(route.upstream, p);
  return p;
}

async function rateLimited(env, request, installId) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (env.RL_IP && !(await env.RL_IP.limit({ key: `ip:${ip}` })).success) return true;
  if (env.RL_INSTALL && !(await env.RL_INSTALL.limit({ key: `install:${installId}` })).success) return true;
  return false;
}

export default {
  /** @param {Request} request @param {Record<string, any>} env @param {{ waitUntil(p: Promise<any>): void }} ctx */
  async fetch(request, env, ctx) {
    const url = new URL(request.url), origin = request.headers.get("origin");
    const installId = request.headers.get("x-metagent-install") || "";
    const allowed = isAllowedOrigin(origin, env, installId), corsOrigin = allowed ? origin : null;
    if (url.pathname === "/health") return json(200, { ok: true }, corsOrigin);
    if (!allowed) return json(403, errorBody("forbidden", "origin not allowed"), null);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin || "", "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "x-metagent-install", "access-control-max-age": "86400", vary: "Origin",
        },
      });
    }
    if (request.method !== "GET") return json(405, errorBody("method_not_allowed", "only GET"), corsOrigin, { allow: "GET, OPTIONS" });
    if (!INSTALL_ID.test(installId)) return json(400, errorBody("bad_request", "missing or invalid install id"), corsOrigin);

    let route;
    try { route = matchRoute(url); } catch (err) {
      if (err instanceof BadRequest) return json(400, errorBody("bad_request", err.message), corsOrigin);
      throw err;
    }
    if (!route) return json(404, errorBody("not_found", "unknown route"), corsOrigin);
    const jupiter = route.source === "jupiter", helius = route.source === "helius";
    const upstreamName = jupiter ? "Jupiter" : helius ? "Helius" : "CoinGecko";
    const configured = helius ? Boolean(env.HELIUS_API_KEY && env.LAUNCH_CACHE) : jupiter || Boolean(env.CG_API_KEY);
    if (!configured) return json(500, errorBody("not_configured", "proxy is not configured"), corsOrigin);

    const timer = stepTimer(), timing = () => ({ "server-timing": timer.header() });
    if (await timer.time("rl", () => rateLimited(env, request, installId))) {
      return json(429, errorBody("rate_limited", "too many requests"), corsOrigin, { "retry-after": "60", ...timing() });
    }
    if (helius) {
      const launch = await timer.time("launch", () => lookupLaunch(/** @type {string} */ (route.mint), env, ctx));
      if (launch.ok) return json(200, launch.body, corsOrigin, { "cache-control": `max-age=${route.ttl}`, "x-cache": launch.source, "x-data-source": upstreamName, ...timing() });
      if (launch.status === 429) return json(429, errorBody("rate_limited", "Helius rate limit reached"), corsOrigin, { "retry-after": "30", ...timing() });
      if (launch.status === 504) return json(504, errorBody("upstream_timeout", "Helius did not answer in time"), corsOrigin, timing());
      return json(502, errorBody("upstream_error", "Helius request failed"), corsOrigin, timing());
    }
    const served = (entry, source, ttl = route.ttl) => entry.status === 200
      ? json(200, entry.body, corsOrigin, { "cache-control": `max-age=${ttl}`, "x-cache": source, "x-data-source": upstreamName, ...timing() })
      : json(404, errorBody("not_found", "not found on CoinGecko"), corsOrigin, { "x-cache": source, ...timing() });

    const now = Date.now(), hit = memory.get(route.upstream);
    if (hit && hit.expires > now) {
      const remTtl = Math.min(route.ttl, Math.max(1, Math.ceil((hit.expires - now) / 1000)));
      return served(hit, "HIT-MEMORY", remTtl);
    }

    const edge = typeof caches !== "undefined" ? caches.default : null;
    const cacheKey = new Request(`${url.origin}/__cache${route.upstream}`);
    if (edge) {
      const cached = await timer.time("edge", () => edge.match(cacheKey));
      if (cached) {
        const ageSec = Math.max(0, parseInt(cached.headers.get("age") || "0", 10) || 0);
        const remTtl = Math.max(1, route.ttl - ageSec);
        const entry = { status: 200, body: await timer.time("read", () => cached.text()), expires: now + remTtl * 1000 };
        rememberInMemory(route.upstream, entry);
        return served(entry, "HIT-EDGE", remTtl);
      }
    }

    let upstream;
    try { upstream = await timer.time("cg", () => fetchUpstream(route, env)); }
    catch { return json(504, errorBody("upstream_timeout", `${upstreamName} did not answer in time`), corsOrigin, timing()); }

    if (upstream.status === 200) {
      const entry = { status: 200, body: upstream.body, expires: Date.now() + route.ttl * 1000 };
      rememberInMemory(route.upstream, entry);
      if (edge) ctx.waitUntil(edge.put(cacheKey, new Response(upstream.body, { headers: { "content-type": "application/json", "cache-control": `max-age=${route.ttl}` } })));
      return served(entry, "MISS");
    }
    if (upstream.status === 404) {
      const entry = { status: 404, body: "", expires: Date.now() + NOT_FOUND_TTL * 1000 };
      rememberInMemory(route.upstream, entry);
      return served(entry, "MISS");
    }
    if (upstream.status === 429) return json(429, errorBody("rate_limited", `${upstreamName} rate limit reached`), corsOrigin, { "retry-after": upstream.retryAfter || "30", ...timing() });
    return json(502, errorBody("upstream_error", `${upstreamName} request failed`), corsOrigin, timing());
  },
};
