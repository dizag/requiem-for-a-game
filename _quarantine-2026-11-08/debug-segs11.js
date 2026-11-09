// Диагностика 11: запис НА ВСИЧКИ точки + пълен path на точка №4 (дух 3).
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
for (const seed of [1]){
  P.init(seed); P.start();
  const rec = [];
  globalThis.__REC = arr => rec.push(arr);
  const err = P.step(20 * 9000);
  globalThis.__REC = null;
  console.log("seed 1 | " + (err || "няма грешка") + " | записи: " + rec.length);
  // кой съществуи в последния запис
  const last = rec[rec.length - 1];
  console.log("точки в последен запис:", last.length);
  // намери кой/коя е в стена в последния запис
  last.forEach((e, i) => {
    if (!P.cell(e.x, e.y)) console.log("  точка #" + i + " е в стена: [" + e.x.toFixed(3) + "," + e.y.toFixed(3) + "] h=" + e.h + " iw=" + e.iw);
  });
  // пълният път на точка 4 (0=играч)
  console.log("път на точка #4:");
  let out = [];
  for (let i = 0; i < rec.length; i++){
    const e = rec[i][4];
    if (!e) continue;
    const bad = !P.cell(e.x, e.y);
    if (bad || i < 4 || i > rec.length - 16){
      out.push("  #" + i + ": [" + e.x.toFixed(5) + "," + e.y.toFixed(5) + "] h=" + e.h + " r=" + (typeof e.r === "number" ? e.r.toFixed(1) : e.r) + " кл=" + (P.cell(e.x, e.y) ? "отв" : "СТЕНА") + " iw=" + e.iw);
      if (out.length > 70) { out.push("  ..."); break; }
    }
  }
  console.log(out.join("\n"));
}
