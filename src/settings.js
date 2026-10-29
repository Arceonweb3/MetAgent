/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings & Hotkey Customization Component
   Interactive keyboard shortcut configuration modal,
   real-time keypress recorder, conflict detection, and reset
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.formatKbdHtml = function(label) {
  if (!label) return "";
  const parts = label.split(" + ");
  return parts.map((p) => `<span class="metagent-kbd">${MetAgent.escapeHtml(p.trim())}</span>`).join(" + ");
};

MetAgent.checkHotkeyConflicts = function(draftHotkeys) {
  const conflicts = {}; // actionId -> conflicting actionId
  const entries = Object.entries(draftHotkeys);
  for (let i = 0; i < entries.length; i++) {
    const [idA, hkA] = entries[i];
    for (let j = i + 1; j < entries.length; j++) {
      const [idB, hkB] = entries[j];
      const sameKey = (hkA.code && hkA.code === hkB.code) ||
                      (hkA.keyChar && hkA.keyChar === hkB.keyChar);
      const sameAlt = !!hkA.alt === !!hkB.alt;
      const sameCtrl = !!hkA.ctrl === !!hkB.ctrl;
      const sameShift = !!hkA.shift === !!hkB.shift;
      if (sameKey && sameAlt && sameCtrl && sameShift) {
        conflicts[idA] = idB;
        conflicts[idB] = idA;
      }
    }
  }
  return conflicts;
};

MetAgent.createSettingsModal = function() {
  const existing = document.getElementById("metagent-settings-overlay");
  if (existing) existing.remove();

  const overlayEl = document.createElement("div");
  overlayEl.id = "metagent-settings-overlay";
  overlayEl.className = "metagent-modal-overlay";
  overlayEl.style.display = "none";

  overlayEl.innerHTML = `
    <div class="metagent-modal-card metagent-settings-card" id="metagent-settings-card">
      <!-- Modal Header -->
      <div class="metagent-modal-header">
        <div class="metagent-modal-title-wrap">
          <div class="metagent-modal-icon-badge" style="background: rgba(139, 92, 246, 0.18); border-color: rgba(139, 92, 246, 0.35);">
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
              <rect x="1.75" y="3.25" width="12.5" height="9.5" rx="2" stroke="#C4B5FD" stroke-width="1.3" fill="none"/>
              <circle cx="4.5" cy="6.2" r="0.75" fill="#C4B5FD"/>
              <circle cx="8" cy="6.2" r="0.75" fill="#C4B5FD"/>
              <circle cx="11.5" cy="6.2" r="0.75" fill="#C4B5FD"/>
              <circle cx="4.5" cy="9.3" r="0.75" fill="#C4B5FD"/>
              <path d="M6.75 9.3h2.5" stroke="#C4B5FD" stroke-width="1.3" stroke-linecap="round"/>
              <circle cx="11.5" cy="9.3" r="0.75" fill="#C4B5FD"/>
            </svg>
          </div>
          <div>
            <div class="metagent-modal-title">Hotkey &amp; Shortcut Settings</div>
            <div class="metagent-modal-subtitle">Click a shortcut below, then press your new key combination</div>
          </div>
        </div>
        <button class="metagent-btn-icon metagent-modal-close-btn" id="metagent-close-settings" title="Close Settings">
          <svg width="8" height="8" viewBox="0 0 10 10" fill="none">
            <path d="M1 1L9 9M9 1L1 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </button>
      </div>

      <!-- Modal Body -->
      <div class="metagent-modal-body" style="padding-top: 10px; padding-bottom: 10px;">
        <div class="metagent-hotkeys-list" id="metagent-hotkeys-list">
          <!-- Dynamically populated rows -->
        </div>
      </div>

      <!-- Modal Footer -->
      <div class="metagent-modal-footer">
        <button class="metagent-btn-freset" id="metagent-btn-reset-hotkeys">Reset Defaults</button>
        <div style="display:flex; align-items:center; gap: 8px;">
          <span id="metagent-hotkey-status" style="font-size: 8px; color: #FDA4AF; display: none;">Conflicts detected</span>
          <button class="metagent-btn-fapply" id="metagent-btn-save-hotkeys">Save &amp; Apply</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlayEl);
  MetAgent.state.settingsOverlayEl = overlayEl;

  // Backdrop click to close
  overlayEl.addEventListener("click", (e) => {
    if (e.target === overlayEl) {
      MetAgent.closeSettingsModal();
    }
  });

  // Close button
  overlayEl.querySelector("#metagent-close-settings")?.addEventListener("click", () => {
    MetAgent.closeSettingsModal();
  });

  // Reset defaults
  overlayEl.querySelector("#metagent-btn-reset-hotkeys")?.addEventListener("click", () => {
    MetAgent.state.draftHotkeys = JSON.parse(JSON.stringify(MetAgent.defaultHotkeys));
    MetAgent.state.isRecordingHotkey = null;
    MetAgent.updateSettingsModalUI();
  });

  // Save & Apply
  overlayEl.querySelector("#metagent-btn-save-hotkeys")?.addEventListener("click", () => {
    const s = MetAgent.state;
    const conflicts = MetAgent.checkHotkeyConflicts(s.draftHotkeys);
    if (Object.keys(conflicts).length > 0) return;

    s.hotkeys = JSON.parse(JSON.stringify(s.draftHotkeys));
    MetAgent.saveHotkeys(s.hotkeys);
    MetAgent.updateHeaderTooltips();
    MetAgent.closeSettingsModal();
    MetAgent.setStatus("Hotkeys saved ✓", "success");
    setTimeout(() => {
      const count = s.cachedAllPools?.length || 0;
      if (!s.isScanning) {
        MetAgent.setStatus(`${count} pool${count !== 1 ? "s" : ""}`, "success");
      }
    }, 1500);
  });

  // Keydown recorder listener inside settings modal
  window.addEventListener("keydown", (e) => {
    const s = MetAgent.state;
    if (!s.isSettingsOpen || !s.isRecordingHotkey) {
      if (e.key === "Escape" && s.isSettingsOpen) {
        MetAgent.closeSettingsModal();
      }
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    // Cancel recording on Escape
    if (e.key === "Escape") {
      s.isRecordingHotkey = null;
      MetAgent.updateSettingsModalUI();
      return;
    }

    // Ignore standalone modifier presses
    if (["Alt", "Control", "Shift", "Meta"].includes(e.key)) {
      return;
    }

    const actionId = s.isRecordingHotkey;
    const targetHk = s.draftHotkeys[actionId];
    if (!targetHk) {
      s.isRecordingHotkey = null;
      return;
    }

    const alt = e.altKey;
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;
    const code = e.code || "";

    // Clean character name
    let keyChar = e.key ? e.key.toUpperCase() : "";
    if (code.startsWith("Key")) {
      keyChar = code.slice(3).toUpperCase();
    } else if (code.startsWith("Digit")) {
      keyChar = code.slice(5);
    } else if (code.startsWith("Numpad")) {
      keyChar = code.slice(6);
    }

    const parts = [];
    if (alt) parts.push("Alt");
    if (ctrl) parts.push("Ctrl");
    if (shift) parts.push("Shift");
    parts.push(keyChar);

    const label = parts.join(" + ");

    s.draftHotkeys[actionId] = {
      ...targetHk,
      code: code,
      keyChar: keyChar,
      alt: alt,
      ctrl: ctrl,
      shift: shift,
      label: label
    };

    s.isRecordingHotkey = null;
    MetAgent.updateSettingsModalUI();
  }, true);

  return overlayEl;
};

MetAgent.openSettingsModal = function() {
  const s = MetAgent.state;
  if (s.isFilterMenuOpen && MetAgent.closeFilterModal) {
    MetAgent.closeFilterModal();
  }
  if (s.isNotificationsOpen && MetAgent.closeNotificationsModal) {
    MetAgent.closeNotificationsModal();
  }
  s.isSettingsOpen = true;
  s.isRecordingHotkey = null;
  s.draftHotkeys = JSON.parse(JSON.stringify(s.hotkeys));

  const overlay = document.getElementById("metagent-settings-overlay") || MetAgent.createSettingsModal();
  MetAgent.updateSettingsModalUI();
  overlay.classList.add("metagent-modal-open");
  overlay.style.display = "flex";
};

MetAgent.closeSettingsModal = function() {
  const s = MetAgent.state;
  s.isSettingsOpen = false;
  s.isRecordingHotkey = null;
  const overlay = document.getElementById("metagent-settings-overlay");
  if (overlay) {
    overlay.classList.remove("metagent-modal-open");
    overlay.style.display = "none";
  }
};

MetAgent.toggleSettingsModal = function() {
  if (MetAgent.state.isSettingsOpen) {
    MetAgent.closeSettingsModal();
  } else {
    MetAgent.openSettingsModal();
  }
};

MetAgent.updateSettingsModalUI = function() {
  const listEl = document.getElementById("metagent-hotkeys-list");
  if (!listEl) return;

  const s = MetAgent.state;
  const draft = s.draftHotkeys;
  const conflicts = MetAgent.checkHotkeyConflicts(draft);
  const hasConflict = Object.keys(conflicts).length > 0;

  const saveBtn = document.getElementById("metagent-btn-save-hotkeys");
  const statusMsg = document.getElementById("metagent-hotkey-status");
  if (saveBtn) {
    saveBtn.disabled = hasConflict;
    saveBtn.style.opacity = hasConflict ? "0.45" : "1";
    saveBtn.style.cursor = hasConflict ? "not-allowed" : "pointer";
  }
  if (statusMsg) {
    statusMsg.style.display = hasConflict ? "inline" : "none";
  }

  const icons = {
    toggleWidget: `<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2 4h12M2 8h12M2 12h12" stroke="#8B5CF6" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    toggleFilter: `<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2.5 4h11M4.5 8h7M6.5 12h3" stroke="#FF5A1F" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    refreshPools: `<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M13.5 8A5.5 5.5 0 1 1 8 2.5c2 0 3.7 1.1 4.7 2.7M13.5 2.5v3h-3" stroke="#10B981" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    toggleRecents: `<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6" stroke="#38BDF8" stroke-width="1.8"/><path d="M8 5v3.2l2.2 1.3" stroke="#38BDF8" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    copyTopPool: `<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><rect x="4.5" y="4.5" width="8" height="8" rx="1.5" stroke="#FBBF24" stroke-width="1.8"/><path d="M3.5 11.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h7A1.5 1.5 0 0 1 11.5 3v.5" stroke="#FBBF24" stroke-width="1.8"/></svg>`
  };

  let html = "";
  Object.keys(draft).forEach((actionId) => {
    const hk = draft[actionId];
    const isRecording = s.isRecordingHotkey === actionId;
    const isConflicted = !!conflicts[actionId];
    const conflictPartnerId = conflicts[actionId];
    const conflictName = conflictPartnerId && draft[conflictPartnerId] ? draft[conflictPartnerId].name : "another action";
    const icon = icons[actionId] || "";

    html += `
      <div class="metagent-hotkey-row ${isConflicted ? "has-conflict" : ""}" data-action-row="${actionId}">
        <div class="metagent-hotkey-meta">
          <div class="metagent-hotkey-title">
            <span>${icon}</span>
            <span>${hk.name}</span>
            ${isConflicted ? `<span class="metagent-hotkey-conflict-msg">Conflict with ${conflictName}</span>` : ""}
          </div>
          <div class="metagent-hotkey-desc">${hk.desc}</div>
        </div>
        <div class="metagent-hotkey-action">
          <button class="metagent-hotkey-btn ${isRecording ? "is-recording" : ""}" data-action-key="${actionId}" title="Click to record new shortcut">
            ${isRecording ? `<span>Press keys…</span>` : MetAgent.formatKbdHtml(hk.label)}
          </button>
        </div>
      </div>
    `;
  });

  listEl.innerHTML = html;

  // Add click listeners to record buttons
  listEl.querySelectorAll("[data-action-key]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.getAttribute("data-action-key");
      if (s.isRecordingHotkey === act) {
        s.isRecordingHotkey = null;
      } else {
        s.isRecordingHotkey = act;
      }
      MetAgent.updateSettingsModalUI();
    });
  });
};
