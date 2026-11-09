// probe-balance3.js — втора матрица: scatter flee vs walk, spawn разреден.
"use strict";
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const { botCode2 } = require("./probe-bot2.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
const VARIANTS = [
  ["walk-bot2(реф)", {}, botCode2],
  ["flee-bot2", { scatterMode: "flee" }, botCode2],
  ["flee+respawn6k-bot2", { scatterMode: "flee", respawnMs: 6000 }, botCode2],
  ["flee+maxG3-bot2", { scatterMode: "flee", maxGhosts: 3 }, botCode2],
  ["flee+maxG3+dotSlow-bot2", { scatterMode: "flee", maxGhosts: 3, dotSlow: true }, botCode2],
  ["flee+dotSlow+respawn6k+maxG3-bot2", { scatterMode: "flee", dotSlow: true, respawnMs: 6000, maxGhosts: 3 }, botCode2],
];
const t0 = Date.now();
for (const [label, opts, bot] of VARIANTS) {
  let wins = 0, dead = 0, to = 0, pctSum = 0;
  const lines = [];
  for (let s = 1; s <= 12; s++) {
    const w = createWorld(Object.assign({ seed: s * 7919, layout: MAP }, opts));
    w.start();
    while (w.state === "play" && w.tick < 60000) w.stepTick([bot(w, 0)]);
    const pct = 100 * (w.dots0 - w.dots.size) / w.dots0;
    pctSum += pct;
    if (w.state === "win") wins++;
    else if (!w.heroes[0].alive) dead++;
    else to++;
    lines.push("  s" + s + " " + w.state + " t=" + w.tick + " pct=" + pct.toFixed(1) +
               (w.loopErr ? " LOOP" : ""));
  }
  console.log(label + ": WIN=" + wins + " DEAD=" + dead + " TIMEOUT=" + to + " avgPct=" + (pctSum/12).toFixed(1) + " [" + ((Date.now()-t0)/1000|0) + "s]");
  for (const l of lines) console.log(l);
}
