/* _reach6.js — джоб-тест за seed 6: достигнати ли са 60-те останали точки. */
const { createWorld } = require("./pacman-core.js");
const w = createWorld({ seed: +(process.argv[2] || 6) });
const h = w.heroes[0];
const start = [Math.round(h.x / 1000), Math.round(h.y / 1000)];
const seen = new Set([start.join(",")]);
let fr = [start];
for (let d = 0; d < 400 && fr.length; d++){
  const nx = [];
  for (const [x, y] of fr) for (const [dx, dy] of [[0,-1],[1,0],[0,1],[-1,0]]){
    const a = x + dx, b = y + dy, k = a + "," + b;
    if (!seen.has(k) && w.cell(a, b)){ seen.add(k); nx.push([a, b]); }
  }
  fr = nx;
}
let inR = 0, out = 0; const outs = [];
for (const k of w.dots.keys()){
  const x = Math.floor(k / 1000), y = k % 1000;
  if (seen.has(x + "," + y)) inR++;
  else { out++; if (outs.length < 12) outs.push(x + "," + y); }
}
console.log("start", start.join(","), "| достъпни клетки:", seen.size,
  "| точки достъпни:", inR, "| изолирани:", out, outs.join(" "));
