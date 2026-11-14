// test-arena.js — арена-гейтове за v3 (замества test-v2/test-bot2, 2026-11-01)
// Пуска се с РЕАЛНА арена-геометрия: seed 1 (R=3), 11 (R=3), 23 (R=2) — без
// коридорния харнес (CORR/cellFrom/posFrom). Критерии:
//   T1 челно дух-герой -> радиус 550 убива (няма преминаване)
//   T2 PvP челно -> ВЗАИМНО БЛОКИРАНЕ (равни състояния; без смърт, без
//      преминаване, крайно разстояние ~0.55 кльки)
//   T3 конвой -> не се яждат, и двамата се движат
//   T4 смесена двойка -> златният убива безправния (kill радиусът жив)
//   T5 speed v2: герой на pow изминава ~1.10x от разстоянието за 40 тика
//   T6 6-герои smoke: без ФАЗА + детерминизъм (два пускания = identity)
// Стартиране: node test-arena.js  (от project root)
"use strict";
const { createWorld, SCALE } = require("./pacman-core.js");

let pass = 0, fail = 0;
function ok(cond, label, detail){
  if (cond){ pass++; console.log("PASS " + label + (detail ? " — " + detail : "")); }
  else { fail++; console.log("FAIL " + label + (detail ? " — " + detail : "")); }
}
function world(seed, nHeroes){
  const w = createWorld({ seed, nHeroes: nHeroes || 1 });
  w.start();
  return w;
}
// най-дългата хоризонтална права от отворени клетки (за подреждане на сблъсъци)
function longestRun(w, minLen){
  let best = null;
  for (let y = 2; y < w.ROWS - 2; y++){
    for (let x = 1; x <= w.COLS - 4; x++){
      let len = 0;
      while (x + len < w.COLS - 1 && w.cell(x + len, y)) len++;
      if (len >= minLen && (!best || len > best.len)) best = { x, y, len };
    }
  }
  return best;
}

// ---------- T1: челно дух-герой убива (радиус 550 жив) ----------
for (const seed of [1, 11, 23]){
  const w = world(seed);
  const run = longestRun(w, 8);
  if (!run){ console.log(`SKIP T1 seed ${seed}: няма права ≥8`); continue; }
  const L = Math.min(run.len, 12);
  w.setPos(0, run.x + 1, run.y, 1);
  w.ghosts.length = 1;
  w.ghostSet(0, run.x + L, run.y, 3, 0);
  let crossed = false, prev = w.ghosts[0].x - w.heroes[0].x, t = 0;
  for (; t < 200 && w.state === "play"; t++){
    w.stepTick([0]);
    const dx = w.ghosts[0].x - w.heroes[0].x;
    if (prev > 0 && dx < 0) crossed = true;
    prev = dx;
  }
  ok(w.state === "over" && !crossed && !w.loopErr, `T1 челно дух-герой seed ${seed}`,
     `state=${w.state} crossed=${crossed} за ${t} тика`);
}

// ---------- T2: PvP челно = блокиране ----------
for (const seed of [1, 23]){
  const w = world(seed, 2);
  w.ghosts.length = 0;                       // изолираме PvP-правилото
  const run = longestRun(w, 8);
  if (!run){ console.log(`SKIP T2 seed ${seed}: няма права ≥8`); continue; }
  const L = Math.min(run.len, 10);
  w.setPos(0, run.x + 1, run.y, 1);
  w.setPos(1, run.x + L, run.y, 3);
  const [a, b] = w.heroes;
  let crossed = false, prev = b.x - a.x, t = 0;
  for (; t < 120 && w.state === "play"; t++){
    w.stepTick([0, 0]);
    const dx = b.x - a.x;
    if (prev > 0 && dx < 0) crossed = true;
    prev = dx;
  }
  const gap = (b.x - a.x) / SCALE;
  ok(a.alive && b.alive && !crossed && gap > 0.4 && gap < 0.75,
     `T2 PvP блокиране seed ${seed}`,
     `alive=${a.alive}/${b.alive} crossed=${crossed} gap=${gap.toFixed(2)} state=${w.state}`);
}

// ---------- T3: конвой (и двамата на изток, задният не наядя предния) ----------
{
  const w = world(1, 2);
  w.ghosts.length = 0;
  const run = longestRun(w, 12);
  if (!run){ console.log("SKIP T3: няма права ≥12"); }
  else {
    const L = Math.min(run.len, 12);
    w.setPos(0, run.x + 4, run.y, 1);
    w.setPos(1, run.x + 1, run.y, 1);
    const [a, b] = w.heroes;
    const x0 = b.x;
    let crossed = false, t = 0;
    for (; t < 60 && w.state === "play"; t++){
      w.stepTick([0, 0]);
      if (a.x - b.x < 1e-9) crossed = true;
    }
    const moved = (b.x - x0) / SCALE;
    ok(!crossed && a.alive && b.alive && moved > 3, "T3 конвой",
       `crossed=${crossed} задният_измине=${moved.toFixed(2)} от ${L - 1}`);
  }
}

// ---------- T4: смесена двойка — златният убива безправния ----------
{
  const w = world(1, 2);
  w.ghosts.length = 0;
  const run = longestRun(w, 8);
  if (!run){ console.log("SKIP T4: няма права ≥8"); }
  else {
    const L = Math.min(run.len, 10);
    w.setPos(0, run.x + 1, run.y, 1);
    w.setPos(1, run.x + L, run.y, 3);
    let t = 0, died = false;
    for (; t < 60 && w.state === "play"; t++){
      w.heroes[0].pow = 8000;                 // държим го активен до срещата
      w.stepTick([0, 0]);
      if (!w.heroes[1].alive){ died = true; break; }
    }
    ok(died && w.heroes[0].alive, "T4 mixed-kill (gold убива)",
       `died=${died} т=${t}, hero0 жив=${w.heroes[0].alive}`);
  ok(w.heroes[1].deadTo === "П1 с енерджър", "T4b жертвата носи името на убиеца",
     `deadTo=${w.heroes[1].deadTo}`);
  }
}

// ---------- T5: power speed v2 = 1.10x (per-hero budget) ----------
{
  const w0 = world(1);
  const run = longestRun(w0, 6);
  if (!run){ console.log("SKIP T5: няма права ≥6"); }
  else {
    const dist = (pow) => {
      const w = world(1);
      const h = w.heroes[0];
      w.setPos(0, run.x + 1, run.y, 1);
      let t = 0;
      for (; t < 40 && w.state === "play"; t++){
        if (pow) h.pow = 8000;
        w.stepTick([0]);
        if (!h.moving) break;
      }
      return (h.x - (run.x + 1) * SCALE) / SCALE;
    };
    const d0 = dist(false), dP = dist(true);
    const r = dP / d0;
    ok(Math.abs(r - 1.1) < 0.02, "T5 pow speed = 1.10x",
       `без=${d0.toFixed(2)} с=${dP.toFixed(2)} ratio=${r.toFixed(3)}`);
  }
}

// ---------- T6: 6-герои smoke + детерминизъм (двата seeds, inputs от PRNG) ----------
for (const seed of [1, 23]){
  const runs = [];
  for (let r = 0; r < 2; r++){
    const w = world(seed, 6);
    let a = (seed * 7919) >>> 0;
    const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ a; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let err = null;
    for (let t = 0; t < 400 && w.state === "play"; t++){
      const inputs = [];
      for (let i = 0; i < 6; i++) if (rnd() < 0.08) inputs.push((rnd() * 4) | 0);
      w.stepTick(inputs);
      if (w.loopErr){ err = w.loopErr; break; }
    }
    runs.push({ err, snap: w.snapshot(), state: w.state });
  }
  ok(!runs[0].err, `T6 без ФАЗА 6-герои seed ${seed}`, runs[0].err || "0 грешки за 400 тика");
  ok(runs[0].snap === runs[1].snap, `T6 детерминизъм seed ${seed}`,
     runs[0].snap === runs[1].snap ? "identity" : "!!! ДИВЕРГЕНЦИЯ !!!");
}

console.log(`\ntest-arena: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
