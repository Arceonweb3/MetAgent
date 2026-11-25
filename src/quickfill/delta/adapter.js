/* ──────────────────────────────────────────────────────────────
   MetAgent Quick Fill — Delta Liquidity Site Adapter
   Plugs Delta's routes, CreatePoolModal detection, and runners
   into the shared Quick Fill strategy window.
   ────────────────────────────────────────────────────────────── */

import { getChain } from "../../shared/chains.js";
import { h } from "../../config.js";
import { parseDeltaRoute } from "../validate.js";
import { qfDeltaStore } from "../store.js";
import { SETTINGS_HINT } from "../widget.js";
import { dom } from "./selectors.js";
import { cancelRun, fillStrategy } from "./fill.js";

const PAGE_NAMES = {
  ladder: "Ladder",
  createPool: "Create Pool",
  unsupported: "Quick Fill",
};

let modalObserver = null;

export const deltaAdapter = {
  store: qfDeltaStore,
  cancelRun,

  parseRoute() {
    const parsed = parseDeltaRoute(location.pathname, location.search);
    if (!parsed) return null;
    // Detect CreatePoolModal opened in-place from a token page even without ?create=1
    if (parsed.kind === "ladder" && dom.createPoolModal()) {
      return { kind: "createPool", chain: parsed.chain, token: parsed.token };
    }
    return parsed;
  },

  sameRoute: (prev, next) => (
    next?.kind === prev?.kind &&
    next?.chain === prev?.chain &&
    next?.token === prev?.token &&
    next?.reason === prev?.reason
  ),

  sideFor: (route) => (route.kind === "createPool" ? "right" : "left"),

  titleFor(route) {
    const chainTag = route?.chain ? ` · ${getChain(route.chain)?.badge || route.chain.toUpperCase()}` : "";
    return `Quick Fill · ${PAGE_NAMES[route.kind] || "Delta"}${chainTag}`;
  },

  isUnsupported: (route) => route.kind === "unsupported",

  activeHotkeys(route, settings, hotkeys) {
    const list = settings[route.kind];
    return Array.isArray(list) ? hotkeys.slice(0, list.length) : [];
  },

  makeContext: ({ settings, route, setStatus }) => ({ settings, route, setStatus }),

  runSlot(ctx, slot) {
    fillStrategy(ctx, slot, { start: true });
  },

  onMount({ onRouteChange }) {
    if (document.body && typeof MutationObserver === "function") {
      modalObserver = new MutationObserver(() => onRouteChange());
      modalObserver.observe(document.body, { childList: true, subtree: false });
    }
  },

  onTeardown() {
    modalObserver?.disconnect();
    modalObserver = null;
  },

  renderBody({ route, settings, hotkeys, triggerSlot }) {
    const { kind, reason } = route;
    if (kind === "unsupported") {
      const what = reason === "limit" ? "Limit Orders" : reason === "stakes" ? "Stakes" : "Swap";
      return [h("p", { class: "metagent-qf-hint", text: `Quick Fill currently covers Ladders and Create Pool only. ${what} aren't supported yet.` })];
    }

    const strategies = settings[kind] || [];
    const parts = [];
    const list = h("div", { class: "metagent-qf-list" });
    strategies.forEach((strategy, slot) => {
      list.append(h("button", {
        type: "button",
        class: "metagent-qf-strategy-run",
        onclick: () => triggerSlot(slot),
      },
        h("span", { class: "metagent-qf-slot", text: String(slot + 1) }),
        h("span", { class: "metagent-qf-strategy-name", text: strategy.name }),
        kind === "ladder" && strategy.autoStart && h("span", { class: "metagent-qf-auto-start", text: "auto-submit" }),
        h("span", { class: "metagent-qf-key", text: hotkeys[slot].label }),
      ));
    });
    parts.push(list);
    if (kind === "ladder" && !settings.wallet && strategies.some((s) => Number(s.tokenPct) > 0)) {
      parts.push(h("p", { class: "metagent-qf-hint", text: "Token % amounts need your public 0x wallet address." }));
    }
    parts.push(h("p", { class: "metagent-qf-hint metagent-qf-hint-settings", text: SETTINGS_HINT }));
    return parts;
  },
};
