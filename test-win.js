/* test-win.js — winnability probe v3 (Step 7 данни за баланса).
   Omniscient bot. Поправки спрямо v2:
   - следващият център се смята по оста на движение (floor/ceil), не с round
     (v2 го слагаше с 1 клетка прекалено напред -> решения за стени);
   - код към стена се забранява;
   - спрелият hero се събужда (най-добър отворен съсед, включително реверс)
     — v2 връщаше 0 и играта заседяваше за стотици хиляди тика;
   - flee при дух <=5 cells; в seek режим клетка, до която духът е по-близо,
     минава с penalty. */
const { createWorld, SCALE } = require('./pacman-core.js');
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x + ',' + y;

function bfsField(w, sx, sy, maxDepth, stopOnDot, ban) {
  const dist = new Map();
  dist.set(key(sx, sy), 0);
  let frontier = [[sx, sy]];
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const [x, y] of frontier) {
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (dist.has(k) || !w.cell(nx, ny)) continue;
        dist.set(k, d + 1);
        if (stopOnDot && w.dots.has(nx * 1000 + ny) && !(ban && ban.has(k))) return { dist, dot: [nx, ny] };
        next.push([nx, ny]);
      }
    }
    frontier = next;
  }
  return { dist, dot: null };
}

// следващият център, на който core-ът ще ЧЕТЕ want (или сегашният, ако е на център)
function nextPoint(w, h) {
  const S = SCALE;
  if (h.x % S === 0 && h.y % S === 0) {
    const x = h.x / S, y = h.y / S;
    if (!w.cell(x, y)) return null;
    return { x, y, at: true };
  }
  const d = DIRS[h.h];
  let px, py;
  if (d[1] === -1) { py = Math.floor(h.y / S); px = Math.round(h.x / S); }
  else if (d[1] === 1) { py = Math.ceil(h.y / S); px = Math.round(h.x / S); }
  else if (d[0] === 1) { px = Math.ceil(h.x / S); py = Math.round(h.y / S); }
  else { px = Math.floor(h.x / S); py = Math.round(h.y / S); }
  if (!w.cell(px, py)) return null;
  return { x: px, y: py, at: false };
}

const bots = new WeakMap();

function chooseDir(w, bs, h, fromX, fromY, candCells, gD, g) {
  // връща абсолютна посока (0..3) или null
  if (h.pow > 0 && g && gD <= 4) {
    // прозорче на енерджъра: гоним духа САМО ако е наблизо — паниката е
    // случайна и далечният се не хваща; иначе точките са по-ценни
    const gf = bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 16, false);
    let best = 1e9, out = null;
    for (const [di, nx, ny] of candCells) {
      const v = gf.dist.get(key(nx, ny));
      if (v !== undefined && v < best) { best = v; out = di; }
    }
    return out;
  }
  if (g && gD <= 5) {
    const gf = bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 14, false);
    let best = -1, out = null;
    for (const [di, nx, ny] of candCells) {
      const v = gf.dist.has(key(nx, ny)) ? gf.dist.get(key(nx, ny)) : 0;
      if (v > best) { best = v; out = di; }
    }
    return out;
  }
  const tkey = bs.target ? bs.target[0] * 1000 + bs.target[1] : -1;
  if (!bs.target || !(w.dots.has(tkey) || w.energ.has(tkey))) {
    // енерджър на видно разстояние е по-ценен от точка: първо той
    let eBest = null, eD = 11;
    for (const ek of w.energ) {
      const ex = (ek / 1000) | 0, ey = ek % 1000;
      const d = Math.abs(ex - fromX) + Math.abs(ey - fromY);
      if (d < eD) { eD = d; eBest = [ex, ey]; }
    }
    if (eBest) bs.target = eBest;
    else {
      const df = bfsField(w, fromX, fromY, 30, true, bs.ban);
      bs.target = df.dot || null;
    }
  }
  if (!bs.target) return null;
  const tf = bfsField(w, bs.target[0], bs.target[1], 30, false);
  let gNear = 99;
  if (g) gNear = Math.abs(g.x / SCALE - fromX) + Math.abs(g.y / SCALE - fromY);
  let best = 1e9, out = null;
  for (const [di, nx, ny] of candCells) {
    const v = tf.dist.get(key(nx, ny));
    if (v === undefined) continue;
    let pen = 0;
    if (g && gNear <= 5 && !h.pow) {
      const gf = bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 8, false);
      const gd = gf.dist.has(key(nx, ny)) ? gf.dist.get(key(nx, ny)) : 0;
      const mine = tf.dist.has(key(nx, ny)) ? tf.dist.get(key(nx, ny)) : 99;
      if (gd < mine) pen = 50;
    }
    const score = v + pen;
    if (score < best) { best = score; out = di; }
  }
  return out;
}

function botCode(w, i) {
  const h = w.heroes[i];
  if (!h.alive) return 0;
  let st = bots.get(w); if (!st) { st = {}; bots.set(w, st); }
  let bs = st[i]; if (!bs) { bs = st[i] = { target: null, ban: new Set(), idle: 0, dots0: w.dots.size }; };
  if (w.dots.size < bs.dots0) { bs.idle = 0; bs.dots0 = w.dots.size; } else bs.idle++;
  if (bs.idle > 500) { if (bs.target) bs.ban.add(key(bs.target[0], bs.target[1])); bs.target = null; bs.idle = 40;
    if (bs.ban.size > 60) bs.ban.clear(); }

  // ---- спрелият hero: събуди сега ----
  if (!h.moving) {
    const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);
    let gD = 99, g = null;
    for (const gh of w.ghosts) {
      const d = Math.abs(gh.x / SCALE - cx) + Math.abs(gh.y / SCALE - cy);
      if (d < gD) { gD = d; g = gh; }
    }
    const cands = [];
    for (let di = 0; di < 4; di++) {
      const [dx, dy] = DIRS[di];
      if (w.cell(cx + dx, cy + dy)) cands.push([di, cx + dx, cy + dy]);
    }
    if (!cands.length) return 0;
    let wantDi = null;
    if (!h.pow && g && gD <= 8) {
      const gf = bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 12, false);
      let best = -1;
      for (const [di, nx, ny] of cands) {
        const v = gf.dist.has(key(nx, ny)) ? gf.dist.get(key(nx, ny)) : 0;
        if (v > best) { best = v; wantDi = di; }
      }
    } else {
      bs.target = null;
      wantDi = chooseDir(w, bs, h, cx, cy, cands, gD, g);
    }
    if (wantDi === null) wantDi = cands[0][0];
    const diff = (wantDi - h.want + 4) % 4;
    if (diff === 1) return 2;
    if (diff === 3) return 1;
    if (diff === 2) return 3;
    return 0;
  }

  // ---- движещият се hero ----
  const P = nextPoint(w, h);
  if (!P) return 0;
  const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);

  let gD = 99, g = null;
  for (const gh of w.ghosts) {
    const gx = gh.x / SCALE, gy = gh.y / SCALE;
    const d = Math.min(
      Math.abs(gx - cx) + Math.abs(gy - cy),
      Math.abs(gx - P.x) + Math.abs(gy - P.y));
    if (d < gD) { gD = d; g = gh; }
  }

  // кандидати ЗАЕДНО с реверса (без него ботът няма изход от мъртъв ъгъл);
  // решението за реверс е отдолу — само при опасност или капан
  const all = [];
  for (let di = 0; di < 4; di++) {
    const [dx, dy] = DIRS[di];
    if (w.cell(P.x + dx, P.y + dy)) all.push([di, P.x + dx, P.y + dy]);
  }
  if (!all.length) return 0;
  const noBack = all.filter(([di]) => P.at || di !== (h.h + 2) % 4);
  const fleeing = !h.pow && gD <= 5;
  const cands = fleeing ? all : (noBack.length ? noBack : all);

  let wantDi = null;
  if (fleeing) {
    wantDi = chooseDir(w, bs, h, P.x, P.y, cands, gD, g);
    bs.target = null;
  } else {
    wantDi = chooseDir(w, bs, h, P.x, P.y, cands, gD, g);
    if (wantDi === null) wantDi = noBack.some(([di]) => di === h.h) ? h.h : (noBack[0] ? noBack[0][0] : all[0][0]);
  }
  if (wantDi === null) return 0;

  const diff = (wantDi - h.want + 4) % 4;
  if (diff === 0) return 0;
  // реверс (diff 2) само при опасност или капан (единственият изход е назад)
  if (diff === 2 && !fleeing && noBack.length > 1) {
    const alt = noBack.find(([di]) => di !== h.h);
    if (alt) { const d2 = (alt[0] - h.want + 4) % 4; return d2 === 1 ? 2 : d2 === 3 ? 1 : 0; }
    return 0;
  }
  if (diff === 1) return 2;
  if (diff === 3) return 1;
  return 3;
}

function run(seed, nHeroes, opts, ghostless) {
  const w = createWorld(Object.assign({ seed, nHeroes }, opts || {}));
  const dots0 = w.dots.size;
  if (ghostless) { w.ghosts.length = 0; w.spawnQueue.length = 0; } // чист nav-тест
  w.start();
  const t0 = Date.now();
  const maxT = Number(process.env.MAXT || 200000);
  while (w.state === 'play' && w.tick < maxT) {
    const frame = [];
    for (let k = 0; k < nHeroes; k++) frame.push(botCode(w, k));
    w.stepTick(frame);
  }
  return {
    seed, state: w.state, tick: w.tick, dots0,
    pct: +(100 * (dots0 - w.dots.size) / dots0).toFixed(1),
    ghostsEnd: w.ghosts.length, deaths: w.heroes.filter(x => !x.alive).length,
    ms: Date.now() - t0, loopErr: w.loopErr || ''
  };
}

/* === MAIN GATE (рекалибриран 2026-11-02): критерий = ЦЯЛОСТ НА ПЪТЯ.
   Старите 90% победи минават и с развален phase-fix (бот-seed-овете дават
   идентични траектории стар/нов kernel), затова победите са само INFO.
   Секция А = 12-те аренени игри с all-seeing бот (без стагнационна
   прекъсвачка — истинският deadlock се засича сам, >=200 тика без нито едно
   отместване = FAIL). Секция Б = canary: exact replay на 10-те phase-audit
   кейса със случаен вход — там старият kernel дава 1..58 неосови сегмента.
   Инструментите: gate-integrity.js. run() долу е НЕПРОМЕНЕН за tool-а
   (import-ват го ~16 файла); гарелът мери през собствения си луп. */
if (require.main === module) {
  const { measureGame, integrityOk, canaryRng, canaryFrame, CANARY } =
    require("./gate-integrity.js");
  const seeds = Number(process.env.SEEDS || 12);
  const N = Number(process.env.N || 1);
  const MAXT = Number(process.env.MAXT || 200000);
  const opts = {};
  if (process.env.MAZE) { const [c, r] = process.env.MAZE.split('x'); opts.cols = +c; opts.rows = +r; }
  if (process.env.DENS) opts.density = +process.env.DENS;
  const fmt = n => n.toLocaleString("en-US");
  const line = (tag, m, extra) => `${tag}: ${m.state}@${m.ticks}t ` +
    `сегменти=${fmt(m.segs)} мръсни=${m.badSeg} ` +
    `deadlock=${m.dead ? "ДА(" + m.maxFrozen + "т)" : "няма"} ` +
    `заседнали=${m.stuck.length ? JSON.stringify(m.stuck) : "няма"}` +
    `${m.loopErr ? " <" + m.loopErr + ">" : ""}${extra ? " " + extra : ""} ` +
    `${integrityOk(m) ? "OK" : "FAIL"}`;
  let fails = 0, wins = 0;
  console.log("=== СЕКЦИЯ А: арени с бот (победи = INFO; критерий = цялост) ===");
  for (let s = 1; s <= seeds; s++) {
    const w = createWorld(Object.assign({ seed: s * 7919, nHeroes: N }, opts));
    w.start();
    const dots0 = w.dots.size;
    const m = measureGame(w, MAXT, () => {
      const frame = [];
      for (let k = 0; k < N; k++) frame.push(botCode(w, k));
      return frame;
    });
    if (w.state === 'win') wins++;
    const pct = +(100 * (dots0 - w.dots.size) / dots0).toFixed(1);
    const ok = integrityOk(m);
    if (!ok) fails++;
    console.log(line("арена s" + (s * 7919), m, "изядени " + pct + "%"));
  }
  console.log(`\nПОБЕДИ ${wins}/${seeds} (INFO, не критерий)  N=${N}  ` +
              `maze=${opts.cols || 50}x${opts.rows || 70} dens=${opts.density || 0.15}`);
  console.log("=== СЕКЦИЯ Б: canary = 10-те кейса на phase-audit (случаен вход) ===");
  for (const [label, seed, n, budget] of CANARY) {
    const w = createWorld({ seed, nHeroes: n });
    w.start();
    const rand = canaryRng(seed * 7 + n);
    const m = measureGame(w, budget, () => canaryFrame(rand, n));
    const ok = integrityOk(m);
    if (!ok) fails++;
    console.log(line(`${label} s${seed} N=${n}`, m));
  }
  console.log(fails === 0 ? "WIN GATE PASS" : `WIN GATE FAIL (${fails} нарушения)`);
  process.exitCode = fails ? 1 : 0;
}
module.exports = { run, botCode };
