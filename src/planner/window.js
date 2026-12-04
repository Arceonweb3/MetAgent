/* ──────────────────────────────────────────────────────────────
   MetAgent — LP Planner window (new feature, built from 1 Dec 2026
   for the CoinGecko hackathon)
   Opened by a pool card's Plan button. Asks the background for the
   pool's planner data (CoinGecko candles and trades, Meteora's fee
   and bin step, live bins), then works out every number here with
   src/shared/lpmath.js, again on each input change, so the window
   answers at once. "Send to Quick Fill" saves the range as a DLMM
   strategy. Every number is an estimate and says so.
   Lifecycle (one window at a time, focus trap, Escape) comes from
   src/ui/window.js; the inputs are built once per open, so typing
   never loses focus; only the results below them are redrawn.
   ────────────────────────────────────────────────────────────── */

import { MSG, ask } from "../shared/protocol.js";
import { MINTS } from "../shared/pools.js";
import { h, html, setHtml } from "../config.js";
import { icon } from "../ui/icons.js";
import { overlayWindow } from "../ui/window.js";
import { lpPlan, tradeSizes } from "../shared/lpmath.js";
import { qfStore } from "../quickfill/store.js";
import { MAX_STRATEGIES, validateStrategy } from "../quickfill/validate.js";
import { COINGECKO_CREDIT_URL } from "../cards/token-bar.js";
import { chartSvg, formatPrice } from "./chart.js";

const OVERLAY_ID = "metagent-planner-overlay";
const STRATEGY_NAME = "LP Planner";
const REPLY_TIMEOUT_MS = 20_000;
const PERIODS = [1, 7, 30];
const CONFIDENCES = [80, 95];

// What each missing part means for the person reading the plan
const NOTES = {
  meteora: "Meteora's pool data didn't load, so fee and bin step are missing.",
  history: "Not enough price history yet: the planner needs a day of hourly candles (or a week of daily ones).",
  trades: "No recent trades from CoinGecko: USD values and trade sizes are missing.",
  share: "Your share of the liquidity couldn't be worked out, so there's no fee estimate.",
  timeInRange: "The price history is too short to test this period.",
};

/**
 * @typedef {{ address: string, type: "DLMM" | "DAMM v2", name: string }} PlannerPool
 */

const ui = {
  /** @type {PlannerPool | null} */ pool: null,
  /** @type {any} */ data: null,
  status: "idle", // idle | loading | ready | error
  request: 0,
  inputs: { amount: "1", unit: "token", days: 1, confidence: 80, downPct: "", upPct: "", timeframe: "hour" },
  /** @type {any} */ plan: null,
  /** @type {{ text: string, ok: boolean } | null} */ message: null,
  /** @type {any} */ card: null,
};

const $in = (id) => ui.card?.querySelector(`#${id}`);
const num = (s) => (String(s).trim() === "" ? null : Number(s));
const pct = (n, d = 2) => (n == null ? "—" : `${n.toFixed(d)}%`.replace(/^-/, "−"));
const usd = (n) => (n == null ? "—" : n >= 1 ? `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : `$${n.toPrecision(2)}`);
const ySymbol = () => ui.data?.tokenY?.symbol || "quote";

// ── Inputs ──

function segmented(name, label, options, current, onPick) {
  return h("div", { class: "metagent-sw-field" },
    h("span", { class: "metagent-sw-label", id: `metagent-plan-${name}-label`, text: label }),
    h("div", { class: "metagent-sw-seg metagent-plan-seg", role: "group", "aria-labelledby": `metagent-plan-${name}-label` },
      options.map(([value, text]) => h("button", {
        type: "button",
        class: `metagent-sw-seg-btn${value === current ? " active" : ""}`,
        "aria-pressed": value === current ? "true" : "false",
        "data-value": String(value),
        text,
        onclick: (e) => {
          for (const b of e.currentTarget.parentElement.children) {
            const on = b === e.currentTarget;
            b.classList.toggle("active", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
          }
          onPick(value);
        },
      })),
    ),
  );
}

function textInput(id, label, value, placeholder, onInput) {
  return h("div", { class: "metagent-sw-field" },
    h("label", { class: "metagent-sw-label", for: id, text: label }),
    h("input", {
      id, class: "metagent-sw-input", type: "text", inputmode: "decimal", autocomplete: "off", spellcheck: "false",
      maxlength: "16", value, placeholder,
      oninput: (e) => onInput(e.target.value),
    }),
  );
}

function buildInputs() {
  const set = (key) => (v) => { ui.inputs[key] = v; recompute(); };
  const dlmm = ui.pool?.type === "DLMM";
  return h("div", { class: "metagent-plan-inputs" },
    h("div", { class: "metagent-plan-amount" },
      textInput("metagent-plan-amount", "Amount", ui.inputs.amount, "1", set("amount")),
      segmented("unit", "In", [["token", ySymbol()], ["usd", "USD"]], ui.inputs.unit, set("unit")),
    ),
    segmented("days", "Period", PERIODS.map((d) => [d, `${d} d`]), ui.inputs.days, set("days")),
    dlmm && segmented("confidence", "Confidence", CONFIDENCES.map((c) => [c, `${c}%`]), ui.inputs.confidence, set("confidence")),
    dlmm && textInput("metagent-plan-down", "Range below (%)", ui.inputs.downPct, "suggested", set("downPct")),
    dlmm && textInput("metagent-plan-up", "Range above (%)", ui.inputs.upPct, "suggested", set("upPct")),
  );
}

// ── Results ──

function amountInY() {
  const amount = num(ui.inputs.amount);
  if (amount == null || !(amount > 0)) return null;
  if (ui.inputs.unit === "token") return amount;
  const yUsd = tradeSizes(ui.data?.trades, ui.data?.tokenY?.mint)?.yUsd;
  return yUsd ? amount / yUsd : null;
}

function manualRange() {
  const down = num(ui.inputs.downPct), up = num(ui.inputs.upPct);
  if (down == null && up == null) return null;
  const d = down ?? 0, u = up ?? 0;
  return d >= 0 && d < 100 && u >= 0 ? { downPct: d, upPct: u } : { downPct: NaN, upPct: NaN };
}

function recompute() {
  ui.message = null;
  if (ui.status !== "ready") return renderResults();
  const amountY = amountInY();
  const range = manualRange();
  ui.plan = amountY == null || (range && Number.isNaN(range.downPct))
    ? { invalid: amountY == null ? "amount" : "range" }
    : lpPlan(ui.data, { amountY, days: ui.inputs.days, confidence: /** @type {80 | 95} */ (ui.inputs.confidence), range });
  renderResults();
}

function tile(label, value, sub = "", warn = false) {
  return html`<div class="metagent-plan-tile${warn ? " metagent-plan-tile-warn" : ""}"><span class="metagent-plan-tile-lbl">${label}</span><span class="metagent-plan-tile-val">${value}</span>${sub ? html`<span class="metagent-plan-tile-sub">${sub}</span>` : ""}</div>`;
}

function tilesHtml(p) {
  const sym = ySymbol();
  const yUsd = p.trades?.yUsd ?? null;
  const fees = p.feesPerDay != null
    ? tile("Fees per day (est.)", `${formatPrice(p.feesPerDay)} ${sym}`, `${yUsd ? `${usd(p.feesPerDay * yUsd)} · ` : ""}${pct(p.feesPctPerDay, 3)} of deposit`)
    : tile("Fees per day (est.)", "—");
  const vol = tile("Volatility", p.vol ? pct(p.vol.perDay * 100) : "—", "per day");
  const trade = p.trades
    ? tile("Typical trade", usd(p.trades.medianUsd),
      p.moves?.median ? `moves ${Math.max(p.moves.median.up?.bins ?? 0, p.moves.median.down?.bins ?? 0)} bin(s) · 90th pct ${usd(p.trades.p90Usd)}` : `90th pct ${usd(p.trades.p90Usd)}`)
    : tile("Typical trade", "—");
  if (ui.pool?.type !== "DLMM") return [vol, fees, trade, tile("Range", "Full range", "DAMM v2 has no bins")];

  const r = p.range;
  const b = p.bins;
  const t = p.timeInRange;
  const e = p.edges;
  return [
    tile("Range", r ? `−${pct(r.downPct)} / +${pct(r.upPct)}` : "—", p.quickFill?.clamped ? "cut to Quick Fill's limits" : ""),
    tile("Bins", b ? String(b.total) : "—", b ? `${b.below} below · ${b.above} above${b.tooWide ? ` · needs ${b.positions} positions` : ""}` : "", !!b?.tooWide),
    tile("Time in range", t ? pct(t.pct, 0) : "—", t ? `held ${t.held} of ${t.windows} past ${ui.inputs.days} d periods` : ""),
    fees,
    tile("At lower edge", e ? pct(e.lower.ilPct) : "—", e ? `vs holding, at ${formatPrice(e.lower.price)}` : ""),
    tile("At upper edge", e ? pct(e.upper.ilPct) : "—", e ? `vs holding, at ${formatPrice(e.upper.price)}` : ""),
    trade,
    vol,
  ];
}

function chartHtml(p) {
  const tf = ui.inputs.timeframe === "day" && ui.data.day?.candles?.length ? "day" : "hour";
  const hist = ui.data[tf];
  if (!hist?.candles?.length) return html``;
  const sym = `${ySymbol()} per ${ui.data.tokenX?.symbol || "token"}`;
  const r = p?.range;
  return html`
    <div class="metagent-plan-chart">
      ${chartSvg(hist.candles, {
        price: ui.data.price, lower: r?.lower, upper: r?.upper, max: tf === "hour" ? 168 : 120,
        label: `${tf === "hour" ? "Hourly" : "Daily"} price in ${sym}${r ? `, planned range ${formatPrice(r.lower)} to ${formatPrice(r.upper)}` : ""}`,
      })}
      <p class="metagent-plan-legend">
        <span><span class="metagent-plan-key metagent-plan-key-now" aria-hidden="true"></span>Now ${formatPrice(ui.data.price)}</span>
        ${r ? html`<span><span class="metagent-plan-key metagent-plan-key-band" aria-hidden="true"></span>Range ${formatPrice(r.lower)} – ${formatPrice(r.upper)}</span>` : ""}
        <span class="metagent-plan-unit">${sym}</span>
      </p>
    </div>`;
}

function renderResults() {
  const box = $in("metagent-plan-results");
  if (!box) return;
  const sendBtn = $in("metagent-plan-send");
  if (sendBtn) sendBtn.disabled = !(ui.status === "ready" && ui.plan?.quickFill);

  if (ui.status === "loading") {
    setHtml(box, html`<div class="metagent-plan-loading" role="status" aria-label="Loading the plan">
      <span class="metagent-skel metagent-plan-skel-chart"></span>
      <div class="metagent-plan-tiles">${Array.from({ length: 8 }, () => html`<span class="metagent-skel metagent-plan-skel-tile"></span>`)}</div>
    </div>`);
    return;
  }
  if (ui.status === "error") {
    setHtml(box, html`<div class="metagent-plan-error" role="alert"><p>The planner data didn't load.</p>
      <button type="button" class="metagent-plan-btn" id="metagent-plan-retry">Retry</button></div>`);
    $in("metagent-plan-retry")?.addEventListener("click", () => load());
    return;
  }
  if (ui.status !== "ready") return;

  const p = ui.plan;
  if (p?.invalid) {
    setHtml(box, html`${chartHtml(null)}<p class="metagent-plan-note metagent-plan-note-warn" role="alert">${p.invalid === "amount"
      ? (ui.inputs.unit === "usd" ? "Enter an amount above 0. USD needs a recent trade to price it." : "Enter an amount above 0.")
      : "Range below must be 0–99% and range above 0% or more."}</p>`);
    return;
  }
  const notes = [...new Set([...(ui.data.missing.includes("meteora") ? ["meteora"] : []), ...p.notes])]
    .filter((n) => NOTES[n] && !(n === "range" || (n === "share" && p.notes.includes("history"))));
  const message = ui.message
    ? html`<p class="metagent-plan-msg ${ui.message.ok ? "metagent-plan-msg-ok" : "metagent-plan-msg-error"}">${ui.message.text}</p>`
    : "";
  setHtml(box, html`
    ${chartHtml(p)}
    <div class="metagent-plan-tiles">${tilesHtml(p)}</div>
    ${notes.length ? html`<ul class="metagent-plan-notes">${notes.map((n) => html`<li class="metagent-plan-note">${NOTES[n]}</li>`)}</ul>` : ""}
    ${message}`);
}

// ── Data ──

async function load() {
  const pool = ui.pool;
  if (!pool) return;
  const run = ++ui.request;
  ui.status = "loading";
  ui.data = null;
  ui.plan = null;
  renderResults();
  /** @type {any} */
  let reply = null;
  try {
    reply = await ask({ type: MSG.FETCH_LP_PLAN, kind: pool.type === "DLMM" ? "dlmm" : "damm", pool: pool.address }, { timeoutMs: REPLY_TIMEOUT_MS });
  } catch {
    reply = null;
  }
  if (run !== ui.request || !plannerWindow.isOpen()) return;
  if (!reply?.success || !reply.data) {
    ui.status = "error";
    renderResults();
    return;
  }
  ui.data = reply.data;
  ui.status = "ready";
  // The amount unit's label is the pool's quote token, known only now
  const unitBtn = ui.card?.querySelector('#metagent-plan-unit-label + .metagent-plan-seg [data-value="token"]');
  if (unitBtn) unitBtn.textContent = ySymbol();
  recompute();
}

// ── Send to Quick Fill ──

async function sendToQuickFill() {
  const qf = ui.plan?.quickFill;
  if (!qf || ui.pool?.type !== "DLMM") return;
  const amountY = amountInY();
  const isSol = ui.data?.tokenY?.mint === MINTS.WSOL;
  let outcome = "full";
  try {
    await qfStore.update((settings) => {
      const list = settings.dlmm || [];
      const at = list.findIndex((s) => s.name === STRATEGY_NAME);
      const base = at >= 0 ? list[at] : (list[0] || {});
      const strategy = {
        ...base,
        name: STRATEGY_NAME,
        rangeDown: qf.rangeDown,
        rangeUp: qf.rangeUp,
        shape: "Spot",
        autoStart: false,
        tokenPct: base.tokenPct ?? "0",
        solAmount: isSol && amountY != null && amountY > 0 ? String(Number(amountY.toFixed(9))) : (base.solAmount ?? "0.1"),
      };
      if (Object.keys(validateStrategy("dlmm", strategy)).length) { outcome = "invalid"; return settings; }
      if (at >= 0) {
        outcome = "updated";
        return { ...settings, dlmm: list.map((s, i) => (i === at ? strategy : s)) };
      }
      if (list.length >= MAX_STRATEGIES.dlmm) return settings;
      outcome = "added";
      return { ...settings, dlmm: [...list, strategy] };
    });
  } catch {
    outcome = "failed";
  }
  ui.message = {
    added: { ok: true, text: `Saved as "${STRATEGY_NAME}" in Quick Fill (DLMM positions): −${qf.rangeDown}% / +${qf.rangeUp}%, Spot.` },
    updated: { ok: true, text: `Updated "${STRATEGY_NAME}" in Quick Fill: −${qf.rangeDown}% / +${qf.rangeUp}%, Spot.` },
    full: { ok: false, text: `Quick Fill already holds ${MAX_STRATEGIES.dlmm} DLMM strategies. Delete one in Settings first.` },
    invalid: { ok: false, text: "This range doesn't fit Quick Fill's limits." },
    failed: { ok: false, text: "Couldn't save to Quick Fill. Try again." },
  }[outcome];
  renderResults();
}

// ── Window ──

function build(overlay) {
  ui.card = h("div", { class: "metagent-modal-card metagent-plan-card", "aria-labelledby": "metagent-plan-title" },
    h("div", { class: "metagent-modal-header metagent-plan-header" },
      h("div", { class: "metagent-modal-title-wrap" },
        h("h2", { id: "metagent-plan-title", class: "metagent-modal-title", text: "LP Planner" }),
        h("span", { class: "metagent-plan-beta", text: "Beta" }),
      ),
      h("button", {
        type: "button", id: "metagent-plan-close", class: "metagent-btn-icon metagent-modal-close-btn",
        "aria-label": "Close LP Planner", onclick: () => plannerWindow.close(),
      }, icon("close", { size: 8 })),
    ),
    h("div", { class: "metagent-plan-body", id: "metagent-plan-body" }),
    h("div", { class: "metagent-plan-footer" },
      h("p", { class: "metagent-plan-fineprint" },
        "Estimates, not financial advice. Powered by ",
        h("a", { href: COINGECKO_CREDIT_URL, target: "_blank", rel: "noopener noreferrer", text: "CoinGecko API" }),
        "."),
      h("button", {
        type: "button", id: "metagent-plan-send", class: "metagent-plan-btn metagent-plan-send",
        text: "Send to Quick Fill", disabled: true, onclick: () => sendToQuickFill(),
      }),
    ),
  );
  overlay.append(ui.card);
  return ui.card;
}

function fillBody() {
  const body = $in("metagent-plan-body");
  if (!body || !ui.pool) return;
  $in("metagent-plan-title").textContent = `LP Planner · ${ui.pool.name}`;
  const sendBtn = $in("metagent-plan-send");
  if (sendBtn) sendBtn.hidden = ui.pool.type !== "DLMM";
  const tfSwitch = segmented("timeframe", "Chart", [["hour", "Hourly"], ["day", "Daily"]], ui.inputs.timeframe,
    (v) => { ui.inputs.timeframe = v; renderResults(); });
  const chartRow = h("div", { class: "metagent-plan-inputs" },
    tfSwitch,
    ui.pool.type === "DLMM" && h("div", { class: "metagent-sw-field" },
      h("span", { class: "metagent-sw-label", text: "Shape" }),
      h("p", { class: "metagent-plan-static", text: "Spot (Curve and Bid Ask later)" }),
    ),
  );
  body.replaceChildren(
    buildInputs(),
    chartRow,
    h("div", { id: "metagent-plan-results", class: "metagent-plan-results", "aria-live": "polite" }),
  );
}

const plannerWindow = overlayWindow({
  id: OVERLAY_ID,
  flag: "isPlannerOpen",
  build,
  onOpen({ alreadyOpen }, pool) {
    if (alreadyOpen && pool?.address === ui.pool?.address) return;
    ui.pool = pool;
    ui.inputs.downPct = "";
    ui.inputs.upPct = "";
    ui.message = null;
    fillBody();
    load();
  },
  onClose() {
    ui.request++; // a reply still on its way is dropped
  },
  initialFocus: (card) => card.querySelector("#metagent-plan-amount"),
});

/** @param {PlannerPool} pool */
export function openPlanner(pool) {
  if (!pool?.address || (pool.type !== "DLMM" && pool.type !== "DAMM v2")) return;
  plannerWindow.open(pool);
}
