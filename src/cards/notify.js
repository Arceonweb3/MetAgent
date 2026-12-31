// No-pools card (alert bell + create link per pool type) & slim missing-pool bar
import { MSG, POOL_TYPE_BY_KEY, tell, isSameMint } from "../shared/protocol.js";
import { NOTIFY_TYPE_LABELS, normalizeAlertTarget, meteoraCreatePoolUrl } from "../shared/pools.js";
import { html, setHtml } from "../config.js";
import { $$ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { state } from "../state.js";
import { watchlist } from "../notifications/storage.js";

const PRO_HINT = "Private beta: only whitelisted wallets see DLMM Pro on Meteora's Create page. Choose it there and your token is filled in.";

const buttonIcon = (name) => iconHtml(name, { size: 11, className: "metagent-notify-btn-icon" });
const barLabelHtml = (type, scheduled) => html`${buttonIcon(scheduled ? "check" : "bell")}<span>${scheduled ? "Scheduled" : "Notify me"} (${NOTIFY_TYPE_LABELS[type]})</span>`;
const anyLabelHtml = (watching) => html`${buttonIcon(watching ? "check" : "bell")}<span>${watching ? "Watching for any pool" : "Notify me about any pool"}</span>`;

/** The bar's button shows the token's saved alert, whatever its type. */
function syncBar(btn, scheduled) {
  const type = normalizeAlertTarget(scheduled ? scheduled.poolType : btn.getAttribute("data-default-type"));
  btn.setAttribute("data-type", type);
  btn.classList.toggle("is-scheduled", !!scheduled);
  setHtml(btn, barLabelHtml(type, !!scheduled));
}

/** A token has one alert, so at most one bell on the card is on. */
function syncBells(bells, scheduled) {
  const active = scheduled ? normalizeAlertTarget(scheduled.poolType) : null;
  for (const bell of bells) {
    const type = bell.getAttribute("data-type"), on = type === active;
    bell.classList.toggle("is-scheduled", on);
    bell.setAttribute("aria-pressed", String(on));
    bell.title = on ? "Alert is on. Click to turn it off." : `Notify me about ${type === "all" ? "any" : `a ${NOTIFY_TYPE_LABELS[type]}`} pool`;
    setHtml(bell, type === "all" ? anyLabelHtml(on) : buttonIcon(on ? "check" : "bell"));
  }
}

export function syncNotifyButtonState(pendingList) {
  const buttons = $$(".metagent-notify-btn"), targetMint = buttons[0]?.getAttribute("data-mint");
  if (!targetMint) return;
  const update = (pending) => {
    const scheduled = (pending || []).find((p) => p?.mint &&
      (isSameMint(p.mint, targetMint) || isSameMint(p.mint, state.currentTokenMint) || isSameMint(p.mint, state.currentMint)));
    if (buttons[0].hasAttribute("data-default-type")) syncBar(buttons[0], scheduled);
    else syncBells(buttons, scheduled);
  };
  if (Array.isArray(pendingList)) update(pendingList);
  else watchlist.load().then(update);
}

function poolRowHtml(type, tokenMint) {
  const name = POOL_TYPE_BY_KEY[type], isPro = type === "dlmmPro", hint = isPro ? html` title="${PRO_HINT}"` : "";
  return html`
    <li class="metagent-pool-row" data-type="${type}">
      <span class="metagent-pool-row-name">${name}</span>
      ${isPro ? html`<span class="metagent-pool-row-note"${hint}>Private beta</span>` : ""}
      <button type="button" class="metagent-notify-btn metagent-pool-row-bell" data-mint="${tokenMint}" data-type="${type}" aria-pressed="false" aria-label="Notify me about a ${name} pool">${buttonIcon("bell")}</button>
      <a class="metagent-create-pool-btn" data-type="${type}" href="${meteoraCreatePoolUrl(name, tokenMint)}" target="_blank" rel="noopener noreferrer" aria-label="Create ${name} pool"${hint}>Create${iconHtml("arrowUpRight", { size: 7 })}</a>
    </li>`;
}

export const missingPoolCardHtml = (tokenMint) => html`
  <div class="metagent-empty-card">
    <p class="metagent-empty-title">No Meteora pools yet</p>
    <ul class="metagent-pool-rows">${Object.keys(POOL_TYPE_BY_KEY).map((type) => poolRowHtml(type, tokenMint))}</ul>
    <button type="button" class="metagent-notify-btn" data-mint="${tokenMint}" data-type="all" aria-pressed="false">${anyLabelHtml(false)}</button>
  </div>
`;

export const missingPoolBarHtml = (tokenMint, missingType) => html`
  <div class="metagent-missing-pool-bar" data-patch-key="missing-bar">
    <button type="button" class="metagent-notify-btn" data-mint="${tokenMint}" data-type="${missingType}" data-default-type="${missingType}">${barLabelHtml(missingType, false)}</button>
    <a class="metagent-create-pool-btn" data-type="${missingType}" href="${meteoraCreatePoolUrl(POOL_TYPE_BY_KEY[missingType], tokenMint)}" target="_blank" rel="noopener noreferrer">Create ${POOL_TYPE_BY_KEY[missingType]}</a>
  </div>
`;

export function bindNotifyButtons(container, tokenMint, tokenSymbol, tokenName) {
  const buttons = [...container.querySelectorAll(".metagent-notify-btn")];
  if (!buttons.length || buttons[0]._metagentBound) return;
  buttons[0]._metagentBound = true;
  syncNotifyButtonState();
  watchlist.fillMeta(tokenMint, { symbol: tokenSymbol, name: tokenName });

  let busy = false;
  const isOn = (btn) => btn.classList.contains("is-scheduled");
  async function press(btn) {
    const poolType = btn.getAttribute("data-type") || "all";
    // Another bell is on: move the token's alert to this one
    if (!isOn(btn) && buttons.some(isOn)) {
      const list = await watchlist.setTarget(tokenMint, poolType);
      if (list) syncNotifyButtonState(list);
      return;
    }
    const result = await watchlist.toggle({
      mint: tokenMint, symbol: tokenSymbol || state.currentTokenSymbol || "", name: tokenName || state.currentTokenName || "", poolType, tabId: state.tabId,
    });
    if (!result) return;
    syncNotifyButtonState(result.list);
    if (result.added) tell({ type: MSG.CHECK_NOW });
  }
  for (const btn of buttons) btn.addEventListener("click", () => {
    if (busy) return;
    busy = true;
    press(btn).finally(() => { busy = false; });
  });
}
