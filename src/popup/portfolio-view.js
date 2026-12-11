/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup Portfolio tab: the open LP positions of one
   watched wallet.
   Top: the round profile button with the wallet's monogram (opens
   the wallet drawer, src/popup/wallet-drawer.js), the wallet's
   name with a copy button (toast: src/popup/toast.js), the USD / SOL
   switch for every amount on the tab, and Refresh; below them the
   total value with the PnL right beside it, and under them the
   wallet's free SOL (in SOL) and USDC (in dollars), which the switch
   leaves alone (MSG.FETCH_WALLET_HOLDINGS). Below: two groups,
   DLMM then DAMM v2, each folding open and shut from its header
   (count, unclaimed fees, PnL). Collapsed, every card is the same
   size: its name, a sub line and a grid of figures.
   - DLMM, as on Meteora's portfolio: one card per POOL with six
     figures (PnL, liquidity, claimable fees, 24h Fee/TVL, the price
     with its flip button, how many positions are in range). No bars
     on it: a pool's positions are never merged into one chart.
     Opened: one compact row per position, a small chart of its OWN
     bins on the left (the bin holding the price in white, an arrow
     under it, the lowest and highest price under the bars), its
     range, Meteora link, opening time, Fee/TVL and PnL on the right,
     and liquidity and fees with their tokens below.
   - DAMM v2: one card per position that never opens (a link to
     Meteora): PnL, value, 24h Fee/TVL, unclaimed fees with their
     tokens (left) and total fees earned (right). A standard DAMM v2
     pool has no range, so no bins.
   The panel's data-mood picks the art behind it (styles/portfolio.css):
   the leaping bot when the PnL is 0 or up, the falling one when down.
   Loading adds no box of its own: the Refresh button spins and the
   cards already shown stay until the new ones land. On opening, a
   wallet's last open positions (saved snapshot, at most 24h old,
   KEYS.portfolioSnapshot) show at once while they reload; a failed
   load keeps them, with their age in the note.
   Data: the wallet history's background reader (MSG.FETCH_WALLET_LP,
   src/bg/wallet.js), status "open", page after page; the bins:
   MSG.FETCH_LP_BINS (src/bg/bins.js). Bar maths: portfolio-bins.js.
   Wallet rules, totals, grouping: src/popup/portfolio-store.js.
   ────────────────────────────────────────────────────────────── */

import { ask, MSG, WALLET_LP_REPLY_TIMEOUT_MS, LP_BINS_MAX_ID, LP_BINS_MAX_WIDTH, sleep } from "../shared/protocol.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { formatBaseFee } from "../formatters.js";
import { money, signed, signedPct, pnlClass, ago } from "../cards/wallet/format.js";
import {
  addWallet, removeWallet, renameWallet, walletLabel, walletMonogram, portfolioTotals, groupByType, groupByPool, selectedIn,
  loadPortfolio, saveWallets, saveSelected, saveUnit, saveSnapshots, SNAPSHOT_MAX_AGE_MS,
} from "./portfolio-store.js";
import { createWalletDrawer } from "./wallet-drawer.js";
import { copyAddress } from "./toast.js";
import { binStrip, binBars, nowLabelSide, priceShare } from "./portfolio-bins.js";

const PANEL_ID = "metagent-popup-panel-portfolio";
const MAX_PAGES = 10;       // 50 open positions
const UNSETTLED_TRIES = 3;  // a page cut short (rate limit) is asked for again this often
const OPEN_FILTER = Object.freeze({ token: "", exclude: [], status: "open", from: null, to: null, showEmpty: false });
const UNITS = /** @type {const} */ ([["usd", "USD"], ["sol", "SOL"]]);
const BINS_PER_ASK = 20;    // FETCH_LP_BINS takes at most this many positions
const BINS_H = 18;          // the bars' height in CSS px (styles/portfolio.css: .metagent-portfolio-bins)
const LABEL_GAP = 6;        // CSS px kept between two price labels

const view = {
  wallets: /** @type {import("./portfolio-store.js").Wallet[]} */ ([]),
  selected: "",
  unit: /** @type {import("./portfolio-store.js").Unit} */ ("usd"),
  /** groups ("DLMM", "DAMM v2") folded shut by the user, for the popup's life */
  folded: new Set(),
  /** DLMM pools opened by the user, for the popup's life */
  expanded: new Set(),
  /** pools whose prices are shown flipped (X per Y instead of Y per X), for the popup's life */
  flipped: new Set(),
  /** open DLMM position address → its bins (LpBins), or null when they couldn't be read */
  bins: new Map(),
  /** position addresses whose bins are being read */
  binsAsked: new Set(),
  /** address → { positions, error, done, token, snapshotAt }: kept for the popup's life, so the drawer can show values.
   *  snapshotAt: when the positions shown were saved (a snapshot), null for positions read now */
  data: new Map(),
  /** token mint → its Jupiter logo URL (FETCH_TOKEN_LOGOS), for the popup's life; no entry: monogram */
  logos: new Map(),
  /** mints already asked for (answered or not): each is asked once per popup */
  logosAsked: new Set(),
  /** logo URLs that failed to load: shown as the monogram from then on, never tried again */
  logosBroken: new Set(),
  /** address → { sol, usdc } last read (free native SOL and USDC), for the popup's life; a failed re-read keeps it */
  holdings: new Map(),
  /** address → token of its newest holdings read, so an older answer never overwrites a newer one */
  holdingsAsked: new Map(),
  /** address → { at, positions }: each wallet's last open positions, saved (KEYS.portfolioSnapshot) */
  snapshots: /** @type {Map<string, import("./portfolio-store.js").Snapshot>} */ (new Map()),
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

/** The saved positions of `address` while they may be shown (not older than SNAPSHOT_MAX_AGE_MS), else null */
function snapshotOf(address) {
  const snap = view.snapshots.get(address);
  return snap && Date.now() - snap.at <= SNAPSHOT_MAX_AGE_MS ? snap : null;
}

/** Forgets the saved positions of `address` (removed wallet, or a snapshot that can't be shown) */
function dropSnapshot(address) {
  if (!view.snapshots.delete(address)) return;
  saveSnapshots(view.snapshots, view.wallets);
}

/** Loads `wallets` (all of them again when `fresh`, else only those not loaded yet). */
function loadWallets(wallets, fresh = false) {
  for (const w of wallets) {
    const had = view.data.get(w.address);
    if (had && !fresh && (had.done ? !had.error : true)) continue;
    const token = {};
    // The positions already shown stay until the new ones land; nothing read yet: the saved ones
    const snap = snapshotOf(w.address);
    const keep = had?.positions?.length ? had : snap ? { positions: snap.positions, snapshotAt: snap.at } : null;
    view.data.set(w.address, { positions: keep?.positions || [], error: "", done: false, token, snapshotAt: keep?.snapshotAt ?? null });
    readWallet(w.address, fresh).then(
      (positions) => ({ positions, error: "", done: true, token, snapshotAt: null }),
      (err) => {
        // A failed load keeps the saved positions on screen, with their age in the note
        const last = snapshotOf(w.address);
        return { positions: last?.positions || [], error: err?.message || "Couldn't load", done: true, token, snapshotAt: last?.at ?? null };
      },
    ).then((entry) => {
      if (view.data.get(w.address)?.token !== token) return; // a newer load of this wallet took over
      view.data.set(w.address, entry);
      if (!entry.error) {
        // Saved for the next opening, while the wallet is still in the list
        if (view.wallets.some((x) => x.address === w.address)) {
          view.snapshots.set(w.address, { at: Date.now(), positions: entry.positions });
          saveSnapshots(view.snapshots, view.wallets);
        }
        loadBins(entry.positions, fresh);
      }
      paint();
      drawer.paint();
    });
  }
  paint();
}

// The background refuses a whole batch with one bad range: those positions get the plain track
const validBinRange = (p) =>
  Number.isInteger(p.lowerBinId) && Number.isInteger(p.upperBinId) &&
  Math.abs(p.lowerBinId) <= LP_BINS_MAX_ID && Math.abs(p.upperBinId) <= LP_BINS_MAX_ID &&
  p.upperBinId >= p.lowerBinId && p.upperBinId - p.lowerBinId < LP_BINS_MAX_WIDTH;

/** Reads the bins of the open DLMM positions not read yet (all of them again when `fresh`). */
function loadBins(positions, fresh = false) {
  const dlmm = positions.filter((p) => p?.type === "DLMM" && p.address);
  for (const p of dlmm) if (!validBinRange(p)) view.bins.set(p.address, null);
  const wanted = dlmm.filter((p) => validBinRange(p) && !view.binsAsked.has(p.address) && (fresh || !view.bins.has(p.address)));
  for (let i = 0; i < wanted.length; i += BINS_PER_ASK) {
    const batch = wanted.slice(i, i + BINS_PER_ASK);
    batch.forEach((p) => view.binsAsked.add(p.address));
    ask({
      type: MSG.FETCH_LP_BINS,
      positions: batch.map((p) => ({ address: p.address, pool: p.pool, lowerBinId: p.lowerBinId, upperBinId: p.upperBinId })),
    }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS }).catch(() => null).then((reply) => {
      for (const p of batch) {
        view.binsAsked.delete(p.address);
        const got = reply?.success ? reply.bins?.[p.address] ?? null : null;
        // A failed re-read keeps the bars already shown
        if (got || !view.bins.get(p.address)) view.bins.set(p.address, got);
      }
      paint();
    });
  }
}

// A logo is only ever shown from Jupiter's image host (the background checks it too)
const JUPITER_LOGO = /^https:\/\/static\.datapi\.jup\.ag\//i;

/** Asks once for the Jupiter logos of the mints in `positions` not asked yet; repaints when some arrive. */
function loadLogos(positions) {
  const mints = [...new Set(positions.flatMap((p) => [p?.mintX, p?.mintY]))]
    .filter((m) => typeof m === "string" && m && !view.logosAsked.has(m));
  if (!mints.length) return;
  mints.forEach((m) => view.logosAsked.add(m));
  ask({ type: MSG.FETCH_TOKEN_LOGOS, mints }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS })
    .catch(() => null)
    .then((reply) => {
      let found = false;
      for (const m of mints) {
        const url = reply?.success ? reply.logos?.[m] : null;
        if (typeof url === "string" && JUPITER_LOGO.test(url)) {
          view.logos.set(m, url);
          found = true;
        }
      }
      if (found) paint();
    });
}

/** Reads the wallet's free SOL and USDC (every opening, wallet switch and Refresh: balances move) */
function loadHoldings(address) {
  const token = {};
  view.holdingsAsked.set(address, token);
  ask({ type: MSG.FETCH_WALLET_HOLDINGS, wallet: address }, { timeoutMs: WALLET_LP_REPLY_TIMEOUT_MS })
    .catch(() => null)
    .then((reply) => {
      if (view.holdingsAsked.get(address) !== token) return;
      view.holdingsAsked.delete(address);
      const ok = reply?.success && Number.isFinite(reply.sol) && Number.isFinite(reply.usdc);
      if (ok) view.holdings.set(address, { sol: reply.sol, usdc: reply.usdc });
      paint();
    });
}

const currentWallet = () => view.wallets.find((w) => w.address === view.selected) || null;
const load = (fresh = false) => {
  const w = currentWallet();
  if (w) loadHoldings(w.address);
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

const tokenMono = (symbol) =>
  h("span", { class: "metagent-portfolio-mono", text: (symbol || "?").slice(0, 2).toUpperCase() });

/**
 * One token's 18 px circle: its logo, or its monogram when it has none. A logo that fails to load
 * becomes the monogram (and stays one), so no broken-image icon shows.
 */
function tokenIcon(symbol, mint) {
  const logo = mint ? view.logos.get(mint) : undefined;
  if (!logo || view.logosBroken.has(logo)) return tokenMono(symbol);
  const img = h("img", {
    class: "metagent-portfolio-logo",
    alt: "",
    width: "18",
    height: "18",
    loading: "lazy",
    decoding: "async",
    referrerpolicy: "no-referrer",
    onerror: () => {
      view.logosBroken.add(logo);
      img.replaceWith(tokenMono(symbol));
    },
  });
  img.src = logo; // set last, after the error handler is attached
  return img;
}

/** A card's two token circles, X then Y. Decorative: the pair name is in the card's text. */
function tokenSlot(p) {
  const s = symbols(p.name);
  return h("span", { class: "metagent-portfolio-tokens", "aria-hidden": "true" }, tokenIcon(s.x, p.mintX), tokenIcon(s.y, p.mintY));
}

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
    view.holdings.delete(address);
    dropSnapshot(address);
    if (view.selected === address) {
      view.selected = list[Math.min(at, list.length - 1)]?.address || "";
      saveSelected(view.selected);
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
  // The wallet's name and a button that copies its full address
  const ident = w ? h("div", { class: "metagent-portfolio-ident" },
    h("span", { id: "metagent-portfolio-wallet-name", class: "metagent-portfolio-wallet-name", title: name, text: name }),
    h("button", {
      type: "button",
      id: "metagent-portfolio-copy",
      class: "metagent-portfolio-copy",
      "aria-label": "Copy wallet address",
      title: "Copy address",
      onclick: () => copyAddress(w.address),
    }, icon("copy", { size: 14 })),
  ) : null;
  return h("div", { class: "metagent-portfolio-toolbar" },
    walletBtn,
    ident,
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

/** Free SOL (in SOL) and USDC (in dollars): fixed units, the USD / SOL switch never changes them */
function holdingsRow(address) {
  const got = view.holdings.get(address);
  const item = (key, label, text) => h("p", { class: "metagent-portfolio-holding" },
    h("span", { class: "metagent-portfolio-holding-label", id: `metagent-portfolio-holding-${key}-label`, text: label }),
    h("span", { class: "metagent-portfolio-holding-value", id: `metagent-portfolio-holding-${key}`, "aria-labelledby": `metagent-portfolio-holding-${key}-label` }, text));
  return h("div", { id: "metagent-portfolio-holdings", class: "metagent-portfolio-holdings", role: "group", "aria-label": "Wallet balance" },
    item("sol", "SOL", got ? money(got.sol, "sol") : "—"),
    item("usdc", "USDC", got ? money(got.usdc, "usd") : "—"),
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
    currentWallet() ? holdingsRow(view.selected) : null,
  );
}

/** "+1.18 SOL (+2.12%)" coloured by sign */
function pnlEl(pnl, pct, extraClass = "") {
  const pctText = signedPct(pct);
  return h("span", { class: `metagent-portfolio-pnl-line ${pnlClass(pnl, view.unit)} ${extraClass}`.trim() },
    h("span", { class: "metagent-sr-only", text: "PnL " }),
    pnl == null ? "—" : signed(pnl, view.unit),
    pctText ? h("span", { class: "metagent-portfolio-pct", text: `(${pctText})` }) : null);
}

/** A position's figure in the unit on screen, "—" when unknown */
const amount = (p, field) => (p?.[unitField(field)] == null ? "—" : money(p[unitField(field)], view.unit));
/** A sum over positions in the unit on screen, "—" when none of them knows it */
const sumOf = (positions, field, value) => (known(positions, field) ? money(value, view.unit) : "—");

// ── Bin charts ──

/** Where the price is against a range: "below", "above", "in", or null when unknown */
function priceSide(p, lp) {
  if (lp && Number.isInteger(lp.activeBinId)) {
    return lp.activeBinId < lp.lowerBinId ? "below" : lp.activeBinId > lp.upperBinId ? "above" : "in";
  }
  const { activePrice: now, minPrice: lo, maxPrice: hi } = p;
  if ([now, lo, hi].every((v) => Number.isFinite(v))) return now < lo ? "below" : now > hi ? "above" : "in";
  return p.inRange === true ? "in" : null;
}

/** Flipped, the pool's high prices are the low shown ones */
const shownSide = (side, flipped) => (!flipped ? side : side === "below" ? "above" : side === "above" ? "below" : side);

/** Chart element → what layoutCharts() needs to draw it */
const chartData = new WeakMap();

/**
 * A bin chart: the bars (or a plain track while the bins are unknown), the arrow, and the lowest,
 * now and highest price. `range`: { minPrice, maxPrice, activePrice, inRange } in the pool's prices.
 */
function binChart(range, lp, name, pv, { mini = false } = {}) {
  const side = shownSide(priceSide(range, lp), pv.flipped);
  const out = side === "below" || side === "above";
  const [lo, hi] = pv.flipped ? [inverse(range.maxPrice), inverse(range.minPrice)] : [range.minPrice, range.maxPrice];
  const now = pv.price(range.activePrice);
  const where = side === "below" ? "below the range" : side === "above" ? "above the range" : side === "in" ? "inside the range" : "unknown";
  const label = lp?.bins?.length
    ? `Liquidity in ${lp.bins.length} bin${lp.bins.length === 1 ? "" : "s"} of ${name}: ${pv.flipped ? pv.base : pv.quote} side on the left. Price now ${where}.`
    : `Price range of ${name}. Price now ${where}.`;
  const chart = h("div", { class: `metagent-portfolio-chart${out ? " is-out" : ""}${pv.flipped ? " is-flipped" : ""}${mini ? " is-mini" : ""}` },
    lp?.bins?.length
      ? h("canvas", { class: "metagent-portfolio-bins", role: "img", "aria-label": label })
      : h("span", { class: "metagent-portfolio-track", role: "img", "aria-label": label }),
    h("span", { class: `metagent-portfolio-bins-arrow${out ? " is-out" : ""}`, "aria-hidden": "true" }),
    h("span", { class: "metagent-portfolio-prices" },
      h("span", { class: "metagent-portfolio-price-min" },
        h("span", { class: "metagent-sr-only", text: "Lowest price " }), num(lo)),
      // A small chart has room for the lowest and highest price only (the pool price is on the card)
      mini ? null : h("span", { class: "metagent-portfolio-price-now" },
        h("span", { class: "metagent-portfolio-price-now-word", text: "now " }),
        h("span", { class: "metagent-portfolio-price-now-value", text: num(now) })),
      h("span", { class: "metagent-portfolio-price-max" },
        h("span", { class: "metagent-sr-only", text: "Highest price " }), num(hi))),
  );
  chartData.set(chart, { lp, side, flipped: pv.flipped, range: { lo, hi, now } });
  return chart;
}

/** Draws the bars: one width for every bar, whole device pixels; the bar holding the price in white */
function drawBins(canvas, strip, bars, widthPx) {
  const dpr = window.devicePixelRatio || 1;
  const heightPx = Math.round(BINS_H * dpr);
  canvas.width = widthPx;
  canvas.height = heightPx;
  canvas.style.width = `${widthPx / dpr}px`;
  Object.assign(canvas.dataset, {
    bars: String(strip.bars), per: String(strip.per), barPx: String(strip.barPx),
    gapPx: String(strip.gapPx), offsetPx: String(strip.offsetPx),
  });
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const css = getComputedStyle(canvas);
  const colour = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const ySide = colour("--pf-bin-y", "#38BDF8");
  const xSide = colour("--pf-bin-x", "#8B5CF6");
  const now = colour("--pf-bin-now", "#FFFFFF");
  const out = !bars.some((b) => b.lit);
  ctx.clearRect(0, 0, widthPx, heightPx);
  bars.forEach((b, i) => {
    // The bar holding the price always shows, even when it holds nothing
    const pct = b.lit ? Math.max(b.h, 10) : b.h;
    if (!pct) return;
    const barH = Math.max(1, Math.round((pct / 100) * heightPx));
    ctx.globalAlpha = b.lit ? 1 : out ? 0.4 : 0.6;
    ctx.fillStyle = b.lit ? now : b.ySide ? ySide : xSide;
    ctx.fillRect(strip.offsetPx + i * (strip.barPx + strip.gapPx), heightPx - barH, strip.barPx, barH);
  });
  ctx.globalAlpha = 1;
}

/**
 * Lays out every chart in `root` once it is on screen: draws the bars (mirrored when the pool's
 * price is flipped), puts the arrow under the bar holding the price (at the edge the price passed
 * when out of range), and places the three prices so they never overlap: "now" joins the lowest or
 * highest when it can't fit between them. Widths are read first, then everything is written.
 */
function layoutCharts(root) {
  const charts = /** @type {HTMLElement[]} */ ([...root.querySelectorAll(".metagent-portfolio-chart")]);
  const widths = charts.map((c) => c.clientWidth);
  const dpr = window.devicePixelRatio || 1;
  charts.forEach((chart, i) => {
    const data = chartData.get(chart);
    const width = widths[i];
    if (!data || !width) return;
    const { lp, side, flipped, range } = data;
    const canvas = /** @type {HTMLCanvasElement | null} */ (chart.querySelector("canvas.metagent-portfolio-bins"));
    let start = 0, end = width, arrowX = /** @type {number | null} */ (null);
    if (canvas && lp?.bins?.length) {
      const strip = binStrip(lp.bins.length, width, dpr);
      // Which token each bar holds, in the pool's own direction: below the active bin the Y token
      const pool = binBars(lp, strip.per);
      const lit = pool.findIndex((b) => b.lit);
      const above = lp.activeBinId > lp.upperBinId;
      const bars = pool.map((b, k) => ({ ...b, ySide: lit >= 0 ? k < lit : above || (lp.activeBinId >= lp.lowerBinId && b.y >= b.x) }));
      if (flipped) bars.reverse();
      drawBins(canvas, strip, bars, Math.round(width * dpr));
      start = strip.offsetPx / dpr;
      end = (strip.offsetPx + strip.totalPx) / dpr;
      const at = bars.findIndex((b) => b.lit);
      if (side === "below") arrowX = start;
      else if (side === "above") arrowX = end;
      else if (at >= 0) arrowX = (strip.offsetPx + at * (strip.barPx + strip.gapPx) + strip.barPx / 2) / dpr;
    } else {
      const share = side === "below" ? 0 : side === "above" ? 1 : priceShare(range.now, range.lo, range.hi);
      arrowX = share == null ? null : share * width;
    }
    const arrow = /** @type {HTMLElement} */ (chart.querySelector(".metagent-portfolio-bins-arrow"));
    const min = /** @type {HTMLElement} */ (chart.querySelector(".metagent-portfolio-price-min"));
    const max = /** @type {HTMLElement} */ (chart.querySelector(".metagent-portfolio-price-max"));
    const now = /** @type {HTMLElement | null} */ (chart.querySelector(".metagent-portfolio-price-now"));
    arrow.hidden = arrowX == null;
    if (arrowX != null) arrow.style.left = `${arrowX}px`;
    if (now) {
      now.hidden = arrowX == null || range.now == null;
      now.classList.remove("is-joined-left", "is-joined-right");
    }
    const [minW, maxW, middleW] = [min.offsetWidth, max.offsetWidth, now ? now.offsetWidth : 0];
    min.style.left = `${start}px`;
    max.style.left = `${end - maxW}px`;
    if (!now || now.hidden || arrowX == null) return;
    const where = nowLabelSide({ nowCenter: arrowX - start, nowWidth: middleW, minWidth: minW, maxWidth: maxW, width: end - start, gap: LABEL_GAP });
    if (where === "middle") {
      now.style.left = `${arrowX - middleW / 2}px`;
      return;
    }
    // Joined: "now <price>" beside the edge price, a dot between them (CSS)
    now.classList.add(where === "left" ? "is-joined-left" : "is-joined-right");
    const joinedW = now.offsetWidth;
    now.style.left = where === "left" ? `${start + minW + LABEL_GAP}px` : `${end - maxW - LABEL_GAP - joinedW}px`;
  });
}

// ── Card figures ──

/** "3.8288 SOL · 5.7152 HYPE": the tokens with an amount above 0, "" when none has one */
function tokenLine(tokens) {
  return tokens
    .filter((t) => t && Number.isFinite(t.amount) && t.amount > 0)
    .map((t) => `${num(t.amount)} ${t.symbol}`)
    .join(" · ");
}

/**
 * A labelled figure of a collapsed card: label above, value, optional small line under it
 * @param {string} label
 * @param {any} value text, or a list of text and elements
 * @param {{ note?: string | null, valueClass?: string, extra?: HTMLElement | null, cls?: string }} [opts]
 */
function stat(label, value, { note = null, valueClass = "", extra = null, cls = "" } = {}) {
  return h("div", { class: `metagent-portfolio-fig${cls ? ` ${cls}` : ""}` },
    h("span", { class: "metagent-portfolio-fig-label" }, label, extra),
    // A value cut short to keep the card's height shows in full on hover
    h("span", { class: `metagent-portfolio-fig-value${valueClass ? ` ${valueClass}` : ""}`, title: typeof value === "string" ? value : null }, ...[].concat(value)),
    note ? h("span", { class: `metagent-portfolio-fig-note${valueClass ? ` ${valueClass}` : ""}`, text: note }) : null,
  );
}

/** The PnL figure: amount, its percent under it, coloured by sign */
function pnlStat(pnl, pct) {
  const cls = pnl == null ? "" : pnlClass(pnl, view.unit);
  return stat("PnL", pnl == null ? "—" : signed(pnl, view.unit), { note: pnl == null ? null : signedPct(pct) || null, valueClass: cls });
}

/** Whether each position is in range: true, false, or null when unknown */
function inRangeOf(p) {
  const side = priceSide(p, view.bins.get(p.address) || null);
  return side === "in" ? true : side === "below" || side === "above" ? false : null;
}

/** "all in range", "1 of 2 in range", "none in range"; "" when any position's range is unknown */
function rangeSummary(positions) {
  const states = positions.map(inRangeOf);
  if (!states.length || states.some((s) => s == null)) return "";
  const n = states.length;
  const k = states.filter(Boolean).length;
  if (k === n) return n === 1 ? "in range" : "all in range";
  if (k === 0) return n === 1 ? "out of range" : "none in range";
  return `${k} of ${n} in range`;
}

// ── DLMM: one card per pool, opened: its positions ──

/** One position inside an opened pool: a small chart of its own bins left, its figures right and below */
function positionRow(p, pv) {
  const [lo, hi] = pv.flipped ? [inverse(p.maxPrice), inverse(p.minPrice)] : [p.minPrice, p.maxPrice];
  const lp = view.bins.get(p.address) || null;
  const side = priceSide(p, lp);
  const out = side === "below" || side === "above" || p.inRange === false;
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
          h("a", {
            class: "metagent-portfolio-link",
            href: p.meteoraUrl,
            target: "_blank",
            rel: "noopener noreferrer",
            "aria-label": `Open ${p.name} position on Meteora`,
            title: "Open on Meteora",
          }, icon("arrowUpRight", { size: 10 })),
          out ? h("span", { class: "metagent-portfolio-status is-out", text: "Out of range" }) : null),
        h("p", { class: "metagent-portfolio-pos-sub", text: `Opened ${ago(p.createdAt)} · Fee/TVL ${pct2(p.fee24hPct)}` }),
        pnlEl(p[unitField("pnl")], pctOf(p), "metagent-portfolio-pos-pnl"),
      ),
    ),
    h("div", { class: "metagent-portfolio-figs" },
      part("Liquidity", amount(p, "value"), [p.balanceX, p.balanceY]),
      part("Fees", amount(p, "unclaimed"), [p.unclaimedX, p.unclaimedY]),
    ),
  );
}

/** A DLMM pool: collapsed, its name and six figures (as on Meteora's pool row); opened, its positions */
function poolCard(g) {
  const pv = priceView(g.pool, g.name);
  const open = view.expanded.has(g.pool);
  const listId = `metagent-portfolio-pool-${g.pool}`;
  const count = g.positions.length;
  const sides = g.positions.map((p) => priceSide(p, view.bins.get(p.address) || null));
  // Amber only when every position of the pool is out on the same side
  const side = sides.every((s) => s === "above") ? "above" : sides.every((s) => s === "below") ? "below" : null;
  const step = `Bin step ${g.binStep ?? "—"}`;
  const sub = side === "above" ? `Above range · ${step}` : side === "below" ? `Below range · ${step}` : `${step} · Fee ${formatBaseFee(g.baseFeePct)}`;
  const toggle = () => {
    if (view.expanded.has(g.pool)) view.expanded.delete(g.pool);
    else view.expanded.add(g.pool);
    paint();
  };
  const flip = h("button", {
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
  }, icon("swap", { size: 12 }));
  const price = pv.price(g.activePrice);
  const summary = rangeSummary(g.positions);
  return h("li", { class: "metagent-portfolio-item" },
    h("article", { class: `metagent-portfolio-card metagent-portfolio-pool${open ? " is-open" : ""}`, "aria-label": `${g.name}, DLMM pool` },
      h("div", { class: "metagent-portfolio-summary" },
        // The whole card opens and closes the pool: one button behind the card's text
        h("button", {
          type: "button",
          class: "metagent-portfolio-pool-head",
          "aria-expanded": open ? "true" : "false",
          "aria-controls": listId,
          "aria-label": `${g.name}: ${count} position${count === 1 ? "" : "s"}`,
          onclick: toggle,
        }),
        h("span", { class: "metagent-portfolio-card-line" },
          tokenSlot(g.positions[0] || { name: g.name }),
          h("span", { class: "metagent-portfolio-pair", text: g.name }),
          h("span", { class: "metagent-portfolio-chev", "aria-hidden": "true" }, icon("chevronDown", { size: 14 }))),
        h("span", { class: "metagent-portfolio-card-line" },
          h("span", { class: `metagent-portfolio-sub${side ? " is-out" : ""}`, text: sub })),
        h("div", { class: "metagent-portfolio-grid" },
          pnlStat(known(g.positions, "pnl") ? g.totals.pnl : null, g.totals.pct),
          stat("Your liquidity", sumOf(g.positions, "value", g.totals.value)),
          stat("Claimable fees", sumOf(g.positions, "unclaimed", g.totals.fees)),
          stat("24h Fee/TVL", pct2(g.totals.fee24hPct)),
          stat("Pool price", price == null ? "—" : [num(price), " ", h("span", { class: "metagent-portfolio-fig-unit", text: `${pv.quote}/${pv.base}` })],
            { extra: g.activePrice != null ? flip : null }),
          stat("Positions", summary ? [String(count), " ", h("span", { class: "metagent-portfolio-fig-unit", text: summary })] : String(count)),
        ),
      ),
      h("ul", { id: listId, class: "metagent-portfolio-positions", "aria-label": `${g.name} positions`, hidden: open ? null : true },
        ...(open ? g.positions.map((p) => positionRow(p, pv)) : [])),
    ),
  );
}

// ── DAMM v2: one card per position, never opens ──

function dammCard(p) {
  const sub = `DAMM v2${p.baseFeePct != null ? ` · Fee ${formatBaseFee(p.baseFeePct)}` : ""}`;
  return h("li", { class: "metagent-portfolio-item" },
    h("a", {
      class: "metagent-portfolio-card metagent-portfolio-summary is-damm",
      href: p.meteoraUrl,
      target: "_blank",
      rel: "noopener noreferrer",
      "data-address": p.address,
      "aria-label": `${p.name}, DAMM v2 position: open on Meteora`,
    },
      h("span", { class: "metagent-portfolio-card-line" },
        tokenSlot(p),
        h("span", { class: "metagent-portfolio-pair", text: p.name })),
      h("span", { class: "metagent-portfolio-card-line" },
        h("span", { class: "metagent-portfolio-sub", text: sub })),
      h("div", { class: "metagent-portfolio-grid" },
        pnlStat(p[unitField("pnl")], pctOf(p)),
        stat("Your liquidity", amount(p, "value")),
        stat("24h Fee/TVL", pct2(p.fee24hPct)),
        // Unclaimed left (with its tokens), total fees earned at the row's right end
        stat("Unclaimed", amount(p, "unclaimed"), { note: tokenLine([p.unclaimedX, p.unclaimedY]) || null, cls: "is-wide" }),
        stat("Total fees earned", amount(p, "fees"), { cls: "is-end" }),
      ),
    ));
}

const GROUP_IDS = { DLMM: "metagent-portfolio-group-dlmm", "DAMM v2": "metagent-portfolio-group-damm" };

/** A group: its header (folds it) and, when open, its cards */
function groupSection(g) {
  const open = !view.folded.has(g.type);
  const id = GROUP_IDS[g.type];
  const count = g.positions.length;
  const fees = known(g.positions, "unclaimed") ? money(g.totals.fees, view.unit) : "—";
  const pnl = known(g.positions, "pnl") ? g.totals.pnl : null;
  const cards = !open ? [] : g.type === "DLMM" ? groupByPool(g.positions, view.unit).map(poolCard) : g.positions.map(dammCard);
  return h("li", { class: "metagent-portfolio-group" },
    h("button", {
      type: "button",
      class: "metagent-portfolio-group-head",
      "aria-expanded": open ? "true" : "false",
      "aria-controls": id,
      onclick: () => {
        if (view.folded.has(g.type)) view.folded.delete(g.type);
        else view.folded.add(g.type);
        paint();
      },
    },
      h("span", { class: "metagent-portfolio-group-name", text: g.type }),
      h("span", { class: "metagent-portfolio-group-count" },
        h("span", { "aria-hidden": "true", text: String(count) }),
        h("span", { class: "metagent-sr-only", text: `${count} position${count === 1 ? "" : "s"}` })),
      h("span", { class: "metagent-portfolio-group-fees", text: `Fees ${fees}` }),
      h("span", { class: `metagent-portfolio-group-pnl ${pnlClass(pnl, view.unit)}`.trim() },
        h("span", { class: "metagent-sr-only", text: "PnL " }), pnl == null ? "—" : signed(pnl, view.unit)),
      h("span", { class: "metagent-portfolio-chev", "aria-hidden": "true" }, icon("chevronDown", { size: 14 })),
    ),
    h("ul", { id, class: "metagent-portfolio-cards", "aria-label": `${g.type} ${g.type === "DLMM" ? "pools" : "positions"}`, hidden: open ? null : true },
      ...cards),
  );
}

function emptyState(title, text) {
  return h("div", { class: "metagent-portfolio-empty" },
    h("p", { class: "metagent-portfolio-empty-title", text: title }),
    text ? h("p", { class: "metagent-portfolio-empty-text", text }) : null,
  );
}

// ── Paint ──

/** Re-lays the charts when the panel's width changes (the popup on a narrow screen) */
let resizer = /** @type {ResizeObserver | null} */ (null);
let lastWidth = 0;

// A saved snapshot that can't be drawn (an older or damaged shape) is forgotten, then drawn without it
function paint() {
  try {
    paintNow();
  } catch (err) {
    const w = currentWallet();
    const entry = w ? view.data.get(w.address) : null;
    if (!w || !entry || entry.snapshotAt == null) throw err;
    dropSnapshot(w.address);
    view.data.set(w.address, { ...entry, positions: [], snapshotAt: null });
    paintNow();
  }
}

function paintNow() {
  const panel = $(PANEL_ID);
  if (!panel) return;
  const w = currentWallet();
  const entry = w ? view.data.get(w.address) : null;
  const loading = !!w && !entry?.done;
  const positions = entry?.positions || [];
  const totals = portfolioTotals(positions, view.unit);
  panel.dataset.mood = totals.mood;
  loadLogos(positions);

  const body = h("div", { class: "metagent-portfolio-body" });
  // No wallet yet: nothing below the hero (the profile button adds one)
  if (w) {
    if (entry?.error) {
      const age = entry.snapshotAt != null && positions.length ? ` Showing positions from ${ago(entry.snapshotAt / 1000)}.` : "";
      body.append(h("p", { class: "metagent-portfolio-note", role: "status", text: `Couldn't load ${walletLabel(w)}: ${entry.error}${age}` }));
    }
    const list = h("ul", { class: "metagent-portfolio-list", "aria-label": "Open positions", "aria-busy": loading ? "true" : "false" },
      ...groupByType(positions, view.unit).map(groupSection));
    body.append(list);
    if (!loading && !positions.length && !entry?.error) {
      body.append(emptyState("No open positions", "This wallet has no open DLMM or DAMM v2 position."));
    }
  }
  // Read out by screen readers only: no box appears and disappears on screen
  if (w) body.append(h("p", { class: "metagent-sr-only", role: "status", text: loading ? "Loading positions" : "" }));

  // Keep focus on a control that survives the repaint (the toolbar, groups and cards are rebuilt)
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

/** Opens the tab: reads the wallets, paints at once, then loads the positions. */
export async function renderPortfolio() {
  const { wallets, selected, unit, snapshots, logos } = await loadPortfolio();
  // Saved logos join the first paint: known mints show their logo at once and are not asked again
  for (const [mint, { logo }] of logos) {
    if (logo && !view.logosBroken.has(logo)) view.logos.set(mint, logo);
    view.logosAsked.add(mint);
  }
  view.wallets = wallets;
  view.selected = selected;
  view.unit = unit;
  view.snapshots = snapshots;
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
