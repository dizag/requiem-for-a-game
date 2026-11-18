# test-rejoin-slow.py — стъпка C от водача (5 Nov 2026): бавен клиент с
# РЕАЛНИ таймери. Бавният канал = wrapper над WebSocket, пуснат ПРЕД
# страницата (add_init_script): всеки кадър закъснява 625 ms на посока
# (round trip 1250 ms = tier-1250), up и down са НЕЗАВИСИМИ FIFO-та —
# правилото от 3 Nov: споделено закъснение = обръщане на реда = фантом.
# Сценарии: S1 — стая с 3 играча, третият е бавен от старта (дали сталът
# на липсващ вход ще закови играта?); S2 — след дупка се завръща ЧЕТВЪРТИ
# на седалката на бавния и е сам бавен (BACK през 1250 ms канал: бавният
# bundle + опашката трябва да минат). Собствен релей :8798.
# Пускане (cwd = проектната директория):
#   <playwright-venv>/bin/python3 test-rejoin-slow.py
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8798")
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")  # за LAN: <IP на хоста>
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")
LAG = 625
# Перфектен FIFO по посока: setTimeout с ЕДНАКЪВ закъснение пази реда.
SLOW = (
  "(() => { if (window.__LAGWS) return; window.__LAGWS = 1;"
  " const LAG = %d; const Nat = window.WebSocket;"
  " function LagWS(url){"
  "   const s = new Nat(url); const w = this;"
  "   Object.defineProperty(w, 'readyState', {get: () => s.readyState});"
  "   w.send = m => { setTimeout(() => { try { if (s.readyState === 1)"
  "     s.send(m); } catch(e){} }, LAG); };"
  "   w.close = () => { try { s.close(); } catch(e){} };"
  "   s.onopen = () => setTimeout(() => { if (w.onopen) w.onopen({}); }, LAG);"
  "   s.onmessage = ev => setTimeout(() => { if (w.onmessage)"
  "     w.onmessage({data: ev.data}); }, LAG);"
  "   s.onclose = () => setTimeout(() => { if (w.onclose) w.onclose({});"
  "     }, LAG);"
  " }"
  " window.WebSocket = LagWS; })();") % LAG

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
               PAC_LOBBY="6000")   # бавният влиза с +1.25 s — лобито чака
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
    def all_play(pages):
        sts = [stat(p) for p in pages]
        return all(s and s["state"] == "play" for s in sts)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            try:
                ts = str(int(time.time()) % 100000)
                # ---- S1: 3 играча, третият е бавен ОТ СТАРТА ----
                ctxA = b.new_context(); ctxA.add_init_script(VIS)
                ctxS = b.new_context(); ctxS.add_init_script(SLOW + VIS)
                A = ctxA.new_page(); B = ctxA.new_page()
                C = ctxS.new_page()
                R1 = "SLW-" + ts + "@3"
                A.goto(BASE + f"?room={R1}", wait_until="domcontentloaded")
                time.sleep(1.0)
                B.goto(BASE + f"?room={R1}", wait_until="domcontentloaded")
                time.sleep(1.0)
                C.goto(BASE + f"?room={R1}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 30 and not all_play([A, B, C]):
                    time.sleep(0.3)
                if not all_play([A, B, C]):
                    fails.append("S1: тройката (1 бавен) не тръгна: "
                                 + str([stat(p) for p in (A, B, C)])[:240])
                else:
                    t1 = stat(A)["tick"]
                    play_pair([A, B, C], 8)
                    t2 = stat(A)["tick"]
                    n, bad = hist_cmp([A, C], 6)
                    sts = [stat(p) for p in (A, B, C)]
                    ok = (all(s and not s["dead"] for s in sts)
                          and t2 > t1 + 20 and bad == 0 and n > 10)
                    pace = (t2 - t1) / 8.0
                    print("S1: бавен 1250ms в старт-трица · темпо "
                          + f"{pace:.1f}" + " тика/сек (здрав ~20) · A тик "
                          + str(t1) + "→" + str(t2) + " · общи " + str(n)
                          + ", дивергенции " + str(bad) + " · живи "
                          + str(sum(1 for s in sts if s and not s["dead"]))
                          + "/3")
                    if not ok:
                        fails.append("S1: бавният закови/разсинхрона игра: "
                                     + str([stat(p) for p in (A, B, C)])[:240])
                # ---- S2: BACK на бавния ЧЕТВЪРТИ след дупка ----
                # Б (бърз, седалка 1) пада; след дупката D (бавен) кацa на
                # мястото му: резервният пакет идва с +625 ms и се реплейте.
                B.close()
                seen_hang = wait_log("увисна", 6)
                seen_free = wait_log("е свободно от тик", 8)
                time.sleep(0.8)
                D = ctxS.new_page()
                D.goto(BASE + f"?room=SLW-{ts}@3&seat=1",
                       wait_until="domcontentloaded")
                seen_resume = wait_log("се възстановява", 12)
                t0 = time.time(); landed = None
                while time.time() - t0 < 20:
                    s = stat(D)
                    if s and s["state"] == "play" and s["hero"] == 1 \
                       and not s["dead"]:
                        landed = s; break
                    time.sleep(0.4)
                if not (seen_hang and seen_free and seen_resume and landed):
                    fails.append("S2: бавният BACK не кацa: " + str({
                        "увисна": seen_hang, "дупка": seen_free,
                        "resume": seen_resume, "D": stat(D)})[:240])
                else:
                    c1 = landed["tick"]
                    play_pair([A, D], 6)
                    n, bad = hist_cmp([A, D], 5)
                    sa, sd = stat(A), stat(D)
                    ok = (sa and sd and not sa["dead"] and not sd["dead"]
                          and sd["tick"] > c1 + 15 and bad == 0 and n > 8)
                    print("S2: BACK през 1250ms канал · D тик "
                          + str(c1) + "→" + str(sd and sd["tick"])
                          + " · общи " + str(n) + ", дивергенции " + str(bad)
                          + " · A жив=" + str(sa and not sa["dead"]))
                    if not ok:
                        fails.append("S2: играта умря/спря/дивергира след"
                                     " бавния BACK: "
                                     + str([stat(p) for p in (A, D)])[:240])
                ctxA.close(); ctxS.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: 1250ms бавен канал не разсинхронизира и не убива"
          " нито старт-трицата, нито BACK-а.")

main()
