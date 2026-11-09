// Диагностика 4: пълният път на духа, който фазира (seed 14)
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;

P.init(14); P.start();
let prev = {};
let printed = 0;
for (let c = 0; c < 4000 && printed < 4; c++){
  if (P.snap().state !== "play") break;
  P.step(20);
  const gs = P.ghostsRaw();
  gs.forEach((g, i) => {
    const key = "g" + i;
    if (!prev[key]) prev[key] = [];
    prev[key].push([+g.x.toFixed(3), +g.y.toFixed(3), g.h]);
    if (!P.cell(g.x, g.y) && prev[key].length > 2){
      // намерихме фазещ: изпечати последните му 12 позиции + реда на матрицата
      console.log(`ДУХ ${i} влязе в стена @chunk ${c}`);
      console.log("път:", JSON.stringify(prev[key].slice(-12)));
      let r = "";
      for (let x = 0; x < 15; x++) r += P.cell(x, Math.round(g.y)) ? "." : "#";
      console.log("ред", Math.round(g.y), ":", r);
      // същият ред и ред над/под
      let r2 = "";
      for (let x = 0; x < 15; x++) r2 += P.cell(x, Math.round(g.y) - 1) ? "." : "#";
      console.log("ред ", Math.round(g.y) - 1, ":", r2);
      printed++;
      prev[key] = [];
    }
  });
}
console.log("грешка:", P.err() || "(няма)");