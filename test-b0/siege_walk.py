# test-b0/siege_walk.py — the siege gate's walks and canvas probes (split
# from test-siege.py, final review M10): WALK/ROUTE/STOP, where B and A wait
# (PARK, PARK_A), the shield blink (BLINK), the towers' pixels (TPIX) and
# their checks. Not a gate itself.
from siege_lib import check, near, SEAT_COL, NEUTRAL, CORE

# walk my hero (this tab's seat) along shortest routes to the nearest goal
# cell: "ghost" (any live ghost), "tower" (a tower whose flag is not mine),
# "tower:i" (tower i) or "cell:x,y" (one cell). Through the turn buttons' path (loop.tap) on the
# relay, by the core's rules: a hero turns only on a cell centre, to h.want
# when that side is open, and keeps h.want until such a centre; BACK
# reverses at once. And by the page's tap rule (loop.js turn): two taps of
# one side within DBL_MS (350 sim ms) are a double tap = BACK. So, from a
# distance field to the goals (other live heroes block, heroBlocks; with no
# route around them, the plain field), the walk arms h.want for the next
# turn as early as the core's rule keeps the hero on a shortest route: a
# side t is armed when, going straight from the next centre, the first
# centre with t open is one where t is a shortest step (and every straight
# step before it is). A tap the relay applies some ticks later then still
# lands before the turn. A goal behind is a deliberate double tap (BACK);
# two single taps of one side are never closer than 450 sim ms; a tap in
# flight is waited for until h.want moves (1 s at most). __WALK_STOP ends it.
WALK = """(goalKind) => { const D = [[0,-1],[1,0],[0,1],[-1,0]];
  window.__WALK_STOP = false;
  const W = { t: -1e9, s: 0, want: -1 };      // the last tap: sim ms, side, h.want then
  const tap = (l, w, h, sd) => { l.tap(sd); W.s = sd; W.t = w.simMs; W.want = h.want; };
  const step = () => { const a = window.__PAC_APP, l = a.loop(), w = l && l.world();
    if (window.__WALK_STOP) return;
    if (!w || !l.opened()){ requestAnimationFrame(step); return; }
    const me = a.seat(), h = w.heroes[me];
    if (!h || !h.alive){ requestAnimationFrame(step); return; }
    const S = w.SCALE, C = w.COLS, R = w.ROWS, fx = h.x / S, fy = h.y / S;
    const atC = h.x % S === 0 && h.y % S === 0, hd = D[h.h];
    // the next centre: here, or the one ahead (where the core decides next)
    const sx = atC ? fx : hd[0] > 0 ? Math.ceil(fx) : hd[0] < 0 ? Math.floor(fx) : Math.round(fx);
    const sy = atC ? fy : hd[1] > 0 ? Math.ceil(fy) : hd[1] < 0 ? Math.floor(fy) : Math.round(fy);
    let goals;
    if (goalKind === "ghost") goals = w.ghosts.filter(g => !g.eaten).map(g => [Math.round(g.x / S), Math.round(g.y / S)]);
    else if (goalKind.indexOf("cell:") === 0) goals = [goalKind.slice(5).split(",").map(Number)];
    else { const s = w.layerState.siege, only = goalKind.indexOf("tower:") === 0 ? +goalKind.slice(6) : -1;
      goals = w.layerState.towers.list.map((t, i) => [t.key, i])
        .filter(([k, i]) => only >= 0 ? i === only : s.flags[i] !== me)
        .map(([k]) => [(k / 1000) | 0, k % 1000]); }
    const ok = (x, y) => x >= 0 && y >= 0 && x < C && y < R && w.cell(x, y);
    const field = (block) => { const dist = new Int32Array(C * R).fill(-1), q = [];
      if (block) w.heroes.forEach((o, i) => { if (i === me || !o.alive) return;
        for (const ox of [Math.floor(o.x / S), Math.ceil(o.x / S)]) for (const oy of [Math.floor(o.y / S), Math.ceil(o.y / S)])
          if (ok(ox, oy) && !(ox === sx && oy === sy)) dist[oy * C + ox] = -2; });
      for (const [x, y] of goals) if (ok(x, y)){ dist[y * C + x] = 0; q.push(x, y); }
      for (let i = 0; i < q.length; i += 2) for (let d = 0; d < 4; d++){
        const nx = q[i] + D[d][0], ny = q[i + 1] + D[d][1];
        if (!ok(nx, ny) || dist[ny * C + nx] !== -1) continue;
        dist[ny * C + nx] = dist[q[i + 1] * C + q[i]] + 1; q.push(nx, ny); }
      return dist; };
    let dist = field(true);
    if (dist[sy * C + sx] < 0) dist = field(false);
    const at = (x, y) => ok(x, y) ? dist[y * C + x] : -1;
    const d0 = at(sx, sy);
    if (d0 > 0){
      const back = (h.h + 2) % 4, gap = w.simMs - W.t;
      const busy = W.want === h.want && gap < 1000;
      const best = (x, y, d) => { const v = at(x + D[d][0], y + D[d][1]); return v >= 0 && v === at(x, y) - 1; };
      // armed with side t: straight on from the next centre until the first
      // centre with t open; t must be a shortest step there, and so must
      // every straight step before it
      const armed = (t) => { let x = sx, y = sy;
        for (let n = 0; n < 400; n++){
          if (ok(x + D[t][0], y + D[t][1])) return best(x, y, t);
          if (!best(x, y, h.h)) return false;
          x += hd[0]; y += hd[1]; }
        return false; };
      let want = -1;
      if (atC && !h.moving){ for (let d = 0; d < 4 && want < 0; d++) if (best(sx, sy, d)) want = d; }
      else {
        for (const t of [(h.h + 1) % 4, (h.h + 3) % 4]) if (want < 0 && armed(t)) want = t;
        if (want < 0 && best(sx, sy, h.h)) want = h.h;
        if (want < 0 && !atC) want = back;              // the goal is behind
      }
      const rel = want < 0 ? 0 : (want - h.want + 4) % 4;
      if (rel && !busy){
        if (want === back){ if (gap >= 450){ l.tap(1); tap(l, w, h, 1); } }   // a double tap = BACK
        else { const sd = rel === 3 ? -1 : 1;
          if (sd !== W.s || gap >= 450) tap(l, w, h, sd); } } }
    requestAnimationFrame(step); };
  requestAnimationFrame(step); return true; }"""
# my hero's route to tower i: its length in cells (the maze only) and the
# hero's cell time now (w.ct, ms per cell)
ROUTE = """(ti) => { const a = window.__PAC_APP, w = a.world(), S = w.SCALE, C = w.COLS, R = w.ROWS;
  const h = w.heroes[a.seat()], k = w.layerState.towers.list[ti].key, gx = (k / 1000) | 0, gy = k % 1000;
  const D = [[0,-1],[1,0],[0,1],[-1,0]], dist = new Int32Array(C * R).fill(-1), q = [gx, gy];
  dist[gy * C + gx] = 0;
  for (let i = 0; i < q.length; i += 2) for (const [dx, dy] of D){ const nx = q[i] + dx, ny = q[i + 1] + dy;
    if (nx < 0 || ny < 0 || nx >= C || ny >= R || !w.cell(nx, ny) || dist[ny * C + nx] !== -1) continue;
    dist[ny * C + nx] = dist[q[i + 1] * C + q[i]] + 1; q.push(nx, ny); }
  return { cells: dist[Math.round(h.y / S) * C + Math.round(h.x / S)], ct: w.ct }; }"""
STOP = "() => { window.__WALK_STOP = true; return true; }"
# where B waits (weave: on the bottom row, near the column under P (25,46));
# PARKED: my hero stands there, still. Setup, world-map Task 12: the square
# form weave-50x70-portals has its S portal on (25,69), the old waiting
# cell, and no hero stands in a portal (it would leave the maze), so B waits
# on the bottom row's (21,69): (21,68) is open above it, the border below
PARK = (21, 69)
# Setup, world-map Task 12: the owner A, left idle after DEFEND, runs from
# P (25,46) straight up column 25; on weave it stood at the top border, on
# weave-50x70-portals (25,0) is the N portal and A would leave its maze. So
# A waits on the top row's (21,0) instead: (21,1) open below, the border above
PARK_A = (21, 0)
PARKED = """() => { const a = window.__PAC_APP, w = a.world(), h = w && w.heroes[a.seat()], S = w && w.SCALE;
  return !!h && h.alive && !h.moving && h.x === %d * S && h.y === %d * S; }""" % PARK

# the shield blink on my own hero, read off the canvas right after each
# frame (this rAF runs after the loop's): the mean luminance of a 5x5 patch
# of the hero's body (below its centre: the mouth opens up) and the
# renderer's rule for that view (shielded and (simMs >> 6) & 1)
BLINK = """() => { if (window.__BL) return true; const B = window.__BL = [];
  const f = () => { const a = window.__PAC_APP, l = a.loop(), v = l && l.view();
    const cv = document.getElementById('cv');
    if (v && v.siege && v.heroes[v.me] && v.heroes[v.me].alive && v.net){
      const AX = cv.width / 2, AY = cv.height - 140;
      const d = cv.getContext('2d').getImageData(Math.round(AX) - 2, Math.round(AY) + 6, 5, 5).data;
      let lum = 0; for (let i = 0; i < d.length; i += 4) lum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const sh = v.tick < v.siege.shield[v.me];
      B.push({ t: v.tick, ms: v.simMs, sh, dim: sh && ((v.simMs >> 6) & 1) === 1, lum: lum / 25,
               pow: v.heroes[v.me].pow > 0 });
    }
    if (B.length < 900) requestAnimationFrame(f); };
  requestAnimationFrame(f); return true; }"""

# every tower on this tab's canvas, read right after a frame: the centre
# pixel (the energizer's core), 16 points of the ring (radius 13.5 world px)
# and the pennant's centroid (+13.3, -21.5 world px), in canvas px through
# the renderer's own mapping (screenOf); `near` = an actor within 1.6 cells
TPIX = """() => new Promise(res => requestAnimationFrame(() => {
  const a = window.__PAC_APP, l = a.loop(), v = l && l.view(), cv = document.getElementById('cv');
  if (!v || !v.siege) return res(null);
  const ctx = cv.getContext('2d'), r = cv.getBoundingClientRect(), S = 34;
  const toC = (x, y) => { const p = a.screenOf(x, y);
    return p && [(p[0] - r.left) * cv.width / r.width, (p[1] - r.top) * cv.height / r.height]; };
  const px = p => { const d = ctx.getImageData(Math.round(p[0]), Math.round(p[1]), 1, 1).data; return [d[0], d[1], d[2]]; };
  const out = [];
  v.siege.towers.forEach((t, i) => {
    const c = toC(t.x, t.y);
    if (!c || c[0] < 40 || c[1] < 150 || c[0] > cv.width - 40 || c[1] > cv.height - 40) return;   // the top band: minimap + HUD lines
    const nr = (o) => Math.hypot(o.x - t.x, o.y - t.y) < 1.6;
    const ring = [];
    for (let k = 0; k < 16; k++){ const an = k * Math.PI / 8;
      ring.push(px(toC(t.x + 13.5 / S * Math.cos(an), t.y + 13.5 / S * Math.sin(an)))); }
    out.push({ i, x: t.x, y: t.y, holder: t.holder, ready: t.ready,
               near: v.heroes.some(h => h.alive && nr(h)) || v.ghosts.some(nr),
               centre: px(c), ring, pen: px(toC(t.x + 19.27 / S, t.y - 31.45 / S)), cpx: c });
  });
  res({ me: v.me, tick: v.tick, towers: out });
}))"""

DIAG = """() => { const w = window.__PAC_APP.world(), S = w.SCALE, me = window.__PAC_APP.seat(), h = w.heroes[me];
  return { me: [h.x / S, h.y / S, h.dir, h.want, h.moving, h.pow],
           others: w.heroes.map(o => [o.x / S, o.y / S, o.alive]), ghosts: w.ghosts.map(g => [g.x / S, g.y / S, g.eaten, g.mode, g.fright]) }; }"""

def ring_hits(t, col):
    return sum(1 for p in t["ring"] if near(p, col))

def tower_checks(tag, pix, expect_holder=None):
    """Checks every uncovered tower on the canvas against view.siege:
    the ring in the holder's colour (grey if none), the pennant only on a
    held tower, the energizer core only on a ready one. Returns the towers
    it judged."""
    judged = [t for t in (pix or {}).get("towers", []) if not t["near"]]
    for t in judged:
        col = SEAT_COL[t["holder"] % 8] if t["holder"] >= 0 else NEUTRAL
        rh = ring_hits(t, col)
        check(rh >= 8, "%s tower %d (holder %d): ring in %s (%d/16 points)" % (tag, t["i"], t["holder"], col, rh), t)
        pen = near(t["pen"], col, 110)
        if t["holder"] >= 0:
            check(pen, "%s tower %d: the pennant in the holder's colour %s" % (tag, t["i"], col), t["pen"])
        else:
            check(not any(near(t["pen"], c, 110) for c in SEAT_COL),
                  "%s tower %d: no pennant on a neutral tower" % (tag, t["i"]), t["pen"])
        core = near(t["centre"], CORE, 120)
        check(core == t["ready"], "%s tower %d: the energizer drawn iff ready (ready=%s, centre %s)"
              % (tag, t["i"], t["ready"], t["centre"]), t)
    return judged
