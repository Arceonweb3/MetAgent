// CoinGecko's GT Score and honeypot flag, the two rug-check signals no other free source has.
// Uses the free Demo plan (10,000 calls a month), so every answer is shared by all installs through KV.

const DEMO_BASE = "https://api.coingecko.com/api/v3";
const UPSTREAM_TIMEOUT_MS = 8_000;
const SCORE_TTL_SEC = 6 * 3600, UNKNOWN_TTL_SEC = 3600;

/**
 * @param {string} mint @param {Record<string, any>} env @param {{ waitUntil(p: Promise<any>): void }} ctx
 * @returns {Promise<{ ok: true, body: string, source: string } | { ok: false, status: number }>}
 */
export async function lookupScore(mint, env, ctx) {
  const kvKey = `score:${mint}`;
  const cached = await env.LAUNCH_CACHE.get(kvKey);
  if (cached) return { ok: true, body: cached, source: "HIT-KV" };

  const started = Date.now();
  let status = 0, attributes = null;
  try {
    const res = await fetch(`${DEMO_BASE}/onchain/networks/solana/tokens/${mint}/info`, {
      headers: { accept: "application/json", "user-agent": "MetAgent-Proxy/1.0", "x-cg-demo-api-key": String(env.CG_DEMO_API_KEY) },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    status = res.status;
    if (res.ok) attributes = (await res.json())?.data?.attributes ?? null;
  } catch { /* timeout, network error or a body that isn't JSON: handled below */ }
  console.log(JSON.stringify({ event: "upstream", route: "token_score", status, ms: Date.now() - started }));
  if (status === 0) return { ok: false, status: 504 };
  if (status !== 404 && !attributes) return { ok: false, status: status === 429 ? 429 : 502 };

  const score = attributes?.gt_score, honeypot = attributes?.is_honeypot;
  const body = JSON.stringify({
    gtScore: typeof score === "number" && Number.isFinite(score) ? score : null,
    honeypot: honeypot === true || honeypot === "yes" ? true : honeypot === false || honeypot === "no" ? false : null,
  });
  // A full KV quota must not fail the answer
  ctx.waitUntil(Promise.resolve(env.LAUNCH_CACHE.put(kvKey, body, { expirationTtl: attributes ? SCORE_TTL_SEC : UNKNOWN_TTL_SEC })).catch(() => {}));
  return { ok: true, body, source: "MISS" };
}
