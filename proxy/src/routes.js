// Allowlist of proxy routes. Each maps one of our URLs to exactly one CoinGecko onchain endpoint
// (or, for token-logos, one Jupiter Tokens API call).
// Anything not listed here is refused, so the proxy can never be used as an open relay for the API key.

const NETWORK = "/onchain/networks/solana";

// Solana addresses are base58, 32–44 characters.
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isSolanaAddress = (s) => typeof s === "string" && SOLANA_ADDRESS.test(s);

const MAX_MULTI_TOKENS = 50;
const MAX_LOGO_TOKENS = 100;
const OHLCV_AGGREGATES = { minute: ["1", "5", "15"], hour: ["1", "4", "12"], day: ["1"] };
const MAX_OHLCV_LIMIT = 1000;

// Cache times in seconds. CoinGecko itself refreshes onchain data every 10–60 s.
export const TTL = { live: 30, info: 600, history: 300, logos: 86400 };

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
  const [, kind, id, sub, arg] = parts;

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

  // #10 /v1/top-meteora-pools → the 20 Meteora DLMM and DAMM v2 pools with the most 24h volume
  // (popup Discovery tab). Like #9: one fixed URL, no parameters, one shared cached answer (30 s);
  // the extension sorts it itself. `include` brings the token symbols along.
  if (kind === "top-meteora-pools" && parts.length === 2) {
    return {
      name: "top_meteora_pools",
      upstream: "/onchain/pools/megafilter?networks=solana&dexes=meteora,meteora-damm-v2&sort=h24_volume_usd_desc&page=1&include=base_token,quote_token",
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
    // #7 /v1/pool/:address/ohlcv/:timeframe → price history for the LP Planner
    if (parts.length === 5 && sub === "ohlcv") {
      const aggregates = OHLCV_AGGREGATES[arg];
      if (!aggregates) throw new BadRequest("timeframe must be minute, hour or day");
      const params = new URLSearchParams();
      const aggregate = q.get("aggregate") || "1";
      if (!aggregates.includes(aggregate)) throw new BadRequest(`aggregate for ${arg} must be one of ${aggregates.join(", ")}`);
      params.set("aggregate", aggregate);
      params.set("limit", q.has("limit") ? intInRange(q.get("limit"), 1, MAX_OHLCV_LIMIT, "limit") : "100");
      if (q.has("before_timestamp")) params.set("before_timestamp", intInRange(q.get("before_timestamp"), 1, 1e11, "before_timestamp"));
      const token = q.get("token") || "base";
      if (token !== "base" && token !== "quote") throw new BadRequest("token must be base or quote");
      params.set("token", token);
      // usd: prices in dollars; token: in the pool's other token (what a DLMM bin price is in)
      const currency = q.get("currency") || "usd";
      if (currency !== "usd" && currency !== "token") throw new BadRequest("currency must be usd or token");
      params.set("currency", currency);
      return { name: "pool_ohlcv", upstream: `${NETWORK}/pools/${pool}/ohlcv/${arg}?${params}`, ttl: TTL.history };
    }
    // #8 /v1/pool/:address/trades → recent trades for slippage and fee estimates
    if (parts.length === 4 && sub === "trades") {
      const min = q.has("min_usd") ? intInRange(q.get("min_usd"), 0, 1e9, "min_usd") : "0";
      return { name: "pool_trades", upstream: `${NETWORK}/pools/${pool}/trades?trade_volume_in_usd_greater_than=${min}`, ttl: TTL.live };
    }
    return null;
  }

  return null;
}
