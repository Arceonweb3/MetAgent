/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup Portfolio tab: the open LP positions of one
   watched wallet, laid out like Meteora's portfolio page.
   Top: the round profile button with the wallet's monogram (opens
   the wallet drawer, src/popup/wallet-drawer.js), the USD / SOL
   switch for every amount on the tab, and Refresh; below them the
   total value with the PnL right beside it. Below: one card per
   POOL, biggest first. Collapsed, a card shows the pool's sums
   (PnL, balance, unclaimed fees) and its price; opened, one row
   per position with its price range, a range bar, and the balance
   and fees per token. The panel's data-mood picks the art behind
   it (styles/portfolio.css): the leaping bot when the PnL is 0 or
   up, the falling one when it is down.
   Loading adds no box of its own: the Refresh button spins and the
   cards already shown stay until the new ones land.
   Data: the wallet history's background reader (MSG.FETCH_WALLET_LP,
   src/bg/wallet.js), status "open", page after page.
   Wallet rules, totals, grouping: src/popup/portfolio-store.js.
   ────────────────────────────────────────────────────────────── */

import { ask, MSG, WALLET_LP_REPLY_TIMEOUT_MS, sleep } from "../shared/protocol.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { formatBaseFee } from "../formatters.js";
import { money, signed, signedPct, pnlClass, ago } from "../cards/wallet/format.js";
import {
  addWallet, removeWallet, renameWallet, walletLabel, walletMonogram, portfolioTotals, groupByPool, selectedIn,
  loadPortfolio, saveWallets, saveSelected, saveUnit,
} from "./portfolio-store.js";
import { createWalletDrawer } from "./wallet-drawer.js";

const PANEL_ID = "metagent-popup-panel-portfolio";
const MAX_PAGES = 10;       // 50 open positions
const UNSETTLED_TRIES = 3;  // a page cut short (rate limit) is asked for again this often
const OPEN_FILTER = Object.freeze({ token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false });
const UNITS = /** @type {const} */ ([["usd", "USD"], ["sol", "SOL"]]);

const view = {
  wallets: /** @type {import("./portfolio-store.js").Wallet[]} */ ([]),
  selected: "",
  unit: /** @type {import("./portfolio-store.js").Unit} */ ("usd"),
  /** pools opened by the user: stays across repaints */
  expanded: new Set(),
  /** pools whose price is shown flipped (X per Y instead of Y per X), for the popup's life */
  flipped: new Set(),
  /** address → { positions, error, done, token }: kept for the popup's life, so the drawer can show values */
  data: new Map(),
};

// ── Data ──

/** Every open position of one wallet, page after page. Throws with a message when it can't be read. */
async function readWallet(address, fresh) {
  const positions = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    let reply = /** @type {any} */ (null);
    for (let tries = 0; tries < UNSETTLED_TRIES; tries++) {
      reply = await ask({ type: MSG.FETCH_WALLET_LP, wallet: address, page, filter: OPEN_FILTER, fresh: fresh && page === 1 && tries === 0, readOn: false },
        { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS });
      if (!reply?.success) throw new Error(reply?.error || "No answer from MetAgent's background");
      if (reply.settled !== false) break;
      await sleep(Math.min(Math.max(reply.waitMs || 0, 800), 5000));
    }
    positions.push(...(reply.positions || []).filter((p) => p?.status === "open"));
    if (!reply.hasMore) break;
  }
  return positions;
}

/** Loads `wallets` (all of them again when `fresh`, else only those not loaded yet). */
function loadWallets(wallets, fresh = false) {
  for (const w of wallets) {
    const had = view.data.get(w.address);
    if (had && !fresh && (had.done ? !had.error : true)) continue;
    const token = {};
    // The positions already shown stay until the new ones land
    view.data.set(w.address, { positions: had?.positions || [], error: "", done: false, token });
    readWallet(w.address, fresh).then(
      (positions) => ({ positions, error: "", done: true, token }),
      (err) => ({ positions: [], error: err?.message || "Couldn't load", done: true, token }),
    ).then((entry) => {
      if (view.data.get(w.address)?.token !== token) return; // a newer load of this wallet took over
      view.data.set(w.address, entry);
      paint();
      drawer.paint();
    });
  }
  paint();
}

const currentWallet = () => view.wallets.find((w) => w.address === view.selected) || null;
const load = (fresh = false) => {
  const w = currentWallet();
  loadWallets(w ? [w] : [], fresh);
};

const valueOf = (address) => {
  const e = view.data.get(address);
  return e?.done && !e.error && known(e.positions, "value") ? portfolioTotals(e.positions, view.unit).value : null;
};

// ── Amounts ──

const unitField = (field) => `${field}${view.unit === "sol" ? "Sol" : "Usd"}`;
/** true when at least one position knows `field` in the unit on screen (SOL values can be missing) */
const known = (positions, field) => positions.some((p) => p?.[unitField(field)] != null);
const pctOf = (p) => (view.unit === "sol" ? p.pnlSolPct : p.pnlPct);

// Prices and token amounts: 4 to 5 significant digits ("0.9885", "1.08", "6.0308", "1,234.5")
function num(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (a >= 1) return v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return v.toLocaleString("en-US", { maximumSignificantDigits: 4 });
}

const symbols = (name) => {
  const [x, y] = String(name || "").split(" / ");
  return { x: x || "?", y: y || "?" };
};

const pct2 = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}%`);
const inverse = (v) => (v == null || !Number.isFinite(v) || v === 0 ? null : 1 / v);

/**
 * A DLMM pool's prices as shown: Meteora's price is Y per X; flipped it is X per Y.
 * { base, quote }: "quote per base"; price(v) turns a pool price into the shown one.
 */
function priceView(pool, name) {
  const s = symbols(name);
  const flipped = view.flipped.has(pool);
  return flipped
    ? { flipped, base: s.y, quote: s.x, price: inverse }
    : { flipped, base: s.x, quote: s.y, price: (v) => v };
}

// ── Drawer ──

const drawer = createWalletDrawer({
  root: () => /** @type {HTMLElement} */ ($("metagent-popup") || document.body),
  state: () => ({ wallets: view.wallets, selected: view.selected, unit: view.unit, valueOf }),
  select: (selected) => {
    view.selected = selectedIn(view.wallets, selected);
    saveSelected(view.selected);
    view.expanded.clear();
    load();
  },
  add: async (address, name) => {
    const res = addWallet(view.wallets, address, name);
    if (!res.ok || !res.list || !res.wallet) return { ok: false, error: res.error };
    try {
      await saveWallets(res.list);
    } catch {
      return { ok: false, error: "Couldn't save the wallet. Try again." };
    }
    view.wallets = res.list;
    view.selected = res.wallet.address;
    saveSelected(view.selected);
    view.expanded.clear();
    load();
    return { ok: true };
  },
  rename: async (address, name) => {
    const res = renameWallet(view.wallets, address, name);
    if (!res.ok || !res.list) return { ok: false, error: res.error };
    try {
      await saveWallets(res.list);
    } catch {
      return { ok: false, error: "Couldn't save the name. Try again." };
    }
    view.wallets = res.list;
    paint();
    return { ok: true };
  },
  remove: async (address) => {
    const list = removeWallet(view.wallets, address);
    try {
      await saveWallets(list);
    } catch {
      return;
    }
    // The wallet shown went: the one that took its place in the list, else the one before it
    const at = view.wallets.findIndex((w) => w.address === address);
    view.wallets = list;
    view.data.delete(address);
    if (view.selected === address) {
      view.selected = list[Math.min(at, list.length - 1)]?.address || "";
      saveSelected(view.selected);
      view.expanded.clear();
    }
    load();
  },
  // Opened: the drawer shows each wallet's value, so load the ones not read yet. Closed: repaint the button.
  changed: () => (drawer.isOpen() ? loadWallets(view.wallets) : paint()),
});

// ── Markup ──

function unitSwitch() {
  return h("div", { class: "metagent-portfolio-units", role: "group", "aria-label": "Show amounts in" },
    ...UNITS.map(([value, label]) => h("button", {
      type: "button",
      id: `metagent-portfolio-unit-${value}`,
      class: "metagent-portfolio-unit",
      "aria-pressed": view.unit === value ? "true" : "false",
      text: label,
      onclick: () => {
        if (view.unit === value) return;
        view.unit = value;
        saveUnit(value);
        paint();
        drawer.paint();
      },
    })));
}

function toolbar(loading) {
  const w = currentWallet();
  const name = w ? walletLabel(w) : "No wallet";
  const walletBtn = h("button", {
    type: "button",
    id: "metagent-portfolio-wallets",
    class: `metagent-portfolio-profile${w ? "" : " is-empty"}`,
    "aria-haspopup": "dialog",
    "aria-expanded": drawer.isOpen() ? "true" : "false",
    "aria-label": `Wallets: ${name}`,
    title: name,
    onclick: (e) => drawer.open(false, e.currentTarget),
  },
    w ? h("span", { class: "metagent-portfolio-profile-letters", "aria-hidden": "true", text: walletMonogram(w) })
      : h("span", { class: "metagent-portfolio-profile-icon", "aria-hidden": "true" }, icon("plusCircle", { size: 16 })),
  );
  return h("div", { class: "metagent-portfolio-toolbar" },
    walletBtn,
    h("span", { class: "metagent-portfolio-toolbar-gap" }),
    unitSwitch(),
    w ? h("button", {
      type: "button",
      id: "metagent-portfolio-refresh",
      class: `metagent-portfolio-icon-btn${loading ? " is-loading" : ""}`,
      "aria-label": loading ? "Refreshing" : "Refresh",
      "aria-busy": loading ? "true" : "false",
      title: loading ? "Refreshing…" : "Refresh",
      onclick: () => load(true),
    }, icon("refresh", { size: 16 })) : null,
  );
}

function hero(totals, positions, loading) {
  const pctText = totals.pct == null ? "—" : signedPct(totals.pct) || "0.00%";
  const hasValue = known(positions, "value") || !positions.length;
  return h("div", { class: "metagent-portfolio-hero" },
    toolbar(loading),
    h("div", { class: "metagent-portfolio-figures" },
      h("div", { class: "metagent-portfolio-worth" },
        h("p", { class: "metagent-portfolio-label", id: "metagent-portfolio-total-label", text: "Total value" }),
        h("p", { id: "metagent-portfolio-total", class: "metagent-portfolio-total", "aria-labelledby": "metagent-portfolio-total-label", "aria-busy": loading ? "true" : "false" },
          hasValue ? money(totals.value, view.unit) : "—"),
      ),
      h("p", { id: "metagent-portfolio-pnl", class: `metagent-portfolio-pnl ${pnlClass(totals.pnl, view.unit)}` },
        h("span", { class: "metagent-portfolio-pnl-label", text: "PnL" }),
        h("span", { class: "metagent-portfolio-pnl-value", text: known(positions, "pnl") || !positions.length ? signed(totals.pnl, view.unit) : "—" }),
        h("span", { class: "metagent-portfolio-pnl-pct", text: pctText }),
      ),
    ),
  );
}

/** "+1.18 SOL (+2.12%)" coloured by sign */
function pnlEl(pnl, pct, extraClass = "") {
  const pctText = signedPct(pct);
  return h("span", { class: `metagent-portfolio-pnl-line ${pnlClass(pnl, view.unit)} ${extraClass}`.trim() },
    h("span", { class: "metagent-sr-only", text: "PnL " }),
    signed(pnl, view.unit),
    pctText ? h("span", { class: "metagent-portfolio-pct", text: `(${pctText})` }) : null);
}

/** A labelled figure: "Balance" above "55.92 SOL", optional per-token lines below */
function figure(label, value, tokens = []) {
  return h("div", { class: "metagent-portfolio-fig" },
    h("span", { class: "metagent-portfolio-fig-label", text: label }),
    h("span", { class: "metagent-portfolio-fig-value", text: value }),
    ...tokens.filter((t) => t && t.amount != null).map((t) => {
      const worth = view.unit === "sol" ? t.sol : t.usd;
      return h("span", { class: "metagent-portfolio-token" },
        h("span", { class: "metagent-portfolio-token-amt", text: `${num(t.amount)} ${t.symbol}` }),
        // The token's worth in the unit on screen, except for the unit's own token (SOL in SOL)
        (view.unit === "sol" && t.symbol === "SOL") || worth == null ? null
          : h("span", { class: "metagent-portfolio-token-worth", text: `(${money(worth, view.unit)})` }),
      );
    }),
  );
}

/** Where the price sits in the range: a track, the range, a tick for the price now */
function rangeBar(p, flipped) {
  const { minPrice: lo, maxPrice: hi, activePrice: now } = p;
  if (lo == null || hi == null || now == null || !(hi > lo)) return null;
  const share = Math.min(100, Math.max(0, ((now - lo) / (hi - lo)) * 100));
  // Flipped, the low end of the range is the pool's high price
  const at = flipped ? 100 - share : share;
  const out = p.inRange === false || now < lo || now > hi;
  return h("span", {
    class: `metagent-portfolio-bar${out ? " is-out" : ""}`,
    role: "img",
    "aria-label": out ? "Price now is outside the range" : `Price now at ${Math.round(at)}% of the range`,
  },
    h("span", { class: "metagent-portfolio-bar-fill" }),
    h("span", { class: "metagent-portfolio-bar-now", style: `left:${at.toFixed(1)}%` }));
}

function positionRow(p) {
  const pv = priceView(p.pool, p.name);
  const dlmm = p.type === "DLMM";
  const [lo, hi] = pv.flipped ? [pv.price(p.maxPrice), pv.price(p.minPrice)] : [p.minPrice, p.maxPrice];
  const title = dlmm && lo != null && hi != null ? `${num(lo)} - ${num(hi)}` : p.type;
  const status = p.inRange === false ? h("span", { class: "metagent-portfolio-status is-out", text: "Out of range" }) : null;
  return h("li", { class: "metagent-portfolio-pos" },
    h("div", { class: "metagent-portfolio-pos-head" },
      h("span", { class: "metagent-portfolio-pos-range", text: title }),
      status,
      h("a", {
        class: "metagent-portfolio-link",
        href: p.meteoraUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        "aria-label": `Open ${p.name} position on Meteora`,
        title: "Open on Meteora",
      }, icon("arrowUpRight", { size: 10 })),
      pnlEl(p[unitField("pnl")], pctOf(p), "is-right"),
    ),
    h("p", { class: "metagent-portfolio-pos-sub" },
      h("span", { text: [dlmm ? `${pv.quote} per ${pv.base}` : "", `Opened ${ago(p.createdAt)}`].filter(Boolean).join(" · ") }),
      h("span", { class: "metagent-portfolio-fee24", text: `Fee/24h ${pct2(p.fee24hPct)}` })),
    dlmm ? rangeBar(p, pv.flipped) : null,
    h("div", { class: "metagent-portfolio-figs" },
      figure("Balance", money(p[unitField("value")], view.unit), [p.balanceX, p.balanceY]),
      figure("Unclaimed fees", money(p[unitField("unclaimed")], view.unit), [p.unclaimedX, p.unclaimedY]),
    ),
  );
}

function poolCard(g) {
  const pv = priceView(g.pool, g.name);
  const open = view.expanded.has(g.pool);
  const listId = `metagent-portfolio-pool-${g.pool}`;
  const dlmm = g.type === "DLMM";
  const sub = dlmm
    ? `Bin step ${g.binStep ?? "—"} · Fee ${formatBaseFee(g.baseFeePct)}`
    : "DAMM v2";
  const value = known(g.positions, "value") ? money(g.totals.value, view.unit) : "—";
  const fees = known(g.positions, "unclaimed") ? money(g.totals.fees, view.unit) : "—";
  const pnl = known(g.positions, "pnl") ? g.totals.pnl : null;
  const count = g.positions.length;

  const head = h("button", {
    type: "button",
    class: "metagent-portfolio-pool-head",
    "aria-expanded": open ? "true" : "false",
    "aria-controls": listId,
    onclick: () => {
      if (view.expanded.has(g.pool)) view.expanded.delete(g.pool);
      else view.expanded.add(g.pool);
      paint();
    },
  },
    h("span", { class: "metagent-portfolio-line metagent-portfolio-line-top" },
      h("span", { class: "metagent-portfolio-pair", text: g.name }),
      h("span", { class: "metagent-portfolio-value", text: value }),
    ),
    h("span", { class: "metagent-portfolio-line" },
      h("span", { class: "metagent-portfolio-sub", text: sub }),
      pnlEl(pnl, g.totals.pct, "is-right"),
    ),
    h("span", { class: "metagent-portfolio-line metagent-portfolio-facts" },
      h("span", { text: `Fees ${fees}` }),
      h("span", { text: `Fee/24h ${pct2(g.totals.fee24hPct)}` }),
      h("span", { class: "metagent-portfolio-count" },
        h("span", { "aria-hidden": "true", text: `${count} pos.` }),
        h("span", { class: "metagent-sr-only", text: `${count} position${count === 1 ? "" : "s"}` }),
        h("span", { class: "metagent-portfolio-chev", "aria-hidden": "true" }, icon("chevronDown", { size: 14 }))),
    ),
  );

  return h("li", { class: "metagent-portfolio-row" },
    h("article", { class: `metagent-portfolio-card${open ? " is-open" : ""}`, "aria-label": `${g.name}, ${g.type}` },
      head,
      // The price line sits outside the head button, so its flip button is a button of its own
      dlmm && g.activePrice != null ? h("div", { class: "metagent-portfolio-price" },
        h("span", { class: "metagent-portfolio-price-label", text: "Price" }),
        h("span", { class: "metagent-portfolio-price-value", text: num(pv.price(g.activePrice)) }),
        h("span", { class: "metagent-portfolio-price-pair", text: `${pv.quote}/${pv.base}` }),
        h("button", {
          type: "button",
          class: "metagent-portfolio-flip",
          "data-pool": g.pool,
          "aria-label": "Flip price",
          "aria-pressed": pv.flipped ? "true" : "false",
          title: `Show ${pv.base} per ${pv.quote}`,
          onclick: () => {
            if (view.flipped.has(g.pool)) view.flipped.delete(g.pool);
            else view.flipped.add(g.pool);
            paint();
          },
        }, icon("swap", { size: 14 })),
      ) : null,
      h("ul", { id: listId, class: "metagent-portfolio-positions", "aria-label": `${g.name} positions`, hidden: open ? null : true },
        ...(open ? g.positions.map(positionRow) : [])),
    ),
  );
}

function emptyState(title, text) {
  return h("div", { class: "metagent-portfolio-empty" },
    h("p", { class: "metagent-portfolio-empty-title", text: title }),
    text ? h("p", { class: "metagent-portfolio-empty-text", text }) : null,
  );
}

// ── Paint ──

function paint() {
  const panel = $(PANEL_ID);
  if (!panel) return;
  const w = currentWallet();
  const entry = w ? view.data.get(w.address) : null;
  const loading = !!w && !entry?.done;
  const positions = entry?.positions || [];
  const totals = portfolioTotals(positions, view.unit);
  panel.dataset.mood = totals.mood;

  const body = h("div", { class: "metagent-portfolio-body" });
  // No wallet yet: nothing below the hero (the profile button adds one)
  if (w) {
    if (entry?.error) body.append(h("p", { class: "metagent-portfolio-note", role: "status", text: `Couldn't load ${walletLabel(w)}: ${entry.error}` }));
    const list = h("ul", { class: "metagent-portfolio-list", "aria-label": "Open positions", "aria-busy": loading ? "true" : "false" },
      ...groupByPool(positions, view.unit).map(poolCard));
    body.append(list);
    if (!loading && !positions.length && !entry?.error) {
      body.append(emptyState("No open positions", "This wallet has no open DLMM or DAMM v2 position."));
    }
  }
  // Read out by screen readers only: no box appears and disappears on screen
  if (w) body.append(h("p", { class: "metagent-sr-only", role: "status", text: loading ? "Loading positions" : "" }));

  // Keep focus on a control that survives the repaint (the toolbar and cards are rebuilt)
  const active = panel.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
  const focusKey = active?.id || (active?.classList.contains("metagent-portfolio-pool-head") ? `pool:${active.getAttribute("aria-controls")}`
    : active?.classList.contains("metagent-portfolio-flip") ? `flip:${active.dataset.pool}` : "");
  panel.replaceChildren(hero(totals, positions, loading), body);
  if (focusKey.startsWith("flip:")) /** @type {HTMLElement | null} */ (panel.querySelector(`.metagent-portfolio-flip[data-pool="${focusKey.slice(5)}"]`))?.focus();
  else if (focusKey.startsWith("pool:")) /** @type {HTMLElement | null} */ (panel.querySelector(`[aria-controls="${focusKey.slice(5)}"]`))?.focus();
  else if (focusKey) $(focusKey)?.focus();
}

/** Opens the tab: reads the wallets, paints at once, then loads the positions. */
export async function renderPortfolio() {
  const { wallets, selected, unit } = await loadPortfolio();
  view.wallets = wallets;
  view.selected = selected;
  view.unit = unit;
  load();
}

/** Escape on the tab: closes the drawer's menu, then the drawer. true when it did. */
export function portfolioBack() {
  if (!drawer.isOpen()) return false;
  drawer.back();
  return true;
}

/** Leaving the tab closes the drawer */
export function leavePortfolio() {
  if (drawer.isOpen()) drawer.close();
}
