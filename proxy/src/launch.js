// Launch origin of a token: finds its create transaction (the mint's oldest transaction, via Helius
// getTransactionsForAddress sorted ascending) and matches it against known launch-tool fingerprints.
// Research, call counts and sample data: docs/proxima-detection.md.

const HELIUS_RPC = "https://mainnet.helius-rpc.com/";
const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const PUMP_CREATE_LOG = /^Program log: Instruction: Create(V2)?$/;
const UPSTREAM_TIMEOUT_MS = 8_000;
const OTHER_TTL_SEC = 30 * 86400, NOT_INDEXED_TTL_SEC = 300;

/** Bump when FINGERPRINTS changes, so cached results from an older list are recomputed. */
export const FINGERPRINT_VERSION = 1;

/** @type {{ id: string, launchpad: string, lookupTables: string[] }[]} */
export const FINGERPRINTS = [
  // Lookup table loaded by every Rick-marked Proxima pump.fun create in our sample (13/13, 1/7 false positives).
  { id: "proxima", launchpad: "pump", lookupTables: ["Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP"] },
];

const isString = (v) => typeof v === "string";

/**
 * Classifies a token's first transaction (Helius / getTransaction "json" encoding).
 * @param {any} tx @param {string} mint
 */
export function classifyLaunch(tx, mint) {
  const message = tx?.transaction?.message, meta = tx?.meta;
  const signature = tx?.transaction?.signatures?.[0];
  const base = { mint, fingerprintVersion: FINGERPRINT_VERSION };
  if (!message || !meta || !isString(signature) || meta.err) return { ...base, launchpad: "other", matches: [] };

  const staticKeys = Array.isArray(message.accountKeys) ? message.accountKeys.filter(isString) : [];
  const loaded = meta.loadedAddresses || {};
  const keys = new Set([...staticKeys, ...(loaded.writable || []), ...(loaded.readonly || [])].filter(isString));
  const logs = Array.isArray(meta.logMessages) ? meta.logMessages : [];
  const isPumpCreate = keys.has(PUMP_PROGRAM) && keys.has(mint) && logs.some((l) => isString(l) && PUMP_CREATE_LOG.test(l));
  if (!isPumpCreate) return { ...base, launchpad: "other", matches: [] };

  const lookupTables = (Array.isArray(message.addressTableLookups) ? message.addressTableLookups : [])
    .map((l) => l?.accountKey).filter(isString);
  const matches = FINGERPRINTS
    .filter((f) => f.launchpad === "pump" && f.lookupTables.some((t) => lookupTables.includes(t)))
    .map((f) => f.id);
  return {
    ...base,
    launchpad: "pump",
    createSignature: signature,
    createdAt: Number.isFinite(tx.blockTime) ? tx.blockTime : null,
    creator: staticKeys[0] || null,
    lookupTables,
    matches,
  };
}

/** @param {string} mint @param {Record<string, any>} env @returns {Promise<{ status: number, body?: string }>} */
async function fetchFirstTransaction(mint, env) {
  const key = String(env.HELIUS_API_KEY);
  const res = await fetch(`${HELIUS_RPC}?api-key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "MetAgent-Proxy/1.0" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "getTransactionsForAddress",
      params: [mint, { sortOrder: "asc", limit: 1, transactionDetails: "full", encoding: "json", maxSupportedTransactionVersion: 1 }],
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  const text = res.ok ? await res.text() : "";
  return { status: res.status, body: text };
}

/**
 * Looks the launch up in KV, otherwise asks Helius once and stores the result.
 * Returns the JSON body to serve, or an upstream status when Helius failed (never cached).
 * @param {string} mint @param {Record<string, any>} env @param {{ waitUntil(p: Promise<any>): void }} ctx
 * @returns {Promise<{ ok: true, body: string, source: string } | { ok: false, status: number }>}
 */
export async function lookupLaunch(mint, env, ctx) {
  const kvKey = `launch:${mint}`;
  const cached = await env.LAUNCH_CACHE.get(kvKey, "json");
  if (cached && cached.fingerprintVersion === FINGERPRINT_VERSION) return { ok: true, body: JSON.stringify(cached), source: "HIT-KV" };

  const started = Date.now();
  let upstream;
  try { upstream = await fetchFirstTransaction(mint, env); }
  catch { console.log(JSON.stringify({ event: "upstream", route: "token_launch", status: 0, ms: Date.now() - started })); return { ok: false, status: 504 }; }

  let tx = null, rpcError = upstream.status !== 200;
  if (!rpcError) {
    try {
      const parsed = JSON.parse(upstream.body || "");
      if (parsed?.error || !Array.isArray(parsed?.result?.data)) rpcError = true;
      else tx = parsed.result.data[0] ?? null;
    } catch { rpcError = true; }
  }
  console.log(JSON.stringify({ event: "upstream", route: "token_launch", status: upstream.status, rpcError, ms: Date.now() - started }));
  if (rpcError) return { ok: false, status: upstream.status === 429 ? 429 : 502 };

  const result = classifyLaunch(tx, mint);
  const body = JSON.stringify(result);
  // A pump.fun create never changes: keep it. Another launchpad: 30 days. No transaction yet (Helius still
  // indexing a brand-new mint): 5 minutes, so the token is checked again soon.
  const options = result.launchpad === "pump" ? {} : { expirationTtl: tx ? OTHER_TTL_SEC : NOT_INDEXED_TTL_SEC };
  ctx.waitUntil(env.LAUNCH_CACHE.put(kvKey, body, options));
  return { ok: true, body, source: "MISS" };
}
