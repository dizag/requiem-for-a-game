// boundary.test.mjs — state machine Task 3: the border guards (spec
// „Задължително“). A controller only moves: it imports no table, layer or the
// machine and names no state; the core imports nothing of the adapters/ports.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../src/core/", import.meta.url).pathname;
const jsUnder = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return jsUnder(p);
  return n.endsWith(".js") ? [p] : [];
});

test("boundary: controllers import no table/layer/machine and name no state", () => {
  const files = jsUnder(join(ROOT, "controllers"));
  assert.ok(files.length >= 2, "controllers found");
  for (const f of files){
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /machine\/|config\/layers|decide\.js|rules\//, f);
    assert.doesNotMatch(src, /\b(frightened|powered|owned|onDot|hunt|rush|eyes|shield)\b/, f);
  }
});

test("boundary: core imports nothing from src/adapters or src/ports", () => {
  const files = jsUnder(ROOT);
  assert.ok(files.length > 10, "core files found");
  const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'][^"']*\b(?:adapters|ports)\//;
  for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), IMPORT, f);
});
