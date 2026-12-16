// Notify me / Scheduled alert button, type pills, no-pools card & slim missing-pool bar
import { MSG, tell, isSameMint } from "../shared/protocol.js";
import { NOTIFY_TYPE_LABELS, normalizeAlertTarget, getMissingPoolTypes, meteoraCreatePoolUrl } from "../shared/pools.js";
import { html, setHtml } from "../config.js";
import { $$ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { state } from "../state.js";
import { watchlist } from "../notifications/storage.js";

const BUTTON_ICON = (name) => iconHtml(name, { size: 11, className: "metagent-notify-btn-icon" });

export function syncNotifyButtonState(pendingList) {
  const notifyBtn = $$(".metagent-notify-btn")[0];
  if (!notifyBtn) return;
  const targetMint = notifyBtn.getAttribute("data-mint");
  if (!targetMint) return;

  const update = (pending) => {
    const scheduled = (pending || []).find((p) => p?.mint &&
      (isSameMint(p.mint, targetMint) || isSameMint(p.mint, state.currentTokenMint) || isSameMint(p.mint, state.currentMint)));
    const isScheduled = !!scheduled;
    const pillContainer = notifyBtn.closest(".metagent-notify-card") || $$(".metagent-notify-pills")[0];
    const pills = pillContainer ? [...pillContainer.querySelectorAll("button.metagent-type-pill")] : [];
    const defaultType = notifyBtn.getAttribute("data-default-type") || "all";
    const allowed = pills.length ? pills.map((p) => p.getAttribute("data-type") || "all") : [defaultType];
    const currentAttr = notifyBtn.getAttribute("data-type") || defaultType;
    const poolType = scheduled ? (scheduled.poolType || "all") : (!allowed.includes(currentAttr) ? defaultType : currentAttr);

    notifyBtn.setAttribute("data-type", poolType);
    notifyBtn.classList.toggle("is-scheduled", isScheduled);
    notifyBtn.disabled = false;
    for (const pill of pills) {
      const active = (pill.getAttribute("data-type") || "all") === poolType;
      pill.classList.toggle("active", active);
      pill.setAttribute("aria-checked", String(active));
    }
    const label = NOTIFY_TYPE_LABELS[normalizeAlertTarget(poolType)];
    setHtml(notifyBtn, html`${BUTTON_ICON(isScheduled ? "check" : "bell")}<span>${isScheduled ? "Scheduled" : "Notify me"} (${label})</span>`);
  };

  if (Array.isArray(pendingList)) update(pendingList);
  else watchlist.load().then(update);
}

export function notifyTargetsFor(pools) {
  const missing = getMissingPoolTypes(pools);
  return missing.length === 2 ? ["all", "dlmm", "damm"] : missing;
}

function notifyCardHtml(tokenMint, tokenSymbol, tokenName, targets, { showTypes = true } = {}) {
  const draft = state.notifyDraft;
  const selected = draft && isSameMint(draft.mint, tokenMint) && targets.includes(draft.type) ? draft.type : targets[0];
  return html`
    <div class="metagent-notify-card metagent-notify-card-embedded">
      ${showTypes ? html`<div class="metagent-notify-pills" role="radiogroup" aria-label="Notification pool type">
        ${targets.map((t) => html`<button type="button" role="radio" aria-checked="${t === selected ? "true" : "false"}" class="metagent-type-pill${t === selected ? " active" : ""}" data-type="${t}">${NOTIFY_TYPE_LABELS[t]}</button>`)}
      </div>` : ""}
      <button class="metagent-action-btn metagent-notify-btn" type="button" data-mint="${tokenMint}" data-symbol="${tokenSymbol}" data-name="${tokenName}" data-type="${selected}" data-default-type="${selected}">
        ${BUTTON_ICON("bell")}<span>Notify me (${NOTIFY_TYPE_LABELS[selected]})</span>
      </button>
    </div>
  `;
}

const createPoolLinksHtml = (types, tokenMint) => types.map((t) => html`
  <a class="metagent-create-pool-btn" data-type="${t}" href="${meteoraCreatePoolUrl(t === "dlmm" ? "DLMM" : "DAMM v2", tokenMint)}" target="_blank" rel="noopener noreferrer">Create ${NOTIFY_TYPE_LABELS[t]}</a>
`);

export const missingPoolCardHtml = (tokenMint, tokenSymbol, tokenName) => html`
  <div class="metagent-empty-card">
    <p class="metagent-empty-title">No Meteora pools yet</p>
    ${notifyCardHtml(tokenMint, tokenSymbol, tokenName, ["all", "dlmm", "damm"])}
    <div class="metagent-create-pool-links">${createPoolLinksHtml(["dlmm", "damm"], tokenMint)}</div>
  </div>
`;

export const missingPoolBarHtml = (tokenMint, tokenSymbol, tokenName, missingType) => html`
  <div class="metagent-missing-pool-bar" data-patch-key="missing-bar">
    ${notifyCardHtml(tokenMint, tokenSymbol, tokenName, [missingType], { showTypes: false })}
    ${createPoolLinksHtml([missingType], tokenMint)}
  </div>
`;

export function bindNotifyCard(container, tokenMint, tokenSymbol, tokenName) {
  const notifyBtn = container.querySelector(".metagent-notify-btn");
  const pills = container.querySelectorAll("button.metagent-type-pill");
  if (!notifyBtn || notifyBtn._metagentBound) return;
  notifyBtn._metagentBound = true;
  syncNotifyButtonState();
  watchlist.fillMeta(tokenMint, { symbol: tokenSymbol, name: tokenName });

  pills.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const selectedType = btn.getAttribute("data-type") || "all";
      pills.forEach((b) => { b.classList.toggle("active", b === btn); b.setAttribute("aria-checked", String(b === btn)); });
      notifyBtn.setAttribute("data-type", selectedType);
      state.notifyDraft = { mint: tokenMint, type: selectedType };
      if (!notifyBtn.classList.contains("is-scheduled")) {
        setHtml(notifyBtn, html`${BUTTON_ICON("bell")}<span>Notify me (${NOTIFY_TYPE_LABELS[normalizeAlertTarget(selectedType)]})</span>`);
      }
      watchlist.setTarget(tokenMint, selectedType).then((list) => list && syncNotifyButtonState(list));
    });
  });

  notifyBtn.addEventListener("click", () => {
    if (notifyBtn.disabled) return;
    const targetMint = notifyBtn.getAttribute("data-mint") || tokenMint;
    if (!targetMint) return;
    notifyBtn.disabled = true;
    watchlist.toggle({
      mint: targetMint,
      symbol: notifyBtn.getAttribute("data-symbol") || state.currentTokenSymbol || "",
      name: notifyBtn.getAttribute("data-name") || state.currentTokenName || "",
      poolType: notifyBtn.getAttribute("data-type") || "all",
      tabId: state.tabId,
    }).then((result) => {
      if (!result) return;
      syncNotifyButtonState(result.list);
      if (result.added) tell({ type: MSG.CHECK_NOW });
    }).finally(() => { notifyBtn.disabled = false; });
  });
}
