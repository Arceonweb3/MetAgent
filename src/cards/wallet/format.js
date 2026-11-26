/* ──────────────────────────────────────────────────────────────
   MetAgent — Wallet view: formatting, date parsing & pagination math
   Pure helpers shared by wallet/bins.js, wallet/render.js, and
   cards/wallet.js.
   ────────────────────────────────────────────────────────────── */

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

// Below this a PnL shows as zero and isn't coloured as a gain or a loss
const DUST = { usd: 0.01, sol: 0.0001 };

function formatSol(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a < DUST.sol) return "0 SOL";
  const digits = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
  return `${v < 0 ? "-" : ""}${a.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })} SOL`;
}

// An amount in the unit on screen: "$1.23K" / "0.42 SOL" / "—"
export const money = (v, unit) => (unit === "sol" ? formatSol(v) : formatUSD(v));

// "+$1.23K" / "-0.200 SOL" / "$0.00" / "—"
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

// A position's or summary's field in the unit on screen: pnl → pnlUsd / pnlSol
export const inUnit = (o, field, unit) => o?.[`${field}${unit === "sol" ? "Sol" : "Usd"}`] ?? null;
export const pctInUnit = (p, unit) => (unit === "sol" ? p.pnlSolPct : p.pnlPct);

// "45s", "12m", "3h 5m", "4d 2h"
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
// "YYYY-MM-DD" in local time, for the date inputs
export const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

// Typed dates: day first ("15.11.2026", "15/11/26", "15.11" for this year, "15112026") or ISO ("2026-11-15").
// Returns "YYYY-MM-DD", "" for an empty field, or null when it isn't a real day.
export function parseWalletDay(text, now = new Date()) {
  const t = String(text || "").trim();
  if (!t) return "";
  let d, m, y;
  let match = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [, y, m, d] = match;
  else if ((match = t.match(/^(\d{1,2})[.\/\- ](\d{1,2})(?:[.\/\- ](\d{2}|\d{4}))?\.?$/))) [, d, m, y] = match;
  else if ((match = t.match(/^(\d{2})(\d{2})(\d{4})$/))) [, d, m, y] = match;
  else return null;
  y = y == null ? now.getFullYear() : Number(y) + (String(y).length === 2 ? 2000 : 0);
  const date = new Date(y, Number(m) - 1, Number(d));
  if (date.getFullYear() !== y || date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) return null;
  return isoDay(date);
}

// "YYYY-MM-DD" as the fields show it: "15.11.2026"
export const walletDayText = (value) => (value ? value.split("-").reverse().join(".") : "");
export const shortDay = (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
export const rangePct = (v) => {
  const c = cleanZero(v);
  return c === 0 ? "0%" : `${c < 0 ? "−" : "+"}${Math.abs(c) >= 100 ? Math.abs(c).toFixed(0) : Math.abs(c).toFixed(1)}%`;
};

// The search box's value as a filter term: "" (none), the text (valid), or null (invalid)
export function tokenInput(value) {
  const text = value.trim().replace(/^\$/, "");
  if (!text) return "";
  return isPublicKey(text) || SYMBOL_RE.test(text) ? text : null;
}

// Filters beyond the tab: a search, hidden tokens, a time range
export const isFiltered = (f) => !!f.token || !!f.hide?.length || f.range !== "all";

export function rangeShort(f) {
  if (f.range === "custom") return "range";
  return RANGES.find(([value]) => value === f.range)?.[1] || "All";
}

// "counting… 37%" while the summary is read on (progress: closed pools read / listed), "partial" once
// counting stopped early
export function countingText(s, stopped) {
  if (stopped || (s.capped && s.countable === false)) return "partial";
  const p = s.progress;
  return p?.total ? `counting… ${Math.min(99, Math.floor((p.done / p.total) * 100))}%` : "counting…";
}

/**
 * The page numbers the pager shows: 1, then four in a row from the page before `page`, moved back
 * when they would pass `pages` (how many pages have positions; null: no limit). null marks a gap
 * ("…"). [] when there is only page 1. Page 1 → [1, 2, 3, 4, 5]; page 6 → [1, null, 5, 6, 7, 8].
 */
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
