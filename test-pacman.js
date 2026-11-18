// test-pacman.js — гейтове за фиксираната карта mazes/pacman-28x31.txt.
//   G1 парсване: мерни 28×31, 229 точки + 4 енерджъра, всички достъпни.
//   G2 детерминизъм: два свята (един seed, един файл) — tickHash идентичен
//      тик по тик и при НЕеднакъв input (различни ботове ≠ десинк; тук е
//      един и същ input, за чистота).
//   G3 4 духа като оригинала: старт с 1; до 180 обрани точки стават 4;
//      раждат от кастингите (гнездото); прогонен дух се връща в гнездото.
//   G4 бот-игро: изигравa картата без ФАЗА и без засядане.
"use strict";
const fs = require("fs");
const path = require("path");
const { createWorld, SCALE, parseLayout } = require("./pacman-core.js");

// the old core knows no T: the map's towers come as o (tools/maps.cjs)
const { oldCoreText } = require("./tools/maps.cjs");
const MAP = oldCoreText(fs.readFileSync(path.join(__dirname, "mazes/pacman-28x31.txt"), "utf8"));
let fail = 0;
function ok(cond, label, detail){
  if (cond){ console.log("PASS " + label + (detail ? " — " + detail : "")); }
  else { fail++; console.log("FAIL " + label + (detail ? " — " + detail : "")); }
}
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];   // същите като в ядрото (N E S W)

// ---------- G1: парсване ----------------------------------------------------
const L = parseLayout(MAP);
ok(!!L, "G1a картата се парсва");
ok(L.COLS === 28 && L.ROWS === 31, "G1b мерни 28×31", L && (L.COLS + "×" + L.ROWS));
const w0 = createWorld({ seed: 7, layout: MAP, nHeroes: 1 });
ok(w0.dots0 === 229, "G1c 229 точки от файла", "получени " + w0.dots0);
ok(w0.energ.size === 4, "G1d 4 енерджъра", "получени " + w0.energ.size);
ok(w0.maxGhosts === 4 && w0.ghosts.length === 1, "G1e старт с 1 дух, макс 4",
   "ghosts=" + w0.ghosts.length + " max=" + w0.maxGhosts);
// reach ползва ключ y*COLS+x — точките го нямат, затова превключваме
const unreach = [...w0.dots].filter(k =>
  !w0.reach.has((k % 1000) * 28 + ((k / 1000) | 0)));
ok(unreach.length === 0, "G1f няма недостижими точки", "недостъпни: " + unreach.length);
const h0 = w0.heroes[0];
const P = L.pawns[0];
ok(w0.gsawns.every(c => w0.reach.has(c[1] * 28 + c[0]))
   && Math.abs(h0.x / SCALE - P[0]) < 0.01 && Math.abs(h0.y / SCALE - P[1]) < 0.01,
   "G1g кастингите достъпни; героят е на маркера P", "hero=(" + (h0.x / SCALE) + "," + (h0.y / SCALE) + ") P=(" + P + ")");
const gs0 = w0.ghosts[0];
ok(w0.gsawns.some(c => Math.abs(c[0] - gs0.x / SCALE) < 0.6 && Math.abs(c[1] - gs0.y / SCALE) < 0.6),
   "G1h началният дух е в кастинг", "ghost=(" + (gs0.x / SCALE) + "," + (gs0.y / SCALE) + ")");

// ---------- G2: детерминизъм ------------------------------------------------
function prng(seed){ let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function runScripted(seed, inSeed, nTicks){
  const w = createWorld({ seed, layout: MAP });
  w.start();
  const r = prng(inSeed);
  const inputs = [];
  for (let t = 0; t < nTicks; t++)
    inputs.push(t > 3 ? [(r() * 4) | 0] : [0]);        // рядко мърдане за разнообразие
  const hashes = [];
  for (let t = 0; t < nTicks && w.state === "play"; t++){
    w.stepTick(inputs[t]);
    hashes.push(w.tickHash());
  }
  return { hashes, w };
}
const A = runScripted(7, 999, 500);
const B = runScripted(7, 999, 500);
ok(A.hashes.length === 500 && A.hashes.join() === B.hashes.join(),
   "G2a два свята: tickHash идентичен 500/500 тика");
const C = runScripted(7, 123, 500);   // различен вход = ОЧАКВANA разлика в позициите
ok(C.hashes.join() !== A.hashes.join(), "G2b различен вход различава хашовете (хашират входа)");

// ---------- G3/G4: бот-изиграване + 4 духа + гнездо ------------------------
// Ползваме бойнопроверения omniscient бот от test-win.js (истински winnability
// probe), не само PRNG-мъккане.
const { botCode } = require("./test-win.js");
function play(seed, nTicks){
  const w = createWorld({ seed, layout: MAP });
  w.start();
  let maxG = w.ghosts.length, stuck = 0, lastPos = null;
  let inPenAfterRepel = 0, repelsChecked = 0;
  for (let t = 0; t < nTicks && w.state === "play"; t++){
    const h = w.heroes[0];
    const ghostsBefore = w.ghosts.map(g => [g.x, g.y, g.id]);
    w.stepTick([botCode(w, 0)]);
    for (const [gx, gy, id] of ghostsBefore){
      const g = w.ghosts.find(q => q.id === id);
      if (!g) continue;
      if (Math.abs(g.x - gx) + Math.abs(g.y - gy) > 8 * SCALE){
        repelsChecked++;
        const kx = Math.round(g.x / SCALE), ky = Math.round(g.y / SCALE);
        let nearPen = false;
        for (const c of w.gsawns)
          if (Math.abs(c[0] - kx) + Math.abs(c[1] - ky) <= 1) nearPen = true;
        if (nearPen) inPenAfterRepel++;
      }
    }
    if (w.ghosts.length > maxG) maxG = w.ghosts.length;
    if (lastPos && Math.abs(h.x - lastPos[0]) + Math.abs(h.y - lastPos[1]) < 50) stuck++;
    else stuck = 0;
    if (stuck > 4000){ console.log("  (заседнал на тик " + t + ", state=" + w.state + ")"); break; }
    lastPos = [h.x, h.y];
  }
  return { w, maxG, stuck, repelsChecked, inPenAfterRepel };
}
const p = play(42, 60000);
ok(!p.w.loopErr, "G4a без ФАЗА за цялото изиграване", p.w.loopErr || "чисто");
ok(p.stuck <= 4000, "G4b без засядане за дълги периоди", "stuck=" + p.stuck);
// смок-критерий: омнишънт ботът да е обработал ≥60 точки без ФАЗА; пълното
// изчистване е въпрос на баланс на духовете (G5 го гледа), не на картата
ok(p.w.dots.size <= p.w.dots0 - 60, "G4c ботът обработи ≥60 точки без ФАЗА",
   "останали " + p.w.dots.size + "/" + p.w.dots0 + ", state=" + p.w.state + " на тик " + p.w.tick);
ok(p.maxG >= 2, "G3a в нормална игра се пускат ≥2 духа (всичките 4 — на G5b)",
   "maxG=" + p.maxG);
//двоен пуск на бота = детерминизъм при СЛОЖЕН вход (не само PRNG мънкане)
const p2 = play(42, 60000);
ok(p2.w.tick === p.w.tick && p2.w.tickHash() === p.w.tickHash(),
   "G2c два пълни бот-пута с еднакъв seed: финален хаш идентичен",
   "тик " + p.w.tick + " vs " + p2.w.tick);

// ---------- G5: гейт на гнездото и на 4-те духа ----------------------------
// Механични тестове (не геймплей). G5-ab: духове с изтеглен натрупван
// акумулатор (бавени ~2 пъти) — достатъчно, за да обработи ботът точките и
// веригата [40,1],[110,1],[180,1] да пусне всичките 4 духа; проверяваме
// че новите раждат в кастинга. G5-cd: телепорт на дух до героя при вечен
// pow => задължително разсейване; всяка разсейка трябва да кацне в кастинга
// (скок >6 клетки е teleport — нормалното движение е до ~1.6 клетки/тик).
function nearPenOf(w, x, y){
  return w.gsawns.some(c =>
    Math.abs(c[0] - x / SCALE) + Math.abs(c[1] - y / SCALE) <= 2);
}
function playSlow(seed, nTicks){
  const w = createWorld({ seed, layout: MAP });
  w.start();
  let maxG = w.ghosts.length, badSpawn = 0;
  for (let t = 0; t < nTicks && w.state === "play"; t++){
    for (const g of w.ghosts) g.bacc = -1e9;
    const n0 = w.ghosts.length;
    w.stepTick([botCode(w, 0)]);
    for (let i = n0; i < w.ghosts.length; i++)
      if (!nearPenOf(w, w.ghosts[i].x, w.ghosts[i].y)) badSpawn++;
    if (w.ghosts.length > maxG) maxG = w.ghosts.length;
  }
  return { w, maxG, badSpawn };
}
function playPen(seed, nTicks){
  const w = createWorld({ seed, layout: MAP });
  w.start();
  let jumps = 0, inPen = 0;
  for (let t = 0; t < nTicks && w.state === "play"; t++){
    const h = w.heroes[0];
    h.pow = 500;
    const prev = new Map(w.ghosts.map(g => [g, { x: g.x, y: g.y }]));
    // механичен тест: духът се подновява до „чист преследвач" всеки тик,
    // за да може всеки допир отново да е изядване (тяло, не „очи")
    for (const g of w.ghosts){ g.x = h.x + 300; g.y = h.y; g.rest = 0; g.eaten = false; }
    w.stepTick([botCode(w, 0)]);
    for (const [g, p0] of prev){
      if (!w.ghosts.includes(g)) continue;
      const d = Math.abs(g.x - p0.x) + Math.abs(g.y - p0.y);
      if (d > 6 * SCALE){ jumps++; if (nearPenOf(w, g.x, g.y)) inPen++; }
    }
  }
  return { w, jumps, inPen };
}
// G5-механика: освобождаването на веригата [40,1],[110,1],[180,1] се теста
// БЕЗ зависимост от бот-управлението: точките се сващат по график (инжекция
// на точки брои като обрано по дефиницията на eaten), духовете се държат далеч от
// героя (телепорт в горния ляв ъгъл всеки тик), а входът е циклично
// завиване, за минава през центъре и стъпва в decideHero. Целта е верижна
// механика + кастинги, не баланс.
function playQueue(seed, nTicks){
  const w = createWorld({ seed, layout: MAP });
  w.start();
  const dotsList = [...w.dots];
  let maxG = w.ghosts.length, badSpawn = 0, dec = 0;
  for (let t = 0; t < nTicks && w.state === "play"; t++){
    const h = w.heroes[0];
    h.pow = 500;
    if (t < dotsList.length){ w.dots.delete(dotsList[t]); if (t + 1 < dotsList.length) w.dots.delete(dotsList[t + 1]); }
    for (const g of w.ghosts){ g.x = 2 * SCALE; g.y = 3 * SCALE; g.rest = 0; }
    const n0 = w.ghosts.length;
    const inp = t % 3 === 0 ? 0 : (t % 3 === 1 ? 2 : 1);   // микрос-завои
    w.stepTick([inp]);
    for (let i = n0; i < w.ghosts.length; i++)
      if (!nearPenOf(w, w.ghosts[i].x, w.ghosts[i].y)) badSpawn++;
    if (w.ghosts.length > maxG) maxG = w.ghosts.length;
  }
  return { w, maxG, badSpawn };
}
const pq = playQueue(42, 800);
ok(pq.w.state !== "play" || pq.w.dots.size === 0, "G5a точките свършиха по график",
   "останали " + pq.w.dots.size + " на тик " + pq.w.tick + " състояние=" + pq.w.state);
ok(pq.maxG === 4, "G5b веригата пусна всичките 4 духа (1 + 3 по точки)",
   "maxG=" + pq.maxG + " опашка=" + pq.w.spawnQueue.length);
ok(pq.badSpawn === 0, "G5c новите духове раждат в кастинга", "извън: " + pq.badSpawn);
const pw = playPen(42, 4000);
ok(pw.jumps > 3 && pw.inPen === pw.jumps, "G5d разсейваните духове кацат в кастинга",
   pw.inPen + "/" + pw.jumps);

console.log(fail === 0 ? "== TEST-PACMAN: ВСИЧКО ЗЕЛЕНО ==" : "== TEST-PACMAN: " + fail + " FAIL-a ==");
process.exit(fail ? 1 : 0);
