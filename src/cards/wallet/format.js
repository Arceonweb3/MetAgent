import { SYMBOL_RE, WALLET_LP_MAX_PAGE } from "../../shared/protocol.js";
import { isPublicKey } from "../../shared/solana.js";
import { formatUSD, cleanZero } from "../../formatters.js";

export const RANGES = [
  ["24h", "24H", "the last 24 hours"],
  ["7d", "7D", "the last 7 days"],
  ["30d", "30D", "the last 30 days"],
  ["90d", "90D", "the last 90 days"],
  ["all", "All", ""],
];
export const STATUSES = [["open", "Open"], ["closed", "Closed"]];
export const UNITS = [["usd", "USD"], ["sol", "SOL"]];
export const HINT = "Type dates as DD.MM.YYYY (15.11 means this year). Leave one side empty for an open end.";

const DUST = { usd: 0.01, sol: 0.0001 };

function formatSol(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a < DUST.sol) return "0 SOL";
  const digits = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return `${v < 0 ? "-" : ""}${a.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} SOL`;
}

export const money = (v, unit) => (unit === "sol" ? formatSol(v) : formatUSD(v));

export function signed(v, unit) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (Math.abs(v) < DUST[unit]) return unit === "sol" ? "0 SOL" : "$0.00";
  return `${v < 0 ? "-" : "+"}${money(Math.abs(v), unit)}`;
}

export function signedPct(v) {
  if (v == null || !Number.isFinite(v)) return "";
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  if (Math.abs(v) < 0.5 * 10 ** -digits) return "0.00%";
  return `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(digits)}%`;
}

export const pnlClass = (v, unit) => (v == null || Math.abs(v) < DUST[unit] ? "" : v > 0 ? "metagent-green" : "metagent-red");
export const inUnit = (o, field, unit) => o?.[`${field}${unit === "sol" ? "Sol" : "Usd"}`] ?? null;
export const pctInUnit = (p, unit) => (unit === "sol" ? p.pnlSolPct : p.pnlPct);

export function formatDuration(sec) {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "—";
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

export const ago = (unix) => (unix == null ? "—" : `${formatDuration(Math.max(0, Date.now() / 1000 - unix))} ago`);
export const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function parseWalletDay(text, now = new Date()) {
  const t = String(text || "").trim();
  if (!t) return "";
  let d, m, y, match;
  if ((match = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, y, m, d] = match;
  else if ((match = t.match(/^(\d{1,2})[.\/\- ](\d{1,2})(?:[.\/\- ](\d{2}|\d{4}))?\.?$/))) [, d, m, y] = match;
  else if ((match = t.match(/^(\d{2})(\d{2})(\d{4})$/))) [, d, m, y] = match;
  else return null;
  y = y == null ? now.getFullYear() : Number(y) + (String(y).length === 2 ? 2000 : 0);
  const date = new Date(y, Number(m) - 1, Number(d));
  if (date.getFullYear() !== y || date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) return null;
  return isoDay(date);
}

export const walletDayText = (value) => (value ? value.split("-").reverse().join(".") : "");
export const shortDay = (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
export const rangePct = (v) => {
  const c = cleanZero(v);
  return c === 0 ? "0%" : `${c < 0 ? "−" : "+"}${Math.abs(c) >= 100 ? Math.abs(c).toFixed(0) : Math.abs(c).toFixed(1)}%`;
};

export function tokenInput(value) {
  const text = value.trim().replace(/^\$/, "");
  if (!text) return "";
  return isPublicKey(text) || SYMBOL_RE.test(text) ? text : null;
}

export const isFiltered = (f) => !!f.token || !!f.hide?.length || f.range !== "all";
export const rangeShort = (f) => (f.range === "custom" ? "range" : RANGES.find(([v]) => v === f.range)?.[1] || "All");
export const joinList = (items) => {
  const a = items || [];
  return a.length <= 1 ? a[0] || "" : a.length === 2 ? `${a[0]} and ${a[1]}` : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
};

export function countingText(s, stopped) {
  if (stopped || (s.capped && s.countable === false)) return "partial";
  const p = s.progress;
  return p?.total ? `counting… ${Math.min(99, Math.floor((p.done / p.total) * 100))}%` : "counting…";
}

export function walletPageNumbers(page, pages) {
  const end = Math.min(pages ?? WALLET_LP_MAX_PAGE, WALLET_LP_MAX_PAGE);
  if (end <= 1) return [];
  const hi = Math.min(end, Math.max(2, page - 1) + 3);
  const lo = Math.max(2, hi - 3);
  /** @type {Array<number | null>} */
  const numbers = [1];
  if (lo > 2) numbers.push(null);
  for (let n = lo; n <= hi; n++) numbers.push(n);
  return numbers;
}
