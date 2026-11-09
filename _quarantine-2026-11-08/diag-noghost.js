// diag-noghost.js — решаващ експеримент за стъпка 2.
// Едните и същи 12 случайни арени (50x70), със и без духове.
//  без духове = 12/12 -> арените се минават, нулевите победи са ОТ ДУХОВЕТЕ (баланс);
//  без духове тоже падат/засядат -> проблем в ГЕНЕРАТОРА на арени (или в бота).
const { run } = require("./test-win.js");
const opts = { cols: 50, rows: 70, density: 0.15 };
for (const ghostless of [true, false]){
  let wins = 0, stalls = 0, line = [];
  for (let s = 1; s <= 12; s++){
    const r = run(s * 7919, 1, opts, ghostless);
    if (r.state === "win") wins++;
    if (r.state === "play") stalls++;
    line.push(r.pct + (r.state === "win" ? "W" : r.state === "play" ? "S" : "D"));
  }
  console.log(`${ghostless ? "БЕЗ духове" : "с 5 духа "}: победи ${wins}/12, заседнали ${stalls}, ` +
              `проценти: ${line.join(" ")}`);
}