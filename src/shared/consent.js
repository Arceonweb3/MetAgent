// Firefox asks users which data types an add-on may send (built in since Firefox 140, the minimum in
// src/manifest.json). Required types are accepted at install. Optional ones are checked here before
// anything is sent. Chromium has no such setting: its stores disclose data use in the listing.
// Keep free of DOM and `window`-only code.
import { extApi } from "./protocol.js";

/** Optional data types, spelled as in the manifest's `data_collection_permissions`. */
export const DATA = Object.freeze({
  auth: "authenticationInfo",       // account key and device token; the user's own Telegram / Discord bot token
  technical: "technicalAndInteraction", // browser label, scan counts, settings sync
});

const isFirefox = () => {
  try { return String(extApi?.runtime?.getURL?.("") || "").startsWith("moz-extension:"); } catch { return false; }
};

/** May this data type be sent right now? Any doubt in Firefox counts as no. @param {string} type */
export async function dataAllowed(type) {
  if (!isFirefox()) return true;
  try {
    const granted = /** @type {any} */ (await extApi.permissions.getAll()).data_collection;
    return Array.isArray(granted) && granted.includes(type);
  } catch {
    return false;
  }
}

/**
 * Asks for a data type; resolves true at once when it is already allowed. Firefox only shows its prompt
 * from a click or key press, so call this before the handler's first `await`. @param {string} type
 */
export function requestData(type) {
  if (!isFirefox()) return Promise.resolve(true);
  try {
    return Promise.resolve(extApi.permissions.request({ data_collection: [type] })).then((ok) => ok === true, () => false);
  } catch {
    return Promise.resolve(false);
  }
}
