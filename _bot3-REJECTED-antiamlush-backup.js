// test-bot3.js — ГАТЕЛ 2 against the v3 kernel; bot v4 (02.11.2026): the
// bot now SEEKS DOTS (committed BFS target), it no longer rides an exit-
// gradient (win = all dots eaten; the exit plays no role since v3).
// Decisions every TICK (50 ms); commit window is the same 400 ms = 8 ticks.
// Criterion (2026-11-02 рекалибриран): цялост на пътя — 0 неосови/стени
// сегмента, 0 deadlock, 0 заседнали със свободна посока, 0 loopErr, и
// задължителна canary секция (случаен вход). Победите са INFO.
const { createWorld } = require("./pacman-core.js");
const S = 1000;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
const seedCount = +(process.argv[2] || 20);

/* Детерминистичен BFS от (sx,sy) към ПЪРВАТА клетка, изпълняваща pred.
   Връща {dir,x,y} — first step по пътя, или null. Задание: до 600 клетки,
   early stop. Редът на DIRS е фиксиран — резултатът е възпроизводим. */
function bfsTo(w, sx, sy, pred){
  const par = new Map();
  let fr = [[sx, sy]];
  const seen = new Set([sx + "," + sy]);
  let hit = null;
  for (let d = 0; d < 600 && fr.length && !hit; d++){
    const nx = [];
    for (const [x, y] of fr){
      for (let i = 0; i < 4; i++){
        const dd = DIRS[i], a = x + dd[0], b = y + dd[1];
        const k = a + "," + b;
        if (seen.has(k) || !w.cell(a, b)) continue;
        seen.add(k); par.set(k, x + "," + y);
        if (pred(a, b)){ hit = [a, b]; break; }
        nx.push([a, b]);
      }
      if (hit) break;
    }
    fr = nx;
  }
  if (!hit) return null;
  const startK = sx + "," + sy;
  let k = hit[0] + "," + hit[1];
  while (par.get(k) !== undefined && par.get(k) !== startK) k = par.get(k);
  const [fx, fy] = k.split(",").map(Number);
  for (let i = 0; i < 4; i++)
    if (sx + DIRS[i][0] === fx && sy + DIRS[i][1] === fy)
      return { dir: i, x: fx, y: fy };
  return null;
}

/* Разстоятелни полета: distField(x,y) = BFS дистанции от (x,y) нагоре
   (за плашите — колкото по-голямо, толкова по-далеч по ГЕОМЕТРИЯТА, не по
   права линия). Височина на "плашено" състояние = BFS-разстояние до героя. */
function distField(w, sx, sy, cap){
  const dist = new Map(); dist.set(sx + "," + sy, 0);
  let fr = [[sx, sy]];
  for (let d = 0; d < cap && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy, k = a + "," + b;
      if (!dist.has(k) && w.cell(a, b)){ dist.set(k, d + 1); nx.push([a, b]); }
    }
    fr = nx;
  }
  return dist;
}

function makeBot(w){
  // Бот v6 (аутопсито на 25k): смърт №1 = БЕЗКРАЙНО бягане от SCATTER-скитници
  // (никой не гони, а bot-ът обикаля с F-режим 10 000 тика в джоба на гнездото
  // и гладува за точки); смърт №2 = пинч от 2-3 пресрещача, а единичното поле
  // вижда само най-близкия. Лечба: заплаха = САМО истински гонещи (scatter/фрук
  // не са); скитник е заплаха само отблизо <4.5; при бяг ТОЧКИТЕ НЕ са смущение
  // (духът е на 50% под точки, а точките са победата); целта, застрахала 400
  // тика без ядене, се забранява (дупка-джоб като seed 14).
  let target = null;
  const ban = new Set();
  let idleT = 0, lastDots = w.dots.size;
  let flee = false;
  let lastD = null, sinceD = 0;
  return function botStep(){
    if (w.state !== "play") return;
    const st = w.heroes[0];
    if (!st.alive) return;
    sinceD++;
    if (w.dots.size < lastDots){ lastDots = w.dots.size; idleT = 0; ban.clear(); }
    else if (++idleT > 400){
      if (target !== null) ban.add(target);
      target = null; idleT = 0;
      if (ban.size > 60) ban.clear();
    }
    const x = st.x / S, y = st.y / S;
    const cx = Math.round(x), cy = Math.round(y);
    const cands = [];
    for (let i = 0; i < 4; i++){
      const d = DIRS[i];
      if (w.cell(cx + d[0], cy + d[1])) cands.push(i);
    }
    if (!cands.length) return;
    const h = st.h;
    // Плашители: на ловно прозорце — всеки дух; на scatter — само нагъсто.
    const prevFlee = flee;
    let fields = null;
    if (!w.frt){
      const hunt = !w.sct;
      for (const g of w.ghosts){
        const cd = Math.hypot(g.x / S - x, g.y / S - y);
        if (cd > 20) continue;
        if (!hunt && cd > 4.5) continue;
        const f = distField(w, Math.round(g.x / S), Math.round(g.y / S), 30);
        const here = f.get(cx + "," + cy);
        if (here === undefined ||
            here > (hunt ? (prevFlee ? 14 : 10) : 4)) continue;
        (fields || (fields = [])).push(f);
      }
    }
    flee = !!(fields && fields.length);
    let D;
    if (flee){
      // Бяг: макс. мин. BFS-разстояние. ТОЧКА по пътя = бонус: пресрещачът
      // под точки е на 50% и губи главата, а ние ядем по пътя. Dead-end
      // глобява се; обратът е без глоба (коридор с долбящ пресрещач).
      // NB: опит с комит при бяг (+1.5 марж) ПРОВЕДЕН 02.11: 13→9 победи —
      // ботът умира вместо да трепти, а трептенето понякога оцелява. Долу.
      let bv = -1e9;
      for (const i of cands){
        const d = DIRS[i];
        const a = cx + d[0], b = cy + d[1];
        let fd = 1e9;
        for (const f of fields){
          const v = f.get(a + "," + b);
          if (v === undefined) continue;
          if (v < fd) fd = v;
        }
        if (fd > 500) fd = 500;
        let deg = 0;
        for (const [dx, dy] of DIRS)
          if (w.cell(a + dx, b + dy)) deg++;
        // Анти-засада: погледаме 3 клетки НАПРЕД по посоката. Ако там има
        // дух по-близо от входа на коридора, клонът е капан (пинчът точно
        // през тесния коридор — seed 12/16). Глобата е под dead-end-а, за
        // да не избират в него по инерция.
        let ahead = 1e9;
        for (let step = 2; step <= 3; step++){
          const px = cx + d[0] * step, py = cy + d[1] * step;
          if (!w.cell(px, py)) break;
          for (const f of fields){
            const v = f.get(px + "," + py);
            if (v !== undefined && v < ahead) ahead = v;
          }
        }
        let v = fd + (w.dots.has(a * 1000 + b) ? 2.5 : 0)
                - (deg <= 1 ? 6 : deg === 2 ? 0 : 0);
        if (ahead < fd - 0.3) v -= 4;
        if (i === h && fd > 3) v += 0.4;
        if (v > bv){ bv = v; D = i; }
      }
    } else {
      if (target !== null && (!w.dots.has(target) || ban.has(target)))
        target = null;
      if (target === null){
        const t = bfsTo(w, cx, cy,
          (a, b) => !ban.has(a * 1000 + b) && w.dots.has(a * 1000 + b));
        if (t) target = t.x * 1000 + t.y;
      }
      if (target !== null){
        const p = bfsTo(w, cx, cy, (a, b) => a * 1000 + b === target);
        if (p) D = p.dir;
        else target = null;
      }
      if (D === undefined) D = h;
    }
    // anti-flutter: държим избраната посока 8 тика (= 400 ms), освен при бяг
    if (D !== lastD && sinceD < 8 && lastD !== null && cands.includes(lastD)){
      if (!flee) D = lastD;
    }
    if (D !== lastD){ lastD = D; sinceD = 0; }
    botStep.mode = flee ? "F" : (target !== null ? "T" : "W");
    w.setWant(0, D);
  };
}

/* ——— Рекалибриране 02.11.2026: критерият е ЦЯЛОСТ НА ПЪТЯ, не брой победи.
   Старите червени (0/15 победи) идват от бот-политиката (ботът стои в
   безизходно джобче — задача 2), не от ядрото; затова победите са INFO.
   Гарелът мери per game: неосови/стени сегменти, deadlock (>=200 тика без
   НИТО ЕДНО отместване), заседнали със свободна посока, ФАЗА. Инструментите
   са в gate-integrity.js. СТАРАТА стагнационна прекъсвачка е махната: тя
   режеше и легитимния hover, и истинския deadlock — сега вторият се засича
   сам. Секция Б (canary) е задължителна: ботовите seed-ове минават
   идентично и с развален phase-fix (доказано 02.11), а случайният вход на
   phase-audit дава на стария kernel 1..58 неосови сегмента в 8 от 10-те
   кейса. Гарел, който не може да стане червен, е декорация. */
if (require.main === module) {   // tools import makeBot без да пускат харнеса
const { measureGame, integrityOk, canaryRng, canaryFrame, CANARY } =
  require("./gate-integrity.js");
const CAP = +(process.env.MAXT || 4000);   // бюджет на ботова игра (като старите 4000)
const fmt = n => n.toLocaleString("en-US");
let wins = 0, deads = 0, timeouts = 0, failsA = 0;
console.log("=== СЕКЦИЯ А: ботови игри (победи = INFO; критерий = цялост) ===");
for (let seed = 1; seed <= seedCount; seed++){
  const w = createWorld({ seed });
  w.start();
  const bot = makeBot(w);
  const m = measureGame(w, CAP, () => { bot(); return [0]; });
  if (w.state === "win") wins++;
  else if (w.state === "over") deads++;
  else timeouts++;
  const ok = integrityOk(m);
  if (!ok) failsA++;
  const st = w.heroes[0];
  console.log(`seed ${String(seed).padStart(4)}: ${w.state.padEnd(4)} @ ` +
    `${(st.x/S).toFixed(1)},${(st.y/S).toFixed(1)} тикове ${m.ticks} ` +
    `духове=${w.ghosts.length} сегменти=${fmt(m.segs)} мръсни=${m.badSeg} ` +
    `deadlock=${m.dead ? "ДА(" + m.maxFrozen + "т)" : "няма"} ` +
    `заседнали=${m.stuck.length ? JSON.stringify(m.stuck) : "няма"}` +
    `${m.loopErr ? " <" + m.loopErr + ">" : ""} ${ok ? "OK" : "FAIL"}`);
}
console.log(`\nБОТ v3: ${wins} победи / ${deads} убити / ${timeouts} с достигнат ` +
            `лимит (INFO); нарушения на цялостта: ${failsA}/${seedCount}`);
console.log("=== СЕКЦИЯ Б: canary = 10-те кейса на phase-audit (случаен вход) ===");
let failsB = 0;
for (const [label, seed, n, budget] of CANARY){
  const w = createWorld({ seed, nHeroes: n });
  w.start();
  const rand = canaryRng(seed * 7 + n);
  const m = measureGame(w, budget, () => canaryFrame(rand, n));
  const ok = integrityOk(m);
  if (!ok) failsB++;
  console.log(`${label} s${seed} N=${n}: сегменти=${fmt(m.segs)} ` +
    `мръсни=${m.badSeg} deadlock=${m.dead ? "ДА(" + m.maxFrozen + "т)" : "няма"} ` +
    `заседнали=${m.stuck.length ? JSON.stringify(m.stuck) : "няма"}` +
    `${m.loopErr ? " <" + m.loopErr + ">" : ""} ${ok ? "OK" : "FAIL"}`);
}
const okAll = failsA === 0 && failsB === 0;
console.log(okAll ? "ГАТЕЛ 2 PASS" : `ГАТЕЛ 2 FAIL (А:${failsA} + Б:${failsB} нарушения)`);
process.exitCode = okAll ? 0 : 1;
}

module.exports = { makeBot, bfsTo };
