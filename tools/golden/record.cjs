// record.cjs — writes golden/<id>.json from the OLD core (pacman-core.js).
// Usage: node tools/golden/record.cjs   (re-running must give no git diff)
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "../..");
const Core = require(path.join(ROOT, "pacman-core.js"));
const { scenarios } = require("./scenarios.cjs");
const { runScenario } = require("./run.cjs");

const dir = path.join(ROOT, "golden");
fs.mkdirSync(dir, { recursive: true });
for (const sc of scenarios) {
  const r = runScenario(Core, sc);
  const out = { id: sc.id, ticks: sc.ticks, hashes: r.hashes, sums: r.sums, winTick: r.winTick };
  fs.writeFileSync(path.join(dir, sc.id + ".json"), JSON.stringify(out) + "\n");
  console.log(sc.id, "ticks", sc.ticks, "winTick", r.winTick);
}
