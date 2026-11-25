/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Meteora Site Adapter
   Plugs Meteora's routes, footer docking, create-page token input,
   DAMM v2 auto-fill and runners into the shared Quick Fill widget.
   ────────────────────────────────────────────────────────────── */

import { KEYS, URL_PARAMS } from "../../shared/protocol.js";
import { h } from "../../config.js";
import { shadowReady, eventTarget } from "../../ui/shadow.js";
import { parseRoute, checkMint, isOwnUi } from "../validate.js";
import { qfStore } from "../store.js";
import { SETTINGS_HINT } from "../widget.js";
import { dom } from "./selectors.js";
import { cancelRun, fillStrategy, fillDamm } from "./fill.js";

const PAGE_NAMES = {
  dlmmPool: "DLMM",
  dammPool: "DAMM v2",
  createDlmm: "Create DLMM",
  createDamm: "Create DAMM v2",
  unsupportedCreate: "Create",
};
const STRATEGY_KEYS = { dlmmPool: "dlmm", createDlmm: "createDlmm", createDamm: "createDamm" };
const DOCK_GAP = 8;
const DOCK_RETRY_MS = 500;
const DOCK_RETRIES = 20;

let dockTimer = null;
let userEditListener = null;
let resizeListener = null;
let lastSearch = "";
let autoFilledPool = null;
let token = "";
let tokenText = "";
let tokenError = null;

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
  } catch {}
}

function loadToken() {
  const fromLink = new URLSearchParams(location.search).get(URL_PARAMS.mint);
  if (fromLink && !checkMint(fromLink)) {
    writeSessionToken(fromLink);
    token = tokenText = fromLink;
    return;
  }
  const saved = readSessionToken();
  token = tokenText = saved && !checkMint(saved) ? saved : "";
}

function updateDock(root) {
  if (!root) return false;
  const pill = root.querySelector(".metagent-qf-pill");
  const swap = pill ? dom.swapButton() : null;
  const left = swap ? swap.getBoundingClientRect().right + DOCK_GAP : 0;
  const limit = swap?.parentElement?.lastElementChild?.getBoundingClientRect().left ?? 0;
  const fits = left > DOCK_GAP && left + pill.offsetWidth + DOCK_GAP <= limit;
  if (fits) {
    root.dataset.dock = "swap";
    root.style.left = `${Math.round(left)}px`;
    const footer = swap.closest("footer");
    if (footer) {
      const box = footer.getBoundingClientRect();
      const top = box.top + footer.clientTop;
      const gap = (box.bottom - top - pill.offsetHeight) / 2;
      root.style.bottom = `${Math.max(0, Math.round(window.innerHeight - box.bottom + gap))}px`;
    }
    root.style.setProperty("--metagent-qf-dock-left", root.style.left);
    root.style.setProperty("--metagent-qf-dock-width", `${Math.round(pill.getBoundingClientRect().right)}px`);
  } else {
    delete root.dataset.dock;
    root.style.left = "";
    root.style.bottom = "";
  }
  return fits;
}

function retryDock(route, root) {
  clearInterval(dockTimer);
  dockTimer = null;
  if (!route || updateDock(root)) return;
  let tries = 0;
  dockTimer = setInterval(() => {
    if (updateDock(root) || ++tries >= DOCK_RETRIES) {
      clearInterval(dockTimer);
      dockTimer = null;
    }
  }, DOCK_RETRY_MS);
}

function renderTokenInput(root) {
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
      value: tokenText,
      "aria-invalid": tokenError ? "true" : null,
      "aria-describedby": `${id}-error`,
      oninput: (e) => {
        tokenText = e.target.value;
        const value = e.target.value.trim();
        tokenError = value && checkMint(value);
        token = tokenError ? "" : value;
        writeSessionToken(token);
        const message = root.querySelector(`#${id}-error`);
        if (message) {
          message.textContent = tokenError || "";
          message.hidden = !tokenError;
        }
        e.target.setAttribute("aria-invalid", tokenError ? "true" : "false");
      },
    }),
    h("p", { id: `${id}-error`, class: "metagent-qf-error", hidden: !tokenError, text: tokenError || "" }),
  );
}

function renderDammPool(settings, hotkeys, triggerSlot) {
  const hotkey = hotkeys[0].label;
  return [
    h("div", { class: "metagent-qf-readout" },
      h("span", { class: "metagent-qf-label", text: "Token amount" }),
      h("span", { class: "metagent-qf-readout-value", text: `${settings.dammPercent}% of your balance` }),
    ),
    h("p", {
      class: "metagent-qf-hint",
      text: settings.dammAutoFill ? "Fills automatically when a pool page opens." : "Automatic fill on page load is off.",
    }),
    h("button", {
      type: "button",
      class: "metagent-qf-btn-primary",
      disabled: !settings.wallet,
      onclick: () => triggerSlot(0),
    },
      h("span", { text: settings.dammAutoStart ? "Fill & submit" : "Fill now" }),
      h("span", { class: "metagent-qf-key metagent-qf-key-on-primary", text: hotkey }),
    ),
    h("p", {
      class: "metagent-qf-hint metagent-qf-hint-settings",
      text: settings.wallet ? SETTINGS_HINT : "Add your wallet address in Settings (gear button) in the MetAgent main window to use this.",
    }),
  ];
}

export const meteoraAdapter = {
  store: qfStore,
  cancelRun,

  parseRoute: () => parseRoute(location.pathname),

  sameRoute(prev, next) {
    const isCreate = next?.kind === "createDlmm" || next?.kind === "createDamm";
    return next?.kind === prev?.kind && next?.pool === prev?.pool && (!isCreate || location.search === lastSearch);
  },

  sideFor: (route) => (route.kind === "dlmmPool" || route.kind === "dammPool" ? "left" : "right"),
  titleFor: (route) => `Quick Fill · ${PAGE_NAMES[route.kind]}`,
  isUnsupported: (route) => route.kind === "unsupportedCreate",

  activeHotkeys(route, settings, hotkeys) {
    if (route.kind === "dammPool") return hotkeys.slice(0, 1);
    const key = STRATEGY_KEYS[route.kind];
    return key ? hotkeys.slice(0, settings[key].length) : [];
  },

  makeContext: ({ settings, route, setStatus }) => ({
    settings,
    route,
    getToken: () => token,
    setStatus,
  }),

  runSlot(ctx, slot) {
    if (ctx.route.kind === "dammPool") {
      fillDamm(ctx, { start: true });
      return;
    }
    fillStrategy(ctx, slot, { start: true });
  },

  onRouteChanged(route) {
    lastSearch = location.search;
    if (route?.kind === "createDlmm" || route?.kind === "createDamm") loadToken();
  },

  afterRouteRender(route, settings, makeCtx, root) {
    retryDock(route, root);
    if (route?.kind !== "dammPool") return;
    if (autoFilledPool === route.pool) return;
    autoFilledPool = route.pool;
    if (!settings?.dammAutoFill || !settings?.wallet) return;
    fillDamm(makeCtx(), { retryUntilFunded: true });
  },

  onRender(root) {
    updateDock(root);
  },

  onMount({ root, getRoute }) {
    shadowReady().then(() => updateDock(root));
    resizeListener = () => updateDock(root);
    window.addEventListener("resize", resizeListener);
    userEditListener = (e) => {
      const target = eventTarget(e);
      if (!e.isTrusted || !(target instanceof HTMLInputElement)) return;
      if (isOwnUi(target)) return;
      if (target.placeholder === "0.00" && getRoute()?.kind === "dammPool") cancelRun();
    };
    document.addEventListener("input", userEditListener, true);
  },

  onTeardown() {
    clearInterval(dockTimer);
    dockTimer = null;
    if (resizeListener) {
      window.removeEventListener("resize", resizeListener);
      resizeListener = null;
    }
    if (userEditListener) {
      document.removeEventListener("input", userEditListener, true);
      userEditListener = null;
    }
  },

  renderBody({ route, settings, hotkeys, root, triggerSlot }) {
    const { kind } = route;
    if (kind === "unsupportedCreate") {
      return [h("p", { class: "metagent-qf-hint", text: "Quick Fill supports Standard Pool only. Quick Create and Launch Pool aren't supported." })];
    }
    if (kind === "dammPool") return renderDammPool(settings, hotkeys, triggerSlot);

    const key = STRATEGY_KEYS[kind];
    const parts = [];
    if (kind === "createDlmm" || kind === "createDamm") parts.push(renderTokenInput(root));
    const list = h("div", { class: "metagent-qf-list" });
    settings[key].forEach((strategy, slot) => {
      list.append(h("button", {
        type: "button",
        class: "metagent-qf-strategy-run",
        onclick: () => triggerSlot(slot),
      },
        h("span", { class: "metagent-qf-slot", text: String(slot + 1) }),
        h("span", { class: "metagent-qf-strategy-name", text: strategy.name }),
        kind === "dlmmPool" && strategy.autoStart && h("span", { class: "metagent-qf-auto-start", text: "auto-submit" }),
        h("span", { class: "metagent-qf-key", text: hotkeys[slot].label }),
      ));
    });
    parts.push(list);
    if (kind === "dlmmPool" && !settings.wallet && settings.dlmm.some((s) => Number(s.tokenPct) > 0)) {
      parts.push(h("p", { class: "metagent-qf-hint", text: "Token % amounts need your Solana wallet address." }));
    }
    parts.push(h("p", { class: "metagent-qf-hint metagent-qf-hint-settings", text: SETTINGS_HINT }));
    return parts;
  },
};
