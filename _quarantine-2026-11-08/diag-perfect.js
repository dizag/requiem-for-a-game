// diag-perfect.js — контрола на измервателния уред (ПРАВИЛНО кодиране).
// Input-ът в ядрото е ОТНОСИТЕЛЕН: 0=право, 1=завой наляво, 2=надясно, 3=реверс
// (спрямо h.want). Първият вариант на тази сонда подаваше абсолютни посоки и
// затова героят се въртеше на място — резултатите бяха невалидни.
// Цел: винаги към най-близката останала точка, без да гледам духове.
const { createWorld, SCALE } = require("./pacman-core.js");
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];

function toCode(h, wantDi){
  const diff = (wantDi - h.want + 4) % 4;
  if (diff === 0) return 0;
  if (diff === 1) return 2;      // наляво спрямо want
  if (diff === 3) return 1;      // надясно
  return 3;                      // реверс
}

function collectBot(w, i){
  const h = w.heroes[i];
  if (!h.alive) return 0;
  const sx = Math.round(h.x / SCALE), sy = Math.round(h.y / SCALE);
  if (!w.cell(sx, sy)) return 0;
  const seen = new Set([sx + "," + sy]);
  let fr = [[sx, sy, -1]];
  let goal = null;
  for (let d = 0; d < 400 && fr.length && goal === null; d++){
    const nx2 = [];
    for (const [x, y, first] of fr){
      for (let di = 0; di < 4; di++){
        const nx = x + DIRS[di][0], ny = y + DIRS[di][1], k = nx + "," + ny;
        if (seen.has(k) || !w.cell(nx, ny)) continue;
        const f = first < 0 ? di : first;
        if (w.dots.has(nx * 1000 + ny)){ goal = f; break; }
        seen.add(k); nx2.push([nx, ny, f]);
      }
      if (goal !== null) break;
    }
    fr = nx2;
  }
  if (goal === null) return 0;
  const code = toCode(h, goal);
  return code;
}

const fs = require("fs");
const FIXMAP = process.argv[2] === "fix"
  ? fs.readFileSync(__dirname + "/mazes/pacman-28x31.txt", "utf8") : null;
const label = FIXMAP ? "фиксираната 28x31" : "random 50x70";
for (const ghostless of [true, false]){
  let wins = 0, stalls = 0, line = [];
  for (let s = 1; s <= 12; s++){
    const opts = { seed: s * 7919, nHeroes: 1 };
    if (FIXMAP) opts.layout = FIXMAP;
    else Object.assign(opts, { cols: 50, rows: 70, density: 0.15 });
    const w = createWorld(opts);
    const d0 = w.dots.size;
    w.start();
    if (ghostless){ w.ghosts.length = 0; w.spawnQueue.length = 0; }
    while (w.state === "play" && w.tick < 200000) w.stepTick([collectBot(w, 0)]);
    const pct = +((d0 - w.dots.size) / d0 * 100).toFixed(1);
    if (w.state === "win") wins++;
    if (w.state === "play") stalls++;
    line.push(pct + (w.state === "win" ? "W" : w.state === "play" ? "S" : "D"));
  }
  console.log(`ПЕРФЕКТЕН колекционер, ${label}, ${ghostless ? "БЕЗ духове" : "с духове  "}: ` +
              `победи ${wins}/12, заседнали ${stalls}`);
  console.log("   ", line.join(" "));
}