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
//   3. screen space: ghosts (only those the View says this viewer sees in
//      the maze, see.maze), other heroes, my hero (each with its emblem
//      above, emblems.js), the north marker (follow-rotate only)
//   4. overlays: queued turn, wall hint, near-ghost frame, banner (overlays.js)
//   5. the minimap, last of all (owner 2026-12-08: no text may cover it), on
//      the top layer when mount was given one (a canvas over every HUD text),
//      else on the surface itself
// Camera (camera-modes.js, setCamera/camera): "follow-rotate" (the default)
// turns the map by view.camera.angle around my hero, who sits at the anchor
// and always points up; the app smooths the angle (extras.camera).
// "fixed-north" (desktop Task 4) draws the maze north-up, fitted to the
// surface, following the hero only when it does not fit; heroes point their
// heading and the minimap is left out while the whole maze shows.

/** @typedef {import("../../core/view.js").View} View */
import { heroDown } from "./down.js";
import { createFlights } from "./jump.js";
import { drawBanner, drawMinimap as minimap } from "./overlays.js";
import { guideCell, arrowAt, drawDoor, drawArrow } from "./guide.js";
import { heroEmblem } from "./emblems.js";
import { MODES } from "./camera-modes.js";
import { CELL, font, themeOf, pluginTheme as themeForPlugins, frightFor, heroCol as colOf, powerRing,
         drawWalls, drawDots, drawEnergizers, drawPlugins as drawPluginsOn, drawTowers,
         ghostCol, drawGhost, drawPiles, drawHalos, createArcs } from "./draw.js";

const SHIELD_ALPHA = [0.5, 0.2];     // a shielded hero: see-through, blinking

/** @type {import("../../ports/render.js").CreateRenderer} */
function createCanvas2D(opts){
  const A = opts.assets;
  const views = opts.views || {};
  const t = opts.t || ((key) => key);          // no text port: the keys show
  const T = themeOf(A);
  // a seat's / the maze owner's own colour index (app/worldmap/tint.js), or null
  const tintAt = (i) => (opts.seatTint ? opts.seatTint(i) : null);
  const ownerTint = () => (opts.ownerTint ? opts.ownerTint() : null);
  const pluginTheme = themeForPlugins(T, { seat: tintAt, owner: ownerTint });
  let el = null, ctx = null, top = null, topCtx = null;
  // the delivery guide: opts.goal() -> the side to leave by or null; opts.portal the portal cell value;
  // in the destination maze the goal spot instead (guide.js guideCell)
  const G = opts.goal ? A.get("guide") : null, door = (v) => G && guideCell(v, opts.goal(), opts.portal);

  const ctxOf = (c) => (c && c.getContext ? c.getContext("2d") : null);
  // layer (optional): a see-through canvas laid over the surface and every
  // HUD text; the minimap draws there (same pixel size as the surface)
  function mount(surface, layer){ el = surface; ctx = ctxOf(el); top = layer || null; topCtx = ctxOf(top); }
  function dispose(){ el = null; ctx = null; top = null; topCtx = null; }
  // the top layer follows the surface's size and starts each frame empty
  function clearTop(){
    if (!topCtx) return;
    if (top.width !== el.width) top.width = el.width;
    if (top.height !== el.height) top.height = el.height;
    topCtx.clearRect(0, 0, top.width, top.height);
  }

  function banner(W, H, txt, sub, color){ drawBanner(ctx, T, W, H, txt, sub, color); }

  // the camera mode (camera-modes.js); cam: this frame's camera
  let mode = "follow-rotate", cam = null;
  // an unknown mode, or fixed-north without opts.desktop, keeps the old one
  function setCamera(m){ if (Object.hasOwn(MODES, m) && MODES[m].usable(opts.desktop)) mode = m; }
  function camera(){ return mode; }

  // walls as one rock mass, dots, energizers (world space, the camera's window)
  function drawBase(v){
    const { x0, x1, y0, y1 } = cam.window;
    drawWalls(ctx, T, v, x0, x1, y0, y1);
    drawDots(ctx, T, v, x0, x1, y0, y1);
    drawEnergizers(ctx, T, v, (ex, ey) => cam.near(ex, ey, 1));
  }

  function drawPlugins(v){ drawPluginsOn(ctx, views, pluginTheme, v); }
  // artifacts T11: the floor piles (under the plugins), the shield halos and
  // the jump arcs (over them), in world space, in the camera's window
  const arcs = createArcs(T), fly = createFlights(T);   // a hop grows (jump.js)
  function drawArtifacts(v, under){
    const art = v.plugins && v.plugins.artifacts;
    if (under) return drawPiles(ctx, T, art, opts.sprites, (x, y) => cam.near(x, y, 0));
    const at = (i) => { const h = v.heroes[i]; return h && h.alive ? [h.x * CELL, h.y * CELL] : null; };
    drawHalos(ctx, T, art, at);
    arcs(ctx, art); fly.step(art);
  }

  const heroCol = (v, i) => colOf(T, v, i, tintAt);

  // siege towers (Task 20, spec §7.3), world space, in the camera's window
  function drawSiege(v){
    const sg = v.siege;
    if (!sg) return;
    drawTowers(ctx, T, v, sg.towers, (x, y) => cam.near(x, y, 1), tintAt);
  }

  // the north marker: a small triangle at the top centre (follow-rotate)
  function drawMarker(W){
    ctx.fillStyle = T.hero.marker;
    ctx.beginPath();
    ctx.moveTo(W / 2, 16); ctx.lineTo(W / 2 - 8, 32); ctx.lineTo(W / 2 + 8, 32);
    ctx.closePath(); ctx.fill();
  }

  // the minimap's players: their own colour, as in the maze
  function drawMinimap(v, px, py){ minimap(topCtx || ctx, T, v, px, py, heroCol); }

  /** @param {View} v @param {number} alpha @param {{away?:boolean}} [ex] */
  function frame(v, alpha, ex){             // alpha: drawn as is (see the port)
    last.at = null;                         // review m1: no early return keeps an old view's spot
    if (!ctx || !v) return;
    clearTop();
    const W = el.width, H = el.height;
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
    cam = MODES[mode].frame(v, hero, W, H, last, opts.desktop);
    last.at = { me: v.me, x: hero.x, y: hero.y }; last.fit = cam.fit;
    const c = cam.c, s = cam.s, toScreen = cam.toScreen;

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
    cam.place(ctx);
    drawBase(v);
    drawArtifacts(v, true);
    drawPlugins(v);
    drawArtifacts(v, false);
    drawSiege(v);
    const dc = door(v); if (dc) drawDoor(ctx, G, dc, v.simMs, CELL);
    ctx.restore();

    // 3. actors (screen space)
    const off = p => p[0] < -30 || p[0] > W + 30 || p[1] < -30 || p[1] > H + 30;
    const anyPow = frightFor(v, v.me);
    // a shielded hero (view.js heroes[i].shield: siege entry, safe time or
    // spawn shield) is see-through and blinks every 64 ms (owner 2026-11-29)
    const blink = i => (v.heroes[i] && v.heroes[i].shield ? SHIELD_ALPHA[(v.simMs >> 6) & 1] : 1);
    // ghost modifiers Task 3: a ghost the View does not let this viewer see
    // in the maze (see.maze false) is not drawn. dataset.ghosts notes the
    // ghosts drawn ("ci") for the gates.
    const drawn = [];
    for (const g of v.ghosts){
      if (!g.see.maze) continue;
      const p = toScreen(g.x, g.y);
      if (off(p)) continue;
      drawn.push(String(g.ci));
      cam.actor(ctx, p, (x, y) => drawGhost(ctx, T, x, y, g, ghostCol(T, v, g, anyPow), c, s));
    }
    if (el.dataset) el.dataset.ghosts = drawn.join(",");
    if (v.nHeroes > 1){
      for (let i = 0; i < v.heroes.length; i++){
        const h = v.heroes[i];
        if (i === v.me || !h.alive) continue;
        const f = fly.at(i), p = f ? toScreen(f.x, f.y) : toScreen(h.x, h.y);
        if (off(p)) continue;
        const ang = cam.heroAngle(h, false);
        const mo = 0.2 + 0.5 * Math.abs(Math.sin((v.simMs + i * 41) / 110));
        ctx.save();
        ctx.globalAlpha = blink(i);
        ctx.translate(p[0], p[1]); cam.grow(ctx);
        ctx.rotate(ang);
        powerRing(ctx, T, h.pow, 0, 0, 13); ctx.fillStyle = heroCol(v, i);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 13 * (f ? f.k : 1), mo, Math.PI * 2 - mo);
        ctx.closePath(); ctx.fill();
        ctx.restore();
        if (h.done) continue;
        heroEmblem(ctx, T.emblem, opts.seatEmblem, i, p);
        ctx.fillStyle = heroCol(v, i);
        ctx.font = font(11, true, F);
        ctx.fillText("P" + (i + 1), p[0] + 13, p[1] - 9);
      }
    }
    const mouth = 0.2 + 0.5 * Math.abs(Math.sin(v.simMs / 110));
    const mf = fly.at(v.me), mp = mf ? toScreen(mf.x, mf.y) : cam.me;
    ctx.save();
    ctx.translate(mp[0], mp[1]); cam.grow(ctx); if (mf) ctx.scale(mf.k, mf.k);
    ctx.rotate(cam.heroAngle(hero, true));
    const down = heroDown(hero, ex);        // parked at a portal: not down
    if (down){
      ctx.fillStyle = T.hero.dead;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0.5, Math.PI * 2 - 0.5);
      ctx.closePath(); ctx.fill();
    } else if (hero.alive){                 // (parked: off the board, not drawn)
      ctx.globalAlpha = blink(v.me);
      ctx.shadowColor = T.hero.glow; ctx.shadowBlur = 14;
      powerRing(ctx, T, hero.pow, 0, 0, 15); ctx.fillStyle = heroCol(v, v.me);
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
    if (hero.alive && !down) heroEmblem(ctx, T.emblem, opts.seatEmblem, v.me, mp);
    if (cam.marker) drawMarker(W);
    const ar = dc && arrowAt(mp, toScreen(dc.x, dc.y), G.gap); if (ar) drawArrow(ctx, G, ar);

    // 4. overlays
    if (v.state === "play" && hero.want !== hero.h){
      const dw = (hero.want - hero.h + 4) % 4;
      ctx.fillStyle = T.hud.queued;
      ctx.font = font(13, true, F);
      ctx.textAlign = "right";
      ctx.fillText(cam.queued(hero, dw, t), W - 12, H - 14);
      ctx.textAlign = "left";
    }
    if (v.state === "play" && !hero.moving){
      ctx.fillStyle = T.hud.wallWarn;
      ctx.font = font(13, true, F);
      ctx.textAlign = "center";
      ctx.fillText(cam.wall(t), W / 2, H - 14);
      ctx.textAlign = "left";
    }

    let near = 99;
    for (const g of v.ghosts){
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

    const msg = v.msg ? t(v.msg, v.msgArgs) : "";
    let txt = v.state === "ready"
      ? (net && net.dead ? msg : t("start.prompt"))
      : msg;
    // a watcher has no seat: hero is the view's fallback, never "my" death
    if (down && !(net && net.watch)) txt = v.deathText || t("death.banner");
    let sub = v.state !== "ready" ? t("banner.newGame") : "";
    const cq = v.conquest;
    if (cq){
      if (v.state === "cool"){ txt = t("attempt.retryIn", { s: cq.secsLeft }); sub = ""; }
      else if (v.state === "win" && cq.conquered){
        txt = t("conquest.won");          // mine: a moment only, the loop owns it (loop-win.js)
        sub = t(cq.ownerSeat === v.me ? "banner.command" : "banner.menu");
      } else if (v.state === "ready" && cq.attempt > 1){
        txt = t("attempt.n", { n: cq.attempt }); sub = t("start.prompt");
      }
    }
    if (el.dataset) el.dataset.msg = txt || "";      // what the banner shows (gates)
    if (txt)
      banner(W, H, txt, sub, v.state === "win" ? T.hud.win
        : (down || v.state === "over" || v.state === "cool") ? T.hud.lose : T.hud.text);

    // 5. the minimap, over everything (not while the whole maze shows)
    if (cam.minimap) drawMinimap(v, px, py);
  }

  // The camera's mapping between a View's world (cells) and the surface's
  // pixels, the same as frame() draws with: cells -> surface pixels, for
  // app-hooks.js screenOf. last.at: the hero frame() last drew around (the
  // smoothed, drawn spot); last.fit: that frame's fit (fixed-north).
  const last = { at: null, fit: null };
  function toScreen(v, wx, wy){
    return MODES[mode].toScreen(v, wx, wy, last, el ? el.width : null, el ? el.height : null);
  }

  return { mount, frame, dispose, toScreen, setCamera, camera };
}

export { createCanvas2D, frightFor };
