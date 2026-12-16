// Token logo URL allowlist & saved cache parser
import { isObj } from "./protocol.js";

const JUPITER_HOST = "static.datapi.jup.ag";
const SHOWN_HOSTS = new Set(["coin-images.coingecko.com", "assets.geckoterminal.com", JUPITER_HOST]);

function logoUrlFrom(raw, hosts) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" && (hosts ? hosts.has(u.hostname) : u.hostname === JUPITER_HOST) ? trimmed : null;
  } catch {
    return null;
  }
}

/** @param {unknown} raw @returns {string | null} */
export const jupiterLogoUrl = (raw) => logoUrlFrom(raw, null);
/** @param {unknown} raw @returns {string | null} */
export const shownLogoUrl = (raw) => logoUrlFrom(raw, SHOWN_HOSTS);

/** @param {unknown} raw @param {number} now @returns {Map<string, { logo: string | null, expires: number }>} */
export function savedLogos(raw, now) {
  const out = new Map();
  if (!isObj(raw)) return out;
  for (const [mint, e] of Object.entries(/** @type {Record<string, any>} */ (raw))) {
    if (!isObj(e) || !Number.isFinite(e.expires) || e.expires <= now) continue;
    out.set(mint, { logo: jupiterLogoUrl(e.logo), expires: e.expires });
  }
  return out;
}
