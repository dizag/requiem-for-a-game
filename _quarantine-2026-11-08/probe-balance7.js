// probe-balance7.js — баланс наDefaultАRenata (без layout): winnable ли е default
// святът за омнишънт бот? A/B по maxGhosts — knob-ът ВЕЩЕ е в core-а, не добавям нов.
// Формат като probe-balance6: WIN/DEAD/TIMEOUT + avgPct по 12 seed-а.
"use strict";
const { createWorld } = require("./pacman-core.js");
const { botCode2 } = require("./probe-bot2.js");
const VARIANTS = [
  ["A default (5 духа cap)", {}],
  ["B maxGhosts=4", { maxGhosts: 4 }],
  ["C maxGhosts=3", { maxGhosts: 3 }],
  ["D maxGhosts=3 + scatter walk", { maxGhosts: 3, scatterMode: "walk" }],
];
const MAXT = +(process.env.MAXT || 60000);
const SEEDS = +(process.env.SEEDS || 12);
for (const [label, opts] of VARIANTS) {
  let wins = 0, dead = 0, to = 0, pctSum = 0, tSum = 0;
  const lines = [];
  for (let s = 1; s <= SEEDS; s++) {
    const w = createWorld(Object.assign({ seed: s * 7919 }, opts));
    w.start();
    while (w.state === "play" && w.tick < MAXT) w.stepTick([botCode2(w, 0)]);
    const pct = 100 * (w.dots0 - w.dots.size) / w.dots0;
    pctSum += pct; tSum += w.tick;
    if (w.state === "win") wins++;
    else if (!w.heroes[0].alive) dead++;
    else to++;
    lines.push("  s" + s + " " + w.state + " t=" + w.tick + " dots0=" + w.dots0 +
               " pct=" + pct.toFixed(1) + (w.loopErr ? " LOOP" : ""));
  }
  console.log(label + ": WIN=" + wins + " DEAD=" + dead + " TIMEOUT=" + to +
              " avgPct=" + (pctSum / SEEDS).toFixed(1) + " avgT=" + (tSum / SEEDS | 0));
  for (const l of lines) console.log(l);
}
