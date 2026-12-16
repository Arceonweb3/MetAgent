import { toFiniteNumber, roundBaseFee } from "./shared/protocol.js";

export const cleanZero = (val, eps = 0.05) => (Math.abs(val) < eps ? 0 : val);

export function formatUSD(val) {
  const num = toFiniteNumber(val);
  if (num == null) return "—";
  if (num <= -0.001) return `-${formatUSD(-num)}`;
  if (num < 0.001) return "$0.00";
  // Step up at the .toFixed(2) rounding boundary so 999.999 shows "$1.00K"
  if (num >= 999_995_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 999_995) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 999.995) return `$${(num / 1_000).toFixed(2)}K`;
  return num >= 0.01 ? `$${num.toFixed(2)}` : "<$0.01";
}

export function formatFeeRate(pct) {
  const num = toFiniteNumber(pct);
  if (num == null || num <= 0) return "—";
  return num >= 1000 ? `${Math.round(num).toLocaleString("en-US")}%` : `${num.toFixed(2)}%`;
}

export function formatBaseFee(pct) {
  const num = roundBaseFee(pct);
  return num == null ? "—" : `${num}%`;
}

export function formatPctChange(val) {
  const raw = toFiniteNumber(val);
  if (raw == null) return "";
  const pct = cleanZero(raw);
  const cls = pct >= 0 ? "metagent-green" : "metagent-red";
  return `<span class="${cls}">${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%</span>`;
}

export const truncateAddr = (addr) => (addr ? `${addr.slice(0, 4)}...${addr.slice(-4)}` : "");
