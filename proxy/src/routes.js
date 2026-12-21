const NETWORK = "/onchain/networks/solana";
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isSolanaAddress = (s) => typeof s === "string" && SOLANA_ADDRESS.test(s);

const MAX_MULTI_TOKENS = 50, MAX_LOGO_TOKENS = 100;
export const TTL = { live: 30, info: 600, logos: 86400, launch: 86400 };

export class BadRequest extends Error {}

const intInRange = (value, min, max, name) => {
  if (!/^\d+$/.test(value)) throw new BadRequest(`${name} must be a whole number`);
  const n = Number(value);
  if (n < min || n > max) throw new BadRequest(`${name} must be between ${min} and ${max}`);
  return String(n);
};
const address = (value, name = "address") => { if (!isSolanaAddress(value)) throw new BadRequest(`invalid ${name}`); return value; };
const parseMints = (raw, max) => {
  const mints = [...new Set((raw || "").split(",").map((m) => m.trim()).filter(Boolean))];
  if (!mints.length) throw new BadRequest("mints is required");
  if (mints.length > max) throw new BadRequest(`at most ${max} mints`);
  return mints.map((m) => address(m, "mint")).sort();
};

/** @param {URL} url @returns {{ name: string, upstream: string, ttl: number, source?: string, mints?: string[], mint?: string } | null} */
export function matchRoute(url) {
  const parts = url.pathname.split("/").filter(Boolean), q = url.searchParams;
  if (parts[0] !== "v1") return null;
  const [, kind, id, sub] = parts;

  if (kind === "tokens" && parts.length === 2) {
    const mints = parseMints(q.get("mints"), MAX_MULTI_TOKENS);
    return { name: "tokens_multi", upstream: `${NETWORK}/tokens/multi/${mints.join(",")}`, ttl: TTL.live };
  }
  if (kind === "new-meteora-pools" && parts.length === 2) {
    return { name: "new_meteora_pools", upstream: "/onchain/pools/megafilter?networks=solana&dexes=meteora,meteora-damm-v2&sort=pool_created_at_desc&page=1", ttl: TTL.live };
  }
  if (kind === "token-logos" && parts.length === 2) {
    const mints = parseMints(q.get("mints"), MAX_LOGO_TOKENS);
    return { name: "token_logos", source: "jupiter", upstream: `/tokens/v2/search?query=${mints.join(",")}`, mints, ttl: TTL.logos };
  }
  if (kind === "token" && id) {
    const mint = address(id, "mint");
    if (parts.length === 3) return { name: "token", upstream: `${NETWORK}/tokens/${mint}`, ttl: TTL.live };
    if (parts.length === 4 && sub === "pools") {
      const page = q.has("page") ? intInRange(q.get("page"), 1, 10, "page") : "1";
      return { name: "token_pools", upstream: `${NETWORK}/tokens/${mint}/pools?include=base_token,quote_token,dex&page=${page}`, ttl: TTL.live };
    }
    if (parts.length === 4 && sub === "launch") return { name: "token_launch", source: "helius", upstream: `launch:${mint}`, mint, ttl: TTL.launch };
    if (parts.length === 4 && sub === "info") return { name: "token_info", upstream: `${NETWORK}/tokens/${mint}/info`, ttl: TTL.info };
    if (parts.length === 4 && sub === "top-holders") {
      return { name: "token_top_holders", upstream: `${NETWORK}/tokens/${mint}/top_holders?holders=30`, ttl: TTL.info };
    }
  }
  if (kind === "pool" && id && parts.length === 3) {
    return { name: "pool", upstream: `${NETWORK}/pools/${address(id, "pool address")}?include=base_token,quote_token,dex`, ttl: TTL.live };
  }
  return null;
}
