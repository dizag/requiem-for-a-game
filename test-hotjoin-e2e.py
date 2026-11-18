# test-hotjoin-e2e.py — MODEL E e2e-гейт (Handoff v7, втора част).
# Доказва ГОРЕЩИЯ вход на НОВ играч в HOT стая 2/3 с обявена дупка:
#   P1: HOT релето (+A, B по линк @3) -> стаята тръгва 2/3; дупката е
#       ПРАВИЛОТО от тик 0 (V-обявена), кръстосан хеш A<->B е чист И
#       преди да е дошъл четвърти.
#   P2: D (НОВ играч, никога не е бил на седалка 2) кацва ?room=&seat=2
#       насред течащ рунд -> резюме-бундъл -> реплей -> preload.
#   P3: възкресението става на ОБЩ тик `at` от BACK-а (не по часовник на
#       влизането): героят на D е жив ЕДНАКЪВ на трите реплики; после
#       кръстосана хеш-сметка A<->B, A<->D, B<->D с реални натискания
#       на D. Дивергенция = червено (гардът е зареден: жив/мъртъв hero
#       влиза в tickHash; разминаване at = гарантиран червен).
# Собствен релей :8799 (PAC_TEST_PORT мести). Пускане (cwd = проектната):
#   <playwright-venv>/bin/python3 test-hotjoin-e2e.py
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8799")
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")  # за LAN: <IP на хоста>
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    try:
        return page.evaluate("() => window.__PAC.net.stat()")
    except Exception:
        return None

def probe(page):
    try:
        return page.evaluate("() => window.__PAC.net.probe()")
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
            pr = probe(p)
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
                ctx = b.new_context(); ctx.add_init_script(VIS)
                ts = str(int(time.time()) % 100000)
                R = "HOT-" + ts + "@3"
                # ---- P1: HOT стая 2/3 — дупката е обявена, неausgeglichen
                A = ctx.new_page(); B = ctx.new_page()
                A.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                time.sleep(1.0)
                B.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 35 and not all_play([A, B]):
                    time.sleep(0.3)
                if not all_play([A, B]):
                    fails.append("P1: HOT 2/3 не тръгна: "
                                 + str([stat(p) for p in (A, B)])[:240])
                else:
                    play_all([A, B], 6)
                    h2 = hists([A, B], 4)
                    c2 = pair_cmp(h2, ["A", "B"])
                    bad2 = [c for c in c2 if c[1] <= 8 or c[2]]
                    # дупката живее: hero2 трябва да е МЪРТЪВ и по двете
                    pA = probe(A)
                    hole_dead = pA and pA.get("hs") and pA["hs"][2][2] == 0
                    print("P1: 2/3 с дупка · двойки: "
                          + str([(c[0], c[1], len(c[2])) for c in c2])
                          + " · дупка-герой мъртъв: " + str(hole_dead))
                    if bad2 or not hole_dead:
                        fails.append("P1: фазата с дупка дивергира: "
                                     + str(c2)[:200] + " dead=" + str(hole_dead))
                    # ---- P2: НОВ играч D кацва на дупката насред рунда
                    D = ctx.new_page()
                    D.goto(BASE + f"?room={R}&seat=2",
                           wait_until="domcontentloaded")
                    seen_resume = wait_log("възстановява", 12)
                    t0 = time.time(); landed = None
                    while time.time() - t0 < 25:
                        s = stat(D)
                        if s and s["state"] == "play" and s["hero"] == 2 \
                           and not s["dead"]:
                            landed = s; break
                        time.sleep(0.4)
                    if not (seen_resume and landed):
                        fails.append("P2: горещият вход не кацна: " + str({
                            "resume": seen_resume, "D": stat(D)})[:240])
                    else:
                        # ---- P3: общ тик на възкресение + игра с трима
                        t0 = time.time(); revived = False
                        while time.time() - t0 < 15:
                            prs = [probe(p) for p in (A, B, D)]
                            if all(pr and pr.get("hs") and pr["hs"][2][2] == 1
                                   for pr in prs):
                                revived = True; break
                            if any(pr and pr.get("dead") for pr in prs):
                                break
                            time.sleep(0.4)
                        tGap0 = stat(A)["tick"]
                        # P3b: IDLE фаза — стаята е ГОРЕЩА (A/B пипат), D е
                        # жив и НЕ натиска. Пинване на стрийма при join
                        # (грешен модел) се разкрива тук: при input-time
                        # pin (вярния) хешовете на трите двойки остават
                        # чисти и следIdle-а. Праг 25 тика = гардът да е
                        # сигурно захранен, не случайно хрупнат.
                        play_all([A, B], 7)
                        s_idle = stat(A)
                        idle_ticks = (s_idle["tick"] - tGap0) if s_idle else 0
                        print("P3b: D idle " + str(idle_ticks) + " тика")
                        if idle_ticks < 25:
                            fails.append("P3b: idle фазата е под 25 тика ("
                                         + str(idle_ticks) + ") — вариантът "
                                         "не е тестван")
                        play_all([A, B, D], 6)
                        h = hists([A, B, D], 6)
                        cmps = pair_cmp(h, ["A", "B", "D"])
                        sts = {n: stat(p) for n, p in
                               [("A", A), ("B", B), ("D", D)]}
                        tGap1 = sts["A"]["tick"]
                        bad_cmp = [c for c in cmps if c[1] <= 8 or c[2]]
                        dead = [n for n, s in sts.items() if s and s["dead"]]
                        print("P3: гръмна с общ тик: " + str(revived)
                              + " · A тик " + str(tGap0) + "→" + str(tGap1)
                              + " · двойки: "
                              + str([(c[0], c[1], len(c[2])) for c in cmps])
                              + " · мъртви: " + (str(dead) if dead else "няма"))
                        ok = (revived and not bad_cmp and not dead
                              and tGap1 > tGap0 + 25)
                        if not ok:
                            fails.append("P3: горещият вход дивергира/умря: "
                                         + str(cmps)[:200] + " " + str(dead)
                                         + " revived=" + str(revived))
                ctx.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: HOT 2/3 с обявена дупка -> горещ вход на НОВ D "
          "-> общо възкресение -> игра с трима без нито една хеш-разлика.")

main()
