import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { money, signed, signedPct, pnlClass, ago } from "../cards/wallet/format.js";
import { addWallet, removeWallet, renameWallet, walletLabel, walletMonogram, portfolioTotals, groupByType, selectedIn, loadPortfolio, saveWallets, saveSelected, saveUnit } from "./portfolio-store.js";
import { createWalletDrawer } from "./wallet-drawer.js";
import { copyAddress } from "./menus.js";
import { layoutCharts } from "./portfolio/charts.js";
import { createPortfolioLoader } from "./portfolio/loader.js";
import { createPortfolioCards, known } from "./portfolio/cards.js";

const PANEL_ID = "metagent-popup-panel-portfolio";
const UNITS = /** @type {const} */ ([["usd", "USD"], ["sol", "SOL"]]);

const view = {
  wallets: /** @type {import("./portfolio-store.js").Wallet[]} */ ([]),
  selected: "",
  unit: /** @type {import("./portfolio-store.js").Unit} */ ("usd"),
  folded: new Set(), expanded: new Set(), flipped: new Set(),
  bins: new Map(), binsAsked: new Set(), data: new Map(),
  logos: new Map(), logosAsked: new Set(), logosBroken: new Set(),
  holdings: new Map(), holdingsAsked: new Map(),
  snapshots: /** @type {Map<string, import("./portfolio-store.js").Snapshot>} */ (new Map()),
};

const currentWallet = () => view.wallets.find((w) => w.address === view.selected) || null;
const valueOf = (address) => {
  const e = view.data.get(address);
  return e?.done && !e.error && (known(view.unit, e.positions, "value") || !e.positions.length) ? portfolioTotals(e.positions, view.unit).value : null;
};

const loader = createPortfolioLoader(view, { onPaint: () => paint(), onDrawerPaint: () => drawer.paint() });
const cards = createPortfolioCards(view, { onPaint: () => paint() });
const load = (fresh = false) => { const w = currentWallet(); if (w) loader.loadHoldings(w.address); loader.loadWallets(w ? [w] : [], fresh); };

const drawer = createWalletDrawer({
  root: () => /** @type {HTMLElement} */ ($("metagent-popup") || document.body),
  state: () => ({ wallets: view.wallets, selected: view.selected, unit: view.unit, valueOf }),
  select: (selected) => { view.selected = selectedIn(view.wallets, selected); saveSelected(view.selected); load(); },
  add: async (address, name) => {
    const res = addWallet(view.wallets, address, name);
    if (!res.ok || !res.list || !res.wallet) return { ok: false, error: res.error };
    try { await saveWallets(res.list); } catch { return { ok: false, error: "Couldn't save the wallet. Try again." }; }
    view.wallets = res.list;
    view.selected = res.wallet.address;
    saveSelected(view.selected);
    load();
    return { ok: true };
  },
  rename: async (address, name) => {
    const res = renameWallet(view.wallets, address, name);
    if (!res.ok || !res.list) return { ok: false, error: res.error };
    try { await saveWallets(res.list); } catch { return { ok: false, error: "Couldn't save the name. Try again." }; }
    view.wallets = res.list;
    paint();
    return { ok: true };
  },
  remove: async (address) => {
    const list = removeWallet(view.wallets, address);
    try { await saveWallets(list); } catch { return; }
    const at = view.wallets.findIndex((w) => w.address === address);
    view.wallets = list;
    view.data.delete(address);
    view.holdings.delete(address);
    loader.dropSnapshot(address);
    if (view.selected === address) { view.selected = list[Math.min(at, list.length - 1)]?.address || ""; saveSelected(view.selected); }
    load();
  },
  changed: () => (drawer.isOpen() ? loader.loadWallets(view.wallets) : paint()),
});

const unitSwitch = () => h("div", { class: "metagent-portfolio-units", role: "group", "aria-label": "Show amounts in" },
  ...UNITS.map(([value, label]) => h("button", {
    type: "button", id: `metagent-portfolio-unit-${value}`, class: "metagent-portfolio-unit",
    "aria-pressed": view.unit === value ? "true" : "false", text: label,
    onclick: () => { if (view.unit !== value) { view.unit = value; saveUnit(value); paint(); drawer.paint(); } },
  })));

function toolbar(loading) {
  const w = currentWallet(), name = w ? walletLabel(w) : "No wallet";
  return h("div", { class: "metagent-portfolio-toolbar" },
    h("button", {
      type: "button", id: "metagent-portfolio-wallets", class: `metagent-portfolio-profile${w ? "" : " is-empty"}`,
      "aria-haspopup": "dialog", "aria-expanded": drawer.isOpen() ? "true" : "false", "aria-label": `Wallets: ${name}`,
      title: name, onclick: (e) => drawer.open(false, e.currentTarget),
    }, w ? h("span", { class: "metagent-portfolio-profile-letters", "aria-hidden": "true", text: walletMonogram(w) })
      : h("span", { class: "metagent-portfolio-profile-icon", "aria-hidden": "true" }, icon("plusCircle", { size: 16 }))),
    w ? h("div", { class: "metagent-portfolio-ident" },
      h("span", { id: "metagent-portfolio-wallet-name", class: "metagent-portfolio-wallet-name", title: name, text: name }),
      h("button", { type: "button", id: "metagent-portfolio-copy", class: "metagent-portfolio-copy", "aria-label": "Copy wallet address", title: "Copy address", onclick: () => copyAddress(w.address) }, icon("copy", { size: 14 }))) : null,
    h("span", { class: "metagent-portfolio-toolbar-gap" }),
    unitSwitch(),
    w ? h("button", {
      type: "button", id: "metagent-portfolio-refresh", class: `metagent-portfolio-icon-btn${loading ? " is-loading" : ""}`,
      "aria-label": loading ? "Refreshing" : "Refresh", "aria-busy": loading ? "true" : "false", title: loading ? "Refreshing…" : "Refresh",
      onclick: () => load(true),
    }, icon("refresh", { size: 16 })) : null);
}

function holdingsRow(address) {
  const got = view.holdings.get(address);
  const item = (key, label, text) => h("p", { class: "metagent-portfolio-holding" },
    h("span", { class: "metagent-portfolio-holding-label", id: `metagent-portfolio-holding-${key}-label`, text: label }),
    h("span", { class: "metagent-portfolio-holding-value", id: `metagent-portfolio-holding-${key}`, "aria-labelledby": `metagent-portfolio-holding-${key}-label` }, text));
  return h("div", { id: "metagent-portfolio-holdings", class: "metagent-portfolio-holdings", role: "group", "aria-label": "Wallet balance" },
    item("sol", "SOL", got ? money(got.sol, "sol") : "—"), item("usdc", "USDC", got ? money(got.usdc, "usd") : "—"));
}

function hero(totals, positions, loading) {
  const pctText = totals.pct == null ? "—" : signedPct(totals.pct) || "0.00%";
  const hasValue = known(view.unit, positions, "value") || !positions.length;
  return h("div", { class: "metagent-portfolio-hero" },
    toolbar(loading),
    h("div", { class: "metagent-portfolio-figures" },
      h("div", { class: "metagent-portfolio-worth" },
        h("p", { class: "metagent-portfolio-label", id: "metagent-portfolio-total-label", text: "Total value" }),
        h("p", { id: "metagent-portfolio-total", class: "metagent-portfolio-total", "aria-labelledby": "metagent-portfolio-total-label", "aria-busy": loading ? "true" : "false" },
          hasValue ? money(totals.value, view.unit) : "—")),
      h("p", { id: "metagent-portfolio-pnl", class: `metagent-portfolio-pnl ${pnlClass(totals.pnl, view.unit)}` },
        h("span", { class: "metagent-portfolio-pnl-label", text: "PnL" }),
        h("span", { class: "metagent-portfolio-pnl-value", text: known(view.unit, positions, "pnl") || !positions.length ? signed(totals.pnl, view.unit) : "—" }),
        h("span", { class: "metagent-portfolio-pnl-pct", text: pctText }))),
    currentWallet() ? holdingsRow(view.selected) : null);
}

/** @type {ResizeObserver | null} */ let resizer = null;
let lastWidth = 0;

function paint() {
  try { paintNow(); } catch (err) {
    const w = currentWallet(), entry = w ? view.data.get(w.address) : null;
    if (!w || !entry || entry.snapshotAt == null) throw err;
    loader.dropSnapshot(w.address);
    view.data.set(w.address, { ...entry, positions: [], snapshotAt: null });
    paintNow();
  }
}

function paintNow() {
  const panel = $(PANEL_ID);
  if (!panel) return;
  const w = currentWallet(), entry = w ? view.data.get(w.address) : null;
  const loading = !!w && !entry?.done, positions = entry?.positions || [], totals = portfolioTotals(positions, view.unit);
  panel.dataset.mood = totals.mood;
  loader.loadLogos(positions);

  const body = h("div", { class: "metagent-portfolio-body" });
  if (w) {
    if (entry?.error) {
      const age = entry.snapshotAt != null && positions.length ? ` Showing positions from ${ago(entry.snapshotAt / 1000)}.` : "";
      body.append(h("p", { class: "metagent-portfolio-note", role: "status", text: `Couldn't load ${walletLabel(w)}: ${entry.error}${age}` }));
    } else if (entry?.failed?.length || entry?.scanCapped) {
      const parts = [];
      if (entry.failed?.length) {
        const lpFailed = entry.failed.filter((s) => !/limit orders/i.test(s));
        const loFailed = entry.failed.filter((s) => /limit orders/i.test(s));
        if (lpFailed.length) parts.push(`Couldn't load ${lpFailed.join(" or ")} positions.`);
        if (loFailed.length) parts.push(`Couldn't load ${loFailed.join(" or ").toLowerCase()}.`);
      }
      if (entry.scanCapped) parts.push("Showing the newest positions only.");
      body.append(h("p", { class: "metagent-portfolio-note", role: "status", text: parts.join(" ") }));
    }
    body.append(h("ul", { class: "metagent-portfolio-list", "aria-label": "Open positions", "aria-busy": loading ? "true" : "false" },
      ...groupByType(positions, view.unit).map(cards.groupSection)));
    if (!loading && !positions.length && !entry?.error && !entry?.failed?.length) {
      body.append(h("div", { class: "metagent-portfolio-empty" },
        h("p", { class: "metagent-portfolio-empty-title", text: "No open positions" }),
        h("p", { class: "metagent-portfolio-empty-text", text: "This wallet has no open DLMM, DLMM Pro, DAMM v2 positions, or limit orders." })));
    }
    body.append(h("p", { class: "metagent-sr-only", role: "status", text: loading ? "Loading positions" : "" }));
  }

  const active = panel.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
  const focusKey = active?.id ? active.id
    : active?.matches(".metagent-portfolio-group-head, .metagent-portfolio-pool-head") ? `controls:${active.getAttribute("aria-controls")}`
    : active?.classList.contains("metagent-portfolio-flip") ? `flip:${active.dataset.pool}`
    : active?.classList.contains("metagent-portfolio-card") ? `card:${active.dataset.address}` : "";
  panel.replaceChildren(hero(totals, positions, loading), body);
  layoutCharts(panel);
  if (!resizer && typeof ResizeObserver === "function") {
    lastWidth = panel.clientWidth;
    resizer = new ResizeObserver(() => {
      const current = $(PANEL_ID);
      if (!current || current.clientWidth === lastWidth) return;
      lastWidth = current.clientWidth;
      layoutCharts(current);
    });
    resizer.observe(panel);
  }
  const find = (sel, test) => /** @type {HTMLElement | undefined} */ ([...panel.querySelectorAll(sel)].find(test));
  const [kind, key] = [focusKey.slice(0, focusKey.indexOf(":")), focusKey.slice(focusKey.indexOf(":") + 1)];
  if (kind === "controls") find("[aria-controls]", (el) => el.getAttribute("aria-controls") === key)?.focus();
  else if (kind === "flip") find(".metagent-portfolio-flip", (el) => /** @type {HTMLElement} */ (el).dataset.pool === key)?.focus();
  else if (kind === "card") find(".metagent-portfolio-card", (el) => /** @type {HTMLElement} */ (el).dataset.address === key)?.focus();
  else if (focusKey) $(focusKey)?.focus();
}

export async function renderPortfolio() {
  const { wallets, selected, unit, snapshots, logos } = await loadPortfolio();
  for (const [mint, { logo }] of logos) {
    if (logo && !view.logosBroken.has(logo)) view.logos.set(mint, logo);
    view.logosAsked.add(mint);
  }
  Object.assign(view, { wallets, selected, unit, snapshots });
  load();
}

export const portfolioBack = () => (drawer.isOpen() ? (drawer.back(), true) : false);
export const leavePortfolio = () => { if (drawer.isOpen()) drawer.close(); };
