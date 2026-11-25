/* ──────────────────────────────────────────────────────────────
   MetAgent — Pool cards: notify card
   The Notify me / Scheduled button, venue-aware pool-type pills
   (DLMM/DAMM v2 on Meteora, Uni V4/V3 on Delta), the no-pools
   card and the slim missing-pool bar.
   ────────────────────────────────────────────────────────────── */

import { MSG, tell, isSameTokenEntry } from "../shared/protocol.js";
import { getChain, meteoraCreatePoolUrl, deltaCreatePoolUrl, deltaPoolUrl } from "../shared/chains.js";
import { NOTIFY_TYPE_LABELS, normalizeAlertTarget, getMissingPoolTypes } from "../shared/pools.js";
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
  const targetAddr = notifyBtn.getAttribute("data-addr") || notifyBtn.getAttribute("data-mint");
  const targetChain = notifyBtn.getAttribute("data-chain") || state.currentChain || "solana";
  if (!targetAddr) return;

  const update = (pending) => {
    const list = pending || [];
    const scheduledItem = list.find((p) =>
      (p?.address || p?.mint) && (
        isSameTokenEntry(p, targetAddr, targetChain) ||
        isSameTokenEntry(p, state.currentTokenAddr, targetChain) ||
        isSameTokenEntry(p, state.currentAddr, targetChain)
      )
    );

    const isScheduled = !!scheduledItem;
    const poolType = scheduledItem ? (scheduledItem.poolType || "all") : (notifyBtn.getAttribute("data-type") || "all");
    notifyBtn.setAttribute("data-type", poolType);
    notifyBtn.classList.toggle("is-scheduled", isScheduled);
    notifyBtn.disabled = false;

    // Synchronize selector pills in card
    const pillContainer = notifyBtn.closest(".metagent-notify-card") || $$(".metagent-notify-pills")[0];
    if (pillContainer) {
      pillContainer.querySelectorAll("button.metagent-type-pill").forEach((pill) => {
        const type = pill.getAttribute("data-type") || "all";
        pill.classList.toggle("active", type === poolType);
      });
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
export function notifyTargetsFor(pools, chain = state.currentChain || "solana") {
  const missing = getMissingPoolTypes(pools, chain);
  const isDelta = getChain(chain)?.venue === "delta";
  return missing.length === 2 ? (isDelta ? ["all", "v4", "v3"] : ["all", "dlmm", "damm"]) : missing;
}

// Markup for the "Notify me" block: type buttons joined on top of the Notify button.
// targets: subset of ["all", "dlmm", "damm"] or ["all", "v4", "v3"]. showTypes: false leaves only the Notify button.
function notifyCardHtml(chain, tokenAddr, tokenSymbol, tokenName, targets, { showTypes = true } = {}) {
  const isDelta = getChain(chain)?.venue === "delta";
  const draft = state.notifyDraft;
  const selected = draft && isSameTokenEntry(draft, tokenAddr, chain) && targets.includes(draft.type)
    ? draft.type
    : targets[0];
  return html`
    <div class="metagent-notify-card metagent-notify-card-embedded">
      ${showTypes ? html`<div class="metagent-notify-pills" role="radiogroup" aria-label="${isDelta ? "Notification pool version" : "Notification pool type"}">
        ${targets.map((t) => html`<button type="button" class="metagent-type-pill${t === selected ? " active" : ""}" data-type="${t}">${NOTIFY_TYPE_LABELS[t]}</button>`)}
      </div>` : ""}
      <button class="metagent-action-btn metagent-notify-btn" type="button" data-chain="${chain}" data-addr="${tokenAddr}" data-mint="${tokenAddr}" data-symbol="${tokenSymbol}" data-name="${tokenName}" data-type="${selected}">
        ${BUTTON_ICON("bell")}
        <span>Notify me (${NOTIFY_TYPE_LABELS[selected]})</span>
      </button>
    </div>
  `;
}

function createMeteoraPoolLinksHtml(types, tokenAddr) {
  return types.map((t) => {
    const label = NOTIFY_TYPE_LABELS[t];
    return html`<a class="metagent-create-pool-btn" data-type="${t}" href="${meteoraCreatePoolUrl(t === "dlmm" ? "DLMM" : "DAMM v2", tokenAddr)}" target="_blank" rel="noopener noreferrer">Create ${label}</a>`;
  });
}

// Card for a token without any pools on its venue: title, Notify block and create/open links
export function missingPoolCardHtml(chain, tokenAddr, tokenSymbol, tokenName) {
  const isDelta = getChain(chain)?.venue === "delta";
  if (isDelta) {
    return html`
      <div class="metagent-empty-card">
        <p class="metagent-empty-title">No Delta pools yet</p>
        ${notifyCardHtml(chain, tokenAddr, tokenSymbol, tokenName, ["all", "v4", "v3"])}
        <div class="metagent-create-pool-links">
          <a class="metagent-create-pool-btn" data-type="v4" href="${deltaCreatePoolUrl(chain, tokenAddr)}" target="_blank" rel="noopener noreferrer">Create V4 Pool</a>
          <a class="metagent-create-pool-btn" data-type="open" href="${deltaPoolUrl(chain, tokenAddr)}" target="_blank" rel="noopener noreferrer">Open on Delta</a>
        </div>
      </div>
    `;
  }
  const createLinks = createMeteoraPoolLinksHtml(["dlmm", "damm"], tokenAddr);
  return html`
    <div class="metagent-empty-card">
      <p class="metagent-empty-title">No Meteora pools yet</p>
      ${notifyCardHtml(chain, tokenAddr, tokenSymbol, tokenName, ["all", "dlmm", "damm"])}
      <div class="metagent-create-pool-links">${createLinks}</div>
    </div>
  `;
}

// Slim bar pinned to the bottom of the pool list for the one pool type the token is missing:
// [Notify me (...)] [Create ...], visible without scrolling past the pool cards
export function missingPoolBarHtml(chain, tokenAddr, tokenSymbol, tokenName, missingType) {
  const isDelta = getChain(chain)?.venue === "delta";
  const actionLink = isDelta
    ? (missingType === "v4"
      ? html`<a class="metagent-create-pool-btn" data-type="v4" href="${deltaCreatePoolUrl(chain, tokenAddr)}" target="_blank" rel="noopener noreferrer">Create V4</a>`
      : html`<a class="metagent-create-pool-btn" data-type="open" href="${deltaPoolUrl(chain, tokenAddr)}" target="_blank" rel="noopener noreferrer">Open Delta</a>`)
    : createMeteoraPoolLinksHtml([missingType], tokenAddr);
  return html`
    <div class="metagent-missing-pool-bar">
      ${notifyCardHtml(chain, tokenAddr, tokenSymbol, tokenName, [missingType], { showTypes: false })}
      ${actionLink}
    </div>
  `;
}

// Wires the notify card inside `container` (pills and toggleable Notify / Scheduled button)
export function bindNotifyCard(container, chain, tokenAddr, tokenSymbol, tokenName) {
  const notifyBtn = container.querySelector(".metagent-notify-btn");
  const pillButtons = container.querySelectorAll("button.metagent-type-pill");
  // A notify card kept from the previous render is already wired and synced
  if (!notifyBtn || notifyBtn._metagentBound) return;
  notifyBtn._metagentBound = true;

  // Initial sync against storage
  syncNotifyButtonState();

  // Backfill symbol/name in storage if missing
  watchlist.fillMeta(tokenAddr, { symbol: tokenSymbol, name: tokenName });

  // Pill click listeners (switch between Both, DLMM/DAMM v2 or Uni V4/V3)
  pillButtons.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const selectedType = btn.getAttribute("data-type") || "all";
      pillButtons.forEach((b) => b.classList.toggle("active", b === btn));
      notifyBtn.setAttribute("data-type", selectedType);
      // Remember the choice so the 1.5s auto-refresh doesn't reset it
      state.notifyDraft = { chain, address: tokenAddr, type: selectedType };

      // If this token is already scheduled, its alert switches to the new type
      watchlist.setTarget(tokenAddr, selectedType).then((list) => list && syncNotifyButtonState(list));
    });
  });

  // Notify / Scheduled toggle button listener (click once to schedule, click again to cancel)
  notifyBtn.addEventListener("click", () => {
    const targetAddr = notifyBtn.getAttribute("data-addr") || notifyBtn.getAttribute("data-mint") || tokenAddr;
    const targetChain = notifyBtn.getAttribute("data-chain") || chain || state.currentChain || "solana";
    const targetSymbol = notifyBtn.getAttribute("data-symbol") || state.currentTokenSymbol || "";
    const targetName = notifyBtn.getAttribute("data-name") || state.currentTokenName || "";
    const targetType = notifyBtn.getAttribute("data-type") || "all";
    if (!targetAddr) return;

    // Click once to schedule, again to cancel
    watchlist.toggle({
      mint: targetAddr,
      chain: targetChain,
      address: targetAddr,
      symbol: targetSymbol,
      name: targetName,
      poolType: targetType,
      tabId: state.tabId,
    }).then((result) => {
      if (!result) return;
      syncNotifyButtonState(result.list);
      if (result.added) tell({ type: MSG.CHECK_NOW });
    });
  });
}
