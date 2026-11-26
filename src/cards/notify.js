/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: notify card
   The Notify me / Scheduled button, its pool-type pills, the
   no-pools card and the slim missing-pool bar
   ────────────────────────────────────────────────────────────── */

import { MSG, tell, isSameMint } from "../shared/protocol.js";
import { NOTIFY_TYPE_LABELS, normalizeAlertTarget, getMissingPoolTypes, meteoraCreatePoolUrl } from "../shared/pools.js";
import { html, setHtml } from "../config.js";
import { $$ } from "../ui/shadow.js";
import { iconHtml } from "../ui/icons.js";
import { state } from "../state.js";
import { watchlist } from "../notifications/storage.js";

// Icon in front of the Notify / Scheduled label
const BUTTON_ICON = (name) => iconHtml(name, { size: 11, className: "metagent-notify-btn-icon" });

export function syncNotifyButtonState(pendingList) {
  const notifyBtn = $$(".metagent-notify-btn")[0];
  if (!notifyBtn) return;
  const targetMint = notifyBtn.getAttribute("data-mint");
  if (!targetMint) return;

  const update = (pending) => {
    const list = pending || [];
    const scheduledItem = list.find((p) =>
      p?.mint && (
        isSameMint(p.mint, targetMint) ||
        isSameMint(p.mint, state.currentTokenMint) ||
        isSameMint(p.mint, state.currentMint)
      )
    );

    const isScheduled = !!scheduledItem;
    const pillContainer = notifyBtn.closest(".metagent-notify-card") || $$(".metagent-notify-pills")[0];
    const pills = pillContainer ? [...pillContainer.querySelectorAll("button.metagent-type-pill")] : [];
    const allowed = pills.map((p) => p.getAttribute("data-type") || "all");
    const defaultType = notifyBtn.getAttribute("data-default-type") || "all";
    const currentAttr = notifyBtn.getAttribute("data-type") || defaultType;
    const unscheduledType = allowed.length
      ? (allowed.includes(currentAttr) ? currentAttr : defaultType)
      : defaultType;
    const poolType = scheduledItem ? (scheduledItem.poolType || "all") : unscheduledType;
    notifyBtn.setAttribute("data-type", poolType);
    notifyBtn.classList.toggle("is-scheduled", isScheduled);
    notifyBtn.disabled = false;

    // Synchronize selector pills in card
    for (const pill of pills) {
      const type = pill.getAttribute("data-type") || "all";
      pill.classList.toggle("active", type === poolType);
    }

    const typeLabel = NOTIFY_TYPE_LABELS[normalizeAlertTarget(poolType)];

    if (isScheduled) {
      setHtml(notifyBtn, html`
        ${BUTTON_ICON("check")}
        <span>Scheduled (${typeLabel})</span>
      `);
    } else {
      setHtml(notifyBtn, html`
        ${BUTTON_ICON("bell")}
        <span>Notify me (${typeLabel})</span>
      `);
    }
  };

  if (Array.isArray(pendingList)) {
    update(pendingList);
  } else {
    watchlist.load().then(update);
  }
}

// Alert targets the notify card offers: all three when the token has no pools,
// otherwise only the pool type it is still missing ("Both" makes no sense then).
export function notifyTargetsFor(pools) {
  const missing = getMissingPoolTypes(pools);
  return missing.length === 2 ? ["all", "dlmm", "damm"] : missing;
}

// Markup for the "Notify me" block: type buttons joined on top of the Notify button.
// targets: subset of ["all", "dlmm", "damm"]. showTypes: false leaves only the Notify button.
function notifyCardHtml(tokenMint, tokenSymbol, tokenName, targets, { showTypes = true } = {}) {
  const draft = state.notifyDraft;
  const selected = draft && isSameMint(draft.mint, tokenMint) && targets.includes(draft.type) ? draft.type : targets[0];
  return html`
    <div class="metagent-notify-card metagent-notify-card-embedded">
      ${showTypes ? html`<div class="metagent-notify-pills" role="radiogroup" aria-label="Notification pool type">
        ${targets.map((t) => html`<button type="button" class="metagent-type-pill${t === selected ? " active" : ""}" data-type="${t}">${NOTIFY_TYPE_LABELS[t]}</button>`)}
      </div>` : ""}
      <button class="metagent-action-btn metagent-notify-btn" type="button" data-mint="${tokenMint}" data-symbol="${tokenSymbol}" data-name="${tokenName}" data-type="${selected}" data-default-type="${selected}">
        ${BUTTON_ICON("bell")}
        <span>Notify me (${NOTIFY_TYPE_LABELS[selected]})</span>
      </button>
    </div>
  `;
}

function createPoolLinksHtml(types, tokenMint) {
  return types.map((t) => {
    const label = NOTIFY_TYPE_LABELS[t];
    return html`<a class="metagent-create-pool-btn" data-type="${t}" href="${meteoraCreatePoolUrl(t === "dlmm" ? "DLMM" : "DAMM v2", tokenMint)}" target="_blank" rel="noopener noreferrer">Create ${label}</a>`;
  });
}

// Card for a token without any Meteora pools: title, Notify block (all three targets) and create links
export function missingPoolCardHtml(tokenMint, tokenSymbol, tokenName) {
  const createLinks = createPoolLinksHtml(["dlmm", "damm"], tokenMint);
  return html`
    <div class="metagent-empty-card">
      <p class="metagent-empty-title">No Meteora pools yet</p>
      ${notifyCardHtml(tokenMint, tokenSymbol, tokenName, ["all", "dlmm", "damm"])}
      <div class="metagent-create-pool-links">${createLinks}</div>
    </div>
  `;
}

// Slim bar pinned to the bottom of the pool list for the one pool type the token is missing:
// [Notify me (DLMM)] [Create DLMM], visible without scrolling past the pool cards
export function missingPoolBarHtml(tokenMint, tokenSymbol, tokenName, missingType) {
  return html`
    <div class="metagent-missing-pool-bar" data-patch-key="missing-bar">
      ${notifyCardHtml(tokenMint, tokenSymbol, tokenName, [missingType], { showTypes: false })}
      ${createPoolLinksHtml([missingType], tokenMint)}
    </div>
  `;
}

// Wires the notify card inside `container` (pills and toggleable Notify / Scheduled button)
export function bindNotifyCard(container, tokenMint, tokenSymbol, tokenName) {
  const notifyBtn = container.querySelector(".metagent-notify-btn");
  const pillButtons = container.querySelectorAll("button.metagent-type-pill");
  // A notify card kept from the previous render is already wired and synced
  if (!notifyBtn || notifyBtn._metagentBound) return;
  notifyBtn._metagentBound = true;

  // Initial sync against storage
  syncNotifyButtonState();

  // Backfill symbol/name in storage if missing
  watchlist.fillMeta(tokenMint, { symbol: tokenSymbol, name: tokenName });

  // Pill click listeners (switch between Both, DLMM, and DAMM v2)
  pillButtons.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const selectedType = btn.getAttribute("data-type") || "all";
      pillButtons.forEach((b) => b.classList.toggle("active", b === btn));
      notifyBtn.setAttribute("data-type", selectedType);
      // Remember the choice so the 1.5s auto-refresh doesn't reset it
      state.notifyDraft = { mint: tokenMint, type: selectedType };

      // If this token is already scheduled, its alert switches to the new type
      watchlist.setTarget(tokenMint, selectedType).then((list) => list && syncNotifyButtonState(list));
    });
  });

  // Notify / Scheduled toggle button listener (click once to schedule, click again to cancel)
  notifyBtn.addEventListener("click", () => {
    const targetMint = notifyBtn.getAttribute("data-mint") || tokenMint;
    const targetSymbol = notifyBtn.getAttribute("data-symbol") || state.currentTokenSymbol || "";
    const targetName = notifyBtn.getAttribute("data-name") || state.currentTokenName || "";
    const targetType = notifyBtn.getAttribute("data-type") || "all";
    if (!targetMint) return;

    // Click once to schedule, again to cancel
    watchlist.toggle({
      mint: targetMint, symbol: targetSymbol, name: targetName, poolType: targetType, tabId: state.tabId,
    }).then((result) => {
      if (!result) return;
      syncNotifyButtonState(result.list);
      if (result.added) tell({ type: MSG.CHECK_NOW });
    });
  });
}
