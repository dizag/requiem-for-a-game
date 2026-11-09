// test-bot3.js — ГАТЕЛ 2 against the v3 kernel: faithful port of bot v2
// (BFS gradient from exit + danger escape + anti-flutter commitment).
// Decisions every TICK (50 ms); commit window is the same 400 ms = 8 ticks.
// Criterion (2026-11-02 рекалибриран): цялост на пътя — 0 неосови/стени
// сегмента, 0 deadlock, 0 заседнали със свободна посока, 0 loopErr, и
// задължителна canary секция (случаен вход). Победите са INFO.
const { createWorld } = require("./_core_old.js");
const S = 1000;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
const seedCount = +(process.argv[2] || 20);

function bfsFieldFrom(w, sx, sy){
  const dist = new Map(); dist.set(sx + "," + sy, 0);
  let fr = [[sx, sy]];
  for (let d = 0; d < 600 && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy;
      if (!dist.has(a + "," + b) && w.cell(a, b)){ dist.set(a + "," + b, d + 1); nx.push([a, b]); }
    }
    fr = nx;
  }
  return dist;
}

function makeBot(w){
  // gradient to exit computed ONCE per game from the SHARED maze (legal info:
  // the whole maze is visible on screen in v2 too)
  const field = bfsFieldFrom(w, 7, 30);
  let lastD = null, sinceD = 0;
  return function botStep(){
    if (w.state !== "play") return;
    const st = w.heroes[0];
    if (!st.alive) return;
    sinceD++;
    const x = st.x / S, y = st.y / S;
    const cx = Math.round(x), cy = Math.round(y);
    let gh = null, gd = 99;
    for (const g of w.ghosts){
      const d = Math.hypot(g.x / S - x, g.y / S - y);
      if (d < gd){ gd = d; gh = g; }
    }
    const cands = [];
    for (let i = 0; i < 4; i++){
      const d = DIRS[i];
      if (w.cell(cx + d[0], cy + d[1])) cands.push(i);
    }
    if (!cands.length) return;
    const h = st.h;
    const danger = gh && gd <= 4.5 && (function(){
      const dx = gh.x / S - x, dy = gh.y / S - y;
      return Math.abs(dx) < 0.6 || Math.abs(dy) < 0.6;
    })();
    let D;
    if (danger){
      let bv = -1e9;
      for (const i of cands){
        const d = DIRS[i];
        const gDist = Math.abs(x + d[0] - gh.x / S) + Math.abs(y + d[1] - gh.y / S);
        const f = field.get((cx + d[0]) + "," + (cy + d[1]));
        const fV = f === undefined ? 99 : f;
        let v = gDist - 0.75 * fV;
        if (i === (h + 2) % 4) v -= 2.0;
        if (v > bv){ bv = v; D = i; }
      }
    } else {
      const tryList = cands.filter(i => i !== (h + 2) % 4);
      const list = tryList.length ? tryList : cands;
      let bv = 1e9;
      for (const i of list){
        const d = DIRS[i];
        const f = field.get((cx + d[0]) + "," + (cy + d[1]));
        if (f === undefined) continue;
        let v = f;
        if (i === h) v -= 0.45;
        if (Math.abs(d[0])) v += 0.25;
        if (v < bv){ bv = v; D = i; }
      }
      if (D === undefined) D = h;
    }
    // anti-flutter: keep the committed direction 8 ticks (= 400 ms) unless danger
    if (D !== lastD && sinceD < 8 && lastD !== null && cands.includes(lastD)){
      if (!danger) D = lastD;
    }
    if (D !== lastD){ lastD = D; sinceD = 0; }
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
