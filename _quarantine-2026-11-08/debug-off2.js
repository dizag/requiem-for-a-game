// debug-off2.js — проучител №2: КОРИДНАТА история преди първия неосов сегмент.
// Печата последните 20 сегмента на дадения actor, за да се види кога е
// излязъл от центъра на алеята (perpendicular offset) и кое е първопричината.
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

function run(label, seed, nHeroes, maxTicks, nPrev){
  const w = createWorld({ seed, nHeroes });
  w.trace = [];
  w.start();
  const rand = rng(seed * 7 + nHeroes);
  while (w.state === "play" && w.tick < maxTicks){
    w.stepTick(makeFrame(rand, nHeroes));
  }
  const seq = new Map();
  const off = [];
  for (const s of w.trace){
    const tag = s[6];
    if (!seq.has(tag)) seq.set(tag, []);
    const arr = seq.get(tag);
    if (s[0] !== s[2] && s[1] !== s[3]) off.push({ s, prev: arr.slice(-nPrev) });
    arr.push(s);
  }
  console.log(`\n### ${label} seed${seed} N=${nHeroes}: неоси ${off.length}`);
  for (const o of off){
    const [x0, y0, x1, y1, side, tick, tag, h, bch, eaten] = o.s;
    console.log(`\n  >>> ${tag} tick${tick} bch=${bch} eaten=${eaten} h=${h} ` +
                `(${fmt(x0)},${fmt(y0)}) -> (${fmt(x1)},${fmt(y1)}) d=(${x1-x0},${y1-y0})`);
    let i = 0;
    for (const p of o.prev){
      const gap = (i === o.prev.length - 1) ? "" : "";
      console.log(`      tick${p[5]} bch=${p[8]} eaten=${p[9]} h=${p[7]} ` +
                  `(${fmt(p[0])},${fmt(p[1])}) -> (${fmt(p[2])},${fmt(p[3])})`);
      i++;
    }
  }
  return off.length;
}

const target = process.argv[2] || "n4-1";
const cases = {
  "n4-1": ["N4", 1, 4, 3000], "n4-3": ["N4", 3, 4, 3000],
  "n4-4": ["N4", 4, 4, 3000], "n4-5": ["N4", 5, 4, 3000],
  "n32-7": ["N32", 7, 32, 1200]
};
const c = cases[target];
run(c[0], c[1], c[2], c[3], Number(process.argv[3] || 20));
process.exit(0);