"use strict";
/* ================= РЕНДЕР (декорация; чете mc и дели на S) =============
   Истинските позиции са мили-клетки; цялата картина минава през ЕДНА
   трансформация. Камерата изостава ~105 ms — тя не чете физиката. */
function render(dt){
  const cv = el("cv");
  if (!cv || !cv.getContext || !world) return;
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  /* Изчакване на старта (8 ное 2026): докато общият маз не дойде от
     сървъра, прозорецът показва тъмен екран с честен надпис, а не частна
     проба от случайния свят. Соловият надпис „натисни за старт“ си остава
     долу — тук сме само при жива мрежа, където старият текст лъжеше. */
  if (world.state === "ready" && typeof NET !== "undefined" && NET &&
      !NET.dead && !NET.watch && !NET.ls){
    ctx.fillStyle = "#04070f";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#cfe0ff";
    ctx.font = "700 19px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.fillText("WAITING FOR THE MAZE TO START", W / 2, H / 2);
    ctx.font = "14px ui-monospace,monospace";
    ctx.fillStyle = "#9fb0e8";
    ctx.fillText("button / Space = start now", W / 2, H / 2 + 30);
    ctx.textAlign = "left";
    return;
  }
  const hero = world.heroes[HERO] || world.heroes[0];
  if (!hero) return;

  if (Math.abs(hero.camTarget - camA) < 0.003) camA = hero.camTarget;
  else camA += (hero.camTarget - camA) * (1 - Math.exp(-(dt || 16) / 105));
  const c = Math.cos(camA), s = Math.sin(camA);

  ctx.fillStyle = "#0b1826";     // плочникът вдигнат от #04070f — за да се
  ctx.fillRect(0, 0, W, H);      // чете сенката под скалите (валидирано 10.11)
  if (ctx.createRadialGradient){       // винетка: центърът диша, ръбовете потъват
    const vg = ctx.createRadialGradient(W / 2, H / 2 - 60, H * 0.28, W / 2, H / 2, H * 0.78);
    if (vg && vg.addColorStop){
      vg.addColorStop(0, "rgba(14,26,58,0)");
      vg.addColorStop(1, "rgba(1,2,8,.9)");
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
  }

  const px = hero.x / S, py = hero.y / S;
  ctx.save();
  ctx.translate(ANCHOR.x, ANCHOR.y);
  ctx.rotate(camA);
  ctx.translate(-px * CELL, -py * CELL);
  const R = 14;
  const x0 = Math.floor(px - R), x1 = Math.ceil(px + R);
  const y0 = Math.floor(py - R), y1 = Math.ceil(py + R);
  /* Релеф (10 ное 2026): стената е ЕДНА скална маса, не „квадратчета“.
     Старият вид рисуваше всяка клетка като отделно квадратче с дупки по
     половин пиксел — шахмат, по който окото не чете терен. Сега, по
     образеца на редакторите за карти (StarCraft):
     1) тъмен тен около масата — подът „хлътва“ под скалата;
     2) тяло на масата: правоъгълниците се припокриват с 0.8 px — без шева
        между съседни клетки, масата е едно цяло;
     3) по една на всеки 4 клетки тъмна плака — текстурата идва от hash на
        (x,y), един е кадър при всички табла и не зависи от времето;
     4) контур САМО по ръба към под (не по всяка клетка!): широко тъмно
        сшеване и отгоре тънка светла ръб-линия — повдигнат скален венец.
         ВНИМАНИЕ за пикселните проверки: никоя нова боя не влиза в прозореца
     r(50..100), g>190, b>235, в който се брои cyan-ът на играч №2. */
  const HALF = CELL / 2;
  const wallC = [];      // стени в обсега: центрове (x,y)
  const plateC = [];     // подбрани клетки за тъмна плака
  const edgeS = [];      // ръбове към под: x1,y1,x2,y2
  const notWall = (x, y) =>
    x < 0 || x >= world.COLS || y < 0 || y >= world.ROWS ||
    world.maze[y * world.COLS + x] !== 1;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++){
      if (notWall(x, y)) continue;
      const cx = x * CELL, cy = y * CELL;
      wallC.push(cx, cy);
      if (((x * 73 + y * 151) & 3) === 1) plateC.push(cx, cy);
      // страна без стена-съсед влиза в контура с „застъпка“ 1.4 px в
      // двата края — за да се затваря ъгълът на масата
      if (notWall(x, y - 1))
        edgeS.push(cx - HALF - 1.4, cy - HALF, cx + HALF + 1.4, cy - HALF);
      if (notWall(x, y + 1))
        edgeS.push(cx - HALF - 1.4, cy + HALF, cx + HALF + 1.4, cy + HALF);
      if (notWall(x - 1, y))
        edgeS.push(cx - HALF, cy - HALF - 1.4, cx - HALF, cy + HALF + 1.4);
      if (notWall(x + 1, y))
        edgeS.push(cx + HALF, cy - HALF - 1.4, cx + HALF, cy + HALF + 1.4);
    }
  if (wallC.length){
    ctx.beginPath();                              // 1) тен
    for (let i = 0; i < wallC.length; i += 2)
      ctx.rect(wallC[i] - HALF - 3, wallC[i + 1] - HALF - 3, CELL + 6, CELL + 6);
    ctx.fillStyle = "rgba(0,0,0,.5)";
    ctx.fill();
    ctx.beginPath();                              // 2) тяло на масата
    for (let i = 0; i < wallC.length; i += 2)
      ctx.rect(wallC[i] - HALF - .4, wallC[i + 1] - HALF - .4, CELL + .8, CELL + .8);
    ctx.fillStyle = "#2d5476";
    ctx.fill();
    ctx.beginPath();                              // 3) тъмни плаки
    for (let i = 0; i < plateC.length; i += 2)
      ctx.rect(plateC[i] - HALF - .4, plateC[i + 1] - HALF - .4, CELL + .8, CELL + .8);
    ctx.fillStyle = "rgba(0,0,0,.16)";
    ctx.fill();
    if (edgeS.length){
      ctx.beginPath();                            // 4) ръб: шева + светлинка
      for (let i = 0; i < edgeS.length; i += 4){
        ctx.moveTo(edgeS[i], edgeS[i + 1]);
        ctx.lineTo(edgeS[i + 2], edgeS[i + 3]);
      }
      ctx.strokeStyle = "rgba(2,6,12,.62)";       // шевът: седи и върху дъното,
      ctx.lineWidth = 4;                          // и върху скалата
      ctx.stroke();
      ctx.strokeStyle = "rgba(150,214,246,.30)";  // светлата ръб-линия отгоре
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }
  /* Точки: ЕДИН path с меко cyan сияние под златното ядро — две fill-а
     за целия екран, после сенката се вдига. */
  ctx.shadowColor = "rgba(255,214,110,.85)";
  ctx.shadowBlur = 5;
  ctx.fillStyle = "#ffd94a";
  ctx.beginPath();
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++){
      if (!world.dots.has(x * 1000 + y)) continue;
      ctx.moveTo(x * CELL + 3.6, y * CELL);
      ctx.arc(x * CELL, y * CELL, 3.6, 0, Math.PI * 2);
    }
  ctx.fill();
  ctx.shadowBlur = 0;
  // енерджъри: едри пулсиращи точки с ореол (като оригиналния Пакман)
  const epulse = 6.5 + 1.6 * Math.sin(world.simMs / 120);
  for (const k of (world.energ || [])){
    const ex = (k / 1000) | 0, ey = k % 1000;
    if (Math.abs(ex - px) > R + 1 || Math.abs(ey - py) > R + 1) continue;
    ctx.fillStyle = "rgba(120,240,255,.18)";
    ctx.beginPath(); ctx.arc(ex * CELL, ey * CELL, epulse + 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff2b0";
    ctx.beginPath(); ctx.arc(ex * CELL, ey * CELL, epulse, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  const toScreen = (wx, wy) => [ANCHOR.x + (wx - px) * CELL * c - (wy - py) * CELL * s,
                                ANCHOR.y + (wx - px) * CELL * s + (wy - py) * CELL * c];

  /* духове: кръгло тяло + очи по посоката (ЕКРАННИ координати).
     С активен енерджър са „страни" — светлосини/бели, класически поглед. */
  const anyPow = world.heroes.some(h => h.alive && h.pow > 0);
  for (const g of world.ghosts){
    const p = toScreen(g.x / S, g.y / S);
    if (p[0] < -30 || p[0] > W + 30 || p[1] < -30 || p[1] > H + 30) continue;
    // Изяден дух = само „очи" (класиката): тялото липсва, очите се рисуват.
    if (!g.eaten){
      const gcol = anyPow
        ? (((world.simMs >> 7) & 1) ? "#3d5cff" : "#e8eeff")
        : (world.pal || {ghost:["#ff4040"]}).ghost[(g.ci || 0) % 6];
      ctx.save();                       // неон тяло: тяло+сияне, после тъмен кант
      ctx.shadowColor = gcol; ctx.shadowBlur = 11;
      ctx.fillStyle = gcol;
      ctx.beginPath(); ctx.arc(p[0], p[1], 12, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(2,6,18,.9)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p[0], p[1], 13.2, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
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

  /* Другите играчи. Без този блок N>2 е неиграемо: те мърдат герои, които
     никой не вижда (досега се чертаеха само духове + моят Пако). Моят си
     остава на ANCHOR (камерата е моя), чуждите минават през toScreen.
     Един цвят на играч + етикет П2/П3 — за да се разбере кой е кой. */
  if (world.nHeroes > 1){
    const PAL = (world.pal || {player:["#ffd94a"]}).player;
    for (let i = 0; i < world.heroes.length; i++){
      const h = world.heroes[i];
      if (i === HERO || !h.alive) continue;
      const p = toScreen(h.x / S, h.y / S);
      if (p[0] < -30 || p[0] > W + 30 || p[1] < -30 || p[1] > H + 30) continue;
      const d = DIRS[h.h];
      // посока в ЕКРАННИ координати: картата се върти на camA.ъгълът отива
      // директно в rotate — устата е центрирана около локалното +x (виж
      // блока за моя Пако, той ползва rotate(-π/2) = същото правило).
      const ang = Math.atan2(d[0] * s + d[1] * c, d[0] * c - d[1] * s);
      const mo = 0.2 + 0.5 * Math.abs(Math.sin((world.simMs + i * 41) / 110));
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.rotate(ang);
      ctx.fillStyle = h.pow > 0 ? "#fff2b0" : PAL[i % PAL.length];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 13, mo, Math.PI * 2 - mo);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      if (h.done) continue;
      ctx.fillStyle = PAL[i % PAL.length];
      ctx.font = "700 11px ui-monospace,monospace";
      ctx.fillText("P" + (i + 1), p[0] + 13, p[1] - 9);
    }
  }

  /* Пакман: винаги тук, винаги сочи нагоре. Мъртъв = сив, без сияние —
     трупа се познава за секунда, не е „засечка, чакам“.(11.11) */
  const mouth = 0.2 + 0.5 * Math.abs(Math.sin(world.simMs / 110));
  ctx.save();
  ctx.translate(ANCHOR.x, ANCHOR.y);
  ctx.rotate(-Math.PI / 2);
  if (!hero.alive){
    ctx.fillStyle = "rgba(155,165,185,.8)";
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0.5, Math.PI * 2 - 0.5);
    ctx.closePath(); ctx.fill();
  } else {
  ctx.shadowColor = "rgba(255,214,110,.9)"; ctx.shadowBlur = 14;
  ctx.fillStyle = hero.pow > 0 ? "#fff2b0"
                               : ((world.pal || {player:["#ffd94a"]}).player)[HERO % 6];
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 15, mouth, Math.PI * 2 - mouth);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,240,180,.35)"; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 15.5, mouth, Math.PI * 2 - mouth);
  ctx.closePath(); ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = "rgba(120,240,255,.55)";
  ctx.beginPath();
  ctx.moveTo(ANCHOR.x, 16); ctx.lineTo(ANCHOR.x - 8, 32); ctx.lineTo(ANCHOR.x + 8, 32);
  ctx.closePath(); ctx.fill();

  /* ЗАПИСАТА посока се вижда ВЕДНАГА при натискането */
  if (world.state === "play" && hero.want !== hero.h){
    const dw = (hero.want - hero.h + 4) % 4;
    ctx.fillStyle = "#7dfcff";
    ctx.font = "700 13px ui-monospace,monospace";
    ctx.textAlign = "right";
    ctx.fillText(dw === 1 ? "QUEUED: RIGHT ▸" : dw === 3 ? "QUEUED: LEFT ◂"
                                                          : "QUEUED: BACK ⇄",
                 W - 12, H - 14);
    ctx.textAlign = "left";
  }
  if (world.state === "play" && !hero.moving){
    ctx.fillStyle = "rgba(255,90,90,.95)";
    ctx.font = "700 13px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.fillText("WALL — TURN OR 2×TAP = BACK", W / 2, H - 14);
    ctx.textAlign = "left";
  }

  /* МИНИКАРТА (радар, без ротация). В режим арена (≤56×74) — ЦЯЛАТА карта
     с ВСИЧКИ играчи; при по-големи форми — прозорец 25 напред + 13 назад.
     Героите са с етикет П2..Пn; извън прозореца — стрелка + разстояние, за
     да се вижда веднага дали другият е в СЪЩИЯ свят, само далеч. */
  const FULL = world.COLS <= 56 && world.ROWS <= 74;
  const MM = FULL ? 2 : 3, MX = 10, MY = 10;
  const FWD = FULL ? 0 : 25, BACK = FULL ? 0 : 13;
  const MH = FULL ? world.ROWS - 1 : FWD + BACK;
  const MW = FULL ? world.COLS : 15;
  const ROFF = FULL ? 0 : Math.round(py) - FWD;
  ctx.fillStyle = "rgba(3,7,20,.85)";
  ctx.fillRect(MX - 2, MY - 2, MW * MM + 4, (MH + 1) * MM + 4);
  ctx.strokeStyle = "rgba(77,242,255,.4)"; ctx.lineWidth = 1;
  ctx.strokeRect(MX - 2.5, MY - 2.5, MW * MM + 5, (MH + 1) * MM + 5);
  for (let dy = 0; dy <= MH; dy++){
    const y = ROFF + dy;
    if (y < 0 || y >= world.ROWS) continue;
    for (let x = 0; x < MW; x++){
      if (!world.cell(x, y)){
        ctx.fillStyle = "rgba(74,140,186,.55)";   // стени = стоманено-сивкава
        ctx.fillRect(MX + x * MM, MY + dy * MM, MM, MM); // скала, като долу
      }
    }
  }
  for (const g of world.ghosts){
    const gy = Math.round(g.y / S), gx = Math.round(g.x / S);
    const ry = gy - ROFF;
    if (ry < 0 || ry > MH || gx < 0 || gx >= world.COLS) continue;
    ctx.fillStyle = "#ff4040";
    ctx.fillRect(MX + gx * MM - 1, MY + ry * MM - 1, MM + 2, MM + 2);
  }
  const HPAL = (world.pal || { player: ["#ffd94a"] }).player;
  ctx.font = "7px monospace";
  for (let i = 0; i < world.heroes.length; i++){
    if (i === HERO) continue;
    const h = world.heroes[i];
    if (!h || !h.alive) continue;
    const gx = Math.round(h.x / S), gy = Math.round(h.y / S);
    const ry = gy - ROFF;
    ctx.fillStyle = HPAL[i % HPAL.length];
    if (ry >= 0 && ry <= MH && gx >= 0 && gx < world.COLS){
      ctx.fillRect(MX + gx * MM - 1, MY + ry * MM - 1, MM + 2, MM + 2);
      ctx.fillText("P" + (i + 1), MX + gx * MM + 3, MY + ry * MM + 3);
    } else {
      const yy = ry < 0 ? MY + 8 : MY + MH * MM - 8;
      const xx = MX + 12 + i * 34;
      ctx.beginPath();
      ctx.moveTo(xx, yy + (ry < 0 ? -6 : 6));
      ctx.lineTo(xx - 5, yy + (ry < 0 ? 2 : -2));
      ctx.lineTo(xx + 5, yy + (ry < 0 ? 2 : -2));
      ctx.closePath(); ctx.fill();
      ctx.fillText("P" + (i + 1) + " " + Math.abs(gy - Math.round(py)) + "c",
                   xx + 7, yy + 3);
    }
  }
  ctx.font = "10px monospace";
  if (hero.alive){
    ctx.fillStyle = "#ffd94a";
    const OY = FULL ? Math.round(py) - ROFF : FWD;
    ctx.fillRect(MX + Math.round(px) * MM - 1, MY + OY * MM - 1, MM + 2, MM + 2);
  }

  /* червен рафт при близък дух */
  let near = 99;
  for (const g of world.ghosts){
    const dd = Math.abs(g.x - hero.x) / S + Math.abs(g.y - hero.y) / S;
    if (dd < near) near = dd;
  }
  if (near <= 5 && world.state === "play"){
    const pulse = 0.35 + 0.5 * Math.abs(Math.sin(Date.now() / 180));
    ctx.strokeStyle = "rgba(255,45,85," + (pulse * .45).toFixed(2) + ")";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.strokeStyle = "rgba(255,60,90," + pulse.toFixed(2) + ")";
    ctx.lineWidth = 2;
    ctx.strokeRect(11, 11, W - 22, H - 22);
    ctx.lineWidth = 1;
  }

  /* централно съобщение */
  let txt = world.state === "ready"
    ? (typeof NET !== "undefined" && NET && NET.dead
       ? world.msg : "Press BUTTON or Space to start")
    : world.msg;
  if (!hero.alive){
    txt = typeof DEATH_TXT !== "undefined" && DEATH_TXT
        ? DEATH_TXT : "ЗАГИБНАХТЕ";
    if (typeof DEATH_AT !== "undefined" && DEATH_AT &&
        typeof NET !== "undefined" && NET && !NET.watch && !NET.dead){
      const left = Math.ceil((8000 - (Date.now() - DEATH_AT)) / 1000);
      if (left > 0) txt += " · излизам след " + left + " s";
    }
  }
  /* conquest (MY MAZE): the banner comes from the ONE view object —
     cool countdown, attempt N ready, THE MAZE IS YOURS. A dead hero in
     cool is the failed attempt, not the classic death banner. */
  const cqv = conquestView(world);
  let sub = world.state !== "ready" ? "button / Space = new game" : "";
  if (cqv && cqv.overlay){ txt = cqv.overlay; sub = cqv.overlaySub; }
  else if (cqv && cqv.state === "cool"){ txt = ""; }
  if (cv.dataset) cv.dataset.msg = txt || "";   // what the banner shows (gates)
  if (txt){
    ctx.fillStyle = "rgba(2,5,16,.82)";
    ctx.fillRect(0, H / 2 - 46, W, 92);
    ctx.strokeStyle = "rgba(77,242,255,.28)";
    ctx.beginPath();
    ctx.moveTo(0, H / 2 - 46); ctx.lineTo(W, H / 2 - 46);
    ctx.moveTo(0, H / 2 + 46); ctx.lineTo(W, H / 2 + 46);
    ctx.stroke();
    ctx.fillStyle = world.state === "win" ? "#5dff8f"
      : (!hero.alive || world.state === "over" || (cqv && cqv.state === "cool")
         ? "#ff5a5a" : "#cfe0ff");
    ctx.font = "700 19px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.fillText(txt, W / 2, H / 2);
    if (sub){
      ctx.font = "14px ui-monospace,monospace";
      ctx.fillStyle = "#9fb0e8";
      ctx.fillText(sub, W / 2, H / 2 + 30);
    }
    ctx.textAlign = "left";
  }
  updateHud(cqv);
}

function updateHud(cqv){
  const q = el("cqhud");                     // conquest line: view only
  if (q){
    const t = cqv ? cqv.hud : "";
    if (q.textContent !== t) q.textContent = t;
    const d = cqv ? "" : "none";
    if (q.style.display !== d) q.style.display = d;
  }
  const s = el("score"), n = el("nghosts"), p = el("prog");
  const hero = world.heroes[HERO] || world.heroes[0];
  if (s) s.textContent = hero.score;
  if (n) n.textContent = world.ghosts.length;
  if (p) p.textContent = (world.dots0
    ? Math.round((world.dots0 - world.dots.size) / world.dots0 * 100) : 100)
    + "% DOTS";
}
