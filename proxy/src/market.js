// Reshapes free upstream answers (Jupiter token search, Meteora pool lists) into the JSON:API shape
// the extension reads. The shape is CoinGecko's old one, so installed versions keep working.

const JUPITER_BASE = "https://lite-api.jup.ag", JUPITER_KEYED_BASE = "https://api.jup.ag";
const LOGO_HOST = "static.datapi.jup.ag";
const UPSTREAM_TIMEOUT_MS = 10_000, FEED_PAGE_SIZE = 50;
const USER_AGENT = "MetAgent-Proxy/1.0";

const FEED_HOSTS = [
  { host: "dlmm.datapi.meteora.ag", dex: "meteora" },
  { host: "dlmm-pro.datapi.meteora.ag", dex: "meteora-dlmm-pro" },
  { host: "damm-v2.datapi.meteora.ag", dex: "meteora-damm-v2" },
];

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const numOrNull = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const textOrNull = (v) => (v == null ? null : String(v));
const parseList = (body) => {
  try { const list = JSON.parse(body); return Array.isArray(list) ? list : null; } catch { return null; }
};

export function logoUrl(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  try { const u = new URL(s); return u.protocol === "https:" && u.hostname === LOGO_HOST ? s : null; } catch { return null; }
}

/** @param {any[]} list @param {string[]} mints */
function logosAnswer(list, mints) {
  /** @type {Record<string, string | null>} */ const logos = Object.fromEntries(mints.map((m) => [m, null]));
  for (const t of list) {
    const id = isObj(t) ? t.id : null;
    if (typeof id === "string" && Object.hasOwn(logos, id) && logos[id] === null) logos[id] = logoUrl(t.icon);
  }
  return { logos };
}

// Jupiter says "disabled: true"; the extension reads "is there still an authority": "yes" / "no".
const authority = (disabled) => (disabled === true ? "no" : disabled === false ? "yes" : null);

/** One Jupiter token as `{ attributes }`. GT Score and honeypot come from /v1/token/:mint/score. @param {any} t */
export function tokenItem(t) {
  const audit = isObj(t.audit) ? t.audit : {};
  return {
    attributes: {
      address: t.id,
      name: typeof t.name === "string" ? t.name : "",
      symbol: typeof t.symbol === "string" ? t.symbol : "",
      price_usd: textOrNull(numOrNull(t.usdPrice)),
      market_cap_usd: textOrNull(numOrNull(t.mcap)),
      fdv_usd: textOrNull(numOrNull(t.fdv)),
      holders: {
        count: numOrNull(t.holderCount),
        // Jupiter's figure already leaves out pools, bonding curves and lockers
        distribution_percentage: { top_10: textOrNull(numOrNull(audit.topHoldersPercentage)) },
      },
      developer_holding_percentage: textOrNull(numOrNull(audit.devBalancePercentage)),
      mint_authority: authority(audit.mintAuthorityDisabled),
      freeze_authority: authority(audit.freezeAuthorityDisabled),
      is_honeypot: null,
      gt_score: null,
    },
  };
}

/** @param {{ shape?: string, mints?: string[] }} route @param {string} body @returns {{ status: number, body: string }} */
function shapeJupiter(route, body) {
  const list = parseList(body), mints = route.mints || [];
  if (!list) return { status: 502, body: "" };
  if (route.shape === "logos") return { status: 200, body: JSON.stringify(logosAnswer(list, mints)) };
  // The search also matches names, so keep only the exact mints that were asked for
  const items = mints.map((m) => list.find((t) => isObj(t) && t.id === m)).filter(Boolean).map(tokenItem);
  if (route.shape === "tokens") return { status: 200, body: JSON.stringify({ data: items }) };
  return items.length ? { status: 200, body: JSON.stringify({ data: items[0] }) } : { status: 404, body: "" };
}

/** @param {{ upstream: string, shape?: string, mints?: string[] }} route @param {Record<string, any>} env */
export async function fetchJupiter(route, env) {
  const key = env.JUP_API_KEY ? String(env.JUP_API_KEY) : "";
  /** @type {Record<string, string>} */ const headers = { accept: "application/json", "user-agent": USER_AGENT };
  if (key) headers["x-api-key"] = key;
  const res = await fetch((key ? JUPITER_KEYED_BASE : JUPITER_BASE) + route.upstream, { headers, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!res.ok) return { status: res.status === 404 ? 502 : res.status, body: "", retryAfter: res.headers.get("retry-after") || undefined };
  return shapeJupiter(route, await res.text());
}

/**
 * Merges the newest-pool pages, newest first. Each page reaches back a different time, so pools older
 * than the shortest full page are cut: the merged list then has no gap in the time it covers, which
 * the extension's feed planner (src/bg/newpools.js) relies on.
 * @param {{ dex: string, pools: any[] }[]} pages
 */
export function mergeNewPools(pages) {
  let cutoff = 0;
  /** @type {{ created: number, item: any }[]} */ const rows = [];
  for (const { dex, pools } of pages) {
    const valid = pools.filter((p) => isObj(p) && typeof p.address === "string" && Number.isFinite(p.created_at));
    if (valid.length && pools.length >= FEED_PAGE_SIZE) cutoff = Math.max(cutoff, Math.min(...valid.map((p) => p.created_at)));
    for (const p of valid) {
      const side = (t) => ({ data: { id: `solana_${t?.address || ""}`, type: "token" } });
      rows.push({
        created: p.created_at,
        item: {
          attributes: { address: p.address, pool_created_at: new Date(p.created_at).toISOString() },
          relationships: { base_token: side(p.token_x), quote_token: side(p.token_y), dex: { data: { id: dex, type: "dex" } } },
        },
      });
    }
  }
  return rows.filter((r) => r.created >= cutoff).sort((a, b) => b.created - a.created).map((r) => r.item);
}

/** The newest pools of all three Meteora programs. Fails as a whole when one list fails, so no gap goes unnoticed. */
export async function fetchNewPools() {
  const pages = await Promise.all(FEED_HOSTS.map(async ({ host, dex }) => {
    const res = await fetch(`https://${host}/pools?page=1&page_size=${FEED_PAGE_SIZE}&sort_by=pool_created_at:desc`,
      { headers: { accept: "application/json", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!res.ok) return { status: res.status, dex, pools: [], retryAfter: res.headers.get("retry-after") || undefined };
    const json = await res.json().catch(() => null);
    return Array.isArray(json?.data) ? { status: 200, dex, pools: json.data } : { status: 502, dex, pools: [] };
  }));
  const failed = pages.find((p) => p.status !== 200);
  if (failed) return { status: failed.status === 429 ? 429 : 502, body: "", retryAfter: failed.retryAfter };
  return { status: 200, body: JSON.stringify({ data: mergeNewPools(pages) }) };
}
