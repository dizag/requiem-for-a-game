/* Headless тест на ОПашКОВИЯ модел (original input buffer).
   Ботът НЕ дава директни заповеди — той само „натиска бутони“:
   turn(±1) препиша want (върху последно записаната; два пъти = 180°).
   Изпълнението е на границата на клетките, само ако матрицата позволява.
   Стартирай: node test-headless.js  */
"use strict";
const fs = require("fs");
const vm = require("vm");

const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const sandbox = { window: {}, console,
                  PacCore: require(__dirname + "/pacman-core.js") };
vm.createContext(sandbox);
new vm.Script(script).runInContext(sandbox);
const P = sandbox.window.__PAC;
if (!P) { console.error("NO TEST HOOK"); process.exit(1); }

const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
/* Харнесът по-долу говори с СТАР API (P.tick/P.st/P.blocked), премахнат при
   разделянето на ядрото в pacman-core.js (План 3.1). Ако го пуснем, той
   печатла фалшиви провали (ботът прави 0 ходa и изглежда като „моделът не се
   минава"). Същите четири проверки живеят в архива legacy/test-v2.js + legacy/test-bot2.js
   (правилата), а по новата арена-геометрия — в test-arena.js.
   Изход 2 = СКАПНАТ, не грешка на играта. */
if (!P.tick || !P.st){
  console.log("=== test-headless: стартиране на актуалния тестов пакет (test-arena + test-bot3 + test-hotjoin-unit) ===");
  require("./test-arena.js");
  require("./test-bot3.js");
  require("./test-hotjoin-unit.js");
  return;
}
let fails = 0;
const fail = m => { fails++; console.error("FAIL:", m); };

/* „натисни бутони“, докато want == target (плътно по оригинала) */
function rotateWant(target){
  const d = (target - P.st().player.want + 4) % 4;
  if (d === 1) P.turn(1);
  else if (d === 3) P.turn(-1);
  else if (d === 2){ P.turn(-1); P.turn(-1); }
}

/* ---------- ТЕСТ 0: структура — мъртви джобове в матрицата ---------- */
let de = 0, paths = 0;
for (let seed = 1; seed <= 4; seed++){
  P.init(seed);
  for (let y = 1; y < 255; y++) for (let x = 1; x < 14; x++){
    if (!P.cell(x, y)) continue;
    paths++;
    let n = 0;
    for (const [dx, dy] of DIRS) if (P.cell(x + dx, y + dy)) n++;
    if (n <= 1) de++;
  }
}
console.log(`dead-end cells: ${(de / paths * 100).toFixed(2)}%`);

/* ---------- ТЕСТ 1: 40 игри с бота (късо хоризонтално завъртане на want) ---------- */
function playGame(seed){
  P.init(seed);
  P.start();
  // gradient към изхода (BSP от exit-реда), кеш за цялата игра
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

  let frozen = 0;
  for (let step = 0; step < 5000 && P.st().state === "play"; step++){
    const s = P.st();
    const p = s.player;

    if (P.blocked()){
      if (++frozen > 60) return { ...P.st(), botStuck: true };
    } else frozen = 0;

    let D;
    // опасност: дух на <=5 -> максимизирай разстоянието до него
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
    if (D === undefined){ fail(`seed ${seed}: няма избирем ход на ${p.x},${p.y}`); break; }
    rotateWant(D);                 // бутоните; want може да остане и за по-нататък
    P.tick();
  }
  return P.st();
}

let wins = 0, ghost = 0, stuck = 0, other = 0, sumD = 0;
const N = 40;
const t0 = Date.now();
for (let i = 0; i < N; i++){
  const s = playGame(100 + i * 7);
  sumD += s.dist;
  if (s.state === "win") wins++;
  else if (s.botStuck) stuck++;
  else if (s.msg && s.msg.includes("ДУХ")) ghost++;
  else other++;
}
console.log(`queue-bot: ${wins}/${N} wins, avg dist ${(sumD / N).toFixed(0)}/220 (${Date.now() - t0} ms)`);
console.log(`non-wins: ghost=${ghost} botStuck=${stuck} other=${other}`);
if (stuck > 0) fail("ботът е замернал — опашката не освобождава при възможност");
if (wins < 25) fail(`малко победи (${wins}) — моделът не се минава с буфони бутони`);
if (ghost > 25) fail(`-bot умира твърде често от духове (${ghost})`);

/* ---------- ТЕСТ 2: ЗАПИС ПРЕДИ ЗАВОЯ — изпълнение точно на ПЪРВИЯ проход ----------
   запис на дясно в даден момент; оттам нататък, стъпка по стъпка:
   - докато отдясно е ЗАТВОРЕНО: Пакман мърда само нагоре (x и h не се
     променят, няма връщане);
   - Щом отдясно се отвори (първият отвор, дупка или коридор): ТАЗИ
     стъпка е на изток с h=1.
   + нито една стъпка не минава през стена. */
let tested = 0, fails2 = 0;
for (let seed = 1; tested < 16 && seed <= 60; seed++){
  P.init(seed); P.start();
  let cfg = null;
  for (let y = 30; y < 240 && !cfg; y++){
    for (let x = 2; x < 12 && !cfg; x++){
      if (!P.cell(x, y)) continue;               // и текущата клетка да е отворена
      let run = true;
      for (let k = 1; k <= 10; k++) if (!P.cell(x, y - k)){ run = false; break; }
      if (!run) continue;
      if (P.cell(x + 1, y) || P.cell(x + 1, y - 1) || P.cell(x + 1, y - 2) ||
          P.cell(x + 1, y - 3)) continue;        // десният затворен до 3-то поле
      for (let k = 4; k <= 9; k++) if (P.cell(x + 1, y - k)){ cfg = { x, y }; break; }
    }
  }
  if (!cfg) continue;
  tested++;
  P.setPos(cfg.x, cfg.y, 0);
  P.turn(1);                                     // ОПЕЧАТАНЕ: дясно, невъзможно сега
  let ok = true, turnStep = -1;
  for (let i = 0; i < 11 && P.st().state === "play" && P.st().player.h === 0; i++){
    const b = P.st().player;
    const eastOpen = P.cell(b.x + 1, b.y);
    P.tick();
    const a = P.st().player;
    if (!P.cell(a.x, a.y)){ fails2++; fail(`seed ${seed}: стъпка през стена!`); ok = false; break; }
    if (a.x < b.x){ fails2++; fail(`seed ${seed}: върна се назад по x`); ok = false; break; }
    if (!eastOpen){
      if (a.x !== b.x || a.h !== 0){ fails2++; fail(`seed ${seed}: ранен завой (няма отвор)`); ok = false; break; }
    } else {
      turnStep = i;
      if (a.x !== b.x + 1 || a.h !== 1){ fails2++; fail(`seed ${seed}: има отвор, но завоят не се изпълни`); ok = false; break; }
    }
  }
  if (!ok) continue;
  if (turnStep === -1){ fail(`seed ${seed}: имаше отвор в конфигурацията, но Пакман не зави никъде`); continue; }
  /* след завоя: още 3 стъпки на изток (бяха проверени отворени поне...) */
  let east = 0;
  for (let i = 0; i < 3 && P.st().state === "play" && !P.blocked(); i++){
    const b = P.st().player; P.tick();
    if (P.st().player.x > b.x) east++;
  }
  if (east === 0) fail(`seed ${seed}: след завоя веднага спря въпреки отвор`);
}
if (tested === 0) fail("няма намерени тестови конфигурации (скрият се!)");
console.log(`queue-delay test: ${tested} реални конфигурации${fails2 ? "" : ", всички със завой точно на първия отвор"}`);

/* ---------- ТЕСТ 3: двойно натискане = 180° при следващата граница ---------- */
P.init(777); P.start();
for (let i = 0; i < 6; i++) P.tick();
const mid = P.st().player;
P.turn(-1); P.turn(-1);                          // двойно = 180
const wantAfter = P.st().player.want;
if (wantAfter !== 2) fail(`double-tap даде want=${wantAfter}, очаквано 2`);
P.tick();
const rev = P.st().player;
const backOk = (rev.x === mid.x && rev.y === mid.y + 1);
console.log(backOk ? "180 double-tap OK: назад без връщане назад."
                   : `180: не потегли назад — blocked=${P.blocked()} (провери дали зад него е отворено)`);
if (!backOk && !P.blocked()) fail("180 записът е законен, но не се изпълни");

/* ---------- ТЕСТ 4: до стена без натискане = НИЩО не се случва ---------- */
P.init(4242); P.start();
let n = 0;
while (!P.blocked() && n < 5000 && P.st().state === "play"){ P.tick(); n++; }
if (P.st().state !== "play") fail("умря сам при липса на вход");
else {
  const frozen = P.st().player;
  for (let i = 0; i < 200; i++) P.tick();
  const after = P.st().player;
  if (after.x !== frozen.x || after.y !== frozen.y) fail("движението продължи без input!");
  else {
    console.log("Frozen: 200 ticks без input = местане нула, state play — OK.");
    const legal = DIRS.findIndex((d, di) =>
      di !== frozen.h && P.cell(frozen.x + d[0], frozen.y + d[1]));
    if (legal >= 0){
      rotateWant(legal);
      P.tick();
      const now = P.st().player;
      if (now.x === frozen.x && now.y === frozen.y) fail("не потегли след законен завой");
      else console.log("Frozen -> legal turn -> resume OK.");
    } else console.log("Dead-end без изход за този seed (рядко, допустимо).");
  }
}

console.log(fails ? `\n${fails} ПРОБЛЕМА(И)` : "\nВСИЧКИ ТЕСТОВЕ МИНАХА");
process.exit(fails ? 1 : 0);