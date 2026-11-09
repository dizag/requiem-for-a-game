// сонда 4: има ли ПЪТ към който и да е ред <= 30; ASCII гор + долна зона с маркери
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
for (const seed of [1, 2]){
  P.init(seed);
  const seen = new Set(["7,249"]);
  let fr = [[7,249]], topReach = 249;
  for (let d = 0; d < 300 && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr){
      if (y < topReach) topReach = y;
      for (const [dx, dy] of DIRS){
        const a = x + dx, b = y + dy;
        if (!seen.has(a + "," + b) && P.cell(a, b)){ seen.add(a + "," + b); nx.push([a, b]); }
      }
    }
    fr = nx;
  }
  let reachTopRow = 99;
  for (const k of seen){ const [x, y] = k.split(",").map(Number); if (y < reachTopRow) reachTopRow = y; }
  console.log(`seed ${seed}: най-горна достижима клетка = ред ${reachTopRow}; изходът е на ред 30; клетка (7,30) отворена = ${P.cell(7,30)}`);
  for (let y = 26; y <= 60; y += 2){
    let row = String(y).padStart(3) + " ";
    for (let x = 0; x < 14; x++) row += (P.cell(x, y) ? (seen.has(x + "," + y) ? "·" : "o") : "#");
    console.log(row + "   (оукрутени=o, недостижими)");
  }
  console.log("");
}
