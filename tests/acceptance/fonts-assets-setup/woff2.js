// Minimal WOFF2 reader for the fonts-assets-setup benchmark: table directory, brotli stream,
// fvar axes, cmap code points, maxp glyph count. Only untransformed tables are read (cmap, fvar, maxp).
import zlib from "node:zlib";

const KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep",
  "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS",
  "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln",
  "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf",
  "Silf", "Glat", "Gloc", "Feat", "Sill"];

export function readWoff2(buf) {
  if (buf.subarray(0, 4).toString("latin1") !== "wOF2") throw new Error("not WOFF2");
  const numTables = buf.readUInt16BE(12);
  const totalCompressedSize = buf.readUInt32BE(20);
  let off = 48;
  const base128 = () => {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const b = buf[off++];
      v = v * 128 + (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
    throw new Error("bad UIntBase128");
  };
  const dir = [];
  for (let i = 0; i < numTables; i++) {
    const flags = buf[off++];
    let tag;
    if ((flags & 0x3f) === 63) { tag = buf.subarray(off, off + 4).toString("latin1"); off += 4; } else tag = KNOWN[flags & 0x3f];
    const version = flags >> 6;
    const origLength = base128();
    const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
    const transformLength = transformed ? base128() : null;
    dir.push({ tag, transformed, length: transformed ? transformLength : origLength });
  }
  const flavor = buf.subarray(4, 8).toString("latin1");
  if (flavor === "ttcf") throw new Error("collections not supported");
  const stream = zlib.brotliDecompressSync(buf.subarray(off, off + totalCompressedSize));
  const tables = {};
  let pos = 0;
  for (const t of dir) {
    tables[t.tag] = { data: stream.subarray(pos, pos + t.length), transformed: t.transformed };
    pos += t.length;
  }
  return tables;
}

export function fvarAxes(tables) {
  const t = tables.fvar?.data;
  if (!t) return {};
  const axesOff = t.readUInt16BE(4), count = t.readUInt16BE(8), size = t.readUInt16BE(10);
  const axes = {};
  for (let i = 0; i < count; i++) {
    const o = axesOff + i * size;
    const fx = (p) => t.readInt32BE(p) / 65536;
    axes[t.subarray(o, o + 4).toString("latin1")] = { min: fx(o + 4), def: fx(o + 8), max: fx(o + 12) };
  }
  return axes;
}

export function cmapCodepoints(tables) {
  const t = tables.cmap?.data;
  const set = new Set();
  if (!t) return set;
  const n = t.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const sub = t.readUInt32BE(4 + i * 8 + 4);
    const fmt = t.readUInt16BE(sub);
    if (fmt === 12) {
      const groups = t.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g++) {
        const o = sub + 16 + g * 12;
        const start = t.readUInt32BE(o), end = t.readUInt32BE(o + 4), gid = t.readUInt32BE(o + 8);
        for (let c = start; c <= end; c++) if (gid + (c - start) !== 0) set.add(c);
      }
    } else if (fmt === 4) {
      const segX2 = t.readUInt16BE(sub + 6);
      const ends = sub + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = t.readUInt16BE(ends + s * 2), start = t.readUInt16BE(starts + s * 2);
        const delta = t.readInt16BE(deltas + s * 2), ro = t.readUInt16BE(ranges + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let gid;
          if (ro === 0) gid = (c + delta) & 0xffff;
          else {
            const gp = ranges + s * 2 + ro + (c - start) * 2;
            gid = t.readUInt16BE(gp);
            if (gid) gid = (gid + delta) & 0xffff;
          }
          if (gid) set.add(c);
        }
      }
    }
  }
  return set;
}

export function numGlyphs(tables) {
  return tables.maxp?.data ? tables.maxp.data.readUInt16BE(4) : 0;
}
