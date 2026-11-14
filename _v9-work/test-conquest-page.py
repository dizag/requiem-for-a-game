# _v9-work/test-conquest-page.py — Phase A, Task 6: MY MAZE in a real page.
#
# Own relay on :8823 (killed by PID at the end), cached chromium via pw.py.
#  P1 open the page (?cool=40), click MY MAZE -> play within 3 s, the URL
#     carries the room code, the conquest HUD shows TOWERS 0/4.
#  P2 inject a ghost kill -> overlay "ATTEMPT FAILED — retry in <s> s" counts
#     down, the end menu stays shut; after the cooldown the HUD shows
#     ATTEMPT 2 and the start key (Space) resumes play.
#     (A replay across a reset is gated in node by test-conquest-replay.js:
#     the death here is injected into this page only, so it is not in the
#     stream and no relay replay could reproduce it.)
#  P3 inject a win (dots cleared + towers taken) -> "THE MAZE IS YOURS", the
#     relay's /debug shows an owner tag, the end menu opens.
#  P4 a second browser context with the code -> refused, PRIVATE MAZE shown.
#  P5 that refused tab clicks MY MAZE -> its own private maze plays.
# Run (cwd = project): python3 -I _v9-work/test-conquest-page.py
import json, os, re, subprocess, sys, time, urllib.request

W9 = os.path.dirname(os.path.abspath(__file__))
HERE = os.path.dirname(W9)
sys.path.insert(0, W9)
import pw  # noqa: F401  (patches chromium launch -> cached build)
from playwright.sync_api import sync_playwright

PORT = os.environ.get("PAC_TEST_PORT", "8823")
BASE = f"http://127.0.0.1:{PORT}/pacman-scroll-maze.html"
VIS = "Object.defineProperty(document,'visibilityState',{get:()=>'visible'});"

fails = []
def check(ok, label, detail=""):
    print(("PASS  " if ok else "FAIL  ") + label +
          (("  [" + str(detail)[:300] + "]") if detail != "" else ""))
    if not ok: fails.append(label)
    return ok

def wait(fn, secs, step=0.1):
    t0 = time.time()
    while time.time() - t0 < secs:
        v = fn()
        if v: return v
        time.sleep(step)
    return fn()

S = """() => ({ st: world.state, tick: world.tick,
   att: world.cq ? world.cq.attempt : null,
   msg: (document.getElementById('cv').dataset || {}).msg || '',
   hud: (document.getElementById('cqhud') || {}).textContent || '',
   hudOn: !!document.getElementById('cqhud') &&
          document.getElementById('cqhud').style.display !== 'none',
   menu: document.getElementById('menu').classList.contains('show'),
   net: (document.getElementById('netstat') || {}).textContent || '',
   dead: !!(NET && NET.dead) })"""

relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE,
                         env=dict(os.environ, PAC_PORT=PORT, PORT=PORT),
                         stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
try:
    for _ in range(50):
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PORT}/rooms", timeout=1).read()
            break
        except Exception:
            if relay.poll() is not None:
                print("relay died on start"); sys.exit(1)
            time.sleep(0.2)
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        def tab():
            ctx = b.new_context(viewport={"width": 480, "height": 900})
            ctx.add_init_script(VIS)
            pg = ctx.new_page(); pg.set_default_timeout(15000)
            return pg
        A = tab()
        A.goto(BASE + "?cool=40")
        st = lambda: A.evaluate(S)

        # ---- P1 ----------------------------------------------------------
        btn = A.get_by_text("MY MAZE", exact=True)
        has = wait(lambda: btn.count() > 0, 5)
        check(has, "P1a room list has a MY MAZE button")
        code = ""
        if has:
            btn.first.click(); t0 = time.time()
            s = wait(lambda: (lambda x: x if x["st"] == "play" else None)(st()), 3)
            check(bool(s), "P1b MY MAZE -> play within 3 s",
                  "%.1fs %r" % (time.time() - t0, st()))
            m = re.search(r"[?&]room=([A-Z0-9_-]+)", A.url)
            code = m.group(1) if m else ""
            check(bool(code), "P1c URL carries the room code", A.url)
            s = st()
            check(s["hudOn"] and "TOWERS 0/4" in s["hud"] and
                  "ATTEMPT 1" in s["hud"] and re.search(r"DOTS \d+%", s["hud"]),
                  "P1d HUD shows TOWERS 0/4 · DOTS n% · ATTEMPT 1", s["hud"])
            info = A.evaluate("() => netConquestInfo()")
            check(info.get("mode") == "conquest" and info.get("seat") == 0
                  and info.get("home") is not None,
                  "P1e netConquestInfo: conquest, seat 0, home seed known", info)
        else:
            print(A.evaluate("() => document.getElementById('menu').innerText"))

        # ---- P2 ----------------------------------------------------------
        if code and not fails:
            time.sleep(1.0)
            A.evaluate("""() => { const h = world.heroes[0], g = world.ghosts[0];
                h.pow = 0; g.x = h.x; g.y = h.y; g.rest = 0; }""")
            s = wait(lambda: (lambda x: x if x["msg"].startswith("ATTEMPT FAILED")
                              else None)(st()), 3)
            check(bool(s) and s["st"] == "cool",
                  "P2a ghost kill -> state cool, overlay ATTEMPT FAILED", st())
            secs = []
            for _ in range(12):
                x = st()
                mm = re.match(r"ATTEMPT FAILED — retry in (\d+) s$", x["msg"])
                if mm: secs.append(int(mm.group(1)))
                if x["menu"]: check(False, "P2b end menu stays shut during cool")
                time.sleep(0.15)
            check(len(secs) >= 3 and secs[0] <= 2 and secs[-1] < secs[0] + 1
                  and min(secs) >= 1 and len(set(secs)) >= 2,
                  "P2b overlay 'ATTEMPT FAILED — retry in <s> s' counts down", secs)
            s = wait(lambda: (lambda x: x if x["st"] == "ready" else None)(st()), 4)
            check(bool(s) and s["att"] == 2 and "ATTEMPT 2" in s["hud"] and
                  "TOWERS 0/4" in s["hud"] and not s["menu"],
                  "P2c after the cooldown: ready, HUD ATTEMPT 2, menu shut", st())
            time.sleep(0.6)
            s1 = st()
            check(s1["st"] == "ready", "P2d world waits for the start key", s1)
            A.keyboard.press("Space")
            s = wait(lambda: (lambda x: x if x["st"] == "play" and
                              x["tick"] > s1["tick"] + 5 else None)(st()), 3)
            check(bool(s), "P2e start key resumes play (ticks run again)", st())

        # ---- P3 ----------------------------------------------------------
        if code and not fails:
            A.evaluate("""() => { world.dots.clear();
                for (const t of world.cq.towers) t.taken = true; }""")
            s = wait(lambda: (lambda x: x if x["msg"] == "THE MAZE IS YOURS"
                              else None)(st()), 4)
            check(bool(s) and s["st"] == "win",
                  "P3a win -> overlay THE MAZE IS YOURS", st())
            def owner():
                with urllib.request.urlopen(
                        f"http://127.0.0.1:{PORT}/debug?room={code}&n=0",
                        timeout=2) as r:
                    d = json.loads(r.read())
                rs = d.get("стаи") or []
                return rs[0].get("owner") if rs else None
            o = wait(owner, 3, 0.3)
            sent = A.evaluate("() => NET.wire.filter(x => x.t === 'conquered').length")
            check(isinstance(o, str) and re.fullmatch(r"[0-9a-f]{8}", o or "")
                  and sent == 1,
                  "P3b relay /debug shows owner (8-hex tag); conquered sent once",
                  "%r · page sent: %r" % (o, A.evaluate(
                      "() => NET.wire.filter(x => x.t === 'conquered')")))
            s = wait(lambda: (lambda x: x if x["menu"] else None)(st()), 6)
            check(bool(s), "P3c end menu opens after the win", st())
            if s:
                txt = A.evaluate("() => document.getElementById('menu').innerText")
                check("MY MAZE" in txt, "P3d menu still offers MY MAZE", txt[:200])

        # ---- P4 ----------------------------------------------------------
        if code:
            B = tab()
            B.goto(BASE + "?room=" + code)
            def refused():
                x = B.evaluate(S)
                mt = B.evaluate("() => document.getElementById('menu').innerText")
                return x if ("PRIVATE MAZE" in x["net"] and x["menu"]
                             and "PRIVATE MAZE" in mt) else None
            s = wait(refused, 5, 0.2)
            check(bool(s), "P4 stranger with the code -> refused banner PRIVATE MAZE",
                  B.evaluate(S))
            # P5: the refused tab opens ITS OWN maze from the same menu (the
            # dead socket is dropped first; a new private code, not A's).
            if s:
                B.get_by_text("MY MAZE", exact=True).first.click()
                s5 = wait(lambda: (lambda x: x if x["st"] == "play" and not x["dead"]
                                   else None)(B.evaluate(S)), 3)
                m5 = re.search(r"[?&]room=([A-Z0-9_-]+)", B.url)
                check(bool(s5) and m5 and m5.group(1) != code and
                      "TOWERS 0/4" in s5["hud"],
                      "P5 refused tab -> MY MAZE plays its own maze", B.url)
        b.close()
finally:
    relay.terminate()
    try: relay.wait(3)
    except Exception: relay.kill()

print("=" * 64)
print("ALL GREEN: MY MAZE plays, fails, retries and wins" if not fails
      else "RED: " + "; ".join(fails))
sys.exit(1 if fails else 0)
