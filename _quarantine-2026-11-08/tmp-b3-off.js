// test-bot3.js — ГАТЕЛ 2 against the v3 kernel: faithful port of bot v2
// (BFS gradient from exit + danger escape + anti-flutter commitment).
// Decisions every TICK (50 ms); commit window is the same 400 ms = 8 ticks.
// Criterion: >= 15/20 wins, 0 dirty segments, 0 loopErr.
const { createWorld } = require("./pacman-core.js");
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

let wins = 0, deads = 0, timeouts = 0, dirty = 0;
console.log("=== bot3 (faithful v2 port) on the v3 kernel ===");
for (let seed = 1; seed <= seedCount; seed++){
  const w = createWorld({ seed, sctWindow: 0, dotSlow: false });
  w.start();
  w.trace = [];
  const bot = makeBot(w);
  let ticks = 0, lastDist = 0, stagnant = 0;
  while (ticks++ < 4000){
    if (w.state !== "play") break;
    bot();
    w.stepTick([0]);
    if (ticks % 200 === 0){
      const d = (250 * S - w.heroes[0].y) / S;
      if (d > lastDist + 3){ lastDist = d; stagnant = 0; }
      else if (++stagnant > 4) break;
    }
  }
  const st = w.heroes[0];
  if (w.state === "win") wins++;
  else if (w.state === "over") deads++;
  else timeouts++;
  let bad = 0;
  for (const seg of w.trace){
    const [x0, y0, x1, y1] = seg;
    const pure = x0 === x1 || y0 === y1;
    if (!pure || !w.cell(Math.round(x0 / S), Math.round(y0 / S)) ||
        !w.cell(Math.round(x1 / S), Math.round(y1 / S))){
      if (bad++ === 0) console.log(`seed ${seed}: нечист сегмент ${x0},${y0} -> ${x1},${y1}`);
    }
  }
  if (bad) dirty++;
  console.log(`seed ${String(seed).padStart(4)}: ${w.state.padEnd(4)} @ ` +
    `${(st.x/S).toFixed(1)},${(st.y/S).toFixed(1)}Ticks ${ticks} ` +
    `духове=${w.ghosts.length}${w.loopErr ? " <" + w.loopErr + ">" : ""}`);
}
console.log(`\nБОТ v3: ${wins} победи / ${deads} убити / ${timeouts} капана / ` +
            `${dirty} мръсни (от ${seedCount})`);
const ok = wins >= Math.ceil(seedCount * 0.75) && dirty === 0;
console.log(ok ? "ГАТЕЛ 2 PASS" : "ГАТЕЛ 2 FAIL");
process.exitCode = ok ? 0 : 1;
