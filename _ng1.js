// Един заседнал кейс без духове: какво прави хероя в края.
const { createWorld, SCALE } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const seed = +process.argv[2] || 7919;
const w = createWorld({ seed, nHeroes: 1, cols: 50, rows: 70, density: 0.15 });
const d0 = w.dots.size;
w.start(); w.ghosts.length = 0; w.spawnQueue.length = 0;
const tail = [];
while (w.state === "play" && w.tick < 200000){
  w.stepTick([botCode(w, 0)]);
  const h = w.heroes[0];
  tail.push([w.tick, h.x, h.y, h.moving, h.h, h.want]);
  if (tail.length > 40) tail.shift();
}
console.log(`seed ${seed}: ${w.state} @${w.tick}, ${((d0-w.dots.size)/d0*100).toFixed(1)}%, духове ${w.ghosts.length}`);
const h = w.heroes[0];
console.log("херой:", JSON.stringify({x:h.x,y:h.y,moving:h.moving,h:h.h,want:h.want,alive:h.alive}));
for (const r of tail.slice(-18)) console.log("  t"+r[0], "x="+r[1], "y="+r[2], "mv="+r[3], "h="+r[4], "want="+r[5]);
const uniq = new Set(tail.map(r => r[1]+","+r[2]));
console.log("уникални позиции в последните", tail.length, "тика:", uniq.size);
