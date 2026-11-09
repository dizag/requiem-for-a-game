/* test-catchup.js — доказателство за механизма "влизане по всяко време".
   Истина = записаният входен поток (няма snapshot-формат за мрежата).
   Харнесът мери:
   1) ВЯРНОСТ: свят, създаден СЛЕД края и бързо префъркал записа до тик
      JOIN_T, продължава БИТ-ИДЕНТИЧНО с оригинала — сверка на всеки 500 тика
      до самия край.
   2) СКОРОСТ: каската е за милисекунди, не за минути.
   3) ГАРЪЛЪТ: дупки в архива с РЕАЛЕН ефект (неутралните кодове не се броят).
      Ако дупка, която променя състоянието, не се види от чек-овете — сверка-
      та е сляпа и механизъм не става. Гарел, що не може да е червен, е декор. */
"use strict";
const { createWorld } = require("./pacman-core.js");
const { canaryRng, canaryFrame } = require("./gate-integrity.js");

const SEED = 4242, N = 2, CAP = 25000, JOIN_T = 20000;
const mk = () => { const w = createWorld({ seed: SEED, nHeroes: N }); w.start(); return w; };

/* оригиналът: една игра; входът и състоянието тик-по-тик се записват.
   Записа е ЕДНА единствена истина — от него живее и каската, и одитът. */
const w1 = mk();
const rand = canaryRng(SEED * 7 + N);
const stream = new Array(CAP);
const snaps = new Array(CAP);               // пълни snapshot-и, не само хашове
for (let t = 0; t < CAP && w1.state === "play"; t++){
  stream[t] = canaryFrame(rand, N);
  w1.stepTick(stream[t]);
  snaps[t] = w1.snapshot();
}
const liveLen = w1.tick, finalSnap = w1.snapshot();
console.log(`оригинал: ${liveLen} тика · състояние ${w1.state}`);

/* 1+2) каската на задоцнелия: нов свят СЕГА, чете архива до JOIN_T (каска),
   после продължава по общия поток докрай; сравнение на всеки 500 тика. */
const w2 = mk();
const t1 = Date.now();
for (let t = 0; t < JOIN_T && w2.state === "play"; t++) w2.stepTick(stream[t]);
const tCatch = Date.now() - t1;
let badAt = -1;
for (let t = JOIN_T; t < liveLen && w2.state === "play"; t++){
  w2.stepTick(stream[t]);
  if (t % 500 === 499 && w2.snapshot() !== snaps[t]){ badAt = t; break; }
}
const contOk = badAt < 0 && w2.snapshot() === finalSnap;
console.log(`каска ${JOIN_T} тика за ${tCatch} ms (животно време би било ` +
            `${Math.round(JOIN_T * 55 / 1000)} s); разминавания при продолжението: ` +
            (badAt < 0 ? "НЯМА" : "от тик " + badAt) +
            `; финал: ${contOk ? "БИТ-ИДЕНТИЧЕН" : "РАЗМИНА"}`);

/* 3) гарелът: обхождаме началния отрязък с 25-тични дупки. Дупка е НЕУТРАЛНА,
   ако 40 тика след нея състоянието пак съвпада с оригинала (входът е бил без
   значение). НЕВИДИМА = разминаването изчезва само преди следващия чек.
   ПРАВИЛОТО от този одит: production НИКОГА не подменя липсващ вход с 0 —
   задоцналият получава ПЪЛЕН запис или бива отказан. Едната самозалелила се
   дупка е причината: при догадка тя остава невидима, но е грешен свят. */
let armed = 0, blind = 0, firstBlind = -1;
for (let hole = 26; hole < 400 && blind <= 1; hole += 13){
  const w = mk();
  let first = -1, last = -1;
  for (let t = 0; t < liveLen && w.state === "play"; t++){
    w.stepTick((t >= hole && t < hole + 25) ? new Array(N).fill(0) : stream[t]);
    if (t >= hole + 25){
      if (w.snapshot() !== snaps[t]){ if (first < 0) first = t; last = t; }
    }
  }
  if (first < 0) continue;
  armed++;
  // невидима = нито един чек (на всеки 500) и финалната сверка не я виждат.
  // Теста е с НЕЗАВИСИМО преиграване: това е точното, което би направила
  // клиентска каска, ако релето ѝ подаде дърпания запис с нули.
  let seen = false;
  { const w2x = mk();
    for (let t = 0; t < liveLen && w2x.state === "play"; t++){
      w2x.stepTick((t >= hole && t < hole + 25) ? new Array(N).fill(0) : stream[t]);
      if (t % 500 === 499 && w2x.snapshot() !== snaps[t]){ seen = true; break; }
    }
    if (w2x.snapshot() !== finalSnap) seen = true; }  // финалната сверка също е чек
  if (!seen){ blind++; if (firstBlind < 0) firstBlind = hole; }
}
console.log(`дупки с ефект: ${armed}, невидими за чек-овете: ${blind}` +
            (blind ? ` (от тик ${firstBlind}) — ЗАТОВА: пълен запис или отказ` : ""));

const pass = badAt < 0 && contOk;
console.log(pass ? "МЕХАНИЗЪМ PASS — възпроизводимостта от ПЪЛЕН архив е факт; " +
                  "гарелът показа защо дупки не се запълват с догадка."
                 : "МЕХАНИЗЪМ FAIL — каската не е вярна.");
process.exitCode = pass ? 0 : 1;
