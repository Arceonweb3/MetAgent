/* ──────────────────────────────────────────────────────────────
   MetAgent — Formatting Helpers
   Numeric, price, percentage, and address formatters
   ────────────────────────────────────────────────────────────── */

import { toFiniteNumber } from "./shared/protocol.js";

export function formatUSD(val) {
  const num = toFiniteNumber(val);
  if (num == null) return "—";
  // A loss keeps its sign; an amount that rounds to $0.00 shows none
  if (num <= -0.001) return `-${formatUSD(-num)}`;
  if (num < 0.001) return "$0.00";
  // Step up at the .toFixed(2) rounding boundary so 999.999 shows "$1.00K" instead of "$1000.00"
  if (num >= 999_995_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 999_995) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 999.995) return `$${(num / 1_000).toFixed(2)}K`;
  if (num >= 0.01) return `$${num.toFixed(2)}`;
  return "<$0.01";
}

export function formatFeeRate(pct, { allowZero = false } = {}) {
  const num = toFiniteNumber(pct);
  if (num == null || (allowZero ? num < 0 : num <= 0)) return "—";
  if (num >= 1000) return `${Math.round(num).toLocaleString("en-US")}%`;
  return `${num.toFixed(2)}%`;
}

export function formatPctChange(val) {
  const raw = toFiniteNumber(val); // API values may arrive as strings
  if (raw == null) return "";
  const pct = Math.abs(raw) < 0.05 ? 0 : raw; // avoid "-0.0%"
  const sign = pct >= 0 ? "+" : "";
  const cls = pct >= 0 ? "metagent-green" : "metagent-red";
  return `<span class="${cls}">${sign}${pct.toFixed(1)}%</span>`;
}

export function truncateAddr(addr) {
  if (!addr) return "";
  if ((addr.startsWith("0x") || addr.startsWith("0X")) && addr.length >= 12) {
    return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  }
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
}
