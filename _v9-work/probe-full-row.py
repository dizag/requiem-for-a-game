# probe-full-row.py — where does a FULL room vanish: /rooms or the render?
import subprocess, sys, time, os, json, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = "8804"
BASE = f"http://127.0.0.1:{PORT}/pacman-scroll-maze.html"
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    try: return page.evaluate("() => window.__PAC.net.stat()")
    except Exception: return None

def play_all(pages, seconds):
    t0 = time.time(); i = 0
    while time.time() - t0 < seconds:
        for k, p in enumerate(pages):
            p.evaluate("(d) => window.__PAC.net.tap(d)", ((i + k) % 3) + 1)
        time.sleep(0.25); i += 1

relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE,
    env=dict(os.environ, PAC_PORT=PORT, PAC_HOT="1", PAC_RESUME_MS="2000",
             PAC_LOBBY="8000"),
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
time.sleep(1.5)
fails = []
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True)
        ctx = b.new_context(); ctx.add_init_script(VIS)
        ts = str(int(time.time()) % 100000)
        R = "FULL-" + ts + "@4"
        P = [ctx.new_page() for _ in range(4)]
        P[0].goto(BASE + f"?room={R}", wait_until="domcontentloaded")
        time.sleep(2.0)
        for k in range(1, 4):
            P[k].goto(BASE + f"?room={R}", wait_until="domcontentloaded")
            time.sleep(1.2)
        t0 = time.time()
        while time.time() - t0 < 40:
            sts = [stat(p) for p in P]
            if all(s and s["state"] == "play" for s in sts): break
            time.sleep(0.3)
        sts = [stat(p) for p in P]
        print("states:", [(s or {}).get("state") for s in sts],
              "seats:", [(s or {}).get("hero") for s in sts])
        if not all(s and s["state"] == "play" for s in sts):
            fails.append("room did not reach 4-player play")
        else:
            play_all(P, 4)
            # ---- SЪСТОЯНИЕТО НА /rooms при пълна течаща стая ----------
            with urllib.request.urlopen(
                    f"http://127.0.0.1:{PORT}/rooms", timeout=4) as f:
                rooms = json.loads(f.read().decode())
            print("/rooms:", rooms)
            mine = [r for r in rooms if r["code"].startswith("FULL")]
            if not mine:
                fails.append("SERVER hides the full room from /rooms")
            # NB: join:true here means CATCH-UP-AS-OBSERVER is possible;
            # the seat-entry truth is the rendered row — asserted below.
            print("/rooms row:", mine[0] if mine else None)
            # ---- КЛИЕНТЪТ: нова страница, списъкът -----------------------
            F = ctx.new_page()
            F.goto(BASE, wait_until="domcontentloaded")
            try:
                F.wait_for_selector("#menu.show", timeout=8000)
                time.sleep(4.0)  # поне един 2s refresh на списъка
            except Exception:
                pass
            txt = F.inner_text("#menu")
            print("MENU TEXT:\n" + txt)
            # rows print the NAME, not the code — detect the honest affordance
            if "full — press to watch" not in txt and \
               "no entry" not in txt:
                fails.append("CLIENT hides/opens the full room row: "
                             + txt[:160])
            elif 'data-x="join"' in F.content():
                fails.append("a seat-entry button exists on the full room")
            else:
                # натисни WATCH — трябва да станеш наблюдател (перка), не hero
                F.click('button[data-x="watch"]')
                time.sleep(3.0)
                s = stat(F)
                print("after WATCH:", s)
                if not s or s["hero"] != -1:
                    fails.append("WATCH landed as non-observer: " + str(s))
            ctx.close()
        b.close()
finally:
    relay.kill()
if fails:
    print("\nPROBE RED:"); [print(" ", f) for f in fails]; sys.exit(1)
print("\nPROBE GREEN: full room listed + watchable, no seat entry.")
