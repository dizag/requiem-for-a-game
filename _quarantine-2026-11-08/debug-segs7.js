// Диагностика 7: истории на ВСИЧКИ духове от раждането + отметка кога
// се е родил всеки (позиция на раждане) + пълен път до фазата.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const CHK = `    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`;
script = script.replace(CHK, `    if (globalThis.__REC) globalThis.__REC(player, ghosts.map(g => ({x:g.x, y:g.y, h:g.h, rest:g.rest})));
    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`);
const window = {};
eval(script);
const P = window.__PAC;
const seed = 8;
P.init(seed);
P.start();
const rec = [];
globalThis.__REC = (pl, gs) => rec.push(gs.map(g => ({x:g.x, y:g.y, h:g.h, r:g.rest})));
for (let c = 0; c < 6000; c++){ P.step(4); if (P.err()) break; }
console.log("err:", P.err());
// кой дух фазне и кога за първи път е в стена
for (let gi = 0; gi < 5; gi++){
  let firstW = -1;
  for (let i = 0; i < rec.length; i++){
    if (rec[i][gi] && !P.cell(rec[i][gi].x, rec[i][gi].y)){ firstW = i; break; }
  }
  if (firstW < 0) continue;
  console.log("\nДУХ " + gi + " — първа round-стена на запис " + firstW + " от " + rec.length);
  // раждане = първият запис, в който съществува
  let birth = 0; for (let i = 0; i < rec.length; i++) if (rec[i][gi]){ birth = i; break; }
  console.log("раждане (първо наблюдение) #" + birth + ": [" + rec[birth][gi].x + "," + rec[birth][gi].y + "] h=" + rec[birth][gi].h + " rest=" + rec[birth][gi].r.toFixed(1));
  const from = Math.max(birth, firstW - 40);
  console.log("път от #" + from + ":");
  for (let i = from; i <= Math.min(rec.length - 1, firstW + 2); i++){
    const g = rec[i][gi];
    if (!g) continue;
    console.log(`  #${i}: [${g.x.toFixed(4)},${g.y.toFixed(4)}] h=${g.h} rest=${g.r.toFixed(2)} ${P.cell(g.x, g.y) ? "" : "W"}`);
  }
  break;
}
