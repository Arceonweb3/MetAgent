import { ask, tell, MSG, KEYS } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { shownLogoUrl } from "../shared/logos.js";

const PANEL_ID = "metagent-popup-panel-discovery", MAX_ROWS = 20, CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const METEORA_LINK = /^https:\/\/app\.meteora\.ag\//;
/** @typedef {import("../bg/discovery.js").DiscoveryPool} DiscoveryPool */

const highFirst = (key) => (a, b) => Number(a[key] === null) - Number(b[key] === null) || (b[key] ?? 0) - (a[key] ?? 0);
const SORTS = [
  { id: "feeTvl", label: "Fee/TVL", cmp: highFirst("feeTvl24h") },
  { id: "fees", label: "Fees", cmp: highFirst("fees24h") },
  { id: "volume", label: "Volume", cmp: (a, b) => b.volume24h - a.volume24h },
  { id: "newest", label: "Newest", cmp: highFirst("createdAt") },
];
const sortOf = (id) => SORTS.find((s) => s.id === id) || SORTS[0];
const view = {
  sort: "feeTvl", sortRead: false, picked: false,
  /** @type {DiscoveryPool[] | null} */
  pools: null,
  hiddenEmpty: 0, failed: false, loading: false, seq: 0,
  cachedAt: /** @type {number | null} */ (null), cacheRead: false, prefetched: false,
};

export function shortUSD(n) {
  if (!Number.isFinite(n)) return "—";
  if (n >= 999_950_000) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 9_995_000) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 999_500) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 999.5) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

const feePct = (v) => (v == null ? "—" : `${v >= 100 ? Math.round(v) : v.toFixed(1)}%`);
const monogram = (s) => h("span", { class: "metagent-discovery-mono", "aria-hidden": "true", text: (s || "?").slice(0, 2).toUpperCase() });

function tokenIcon(symbol, logo) {
  if (!logo) return monogram(symbol);
  const img = /** @type {HTMLImageElement} */ (h("img", {
    class: "metagent-discovery-logo", alt: "", width: "22", height: "22", decoding: "async",
    referrerpolicy: "no-referrer", onerror: () => img.replaceWith(monogram(symbol)),
  }));
  img.src = logo;
  return img;
}

const RISK_LABEL = { high: "High risk", caution: "Caution" };
function riskBadge(p) {
  const label = RISK_LABEL[p.risk];
  if (!label) return null;
  const reasons = Array.isArray(p.riskReasons) ? p.riskReasons.filter((r) => typeof r === "string" && r) : [];
  return h("span", { class: `metagent-discovery-risk is-${p.risk}`, title: reasons.join(" · ") || null },
    label, reasons.length ? h("span", { class: "metagent-sr-only", text: ` (${reasons.join(", ")})` }) : null);
}

/** @param {DiscoveryPool} p */
function poolRow(p) {
  const hint = (text) => h("span", { class: "metagent-sr-only", text });
  const counted = (e) => { if (!(e.type === "auxclick" && e.button !== 1)) tell({ type: MSG.STATS_POOL_OPEN }); };
  return h("li", { class: "metagent-discovery-item" },
    h("a", { class: "metagent-discovery-row", href: p.meteoraUrl, target: "_blank", rel: "noopener noreferrer", onclick: counted, onauxclick: counted },
      h("span", { class: "metagent-discovery-pool" },
        h("span", { class: "metagent-discovery-pair", "aria-hidden": "true" }, tokenIcon(p.baseSymbol, p.baseLogo), tokenIcon(p.quoteSymbol, p.quoteLogo)),
        h("span", { class: "metagent-discovery-names" },
          h("span", { class: "metagent-discovery-name" }, `${p.baseSymbol} / ${p.quoteSymbol}`, hint(",")),
          h("span", { class: "metagent-discovery-sub" }, h("span", { class: "metagent-discovery-type", text: p.type }), riskBadge(p),
            h("span", { class: "metagent-discovery-vol" }, hint("24h volume "), h("span", { "aria-hidden": "true", text: "Vol " }), shortUSD(p.volume24h))))),
      h("span", { class: "metagent-discovery-num is-strong" }, hint(", 24h fees "), p.fees24h === null ? "—" : shortUSD(p.fees24h)),
      h("span", { class: "metagent-discovery-num" }, hint(", TVL "), p.tvl === null ? "—" : shortUSD(p.tvl)),
      h("span", { class: "metagent-discovery-num is-accent" }, hint(", Fee/TVL "), feePct(p.feeTvl24h))));
}

function sortGroup() {
  const group = h("div", { class: "metagent-discovery-sorts", role: "radiogroup", "aria-label": "Sort by" },
    SORTS.map((s) => h("button", {
      type: "button", role: "radio", class: "metagent-discovery-chip", "aria-checked": s.id === view.sort ? "true" : "false",
      tabindex: s.id === view.sort ? "0" : "-1", text: s.label, onclick: () => pick(s.id, true),
    })));
  group.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const next = step ? SORTS[(SORTS.findIndex((s) => s.id === view.sort) + step + SORTS.length) % SORTS.length].id
      : e.key === "Home" ? SORTS[0].id : e.key === "End" ? SORTS[SORTS.length - 1].id : null;
    if (!next) return;
    e.preventDefault();
    pick(next, true);
  });
  return group;
}

const panel = () => $(PANEL_ID);
function pick(id, byUser) {
  view.sort = sortOf(id).id;
  if (byUser) { view.picked = true; extStorage.set({ [KEYS.discoverySort]: view.sort }).catch(() => {}); }
  draw();
  if (byUser) panel()?.querySelector(`.metagent-discovery-chip[aria-checked="true"]`)?.focus();
}

function listBody() {
  if (view.pools?.length) {
    const sorted = view.pools.map((p, i) => ({ p, i })).sort((a, b) => sortOf(view.sort).cmp(a.p, b.p) || a.i - b.i).map(({ p }) => poolRow(p));
    return h("ol", { class: "metagent-discovery-list", "aria-label": "Pools", "aria-busy": view.loading ? "true" : "false" }, sorted);
  }
  if (view.pools && !view.failed) return h("p", { class: "metagent-discovery-state", role: "status", text: "No pools right now." });
  if (view.failed) {
    return h("div", { class: "metagent-discovery-state", role: "alert" }, h("p", { text: "Couldn't load pools." }),
      h("button", { type: "button", class: "metagent-discovery-retry", text: "Retry", onclick: () => load(true) }));
  }
  return h("p", { class: "metagent-discovery-state", role: "status", "aria-busy": "true", text: "Loading pools…" });
}

const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v, fallback = "?") => (typeof v === "string" && v ? v.slice(0, 40) : fallback);

/** @param {unknown} raw @param {number} now @returns {{ at: number, pools: DiscoveryPool[], hiddenEmpty: number } | null} */
export function savedDiscovery(raw, now) {
  const r = /** @type {any} */ (raw);
  if (!r || typeof r !== "object" || !Array.isArray(r.pools)) return null;
  const at = finite(r.at);
  if (at === null || now - at > CACHE_MAX_AGE_MS || at - now > 60_000) return null;
  /** @type {DiscoveryPool[]} */ const pools = [];
  if (r.pools.length && !r.pools.some((p) => finite(p?.feeTvl24h) !== null)) return null;
  for (const p of r.pools) {
    if (pools.length >= MAX_ROWS) break;
    if (!p || typeof p !== "object" || typeof p.address !== "string" || !p.address || (p.type !== "DLMM" && p.type !== "DLMM Pro" && p.type !== "DAMM v2") || typeof p.meteoraUrl !== "string" || !METEORA_LINK.test(p.meteoraUrl)) continue;
    pools.push({
      address: p.address, type: p.type, baseSymbol: str(p.baseSymbol), quoteSymbol: str(p.quoteSymbol),
      baseMint: str(p.baseMint, ""), quoteMint: str(p.quoteMint, ""), baseLogo: shownLogoUrl(p.baseLogo), quoteLogo: shownLogoUrl(p.quoteLogo),
      volume24h: finite(p.volume24h) ?? 0, tvl: finite(p.tvl), volTvl: finite(p.volTvl), fees24h: finite(p.fees24h), feeTvl24h: finite(p.feeTvl24h),
      priceChange24h: finite(p.priceChange24h), createdAt: finite(p.createdAt), meteoraUrl: p.meteoraUrl, fdvUsd: finite(p.fdvUsd),
      tvlSource: p.tvlSource === "meteora" || p.tvlSource === "coingecko" ? p.tvlSource : null,
      risk: p.risk === "high" || p.risk === "caution" || p.risk === "low" ? p.risk : null,
      riskReasons: Array.isArray(p.riskReasons) ? p.riskReasons.filter((x) => typeof x === "string" && x).slice(0, 10) : [],
    });
  }
  const hidden = finite(r.hiddenEmpty);
  return { at, pools, hiddenEmpty: hidden !== null && Number.isInteger(hidden) && hidden > 0 ? hidden : 0 };
}

function readCache() {
  if (view.cacheRead) return;
  view.cacheRead = true;
  extStorage.get(KEYS.discoveryCache).then((got) => {
    const saved = savedDiscovery(got?.[KEYS.discoveryCache], Date.now());
    if (!saved?.pools.length || view.pools) return;
    Object.assign(view, { pools: saved.pools, hiddenEmpty: saved.hiddenEmpty, cachedAt: saved.at, failed: false });
    draw();
  }, () => {});
}

const age = (at) => { const m = Math.max(1, Math.round((Date.now() - at) / 60_000)); return m < 60 ? `${m} min` : `${Math.round(m / 60)} h`; };
const caption = () => {
  const s = `Sorted by ${sortOf(view.sort).label}`;
  return view.cachedAt === null ? s : view.loading ? `${s} · updating…` : `${s} · saved ${age(view.cachedAt)} ago`;
};

function draw() {
  const el = panel();
  if (!el) return;
  const hadFocus = el.contains(document.activeElement) && document.activeElement?.classList.contains("metagent-discovery-chip");
  el.replaceChildren(
    h("div", { class: "metagent-discovery-top" }, h("h1", { class: "metagent-popup-title", text: "Discovery" }), h("span", { class: "metagent-discovery-caption", text: caption() })),
    sortGroup(),
    h("div", { class: "metagent-discovery-box" },
      h("div", { class: "metagent-discovery-head", "aria-hidden": "true" }, h("span", { text: "POOL" }), h("span", { text: "FEES 24H" }), h("span", { text: "TVL" }), h("span", { text: "FEE/TVL" })),
      listBody()),
    view.hiddenEmpty > 0 && !view.failed ? h("p", { class: "metagent-discovery-hidden", text: `${view.hiddenEmpty} empty ${view.hiddenEmpty === 1 ? "pool" : "pools"} hidden (no liquidity left on Meteora).` }) : null,
    h("p", { class: "metagent-discovery-note", text: "The Meteora pools that earned the most fees per dollar of liquidity in the last 24h (Meteora data). Pools under $10K TVL or $10K 24h volume are left out. A high Fee/TVL often comes with high risk." }));
  if (hadFocus) /** @type {HTMLElement | null} */ (el.querySelector(`.metagent-discovery-chip[aria-checked="true"]`))?.focus();
}

async function load(retry = false) {
  const seq = ++view.seq;
  view.loading = true;
  if (retry) view.failed = false;
  draw();
  let reply = /** @type {any} */ (null);
  try { reply = await ask({ type: MSG.DISCOVERY_POOLS }, { timeoutMs: 10_000 }); } catch {}
  if (seq !== view.seq) return;
  view.loading = false;
  if (reply?.success === true && Array.isArray(reply.pools)) {
    view.pools = reply.pools.slice(0, MAX_ROWS);
    view.hiddenEmpty = Number.isInteger(reply.hiddenEmpty) && reply.hiddenEmpty > 0 ? reply.hiddenEmpty : 0;
    view.failed = false;
    view.cachedAt = null;
    extStorage.set({ [KEYS.discoveryCache]: { at: Number.isFinite(reply.fetchedAt) ? reply.fetchedAt : Date.now(), pools: view.pools, hiddenEmpty: view.hiddenEmpty } }).catch(() => {});
  } else if (!view.pools?.length) { view.pools = null; view.failed = true; }
  draw();
  if (retry && view.failed) /** @type {HTMLElement | null} */ (panel()?.querySelector(".metagent-discovery-retry"))?.focus();
}

export function prefetchDiscovery() {
  readCache();
  if (view.prefetched) return;
  view.prefetched = true;
  tell({ type: MSG.DISCOVERY_POOLS });
}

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
