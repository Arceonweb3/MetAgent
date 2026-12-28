// Background Jupiter token logos fetched via proxy /v1/token-logos & cached in storage.local
import { PROXY_URL, KEYS, isObj } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { jupiterLogoUrl, savedLogos } from "../shared/logos.js";
import { request, TIMEOUTS } from "./http.js";
import { installId } from "./token-data.js";

export { jupiterLogoUrl };
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PER_CALL = 100, MAX_MINTS = 200, MAX_REMEMBERED = 3000;
const LOGO_TTL_MS = 24 * 60 * 60 * 1000, NONE_TTL_MS = 60 * 60 * 1000, SAVE_DELAY_MS = 200;

/** @type {Map<string, { logo: string | null, expires: number }>} */
const remembered = new Map();
/** @type {Map<string, Promise<string | null>>} */
const inFlight = new Map();
/** @type {Promise<void> | null} */
let loaded = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let saveTimer;

export function resetTokenLogos() {
  remembered.clear();
  inFlight.clear();
  loaded = null;
  clearTimeout(saveTimer);
  saveTimer = undefined;
}

function loadSaved() {
  loaded ??= extStorage.get(KEYS.tokenLogos).then((got) => {
    for (const [mint, entry] of savedLogos(got?.[KEYS.tokenLogos], Date.now())) {
      if (!remembered.has(mint) && remembered.size < MAX_REMEMBERED) remembered.set(mint, entry);
    }
  }, () => {});
  return loaded;
}

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    const now = Date.now(), out = {};
    for (const [mint, e] of remembered) if (e.expires > now) out[mint] = e;
    extStorage.set({ [KEYS.tokenLogos]: out }).catch(() => {});
  }, SAVE_DELAY_MS);
}

export function logoMints(list, max = MAX_MINTS) {
  if (!Array.isArray(list)) return [];
  /** @type {Set<string>} */
  const seen = new Set();
  for (const m of list) {
    if (typeof m === "string" && SOLANA_ADDRESS.test(m)) {
      seen.add(m);
      if (seen.size >= max) break;
    }
  }
  return [...seen];
}

function remember(mint, logo, now) {
  remembered.delete(mint);
  if (remembered.size >= MAX_REMEMBERED) remembered.delete(remembered.keys().next().value);
  remembered.set(mint, { logo, expires: now + (logo ? LOGO_TTL_MS : NONE_TTL_MS) });
}

async function askProxy(mints, timeout) {
  /** @type {Record<string, string | null>} */
  const chunkOut = {};
  try {
    const res = await request(`${PROXY_URL}/v1/token-logos?mints=${mints.join(",")}`, {
      timeout,
      headers: { "X-MetAgent-Install": await installId() },
    });
    const logos = res.ok && isObj(res.json?.logos) ? res.json.logos : null;
    if (!logos) return chunkOut;
    const now = Date.now();
    for (const m of mints) {
      const logo = jupiterLogoUrl(Object.hasOwn(logos, m) ? logos[m] : null);
      chunkOut[m] = logo;
      remember(m, logo, now);
    }
    saveSoon();
  } catch {}
  return chunkOut;
}

/** @param {unknown} list @param {{ timeout?: number }} [options] @returns {Promise<Record<string, string | null>>} */
export async function tokenLogos(list, { timeout = TIMEOUTS.tokenLogos } = {}) {
  const mints = logoMints(list);
  /** @type {Record<string, string | null>} */
  const out = {};
  if (mints.length) await loadSaved();
  const now = Date.now(), missing = [];
  /** @type {Array<[string, Promise<string | null>]>} */
  const joined = [];
  for (const m of mints) {
    out[m] = null;
    const hit = remembered.get(m);
    if (hit && hit.expires > now) out[m] = hit.logo;
    else if (inFlight.has(m)) joined.push([m, /** @type {Promise<string | null>} */ (inFlight.get(m))]);
    else missing.push(m);
  }
  const calls = joined.map(([m, mp]) => mp.then((logo) => { out[m] = logo; }));
  for (let i = 0; i < missing.length; i += PER_CALL) {
    const chunk = missing.slice(i, i + PER_CALL), p = askProxy(chunk, timeout);
    for (const m of chunk) {
      const mp = p.then((c) => (Object.hasOwn(c, m) ? c[m] : null));
      inFlight.set(m, mp);
      mp.finally(() => { if (inFlight.get(m) === mp) inFlight.delete(m); });
    }
    calls.push(p.then((c) => { Object.assign(out, c); }));
  }
  await Promise.all(calls);
  return out;
}

/**
 * @template {{ baseMint: string, quoteMint: string, baseLogo: string | null, quoteLogo: string | null }} P
 * @param {P[]} pools @param {{ waitMs?: number, logos?: typeof tokenLogos }} [options] @returns {Promise<P[]>}
 */
export async function fillMissingLogos(pools, { waitMs = 2500, logos = tokenLogos } = {}) {
  const missing = [];
  for (const p of pools) { if (!p.baseLogo) missing.push(p.baseMint); if (!p.quoteLogo) missing.push(p.quoteMint); }
  if (!logoMints(missing).length) return pools;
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
