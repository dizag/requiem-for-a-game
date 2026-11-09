// probe-balance6.js — финални кандидати: свивам scatter-прозореца (4G).
"use strict";
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const { botCode2 } = require("./probe-bot2.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
const VARIANTS = [
  ["A flee p300/w70 ds", { scatterMode: "flee", sctPeriod: 300, sctWindow: 70, dotSlow: true }],
  ["B flee p300/w100 ds", { scatterMode: "flee", sctPeriod: 300, sctWindow: 100, dotSlow: true }],
  ["C flee p300/w140 без ds", { scatterMode: "flee", sctPeriod: 300 }],
  ["D flee p300/w140 ds (репро на 7-те)", { scatterMode: "flee", sctPeriod: 300, dotSlow: true }],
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
