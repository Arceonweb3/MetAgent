/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup: Discovery tab
   The busiest Meteora pools right now (DLMM and DAMM v2), from the
   background's MSG.DISCOVERY_POOLS (src/bg/discovery.js): one row
   per pool with 24h volume, TVL and Vol/TVL, sortable by Volume,
   Vol/TVL, Price move or Newest (picked design: sample 3 "Sort +
   table", 11 Dec 2026). Sorting happens here, without a new
   request; the chosen sort is saved (KEYS.discoverySort). A row opens
   the pool on Meteora and counts as a pool opened (stats).
   Look: styles/discovery.css (midnight grid tokens).
   ────────────────────────────────────────────────────────────── */

import { ask, tell, MSG, KEYS } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";

const PANEL_ID = "metagent-popup-panel-discovery";
const MAX_ROWS = 20; // the proxy's page holds 20; never show more

/** @typedef {import("../bg/discovery.js").DiscoveryPool} DiscoveryPool */

const lastFirst = (a, b) => (a === null) - (b === null); // pools without the value go last
const SORTS = [
  { id: "volume", label: "Volume", cmp: (a, b) => b.volume24h - a.volume24h },
  { id: "turnover", label: "Vol/TVL", cmp: (a, b) => lastFirst(a.volTvl, b.volTvl) || (b.volTvl ?? 0) - (a.volTvl ?? 0) },
  { id: "change", label: "Price move", cmp: (a, b) => lastFirst(a.priceChange24h, b.priceChange24h) || Math.abs(b.priceChange24h ?? 0) - Math.abs(a.priceChange24h ?? 0) },
  { id: "newest", label: "Newest", cmp: (a, b) => lastFirst(a.createdAt, b.createdAt) || (b.createdAt ?? 0) - (a.createdAt ?? 0) },
];
const sortOf = (id) => SORTS.find((s) => s.id === id) || SORTS[0];

const view = {
  sort: "volume",
  sortRead: false,         // the saved sort is being / was read (once per popup)
  picked: false,           // the user chose a sort: a saved one read later must not override it
  /** @type {DiscoveryPool[] | null} */
  pools: null,             // last list (kept while a new one loads)
  hiddenEmpty: 0,          // pools left out because Meteora shows no liquidity left
  failed: false,
  loading: false,
  seq: 0,
};

/** Short dollars: $19.3M, $2.39M, $593K, $812 */
function shortUSD(n) {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e7) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

const turnover = (v) => (v === null ? "—" : `${v >= 10 ? Math.round(v) : v.toFixed(1)}×`);
const change = (c) => (c === null ? "—" : `${c >= 0 ? "▲" : "▼"} ${Math.abs(c).toFixed(1)}%`);
const monogram = (s) => h("span", { class: "metagent-discovery-mono", "aria-hidden": "true", text: (s || "?").slice(0, 2).toUpperCase() });

/**
 * A token's logo in the 22 px round slot, or its monogram when it has none. A logo that fails to load
 * is swapped for the monogram, so no broken-image icon shows. The image is decorative (the pair name is
 * in the row text) and is fetched without a referrer.
 */
function tokenIcon(symbol, logo) {
  if (!logo) return monogram(symbol);
  const img = h("img", {
    class: "metagent-discovery-logo",
    alt: "",
    width: "22",
    height: "22",
    loading: "lazy",
    decoding: "async",
    referrerpolicy: "no-referrer",
    onerror: () => img.replaceWith(monogram(symbol)),
  });
  img.src = logo; // set last, after the error handler is attached
  return img;
}

const RISK_LABEL = { high: "High risk", caution: "Caution" };

/** "High risk" / "Caution" in words (not colour alone); the reasons as a tooltip and for screen readers */
function riskBadge(p) {
  const label = RISK_LABEL[p.risk];
  if (!label) return null;
  const reasons = Array.isArray(p.riskReasons) ? p.riskReasons.filter((r) => typeof r === "string" && r) : [];
  return h("span", { class: `metagent-discovery-risk is-${p.risk}`, title: reasons.join(" · ") || null },
    label,
    reasons.length ? h("span", { class: "metagent-sr-only", text: ` (${reasons.join(", ")})` }) : null,
  );
}

/** @param {DiscoveryPool} p */
function poolRow(p) {
  const pair = `${p.baseSymbol} / ${p.quoteSymbol}`;
  const tvl = p.tvl === null ? "—" : shortUSD(p.tvl);
  const changeCls = p.priceChange24h === null ? "" : p.priceChange24h >= 0 ? " is-up" : " is-down";
  // Screen readers hear each number with its column name (the header row is hidden from them)
  const hint = (text) => h("span", { class: "metagent-sr-only", text });
  const counted = (e) => {
    if (e.type === "auxclick" && e.button !== 1) return;
    tell({ type: MSG.STATS_POOL_OPEN });
  };
  return h("li", { class: "metagent-discovery-item" },
    h("a", {
      class: "metagent-discovery-row",
      href: p.meteoraUrl,
      target: "_blank",
      rel: "noopener noreferrer",
      onclick: counted,
      onauxclick: counted,
    },
      h("span", { class: "metagent-discovery-pool" },
        h("span", { class: "metagent-discovery-pair", "aria-hidden": "true" }, tokenIcon(p.baseSymbol, p.baseLogo), tokenIcon(p.quoteSymbol, p.quoteLogo)),
        h("span", { class: "metagent-discovery-names" },
          h("span", { class: "metagent-discovery-name" }, pair, hint(",")),
          h("span", { class: "metagent-discovery-sub" },
            h("span", { class: "metagent-discovery-type", text: p.type }),
            riskBadge(p),
            h("span", { class: `metagent-discovery-change${changeCls}` }, hint("price 24h "), change(p.priceChange24h)),
          ),
        ),
      ),
      h("span", { class: "metagent-discovery-num is-strong" }, hint("24h volume "), shortUSD(p.volume24h)),
      h("span", { class: "metagent-discovery-num" }, hint(", TVL "), tvl),
      h("span", { class: "metagent-discovery-num is-accent" }, hint(", Vol/TVL "), turnover(p.volTvl)),
    ));
}

function sortGroup() {
  const radios = SORTS.map((s) => h("button", {
    type: "button",
    role: "radio",
    class: "metagent-discovery-chip",
    "aria-checked": s.id === view.sort ? "true" : "false",
    tabindex: s.id === view.sort ? "0" : "-1",
    text: s.label,
    onclick: () => pick(s.id, true),
  }));
  const group = h("div", { class: "metagent-discovery-sorts", role: "radiogroup", "aria-label": "Sort by" }, radios);
  group.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const i = SORTS.findIndex((s) => s.id === view.sort);
    let next;
    if (step) next = SORTS[(i + step + SORTS.length) % SORTS.length].id;
    else if (e.key === "Home") next = SORTS[0].id;
    else if (e.key === "End") next = SORTS[SORTS.length - 1].id;
    else return;
    e.preventDefault();
    pick(next, true);
  });
  return group;
}

/** Chooses a sort: redraws from the list we have, no new request */
function pick(id, byUser) {
  view.sort = sortOf(id).id;
  if (byUser) {
    view.picked = true;
    extStorage.set({ [KEYS.discoverySort]: view.sort }).catch(() => {});
  }
  draw();
  if (byUser) panel()?.querySelector(`.metagent-discovery-chip[aria-checked="true"]`)?.focus();
}

const panel = () => $(PANEL_ID);

function listBody() {
  if (view.pools && view.pools.length) {
    const sorted = view.pools.map((p, i) => ({ p, i }))
      .sort((a, b) => sortOf(view.sort).cmp(a.p, b.p) || a.i - b.i)
      .map(({ p }) => poolRow(p));
    return h("ol", { class: "metagent-discovery-list", "aria-label": "Pools", "aria-busy": view.loading ? "true" : "false" }, sorted);
  }
  if (view.pools && !view.failed) {
    return h("p", { class: "metagent-discovery-state", role: "status", text: "No pools right now." });
  }
  if (view.failed) {
    return h("div", { class: "metagent-discovery-state", role: "alert" },
      h("p", { text: "Couldn't load pools." }),
      h("button", { type: "button", class: "metagent-discovery-retry", text: "Retry", onclick: () => load(true) }),
    );
  }
  return h("p", { class: "metagent-discovery-state", role: "status", "aria-busy": "true", text: "Loading pools…" });
}

function draw() {
  const el = panel();
  if (!el) return;
  const hadFocusInSorts = el.contains(document.activeElement) && document.activeElement?.classList.contains("metagent-discovery-chip");
  el.replaceChildren(
    h("div", { class: "metagent-discovery-top" },
      h("h1", { class: "metagent-popup-title", text: "Discovery" }),
      h("span", { class: "metagent-discovery-caption", text: `Sorted by ${sortOf(view.sort).label}` }),
    ),
    sortGroup(),
    h("div", { class: "metagent-discovery-box" },
      h("div", { class: "metagent-discovery-head", "aria-hidden": "true" },
        h("span", { text: "POOL" }), h("span", { text: "VOL 24H" }), h("span", { text: "TVL" }), h("span", { text: "V/TVL" }),
      ),
      listBody(),
    ),
    view.hiddenEmpty > 0 && !view.failed
      ? h("p", { class: "metagent-discovery-hidden", text: `${view.hiddenEmpty} empty ${view.hiddenEmpty === 1 ? "pool" : "pools"} hidden (no liquidity left on Meteora).` })
      : null,
    h("p", { class: "metagent-discovery-note", text: "Top Meteora pools by 24h volume (CoinGecko), TVL from Meteora. Vol/TVL = how often the pool's liquidity traded in 24h: high means more fees, and often more risk." }),
  );
  if (hadFocusInSorts) el.querySelector(`.metagent-discovery-chip[aria-checked="true"]`)?.focus();
}

/** Asks the background for the list; the last list stays on screen meanwhile */
async function load(retry = false) {
  const seq = ++view.seq;
  view.loading = true;
  if (retry) view.failed = false;
  draw();
  let reply = null;
  try {
    reply = await ask({ type: MSG.DISCOVERY_POOLS }, { timeoutMs: 10_000 });
  } catch {
    reply = null;
  }
  if (seq !== view.seq) return;
  view.loading = false;
  if (reply?.success === true && Array.isArray(reply.pools)) {
    view.pools = reply.pools.slice(0, MAX_ROWS);
    view.hiddenEmpty = Number.isInteger(reply.hiddenEmpty) && reply.hiddenEmpty > 0 ? reply.hiddenEmpty : 0;
    view.failed = false;
  } else if (!view.pools || !view.pools.length) {
    view.pools = null;
    view.failed = true; // with an older list on screen, keep showing it
  }
  draw();
  if (retry && view.failed) panel()?.querySelector(".metagent-discovery-retry")?.focus();
}

/** Shows the Discovery tab and loads a fresh list */
export function renderDiscovery() {
  draw();
  if (!view.sortRead) {
    view.sortRead = true;
    extStorage.get(KEYS.discoverySort).then((r) => {
      const saved = r?.[KEYS.discoverySort];
      if (!view.picked && SORTS.some((s) => s.id === saved) && saved !== view.sort) pick(saved, false);
    }, () => {});
  }
  load();
}
