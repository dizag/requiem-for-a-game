# test-4p-leave.py — QA-гейт за искането на собственика (11.11.2026):
# (1) макс. брой играчи е НАЙ-МАЛКО 4; (2) излязъл играч ОСВОБОЖДА слота
# си и друг (или същият) може да влезе и ДА ИГРАЕ. Сценарий:
#   Q1: четирима тръгват по линк (@4, seat 0..3) -> реална 4-геройска игра;
#   Q2: A натиска EXIT GAME (чист изход, изпраща leave) -> стаята продължава
#       на трима, слот 0 е обявен; списъкът на нова страница показва JOIN;
#   Q3: F влиза през JOIN -> каца на седалка 0 като играч (не наблюдател),
#       троен/четиърен кръстосан хаш без разлика;
#   Q4: СЪЩИЯТ A презарежда и влиза отново (резюмето/BACK-а по линк) — или
#       ако прозорецът е изтекъл, нов поемател по същия път. Проверява се
#       че A може ВТОРИ пут да заеме слота си и да играе.
# Собствено реле :8803. Пуска се като останалите:
#   <playwright-venv>/bin/python3 -I test-4p-leave.py
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = os.environ.get("PAC_TEST_PORT", "8803")
BASE = f"http://127.0.0.1:{PORT}/pacman-scroll-maze.html"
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
    # РЕАЛНИ 4 седалки: PAC_N default 16, стая @4 = четирима.
    env = dict(os.environ, PAC_PORT=str(PORT), PAC_HOT="1",
               PAC_RESUME_MS="2000", PAC_LOBBY="8000")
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
                R = "FOUR-" + ts + "@4"
                code = R.split("@")[0]
                JOIN = 'button[data-x="join"][data-code="' + code + '"]'
                # ---- Q1: четирима по линк, реална 4-геройска игра ------
                # Първата страница създава стаята, после идат трима с
                # ОБИКНОВЕН join (?room= без &seat) — както в e2e-то;
                # релето ги слага по първите свободни седалки.
                P = [ctx.new_page() for _ in range(4)]
                P[0].goto(BASE + f"?room={R}",
                          wait_until="domcontentloaded")
                time.sleep(2.0)
                for k in range(1, 4):
                    P[k].goto(BASE + f"?room={R}",
                              wait_until="domcontentloaded")
                    time.sleep(1.2)
                t0 = time.time()
                while time.time() - t0 < 45 and not all_play(P):
                    time.sleep(0.3)
                if not all_play(P):
                    fails.append("Q1: 4-геройската стая не тръгна: "
                                 + str([stat(p) for p in P])[:280])
                else:
                    print("Q1 OK: 4-геройска игра по линк (@4 · seat 0..3)")
                    play_all(P, 6)
                    # ---- Q2: A излиза с EXIT GAME (чист leave) ----------
                    A = P[0]
                    A.click("#bSolo")   # EXIT GAME = leave + menu
                    time.sleep(2.5)
                    drain()
                    sa = stat(A)
                    others = P[1:]
                    if not all_play(others):
                        fails.append("Q2: стаята замръза след изхода на A: "
                                     + str([stat(p) for p in others])[:240])
                    else:
                        print("Q2 OK: A излезе (menu-state "
                              + str((sa or {}).get("state"))
                              + "), тримата продължават")
                        # списъкът на нова страница ТРЯБВА да даде JOIN:
                        F = ctx.new_page()
                        F.goto(BASE, wait_until="domcontentloaded")
                        try:
                            F.wait_for_selector("#menu.show", timeout=8000)
                            F.wait_for_selector(JOIN, state="visible",
                                                timeout=25000)
                        except Exception:
                            fails.append(
                                "Q2: след изхода слотът не се обяви в "
                                "списъка: "
                                + F.inner_text("#menu")[:200])
                        if fails:
                            pass
                        else:
                            # ---- Q3: F поема слота и ИГРАЕ ----------------
                            before = len(log)
                            F.click(JOIN)
                            t0 = time.time(); landed = None
                            while time.time() - t0 < 30:
                                s = stat(F)
                                if s and s["state"] == "play" \
                                   and s["hero"] == 0 and not s["dead"]:
                                    landed = s; break
                                time.sleep(0.4)
                            if not landed:
                                fails.append(
                                    "Q3: F не поема освободения слот 0: "
                                    + str({"land": bool(landed),
                                           "F": stat(F),
                                           "log": log[before:][-4:]})[:300])
                            else:
                                play_all(others + [F], 6)
                                h = hists(others + [F], 5)
                                cmps = pair_cmp(h, ["B", "C", "D", "F"])
                                bad = [c for c in cmps if c[1] <= 8 or c[2]]
                                print("Q3: F на слот 0 · двойки: "
                                      + str([(c[0], c[1], len(c[2]))
                                             for c in cmps]))
                                if bad:
                                    fails.append(
                                        "Q3: F дивергира: " + str(cmps)[:220])
                                # ---- Q4: СЪЩИЯт път се връща -------------
                                # F излиза ЧИСТО по същия път (EXIT GAME) и
                                # СЪЩИЯт линк?seat=0 влиза отново и играе:
                                # слотът е за „друг или същия“, не за първия.
                                F.click("#bSolo")
                                time.sleep(2.0)
                                A3 = ctx.new_page()
                                A3.goto(BASE + f"?room={R}&seat=0",
                                        wait_until="domcontentloaded")
                                t0 = time.time(); back3 = None
                                while time.time() - t0 < 30:
                                    s = stat(A3)
                                    if s and s["state"] == "play" \
                                       and s["hero"] == 0 \
                                       and not s["dead"]:
                                        back3 = s; break
                                    time.sleep(0.4)
                                if not back3:
                                    fails.append(
                                        "Q4: слотът не се взема и от "
                                        "същия път отново: "
                                        + str({"A3": stat(A3),
                                               "BCD": [stat(p) for p
                                                       in others]})[:300])
                                else:
                                    print("Q4 OK: освободеният слот се "
                                          "взема и от друг (F), и от "
                                          "същия път отново")
                ctx.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nGATE GREEN: 4-геройска стая; изход = освободен слот; "
          "друг и същият влизат и играят; хашовете съвпадат.")

main()
