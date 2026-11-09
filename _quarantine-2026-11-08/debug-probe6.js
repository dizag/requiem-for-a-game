// сонда 6: две BFS — от 249 и от 250 + къде спира вълната от 249
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
P.init(1);
function bfs(sx, sy){
  const seen = new Set([sx + "," + sy]);
  let fr = [[sx, sy]];
  for (let d = 0; d < 400 && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy;
      if (!seen.has(a + "," + b) && P.cell(a, b)){ seen.add(a + "," + b); nx.push([a, b]); }
    }
    fr = nx;
  }
  return seen;
}
const A = bfs(7, 249), B = bfs(7, 250);
console.log("A(от 249) =", A.size, "B(от 250) =", B.size);
console.log("7,30 в A =", A.has("7,30"), "| в B =", B.has("7,30"));
// sym diff
let onlyA = 0, onlyB = 0;
for (const k of A) if (!B.has(k)) onlyA++;
for (const k of B) if (!A.has(k)) onlyB++;
console.log("само в A:", onlyA, "само в B:", onlyB);
// какво вижда cellOpen около 249/250 и къде е изходът всъщност
console.log("клетки: (7,249)=", P.cell(7,249), "(7,250)=", P.cell(7,250), "(7,248)=", P.cell(7,248), "(6,249)=", P.cell(6,249), "(8,249)=", P.cell(8,249));
