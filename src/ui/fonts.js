/* ──────────────────────────────────────────────────────────────
   MetAgent — Bundled fonts (assets/fonts/, see planning/fonts.md)
   @font-face rules inside a shadow root are ignored by the browser,
   so the faces are added to the document's FontFaceSet instead:
   the popup's own document, or the host page's document for the
   content-script UI (the shadow root then sees them too).
   Faces are lazy: a file is only fetched once some text uses its
   family. Families carry a "MetAgent " prefix so they never clash
   with fonts of the host page. Use them through the CSS variable
   --metagent-font-ticker (styles/base.css).
   ────────────────────────────────────────────────────────────── */

import { extApi } from "../shared/protocol.js";

const FONT_FACES = Object.freeze([
  { family: "MetAgent Mona Sans", file: "MonaSans.woff2", weight: "200 900", stretch: "75% 125%" },
  { family: "MetAgent Noto Sans SC", file: "NotoSansSC.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans TC", file: "NotoSansTC.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans JP", file: "NotoSansJP.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans KR", file: "NotoSansKR.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans Thai", file: "NotoSansThai.woff2", weight: "100 900", stretch: "62.5% 100%" },
]);

const registered = new WeakSet();

/** Adds the bundled faces to doc.fonts once per document. Safe without an extension runtime.
 *  @param {Document} [doc] @returns {boolean} true if the faces are (now) registered */
export function registerFonts(doc = globalThis.document) {
  const fonts = doc?.fonts;
  if (!fonts || typeof globalThis.FontFace !== "function") return false;
  if (registered.has(doc)) return true;
  let getURL;
  try {
    getURL = extApi?.runtime?.getURL?.bind(extApi.runtime);
  } catch {
    getURL = null;
  }
  if (!getURL) return false;
  const present = new Set();
  fonts.forEach((face) => present.add(face.family.replace(/^["']|["']$/g, "")));
  try {
    for (const f of FONT_FACES) {
      if (present.has(f.family)) continue;
      const url = getURL(`assets/fonts/${f.file}`);
      fonts.add(new FontFace(f.family, `url("${url}") format("woff2")`, {
        weight: f.weight, stretch: f.stretch, style: "normal", display: "swap",
      }));
    }
  } catch {
    return false;
  }
  registered.add(doc);
  return true;
}
