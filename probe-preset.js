// probe-preset.js — винируемост на PRESET карта с bot3 v6 (NOT a gate — INFO).
// Употреба: MAP=mazes/weave-50x70.txt MAXT=25000 SEEDS=8 node probe-preset.js
// Цел: доказва, чеpreset-ът не е твърд/чуплив за играч по-силен от бота.
"use strict";
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const { makeBot } = require("./test-bot3.js");
const MAXT = +(process.env.MAXT || 25000);
const SEEDS = +(process.env.SEEDS || 8);
const FILE = process.env.MAP || "mazes/weave-50x70.txt";
// the old core knows no T: the map's towers come as o (tools/maps.cjs)
const layout = require("./tools/maps.cjs").oldCoreText(fs.readFileSync(FILE, "utf8"));
let wins = 0, dead = 0, to = 0, pctSum = 0, tSum = 0;
for (let s = 1; s <= SEEDS; s++) {
  const w = createWorld({ layout, seed: s * 7919 });
  w.start();
  const bot = makeBot(w);
  let t = 0;
  while (w.state === "play" && t < MAXT) { w.stepTick([bot() | 0]); t++; }
  const pct = 100 * (w.dots0 - w.dots.size) / w.dots0;
  pctSum += pct; tSum += t;
  if (w.state === "win") wins++;
  else if (!w.heroes.some(h => h.alive)) dead++;
  else to++;
  console.log("  s" + s + " " + w.state + " t=" + t + " dots0=" + w.dots0 +
              " pct=" + pct.toFixed(1) + (w.loopErr ? " LOOP:" + w.loopErr : ""));
}
console.log(FILE + ": WIN=" + wins + " DEAD=" + dead + " TIMEOUT=" + to +
            " avgPct=" + (pctSum / SEEDS).toFixed(1) + " avgT=" + (tSum / SEEDS | 0));
