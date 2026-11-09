// debug-fright.js —where умира омнишънт ботът на фиксираната карта.
// Печата последните 25 тика преди смъртта: pow, духове, разстояния, дали
// ботът е бил в flee режим. + контекст на тика на смъртта.
"use strict";
const fs = require("fs");
const { createWorld, SCALE } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
const seeds = [42, 7919, 15838, 31676];
for (const seed of seeds){
  const w = createWorld({ seed, layout: MAP });
  w.start();
  const hist = [];
  while (w.state === "play" && w.tick < 60000){
    const h = w.heroes[0];
    const code = botCode(w, 0);
    const gInfo = w.ghosts.map(g => ({
      d: +(Math.abs(g.x - h.x) / SCALE + Math.abs(g.y - h.y) / SCALE).toFixed(1),
      frt: !!w.frt, eaten: !!g.eaten }));
    hist.push({ t: w.tick, pow: h.pow > 0, code, gInfo, dots: w.dots.size });
    w.stepTick([code]);
  }
  const h = w.heroes[0];
  console.log("=== seed " + seed + " — state=" + w.state + " tick=" + w.tick +
              " dots=" + (w.dots0 - w.dots.size) + "/" + w.dots0 +
              " alive=" + h.alive + " score=" + h.score);
  const tail = hist.slice(-25);
  for (const r of tail)
    console.log("t" + r.t + " pow=" + r.pow + " code=" + r.code +
      " dots=" + r.dots + " ghostD=[" + r.gInfo.map(g =>
        (g.eaten ? "E" : g.frt ? "f" : "") + g.d).join(" ") + "]");
}
