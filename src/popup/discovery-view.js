/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup: Discovery tab
   The best Meteora pools to LP right now (DLMM and DAMM v2): the
   ones that earned the most fees per dollar of liquidity in 24 h,
   from the background's MSG.DISCOVERY_POOLS (src/bg/discovery.js,
   task DC6). One row per pool with 24h fees, TVL and Fee/TVL,
   sortable by Fee/TVL, Fees, Volume or Newest (picked design:
   sample 3 "Sort + table", 11 Dec 2026). Sorting happens here, without a new
   request; the chosen sort is saved (KEYS.discoverySort). A row opens
   the pool on Meteora and counts as a pool opened (stats).
   Speed: the last list (KEYS.discoveryCache, at most 24h old) is
   drawn straight from storage, without waiting for the background,
   while the fresh one loads; hovering or focusing the nav tab starts
   both early (prefetchDiscovery). Logos load eagerly (≤ 40, small).
   Look: styles/discovery.css (midnight grid tokens).
   ────────────────────────────────────────────────────────────── */

import { ask, tell, MSG, KEYS } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { shownLogoUrl } from "../shared/logos.js";

const PANEL_ID = "metagent-popup-panel-discovery";
const MAX_ROWS = 20; // the background sends at most 20; never show more
// A saved list older than this is not drawn (its numbers would mislead more than "Loading pools…")
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const METEORA_LINK = /^https:\/\/app\.meteora\.ag\//;

/** @typedef {import("../bg/discovery.js").DiscoveryPool} DiscoveryPool */

const lastFirst = (a, b) => Number(a === null) - Number(b === null); // pools without the value go last
const highFirst = (key) => (a, b) => lastFirst(a[key], b[key]) || (b[key] ?? 0) - (a[key] ?? 0);
const SORTS = [
  { id: "feeTvl", label: "Fee/TVL", cmp: highFirst("feeTvl24h") },
  { id: "fees", label: "Fees", cmp: highFirst("fees24h") },
  { id: "volume", label: "Volume", cmp: (a, b) => b.volume24h - a.volume24h },
  { id: "newest", label: "Newest", cmp: highFirst("createdAt") },
];
const sortOf = (id) => SORTS.find((s) => s.id === id) || SORTS[0];

const view = {
  sort: "feeTvl",
  sortRead: false,         // the saved sort is being / was read (once per popup)
  picked: false,           // the user chose a sort: a saved one read later must not override it
  /** @type {DiscoveryPool[] | null} */
  pools: null,             // last list (kept while a new one loads)
  hiddenEmpty: 0,          // pools left out because Meteora shows no liquidity left (0 since DC6)
  failed: false,
  loading: false,
  seq: 0,
  /** when the saved list on screen was fetched; null once a fresh list is shown */
  cachedAt: /** @type {number | null} */ (null),
  cacheRead: false,        // the saved list is being / was read (once per popup)
  prefetched: false,       // the background was asked early (nav tab hover/focus), once per popup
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

/** Fee/TVL in 24 h as a percentage: 31.8%, 142% */
const feePct = (v) => (v === null || v === undefined ? "—" : `${v >= 100 ? Math.round(v) : v.toFixed(1)}%`);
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
            h("span", { class: "metagent-discovery-vol" }, hint("24h volume "), h("span", { "aria-hidden": "true", text: "Vol " }), shortUSD(p.volume24h)),
          ),
        ),
      ),
      h("span", { class: "metagent-discovery-num is-strong" }, hint(", 24h fees "), p.fees24h === null ? "—" : shortUSD(p.fees24h)),
      h("span", { class: "metagent-discovery-num" }, hint(", TVL "), tvl),
      h("span", { class: "metagent-discovery-num is-accent" }, hint(", Fee/TVL "), feePct(p.feeTvl24h)),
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

const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v, fallback = "?") => (typeof v === "string" && v ? v.slice(0, 40) : fallback);

/**
 * The saved list (KEYS.discoveryCache) as pools to draw, or null when there is none, it is older than
 * CACHE_MAX_AGE_MS, it is malformed, or it was saved before DC6 (its pools have no Fee/TVL: the old
 * volume list would show a column of dashes). Every entry is checked again: a stored value is never trusted
 * as a link or image URL (links only to app.meteora.ag, logos only from the allowed hosts).
 * @param {unknown} raw
 * @param {number} now
 * @returns {{ at: number, pools: DiscoveryPool[], hiddenEmpty: number } | null}
 */
export function savedDiscovery(raw, now) {
  const r = /** @type {any} */ (raw);
  if (!r || typeof r !== "object" || !Array.isArray(r.pools)) return null;
  const at = finite(r.at);
  if (at === null || now - at > CACHE_MAX_AGE_MS || at - now > 60_000) return null;
  /** @type {DiscoveryPool[]} */
  const pools = [];
  if (r.pools.length && !r.pools.some((p) => finite(p?.feeTvl24h) !== null)) return null;
  for (const p of r.pools) {
    if (pools.length >= MAX_ROWS) break;
    if (!p || typeof p !== "object" || typeof p.address !== "string" || !p.address) continue;
    if (p.type !== "DLMM" && p.type !== "DAMM v2") continue;
    if (typeof p.meteoraUrl !== "string" || !METEORA_LINK.test(p.meteoraUrl)) continue;
    pools.push({
      address: p.address,
      type: p.type,
      baseSymbol: str(p.baseSymbol),
      quoteSymbol: str(p.quoteSymbol),
      baseMint: str(p.baseMint, ""),
      quoteMint: str(p.quoteMint, ""),
      baseLogo: shownLogoUrl(p.baseLogo),
      quoteLogo: shownLogoUrl(p.quoteLogo),
      volume24h: finite(p.volume24h) ?? 0,
      tvl: finite(p.tvl),
      volTvl: finite(p.volTvl),
      fees24h: finite(p.fees24h),
      feeTvl24h: finite(p.feeTvl24h),
      priceChange24h: finite(p.priceChange24h),
      createdAt: finite(p.createdAt),
      meteoraUrl: p.meteoraUrl,
      fdvUsd: finite(p.fdvUsd),
      tvlSource: p.tvlSource === "meteora" || p.tvlSource === "coingecko" ? p.tvlSource : null,
      risk: p.risk === "high" || p.risk === "caution" || p.risk === "low" ? p.risk : null,
      riskReasons: Array.isArray(p.riskReasons) ? p.riskReasons.filter((x) => typeof x === "string" && x).slice(0, 10) : [],
    });
  }
  const hidden = finite(r.hiddenEmpty);
  return { at, pools, hiddenEmpty: hidden !== null && Number.isInteger(hidden) && hidden > 0 ? hidden : 0 };
}

/** Draws the saved list once per popup, unless a fresh list (or the user's own Retry) got there first */
function readCache() {
  if (view.cacheRead) return;
  view.cacheRead = true;
  extStorage.get(KEYS.discoveryCache).then((got) => {
    const saved = savedDiscovery(got?.[KEYS.discoveryCache], Date.now());
    if (!saved || !saved.pools.length || view.pools) return;
    view.pools = saved.pools;
    view.hiddenEmpty = saved.hiddenEmpty;
    view.cachedAt = saved.at;
    view.failed = false;
    draw();
  }, () => {});
}

/** Minutes/hours since a time, for the caption: "5 min", "3 h" */
const age = (at) => {
  const min = Math.max(1, Math.round((Date.now() - at) / 60_000));
  return min < 60 ? `${min} min` : `${Math.round(min / 60)} h`;
};

function caption() {
  const sorted = `Sorted by ${sortOf(view.sort).label}`;
  if (view.cachedAt === null) return sorted;
  return view.loading ? `${sorted} · updating…` : `${sorted} · saved ${age(view.cachedAt)} ago`;
}

function draw() {
  const el = panel();
  if (!el) return;
  const hadFocusInSorts = el.contains(document.activeElement) && document.activeElement?.classList.contains("metagent-discovery-chip");
  el.replaceChildren(
    h("div", { class: "metagent-discovery-top" },
      h("h1", { class: "metagent-popup-title", text: "Discovery" }),
      h("span", { class: "metagent-discovery-caption", text: caption() }),
    ),
    sortGroup(),
    h("div", { class: "metagent-discovery-box" },
      h("div", { class: "metagent-discovery-head", "aria-hidden": "true" },
        h("span", { text: "POOL" }), h("span", { text: "FEES 24H" }), h("span", { text: "TVL" }), h("span", { text: "FEE/TVL" }),
      ),
      listBody(),
    ),
    view.hiddenEmpty > 0 && !view.failed
      ? h("p", { class: "metagent-discovery-hidden", text: `${view.hiddenEmpty} empty ${view.hiddenEmpty === 1 ? "pool" : "pools"} hidden (no liquidity left on Meteora).` })
      : null,
    h("p", { class: "metagent-discovery-note", text: `The Meteora pools that earned the most fees per dollar of liquidity in the last 24h (Meteora data). Pools under $10K TVL or $10K 24h volume are left out. A high Fee/TVL often comes with high risk.` }),
  );
  if (hadFocusInSorts) el.querySelector(`.metagent-discovery-chip[aria-checked="true"]`)?.focus();
}

/** Asks the background for the list; the last list stays on screen meanwhile */
async function load(retry = false) {
  const seq = ++view.seq;
  view.loading = true;
  if (retry) view.failed = false;
  draw();
  /** @type {any} */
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
    view.cachedAt = null;
    const at = Number.isFinite(reply.fetchedAt) ? reply.fetchedAt : Date.now();
    extStorage.set({ [KEYS.discoveryCache]: { at, pools: view.pools, hiddenEmpty: view.hiddenEmpty } }).catch(() => {});
  } else if (!view.pools || !view.pools.length) {
    view.pools = null;
    view.failed = true; // with an older list on screen, keep showing it
  }
  draw();
  if (retry && view.failed) panel()?.querySelector(".metagent-discovery-retry")?.focus();
}

/**
 * The user is about to open the tab (nav tab hovered, focused or pressed): asks the background now, so
 * the click's own request shares that load, and reads the saved list. Once per popup.
 */
export function prefetchDiscovery() {
  readCache();
  if (view.prefetched) return;
  view.prefetched = true;
  tell({ type: MSG.DISCOVERY_POOLS });
}

/** Shows the Discovery tab: the saved list at once, and loads a fresh one */
export function renderDiscovery() {
  readCache();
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
