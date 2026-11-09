// сонда 8: стига ли 60-слоевият BFS от изхода до играч при 240
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
P.init(1); P.start();
function bfs(sx, sy, maxD){
  const dist = new Map(); dist.set(sx + "," + sy, 0);
  let fr = [[sx, sy]];
  for (let d = 0; d < maxD && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy;
      if (!dist.has(a + "," + b) && P.cell(a, b)){ dist.set(a + "," + b, d + 1); nx.push([a, b]); }
    }
    fr = nx;
  }
  return dist;
}
const f60 = bfs(7, 30, 60), f200 = bfs(7, 30, 200);
console.log("размери: f60 =", f60.size, "f200 =", f200.size);
for (const k of ["7,242","7,241","6,240","8,240","7,240","7,100","7,150","7,200"]){
  console.log(k, "f60 =", f60.get(k), "| f200 =", f200.get(k));
}
// реалният диаметър: BFS от старт до изход — на какъв слой пада 7,30
const seen = new Set(["7,249"]); let fr = [[7,249]], hit = -1;
for (let d = 0; d < 300 && fr.length && hit < 0; d++){
  const nx = [];
  for (const [x, y] of fr) for (const [dx, dy] of DIRS){
    const a = x + dx, b = y + dy;
    if (!seen.has(a + "," + b) && P.cell(a, b)){
      if (a === 7 && b === 30){ hit = d + 1; break; }
      seen.add(a + "," + b); nx.push([a, b]);
    }
  }
  fr = nx;
}
console.log("кратък път старт->изход =", hit, "клетки (при 20 слоя = 50-75 секунди ходене)");
