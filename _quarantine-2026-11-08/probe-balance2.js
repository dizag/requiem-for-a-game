// probe-balance2.js — матрица от баланс-варианти (стъпка 3 от HANDOFF v3).
// Един скрипт, последователно; не е гейт. Цел: WIN >= 1 при омнишънт бот.
"use strict";
const fs = require("fs");
const { createWorld } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const { botCode2 } = require("./probe-bot2.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");

const VARIANTS = [
  ["ctrl-scatter-bot1", {}, botCode],
  ["dotSlow-bot1", { dotSlow: true }, botCode],
  ["respawn6k-bot1", { respawnMs: 6000 }, botCode],
  ["scatter-off-bot1", { sctWindow: 0 }, botCode],
  ["scatter-bot2", {}, botCode2],
  ["dotSlow-bot2", { dotSlow: true }, botCode2],
  ["dotSlow+respawn6k-bot2", { dotSlow: true, respawnMs: 6000 }, botCode2],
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
  console.log(label + ": WIN=" + wins + " DEAD=" + dead + " TIMEOUT=" + to +
              " avgPct=" + (pctSum / 12).toFixed(1) + " [" + ((Date.now() - t0) / 1000 | 0) + "s]");
  for (const l of lines) console.log(l);
}
console.log("total " + ((Date.now() - t0) / 1000 | 0) + "s");
