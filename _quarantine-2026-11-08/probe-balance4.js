// probe-balance4.js — трета матрица: държим 4 духа и стария bot1/knob комбинации.
"use strict";
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const { botCode2 } = require("./probe-bot2.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
const VARIANTS = [
  ["flee+dotSlow-bot2 (4G)", { scatterMode: "flee", dotSlow: true }, botCode2],
  ["flee+dotSlow-bot1 (4G)", { scatterMode: "flee", dotSlow: true }, botCode],
  ["flee+dotSlow+rep6k-bot1 (4G)", { scatterMode: "flee", dotSlow: true, respawnMs: 6000 }, botCode],
  ["flee+dotSlow+rep6k-bot2 (4G)", { scatterMode: "flee", dotSlow: true, respawnMs: 6000 }, botCode2],
  ["fleeP400+dotSlow+maxG3-bot2", { scatterMode: "flee", sctPeriod: 400, dotSlow: true, maxGhosts: 3 }, botCode2],
  ["WINcombo-repro-bot2", { scatterMode: "flee", maxGhosts: 3, dotSlow: true }, botCode2],
];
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
    lines.push("  s" + s + " " + w.state + " t=" + w.tick + " pct=" + pct.toFixed(1) + (w.loopErr ? " LOOP" : ""));
  }
  console.log(label + ": WIN=" + wins + " DEAD=" + dead + " TIMEOUT=" + to + " avgPct=" + (pctSum / 12).toFixed(1));
  for (const l of lines) console.log(l);
}
