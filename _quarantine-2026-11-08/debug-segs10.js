// Диагностика 10: последните 12 substъpKи преди първото нарушение + пълен path на нарушителя.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const CHK = `    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`;
script = script.replace(CHK, `    if (globalThis.__REC) globalThis.__REC([player, ...ghosts].map(m => ({x:m.x, y:m.y, h:m.h, r:m.rest, p:(m===player)?1:0, iw:m.inWall||0})));
    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`);
const window = {};
eval(script);
const P = window.__PAC;
for (const seed of [1, 4, 10]){
  P.init(seed); P.start();
  const rec = [];
  globalThis.__REC = arr => rec.push(arr);
  const err = P.step(20 * 9000);
  globalThis.__REC = null;
  console.log("\n===== seed " + seed + " | " + (err || "без грешка") + " | записи: " + rec.length);
  if (!err) continue;
  // намери нарушителя и записа, в който за пръв път е в стена
  const idx = +err.split("h=")[1][0];
  const who = err.includes("ПАКМАН") ? 0 : idx + 1;
  let firstIn = -1;
  for (let i = 0; i < rec.length; i++){
    const e = rec[i][who];
    if (e && !P.cell(e.x, e.y) && firstIn < 0) firstIn = i;
  }
  console.log("нарушител:", who === 0 ? "ПАКМАН" : "дух " + idx, "| запис на първа стена:", firstIn);
  const from = Math.max(0, firstIn - 14);
  for (let i = from; i <= Math.min(rec.length - 1, firstIn + 2); i++){
    const e = rec[i][who];
    if (!e) continue;
    console.log(`  #${i}: [${e.x.toFixed(5)},${e.y.toFixed(5)}] h=${e.h} r=${(typeof e.r==="number"?e.r:0).toFixed(2)} кл=${P.cell(e.x, e.y)?"отв":"СТЕНА"} iw=${e.iw}`);
  }
}
