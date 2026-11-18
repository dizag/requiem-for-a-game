# test-pvp-kill.py — гейт: изяден от играч с енерджер играч ТРЯБВА да разбере.
#
# До 11.11 смъртта от смесена двойка (П1 с енерджер допира П2 без) беше
# МЪЛЧАЛИВА: жертвата губеше героя си и нищо не я сигнализираше. Сега:
# сив труп + червена лента "ЗАГИБНАХТЕ ОТ П1 с енерджър" + бипване +
# след 8 s автоматичен изход (netExit освобождава седалката).
#
# СЦЕНАРИЙ (чист линк — дефектът не е мрежов):
#  P1 два таба кацат на седалки 0/1 и ИГРАЯТ (tick > 40 — живо sim, не
#     замръзнал свят: при стотни тикове killCheck не се трупа, а при
#     блокирал двойки с фрийз убийството закъснява — тичаме живото).
#  P2 ЕДНАКВА инжекция във двата таба: П2 точно ВЪРХУ П1 + енерджер 8000.
#  P3 жертвата (i) вижда смъртта си до 6 s (alive=false + текст с името
#     на убиеца), (ii) до 11 s ИзЛИЗА САМА (нетExit извикан >=1 + URL без
#     room), (iii) убиецът продължава да играе (аята не умира с трупа).
import subprocess, sys, time, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8796")
BASE = f'http://127.0.0.1:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = "Object.defineProperty(document,'visibilityState',{get:()=>'visible'});"

fails = []
def fail(msg):
    print("ПРОБЛЕМ: " + msg); fails.append(msg)

def stat(page):
    return page.evaluate("() => { try { return window.__PAC.net.stat() }"
                         "catch(e){ return null } }")

relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE,
                         env=dict(os.environ, PAC_DEBUG_OPEN="1", PORT=PORT, PAC_PORT=PORT,
                                  PAC_RESUME_MS="2000", PAC_LOBBY="6000"),
                         stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
time.sleep(0.4)
import urllib.request
for _ in range(40):
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{PORT}/rooms", timeout=1).read()
        break
    except Exception:
        if relay.poll() is not None:
            print("RELAY мъртъв при стартиране"); sys.exit(1)
        time.sleep(0.2)
try:
    ts = int(time.time())
    room = "PVPK-" + str(ts) + "@2"
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True)
        def tab():
            ctx = b.new_context(viewport={"width": 320, "height": 480})
            ctx.add_init_script(VIS)
            pg = ctx.new_page()
            pg.set_default_timeout(30000)
            return pg
        K = tab(); V = tab()          # K = убиец (седалка 0), V = жертва
        K.goto(BASE + "?room=" + room)
        time.sleep(1.5); V.goto(BASE + "?room=" + room)

        # ---- P1: двамата са на седалки и симулацията ЖИВА ----
        t0 = time.time(); landed = False
        while time.time() - t0 < 30:
            sk, sv = stat(K), stat(V)
            if (sk and sv and sk.get("state") == "play" and sv.get("state") == "play"
                    and sk.get("hero") == 0 and sv.get("hero") == 1
                    and sk.get("tick", 0) > 40):
                landed = True; break
            time.sleep(0.5)
        if not landed:
            fail("P1: няма ЖИВА игра на двете седалки за 30 s: %r %r"
                 % (stat(K), stat(V)))
        else:
            print("P1: жива игра на двете седалки (tick %d) след %.1f s"
                  % (stat(V)["tick"], time.time() - t0))

            # броим всяко извикване на netExit, преди инжекцията
            V.evaluate("""() => { window.__nx = 0; const o = netExit;
                netExit = () => { window.__nx++; o(); }; }""")

            # ---- P2: ЕДНАКВА инжекция във двата таба ----
            inj = """() => { const a = world.heroes[0], v = world.heroes[1];
                v.x = a.x; v.y = a.y; a.pow = 8000; return world.tick; }"""
            K.evaluate(inj); V.evaluate(inj)

            # ---- P3a: жертвата ВИЖДА смъртта си до 6 s ----
            t0 = time.time(); seen = None
            while time.time() - t0 < 6:
                s = V.evaluate("""() => ({ dead: !world.heroes[1].alive,
                        txt: (typeof DEATH_TXT !== 'undefined') ? DEATH_TXT : null })""")
                if s and s["dead"]:
                    seen = s; break
                time.sleep(0.3)
            if not seen:
                d = V.evaluate("""() => { const a = world.heroes[0],
                        v = world.heroes[1];
                    return { d: Math.hypot(a.x - v.x, a.y - v.y),
                             mvA: a.moving, mvV: v.moving, pa: a.pow,
                             nkc: (world.TR || []).length }; }""")
                fail("P3a: няма убийство за 6 s — %r" % (d,))
            else:
                print("P3a: жертвата видя смъртта си за %.1f s: %r"
                      % (time.time() - t0, seen["txt"]))
                if "П1" not in (seen["txt"] or ""):
                    fail("P3a: в лентата няма името на убиеца: %r" % seen["txt"])
                V.screenshot(path=os.path.join(HERE, "_v9-work",
                                               "pvp-kill-victim.png"))

            # ---- P3b: до 11 s жертвата излиза САМА (серии от броячите) ----
            out = None
            if not fails:
                t0 = time.time(); out = False
                while time.time() - t0 < 11:
                    if "room=" not in V.url:
                        out = True; break
                    c = V.evaluate("""() => ({ pf: (window.__PF || 0),
                            tb: (window.__TB || 0), tb2: (window.__TB2 || 0),
                            nx: (window.__nx === undefined) ? 'undef' : window.__nx })""")
                    print("  t+%.0f %r" % (time.time() - t0, c))
                    time.sleep(1)
                nx = V.evaluate("() => window.__nx") if not out else -1
            if out is False:
                fail("P3b: жертвата не излезе за 11 s; netExit извиквания: %r"
                     % nx)
            else:
                print("P3b: жертвата излезе сама за %.1f s -> %s"
                      % (time.time() - t0, V.url))
                # убиецът продължава: тиковете му растат 4 s след изчезването
                t1 = stat(K); time.sleep(4); t2 = stat(K)
                if not (t1 and t2 and t2["state"] == "play"
                        and t2["tick"] > t1["tick"]):
                    fail("P3b: стаята умря заедно с трупа: %r -> %r" % (t1, t2))
                else:
                    print("P3b: убиецът живее сам: tick %d -> %d"
                          % (t1["tick"], t2["tick"]))
                import urllib.request, json
                with urllib.request.urlopen(
                        "http://127.0.0.1:%s/rooms" % PORT, timeout=3) as r:
                    rooms = json.loads(r.read())
                mine = [x for x in rooms if room.split("@")[0] in x["code"]]
                if mine and mine[0]["players"] >= 2:
                    fail("P3b: седалката остана окупирана: %r" % mine[0])
                else:
                    print("P3b: релето: %r" % (mine or "стаята затворена"))
        b.close()
finally:
    relay.terminate(); relay.wait(2)

print("=" * 64)
print("УСПЕХ: смъртта от енерджър-играч се ВИЖДА и се излиза само"
      if not fails else "ЧЕРВЕНО: " + "; ".join(fails))
sys.exit(1 if fails else 0)
