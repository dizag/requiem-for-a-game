// diag-reach.js — останалите точки достижими ли са от хероя?
// Ако НЕ са => проблем в генерирането на арената (джобове). Ако ДА => ботът е слаб.
// w.dots е Set от ключове x*1000 + y.
const { createWorld, SCALE } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
const key = (x,y) => x + "," + y;

for (const seed of [63352, 95028]){
  const w = createWorld({ seed, nHeroes: 1, cols: 50, rows: 70, density: 0.15 });
  const dots0 = w.dots.size;
  w.start();
  while (w.state === "play" && w.tick < 200000) w.stepTick([botCode(w, 0)]);
  const h = w.heroes[0];
  const sx = Math.round(h.x / SCALE), sy = Math.round(h.y / SCALE);
  const seen = new Set([key(sx, sy)]);
  let fr = [[sx, sy]];
  for (let d = 0; d < 500 && fr.length; d++){
    const nx2 = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const nx = x + dx, ny = y + dy, k = key(nx, ny);
      if (!seen.has(k) && w.cell(nx, ny)){ seen.add(k); nx2.push([nx, ny]); }
    }
    fr = nx2;
  }
  const dots = [...w.dots].map(k => [Math.floor(k / 1000), k % 1000]);
  const reach = dots.filter(([x, y]) => seen.has(key(x, y))).length;
  console.log(`seed ${seed}: заседна на ${((dots0-w.dots.size)/dots0*100).toFixed(1)}%; ` +
              `останали точки ${dots.length}, ДОСТИЖИМИ от хероя: ${reach}, ` +
              `НЕДОСТЪПНИ: ${dots.length - reach}; достижими клетки общо: ${seen.size}`);
  const far = dots.filter(([x, y]) => !seen.has(key(x, y)));
  if (far.length) console.log("   примери недостижими:", far.slice(0, 8).map(([x,y]) => `(${x},${y})`).join(" "));
}