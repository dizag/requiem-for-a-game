// debug-t6-repro.js — repro на T6 + базови линии ЗАЕДНО с #1/#2 (HANDOFF 2026-11-01)
// Стартиране: node debug-t6-repro.js   (cwd = project root)
// A = сегашният T6 (ghost на y=246.5 -> извън арената) — обяснение на 0/18
// B = челно дух-герой на валидна арена-геометрия (радиус 550 жив ли е)
// C = PvP челно без духове (ПРЕДИ #2: взаимно убийство; СЛЕД: блокиране)
// D = разстояние за 50 тика с принудителен pow (ПРЕДИ #1: 1.00x; СЛЕД: ~1.10x)
// E = детерминизъм: B два пъти = идентичен snapshot
// F = конвой: двама на изток, задният да не наяде предния (gap >= 0.55)
// G = смесена двойка: златен гони безправен -> смъртта остава
// H = двамата на pow -> СЛЕД решението: блокиране, без смърт
const { createWorld, SCALE } = require('./pacman-core.js');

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
function P(m){ return '(' + (m.x / SCALE).toFixed(2) + ',' + (m.y / SCALE).toFixed(2) + ')'; }

// ---------- A: сегашният T6 exact ----------
console.log('--- A: T6 exact (ghostSet y=246.5, ROWS=70) ---');
{
  const w = createWorld({ seed: 1 });
  w.start();
  w.ghostSet(0, 7, 246.5, 2, 0);
  const h = w.heroes[0];
  let t = 0;
  for (; t < 300 && w.state === 'play'; t++){
    w.stepTick([0]);
    if (w.loopErr) break;
  }
  console.log('A: state=' + w.state + ' след ' + t + ' тика; loopErr=' + (w.loopErr || '-'));
  console.log('A => извод: ' + (w.loopErr ? 'ФАЗА от out-of-bounds духа = геометрия на харнеса, не физика'
    : 'няма ФАЗА; виж позициите'));
}

// ---------- B: челно дух-герой, валидна геометрия ----------
console.log('--- B: челно ДУХ-герой на валидна права ---');
{
  for (const seed of [1, 5, 9]){
    const w = createWorld({ seed });
    w.start();
    const run = longestRun(w, 8);
    if (!run){ console.log('B seed ' + seed + ': няма права ≥8 — пропуснат'); continue; }
    const L = Math.min(run.len, 12);
    const h = w.heroes[0];
    w.setPos(0, run.x + 1, run.y, 1);
    w.ghosts.length = 1;
    w.ghostSet(0, run.x + L, run.y, 3, 0);
    let crossed = false, prevDx = w.ghosts[0].x - h.x;
    let t = 0;
    for (; t < 200 && w.state === 'play'; t++){
      w.stepTick([0]);
      const dx = w.ghosts[0].x - h.x;
      if (prevDx > 0 && dx < 0) crossed = true;
      prevDx = dx;
    }
    console.log('B seed ' + seed + ': state=' + w.state + ' за ' + t + ' тика, crossed=' + crossed +
      ' (очаквано over = радиус 550 жив)');
  }
}

// ---------- C: PvP челно без духове ----------
console.log('--- C: PvP челно безpower (2 герои, 0 духа) ---');
console.log('    ПРЕДИ #2: смърт и двамата; СЛЕД #2: спират, живи, без преминаване');
{
  for (const tag of ['base']){
    const w = createWorld({ seed: 1, nHeroes: 2 });
    w.start();
    w.ghosts.length = 0;
    const run = longestRun(w, 8);
    const L = Math.min(run.len, 10);
    w.setPos(0, run.x + 1, run.y, 1);
    w.setPos(1, run.x + L, run.y, 3);
    const [a, b] = w.heroes;
    let crossed = false, prevDx = b.x - a.x;
    let t = 0, deathTick = -1;
    for (; t < 100 && w.state === 'play'; t++){
      w.stepTick([0, 0]);
      if (!a.alive || !b.alive){ deathTick = t; break; }
      const dx = b.x - a.x;
      if (prevDx > 0 && dx < 0) crossed = true;
      prevDx = dx;
    }
    console.log('C: state=' + w.state + ' deathTick=' + deathTick + ' crossed=' + crossed +
      ' gap=' + ((b.x - a.x) / SCALE).toFixed(2) + ' alive=' + a.alive + '/' + b.alive);
  }
}

// ---------- D: разстояние с/без принудителен pow ----------
console.log('--- D: изминато за 50 тика (права ≥12, hero-only) ---');
console.log('    ПРЕДИ #1: ratio 1.000; СЛЕД #1: ~1.100');
{
  const w = createWorld({ seed: 1 });
  w.start();
  const run = longestRun(w, 12);
  if (!run) console.log('D: няма дълга права — пропуснат');
  else {
    const res = {};
    for (const pow of [false, true]){
      const w2 = createWorld({ seed: 1 });
      w2.start();
      const h = w2.heroes[0];
      w2.setPos(0, run.x + 1, run.y, 1);
      let t = 0;
      for (; t < 50 && w2.state === 'play'; t++){
        if (pow) h.pow = 8000;
        w2.stepTick([0]);
        if (!h.moving) break;
      }
      res[(pow ? 'pow' : 'noPow') + '_дист'] = +(((h.x - (run.x + 1) * SCALE) / SCALE)).toFixed(2);
      res[(pow ? 'pow' : 'noPow') + '_тики'] = t;
    }
    console.log('D: ' + JSON.stringify(res) + ' => ratio=' +
      (res.pow_дист / res.noPow_дист).toFixed(3));
  }
}

// ---------- E: детерминизъм на B ----------
console.log('--- E: B два пъти = идентичен snapshot ---');
{
  const snaps = [];
  for (let r = 0; r < 2; r++){
    const w = createWorld({ seed: 1 });
    w.start();
    const run = longestRun(w, 8);
    const L = Math.min(run.len, 12);
    w.setPos(0, run.x + 1, run.y, 1);
    w.ghosts.length = 1;
    w.ghostSet(0, run.x + L, run.y, 3, 0);
    for (let t = 0; t < 200 && w.state === 'play'; t++) w.stepTick([0]);
    snaps.push(w.snapshot());
  }
  if (snaps.length === 2)
    console.log('E: ' + (snaps[0] === snaps[1] ? 'IDENTICHNI (0 дивергенции)' : '!!! РАЗЛИЧНИ !!!'));
}

// ---------- F: конвой (съща посока) ----------
console.log('--- F: конвой на изток, 0 духа ---');
console.log('    СЛЕД #2: двамата живи, задният НЕ наядя предния (gap>0), и двамата мръднали');
{
  const w = createWorld({ seed: 1, nHeroes: 2 });
  w.start();
  w.ghosts.length = 0;
  const run = longestRun(w, 12);
  const L = Math.min(run.len, 12);
  w.setPos(0, run.x + 4, run.y, 1);          // предният
  w.setPos(1, run.x + 1, run.y, 1);          // задният, ~3 клетки зад
  const [a, b] = w.heroes;
  const x0b = b.x;
  let minGap = 9e9, crossed = false;
  let t = 0;
  for (; t < 60 && w.state === 'play'; t++){
    w.stepTick([0, 0]);
    const gap = (a.x - b.x) / SCALE;
    if (gap < 1e-9) crossed = true;
    if (gap < minGap) minGap = gap;
  }
  console.log('F: state=' + w.state + ' alive=' + a.alive + '/' + b.alive +
    ' crossed=' + crossed + ' minGap=' + minGap.toFixed(2) +
    ' задният_измине=' + (((b.x - x0b) / SCALE)).toFixed(2) + ' от ' + (L - 1) + ' кльки');
}

// ---------- G: смесена двойка — златен убива безправния ----------
console.log('--- G: hero0 на pow,gony hero1 без power ---');
console.log('    ПРЕДИ и СЛЕД: безправният умира (mixed-kill остава); IMPORTANT: няма блокаж тук');
{
  const w = createWorld({ seed: 1, nHeroes: 2 });
  w.start();
  w.ghosts.length = 0;
  const run = longestRun(w, 12);
  const L = Math.min(run.len, 10);
  w.setPos(0, run.x + 1, run.y, 1);
  w.setPos(1, run.x + L, run.y, 3);   // на запад, СРЕЩУ hero0 ( earlier 0=нагоре грешеше)
  let t = 0, over = -1;
  for (; t < 60 && w.state === 'play'; t++){
    w.heroes[0].pow = 8000;
    w.stepTick([0, 0]);
    if (!w.heroes[1].alive){ over = t; break; }
  }
  console.log('G: deathTick=' + over + ' state=' + w.state +
    ' (очаквано: смърт на hero1 ~при среща)');
}

// ---------- H: двамата на pow ----------
console.log('--- H: двамата на pow, челно ---');
console.log('    РЕШЕНИЕ (Adit 2026-11-01): ВЗАИМНО БЛОКИРАНЕ. СЛЕД: без смърт');
{
  const w = createWorld({ seed: 1, nHeroes: 2 });
  w.start();
  w.ghosts.length = 0;
  const run = longestRun(w, 12);
  const L = Math.min(run.len, 10);
  w.setPos(0, run.x + 1, run.y, 1);
  w.setPos(1, run.x + L, run.y, 3);
  const [a, b] = w.heroes;
  let t = 0, deathTick = -1, crossed = false, prevDx = b.x - a.x;
  for (; t < 100 && w.state === 'play'; t++){
    a.pow = b.pow = 8000;
    w.stepTick([0, 0]);
    if (!a.alive || !b.alive){ deathTick = t; break; }
    const dx = b.x - a.x;
    if (prevDx > 0 && dx < 0) crossed = true;
    prevDx = dx;
  }
  console.log('H: state=' + w.state + ' deathTick=' + deathTick + ' crossed=' + crossed +
    ' gap=' + ((b.x - a.x) / SCALE).toFixed(2) + ' alive=' + a.alive + '/' + b.alive);
  console.log('H => ПРЕДИ #2: mutual kill (и двамата на pow умират по сегашния код); СЛЕД: blocking');
}
process.exit(0);
