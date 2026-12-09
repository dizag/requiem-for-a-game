# test-b0/test-siege.py — siege Task 21: the 3-tab browser gate on a real
# relay. Owner A, attackers B and C, each in its own browser context (its
# own CID, nick set in the lobby). Every tab loads ?plugins=siegewin and the
# relay gets PAC_TEST_PLUGINS for it: the test-only command {k:"siegeWin"}
# (test-b0/fixtures/siege-win-plugin) fills an attacker's eaten and flags
# through the lockstep command path, so B can win without eating 75% of the
# dots by hand.
#   S1  A takes its maze (MY MAZE, the injected conquest win), the relay
#       turns it into the 8-seat owned room (siegeNow); the win claims the
#       maze by itself ({k:"own"}), so the record has an owned snap. MY MAZE
#       again: home is owned with that snap, the welcome carries N:8 and
#       owned:true: the clean owned maze. A leaves: the close snap is owned, the room sleeps.
#   S2  A WATCHes its sleeping maze (the play hook): the maze is drawn,
#       the panel is open by itself, the asleep line shows (net, and a
#       line of the event log on screen), no death banner, the clock stands, nothing hangs.
#   S3  B ATTACKs by code (the play hook): A, in the lobby, gets the
#       alert bar (UNDER ATTACK · ATTACKERS 1, MAP and WATCH; blinking, the
#       880 Hz beep). B's own hero blinks while its entry shield is on (pixels
#       against the renderer's rule) and B's siege line shows (event log).
#   S4  A clicks WATCH on the alert bar: the commander. A sends tpl through
#       the real panel (the first live ghost alone, PATROL, one tap on
#       the plan next to the ghost); A and B apply it and their
#       wireHash is equal at every common tick.
#   S5  C ATTACKs; A (back in the lobby) gets the alert again and clicks
#       DEFEND: A's hero enters. C walks to a tower and takes its flag: the
#       tower is drawn in C's colour with a pennant and no energizer, the
#       owner's towers in A's colour with their energizer. C's power runs
#       out, C walks into a ghost and dies; its tower goes grey (no pennant;
#       its energizer drawn iff the tower is ready, as on every tower). C's page leaves 8 s later; ATTACK again is refused
#       (refused.cool, ~30 s) and the lobby shows the refusal.
#   S6  B sends siegeWin: every tab in the maze sees ownerSeat = B's seat.
#       A hears lost and gets a new starter code, B hears owned. A's
#       MY MAZE is a 1-seat conquest again.
#   S7  after the cool C may ATTACK the maze again.
# Screenshots go to PAC_SHOTS (default: a new temp dir), printed at the end.
# Own relay on a free port (PAC_SIEGE_PORT pins it), killed by its PID.
# Run (cwd = the repo):
#   PAC_PAGE=index.html <venv>/python -I _v9-work/pw.py test-b0/test-siege.py
# The gate is split (final review M10): siege_lib.py (constants, probes,
# tabs), siege_walk.py (walks, canvas probes), siege_s1_s4.py and
# siege_s5_s7.py (the steps); this file starts the relay and runs them.
import os, subprocess, sys, time
from types import SimpleNamespace
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from siege_lib import HERE, PORT, WIN_MOD, COOL_MS, SHOTS, ST, fails, check, tab, seed_weave
from siege_s1_s4 import s1, s2, s3, s4
from siege_s5_s7 import s5, s6, s7

def main():
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_TEST_PLUGINS=WIN_MOD,
               PAC_ATTACK_COOL=str(COOL_MS), PAC_DATA=seed_weave())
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
    print("\nshots: " + SHOTS)
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nGREEN: owner A, attackers B and C on one relay: alert, WATCH, "
          "the commander's tpl, death and cool, the win hands the maze over")

def run(b):
    cA, A = tab(b, "alpha", "A")
    cB, B = tab(b, "bravo", "B")
    cC, C = tab(b, "charlie", "C")
    st = lambda p: p.evaluate(ST)
    g = SimpleNamespace(A=A, B=B, C=C, st=st)
    for s in (s1, s2, s3, s4, s5, s6, s7):
        if not s(g): return

    for P in (A, B, C):
        check(not P.__errs, "S8 %s: no page errors" % P.__tag, P.__errs)
    for c_ in (cA, cB, cC): c_.close()

main()
