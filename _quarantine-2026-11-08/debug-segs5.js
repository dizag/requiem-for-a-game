// Диагностика 5: пълен пътен запис на ДУХ 0 (1ms стъпки) + секция на матрицата.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
P.init(14);
P.start();

const hist = [];   // [x,y,h] на дух 0 на всяка 1ms стъпка
let firstWall = -1;
for (let c = 0; c < 4000; c++){
  const gs = P.ghostsRaw();
  if (gs.length && !P.err()){
    hist.push([gs[0].x, gs[0].y, gs[0].h]);
    if (!P.cell(gs[0].x, gs[0].y)){ firstWall = c; break; }
  }
  P.step(1);
  if (P.err()) break;
}
console.log("стъпки до първа round-стена:", firstWall, "| дължина на пътя:", hist.length);
if (firstWall > 0){
  console.log("последни 25 позиции:");
  for (const h of hist.slice(-25)) console.log("  [" + h[0].toFixed(3) + "," + h[1].toFixed(3) + "] h=" + h[2] +
    " cell=" + (P.cell(h[0], h[1]) ? "o" : "W"));
  const y = Math.round(hist[hist.length-1][1]), x = Math.round(hist[hist.length-1][0]);
  for (let yy = y-2; yy <= y+2; yy++){
    let r = ""; for (let xx = 0; xx < 15; xx++) r += P.cell(xx, yy) ? "." : "#";
    console.log("ред " + yy + ": " + r);
  }
}
