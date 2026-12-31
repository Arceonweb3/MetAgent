import { KEYS, MSG, URL_PARAMS, isContextAlive, tell } from "../shared/protocol.js";
import { h } from "../config.js";
import { shadowHost, shadowReady, removeStaleHosts, UI_STYLES, $, activeElement, eventTarget } from "../ui/shadow.js";
import { BASE_CSS, QUICKFILL_CSS } from "../ui/style-bundles.js";
import { icon } from "../ui/icons.js";
import { logoUrl } from "../ui/helpers.js";
import { parseRoute, checkMint, proShapeName } from "./validate.js";
import { qfStore } from "./defaults.js";
import { dom, WIDGET_ID, isOwnUi } from "./selectors.js";
import { STRATEGY_KEYS, cancelRun, fillStrategy, fillLinkedToken, fillDamm } from "./fill.js";

const PAGE_NAMES = { dlmmPool: "DLMM", dlmmProPool: "DLMM Pro", dammPool: "DAMM v2", createDlmm: "Create DLMM", createDlmmPro: "Create DLMM Pro", createDamm: "Create DAMM v2", unsupportedCreate: "Create" };
const POOL_KINDS = { dlmmPool: "dlmm", dlmmProPool: "dlmmPro", dammPool: "damm" };
const isCreateKind = (kind) => kind === "createDlmm" || kind === "createDlmmPro" || kind === "createDamm";
const DOCK_GAP = 8, DOCK_RETRY_MS = 500, DOCK_RETRIES = 20;

/** @type {ReturnType<typeof setInterval> | null} */ let dockTimer = null;
/** @type {(() => void) | null} */ let unwatchSettings = null;
/** @type {((e: Event) => void) | null} */ let userEditListener = null;

/** @type {any} */
const ui = { settings: null, route: null, lastSearch: "", expanded: false, panelEnter: false, status: null, token: "", tokenText: "", tokenError: null, autoFilledPool: null, root: null };

const landingSearch = location.search;
let landingUsed = false;
/** The token of the MetAgent link that opened this page, and the create forms that already got it. */
let linked = { mint: "", done: new Set() };
const currentRoute = () => parseRoute(location.pathname, dom.createDialogTitle());

const readSessionToken = () => { try { return sessionStorage.getItem(KEYS.qfToken) || ""; } catch { return ""; } };
const writeSessionToken = (mint) => { try { if (mint) sessionStorage.setItem(KEYS.qfToken, mint); else sessionStorage.removeItem(KEYS.qfToken); } catch {} };

function loadToken() {
  ui.tokenError = null;
  // Meteora drops the query when it rewrites the address, so also read the one the page was opened with, once
  const linkToken = (search) => (new URLSearchParams(search).get(URL_PARAMS.mint) || "").trim();
  const fromLink = linkToken(location.search) || (landingUsed ? "" : linkToken(landingSearch));
  landingUsed = true;
  if (fromLink && !checkMint(fromLink)) {
    if (linked.mint !== fromLink) linked = { mint: fromLink, done: new Set() };
    writeSessionToken(fromLink);
    ui.token = ui.tokenText = fromLink;
    return;
  }
  const saved = readSessionToken().trim();
  ui.token = ui.tokenText = saved && !checkMint(saved) ? saved : "";
}

const statusKindClass = (prefix) => (ui.status?.kind === "ok" ? ` ${prefix}-ok` : ui.status?.kind === "error" ? ` ${prefix}-error` : "");
function applyStatus(el) {
  el.hidden = !ui.status;
  el.textContent = ui.status?.text || "";
  el.className = `metagent-qf-status${statusKindClass("metagent-qf-status")}`;
}
function setStatus(text, kind) {
  ui.status = text ? { text, kind } : null;
  const el = ui.root?.querySelector(".metagent-qf-status");
  if (el) applyStatus(el);
  const state = ui.root?.querySelector(".metagent-qf-state");
  if (state) applyState(state);
  const dot = ui.root?.querySelector(".metagent-qf-dot");
  if (dot) dot.className = `metagent-qf-dot${statusKindClass("metagent-qf-dot")}`;
}

const fillContext = () => ({ settings: ui.settings, route: ui.route, getToken: () => ui.token, setStatus });

function watchUserEdits() {
  if (userEditListener) return;
  userEditListener = (e) => {
    const target = eventTarget(e);
    if (e.isTrusted && target instanceof HTMLInputElement && !isOwnUi(target) && target.placeholder === "0.00" && ui.route?.kind === "dammPool") cancelRun();
  };
  document.addEventListener("input", userEditListener, true);
}

// Meteora's create form is a modal: it closes on a press outside it and pulls focus back in.
// Quick Fill's own window counts as outside, so keep those events from reaching Meteora's document listeners.
const OUTSIDE_EVENTS = ["pointerdown", "mousedown", "touchstart", "focusin", "focusout"];
function shieldFromModal(e) {
  if (!ui.root || !isCreateKind(ui.route?.kind)) return;
  if (e.composedPath().includes(ui.root) || (e.type === "focusout" && isOwnUi(e.relatedTarget))) e.stopPropagation();
}

function maybeAutoFillDamm() {
  if (ui.route?.kind !== "dammPool" || ui.autoFilledPool === ui.route.pool) return;
  ui.autoFilledPool = ui.route.pool;
  if (ui.settings.dammAutoFill && ui.settings.wallet) fillDamm(fillContext(), { retryUntilFunded: true });
}

/** Once per form, so a token the user removes stays removed. */
function maybeAddLinkedToken() {
  const kind = ui.route?.kind, { mint, done } = linked;
  if (!mint || ui.token !== mint || !isCreateKind(kind) || done.has(kind)) return;
  fillLinkedToken(fillContext(), mint).then((ok) => ok && done.add(kind));
}

function resetDock() {
  delete ui.root.dataset.dock;
  ui.root.style.left = "";
  ui.root.style.bottom = "";
  return false;
}

function updateDock() {
  if (!ui.root) return false;
  const pill = ui.root.querySelector(".metagent-qf-pill"), swap = pill ? dom.swapButton() : null;
  if (!pill || !swap) return resetDock();
  const left = swap.getBoundingClientRect().right + DOCK_GAP;
  const limit = swap.parentElement?.lastElementChild?.getBoundingClientRect().left ?? 0;
  const pillWidth = pill.offsetWidth;
  if (!(left > DOCK_GAP && left + pillWidth + DOCK_GAP <= limit)) return resetDock();
  const footer = swap.closest("footer"), footerBox = footer?.getBoundingClientRect() || null;
  const footerTop = footer && footerBox ? footerBox.top + footer.clientTop : 0;
  const pillHeight = footerBox ? pill.offsetHeight : 0, roundedLeft = Math.round(left);
  ui.root.dataset.dock = "swap";
  ui.root.style.left = `${roundedLeft}px`;
  if (footerBox) ui.root.style.bottom = `${Math.max(0, Math.round(window.innerHeight - footerBox.bottom + (footerBox.bottom - footerTop - pillHeight) / 2))}px`;
  ui.root.style.setProperty("--metagent-qf-dock-left", `${roundedLeft}px`);
  ui.root.style.setProperty("--metagent-qf-dock-width", `${roundedLeft + pillWidth}px`);
  return true;
}

const stopDockTimer = () => { if (dockTimer != null) clearInterval(dockTimer); dockTimer = null; };
function retryDock() {
  stopDockTimer();
  if (!ui.route || updateDock()) return;
  let tries = 0;
  dockTimer = setInterval(() => { if (updateDock() || ++tries >= DOCK_RETRIES) stopDockTimer(); }, DOCK_RETRY_MS);
}

function closePanel() {
  const panel = ui.root.querySelector(".metagent-qf-panel");
  panel?.classList.add("metagent-qf-panel-closing");
  ui.root.querySelector(".metagent-qf-pill")?.focus();
  Promise.allSettled((panel?.getAnimations() || []).map((a) => a.finished)).then(() => { if (!ui.expanded) render(); });
}

function toggleExpanded() {
  ui.expanded = !ui.expanded;
  if (!ui.expanded) return closePanel();
  ui.panelEnter = true;
  render();
  ui.root.querySelector(".metagent-qf-close")?.focus();
}

function keyRangeLabel() {
  const keys = widget.activeHotkeys().filter(Boolean);
  if (keys.length <= 1) return keys[0]?.label || "";
  const first = keys[0].label, last = keys[keys.length - 1].label;
  const mods = (l) => (l.includes(" + ") ? l.slice(0, l.lastIndexOf(" + ") + 3) : "");
  return mods(first) === mods(last) ? `${first}–${last.slice(mods(last).length)}` : `${first} – ${last}`;
}

function render() {
  if (!ui.root) return;
  widget.keepAttached();
  ui.root.hidden = !ui.route;
  const active = activeElement(), focusedId = ui.root.contains(active) ? active.id : null;
  ui.root.replaceChildren();
  if (!ui.route) return;
  ui.root.dataset.side = POOL_KINDS[ui.route.kind] ? "left" : "right";
  if (ui.expanded) {
    const panel = renderPanel(), state = panel.querySelector(".metagent-qf-state");
    if (state) applyState(state);
    ui.root.append(panel);
  }
  ui.root.append(h("button", { type: "button", id: "metagent-qf-pill", class: "metagent-qf-pill", "aria-expanded": ui.expanded ? "true" : "false", onclick: toggleExpanded },
    h("span", { class: `metagent-qf-dot${statusKindClass("metagent-qf-dot")}` }),
    h("img", { class: "metagent-logo", src: logoUrl(), width: "14", height: "14", alt: "" }),
    h("span", { class: "metagent-qf-pill-name", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
    h("span", { class: "metagent-qf-pill-keys", text: ui.route.kind === "unsupportedCreate" ? "not supported" : keyRangeLabel() })));
  updateDock();
  if (focusedId) $(focusedId)?.focus();
}

const STATE_LABELS = { working: "Filling", ok: "Filled", error: "Failed" };
const AUTO_TITLE = "Submits the position after filling. Your wallet still has to approve.";

function renderPanel() {
  const status = h("p", { class: "metagent-qf-status", role: "status" });
  applyStatus(status);
  const enter = ui.panelEnter;
  ui.panelEnter = false;
  return h("div", { class: `metagent-qf-panel${enter ? " metagent-qf-panel-enter metagent-stagger" : ""}`, role: "region", "aria-label": "Quick Fill" },
    h("div", { class: "metagent-qf-header" },
      h("img", { class: "metagent-logo", src: logoUrl(), width: "15", height: "15", alt: "" }),
      h("h2", { class: "metagent-qf-title", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
      h("span", { class: "metagent-qf-state", "aria-hidden": "true" }),
      h("button", { type: "button", id: "metagent-qf-close", class: "metagent-qf-icon-btn metagent-qf-close", "aria-label": "Collapse Quick Fill", onclick: toggleExpanded }, icon("close", { size: 8 }))),
    h("div", { class: "metagent-qf-body" }, renderList()),
    status);
}

function applyState(el) {
  el.textContent = STATE_LABELS[ui.status?.kind] || "Ready";
  el.className = `metagent-qf-state${statusKindClass("metagent-qf-state")}`;
}

const pct = (v) => `${v}%`;
function strategyMeta(kind, s) {
  if (kind === "dlmmPool") return `${s.solAmount} SOL · ${pct(s.tokenPct)} token · −${pct(s.rangeDown)} / +${pct(s.rangeUp)} · ${s.shape}`;
  if (kind === "dlmmProPool") return `${s.solAmount} SOL · ${pct(s.tokenPct)} token · −${pct(s.rangeDown)} / +${pct(s.rangeUp)} · ${proShapeName(s)}`;
  if (kind === "createDlmmPro") return `${s.quote} · fee ${s.feeMode === "Fixed" ? "" : `${pct(s.initialFee)} → `}${pct(s.baseFee)} · tick ${s.tickSpacing} · price ${Number(s.priceOffset) > 0 ? "+" : ""}${pct(s.priceOffset)}`;
  if (kind === "createDlmm") return `${s.quote} · fee ${pct(s.baseFee)} · bin step ${s.binStep} · price ${Number(s.priceOffset) > 0 ? "+" : ""}${pct(s.priceOffset)}`;
  return `${s.quote} · ${pct(s.basePct)} token · fee ${pct(s.feeTier)} · ${s.feeMode}`;
}

function strategyRow(name, meta, hotkey, auto) {
  return h("li", { class: "metagent-qf-row" },
    h("span", { class: "metagent-qf-row-head" },
      h("span", { class: "metagent-qf-name", text: name, title: name }),
      auto && h("span", { class: "metagent-qf-auto", title: AUTO_TITLE, text: "auto" }),
      h("kbd", { class: "metagent-qf-key", text: hotkey.label })),
    h("span", { class: "metagent-qf-meta", text: meta }));
}

function renderList() {
  const { kind } = ui.route;
  if (kind === "unsupportedCreate") return [h("p", { class: "metagent-qf-hint", text: "Quick Fill supports Standard Pool only. Quick Create and Launch Pool aren't supported." })];
  if (kind === "dammPool") return renderDammPool();
  const key = STRATEGY_KEYS[kind], parts = [];
  if (isCreateKind(kind)) parts.push(renderTokenInput());
  parts.push(h("ul", { class: "metagent-qf-list", "aria-label": "Strategies and their hotkeys" }, ...ui.settings[key].map((strategy) =>
    strategyRow(strategy.name, strategyMeta(kind, strategy), strategy.hotkey, kind === "dlmmPool" && strategy.autoStart))));
  if ((kind === "dlmmPool" || kind === "dlmmProPool") && !ui.settings.wallet && ui.settings[key].some((s) => Number(s.tokenPct) > 0)) {
    parts.push(h("p", { class: "metagent-qf-hint", text: "Token % amounts need your wallet address." }));
  }
  return parts;
}

function renderTokenInput() {
  const id = "metagent-qf-token";
  return h("div", { class: "metagent-qf-field" },
    h("label", { class: "metagent-qf-label", for: id, text: "Token address (CA)" }),
    h("input", {
      id, class: "metagent-qf-input", type: "text", spellcheck: "false", autocomplete: "off", value: ui.tokenText,
      "aria-invalid": ui.tokenError ? "true" : null, "aria-describedby": `${id}-error`,
      oninput: (e) => {
        ui.tokenText = e.target.value;
        const value = e.target.value.trim();
        ui.tokenError = value && checkMint(value);
        ui.token = ui.tokenError ? "" : value;
        writeSessionToken(ui.token);
        const message = ui.root.querySelector(`#${id}-error`);
        if (message) { message.textContent = ui.tokenError || ""; message.hidden = !ui.tokenError; }
        e.target.setAttribute("aria-invalid", ui.tokenError ? "true" : "false");
      },
    }),
    h("p", { id: `${id}-error`, class: "metagent-qf-error", hidden: !ui.tokenError, text: ui.tokenError || "" }));
}

function renderDammPool() {
  const { dammPercent, dammAutoFill, dammAutoStart, wallet } = ui.settings;
  const meta = `${dammPercent}% of your balance · ${dammAutoFill ? "fills when the page opens" : "fill on page open is off"}`;
  return [
    h("ul", { class: "metagent-qf-list", "aria-label": "Strategies and their hotkeys" }, strategyRow("Token amount", meta, ui.settings.dammHotkey, dammAutoStart)),
    !wallet && h("p", { class: "metagent-qf-hint", text: "Add your wallet address in Settings (gear button) in the MetAgent main window to use this." }),
  ];
}

function flashRow(slot) {
  const row = ui.root?.querySelectorAll(".metagent-qf-row")[slot];
  if (!row) return;
  row.classList.remove("metagent-qf-row-run");
  void row.offsetWidth;
  row.classList.add("metagent-qf-row-run");
  row.addEventListener("animationend", () => row.classList.remove("metagent-qf-row-run"), { once: true });
}

export const widget = {
  async loadSettings() { ui.settings = await qfStore.load(); },
  watchSettings() { unwatchSettings?.(); unwatchSettings = qfStore.watch((settings) => { ui.settings = settings; render(); }); },
  activeHotkeys() {
    if (!ui.settings || !ui.route || !ui.root?.isConnected) return [];
    if (ui.route.kind === "dammPool") return ui.settings.dammHotkey ? [ui.settings.dammHotkey] : [];
    const key = STRATEGY_KEYS[ui.route.kind];
    return key ? ui.settings[key].map((s) => s.hotkey) : [];
  },
  triggerSlot(slot) {
    if (!ui.route) return;
    flashRow(slot);
    if (ui.route.kind === "dammPool") fillDamm(fillContext(), { start: true });
    else fillStrategy(fillContext(), slot, { start: true });
  },
  // The create form can open, close or switch between DLMM and DAMM v2 while the address stays /create
  routeKey: () => `${location.href} ${/^\/create\/?$/.test(location.pathname) ? dom.createDialogTitle() : ""}`,
  onRouteChange() {
    const next = currentRoute(), isCreate = isCreateKind(next?.kind);
    if (next?.kind === ui.route?.kind && next?.pool === ui.route?.pool && (!isCreate || location.search === ui.lastSearch)) return;
    cancelRun();
    ui.route = next;
    ui.lastSearch = location.search;
    setStatus(null);
    if (isCreate) loadToken();
    if (next && POOL_KINDS[next.kind]) tell({ type: MSG.POOL_INFO, kind: POOL_KINDS[next.kind], pool: next.pool });
    render();
    retryDock();
    maybeAutoFillDamm();
    maybeAddLinkedToken();
  },
  keepAttached() { if (ui.root && isContextAlive()) shadowHost(); },
  mount() {
    if (ui.root) return;
    removeStaleHosts();
    ui.root = h("div", { id: WIDGET_ID, class: "metagent-root", hidden: true });
    ui.root.addEventListener("keydown", (e) => e.stopPropagation());
    shadowHost(UI_STYLES.quickfill, [BASE_CSS, QUICKFILL_CSS]).append(ui.root);
    shadowReady().then(updateDock);
    window.addEventListener("resize", updateDock);
    for (const type of OUTSIDE_EVENTS) document.documentElement.addEventListener(type, shieldFromModal);
    watchUserEdits();
  },
  teardown() {
    cancelRun();
    stopDockTimer();
    unwatchSettings?.();
    unwatchSettings = null;
    window.removeEventListener("resize", updateDock);
    for (const type of OUTSIDE_EVENTS) document.documentElement.removeEventListener(type, shieldFromModal);
    if (userEditListener) { document.removeEventListener("input", userEditListener, true); userEditListener = null; }
    ui.root?.remove();
    ui.root = null;
  },
};
