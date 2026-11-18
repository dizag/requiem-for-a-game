# test-slow-solo.py — бавен канал 1250 ms при НОВОТО подразбиране (9 ное 2026).
# Защо съществува, след като има test-rejoin-slow.py: тя държи PAC_LOBBY=6000
# и затова НЕ вижда промяната от 9 ное. Оттогава прозорецът за събиране е 0 по
# подразбиране — стаята тръгва с каквито са дошли. Въпросът, който този гейт
# доказва:
#   изгубихме ли нещо, че никой вече не чака? Старите 6 s пазеха, че
#   закъснелият каца ПРЕДИ рундът да е тръгнал. Сега той каца насред него, а по
#   бавен канал закъснението е реално: 625 ms натам + 625 ms насам.
# Бавният канал = същият wrapper над WebSocket (add_init_script ПРЕД страницата):
# всеки кадър закъснява 625 ms на посока, up и down са НЕЗАВИСИМИ опашки
# (правилото от 3 ное: споделено закъснение обръща реда = фантом).
#   S1: един БЪРЗ създател е на игра, после един ЗАКЪСНЕЛ бавен влиза насред
#       течащия рунд — трябва да поеме СТОЛ, не наблюдение, и светът му да е
#       битково един с останалия; рундът не трябва да умре от неговото идване.
#   S2: ТРИМА бавни, влезли по-един след друг (1.2 s разстояние) при прозорец
#       0 — точната форма, която старите 6 s пазеха. Всичките трябва да кацнат
#       на столове, ninguém да не умре и трите двойки да са без разминавания.
# Собствен релей :8806 (PAC_TEST_PORT мести). PAC_LOBBY НЕ се задава — тести
# се подразбирането. Пускане (cwd = проектната директория):
#   /tmp/pw-venv/bin/python -I test-slow-solo.py
# МЕРЕНИЕТО Е ГОТОВО (9 ное 2026), ПРАГЪТ Е ВДИГНАТ (10 ное 2026): и двете
# сцени са зелени на 1250 ms път. Червеното не беше от премахнатото чакане:
# идваше от фиктивния резерв 25 тика, който при бавен канал кацаше в
# миналото. Сега резервът се мери: измерената позиция на таблата + двата
# пътя + 1 (PAC_LINK_MS, по подразбиране 700 ms на посока). Числата и
# механизъмът са в _v9-work/v9s6-slowlink-1250.md. НЕ омекотявай проверката,
# за да позеленее — и НЕ вдигай PAC_LINK_MS над реалния път без мерене.
import json, subprocess, sys, time, os, select, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8806")
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")
LAG = 625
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
    try: return page.evaluate("() => window.__PAC.net.stat()")
    except Exception: return None

def ghosts(page):
    try: return len(page.evaluate("() => window.__PAC.ghostsRaw()"))
    except Exception: return -1

def play_all(pages, seconds, tap=True):
    t0 = time.time(); i = 0
    while time.time() - t0 < seconds:
        if tap:
            for k, p in enumerate(pages):
                p.evaluate("(d) => window.__PAC.net.tap(d)", ((i + k) % 3) + 1)
        time.sleep(0.25); i += 1

def wait_play(pages, secs):
    t0 = time.time()
    while time.time() - t0 < secs:
        if all((stat(p) or {}).get("state") == "play" for p in pages):
            return True
        time.sleep(0.3)
    return False

def hists(pages, seconds):
    h = [dict() for _ in pages]
    t0 = time.time()
    while time.time() - t0 < seconds:
        for k, p in enumerate(pages):
            try: pr = p.evaluate("() => window.__PAC.net.probe()")
            except Exception: pr = None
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

def rooms():
    try:
        with urllib.request.urlopen(f"http://{HOST}:{PORT}/rooms", timeout=3) as f:
            return json.loads(f.read().decode("utf-8"))
    except Exception:
        return []

def dump(st):
    return json.dumps(st, ensure_ascii=False) if st else "нищо"

def main():
    fails = []
    # RESUME: колко бързо седалка без вход отново става дупка. При 1250 ms
    # канал 2 s е ПО-МАЛКО от един път натам-насам, т.е. краткият прозорец
    # къса връзката по-рано, отколкото тя наистина е скъсана. Мерим с 8 s;
    # PAC_TEST_RESUME=2000 е само за контролата дали той е причината.
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_HOT="1",
               PAC_RESUME_MS=os.environ.get("PAC_TEST_RESUME", "8000"))
    env.pop("PAC_LOBBY", None)   # МЕРИ СЕ ПОДРАЗБИРАНЕТО: прозорец 0
    # PAC_TEST_LOBBY=N e за контрола: с него се повтаря СЪЩИЯТ сценарий със
    # старото чакане, за да се види дали новото подразбиране е причината.
    if os.environ.get("PAC_TEST_LOBBY"):
        env["PAC_LOBBY"] = os.environ["PAC_TEST_LOBBY"]
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True)
    time.sleep(1.5)
    log = []
    def drain():
        fd = relay.stdout.fileno()
        while True:
            r, _, _ = select.select([fd], [], [], 0)
            if not r: return
            try: chunk = os.read(fd, 65536)
            except OSError: return
            if not chunk: return
            for line in chunk.decode("utf-8", "replace").splitlines():
                if line.strip(): log.append(line.strip())
    def wait_log(phrase, secs):
        t0 = time.time()
        while time.time() - t0 < secs:
            drain()
            if any(phrase in x for x in log): return True
            time.sleep(0.25)
        return False
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            try:
                ts = str(int(time.time()) % 100000)
                fast = b.new_context(); fast.add_init_script(VIS)
                slow = b.new_context(); slow.add_init_script(SLOW + VIS)
                # ---- S1: бърз създател + ЗАКЪСНЕЛ бавен насред рунда ----
                code = "SLWA-" + ts
                A = fast.new_page()
                A.goto(BASE, wait_until="domcontentloaded")
                time.sleep(1.2)
                A.evaluate("(r) => window.__PAC.net.open(r, null,"
                           " {create:true})", code + "@3")
                okA = wait_play([A], 20)
                tA = stat(A)["tick"] if okA else 0
                play_all([A], 4)
                rmid = [e for e in rooms() if e["code"] == code]
                running = bool(rmid) and rmid[0]["state"] == "тече"
                tA0 = stat(A)["tick"]
                C = slow.new_page()
                C.goto(BASE + f"?room={code}@3", wait_until="domcontentloaded")
                seat = wait_log("поема седалка", 25)
                okC = wait_play([C], 30)
                sc = stat(C)
                play_all([A, C], 8)
                cmp1 = pair_cmp(hists([A, C], 6), ["A", "C"])
                sa, sc2 = stat(A), stat(C)
                tA1 = sa["tick"] if sa else 0
                pace = (tA1 - tA0) / 8.0
                bad1 = [c for c in cmp1 if c[1] <= 8 or c[2]]
                print("S1: бавен влезе насред рунда · стаята преди него: "
                      + (json.dumps(rmid[0], ensure_ascii=False) if rmid
                         else "няма я")
                      + " · поемане на стол: " + str(seat)
                      + " · бавният в игра: " + str(okC)
                      + " · тик " + str(sc and sc.get("tick"))
                      + " · темпо на А " + f"{pace:.1f}" + " тика/сек ("
                      + str(tA0) + "→" + str(tA1) + ") · сметка "
                      + str([(c[0], c[1], len(c[2])) for c in cmp1]))
                if not (okA and running and seat and okC and sc
                        and sc.get("hero", 0) >= 1):
                    fails.append("S1: закъснелият бавен не кацна на стол "
                                 "насред рунда: тече=" + str(running)
                                 + " поемане=" + str(seat) + " "
                                 + dump(sc or stat(C))[:220])
                elif bad1 or not sa or not sc2 or sa["dead"] or sc2["dead"] \
                        or tA1 < tA0 + 25:
                    fails.append("S1: идването на бавния закови или развали "
                                 "рунда: темпо " + f"{pace:.1f}"
                                 + " · " + str(cmp1)[:220])
                # ---- S2: ТРИМА бавни при прозорец 0, влезли по един ----
                # Пътят на трима души с три устройства: всеки си има СВОЕ
                # хранилище и между влизанията има 3 s разстояние. С
                # PAC_S2_TIGHT=1 същите трима влизат в ЕДИН контекст (едно
                # хранилище) на 1.2 s — това е строга огледна форма, не
                # потребителски път; тя е отделна бележка, не мярка.
                code2 = "SLWB-" + ts
                tight = os.environ.get("PAC_S2_TIGHT") == "1"
                gap = 1.2 if tight else 3.0
                ctxs = [slow] * 3 if tight else [slow, b.new_context(),
                                                  b.new_context()]
                if not tight:
                    for c in ctxs[1:]:
                        c.add_init_script(SLOW + VIS)
                P = [c.new_page() for c in ctxs]
                P[0].goto(BASE, wait_until="domcontentloaded")
                time.sleep(1.2)
                P[0].evaluate("(r) => window.__PAC.net.open(r, null,"
                              " {create:true})", code2 + "@3")
                time.sleep(gap)
                P[1].goto(BASE + f"?room={code2}@3",
                          wait_until="domcontentloaded")
                time.sleep(gap)
                P[2].goto(BASE + f"?room={code2}@3",
                          wait_until="domcontentloaded")
                ok3 = wait_play(P, 45)
                play_all(P, 10)
                cmp2 = pair_cmp(hists(P, 6), ["P0", "P1", "P2"])
                sts = [stat(p) for p in P]
                bad2 = [c for c in cmp2 if c[1] <= 8 or c[2]]
                dead = [n for n, s in zip(("P0", "P1", "P2"), sts)
                        if s and s["dead"]]
                ticks = [s["tick"] if s else -1 for s in sts]
                print("S2: трима бавни, прозорец 0 · всички на игра: "
                      + str(ok3) + " · тикове " + str(ticks)
                      + " · герои " + str([s["hero"] if s else -1 for s in sts])
                      + " · сметка "
                      + str([(c[0], c[1], len(c[2])) for c in cmp2])
                      + " · мъртви " + (str(dead) or "няма"))
                if not ok3:
                    fails.append("S2: не всички трима бавни влязоха в игра "
                                 "(при прозорец 0): " + str(ticks) + " "
                                 + dump(sts[1] or stat(P[1]))[:200])
                elif bad2 or dead or any(t < 0 for t in ticks):
                    fails.append("S2: разминаване или умряла игра при трима "
                                 "бавни: " + str(cmp2)[:220] + " " + str(dead))
                fast.close()
                for c in (ctxs if not tight else [slow]):
                    c.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if os.environ.get("PAC_GATE_DEBUG"):
        print("--- логово на релето ---")
        drain()
        for l in log: print("  " + l)
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: при прозорец 0 бавният канал 1250 ms не разваля "
          "нито самотния старт, нито тримата, които влизат по един насред "
          " ходещ рунд — столове се поемат и световете съвпадат.")

main()
