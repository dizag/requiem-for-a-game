// golden-old.test.mjs — the OLD core (pacman-core.js) still reproduces every
// recorded golden run tick for tick. The golden files are the baseline every
// later B0 task is compared against; never edit them to make this green.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const Core = require(path.join(ROOT, "pacman-core.js"));
const { scenarios } = require(path.join(ROOT, "tools/golden/scenarios.cjs"));
const { runScenario } = require(path.join(ROOT, "tools/golden/run.cjs"));

for (const sc of scenarios) {
  test("golden old core: " + sc.id, () => {
    const file = path.join(ROOT, "golden", sc.id + ".json");
    assert.ok(fs.existsSync(file), "missing golden file " + file);
    const gold = JSON.parse(fs.readFileSync(file, "utf8"));
    const r = runScenario(Core, sc);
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

test("scenario list is the one in the brief", () => {
  assert.deepEqual(scenarios.map(s => s.id), [
    "cl-gen-1", "cl-gen-2", "cl-gen-3", "cl-gen-7-n2", "cl-gen-11-n4", "cl-lay-5",
    "cl-restore", "cq-gen-9", "cq-lay-4", "cq-cool", "cq-win"]);
});
