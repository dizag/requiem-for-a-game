/* debug-бот v2: путь +代码 histogram */
const { createWorld, SCALE } = require('./pacman-core.js');
const { botCode } = require('./test-win.js');
const w = createWorld({ seed: 7919, nHeroes: 1 });
w.start();
const hist = { c0: 0, c1: 0, c2: 0, c3: 0 };
let cells = 0;
let prev = [w.heroes[0].x / SCALE, w.heroes[0].y / SCALE];
const path = [];
for (let t = 0; t < 4000 && w.state === 'play'; t++) {
  const code = botCode(w, 0);
  hist['c' + code]++;
  w.stepTick([code]);
  const h = w.heroes[0];
  const cur = [w.heroes[0].x / SCALE, w.heroes[0].y / SCALE];
  cells += Math.abs(cur[0] - prev[0]) + Math.abs(cur[1] - prev[1]);
  if (t % 400 === 0) {
    console.log(`t=${t} pos=${cur[0].toFixed(2)},${cur[1].toFixed(2)}`,
      `h=${h.h} want=${h.want} mov=${h.moving} eaten=${w.dots0 - w.dots.size}/${w.dots0}`,
      `ghosts=${w.ghosts.length}`);
  }
  prev = cur;
}
console.log('hist', hist, 'travelled-cells', cells.toFixed(1));
