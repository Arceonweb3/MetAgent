// Tests deterministic ZIP creation in scripts/package.js: identical contents produce
// byte-identical archives regardless of creation order or filesystem mtimes.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDeterministicZip, dosDateTime, sha256Hex } from "../scripts/package.js";

test("createDeterministicZip produces identical bytes across creation orders and mtimes", () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-zip-a-"));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-zip-b-"));
  try {
    fs.mkdirSync(path.join(dirA, "styles"), { recursive: true });
    fs.writeFileSync(path.join(dirA, "manifest.json"), '{"name":"MetAgent"}\n');
    fs.writeFileSync(path.join(dirA, "styles/base.css"), ":root { --a: 1; }\n".repeat(40));
    fs.writeFileSync(path.join(dirA, ".DS_Store"), "noise");
    fs.utimesSync(path.join(dirA, "manifest.json"), 1_600_000_000, 1_600_000_000);

    // Opposite order, different timestamps, no .DS_Store
    fs.mkdirSync(path.join(dirB, "styles"), { recursive: true });
    fs.writeFileSync(path.join(dirB, "styles/base.css"), ":root { --a: 1; }\n".repeat(40));
    fs.writeFileSync(path.join(dirB, "manifest.json"), '{"name":"MetAgent"}\n');
    fs.utimesSync(path.join(dirB, "manifest.json"), 1_750_000_000, 1_750_000_000);

    const a = createDeterministicZip(dirA, { mtimeSec: 1730000000 });
    const b = createDeterministicZip(dirB, { mtimeSec: 1730000000 });

    assert.deepEqual(a.files, ["manifest.json", "styles/base.css"]);
    assert.deepEqual(b.files, ["manifest.json", "styles/base.css"]);
    assert.equal(sha256Hex(a.buffer), sha256Hex(b.buffer));
    assert.equal(Buffer.compare(a.buffer, b.buffer), 0);

    // Verify standard unzip accepts the archive and restores exact file contents
    if (process.platform !== "win32") {
      const zipFile = path.join(dirA, "out.zip");
      const outDir = path.join(dirA, "extracted");
      fs.writeFileSync(zipFile, a.buffer);
      execFileSync("unzip", ["-tq", zipFile]);
      execFileSync("unzip", ["-q", zipFile, "-d", outDir]);
      assert.equal(fs.readFileSync(path.join(outDir, "manifest.json"), "utf8"), '{"name":"MetAgent"}\n');
      assert.equal(fs.readFileSync(path.join(outDir, "styles/base.css"), "utf8"), ":root { --a: 1; }\n".repeat(40));
    }
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

test("dosDateTime clamps pre-1980 epochs and encodes UTC timestamps", () => {
  assert.deepEqual(dosDateTime(0), dosDateTime(315532800));
  const { time, date } = dosDateTime(Date.UTC(2026, 10, 21, 12, 34, 56) / 1000);
  assert.equal((date >> 9) + 1980, 2026);
  assert.equal((date >> 5) & 0xf, 11);
  assert.equal(date & 0x1f, 21);
  assert.equal((time >> 11) & 0x1f, 12);
  assert.equal((time >> 5) & 0x3f, 34);
  assert.equal((time & 0x1f) * 2, 56);
});
