# test-lobby-chips.py — the LOBBY gate (v3 UI, 10 Nov 2026). It proves what
# test-hotjoin-e2e.py does NOT look at (there the entry is by the LINK
# ?seat=2, not through the lobby): the room LIST itself. Since v3 there is
# no mode screen and no seat picking — the list opens at once and JOIN takes
# the FIRST FREE seat (the relay decides which one).
#   P1: seed — HOT room 2/3 with a declared hole (A and B by the link, as
#       in the e2e);
#   P2: NEW page without a link: the room list opens AT ONCE and the live
#       room's row carries a single JOIN button — it exists only because
#       /rooms reports the holes, so the check covers the whole chain
#       relay-data -> list-render;
#   P3: pressing JOIN = menuJoin -> netStart -> a plain join: the relay MUST
#       give the first free seat (here 2 — the log line "поема седалка 2"),
#       E lands alive on hero 2, then a triple cross-hash A/B/E without a
#       single difference. A silent auto-join onto a different seat would
#       hide a broken first-free-seat rule — the log line is asserted too;
#   P4: after the room fills to 3/3 a new page sees an HONEST row without a
#       play button: stalled (no entry) or, if the bundle is dense, WATCH
#       only. Real observers on restorable rooms live in test-3p-chain and
#       hotjoin-e2e.
# Own relay :8801. Run (cwd = the project dir):
#   <playwright-venv>/bin/python3 test-lobby-chips.py
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8801")
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")  # за LAN: <IP на хоста>
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    try: return page.evaluate("() => window.__PAC.net.stat()")
    except Exception: return None

def probe(page):
    try: return page.evaluate("() => window.__PAC.net.probe()")
    except Exception: return None

def play_all(pages, seconds, tap=True):
    t0 = time.time(); i = 0
    while time.time() - t0 < seconds:
        if tap:
            for k, p in enumerate(pages):
                p.evaluate("(d) => window.__PAC.net.tap(d)", ((i + k) % 3) + 1)
        time.sleep(0.25); i += 1

def hists(pages, seconds):
    h = [dict() for _ in pages]
    t0 = time.time()
    while time.time() - t0 < seconds:
        for k, p in enumerate(pages):
            pr = probe(p)
            if pr and pr.get("hist"):
                for pair in pr["hist"]: h[k][pair[0]] = pair[1]
        time.sleep(0.3)
    return h

def pair_cmp(h, names):
    out = []
    for i in range(len(h)):
        for j in range(i + 1, len(h)):
            common = set(h[i]) & set(h[j])
            bad = sorted(t for t in common if h[i][t] != h[j][t])
            out.append((names[i] + "v" + names[j], len(common), bad))
    return out

def main():
    fails = []
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_HOT="1",
               PAC_RESUME_MS="2000", PAC_LOBBY="6000")
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True)
    time.sleep(1.5)
    log = []
    def drain():
        while True:
            r, _, _ = select.select([relay.stdout], [], [], 0)
            if not r: return
            line = relay.stdout.readline()
            if not line: return
            log.append(line.strip())
    def wait_log(phrase, secs, start=0):
        t0 = time.time()
        while time.time() - t0 < secs:
            drain()
            if any(phrase in x for x in log[start:]): return True
            time.sleep(0.25)
        return False
    def all_play(pages):
        sts = [stat(p) for p in pages]
        return all(s and s["state"] == "play" for s in sts)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            try:
                ctx = b.new_context(); ctx.add_init_script(VIS)
                ts = str(int(time.time()) % 100000)
                R = "CHIP-" + ts + "@3"
                code = R.split("@")[0]
                JOIN = 'button[data-x="join"][data-code="' + code + '"]'
                # ---- P1: seed — HOT 2/3 с дупка 2 (цялата по линка) ===
                A = ctx.new_page(); B = ctx.new_page()
                A.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                time.sleep(1.0)
                B.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 35 and not all_play([A, B]):
                    time.sleep(0.3)
                if not all_play([A, B]):
                    fails.append("P1: seed-стаята 2/3 не тръгна: "
                                 + str([stat(p) for p in (A, B)])[:240])
                else:
                    play_all([A, B], 5)
                    # ---- P2: E arrives through the LIST, not by a link ==
                    E = ctx.new_page()
                    E.goto(BASE, wait_until="domcontentloaded")
                    try:
                        E.wait_for_selector("#menu.show", timeout=8000)
                    except Exception:
                        fails.append("P2: the room list did not open on a "
                                     "clean start")
                    if not fails:
                        try:
                            E.wait_for_selector(JOIN, state="visible",
                                                timeout=30000)
                        except Exception:
                            fails.append("P2: no JOIN button for the live "
                                         "room: "
                                         + E.inner_text("#roomList")[:180])
                    if fails:
                        pass
                    else:
                        print("P2 OK: the list opened at once and JOIN was "
                              "born from the holes")
                        # ---- P3: JOIN press = a REAL first-free-seat take
                        before = len(log)
                        E.click(JOIN)
                        # marker since session 7: the relay logs "поемане:
                        # седалка 2 се възстановява" — same contract (a real
                        # seat take), different literal. _v9-work/probe-chips-
                        # red.py proved the take still happens + hashes match.
                        said = wait_log("поемане: седалка 2", 12, before)
                        t0 = time.time(); landed = None
                        while time.time() - t0 < 25:
                            s = stat(E)
                            if s and s["state"] == "play" and s["hero"] == 2 \
                               and not s["dead"]:
                                landed = s; break
                            time.sleep(0.4)
                        if not (said and landed):
                            fails.append("P3: JOIN did not auto-take seat 2: "
                                         + str({"took": said,
                                                "E": stat(E)})[:240])
                        else:
                            # ---- P3b: троен кръстосан хеш с реални натискания
                            play_all([A, B, E], 5)
                            h = hists([A, B, E], 5)
                            cmps = pair_cmp(h, ["A", "B", "E"])
                            bad_cmp = [c for c in cmps if c[1] <= 8 or c[2]]
                            dead = [n for n, p in [("A", A), ("B", B),
                                                   ("E", E)]
                                    if (stat(p) or {}).get("dead")]
                            print("P3: E на стол 2 · двойки: "
                                  + str([(c[0], c[1], len(c[2]))
                                         for c in cmps])
                                  + " · мъртви: " + (str(dead) if dead
                                                      else "няма"))
                            if bad_cmp or dead:
                                fails.append("P3b: чип-входът дивергира: "
                                             + str(cmps)[:200] + " " + str(dead))
                            # ---- P4: filled 3/3 = an honest row, no play
                            # NB: the row prints the room NAME (e.g. "F42FC0
                            # maze"), not the code — a "code in html" probe is
                            # blind here (probe-p4-repro proved the row
                            # renders all through). Detect what matters: the
                            # 3/3 line exists, and NO seat-entry anywhere.
                            play_all([A, B, E], 6)   # keep it ALIVE for F
                            F = ctx.new_page()
                            F.goto(BASE, wait_until="domcontentloaded")
                            F.wait_for_selector("#menu.show", timeout=8000)
                            t0 = time.time(); fdone = False; txt = ""
                            while time.time() - t0 < 20:
                                html = F.content()
                                if ('data-x="join" data-code="' + code
                                        in html):
                                    fails.append(
                                        "P4: a play button on a 3/3 room")
                                    break
                                txt = F.inner_text("#roomList")
                                if "3/3" in txt and ("no entry" in txt
                                                      or "watch" in txt):
                                    fdone = True; break
                                time.sleep(0.5)
                            if fails:
                                pass
                            elif not fdone:
                                fails.append("P4: no honest row for the "
                                             "filled room: " + txt[:180])
                            else:
                                print("P4 OK: filled room = honest "
                                      "buttonless or watch row")
                ctx.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nGATE GREEN: the list opens at once; JOIN auto-took the first "
          "free seat (2) alive on hero 2 with no hash differences; the "
          "filled room stayed buttonless or watch-only.")

main()
