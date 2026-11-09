// Диагностика 12 (чист вариант): пълен substep-history + точният миг на фазата.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
let s = html.match(/<script>([\s\S]*)<\/script>/)[1];
// записваме ВСИЧКИ точки преди checker-а, всяка subстъпка
s = s.replace("    killCheck();",
  "    if (globalThis.__R) globalThis.__R([player, ...ghosts].map(m => ({x:m.x, y:m.y, h:m.h, p:m===player})));\n    killCheck();");
const window = {};
eval(s);
const P = window.__PAC;

for (const seed of [1, 4, 10]){
  P.init(seed); P.start();
  const R = [];
  globalThis.__R = pts => R.push(pts);
  const err = P.step(20 * 9000);
  globalThis.__R = null;
  console.log("\n===== seed " + seed + " | " + (err || "няма грешка") + " | subстъпки: " + R.length);
  if (!err) continue;
  // първа subстъпка, в която някоя точка е в стена (по същия round-чекер)
  let firstBad = -1, whoIdx = -1;
  for (let i = 0; i < R.length && firstBad < 0; i++){
    R[i].forEach((e, k) => {
      if (firstBad < 0 && !P.cell(e.x, e.y)){ firstBad = i; whoIdx = k; }
    });
  }
  console.log("първа 'в стена': sub#" + firstBad + ", точка #" + whoIdx +
    (whoIdx >= 0 ? (R[firstBad][whoIdx].p ? " (ПАКМАН)" : " (дух " + (whoIdx-1) + " от " + R[firstBad].length + " точки)") : ""));
  // кой беше в стената към края (нарушителят)
  const tail = R[R.length - 1].map((e, k) => k + ":" + (P.cell(e.x, e.y) ? "отв" : "СТЕНА " + e.x.toFixed(2) + "," + e.y.toFixed(2) + " h=" + e.h)).join(" | ");
  console.log("край:", tail);
  if (firstBad >= 0){
    //-path 14 subстъпки преди + 6 след
    const from = Math.max(0, firstBad - 14);
    for (let i = from; i < Math.min(R.length, firstBad + 6); i++){
      const line = R[i].map((e, k) => `${k}${e.p ? "P" : "g" + (k-1)}[${e.x.toFixed(4)},${e.y.toFixed(4)}]h${e.h}${P.cell(e.x, e.y) ? "" : "*"}`).join(" ");
      console.log(`  sub#${i}: ${line}`);
    }
  }
}
