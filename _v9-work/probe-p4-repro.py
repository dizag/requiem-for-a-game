# probe-p4-repro.py — точен копий на гейт-сценарията до P4, после вместо
# тъгото изчакване: всяка 2s print на /rooms + списъка на F.
import subprocess, sys, time, os, select, json, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = "8805"
BASE = f"http://127.0.0.1:{PORT}/pacman-scroll-maze.html"
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    try: return page.evaluate("() => window.__PAC.net.stat()")
    except Exception: return None

relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE,
    env=dict(os.environ, PAC_PORT=PORT, PAC_HOT="1", PAC_RESUME_MS="2000",
             PAC_LOBBY="8000"),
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

with sync_playwright() as pw:
    b = pw.chromium.launch(headless=True)
    ctx = b.new_context(); ctx.add_init_script(VIS)
    ts = str(int(time.time()) % 100000)
    R = "REPRO-" + ts + "@3"
    code = R.split("@")[0]
    JOIN = 'button[data-x="join"][data-code="' + code + '"]'
    A = ctx.new_page(); B = ctx.new_page()
    A.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
    time.sleep(1.0)
    B.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
    t0 = time.time()
    while time.time() - t0 < 35:
        sts = [stat(p) for p in (A, B)]
        if all(s and s["state"] == "play" for s in sts): break
        time.sleep(0.3)
    print("seed play:", [stat(p) for p in (A, B)])
    E = ctx.new_page()
    E.goto(BASE, wait_until="domcontentloaded")
    E.wait_for_selector("#menu.show", timeout=8000)
    E.wait_for_selector(JOIN, state="visible", timeout=30000)
    E.click(JOIN)
    t0 = time.time()
    while time.time() - t0 < 25:
        s = stat(E)
        if s and s["state"] == "play" and s["hero"] == 2: break
        time.sleep(0.4)
    print("E landed:", stat(E))
    # пълна 3/3: дръпнахме 5s тупане, после СТЕЛЕН пауза 30s — и на F,
    # и на seed страницаите (точно като при гейта: после 6s + 20s).
    t0 = time.time(); i = 0
    while time.time() - t0 < 6:
        for k, p in enumerate((A, B, E)):
            p.evaluate("(d) => window.__PAC.net.tap(d)", ((i + k) % 3) + 1)
        time.sleep(0.25); i += 1
    F = ctx.new_page()
    for k in range(15):
        time.sleep(2.0)
        with urllib.request.urlopen(
                f"http://127.0.0.1:{PORT}/rooms", timeout=4) as f:
            rooms = json.loads(f.read().decode())
        F2 = F if k else None
        if k == 0:
            F.goto(BASE, wait_until="domcontentloaded")
            time.sleep(1.0)
        txt = ""
        try:
            F.wait_for_selector("#menu.show", timeout=3000)
            txt = F.inner_text("#roomList")[:120].replace("\n", " | ")
        except Exception:
            txt = "(no menu)"
        found = any(r["code"].startswith("REPRO") for r in rooms)
        print(f"t+{2*(k+1):3d}s /rooms-имам?={found} "
              f"rooms={[r['code'] + ':' + str(r.get('players')) + '/'
                        + str(r['N']) + ':' + str(r.get('join'))
                        for r in rooms]}")
        print(f"       F list: {txt}")
        if not found and k >= 2: break
    drain()
    print("LOG TAIL:")
    for l in log[-12:]: print("  " + l)
    ctx.close(); b.close()
relay.kill()
