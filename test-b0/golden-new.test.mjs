// golden-new.test.mjs — the NEW core (src/core/index.js, ES module) reproduces
// every golden run in golden/, tick for tick. State machine Task 18 recorded
// golden/ from the new core (node tools/golden/record.cjs --core new); the old
// core's runs stay in golden/old/ (golden-old.test.mjs).
// Maps are data (2026-11-18): the new core has no generated mazes, so its
// list is scenarios.cjs `scenarios` (every run on a map); the cl-gen-* runs
// became cl-pac-* (pacman-28x31, same seeds), cl-gen-11-n4 cl-weave-11-n4,
// cq-gen-9 cq-weave-9 (weave-50x70), re-recorded with record.cjs --core new.
// Same assertions as golden-old.test.mjs; never edit golden files to go green.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = await import("../src/core/index.js");
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

const results = new Map();          // id -> runScenario result (for coverage)

for (const sc of scenarios) {
  test("golden new core: " + sc.id, () => {
    const file = path.join(ROOT, "golden", sc.id + ".json");
    assert.ok(fs.existsSync(file), "missing golden file " + file);
    const gold = JSON.parse(fs.readFileSync(file, "utf8"));
    const r = runScenario(Core, sc);
    results.set(sc.id, r);
    assert.equal(r.hashes.length, sc.ticks);
    assert.deepEqual(
      { id: sc.id, ticks: sc.ticks, hashes: r.hashes, sums: r.sums, winTick: r.winTick },
      gold);
    if (sc.id === "cq-win") assert.ok(r.winTick >= 0, "cq-win never won");
    if (sc.id === "cq-cool") {
      // R4: at least one death -> cool -> reset observed
      assert.ok(r.world.cq.attempt >= 2, "cq.attempt=" + r.world.cq.attempt);
      assert.ok(r.sawCool, "cq-cool never entered the cool phase");
    }
  });
}

test("new core cl-restore: snapRestore at 600 is invisible (same hashes and sums)", () => {
  const sc = scenarios.find(s => s.id === "cl-restore");
  const plain = { ...sc, script: sc.script.filter(o => o.op !== "snapRestore") };
  assert.ok(plain.script.length < sc.script.length);
  const a = runScenario(Core, sc), b = runScenario(Core, plain);
  assert.deepEqual(a.hashes, b.hashes);
  assert.deepEqual(a.sums, b.sums);
});

// two recordings in memory, one after the other, are equal: nothing in the
// core or the driver leaks from one run into the next
test("golden-new: replay hashes stable twice", () => {
  for (const sc of scenarios) {
    const a = runScenario(Core, sc), b = runScenario(Core, sc);
    assert.deepEqual(
      { hashes: b.hashes, sums: b.sums, winTick: b.winTick },
      { hashes: a.hashes, sums: a.sums, winTick: a.winTick }, sc.id);
  }
});

// The golden runs must exercise eating, power and death, or later parity
// checks would miss regressions there. Never lower these to go green.
test("new core golden coverage: dots, energizers, ghosts, natural death", () => {
  assert.equal(results.size, scenarios.length, "scenario tests must run first");
  const cov = [...results].map(([id, r]) => ({ id, ...r.cov }));
  // the classic runs that took the generated mazes' place (cl-gen-* before)
  const clMap = cov.filter(c => c.id.startsWith("cl-pac") || c.id.startsWith("cl-weave"));
  assert.equal(clMap.length, 5);
  const best = Math.max(...clMap.map(c => c.dotsEaten / c.dots0));
  assert.ok(best >= 0.40, "best classic map dot share " + best.toFixed(3));
  const sum = k => cov.reduce((a, c) => a + c[k], 0);
  assert.ok(sum("energEaten") >= 1, "no energizer eaten");
  assert.ok(sum("ghostsEaten") >= 1, "no ghost eaten");
  assert.ok(sum("naturalDeaths") >= 1, "no natural hero death");
});

test("new core: scenario list is the brief's, on maps", () => {
  assert.deepEqual(scenarios.map(s => s.id), [
    "cl-pac-1", "cl-pac-2", "cl-pac-3", "cl-pac-7-n2", "cl-weave-11-n4", "cl-lay-5",
    "cl-restore", "cq-weave-9", "cq-lay-4", "cq-cool", "cq-win"]);
});
