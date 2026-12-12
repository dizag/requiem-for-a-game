// render-canvas2d/overlays.js — two screen-space overlays of the 2D canvas
// renderer (render.js), split out of it (artifacts follow-up 2026-11-22,
// files under 300 lines; no change in what is drawn):
//   drawBanner(ctx, T, W, H, txt, sub, color)  the centre banner, a line of
//     text and an optional smaller one under it;
//   drawMinimap(ctx, T, v, px, py, heroCol)  the minimap in the top-left
//     corner: the whole maze when small, else a strip around my hero (px,
//     py: my hero in cells), the ghosts this viewer sees there, the other
//     heroes (an arrow when off the strip) and me; heroCol(v, i) a hero's
//     colour;
//   drawWaiting(ctx, T, W, H)  the WAITING text before the shared maze starts;
//   drawHints(ctx, T, v, hero, cam, t, W, H, calm, lift)  lift: the share of H the event log covers
//   from the bottom (0..1): the two bottom lines go above it;  the queued turn, the wall
//     hint, the near-ghost frame (none when calm: the ghosts are mine).
// render.js draws them in UI units (ui-scale.js): W, H are the surface / u.
// T is the theme (draw.js themeOf). No DOM, no globals.
import { font, drawTowerMark } from "./draw.js";

export function drawBanner(ctx, T, W, H, txt, sub, color){
  const F = T.hud.font;
  ctx.fillStyle = T.hud.bannerBg;
  ctx.fillRect(0, H / 2 - 46, W, 92);
  ctx.strokeStyle = T.hud.bannerRim;
  ctx.beginPath();
  ctx.moveTo(0, H / 2 - 46); ctx.lineTo(W, H / 2 - 46);
  ctx.moveTo(0, H / 2 + 46); ctx.lineTo(W, H / 2 + 46);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = font(19, true, F);
  ctx.textAlign = "center";
  ctx.fillText(txt, W / 2, H / 2);
  if (sub){
    ctx.font = font(14, false, F);
    ctx.fillStyle = T.hud.sub;
    ctx.fillText(sub, W / 2, H / 2 + 30);
  }
  ctx.textAlign = "left";
}

// a tower on the minimap: a mark of 1.5 squares' radius, the flag at 4 squares
const TOWER_R = 1.5, TOWER_FLAG = 4;
// the holder's colour, as the maze draws it (a hero's, else the neutral one)
const towerCol = (T, v, heroCol, holder) =>
  [() => T.tower.neutral || T.hero.dead, () => heroCol(v, holder)][+(holder >= 0)]();

/** the siege towers, in the shown rows only, each in its holder's colour */
function drawMinimapTowers(ctx, T, v, heroCol, MX, MY, MM, ROFF, MH){
  for (const tw of (v.siege ? v.siege.towers : [])){
    const ry = tw.y - ROFF;
    if (ry < 0 || ry > MH || tw.x < 0 || tw.x >= v.cols) continue;
    const col = towerCol(T, v, heroCol, tw.holder);
    const r = MM * TOWER_R;
    drawTowerMark(ctx, T, MX + tw.x * MM + MM / 2, MY + ry * MM + MM / 2, r, r * 0.8, 1, MM * TOWER_FLAG, col);
  }
}

export function drawMinimap(ctx, T, v, px, py, heroCol){
  const FULL = v.cols <= 56 && v.rows <= 74;
  const MM = FULL ? 2 : 3, MX = 10, MY = 10;
  const FWD = FULL ? 0 : 25, BACK = FULL ? 0 : 13;
  const MH = FULL ? v.rows - 1 : FWD + BACK;
  const MW = FULL ? v.cols : 15;
  const ROFF = FULL ? 0 : Math.round(py) - FWD;
  ctx.fillStyle = T.hud.miniBg;
  ctx.fillRect(MX - 2, MY - 2, MW * MM + 4, (MH + 1) * MM + 4);
  ctx.strokeStyle = T.hud.miniRim; ctx.lineWidth = 1;
  ctx.strokeRect(MX - 2.5, MY - 2.5, MW * MM + 5, (MH + 1) * MM + 5);
  ctx.fillStyle = T.wall.mini;
  for (let dy = 0; dy <= MH; dy++){
    const y = ROFF + dy;
    if (y < 0 || y >= v.rows) continue;
    for (let x = 0; x < MW; x++)
      if (x >= v.cols || v.maze[y * v.cols + x] !== 0)
        ctx.fillRect(MX + x * MM, MY + dy * MM, MM, MM);
  }
  ctx.fillStyle = T.ghost.mini;
  for (const g of v.ghosts){
    if (!g.see.minimap) continue;                 // not for this viewer here
    const gx = Math.round(g.x), ry = Math.round(g.y) - ROFF;
    if (ry < 0 || ry > MH || gx < 0 || gx >= v.cols) continue;
    ctx.fillRect(MX + gx * MM - 1, MY + ry * MM - 1, MM + 2, MM + 2);
  }
  drawMinimapTowers(ctx, T, v, heroCol, MX, MY, MM, ROFF, MH);
  ctx.font = "7px monospace";
  for (let i = 0; i < v.heroes.length; i++){
    const h = v.heroes[i];
    if (i === v.me || !h.alive) continue;
    const gx = Math.round(h.x), gy = Math.round(h.y), ry = gy - ROFF;
    ctx.fillStyle = heroCol(v, i);
    if (ry >= 0 && ry <= MH && gx >= 0 && gx < v.cols){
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
      ctx.fillText("P" + (i + 1) + " " + Math.abs(gy - Math.round(py)) + "c", xx + 7, yy + 3);
    }
  }
  ctx.font = "10px monospace";
  const hero = v.heroes[v.me];
  if (hero.alive){
    ctx.fillStyle = T.hero.mini;
    const OY = FULL ? Math.round(py) - ROFF : FWD;
    ctx.fillRect(MX + Math.round(px) * MM - 1, MY + OY * MM - 1, MM + 2, MM + 2);
  }
}

// the shared maze has not started: the waiting text (the fill is the caller's)
export function drawWaiting(ctx, T, W, H){
  const F = T.hud.font;
  ctx.fillStyle = T.hud.text;
  ctx.font = font(19, true, F);
  ctx.textAlign = "center";
  ctx.fillText("WAITING FOR THE MAZE TO START", W / 2, H / 2);
  ctx.font = font(14, false, F);
  ctx.fillStyle = T.hud.sub;
  ctx.fillText("button / Space = start now", W / 2, H / 2 + 30);
  ctx.textAlign = "left";
}

// the play hints: the queued turn, the wall hint (cam: the frame's camera,
// its texts), and the near-ghost frame round the surface
export function drawHints(ctx, T, v, hero, cam, t, W, H, calm, lift = 0){
  const F = T.hud.font, base = H - 14 - lift * H;
  if (v.state === "play" && hero.want !== hero.h){
    const dw = (hero.want - hero.h + 4) % 4;
    ctx.fillStyle = T.hud.queued;
    ctx.font = font(13, true, F);
    ctx.textAlign = "right";
    ctx.fillText(cam.queued(hero, dw, t), W - 12, base);
    ctx.textAlign = "left";
  }
  if (v.state === "play" && !hero.moving){
    ctx.fillStyle = T.hud.wallWarn;
    ctx.font = font(13, true, F);
    ctx.textAlign = "center";
    ctx.fillText(cam.wall(t), W / 2, base);
    ctx.textAlign = "left";
  }
  // owner 2026-12-09: no frame while the ghosts are mine (app/ghosts-mine.js)
  let near = 99;
  if (!calm) for (const g of v.ghosts){
    if (!g.see.maze) continue;
    const dd = Math.abs(g.x - hero.x) + Math.abs(g.y - hero.y);
    if (dd < near) near = dd;
  }
  if (near <= 5 && v.state === "play"){
    const pulse = 0.35 + 0.5 * Math.abs(Math.sin(v.simMs / 180));
    ctx.strokeStyle = "rgba(" + T.hud.dangerOuter + "," + (pulse * .45).toFixed(2) + ")";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.strokeStyle = "rgba(" + T.hud.dangerInner + "," + pulse.toFixed(2) + ")";
    ctx.lineWidth = 2;
    ctx.strokeRect(11, 11, W - 22, H - 22);
    ctx.lineWidth = 1;
  }
}
