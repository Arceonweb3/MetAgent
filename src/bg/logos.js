/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: token logos from Jupiter (through our proxy)
   The popup's Portfolio tab shows each position's two token logos,
   and Discovery uses them where CoinGecko has none. The extension
   never calls Jupiter itself: the proxy route /v1/token-logos asks
   Jupiter's Tokens API and answers { logos: { mint: url | null } }.
   - A logo is only ever an https URL on Jupiter's image host
     (JUPITER_LOGO_HOST, src/shared/logos.js), whatever the proxy sent; anything else is null.
   - Known answers are kept in memory and in storage.local
     (KEYS.tokenLogos), so a restarted service worker answers without
     the proxy, and the popup paints known logos before asking: a logo
     for 24 h, "Jupiter has none" for 1 h. A failed request is not
     remembered, so the next ask tries again.
   - tokenLogos() never rejects: a failure gives null for every mint.
   Like every src/bg/ file, it registers no browser listeners.
   ────────────────────────────────────────────────────────────── */

import { PROXY_URL, KEYS } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { jupiterLogoUrl, savedLogos } from "../shared/logos.js";
import { request, TIMEOUTS } from "./http.js";
import { installId } from "./coingecko.js";

export { jupiterLogoUrl };
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// The proxy's limit for one /v1/token-logos call
const PER_CALL = 100;
const LOGO_TTL_MS = 24 * 60 * 60 * 1000;
const NONE_TTL_MS = 60 * 60 * 1000;
const MAX_REMEMBERED = 3000;

/** @type {Map<string, { logo: string | null, expires: number }>} */
const remembered = new Map();

/** @type {Promise<void> | null} the saved memory, read once per service worker */
let loaded = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let saveTimer;
// Writes are batched: one storage write for every answer that arrives within this time
const SAVE_DELAY_MS = 200;

/** For tests: forget every remembered logo (the saved copy is read again on the next ask). */
export function resetTokenLogos() {
  remembered.clear();
  loaded = null;
  clearTimeout(saveTimer);
  saveTimer = undefined;
}

/** Reads the saved memory once; never rejects. Answers received meanwhile win over saved ones. */
function loadSaved() {
  loaded ??= extStorage.get(KEYS.tokenLogos).then((got) => {
    for (const [mint, entry] of savedLogos(got?.[KEYS.tokenLogos], Date.now())) {
      if (!remembered.has(mint) && remembered.size < MAX_REMEMBERED) remembered.set(mint, entry);
    }
  }, () => {});
  return loaded;
}

/** Saves the memory soon (entries still valid only); a failed write just keeps the memory. */
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    const now = Date.now();
    const out = {};
    for (const [mint, e] of remembered) if (e.expires > now) out[mint] = e;
    extStorage.set({ [KEYS.tokenLogos]: out }).catch(() => {});
  }, SAVE_DELAY_MS);
}

/** The distinct valid Solana mints in a list; anything else is skipped. */
export function logoMints(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((m) => typeof m === "string" && SOLANA_ADDRESS.test(m)))];
}

function remember(mint, logo, now) {
  remembered.delete(mint);
  if (remembered.size >= MAX_REMEMBERED) remembered.delete(remembered.keys().next().value); // drop the oldest
  remembered.set(mint, { logo, expires: now + (logo ? LOGO_TTL_MS : NONE_TTL_MS) });
}

// One proxy call for up to PER_CALL mints. Fills `out`; remembers only a real answer.
async function askProxy(mints, out, timeout) {
  try {
    const res = await request(`${PROXY_URL}/v1/token-logos?mints=${mints.join(",")}`, {
      timeout,
      headers: { "X-MetAgent-Install": await installId() },
    });
    const logos = res.ok && res.json && typeof res.json === "object" ? res.json.logos : null;
    if (!logos || typeof logos !== "object") return;
    const now = Date.now();
    for (const m of mints) {
      const logo = jupiterLogoUrl(Object.hasOwn(logos, m) ? logos[m] : null);
      out[m] = logo;
      remember(m, logo, now);
    }
    saveSoon();
  } catch {
    /* network failure: these mints stay null and are not remembered */
  }
}

/**
 * Each mint's Jupiter logo, or null. Never rejects. Only valid, distinct mints are answered.
 * @param {unknown} list
 * @param {{ timeout?: number }} [options]
 * @returns {Promise<Record<string, string | null>>}
 */
export async function tokenLogos(list, { timeout = TIMEOUTS.tokenLogos } = {}) {
  const mints = logoMints(list);
  /** @type {Record<string, string | null>} */
  const out = {};
  if (mints.length) await loadSaved();
  const now = Date.now();
  const missing = [];
  for (const m of mints) {
    const hit = remembered.get(m);
    if (hit && hit.expires > now) out[m] = hit.logo;
    else {
      out[m] = null;
      missing.push(m);
    }
  }
  const calls = [];
  for (let i = 0; i < missing.length; i += PER_CALL) calls.push(askProxy(missing.slice(i, i + PER_CALL), out, timeout));
  await Promise.all(calls);
  return out;
}

/**
 * Discovery: fills each pool side that has no CoinGecko logo with Jupiter's, in one call at most.
 * A side that has a logo is never changed. Waits at most `waitMs`; past that, the list is returned
 * as it is (the call still finishes and fills the memory for next time).
 * @template {{ baseMint: string, quoteMint: string, baseLogo: string | null, quoteLogo: string | null }} P
 * @param {P[]} pools
 * @param {{ waitMs?: number, logos?: typeof tokenLogos }} [options]
 * @returns {Promise<P[]>}
 */
export async function fillMissingLogos(pools, { waitMs = 2500, logos = tokenLogos } = {}) {
  const missing = [];
  for (const p of pools) {
    if (!p.baseLogo) missing.push(p.baseMint);
    if (!p.quoteLogo) missing.push(p.quoteMint);
  }
  if (logoMints(missing).length === 0) return pools;
  let timer;
  const found = await Promise.race([
    logos(missing).catch(() => ({})),
    new Promise((resolve) => { timer = setTimeout(() => resolve({}), waitMs); }),
  ]);
  clearTimeout(timer);
  return pools.map((p) => ({
    ...p,
    baseLogo: p.baseLogo || found[p.baseMint] || null,
    quoteLogo: p.quoteLogo || found[p.quoteMint] || null,
  }));
}
