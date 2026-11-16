# test-b0/test-ghost-types.py — ghost types Task 5: the owner's panel picks
# the ghost types and the canvas hides a lurking AMBUSH ghost from the
# attacker, on a real relay with two tabs (owner A, attacker B), each in its
# own browser context. Modelled on test-b0-owned.py and test-siege.py.
#   G1  A takes its maze (MY MAZE, the injected conquest win, COMMAND):
#       owned, the panel opens with the four type buttons (GUARD is on).
#   G2  A walks until ghost 1 is on its canvas; the real panel: a click on
#       ghost 1, AMBUSH, a click on a free cell near it (the home), APPLY
#       -> ghost 1 carries {kind:"ghost.ambush", home}. A's canvas draws it
#       faded while it lurks (dataset.ghosts "1~"; the View: lurk, not
#       hidden).
#   G3  B ATTACKs from the lobby and walks toward ghost 1. While ghost 1
#       lurks (B's own world: w.ghostLurks) B's View marks it hidden and B's
#       canvas never draws it (no "1" / "1~" in dataset.ghosts, every frame);
#       when it springs B's canvas draws it ("1"). Only frames with ghost 1
#       inside B's canvas rect count (at least 10 of them), so the check is
#       never vacuous. (A first follows ghost 1 to see it faded, then roams
#       between two cells far from the home: the ghosts freeze while no hero
#       moves. B stands off 5 steps from ghost 1, inside AMBUSH_SENSE and
#       outside AMBUSH_RANGE, so it creeps to B unseen and springs; if not,
#       B walks into it. A caught B ends the try; up to 4 tries.)
#   G4  A's panel: ghost 0, HUNT, APPLY -> ghost 0 carries ghost.hunt on A
#       and on B while B still plays (a caught B has left: A only).
#   G5  A's panel PATROL: clicks on 7 free cells keep 6 route points, CLEAR
#       ROUTE empties them, 3 clicks + APPLY -> ghost 0 carries ghost.route
#       with those 3 points on A and B.
#   G6  no page errors.
# Own relay on a free port (PAC_GT_PORT pins it), killed by its PID.
# Run (cwd = the repo):
#   PAC_PAGE=index.html <venv>/python -I _v9-work/pw.py test-b0/test-ghost-types.py
import json, os, socket, subprocess, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.environ.get("PAC_PAGE", "index.html")

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]; s.close()
    return p

PORT = int(os.environ.get("PAC_GT_PORT") or free_port())
BASE = "http://127.0.0.1:%d/%s" % (PORT, PAGE)
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

fails = []
def check(ok, what, info=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else "  · " + str(info)[:700]))
    if not ok: fails.append(what)
    return ok

def note(s): print("     " + s)

def wait(fn, secs, step=0.1):
    t0 = time.time()
    while time.time() - t0 < secs:
        try:
            v = fn()
            if v: return v
        except Exception:
            pass
        time.sleep(step)
    return None

ST = """() => { const a = window.__PAC_APP, w = a && a.world(), n = a && a.net();
  if (!w) return null;
  return { tick: w.tick, state: w.state, mode: w.mode, conquered: !!w.conquered,
           heroes: w.heroes.length, alive: w.heroes.map(h => h.alive), owner: w.ownerSeat,
           seat: a.seat(), opened: !!(a.loop() && a.loop().opened()),
           tpls: (w.tpl || []).map(t => t ? JSON.parse(JSON.stringify(t)) : null),
           lurk: w.ghosts.map(g => w.ghostLurks(g)),
           net: n ? { owned: n.owned, dead: n.dead, seat: n.seat, watch: n.watch } : null }; }"""

WIN = """() => { const w = window.__PAC_APP.world(); w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  return true; }"""

LOBBY = "() => window.__PAC_APP.lobby.isOpen()"
SG = "() => window.__PAC_APP.siege()"
PANEL = """() => { const p = document.getElementById('cmdPanel'); return p ? Object.assign({}, p.dataset,
  { types: [...p.querySelectorAll('button[data-type]')].map(b => [b.dataset.type, b.textContent, b.className]),
    hint: p.querySelector('.cmdp-h').textContent }) : null; }"""

# ghost i's client point when it is on the canvas (a margin in), else null
GHOST_AT = """(i) => { const a = window.__PAC_APP, v = a.loop() && a.loop().view();
  if (!v) return null; const g = v.ghosts[i]; if (!g || g.eaten) return null;
  const r = document.getElementById('cv').getBoundingClientRect(), M = 40;
  const p = a.screenOf(g.x, g.y);
  return p && p[0] > r.left + M && p[0] < r.right - M && p[1] > r.top + 150 && p[1] < r.bottom - M
    ? [p[0], p[1], g.x, g.y] : null; }"""

# n free cells on the canvas: open and reachable, more than 2 cells from
# every ghost and more than hfar (default 1.5) from every live hero (a click
# there picks no ghost; a home far from the owner keeps B off A's hero), nearest
# first by path from (fx, fy), consecutive ones apart; [x, y, cx, cy] each
FREE = """([fx, fy, n, hfar]) => { const a = window.__PAC_APP, w = a.world(), S = w.SCALE, C = w.COLS, R = w.ROWS;
  const r = document.getElementById('cv').getBoundingClientRect(), M = 40;
  const D = [[0,-1],[1,0],[0,1],[-1,0]], seen = new Set([fy * C + fx]), q = [[fx, fy]], out = [];
  const far = (x, y) => w.ghosts.every(g => Math.hypot(g.x / S - x, g.y / S - y) > 2.2) &&
    w.heroes.every(h => !h.alive || Math.hypot(h.x / S - x, h.y / S - y) > (hfar || 1.5));
  for (let i = 0; i < q.length && out.length < n; i++){ const [x, y] = q[i];
    const p = a.screenOf(x, y);
    if (w.reach.has(y * C + x) && far(x, y) && p && p[0] > r.left + M && p[0] < r.right - M &&
        p[1] > r.top + 150 && p[1] < r.bottom - M &&
        out.every(o => Math.abs(o[0] - x) + Math.abs(o[1] - y) >= 2)) out.push([x, y, p[0], p[1]]);
    for (const [dx, dy] of D){ const nx = x + dx, ny = y + dy, k = ny * C + nx;
      if (nx < 0 || ny < 0 || nx >= C || ny >= R || seen.has(k) || !w.cell(nx, ny)) continue;
      seen.add(k); q.push([nx, ny]); } }
  return out; }"""

# walk my hero (this tab's seat) along shortest routes to goal cells:
# "ghost:i" (ghost i's cell) or "cell:x,y" — through the turn buttons' path
# (loop.tap) on the relay, as test-siege.py's WALK does (arm the turn at the
# next centre, a double tap = BACK, never two taps of one side within 450
# sim ms). __WALK_STOP ends it.
WALK = """(goalArg) => { const D = [[0,-1],[1,0],[0,1],[-1,0]];
  window.__WALK_STOP = false;
  // one walker per tab: a newer WALK ends the older one
  const gen = window.__WALK_GEN = (window.__WALK_GEN || 0) + 1;
  // a list of goals = roam: on reaching one, head for the next (round)
  const list = Array.isArray(goalArg) ? goalArg : [goalArg];
  let gi = 0;
  const W = { t: -1e9, s: 0, want: -1, px: 0, py: 0, pt: 0 };
  const tap = (l, w, h, sd) => { l.tap(sd); W.s = sd; W.t = w.simMs; W.want = h.want; };
  const step = () => { const a = window.__PAC_APP, l = a.loop(), w = l && l.world();
    if (window.__WALK_STOP || gen !== window.__WALK_GEN) return;
    if (!w || !l.opened()){ requestAnimationFrame(step); return; }
    const me = a.seat(), h = w.heroes[me];
    if (!h || !h.alive){ requestAnimationFrame(step); return; }
    const S = w.SCALE, C = w.COLS, R = w.ROWS, fx = h.x / S, fy = h.y / S;
    const atC = h.x % S === 0 && h.y % S === 0, hd = D[h.h];
    const sx = atC ? fx : hd[0] > 0 ? Math.ceil(fx) : hd[0] < 0 ? Math.floor(fx) : Math.round(fx);
    const sy = atC ? fy : hd[1] > 0 ? Math.ceil(fy) : hd[1] < 0 ? Math.floor(fy) : Math.round(fy);
    let goals;
    const goalKind = list[gi];
    if (goalKind.indexOf("ghost:") === 0){ const g = w.ghosts[+goalKind.slice(6)];
      goals = [[Math.round(g.x / S), Math.round(g.y / S)]]; }
    else goals = [goalKind.slice(5).split(",").map(Number)];
    const ok = (x, y) => x >= 0 && y >= 0 && x < C && y < R && w.cell(x, y);
    // the other live heroes block (as test-siege.py's WALK): route around them
    const field = (block) => { const dist = new Int32Array(C * R).fill(-1), q = [];
      if (block) w.heroes.forEach((o, i) => { if (i === me || !o.alive) return;
        for (const ox of [Math.floor(o.x / S), Math.ceil(o.x / S)]) for (const oy of [Math.floor(o.y / S), Math.ceil(o.y / S)])
          if (ok(ox, oy) && !(ox === sx && oy === sy)) dist[oy * C + ox] = -2; });
      for (const [x, y] of goals) if (ok(x, y) && dist[y * C + x] !== -2){ dist[y * C + x] = 0; q.push(x, y); }
      for (let i = 0; i < q.length; i += 2) for (let d = 0; d < 4; d++){
        const nx = q[i] + D[d][0], ny = q[i + 1] + D[d][1];
        if (!ok(nx, ny) || dist[ny * C + nx] !== -1) continue;
        dist[ny * C + nx] = dist[q[i + 1] * C + q[i]] + 1; q.push(nx, ny); }
      return dist; };
    let dist = field(true);
    if (dist[sy * C + sx] < 0) dist = field(false);
    const at = (x, y) => ok(x, y) ? dist[y * C + x] : -1;
    let d0 = at(sx, sy);
    if (d0 === 0 && list.length > 1){ gi = (gi + 1) % list.length; requestAnimationFrame(step); return; }
    // stuck (no move for 1.5 s of sim time with the goal not reached): BACK
    if (h.x !== W.px || h.y !== W.py){ W.px = h.x; W.py = h.y; W.pt = w.simMs; }
    if (d0 !== 0 && w.simMs - W.pt > 1500 && w.simMs - W.t >= 450){
      l.tap(1); tap(l, w, h, 1); W.pt = w.simMs; requestAnimationFrame(step); return; }
    if (d0 > 0){
      const back = (h.h + 2) % 4, gap = w.simMs - W.t;
      const busy = W.want === h.want && gap < 1000;
      const best = (x, y, d) => { const v = at(x + D[d][0], y + D[d][1]); return v >= 0 && v === at(x, y) - 1; };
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
        if (want < 0 && !atC) want = back;
      }
      const rel = want < 0 ? 0 : (want - h.want + 4) % 4;
      if (rel && !busy){
        if (want === back){ if (gap >= 450){ l.tap(1); tap(l, w, h, 1); } }
        else { const sd = rel === 3 ? -1 : 1;
          if (sd !== W.s || gap >= 450) tap(l, w, h, sd); } } }
    requestAnimationFrame(step); };
  requestAnimationFrame(step); return true; }"""
STOP = "() => { window.__WALK_STOP = true; return true; }"
# the cell k steps from ghost 1 on the shortest path from my hero to it
# (this tab's world), or null
STANDOFF = """(k) => { const a = window.__PAC_APP, w = a.world(), S = w.SCALE, C = w.COLS, R = w.ROWS;
  const g = w.ghosts[1], h = w.heroes[a.seat()];
  const gx = Math.round(g.x / S), gy = Math.round(g.y / S);
  const D = [[0,-1],[1,0],[0,1],[-1,0]], dist = new Map([[gy * C + gx, 0]]), q = [[gx, gy]];
  for (let i = 0; i < q.length; i++){ const [x, y] = q[i], d = dist.get(y * C + x);
    for (const [dx, dy] of D){ const nx = x + dx, ny = y + dy, kk = ny * C + nx;
      if (nx < 0 || ny < 0 || nx >= C || ny >= R || dist.has(kk) || !w.cell(nx, ny)) continue;
      dist.set(kk, d + 1); q.push([nx, ny]); } }
  let x = Math.round(h.x / S), y = Math.round(h.y / S), d = dist.get(y * C + x);
  if (d === undefined) return null;
  while (d > k){ let moved = false;
    for (const [dx, dy] of D){ const v = dist.get((y + dy) * C + x + dx);
      if (v === d - 1 && w.cell(x + dx, y + dy)){ x += dx; y += dy; d = v; moved = true; break; } }
    if (!moved) return null; }
  return [x, y]; }"""
HERE_AT = """() => { const a = window.__PAC_APP, w = a.world(), h = w.heroes[a.seat()];
  return [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)]; }"""
# a reachable cell about 14 steps (BFS) from (hx, hy) and, given (ax, ay),
# at least 12 cells from it; null if none
AWAY = """([hx, hy, ax, ay]) => { const w = window.__PAC_APP.world(), C = w.COLS, R = w.ROWS;
  const D = [[0,-1],[1,0],[0,1],[-1,0]], dist = new Map([[hy * C + hx, 0]]), q = [[hx, hy]];
  let best = null;
  for (let i = 0; i < q.length; i++){ const [x, y] = q[i], d = dist.get(y * C + x);
    if (d >= 14 && w.reach.has(y * C + x) &&
        (ax === undefined || Math.abs(x - ax) + Math.abs(y - ay) >= 12)) { best = [x, y]; break; }
    for (const [dx, dy] of D){ const nx = x + dx, ny = y + dy, k = ny * C + nx;
      if (nx < 0 || ny < 0 || nx >= C || ny >= R || dist.has(k) || !w.cell(nx, ny)) continue;
      dist.set(k, d + 1); q.push([nx, ny]); } }
  return best; }"""

# every frame, right after the loop's (a later rAF): ghost 1's lurk in this
# tab's world, whether it is on the canvas, the View's hidden flag and what
# the canvas drew
# (dataset.ghosts); __GREC_STOP ends it
GREC = """() => { const R = window.__GREC = []; window.__GREC_STOP = false;
  const on = (w, g) => { const r = document.getElementById('cv').getBoundingClientRect(),
    p = window.__PAC_APP.screenOf(g.x / w.SCALE, g.y / w.SCALE);
    return !!p && p[0] > r.left + 20 && p[0] < r.right - 20 && p[1] > r.top + 20 && p[1] < r.bottom - 20; };
  const f = () => { if (window.__GREC_STOP) return;
    const a = window.__PAC_APP, l = a.loop(), w = l && l.world();
    if (w && l.opened() && w.mode === "owned" && w.ghosts[1]){ const v = l.view();
      R.push({ t: w.tick, lurk: w.ghostLurks(w.ghosts[1]), hidden: !!(v && v.ghosts[1].hidden),
               vlurk: !!(v && v.ghosts[1].lurk), me: a.seat(), on: on(w, w.ghosts[1]),
               alive: w.heroes.map(h => h.alive), hc: w.heroes.map(h => [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)]),
               gc: w.ghosts.map(g => [Math.round(g.x / w.SCALE), Math.round(g.y / w.SCALE)]),
               drawn: (document.getElementById('cv').dataset.ghosts || '').split(',') }); }
    if (R.length > 20000) R.splice(0, 10000);
    requestAnimationFrame(f); };
  requestAnimationFrame(f); return true; }"""
GGET = "() => window.__GREC"

def lobby_row(page, code):
    return page.evaluate("""(code) => { const b = document.querySelector('#menu button[data-code="' + code + '"]');
      const row = b && b.closest('.row');
      return row ? { text: row.innerText, acts: [...row.querySelectorAll('button')].map(x => [x.dataset.x, x.innerText]) } : null; }""", code)

def tab(b, nick):
    ctx = b.new_context(viewport={"width": 900, "height": 820}); ctx.add_init_script(VIS)
    p = ctx.new_page()
    p.__errs = []
    p.on("pageerror", lambda e: p.__errs.append(str(e)))
    p.goto(BASE)
    p.wait_for_selector("#lobbyNick", timeout=8000)
    p.fill("#lobbyNick", nick)
    return ctx, p

def main():
    env = dict(os.environ, PAC_PORT=str(PORT))
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    try:
        time.sleep(1.2)
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            try:
                run(b)
            finally:
                b.close()
    finally:
        try: os.kill(relay.pid, 9)
        except Exception: pass
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nGREEN: the type picker; AMBUSH hidden from the attacker until it springs, "
          "faded for the owner; HUNT and PATROL through the panel")

def pick_ghost(P, i, tag):
    """walk P's hero until ghost i is on its canvas, then click it in the
    panel; returns its [cx, cy, wx, wy] or None"""
    P.evaluate(WALK, "ghost:%d" % i)
    vis = wait(lambda: P.evaluate(GHOST_AT, i), 90, 0.05)
    P.evaluate(STOP)
    vis = wait(lambda: P.evaluate(GHOST_AT, i), 3, 0.05) or vis
    check(bool(vis), "%s ghost %d comes onto A's canvas" % (tag, i), vis or P.evaluate(
        "(i) => { const a = window.__PAC_APP, w = a.world(), S = w.SCALE, h = w.heroes[a.seat()], g = w.ghosts[i];"
        " return {hero: [h.x / S, h.y / S, h.alive, h.h, h.want], ghost: [g.x / S, g.y / S], tick: w.tick}; }", i))
    if not vis: return None
    P.mouse.click(vis[0], vis[1])
    sel = wait(lambda: (lambda d: d if d == str(i) else None)(P.evaluate(PANEL)["ghost"]), 3)
    if not sel:     # it moved: once more where it is now
        v2 = P.evaluate(GHOST_AT, i)
        if v2: P.mouse.click(v2[0], v2[1]); vis = v2
        sel = wait(lambda: (lambda d: d if d == str(i) else None)(P.evaluate(PANEL)["ghost"]), 3)
    check(sel == str(i), "%s a click on ghost %d selects it in the panel" % (tag, i), P.evaluate(PANEL))
    return vis if sel else None

def b_tpl(B, kind):
    """ghost 0's template on B's world once it is `kind`; "gone" when B no
    longer plays the maze (its hero was caught: the auto-exit)"""
    def f():
        x = B.evaluate(ST)
        if not x or x["mode"] != "owned": return "gone"
        t = x["tpls"][0]
        return t if t and t["kind"] == kind else None
    return wait(f, 5)

def run(b):
    cA, A = tab(b, "alpha")
    cB, B = tab(b, "bravo")
    st = lambda p: p.evaluate(ST)

    # ---------------- G1: A takes its maze, COMMAND ----------------
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["mode"] == "conquest"
                      and x["net"] and x["opened"] else None)(st(A)), 10)
    check(bool(s), "G1a MY MAZE plays conquest on the relay", st(A))
    if not s: return
    time.sleep(0.5)
    A.evaluate(WIN)
    btn = wait(lambda: A.is_visible("#cmdBtn") and A.inner_text("#cmdBtn") == "COMMAND", 8)
    check(bool(btn), "G1b the win screen shows COMMAND", st(A))
    if not btn: return
    wait(lambda: A.evaluate("() => window.__PAC_APP.net().owned"), 5)
    owned_now = lambda: (lambda x: x if x["mode"] == "owned" and x["state"] == "play" else None)(st(A))
    A.click("#cmdBtn")
    s = wait(owned_now, 6)
    if not s:       # the first click came before the relay's own answer: once more
        note("COMMAND once more: " + str(st(A))[:200])
        A.click("#cmdBtn")
        s = wait(owned_now, 6)
    check(bool(s) and bool(wait(lambda: A.is_visible("#cmdPanel"), 3)),
          "G1c COMMAND -> owned, the panel opens", st(A))
    if not s: return
    pn = A.evaluate(PANEL)
    check(pn["types"] == [["guard", "GUARD", "on"], ["patrol", "PATROL", ""],
                          ["hunt", "HUNT", ""], ["ambush", "AMBUSH", ""]] and pn["type"] == "guard",
          "G1d four type buttons, GUARD picked", pn)
    code = A.evaluate(SG)["home"]

    # ---------------- G2: AMBUSH on ghost 1 ----------------
    vis = pick_ghost(A, 1, "G2a")
    if not vis: return
    A.click("#cmdPanel button[data-type='ambush']")
    pn = A.evaluate(PANEL)
    check(pn["type"] == "ambush" and pn["hint"] == "tap the hiding cell"
          and not A.is_visible("#cmdPanel button[data-x='passive']"),
          "G2b AMBUSH: its hint, no passive/aggressive", pn)
    g = A.evaluate("() => { const w = window.__PAC_APP.world(), g = w.ghosts[1];"
                   " return [Math.round(g.x / w.SCALE), Math.round(g.y / w.SCALE)]; }")
    cells = A.evaluate(FREE, [g[0], g[1], 1, 5])
    check(bool(cells), "G2c a free cell near ghost 1 on A's canvas", cells)
    if not cells: return
    home = cells[0][:2]
    A.mouse.click(cells[0][2], cells[0][3])
    hd = wait(lambda: A.evaluate(PANEL)["home"], 3)
    check(hd == "%d,%d" % tuple(home), "G2d a click on the cell sets the home", (hd, home))
    A.evaluate(GREC)
    A.click("#cmdPanel button[data-x='apply']")
    t = wait(lambda: (lambda x: x["tpls"][1] if x["tpls"][1] else None)(st(A)), 5)
    check(bool(t) and t["kind"] == "ghost.ambush" and t["home"] == home,
          "G2e APPLY: ghost 1 carries the ambush with that home", t)
    if not t: return
    # A follows ghost 1 (the owner is no intruder: it stays lurking) so it
    # is on A's canvas, then A walks well away from the home (B must not
    # meet A's hero on its way there)
    A.evaluate(WALK, "ghost:1")
    wait(lambda: len([r for r in A.evaluate(GGET) if r["lurk"] and r["on"]]) >= 40, 25, 0.2)
    A.evaluate(STOP)
    ra = A.evaluate(GGET)
    away = A.evaluate(AWAY, home)
    if away:
        A.evaluate(WALK, "cell:%d,%d" % tuple(away))
        wait(lambda: (lambda x: abs(x[0] - away[0]) + abs(x[1] - away[1]) <= 1)(A.evaluate(HERE_AT)), 20, 0.2)
        # then A roams there, between `away` and a cell ~14 steps further:
        # the ghosts freeze while no hero moves (the core's rule), and B
        # standing off must not freeze the lurker
        away2 = A.evaluate(AWAY, list(away) + list(home))
        A.evaluate(WALK, ["cell:%d,%d" % tuple(away)] + (["cell:%d,%d" % tuple(away2)] if away2 else []))
    lurkA = [r for r in ra if r["lurk"]]
    onA = [r for r in lurkA if r["on"]]
    faded = [r for r in onA if "1~" in r["drawn"]]
    check(len(lurkA) >= 20 and all(r["vlurk"] and not r["hidden"] for r in lurkA)
          and len(onA) >= 10 and len(faded) == len(onA) and not any("1" in r["drawn"] for r in lurkA),
          "G2f A's canvas draws its lurking ghost 1 faded (%d of %d on-canvas lurk frames, never plain)"
          % (len(faded), len(onA)), ra[-3:])

    # ---------------- G3: B attacks; ghost 1 hidden until it springs ----------------
    jb = "#menu button[data-x='join'][data-code='%s']" % code
    check(bool(wait(lambda: B.is_visible(jb), 8)), "G3a B's lobby offers ATTACK on A's maze",
          lobby_row(B, code))
    def attack():
        B.click(jb)
        return wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] > 0
                             and x["alive"][x["seat"]] else None)(st(B)), 10)
    s = attack()
    check(bool(s), "G3b B is in the owned maze with a live hero", st(B))
    if not s: return
    B.evaluate(GREC)
    # B walks to the home; a hero of B's caught by another ghost first ends
    # the try (the auto-exit to the lobby): B attacks again, at most 3 tries
    sprung = None
    for tries in range(4):
        # the first try heads for the home; a later one (B stuck or caught)
        # for ghost 1's own cell (B's world knows it; the canvas does not)
        # B stands off 5 steps from ghost 1 (inside AMBUSH_SENSE, outside
        # AMBUSH_RANGE): the lurker creeps to B unseen and springs at 3, so
        # B neither walks into a still-hidden ghost nor misses the strike
        so = B.evaluate(STANDOFF, 5)
        note("B try %d: stand-off cell %s (home %s)" % (tries + 1, so, home))
        B.evaluate(WALK, "cell:%d,%d" % tuple(so) if so else "cell:%d,%d" % tuple(home))
        def going():
            r = B.evaluate(GGET)
            if any((not x["lurk"]) and "1" in x["drawn"] for x in r): return "sprung"
            x = st(B)
            if not x or x["mode"] != "owned" or not x["alive"][x["seat"]]: return "gone"
            return None
        res = wait(going, 25, 0.2)
        B.evaluate(STOP)
        if res is None:     # it did not come out to B: B goes in to it
            note("B try %d: no spring at the stand-off (%s), B goes in" % (tries + 1, B.evaluate(
                "() => { const a = window.__PAC_APP, w = a.world(), S = w.SCALE, h = w.heroes[a.seat()], g = w.ghosts[1];"
                " return [[h.x / S, h.y / S], [g.x / S, g.y / S], w.tpl[1]]; }")))
            B.evaluate(WALK, "ghost:1")
            res = wait(going, 40, 0.2)
            B.evaluate(STOP)
        if res == "sprung" or any((not x["lurk"]) and "1" in x["drawn"] for x in B.evaluate(GGET)):
            sprung = True; break
        note("B try %d: %s" % (tries + 1, res))
        if res is None: continue    # B still plays: stand off and go in again
        if not wait(lambda: B.is_visible(jb), 15) or not attack(): break
    rb = B.evaluate(GGET)
    for r in rb[::max(1, len(rb)//25)] + rb[-3:]:
        note("home=%s " % (home,) + "B t=%s lurk=%s alive=%s heroes=%s ghosts=%s drawn=%s" % (r["t"], r["lurk"], r["alive"], r["hc"], r["gc"], r["drawn"]))
    lurkB = [r for r in rb if r["lurk"]]
    leak = [r for r in lurkB if "1" in r["drawn"] or "1~" in r["drawn"]]
    onB = [r for r in lurkB if r["on"]]     # off-canvas frames prove nothing
    check(len(lurkB) >= 20 and len(onB) >= 10 and not leak and all(r["hidden"] for r in lurkB),
          "G3c while ghost 1 lurks B's View hides it and B's canvas never draws it "
          "(%d frames, %d with it on B's canvas)" % (len(lurkB), len(onB)), (leak[:3], [r for r in lurkB if not r["hidden"]][:3]))
    seen = [r for r in rb if not r["lurk"] and "1" in r["drawn"]]
    # the strike is proven by the canvas itself (a drawn, non-lurking ghost 1);
    # the try loop's own flag can miss it when B is caught in the same beat
    check(len(seen) >= 1,
          "G3d ghost 1 springs and B's canvas draws it (%d frames)" % len(seen),
          (st(B), rb[-5:]))
    first_lurk = next((i for i, r in enumerate(rb) if r["lurk"]), -1)
    first_seen = next((i for i, r in enumerate(rb) if not r["lurk"] and "1" in r["drawn"]), -1)
    check(0 <= first_lurk < first_seen, "G3e hidden first, seen after the strike", (first_lurk, first_seen))
    for P in (A, B): P.evaluate("() => { window.__GREC_STOP = true; }")

    # ---------------- G4: HUNT on ghost 0 ----------------
    vis = pick_ghost(A, 0, "G4a")
    if vis:
        A.click("#cmdPanel button[data-type='hunt']")
        A.click("#cmdPanel button[data-x='apply']")
        tA = wait(lambda: (lambda x: x["tpls"][0] if x["tpls"][0] and x["tpls"][0]["kind"] == "ghost.hunt" else None)(st(A)), 5)
        tB = b_tpl(B, "ghost.hunt")
        check(bool(tA) and tA == {"kind": "ghost.hunt"} and tB in (tA, "gone"),
              "G4b HUNT lands on ghost 0 on A (and on B while B plays: %s)" % ("gone" if tB == "gone" else "seen"), (tA, tB))

    # ---------------- G5: PATROL through the panel ----------------
    A.click("#cmdPanel button[data-type='patrol']")
    pn = A.evaluate(PANEL)
    check(pn["type"] == "patrol" and pn["hint"] == "tap cells for the route"
          and A.is_visible("#cmdPanel button[data-x='clearRoute']")
          and A.inner_text("#cmdPanel button[data-x='clearRoute']") == "CLEAR ROUTE",
          "G5a PATROL: its hint and CLEAR ROUTE", pn)
    h = A.evaluate("() => { const w = window.__PAC_APP.world(), h = w.heroes[0];"
                   " return [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)]; }")
    cells = A.evaluate(FREE, [h[0], h[1], 7])
    check(len(cells) == 7, "G5b 7 free cells on A's canvas", cells)
    if len(cells) == 7 and pn["ghost"] == "0":
        for c in cells: A.mouse.click(c[2], c[3])
        r = A.evaluate(PANEL)["route"]
        check(r == ";".join("%d,%d" % (c[0], c[1]) for c in cells[:6]), "G5c 7 clicks keep 6 route points", r)
        A.click("#cmdPanel button[data-x='clearRoute']")
        check(A.evaluate(PANEL)["route"] == "", "G5d CLEAR ROUTE empties it", A.evaluate(PANEL))
        cells = A.evaluate(FREE, [h[0], h[1], 3])
        for c in cells: A.mouse.click(c[2], c[3])
        A.click("#cmdPanel button[data-x='aggressive']")
        A.click("#cmdPanel button[data-x='apply']")
        want = [c[:2] for c in cells]
        tA = wait(lambda: (lambda x: x["tpls"][0] if x["tpls"][0] and x["tpls"][0]["kind"] == "ghost.route" else None)(st(A)), 5)
        tB = b_tpl(B, "ghost.route")
        check(bool(tA) and tA["route"] == want and tA["onDetect"] == "aggressive"
              and tB is not None and (tB == "gone" or tB["route"] == want),
              "G5e PATROL: 3 clicks + APPLY -> ghost 0 walks that route on A and B", (tA, tB, want))

    check(not A.__errs and not B.__errs, "G6 no page errors", (A.__errs, B.__errs))
    cA.close(); cB.close()

main()
