// debug-pen.js — къде отиват разсейваните духове; има ли id по обектите
"use strict";
const fs = require("fs");
const { createWorld, SCALE } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const MAP = fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8");
const w = createWorld({ seed: 42, layout: MAP });
w.start();
console.log("ghost fields:", Object.keys(w.ghosts[0]).join(","));
let prev = new Map();   // ghost object -> {x,y}
for (let t = 0; t < 4000 && w.state === "play"; t++){
  const h = w.heroes[0];
  h.pow = 500;
  prev = new Map(w.ghosts.map(g => [g, { x: g.x, y: g.y }]));
  const gn = w.ghosts.length;
  w.stepTick([botCode(w, 0)]);
  for (const g of w.ghosts){
    const p0 = prev.get(g);
    if (!p0) continue;
    const dist = Math.abs(g.x - p0.x) + Math.abs(g.y - p0.y);
    if (dist > 6 * SCALE){
      const kx = Math.round(g.x / SCALE), ky = Math.round(g.y / SCALE);
      const near = w.gsawns.some(c => Math.abs(c[0] - kx) + Math.abs(c[1] - ky) <= 1);
      if (!near && t % 100 < 6)
        console.log(`t=${t} ГОЛЯМ скок извън кастинга: (${(p0.x/SCALE).toFixed(0)},${(p0.y/SCALE).toFixed(0)}) -> (${kx},${ky})`);
      if (near && t % 100 < 6)
        console.log(`t=${t} прибиране в кастинга: (${kx},${ky})`);
    }
  }
  if (w.ghosts.length !== gn)
    console.log(`t=${t} НОВ ДУХ пуснат: ${w.ghosts.length} брой, от (${(w.ghosts[w.ghosts.length-1].x/SCALE).toFixed(0)},${(w.ghosts[w.ghosts.length-1].y/SCALE).toFixed(0)})`);
  if (t % 800 === 0)
    console.log(`t=${t} духове=${w.ghosts.length} точки=${w.dots.size} състояние=${w.state}`);
}
