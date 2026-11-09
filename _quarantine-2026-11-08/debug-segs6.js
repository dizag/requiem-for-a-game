// Диагностика 6: запис НА ВСЕКИ substep + пълна история за духа-нарушител.
// Цел: да разберем дали фазата Е реална (движение през стена) или е
// artifact на round-клетъчния checker.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let script = html.match(/<script>([\s\S]*)<\/script>/)[1];

// хук в края на всеки substep: запис (x,y,h,rest,moving) за всички точки
const CHK = `    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`;
if (!script.includes(CHK)){ console.log("CHK-not-found"); process.exit(1); }
script = script.replace(CHK, `    if (globalThis.__REC) globalThis.__REC(player, ghosts.map(g => ({x:g.x, y:g.y, h:g.h, rest:g.rest})));
    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){`);

const window = {};
eval(script);
const P = window.__PAC;

for (const seed of [8, 14]){
  P.init(seed);
  P.start();
  const rec = [];
  globalThis.__REC = (pl, gs) => {
    rec.push({ px: pl.x, py: pl.y, gs });
  };
  // ботът от test-v2 не ни трябва — искаме дух да фазне сам; пускаме
  // Пакман прав до стена после чака (за да се движат духовете към него)
  for (let c = 0; c < 6000; c++){
    P.step(4);
    if (P.err()) break;
  }
  const err = P.err();
  console.log("\n=== seed " + seed + " | " + (err || "чисто") + " | substeps=" + rec.length);
  if (!err) continue;
  // намери първия запис, в който някой дух е в стена 3+ поредни
  const bad = [];
  for (let i = 0; i < rec.length; i++){
    rec[i].gs.forEach((g, gi) => { if (!P.cell(g.x, g.y)) bad.push([i, gi]); });
  }
  // групова по дух; първият дух с 3+ поредни
  const first = bad[0];
  if (!first){ console.log("рекордът НЕ показва фАЗА (checker-а е дал фалшив флаг?)"); continue; }
  const [ri, gi] = first;
  console.log("първо нарушение: запис " + ri + ", дух " + gi);
  const start = Math.max(0, ri - 20);
  console.log("история дух " + gi + " (последно 20 + момент):");
  for (let i = start; i <= ri + 2 && i < rec.length; i++){
    const g = rec[i].gs[gi];
    if (!g) continue;
    console.log(`  #${i}: [${g.x.toFixed(4)},${g.y.toFixed(4)}] h=${g.h} rest=${g.rest.toFixed(2)} cell=${P.cell(g.x, g.y) ? "o" : "W"}`);
  }
  const g = rec[ri].gs[gi];
  const cy = Math.round(g.y), cx = Math.round(g.x);
  for (let yy = cy - 1; yy <= cy + 1; yy++){
    let r = ""; for (let xx = 0; xx < 15; xx++) r += P.cell(xx, yy) ? "." : "#";
    console.log("ред " + yy + ": " + r + "   (игвач位置 x=" + cx + ")");
  }
  break;
}
