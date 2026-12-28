// Token header bar, rug-check badge/drawer & safety banner
import { RUG_THRESHOLDS } from "../shared/rugcheck.js";
import { html, setHtml } from "../config.js";
import { truncateAddr, formatUSD } from "../formatters.js";
import { $ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { state } from "../state.js";

const COINGECKO_URL = "https://www.coingecko.com/en/api/", JUPITER_URL = "https://jup.ag/";

function formatPoolAge(hours) {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return "—";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  return hours < 48 ? `${hours.toFixed(1)}h` : `${Math.round(hours / 24)}d`;
}

function renderRugPillHtml(rugCheck, isOpen) {
  if (!rugCheck) return "";
  const map = {
    danger: ["danger", `Risk (${rugCheck.hardFlags.length})`],
    caution: ["caution", `Warn (${rugCheck.cautionFlags.length})`],
    unknown: ["unknown", "Unchecked"],
  };
  const [cls, text] = map[rugCheck.status] || ["safe", "Safe ✓"];
  return html`<button type="button" class="metagent-rug-pill metagent-rug-${cls} ${isOpen ? "metagent-rug-open" : ""}" id="metagent-rug-pill" aria-expanded="${isOpen ? "true" : "false"}">${text}</button>`;
}

const rugTile = (lbl, val, cls = "") => html`
  <div class="metagent-tile"><span class="metagent-tile-lbl">${lbl}</span><span class="metagent-tile-val ${cls}">${val}</span></div>
`;

export function renderRugDrawerHtml(rugCheck) {
  if (!rugCheck) return "";
  const m = rugCheck.metrics || {}, T = RUG_THRESHOLDS;
  const freeze = m.freezeActive && !m.isWhitelistedFreeze ? ["Active ✕", "metagent-red"]
    : m.freezeActive && m.isWhitelistedFreeze ? ["Issuer ✓", "metagent-green"]
    : (m.rpcChecked || m.freezeKnown) ? ["Disabled ✓", "metagent-green"] : ["—", ""];

  let tax = ["—", ""];
  if (m.rpcChecked) {
    const active = Number(m.transferFeePct) || 0, pending = m.pendingTransferFeePct != null ? Number(m.pendingTransferFeePct) : null;
    const peak = Math.max(active, pending ?? 0);
    if (pending != null) tax = [`${active.toFixed(1)}% → ${pending.toFixed(1)}%${peak > T.MAX_TRANSFER_FEE_PCT ? " ✕" : ""}`, peak > T.MAX_TRANSFER_FEE_PCT ? "metagent-red" : ""];
    else if (active > T.MAX_TRANSFER_FEE_PCT) tax = [`${active.toFixed(1)}% ✕`, "metagent-red"];
    else if (active > 0) tax = [`${active.toFixed(2)}%`, ""];
    else tax = [m.isToken2022 ? "0% (T-22) ✓" : "0% (SPL) ✓", "metagent-green"];
  }

  const holders = m.holders == null ? ["—", ""]
    : [`${m.holders.toLocaleString("en-US")} ${m.holders >= T.MIN_HOLDERS ? "✓" : "!"}`, m.holders >= T.MIN_HOLDERS ? "metagent-green" : "metagent-gap-mild-text"];

  let age = ["—", ""];
  if (m.poolAgeHours != null) {
    const b = formatPoolAge(m.poolAgeHours);
    age = m.poolAgeHours < m.effectiveMinAgeHours ? [`${b} !`, "metagent-gap-mild-text"]
      : m.isAccelerated && m.poolAgeHours < T.MIN_AGE_HOURS ? [`${b} Fast ✓`, "metagent-green"] : [`${b} ✓`, "metagent-green"];
  }

  const mintAuth = !m.rpcChecked ? ["—", ""] : m.mintAuthority ? ["Active (Info)", ""] : ["Renounced ✓", "metagent-green"];
  const extFlags = m.rpcChecked ? [
    m.permanentDelegate && !m.isWhitelistedPermanentDelegate && "Delegate",
    m.defaultAccountStateFrozen && "Frozen",
    m.transferHookProgramId && "Hook",
  ].filter(Boolean) : [];
  const ext = !m.rpcChecked ? ["—", ""]
    : extFlags.length ? [extFlags.length === 1 ? `${extFlags[0]} ✕` : `${extFlags.length} Flags ✕`, "metagent-red"]
    : m.isWhitelistedPermanentDelegate ? ["Issuer ✓", "metagent-green"] : ["Clean ✓", "metagent-green"];

  /** @type {any} */
  let infoRow = "";
  if (m.infoChecked) {
    const flagged = rugCheck.cautionFlags.some((f) => f.code === "top10_concentration");
    const top10 = m.top10Pct == null ? ["—", ""]
      : [`${m.top10Pct.toFixed(1)}% ${flagged ? "!" : "✓"}`, flagged ? "metagent-gap-mild-text" : "metagent-green"];
    infoRow = html`
      ${rugTile("TOP 10", top10[0], top10[1])}
      ${rugTile("DEV HOLDS", m.devHoldingPct != null ? `${m.devHoldingPct.toFixed(1)}%` : "—")}
      ${rugTile("GT SCORE", m.gtScore != null ? `${Math.round(m.gtScore)}/100` : "—")}
    `;
  }
  const jupiterFields = [
    m.holdersSource === "jupiter" ? "Holders" : "",
    m.top10Pct != null ? "top 10" : "",
    m.devHoldingPct != null ? "dev" : "",
  ].filter(Boolean).join(", ");
  const sourceLink = (url, name) => html`<a href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`;
  const jupiterLabel = jupiterFields ? html`${jupiterFields}: ${sourceLink(JUPITER_URL, "Jupiter")}` : "";
  const scoreLabel = m.gtScore != null || m.honeypot != null ? html`GT Score: Powered by ${sourceLink(COINGECKO_URL, "CoinGecko API")}` : "";
  const sourceLabel = jupiterLabel || scoreLabel
    ? html`<p class="metagent-rug-source">${jupiterLabel}${jupiterLabel && scoreLabel ? " · " : ""}${scoreLabel}</p>` : "";
  const notes = [
    ...rugCheck.hardFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-danger">• ${f.detail}</div>`),
    ...rugCheck.cautionFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-caution">• ${f.detail}</div>`),
    ...rugCheck.infoFlags.map((f) => html`<div class="metagent-rug-note metagent-rug-note-info">• ${f.detail}</div>`),
  ];

  return html`
    <div class="metagent-rug-drawer" id="metagent-rug-drawer" data-patch-key="rug-drawer">
      <div class="metagent-rug-grid">
        ${rugTile("FREEZE AUTH", freeze[0], freeze[1])}
        ${rugTile("TRANSFER TAX", tax[0], tax[1])}
        ${rugTile("T-22 EXT", ext[0], ext[1])}
        ${rugTile("HOLDERS", holders[0], holders[1])}
        ${rugTile("POOL AGE", age[0], age[1])}
        ${rugTile("MINT AUTH", mintAuth[0], mintAuth[1])}
        ${infoRow}
      </div>
      ${sourceLabel}
      ${notes.length ? html`<div class="metagent-rug-notes">${notes}</div>` : ""}
    </div>
  `;
}

/** @param {{ tokenMint: string, tokenSymbol: string, rugCheck: any, isRugDrawerOpen: boolean, marketCap: number | null, poolCount?: number | null }} opts */
export function renderTokenBarOnlyHtml({ tokenMint, tokenSymbol, rugCheck, isRugDrawerOpen, marketCap, poolCount = null }) {
  return html`
    <div class="metagent-token-bar" data-patch-key="token-bar">
      <button type="button" class="metagent-token-addr" id="metagent-copy-mint" aria-label="Copy token address">
        <span class="metagent-token-addr-label">${tokenSymbol ? html`<strong>${tokenSymbol}</strong><span>·</span>` : ""}<span>${truncateAddr(tokenMint)}</span></span>
        ${iconHtml("copy", { size: 9, className: "metagent-token-copy-icon" })}
      </button>
      <div class="metagent-token-bar-right">
        ${renderRugPillHtml(rugCheck, isRugDrawerOpen)}
        ${marketCap != null ? html`<span class="metagent-market-ref">mc: <strong>${formatUSD(marketCap)}</strong></span>` : ""}
        ${poolCount != null ? html`<span class="metagent-pool-count">${poolCount} pool${poolCount !== 1 ? "s" : ""}</span>` : ""}
      </div>
    </div>
  `;
}

/** @param {{ tokenMint: string, tokenSymbol: string, rugCheck: any, isRugDrawerOpen: boolean, marketCap: number | null, poolCount?: number | null }} opts */
export const renderTokenBarHtml = (opts) => html`${renderTokenBarOnlyHtml(opts)}${opts.isRugDrawerOpen ? renderRugDrawerHtml(opts.rugCheck) : ""}`;

export function renderTokenRugBannerHtml(rugCheck, { showRelock = false } = {}) {
  if (rugCheck?.status !== "danger" && rugCheck?.status !== "caution") return "";
  const danger = rugCheck.status === "danger";
  return html`
    <div class="metagent-warning-banner metagent-warning-${danger ? "severe" : "mild"} metagent-token-rug-banner" data-patch-key="rug-banner" role="status">
      <span class="metagent-warning-level">${danger ? "High Risk" : "Caution"}</span>
      <span class="metagent-rug-banner-text">${(danger ? rugCheck.hardFlags : rugCheck.cautionFlags).map((f) => f.short).join(" · ")}</span>
      ${danger && showRelock ? html`<button type="button" class="metagent-rug-relock-btn" id="metagent-rug-relock">Hide</button>` : ""}
    </div>
  `;
}

export function onClickOnce(el, handler) {
  if (!el || el._metagentBound) return;
  el._metagentBound = true;
  el.addEventListener("click", handler);
}

export function bindTokenBarEvents(tokenMint, onDrawerToggle) {
  onClickOnce($("metagent-rug-pill"), (e) => { e.stopPropagation(); state.isRugDrawerOpen = !state.isRugDrawerOpen; onDrawerToggle(); });
  onClickOnce($("metagent-copy-mint"), () => {
    const mint = state.currentTokenMint || state.cachedAllPools?.[0]?._tokenMint || state.currentMint || tokenMint;
    if (mint) copyText(mint, { el: $("metagent-copy-mint"), show: (el) => { setHtml(el, html`<strong>Copied!</strong>`); }, ms: 1200 });
  });
}
