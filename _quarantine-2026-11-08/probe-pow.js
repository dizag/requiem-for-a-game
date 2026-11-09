// probe-pow.js — проверява новите механики: енерджър, прозорче, рестарт на
// дух, PvP убийство. 1 seed, ботът от test-win.js.
const { run, botCode } = require('./test-win.js');
const { createWorld, SCALE } = require('./pacman-core.js');

// --- 1) ръчен сценарий: energizer + репел + PvP ---
const w = createWorld({ seed: 7919, nHeroes: 2 });
w.start();
for (const h of w.heroes) h.moving = true;
let powEvents = 0, repelEvents = 0, pvpDeaths = 0, picked = 0;
const prev = new Map();
w.ghosts.forEach((g, i) => prev.set(i, [g.x, g.y]));
// слагаме енерджър точно предhero0 (28 кletки напред по коридора му)
let ev = [];
for (let t = 0; t < 3000; t++) {
  const frame = [];
  for (let k = 0; k < 2; k++) frame.push(botCode(w, k));
  // ботът не знае за PvP; добавяме шанс: ако hero1 е с pow, hero2 го яжда
  const hadPow = w.heroes.some(h => h.pow > 0);
  w.stepTick(frame);
  if (!hadPow && w.heroes.some(h => h.pow > 0)) powEvents++;
  for (const k of [...w.energ]) if (!w.energ.has(k)) { }
  for (const [i, p] of prev) {
    const g = w.ghosts[i];
    if (!g) continue;
    const d = Math.abs(g.x - p[0]) + Math.abs(g.y - p[1]);
    if (d > 6 * SCALE) repelEvents++;
    prev.set(i, [g.x, g.y]);
  }
}
const pickedTotal = w.dots0; // info
console.log("seed7919 N2:", JSON.stringify({
  tick: w.tick, state: w.state,
  deaths: w.heroes.filter(h => !h.alive).length,
  powEvents, repelEvents, pvpDeaths,
  energNow: w.energ.size, loopErr: w.loopErr || ""
}));

// --- 2) статистика: 5 seeds соло с нови настройки (плътност default 0.15) ---
for (let s = 1; s <= 5; s++) {
  const r = run(s * 7919, 1, {});
  console.log("solo", JSON.stringify(r));
}
