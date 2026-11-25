/* ──────────────────────────────────────────────────────────────
   MetAgent — Background: gated public-EVM `eth_getLogs` access
   One place that knows every public RPC's real limits: the
   per-chain burst gate, the configured lookback window, adaptive
   range halving, and which endpoint serves logs for a chain.
   Shared by the wallet adapter (bg/wallet/evm-positions.js) and
   the V4 PoolKey resolver (bg/evm/poolkeys.js), so their queries
   can never exceed one chain's measured burst limit together.
   ────────────────────────────────────────────────────────────── */

import { sleep } from "../../shared/protocol.js";
import { getChain } from "../../shared/chains.js";
import { evmRpc, pausedMs } from "../http.js";
import { createCache } from "../cache.js";

// A public RPC answers eth_getLogs for one chain only so fast; every windowed query for a chain
// shares one gate, so the LadderManager and PosM scans that run in parallel can't exceed the
// endpoint's measured burst limit (Robinhood rate-limits above 1 in-flight log query, Arc above 2).
const logGates = new Map();

function chainLogGate(chainSlug, concurrency, delayMs) {
  let gate = logGates.get(chainSlug);
  if (!gate) {
    gate = makeGate(Math.max(1, concurrency || 4), Math.max(0, delayMs || 0));
    logGates.set(chainSlug, gate);
  }
  return gate;
}

function makeGate(limit, delayMs) {
  let active = 0;
  /** @type {Array<() => void>} */
  const waiting = [];
  const release = () => {
    active--;
    const next = waiting.shift();
    if (next) {
      if (delayMs) setTimeout(next, delayMs);
      else next();
    }
  };
  return {
    /** @param {() => Promise<any>} fn */
    async run(fn) {
      if (active >= limit) await new Promise((resolve) => waiting.push(() => resolve(undefined)));
      active++;
      try {
        return await fn();
      } finally {
        release();
      }
    },
  };
}

// How often a failed range is halved and retried. A null answer can mean "range too large",
// "too many logs in one answer" or a transient failure — all three get smaller with a split.
const LOG_SPLIT_DEPTH = 2;
// Longest a single chunk waits out an HTTP 429 pause before giving up and reporting partial.
// A public RPC can pause itself for 30s; blocking a whole wallet scan on that is worse than
// saying honestly that the window wasn't fully covered.
const MAX_PAUSE_WAIT_MS = 3_000;

// The endpoints that serve this chain's logs, in preference order.
const logUrls = (chainSlug, logsConfig) => logsConfig?.rpcs || getChain(chainSlug)?.rpcs || [];

// How long until the first of those endpoints is allowed to be asked again (0 = right now).
function pauseWait(urls) {
  let soonest = Infinity;
  for (const url of urls) soonest = Math.min(soonest, pausedMs(url));
  return Number.isFinite(soonest) ? soonest : 0;
}

/**
 * One gated `eth_getLogs` over [`from`, `toBlock`], halved and retried up to `LOG_SPLIT_DEPTH`
 * times when the RPC refuses it. A null answer can mean "range too large", "too many logs in one
 * answer" or a transient failure — all three get smaller with a split.
 * @param {string} chainSlug
 * @param {object} filter - address/topics part of the eth_getLogs filter
 * @param {number} from
 * @param {number} toBlock
 * @param {any} logsConfig
 * @returns {Promise<{ logs: any[], failed: boolean }>}
 */
export async function fetchLogsRange(chainSlug, filter, from, toBlock, logsConfig, depth = 0) {
  const logRpcs = logsConfig?.rpcs ? { rpcs: logsConfig.rpcs } : undefined;
  const gate = chainLogGate(chainSlug, logsConfig?.concurrency, logsConfig?.delayMs);
  // A 429 on one chunk pauses the whole host in http.js. Waiting that out keeps the rest of the
  // history from being silently written off as "no logs here".
  const wait = pauseWait(logUrls(chainSlug, logsConfig));
  if (wait > 0 && wait <= MAX_PAUSE_WAIT_MS) await sleep(wait + 50);
  const res = await gate.run(() => evmRpc(chainSlug, "eth_getLogs", [{
    ...filter,
    fromBlock: "0x" + from.toString(16),
    toBlock: "0x" + toBlock.toString(16),
  }], logRpcs));
  if (Array.isArray(res)) return { logs: res, failed: false };
  if (depth >= LOG_SPLIT_DEPTH || toBlock <= from) return { logs: [], failed: true };
  // A refusal is just as often "slow down" as "too much data" — public RPCs answer both with an
  // error and no reason. Backing off first means a rate-limited chunk isn't written off as missing
  // history, which would quietly shrink the coverage the wallet view reports.
  await sleep(Math.max(120, logsConfig?.delayMs || 0) * (depth + 1));
  const mid = from + Math.floor((toBlock - from) / 2);
  const halves = await Promise.all([
    fetchLogsRange(chainSlug, filter, from, mid, logsConfig, depth + 1),
    fetchLogsRange(chainSlug, filter, mid + 1, toBlock, logsConfig, depth + 1),
  ]);
  return {
    logs: [...halves[0].logs, ...halves[1].logs],
    failed: halves[0].failed || halves[1].failed,
  };
}

/** The chain's current head block, read from the endpoint that also serves its logs. */
export async function logHead(chainSlug, logsConfig) {
  const logRpcs = logsConfig?.rpcs ? { rpcs: logsConfig.rpcs } : undefined;
  const headHex = await evmRpc(chainSlug, "eth_blockNumber", [], logRpcs);
  const head = typeof headHex === "string" ? parseInt(headHex, 16) : NaN;
  return Number.isFinite(head) && head > 0 ? head : null;
}

/**
 * Fetches `filter`'s logs over the chain's configured lookback, one gated chunk at a time.
 * Resolves the logs plus the exact span actually covered, so the coverage note can state what was
 * really scanned instead of a hard-coded guess.
 */
export async function fetchLogsWindowed(chainSlug, filter, logsConfig) {
  const head = await logHead(chainSlug, logsConfig);
  if (head == null) {
    return { logs: [], partial: true, head: 0, scannedFrom: null, scannedTo: null, reachedStart: false };
  }

  const maxRange = logsConfig?.maxRange || 10_000;
  const maxChunks = logsConfig?.chunks || 2;
  const minBlock = logsConfig?.fromBlock || 0;

  const ranges = [];
  let to = head;
  for (let i = 0; i < maxChunks && to >= minBlock; i++) {
    const from = Math.max(minBlock, to - maxRange + 1);
    ranges.push([from, to]);
    to = from - 1;
  }

  const results = await Promise.all(
    ranges.map(([from, toBlock]) => fetchLogsRange(chainSlug, filter, from, toBlock, logsConfig))
  );

  const logs = [];
  let anyFailed = false;
  for (const r of results) {
    logs.push(...r.logs);
    if (r.failed) anyFailed = true;
  }
  // Only a window that both spanned back to the first Delta block AND got an answer for every
  // chunk may call itself complete: a refused chunk is missing history, not empty history.
  const reachedStart = to < minBlock && !anyFailed;
  const partial = anyFailed || to >= minBlock;
  return {
    logs,
    partial,
    head,
    scannedFrom: ranges.length ? ranges[ranges.length - 1][0] : head,
    scannedTo: head,
    reachedStart,
  };
}

// A mined block's timestamp never changes, so it is cached for the whole session.
const blockTimeCache = createCache({ ttl: 12 * 60 * 60e3, max: 2000 });
// Bound on how many distinct blocks one scan will date, newest first.
const MAX_BLOCK_TIMESTAMPS = 24;

/**
 * Unix timestamps (seconds) for block numbers, from cache where possible. Positions carry the block
 * they opened or closed at; without this they can only say "recent log" where Solana says "3d ago".
 * @param {string} chainSlug
 * @param {Iterable<number>} blockNumbers
 * @param {any} logsConfig
 * @returns {Promise<Map<number, number>>}
 */
export async function blockTimestamps(chainSlug, blockNumbers, logsConfig) {
  /** @type {Map<number, number>} */
  const out = new Map();
  const missing = [];
  for (const raw of blockNumbers || []) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0 || out.has(n)) continue;
    const hit = blockTimeCache.get(`${chainSlug}:${n}`);
    if (hit != null) out.set(n, hit);
    else missing.push(n);
  }
  if (!missing.length) return out;

  // Newest first: the rows a user looks at are the recent ones.
  missing.sort((a, b) => b - a);
  const wanted = missing.slice(0, MAX_BLOCK_TIMESTAMPS);
  const gate = chainLogGate(chainSlug, logsConfig?.concurrency, logsConfig?.delayMs);
  const logRpcs = logsConfig?.rpcs ? { rpcs: logsConfig.rpcs } : undefined;
  const results = await Promise.all(wanted.map((n) => gate.run(() =>
    evmRpc(chainSlug, "eth_getBlockByNumber", ["0x" + n.toString(16), false], logRpcs)
  )));
  for (let i = 0; i < wanted.length; i++) {
    const tsHex = results[i]?.timestamp;
    const ts = typeof tsHex === "string" ? parseInt(tsHex, 16) : NaN;
    if (Number.isFinite(ts) && ts > 0) {
      blockTimeCache.set(`${chainSlug}:${wanted[i]}`, ts);
      out.set(wanted[i], ts);
    }
  }
  return out;
}

/**
 * How many windowed chunks it takes to reach `fromBlock` from the head on this chain. Chains whose
 * public RPC accepts huge spans (Robinhood, Elysium) can afford a full-history lookup; chains
 * capped at 10k–99k blocks (BSC, Base, Arc) cannot and need the rolling index instead.
 * @param {any} logsConfig
 * @param {number} head
 */
export function historyChunkCount(logsConfig, head) {
  const maxRange = logsConfig?.maxRange || 10_000;
  const minBlock = logsConfig?.fromBlock || 0;
  if (!Number.isFinite(head) || head <= minBlock) return 0;
  return Math.ceil((head - minBlock + 1) / maxRange);
}
