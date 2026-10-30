/* ──────────────────────────────────────────────────────────────
   MetAgent — Formatting Helpers
   Numeric, price, percentage, and address formatters
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

// Escape untrusted text (token names/symbols from APIs, stored values) before inserting into innerHTML
MetAgent.escapeHtml = function(val) {
  if (val == null) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

MetAgent.formatUSD = function(val) {
  if (val == null || isNaN(val)) return "—";
  const num = Number(val);
  if (num < 0.001) return "$0.00";
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(2)}K`;
  if (num >= 0.01) return `$${num.toFixed(2)}`;
  return "<$0.01";
};

MetAgent.formatFeeRate = function(pct) {
  if (pct == null || isNaN(pct) || pct <= 0) return "—";
  const num = Number(pct);
  if (num >= 1000) return `${Math.round(num).toLocaleString("en-US")}%`;
  return `${num.toFixed(2)}%`;
};

MetAgent.formatPctChange = function(val) {
  if (val == null || val === "" || isNaN(val)) return "";
  const pct = Number(val); // API values may arrive as strings
  const sign = pct >= 0 ? "+" : "";
  const cls = pct >= 0 ? "metagent-green" : "metagent-red";
  return `<span class="${cls}">${sign}${pct.toFixed(1)}%</span>`;
};

MetAgent.truncateAddr = function(addr) {
  if (!addr) return "";
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
};
