/* ──────────────────────────────────────────────────────────────
   MetAgent — Unified wallet view (Solana Meteora + EVM Delta)
   DOM lifecycle, event binding, and focus-preserving repaints for
   the shared wallet view. Pure formatting, bin/rung charts, and
   HTML markup live in src/cards/wallet/{format,bins,render}.js.
   Loading pages/positions is src/scan/wallet.js.
   ────────────────────────────────────────────────────────────── */

import { WALLET_LP_MAX_HIDDEN } from "../shared/protocol.js";
import { isPublicKey } from "../shared/solana.js";
import { isEvmAddress, isV4PoolId } from "../shared/evm.js";
import { EVM_CHAIN_SLUGS, getChain, isChainEnabled, explorerAddressUrl } from "../shared/chains.js";
import { html, setHtml } from "../config.js";
import { truncateAddr } from "../formatters.js";
import { $, $$, activeElement, eventTarget } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { state, newWalletView } from "../state.js";
import { showLoading } from "../widget/status.js";
import { getEnabledChains } from "../widget/chains-store.js";
import {
  HINT, formatDuration, formatMoneyValue, isoDay, parseWalletDay, walletDayText,
  shortDay, tokenInput, walletPageNumbers, evmPageNumbers,
} from "./wallet/format.js";
import { walletBinBars } from "./wallet/bins.js";
import {
  frameHtml, summaryHtml, listHtml, noteHtml, pagerHtml, progressText,
  evmFilteredState, explorerForWallet,
} from "./wallet/render.js";

export { formatDuration, formatMoneyValue, parseWalletDay, walletDayText, walletBinBars, walletPageNumbers, evmPageNumbers };

// After a row's hide button: the position of that row, so the focus can go to the row that takes its
// place once the list has reloaded (instead of jumping to the top)
let rowFocusAfterHide = null;
let activeDebounce = null;
const TOKEN_DEBOUNCE_MS = 400;

export function clearWalletFrameTimers() {
  clearTimeout(activeDebounce);
  activeDebounce = null;
}

function enabledEvmSig(enabledChains) {
  return EVM_CHAIN_SLUGS.filter((slug) => isChainEnabled(slug, enabledChains)).join(",");
}

// Paints the controls (pressed buttons, custom panel, hidden list) from the view; the inputs keep their text
function paintControls(v) {
  const f = v.filter;
  const isEvm = v.chainKind === "evm";
  const enabledChains = getEnabledChains();
  for (const btn of $$(".metagent-wallet-seg-btn[data-status]")) btn.setAttribute("aria-pressed", String(btn.dataset.status === f.status));
  for (const btn of $$(".metagent-wallet-seg-btn[data-unit]")) {
    if (isEvm && btn.dataset.unit === "native") {
      const chainInfo = v.chain && v.chain !== "all" ? getChain(v.chain) : null;
      btn.textContent = chainInfo ? chainInfo.nativeSymbol : "NAT";
    }
    btn.setAttribute("aria-pressed", String(btn.dataset.unit === v.unit));
  }

  if (isEvm) {
    const expEl = $("metagent-wallet-explorer");
    if (expEl && state.wallet) {
      const exp = explorerForWallet("evm", v.chain, enabledChains);
      expEl.setAttribute("href", explorerAddressUrl(exp.chain, state.wallet));
      expEl.setAttribute("aria-label", `Open the wallet on ${exp.name}`);
      expEl.textContent = `${exp.name} ↗`;
    }
    for (const btn of $$(".metagent-wallet-chip[data-chain]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.chain === v.chain));
    }
    const rangeSeg = $("metagent-wallet-range-seg");
    const closedSeg = $("metagent-wallet-closed-seg");
    const kindSeg = $("metagent-wallet-kind-seg");
    if (rangeSeg) {
      rangeSeg.hidden = f.status !== "open";
      for (const btn of rangeSeg.querySelectorAll("button[data-range-filter]")) {
        btn.setAttribute("aria-pressed", String(btn.dataset.rangeFilter === (f.rangeFilter || "all")));
      }
    }
    if (closedSeg) {
      closedSeg.hidden = f.status !== "closed";
      for (const btn of closedSeg.querySelectorAll("button[data-closed-kind]")) {
        btn.setAttribute("aria-pressed", String(btn.dataset.closedKind === (f.closedKind || "all")));
      }
    }
    if (kindSeg) {
      for (const btn of kindSeg.querySelectorAll("button[data-kind]")) {
        if (btn.dataset.kind === "ladder") btn.hidden = f.status !== "open";
        btn.setAttribute("aria-pressed", String(btn.dataset.kind === (f.kind || "all")));
      }
    }
    const refreshBtn = $("metagent-wallet-refresh");
    if (refreshBtn) refreshBtn.disabled = !!v.loading;
  } else {
    for (const btn of $$(".metagent-wallet-chip[data-range]")) btn.setAttribute("aria-pressed", String(btn.dataset.range === f.range));
    const label = $("metagent-wallet-custom-label");
    if (label) {
      label.textContent = f.range !== "custom" ? "Dates"
        : f.from && f.to ? `${shortDay(f.from)} – ${shortDay(f.to)}`
          : f.from ? `From ${shortDay(f.from)}` : f.to ? `Until ${shortDay(f.to)}` : "Dates";
    }
  }

  const hideList = f.hide || [];
  const count = $("metagent-wallet-hide-count");
  if (count) count.textContent = `Hidden · ${hideList.length}`;
  const hideBtn = $("metagent-wallet-hide-btn");
  if (hideBtn) hideBtn.classList.toggle("is-active", hideList.length > 0 || (isEvm && !!f.hideDust));
  const empty = $("metagent-wallet-hidden-empty");
  if (empty) empty.hidden = hideList.length > 0;
  const all = $("metagent-wallet-unhide-all");
  if (all) all.hidden = hideList.length === 0;
  const hidden = $("metagent-wallet-hidden");
  // Repainted only when the list changed, so a chip button keeps its focus otherwise
  if (hidden && hidden.dataset.hide !== JSON.stringify(hideList)) {
    hidden.dataset.hide = JSON.stringify(hideList);
    // A chip's × button with focus is replaced: keep the focus in the list (or on the input when it's empty)
    const active = activeElement();
    const hadFocus = !!active?.closest?.("#metagent-wallet-hidden");
    setHtml(hidden, html`${hideList.map((item) => html`
      <li class="metagent-wallet-hidden-chip">
        <span class="metagent-wallet-hidden-label">${item.label}</span>
        <button type="button" class="metagent-wallet-unhide" data-term="${item.term}" aria-label="Show ${item.label} again">${iconHtml("close", { size: 8 })}</button>
      </li>`)}`);
    hidden.hidden = !hideList.length;
    if (hadFocus) (hidden.querySelector("button") || $("metagent-wallet-hide"))?.focus();
  }
  const hideEmpty = $("metagent-wallet-hide-empty");
  if (hideEmpty) hideEmpty.checked = isEvm ? !!f.hideDust : !f.showEmpty;
  const emptyCount = $("metagent-wallet-empty-count");
  if (emptyCount) {
    if (isEvm) {
      const { dustHidden } = evmFilteredState(v);
      emptyCount.textContent = dustHidden ? `(${dustHidden})` : "";
    } else {
      const emptyHidden = !f.showEmpty && f.status === "open" ? v.summary?.emptyHidden || 0 : 0;
      emptyCount.textContent = emptyHidden ? `(${emptyHidden})` : "";
    }
  }
}

/* ── Event wiring ────────────────────────────────────────────── */

function bindHideDropdown(section, { view, current, apply }) {
  const hideBtn = $("metagent-wallet-hide-btn");
  const hidePanel = $("metagent-wallet-hide-panel");
  const hideInput = $("metagent-wallet-hide");
  const showHidePanel = (open, { focus = true } = {}) => {
    if (!hidePanel) return;
    hidePanel.hidden = !open;
    hideBtn?.setAttribute("aria-expanded", String(open));
    if (open && focus) hideInput?.focus();
  };
  hideBtn?.addEventListener("click", () => showHidePanel(hidePanel?.hidden !== false));
  hidePanel?.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    showHidePanel(false);
    hideBtn?.focus();
  });
  // A click anywhere else in the window closes it
  section.addEventListener("pointerdown", (e) => {
    const target = eventTarget(e);
    if (hidePanel && !hidePanel.hidden && !target?.closest?.(".metagent-wallet-hide-wrap")) showHidePanel(false, { focus: false });
  });

  const hideToken = (term, label) => {
    const hide = current().hide || [];
    const key = (t) => (isPublicKey(t) ? t : t.toLowerCase());
    if (hide.some((h) => key(h.term) === key(term)) || hide.length >= WALLET_LP_MAX_HIDDEN) return false;
    apply({ hide: [...hide, { term, label }] });
    return true;
  };
  const unhideToken = (term) => apply({ hide: (current().hide || []).filter((h) => h.term !== term) });
  hideInput?.addEventListener("input", () => hideInput.removeAttribute("aria-invalid"));
  hideInput?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const chainKind = view().chainKind;
    const value = tokenInput(hideInput.value, chainKind);
    if (!value) {
      if (value === null) hideInput.setAttribute("aria-invalid", "true");
      return;
    }
    const isAddr = isPublicKey(value) || isEvmAddress(value) || isV4PoolId(value);
    const label = isAddr ? truncateAddr(value) : value.toUpperCase();
    if (!hideToken(value, label) && (current().hide || []).length >= WALLET_LP_MAX_HIDDEN) {
      hideInput.setAttribute("aria-invalid", "true");
      return;
    }
    hideInput.value = "";
  });
  $("metagent-wallet-unhide-all")?.addEventListener("click", () => {
    apply({ hide: [] });
    hideInput?.focus();
  });
  $("metagent-wallet-hide-empty")?.addEventListener("change", (e) => {
    if (view().chainKind === "evm") apply({ hideDust: !!e.target.checked });
    else apply({ showEmpty: !e.target.checked });
  });
  return { hideInput, showHidePanel, hideToken, unhideToken };
}

function bindDateControls({ current, apply }) {
  const customPanel = $("metagent-wallet-custom");
  const customBtn = $("metagent-wallet-custom-btn");
  const hint = $("metagent-wallet-custom-hint");
  const fromEl = $("metagent-wallet-from");
  const toEl = $("metagent-wallet-to");
  const showCustom = (open) => {
    if (customPanel) customPanel.hidden = !open;
    customBtn?.setAttribute("aria-expanded", String(open));
  };

  for (const btn of $$(".metagent-wallet-chip[data-range]")) {
    btn.addEventListener("click", () => {
      if (btn.dataset.range === "custom") {
        const open = customPanel?.hidden !== false;
        showCustom(open);
        if (open) {
          // A starting point: the last 7 days, or the range already applied
          const f = current();
          if (fromEl && !fromEl.value) fromEl.value = walletDayText(f.range === "custom" ? f.from : isoDay(new Date(Date.now() - 7 * 86400e3)));
          if (toEl && !toEl.value) toEl.value = walletDayText(f.range === "custom" ? f.to : isoDay(new Date()));
          fromEl?.focus();
          fromEl?.select(); // typing replaces the whole date
        }
        return;
      }
      showCustom(false);
      apply({ range: btn.dataset.range, from: "", to: "" });
    });
  }

  const fail = (text, el) => {
    if (hint) hint.textContent = text;
    hint?.classList.add("is-error");
    el?.setAttribute("aria-invalid", "true");
    el?.focus();
  };
  const applyCustom = () => {
    const from = parseWalletDay(fromEl?.value);
    const to = parseWalletDay(toEl?.value);
    const today = isoDay(new Date());
    hint?.classList.remove("is-error");
    fromEl?.removeAttribute("aria-invalid");
    toEl?.removeAttribute("aria-invalid");
    if (from === null) return fail("The start date isn't a real day. Type it as DD.MM.YYYY.", fromEl);
    if (to === null) return fail("The end date isn't a real day. Type it as DD.MM.YYYY.", toEl);
    if (from && from < "1970-01-01") return fail("The start date must be 1970 or later.", fromEl);
    if (to && (to < "1970-01-01" || to > "2096-10-02")) return fail("The end date must be between 1970 and 2096.", toEl);
    if (from > today) return fail("The start date is in the future.", fromEl);
    if (!from && !to) return fail("Type a start date, an end date, or both.", fromEl);
    if (from && to && from > to) return fail("The start date is after the end date.", fromEl);
    if (hint) hint.textContent = HINT;
    showCustom(false);
    apply({ range: "custom", from, to });
    customBtn?.focus();
  };
  $("metagent-wallet-apply")?.addEventListener("click", applyCustom);
  for (const el of [fromEl, toEl]) {
    el?.addEventListener("keydown", (e) => { if (e.key === "Enter") applyCustom(); });
    // Leaving a field writes the day it was read as ("1.11" → "01.11.2026"), so a typo shows before Apply
    el?.addEventListener("blur", () => {
      const day = parseWalletDay(el.value);
      if (day) el.value = walletDayText(day);
    });
  }
  return { fromEl, toEl, showCustom };
}

function bindFrame(section, wallet, handlers) {
  clearWalletFrameTimers();
  const view = () => state.walletView || newWalletView();
  const current = () => ({ ...view().filter });
  const apply = (changes) => {
    const f = { ...current(), ...changes };
    paintControls({ ...view(), filter: f });
    handlers.onFilter(f);
  };

  // Typing in MetAgent's inputs must not trigger the page's own shortcuts ("/" search, etc.),
  // while filter buttons still let MetAgent's own global hotkeys bubble to window.
  const filters = $("metagent-wallet-filters");
  for (const type of ["keydown", "keyup", "keypress"]) {
    filters?.addEventListener(type, (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") e.stopPropagation();
    });
  }

  const token = $("metagent-wallet-token");
  const applyToken = () => {
    clearWalletFrameTimers();
    if (!section.isConnected || state.wallet !== wallet) return;
    const value = tokenInput(token?.value || "", view().chainKind);
    if (value === null) {
      token?.setAttribute("aria-invalid", "true");
      return;
    }
    token?.removeAttribute("aria-invalid");
    apply({ token: value });
  };
  token?.addEventListener("input", () => {
    if (view().chainKind === "evm") {
      applyToken();
      return;
    }
    clearWalletFrameTimers();
    activeDebounce = setTimeout(applyToken, TOKEN_DEBOUNCE_MS);
  });
  token?.addEventListener("keydown", (e) => { if (e.key === "Enter") applyToken(); });

  const { hideInput, showHidePanel, hideToken, unhideToken } = bindHideDropdown(section, { view, current, apply });
  const { fromEl, toEl, showCustom } = bindDateControls({ current, apply });

  for (const btn of $$(".metagent-wallet-seg-btn[data-status]")) {
    btn.addEventListener("click", () => apply({ status: btn.dataset.status }));
  }
  for (const btn of $$(".metagent-wallet-seg-btn[data-unit]")) {
    btn.addEventListener("click", () => handlers.onUnit(btn.dataset.unit));
  }
  for (const btn of $$(".metagent-wallet-chip[data-chain]")) {
    btn.addEventListener("click", () => handlers.onChain?.(btn.dataset.chain));
  }
  for (const btn of $$(".metagent-wallet-seg-btn[data-range-filter]")) {
    btn.addEventListener("click", () => apply({ rangeFilter: btn.dataset.rangeFilter }));
  }
  for (const btn of $$(".metagent-wallet-seg-btn[data-closed-kind]")) {
    btn.addEventListener("click", () => apply({ closedKind: btn.dataset.closedKind }));
  }
  for (const btn of $$(".metagent-wallet-seg-btn[data-kind]")) {
    btn.addEventListener("click", () => apply({ kind: btn.dataset.kind }));
  }

  // Clear (the empty result's button): resets filters beyond the tab (tab, unit and Solana's "hide empty" stay)
  const clear = () => {
    clearWalletFrameTimers();
    const isEvm = view().chainKind === "evm";
    const base = newWalletView(view().chainKind, view().chain).filter;
    const f = {
      ...base,
      status: current().status,
      showEmpty: isEvm ? false : current().showEmpty,
      hideDust: false,
    };
    if (token) token.value = "";
    token?.removeAttribute("aria-invalid");
    if (hideInput) hideInput.value = "";
    hideInput?.removeAttribute("aria-invalid");
    if (fromEl) fromEl.value = "";
    if (toEl) toEl.value = "";
    showCustom(false);
    showHidePanel(false, { focus: false });
    paintControls({ ...view(), filter: f });
    handlers.onFilter(f);
  };

  const copy = $("metagent-wallet-copy");
  copy?.addEventListener("click", () => copyText(wallet, { el: copy.querySelector(".metagent-wallet-addr-text"), show: "Copied" }));
  $("metagent-wallet-refresh")?.addEventListener("click", handlers.onRefresh);

  // List and pager are repainted, so their buttons are handled here once
  section.addEventListener("click", (e) => {
    const target = eventTarget(e);
    const pageBtn = target?.closest?.(".metagent-wallet-page");
    if (pageBtn && !pageBtn.disabled) {
      const n = Number(pageBtn.dataset.page);
      if (Number.isInteger(n) && n >= 1) handlers.onPage(n);
      return;
    }
    const rowHide = target?.closest?.(".metagent-wallet-row-hide");
    if (rowHide) {
      const hideVal = rowHide.dataset.hide || "";
      const valid = view().chainKind === "evm"
        ? (isEvmAddress(hideVal) || isV4PoolId(hideVal) || tokenInput(hideVal, "evm") != null)
        : isPublicKey(hideVal);
      if (!hideVal || !valid) return;
      const rows = [...section.querySelectorAll(".metagent-wallet-row-hide")];
      rowFocusAfterHide = Math.max(0, rows.indexOf(rowHide));
      if (!hideToken(hideVal, rowHide.dataset.label || truncateAddr(hideVal))) {
        rowFocusAfterHide = null;
      }
      return;
    }
    const unhide = target?.closest?.(".metagent-wallet-unhide");
    if (unhide) {
      unhideToken(unhide.dataset.term);
      return;
    }
    if (target?.closest?.("#metagent-wallet-retry")) handlers.onRetry();
    else if (target?.closest?.("#metagent-wallet-more")) handlers.onMore();
    else if (target?.closest?.("#metagent-wallet-clear-empty")) clear();
    else if (target?.closest?.("#metagent-wallet-scan-all")) handlers.onChain?.("all");
  });
}

/* ── Entry points ────────────────────────────────────────────── */

/**
 * Shows the wallet view for `wallet` in the widget's content area, building its frame when another
 * view (or another wallet / chain kind) is there.
 * handlers: { onFilter(filter), onUnit(unit), onChain(chain), onPage(n), onRefresh(), onRetry(), onMore() }.
 */
export function renderWalletView(wallet, handlers) {
  const content = $("metagent-content");
  if (!content) return;
  const v = state.walletView || newWalletView();
  const enabledChains = getEnabledChains();
  const evmSig = v.chainKind === "evm" ? enabledEvmSig(enabledChains) : "";
  const section = content.querySelector(".metagent-wallet");
  const needsRebuild = !section
    || section.dataset.wallet !== wallet
    || section.dataset.chainKind !== v.chainKind
    || (v.chainKind === "evm" && section.dataset.evmSig !== evmSig);

  if (needsRebuild) {
    clearWalletFrameTimers();
    setHtml(content, frameHtml(wallet, { chainKind: v.chainKind, chain: v.chain, enabledChains }));
    // The token views compare their markup with this to skip a repaint: it isn't theirs now
    content._metagentHtml = null;
    const built = content.querySelector(".metagent-wallet");
    built.dataset.wallet = wallet;
    built.dataset.chainKind = v.chainKind;
    built.dataset.evmSig = evmSig;
    const f = v.filter;
    const token = $("metagent-wallet-token");
    if (token) token.value = f.token;
    if (v.chainKind === "sol" && f.range === "custom") {
      const fromEl = $("metagent-wallet-from");
      const toEl = $("metagent-wallet-to");
      if (fromEl) fromEl.value = walletDayText(f.from);
      if (toEl) toEl.value = walletDayText(f.to);
    }
    bindFrame(built, wallet, handlers);
  }
  showLoading(false);
  paintWalletView();
}

// Just the progress line of a page that is loading (no repaint of the list)
export function paintWalletProgress() {
  const v = state.walletView;
  const el = $("metagent-wallet-progress");
  if (v && el) el.textContent = progressText(v);
}

// Repaints summary, list, notes and pager from state.walletView
export function paintWalletView() {
  const v = state.walletView;
  const list = $("metagent-wallet-list");
  if (!v || !list) return;
  const enabledChains = getEnabledChains();
  // A pager button with focus is replaced below: give focus back to the same button afterwards
  const active = activeElement();
  const pagerFocus = active?.closest?.("#metagent-wallet-pager") ? active.getAttribute("aria-label") : null;
  // The list is rebuilt below (a reload, the strategies arriving, the unit): the focus goes back to
  // the same control of the card at the same position, so it never jumps to the top
  const listFocus = !!active?.closest?.("#metagent-wallet-list");
  const cards = () => [...list.querySelectorAll(".metagent-wallet-card")];
  const focusedCard = listFocus ? cards().indexOf(active.closest?.(".metagent-wallet-card")) : -1;
  const focusedKind = active?.classList?.contains("metagent-wallet-row-hide") ? ".metagent-wallet-row-hide" : ".metagent-wallet-open";
  const reply = v.chainKind === "evm" ? v.data : v.pages[v.page];

  setHtml($("metagent-wallet-summary"), summaryHtml(v));
  list.setAttribute("aria-busy", v.loading ? "true" : "false");
  // Open cards are taller (the bin / rung chart): the list keeps room for 5 of the tab's height
  list.dataset.status = v.filter.status === "open" ? "open" : "closed";
  setHtml(list, html`${listHtml(v, enabledChains)}`);
  // Another page: when the list's top is scrolled out of view, bring the new page's first row up
  if (list.dataset.page !== String(v.page)) {
    const seen = list.dataset.page != null;
    list.dataset.page = String(v.page);
    const content = list.closest(".metagent-content");
    const above = content ? list.getBoundingClientRect().top - content.getBoundingClientRect().top - 6 : 0;
    if (seen && above < 0) content.scrollTop += above;
  }
  setHtml($("metagent-wallet-notes"), noteHtml(v));
  const pager = $("metagent-wallet-pager");
  setHtml(pager, pagerHtml(v));
  if (pagerFocus) {
    const buttons = [...pager.querySelectorAll("button")];
    const same = buttons.find((b) => b.getAttribute("aria-label") === pagerFocus && !b.disabled);
    (same || pager.querySelector("[aria-current='page']") || list.querySelector("a"))?.focus();
  } else if (listFocus && !list.contains(activeElement())) {
    const now = cards();
    const card = focusedCard >= 0 && now.length ? now[Math.min(focusedCard, now.length - 1)] : null;
    (card?.querySelector(focusedKind) || card?.querySelector("a") || list.querySelector("a, button") || list)?.focus();
  }
  // A row was hidden: once the list has reloaded, the card now in its place (or the last one) gets the
  // focus, unless the user has moved on from where the reload left it
  if (rowFocusAfterHide != null && !v.loading && reply) {
    const now = cards();
    const at = activeElement();
    const parked = !at || at === document.body || list.contains(at);
    if (parked && now.length) {
      const card = now[Math.min(rowFocusAfterHide, now.length - 1)];
      (card.querySelector(".metagent-wallet-row-hide") || card.querySelector("a"))?.focus();
    }
    rowFocusAfterHide = null;
  }
  paintControls(v);
}
