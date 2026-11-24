/* ──────────────────────────────────────────────────────────────
   MetAgent — Enabled Chains Allowlist Store
   `metagent_enabled_chains` in storage.local, through createStore.
   All 6 chains (Solana + 5 Delta EVM chains) are enabled by default.
   Other tabs follow changes through watch().
   ────────────────────────────────────────────────────────────── */

import { extApi, KEYS } from "../shared/protocol.js";
import { createStore } from "../shared/store.js";
import {
  DEFAULT_ENABLED_CHAINS,
  EVM_OPTIONAL_HOST_PERMISSIONS,
  normalizeChainSlug,
  sanitizeEnabledChains,
} from "../shared/chains.js";
import { state } from "../state.js";

export const enabledChainsStore = createStore(KEYS.enabledChains, {
  sanitize: sanitizeEnabledChains,
});

export function getEnabledChains() {
  return state.enabledChains || DEFAULT_ENABLED_CHAINS;
}

function applyEnabledChains(chains) {
  state.enabledChains = sanitizeEnabledChains(chains);
  return state.enabledChains;
}

let stopChainsWatch = null;

export function loadEnabledChains(onChange) {
  try {
    stopChainsWatch?.();
    stopChainsWatch = enabledChainsStore.watch((chains) => {
      const next = applyEnabledChains(chains);
      onChange?.(next);
    });
  } catch {
    // Extension context gone: keep current allowlist
  }
  return enabledChainsStore.load().then(applyEnabledChains, () => applyEnabledChains(DEFAULT_ENABLED_CHAINS));
}

export function stopEnabledChainsWatch() {
  try { stopChainsWatch?.(); } catch {}
  stopChainsWatch = null;
}

export function saveEnabledChains(chains) {
  const next = applyEnabledChains(chains);
  return enabledChainsStore.set(next).then(
    () => true,
    (e) => {
      console.warn("[MetAgent] Could not save enabled chains:", e?.message || e);
      return false;
    }
  );
}

export function setChainEnabled(chainSlug, enabled) {
  const slug = normalizeChainSlug(chainSlug);
  if (!slug) return Promise.resolve(false);
  const current = { ...getEnabledChains(), [slug]: !!enabled };
  return saveEnabledChains(current);
}

// Requests optional host permissions for EVM RPCs + GoPlus when available (requires user gesture in extension contexts)
export async function requestEvmHostPermissions() {
  try {
    if (!extApi?.permissions?.request) return false;
    return !!(await extApi.permissions.request({ origins: [...EVM_OPTIONAL_HOST_PERMISSIONS] }));
  } catch {
    return false;
  }
}
