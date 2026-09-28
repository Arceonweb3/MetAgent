/* ──────────────────────────────────────────────────────────────
   MetAgent — Formatting Helpers
   Numeric, price, percentage, and address formatters
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.formatUSD = function(val) {
  if (val == null || isNaN(val)) return "—";
  const num = Number(val);
  if (num <= 0 || num < 0.001) return "$0.00";
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(2)}K`;
  if (num >= 1) return `$${num.toFixed(2)}`;
  if (num >= 0.01) return `$${num.toFixed(2)}`;
  return "<$0.01";
};

MetAgent.formatFeeRate = function(pct) {
  if (pct == null || isNaN(pct) || pct <= 0) return "—";
  const num = Number(pct);
  if (num >= 1000) return `${Math.round(num).toLocaleString("en-US")}%`;
  return `${num.toFixed(2)}%`;
};

MetAgent.formatFeeNum = function(val) {
  if (val == null || isNaN(val)) return "—";
  const num = Number(val);
  if (num <= 0 || num < 0.001) return "$0.00";
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  if (num >= 1) return `$${num.toFixed(2)}`;
  if (num >= 0.01) return `$${num.toFixed(2)}`;
  return "<$0.01";
};

MetAgent.formatAPR = function(apr) {
  if (apr == null || apr <= 0) return "—";
  if (apr >= 1000) return `${Math.round(apr).toLocaleString()}%`;
  if (apr < 0.1) return "<0.1%";
  return `${apr.toFixed(1)}%`;
};

MetAgent.formatPrice = function(val) {
  if (val == null) return "—";
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val >= 0.01) return `$${val.toFixed(4)}`;
  if (val >= 0.0001) return `$${val.toFixed(6)}`;
  const str = val.toFixed(20);
  const match = str.match(/^0\.(0+)([1-9]\d*)/);
  if (match) {
    const zeros = match[1].length;
    const sig = match[2].slice(0, 4);
    return `$0.0<sub>${zeros}</sub>${sig}`;
  }
  return `$${val.toExponential(2)}`;
};

MetAgent.formatPctChange = function(pct) {
  if (pct == null) return "";
  const sign = pct >= 0 ? "+" : "";
  const cls = pct >= 0 ? "metagent-green" : "metagent-red";
  return `<span class="${cls}">${sign}${pct.toFixed(1)}%</span>`;
};

MetAgent.truncateAddr = function(addr) {
  if (!addr) return "";
  return `${addr.slice(0, 4)}...${addr.slice(-4)}`;
};
