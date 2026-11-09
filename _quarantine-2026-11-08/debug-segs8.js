// Диагностика 8: целият път на дух 1 + всеки миг, в който rest или h се променят.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const CHK = `    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`;
script = script.replace(CHK, `    if (globalThis.__REC) globalThis.__REC(player, ghosts.map(g => ({x:g.x, y:g.y, h:g.h, r:g.rest})));
    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`);
const window = {};
eval(script);
const P = window.__PAC;
P.init(8);
P.start();
const rec = [];
globalThis.__REC = (pl, gs) => rec.push(gs.map(g => ({x:g.x, y:g.y, h:g.h, r:g.rest})));
for (let c = 0; c < 6000; c++){ P.step(4); if (P.err()) break; }
const g1 = rec.map(r => r[1]).filter(Boolean);
console.log("записи:", rec.length, " дух1 жив от #0?", rec[0] && rec[0][1] ? "да" : "не");
let prev = null;
for (let i = 0; i < g1.length; i++){
  const g = g1[i];
  const changed = prev && (g.h !== prev.h || (prev.r > 0) !== (g.r > 0));
  if (changed || i < 120){
    const mark = changed ? " <== ПРОМЯНА h=" + g.h + " rest:" + prev.r.toFixed(2) + "->" + g.r.toFixed(2) : "";
    console.log(`#${i}: [${g.x.toFixed(4)},${g.y.toFixed(4)}] h=${g.h} rest=${g.r.toFixed(2)} ${P.cell(g.x, g.y) ? "" : "W"}${mark}`);
  }
  prev = g;
}
