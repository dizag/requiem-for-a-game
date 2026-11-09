// сонда 7: къде и ЗАЩО виси играчът — seed 1, пълни 9000 чифтове
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];
// същият бот като test-bot2 (градиент + против-осцилация)
function bfsFieldFrom(sx, sy){
  const dist = new Map(); dist.set(sx + "," + sy, 0);
  let fr = [[sx, sy]];
  for (let d = 0; d < 80 && fr.length; d++){
    const nx = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const a = x + dx, b = y + dy;
      if (!dist.has(a + "," + b) && P.cell(a, b)){ dist.set(a + "," + b, d + 1); nx.push([a, b]); }
    }
    fr = nx;
  }
  return dist;
}
P.init(1); P.start();
const field = bfsFieldFrom(7, 30);
let lastD = null, sinceD = 0;
function botStep(){
  const st = P.snap();
  if (st.state !== "play") return;
  sinceD++;
  const cx = Math.round(st.x), cy = Math.round(st.y);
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
  const danger = gh && gd <= 4.5 && (Math.abs(gh.x - st.x) < 0.6 || Math.abs(gh.y - st.y) < 0.6);
  let D;
  if (danger){
    let bv = -1e9;
    for (const i of cands){
      const d = DIRS[i];
      const gDist = Math.abs(st.x + d[0] - gh.x) + Math.abs(st.y + d[1] - gh.y);
      const f = field.get((cx + d[0]) + "," + (cy + d[1]));
      const fV = f === undefined ? 99 : f;
      let v = gDist - 0.75 * fV;
      if (i === (st.h + 2) % 4) v -= 2.0;
      if (v > bv){ bv = v; D = i; }
    }
  } else {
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
  if (D !== lastD && sinceD < 20 && lastD !== null && cands.includes(lastD) && !danger) D = lastD;
  const isNew = D !== lastD;
  if (isNew){ lastD = D; sinceD = 0; }
  let cur = st.want, guard = 4;
  while (cur !== D && guard-- > 0){ P.turn(1); cur = (cur + 1) % 4; }
}
// запис на състоянието на всеки 5 chunks (100ms), после намиране на висящи прозорци
const rows = [];
let chunks = 0;
while (chunks++ < 9000){
  const st = P.snap();
  if (st.state !== "play") break;
  botStep();
  const err = P.step(20);
  if (err){ console.log("ERR", err); break; }
  const s2 = P.snap();
  let gd = 99, ghDir = null;
  for (const g of P.ghostsRaw()){
    const d = Math.hypot(g.x - s2.x, g.y - s2.y);
    if (d < gd){ gd = d; ghDir = g; }
  }
  rows.push({ c: chunks, x: +s2.x.toFixed(2), y: +s2.y.toFixed(2), h: s2.h, w: s2.want,
    mv: s2.moving ? 1 : 0, gd: +gd.toFixed(1) });
}
// висящи прозорци: 15 поредни реда (1.5s) с |y_min| без подобрение >0.3
let hangs = 0;
for (let i = 30; i < rows.length - 15; i += 15){
  const win = rows.slice(i, i + 15);
  const y0 = Math.min(...rows.slice(Math.max(0, i-15), i).map(r => r.y));
  const yNow = Math.min(...win.map(r => r.y));
  if (yNow > y0 - 0.3){
    hangs++;
    if (hangs <= 5){
      console.log("ВИСИ ч" + win[0].c + ".." + win[14].c + " позиция " + win[0].x + "," + win[0].y +
        " -> " + win[14].x + "," + win[14].y + " | примерни съст.: " +
        win.filter((_,j)=>j%5===0).map(r => `[h${r.h} w${r.w} mv${r.mv} gh${r.gd}]`).join(" "));
    }
  }
}
console.log("общо висящи прозорци:", hangs, "| край", JSON.stringify(P.snap()).slice(0, 120));
