# test-3p-chain.py — пакетираният e2e_3p_browser (опция D от водача v7,
# 5 Nov 2026). ЦЯЛАТА верига в ЕДНО само-съдържащо се пускане, стая @3:
#   трима по линк (A бърз = седалка 0, B бърз = седалка 1, C бавен =
#   седалка 2) -> реална капка на B -> прозорецът тича -> дупка -> BACK на
#   ЧЕТВЪРТИ (бавен D) на седалка 1 -> играта продължава ЖИВА с трима на
#   картата (A, C, D) + кръстосана хеш-сметка на ВСИЧКИ двойки -> наблюдател
#   (пето таби) каца насред безверието и стаята е жива.
# Каквото двата отделни гейта (test-rejoin-url.py / test-rejoin-slow.py) НЕ
# правят: след BACK и трите герои са на картата едновременно с три-посочна
# проверка. Ако съществува скрит 3-срещу-3 desync, той е ТОТУК, не по
# кацанията. Продуктов код не се пипа. Собствен релей :8795
# (PAC_TEST_PORT го мести). Пускане (cwd = проектната директория):
#   <playwright-venv>/bin/python3 test-3p-chain.py
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8795")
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
    try:
        return page.evaluate("() => window.__PAC.net.stat()")
    except Exception:
        return None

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
            try:
                pr = p.evaluate("() => window.__PAC.net.probe()")
            except Exception:
                pr = None
            if pr and pr.get("hist"):
                for pair in pr["hist"]:
                    h[k][pair[0]] = pair[1]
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
                ctxF = b.new_context(); ctxF.add_init_script(VIS)
                ctxS = b.new_context(); ctxS.add_init_script(SLOW + VIS)
                R = "CHN-" + ts + "@3"
                # ---- P1: тройката по линк; C е бавен от старта ----
                A = ctxF.new_page(); B = ctxF.new_page()
                C = ctxS.new_page()
                A.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                time.sleep(1.0)
                B.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                time.sleep(1.0)
                C.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 35 and not all_play([A, B, C]):
                    time.sleep(0.3)
                if not all_play([A, B, C]):
                    fails.append("P1: тройката по линк не тръгна: "
                                 + str([stat(p) for p in (A, B, C)])[:240])
                else:
                    # ---- P2: капка на бързия B, дупка, бавен BACK на D ----
                    play_all([A, B, C], 8)
                    tGap0 = stat(A)["tick"]        # тик на А преди капката
                    B.close()
                    seen_hang = wait_log("увисна", 6)
                    seen_free = wait_log("е свободно от тик", 8)
                    time.sleep(0.8)                # дупката да се устои
                    D = ctxS.new_page()
                    D.goto(BASE + f"?room={R}&seat=1",
                           wait_until="domcontentloaded")
                    seen_resume = wait_log("се възстановява", 12)
                    t0 = time.time(); landed = None
                    while time.time() - t0 < 20:
                        s = stat(D)
                        if s and s["state"] == "play" and s["hero"] == 1 \
                           and not s["dead"]:
                            landed = s; break
                        time.sleep(0.4)
                    if not (seen_hang and seen_free and seen_resume
                            and landed):
                        fails.append("P2: бавният BACK не кацa: " + str({
                            "увисна": seen_hang, "дупка": seen_free,
                            "resume": seen_resume, "D": stat(D)})[:240])
                    else:
                        # ---- P3: играта продължава ЖИВА с трима + наблюдател
                        # вътре; кръстосана хеш-сметка на всички двойки ----
                        W = ctxF.new_page()
                        W.goto(BASE + f"?room={R}",
                               wait_until="domcontentloaded")
                        seen_obs = wait_log("наблюдател без седалка", 10)
                        t0 = time.time()
                        while time.time() - t0 < 15 and not all_play(
                                [A, C, D, W]):
                            time.sleep(0.3)
                        play_all([A, C, D, W], 6)
                        h = hists([A, C, D], 6)
                        cmps = pair_cmp(h, ["A", "C", "D"])
                        sts = {n: stat(p) for n, p in
                               [("A", A), ("C", C), ("D", D), ("W", W)]}
                        tGap1 = sts["A"]["tick"]
                        bad_cmp = [c for c in cmps if c[1] <= 8 or c[2]]
                        alive = [n for n, s in sts.items()
                                 if not (s and not s["dead"])]
                        ok_obs = (seen_obs and sts["W"]
                                  and sts["W"]["state"] == "play"
                                  and not sts["W"]["dead"])
                        pace = (tGap1 - tGap0) / (time.time() - t0 + 14.0)
                        print("P3: темпо след BACK ~" + f"{pace:.1f}"
                              + " тика/сек · A тик " + str(tGap0) + "→"
                              + str(tGap1) + " · двойки: "
                              + str([(c[0], c[1], len(c[2])) for c in cmps])
                              + " · наблюдател=" + str(ok_obs)
                              + " · мъртви: " + (str(alive) if alive
                                                  else "няма"))
                        ok = (not bad_cmp and ok_obs and not alive
                              and tGap1 > tGap0 + 25)
                        if not ok:
                            fails.append(
                                "P3: веригата умря/спря/дивергира след BACK: "
                                + str(cmps)[:200] + " " + str(alive))
                ctxF.close(); ctxS.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: цялата верига (тройка по линк -> капка -> бавен "
          "BACK -> игра с трима + наблюдател) е без дивергенции.")

main()
