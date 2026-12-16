import { h } from "../../config.js";
import { icon } from "../../ui/icons.js";
import { formatBaseFee } from "../../formatters.js";
import { money, signed, signedPct, pnlClass, ago } from "../../cards/wallet/format.js";
import { groupByPool } from "../portfolio-store.js";
import { num, inverse, priceSide, shownSide, binChart } from "./charts.js";

const GROUP_IDS = { DLMM: "metagent-portfolio-group-dlmm", "DAMM v2": "metagent-portfolio-group-damm" };
const unitField = (unit, field) => `${field}${unit === "sol" ? "Sol" : "Usd"}`;
export const known = (unit, positions, field) => positions.some((p) => p?.[unitField(unit, field)] != null);
const pct2 = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}%`);
const symbols = (name) => { const [x, y] = String(name || "").split(" / "); return { x: x || "?", y: y || "?" }; };
const tokenMono = (symbol) => h("span", { class: "metagent-portfolio-mono", text: (symbol || "?").slice(0, 2).toUpperCase() });
const tokenLine = (tokens) => tokens.filter((t) => t && Number.isFinite(t.amount) && t.amount > 0).map((t) => `${num(t.amount)} ${t.symbol}`).join(" · ");

/** @param {string} label @param {any} value @param {{ note?: string | null, valueClass?: string, extra?: HTMLElement | null, cls?: string }} [opts] */
function stat(label, value, { note = null, valueClass = "", extra = null, cls = "" } = {}) {
  return h("div", { class: `metagent-portfolio-fig${cls ? ` ${cls}` : ""}` },
    h("span", { class: "metagent-portfolio-fig-label" }, label, extra),
    h("span", { class: `metagent-portfolio-fig-value${valueClass ? ` ${valueClass}` : ""}`, title: typeof value === "string" ? value : null }, ...[].concat(value)),
    note ? h("span", { class: `metagent-portfolio-fig-note${valueClass ? ` ${valueClass}` : ""}`, text: note }) : null);
}

const toggleSet = (set, key, onPaint) => { if (set.has(key)) set.delete(key); else set.add(key); onPaint(); };

/** @param {any} view @param {{ onPaint: () => void }} callbacks */
export function createPortfolioCards(view, { onPaint }) {
  const pctOf = (p) => (view.unit === "sol" ? p.pnlSolPct : p.pnlPct);
  const amount = (p, field) => (p?.[unitField(view.unit, field)] == null ? "—" : money(p[unitField(view.unit, field)], view.unit));
  const sumOf = (positions, field, value) => (known(view.unit, positions, field) ? money(value, view.unit) : "—");

  function tokenIcon(symbol, mint) {
    const logo = mint ? view.logos.get(mint) : undefined;
    if (!logo || view.logosBroken.has(logo)) return tokenMono(symbol);
    const img = /** @type {HTMLImageElement} */ (h("img", {
      class: "metagent-portfolio-logo", alt: "", width: "18", height: "18", loading: "lazy", decoding: "async",
      referrerpolicy: "no-referrer", onerror: () => { view.logosBroken.add(logo); img.replaceWith(tokenMono(symbol)); },
    }));
    img.src = logo;
    return img;
  }

  const tokenSlot = (p) => { const s = symbols(p.name); return h("span", { class: "metagent-portfolio-tokens", "aria-hidden": "true" }, tokenIcon(s.x, p.mintX), tokenIcon(s.y, p.mintY)); };
  const priceView = (pool, name) => {
    const s = symbols(name), flipped = view.flipped.has(pool);
    return flipped ? { flipped, base: s.y, quote: s.x, price: inverse } : { flipped, base: s.x, quote: s.y, price: (v) => v };
  };

  function pnlEl(pnl, pct, extraClass = "") {
    const pctText = signedPct(pct);
    return h("span", { class: `metagent-portfolio-pnl-line ${pnlClass(pnl, view.unit)} ${extraClass}`.trim() },
      h("span", { class: "metagent-sr-only", text: "PnL " }), pnl == null ? "—" : signed(pnl, view.unit),
      pctText ? h("span", { class: "metagent-portfolio-pct", text: `(${pctText})` }) : null);
  }

  const pnlStat = (pnl, pct) => stat("PnL", pnl == null ? "—" : signed(pnl, view.unit), { note: pnl == null ? null : signedPct(pct) || null, valueClass: pnl == null ? "" : pnlClass(pnl, view.unit) });

  function inRangeOf(p) {
    const side = priceSide(p, view.bins.get(p.address) || null);
    return side === "in" ? true : side === "below" || side === "above" ? false : null;
  }

  function rangeSummary(positions) {
    const states = positions.map(inRangeOf);
    if (!states.length || states.some((s) => s == null)) return "";
    const n = states.length, k = states.filter(Boolean).length;
    return k === n ? (n === 1 ? "in range" : "all in range") : k === 0 ? (n === 1 ? "out of range" : "none in range") : `${k} of ${n} in range`;
  }

  function positionRow(p, pv) {
    const [lo, hi] = pv.flipped ? [inverse(p.maxPrice), inverse(p.minPrice)] : [p.minPrice, p.maxPrice];
    const lp = view.bins.get(p.address) || null, side = priceSide(p, lp), out = side === "below" || side === "above" || (side == null && p.inRange === false);
    const part = (label, total, tokens) => {
      const line = tokenLine(tokens);
      return h("div", { class: "metagent-portfolio-fig" },
        h("span", { class: "metagent-portfolio-fig-label" }, `${label} · `, h("span", { class: "metagent-portfolio-fig-total", text: total })),
        line ? h("span", { class: "metagent-portfolio-token-line", text: line }) : null);
    };
    return h("li", { class: "metagent-portfolio-pos" },
      h("div", { class: "metagent-portfolio-pos-main" },
        h("div", { class: "metagent-portfolio-pos-chart" }, binChart(p, lp, p.name, pv, { mini: true })),
        h("div", { class: "metagent-portfolio-pos-info" },
          h("div", { class: "metagent-portfolio-pos-head" },
            h("span", { class: "metagent-portfolio-pos-range", text: lo != null && hi != null ? `${num(lo)} - ${num(hi)}` : "DLMM" }),
            h("a", { class: "metagent-portfolio-link", href: p.meteoraUrl, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open ${p.name} position on Meteora`, title: "Open on Meteora" }, icon("arrowUpRight", { size: 10 })),
            out ? h("span", { class: "metagent-portfolio-status is-out", text: "Out of range" }) : null),
          h("p", { class: "metagent-portfolio-pos-sub", text: `Opened ${ago(p.createdAt)} · Fee/TVL ${pct2(p.fee24hPct)}` }),
          pnlEl(p[unitField(view.unit, "pnl")], pctOf(p), "metagent-portfolio-pos-pnl"))),
      h("div", { class: "metagent-portfolio-figs" }, part("Liquidity", amount(p, "value"), [p.balanceX, p.balanceY]), part("Fees", amount(p, "unclaimed"), [p.unclaimedX, p.unclaimedY])));
  }

  function poolCard(g) {
    const pv = priceView(g.pool, g.name), open = view.expanded.has(g.pool), listId = `metagent-portfolio-pool-${g.pool}`, count = g.positions.length;
    const sides = g.positions.map((p) => priceSide(p, view.bins.get(p.address) || null));
    const side = shownSide(sides.every((s) => s === "above") ? "above" : sides.every((s) => s === "below") ? "below" : null, pv.flipped);
    const step = `Bin step ${g.binStep ?? "—"}`, sub = side === "above" ? `Above range · ${step}` : side === "below" ? `Below range · ${step}` : `${step} · Fee ${formatBaseFee(g.baseFeePct)}`;
    const flip = h("button", { type: "button", class: "metagent-portfolio-flip", "data-pool": g.pool, "aria-label": "Flip price", "aria-pressed": pv.flipped ? "true" : "false", title: `Show ${pv.base} per ${pv.quote}`, onclick: () => toggleSet(view.flipped, g.pool, onPaint) }, icon("swap", { size: 12 }));
    const price = pv.price(g.activePrice), summary = rangeSummary(g.positions);
    return h("li", { class: "metagent-portfolio-item" },
      h("article", { class: `metagent-portfolio-card metagent-portfolio-pool${open ? " is-open" : ""}`, "aria-label": `${g.name}, DLMM pool` },
        h("div", { class: "metagent-portfolio-summary" },
          h("button", { type: "button", class: "metagent-portfolio-pool-head", "aria-expanded": open ? "true" : "false", "aria-controls": listId, "aria-label": `${g.name}: ${count} position${count === 1 ? "" : "s"}`, onclick: () => toggleSet(view.expanded, g.pool, onPaint) }),
          h("span", { class: "metagent-portfolio-card-line" }, tokenSlot(g.positions[0] || { name: g.name }), h("span", { class: "metagent-portfolio-pair", text: g.name }), h("span", { class: "metagent-portfolio-chev", "aria-hidden": "true" }, icon("chevronDown", { size: 14 }))),
          h("span", { class: "metagent-portfolio-card-line" }, h("span", { class: `metagent-portfolio-sub${side ? " is-out" : ""}`, text: sub })),
          h("div", { class: "metagent-portfolio-grid" },
            pnlStat(known(view.unit, g.positions, "pnl") ? g.totals.pnl : null, g.totals.pct),
            stat("Your liquidity", sumOf(g.positions, "value", g.totals.value)),
            stat("Claimable fees", sumOf(g.positions, "unclaimed", g.totals.fees)),
            stat("24h Fee/TVL", pct2(g.totals.fee24hPct)),
            stat("Pool price", price == null ? "—" : [num(price), " ", h("span", { class: "metagent-portfolio-fig-unit", text: `${pv.quote}/${pv.base}` })], { extra: g.activePrice != null ? flip : null }),
            stat("Positions", summary ? [String(count), " ", h("span", { class: "metagent-portfolio-fig-unit", text: summary })] : String(count)))),
        h("ul", { id: listId, class: "metagent-portfolio-positions", "aria-label": `${g.name} positions`, hidden: open ? null : true },
          ...(open ? g.positions.map((p) => positionRow(p, pv)) : []))));
  }

  function dammCard(p) {
    return h("li", { class: "metagent-portfolio-item" },
      h("a", { class: "metagent-portfolio-card metagent-portfolio-summary is-damm", href: p.meteoraUrl, target: "_blank", rel: "noopener noreferrer", "data-address": p.address, "aria-label": `${p.name}, DAMM v2 position: open on Meteora` },
        h("span", { class: "metagent-portfolio-card-line" }, tokenSlot(p), h("span", { class: "metagent-portfolio-pair", text: p.name })),
        h("span", { class: "metagent-portfolio-card-line" }, h("span", { class: "metagent-portfolio-sub", text: `DAMM v2${p.baseFeePct != null ? ` · Fee ${formatBaseFee(p.baseFeePct)}` : ""}` })),
        h("div", { class: "metagent-portfolio-grid" },
          pnlStat(p[unitField(view.unit, "pnl")], pctOf(p)), stat("Your liquidity", amount(p, "value")), stat("24h Fee/TVL", pct2(p.fee24hPct)),
          stat("Unclaimed", amount(p, "unclaimed"), { note: tokenLine([p.unclaimedX, p.unclaimedY]) || null, cls: "is-wide" }),
          stat("Total fees earned", amount(p, "fees"), { cls: "is-end" }))));
  }

  function groupSection(g) {
    const open = !view.folded.has(g.type), id = GROUP_IDS[g.type], count = g.positions.length;
    const fees = known(view.unit, g.positions, "unclaimed") ? money(g.totals.fees, view.unit) : "—";
    const pnl = known(view.unit, g.positions, "pnl") ? g.totals.pnl : null;
    const cards = !open ? [] : g.type === "DLMM" ? groupByPool(g.positions, view.unit).map(poolCard) : g.positions.map(dammCard);
    return h("li", { class: "metagent-portfolio-group" },
      h("button", { type: "button", class: "metagent-portfolio-group-head", "aria-expanded": open ? "true" : "false", "aria-controls": id, onclick: () => toggleSet(view.folded, g.type, onPaint) },
        h("span", { class: "metagent-portfolio-group-name", text: g.type }),
        h("span", { class: "metagent-portfolio-group-count" }, h("span", { "aria-hidden": "true", text: String(count) }), h("span", { class: "metagent-sr-only", text: `${count} position${count === 1 ? "" : "s"}` })),
        h("span", { class: "metagent-portfolio-group-fees", text: `Fees ${fees}` }),
        h("span", { class: `metagent-portfolio-group-pnl ${pnlClass(pnl, view.unit)}`.trim() }, h("span", { class: "metagent-sr-only", text: "PnL " }), pnl == null ? "—" : signed(pnl, view.unit)),
        h("span", { class: "metagent-portfolio-chev", "aria-hidden": "true" }, icon("chevronDown", { size: 14 }))),
      h("ul", { id, class: "metagent-portfolio-cards", "aria-label": `${g.type} ${g.type === "DLMM" ? "pools" : "positions"}`, hidden: open ? null : true }, ...cards));
  }

  return { groupSection };
}
