# test-hotjoin-dropin.py — Тест за свободен вход и изход (drop-in / drop-out)
# 1. Играч А създава лабиринт и играе.
# 2. Играч B влиза насред играта с обикновен join (без ?seat). Влиза като играч в лабиринта!
# 3. Играч B излиза (leave / close). Играч А продължава да играе.
# 4. Играч C влиза насред играта с обикновен join, заема свободното място и играе заедно с А!
# 5. Хешовете се сравняват — 0 дивергенции.

import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8796")
BASE = f"http://127.0.0.1:{PORT}/pacman-scroll-maze.html"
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
                try:
                    p.evaluate("(d) => window.__PAC.net.tap(d)", ((i + k) % 3) + 1)
                except Exception:
                    pass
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
    env = dict(os.environ, PAC_PORT=str(PORT),
               PAC_RESUME_MS="1000", PAC_LOBBY="1000")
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

    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            try:
                ctxA = b.new_context(); ctxA.add_init_script(VIS)
                ctxB = b.new_context(); ctxB.add_init_script(VIS)
                ctxC = b.new_context(); ctxC.add_init_script(VIS)

                ts = str(int(time.time()) % 100000)
                R = "DROPIN-" + ts + "@4"

                # ---- 1. Играч А отваря и стартира сам в лабиринта ----
                A = ctxA.new_page()
                A.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
                t0 = time.time()
                while time.time() - t0 < 15:
                    sA = stat(A)
                    if sA and sA["state"] == "play": break
                    time.sleep(0.3)

                sA = stat(A)
                if not (sA and sA["state"] == "play"):
                    fails.append("Стъпка 1: Играч А не тръгна в лабиринта")
                    return

                print(f"Стъпка 1: Играч А играе сам в лабиринта (тик {sA['tick']}, hero={sA['hero']})")
                play_all([A], 4)

                # ---- 2. Играч B се включва насред играта с обикновен join (БЕЗ &seat=) ----
                B = ctxB.new_page()
                B.goto(BASE + f"?room={R}", wait_until="domcontentloaded")

                t0 = time.time(); b_landed = False
                while time.time() - t0 < 15:
                    sB = stat(B)
                    if sB and sB["state"] == "play" and sB["hero"] >= 0 and not sB["dead"]:
                        b_landed = True; break
                    time.sleep(0.3)

                if not b_landed:
                    drain()
                    print("SERVER LOGS:")
                    for l in log[-20:]: print("  ", l)
                    infoB = B.evaluate("() => ({ msg: typeof world !== 'undefined' && world.msg, status: document.getElementById('netstat') ? document.getElementById('netstat').textContent : '', wire: window.__PAC && window.__PAC.net ? window.__PAC.net.wire(20) : [] })")
                    print("B INFO:", infoB)
                    fails.append(f"Стъпка 2: Играч B не влезе като играч: {stat(B)}")
                else:
                    sB = stat(B)
                    print(f"Стъпка 2: Играч B влезе като играч! (hero={sB['hero']}, тик={sB['tick']})")

                    # Изчакваме общото съживяване и играем заедно
                    t0 = time.time(); b_alive = False
                    while time.time() - t0 < 10:
                        prA, prB = probe(A), probe(B)
                        if prA and prB and prA.get("hs") and prB.get("hs"):
                            hIdx = sB["hero"]
                            if prA["hs"][hIdx][2] == 1 and prB["hs"][hIdx][2] == 1:
                                b_alive = True; break
                        time.sleep(0.3)

                    play_all([A, B], 5)
                    hAB = hists([A, B], 4)
                    cmpAB = pair_cmp(hAB, ["A", "B"])
                    badAB = [c for c in cmpAB if c[2]]
                    print(f"Стъпка 2: A и B играят заедно: {cmpAB}")
                    if badAB or not b_alive:
                        fails.append(f"Стъпка 2: Дивергенция между A и B: {cmpAB}")

                    # ---- 3. Играч B излиза от играта ----
                    print("Стъпка 3: Играч B излиза...")
                    B.evaluate("() => { if (window.__PAC && window.__PAC.net && window.__PAC.net.leave) window.__PAC.net.leave(); }")
                    B.close()

                    # А продължава да играе
                    play_all([A], 4)
                    sA_after = stat(A)
                    print(f"Стъпка 3: Играч А продължава сам (тик {sA_after['tick']})")

                    # ---- 4. Играч C се включва насред играта с обикновен join ----
                    C = ctxC.new_page()
                    C.goto(BASE + f"?room={R}", wait_until="domcontentloaded")

                    t0 = time.time(); c_landed = False
                    while time.time() - t0 < 15:
                        sC = stat(C)
                        if sC and sC["state"] == "play" and sC["hero"] >= 0 and not sC["dead"]:
                            c_landed = True; break
                        time.sleep(0.3)

                    if not c_landed:
                        fails.append(f"Стъпка 4: Играч C не влезе в лабиринта: {stat(C)}")
                    else:
                        sC = stat(C)
                        print(f"Стъпка 4: Играч C влезе в лабиринта! (hero={sC['hero']}, тик={sC['tick']})")
                        play_all([A, C], 6)
                        hAC = hists([A, C], 4)
                        cmpAC = pair_cmp(hAC, ["A", "C"])
                        badAC = [c for c in cmpAC if c[2]]
                        print(f"Стъпка 4: A и C играят заедно: {cmpAC}")
                        if badAC:
                            fails.append(f"Стъпка 4: Дивергенция между A и C: {cmpAC}")

                ctxA.close(); ctxB.close(); ctxC.close()
            finally:
                b.close()
    finally:
        relay.kill()

    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: Успешен свободен вход и изход (drop-in/drop-out) без дивергенции!")

if __name__ == "__main__":
    main()
