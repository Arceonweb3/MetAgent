import os from "node:os";
import path from "node:path";
export const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
export const DIST = process.env.METAGENT_EXTENSION_PATH ? path.resolve(process.env.METAGENT_EXTENSION_PATH) : path.join(REPO, "dist");
export const FACES = [
  { family: "MetAgent Mona Sans", file: "MonaSans.woff2", weight: [200, 900], stretch: [75, 125] },
  { family: "MetAgent Noto Sans SC", file: "NotoSansSC.woff2", weight: [100, 900] },
  { family: "MetAgent Noto Sans TC", file: "NotoSansTC.woff2", weight: [100, 900] },
  { family: "MetAgent Noto Sans JP", file: "NotoSansJP.woff2", weight: [100, 900] },
  { family: "MetAgent Noto Sans KR", file: "NotoSansKR.woff2", weight: [100, 900] },
  { family: "MetAgent Noto Sans Thai", file: "NotoSansThai.woff2", weight: [100, 900], stretch: [62.5, 100] },
];
export const TICKER_PREFIX = [...FACES.map((f) => f.family), "system-ui", "sans-serif"];
export const unquote = (s) => String(s).trim().replace(/^["']|["']$/g, "").trim();
export const splitFamilies = (v) => String(v).split(",").map(unquote).filter(Boolean);
// "200 900" / "200" → [min, max]; "75% 125%" → [75, 125]; keywords mapped
const KW = { normal: 100, "ultra-condensed": 50, "extra-condensed": 62.5, condensed: 75, "semi-condensed": 87.5, "semi-expanded": 112.5, expanded: 125, "extra-expanded": 150, "ultra-expanded": 200, bold: 700 };
export function range(v) {
  const parts = String(v ?? "").trim().split(/\s+/).filter(Boolean).map((p) => (p in KW ? KW[p] : parseFloat(p)));
  if (!parts.length) return null;
  return [parts[0], parts[parts.length - 1]];
}
