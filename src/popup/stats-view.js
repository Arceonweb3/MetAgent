/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup stats box, shown on the Account tab
   Period switch, Time saved as the headline, Tokens scanned and
   Pools opened under it. Reads the counters through the background
   (MSG.GET_STATS): the account's sums over all devices, or this
   browser's own when there is no account or the server can't be
   reached (src/bg/account.js). The chosen period is kept in
   KEYS.statsPeriod, read before the first request. `cached` (the
   last known numbers per period, MSG.ACCOUNT_CACHED) paints at once
   while the fresh ones load.
   ────────────────────────────────────────────────────────────── */

import { ask, KEYS, MSG } from "../shared/protocol.js";
import { extStorage } from "../shared/store.js";
import { h } from "../config.js";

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

/** A number with its label, read as one group ("Tokens scanned", "214") */
function figure(label, cls) {
  const value = h("span", { class: `metagent-account-stats-value ${cls}`, text: "…" });
  const el = h("div", { class: "metagent-account-stats-figure", role: "group", "aria-label": label },
    value,
    h("span", { class: "metagent-account-stats-label", text: label }),
  );
  return { el, value };
}

/**
 * The stats box: period switch, Time saved, Tokens scanned, Pools opened. Loads its numbers itself.
 * @param {{ cached?: Promise<Record<string, any> | null> | null }} [opts] last known numbers per period
 */
export function statsBox({ cached = null } = {}) {
  let period = PERIODS[0].id;
  let seq = 0;
  let picked = false; // the user chose a period before the saved one was read
  let started = false; // the saved period was read (or one was picked): numbers are being loaded
  let awaiting = false; // the current period's fresh numbers haven't arrived yet
  /** @type {Record<string, any> | null} */
  let known = null;

  const radios = PERIODS.map((p) => h("button", {
    type: "button",
    role: "radio",
    class: "metagent-account-stats-period",
    "data-period": p.id,
    "aria-checked": "false",
    tabindex: "-1",
    text: p.label,
    onclick: () => select(p.id, true),
  }));
  const group = h("div", { class: "metagent-account-stats-periods", role: "radiogroup", "aria-label": "Period" }, radios);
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

  const savedValue = h("span", { class: "metagent-account-stats-value is-hero", text: "…" });
  const caption = h("span", { class: "metagent-account-stats-caption" });
  const saved = h("div", { class: "metagent-account-stats-hero", role: "group", "aria-label": "Time saved" }, savedValue, caption);
  const scans = figure("Tokens scanned", "is-small");
  const opens = figure("Pools opened", "is-small");
  const scope = h("span", { class: "metagent-account-stats-scope" });
  const empty = h("p", { class: "metagent-account-stats-note", hidden: true, text: "Scan a token on any trading page to start counting." });
  const failed = h("p", { class: "metagent-account-stats-note is-error", hidden: true, text: "Can't load stats right now." });

  const box = h("section", { class: "metagent-account-stats", "aria-label": "Stats" },
    group,
    saved,
    h("div", { class: "metagent-account-stats-row" }, scans.el, opens.el, scope),
    empty,
    failed,
  );

  function mark(id, focus = false) {
    period = periodOf(id).id;
    for (const r of radios) {
      const on = r.dataset.period === period;
      r.setAttribute("aria-checked", on ? "true" : "false");
      r.tabIndex = on ? 0 : -1;
      if (on && focus) r.focus();
    }
  }

  function select(id, focus) {
    mark(id, focus);
    if (focus) {
      picked = true;
      savePeriod(period);
    }
    started = true;
    refresh();
  }

  async function refresh() {
    const mine = ++seq;
    const span = periodOf(period).span;
    caption.textContent = `saved for you ${span} (estimate)`;
    awaiting = true;
    if (known?.[period]) paint(known[period]);
    const stats = await fetchStats(period);
    if (mine !== seq) return; // a newer period was chosen meanwhile
    awaiting = false;
    if (!stats) {
      if (known?.[period]) return; // the last known numbers stay
      for (const v of [savedValue, scans.value, opens.value]) v.textContent = "—";
      scope.textContent = "";
      empty.hidden = true;
      failed.hidden = false;
      return;
    }
    paint(stats);
  }

  function paint(stats) {
    failed.hidden = true;
    savedValue.textContent = formatDuration(stats.timeSavedSec);
    scans.value.textContent = NUMBER.format(stats.scans || 0);
    opens.value.textContent = NUMBER.format(stats.poolOpens || 0);
    scope.textContent = stats.scope === "account" ? "All your devices" : "This browser";
    empty.hidden = Boolean(stats.scans || stats.poolOpens);
  }

  // The saved period first (a local read), so the first numbers asked for are the ones shown
  mark(period);
  loadPeriod().then((id) => { if (!picked) select(id, false); });
  cached?.then((byPeriod) => {
    if (!byPeriod || typeof byPeriod !== "object") return;
    known = byPeriod;
    if (started && awaiting && known[period]) paint(known[period]);
  }).catch(() => {});
  return box;
}
