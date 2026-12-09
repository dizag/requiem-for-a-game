# test-b0/siege_s1_s4.py — the siege gate's steps S1-S4 (split from
# test-siege.py, final review M10; the steps are told there). Each step
# takes the shared state g (the tabs A, B, C, st and what the steps before
# found), stores what it finds on g and returns False where the gate stops.
import time
from siege_lib import *
from siege_walk import *
from panel_steps import RANGE_DEF, guard_ghost


def s1(g):
    A, B, C, st = g.A, g.B, g.C, g.st
    # ---------------- S1: A takes its maze ----------------
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["mode"] == "conquest"
                      and x["net"] and x["opened"] else None)(st(A)), 10)
    check(bool(s), "S1a MY MAZE plays conquest on the relay", st(A))
    if not s: return False
    time.sleep(0.5)
    A.evaluate(WIN)
    A.evaluate(NUDGE)
    s = wait(lambda: (lambda x: x if x["heroes"] == SIEGE_SEATS and x["state"] == "win" else None)(st(A)), 15)
    check(bool(s) and A.evaluate("() => window.__PAC_APP.net().owned"),
          "S1b the conquest win: owned, the room becomes the 8-seat owned room (siegeNow)", st(A))
    code = A.evaluate(SG)["home"]
    check(bool(code) and code in A.evaluate(SG)["mine"], "S1c A owns its home code", A.evaluate(SG))
    A.evaluate("() => window.__PAC_APP.exit()")      # before COMMAND: the record has no owned snap
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S1d EXIT before COMMAND: the lobby")
    time.sleep(0.6)
    A.__rx.clear()
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] else None)(st(A)), 10)
    homes, wels = frames_of(A.__rx, "home"), frames_of(A.__rx, "welcome")
    hm = homes[-1] if homes else None
    wl = wels[-1] if wels else None
    check(bool(hm) and hm.get("owned") is True and "snap" not in hm,
          "S1e home says owned, with no snap", hm)
    check(bool(wl) and wl.get("N") == SIEGE_SEATS and wl.get("owned") is True,
          "S1f the relay's welcome for MY MAZE without a snap: N:8, owned:true", wl)
    check(bool(s) and s["heroes"] == SIEGE_SEATS and s["owner"] == 0 and s["flags"] == [0, 0, 0, 0],
          "S1g the clean owned maze: 8 seats, A owner, every flag A's", s)
    wait(lambda: st(A)["tick"] > 20, 5)
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S1h EXIT: the lobby (the close snap is owned: the maze sleeps)")
    check(bool(wait(lambda: A.evaluate(ENTER_ROW), 6, 0.3)), "S1i the lobby shows the ENTER row")
    g.code = code
    return True


def s2(g):
    A, B, C, st = g.A, g.B, g.C, g.st
    code = g.code
    # ---------------- S2: WATCH the sleeping maze ----------------
    A.evaluate(PLAY, ["watch", code])
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["net"] and x["net"]["watch"]
                      and x["net"]["msg"] == ASLEEP else None)(st(A)), 10)
    check(bool(s), "S2a WATCH the sleeping owned maze: an owned world, the asleep line", st(A))
    HUDNET = "() => { const e = document.querySelector('.hud-net'); return e && e.offsetParent ? e.textContent : ''; }"
    ba = wait(lambda: (lambda b: b if ASLEEP in b else None)(A.evaluate(HUDNET)), 4)
    check(bool(ba), "S2a' the asleep line is shown on screen (the HUD's net line)", A.evaluate(HUDNET))
    vb = wait(lambda: A.is_visible("#cmdBtn"), 4)
    if vb: A.click("#cmdBtn")                                      # the commander's COMMAND button
    check(bool(vb) and bool(wait(lambda: A.is_visible("#cmdPanel"), 4)),
          "S2b COMMAND shows for the commander; a click opens the panel")
    t0 = st(A)["tick"] if s else -1
    time.sleep(1.5)
    s2 = st(A)
    check(bool(s) and s2["tick"] == t0 and A.evaluate("() => !!window.__PAC_APP.loop().view()"),
          "S2c the maze is drawn and stands still (no hang)", (t0, s2 and s2["tick"]))
    bm = A.evaluate(BANNER)
    check("DIED" not in bm, "S2c' no death banner over the watcher's maze", bm)
    A.evaluate("() => 1")                                             # the page answers
    p = shot(A, "s2-watch-asleep"); note("shot " + p)
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S2d EXIT from watching: the lobby")
    check(not A.evaluate(SG)["alert"], "S2e no alert yet", A.evaluate(SG))
    return True


def s3(g):
    A, B, C, st = g.A, g.B, g.C, g.st
    code = g.code
    # ---------------- S3: B attacks ----------------
    A.mouse.click(5, 300)                                         # a gesture: the beep may play
    beeps0 = len(A.evaluate("() => window.__BEEPS"))
    B.evaluate(BLINK)
    B.evaluate(PLAY, ["join", code])                              # S3a/b: no ATTACK row now
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] > 0
                      and x["alive"][x["seat"]] else None)(st(B)), 10)
    check(bool(s), "S3c B is in the owned maze with a live hero", st(B))
    if not s: return False
    bseat = s["seat"]
    # B goes at once (still shielded) to the map's bottom edge, under its
    # P cell: far from the ghost (it keeps to the nest, above P, and chases
    # a hero within seeDistance) and off the routes the others take later.
    # Column 25 runs straight down from P; at the edge the hero faces the
    # border and stands still. Left idle on weave, B walks up column 25
    # through the nest and may meet the ghost: then the siege loses its
    # attacker before the win (S6b) and B's page leaves. The blink (S3j)
    # does not mind the walk: my hero stays on the screen's anchor.
    B.evaluate(WALK, "cell:%d,%d" % PARK)
    al = wait(lambda: A.is_visible("#siegeAlert"), 6)
    check(bool(al) and A.evaluate(SG)["alert"] == code, "S3d A (lobby) gets the alert bar for its maze",
          A.evaluate(SG))
    txt = A.inner_text("#siegeAlert")
    check("YOUR MAZE IS UNDER ATTACK" in txt and "DEFEND" in txt and "WATCH" in txt,
          "S3e the bar reads UNDER ATTACK with DEFEND and WATCH", txt)
    anim = A.evaluate("() => getComputedStyle(document.getElementById('siegeAlert')).animationName")
    bgs = set()
    for _ in range(14):
        bgs.add(A.evaluate("() => getComputedStyle(document.getElementById('siegeAlert')).backgroundColor"))
        time.sleep(0.1)
    check(anim == "siegeBlink" and len(bgs) >= 2, "S3f the bar blinks (siegeBlink, %d backgrounds)" % len(bgs),
          (anim, bgs))
    bp = wait(lambda: A.evaluate("() => window.__BEEPS").__len__() > beeps0 and A.evaluate("() => window.__BEEPS"), 3)
    check(bool(bp) and [880, "triangle"] in bp, "S3g the beep (880 Hz, the sound port's alert cue)", bp)
    check(bool(wait(lambda: B.is_visible(".hud-siege") and "DOTS" in B.inner_text(".hud-siege"), 4)),
          "S3i B's siege bar shows (DOTS · TOWERS)", B.evaluate("() => document.querySelector('.hud-siege') && document.querySelector('.hud-siege').outerHTML"))
    time.sleep(3.5)
    bl = B.evaluate("() => window.__BL")
    shd = [x for x in bl if x["sh"] and not x["pow"]]
    dim = [x["lum"] for x in shd if x["dim"]]
    bright = [x["lum"] for x in shd if not x["dim"]]
    after = [x["lum"] for x in bl if not x["sh"] and not x["pow"]]
    md = sum(dim) / len(dim) if dim else 0
    mb = sum(bright) / len(bright) if bright else 0
    ok = len(dim) >= 3 and len(bright) >= 3 and md < 0.6 * mb
    cut = (md + mb) / 2
    agree = sum(1 for x in shd if (x["lum"] < cut) == x["dim"])
    check(ok and agree >= 0.85 * len(shd), "S3j B's shielded hero blinks: dim %.0f vs bright %.0f lum over %d frames (%d agree with the rule)"
          % (md, mb, len(shd), agree), (len(dim), len(bright), md, mb))
    check(len(after) >= 3 and min(after) > cut, "S3k after the shield: no dim frame (%d frames, min %.0f)"
          % (len(after), min(after) if after else -1), after[:10])

    # (B left for its waiting place at S3c, S3l: it stands there now)
    pk = wait(lambda: B.evaluate(PARKED), 25, 0.1)
    B.evaluate(STOP)
    check(bool(pk), "S3l B waits at the bottom edge %s, away from the ghost" % (PARK,), B.evaluate(DIAG))
    g.bseat = bseat
    return True


def s4(g):
    A, B, C, st = g.A, g.B, g.C, g.st
    bseat = g.bseat
    # ---------------- S4: A watches (the bar), tpl, one world ----------------
    A.click("#siegeAlert button[data-x='watch']")
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["net"] and x["net"]["watch"]
                      and x["opened"] and x["alive"][bseat] else None)(st(A)), 10)
    check(bool(s), "S4a WATCH on the alert bar: A watches the live maze", st(A))
    if not s: return False
    vb = wait(lambda: A.is_visible("#cmdBtn"), 4)
    if vb and not A.is_visible("#cmdPanel"): A.click("#cmdBtn")
    check(bool(vb) and bool(wait(lambda: A.is_visible("#cmdPanel"), 4)),
          "S4b COMMAND opens the commander's panel")
    check(bool(wait(lambda: A.is_visible(".hud-siege"), 4)), "S4c A's siege bar shows",
          A.evaluate("() => document.querySelector('.hud-siege').outerHTML"))
    bm = A.evaluate(BANNER)
    check("DIED" not in bm, "S4c' no death banner over the commander's live maze", bm)
    for P in (A, B): P.evaluate(HREC)
    reg, want, gi = guard_ghost(A, "passive")
    check(gi >= 0 and reg == want, "S4d' the commander's panel: a ghost, GUARD, a tap (the +-3 area)",
          (gi, reg, want))
    # gi = -1 (no live ghost): no tpls[-1] lookup, S4d fails on its own
    tA = gi >= 0 and wait(lambda: (lambda x: x["tpls"][gi] if x["tpls"][gi] else None)(st(A)), 6)
    tB = gi >= 0 and wait(lambda: (lambda x: x["tpls"][gi] if x["tpls"][gi] else None)(st(B)), 6)
    check(bool(tA) and tA == tB and tA["kind"] == "ghost.patrol" and tA["onDetect"] == "passive"
          and tA["range"] == RANGE_DEF and ",".join(map(str, tA["region"])) == reg,
          "S4d the commander's tpl lands on A and B alike", (tA, tB, reg))
    time.sleep(3.0)
    hA, hB = A.evaluate(HGET), B.evaluate(HGET)
    n, bad = cmp_hashes(hA, hB)
    check(n >= 40 and not bad, "S4e wireHash A/B equal at %d common ticks" % n, bad[:3])
    p = shot(A, "s4-commander"); note("shot " + p)
    p = shot(B, "s4-attacker-B"); note("shot " + p)
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S4f the commander leaves to the lobby")
    return True
