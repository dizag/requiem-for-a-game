/* debug-бот v3 ghostless: къде се мотае? */
const { createWorld, SCALE } = require('./pacman-core.js');
const { botCode } = require('./test-win.js');
const w = createWorld({ seed: 7919, nHeroes: 1 });
w.ghosts.length = 0; w.spawnQueue.length = 0;
w.start();
let lastDot = -1, stuck = 0, maxStuck = 0, stuckPos = '';
let x = w.heroes[0].x / SCALE, y = w.heroes[0].y / SCALE;
for (let t = 0; t < 200000 && w.state === 'play'; t++) {
  const code = botCode(w, 0);
  const before = w.dots.size;
  w.stepTick([code]);
  const h = w.heroes[0];
  if (w.dots.size < before) {
    if (stuck > maxStuck) { maxStuck = stuck; stuckPos = `${x.toFixed(1)},${y.toFixed(1)}@${t - stuck}`; }
    stuck = 0; x = h.x / SCALE; y = h.y / SCALE;
  } else {
    const d = Math.abs(h.x / SCALE - x) + Math.abs(h.y / SCALE - y);
    if (d > 6) { if (stuck > maxStuck) { maxStuck = stuck; stuckPos = `${x.toFixed(1)},${y.toFixed(1)}@${t - stuck}`; } stuck = 0; x = h.x / SCALE; y = h.y / SCALE; }
    else stuck++;
  }
  if (t % 20000 === 0) {
    console.log(`t=${t} pos=${(h.x / SCALE).toFixed(1)},${(h.y / SCALE).toFixed(1)} eaten=${w.dots0 - w.dots.size}/${w.dots0} mov=${h.moving}`);
  }
}
if (stuck > maxStuck) { maxStuck = stuck; stuckPos = `${x.toFixed(1)},${y.toFixed(1)}`; }
console.log('DONE', w.state, 't=', w.tick, 'eaten=', w.dots0 - w.dots.size, '/', w.dots0,
  'maxWanderTicks=', maxStuck, 'lastLongWanderStart=', stuckPos);
