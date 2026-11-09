// probe-length.js — довършват ли се随机-уандър игрите при новия core, и кога
// Пуска се и от проекта, и от scratch/pre (взема core от ../ Relative).
const { createWorld } = require("./pacman-core.js");
function prng(seed){ let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ a; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
for (const [seed, N] of [[7, 2], [7, 4], [13, 8], [7, 16]]){
  const w = createWorld({ seed, nHeroes: N });
  w.start();
  const rnd = prng(seed * 31 + N);
  const tl = [];
  for (let t = 0; t < 60008; t++){
    const row = [];
    for (let p = 0; p < N; p++){ const r = rnd(); row.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0); }
    tl.push(row);
  }
  let t = 0, freeze0 = 0;
  for (; t < 60000 && w.state === "play"; t++){
    w.stepTick(tl[t]);
    if (t === 2508) freeze0 = w.heroes.filter(h => h.alive).length;
  }
  console.log(`seed${seed} N${N}: state=${w.state} до ${t} тика (на 2508 живи=${freeze0}/${N}), края на живи=${w.heroes.filter(h => h.alive).length}`);
}
process.exit(0);
