// test-dual.js — ГАТЕЛ 1 на Фаза 1: детерминизъм при N играчи.
// Два НЕЗАВИСИМИ екземпляра на ядрото, ЕДИН input-поток (запис/реплей
// + вариант с два независими потока, изчислени от собствената им промяна),
// rolling hash на състоянието С ВЕКИ ТИККЕР, 10 seed-а, 0 разминавания.
// + N-игрович реплей (4 и 32 играча) и лек perf проучител за мащабируемост.
const { createWorld } = require("./pacman-core.js");
const fs = require("fs");
const path = require("path");

function rng(seed){
  let a = seed >>> 0;
  return function(){
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// скриптиран "входен слой": предимно няма код, понякога завои/двоен тап.
function makeFrame(rand, nHeroes){
  const f = [];
  for (let i = 0; i < nHeroes; i++){
    const r = rand();
    f.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
  }
  return f;
}

let fails = 0, totalTicks = 0;
function fail(msg){ console.log("  FAIL " + msg); fails++; }

// ---------- метод А: запис/реплей (ЕДИН поток → 2 инстанции) -----------
function replayGate(label, seed, nHeroes, maxTicks){
  const A = createWorld({ seed, nHeroes, sctWindow: 0, dotSlow: false });
  A.trace = [];                       // чистota на пътищата, стъпка 1.1
  A.start();
  const rand = rng(seed * 7 + nHeroes);
  const frames = [];
  const hashesA = [];
  while (A.state === "play" && A.tick < maxTicks){
    const f = makeFrame(rand, nHeroes);
    frames.push(f);
    A.stepTick(f);
    hashesA.push(A.tickHash());       // ЕТАЛОН: хешът на А СЛЕД същия тикър
  }
  const B = createWorld({ seed, nHeroes, sctWindow: 0, dotSlow: false });
  B.start();
  let mismatch = -1;
  for (let t = 0; t < frames.length && B.state === "play"; t++){
    B.stepTick(frames[t]);
    if (hashesA[t] !== B.tickHash()){ mismatch = t; break; }
  }
  totalTicks += frames.length;
  const okRec = mismatch < 0 && B.snapshot() === A.snapshot();
  console.log(`${label} seed${seed} N=${nHeroes}: ${frames.length} тикъра, ` +
              `replay ${mismatch < 0 ? "БИТ-ЗА-БИТ" : "РАЗМИНАКА @" + mismatch} ` +
              `(${okRec ? "OK" : "FAIL"})`);
  if (!okRec) fail("replay разминака seed" + seed + " N=" + nHeroes);
  // чистота на сегментите: оста + клетките по пътя (двете краища + среда)
  let impure = 0, wallHits = 0;
  for (const [x0, y0, x1, y1] of A.trace){
    if (x0 !== x1 && y0 !== y1) impure++;
    const cells = [[x0, y0], [(x0 + x1) >> 1, (y0 + y1) >> 1], [x1, y1]];
    for (const [x, y] of cells){
      if (!A.cell(Math.round(x / 1000), Math.round(y / 1000))) wallHits++;
    }
  }
  console.log(`   paths: ${A.trace.length} сегмента, неоси ${impure}, в стена ${wallHits}, ` +
              `loopErr "${A.loopErr}"`);
  if (impure || wallHits || A.loopErr) fail("път през стена/неос seed" + seed);
  return { seed, nHeroes, frames, finalHash: A.tickHash(), ticks: frames.length };
}

// ---------- метод Б: ДВЕ независими игри (собствени потоци) ------------
// Два света, един и същ seed, входът се генерира от ЕДНАкъв скрипт,
// четящ САМО собствената си светлина (позиции/духове) — като два мрежови
// клиента, които са спрели на същите решения. Хеш по тикър = 0 разминавания.
function twinScripted(seed, nHeroes, maxTicks){
  const A = createWorld({ seed, nHeroes, sctWindow: 0, dotSlow: false });
  const B = createWorld({ seed, nHeroes, sctWindow: 0, dotSlow: false });
  A.start(); B.start();
  const bot = (w) => {
    // детерминистичен scripter: по-далеч от най-близкия дух, tie-ве по индекс
    const f = [];
    for (const h of w.heroes){
      if (!h.alive){ f.push(0); continue; }
      let gx = 999, gy = 999, bd = 1e9;
      for (const g of w.ghosts){
        const d = Math.abs(g.x - h.x) + Math.abs(g.y - h.y);
        if (d < bd){ bd = d; gx = g.x; gy = g.y; }
      }
      // избери посока (Манхатън от духа), която най-много отдалечава
      const cx = Math.round(h.x / 1000), cy = Math.round(h.y / 1000);
      const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
      let best = h.h, bestD = -1e9;
      for (let d = 0; d < 4; d++){
        const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1];
        if (!w.cell(nx, ny)) continue;
        const sc = Math.abs(nx * 1000 - gx) + Math.abs(ny * 1000 - gy) - d;
        if (sc > bestD){ bestD = sc; best = d; }
      }
      if (best === h.h){ f.push(0); continue; }
      const delta = (best - h.h + 4) % 4;
      if (delta === 2) f.push(3);
      else if (delta === 1) f.push(2);
      else f.push(1);
    }
    return f;
  };
  let mismatch = -1, ticks = 0;
  while (A.state === "play" && B.state === "play" && ticks < maxTicks){
    const fa = bot(A), fb = bot(B);
    A.stepTick(fa); B.stepTick(fb);
    if (A.tickHash() !== B.tickHash()){ mismatch = ticks; break; }
    ticks++;
  }
  totalTicks += ticks;
  const ok = mismatch < 0 && A.snapshot() === B.snapshot() &&
             A.tickHash() === B.tickHash();
  console.log(`twin(seed${seed},N=${nHeroes}): ${ticks} тикъра, ` +
              `краен hash ${A.tickHash()} === ${B.tickHash()} ` +
              `(${mismatch < 0 && ok ? "0 РАЗМИНАКИ" : "РАЗМИНАКА @" + mismatch})`);
  if (!ok) fail("twin разминака seed" + seed + " N=" + nHeroes);
  return { ticks, ended: A.state !== "play" };
}

console.log("=== метод А: record/replay, входен поток → 2 инстанции ===");
// соло: 10 seed-а до края на играта или 4000 тикъра
const solo = [];
for (let seed = 1; seed <= 10; seed++) solo.push(replayGate("solo", seed, 1, 4000));
// 4-игрович: 5 seed-а — спрелият играч не бива да разсинхронизира другите
const quad = [];
for (let seed = 1; seed <= 5; seed++) quad.push(replayGate("N4", seed, 4, 3000));
// груба проверка за мащаб: 32 играча, 2 инстанции
const big = replayGate("N32", 7, 32, 1200);

console.log("=== метод Б: два независими скриптирани потока (като мрежа) ===");
twinScripted(11, 1, 3000);
twinScripted(12, 4, 3000);
twinScripted(13, 16, 2000);

console.log("=== perf проучител (не е гейтел): 600 тикъра N32 с 16 духа ===");
{
  const t0 = Date.now();
  const w = createWorld({ seed: 99, nHeroes: 32, maxGhosts: 16, sctWindow: 0, dotSlow: false });
  w.start();
  const rand = rng(99);
  for (let t = 0; t < 600 && w.state === "play"; t++) w.stepTick(makeFrame(rand, 32));
  const dt = Date.now() - t0;
  console.log(`600 тикъра N32 за ${dt}ms (` + (600 / (dt / 1000)).toFixed(0) +
              " тикъра/сек; реално време изисква 20)");
}

// ---------- реплей файл (country product 3.5, seed-верифицируем) -------
fs.mkdirSync(path.join(__dirname, "replays"), { recursive: true });
const rep = {
  note: "един мач = seed + list-от-input-фреймове (кодове по играч).",
  protocol: "v3-core-lockstep", core: "pacman-core.js",
  runs: [...solo, ...quad, big]
};
fs.writeFileSync(path.join(__dirname, "replays", "determinism-run.json"),
                JSON.stringify(rep));
// verify: зареди файла и пусни всеки запис повторно
let repFail = 0;
const loaded = JSON.parse(fs.readFileSync(path.join(__dirname, "replays", "determinism-run.json"), "utf8"));
for (const r of loaded.runs){
  const w = createWorld({ seed: r.seed, nHeroes: r.nHeroes });
  w.start();
  for (const f of r.frames){ if (w.state !== "play") break; w.stepTick(f); }
  if (w.tickHash() !== r.finalHash) repFail++;
}
console.log("replay-файл: " + loaded.runs.length + " мача, " +
            (repFail === 0 ? "всички се реплейват бит-за-бит" : repFail + " грешни"));
if (repFail) fail("replay verify");

console.log(`\n=== ${totalTicks} тикъра общо ===`);
console.log(fails === 0
  ? "PASS ГАТЕЛ 1: 0 разминавания при " + totalTicks + " тикъра × N ∈ {1,4,16,32}"
  : "FAIL: " + fails + " проблема");
process.exitCode = fails === 0 ? 0 : 1;
