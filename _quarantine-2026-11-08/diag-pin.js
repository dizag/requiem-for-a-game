// diag-pin.js — едрия ли е положението, или трещи напред-назад?
// Пуска заседналата игра и печата точните единици на хероя за последните 40 тика.
const { createWorld, SCALE } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const seed = +process.argv[2] || 63352;

const w = createWorld({ seed, nHeroes: 1, cols: 50, rows: 70, density: 0.15 });
w.start();
const tail = [];
while (w.state === "play" && w.tick < 200000){
  w.stepTick([botCode(w, 0)]);
  const h = w.heroes[0];
  tail.push({ t: w.tick, x: +(h.x).toFixed(2), y: +(h.y).toFixed(2),
              mv: h.moving, h: h.h, want: h.want });
  if (tail.length > 60) tail.shift();
}
console.log(`seed ${seed}: последни тикове:`);
for (const r of tail.slice(-40))
  console.log(`  t${r.t} x=${r.x} y=${r.y} moving=${r.mv} h=${r.h} want=${r.want}`);
const moved = new Set(tail.map(r => r.x + "," + r.y));
console.log(`уникални позиции в последните ${tail.length} тика: ${moved.size}`);