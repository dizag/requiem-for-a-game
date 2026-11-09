// Диагностика 2: записваме ВСЕКИ сегмент (TRACE) за духа 0 и търсим
// сегмент с край в стена или начало не-в-център.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;

P.init(14);
const trace = P.traceOn();
P.start();

let firstBad = null;
for (let c = 0; c < 4000 && !firstBad; c++){
  if (P.st() !== "play") break;
  P.step(20);
}

// сегментите са [x0,y0,x1,y1,who]; who=1 е дух
let n = 0;
for (const seg of trace){
  n++;
  const [x0, y0, x1, y1, who] = seg;
  if (who !== 1) continue;
  const intStart = Number.isInteger(x0) && Number.isInteger(y0);
  const intEnd = Number.isInteger(x1) && Number.isInteger(y1);
  const len = Math.abs(x1 - x0) + Math.abs(y1 - y0);
  const bad = !intStart || !intEnd || Math.abs(len - 1) > 1e-6 ||
              !P.cell(x1, y1) || !P.cell(x0, y0);
  if (bad && n < 4000){
    console.log("ЛОШ СЕГМЕНТ #" + n + ": " + JSON.stringify(seg));
    // съседните
    console.log("предишен:", JSON.stringify(trace[n-2]));
    console.log("следващ :", JSON.stringify(trace[n]));
    firstBad = n;
    if (n > 60) break;
  }
}
if (!firstBad) console.log("НЯМА лоши сегменти в " + n + " бр. (всички център->център по оси)");
console.log("err():", P.err() || "(няма)");
