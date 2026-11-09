// сонда 5: къде точно се къса веригата старт->изход
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
for (const seed of [1, 2]){
  P.init(seed);
  let openN = 0, seamRows = [];
  for (let y = 1; y < 285; y++){
    let rowOpen = 0;
    for (let x = 1; x < 14; x++) if (P.cell(x, y)) rowOpen++;
    openN += rowOpen;
    if (rowOpen === 0) seamRows.push(y);
  }
  const seen = new Set(["7,250"]);
  let fr = [["7","250"].map(Number)];
  for (let d = 0; d < 400 && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy;
      if (!seen.has(a + "," + b) && P.cell(a, b)){ seen.add(a + "," + b); nx.push([a, b]); }
    }
    fr = nx;
  }
  console.log(`seed ${seed}: отворени=${openN}, достижими от старт=${seen.size}, шевове (пълни стени на ред)=${JSON.stringify(seamRows)}`);
  // кой е "входът" към джоба на изхода: недостижими клетки на ред 30..34
  for (let y = 30; y <= 34; y++){
    let row = String(y).padStart(3) + " ";
    for (let x = 0; x < 14; x++) row += P.cell(x, y) ? (seen.has(x + "," + y) ? "·" : "o") : "#";
    console.log(row);
  }
  console.log("");
}
