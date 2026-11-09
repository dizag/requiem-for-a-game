// Диагностика 4: хващам СЪЗДАВАНЕТО на сегмент с цел-стена.
// Инструментирай advance(): след изчисляване на tx,ty — ако целта е
// WALL, а началната позиция е в отворена клетка -> запис + стек.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];

const TARGET = `    const dist = Math.abs(tx - m.x) + Math.abs(ty - m.y);`;
if (!script.includes(TARGET)){ console.log("TARGET-not-found"); process.exit(1); }
script = script.replace(TARGET, `    const dist = Math.abs(tx - m.x) + Math.abs(ty - m.y);
    if (globalThis.__CHK) globalThis.__CHK(m, tx, ty);`);

const window = {};
eval(script);
const P = window.__PAC;

// Пускаме играта с ПРАВИЛНИЯ хук: преди всяка стъпка записваме позициите.
// Нарушение = прехъм round-клетка open->wall между две проби (4ms резол.
// чрез ръчен суб-степ не е възможен отвън, затова пробваме на 1ms).
P.init(14);
P.start();
let prev = P.ghostsRaw();
let found = 0;
for (let c = 0; c < 4000 && found < 4; c++){
  P.step(1);   // фина стъпка = 1 ms за точен улов
  const now = P.ghostsRaw();
  for (let i = 0; i < now.length && found < 4; i++){
    const a = prev[i], b = now[i];
    if (!a) continue;
    const ca = P.cell(a.x, a.y), cb = P.cell(b.x, b.y);
    // преход от вътрешността на отворена към вътрешността на стена:
    const inA = Math.abs(a.x - Math.round(a.x)) < 0.49 && Math.abs(a.y - Math.round(a.y)) < 0.49;
    const inB = Math.abs(b.x - Math.round(b.x)) < 0.49 && Math.abs(b.y - Math.round(b.y)) < 0.49;
    if (ca && !cb && inA && inB){
      found++;
      console.log(`\nФАЗА ${found}: ДУХ ${i}: [${a.x.toFixed(3)},${a.y.toFixed(3)}] (${ca?"отворена":"стена"}) -> ` +
                  `[${b.x.toFixed(3)},${b.y.toFixed(3)}] h=${b.h} мина през граница на клетка с стена`);
    }
  }
  prev = now;
  if (P.err()) break;
}
console.log("\nрезултат:", found ? "ФАЗИ ОТКРИТИ" : "няма фАЗИ при 1ms стъпки", "| err():", P.err() || "(няма)");
