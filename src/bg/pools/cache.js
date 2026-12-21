// Pool-scan LRU caches, storage.session mirrors & monotonic payload sequence
import { KEYS } from "../../shared/protocol.js";
import { createCache, sessionMirror } from "../cache.js";

const SEARCH_REUSE_MS = 5000, SEQ_MIRROR_INTERVAL_MS = 15_000, RECENT_MIRROR_INTERVAL_MS = 15_000;
const save = () => warm.save();

export const knownMints = createCache({ max: 500, onChange: save });
export const pairMints = createCache({ max: 500, onChange: save });
export const mintSecurity = createCache({ ttl: (d) => (d.rpcFailed ? 30e3 : 5 * 60e3), max: 200, onChange: save });
export const recentResults = createCache({ ttl: 60e3, max: 25 });
export const justSettled = createCache({ ttl: 1200, max: 50 });
export const datapiPools = createCache({ ttl: (info) => (info ? 4e3 : 15e3), max: 200 });
export const searchAnswers = createCache({ ttl: (answer) => (answer ? SEARCH_REUSE_MS : 0), max: 50 });
export const refinedTop10 = createCache({ ttl: (v) => (v != null ? 5 * 60e3 : 30e3), max: 100 });
// A pump.fun launch never changes: keep it a day. Another launchpad: an hour. Lookup failed: retry after 60 s.
export const launchOrigins = createCache({
  ttl: (v) => (v?.launchpad === "pump" ? 24 * 3600e3 : v ? 3600e3 : 60e3), max: 300, onChange: save,
});

let lastSeqMirrorAt = -Infinity, lastSeq = 0;
const seqCache = createCache({
  max: 1,
  onChange: () => {
    const now = Date.now();
    if (now >= lastSeqMirrorAt && now - lastSeqMirrorAt < SEQ_MIRROR_INTERVAL_MS) return;
    lastSeqMirrorAt = now;
    warm.save();
  },
});

function syncLastSeq() {
  const savedSeq = seqCache.get("last");
  if (Number.isFinite(savedSeq)) lastSeq = Math.max(lastSeq, savedSeq);
  for (const [, val] of recentResults.rows()) if (Number.isFinite(val?.seq)) lastSeq = Math.max(lastSeq, val.seq);
}

export const nextSeq = () => {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  seqCache.set("last", lastSeq);
  return lastSeq;
};

const warm = sessionMirror(KEYS.warmCache, {
  mints: { cache: knownMints }, pairs: { cache: pairMints }, mintSecurity: { cache: mintSecurity }, launches: { cache: launchOrigins }, seq: { cache: seqCache },
}, { onRestore: syncLastSeq });

let lastRecentMirrorAt = -Infinity;
const recentMirror = sessionMirror(KEYS.recentResults, { results: { cache: recentResults, rows: 10 } }, { onRestore: syncLastSeq });

export function maybeMirrorRecent(isNew) {
  const now = Date.now();
  if (!isNew && now >= lastRecentMirrorAt && now - lastRecentMirrorAt < RECENT_MIRROR_INTERVAL_MS) return;
  lastRecentMirrorAt = now;
  recentMirror.save();
}

let cachesRestored = false;
export const cachesReady = Promise.all([warm.ready, recentMirror.ready]).finally(() => { cachesRestored = true; });
export const whenCachesReady = (fn) => (cachesRestored ? fn() : cachesReady.then(fn));
export const rememberMint = (addr) => { if (!knownMints.has(addr)) knownMints.set(addr, true); };
export const rememberPair = (pairAddr, mint) => { if (pairMints.get(pairAddr) !== mint) pairMints.set(pairAddr, mint); };

const immutablePoolTokens = createCache({ ttl: 10 * 60e3, max: 300 });

export function notePoolTokens(type, address, info) {
  if (!address || !info?.token_x?.address || !info?.token_y?.address) return;
  if (info.token_x.decimals == null || info.token_y.decimals == null) return;
  const side = (t) => ({ mint: t.address, symbol: t.symbol, decimals: t.decimals, verified: !!t.is_verified });
  const binStep = Number(info.pool_config?.bin_step ?? info.bin_step ?? info.pool_config?.tick_spacing ?? info.tick_spacing);
  immutablePoolTokens.set(`${type}:${address}`, { tokenX: side(info.token_x), tokenY: side(info.token_y), binStep: binStep > 0 ? binStep : null });
}

/** @param {string} type @param {string} address */
export const getCachedPoolTokens = (type, address) => immutablePoolTokens.get(`${type}:${address}`) || null;

export const clusterEpoch = createCache({
  ttl: (info) => (!info ? 0 : Number.isFinite(info.slotsRemaining) && info.slotsRemaining >= 0
    ? Math.min(30 * 60e3, Math.max(60e3, Math.round(info.slotsRemaining * 350))) : 10 * 60e3),
  max: 1,
});
