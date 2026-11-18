# test-drop-2tab.py — гейт на самоличноsnata договорка от 3 Nov 2026
# (няма localStorage; самоличност = per-tab CID в паметта).
# Два истински Chromium контекста + СОБСТВЕН релей на :8799 (чист старт;
# логовете му са свидетелство). S1: връзка пада БЕЗ презареждане — сървърът
# трябва да види уисянето, страницата да прекаже сама и resume-то да мине;
# после играта продължава без нито една дивергенция. S2: нова страница
# (нова памет, нов CID) кацa наблюдател и НЕ убива играта.
# Пускане: python test-drop-2tab.py  (нужен е playwright + chromium)
import json, subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8799
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")  # за LAN: <IP на хоста>
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    return page.evaluate("() => window.__PAC.net.stat()")

def probe(page):
    return page.evaluate("() => window.__PAC.net.probe()")

def play_pair(pa, pb, seconds, tap=True):
    t0 = time.time(); i = 0
    while time.time() - t0 < seconds:
        if tap:
            pa.evaluate("(d) => window.__PAC.net.tap(d)", (i % 3) + 1)
            pb.evaluate("(d) => window.__PAC.net.tap(d)", ((i + 1) % 3) + 1)
        time.sleep(0.25); i += 1

def hist_cmp(pages, seconds):
    h = [dict() for _ in pages]
    t0 = time.time()
    while time.time() - t0 < seconds:
        for k, p in enumerate(pages):
            pr = probe(p)
            if pr and pr.get("hist"):
                for pair in pr["hist"]:
                    h[k][pair[0]] = pair[1]
        time.sleep(0.3)
    общи = set(h[0]) & set(h[1])
    грешни = sorted(t for t in общи if h[0][t] != h[1][t])
    return len(общи), len(грешни)

def main():
    fails = []
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT))
    relay = subprocess.Popen(
        ["node", "net-server.js", "--relay"], cwd=HERE, env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    time.sleep(1.5)
    log = []
    def drain():
        while True:
            r, _, _ = select.select([relay.stdout], [], [], 0)
            if not r: return
            line = relay.stdout.readline()
            if not line: return
            log.append(line.strip())
    def wait_log(фраза, secs):
        t0 = time.time()
        while time.time() - t0 < secs:
            drain()
            if any(фраза in x for x in log): return True
            time.sleep(0.25)
        return False
    def both_play(pa, pb):
        sa, sb = stat(pa), stat(pb)
        return sa and sb and sa["state"] == "play" and sb["state"] == "play"
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            try:
                # ---- S1: паднала връзка без reload → авто-прибиране ----
                ctxA = b.new_context(); ctxB = b.new_context()
                ctxA.add_init_script(VIS); ctxB.add_init_script(VIS)
                A = ctxA.new_page(); B = ctxB.new_page()
                A.goto(BASE, wait_until="domcontentloaded")
                B.goto(BASE, wait_until="domcontentloaded")
                time.sleep(1.2)
                ROOM = "DROP1-" + str(int(time.time()) % 100000)
                A.evaluate("(r) => window.__PAC.net.open(r)", ROOM)
                time.sleep(0.6)
                B.evaluate("(r) => window.__PAC.net.open(r)", ROOM)
                t0 = time.time()
                while time.time() - t0 < 25 and not both_play(A, B):
                    time.sleep(0.3)
                if not both_play(A, B):
                    fails.append("S1: няма синхронен старт на два таба")
                else:
                    play_pair(A, B, 6)
                    t_before = stat(A)["tick"]
                    # Връзката на А пада. Страницата е ЖИВА — паметта ѝ е
                    # на мястото; тя трябва сама да се прекажи и поиска
                    # седалката си. Доказва се от логовете НА СЪРВЪРА.
                    A.evaluate("() => { NET.ws.close(); return true; }")
                    seen_hang = wait_log("увисна", 4)
                    seen_resume = wait_log("се възстановява", 6)
                    time.sleep(1.5)
                    play_pair(A, B, 6)
                    n, bad = hist_cmp([A, B], 4)
                    sa, sb = stat(A), stat(B)
                    ok = (seen_hang and seen_resume and sa and sb
                          and not sa["dead"] and not sb["dead"]
                          and sa["tick"] > t_before + 20
                          and sb["tick"] > t_before + 20 and bad == 0
                          and n > 10)
                    print("S1: уисянето видяно=" + str(seen_hang)
                          + " · resume мина=" + str(seen_resume) + " · тик "
                          + str(t_before) + "→" + str(sa and sa["tick"])
                          + "/" + str(sb and sb["tick"]) + " · общи "
                          + str(n) + ", дивергенции " + str(bad))
                    if not ok:
                        fails.append("S1: " + ("resume не мина"
                                  if not seen_resume
                                  else "играта умря или дивергира"))
                for c in (ctxA, ctxB): c.close()
                time.sleep(0.4)

                # ---- S2: нова страница (нов CID) ≠ бившият играч ----
                ctxC = b.new_context(); ctxD = b.new_context()
                ctxC.add_init_script(VIS); ctxD.add_init_script(VIS)
                C = ctxC.new_page(); D = ctxD.new_page()
                C.goto(BASE, wait_until="domcontentloaded")
                D.goto(BASE, wait_until="domcontentloaded")
                time.sleep(1.2)
                ROOM2 = "DROP2-" + str(int(time.time()) % 100000)
                C.evaluate("(r) => window.__PAC.net.open(r)", ROOM2)
                time.sleep(0.6)
                D.evaluate("(r) => window.__PAC.net.open(r)", ROOM2)
                t0 = time.time()
                while time.time() - t0 < 25 and not both_play(C, D):
                    time.sleep(0.3)
                if not both_play(C, D):
                    fails.append("S2: базовата игра не тръгна")
                else:
                    play_pair(C, D, 4)
                    D.close()                 # играч 2 напуска окончателно
                    time.sleep(4.0)
                    E = ctxD.new_page()       # нова памет, нула знания
                    E.goto(BASE, wait_until="domcontentloaded")
                    time.sleep(1.0)
                    E.evaluate("(r) => window.__PAC.net.open(r)", ROOM2)
                    seen_obs = wait_log("наблюдател без седалка", 8)
                    play_pair(C, E, 6)
                    sc, se = stat(C), stat(E)
                    ok = (seen_obs and sc and se and not sc["dead"]
                          and not se["dead"] and sc["state"] == "play"
                          and sc["tick"] > 30)
                    print("S2: наблюдателят кацa=" + str(seen_obs)
                          + " · C=" + json.dumps(sc, ensure_ascii=False)[:110]
                          + " · E=" + json.dumps(se, ensure_ascii=False)[:110])
                    if not ok:
                        fails.append("S2: новият посетител умря или уби играта")
                for c in (ctxC, ctxD): c.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: прибиране без reload · нов посетител = наблюдател"
          " · 0 дивергенции.")

main()
