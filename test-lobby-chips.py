# test-lobby-chips.py — G2 UI-гейт: изборът на стол насред рунда (2026-11-07).
# Доказва точно това, което test-hotjoin-e2e.py НЕ гледа (там влизането е по
# ЛИНКА ?seat=2, не през лобито): самите чипове на MENU v2.
#   P1: seed — HOT стая 2/3 с обявена дупка (A и B по линка, като в e2e-то);
#   P2: НОВА страница без линк: модалът -> «МРЕЖА — ИЗБЕРИ СТАЯ» -> редът на
#       стаята показва чип «ИГРАЙ · стол 2» + «САМО НАБЛЮДАВАЙ». Без полето
#       holes по /rooms чип нямаше как да се появи — проверката е за веригата
#       релей-данни -> лоби-ридер;
#   P3: клик по чипа = menuJoin -> netStart({resumeSeat:2}) -> {t:"resume"}:
#       изискваме думата «възстановява» да прозвучи в реле-лога (мълчалив
#       auto-join по същия стол би скрил счупен чип!), Е кацва жив на hero 2
#       и после троен кръстосан хеш A/B/E без нито една разлика;
#   P4: след попълването 3/3 нова страница вижда ЧЕСТЕН ред без бутони:
#       стол 2 е поет насред рунда, потокът му тръгва от тика на поемането,
#       а стъпка 1 на buildBundle изисква плътен архив от 0 — watch-ът би
#       бил отказ, затова редът казва „на застой — входът отказва". Реалният
#       наблюдател върху възстановима стая е в test-3p-chain и hotjoin-e2e.
# Собствен релей :8801. Пускане (cwd = проектната директория):
#   <playwright-venv>/bin/python3 test-lobby-chips.py
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8801")
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")  # за LAN: <IP на хоста>
BASE = f"http://{HOST}:{PORT}/pacman-scroll-maze.html"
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
    env = dict(os.environ, PAC_PORT=str(PORT), PAC_HOT="1",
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
                R = "CHIP-" + ts + "@3"
                # ---- P1: seed — HOT 2/3 с дупка 2 (цялата по линка) ===
                A = ctx.new_page(); B = ctx.new_page()
                A.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                time.sleep(1.0)
                B.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 35 and not all_play([A, B]):
                    time.sleep(0.3)
                if not all_play([A, B]):
                    fails.append("P1: seed-стаята 2/3 не тръгна: "
                                 + str([stat(p) for p in (A, B)])[:240])
                else:
                    play_all([A, B], 5)
                    # ---- P2: Е идва през ЛОБИТО, не по линк ================
                    E = ctx.new_page()
                    E.goto(BASE, wait_until="domcontentloaded")
                    try:
                        E.wait_for_selector("#menu.show", timeout=8000)
                    except Exception:
                        fails.append("P2: модалът не се отвори на чист старт")
                    if not fails:
                        E.click('button[data-x="rooms"]')
                        t0 = time.time(); seen = False
                        while time.time() - t0 < 20:
                            txt = E.inner_text("#roomList")
                            if "ИГРАЙ · стол" in txt: seen = True; break
                            if R.split("@")[0] in txt:
                                fails.append("P2: редът на стаята е тук, ама "
                                             "без чип: " + txt[:180]); break
                            time.sleep(0.4)
                        if not seen and not fails:
                            fails.append("P2: чипът нигде: "
                                         + E.inner_text("#roomList")[:180])
                    if fails:
                        pass
                    else:
                        print("P2 ПРАВ: чиповете се родиха от holes-а")
                        # ---- P3: клик по чипа -> ИСТИНСКИ resume път ========
                        before = len(log)          # «възстановява» само от сега
                        E.click('button[data-x="seat"][data-seat="2"]')
                        said = wait_log("възстановява", 12, before)
                        t0 = time.time(); landed = None
                        while time.time() - t0 < 25:
                            s = stat(E)
                            if s and s["state"] == "play" and s["hero"] == 2 \
                               and not s["dead"]:
                                landed = s; break
                            time.sleep(0.4)
                        if not (said and landed):
                            fails.append("P3: чип-кликът не кацна на стол 2 "
                                         "през resume: " + str({
                                "resume-думата": said, "E": stat(E)})[:240])
                        else:
                            # ---- P3b: троен кръстосан хеш с реални натискания
                            play_all([A, B, E], 5)
                            h = hists([A, B, E], 5)
                            cmps = pair_cmp(h, ["A", "B", "E"])
                            bad_cmp = [c for c in cmps if c[1] <= 8 or c[2]]
                            dead = [n for n, p in [("A", A), ("B", B),
                                                   ("E", E)]
                                    if (stat(p) or {}).get("dead")]
                            print("P3: E на стол 2 · двойки: "
                                  + str([(c[0], c[1], len(c[2]))
                                         for c in cmps])
                                  + " · мъртви: " + (str(dead) if dead
                                                      else "няма"))
                            if bad_cmp or dead:
                                fails.append("P3b: чип-входът дивергира: "
                                             + str(cmps)[:200] + " " + str(dead))
                            # ---- P4: попълнена 3/3 = старият ред, без чипове
                            play_all([A, B, E], 6)   # стаята да е ЖИВА за F
                            F = ctx.new_page()
                            F.goto(BASE, wait_until="domcontentloaded")
                            F.wait_for_selector("#menu.show", timeout=8000)
                            F.click('button[data-x="rooms"]')
                            t0 = time.time(); fdone = False
                            while time.time() - t0 < 15:
                                txt = F.inner_text("#roomList")
                                if R.split("@")[0] in txt:
                                    fdone = True; break
                                time.sleep(0.4)
                            if not fdone:
                                fails.append("P4: пълната стая изчезна от "
                                             "списъка преди проверката")
                            else:
                                if "ИГРАЙ · стол" in txt:
                                    fails.append("P4: чипове при 3/3 стая: "
                                                 + txt[:180])
                                elif "на застой" not in txt:
                                    fails.append("P4: честният ред за застой "
                                                 "го няма: " + txt[:180])
                                else:
                                    print("P4 ПРАВ: 3/3 с поет стол насред "
                                          "рунда дава честен ред без бутони")
                ctx.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: holes -> чипове -> чип-кликът минава по resume "
          "пътя и кацва жив на стол 2 без хеш-разлики; пълната стая с "
          "поет стол насред рунда дава честен ред без бутони.")

main()
