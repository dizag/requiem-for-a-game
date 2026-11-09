/* test-hotjoin-unit.js — MODEL E: горещ вход на НОВ играч, ниво ядро.
   Доказва инварианта ЕДНА ОБЩА СЛЕДА при смяна на броя герои midd-stream:
   1) Обявените свободни места са героят-дупка ОТ ТИК 0 (alive=false, без
      auto-respawn в ядрото — проверено). Дупката е ПРАВИЛОТО, не догадка:
      кодът 0 по нея е обявено в следата, не patch с нули.
   2) Входът на новия играч =(stream-събитие REVIVE/JOIN на даден тик) +
      реални кодове след него. Всички реплики прилагат същото правило на
      същия тик → светът остава един.
   3) ВЯРНОСТ: пълно преиграване на следата (хидратиране) е бит-идентично
      с оригинала — сверка на всеки 100 тика + финал. Скоростта е за
      милисекунди (няма нужда от snapshot-формат за вярност; той е
      резервен път за много дълги следа).
   4) ГАРДЪТ: ако пропуснем revive-събитието, светът ТРЯБВА да се размени
      от първите ~50 тика. Ако не — проверките са слепи и механизмът не
      струва нищо.
   Линейките:
   L1: 4 места, местата 2,3 са дупки от 0; място 2 се вдига на тик REVIVE
       с реален вход после. Оригинален свят vs пълно преиграване.
   L2: същата следа, но втората реплика ползва СРЕДЕН snapshot (снимка на
       тик SPLIT) + остатъка — само при свят, строен с N от следата.
   L3: гард — без revive → задължително разминаване (armed). */
"use strict";
const { createWorld } = require("./pacman-core.js");

function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0;
  let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t;
  return ((t^t>>>14)>>>0)/4294967296; }; }

function makeWorld(seed, N, vacant){        // DECLARED room: N места от тик 0
  const w = createWorld({ seed, nHeroes: N });
  for (const s of vacant) w.heroes[s].alive = false;  // дупка от тик 0
  w.start();
  return w;
}

function makeStream(seed, N, vacant, revive, cap){
  const rnd = mulberry32(seed * 7 + N);
  const stream = [];
  for (let t = 0; t < cap; t++){
    const f = [];
    for (let i = 0; i < N; i++){
      // дупката дава 0 по ПРАВИЛОТО; след revive-а мястото е живо
      if (vacant.includes(i) && t < revive) { f.push(0); continue; }
      f.push(rnd() < 0.6 ? 0 : 1 + ((rnd() * 4) | 0));
    }
    stream.push(f);
  }
  return stream;
}

function replay(seed, N, vacant, revive, stream, startT, snapshotAt){
  // хидратиране: ПЪЛНО преиграване [0..startT) после поток до края
  const w = makeWorld(seed, N, vacant);
  if (snapshotAt !== undefined){           // L2: среден snapshot вместо реплей
    const src = makeWorld(seed, N, vacant);
    for (let t = 0; t < snapshotAt && src.state === "play"; t++){
      if (revive !== undefined) revive(src, t);
      src.stepTick(stream[t]);
    }
    w.restore(src.serialize());
  }
  for (let t = startT; t < stream.length && w.state === "play"; t++){
    if (revive !== undefined) revive(w, t);
    w.stepTick(stream[t]);
  }
  return w;
}

let fails = 0;
const CASES = [
  { seed: 4242, N: 4, vacant: [2, 3], revive: 900,  cap: 1500, split: 1000 },
  { seed:  909, N: 3, vacant: [2],    revive: 1200, cap: 2000, split: 1500 },
  { seed:13107, N: 4, vacant: [1, 2, 3], revive: undefined, cap: 1200, split: 800 },
  { seed: 777, N: 2, vacant: [],      revive: 0,    cap: 1000, split: 500 },
];

for (const c of CASES){
  const stream = makeStream(c.seed, c.N, c.vacant, c.revive ?? 1e9, c.cap);
  const rev = (c.revive === undefined) ? undefined
    : (w, t) => { if (t === c.revive)
        for (const s of c.vacant) w.heroes[s].alive = true; };
  // оригинал
  const ref = makeWorld(c.seed, c.N, c.vacant);
  const snaps = [];
  for (let t = 0; t < stream.length && ref.state === "play"; t++){
    if (rev) rev(ref, t);
    ref.stepTick(stream[t]);
    snaps.push(ref.snapshot());
  }
  const refEnd = ref.snapshot();
  // L1: пълно преиграване
  let bad1 = -1;
  {
    const w = makeWorld(c.seed, c.N, c.vacant);
    for (let t = 0; t < snaps.length && w.state === "play"; t++){
      if (rev) rev(w, t);
      w.stepTick(stream[t]);
      if (t % 100 === 99 && w.snapshot() !== snaps[t]){ bad1 = t; break; }
    }
    if (bad1 < 0 && w.snapshot() !== refEnd) bad1 = snaps.length;
  }
  // L2: среден snapshot (само при реален rev-път има смисъл; правим го и без)
  let bad2 = -1;
  {
    const t0 = Date.now();
    const w = replay(c.seed, c.N, c.vacant, rev, stream, c.split, c.split);
    if (w.snapshot() !== refEnd) bad2 = 0;
    if (Date.now() - t0 > 4000) bad2 = 9999;   // бюджет 4 s за хидратиране
  }
  // L3: гард — пропуснат revive при Vacant-с-revive трябва да размени
  let armed = true;
  if (c.revive !== undefined && c.vacant.length){
    const w = makeWorld(c.seed, c.N, c.vacant);   // БЕЗ revive
    armed = false;
    for (let t = 0; t < snaps.length && w.state === "play"; t++){
      w.stepTick(stream[t]);
      if (w.snapshot() !== snaps[t]){ armed = true; break; }
    }
    if (!armed) armed = w.snapshot() !== refEnd;   // или разминаване в края
  }
  const ok = bad1 < 0 && bad2 < 0 && armed;
  if (!ok) fails++;
  console.log(`seed ${c.seed} N=${c.N} vacant=[${c.vacant}] revive@${c.revive}: ` +
    `replay=${bad1 < 0 ? "БИТ-ИДЕНТИЧЕН" : "РАЗМИНА@" + bad1}, ` +
    `split-snap=${bad2 < 0 ? "OK" : (bad2 === 9999 ? "Бавно" : "РАЗМИНА")}, ` +
    `гард=${armed ? "armed" : "СЛЯП!"} → ${ok ? "PASS" : "FAIL"}`);
}

console.log(fails ? `MODEL E UNIT: ${fails} ЛИНИКИ ЧЕРвени` :
      "MODEL E UNIT: ЕДНАТА СЛЕДА ДЪРЖИ — дупка-от-0 + revive-събитето " +
      "възпроизвеждат света бит-идентично; гардът е armed.");
process.exitCode = fails ? 1 : 0;
