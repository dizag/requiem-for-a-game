# test-b0/siege_s5_s7.py — the siege gate's steps S5-S7 (split from
# test-siege.py, final review M10; the steps are told there). As in
# siege_s1_s4.py: the shared state g in, what a step finds stored on g,
# False where the gate stops.
import time
from siege_lib import *
from siege_walk import *


def s5(g):
    A, B, C, st = g.A, g.B, g.C, g.st
    code, bseat = g.code, g.bseat
    # ---------------- S5: C attacks, A defends, C dies ----------------
    A.mouse.click(5, 300)
    beeps1 = len(A.evaluate("() => window.__BEEPS"))
    check(bool(wait(lambda: C.evaluate(LOBBY), 6)), "S5a C is in the lobby (ATTACK by code: the play hook)")
    C.evaluate(PLAY, ["join", code])
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] > 0
                      and x["seat"] != bseat and x["alive"][x["seat"]] else None)(st(C)), 10)
    check(bool(s), "S5b C is in the owned maze with a live hero", st(C))
    if not s: return False
    cseat = s["seat"]
    al = wait(lambda: A.is_visible("#siegeAlert") and "ATTACKERS 2" in A.inner_text("#siegeAlert"), 6)
    check(bool(al), "S5c A gets the alert again (ATTACKERS 2)", A.inner_text("#siegeAlert"))
    bp = wait(lambda: len(A.evaluate("() => window.__BEEPS")) > beeps1, 3)
    check(bool(bp), "S5d a new alert beeps again")
    # TODO: DEFEND removed by remote-command; the owner now reaches an attacked
    # maze through portals - rewrite for MAP/ALERT. S5e on (and S6, S7, which
    # build on A's hero standing in its maze) are skipped: the gate stops here
    # without a failure. The old steps below are kept as the rewrite's base.
    note("SKIPPED S5e-S7: DEFEND removed by remote-command (rewrite for MAP/ALERT)")
    return False
    A.click("#siegeAlert button[data-x='defend']")   # (dead: the button is gone)
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] == 0
                      and x["net"] and not x["net"]["watch"] and x["alive"][0] else None)(st(A)), 10)
    check(bool(s), "S5e DEFEND: A's hero is in its maze (seat 0)", st(A))
    A.evaluate(WALK, "cell:%d,%d" % PARK_A)      # setup: A waits off the N portal's column
    for P in (A, B, C): P.evaluate(HREC)
    # C to the nearest tower whose flag is not its own
    C.evaluate(WALK, "tower")
    took = wait(lambda: (lambda x: x if x["flags"] and cseat in x["flags"] else None)(st(C)), 60, 0.05)
    C.evaluate(STOP)
    check(bool(took), "S5f C takes a tower's flag", (st(C), C.evaluate(DIAG)))
    if not took: return False
    ti = took["flags"].index(cseat)
    check(took["towerBack"][ti] != -1, "S5g its energizer is gone (towerBack set)", took)
    # away from the tower (C runs on), then the canvas
    wait(lambda: (lambda x, v: x if x["tick"] > took["tick"] + 6 else None)(st(C), 0), 3)
    # C walks on (it stands on the tower it took): judge once its hero is off
    def off_tower():
        px_ = C.evaluate(TPIX)
        return px_ if any(t["holder"] == cseat and not t["near"] for t in (px_ or {}).get("towers", [])) else None
    C.evaluate(WALK, "ghost")                                     # off the tower (powered: a ghost it meets goes to eyes)
    pix = wait(off_tower, 6, 0.08) or C.evaluate(TPIX)
    C.evaluate(STOP)
    p = shot(C, "s5-c-holds-tower"); note("shot " + p)
    judged = tower_checks("S5h", pix)
    mine = [t for t in judged if t["holder"] == cseat]
    check(len(mine) >= 1, "S5i C's tower judged on C's canvas (uncovered)",
          [(t["i"], t["holder"], t["near"]) for t in (pix or {}).get("towers", [])])
    # C's power runs out, then into a ghost
    wait(lambda: st(C)["pow"][cseat] <= 0, 12, 0.2)
    C.evaluate(WALK, "ghost")
    dead = wait(lambda: (lambda x: x if not x["alive"][cseat] else None)(st(C)), 90, 0.05)
    t_dead = time.time()
    C.evaluate(STOP)
    check(bool(dead), "S5j C walks into a ghost and dies", (st(C), C.evaluate(DIAG)))
    if not dead: return False
    sB = wait(lambda: (lambda x: x if x["flags"][ti] == -1 and not x["alive"][cseat] else None)(st(B)), 5)
    check(bool(sB), "S5k on B too: C's flag is gone (-1)", st(B))
    # setup (world-map spec, line 147): C's page leaves the siege maze for its
    # own maze, a new world, and the hash recorder starts over there; so C's
    # siege-maze hashes are read now, while C's page still shows that maze
    # (before, C left to the lobby, which kept them until S6a)
    hC_siege = C.evaluate(HGET)
    # the grey tower (C's flag gone) on whichever canvas shows it: first C's
    # own (its camera stays where it died, often by the tower), before its
    # page leaves; later B's and A's
    def grey_on(P):
        px_ = P.evaluate(TPIX)
        hit = [t for t in (px_ or {}).get("towers", []) if t["i"] == ti and not t["near"] and t["holder"] == -1]
        return (P, px_) if hit else None
    grey = wait(lambda: not C.evaluate(LOBBY) and grey_on(C), 3, 0.1) or None
    # world-map spec (line 147, "Смърт → ... в своя лабиринт, на началното
    # място"): a death outside the home square opens the home square, so C's
    # page goes to its own maze, not to the lobby; C then opens the lobby the
    # way a player does, by EXIT (a real click on #exit)
    def at_home():
        g, x = C.evaluate(SG), st(C)
        return (g, x) if (g["cur"] and g["cur"] != code and g["cur"] == g["home"] and x and x["opened"]
                          and not C.evaluate(LOBBY)) else None
    back = wait(at_home, 14)
    check(bool(back), "S5m C's page leaves after the death: its own maze (the spec's death rule)",
          (C.evaluate(SG), st(C)))
    leave(C)
    check(bool(wait(lambda: C.evaluate(LOBBY), 5)), "S5m' C's EXIT from its own maze: the lobby")
    t_out = time.time()
    C.__rx.clear()
    C.evaluate("() => { window.__REFUSED.length = 0; }")
    t_click = time.time()
    C.evaluate(PLAY, ["join", code])
    rf = wait(lambda: frames_of(C.__rx, "refused") or C.evaluate("() => window.__REFUSED.slice()"), 5)
    m = rf[-1] if rf else None
    # siege answers В4: the cool (30 s) runs from the death, not from the
    # auto-exit 8 s later (the leave says {dead}): what is left matches the
    # clock from the death
    want = COOL_MS - (t_click - t_dead) * 1000
    check(bool(m) and m.get("key") == "refused.cool" and 0 < m["args"]["ms"] <= COOL_MS
          and abs(m["args"]["ms"] - want) < 3000,
          "S5n ATTACK again: refused.cool (%s ms left, ~%d by the clock from the death)" % (m and m.get("args"), want), m)
    err = wait(lambda: C.evaluate(LOBBY) and C.inner_text("#menu .err"), 5)
    check(bool(err) and COOL_TEXT in err, "S5o the lobby shows the refusal", err)
    A.evaluate(STOP); time.sleep(0.1)            # (A's wait ends: it stands at PARK_A)
    for P in (B, A):
        if grey: break
        grey = grey_on(P)
    route = None
    if not grey:
        # none shows it: A (the defender) heads for it; its camera looks
        # ahead, so the tower comes on A's canvas before A is near it. The
        # wait is the route's own time: its length in cells at the hero's
        # cell time (w.ct), x1.5 for turns, stops and ghosts, +10 s
        route = A.evaluate(ROUTE, ti)
        A.evaluate(WALK, "tower:%d" % ti)
        tw = time.time()
        grey = wait(lambda: grey_on(A), route["cells"] * route["ct"] * 1.5 / 1000 + 10, 0.08)
        A.evaluate(STOP)
        note("A's walk to tower %d: %s, in view after %.1f s" % (ti, route, time.time() - tw))
    if grey:
        p = shot(grey[0], "s5-grey-tower-" + grey[0].__tag); note("shot " + p)
        tower_checks("S5l(" + grey[0].__tag + ")", grey[1])
    else:
        check(False, "S5l the neutral tower is on some tab's canvas",
              {"route": route, "A": A.evaluate(DIAG), "tower": A.evaluate("(i) => { const v = window.__PAC_APP.loop().view(); return v.siege.towers[i]; }", ti),
               "pix": A.evaluate(TPIX)})
    g.cseat = cseat; g.ti = ti; g.t_dead = t_dead; g.t_out = t_out; g.hC_siege = hC_siege
    return True


def s6(g):
    A, B, C, st = g.A, g.B, g.C, g.st
    code, bseat, hC_siege = g.code, g.bseat, g.hC_siege
    # ---------------- S6: B wins ----------------
    hA, hB, hC = A.evaluate(HGET), B.evaluate(HGET), hC_siege
    for x, y, hx, hy in (("A", "B", hA, hB), ("A", "C", hA, hC), ("B", "C", hB, hC)):
        n, bad = cmp_hashes(hx, hy)
        check(n >= 40 and not bad, "S6a wireHash %s/%s equal at %d common ticks" % (x, y, n), bad[:3])
    sb = st(B)
    check(sb["alive"][bseat], "S6b B's hero is still alive (the win needs it)", sb)
    B.evaluate("() => window.__PAC_APP.loop().cmd({ k: 'siegeWin' })")
    wB = wait(lambda: (lambda x: x if x["owner"] == bseat else None)(st(B)), 6)
    wA = wait(lambda: (lambda x: x if x["owner"] == bseat else None)(st(A)), 6)
    check(bool(wB) and bool(wA), "S6c siegeWin: B's seat owns the maze on B and A", (st(B)["owner"], st(A)["owner"]))
    check(bool(wait(lambda: code in B.evaluate(SG)["mine"], 6)), "S6d B hears owned", B.evaluate(SG))
    lost = wait(lambda: (lambda g: g if code not in g["mine"] and g["home"] and g["home"] != code else None)(A.evaluate(SG)), 8)
    check(bool(lost), "S6e A hears lost and gets a new starter code", A.evaluate(SG))
    p = shot(B, "s6-b-won"); note("shot " + p)
    hA, hB = A.evaluate(HGET), B.evaluate(HGET)
    n, bad = cmp_hashes(hA, hB)
    check(n >= 40 and not bad, "S6f wireHash A/B equal at %d common ticks through the win" % n, bad[:3])
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S6g A leaves to the lobby")
    leave(B)
    check(bool(wait(lambda: B.evaluate(LOBBY), 5)), "S6h B leaves to the lobby")
    # S6i/S6j (the lobby's rows of the maze) went with the room list: S6d/S6e
    # check the new owner by the relay's word
    newhome = A.evaluate(SG)["home"]
    A.__rx.clear()
    A.click("#menu button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["mode"] == "conquest" and x["opened"] else None)(st(A)), 10)
    wels = frames_of(A.__rx, "welcome")
    wl = wels[-1] if wels else None
    # world-map plan R4 (Task 7): a starter room has SIEGE_SEATS seats from
    # creation (the free ones are holes from tick 0); owner 2026-11-28: its
    # ghosts are OPEN_MAZE_GHOSTS (4); S6k predates R4 and expected 1 seat
    check(bool(s) and s["heroes"] == SIEGE_SEATS and bool(wl) and wl.get("N") == SIEGE_SEATS and not wl.get("owned")
          and A.evaluate(SG)["cur"] == newhome and newhome != code,
          "S6k A's MY MAZE: a new SIEGE_SEATS-seat conquest (the starter, plan R4)", (s, wl, newhome))
    check(bool(wl) and (wl.get("worldOpts") or {}).get("ghosts") == 4,
          "S6k' the new starter's ghosts are OPEN_MAZE_GHOSTS (worldOpts.ghosts 4)", wl and wl.get("worldOpts"))
    leave(A)
    wait(lambda: A.evaluate(LOBBY), 5)
    return True


def s7(g):
    A, B, C, st = g.A, g.B, g.C, g.st
    code, t_out = g.code, g.t_out
    # ---------------- S7: the cool runs out ----------------
    left = COOL_MS - (time.time() - t_out) * 1000 + 1500
    if left > 0: time.sleep(left / 1000)
    C.evaluate(PLAY, ["join", code])
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] >= 0
                      and x["alive"][x["seat"]] else None)(st(C)), 10)
    check(bool(s), "S7a after the cool C may ATTACK again (now B's maze)", st(C))
    check(bool(wait(lambda: B.is_visible("#siegeAlert"), 6)), "S7b the new owner B gets the alert")
    return True
