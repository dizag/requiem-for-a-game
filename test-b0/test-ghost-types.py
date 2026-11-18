# test-b0/test-ghost-types.py — ghost types Task 5 (shortened in 5b): the
# owner's panel picks the ghost types, and each pick crosses the relay: on a
# real relay with two tabs (owner A, attacker B), each in its own browser
# context, every command the panel sends lands as the same template on A's
# and on B's world. Modelled on test-b0-owned.py and test-siege.py.
# (The AMBUSH behaviour itself — a visible commander that sets off a
# pincer — is proven without a browser by test-b0/ghost-ambush.test.mjs;
# nothing here needs a ghost to chase, catch or reach a hero.)
#   G1  A takes its maze (MY MAZE, the injected conquest win, COMMAND):
#       owned, the panel opens with the four type buttons (GUARD is on).
#   G3  B ATTACKs from the lobby (G3a the lobby offers it, G3b B is in the
#       owned maze with a live hero) and stands; it is in before the panel
#       commands, so each one reaches B live over the relay.
#   G2  A walks until ghost 1 is on its canvas; the real panel: a click on
#       ghost 1, AMBUSH (its hint), a click on a free cell near it (the
#       home), APPLY -> ghost 1 carries {kind:"ghost.ambush", home} on A's
#       world and the same entry on B's.
#   G4  A's panel: ghost 0, HUNT, APPLY -> ghost 0 carries ghost.hunt on A
#       and on B (modifier None: no mod). G4c (ghost modifiers Task 4):
#       Stealth + APPLY -> ghost 0 carries mod "stealth" on A and B; B's View
#       hides it on the minimap (see.minimap false) but not in the maze, A's
#       View shows it on both. G4d/G4e: picking ghost 1 (no modifier)
#       shows None, picking ghost 0 again shows its Stealth.
#   G5  A's panel PATROL (modifier None again: the tpl drops the mod): clicks on 7 free cells keep 6 route points, CLEAR
#       ROUTE empties them, 3 clicks + APPLY -> ghost 0 carries ghost.route
#       with those 3 points on A and B.
#   G6  no page errors.
# A click that picks a ghost is retried (it may have moved a little); what
# is asserted never changes with a retry.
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
           tags: w.ghosts.map(g => w.ghostTags(g)),
           net: n ? { owned: n.owned, dead: n.dead, seat: n.seat, watch: n.watch } : null }; }"""

WIN = """() => { const w = window.__PAC_APP.world(); w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  return true; }"""

# The win is judged when my hero reaches a cell centre (sim.js heroAtCenter).
# On the map (maps are data) the hero starts on its P cell facing a wall and
# stands still, so after WIN one turn (loop.tap, the turn buttons' path) walks
# it along its corridor to the next centre. The generated maze gave the hero a
# free corridor ahead, so the old gate needed no turn.
NUDGE = "() => { window.__PAC_APP.loop().tap(1); return true; }"


LOBBY = "() => window.__PAC_APP.lobby.isOpen()"
SG = "() => window.__PAC_APP.siege()"
PANEL = """() => { const p = document.getElementById('cmdPanel'); return p ? Object.assign({}, p.dataset,
  { types: [...p.querySelectorAll('button[data-type]')].map(b => [b.dataset.type, b.textContent, b.className]),
    mods: [...p.querySelectorAll('button[data-mod]')].map(b => [b.dataset.mod, b.textContent, b.className]),
    modLabel: p.querySelector('[data-t="cmd.mod"]') ? p.querySelector('[data-t="cmd.mod"]').textContent : null,
    hint: p.querySelector('.cmdp-h').textContent }) : null; }"""

# ghost i's `see` in this tab's View ({maze, minimap}), or null
SEE = """(i) => { const a = window.__PAC_APP, v = a.loop() && a.loop().view();
  const g = v && v.ghosts.find(x => x.ci === i); return g ? g.see : null; }"""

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
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT))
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
    print("\nGREEN: the type picker; AMBUSH (hint, home), HUNT, HUNT + Stealth "
          "(hidden on the attacker's minimap) and PATROL "
          "(route, CLEAR ROUTE) through the panel, each landing as the same "
          "template on the owner's and the attacker's world over the relay")

def pick_ghost(P, i, tag):
    """walk P's hero until ghost i is on its canvas, stop, then click it in
    the panel (the click retried where the ghost is now, up to 6 times: it
    may have moved); returns its [cx, cy, wx, wy] or None"""
    P.evaluate(WALK, "ghost:%d" % i)
    vis = wait(lambda: P.evaluate(GHOST_AT, i), 90, 0.05)
    P.evaluate(STOP)
    vis = wait(lambda: P.evaluate(GHOST_AT, i), 3, 0.05) or vis
    check(bool(vis), "%s ghost %d comes onto A's canvas" % (tag, i), vis or P.evaluate(
        "(i) => { const a = window.__PAC_APP, w = a.world(), S = w.SCALE, h = w.heroes[a.seat()], g = w.ghosts[i];"
        " return {hero: [h.x / S, h.y / S, h.alive, h.h, h.want], ghost: [g.x / S, g.y / S], tick: w.tick}; }", i))
    if not vis: return None
    sel = None
    for n in range(6):
        v = P.evaluate(GHOST_AT, i)
        if not v: break
        P.mouse.click(v[0], v[1])
        sel = wait(lambda: (lambda d: d if d == str(i) else None)(P.evaluate(PANEL)["ghost"]), 1.5)
        vis = v if sel else vis
        if sel: break
    note("%s ghost %d: %s after %d click(s)" % (tag, i, "picked" if sel else "not picked", n + 1))
    check(sel == str(i), "%s a click on ghost %d selects it in the panel" % (tag, i), P.evaluate(PANEL))
    return vis if sel else None

# ghost g's template on P's world once it is `kind` (None after 5 s; B must
# still play the maze: a B that left fails the check)
def tpl_on(P, g, kind):
    def f():
        x = P.evaluate(ST)
        if not x or x["mode"] != "owned": return None
        t = x["tpls"][g]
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
    A.evaluate(NUDGE)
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
    check(pn["modLabel"] == "Modifier" and pn["mods"] == [["none", "None", "on"], ["stealth", "Stealth", ""],
                                                         ["rush", "Rush", ""]] and pn["mod"] == "none",
          "G1e the modifier row: None / Stealth / Rush, None picked", pn)
    code = A.evaluate(SG)["home"]

    # ---------------- G3: B attacks and stands in the owned maze ----------------
    jb = "#menu button[data-x='join'][data-code='%s']" % code
    check(bool(wait(lambda: B.is_visible(jb), 8)), "G3a B's lobby offers ATTACK on A's maze",
          lobby_row(B, code))
    b_in = lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] > 0
                    and x["alive"][x["seat"]] else None)(st(B))
    B.click(jb)
    s = wait(b_in, 10)
    check(bool(s), "G3b B is in the owned maze with a live hero", st(B))
    if not s: return
    # right before each APPLY: B plays the maze, so the command reaches it
    # live over the relay. A's walks (to bring a ghost onto its canvas) move
    # the ghosts, and one may catch the standing B (the auto-exit): then B
    # attacks again first. What is checked after the APPLY never changes.
    def b_ready(tag):
        t0, n = time.time(), 0
        while not b_in() and time.time() - t0 < 60:
            n += B.is_visible(jb) and (B.click(jb) or 1) or 0
            wait(b_in, 5 if B.is_visible("#menu") else 1)
        note("%s B in the maze before APPLY: %s (%d new ATTACKs, %.0f s)"
             % (tag, "yes" if b_in() else "NO", n, time.time() - t0))

    # ---------------- G2: AMBUSH on ghost 1 ----------------
    vis = pick_ghost(A, 1, "G2a")
    if not vis: return
    A.click("#cmdPanel button[data-type='ambush']")
    pn = A.evaluate(PANEL)
    check(pn["type"] == "ambush" and pn["hint"] == "tap the lookout cell"
          and not A.is_visible("#cmdPanel button[data-x='passive']"),
          "G2b AMBUSH: its hint, no passive/aggressive", pn)
    G1C = ("() => { const w = window.__PAC_APP.world(), g = w.ghosts[1];"
           " return [Math.round(g.x / w.SCALE), Math.round(g.y / w.SCALE)]; }")
    # the click on the home cell is retried (up to 4 times, the cell found
    # anew) when A's view moved between finding the cell and the click
    hd, home, cells = None, None, None
    for n in range(4):
        g = A.evaluate(G1C)
        cells = A.evaluate(FREE, [g[0], g[1], 1, 5])
        if not cells: break
        home = cells[0][:2]
        A.mouse.click(cells[0][2], cells[0][3])
        hd = wait(lambda: (lambda h: h if h == "%d,%d" % tuple(home) else None)(A.evaluate(PANEL)["home"]), 1.5)
        if hd: break
    check(bool(cells), "G2c a free cell near ghost 1 on A's canvas", cells)
    if not cells: return
    note("G2d home click(s): %d" % (n + 1))
    check(hd == "%d,%d" % tuple(home), "G2d a click on the cell sets the home",
          (A.evaluate(PANEL)["home"], home))
    b_ready("G2e")
    A.click("#cmdPanel button[data-x='apply']")
    tA = tpl_on(A, 1, "ghost.ambush")
    tB = tpl_on(B, 1, "ghost.ambush")
    check(bool(tA) and tA["home"] == home and bool(tB) and tB["home"] == home,
          "G2e APPLY: ghost 1 carries the ambush with that home on A and on B", (tA, tB, home))
    if not tA: return

    # ---------------- G4: HUNT on ghost 0 ----------------
    vis = pick_ghost(A, 0, "G4a")
    if vis:
        A.click("#cmdPanel button[data-type='hunt']")
        b_ready("G4b")
        A.click("#cmdPanel button[data-x='apply']")
        tA = tpl_on(A, 0, "ghost.hunt")
        tB = tpl_on(B, 0, "ghost.hunt")
        check(tA == {"kind": "ghost.hunt"} and tB == tA,
              "G4b HUNT lands on ghost 0 on A and on B", (tA, tB, st(B)))
        # ---------------- G4c: HUNT + Stealth on ghost 0 ----------------
        A.click("#cmdPanel button[data-mod='stealth']")
        pn = A.evaluate(PANEL)
        check(pn["mod"] == "stealth" and [m[2] for m in pn["mods"]] == ["", "on", ""],
              "G4c Stealth is picked", pn)
        b_ready("G4c")
        A.click("#cmdPanel button[data-x='apply']")
        stealthy = lambda P: (lambda t: t if t and t.get("mod") == "stealth" else None)(tpl_on(P, 0, "ghost.hunt"))
        tA = wait(lambda: stealthy(A), 5)
        tB = wait(lambda: stealthy(B), 5)
        check(tA == {"kind": "ghost.hunt", "mod": "stealth"} and tB == tA,
              "G4c HUNT + Stealth: ghost 0 carries mod stealth on A and on B", (tA, tB, st(B)))
        sB = wait(lambda: (lambda x: x if x and x["minimap"] is False else None)(B.evaluate(SEE, 0)), 5)
        sA = A.evaluate(SEE, 0)
        check(sB == {"maze": True, "minimap": False} and sA == {"maze": True, "minimap": True},
              "G4c B's View hides the stealth ghost on the minimap only; A's shows it", (sA, sB))
        # ---------------- G4d: a re-pick starts from the ghost's modifier ----------------
        # (final review fix 1) ghost 1 (AMBUSH, no modifier) -> None; ghost 0
        # again -> Stealth, its button marked, so APPLY would keep it
        if pick_ghost(A, 1, "G4d"):
            pn = A.evaluate(PANEL)
            check(pn["mod"] == "none" and [m[2] for m in pn["mods"]] == ["on", "", ""],
                  "G4d ghost 1 (no modifier) is picked with None", pn)
        if pick_ghost(A, 0, "G4e"):
            pn = A.evaluate(PANEL)
            check(pn["mod"] == "stealth" and [m[2] for m in pn["mods"]] == ["", "on", ""],
                  "G4e ghost 0 again is picked with its Stealth", pn)

    # ---------------- G5: PATROL through the panel ----------------
    A.click("#cmdPanel button[data-type='patrol']")
    A.click("#cmdPanel button[data-mod='none']")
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
        b_ready("G5e")
        A.click("#cmdPanel button[data-x='apply']")
        want = [c[:2] for c in cells]
        tA = tpl_on(A, 0, "ghost.route")
        tB = tpl_on(B, 0, "ghost.route")
        check(bool(tA) and tA["route"] == want and tA["onDetect"] == "aggressive" and "mod" not in tA
              and bool(tB) and tB["route"] == want and tB["onDetect"] == "aggressive" and "mod" not in tB,
              "G5e PATROL: 3 clicks + APPLY -> ghost 0 walks that route on A and B", (tA, tB, want))

    check(not A.__errs and not B.__errs, "G6 no page errors", (A.__errs, B.__errs))
    cA.close(); cB.close()

main()
