// diag-frozen.js — какво точно държи хероя на място в заседналите игри.
const { createWorld, SCALE } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const seed = +process.argv[2] || 63352;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]], DN = ["нагоре","надясно","надолу","наляво"];

const w = createWorld({ seed, nHeroes: 1, cols: 50, rows: 70, density: 0.15 });
const dots0 = w.dots.size;
w.start();
while (w.state === "play" && w.tick < 200000) w.stepTick([botCode(w, 0)]);

const h = w.heroes[0];
const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);
const atCenter = (h.x === cx * SCALE && h.y === cy * SCALE);
console.log(`seed ${seed}: довършени ${((dots0-w.dots.size)/dots0*100).toFixed(1)}%, заседнал на cell (${cx},${cy})`,
            atCenter ? "НА ЦЕНТЪР" : "МЕЖДУ КЛЕТКИ", "moving=" + h.moving,
            "h=" + DN[h.h] + ", want=" + DN[h.want]);
for (let i = 0; i < 4; i++){
  const nx = cx + DIRS[i][0], ny = cy + DIRS[i][1];
  const open = w.cell(nx, ny);
  const gd = Math.min(...w.ghosts.map(g => Math.abs(g.x/SCALE - cx) + Math.abs(g.y/SCALE - cy))).toFixed(1);
  console.log(`   ${DN[i]}: ${open ? "ОТВОРЕНА" : "стена"} (клетка ${nx},${ny})`);
}
console.log("   духове в килима: " + w.ghosts.map(g => `${g.ci}(${(g.x/SCALE).toFixed(1)},${(g.y/SCALE).toFixed(1)})`).join(" "));
// коя е следващата точка и колко е далеч
let best = null;
for (const [k, v] of w.dots){ if (!best || v.d < best.d) best = { k, d: v.d }; }
console.log(`   остават ${w.dots.size} точки; най-близката на ${best ? best.d : "-"} клетки`);
// какво боти дава за хероя в последните 2000 тика (заключен ли е в един избор?)
const picks = [];
for (let t = 0; t < 2000; t++) picks.push(botCode(w, 0));
console.log("   изборите на бота в края (една и съща стойност = капан в логиката му):",
            JSON.stringify(picks.slice(0, 12)));