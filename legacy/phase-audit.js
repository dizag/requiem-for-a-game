// phase-audit.js — задната врата на фикс-а.
// Въпрос 1: има ли НЕОСОВИ сегменти у духовете (G0/G1/G2) — трябва 0.
// Въпрос 2: може ли actor да остане ТРАЙНО спрян (moving=false завинаги),
// след като resumeCheck вече не позволява диагонален изход. Ако да → фикс-ът
// е заменил един бъг с друг (заседнала игра).
const CORE = process.argv[2] || "_instr_core.js";
const { createWorld } = require("./" + CORE);
console.log("### core = " + CORE);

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

function run(label, seed, nHeroes, maxTicks){
  const w = createWorld({ seed, nHeroes });
  w.trace = [];
  w.start();
  const rand = rng(seed * 7 + nHeroes);
  let stuckTicks = 0;                       // тикове, в които НИКОЙ не мърда
  while (w.state === "play" && w.tick < maxTicks){
    w.stepTick(makeFrame(rand, nHeroes));
    if (!w.heroes.some(h => h.moving)) stuckTicks++;
  }
  // неосови сегменти по актьор (Marker-ите имат x0===x1, та се самоотфърлят)
  const off = new Map();
  let stops = 0;
  for (const s of w.trace){
    if (s[0] !== s[2] && s[1] !== s[3]){
      off.set(s[6], (off.get(s[6]) || 0) + 1);
    }
    if (String(s[8]).startsWith("STOP")) stops++;
  }
  // засядане: actor, който в ПОСЛЕДНИТЕ 200 тикове никога не е мърдал
  const tail = w.trace.filter(s => s[5] > w.tick - 200 && !String(s[8]).startsWith("STOP")
                                  && (s[0] !== s[2] || s[1] !== s[3]));
  const movers = new Set(tail.map(s => s[6]));
  const frozen = [...w.heroes.filter(h => h.alive).map(h => "H" + h.id),
                  ...w.ghosts.map(g => "G" + g.ci)].filter(t => !movers.has(t));
  const offList = [...off.entries()].map(([k, v]) => k + ":" + v).join(" ") || "няма";
  console.log(`${label} seed${seed} N=${nHeroes}: спрени опита ${stops}, ` +
              `неоси ${offList}, заседнали в опашката ${frozen.join(",") || "няма"}, ` +
              `напълно неподвижни тикове ${stuckTicks}, състояние ${w.state} @tick${w.tick}`);
  return { off, frozen };
}

const cases = [
  ["N1", 11, 1, 2000], ["N1", 7, 1, 2000],
  ["N4", 1, 4, 3000], ["N4", 2, 4, 3000], ["N4", 3, 4, 3000],
  ["N4", 4, 4, 3000], ["N4", 5, 4, 3000], ["N4", 6, 4, 3000],
  ["N32", 7, 32, 1200], ["N32", 8, 32, 1200]
];
let bad = 0;
for (const [l, s, n, t] of cases){
  const r = run(l, s, n, t);
  if (r.off.size || r.frozen.length) bad++;
}
console.log(bad === 0 ? "\n=> ЧИСТО: 0 неосови сегмента (hero И духове), 0 заседнали."
                      : `\n=> ИМА ПРОБЛЕМ в ${bad} кейса.`);
process.exit(bad === 0 ? 0 : 1);