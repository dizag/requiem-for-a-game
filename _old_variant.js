
"use strict";
/* =====================================================================
   ЛАБИРИНТ-СКРОЛЕР тип Пакман. Само две бутона. ЯДРО v2.

   ЕДИНСТВЕН ИЗТОЧНИК НА ИСТИНАТА: Пакман и духовете са НЕПРЕКЪСНАТИ
   ТОЧКИ в матрицата maze[x + y*COLS] (0 = път, 1 = стена). x,y са
   float; център на клетка е цяло число; движението е само по оси на
   коридорите — диагонали и „летене" през стени геометрично невъзможни:
   - посоката на движение СЕ МЕНИ САМО на център на клетка;
   - всеки сегмент е по една ос, от център до център, през отворени клетки.

   Бутоните променят само player.want (запис, относителен към последния
   запис: два натиснати = 180°). На центъра: want възможна -> изпълнява
   се; после права; после СПИРАНЕ (стена = не смърт). Смърт само от дух
   (непрекъсната проверка < 0.55 клетки — челно разминаване се хваща).

   Ъгълът на камерата е ДЕКОРАЦИЯ: екранът е вярна снимка на матрицата,
   завъртяна с изоставане ~120 ms. Той не може да счупи движението,
   защото физиката не го чете. Духове спират, когато спреш (времево
   синхронни, по твоето изискване).
   ===================================================================== */

/* ---------- настройки ---------- */
const W = 460, H = 640;
const CELL = 34;
const COLS = 15, ROWS = 286;
const ANCHOR = { x: W / 2, y: 500 };
const START_Y = 250;
const WIN_DIST = 220;
const CT0 = 520, CT_MIN = 330;   // ms за клетка: 520 -> 330 с напредъка
const SUB = 4;                   // подстъпка на физиката (ms)
const KILL = 0.55;               // радиус на духа (клетки)

const DIRS = [[0,-1],[1,0],[0,1],[-1,0]]; // N E S W

let rand = Math.random;
function mulberry32(a){
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- състояние ---------- */
let maze, player, ghosts, dots, state, msg, camA, camTarget,
    spawnQueue, lastTurnDir, clockTime, loopErr = "";
let TRACE = null;   // теста го включва: записи на сегменти

function cellOpen(x, y){
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return false;
  return maze[x + y * COLS] === 0;
}
function openNeighbors(x, y){
  const out = [];
  for (const [dx, dy] of DIRS)
    if (cellOpen(x + dx, y + dy)) out.push([x + dx, y + dy]);
  return out;
}
function ctMs(){
  const d = Math.min(WIN_DIST, Math.max(0, START_Y - player.y));
  return Math.max(CT_MIN, CT0 - Math.floor(d / 6) * 11);
}

/* ---------- генератор на лабиринта (цялата матрица наведнъж) ----------
   1) Randomised DFS от старт-клетката -> ПЪЛЕН лабиринт, всичко свързано;
   2) пробиване: мъртвите ъгли се отварят към съседен коридор -> бримки;
      капани-мъртви ъгли няма. */
function buildMaze(){
  maze = new Uint8Array(COLS * ROWS).fill(1);
  const inb = (x, y) => x >= 1 && x <= COLS - 2 && y >= 1 && y <= ROWS - 2;
  const stack = [[7, START_Y]];
  maze[7 + START_Y * COLS] = 0;
  while (stack.length){
    const [x, y] = stack[stack.length - 1];
    const cands = [];
    for (const [dx, dy] of DIRS){
      const nx = x + dx * 2, ny = y + dy * 2, ex = x + dx, ey = y + dy;
      if (inb(nx, ny) && maze[nx + ny * COLS] === 1 && maze[ex + ey * COLS] === 1)
        cands.push([ex, ey, nx, ny]);
    }
    if (!cands.length){ stack.pop(); continue; }
    const [ex, ey, nx, ny] = cands[(rand() * cands.length) | 0];
    maze[ex + ey * COLS] = 0;
    maze[nx + ny * COLS] = 0;
    stack.push([nx, ny]);
  }
  for (let y = 1; y < ROWS - 1; y++){
    for (let x = 1; x < COLS - 1; x++){
      if (maze[x + y * COLS] !== 0) continue;
      const nb = openNeighbors(x, y);
      if (nb.length !== 1) continue;               // мъртъв ъгъл
      const wallDirs = DIRS.filter(([dx, dy]) =>
        inb(x + dx, y + dy) && maze[x + dx + (y + dy) * COLS] === 1);
      const loopDirs = wallDirs.filter(([dx, dy]) =>
        inb(x + dx * 2, y + dy * 2) && maze[x + dx * 2 + (y + dy * 2) * COLS] === 0);
      let pick = null;
      if (loopDirs.length) pick = loopDirs[(rand() * loopDirs.length) | 0];
      else if (wallDirs.length && rand() < 0.25) pick = wallDirs[(rand() * wallDirs.length) | 0];
      if (pick) maze[x + pick[0] + (y + pick[1]) * COLS] = 0;
    }
  }
  /* старт-зоната е открита, за да няма моментално спиране/обсада */
  for (let y = START_Y - 8; y <= START_Y; y++)
    for (let x = 6; x <= 8; x++) maze[x + y * COLS] = 0;
}

function scatterDots(){
  dots = new Set();
  for (let y = 1; y < ROWS - 1; y++){
    for (let x = 1; x < COLS - 1; x++){
      if (!cellOpen(x, y)) continue;
      if (Math.hypot(x - 7, y - START_Y) < 4) continue;
      if (rand() < 0.55) dots.add(x * 1000 + y);
    }
  }
}

/* ================= ФИЗИКА (детерминистична, без DOM) ================
   Една точка се движи САМО по сегменти, които завършват в ЦЕНТЪР на
   клетка. Целта = центърът, към който се ДВИЖИМ (може да е в nossa
   клетка = при телепорт по средата, или в съседната = през границата).
   Преди всеки сегмент ПРОВЕРКА на двете клетки, през които минава;
   ако макар едната е стена = СПИРАНЕ. На точен център винаги има
   РЕШЕНИЕ (onCenter). Сляп сегмент и FP-дрейф покрай център =
   невъзможни = фазенето през стени е невъзможно по КОНСТРУКЦИЯ. */
function advance(m, dt, onCenter){
  if (m.rest > 0){ m.rest -= dt; return; }
  let guard = 12;
  while (dt > 1e-9 && m.moving && guard-- > 0){
    const sp = 1 / ctMs();
    const step = sp * dt;
    const d = DIRS[m.h];
    let tx = m.x, ty = m.y;
    if (d[0] === 1) tx = Math.floor(m.x + 1e-9) + 1;
    else if (d[0] === -1) tx = Math.ceil(m.x - 1e-9) - 1;
    else if (d[1] === -1) ty = Math.ceil(m.y - 1e-9) - 1;
    else if (d[1] === 1) ty = Math.floor(m.y + 1e-9) + 1;
    const dist = Math.abs(tx - m.x) + Math.abs(ty - m.y);
    if (dist < 1e-9){
      m.x = Math.round(m.x); m.y = Math.round(m.y);
      dt -= 1e-6;
      onCenter(m);
      continue;
    }
    if (step < dist){
      m.x += d[0] * step; m.y += d[1] * step;
      break;
    }
    const x0 = m.x, y0 = m.y;
    m.x = tx; m.y = ty;
    dt -= dist * ctMs();
    if (TRACE) TRACE.push([x0, y0, tx, ty, m === player ? 0 : 1]);
    onCenter(m);
  }
}

function rotateCamTo(newH){
  const delta = (newH - player.h + 4) % 4;
  if (delta === 1) camTarget -= Math.PI / 2;
  else if (delta === 3) camTarget += Math.PI / 2;
  else if (delta === 2) camTarget += (lastTurnDir < 0 ? Math.PI : -Math.PI);
  player.h = newH;
}

/* -------- Пакман: решението на център (САМО тук се менят посоки) ---- */
function decidePlayer(p){
  const k = Math.round(p.x) * 1000 + Math.round(p.y);
  if (dots.delete(k)) p.score += 10;
  const dist = START_Y - p.y;
  if (spawnQueue.length && dist >= spawnQueue[0][0] && ghosts.length < 5){
    const n = spawnQueue.shift()[1];
    for (let i = 0; i < n; i++) spawnGhost();
  }
  if (dist >= WIN_DIST){ state = "win"; msg = "ИЗХОД! ПОБЕДИ ЛАБИРИНТА"; return; }
  const w = p.want, h = p.h;
  const openW = w !== h && cellOpen(p.x + DIRS[w][0], p.y + DIRS[w][1]);
  const openH = cellOpen(p.x + DIRS[h][0], p.y + DIRS[h][1]);
  if (openW){ rotateCamTo(w); p.want = w; }
  else if (!openH){ p.moving = false; }        // стена = СПИРАНЕ на центъра
}

/* спрели = точно на център; нов запис/промяна потегля веднага */
function resumeCheck(p){
  const w = p.want;
  if (cellOpen(p.x + DIRS[w][0], p.y + DIRS[w][1])){ rotateCamTo(w); p.moving = true; }
  else if (cellOpen(p.x + DIRS[p.h][0], p.y + DIRS[p.h][1])) p.moving = true;
}

/* -------- духове: стъпват само по отворени клетки (същата матрица).
   На център: до 14 клетки -> BFS преследване; после 85 % шанс за ход
   (60 % на точка); винаги избират от РЕАЛНО ОТВОРЕНИ съседи. ======== */
function bfsField(sx, sy, maxDepth){
  const dist = new Map();
  dist.set(sx * 1000 + sy, 0);
  let frontier = [[sx, sy]];
  for (let d = 0; d < maxDepth && frontier.length; d++){
    const next = [];
    for (const [x, y] of frontier){
      for (const [dx, dy] of DIRS){
        const nx = x + dx, ny = y + dy, k = nx * 1000 + ny;
        if (!dist.has(k) && cellOpen(nx, ny)){ dist.set(k, d + 1); next.push([nx, ny]); }
      }
    }
    frontier = next;
  }
  return dist;
}
const ghostDist = g => Math.abs(g.x - player.x) + Math.abs(g.y - player.y);
const onDot = g => dots.has(Math.round(g.x) * 1000 + Math.round(g.y));

function decideGhost(g){
  const gx = Math.round(g.x), gy = Math.round(g.y);
  const opts = openNeighbors(gx, gy);
  if (!opts.length){ g.rest = 1e9; return; }   // капан: стои
  const bk = DIRS[g.h];
  let cand = opts.filter(o => o[0] !== gx - bk[0] || o[1] !== gy - bk[1]);
  if (!cand.length) cand = opts;
  let pick = null;
  const pd = Math.hypot(player.x - gx, player.y - gy);
  if (pd <= 14){
    const field = bfsField(Math.round(player.x), Math.round(player.y), 24);
    let best = 1e9;
    for (const o of cand){
      const dd = field.get(o[0] * 1000 + o[1]);
      if (dd !== undefined && dd < best){ best = dd; pick = o; }
    }
  }
  let delay = 0;
  if (pick){
    // лов: веднага
  } else if (rand() <= (onDot(g) ? 0.6 : 0.85)){
    pick = cand[(rand() * cand.length) | 0];
  } else {
    // почивка: духа СИ ИМА нова валидна посока — почивката само забавя
    // решението, НЕ продължава по старата (иначе летя през стена след паузата!)
    pick = cand[(rand() * cand.length) | 0];
    delay = ctMs() * (0.5 + rand() * 0.7);
  }
  if (pick){
    const di = DIRS.findIndex(v => v[0] === pick[0] - gx && v[1] === pick[1] - gy);
    if (di >= 0){ g.h = di; g.rest = delay; }
  }
}

function spawnGhost(){
  if (ghosts.length >= 5) return;
  const py = Math.round(player.y), px = Math.round(player.x);
  for (let tries = 0; tries < 80; tries++){
    const y = py + 10 + ((rand() * 14) | 0);   // ЦЯЛОЧИСЛЕН център: spirit
                                                // задължително се ражда в център на
                                                // отворена клетка (иначе първият му
                                                // сегмент е по средата на ред =Future
                                                // „фазене“ през стени)
    const x = 1 + ((rand() * (COLS - 2)) | 0);
    if (!cellOpen(x, y)) continue;
    if (Math.abs(x - px) + (y - py) < 10) continue;
    const opts = openNeighbors(x, y);
    if (!opts.length) continue;
    const o = opts[(rand() * opts.length) | 0];
    const h = DIRS.findIndex(v => v[0] === o[0] - x && v[1] === o[1] - y);
    ghosts.push({ x, y, h, moving: true, rest: 350 + rand() * 250 });
    return;
  }
}

function killCheck(){
  for (const g of ghosts){
    if (Math.hypot(g.x - player.x, g.y - player.y) < KILL){
      state = "over"; msg = "КРАЙ — ХВАНА СИ ОТ ДУХ"; return;
    }
  }
}

/* -------- главна физика: dt ms реално (или sim) време =================
   Спрелият Пакман спира и духовете (времева синхронност). Убийството е
   НЕПРЕКЪСНАВАТО: проверката е на всеки 4 ms подстъп. */
function physics(dt){
  let rem = Math.min(dt, 250);
  while (rem > 1e-9 && state === "play"){
    const sub = Math.min(SUB, rem); rem -= sub;
    clockTime += sub;
    if (!player.moving) resumeCheck(player);
    if (!player.moving) continue;
    advance(player, sub, decidePlayer);
    if (state !== "play") break;
    for (const g of ghosts){
      if (g.moving) advance(g, sub, decideGhost);
    }
    killCheck();
    /* И Variant: след всеки substep всяка точка трябва да стои в ОТВОРЕНА
       клетка (закръглената й координата). Натрупване >= 3 последователни
       стъпки в стена = летене -> запис в loopErr. */
    for (const m of [player, ...ghosts]){
      if (cellOpen(m.x, m.y)) m.inWall = 0;
      else if ((m.inWall = (m.inWall || 0) + 1) >= 3 && !loopErr){
        loopErr = "ФАЗА: точка в стена " + m.x.toFixed(3) + "," + m.y.toFixed(3) +
                  " h=" + m.h + (m === player ? " ПАКМАН" : " дух");
      }
    }
  }
}

/* ---------- инициализация / рестарт ---------- */
function init(seed){
  rand = (seed === undefined) ? Math.random : mulberry32(seed >>> 0);
  buildMaze();
  player = { x: 7, y: START_Y, h: 0, want: 0, moving: false, rest: 0, score: 0 };
  ghosts = [];
  spawnQueue = [[80, 1], [150, 1], [200, 1]];   // подкрепления по напредъка
  scatterDots();
  spawnGhost(); spawnGhost();                    // веднага, извън погледа
  state = "ready"; msg = "";
  camA = 0; camTarget = 0;
  lastTurnDir = -1; clockTime = 0; loopErr = "";
  updateHud();
}
function start(){
  if (state === "play") return;
  if (state !== "ready") init();                 // след край = нова игра
  state = "play"; msg = "";
  player.moving = true;
}

/* ---------- вход: само две неща ----------
   Бутонът НЕ мърда нищо веднага — препише ЗАПИСАТА посока (върху
   последния запис: два = 180°). Изпълнението е на следващия център. */
function turn(dir){
  if (state !== "play"){ start(); return; }
  lastTurnDir = dir;
  player.want = (player.want + (dir < 0 ? 3 : 1)) % 4;
}

/* ---------- HUD ---------- */
const el = id => (typeof document !== "undefined" && document.getElementById)
  ? document.getElementById(id) : null;

function updateHud(){
  const s = el("score"), n = el("nghosts"), p = el("prog");
  if (s) s.textContent = player.score;
  if (n) n.textContent = ghosts.length;
  if (p) p.textContent = Math.min(100, Math.round((START_Y - player.y) / WIN_DIST * 100)) + "%";
}

/* ================= РЕНДЕР (само декорация, в браузър) ================
   ИСТИНСКИТЕ float-позиции се мяят през ЕДНА трансформация (translate
   доAnchor, rotate camA, translate -позиция). Няма плъзгане, няма
   interpолиращи полета — позицията Е плъзгането. */
function render(dt){
  const cv = el("cv");
  if (!cv || !cv.getContext) return;
  const ctx = cv.getContext("2d");
  if (!ctx) return;

  if (Math.abs(camTarget - camA) < 0.003) camA = camTarget;
  else camA += (camTarget - camA) * (1 - Math.exp(-(dt || 16) / 45));
  const c = Math.cos(camA), s = Math.sin(camA);

  ctx.fillStyle = "#070b1a";
  ctx.fillRect(0, 0, W, H);

  const px = player.x, py = player.y;
  ctx.save();
  ctx.translate(ANCHOR.x, ANCHOR.y);
  ctx.rotate(camA);
  ctx.translate(-px * CELL, -py * CELL);
  const R = 14;
  const x0 = Math.floor(px - R), x1 = Math.ceil(px + R);
  const y0 = Math.floor(py - R), y1 = Math.ceil(py + R);
  ctx.fillStyle = "#2b3d9e";
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++){
      if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue;
      if (maze[x + y * COLS] !== 1) continue;
      ctx.fillRect(x * CELL - CELL / 2, y * CELL - CELL / 2, CELL - 1, CELL - 1);
    }
  ctx.fillStyle = "#ffd94a";
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++){
      if (!dots.has(x * 1000 + y)) continue;
      ctx.beginPath(); ctx.arc(x * CELL, y * CELL, 4, 0, Math.PI * 2); ctx.fill();
    }
  ctx.restore();

  const toScreen = (wx, wy) => [ANCHOR.x + (wx - px) * CELL * c - (wy - py) * CELL * s,
                                ANCHOR.y + (wx - px) * CELL * s + (wy - py) * CELL * c];

  /* духове: кръгло тяло + очи по посоката (в ЕКРАННИ координати) */
  for (const g of ghosts){
    const p = toScreen(g.x, g.y);
    if (p[0] < -30 || p[0] > W + 30 || p[1] < -30 || p[1] > H + 30) continue;
    ctx.fillStyle = "#ff4040";
    ctx.beginPath(); ctx.arc(p[0], p[1], 12, 0, Math.PI * 2); ctx.fill();
    const d = DIRS[g.h];
    const ex = d[0] * c - d[1] * s, ey = d[0] * s + d[1] * c;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(p[0] + ex * 4 - ey * 3.6, p[1] + ey * 4 + ex * 3.6, 3.2, 0, 7);
    ctx.arc(p[0] + ex * 4 + ey * 3.6, p[1] + ey * 4 - ex * 3.6, 3.2, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#081018";
    ctx.beginPath();
    ctx.arc(p[0] + ex * 6 - ey * 3.6, p[1] + ey * 6 + ex * 3.6, 1.5, 0, 7);
    ctx.arc(p[0] + ex * 6 + ey * 3.6, p[1] + ey * 6 - ex * 3.6, 1.5, 0, 7);
    ctx.fill();
  }

  /* Пакман: винаги тук, винаги сочи нагоре (посоката = нагоре по екрана) */
  const mouth = 0.2 + 0.5 * Math.abs(Math.sin(clockTime / 110));
  ctx.save();
  ctx.translate(ANCHOR.x, ANCHOR.y);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = "#ffd94a";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 15, mouth, Math.PI * 2 - mouth);
  ctx.closePath(); ctx.fill();
  ctx.restore();

  /* стрелка-посока нагоре (фиксирана) */
  ctx.fillStyle = "rgba(255,217,74,.35)";
  ctx.beginPath();
  ctx.moveTo(ANCHOR.x, 16); ctx.lineTo(ANCHOR.x - 8, 32); ctx.lineTo(ANCHOR.x + 8, 32);
  ctx.closePath(); ctx.fill();

  /* ЗАПИСАТА посока се вижда ВЕДНАГА при натискането */
  if (state === "play" && player.want !== player.h){
    const dw = (player.want - player.h + 4) % 4;
    ctx.fillStyle = "rgba(255,217,74,.95)";
    ctx.font = "700 13px ui-monospace,monospace";
    ctx.textAlign = "right";
    ctx.fillText(dw === 1 ? "ЗАПИС: ДЯСНО ▸" : dw === 3 ? "ЗАПИС: ЛЯВО ◂"
                                                          : "ЗАПИС: НАЗАД ⇄",
                 W - 12, H - 14);
    ctx.textAlign = "left";
  }
  if (state === "play" && !player.moving){
    ctx.fillStyle = "rgba(255,90,90,.95)";
    ctx.font = "700 13px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.fillText("СТЕНА — ЗАВИЙ ИЛИ 2×БУТОН = НАЗАД", W / 2, H - 14);
    ctx.textAlign = "left";
  }

  /* МИНИКАРТА = самата матрица около играча (радар, без ротация) */
  const MM = 3, MX = 10, MY = 10;
  ctx.fillStyle = "rgba(5,7,15,.85)";
  ctx.fillRect(MX - 2, MY - 2, COLS * MM + 4, 26 * MM + 4);
  for (let dy = 0; dy < 26; dy++){
    for (let x = 0; x < COLS; x++){
      const y = Math.round(py) - 25 + dy;
      if (!cellOpen(x, y)){
        ctx.fillStyle = "#1a2450";
        ctx.fillRect(MX + x * MM, MY + dy * MM, MM, MM);
      }
    }
  }
  for (const g of ghosts){
    const dy = Math.round(g.y) - 25 - Math.round(py) + 25;
    const ry = Math.round(g.y) - (Math.round(py) - 25);
    if (ry < 0 || ry >= 26) continue;
    ctx.fillStyle = "#ff4040";
    ctx.fillRect(MX + Math.round(g.x) * MM - 1, MY + ry * MM - 1, MM + 2, MM + 2);
  }
  ctx.fillStyle = "#ffd94a";
  ctx.fillRect(MX + Math.round(px) * MM - 1, MY + 25 * MM - 1, MM + 2, MM + 2);

  /* червен рафт при близък дух */
  const near = ghosts.reduce((m, g) => Math.min(m, ghostDist(g)), 99);
  if (near <= 5 && state === "play"){
    ctx.strokeStyle = "rgba(255,60,60," + (0.35 + 0.5 * Math.abs(Math.sin(Date.now() / 180))).toFixed(2) + ")";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.lineWidth = 1;
  }

  /* централно съобщение */
  const txt = state === "ready" ? "Натисни КОПЧЕ или Интервал за старт" : msg;
  if (txt){
    ctx.fillStyle = "rgba(3,5,12,.78)";
    ctx.fillRect(0, H / 2 - 46, W, 92);
    ctx.fillStyle = state === "win" ? "#5dff8f" : (state === "over" ? "#ff5a5a" : "#cfe0ff");
    ctx.font = "700 19px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.fillText(txt, W / 2, H / 2);
    if (state !== "ready"){
      ctx.font = "14px ui-monospace,monospace";
      ctx.fillStyle = "#9fb0e8";
      ctx.fillText("копче / Интервал = нова игра", W / 2, H / 2 + 30);
    }
    ctx.textAlign = "left";
  }
  updateHud();
}

/* ---------- главен цикъл (само в браузър) ----------
   Физиката е ВЪРХУ РЕАЛНО ВРЕМЕ: dt от rAF-а; ако rAF замре (shadow
   tab), watchdog на setInterval помпа physics+render на всеки 40 ms. */
let lastT = 0, lastFrameWall = 0;
function stepWorld(dt){
  physics(dt);
  render(dt);
}

init();
if (typeof document !== "undefined" && document.addEventListener){
  if (typeof requestAnimationFrame === "function" &&
      typeof performance !== "undefined" && performance.now){
    let prev = performance.now();
    (function raf(){
      requestAnimationFrame(t => {
        lastFrameWall = performance.now();
        const dt = Math.min(100, Math.max(0, t - prev)); prev = t;
        try { stepWorld(dt); } catch (e){ loopErr = String(e && e.stack || e); }
        raf();
      });
    })();
    setInterval(() => {
      const now = performance.now();
      if (now - lastFrameWall > 600){
        lastFrameWall = now;
        const dt = Math.min(100, now - lastT) || 40;
        lastT = now;
        try { stepWorld(dt); } catch (e){ loopErr = String(e && e.stack || e); }
      }
    }, 40);
  }
}

/* ---------- бутони + клавиатура ---------- */
if (typeof document !== "undefined" && document.addEventListener){
  const bL = document.getElementById("bL"), bR = document.getElementById("bR");
  const go = fn => e => { e.preventDefault(); fn(); };
  if (bL) bL.addEventListener("pointerdown", go(() => turn(-1)));
  if (bR) bR.addEventListener("pointerdown", go(() => turn(+1)));
  const cvEl = document.getElementById("cv");
  if (cvEl) cvEl.addEventListener("pointerdown", go(() => { if (state !== "play") start(); }));
  document.addEventListener("keydown", e => {
    const k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a"){ turn(-1); e.preventDefault(); }
    else if (k === "arrowright" || k === "d"){ turn(+1); e.preventDefault(); }
    else if (k === " " || k === "enter" || k === "r"){ start(); e.preventDefault(); }
  });
}

/* ---------- тестово гърло ---------- */
if (typeof window !== "undefined"){
  window.__PAC = {
    CELL, COLS, ROWS, ANCHOR, START_Y, WIN_DIST,
    init(seed){ TRACE = null; init(seed); },
    start, turn,
    step(dtms){
      // харнесът: изконсумирай ЦЯЛОТО sim-време (на хапки по 20 ms),
      // не само едния реално-времеви капак — тестове мерят в sim ms
      try {
        let rem = dtms;
        while (rem > 1e-9 && state === "play"){
          const c = Math.min(20, rem); rem -= c;
          physics(c);
        }
      } catch (e){ loopErr = String(e && e.stack || e); }
      return loopErr;
    },
    st: () => state,
    msg: () => msg,
    cell(x, y){ return cellOpen(Math.round(x), Math.round(y)); },
    err: () => loopErr,
    snap(){
      return { state, x: player.x, y: player.y, h: player.h,
               want: player.want, moving: player.moving,
               camA, camTarget, score: player.score,
               dist: START_Y - player.y };
    },
    ghostsRaw: () => ghosts.map(g => ({ x: g.x, y: g.y, h: g.h, moving: g.moving, rest: g.rest })),
    ghostSet(i, x, y, h, rest){ const g = ghosts[i]; if (g){ g.x = x; g.y = y; g.h = h; g.rest = rest; g.moving = true; } },
    setPos(x, y, h){ player.x = x; player.y = y; player.h = h; player.want = h; player.moving = true; },
    traceOn(){ TRACE = []; return TRACE; }
  };
}
