/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup Stats tab: mascot, period switch, three tiles
   Reads the counters through the background (MSG.GET_STATS): the
   account's sums over all devices, or this browser's own when there
   is no account or the server can't be reached (src/bg/account.js). The chosen period is kept in KEYS.statsPeriod.
   ────────────────────────────────────────────────────────────── */

import { ask, KEYS, MSG } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { h } from "../config.js";
import { statsMascot } from "./mascot.js";

const PERIODS = [
  { id: "7d", label: "7 days", span: "this week" },
  { id: "30d", label: "30 days", span: "this month" },
  { id: "all", label: "All time", span: "so far" },
];
const periodOf = (id) => PERIODS.find((p) => p.id === id) || PERIODS[0];

const NUMBER = new Intl.NumberFormat("en-US");

/** Seconds as "N s", "N min" or "H h M min" */
export function formatDuration(sec) {
  const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${NUMBER.format(Math.floor(s / 3600))} h ${Math.floor((s % 3600) / 60)} min`;
}

async function loadPeriod() {
  try {
    const got = await extStorage.get(KEYS.statsPeriod);
    return periodOf(got?.[KEYS.statsPeriod]).id;
  } catch {
    return PERIODS[0].id;
  }
}

function savePeriod(id) {
  extStorage.set({ [KEYS.statsPeriod]: id }).catch(() => {});
}

/** @returns {Promise<{ scans: number, poolOpens: number, timeSavedSec: number, scope?: "account" | "local" } | null>} */
async function fetchStats(period) {
  try {
    const reply = await ask({ type: MSG.GET_STATS, period }, { timeoutMs: 4000 });
    return reply?.success && reply.stats ? reply.stats : null;
  } catch {
    return null;
  }
}

function tile(label, note = "") {
  const value = h("span", { class: "metagent-stats-value", text: "…" });
  const el = h("div", { class: "metagent-stats-tile", role: "group", "aria-label": label },
    h("span", { class: "metagent-stats-label", text: label }),
    value,
    note ? h("span", { class: "metagent-stats-note", text: note }) : null,
  );
  return { el, value };
}

/** The Stats card: mascot with a speech bubble, period switch, tiles. Loads its numbers itself. */
export function statsCard() {
  let period = PERIODS[0].id;
  let seq = 0;

  const bubble = h("p", { class: "metagent-stats-bubble", "aria-live": "polite", text: "Hi! Let's see what we did together." });
  const figure = statsMascot();
  const hero = h("div", { class: "metagent-stats-hero" }, figure.el, bubble);

  const radios = PERIODS.map((p) => h("button", {
    type: "button",
    role: "radio",
    class: "metagent-stats-period",
    "data-period": p.id,
    "aria-checked": "false",
    tabindex: "-1",
    text: p.label,
    onclick: () => select(p.id, true),
  }));
  const group = h("div", { class: "metagent-stats-periods", role: "radiogroup", "aria-label": "Period" }, radios);
  group.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    let next;
    if (step) {
      const i = PERIODS.findIndex((p) => p.id === period);
      next = PERIODS[(i + step + PERIODS.length) % PERIODS.length].id;
    } else if (e.key === "Home") next = PERIODS[0].id;
    else if (e.key === "End") next = PERIODS[PERIODS.length - 1].id;
    else return;
    e.preventDefault();
    select(next, true);
  });

  const scans = tile("Tokens scanned");
  const opens = tile("Pools opened");
  const saved = tile("Time saved", "estimate");
  const scope = h("p", { class: "metagent-popup-hint metagent-stats-scope", hidden: true });
  const empty = h("p", { class: "metagent-popup-hint metagent-stats-empty", hidden: true,
    text: "Scan a token on any trading page and I'll start counting." });

  const card = h("div", { class: "metagent-popup-card metagent-stats" },
    hero,
    group,
    h("div", { class: "metagent-stats-tiles" }, scans.el, opens.el, saved.el),
    scope,
    empty,
  );

  function select(id, focus) {
    period = periodOf(id).id;
    for (const r of radios) {
      const on = r.dataset.period === period;
      r.setAttribute("aria-checked", on ? "true" : "false");
      r.tabIndex = on ? 0 : -1;
      if (on && focus) r.focus();
    }
    if (focus) savePeriod(period);
    refresh();
  }

  async function refresh() {
    const mine = ++seq;
    const loaded = figure.loading();
    const stats = await fetchStats(period);
    loaded();
    if (mine !== seq) return;
    const span = periodOf(period).span;
    if (!stats) {
      for (const t of [scans, opens, saved]) t.value.textContent = "—";
      empty.hidden = true;
      scope.hidden = true;
      bubble.textContent = "I can't reach my counters right now. Try again in a moment.";
      return;
    }
    scans.value.textContent = NUMBER.format(stats.scans || 0);
    opens.value.textContent = NUMBER.format(stats.poolOpens || 0);
    saved.value.textContent = formatDuration(stats.timeSavedSec);
    scope.textContent = stats.scope === "account" ? "All your devices" : "This browser";
    scope.hidden = false;
    const none = !stats.scans && !stats.poolOpens;
    empty.hidden = !none;
    bubble.textContent = none
      ? "Hi! I'm your Meteora pool helper."
      : `About ${formatDuration(stats.timeSavedSec)} saved ${span}. Nice!`;
  }

  select(period, false);
  loadPeriod().then((id) => { if (id !== period) select(id, false); });
  return card;
}
