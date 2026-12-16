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

export function formatDuration(sec) {
  const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${NUMBER.format(Math.floor(s / 3600))} h ${Math.floor((s % 3600) / 60)} min`;
}

async function fetchStats(period) {
  try {
    const reply = await ask({ type: MSG.GET_STATS, period }, { timeoutMs: 4000 });
    return reply?.success && reply.stats ? reply.stats : null;
  } catch { return null; }
}

function figure(label, cls) {
  const value = h("span", { class: `metagent-account-stats-value ${cls}`, text: "…" });
  const el = h("div", { class: "metagent-account-stats-figure", role: "group", "aria-label": label }, value, h("span", { class: "metagent-account-stats-label", text: label }));
  return { el, value };
}

/** @param {{ cached?: Promise<Record<string, any> | null> | null }} [opts] */
export function statsBox({ cached = null } = {}) {
  let period = PERIODS[0].id, seq = 0, picked = false, started = false, awaiting = false;
  /** @type {Record<string, any> | null} */ let known = null;

  const radios = PERIODS.map((p) => h("button", {
    type: "button", role: "radio", class: "metagent-account-stats-period", "data-period": p.id, "aria-checked": "false", tabindex: "-1",
    text: p.label, onclick: () => select(p.id, true),
  }));
  const group = h("div", { class: "metagent-account-stats-periods", role: "radiogroup", "aria-label": "Period" }, radios);
  group.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const next = step ? PERIODS[(PERIODS.findIndex((p) => p.id === period) + step + PERIODS.length) % PERIODS.length].id
      : e.key === "Home" ? PERIODS[0].id : e.key === "End" ? PERIODS[PERIODS.length - 1].id : null;
    if (!next) return;
    e.preventDefault();
    select(next, true);
  });

  const savedValue = h("span", { class: "metagent-account-stats-value is-hero", text: "…" });
  const caption = h("span", { class: "metagent-account-stats-caption" });
  const saved = h("div", { class: "metagent-account-stats-hero", role: "group", "aria-label": "Time saved" }, savedValue, caption);
  const scans = figure("Tokens scanned", "is-small"), opens = figure("Pools opened", "is-small");
  const scope = h("span", { class: "metagent-account-stats-scope" });
  const empty = h("p", { class: "metagent-account-stats-note", hidden: true, text: "Scan a token on any trading page to start counting." });
  const failed = h("p", { class: "metagent-account-stats-note is-error", hidden: true, text: "Can't load stats right now." });
  const box = h("section", { class: "metagent-account-stats", "aria-label": "Stats" },
    group, saved, h("div", { class: "metagent-account-stats-row" }, scans.el, opens.el, scope), empty, failed);

  function mark(id, focus = false) {
    period = periodOf(id).id;
    for (const r of radios) {
      const on = r.dataset.period === period;
      r.setAttribute("aria-checked", on ? "true" : "false");
      r.tabIndex = on ? 0 : -1;
      if (on && focus) r.focus();
    }
  }

  function paint(stats) {
    failed.hidden = true;
    savedValue.textContent = formatDuration(stats.timeSavedSec);
    scans.value.textContent = NUMBER.format(stats.scans || 0);
    opens.value.textContent = NUMBER.format(stats.poolOpens || 0);
    scope.textContent = stats.scope === "account" ? "All your devices" : "This browser";
    empty.hidden = Boolean(stats.scans || stats.poolOpens);
  }

  async function refresh() {
    const mine = ++seq;
    caption.textContent = `saved for you ${periodOf(period).span} (estimate)`;
    awaiting = true;
    if (known?.[period]) paint(known[period]);
    const stats = await fetchStats(period);
    if (mine !== seq) return;
    awaiting = false;
    if (!stats) {
      if (known?.[period]) return;
      for (const v of [savedValue, scans.value, opens.value]) v.textContent = "—";
      scope.textContent = "";
      empty.hidden = true;
      failed.hidden = false;
      return;
    }
    paint(stats);
  }

  function select(id, focus) {
    mark(id, focus);
    if (focus) { picked = true; extStorage.set({ [KEYS.statsPeriod]: period }).catch(() => {}); }
    started = true;
    refresh();
  }

  mark(period);
  extStorage.get(KEYS.statsPeriod).then((got) => periodOf(got?.[KEYS.statsPeriod]).id, () => PERIODS[0].id)
    .then((id) => { if (!picked) select(id, false); });
  cached?.then((byPeriod) => {
    if (!byPeriod || typeof byPeriod !== "object") return;
    known = byPeriod;
    if (started && awaiting && known[period]) paint(known[period]);
  }).catch(() => {});
  return box;
}
