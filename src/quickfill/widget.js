/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Strategy Window
   Receives commands only: shows the current page's strategies,
   runs them by hotkey or click, and reports what happened.
   All settings live in the main window's Settings window
   (src/settings/), which saves to the same storage key.
   Built with DOM calls and textContent only (no innerHTML).
   ────────────────────────────────────────────────────────────── */

import { KEYS, MSG, URL_PARAMS, isContextAlive, tell } from "../shared/protocol.js";
import { h } from "../config.js";
import {
  shadowHost, shadowReady, removeStaleHosts, UI_STYLES,
  $, activeElement, eventTarget,
} from "../ui/shadow.js";
import { BASE_CSS, QUICKFILL_CSS } from "../ui/style-bundles.js";
import { icon } from "../ui/icons.js";
import { paintTheme, themeLogo } from "../theme.js";
import { parseRoute, checkMint } from "./validate.js";
import { qfStore } from "./store.js";
import { dom, WIDGET_ID, isOwnUi } from "./selectors.js";
import { cancelRun, fillStrategy, fillDamm } from "./fill.js";

const PAGE_NAMES = {
  dlmmPool: "DLMM",
  dammPool: "DAMM v2",
  createDlmm: "Create DLMM",
  createDamm: "Create DAMM v2",
  unsupportedCreate: "Create",
};
const STRATEGY_KEYS = { dlmmPool: "dlmm", createDlmm: "createDlmm", createDamm: "createDamm" };
const SETTINGS_HINT = "Edit strategies and wallet in MetAgent Settings.";
const DOCK_GAP = 8;
const DOCK_RETRY_MS = 500;
const DOCK_RETRIES = 20;

/** @type {ReturnType<typeof setInterval> | null} */
let dockTimer = null;
/** @type {(() => void) | null} */
let unwatchSettings = null;
/** @type {((e: Event) => void) | null} */
let userEditListener = null;

/** @type {any} */
const ui = {
  settings: null,
  route: null,
  lastSearch: "",
  expanded: false, // Always starts collapsed
  panelEnter: false, // The next render is the one that opens the panel, so only it animates
  status: null,
  token: "",       // the valid mint a fill uses ("" while the field holds none)
  tokenText: "",   // what the field shows, also while it is being typed: a re-render keeps it
  tokenError: null,
  autoFilledPool: null,
  root: null,
};

// ── Create token (per tab) ──
function readSessionToken() {
  try {
    return sessionStorage.getItem(KEYS.qfToken) || "";
  } catch {
    return "";
  }
}

function writeSessionToken(mint) {
  try {
    if (mint) sessionStorage.setItem(KEYS.qfToken, mint);
    else sessionStorage.removeItem(KEYS.qfToken);
  } catch {
    // Blocked storage only means the token isn't remembered across reloads
  }
}

function loadToken() {
  const fromLink = new URLSearchParams(location.search).get(URL_PARAMS.mint);
  if (fromLink && !checkMint(fromLink)) {
    writeSessionToken(fromLink);
    ui.token = ui.tokenText = fromLink;
    return;
  }
  const saved = readSessionToken();
  ui.token = ui.tokenText = saved && !checkMint(saved) ? saved : "";
}

// ── Status line ──
function setStatus(text, kind) {
  ui.status = text ? { text, kind } : null;
  const el = ui.root?.querySelector(".metagent-qf-status");
  if (el) applyStatus(el);
  const dot = ui.root?.querySelector(".metagent-qf-dot");
  if (dot) dot.className = dotClass();
}

function applyStatus(el) {
  el.hidden = !ui.status;
  el.textContent = ui.status?.text || "";
  el.className = `metagent-qf-status${ui.status?.kind === "ok" ? " metagent-qf-status-ok" : ""}${ui.status?.kind === "error" ? " metagent-qf-status-error" : ""}`;
}

function dotClass() {
  const kind = ui.status?.kind;
  return `metagent-qf-dot${kind === "ok" ? " metagent-qf-dot-ok" : ""}${kind === "error" ? " metagent-qf-dot-error" : ""}`;
}

// ── Fill triggers ──
function fillContext() {
  return {
    settings: ui.settings,
    route: ui.route,
    getToken: () => ui.token,
    setStatus,
  };
}

// A user's own edit ends the automatic fill on load. isTrusted is false for scripted input, so our fills don't count.
function watchUserEdits() {
  if (userEditListener) return;
  userEditListener = (e) => {
    const target = eventTarget(e);
    if (!e.isTrusted || !(target instanceof HTMLInputElement)) return;
    if (isOwnUi(target)) return;
    if (target.placeholder === "0.00" && ui.route?.kind === "dammPool") {
      cancelRun();
    }
  };
  document.addEventListener("input", userEditListener, true);
}

function maybeAutoFillDamm() {
  if (ui.route?.kind !== "dammPool") return;
  if (ui.autoFilledPool === ui.route.pool) return;
  ui.autoFilledPool = ui.route.pool;
  if (!ui.settings.dammAutoFill || !ui.settings.wallet) return;
  fillDamm(fillContext(), { retryUntilFunded: true });
}

// ── Dock beside Meteora's Swap button (every Quick Fill page) ──
// Stays position: fixed on top of the footer: an element inserted into Meteora's own DOM could be
// wiped by a React re-render. Without room or without the button, the CSS default position applies.
function updateDock() {
  if (!ui.root) return false;
  const pill = ui.root.querySelector(".metagent-qf-pill");
  const swap = pill ? dom.swapButton() : null;
  if (!pill || !swap) {
    delete ui.root.dataset.dock;
    ui.root.style.left = "";
    ui.root.style.bottom = "";
    return false;
  }
  // Batch all layout reads before any DOM/style writes to avoid forced synchronous reflow
  const left = swap.getBoundingClientRect().right + DOCK_GAP;
  const limit = swap.parentElement?.lastElementChild?.getBoundingClientRect().left ?? 0;
  const pillWidth = pill.offsetWidth;
  const fits = left > DOCK_GAP && left + pillWidth + DOCK_GAP <= limit;
  if (!fits) {
    delete ui.root.dataset.dock;
    ui.root.style.left = "";
    ui.root.style.bottom = "";
    return false;
  }
  const footer = swap.closest("footer");
  const footerBox = footer ? footer.getBoundingClientRect() : null;
  const footerTop = footer && footerBox ? footerBox.top + footer.clientTop : 0;
  const pillHeight = footerBox ? pill.offsetHeight : 0;
  const roundedLeft = Math.round(left);

  ui.root.dataset.dock = "swap";
  ui.root.style.left = `${roundedLeft}px`;
  if (footerBox) {
    // Vertically centred between the footer's top border and its bottom edge
    const gap = (footerBox.bottom - footerTop - pillHeight) / 2;
    ui.root.style.bottom = `${Math.max(0, Math.round(window.innerHeight - footerBox.bottom + gap))}px`;
  }
  // The expanded panel runs from the screen's left edge to the pill's right edge
  ui.root.style.setProperty("--metagent-qf-dock-left", `${roundedLeft}px`);
  ui.root.style.setProperty("--metagent-qf-dock-width", `${roundedLeft + pillWidth}px`);
  return true;
}

// Meteora's footer can appear after our first render
function retryDock() {
  if (dockTimer != null) clearInterval(dockTimer);
  dockTimer = null;
  if (!ui.route || updateDock()) return;
  let tries = 0;
  dockTimer = setInterval(() => {
    if (updateDock() || ++tries >= DOCK_RETRIES) {
      if (dockTimer != null) clearInterval(dockTimer);
      dockTimer = null;
    }
  }, DOCK_RETRY_MS);
}

function toggleExpanded() {
  ui.expanded = !ui.expanded;
  if (!ui.expanded) return closePanel();
  ui.panelEnter = true;
  render();
  ui.root.querySelector(".metagent-qf-close")?.focus();
}

// The panel plays its short exit before the render that removes it (no wait with reduced motion).
// Reopening meanwhile has already rendered a new panel, which must keep its entrance.
function closePanel() {
  const panel = ui.root.querySelector(".metagent-qf-panel");
  panel?.classList.add("metagent-qf-panel-closing");
  ui.root.querySelector(".metagent-qf-pill")?.focus();
  Promise.allSettled((panel?.getAnimations() || []).map((a) => a.finished)).then(() => {
    if (!ui.expanded) render();
  });
}

function keyRangeLabel() {
  const keys = widget.activeHotkeys();
  if (!keys.length) return "";
  if (keys.length === 1) return keys[0].label;
  const first = keys[0].label;
  const last = keys[keys.length - 1].label;
  // "Alt + 1" and "Alt + 5" read as "Alt + 1–5", "1" and "5" as "1–5"; different modifiers stay written out
  const modifiers = (label) => (label.includes(" + ") ? label.slice(0, label.lastIndexOf(" + ") + 3) : "");
  return modifiers(first) === modifiers(last) ? `${first}–${last.slice(modifiers(last).length)}` : `${first} – ${last}`;
}

// ── Render ──
function render() {
  if (!ui.root) return;
  widget.keepAttached();
  ui.root.hidden = !ui.route;
  // Keep focus on the token field while the settings of another tab re-render this window
  const active = activeElement();
  const focusedId = ui.root.contains(active) ? active.id : null;
  ui.root.replaceChildren();
  if (!ui.route) return;
  ui.root.dataset.side = ui.route.kind === "dlmmPool" || ui.route.kind === "dammPool" ? "left" : "right";

  if (ui.expanded) ui.root.append(renderPanel());

  ui.root.append(h("button", {
    type: "button",
    id: "metagent-qf-pill",
    class: "metagent-qf-pill",
    "aria-expanded": ui.expanded ? "true" : "false",
    onclick: toggleExpanded,
  },
    h("span", { class: dotClass() }),
    h("img", { class: "metagent-logo", src: themeLogo(), width: "14", height: "14", alt: "" }),
    h("span", { class: "metagent-qf-pill-name", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
    h("span", { class: "metagent-qf-pill-keys", text: ui.route.kind === "unsupportedCreate" ? "not supported" : keyRangeLabel() }),
  ));

  updateDock();
  if (focusedId) $(focusedId)?.focus();
}

function renderPanel() {
  const status = h("p", { class: "metagent-qf-status", role: "status" });
  applyStatus(status);
  const enter = ui.panelEnter;
  ui.panelEnter = false;

  return h("div", { class: `metagent-qf-panel${enter ? " metagent-qf-panel-enter metagent-stagger" : ""}`, role: "region", "aria-label": "Quick Fill" },
    h("div", { class: "metagent-qf-header" },
      h("img", { class: "metagent-logo", src: themeLogo(), width: "15", height: "15", alt: "" }),
      h("h2", { class: "metagent-qf-title", text: `Quick Fill · ${PAGE_NAMES[ui.route.kind]}` }),
      h("button", {
        type: "button",
        id: "metagent-qf-close",
        class: "metagent-qf-icon-btn metagent-qf-close",
        "aria-label": "Collapse Quick Fill",
        onclick: toggleExpanded,
      }, icon("close", { size: 8 })),
    ),
    h("div", { class: "metagent-qf-body" }, renderList()),
    status,
  );
}

function renderList() {
  const { kind } = ui.route;
  if (kind === "unsupportedCreate") {
    return [h("p", { class: "metagent-qf-hint", text: "Quick Fill supports Standard Pool only. Quick Create and Launch Pool aren't supported." })];
  }
  if (kind === "dammPool") return renderDammPool();

  const key = STRATEGY_KEYS[kind];
  const parts = [];
  if (kind === "createDlmm" || kind === "createDamm") parts.push(renderTokenInput());
  const list = h("div", { class: "metagent-qf-list" });
  ui.settings[key].forEach((strategy, slot) => {
    list.append(h("button", {
      type: "button",
      class: "metagent-qf-strategy-run",
      onclick: () => widget.triggerSlot(slot),
    },
      h("span", { class: "metagent-qf-slot", text: String(slot + 1) }),
      h("span", { class: "metagent-qf-strategy-name", text: strategy.name }),
      kind === "dlmmPool" && strategy.autoStart && h("span", { class: "metagent-qf-auto-start", text: "auto-submit" }),
      h("span", { class: "metagent-qf-key", text: ui.settings.hotkeys[slot].label }),
    ));
  });
  parts.push(list);
  if (kind === "dlmmPool" && !ui.settings.wallet && ui.settings.dlmm.some((s) => Number(s.tokenPct) > 0)) {
    parts.push(h("p", { class: "metagent-qf-hint", text: "Token % amounts need your wallet address." }));
  }
  parts.push(h("p", { class: "metagent-qf-hint metagent-qf-hint-settings", text: SETTINGS_HINT }));
  return parts;
}

function renderTokenInput() {
  const id = "metagent-qf-token";
  return h("div", { class: "metagent-qf-field" },
    h("label", { class: "metagent-qf-label", for: id, text: "Token address (CA)" }),
    h("input", {
      id,
      class: "metagent-qf-input",
      type: "text",
      spellcheck: "false",
      autocomplete: "off",
      maxlength: "44",
      value: ui.tokenText,
      "aria-invalid": ui.tokenError ? "true" : null,
      "aria-describedby": `${id}-error`,
      oninput: (e) => {
        ui.tokenText = e.target.value;
        const value = e.target.value.trim();
        ui.tokenError = value && checkMint(value);
        ui.token = ui.tokenError ? "" : value;
        writeSessionToken(ui.token);
        const message = ui.root.querySelector(`#${id}-error`);
        if (message) {
          message.textContent = ui.tokenError || "";
          message.hidden = !ui.tokenError;
        }
        e.target.setAttribute("aria-invalid", ui.tokenError ? "true" : "false");
      },
    }),
    h("p", { id: `${id}-error`, class: "metagent-qf-error", hidden: !ui.tokenError, text: ui.tokenError || "" }),
  );
}

function renderDammPool() {
  const hotkey = ui.settings.hotkeys[0].label;
  return [
    h("div", { class: "metagent-qf-readout" },
      h("span", { class: "metagent-qf-label", text: "Token amount" }),
      h("span", { class: "metagent-qf-readout-value", text: `${ui.settings.dammPercent}% of your balance` }),
    ),
    h("p", {
      class: "metagent-qf-hint",
      text: ui.settings.dammAutoFill ? "Fills automatically when a pool page opens." : "Automatic fill on page load is off.",
    }),
    h("button", {
      type: "button",
      class: "metagent-qf-btn-primary",
      disabled: !ui.settings.wallet,
      onclick: () => widget.triggerSlot(0),
    },
      h("span", { text: ui.settings.dammAutoStart ? "Fill & submit" : "Fill now" }),
      h("span", { class: "metagent-qf-key metagent-qf-key-on-primary", text: hotkey }),
    ),
    h("p", {
      class: "metagent-qf-hint metagent-qf-hint-settings",
      text: ui.settings.wallet ? SETTINGS_HINT : "Add your wallet address in Settings (gear button) in the MetAgent main window to use this.",
    }),
  ];
}

export const widget = {
  async loadSettings() {
    ui.settings = await qfStore.load();
  },

  // Saves from the Settings window (any tab) show up here right away
  watchSettings() {
    unwatchSettings?.();
    unwatchSettings = qfStore.watch((settings) => {
      ui.settings = settings;
      render();
    });
  },

  activeHotkeys() {
    // Not connected: a newer load replaced this window, so only that one may run a fill
    if (!ui.settings || !ui.route || !ui.root?.isConnected) return [];
    if (ui.route.kind === "dammPool") return ui.settings.hotkeys.slice(0, 1);
    const key = STRATEGY_KEYS[ui.route.kind];
    return key ? ui.settings.hotkeys.slice(0, ui.settings[key].length) : [];
  },

  // Only a hotkey or a click comes through here, so only these runs may auto-start a position
  triggerSlot(slot) {
    if (!ui.route) return;
    if (ui.route.kind === "dammPool") {
      fillDamm(fillContext(), { start: true });
      return;
    }
    fillStrategy(fillContext(), slot, { start: true });
  },

  onRouteChange() {
    const next = parseRoute(location.pathname);
    const isCreate = next?.kind === "createDlmm" || next?.kind === "createDamm";
    const samePage = next?.kind === ui.route?.kind && next?.pool === ui.route?.pool &&
      (!isCreate || location.search === ui.lastSearch);
    if (samePage) return;
    cancelRun();
    ui.route = next;
    ui.lastSearch = location.search;
    setStatus(null);
    if (isCreate) loadToken();
    // Pre-warm POOL_INFO in background as soon as a pool page opens so hotkeys don't wait for it
    if (next?.kind === "dlmmPool" || next?.kind === "dammPool") {
      tell({ type: MSG.POOL_INFO, kind: next.kind === "dlmmPool" ? "dlmm" : "damm", pool: next.pool });
    }
    render();
    retryDock();
    maybeAutoFillDamm();
  },

  // A React re-render can remove the shadow host from the page; everything inside it survives
  // (not from a copy of this script orphaned by an extension reload: it must stay gone)
  keepAttached() {
    if (ui.root && isContextAlive()) shadowHost();
  },

  mount() {
    if (ui.root) return;
    // A window left on the page by an earlier load of the extension (same cleanup as content.js)
    removeStaleHosts();
    ui.root = h("div", { id: WIDGET_ID, class: "metagent-root", hidden: true });
    // Typing here must not reach Meteora's own shortcuts (such as / for search)
    ui.root.addEventListener("keydown", (e) => e.stopPropagation());
    paintTheme(ui.root);
    shadowHost(UI_STYLES.quickfill, [BASE_CSS, QUICKFILL_CSS]).append(ui.root);
    // The pill's width is only right once its stylesheet has loaded inside the root
    shadowReady().then(updateDock);
    window.addEventListener("resize", updateDock);
    watchUserEdits();
  },

  // Called when the extension context is invalidated (reloaded/removed) so orphaned listeners stop running
  teardown() {
    cancelRun();
    if (dockTimer != null) clearInterval(dockTimer);
    dockTimer = null;
    unwatchSettings?.();
    unwatchSettings = null;
    window.removeEventListener("resize", updateDock);
    if (userEditListener) {
      document.removeEventListener("input", userEditListener, true);
      userEditListener = null;
    }
    ui.root?.remove();
    ui.root = null;
  },
};
