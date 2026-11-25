/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: Uniswap V4 PoolKey resolution
   A V4 pool's `tickSpacing` and `hooks` live nowhere on-chain:
   `StateView.getSlot0` exposes neither, and the pool address IS
   the keccak of the PoolKey, so hashing candidates can only ever
   confirm a guess. The PoolManager's `Initialize` log is the one
   authoritative record, and it also carries the PoolKey `fee`
   (keeping the 0x800000 dynamic-fee flag that slot0 hides).

   Two strategies, picked from each chain's measured RPC limits:
     1. Chains whose RPC accepts huge eth_getLogs spans (Robinhood,
        Elysium) get an exact per-pool lookup over full history.
     2. Chains capped at 10k-99k blocks (Base, BNB Chain, Arc) get
        a rolling index of recent Initialize logs, which still
        covers freshly created pools and teaches us the hook
        addresses that let the local keccak check resolve the rest.
   100% public RPC; zero Delta endpoints.
   ────────────────────────────────────────────────────────────── */

import { TOPICS, isV4PoolId, normalizeAddr, padTopicAddress, decodeV4InitializeLog } from "../../shared/evm.js";
import { getChain } from "../../shared/chains.js";
import { createCache } from "../cache.js";
import { fetchLogsRange, logHead, historyChunkCount } from "./logs.js";

// A PoolKey is immutable, so a hit never needs revalidating inside a session.
const poolKeyCache = createCache({ ttl: 6 * 60 * 60e3, max: 3000 });
// Pool ids a full-history lookup found no Initialize log for (wrong chain, or a pruned RPC).
const missCache = createCache({ ttl: 10 * 60e3, max: 500 });
// Rolling-index refresh marker per chain
const indexFresh = createCache({ ttl: 5 * 60e3, max: 10 });

// Hook addresses seen in real Initialize logs, per chain. `resolveV4TickSpacing` can prove a hooked
// pool's tick spacing once it knows the hook, so every indexed pool makes later guesses cheaper.
/** @type {Map<string, Set<string>>} */
const learnedHooks = new Map();

// A chain gets exact per-pool lookups only if reaching its first Delta block costs at most this
// many gated queries. Above that the rolling index is the affordable route.
const MAX_HISTORY_CHUNKS = 12;
// How much of the configured window the rolling index covers (newest first).
const MAX_INDEX_CHUNKS = 4;
// A pool DexScreener has not listed yet is new, so discovery only looks back about this far — but
// "this far in blocks" differs 3x across these chains, so it is derived from each one's block time.
const DISCOVERY_SPAN_SEC = 8 * 3600;
const MAX_DISCOVERY_CHUNKS = 4;

function discoveryChunks(cfg) {
  const maxRange = cfg?.maxRange || 10_000;
  const sec = cfg?.blockTimeSec;
  if (!sec || !Number.isFinite(sec) || sec <= 0) return 1;
  const blocks = DISCOVERY_SPAN_SEC / sec;
  return Math.min(MAX_DISCOVERY_CHUNKS, Math.max(1, Math.ceil(blocks / maxRange)));
}

const keyOf = (chainSlug, poolId) => `${chainSlug}:${String(poolId || "").toLowerCase()}`;

// The EVM contract set of a chain, or null for Solana / a chain without a V4 deployment.
function evmContracts(chainSlug) {
  const c = getChain(chainSlug);
  const contracts = c && c.kind === "evm" ? c.contracts : null;
  return contracts && "v4PoolManager" in contracts ? contracts : null;
}

function rememberHook(chainSlug, hooks) {
  const addr = normalizeAddr(hooks);
  if (!addr || addr === "0x0000000000000000000000000000000000000000") return;
  let set = learnedHooks.get(chainSlug);
  if (!set) {
    set = new Set();
    learnedHooks.set(chainSlug, set);
  }
  if (set.size < 200) set.add(addr);
}

function remember(chainSlug, key) {
  poolKeyCache.set(keyOf(chainSlug, key.poolId), key);
  rememberHook(chainSlug, key.hooks);
}

/**
 * Hook addresses worth testing when hashing a pool id locally: the chain's verified launchpad hooks
 * plus every hook seen in a real `Initialize` log this session.
 * @param {string} chainSlug
 * @returns {string[]}
 */
export function hooksForChain(chainSlug) {
  const contracts = evmContracts(chainSlug);
  const registry = (contracts?.knownV4Hooks || []).map((h) => normalizeAddr(h));
  const learned = learnedHooks.get(chainSlug);
  return [...new Set([...registry, ...(learned ? learned : [])])];
}

/** The PoolKey for `poolId` if it is already known, without any request. */
export function cachedV4PoolKey(chainSlug, poolId) {
  return poolKeyCache.get(keyOf(chainSlug, poolId)) || null;
}

/**
 * Indexes the chain's most recent `Initialize` logs so freshly created pools resolve exactly and
 * their hooks become known. Used on chains where a per-pool history lookup is too expensive.
 * @param {string} chainSlug
 */
async function refreshIndex(chainSlug) {
  const pm = evmContracts(chainSlug)?.v4PoolManager;
  const cfg = getChain(chainSlug)?.logsConfig;
  if (!pm || !cfg || indexFresh.has(chainSlug)) return;
  indexFresh.set(chainSlug, true);

  const head = await logHead(chainSlug, cfg);
  if (head == null) return;
  const maxRange = cfg.maxRange || 10_000;
  const minBlock = cfg.fromBlock || 0;
  const chunks = Math.min(cfg.chunks || 1, MAX_INDEX_CHUNKS);

  const ranges = [];
  let to = head;
  for (let i = 0; i < chunks && to >= minBlock; i++) {
    const from = Math.max(minBlock, to - maxRange + 1);
    ranges.push([from, to]);
    to = from - 1;
  }

  const results = await Promise.all(ranges.map(([from, toBlock]) =>
    fetchLogsRange(chainSlug, { address: pm, topics: [TOPICS.V4_INITIALIZE] }, from, toBlock, cfg)
  ));
  for (const r of results) {
    for (const log of r.logs) {
      const key = decodeV4InitializeLog(log);
      if (key) remember(chainSlug, key);
    }
  }
}

/**
 * Walks back from the head in gated chunks looking for one pool's `Initialize` log. Filtering by
 * the pool id means each query returns at most one log, so this is cheap on chains whose RPC takes
 * multi-million-block spans.
 * @param {string} chainSlug
 * @param {string} poolId
 * @param {number} head
 * @param {number} [maxChunks]
 */
async function lookupPoolKey(chainSlug, poolId, head, maxChunks = MAX_HISTORY_CHUNKS) {
  const pm = evmContracts(chainSlug)?.v4PoolManager;
  const cfg = getChain(chainSlug)?.logsConfig;
  if (!pm || !cfg) return null;
  const maxRange = cfg.maxRange || 10_000;
  const minBlock = cfg.fromBlock || 0;

  let to = head;
  for (let i = 0; i < maxChunks && to >= minBlock; i++) {
    const from = Math.max(minBlock, to - maxRange + 1);
    const { logs } = await fetchLogsRange(
      chainSlug, { address: pm, topics: [TOPICS.V4_INITIALIZE, poolId] }, from, to, cfg
    );
    for (const log of logs) {
      const key = decodeV4InitializeLog(log);
      if (key && key.poolId === poolId) return key;
    }
    to = from - 1;
  }
  return null;
}

/**
 * Resolves the exact PoolKey (currencies, fee, tickSpacing, hooks) for each V4 pool id, from cache
 * where possible and otherwise from the chain's `Initialize` logs. Pool ids that stay unresolved are
 * absent from the result — callers must keep showing "—" for those rather than guessing.
 * `maxChunks` and `maxLookups` bound the request budget: a token page must stay fast, so it asks
 * for a shallow window on a few pools, while a wallet scan can afford to walk further back.
 * @param {string} chainSlug
 * @param {Iterable<string>} poolIds
 * @param {{ maxChunks?: number, maxLookups?: number }} [opts]
 * @returns {Promise<Map<string, { poolId: string, currency0: string, currency1: string, fee: number, tickSpacing: number, hooks: string, dynamicFee: boolean }>>}
 */
export async function v4PoolKeys(chainSlug, poolIds, { maxChunks = MAX_HISTORY_CHUNKS, maxLookups = Infinity } = {}) {
  /** @type {Map<string, any>} */
  const out = new Map();
  const chain = getChain(chainSlug);
  if (!chain || !evmContracts(chainSlug)) return out;

  const wanted = [];
  for (const raw of poolIds || []) {
    const id = String(raw || "").toLowerCase();
    if (!isV4PoolId(id) || out.has(id)) continue;
    const hit = poolKeyCache.get(keyOf(chainSlug, id));
    if (hit) {
      out.set(id, hit);
      continue;
    }
    if (!missCache.has(keyOf(chainSlug, id))) wanted.push(id);
  }
  if (!wanted.length) return out;

  const cfg = chain.logsConfig;
  const head = await logHead(chainSlug, cfg);
  if (head == null) return out;

  if (historyChunkCount(cfg, head) <= maxChunks) {
    // Exact: one filtered lookup per pool, sequentially through the chain's log gate.
    for (const id of wanted.slice(0, maxLookups)) {
      const key = await lookupPoolKey(chainSlug, id, head, maxChunks);
      if (key) {
        remember(chainSlug, key);
        out.set(id, key);
      } else {
        missCache.set(keyOf(chainSlug, id), true);
      }
    }
    return out;
  }

  await refreshIndex(chainSlug);
  for (const id of wanted) {
    const hit = poolKeyCache.get(keyOf(chainSlug, id));
    if (hit) out.set(id, hit);
  }
  return out;
}

/**
 * Every V4 pool the chain initialised with `tokenAddr` on either side, within the newest slice of
 * the chain's log window. `Initialize` indexes both currencies, so this finds hooked pools exactly
 * — which hashing candidate PoolKeys never can, and 9 in 10 new Base V4 pools have a hook. One
 * window chunk is enough for the pre-DexScreener case: those pools are minutes to hours old.
 * @param {string} chainSlug
 * @param {string} tokenAddr
 * @returns {Promise<Array<{ poolId: string, currency0: string, currency1: string, fee: number, tickSpacing: number, hooks: string, dynamicFee: boolean }>>}
 */
export async function v4PoolsForToken(chainSlug, tokenAddr) {
  const pm = evmContracts(chainSlug)?.v4PoolManager;
  const cfg = getChain(chainSlug)?.logsConfig;
  const token = normalizeAddr(tokenAddr);
  if (!pm || !cfg || !token) return [];

  const head = await logHead(chainSlug, cfg);
  if (head == null) return [];
  const maxRange = cfg.maxRange || 10_000;
  const minBlock = cfg.fromBlock || 0;
  const topic = padTopicAddress(token);

  // Chunk to the RPC's own range limit rather than letting one oversized query be refused first.
  const ranges = [];
  let to = head;
  for (let i = 0; i < discoveryChunks(cfg) && to >= minBlock; i++) {
    const from = Math.max(minBlock, to - maxRange + 1);
    ranges.push([from, to]);
    to = from - 1;
  }

  // The token can be either currency, and currencies are sorted by address, so ask for both slots.
  const answers = await Promise.all(ranges.flatMap(([from, toBlock]) => [
    fetchLogsRange(chainSlug, { address: pm, topics: [TOPICS.V4_INITIALIZE, null, topic] }, from, toBlock, cfg),
    fetchLogsRange(chainSlug, { address: pm, topics: [TOPICS.V4_INITIALIZE, null, null, topic] }, from, toBlock, cfg),
  ]));

  /** @type {Map<string, any>} */
  const found = new Map();
  for (const answer of answers) {
    for (const log of answer.logs) {
      const key = decodeV4InitializeLog(log);
      if (!key || found.has(key.poolId)) continue;
      if (key.currency0 !== token && key.currency1 !== token) continue;
      remember(chainSlug, key);
      found.set(key.poolId, key);
    }
  }
  return [...found.values()];
}
