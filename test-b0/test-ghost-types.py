# test-b0/test-ghost-types.py — the owner's command panel crosses the relay
# (rewritten for the panel of 2026-12-08/09: a group of ghosts, three kinds
# POSITION / PATROL / AMBUSH, one tap). On a real relay with two tabs (owner
# A, attacker B), each in its own browser context, every order the panel
# sends lands as the same template on A's and on B's world.
# (What a POSITION / PATROL ghost then does, and AMBUSH's bait and radar,
# are proven without a browser by the unit tests: ghost-position-*.test.mjs,
# ghost-patrol*.test.mjs, ghost-ambush*.test.mjs, command-orders.test.mjs.)
#   G1  A takes its maze (MY MAZE, the injected conquest win, owned by
#       itself): the panel is open by itself with the three kinds (POSITION
#       lit, the default) and every living ghost in the group.
#   G3  B joins A's maze by its code (the test harness's play hook) and
#       stands with a live hero in the owned maze, so each order reaches B
#       live over the relay.
#   G2  POSITION on ghost 1 alone: one tap on a free cell away from the
#       ghosts -> ghost 1 carries {kind:"ghost.position", point, range,
#       slot 0} on A and on B. (A POSITION entry goes once the ghost is
#       there, so a page watcher keeps the first entry each world showed.)
#   G4  PATROL on ghost 0 alone: one tap -> ghost 0 carries
#       {kind:"ghost.patrol", center, onDetect:"aggressive", range} on A and B.
#   G5  ALL picks every living ghost again; one POSITION tap -> each of them
#       carries ghost.position on that point, slots 0.. in the group's order,
#       on A and on B.
#   G6  no page errors.
# Own relay on a free port (PAC_GT_PORT pins it), killed by its PID.
# Run (cwd = the repo):
#   PAC_PAGE=index.html <venv>/python -I _v9-work/pw.py test-b0/test-ghost-types.py
import json, os, socket, subprocess, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from panel_steps import RANGE_DEF, panel, panel_open, solo, tap_cell, open_cells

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
# ghost i's `see` in this tab's View ({maze, minimap}), or null
SEE = """(i) => { const a = window.__PAC_APP, v = a.loop() && a.loop().view();
  const g = v && v.ghosts.find(x => x.ci === i); return g ? g.see : null; }"""

# B into A's maze by its code: the lobby offers only ENTER (2026-11-28), so
# the test harness's play hook makes the join DEFEND makes on another code
JOIN = """(c) => { window.__PAC_APP.lobby.close();
  window.__PAC_APP.play({kind: 'join', code: c, mode: 'conquest'}); return true; }"""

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
            try: run(b)
            finally: b.close()
    finally:
        try: os.kill(relay.pid, 9)
        except Exception: pass
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nGREEN: the panel's kinds and group; POSITION (one ghost, then ALL) and PATROL "
          "through the panel, each landing as the same template on the owner's and the "
          "attacker's world over the relay")

def solo_ghost(P, i, tag):
    """ghost i alone in the panel's group; True once the panel has it"""
    ok = solo(P, i)
    check(ok, "%s ghost %d alone in the group" % (tag, i), panel(P))
    return ok

# a page watcher: the first template of each kind each ghost showed on this
# tab's world (a POSITION entry goes once its ghost arrives, between polls)
TREC = """() => { if (window.__TREC) return true; window.__T = {};
  window.__TREC = setInterval(() => { const a = window.__PAC_APP, w = a && a.world();
    if (!w || !w.tpl) return;
    w.tpl.forEach((t, g) => { if (!t) return; const k = g + '|' + t.kind + '|' + JSON.stringify(t.point || t.center);
      if (!(k in window.__T)) window.__T[k] = JSON.parse(JSON.stringify(t)); }); }, 5);
  return true; }"""
# ghost g's first `kind` entry at `at` (its point / center) seen on P's world
def seen(P, g, kind, at):
    k = "%d|%s|%s" % (g, kind, json.dumps(at, separators=(",", ":")))
    return wait(lambda: P.evaluate("(k) => (window.__T || {})[k] || null", k), 5)

def living(P):
    return P.evaluate("() => window.__PAC_APP.world().ghosts.flatMap((g, i) => g.eaten ? [] : [i])")

def run(b):
    cA, A = tab(b, "alpha"); cB, B = tab(b, "bravo")
    st = lambda p: p.evaluate(ST)

    # ---------------- G1: A takes its maze ----------------
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["mode"] == "conquest"
                      and x["net"] and x["opened"] else None)(st(A)), 10)
    check(bool(s), "G1a MY MAZE plays conquest on the relay", st(A))
    if not s: return
    time.sleep(0.5)
    A.evaluate(WIN)
    A.evaluate(NUDGE)
    check(bool(wait(lambda: A.evaluate("() => window.__PAC_APP.net().owned"), 8)),
          "G1b the win: the relay answered owned", st(A))
    owned_now = lambda: (lambda x: x if x["mode"] == "owned" and x["state"] == "play" else None)(st(A))
    s = wait(owned_now, 8)     # the win claims the maze by itself (no COMMAND button)
    check(bool(s) and bool(wait(lambda: A.is_visible("#cmdPanel"), 3)),
          "G1c the win -> owned by itself, the panel is open", st(A))
    if not s: return
    check(panel_open(A), "G1c' the panel is filled from the owned View", panel(A))
    pn = panel(A)
    check([t[:3] for t in pn["types"]] == [["position", "POSITION", "on"], ["patrol", "PATROL", ""],
                                           ["ambush", "AMBUSH", ""]] and pn["type"] == "position"
          and pn["hint"] == "tap the plan",
          "G1d three kinds, POSITION lit (the default), the plan's hint", pn)
    lv = [str(i) for i in living(A)]
    check(bool(lv) and pn["sel"] == ",".join(lv), "G1e every living ghost is in the group", (pn, lv))
    code = A.evaluate(SG)["home"]

    # ---------------- G3: B joins and stands in the owned maze ----------------
    b_in = lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] > 0
                    and x["alive"][x["seat"]] else None)(st(B))
    B.evaluate(JOIN, code)
    s = wait(b_in, 10)
    check(bool(s), "G3 B is in the owned maze with a live hero", st(B))
    if not s: return
    # right before each sending press: B plays the maze, so the command
    # reaches it live over the relay. A ghost may catch the standing B (the
    # auto-exit): then B joins again first. What is checked never changes.
    def b_ready(tag):
        t0, n = time.time(), 0
        while not b_in() and time.time() - t0 < 60:
            n += B.is_visible("#menu") and (B.evaluate(JOIN, code) or 1) or 0
            wait(b_in, 5 if B.is_visible("#menu") else 1)
        note("%s B in the maze before the send: %s (%d new joins, %.0f s)"
             % (tag, "yes" if b_in() else "NO", n, time.time() - t0))

    for P in (A, B): P.evaluate(TREC)
    gpos = lambda i: A.evaluate("(i) => { const w = window.__PAC_APP.world(), g = w.ghosts[i];"
                                " return [Math.round(g.x / w.SCALE), Math.round(g.y / w.SCALE)]; }", i)

    # ---------------- G2: POSITION on ghost 1 ----------------
    if solo_ghost(A, 1, "G2a"):
        g = gpos(1)
        cells = open_cells(A, g[0], g[1], 1, 6, RANGE_DEF + 2)
        check(bool(cells), "G2b a free cell away from the ghosts and the heroes", cells)
        if cells:
            pt = list(cells[0])
            b_ready("G2c")
            tap_cell(A, pt[0], pt[1])
            want = {"kind": "ghost.position", "point": pt, "range": RANGE_DEF, "slot": 0}
            tA, tB = seen(A, 1, "ghost.position", pt), seen(B, 1, "ghost.position", pt)
            check(tA == want and tB == want,
                  "G2c the tap: ghost 1 carries POSITION on that cell on A and on B", (tA, tB, want))

    # ---------------- G4: PATROL on ghost 0 ----------------
    if solo_ghost(A, 0, "G4a"):
        A.click("#cmdPanel button[data-type='patrol']")
        check(panel(A)["type"] == "patrol", "G4b PATROL is the kind", panel(A))
        g = gpos(0)
        cells = open_cells(A, g[0], g[1], 1)
        if cells:
            c = list(cells[0])
            b_ready("G4c")
            tap_cell(A, c[0], c[1])
            want = {"kind": "ghost.patrol", "center": c, "onDetect": "aggressive", "range": RANGE_DEF}
            pick4 = lambda t: t and {k: t.get(k) for k in want}
            tA, tB = pick4(seen(A, 0, "ghost.patrol", c)), pick4(seen(B, 0, "ghost.patrol", c))
            check(tA == want and tB == want,
                  "G4c the tap: ghost 0 carries PATROL around that cell on A and on B", (tA, tB, want))

    # ---------------- G5: ALL, one POSITION tap ----------------
    A.click("#cmdPanel button[data-type='position']")
    A.click("#cmdPanel button[data-x='all']")
    lv = living(A)
    pn = panel(A)
    check(pn["type"] == "position" and pn["sel"] == ",".join(map(str, lv)),
          "G5a ALL picks every living ghost (POSITION)", (pn, lv))
    h = A.evaluate("() => { const w = window.__PAC_APP.world(), h = w.heroes[0];"
                   " return [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)]; }")
    cells = open_cells(A, h[0], h[1], 1, 6, RANGE_DEF + 2)
    if cells and lv:
        pt = list(cells[0])
        b_ready("G5b")
        tap_cell(A, pt[0], pt[1])
        want = [{"kind": "ghost.position", "point": pt, "range": RANGE_DEF, "slot": k} for k in range(len(lv))]
        tA = [seen(A, i, "ghost.position", pt) for i in lv]
        tB = [seen(B, i, "ghost.position", pt) for i in lv]
        check(tA == want and tB == want,
              "G5b one tap: every living ghost carries POSITION on that cell, slots 0..%d, on A and B"
              % (len(lv) - 1), (tA, tB, want))
    else: check(False, "G5b needs a free cell and a living ghost", (cells, lv))

    check(not A.__errs and not B.__errs, "G6 no page errors", (A.__errs, B.__errs))
    cA.close(); cB.close()

main()
