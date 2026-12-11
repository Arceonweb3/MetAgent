/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared: which token logo URLs may be shown
   Used by the background (src/bg/logos.js, src/bg/discovery.js
   checks its own CoinGecko URLs) and by the popup, which reads
   saved logos straight from storage.local (KEYS.tokenLogos,
   KEYS.discoveryCache) so its first paint needs no background
   reply. Anything read back from storage is checked again here:
   a stored value is never trusted as a URL to load.
   ────────────────────────────────────────────────────────────── */

export const JUPITER_LOGO_HOST = "static.datapi.jup.ag";
// Every host a token logo is ever loaded from (https only): CoinGecko's two image hosts and Jupiter's
const SHOWN_LOGO_HOSTS = new Set(["coin-images.coingecko.com", "assets.geckoterminal.com", JUPITER_LOGO_HOST]);

const parse = (raw) => {
  if (typeof raw !== "string") return null;
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
};

/**
 * A Jupiter icon URL as a logo we may show: https on Jupiter's image host (trimmed), else null.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function jupiterLogoUrl(raw) {
  const u = parse(raw);
  return u && u.protocol === "https:" && u.hostname === JUPITER_LOGO_HOST ? /** @type {string} */ (raw).trim() : null;
}

/**
 * A logo URL from any allowed host (CoinGecko or Jupiter, https), trimmed, else null.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function shownLogoUrl(raw) {
  const u = parse(raw);
  return u && u.protocol === "https:" && SHOWN_LOGO_HOSTS.has(u.hostname) ? /** @type {string} */ (raw).trim() : null;
}

/**
 * The saved logo memory (KEYS.tokenLogos: { [mint]: { logo, expires } }) as a map of the entries still
 * valid at `now`. A logo that is not a Jupiter icon URL counts as "none"; anything malformed is skipped.
 * @param {unknown} raw
 * @param {number} now
 * @returns {Map<string, { logo: string | null, expires: number }>}
 */
export function savedLogos(raw, now) {
  const out = new Map();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [mint, e] of Object.entries(raw)) {
    if (!e || typeof e !== "object" || !Number.isFinite(e.expires) || e.expires <= now) continue;
    out.set(mint, { logo: jupiterLogoUrl(e.logo), expires: e.expires });
  }
  return out;
}
