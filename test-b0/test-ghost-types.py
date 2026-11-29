# test-b0/test-ghost-types.py — ghost types Task 5 (shortened in 5b): the
# owner's panel picks the ghost types, and each pick crosses the relay: on a
# real relay with two tabs (owner A, attacker B), each in its own browser
# context, every command the panel sends lands as the same template on A's
# and on B's world. Modelled on test-b0-owned.py and test-siege.py.
# (AMBUSH's behaviour is proven without a browser by ghost-ambush.test.mjs;
# nothing here needs a ghost to chase, catch or reach a hero.)
#   G1  A takes its maze (MY MAZE, the injected conquest win, COMMAND):
#       owned, the panel opens: the four types, aggressive / passive,
#       Stealth / Rush, nothing lit (no ghost picked yet).
#   G3  B joins A's maze by its code (the lobby is ENTER only since
#       2026-11-28: the test harness's play hook, the same pick as DEFEND on
#       another code) and stands with a live hero in the owned maze; it is in
#       before the panel commands, so each one reaches B live over the relay.
#   G2  the real panel (no APPLY: each press / tap sends at once): ghost 1's
#       button, AMBUSH (onDetect not lit), one tap on the plan at a free
#       cell near ghost 1 (the home) -> ghost 1 carries {kind:"ghost.ambush",
#       home} on A's world and the same entry on B's.
#   G4  ghost 0's button, HUNT (sent on press) -> ghost 0 carries ghost.hunt
#       on A and on B (no modifier: no mod). G4c (ghost modifiers Task 4):
#       Stealth -> ghost 0 carries mod "stealth" on A and B; B's View hides
#       it on the minimap (see.minimap false) but not in the maze, A's View
#       shows it on both. G4d/G4e: picking ghost 1 (no modifier) lights no
#       modifier, picking ghost 0 again lights its Stealth.
#   G5  PATROL, Stealth pressed again (off: the tpl drops the mod): taps on
#       7 free cells keep ROUTE_MAX (6) route points, CLEAR empties them and
#       clears ghost 0's order, aggressive + 3 taps -> ghost 0 carries
#       ghost.route with those 3 points on A and B (taps unpaced: the
#       panel queues); G5f: ghost 1's AMBUSH is still there.
#   G6  no page errors.
# Own relay on a free port (PAC_GT_PORT pins it), killed by its PID.
# Run (cwd = the repo):
#   PAC_PAGE=index.html <venv>/python -I _v9-work/pw.py test-b0/test-ghost-types.py
import json, os, socket, subprocess, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from panel_steps import ROUTE_MAX, panel, pick, tap_cell, open_cells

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
    print("\nGREEN: the type picker; AMBUSH (home), HUNT, HUNT + Stealth (hidden on the attacker's "
          "minimap) and PATROL (route, CLEAR) through the panel, each landing as the same "
          "template on the owner's and the attacker's world over the relay")

def pick_ghost(P, i, tag):
    """ghost i's button in the panel; True once the panel has it"""
    ok = pick(P, i)
    check(ok, "%s ghost %d's button picks it in the panel" % (tag, i), panel(P))
    return ok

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
    cA, A = tab(b, "alpha"); cB, B = tab(b, "bravo")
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
    pn = panel(A)
    check(pn["types"] == [["guard", "GUARD", ""], ["patrol", "PATROL", ""],
                          ["hunt", "HUNT", ""], ["ambush", "AMBUSH", ""]] and pn["type"] == "",
          "G1d four type buttons, none picked", pn)
    check(pn["detects"] == [["aggressive", "aggressive", ""], ["passive", "passive", ""]]
          and pn["mods"] == [["stealth", "Stealth", ""], ["rush", "Rush", ""]] and pn["mod"] == "none",
          "G1e aggressive / passive and Stealth / Rush, none lit", pn)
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

    # ---------------- G2: AMBUSH on ghost 1 ----------------
    if not pick_ghost(A, 1, "G2a"): return
    A.click("#cmdPanel button[data-type='ambush']")
    pn = panel(A)
    check(pn["type"] == "ambush" and pn["hint"] == "tap the plan"
          and [d[2] for d in pn["detects"]] == ["", ""],
          "G2b AMBUSH: the plan's hint, aggressive / passive not lit", pn)
    g = A.evaluate("() => { const w = window.__PAC_APP.world(), g = w.ghosts[1];"
                   " return [Math.round(g.x / w.SCALE), Math.round(g.y / w.SCALE)]; }")
    cells = open_cells(A, g[0], g[1], 1, 2.2, 5)
    check(bool(cells), "G2c a free cell near ghost 1", cells)
    if not cells: return
    home = cells[0]
    b_ready("G2d")
    tap_cell(A, home[0], home[1])
    hd = wait(lambda: (lambda h: h if h == "%d,%d" % tuple(home) else None)(panel(A)["home"]), 3)
    check(hd == "%d,%d" % tuple(home), "G2d a tap on the cell sets the home", (panel(A)["home"], home))
    tA = tpl_on(A, 1, "ghost.ambush")
    tB = tpl_on(B, 1, "ghost.ambush")
    check(bool(tA) and tA["home"] == home and bool(tB) and tB["home"] == home,
          "G2e the tap: ghost 1 carries the ambush with that home on A and on B", (tA, tB, home))
    if not tA: return

    # ---------------- G4: HUNT on ghost 0 ----------------
    if pick_ghost(A, 0, "G4a"):
        b_ready("G4b")
        A.click("#cmdPanel button[data-type='hunt']")
        tA = tpl_on(A, 0, "ghost.hunt")
        tB = tpl_on(B, 0, "ghost.hunt")
        check(tA == {"kind": "ghost.hunt"} and tB == tA,
              "G4b HUNT (sent on press) lands on ghost 0 on A and on B", (tA, tB, st(B)))
        # ---------------- G4c: HUNT + Stealth on ghost 0 ----------------
        b_ready("G4c")
        A.click("#cmdPanel button[data-mod='stealth']")
        pn = panel(A)
        check(pn["mod"] == "stealth" and [m[2] for m in pn["mods"]] == ["on", ""],
              "G4c Stealth is lit", pn)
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
        if pick_ghost(A, 1, "G4d"):
            pn = panel(A)
            check(pn["mod"] == "none" and [m[2] for m in pn["mods"]] == ["", ""],
                  "G4d ghost 1 (no modifier) is picked with no modifier lit", pn)
        if pick_ghost(A, 0, "G4e"):
            pn = panel(A)
            check(pn["mod"] == "stealth" and [m[2] for m in pn["mods"]] == ["on", ""],
                  "G4e ghost 0 again is picked with its Stealth lit", pn)

    # ---------------- G5: PATROL through the panel ----------------
    # G5f: ghost 1's order (G2's AMBUSH) stays while ghost 0 gets orders
    keep = lambda t: t and {"kind": t.get("kind"), "home": t.get("home")}; t1 = keep(st(A)["tpls"][1])
    A.click("#cmdPanel button[data-type='patrol']")
    if panel(A)["mod"] == "stealth": A.click("#cmdPanel button[data-mod='stealth']")
    pn = panel(A)
    check(pn["type"] == "patrol" and pn["mod"] == "none" and pn["route"] == ""
          and A.inner_text("#cmdPanel button[data-x='clear']") == "CLEAR",
          "G5a PATROL: an empty route, no modifier, CLEAR", pn)
    h = A.evaluate("() => { const w = window.__PAC_APP.world(), h = w.heroes[0];"
                   " return [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)]; }")
    n = ROUTE_MAX + 1
    cells = open_cells(A, h[0], h[1], n)
    check(len(cells) == n, "G5b %d free cells" % n, cells)
    if len(cells) == n and pn["ghost"] == "0":
        for c in cells: tap_cell(A, c[0], c[1])        # no pacing: the panel queues (I1)
        r = panel(A)["route"]
        wr = wait(lambda: ";".join("%d,%d" % tuple(p) for p in (st(A)["tpls"][0] or {}).get("route", [])) == r, 5)
        check(r == ";".join("%d,%d" % tuple(c) for c in cells[:ROUTE_MAX]) and bool(wr),
              "G5c %d quick taps keep %d route points, the world's route = the panel's" % (n, ROUTE_MAX), (r, st(A)["tpls"][0]))
        A.click("#cmdPanel button[data-x='clear']")
        gone = wait(lambda: st(A)["tpls"][0] is None, 5)
        check(panel(A)["route"] == "" and bool(gone), "G5d CLEAR empties the route and clears ghost 0's order",
              (panel(A), st(A)["tpls"][0]))
        cells = open_cells(A, h[0], h[1], 3)
        A.click("#cmdPanel button[data-detect='aggressive']")
        b_ready("G5e")
        for c in cells: tap_cell(A, c[0], c[1])        # no pacing: the panel queues (I1)
        want = [list(c) for c in cells]
        rt = lambda P: (lambda t: t if t and len(t["route"]) == 3 else None)(tpl_on(P, 0, "ghost.route"))
        tA = wait(lambda: rt(A), 5)
        tB = wait(lambda: rt(B), 5)
        check(bool(tA) and tA["route"] == want and tA["onDetect"] == "aggressive" and "mod" not in tA
              and bool(tB) and tB["route"] == want and tB["onDetect"] == "aggressive" and "mod" not in tB,
              "G5e PATROL: aggressive + 3 taps -> ghost 0 walks that route on A and B", (tA, tB, want))
        t1now = keep(st(A)["tpls"][1]); check(bool(t1) and t1now == t1, "G5f ghost 1's order is untouched by ghost 0's presses", (t1, t1now))
    else: check(False, "G5 needs %d free cells and ghost 0 picked (G4a)" % n, (len(cells), pn["ghost"]))

    check(not A.__errs and not B.__errs, "G6 no page errors", (A.__errs, B.__errs))
    cA.close(); cB.close()

main()
