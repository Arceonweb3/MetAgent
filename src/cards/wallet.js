import { WALLET_LP_MAX_HIDDEN } from "../shared/protocol.js";
import { isPublicKey } from "../shared/solana.js";
import { html, setHtml } from "../config.js";
import { truncateAddr } from "../formatters.js";
import { $, $$, activeElement, eventTarget } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { copyText } from "../ui/helpers.js";
import { state, newWalletView } from "../state.js";
import { showLoading } from "../widget/controls.js";
import {
  HINT, formatDuration, isoDay, parseWalletDay, walletDayText,
  shortDay, tokenInput, walletPageNumbers,
} from "./wallet/format.js";
import { walletBinBars } from "./wallet/bins.js";
import { frameHtml, summaryHtml, listHtml, noteHtml, pagerHtml, progressText } from "./wallet/render.js";

export { formatDuration, parseWalletDay, walletDayText, walletBinBars, walletPageNumbers };

/** @type {number | null} */
let rowFocusAfterHide = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let activeDebounce = null;
const TOKEN_DEBOUNCE_MS = 400;

export function clearWalletFrameTimers() {
  if (activeDebounce != null) clearTimeout(activeDebounce);
  activeDebounce = null;
}

const setHidden = (id, hidden) => { const el = $(id); if (el) el.hidden = hidden; };

function paintControls(v) {
  const f = v.filter;
  for (const btn of $$(".metagent-wallet-seg-btn[data-status]")) btn.setAttribute("aria-pressed", String(btn.dataset.status === f.status));
  for (const btn of $$(".metagent-wallet-seg-btn[data-unit]")) btn.setAttribute("aria-pressed", String(btn.dataset.unit === v.unit));
  for (const btn of $$(".metagent-wallet-chip")) btn.setAttribute("aria-pressed", String(btn.dataset.range === f.range));
  const label = $("metagent-wallet-custom-label");
  if (label) {
    label.textContent = f.range !== "custom" ? "Dates"
      : f.from && f.to ? `${shortDay(f.from)} – ${shortDay(f.to)}`
        : f.from ? `From ${shortDay(f.from)}` : f.to ? `Until ${shortDay(f.to)}` : "Dates";
  }
  const hideList = f.hide || [];
  const count = $("metagent-wallet-hide-count");
  if (count) count.textContent = `Hidden · ${hideList.length}`;
  $("metagent-wallet-hide-btn")?.classList.toggle("is-active", hideList.length > 0);
  setHidden("metagent-wallet-hidden-empty", hideList.length > 0);
  setHidden("metagent-wallet-unhide-all", hideList.length === 0);
  const hidden = $("metagent-wallet-hidden");
  if (hidden && hidden.dataset.hide !== JSON.stringify(hideList)) {
    hidden.dataset.hide = JSON.stringify(hideList);
    const hadFocus = !!activeElement()?.closest?.("#metagent-wallet-hidden");
    setHtml(hidden, html`${hideList.map((h) => html`
      <li class="metagent-wallet-hidden-chip">
        <span class="metagent-wallet-hidden-label">${h.label}</span>
        <button type="button" class="metagent-wallet-unhide" data-term="${h.term}" aria-label="Show ${h.label} again">${iconHtml("close", { size: 8 })}</button>
      </li>`)}`);
    hidden.hidden = !hideList.length;
    if (hadFocus) (hidden.querySelector("button") || $("metagent-wallet-hide"))?.focus();
  }
  const hideEmpty = $("metagent-wallet-hide-empty");
  if (hideEmpty) hideEmpty.checked = !f.showEmpty;
  const emptyCount = $("metagent-wallet-empty-count");
  const emptyHidden = !f.showEmpty && f.status === "open" ? v.summary?.emptyHidden || 0 : 0;
  if (emptyCount) emptyCount.textContent = emptyHidden ? `(${emptyHidden})` : "";
}

function bindHideDropdown(section, { current, apply }) {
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
  section.addEventListener("pointerdown", (e) => {
    if (hidePanel && !hidePanel.hidden && !eventTarget(e)?.closest?.(".metagent-wallet-hide-wrap")) showHidePanel(false, { focus: false });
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
    const value = tokenInput(hideInput.value);
    if (!value) {
      if (value === null) hideInput.setAttribute("aria-invalid", "true");
      return;
    }
    const label = isPublicKey(value) ? truncateAddr(value) : value.toUpperCase();
    if (!hideToken(value, label) && (current().hide || []).length >= WALLET_LP_MAX_HIDDEN) {
      hideInput.setAttribute("aria-invalid", "true");
      return;
    }
    hideInput.value = "";
  });
  $("metagent-wallet-unhide-all")?.addEventListener("click", () => { apply({ hide: [] }); hideInput?.focus(); });
  $("metagent-wallet-hide-empty")?.addEventListener("change", (e) => apply({ showEmpty: !e.target.checked }));
  return { hideInput, showHidePanel, hideToken, unhideToken };
}

function bindDateControls({ current, apply }) {
  const customPanel = $("metagent-wallet-custom"), customBtn = $("metagent-wallet-custom-btn");
  const hint = $("metagent-wallet-custom-hint"), fromEl = $("metagent-wallet-from"), toEl = $("metagent-wallet-to");
  const showCustom = (open) => {
    if (customPanel) customPanel.hidden = !open;
    customBtn?.setAttribute("aria-expanded", String(open));
  };
  for (const btn of $$(".metagent-wallet-chip")) {
    btn.addEventListener("click", () => {
      if (btn.dataset.range === "custom") {
        const open = customPanel?.hidden !== false;
        showCustom(open);
        if (open) {
          const f = current();
          if (fromEl && !fromEl.value) fromEl.value = walletDayText(f.range === "custom" ? f.from : isoDay(new Date(Date.now() - 7 * 86400e3)));
          if (toEl && !toEl.value) toEl.value = walletDayText(f.range === "custom" ? f.to : isoDay(new Date()));
          fromEl?.focus();
          fromEl?.select();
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
    const from = parseWalletDay(fromEl?.value), to = parseWalletDay(toEl?.value), today = isoDay(new Date());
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
    el?.addEventListener("blur", () => { const day = parseWalletDay(el.value); if (day) el.value = walletDayText(day); });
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
  const filters = $("metagent-wallet-filters");
  for (const type of ["keydown", "keyup", "keypress"]) {
    filters?.addEventListener(type, (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target?.tagName)) e.stopPropagation();
    });
  }
  const token = $("metagent-wallet-token");
  const applyToken = () => {
    clearWalletFrameTimers();
    if (!section.isConnected || state.wallet !== wallet) return;
    const value = tokenInput(token?.value || "");
    if (value === null) { token?.setAttribute("aria-invalid", "true"); return; }
    token?.removeAttribute("aria-invalid");
    apply({ token: value });
  };
  token?.addEventListener("input", () => { clearWalletFrameTimers(); activeDebounce = setTimeout(applyToken, TOKEN_DEBOUNCE_MS); });
  token?.addEventListener("keydown", (e) => { if (e.key === "Enter") applyToken(); });

  const { hideInput, showHidePanel, hideToken, unhideToken } = bindHideDropdown(section, { current, apply });
  const { fromEl, toEl, showCustom } = bindDateControls({ current, apply });
  for (const btn of $$(".metagent-wallet-seg-btn[data-status]")) btn.addEventListener("click", () => apply({ status: btn.dataset.status }));
  for (const btn of $$(".metagent-wallet-seg-btn[data-unit]")) btn.addEventListener("click", () => handlers.onUnit(btn.dataset.unit));

  const clear = () => {
    clearWalletFrameTimers();
    const f = { ...newWalletView().filter, status: current().status, showEmpty: current().showEmpty };
    for (const el of [token, hideInput, fromEl, toEl]) { if (el) el.value = ""; el?.removeAttribute("aria-invalid"); }
    showCustom(false);
    showHidePanel(false, { focus: false });
    paintControls({ ...view(), filter: f });
    handlers.onFilter(f);
  };

  const copy = $("metagent-wallet-copy");
  copy?.addEventListener("click", () => copyText(wallet, { el: copy.querySelector(".metagent-wallet-addr-text"), show: "Copied" }));
  $("metagent-wallet-refresh")?.addEventListener("click", handlers.onRefresh);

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
      if (!isPublicKey(rowHide.dataset.hide)) return;
      rowFocusAfterHide = Math.max(0, [...section.querySelectorAll(".metagent-wallet-row-hide")].indexOf(rowHide));
      if (!hideToken(rowHide.dataset.hide, rowHide.dataset.label || truncateAddr(rowHide.dataset.hide))) rowFocusAfterHide = null;
      return;
    }
    const unhide = target?.closest?.(".metagent-wallet-unhide");
    if (unhide) { unhideToken(unhide.dataset.term); return; }
    if (target?.closest?.("#metagent-wallet-retry")) handlers.onRetry();
    else if (target?.closest?.("#metagent-wallet-more")) handlers.onMore();
    else if (target?.closest?.("#metagent-wallet-clear-empty")) clear();
  });
}

export function renderWalletView(wallet, handlers) {
  const content = $("metagent-content");
  if (!content) return;
  const section = content.querySelector(".metagent-wallet");
  if (!section || section.dataset.wallet !== wallet) {
    clearWalletFrameTimers();
    setHtml(content, frameHtml(wallet));
    content._metagentHtml = null;
    const built = content.querySelector(".metagent-wallet");
    built.dataset.wallet = wallet;
    const f = state.walletView?.filter || newWalletView().filter;
    const token = $("metagent-wallet-token");
    if (token) token.value = f.token;
    if (f.range === "custom") {
      $("metagent-wallet-from").value = walletDayText(f.from);
      $("metagent-wallet-to").value = walletDayText(f.to);
    }
    bindFrame(built, wallet, handlers);
  }
  showLoading(false);
  paintWalletView();
}

export function paintWalletSummary() {
  const v = state.walletView;
  if (!v) return;
  const summary = $("metagent-wallet-summary"), notes = $("metagent-wallet-notes");
  if (summary) setHtml(summary, summaryHtml(v.summary, v.filter, v.unit, v.summaryStopped));
  if (notes) setHtml(notes, noteHtml(v));
}

export function paintWalletProgress() {
  const v = state.walletView, el = $("metagent-wallet-progress");
  if (v && el) el.textContent = progressText(v);
}

export function paintWalletView() {
  const v = state.walletView, list = $("metagent-wallet-list");
  if (!v || !list) return;
  const active = activeElement();
  const pagerFocus = active?.closest?.("#metagent-wallet-pager") ? active.getAttribute("aria-label") : null;
  const listFocus = !!active?.closest?.("#metagent-wallet-list");
  const cards = () => [...list.querySelectorAll(".metagent-wallet-card")];
  const focusedCard = listFocus ? cards().indexOf(active.closest?.(".metagent-wallet-card")) : -1;
  const focusedKind = active?.classList?.contains("metagent-wallet-row-hide") ? ".metagent-wallet-row-hide" : ".metagent-wallet-open";
  const reply = v.pages[v.page];

  setHtml($("metagent-wallet-summary"), summaryHtml(v.summary, v.filter, v.unit, v.summaryStopped));
  list.setAttribute("aria-busy", v.loading ? "true" : "false");
  list.dataset.status = v.filter.status === "open" ? "open" : "closed";
  setHtml(list, html`${listHtml(v)}`);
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
    const same = [...pager.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === pagerFocus && !b.disabled);
    (same || pager.querySelector("[aria-current='page']") || list.querySelector("a"))?.focus();
  } else if (listFocus && !list.contains(activeElement())) {
    const now = cards();
    const card = focusedCard >= 0 && now.length ? now[Math.min(focusedCard, now.length - 1)] : null;
    (card?.querySelector(focusedKind) || card?.querySelector("a") || list.querySelector("a, button") || list)?.focus();
  }
  if (rowFocusAfterHide != null && !v.loading && reply) {
    const now = cards(), at = activeElement();
    if ((!at || at === document.body || list.contains(at)) && now.length) {
      const card = now[Math.min(rowFocusAfterHide, now.length - 1)];
      (card.querySelector(".metagent-wallet-row-hide") || card.querySelector("a"))?.focus();
    }
    rowFocusAfterHide = null;
  }
  paintControls(v);
}
