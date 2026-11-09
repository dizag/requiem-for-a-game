// Бот v2: статичен BFS-градиент от изхода (кеш на игра) + против-осцилация.
// Игра: 20 сида; критерий като test-v2: >=15 победи от 20, без фазасали.
const fs = require("fs");
globalThis.PacCore = require(__dirname + "/pacman-core.js");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
function bfsFieldFrom(sx, sy){
  const dist = new Map(); dist.set(sx + "," + sy, 0);
  let fr = [[sx, sy]];
  for (let d = 0; d < 600 && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy;
      if (!dist.has(a + "," + b) && P.cell(a, b)){ dist.set(a + "," + b, d + 1); nx.push([a, b]); }
    }
    fr = nx;
  }
  return dist;
}
// ---------- БОТ v2 ----------
function makeBot(seed){
  const field = bfsFieldFrom(7, 30, 60);      // един път на игра
  let lastD = null, sinceD = 0;               // антивънтербит: поемане на посока
  return function botStep(){
    const st = P.snap();
    if (st.state !== "play") return;
    sinceD++;
    const cx = Math.round(st.x), cy = Math.round(st.y);
    // най-близкият дух + дали ЕReally опасен (съселядин канал/настига)
    let gh = null, gd = 99;
    for (const g of P.ghostsRaw()){
      const d = Math.hypot(g.x - st.x, g.y - st.y);
      if (d < gd){ gd = d; gh = g; }
    }
    const cands = [];
    for (let i = 0; i < 4; i++){
      const d = DIRS[i];
      if (P.cell(Math.round(st.x) + d[0], Math.round(st.y) + d[1])) cands.push(i);
    }
    if (!cands.length) return;
    const danger = gh && gd <= 4.5 && (function(){
      // опасен само ако духът е в нашата верига (същия ред/колона) или се движи към нас
      const dx = gh.x - st.x, dy = gh.y - st.y;
      return Math.abs(dx) < 0.6 || Math.abs(dy) < 0.6;
    })();
    let D;
    if (danger){
      // бягане: максимизирай разстоянието до духа, но НЕ изоставяй изхода
      let bv = -1e9;
      for (const i of cands){
        const d = DIRS[i];
        const gDist = Math.abs(st.x + d[0] - gh.x) + Math.abs(st.y + d[1] - gh.y);
        const f = field.get((cx + d[0]) + "," + (cy + d[1]));
        const fV = f === undefined ? 99 : f;
        let v = gDist - 0.75 * fV;             // бягане +Gradient
        if (i === (st.h + 2) % 4) v -= 2.0;    // обратно само в краен случай
        if (v > bv){ bv = v; D = i; }
      }
    } else {
      // спускане по градиента; право се предпочита (анти-трептене)
      const tryList = cands.filter(i => i !== (st.h + 2) % 4);
      const list = tryList.length ? tryList : cands;
      let bv = 1e9;
      for (const i of list){
        const d = DIRS[i];
        const f = field.get((cx + d[0]) + "," + (cy + d[1]));
        if (f === undefined) continue;
        let v = f;
        if (i === st.h) v -= 0.45;
        if (Math.abs(d[0])) v += 0.25;
        if (v < bv){ bv = v; D = i; }
      }
      if (D === undefined) D = st.h;
    }
    // поемане: новата посока се държи поне 400 ms (20 решението), после е свободна
    if (D !== lastD && sinceD < 20 && lastD !== null && cands.includes(lastD)){
      // не сменяй, ако старата все още е сред отворените и нова не е "на живот и смърт"
      if (!danger) D = lastD;
    }
    const isNew = D !== lastD;
    if (isNew){ lastD = D; sinceD = 0; }
    let cur = st.want, guard = 4;
    while (cur !== D && guard-- > 0){ P.turn(1); cur = (cur + 1) % 4; }
  };
}
// ---------- прогони ----------
let wins = 0, deads = 0, timeouts = 0, dirty = 0;
const times = [];
for (let seed = 1; seed <= 20; seed++){
  P.init(seed); P.start();
  const trace = P.traceOn();
  const bot = makeBot(seed);
  let chunks = 0, lastDist = 0, stagnant = 0, errSeen = null;
  while (chunks++ < 9000){
    const st = P.snap();
    if (st.state !== "play") break;
    bot();
    errSeen = P.step(20);
    if (errSeen) break;
    if (chunks % 300 === 0){
      const d = P.snap().dist;
      if (d > lastDist + 3){ lastDist = d; stagnant = 0; }
      else if (++stagnant > 6){ break; }
    }
  }
  const st = P.snap();
  times.push(chunks * 20 / 1000);
  if (st.state === "win") wins++;
  else if (st.state === "over") deads++;
  else timeouts++;
  let bad = 0;
  for (const seg of trace){
    const [x0, y0, x1, y1] = seg;
    const pure = Math.abs(x1 - x0) < 1e-9 || Math.abs(y1 - y0) < 1e-9;
    if (!pure || !P.cell(x0, y0) || !P.cell(x1, y1)){
      if (bad++ === 0) console.log(`seed ${seed}: нечист сегмент (${x0.toFixed(2)},${y0.toFixed(2)})->(${x1.toFixed(2)},${y1.toFixed(2)})`);
    }
  }
  if (bad) dirty++;
  if (errSeen) console.log(`seed ${seed}: THROW ${errSeen}`);
  console.log(`seed ${seed}: ${st.state} @ ${st.x.toFixed(1)},${st.y.toFixed(1)} за ${times[times.length-1].toFixed(0)}s духове=${P.ghostsRaw().length}`);
}
console.log(`\nБОТ v2: ${wins} победи / ${deads} убити / ${timeouts} капана / ${dirty} мръсни (от 20) | средно ${ (times.reduce((a,b)=>a+b,0)/20).toFixed(0) }s`);
