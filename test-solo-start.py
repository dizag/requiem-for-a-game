# test-solo-start.py — гейт «самият създател не чака никой» (9 ное 2026).
# Как беше: страницата мълчеше 3 s, после релето бавеше до PAC_LOBBY от
# раждането на стаята. Един човек, който си е направил нов мазе, гледаше черен
# екран «ЧАКАМЕ СТАРТА НА МАЗЕТО» до 10 s — без игра и без призраци на дъската.
# Как трябва да е: влизаш в своя мазе и играеш веднага; другите влизат и
# излизат по всяко време, докато първият играе.
#   P1: ЕДИН таб създава стая от 3 места (пътят на копчето «НОВ МАЗЕ»,
#       create:true) и е на ИГРА под 2.0 s. На дъската има призраци, собст-
#       веният му герой е жив, а масата е 1 жив + 2 обявени дупки.
#   P2: след ~5 s самотна игра втори таб влиза по линка в СЪЩАТА стая.
#       Преди да влезе, огледът /rooms вече казва «тече» — тоест кацва насред
#       течащ рунд, не на готова маса (това е смисълът на проверката, не
#       надпреварата с часовника). Кацва на СТОЛ, не на наблюдение, и релето
#       пише „поема седалка … насред рунд“ — мъртва проверка без тези думи
#       би скрила тихо свиване до наблюдател.
#   P3: двата свята по общите тикове са битково еднакви (0 разлики), никой не
#       умира и рундът не спира по време на догонването.
#   P4: вторият напуска (затваря таблото) — стаята не умира; след паузата трети
#       влиза на неговото място и също хрумва в един и същ свят.
# Собствен релей :8805 (PAC_TEST_PORT мести). ПРОЗОРЕЦЪТ ЗА ЛОБИ НЕ СЕ ЗАДАВА:
# тести се точно новото подразбиране (0); ако е зададено в обкръжението, се
# маха тук. Пускане (cwd = проектната директория):
#   /tmp/pw-venv/bin/python -I test-solo-start.py
import json, subprocess, sys, time, os, select, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8805")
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

def ghosts(page):
    try: return len(page.evaluate("() => window.__PAC.ghostsRaw()"))
    except Exception: return -1

def pats(page):
    """Жив/мъртъв по местата, като низ: '100' = само първият е жив."""
    p = probe(page)
    if not p or not p.get("hs"): return "?"
    return "".join(str(int(x[2])) for x in p["hs"])

def to_play(page, secs):
    """Време от сега до първия игрален тик + колко от него е на готовност
    (черният екран). (None, ...) = не тръгна."""
    t0 = time.time(); ready = 0.0
    while time.time() - t0 < secs:
        s = stat(page)
        if s and s["state"] == "play":
            return time.time() - t0, ready
        if s: ready += 0.06
        time.sleep(0.06)
    return None, ready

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
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_HOT="1",
               PAC_RESUME_MS="2000")
    env.pop("PAC_LOBBY", None)   # тества се подразбирането, не заемано
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True)
    time.sleep(1.5)
    log = []
    def drain():
        """Всичко, което релето е изписало дотук. Чете СУРОТО копие с os.read,
        не буферирания поток: изборът (select) върху текстовия поток лъже,
        когато редовете си стоят вътре в буфера, и тогава думата се изпуска —
        хванах го при първото пускане на този гейт."""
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
                ctx = b.new_context(); ctx.add_init_script(VIS)
                code = "SOLO-" + str(int(time.time()) % 100000)
                # ---- P1: един човек, сам, си прави мазе ----
                A = ctx.new_page()
                A.goto(BASE, wait_until="domcontentloaded")
                time.sleep(1.2)
                A.evaluate("(r) => window.__PAC.net.open(r, null,"
                           " {create:true})", code + "@3")
                t_play, t_ready = to_play(A, 25)
                p1 = probe(A); nghost = ghosts(A); pat1 = pats(A)
                print("P1: сам в мазе от 3 места · до играта "
                      + ("НЯМА" if t_play is None
                         else str(round(t_play, 2)) + " s")
                      + " · от тях на готовност " + str(round(t_ready, 2))
                      + " s · призраци " + str(nghost) + " · герои " + pat1)
                if t_play is None:
                    fails.append("P1: самият създател изобщо не влезе в игра: "
                                 + dump(stat(A))[:200])
                elif t_play > 2.0:
                    fails.append("P1: бавно (" + str(round(t_play, 2))
                                 + " s) — връна се или 3-секундното мълчание "
                                 "на страницата, или прозорецът на релето")
                elif nghost < 1:
                    fails.append("P1: на дъската няма нито един призрак ("
                                 + str(nghost) + ") — мазето не е за игра")
                elif pat1 != "100":
                    fails.append("P1: масата не е 1 жив + 2 обявени дупки, а „"
                                 + pat1 + "“")
                else:
                    # ---- P2: втори кацва насред течащ рунд ----
                    play_all([A], 5)
                    tA0 = stat(A)["tick"]
                    patS = pats(A)
                    rmid = [e for e in rooms() if e["code"] == code]
                    running = bool(rmid) and rmid[0]["state"] == "тече"
                    B = ctx.new_page()
                    B.goto(BASE + f"?room={code}@3",
                           wait_until="domcontentloaded")
                    got_seat = wait_log("поема седалка", 20)
                    t0 = time.time(); lB = None
                    while time.time() - t0 < 20:
                        s = stat(B)
                        if s and s["state"] == "play" and s["hero"] >= 1 \
                           and not s["dead"]:
                            lB = s; break
                        time.sleep(0.4)
                    print("P2: стаята ПРЕДИ втория: "
                          + (json.dumps(rmid[0], ensure_ascii=False) if rmid
                             else "няма я в списъка")
                          + " · герои " + patS + " · поемане на стол: "
                          + str(got_seat) + " · вторият: "
                          + (dump(lB) if lB else "НЕ КАЦНА · " + dump(stat(B))[:160]))
                    if not (running and got_seat and lB):
                        fails.append("P2: вторият не влезе насред рунда: "
                                     "течаше=" + str(running)
                                     + " поемане=" + str(got_seat) + " "
                                     + dump(lB or stat(B))[:200])
                    else:
                        # ---- P3: един и същ свят и при двамата ----
                        play_all([A, B], 6)
                        cmps = pair_cmp(hists([A, B], 5), ["A", "B"])
                        sa, sb = stat(A), stat(B)
                        tA1 = sa["tick"] if sa else 0
                        bad = [c for c in cmps if c[1] <= 8 or c[2]]
                        print("P3: кръстосана сметка "
                              + str([(c[0], c[1], len(c[2])) for c in cmps])
                              + " · тик на А " + str(tA0) + "→" + str(tA1)
                              + " · мъртви "
                              + (str([n for n, s in (("A", sa), ("B", sb))
                                      if s and s["dead"]]) or "няма"))
                        if bad or not sa or not sb or sa["dead"] or sb["dead"] \
                           or tA1 < tA0 + 25:
                            fails.append("P3: световете се разминават или "
                                         "играта умря: " + str(cmps)[:220])
                        # ---- P4: вторият напуска, трети идва на мястото ----
                        else:
                            B.close()
                            time.sleep(4.0)
                            C = ctx.new_page()
                            C.goto(BASE + f"?room={code}@3",
                                   wait_until="domcontentloaded")
                            t0 = time.time(); lC = None
                            while time.time() - t0 < 20:
                                s = stat(C)
                                if s and s["state"] == "play" and s["hero"] >= 1:
                                    lC = s; break
                                time.sleep(0.4)
                            play_all([A, C], 5)
                            cmp2 = pair_cmp(hists([A, C], 4), ["A", "C"])
                            sa2, sc2 = stat(A), stat(C)
                            bad2 = [c for c in cmp2 if c[1] <= 8 or c[2]]
                            print("P4: третият на мястото на втория: "
                                  + (dump(lC) if lC
                                     else "НЕ КАЦНА · " + dump(stat(C))[:160])
                                  + " · А " + dump(sa2)[:110]
                                  + " · сметка "
                                  + str([(c[0], c[1], len(c[2])) for c in cmp2]))
                            if not lC:
                                fails.append("P4: третият не намери стол, след "
                                             "като вторият си отиде: "
                                             + dump(stat(C))[:200])
                            elif bad2 or not sa2 or not sc2 or sa2["dead"]:
                                fails.append("P4: напускането или влизането "
                                             "развали играта: "
                                             + str(cmp2)[:220])
                ctx.close()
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
    print("\nГАТЕЛ ЗЕЛЕН: самият създател играе веднага с призраци на дъската,"
          " вторият влиза насред течащия рунд и хрумва в същия свят, вторият"
          " си отива и третият заема мястото му — 0 разлики.")

main()