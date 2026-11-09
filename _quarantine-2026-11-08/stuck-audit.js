// stuck-audit.js — задната врата на фикс-а.
// Ако херой стои неподвижен последните 200 тикове, причината може да е:
//  (a) съотборник го блокира (heroWall) — това е ПРАВИЛОТО "герой = стена";
//  (b) няма ОТВОРЕНА посока наоколо (заседнал в джоб с 1 отвор) — това е БЪГ;
//  (c) има отворена посока, но не я взима — фикс-ът е прекалено строг.
// Следи и глобалния замръзнал тик: ядрото спира духовете, ако никой не мърда.
const CORE = process.argv[2] || "pacman-core.js";
const { createWorld } = require("./" + CORE);
const S = 1000, DIRS = [[0,-1],[1,0],[0,1],[-1,0]];

function rng(seed){
  let a = seed >>> 0;
  return function(){
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(label, seed, nHeroes, maxTicks){
  const w = createWorld({ seed, nHeroes });
  w.start();
  const rand = rng(seed * 7 + nHeroes);
  const lastMove = new Map();          // id -> последен тик, в който е мърдал
  let globalFrozen = 0;
  while (w.state === "play" && w.tick < maxTicks){
    const before = new Map();
    for (const h of w.heroes) if (h.alive) before.set(h.id, [h.x, h.y, h.moving]);
    const frame = [];
    for (let i = 0; i < nHeroes; i++){
      const r = rand();
      frame.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
    }
    w.stepTick(frame);
    for (const h of w.heroes){
      if (!h.alive) continue;
      const b = before.get(h.id);
      if (!b) continue;
      if (b[0] !== h.x || b[1] !== h.y || !b[2]) lastMove.set(h.id, w.tick);
    }
    if (!w.heroes.some(h => h.moving)) globalFrozen++;
  }
  const stop = w.tick - 200;
  const stuck = w.heroes.filter(h => h.alive && (lastMove.get(h.id) || 0) < stop);
  const out = [];
  for (const h of stuck){
    const cx = Math.round(h.x / S), cy = Math.round(h.y / S);
    const atCenter = (h.x === cx * S && h.y === cy * S);
    // кое е свободно около ФАКТИЧЕСКИТЕ клетки, между които виси
    const ax = Math.floor(h.x / S), ay = Math.floor(h.y / S);
    const open = DIRS.map((d, i) => {
      const nx = atCenter ? cx + d[0] : ax + d[0], ny = atCenter ? cy + d[1] : ay + d[1];
      if (!w.cell(nx, ny)) return null;
      // има ли съотборник на пътя (същата проверка, която ядрото прави)
      const blocked = w.heroes.some(o => o !== h && o.alive &&
        Math.abs(o.x - h.x) < 480 && Math.abs(o.y - h.y) < 480);
      return { dir: i, blocked };
    }).filter(Boolean);
    out.push({
      id: h.id, позицията: [h.x / S, h.y / S], наЦентър: atCenter,
      посоки: open.length, блокираниОтГерои: open.filter(o => o.blocked).length,
      спрялОт: h.moving ? "движи се?!" : (!h.moving && !open.length ? "НИМА ОТВОР" :
        open.length && open.every(o => o.blocked) ? "ЗАГРАДЕН ОТ СЪОТБОРНИЦИ" : "има свободна"),
      последноДвижение: lastMove.get(h.id)
    });
  }
  console.log(`\n### ${label} seed${seed} N=${nHeroes} @tick${w.tick} ${w.state}: ` +
              `глобално замръзнали тикове ${globalFrozen}, заседнали ${stuck.length}`);
  for (const s of out) console.log("   ", JSON.stringify(s));
  return out;
}

let bad = 0;
for (const [l, s, n] of [["N32", 7, 32], ["N32", 8, 32], ["N32", 9, 32], ["N4", 4, 4]]){
  for (const x of run(l, s, n, 1200)) if (x.спрялОт === "НИМА ОТВОР" || x.спрялОт.startsWith("има свободна")) bad++;
}
console.log(bad === 0
  ? "\n=> Заседналите са ПОТиска от съотборници (правилото герой=стена), не безизходица."
  : `\n=> ${bad} заседания без изход — фикс-ът трябва да позволява завой в безизходица.`);
process.exit(bad === 0 ? 0 : 1);