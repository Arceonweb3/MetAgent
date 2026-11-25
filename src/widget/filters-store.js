/* ──────────────────────────────────────────────────────────────
   MetAgent — Per-chain filter state store
   Persists each chain's pool filter configuration in storage.local
   under KEYS.filters (`metagent_filters`) and keeps open tabs in
   sync when a filter is changed or reset on any tab.
   ────────────────────────────────────────────────────────────── */

import { KEYS } from "../shared/protocol.js";
import { normalizeChainSlug } from "../shared/chains.js";
import { createStore } from "../shared/store.js";
import {
  state,
  defaultFilterState,
  cloneFilterState,
  sanitizeFilterState,
  sanitizeFiltersByChain,
  setActiveChainFilter,
  resetFilterState,
} from "../state.js";

const filtersStore = createStore(KEYS.filters, { sanitize: sanitizeFiltersByChain });

let stopWatch = null;

function applyLoadedFilters(all) {
  const clean = sanitizeFiltersByChain(all);
  state.filtersByChain = clean;
  const activeSlug = normalizeChainSlug(state.currentChain) || "solana";
  state.filterState = cloneFilterState(clean[activeSlug] || defaultFilterState);
  if (!state.isFilterMenuOpen) {
    state.draftFilterState = cloneFilterState(state.filterState);
  }
}

export async function loadFilters(onChange) {
  const loaded = await filtersStore.load().catch(() => sanitizeFiltersByChain(null));
  applyLoadedFilters(loaded);
  if (!stopWatch) {
    stopWatch = filtersStore.watch((next) => {
      applyLoadedFilters(next);
      onChange?.(state.filtersByChain);
    });
  }
  return state.filtersByChain;
}

export function stopFiltersWatch() {
  stopWatch?.();
  stopWatch = null;
}

export function saveChainFilter(chain, fs) {
  const slug = normalizeChainSlug(chain) || "solana";
  const clean = sanitizeFilterState(fs, slug);
  state.filtersByChain = { ...state.filtersByChain, [slug]: cloneFilterState(clean) };
  if (slug === (normalizeChainSlug(state.currentChain) || "solana")) {
    setActiveChainFilter(slug);
  }
  return filtersStore.update((cur) => ({ ...sanitizeFiltersByChain(cur), [slug]: clean }))
    .catch((e) => console.warn("[MetAgent] Could not save filters:", e?.message || e));
}

export function resetAndSaveChainFilter(chain = state.currentChain) {
  const slug = normalizeChainSlug(chain) || "solana";
  resetFilterState(slug);
  const fresh = cloneFilterState(defaultFilterState);
  return filtersStore.update((cur) => ({ ...sanitizeFiltersByChain(cur), [slug]: fresh }))
    .catch((e) => console.warn("[MetAgent] Could not reset filters:", e?.message || e));
}

export function saveAllFilters(filtersByChain) {
  const clean = sanitizeFiltersByChain(filtersByChain);
  applyLoadedFilters(clean);
  return filtersStore.set(clean).then(
    () => true,
    (e) => {
      console.warn("[MetAgent] Could not save filters:", e?.message || e);
      return false;
    }
  );
}
