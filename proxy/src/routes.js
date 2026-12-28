const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isSolanaAddress = (s) => typeof s === "string" && SOLANA_ADDRESS.test(s);

const MAX_MULTI_TOKENS = 50, MAX_LOGO_TOKENS = 100;
export const TTL = { feed: 30, token: 60, logos: 86400, launch: 86400, score: 3600, retired: 3600 };

export class BadRequest extends Error {}

const address = (value, name = "address") => { if (!isSolanaAddress(value)) throw new BadRequest(`invalid ${name}`); return value; };
const parseMints = (raw, max) => {
  const mints = [...new Set((raw || "").split(",").map((m) => m.trim()).filter(Boolean))];
  if (!mints.length) throw new BadRequest("mints is required");
  if (mints.length > max) throw new BadRequest(`at most ${max} mints`);
  return mints.map((m) => address(m, "mint")).sort();
};

const jupiterSearch = (mints) => `/tokens/v2/search?query=${mints.join(",")}`;

/**
 * `key` names the cached answer; `upstream` is the path on the source. "retired" routes belonged to the
 * paid CoinGecko plan: versions up to 1.8.0 still call them, and a 404 sends those to their fallback.
 * @typedef {{ name: string, key: string, ttl: number, source: "jupiter" | "meteora" | "coingecko" | "helius" | "retired",
 *   upstream: string, shape?: "token" | "tokens" | "logos", mints?: string[], mint?: string }} Route
 */

/** @param {URL} url @returns {Route | null} */
export function matchRoute(url) {
  const parts = url.pathname.split("/").filter(Boolean), q = url.searchParams;
  if (parts[0] !== "v1") return null;
  const [, kind, id, sub] = parts;

  if (kind === "tokens" && parts.length === 2) {
    const mints = parseMints(q.get("mints"), MAX_MULTI_TOKENS);
    return { name: "tokens_multi", key: `/tokens/${mints.join(",")}`, source: "jupiter", shape: "tokens", upstream: jupiterSearch(mints), mints, ttl: TTL.token };
  }
  if (kind === "new-meteora-pools" && parts.length === 2) {
    return { name: "new_meteora_pools", key: "/new-meteora-pools", source: "meteora", upstream: "", ttl: TTL.feed };
  }
  if (kind === "token-logos" && parts.length === 2) {
    const mints = parseMints(q.get("mints"), MAX_LOGO_TOKENS);
    return { name: "token_logos", key: `/logos/${mints.join(",")}`, source: "jupiter", shape: "logos", upstream: jupiterSearch(mints), mints, ttl: TTL.logos };
  }
  if (kind === "token" && id) {
    const mint = address(id, "mint");
    // Both paths share one answer, and so one Jupiter call
    if (parts.length === 3 || (parts.length === 4 && sub === "info")) {
      return { name: "token", key: `/token/${mint}`, source: "jupiter", shape: "token", upstream: jupiterSearch([mint]), mints: [mint], ttl: TTL.token };
    }
    if (parts.length === 4 && sub === "score") return { name: "token_score", key: `score:${mint}`, source: "coingecko", upstream: "", mint, ttl: TTL.score };
    if (parts.length === 4 && sub === "launch") return { name: "token_launch", key: `launch:${mint}`, source: "helius", upstream: "", mint, ttl: TTL.launch };
    if (parts.length === 4 && (sub === "pools" || sub === "top-holders")) return { name: "retired", key: "", source: "retired", upstream: "", ttl: TTL.retired };
  }
  if (kind === "pool" && id && parts.length === 3) {
    address(id, "pool address");
    return { name: "retired", key: "", source: "retired", upstream: "", ttl: TTL.retired };
  }
  return null;
}
