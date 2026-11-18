# test-rejoin-url.py — гейт на Етап B входа (2026-11-05): мрежата тръгва
# ОТ САМИЯ линк ?room=CODE[&seat=N], без модал и без харнес-куки. Това е
# пътят на ИСТИНСКИЯ browser: boot → URLSearchParams → netStart (join или
# resume). S1: двама играчи по линк, вторият пада, прозорецът изтича, и
# ТРЕТА страница се качва на неговата седалка по линк (?seat=1 = BACK) —
# клавишите и хешовете се сравняват с живия играч. S2: третa страница без
# seat = наблюдател, не убива стаята. S3: грешен ?seat = банер (dead),
# стаята не умира. Собствен релей на :8797 (чист старт), PAC_RESUME_MS=2000
# за бърз прозорец. Пускане (cwd = проектната директория):
#   <playwright-venv>/bin/python3 test-rejoin-url.py
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8797")
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")  # за LAN: <IP на хоста>
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    return page.evaluate("() => window.__PAC.net.stat()")

def play_pair(pages, seconds, tap=True):
    t0 = time.time(); i = 0
    while time.time() - t0 < seconds:
        if tap:
            for k, p in enumerate(pages):
                p.evaluate("(d) => window.__PAC.net.tap(d)", ((i + k) % 3) + 1)
        time.sleep(0.25); i += 1

def hist_cmp(pages, seconds):
    h = [dict() for _ in pages]
    t0 = time.time()
    while time.time() - t0 < seconds:
        for k, p in enumerate(pages):
            pr = p.evaluate("() => window.__PAC.net.probe()")
            if pr and pr.get("hist"):
                for pair in pr["hist"]:
                    h[k][pair[0]] = pair[1]
        time.sleep(0.3)
    common = set(h[0]) & set(h[1])
    bad = sorted(t for t in common if h[0][t] != h[1][t])
    return len(common), len(bad)

def main():
    fails = []
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_RESUME_MS="2000",
               PAC_LOBBY="800")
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
    def wait_log(phrase, secs):
        t0 = time.time()
        while time.time() - t0 < secs:
            drain()
            if any(phrase in x for x in log): return True
            time.sleep(0.25)
        return False
    def both_play(pages):
        sts = [stat(p) for p in pages]
        return all(s and s["state"] == "play" for s in sts)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            try:
                # ---- S1: линк-двойка + BACK по линк след дупка ----
                ctxA = b.new_context(); ctxB = b.new_context()
                ctxC = b.new_context()
                for c in (ctxA, ctxB, ctxC): c.add_init_script(VIS)
                A = ctxA.new_page(); B = ctxA.new_page()
                R1 = "URL1-" + str(int(time.time()) % 100000)
                # Двата линка се отварят с ~1 s разлика — изцяло през
                # boot-входа, без никоя харнес-кука.
                A.goto(BASE + f"?room={R1}", wait_until="domcontentloaded")
                time.sleep(1.0)
                B.goto(BASE + f"?room={R1}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 25 and not both_play([A, B]):
                    time.sleep(0.3)
                if not both_play([A, B]):
                    fails.append("S1: линк-двойката не тръгна: "
                                 + str([stat(p) for p in (A, B)])[:220])
                else:
                    play_pair([A, B], 5)
                    t_before = stat(A)["tick"]
                    B.close()                       # реален drop на таб
                    seen_hang = wait_log("увисна", 6)
                    seen_free = wait_log("е свободно от тик", 8)
                    time.sleep(0.8)                 # дупката да се устои
                    C = ctxC.new_page()
                    C.goto(BASE + f"?room={R1}&seat=1",
                           wait_until="domcontentloaded")
                    seen_resume = wait_log("се възстановява", 10)
                    t0 = time.time(); landed = None
                    while time.time() - t0 < 12:
                        s = stat(C)
                        if s and s["state"] == "play" and s["hero"] == 1 \
                           and not s["dead"]:
                            landed = s; break
                        time.sleep(0.4)
                    ok0 = (seen_hang and seen_free and seen_resume and landed)
                    if not ok0:
                        fails.append("S1: BACK не кацa " + str({
                            "увисна": seen_hang, "дупка": seen_free,
                            "resume": seen_resume, "C": stat(C)}))
                    else:
                        c1 = landed["tick"]
                        play_pair([A, C], 6)
                        n, bad = hist_cmp([A, C], 4)
                        sa, sc = stat(A), stat(C)
                        ok = (sa and sc and not sa["dead"] and not sc["dead"]
                              and sa["tick"] > t_before + 20
                              and sc["tick"] > c1 + 20 and bad == 0 and n > 10)
                        print("S1: дупка видяна=" + str(seen_hang and seen_free)
                              + " · resume=" + str(seen_resume)
                              + " · A тик " + str(t_before) + "→"
                              + str(sa and sa["tick"]) + " · C тик "
                              + str(c1) + "→" + str(sc and sc["tick"])
                              + " ·hero=1 · общи " + str(n)
                              + ", дивергенции " + str(bad))
                        if not ok:
                            fails.append("S1: играта умря, спря или "
                                         "дивергира след BACK")
                for c in (ctxA, ctxC): c.close()
                time.sleep(0.4)

                # ---- S2: трет URL страница без seat = наблюдател ----
                ctxD = b.new_context()
                ctxD.add_init_script(VIS)
                D = ctxD.new_page(); E = ctxD.new_page()
                R2 = "URL2-" + str(int(time.time()) % 100000)
                D.goto(BASE + f"?room={R2}", wait_until="domcontentloaded")
                time.sleep(1.0)
                E.goto(BASE + f"?room={R2}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 25 and not both_play([D, E]):
                    time.sleep(0.3)
                if not both_play([D, E]):
                    fails.append("S2: базовата двойка не тръгна")
                else:
                    play_pair([D, E], 4)
                    W = ctxD.new_page()            # трети по линк, без seat
                    W.goto(BASE + f"?room={R2}",
                           wait_until="domcontentloaded")
                    seen_obs = wait_log("наблюдател без седалка", 10)
                    play_pair([D, W], 5)
                    sd, sw = stat(D), stat(W)
                    ok = (seen_obs and sd and sw and not sd["dead"]
                          and not sw["dead"] and sw["state"] == "play"
                          and sw["tick"] > 0)
                    print("S2: наблюдател по линк=" + str(seen_obs)
                          + " · W=" + str(sw)[:120])
                    if not ok:
                        fails.append("S2: наблюдателят умря или уби стаята")
                    # ---- S3: грешен ?seat = банер, не примка/смърт ----
                    X = ctxD.new_page()
                    X.goto(BASE + f"?room={R2}&seat=9",
                           wait_until="domcontentloaded")
                    time.sleep(3.0)
                    sx, sd2 = stat(X), stat(D)
                    ok = (sx and sx["dead"] and sd2 and not sd2["dead"]
                          and sd2["state"] == "play")
                    print("S3: отказ без примка=" + str(ok)
                          + " · X=" + str(sx)[:120])
                    if not ok:
                        fails.append("S3: грешен seat не даде чист отказ "
                                     "или уби стаята: " + str(sx)[:160])
                ctxD.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: мрежата тръгва от линка · BACK по ?seat · "
          "наблюдател и отказ без смърт на стаята.")

main()
