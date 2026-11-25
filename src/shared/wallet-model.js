/* ──────────────────────────────────────────────────────────────
   MetAgent — Shared Multi-Chain Wallet View Model
   Canonical WalletView { chain, address, positions[], totals,
   coverage } and WalletPosition normalizers shared by both
   background adapters (bg/wallet/solana-lp.js,
   bg/wallet/evm-positions.js) and the unified wallet renderer
   (src/cards/wallet/). Keep free of DOM and window-only code.
   ────────────────────────────────────────────────────────────── */

import { getChain, EVM_CHAIN_SLUGS } from "./chains.js";

const WALLET_DUST_USD = 1.0;

/**
 * Rounded human span of a block count on a chain, from the chain's measured block time
 * ("~14d", "~20h", "~35m"). Returns "" when the chain has no measured block time.
 * @param {string} slug
 * @param {number | null} blocks
 */
function blockSpanLabel(slug, blocks) {
  const sec = getChain(slug)?.logsConfig?.blockTimeSec;
  if (!sec || !Number.isFinite(sec) || sec <= 0 || !blocks || !Number.isFinite(blocks) || blocks <= 0) return "";
  const hours = (blocks * sec) / 3600;
  if (hours >= 48) return `~${Math.round(hours / 24)}d`;
  if (hours >= 1.5) return `~${Math.round(hours)}h`;
  return `~${Math.max(1, Math.round(hours * 60))}m`;
}

// Free-RPC eth_getLogs lookback hint per chain, derived from that chain's configured window and
// measured block time instead of hard-coded, so re-tuning `logsConfig` can never leave a stale
// promise (like Elysium's old "all-time") on screen. Whether a scan really reached the chain's
// first Delta block depends on the live head, so only `evmCoverageNote` can say "all-time".
export const CHAIN_LOG_WINDOW_LABELS = Object.freeze(Object.fromEntries(
  EVM_CHAIN_SLUGS.map((slug) => {
    const cfg = getChain(slug)?.logsConfig;
    const blocks = cfg ? (cfg.maxRange || 0) * (cfg.chunks || 1) : 0;
    return [slug, blockSpanLabel(slug, blocks) || "recent"];
  })
));

export function solanaCoverageNote() {
  return {
    kind: "time",
    label: "1 year",
    text: "Closed history covers the last 1 year (up to 365 days).",
  };
}

function formatBlockCount(n) {
  if (!Number.isFinite(n) || n <= 0) return "";
  return Math.round(n).toLocaleString("en-US");
}

function chainBlockWindow(slug) {
  const c = getChain(slug);
  const cfg = c?.logsConfig;
  if (!cfg) return null;
  const blocks = (cfg.maxRange || 0) * (cfg.chunks || 1);
  return blocks > 0 ? blocks : null;
}

/**
 * What one chain's scan really covered: the live window when the adapter reported one, else the
 * configured estimate. `reachedStart` means the scan went back to the chain's first Delta block.
 * @param {string} slug
 * @param {Record<string, { from: number, to: number, reachedStart: boolean } | null> | null} windows
 */
function chainCoverage(slug, windows) {
  const live = windows ? windows[slug] : null;
  if (live && Number.isFinite(live.from) && Number.isFinite(live.to) && live.to >= live.from) {
    return { blocks: live.to - live.from + 1, reachedStart: !!live.reachedStart };
  }
  return { blocks: chainBlockWindow(slug), reachedStart: false };
}

// "all-time" once the scan reached the first Delta block, else "last N blocks (~Xd)"
function chainCoverageLabel(slug, windows) {
  const { blocks, reachedStart } = chainCoverage(slug, windows);
  if (reachedStart) return "all-time";
  const hint = blockSpanLabel(slug, blocks) || "recent";
  return blocks ? `last ${formatBlockCount(blocks)} blocks (${hint})` : `recent blocks (${hint})`;
}

/**
 * Coverage description for EVM on-chain eth_getLogs windows ("last N blocks", or "all-time" when
 * the scan actually reached the chain's first Delta block).
 * @param {string} target - "all" or an EVM chain slug
 * @param {readonly string[]} [chainsScanned]
 * @param {Record<string, { from: number, to: number, reachedStart: boolean } | null> | null} [windows]
 *   the spans the adapter really scanned, per chain slug; omitted falls back to the config estimate
 */
export function evmCoverageNote(target, chainsScanned = EVM_CHAIN_SLUGS, windows = null) {
  const scanned = (chainsScanned && chainsScanned.length ? chainsScanned : EVM_CHAIN_SLUGS)
    .filter((s) => getChain(s)?.kind === "evm");

  if (target && target !== "all") {
    const c = getChain(target);
    const { blocks, reachedStart } = chainCoverage(target, windows);
    const label = chainCoverageLabel(target, windows);
    return {
      kind: "blocks",
      label,
      blocks,
      text: reachedStart
        ? `Closed events cover all-time on ${c?.name || target}, valued at current prices.`
        : `Closed events cover the ${label} on ${c?.name || target}, valued at current prices.`,
    };
  }

  const parts = scanned.map((s) => {
    const c = getChain(s);
    const { reachedStart } = chainCoverage(s, windows);
    const hint = reachedStart ? "all-time" : (blockSpanLabel(s, chainCoverage(s, windows).blocks) || "recent");
    return `${c?.shortName || s.toUpperCase()} ${hint}`;
  });
  const blockCounts = scanned.map((s) => chainCoverage(s, windows).blocks).filter((b) => b != null);
  const minB = blockCounts.length ? Math.min(...blockCounts) : null;
  const maxB = blockCounts.length ? Math.max(...blockCounts) : null;
  const rangeLabel = minB != null && maxB != null
    ? (minB === maxB ? `last ${formatBlockCount(minB)} blocks` : `last ${formatBlockCount(minB)}–${formatBlockCount(maxB)} blocks`)
    : "last N blocks";
  return {
    kind: "blocks",
    label: rangeLabel,
    blocks: maxB,
    text: `Closed events cover the ${rangeLabel} per chain (${parts.join(" · ")}), valued at current prices.`,
  };
}

/**
 * Wraps a Meteora Solana LP row into the canonical shared WalletPosition model while keeping all
 * existing flat Solana fields intact so existing callers and unit tests keep working unchanged.
 */
export function normalizeSolanaPosition(p) {
  if (!p || typeof p !== "object") return p;
  const [sym0, sym1] = String(p.name || "? / ?").split(" / ");
  const baseSym = p.base?.symbol || sym0 || "?";
  const quoteSym = baseSym === sym0 ? (sym1 || "?") : (sym0 || "?");
  const closed = p.status === "closed";
  const range = p.type === "DLMM"
    ? {
      kind: "bins",
      minPrice: p.minPrice ?? null,
      maxPrice: p.maxPrice ?? null,
      lowerBinId: p.lowerBinId ?? null,
      upperBinId: p.upperBinId ?? null,
      activePrice: p.activePrice ?? null,
      binStep: p.binStep ?? null,
      baseFeePct: p.baseFeePct ?? null,
      depositEntryBin: p.depositEntryBin ?? null,
    }
    : null;

  return {
    ...p,
    id: p.address,
    chain: "solana",
    venue: "meteora",
    poolUrl: p.meteoraUrl,
    tokens: {
      base: { address: p.base?.mint || "", symbol: baseSym },
      quote: { address: "", symbol: quoteSym },
      name: p.name || `${baseSym} / ${quoteSym}`,
    },
    value: {
      usd: closed ? (p.withdrawUsd ?? null) : (p.valueUsd ?? null),
      native: closed ? (p.withdrawSol ?? null) : (p.valueSol ?? null),
      depositUsd: p.depositUsd ?? null,
      depositNative: p.depositSol ?? null,
      withdrawUsd: p.withdrawUsd ?? null,
      withdrawNative: p.withdrawSol ?? null,
      feesUsd: p.feesUsd ?? null,
      feesNative: p.feesSol ?? null,
    },
    pnl: {
      usd: p.pnlUsd ?? null,
      pct: p.pnlPct ?? null,
      native: p.pnlSol ?? null,
      nativePct: p.pnlSolPct ?? null,
    },
    range,
    openedAt: p.createdAt ?? null,
    closedAt: p.closedAt ?? null,
    holdSec: p.holdSec ?? null,
    eventKind: null,
    txHash: null,
    blockNumber: null,
  };
}

/**
 * Wraps an on-chain EVM (Delta / Uniswap V3/V4) open or closed position into the canonical shared
 * WalletPosition model while retaining all flat EVM fields.
 * @param {any} raw
 * @param {{ status: "open" | "closed", nativePrice?: number | null }} opts
 */
export function normalizeEvmPosition(raw, { status, nativePrice = null }) {
  if (!raw || typeof raw !== "object") return raw;
  const chain = getChain(raw.chain);
  const effectiveNativePx = chain?.hasNativeQuote ? nativePrice : 1.0;
  const toNative = (usd) => (
    usd != null && Number.isFinite(usd) && effectiveNativePx && effectiveNativePx > 0
      ? usd / effectiveNativePx
      : null
  );
  const closed = status === "closed";
  const feesUsd = closed ? (raw.feesUsd ?? null) : (raw.unclaimedUsd ?? null);

  return {
    ...raw,
    address: raw.poolAddress || raw.id,
    venue: "delta",
    status,
    inRange: closed ? null : !!raw.inRange,
    pool: raw.poolAddress || "",
    poolUrl: raw.deltaUrl || "",
    name: raw.pairName || `${raw.baseSymbol || "?"} / ${raw.quoteSymbol || "?"}`,
    tokens: {
      base: { address: raw.baseAddr || "", symbol: raw.baseSymbol || "?", amount: raw.baseAmount ?? null },
      quote: { address: raw.quoteAddr || "", symbol: raw.quoteSymbol || "?", amount: raw.quoteAmount ?? null },
      name: raw.pairName || `${raw.baseSymbol || "?"} / ${raw.quoteSymbol || "?"}`,
    },
    value: {
      usd: raw.valueUsd ?? null,
      native: toNative(raw.valueUsd),
      depositUsd: null,
      depositNative: null,
      withdrawUsd: closed ? (raw.withdrawnUsd ?? null) : null,
      withdrawNative: closed ? toNative(raw.withdrawnUsd) : null,
      feesUsd,
      feesNative: toNative(feesUsd),
      unclaimedBase: closed ? null : (raw.unclaimedBase ?? null),
      unclaimedQuote: closed ? null : (raw.unclaimedQuote ?? null),
      feeBase: closed ? (raw.feeBase ?? null) : null,
      feeQuote: closed ? (raw.feeQuote ?? null) : null,
    },
    pnl: null, // On-chain EVM RPC cannot reconstruct historical cost basis / PnL
    range: {
      kind: "rungs",
      downPct: closed ? null : (raw.downPct ?? null),
      upPct: closed ? null : (raw.upPct ?? null),
      nowPct: closed ? null : (raw.nowPct ?? null),
      bars: closed ? [] : (Array.isArray(raw.bars) ? raw.bars : []),
      shape: closed ? null : (raw.shape ?? null),
      rungCount: raw.rungCount || 1,
      source: raw.source || (closed ? "ladder" : "direct"),
      feeTierPct: raw.feeTierPct ?? null,
      minTick: closed ? null : (raw.minTick ?? null),
      maxTick: closed ? null : (raw.maxTick ?? null),
      currentTick: closed ? null : (raw.currentTick ?? null),
    },
    // Dated from the block the position opened or closed at (bg/evm/logs.js), when that block's
    // timestamp was resolvable; null keeps the renderer's "Delta Ladder · N rungs" caption.
    openedAt: raw.openedAt ?? null,
    closedAt: closed ? (raw.closedAt ?? null) : null,
    holdSec: closed ? (raw.holdSec ?? null) : null,
    eventKind: closed ? (raw.eventKind || "closed") : null,
    txHash: closed ? (raw.txHash || null) : null,
    blockNumber: closed ? (raw.blockNumber ?? null) : null,
  };
}

/**
 * Builds the canonical shared WalletView { chain, address, positions[], totals, coverage }.
 * @param {{ chain: string, address: string, positions?: any[], totals?: any, coverage?: any }} opts
 */
export function buildWalletView({ chain, address, positions = [], totals = null, coverage = null }) {
  return {
    chain,
    address,
    positions,
    totals,
    coverage,
  };
}

function isEvmTokenHidden(item, hiddenTokens) {
  if (!Array.isArray(hiddenTokens) || !hiddenTokens.length) return false;
  const baseAddr = String(item.tokens?.base?.address || item.baseAddr || "").toLowerCase();
  const baseSym = String(item.tokens?.base?.symbol || item.baseSymbol || "").toLowerCase();
  const poolAddr = String(item.pool || item.poolAddress || "").toLowerCase();
  return hiddenTokens.some((h) => {
    const k = String(h?.term ?? h?.key ?? "").toLowerCase();
    return !!k && (k === baseAddr || k === baseSym || (poolAddr && k === poolAddr));
  });
}

/**
 * Pure client-side filter for EVM open or closed wallet positions.
 */
export function filterEvmWalletPositions(positions, filter = {}, opts = {}) {
  const list = positions || [];
  const q = String(filter.token ?? filter.search ?? "").trim().replace(/^\$/, "").toLowerCase();
  const tab = opts.status || filter.status || "open";
  const rangeFilter = filter.rangeFilter ?? (tab === "open" && (filter.status === "in" || filter.status === "out") ? filter.status : "all");
  const closedKind = filter.closedKind || "all";
  const kind = filter.kind || "all";
  const hideDust = !!(opts.hideDust ?? filter.hideDust);
  const hiddenTokens = opts.hiddenTokens ?? filter.hide ?? [];

  return list.filter((p) => {
    if (isEvmTokenHidden(p, hiddenTokens)) return false;
    const usd = p.value?.usd ?? p.valueUsd;
    if (hideDust && usd != null && usd < WALLET_DUST_USD) return false;

    if (tab === "closed") {
      if (closedKind === "closed" && p.eventKind !== "closed" && p.eventKind !== "decreased") return false;
      if (closedKind === "fees" && p.eventKind !== "fees") return false;
      if (kind === "v4" && p.version !== "v4") return false;
      if (kind === "v3" && p.version !== "v3") return false;
    } else {
      if (rangeFilter === "in" && !p.inRange) return false;
      if (rangeFilter === "out" && p.inRange) return false;
      if (kind === "v4" && p.version !== "v4") return false;
      if (kind === "v3" && p.version !== "v3") return false;
      if (kind === "ladder" && (p.range?.source || p.source) !== "ladder") return false;
    }

    if (q) {
      const pair = p.tokens?.name || p.pairName || "";
      const baseSym = p.tokens?.base?.symbol || p.baseSymbol || "";
      const quoteSym = p.tokens?.quote?.symbol || p.quoteSymbol || "";
      const baseAddr = p.tokens?.base?.address || p.baseAddr || "";
      const pool = p.pool || p.poolAddress || "";
      const shape = p.range?.shape || p.shape || "";
      const hay = `${pair} ${baseSym} ${quoteSym} ${baseAddr} ${pool} ${shape}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
