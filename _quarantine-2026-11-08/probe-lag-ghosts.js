/* Проба 3 неща с реалния код (vm върху HTML-а):
   1) 5 духа по време на една пълна игра + законност на всяка дух-стъпка;
   2) slideDir се променя САМО на кадри, в които е имало tick (граница);
   3) челно разминаване (размяна на клетки) = хванат, не фазане. */
"use strict";
const fs = require("fs");
const vm = require("vm");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const sandbox = { window: {}, console };
vm.createContext(sandbox);
new vm.Script(script).runInContext(sandbox);
const P = sandbox.window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
let fails = 0;
const fail = m => { fails++; console.error("FAIL:", m); };

function rotateWant(target){
  const d = (target - P.st().player.want + 4) % 4;
  if (d === 1) P.turn(1);
  else if (d === 3) P.turn(-1);
  else if (d === 2){ P.turn(-1); P.turn(-1); }
}

/* ---- 1) пълна игра с бот: духове + законност ---- */
P.init(12345); P.start();
/* gradient към изхода (кеш за играта) */
const dist = new Map();
let frontier = [];
for (let y = 1; y <= 30; y++)
  for (let x = 1; x < 14; x++)
    if (P.cell(x, y)){ dist.set(x * 1000 + y, 0); frontier.push([x, y]); }
for (let d = 0; d < 600 && frontier.length; d++){
  const next = [];
  for (const [x, y] of frontier)
    for (const [dx, dy] of DIRS){
      const nx = x + dx, ny = y + dy, k = nx * 1000 + ny;
      if (!dist.has(k) && P.cell(nx, ny)){ dist.set(k, d + 1); next.push([nx, ny]); }
    }
  frontier = next;
}
let maxGhosts = 0, illegal = 0, prev = null, deaths = [];
let lastState = P.st().state;
for (let step = 0; step < 4000 && P.st().state === "play"; step++){
  const s = P.st(), p = s.player;
  let D;
  let dg = null, dd = 99;
  for (const g of s.ghosts){
    const d = Math.abs(g.x - p.x) + Math.abs(g.y - p.y);
    if (d < dd){ dd = d; dg = g; }
  }
  if (dg && dd <= 5){
    let best = -1;
    for (let di = 0; di < 4; di++){
      const nx = p.x + DIRS[di][0], ny = p.y + DIRS[di][1];
      if (!P.cell(nx, ny)) continue;
      const d2 = s.ghosts.reduce((mn, g) =>
        Math.min(mn, Math.abs(g.x - nx) + Math.abs(g.y - ny)), 99);
      if (d2 > best){ best = d2; D = di; }
    }
  }
  if (D === undefined){
    const here = dist.get(p.x * 1000 + p.y);
    if (here !== undefined){
      let best = 1e9;
      for (let di = 0; di < 4; di++){
        const nx = p.x + DIRS[di][0], ny = p.y + DIRS[di][1];
        if (!P.cell(nx, ny)) continue;
        const dv = dist.get(nx * 1000 + ny);
        if (dv !== undefined && dv < best){ best = dv; D = di; }
      }
    }
  }
  if (D === undefined) D = p.h;
  rotateWant(D);
  P.tick();
  const a = P.st();
  maxGhosts = Math.max(maxGhosts, a.ghosts.length);
  if (a.msg) deaths.push(a.msg);
  const now = a.ghosts.map(g => [g.x, g.y]);
  if (prev && prev.length === now.length){
    now.forEach((c, k) => {
      const dx = c[0] - prev[k][0], dy = c[1] - prev[k][1];
      if (Math.abs(dx) + Math.abs(dy) > 1 || !P.cell(c[0], c[1])){
        illegal++;
        console.error("незаконна дух-стъпка:", prev[k], "->", c);
      }
    });
  }
  prev = now;
}
console.log("край на играта:", P.st().state, "| макс духове:", maxGhosts,
            "| незаконни стъпки:", illegal, "| dist", P.st().dist);
if (P.st().state !== "win") console.log("   msg:", P.st().msg);
if (maxGhosts < 5) fail("подкрепленията 80/150/200 не се раждат — само " + maxGhosts);
if (illegal) fail(illegal + " дух-стъпки извън матрицата/осите!");

/* ---- 2) плъзгането реагира само на граница, не на натискане ---- */
let cfg = null;
for (let seed = 1; seed <= 30 && !cfg; seed++){
  P.init(seed); P.start();
  for (let y = 40; y < 240 && !cfg; y++)
    for (let x = 2; x < 13 && !cfg; x++){
      if (!P.cell(x, y)) continue;
      let ok = true;
      for (let k = 1; k <= 12; k++) if (!P.cell(x, y - k)) { ok = false; break; }
      /* държим коридор ЗАТВОРЕН надясно поне 6 полета -> сWant=ДЯСНО
         плъзгането няма как да „завие“; всеки slideDir!=0 е фантом */
      for (let k = 0; k <= 6 && ok; k++) if (P.cell(x + 1, y - k)) ok = false;
      if (ok) cfg = { seed, x, y };
    }
}
if (!cfg) fail("няма намерен прав коридор със затворен дясно");
else {
  P.init(cfg.seed); P.start();
  P.setPos(cfg.x, cfg.y, 0);
  let phantom = 0, firstAt = -1;
  for (let f = 0; f < 90; f++){
    if (f === 3) P.turn(1);                    // НАТИСКАНЕ на ~60 ms, по средата
    P.stepWorld(f * 20, 20);
    const s = P.snap();
    if (s.slideDir !== 0){ phantom++; if (firstAt < 0) firstAt = f; }
  }
  console.log("90 кадъра x 20 ms, дясно натиснато на кадър 3, дъното затворено:",
              "фантомни плъзгания =", phantom, firstAt < 0 ? "" : `(първи на ${firstAt})`);
  if (phantom) fail("slideDir е мръднал без реален завой — старият лаг/връщане");
  /* сега вариант с ОТВОРЕН проход на 5-тото поле: завоят да е точно там */
  console.log("камърна проба (няма завой): camA=", P.snap().camA.toFixed(4),
              " blocked=", P.snap().blocked);
}

/* ---- 3) обратен завой към преследвач = хванат (няма фазане) ----
   Класиката: дух е 1 клетка ОТЗАД и преследва; играчът прави 180
   (два бутона) -> размяна на клетки за 1 тик. Старият код пропускаше
   това — двамата „минаваха един през друг“. */
let caught = 0, tried = 0;
for (let seed = 1; seed <= 40 && caught < 5; seed++){
  P.init(seed); P.start();
  let c2 = null;
  for (let y = 60; y < 250 && !c2; y++)
    for (let x = 3; x < 12 && !c2; x++)
      if (P.cell(x, y) && P.cell(x, y - 1) && P.cell(x, y + 1)) c2 = { x, y };
  if (!c2) continue;
  P.setPos(c2.x, c2.y, 0);
  const gs = P.ghostsRaw();
  if (!gs.length){ continue; }
  const g = gs[0];
  g.x = c2.x; g.y = c2.y + 1; g.h = 0;          // духът отдолу, гони нагоре
  tried++;
  P.turn(-1); P.turn(-1);                        // 180: надолу, към духа
  for (let i = 0; i < 4 && P.st().state === "play"; i++) P.tick();
  const st = P.st();
  if (st.state === "over" && st.msg.includes("ДУХ")) caught++;
  else console.log(`seed ${seed}: оцеля (state=${st.state})`);
}
console.log(`обратен завой към преследвач: ${caught}/${tried} хванати (очаквам всички)`);
if (tried < 5) fail("малко проби — моделът на матрицата се е изчерпал?");
if (caught < tried) fail("челно разминаване мина без хващане — фазане!");

console.log(fails ? `\n${fails} ПРОБЛЕМА` : "\nПРОБИТЕ МИНАХА");
process.exit(fails ? 1 : 0);
