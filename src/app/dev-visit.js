// src/app/dev-visit.js — ?dev=visit (B0 T16): a local look at an owned maze
// with a foreign visitor, no relay. The app builds a 2-hero conquest world;
// after the owner's own (COMMAND), hero 1 is foreign and this policy (an
// input-bot policy, src/adapters/input-bot/bot.js) walks it to the nearest
// ghost that has a template: into its patrol area while far, then at the
// ghost (BFS over open cells, w.cell; other heroes block), else a wander on
// its own LCG. It emits {k:"dir", d, seat:1} — solo only.
// Once at a ghost the bot stays at it (`chase`, until that ghost is eaten,
// loses its template or the visitor dies): siege Task 15 fix round 1 — a
// red V1e run (test-b0-owned.py) showed the pick flipping with the
// patrolling ghost's Manhattan distance (<= 6: its cell, 7: the area's
// middle, two paths in opposite directions), so hero 1 rocked in place out
// of the patrol's BFS range (test-b0/dev-visit.test.mjs).
// Reads the world the bot is polled with; no DOM, no time, no Math.random.

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];      // N E S W

function createVisitPolicy(opts){
  const VISITOR = (opts && opts.seat) || 1;
  let lcg = ((opts && opts.seed) >>> 0) || 0x2545f491;
  const rnd = (n) => { lcg = (Math.imul(lcg, 1664525) + 1013904223) >>> 0; return lcg % n; };
  let wanderD = -1, wanderLeft = 0;
  let chase = -1;                    // the ghost index the bot is at, or -1

  // the first step of a BFS path from (sx, sy) to (tx, ty), or -1
  // (other heroes block a hero: their cells are walls for this path)
  function stepTo(w, sx, sy, tx, ty, busy){
    if (sx === tx && sy === ty) return -1;
    const C = w.COLS, R = w.ROWS, from = new Int8Array(C * R).fill(-1);
    for (const k of busy) from[k] = 5;
    const q = [sx, sy]; from[sy * C + sx] = 4;
    for (let i = 0; i < q.length; i += 2){
      const x = q[i], y = q[i + 1];
      for (let d = 0; d < 4; d++){
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
        if (nx < 0 || ny < 0 || nx >= C || ny >= R || !w.cell(nx, ny)) continue;
        const k = ny * C + nx;
        if (from[k] !== -1 && !(nx === tx && ny === ty && from[k] === 5)) continue;
        from[k] = d;
        if (nx === tx && ny === ty){
          // walk back to the cell next to the start: its arrival dir is the step
          let cx = nx, cy = ny;
          for (;;){
            const dd = from[cy * C + cx], px = cx - DIRS[dd][0], py = cy - DIRS[dd][1];
            if (px === sx && py === sy) return dd;
            cx = px; cy = py;
          }
        }
        q.push(nx, ny);
      }
    }
    return -1;
  }

  return function visitPolicy(w){
    if (w.mode !== "owned" || w.state !== "play"){ chase = -1; return []; }
    const h = w.heroes[VISITOR];
    if (!h || !h.alive){ chase = -1; return []; }
    const S = w.SCALE;                       // the core keeps milli-cells
    const hx = Math.round(h.x / S), hy = Math.round(h.y / S);
    let best = null, bd = Infinity, bi = -1;
    const has = (g, i) => !g.eaten && w.tpl && w.tpl[g.ci != null ? g.ci : i];
    if (chase >= 0 && !(w.ghosts[chase] && has(w.ghosts[chase], chase))) chase = -1;
    w.ghosts.forEach((g, i) => {
      if (!has(g, i) || (chase >= 0 && i !== chase)) return;
      const d = Math.abs(g.x / S - hx) + Math.abs(g.y / S - hy);
      if (d < bd){ bd = d; best = g; bi = i; }
    });
    // stopped between two centres (another hero in the way): turn back
    if (!h.moving && (h.x % S || h.y % S)) return [{ k: "dir", d: (h.h + 2) % 4, seat: VISITOR }];
    const busy = [];
    for (const o of w.heroes){
      if (o === h || !o.alive) continue;
      for (const x of [Math.floor(o.x / S), Math.ceil(o.x / S)])
        for (const y of [Math.floor(o.y / S), Math.ceil(o.y / S)])
          if (x >= 0 && y >= 0 && x < w.COLS && y < w.ROWS && !(x === hx && y === hy)) busy.push(y * w.COLS + x);
    }
    // far away: walk into the ghost's patrol area (it stays there), near: at it
    let tx = -1, ty = -1;
    if (best){
      const gx = Math.round(best.x / S), gy = Math.round(best.y / S);
      const r = w.tpl[best.ci].region;
      if (chase === bi || bd <= 6 || !Array.isArray(r)){ tx = gx; ty = gy; chase = bi; }
      else {
        const mx = (r[0] + r[2]) / 2, my = (r[1] + r[3]) / 2;
        let rd = Infinity;
        for (let y = r[1]; y <= r[3]; y++) for (let x = r[0]; x <= r[2]; x++){
          const dd = Math.abs(x - mx) + Math.abs(y - my);
          if (w.cell(x, y) && dd < rd){ rd = dd; tx = x; ty = y; }
        }
        if (tx === hx && ty === hy){ tx = gx; ty = gy; chase = bi; }
      }
    }
    let d = tx >= 0 ? stepTo(w, hx, hy, tx, ty, busy) : -1;
    if (d < 0){
      if (wanderLeft-- <= 0 || wanderD < 0){ wanderD = rnd(4); wanderLeft = 8 + rnd(24); }
      d = wanderD;
    }
    return [{ k: "dir", d, seat: VISITOR }];
  };
}

export { createVisitPolicy };
