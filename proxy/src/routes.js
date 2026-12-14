// Allowlist of proxy routes. Each maps one of our URLs to exactly one CoinGecko onchain endpoint
// (or, for token-logos, one Jupiter Tokens API call).
// Anything not listed here is refused, so the proxy can never be used as an open relay for the API key.

const NETWORK = "/onchain/networks/solana";

// Solana addresses are base58, 32–44 characters.
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isSolanaAddress = (s) => typeof s === "string" && SOLANA_ADDRESS.test(s);

const MAX_MULTI_TOKENS = 50;
const MAX_LOGO_TOKENS = 100;

// Cache times in seconds. CoinGecko itself refreshes onchain data every 10–60 s.
export const TTL = { live: 30, info: 600, logos: 86400 };

/** Thrown for bad input; the message is safe to show to the client. */
export class BadRequest extends Error {}

const intInRange = (value, min, max, name) => {
  if (!/^\d+$/.test(value)) throw new BadRequest(`${name} must be a whole number`);
  const n = Number(value);
  if (n < min || n > max) throw new BadRequest(`${name} must be between ${min} and ${max}`);
  return String(n);
};

const address = (value, name = "address") => {
  if (!isSolanaAddress(value)) throw new BadRequest(`invalid ${name}`);
  return value;
};

/**
 * Turns an incoming URL into the CoinGecko path to call, or null when no route matches.
 * Query parameters the route does not know are dropped, never forwarded.
 * @param {URL} url
 * @returns {{ name: string, upstream: string, ttl: number } | null}
 */
export function matchRoute(url) {
  const parts = url.pathname.split("/").filter(Boolean);
  const q = url.searchParams;
  if (parts[0] !== "v1") return null;
  const [, kind, id, sub] = parts;

  // #6 /v1/tokens?mints=a,b,c → several tokens in one call
  if (kind === "tokens" && parts.length === 2) {
    const mints = [...new Set((q.get("mints") || "").split(",").filter(Boolean))];
    if (mints.length === 0) throw new BadRequest("mints is required");
    if (mints.length > MAX_MULTI_TOKENS) throw new BadRequest(`at most ${MAX_MULTI_TOKENS} mints`);
    mints.forEach((m) => address(m, "mint"));
    mints.sort(); // same set of tokens → same cache entry
    return { name: "tokens_multi", upstream: `${NETWORK}/tokens/multi/${mints.join(",")}`, ttl: TTL.live };
  }

  // #9 /v1/new-meteora-pools → the 20 newest Meteora DLMM and DAMM v2 pools on Solana, newest first.
  // One fixed URL for every install, so all of them share one cached answer (30 s): the extension
  // checks its watchlist against this instead of asking for each watched token. It takes no
  // parameters (a `since` would split the cache); the extension filters what it has already seen.
  // `meteora` also covers some DAMM v1 pools: the extension's per-token scan sorts them out.
  if (kind === "new-meteora-pools" && parts.length === 2) {
    return {
      name: "new_meteora_pools",
      upstream: "/onchain/pools/megafilter?networks=solana&dexes=meteora,meteora-damm-v2&sort=pool_created_at_desc&page=1",
      ttl: TTL.live,
    };
  }

  // #11 /v1/token-logos?mints=a,b,c → each token's logo from Jupiter's Tokens API (popup Portfolio tab,
  // Discovery fallback). Not CoinGecko: `source: "jupiter"`; the worker keeps only the icon URLs.
  if (kind === "token-logos" && parts.length === 2) {
    const mints = [...new Set((q.get("mints") || "").split(",").map((m) => m.trim()).filter(Boolean))];
    if (mints.length === 0) throw new BadRequest("mints is required");
    if (mints.length > MAX_LOGO_TOKENS) throw new BadRequest(`at most ${MAX_LOGO_TOKENS} mints`);
    mints.forEach((m) => address(m, "mint"));
    mints.sort(); // same set of tokens → same cache entry
    return { name: "token_logos", source: "jupiter", upstream: `/tokens/v2/search?query=${mints.join(",")}`, mints, ttl: TTL.logos };
  }

  if (kind === "token" && id) {
    const mint = address(id, "mint");
    // #3 /v1/token/:mint → price, market cap, FDV
    if (parts.length === 3) return { name: "token", upstream: `${NETWORK}/tokens/${mint}`, ttl: TTL.live };
    // #1 /v1/token/:mint/pools → every pool of the token, all DEXes
    if (parts.length === 4 && sub === "pools") {
      const page = q.has("page") ? intInRange(q.get("page"), 1, 10, "page") : "1";
      return {
        name: "token_pools",
        upstream: `${NETWORK}/tokens/${mint}/pools?include=base_token,quote_token,dex&page=${page}`,
        ttl: TTL.live,
      };
    }
    // #4 /v1/token/:mint/info → holders, GT Score, honeypot, authorities
    if (parts.length === 4 && sub === "info") return { name: "token_info", upstream: `${NETWORK}/tokens/${mint}/info`, ttl: TTL.info };
    return null;
  }

  if (kind === "pool" && id) {
    const pool = address(id, "pool address");
    // #2 /v1/pool/:address → pool data, and which token it belongs to
    if (parts.length === 3) {
      return { name: "pool", upstream: `${NETWORK}/pools/${pool}?include=base_token,quote_token,dex`, ttl: TTL.live };
    }
    return null;
  }

  return null;
}
