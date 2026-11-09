// debug-off1.js — проучител №1 за неосовите сегменти (HANDOFF v4 стъпка 1).
// Пуска същите сценарии като test-dual, но с разширен trace (tick, actor,
// branch, heading) и разпечатва ВСЕКИ неосов сегмент с неговите предходници.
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

function run(label, seed, nHeroes, maxTicks, showAll){
  const w = createWorld({ seed, nHeroes });
  w.trace = [];
  w.start();
  const rand = rng(seed * 7 + nHeroes);
  while (w.state === "play" && w.tick < maxTicks){
    w.stepTick(makeFrame(rand, nHeroes));
  }
  // групиране по actor, за да имаме предишни сегменти
  const seq = new Map();
  const off = [];
  w.trace.forEach((s, i) => {
    const tag = s[6];
    if (!seq.has(tag)) seq.set(tag, []);
    const arr = seq.get(tag);
    if (s[0] !== s[2] && s[1] !== s[3]) off.push({ i, s, prev: arr.slice(-4) });
    arr.push(s);
  });
  console.log(`\n### ${label} seed${seed} N=${nHeroes}: ${w.trace.length} сегмента, ` +
              `неоси ${off.length}`);
  for (const o of (showAll ? off : off.slice(0, 6))){
    const [x0, y0, x1, y1, side, tick, tag, h, bch, eaten] = o.s;
    console.log(`  ${tag} tick${tick} bch=${bch} eaten=${eaten} h=${h} ` +
                `(${fmt(x0)},${fmt(y0)}) -> (${fmt(x1)},${fmt(y1)}) ` +
                `d=(${x1 - x0},${y1 - y0})`);
    for (const p of o.prev){
      console.log(`      предходен: tick${p[5]} bch=${p[8]} h=${p[7]} ` +
                  `(${fmt(p[0])},${fmt(p[1])}) -> (${fmt(p[2])},${fmt(p[3])})`);
    }
  }
  return { label, seed, nHeroes, off: off.length };
}

const res = [];
res.push(run("N32", 7, 32, 1200, true));   // 46 неоси в гейтла
console.log("\n" + JSON.stringify(res));
process.exit(0);
