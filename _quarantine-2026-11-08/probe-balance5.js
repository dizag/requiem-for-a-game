// probe-balance5.js — само 4 духа (цел: без промяна на оригиналната схема).
"use strict";
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const { botCode2 } = require("./probe-bot2.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
const VARIANTS = [
  ["flee-p400-bot2 4G", { scatterMode: "flee", sctPeriod: 400 }],
  ["flee-p400-ds-bot2 4G", { scatterMode: "flee", sctPeriod: 400, dotSlow: true }],
  ["flee-p300-ds-bot2 4G", { scatterMode: "flee", sctPeriod: 300, dotSlow: true }],
  ["flee-p400-ds-rep6-bot2 4G", { scatterMode: "flee", sctPeriod: 400, dotSlow: true, respawnMs: 6000 }],
];
for (const [label, opts] of VARIANTS) {
  let wins = 0, dead = 0, to = 0, pctSum = 0;
  const lines = [];
  for (let s = 1; s <= 12; s++) {
    const w = createWorld(Object.assign({ seed: s * 7919, layout: MAP }, opts));
    w.start();
    while (w.state === "play" && w.tick < 60000) w.stepTick([botCode2(w, 0)]);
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
