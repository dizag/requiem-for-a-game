/* замразено състояние: replay до 20000, после trace на 200 тика */
const { createWorld, SCALE } = require('./pacman-core.js');
const { botCode } = require('./test-win.js');
const w = createWorld({ seed: 7919, nHeroes: 1 });
w.ghosts.length = 0; w.spawnQueue.length = 0;
w.start();
for (let t = 0; t < 20000 && w.state === 'play'; t++) w.stepTick([botCode(w, 0)]);
const h = w.heroes[0];
console.log('замразено:', (h.x / SCALE).toFixed(2), (h.y / SCALE).toFixed(2), 'h=', h.h, 'want=', h.want);
for (let t = 20000; t < 20300 && w.state === 'play'; t++) {
  const code = botCode(w, 0);
  w.stepTick([code]);
  if (code !== 0 || t % 50 === 0) {
    const hh = w.heroes[0];
    console.log(t, 'code', code, 'pos', (hh.x / SCALE).toFixed(2) + ',' + (hh.y / SCALE).toFixed(2),
      'h', hh.h, 'want', hh.want, 'mov', hh.moving, 'eaten', w.dots0 - w.dots.size);
  }
}