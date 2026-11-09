// Диагностика 9: кой СЪЗДАВА сегмент, чийто край е в стена? + раждания в стена.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];

// 1) всяко създаване на сегмент (snap-клон) -> запис с целева клетка
const SNAP = `    const x0 = m.x, y0 = m.y;
    m.x = tx; m.y = ty;
    dt -= dist * ctMs();
    if (TRACE) TRACE.push([x0, y0, tx, ty, m === player ? 0 : 1]);
    onCenter(m);`;
if (!script.includes(SNAP)) throw new Error("SNAP-not-found");
script = script.replace(SNAP, `    const x0 = m.x, y0 = m.y;
    if (globalThis.__SEG) globalThis.__SEG(m, x0, y0, tx, ty);
    m.x = tx; m.y = ty;
    dt -= dist * ctMs();
    if (TRACE) TRACE.push([x0, y0, tx, ty, m === player ? 0 : 1]);
    onCenter(m);`);

// 2) сливане през boundary: всяка substep-поза на всяка точка
const CHK = `    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`;
if (!script.includes(CHK)) throw new Error("CHK-not-found");
script = script.replace(CHK, `    if (globalThis.__POS) globalThis.__POS([player, ...ghosts].map(m => ({x:m.x, y:m.y, h:m.h, p:m===player})));
    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`);

const window = {};
eval(script);
const P = window.__PAC;

let badSegs = 0;
let firstBad = null;
for (let seed = 1; seed <= 20 && badSegs < 8; seed++){
  P.init(seed); P.start();
  const pos = [];
  globalThis.__SEG = (m, x0, y0, tx, ty) => {
    if (!P.cell(tx, ty) || !P.cell(x0, y0) || !P.cell(Math.round((x0+tx)/2), Math.round((y0+ty)/2))){
      badSegs++;
      const line = `seed ${seed}: НЕВАЛИДЕН сегмент (${x0.toFixed(4)},${y0.toFixed(4)})->(${tx},${ty}) ` +
        (m === P.snap ? "" : "") + "h=" + m.h + (m === P.ghostsRaw()[0] ? " ghost0" : "") +
        (Math.abs(x0-tx) + Math.abs(y0-ty) > 1.01 ? " ДЪЛГ>1КЛ!" : "");
      if (!firstBad) firstBad = line;
      console.log(line);
    }
  };
  globalThis.__POS = arr => pos.push(arr);
  const err = P.step(20 * 9000);
  // първа позиция в стена + кой сегмент я е докарал
  if (err) console.log(`seed ${seed}: ${err} (невалидни сегменти до сега: ${badSegs})`);
  globalThis.__SEG = null; globalThis.__POS = null;
}
console.log(badSegs === 0 && !firstBad ? "НЯМА невалидни сегменти — нарушението идва другаде (раждане/чист чекер?)" : "невалидни сегменти общо: " + badSegs);
