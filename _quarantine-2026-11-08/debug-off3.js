// debug-off3.js — проучител №3: ПЪРВОИЗТОЧНИКЪТ на off-axis състоянието.
// Намира ПЪРВИЯ момент, в който actor влиза в advance с двете координати
// извън центъра (DIRTY), и печата събитията ПРЕДИ него — там е коренът.
const { createWorld } = require("./_instr_core.js");

function rng(seed){
  let a = seed >>> 0;
  return function(){
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function makeFrame(rand, nHeroes){
  const f = [];
  for (let i = 0; i < nHeroes; i++){
    const r = rand();
    f.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
  }
  return f;
}
const fmt = v => (v / 1000).toFixed(3);
const S = 1000;

function run(label, seed, nHeroes, maxTicks, nPrev){
  const w = createWorld({ seed, nHeroes });
  w.trace = [];
  w.start();
  const rand = rng(seed * 7 + nHeroes);
  while (w.state === "play" && w.tick < maxTicks){
    w.stepTick(makeFrame(rand, nHeroes));
  }
  // първият DIRTY за всеки actor + бройки
  const firstIdx = new Map();
  let nDirty = 0, nOff = 0;
  w.trace.forEach((s, i) => {
    if (s[8] === "DIRTY"){
      nDirty++;
      if (!firstIdx.has(s[6])) firstIdx.set(s[6], i);
    }
    if (s[0] !== s[2] && s[1] !== s[3]) nOff++;
  });
  console.log(`\n### ${label} seed${seed} N=${nHeroes}: неоси ${nOff}, ` +
              `DIRTY събития ${nDirty}, засегнати актьори ${firstIdx.size}`);
  for (const [tag, i] of firstIdx){
    console.log(`\n  >>> ПЪРВИ DIRTY на ${tag} @ trace[${i}] ` +
                `tick${w.trace[i][5]}: (${fmt(w.trace[i][0])},${fmt(w.trace[i][1])})`);
    for (let k = Math.max(0, i - nPrev); k < i; k++){
      const p = w.trace[k];
      console.log(`   [${k}] tick${p[5]} ${String(p[8]).padEnd(12)} h=${p[7]} ` +
                  `(${fmt(p[0])},${fmt(p[1])}) -> (${fmt(p[2])},${fmt(p[3])})`);
    }
    for (let k = i; k < Math.min(w.trace.length, i + 3); k++){
      const p = w.trace[k];
      console.log(`   [${k}] >>>tick${p[5]} ${String(p[8]).padEnd(12)} h=${p[7]} ` +
                  `(${fmt(p[0])},${fmt(p[1])}) -> (${fmt(p[2])},${fmt(p[3])})`);
    }
  }
  return nOff;
}

const target = process.argv[2] || "n4-1";
const cases = {
  "n4-1": ["N4", 1, 4, 3000], "n4-3": ["N4", 3, 4, 3000],
  "n4-4": ["N4", 4, 4, 3000], "n4-5": ["N4", 5, 4, 3000],
  "n32-7": ["N32", 7, 32, 1200]
};
const c = cases[target];
run(c[0], c[1], c[2], c[3], Number(process.argv[3] || 12));
process.exit(0);
