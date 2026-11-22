// boundary.test.mjs — state machine Task 3: the border guards (spec
// „Задължително“). A controller only moves: it imports no table, layer or the
// machine and names no state; the core imports nothing of the adapters/ports.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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

// state machine Task 16: the old engines are gone and no plugin decides
// through a hook. A plugin hook is only a life or data hook (spec, plan
// „Решаващите куки изчезват“); every decision is a layer row.
const SRC = new URL("../src/", import.meta.url).pathname;
const TESTS = new URL("./", import.meta.url).pathname;
const LAYERS = join(SRC, "config", "layers");
const PLUGINS_DIR = join(SRC, "plugins");
// onEnd (artifacts Task 9 fix 1): a life hook, the tick that ended the run
// upgradeSnap (artifacts Task 10): a data hook, an old snap's data brought up
// before restore's version check (pure; it decides nothing in a tick)
const ALLOWED_HOOKS = ["onCreate", "onReset", "legacyHash", "onOwned", "onEnterOwned", "onTplSet", "onHeroDie",
                       "onEnd", "upgradeSnap"];
const DECIDING_HOOK = /^(ghostTarget|ghostSpeed|ghostOrder|noFright|winCheck|kindAt|energReserved|ghostTags|onTick|onSeat.*)$/;
const filesUnder = (dir, ext) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return filesUnder(p, ext);
  return n.endsWith(ext) ? [p] : [];
});
const { REGISTRY, TEST_PLUGINS } = await import("../src/plugins/index.js");
const { HOOKS } = await import("../src/core/plugins.js");

test("boundary: no deciding plugin hook", async () => {
  assert.deepEqual([...HOOKS].sort(), [...ALLOWED_HOOKS].sort(), "the loader's hook list");
  const fixtures = await Promise.all(Object.values(TEST_PLUGINS).map((p) =>
    import(new URL("../" + p, import.meta.url)).then((m) => m.default)));
  const all = [...Object.values(REGISTRY), ...fixtures];
  assert.ok(all.length > Object.keys(TEST_PLUGINS).length, "plugins found");
  for (const p of all){
    for (const h of Object.keys(p.hooks || {})){
      assert.doesNotMatch(h, DECIDING_HOOK, p.id + ": deciding hook " + h);
      assert.ok(ALLOWED_HOOKS.includes(h), p.id + ": hook " + h + " is not a life or data hook");
    }
  }
});

test("boundary: decide.js and rules/table.js do not exist", () => {
  for (const f of ["core/decide.js", "core/rules/table.js", "core/rules/actions.js", "core/rules/base-rules.js"])
    assert.equal(existsSync(join(SRC, f)), false, f);
  assert.equal(existsSync(join(SRC, "core", "rules")), false, "src/core/rules");
  assert.equal(existsSync(join(SRC, "config", "decisions")), false, "src/config/decisions");
});

test("boundary: no file imports decide.js or rules/", () => {
  const OLD = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'][^"']*(?:decide\.js|\brules\/)/;
  const files = [...filesUnder(SRC, ".js"), ...filesUnder(TESTS, ".mjs"), ...filesUnder(TESTS, ".js")];
  assert.ok(files.length > 50, "files found");
  for (const f of files) assert.doesNotMatch(readFileSync(f, "utf8"), OLD, f);
});

test("boundary: no numeric literal other than 0/1/-1 in src/config/layers/*.json args", () => {
  // the plugins' tables are layer rows too: the same rule
  const files = [...filesUnder(LAYERS, ".json"), ...filesUnder(PLUGINS_DIR, "tables.json")];
  assert.ok(files.length > 10, "layer files found");
  const OK = new Set([0, 1, -1]);
  const found = [];
  const walk = (node, where) => {
    if (typeof node === "number") return OK.has(node) ? null : found.push(where + " = " + node);
    if (node === null || typeof node !== "object") return null;
    return Object.entries(node).filter(([k]) => k !== "//").forEach(([k, v]) => walk(v, where + "." + k));
  };
  for (const f of files) walk(JSON.parse(readFileSync(f, "utf8")), f);
  assert.deepEqual(found, [], "a layer names a number by its config path");
});
