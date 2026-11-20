// export-db-atomic.test.mjs — final fix wave M1: the export file holds the
// whole game database, so writeAtomic creates it owner-only (0o600), and a
// failed write leaves no <out>.tmp behind.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { writeAtomic } = require("../tools/export-db.cjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pac-atomic-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("the file is created 0600", { skip: process.platform === "win32" }, async () => {
  const out = path.join(dir, "a.json");
  await writeAtomic(fs, out, { v: 1 });
  assert.equal(fs.statSync(out).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, "utf8")), { v: 1 });
});

test("a failed write removes the .tmp and rejects", async () => {
  const out = path.join(dir, "b.json");
  const broken = { promises: { ...fs.promises,
    open: async (f, flags, mode) => {
      const h = await fs.promises.open(f, flags, mode);
      return { writeFile: async () => { throw new Error("ENOSPC"); }, sync: () => h.sync(), close: () => h.close() };
    } } };
  await assert.rejects(writeAtomic(broken, out, { v: 1 }), /ENOSPC/);
  assert.equal(fs.existsSync(out + ".tmp"), false);
  assert.equal(fs.existsSync(out), false);
});

test("a failed rename removes the .tmp too", async () => {
  const out = path.join(dir, "c.json");
  const broken = { promises: { ...fs.promises, rename: async () => { throw new Error("EXDEV"); } } };
  await assert.rejects(writeAtomic(broken, out, { v: 1 }), /EXDEV/);
  assert.equal(fs.existsSync(out + ".tmp"), false);
});
