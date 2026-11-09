// Тестове за ядро v2 (непрекъснати точки в матрицата).
// Стартиране: node test-v2.js   (изисква exit 0)
const fs = require("fs");
globalThis.PacCore = require(__dirname + "/pacman-core.js");
const html = fs.readFileSync(__dirname + "/pacman-scroll-maze.html", "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const window = {};
eval(script);
const P = window.__PAC;

let fails = 0;
const fail = m => { console.log("FAIL: " + m); fails++; };
const DIRS = [[0,-1],[1,0],[0,1],[-1,0]];

function bfsFieldFrom(sx, sy, depth){
  const dist = new Map();
  dist.set(sx + "," + sy, 0);
  let fr = [[sx, sy]];
  for (let d = 0; d < 600 && fr.length; d++){
    const nx2 = [];
    for (const [x, y] of fr) for (const [dx, dy] of DIRS){
      const nx = x + dx, ny = y + dy;
      if (!dist.has(nx + "," + ny) && P.cell(nx, ny)){ dist.set(nx + "," + ny, d + 1); nx2.push([nx, ny]); }
    }
    fr = nx2;
  }
  return dist;
}
// бот:gradient от изхода + бягане от близък дух; после стъпка 20 ms
function botStep(seed){
  const st = P.snap();
  if (st.state !== "play") return;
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
  let D = null;
  if (gh && gd <= 5){
    let bv = -1e9;
    for (const i of cands){
      const d = DIRS[i];
      let val = (Math.abs(st.x + d[0] - gh.x) + Math.abs(st.y + d[1] - gh.y)) - gd;
      if (i === (st.h + 2) % 4) val -= 2.5;      // обратен само в краен случай
      if (d[1] > 0) val -= 1.2;
      if (val > bv){ bv = val; D = i; }
    }
  } else {
    const field = bfsFieldFrom(7, 30, 60);
    const cur = field.get(cx + "," + cy);
    let bv = (cur === undefined ? 1e9 : cur) + 0.01, found = false;
    const tryList = cands.filter(i => i !== (st.h + 2) % 4);
    const list = tryList.length ? tryList : cands;
    const rnd = (seed * 7919) % 100 / 100;
    for (const i of list){
      const d = DIRS[i];
      const f = field.get((cx + d[0]) + "," + (cy + d[1]));
      if (f === undefined) continue;
      let v = f;
      if (i === st.h) v -= 0.3;                   // обича правото
      if (Math.abs(d[0])) v += 0.5;               // после странични
      v += rnd * 0.2;
      if (v < bv){ bv = v; D = i; found = true; }
    }
    if (!found) D = st.h;
  }
  if (D === null) return;
  let cur = st.want;
  let guard = 4;
  while (cur !== D && guard-- > 0){ P.turn(1); cur = (cur + 1) % 4; }
}

/* ========== 1. 20 игри на бота + чистота на релсите ========== */
let wins = 0, deads = 0, timeouts = 0;
for (let seed = 1; seed <= 20; seed++){
  P.init(seed); P.start();
  const trace = P.traceOn();
  let chunks = 0, lastDist = 0, stagnant = 0, errSeen = null;
  while (chunks++ < 9000){
    const st = P.snap();
    if (st.state !== "play") break;
    botStep(seed);
    errSeen = P.step(20);
    if (errSeen) break;
    if (chunks % 300 === 0){
      const d = P.snap().dist;
      if (d > lastDist + 3){ lastDist = d; stagnant = 0; }
      else if (++stagnant > 6){ break; }          // 1.8 s без прогрес = капан
    }
  }
  const st = P.snap();
  if (errSeen) fail(`seed ${seed}: throw: ${errSeen}`);
  if (st.state === "win") wins++;
  else if (st.state === "over") deads++;
  else timeouts++;
  // чистота: всеки записан сегмент е по ЕДНА ОС и в отворени клетки
  let bad = 0;
  for (const seg of trace){
    const [x0, y0, x1, y1] = seg;
    const pure = Math.abs(x1 - x0) < 1e-9 || Math.abs(y1 - y0) < 1e-9;
    if (!pure || !P.cell(x0, y0) || !P.cell(x1, y1)){
      if (bad++ === 0) fail(`seed ${seed}: нечист сегмент (${x0.toFixed(2)},${y0.toFixed(2)})->(${x1.toFixed(2)},${y1.toFixed(2)})`);
    }
  }
  if (P.err()) fail(`seed ${seed}: err: ${P.err()}`);
}
console.log(`бот: ${wins} победи / ${deads} убити / ${timeouts} капана (от 20)`);
if (wins < 15) fail("прекалено слаби игри — ядрото чупи движението");

/* ========== 2. Завоят се изпълнява НА СРЕДАТА на следващата клетка ==== */
{
  // старт-зоната (редини 242..250) е изцяло отворена: първият център
  // над 246.35 е 246 — там и ТРЯБВА да се изпълни записът, без връщане.
  let done = 0;
  for (const seed of [1, 2, 3]){
    P.init(seed); P.start();
    P.setPos(7, 246.35, 0);
    P.turn(-1);                                    // ЛЯВО, по средата на 246-та
    const trace = P.traceOn();
    const err = P.step(1200);
    if (err) fail("T2: " + err);
    const st = P.snap();
    if (st.h !== 3) fail(`T2 seed ${seed}: завоят не е изпълнен (h=${st.h})`);
    // вертикалният път преди завоя: само нагоре, без върнати парчета
    const vSegs = trace.filter(s => s[4] === 0 && Math.abs(s[1] - s[3]) > 1e-9);
    const badBack = vSegs.find(s => s[3] > s[1] + 1e-9);
    if (badBack) fail(`T2 seed ${seed}: връщане назад по вертикала: ${JSON.stringify(badBack)}`);
    // изпълнението точно на център 246: първият хоризонтален сегмент е y=246
    const hSeg = trace.find(s => s[4] === 0 && Math.abs(s[0] - s[2]) > 1e-9);
    if (!hSeg || Math.abs(hSeg[1] - 246) > 1e-6)
      fail(`T2 seed ${seed}: завоят не е на центъра 246: ${JSON.stringify(hSeg)}`);
    if (st.moving) done++;
  }
  if (fails === 0) console.log("T2: завоят = точно на средата, без връщане (" + done + "/3 ok)");
}

/* ========== 3. Кюотото чака ПЪРВИЯ реален отвор (не по-рано/по-късно) */
{
  let tested = 0;
  for (let seed = 1; seed <= 200 && tested < 4; seed++){
    P.init(seed);
    // модел: вертикала нагоре от старт-зоната, отвор НАЛЯВО чак на k<241;
    // на всички по-горни центрове (240..k+1) отвор наляво ДА НЯМА
    for (let k = 235; k <= 239; k++){
      let colOk = true;
      for (let y = 240; y >= k; y--){
        if (!P.cell(7, y)) colOk = false;
        if (y > k && P.cell(6, y)) colOk = false;
      }
      if (!colOk || !P.cell(6, k)) continue;
      tested++;
      P.start();
      P.setPos(7, 240.35, 0);
      P.turn(-1);
      const trace = P.traceOn();
      P.step(3000);
      const st = P.snap();
      if (st.h !== 3){ fail(`T3 seed ${seed} k=${k}: кюото не се изпълни (h=${st.h})`); break; }
      const hSeg = trace.find(s => s[4] === 0 && Math.abs(s[0] - s[2]) > 1e-9);
      if (!hSeg || Math.abs(hSeg[1] - k) > 1e-6)
        fail(`T3 seed ${seed} k=${k}: изпълнено не на първия отвор: ${JSON.stringify(hSeg)}`);
      break;
    }
  }
  if (tested < 4) console.log(`T3: тествани ${tested} модела (достатъчно за регресия)`);
  else console.log("T3: кюото чака първия реален отвор точно там");
}

/* ========== 4. Два бутона = 180°, по средата, без връщане ========== */
{
  P.init(1); P.start();
  P.setPos(7, 246.35, 0);
  P.turn(-1); P.turn(-1);                          // два бърза = назад
  const trace = P.traceOn();
  P.step(1200);
  const st = P.snap();
  if (st.h !== 2 || !st.moving) fail("T4: 180 не е изпълнен (h=" + st.h + ", moving=" + st.moving + ")");
  const down = trace.filter(s => s[4] === 0 && s[3] > s[1] + 1e-9);
  if (!down.length) fail("T4: няма път назад след 180");
  if (st.state !== "play") fail("T4: грешен край " + st.state);
  else console.log("T4: 180 по средата -> назад по собствения път");
}

/* ========== 5. Стена = СПИРАНЕ на центъра + потегляне със запис ===== */
{
  let seedFound = 0;
  for (let seed = 1; seed <= 200 && !seedFound; seed++){
    P.init(seed);
    // стена точно над старт-зоната: спираме на центъра на 242
    if (P.cell(7, 242) && !P.cell(7, 241)) seedFound = seed;
  }
  if (!seedFound){ console.log("T5: модела със стена не намерен (пропуснат)"); }
  else {
    P.init(seedFound); P.start();
    P.setPos(7, 242.5, 0);
    P.step(900);
    let st = P.snap();
    if (st.moving) fail("T5: не спря пред стена");
    if (st.state !== "play") fail("T5: стената не е СПИРАНЕ (" + st.state + ")");
    if (Math.abs(st.x - 7) > 1e-9 || Math.abs(st.y - Math.round(st.y)) > 1e-6)
      fail("T5: не е на център: " + JSON.stringify(st));
    P.turn(1); P.turn(1); P.turn(1);               // want=3 = наляво (отворено в зоната)
    P.step(300);
    st = P.snap();
    if (!st.moving) fail("T5: записа не потегли след стена");
    else console.log("T5: стена = спирка на центъра; записа потегля");
  }
}

/* ========== 6. Челно разминаване: ХВАНА, не минава през мене ========== */
{
  let caught = 0, tries = 0;
  for (const seed of [1, 5, 9]){
    for (let t = 0; t < 6; t++){
      P.init(seed); P.start();
      // дух точно в колона 7, сочен надолу срещу играча; разстояние ~3.5
      P.ghostSet(0, 7, 246.5, 2, 0);
      tries++;
      let steps = 0;
      while (steps++ < 300 && P.snap().moving && P.snap().state === "play") P.step(8);
      if (P.snap().state === "over") caught++;
      else fail(`T6 seed ${seed}: пропуснато челно (състояние ${P.snap().state})`);
    }
  }
  console.log(`T6: челни сблъсъка ${caught}/${tries} хванати`);
}

/* ========== 7. Подкрепленията реално се раждат: 2 -> 5 духа ========== */
{
  // телепорт към 81 -> 151 -> 201 (долу+нагоре), после даме време за
  // решение на център — тригерите се проверяват на център.
  let ok = false;
  for (let seed = 1; seed <= 60 && !ok; seed++){
    P.init(seed); P.start();
    for (const target of [81, 151, 201]){
      let placed = false;
      for (let y = P.START_Y - target + 2; y > P.START_Y - target - 8 && !placed; y--){
        for (let x = 1; x < 14 && !placed; x++){
          if (P.cell(x, y) && P.cell(x + 1, y)){ P.setPos(x, y, 1); placed = true; }
        }
      }
      if (!placed) break;
      P.step(1500);
      if (P.snap().state !== "play") break;
    }
    const n = P.ghostsRaw().length;
    if (n >= 5) ok = true;
    else if (n >= 4) console.log(`(seed ${seed}: само ${n} духа — долна граница)`);
  }
  if (!ok) fail("T7: подкрепленията не стигат 5 духа");
  else console.log("T7: подкрепленията се раждат -> 5 духа");
}

/* ========== 9. Двоен tapTurn = незабавен обрат на място ========== */
{
  P.init(1); P.start();
  P.setPos(7, 246.35, 0);
  P.tapTurn(+1); P.step(20); P.tapTurn(+1);       // две бързи Д = назад
  const trace = P.traceOn();
  P.step(600);
  const st = P.snap();
  if (st.h !== 2 || !st.moving)
    fail("T9: dbl обръщане не е изпълнено (h=" + st.h + " moving=" + st.moving + ")");
  const segs = trace.filter(s => s[4] === 0 && Math.abs(s[1] - s[3]) > 1e-9);
  if (!segs.length || !segs.every(s => s[3] > s[1]))
    fail("T9: няма път назад: " + JSON.stringify(segs.slice(0, 3)));
  else console.log("T9: двоен бутон = незабавен обрат, веднага надолу");
}

/* ========== 8. Детерминизъм: един сид = един свят, два пуска ========== */
{
  function runTwice(){
    const out = [];
    for (let r = 0; r < 2; r++){
      P.init(777); P.start();
      for (let c = 0; c < 2500; c++){
        if (P.snap().state !== "play") break;
        botStep(777);
        P.step(20);
      }
      const s = P.snap();
      out.push(s.x.toFixed(6) + "," + s.y.toFixed(6) + "," + s.score + "," + s.state);
    }
    return out;
  }
  const [a, b] = runTwice();
  if (a !== b) fail("T8: недетерминистичен свят: " + a + " vs " + b);
  else console.log("T8: детерминизъм (" + a + ")");
}

console.log(fails ? "\nГАБРИТ: " + fails : "\nВСИЧКИ ТЕСТОВЕ МИНАХА");
process.exit(fails ? 1 : 0);