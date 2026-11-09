// сонда 3: свързаност на лабиринта — има ЛИ път старт->изход
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
for (const seed of [1, 2, 7]){
  P.init(seed);
  // BFS от стартовата клетка (7,249)
  const seen = new Set(["7,249"]);
  let fr = [[7,249]];
  for (let d = 0; d < 300 && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy;
      if (!seen.has(a + "," + b) && P.cell(a, b)){ seen.add(a + "," + b); nx.push([a, b]); }
    }
    fr = nx;
  }
  console.log(`seed ${seed}: достижими клетки от старт = ${seen.size}; изход 7,30 достижим = ${seen.has("7,30")}`);
  // ASCII за редовете 224..244 (долната част на лабиринта)
  for (let y = 224; y <= 244; y++){
    let row = String(y).padStart(3) + " ";
    for (let x = 0; x < 14; x++) row += P.cell(x, y) ? "·" : "#";
    console.log(row);
  }
  console.log("");
}
