// render-canvas2d/render.js — the Render port on a 2D canvas (B0 T13): the
// drawing of pac-render.js, fed by one View per frame instead of the page's
// globals. It reads only the View, the assets and the plugin view modules
// it is given; every colour comes from the assets (the theme), every word
// from opts.t (the text port, src/lang t(key, args); the core's view.msg is
// a key). No import: the View shape is the core's typedef (src/core/view.js),
// used by JSDoc only.
//
// Layer order of a frame:
//   1. background + vignette (screen space)
//   2. world space: walls, dots, energizers (the base layers), then each
//      plugin's draw2d in plugin order (Object.keys(view.plugins)) with its
//      own entry and the plugin theme, then the siege towers (owned only)
//   3. screen space: ghosts (not the hidden ones; a lurking one faded),
//      other heroes, my hero, the north marker
//   4. overlays: queued turn, wall hint, minimap, near-ghost frame, banner
// Camera: the map turns by view.camera.angle around my hero, who sits at the
// anchor and always points up; the app smooths the angle (extras.camera).

/** @typedef {import("../../core/view.js").View} View */

const CELL = 34;                     // pixels per cell
const R = 14;                        // cells drawn around my hero
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];   // N E S W
const LURK_ALPHA = 0.4;              // the owner's lurking ghost, faded

// the "frightened ghost" look for the viewer at `seat` (siege Task 15, spec
// §7.1): outside owned, any alive hero on power (the core's w.frt); in owned
// the ghosts never panic, so only a powered attacker (not the owner) sees
// them frightened, as they are the ones it can eat
function frightFor(v, seat){
  if (v.mode !== "owned") return v.heroes.some(h => h.alive && h.pow > 0);
  const h = v.heroes[seat];
  return !!(h && h.alive && h.pow > 0 && v.conquest && seat !== v.conquest.ownerSeat);
}
// siege (Task 20, spec §7.3): the seat's entry shield is on (the core's
// rule: tick < shield[seat]); outside owned there is no shield
function shieldedAt(v, seat){
  return !!(v.siege && v.tick < v.siege.shield[seat]);
}
const font = (px, bold, fam) => (bold ? "700 " : "") + px + "px " + fam;

/** @type {import("../../ports/render.js").CreateRenderer} */
function createCanvas2D(opts){
  const A = opts.assets;
  const views = opts.views || {};
  const t = opts.t || ((key) => key);          // no text port: the keys show
  const T = {
    bg: A.get("bg"), wall: A.get("wall"), dot: A.get("dot"), en: A.get("energizer"),
    hero: A.get("hero"), ghost: A.get("ghost"), tower: A.get("tower"),
    pal: A.get("palette"), hud: A.get("hud"),
  };
  const pluginTheme = Object.freeze({ cell: CELL, halo: T.tower.halo, core: T.tower.core,
                                      ghost: T.pal.ghost, player: T.pal.player });
  let el = null, ctx = null;

  function mount(surface){
    el = surface;
    ctx = el && el.getContext ? el.getContext("2d") : null;
  }
  function dispose(){ el = null; ctx = null; }

  function banner(W, H, txt, sub, color){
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

  // walls as one rock mass, dots, energizers (world space, around my hero)
  function drawBase(v, px, py){
    const HALF = CELL / 2;
    const x0 = Math.floor(px - R), x1 = Math.ceil(px + R);
    const y0 = Math.floor(py - R), y1 = Math.ceil(py + R);
    const notWall = (x, y) => x < 0 || x >= v.cols || y < 0 || y >= v.rows ||
                              v.maze[y * v.cols + x] !== 1;
    const wallC = [], plateC = [], edgeS = [];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++){
        if (notWall(x, y)) continue;
        const cx = x * CELL, cy = y * CELL;
        wallC.push(cx, cy);
        if (((x * 73 + y * 151) & 3) === 1) plateC.push(cx, cy);
        if (notWall(x, y - 1)) edgeS.push(cx - HALF - 1.4, cy - HALF, cx + HALF + 1.4, cy - HALF);
        if (notWall(x, y + 1)) edgeS.push(cx - HALF - 1.4, cy + HALF, cx + HALF + 1.4, cy + HALF);
        if (notWall(x - 1, y)) edgeS.push(cx - HALF, cy - HALF - 1.4, cx - HALF, cy + HALF + 1.4);
        if (notWall(x + 1, y)) edgeS.push(cx + HALF, cy - HALF - 1.4, cx + HALF, cy + HALF + 1.4);
      }
    if (wallC.length){
      const rects = (list, pad) => {
        ctx.beginPath();
        for (let i = 0; i < list.length; i += 2)
          ctx.rect(list[i] - HALF - pad, list[i + 1] - HALF - pad, CELL + 2 * pad, CELL + 2 * pad);
      };
      rects(wallC, 3); ctx.fillStyle = T.wall.shade; ctx.fill();
      rects(wallC, .4); ctx.fillStyle = T.wall.body; ctx.fill();
      rects(plateC, .4); ctx.fillStyle = T.wall.plate; ctx.fill();
      if (edgeS.length){
        ctx.beginPath();
        for (let i = 0; i < edgeS.length; i += 4){
          ctx.moveTo(edgeS[i], edgeS[i + 1]);
          ctx.lineTo(edgeS[i + 2], edgeS[i + 3]);
        }
        ctx.strokeStyle = T.wall.seam; ctx.lineWidth = 4; ctx.stroke();
        ctx.strokeStyle = T.wall.rim; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.lineWidth = 1;
      }
    }
    ctx.shadowColor = T.dot.glow;
    ctx.shadowBlur = 5;
    ctx.fillStyle = T.dot.fill;
    ctx.beginPath();
    for (const k of v.dots){
      const x = (k / 1000) | 0, y = k % 1000;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      ctx.moveTo(x * CELL + 3.6, y * CELL);
      ctx.arc(x * CELL, y * CELL, 3.6, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.shadowBlur = 0;
    const epulse = 6.5 + 1.6 * Math.sin(v.simMs / 120);
    for (const k of v.energ){
      const ex = (k / 1000) | 0, ey = k % 1000;
      if (Math.abs(ex - px) > R + 1 || Math.abs(ey - py) > R + 1) continue;
      ctx.fillStyle = T.en.halo;
      ctx.beginPath(); ctx.arc(ex * CELL, ey * CELL, epulse + 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = T.en.core;
      ctx.beginPath(); ctx.arc(ex * CELL, ey * CELL, epulse, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawPlugins(v){
    for (const id of Object.keys(v.plugins)){
      const m = views[id];
      if (m && typeof m.draw2d === "function") m.draw2d(ctx, v.plugins[id], pluginTheme);
    }
  }

  // an owned maze's 8 seats need 8 colours; elsewhere the player palette
  const seatPal = v => (v.siege && T.pal.seat) || T.pal.player;
  const heroCol = (v, i) => {
    const PP = seatPal(v), h = v.heroes[i];
    return PP[(h && Number.isInteger(h.ci) ? h.ci : i) % PP.length];
  };

  // siege towers (Task 20, spec §7.3), world space: a dark plinth ringed in
  // the holder's colour with its pennant (a neutral tower: a grey ring, no
  // pennant), and the tower energizer on top only while it is there
  function drawSiege(v, px, py){
    const sg = v.siege;
    if (!sg) return;
    const epulse = 6.5 + 1.6 * Math.sin(v.simMs / 120);
    for (const tw of sg.towers){
      if (Math.abs(tw.x - px) > R + 1 || Math.abs(tw.y - py) > R + 1) continue;
      const cx = tw.x * CELL, cy = tw.y * CELL;
      const col = tw.holder >= 0 ? heroCol(v, tw.holder) : (T.tower.neutral || T.hero.dead);
      ctx.fillStyle = T.tower.base || T.wall.shade;
      ctx.beginPath(); ctx.arc(cx, cy, 15, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, 13.5, 0, Math.PI * 2); ctx.stroke();
      if (tw.holder >= 0){
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx + 9, cy - 6); ctx.lineTo(cx + 9, cy - 26); ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx + 9, cy - 26); ctx.lineTo(cx + 22, cy - 21.5); ctx.lineTo(cx + 9, cy - 17);
        ctx.closePath(); ctx.fill();
      }
      ctx.lineWidth = 1;
      if (!tw.ready) continue;
      ctx.fillStyle = T.tower.halo;
      ctx.beginPath(); ctx.arc(cx, cy, epulse + 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = T.tower.core;
      ctx.beginPath(); ctx.arc(cx, cy, epulse - 1, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawMinimap(v, px, py){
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
      if (g.hidden) continue;                       // ghost types: never shown
      const gx = Math.round(g.x), ry = Math.round(g.y) - ROFF;
      if (ry < 0 || ry > MH || gx < 0 || gx >= v.cols) continue;
      ctx.fillRect(MX + gx * MM - 1, MY + ry * MM - 1, MM + 2, MM + 2);
    }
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

  /** @param {View} v @param {number} alpha */
  function frame(v, alpha){                 // alpha: drawn as is (see the port)
    if (!ctx || !v) return;
    const W = el.width, H = el.height;
    const AX = W / 2, AY = H - 140;         // the anchor: my hero on screen
    const F = T.hud.font;
    const net = v.net;
    const live = !!(net && !net.dead && !net.watch && !net.lobby);
    if (v.state === "ready" && live){       // the shared maze has not started
      ctx.fillStyle = T.bg.waiting;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = T.hud.text;
      ctx.font = font(19, true, F);
      ctx.textAlign = "center";
      ctx.fillText("WAITING FOR THE MAZE TO START", W / 2, H / 2);
      ctx.font = font(14, false, F);
      ctx.fillStyle = T.hud.sub;
      ctx.fillText("button / Space = start now", W / 2, H / 2 + 30);
      ctx.textAlign = "left";
      return;
    }
    const hero = v.heroes[v.me];
    if (!hero) return;
    const camA = v.camera.angle;
    const c = Math.cos(camA), s = Math.sin(camA);

    // 1. background
    ctx.fillStyle = T.bg.fill;
    ctx.fillRect(0, 0, W, H);
    if (ctx.createRadialGradient){
      const vg = ctx.createRadialGradient(W / 2, H / 2 - 60, H * 0.28, W / 2, H / 2, H * 0.78);
      if (vg && vg.addColorStop){
        vg.addColorStop(0, T.bg.vignetteIn);
        vg.addColorStop(1, T.bg.vignetteOut);
        ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
      }
    }

    // 2. world space: base layers, then plugins
    const px = hero.x, py = hero.y;
    ctx.save();
    ctx.translate(AX, AY);
    ctx.rotate(camA);
    ctx.translate(-px * CELL, -py * CELL);
    drawBase(v, px, py);
    drawPlugins(v);
    drawSiege(v, px, py);
    ctx.restore();

    // 3. actors (screen space)
    const toScreen = (wx, wy) => [AX + (wx - px) * CELL * c - (wy - py) * CELL * s,
                                  AY + (wx - px) * CELL * s + (wy - py) * CELL * c];
    const off = p => p[0] < -30 || p[0] > W + 30 || p[1] < -30 || p[1] > H + 30;
    const anyPow = frightFor(v, v.me);
    const GP = T.pal.ghost;
    // a shielded hero blinks: dim on every other 64 ms of sim time
    const blink = i => shieldedAt(v, i) && ((v.simMs >> 6) & 1) === 1;
    // ghost types Task 5: a ghost the View marks hidden (it lurks and this
    // viewer is not its owner) is not drawn at all; a lurking ghost the
    // viewer may see (the owner) is drawn faded. dataset.ghosts notes what
    // was drawn ("ci", "ci~" faded) for the gates.
    const drawn = [];
    for (const g of v.ghosts){
      if (g.hidden) continue;
      const p = toScreen(g.x, g.y);
      if (off(p)) continue;
      drawn.push(g.ci + (g.lurk ? "~" : ""));
      ctx.save();
      if (g.lurk) ctx.globalAlpha = LURK_ALPHA;
      if (!g.eaten){
        const gcol = anyPow ? (((v.simMs >> 7) & 1) ? T.ghost.frightA : T.ghost.frightB)
                            : GP[(g.ci || 0) % GP.length];
        ctx.save();
        ctx.shadowColor = gcol; ctx.shadowBlur = 11;
        ctx.fillStyle = gcol;
        ctx.beginPath(); ctx.arc(p[0], p[1], 12, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = T.ghost.rim; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p[0], p[1], 13.2, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      const d = DIRS[g.h];
      const ex = d[0] * c - d[1] * s, ey = d[0] * s + d[1] * c;
      ctx.fillStyle = T.ghost.eye;
      ctx.beginPath();
      ctx.arc(p[0] + ex * 4 - ey * 3.6, p[1] + ey * 4 + ex * 3.6, 3.2, 0, 7);
      ctx.arc(p[0] + ex * 4 + ey * 3.6, p[1] + ey * 4 - ex * 3.6, 3.2, 0, 7);
      ctx.fill();
      ctx.fillStyle = T.ghost.pupil;
      ctx.beginPath();
      ctx.arc(p[0] + ex * 6 - ey * 3.6, p[1] + ey * 6 + ex * 3.6, 1.5, 0, 7);
      ctx.arc(p[0] + ex * 6 + ey * 3.6, p[1] + ey * 6 - ex * 3.6, 1.5, 0, 7);
      ctx.fill();
      ctx.restore();
    }
    if (el.dataset) el.dataset.ghosts = drawn.join(",");
    if (v.nHeroes > 1){
      for (let i = 0; i < v.heroes.length; i++){
        const h = v.heroes[i];
        if (i === v.me || !h.alive) continue;
        const p = toScreen(h.x, h.y);
        if (off(p)) continue;
        const d = DIRS[h.h];
        const ang = Math.atan2(d[0] * s + d[1] * c, d[0] * c - d[1] * s);
        const mo = 0.2 + 0.5 * Math.abs(Math.sin((v.simMs + i * 41) / 110));
        ctx.save();
        if (blink(i)) ctx.globalAlpha = 0.3;
        ctx.translate(p[0], p[1]);
        ctx.rotate(ang);
        ctx.fillStyle = h.pow > 0 ? T.hero.power : heroCol(v, i);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 13, mo, Math.PI * 2 - mo);
        ctx.closePath(); ctx.fill();
        ctx.restore();
        if (h.done) continue;
        ctx.fillStyle = heroCol(v, i);
        ctx.font = font(11, true, F);
        ctx.fillText("P" + (i + 1), p[0] + 13, p[1] - 9);
      }
    }
    const mouth = 0.2 + 0.5 * Math.abs(Math.sin(v.simMs / 110));
    ctx.save();
    ctx.translate(AX, AY);
    ctx.rotate(-Math.PI / 2);
    if (!hero.alive){
      ctx.fillStyle = T.hero.dead;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0.5, Math.PI * 2 - 0.5);
      ctx.closePath(); ctx.fill();
    } else {
      if (blink(v.me)) ctx.globalAlpha = 0.3;
      ctx.shadowColor = T.hero.glow; ctx.shadowBlur = 14;
      ctx.fillStyle = hero.pow > 0 ? T.hero.power : heroCol(v, v.me);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 15, mouth, Math.PI * 2 - mouth);
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = T.hero.rim; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 15.5, mouth, Math.PI * 2 - mouth);
      ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = T.hero.marker;
    ctx.beginPath();
    ctx.moveTo(AX, 16); ctx.lineTo(AX - 8, 32); ctx.lineTo(AX + 8, 32);
    ctx.closePath(); ctx.fill();

    // 4. overlays
    if (v.state === "play" && hero.want !== hero.h){
      const dw = (hero.want - hero.h + 4) % 4;
      ctx.fillStyle = T.hud.queued;
      ctx.font = font(13, true, F);
      ctx.textAlign = "right";
      ctx.fillText(dw === 1 ? "QUEUED: RIGHT ▸" : dw === 3 ? "QUEUED: LEFT ◂" : "QUEUED: BACK ⇄",
                   W - 12, H - 14);
      ctx.textAlign = "left";
    }
    if (v.state === "play" && !hero.moving){
      ctx.fillStyle = T.hud.wallWarn;
      ctx.font = font(13, true, F);
      ctx.textAlign = "center";
      ctx.fillText("WALL — TURN OR 2×TAP = BACK", W / 2, H - 14);
      ctx.textAlign = "left";
    }
    drawMinimap(v, px, py);

    let near = 99;
    for (const g of v.ghosts){
      if (g.hidden) continue;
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

    const msg = v.msg ? t(v.msg, v.msgArgs) : "";
    let txt = v.state === "ready"
      ? (net && net.dead ? msg : t("start.prompt"))
      : msg;
    // a watcher has no seat: hero is the view's fallback, never "my" death
    if (!hero.alive && !(net && net.watch)) txt = v.deathText || t("death.banner");
    let sub = v.state !== "ready" ? t("banner.newGame") : "";
    const cq = v.conquest;
    if (cq){
      if (v.state === "cool"){ txt = t("attempt.retryIn", { s: cq.secsLeft }); sub = ""; }
      else if (v.state === "win" && cq.conquered){
        txt = t("conquest.won"); sub = t("banner.menu");
      } else if (v.state === "ready" && cq.attempt > 1){
        txt = t("attempt.n", { n: cq.attempt }); sub = t("start.prompt");
      }
    }
    if (el.dataset) el.dataset.msg = txt || "";      // what the banner shows (gates)
    if (txt)
      banner(W, H, txt, sub, v.state === "win" ? T.hud.win
        : (!hero.alive || v.state === "over" || v.state === "cool") ? T.hud.lose : T.hud.text);
  }

  // The camera's mapping between a View's world (cells) and the surface's
  // pixels, the same as frame() draws with (the anchor, CELL, the angle):
  // for the owner's command panel (a click on a ghost, a dragged area).
  function anchor(){ return el ? [el.width / 2, el.height - 140] : [0, 0]; }
  function toScreen(v, wx, wy){
    const hero = v && v.heroes[v.me];
    if (!hero) return null;
    const [AX, AY] = anchor(), c = Math.cos(v.camera.angle), s = Math.sin(v.camera.angle);
    return [AX + (wx - hero.x) * CELL * c - (wy - hero.y) * CELL * s,
            AY + (wx - hero.x) * CELL * s + (wy - hero.y) * CELL * c];
  }
  function toWorld(v, sx, sy){
    const hero = v && v.heroes[v.me];
    if (!hero) return null;
    const [AX, AY] = anchor(), c = Math.cos(v.camera.angle), s = Math.sin(v.camera.angle);
    const dx = (sx - AX) / CELL, dy = (sy - AY) / CELL;
    return [hero.x + dx * c + dy * s, hero.y - dx * s + dy * c];
  }

  return { mount, frame, dispose, toScreen, toWorld };
}

export { createCanvas2D, frightFor };
