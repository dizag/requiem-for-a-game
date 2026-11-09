// diag-stall.js — защо N=1 играта не свършва: орбита на бота или geographicno заседане?
// Аргумент: seed (от test-win: 63352 и 95028 дадоха play @200000).
const { createWorld, SCALE } = require("./pacman-core.js");
const { botCode } = require("./test-win.js");
const seed = +process.argv[2] || 63352;
const MAXT = Number(process.env.MAXT || 200000);

const w = createWorld({ seed, nHeroes: 1, cols: 50, rows: 70, density: 0.15 });
const dots0 = w.dots.size;
w.start();
const hist = [];                        // [tick, cellX, cellY] за хероя
while (w.state === "play" && w.tick < MAXT){
  w.stepTick([botCode(w, 0)]);
  const h = w.heroes[0];
  if (w.tick > MAXT - 20000 && h) hist.push([w.tick, Math.round(h.x / SCALE), Math.round(h.y / SCALE)]);
}
console.log(`seed ${seed}: състояние ${w.state} @${w.tick}, довършени ${((dots0 - w.dots.size) / dots0 * 100).toFixed(1)}% от ${dots0} точки`);

// път, изминат в последните 20000 тика
let dist = 0;
for (let i = 1; i < hist.length; i++)
  dist += Math.abs(hist[i][1] - hist[i-1][1]) + Math.abs(hist[i][2] - hist[i-1][2]);
const cells = new Set(hist.map(h => h[1] + "," + h[2]));
console.log(`изминат път: ${dist} клетки, различни клетки: ${cells.size}, общо обходени: ${hist.length}`);

// търси периодичен цикъл (орбита) с период 4..400
const tail = hist.slice(-4000).map(h => h[1] + "," + h[2]);
for (let p = 4; p <= 400; p++){
  if (tail.length < 2 * p) break;
  let ok = true;
  for (let i = tail.length - p; i < tail.length && ok; i++)
    if (tail[i] !== tail[i - p]) ok = false;
  if (ok){ console.log(`=> ОРБИТА с период ${p} клетки: ${tail.slice(-p).join(" -> ")}`); process.exit(0); }
}
console.log(dist < 50 ? "=> ХЕРОЪТ Е ЗАСЕДНАЛ (път < 50 клетки за 20000 тика)."
                      : "=> няма чист цикъл; движени се, но не довършва.");