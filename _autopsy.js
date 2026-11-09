/* _autopsy.js — смъртни аутопсии на бот v4 (временно оръдие, не гарел).
   Пуска seed-ите с бюджет 12000 и за всяка УМРАЛА игра печатта опашката от
   последните ~60 тика: позиция на героя, дистанции до духовете, режимите
   (sct/frt), броя точки. Цел: да се види с числа как точно се затваря
   убийството (откъсване? засада? капан?), преди нова политика на бягане.
   Употреба: node _autopsy.js [бройSeeds] */
const { createWorld } = require("./pacman-core.js");
const { makeBot } = require("./test-bot3.js");
const S = 1000;
const n = +(process.argv[2] || 20);
const CAP = +(process.env.MAXT || 12000);
const RING = 60;
for (let seed = 1; seed <= n; seed++){
  const w = createWorld({ seed });
  w.start();
  const bot = makeBot(w);
  const ring = [];
  let ticks = 0;
  while (ticks++ < CAP && w.state === "play"){
    bot();
    // снимка ПРЕДИ stepTick —Want-ът вече е зададен за тика
    const h = w.heroes[0];
    const ds = w.ghosts.map(g => Math.hypot(g.x - h.x, g.y - h.y) / S);
    ring.push([w.tick, (h.x / S).toFixed(1), (h.y / S).toFixed(1),
      h.moving ? "M" : "s", h.pow > 0 ? "P" : "-", bot.mode || ".",
      w.sct ? "SCT" : "---", w.frt ? "FRT" : "---", w.dots.size,
      ds.map(d => d.toFixed(1)).join(" "),
      ds.length ? Math.min(...ds).toFixed(1) : "none"].join(" "));
    if (ring.length > RING) ring.shift();
    w.stepTick([0]);
  }
  if (w.state === "over"){
    const h = w.heroes[0];
    console.log(`\n### seed ${seed}: СМЪРТ на тик ${w.tick} @ ` +
      `${(h.x / S).toFixed(1)},${(h.y / S).toFixed(1)} (останали точки ${w.dots.size})`);
    console.log(ring.filter((_, i) => i % 4 === 0 || i >= ring.length - 12).join("\n"));
  } else {
    console.log(`seed ${seed}: ${w.state} @ тик ${w.tick}, точки ${w.dots.size}`);
  }
}