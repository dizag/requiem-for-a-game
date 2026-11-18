// record.cjs — writes the golden files of one core.
// Usage:
//   node tools/golden/record.cjs                 old core (pacman-core.js) -> golden/old/
//   node tools/golden/record.cjs --core new      new core (src/core/index.js) -> golden/
//   node tools/golden/record.cjs --core new --probe cq-cool-pos
//       prints hero 0's position at the tick of cq-cool's ghostSet op, taken
//       from a run of cq-cool without the ghostSet (the value scenarios.cjs needs)
//   node tools/golden/record.cjs --core new --probe rnd-trace
//       writes test-b0/fixtures/rnd-trace-cl-pac-1.json: cl-pac-1's rnd draw
//       count (serialize().rn) after each of its first 400 ticks (the fixture
//       controllers-steer.test.mjs compares against)
// Re-running a recording must give no git diff. --core old records the old
// list (oldScenarios) and --core new the new one (scenarios, maps only).
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "../..");
const { scenarios, oldScenarios } = require("./scenarios.cjs");
const { runScenario } = require("./run.cjs");

// core name -> how to load it and where its recordings live
const CORES = {
  old: { load: async () => require(path.join(ROOT, "pacman-core.js")), dir: path.join(ROOT, "golden", "old"),
         list: oldScenarios },
  new: { load: async () => import(path.join(ROOT, "src/core/index.js")), dir: path.join(ROOT, "golden"),
         list: scenarios },
};

function arg(name, dflt) {
  const i = process.argv.indexOf("--" + name);
  return i < 0 ? dflt : process.argv[i + 1];
}

function record(Core, dir, list) {
  fs.mkdirSync(dir, { recursive: true });
  for (const sc of list) {
    const r = runScenario(Core, sc);
    const out = { id: sc.id, ticks: sc.ticks, hashes: r.hashes, sums: r.sums, winTick: r.winTick };
    fs.writeFileSync(path.join(dir, sc.id + ".json"), JSON.stringify(out) + "\n");
    console.log(sc.id, "ticks", sc.ticks, "winTick", r.winTick);
  }
}

// cq-cool drops ghost 0 onto hero 0: run the scenario up to the ghostSet
// tick without that op and print where hero 0 is (in cells)
const HERO = 0;
function cqCoolPos(Core) {
  const sc = scenarios.find(s => s.id === "cq-cool");
  const set = sc.script.find(o => o.op === "ghostSet");
  const plain = { ...sc, ticks: set.t, script: sc.script.filter(o => o.t < set.t) };
  const w = runScenario(Core, plain).world;
  const h = w.heroes[HERO];
  console.log("cq-cool hero " + HERO + " at tick " + w.tick + ": x " + h.x / w.SCALE + " y " + h.y / w.SCALE);
}

// cl-pac-1's rnd draw count after each tick, from the test side (a spy on
// stepTick); the core under test is the one --core loads.
// bombs (2026-11-18): 300 -> 400 ticks. The bomb box's draws at attempt tick
// 0 (Ruling 5: after the energizer, 2 draws per try) shift the wander values;
// cl-pac-1's ghost then meets the hero early and chases / flees (no draws),
// so 300 ticks held only 9 distinct counts, under the tests' "the fixture
// has ghost decisions" guard (> 10); 400 ticks hold 15.
const RND_TICKS = 400;
const RND_SCENARIO = "cl-pac-1";
const RND_FILE = path.join(ROOT, "test-b0", "fixtures", "rnd-trace-" + RND_SCENARIO + ".json");
function rndTrace(Core) {
  const sc = { ...scenarios.find(s => s.id === RND_SCENARIO), ticks: RND_TICKS };
  const rn = [];
  const spy = { ...Core, createWorld(o) {
    const w = Core.createWorld(o), step = w.stepTick;
    w.stepTick = (...a) => { const r = step(...a); rn.push(JSON.parse(w.serialize()).rn); return r; };
    return w;
  } };
  runScenario(spy, sc);
  fs.writeFileSync(RND_FILE, JSON.stringify({ id: sc.id, seed: sc.opts.seed, ticks: RND_TICKS, rn }) + "\n");
  console.log("rnd trace", sc.id, "ticks", rn.length, "->", path.relative(ROOT, RND_FILE));
}

const PROBES = { "cq-cool-pos": cqCoolPos, "rnd-trace": rndTrace };

(async () => {
  const core = CORES[arg("core", "old")];
  if (!core) throw new Error("golden: unknown --core " + arg("core") + " (old|new)");
  const Core = await core.load();
  const probe = arg("probe", null);
  if (probe === null) return record(Core, core.dir, core.list);
  if (!PROBES[probe]) throw new Error("golden: unknown --probe " + probe);
  PROBES[probe](Core);
})().catch((e) => { console.error(e); process.exitCode = 1; });
