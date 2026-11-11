# probe-chips-red.py — diagnostic ONLY (sandbox copy of test-lobby-chips.py logic).
# Question: after the JOIN click, does the relay really give E seat 2
# (BACK/поемане in the log) and does E's world match A/B? The real gate's
# log-line assertion was written for an older relay that printed
# "поема седалка 2"; that line was removed in the session-7 edits. This
# probe DUMPS the relay log instead of matching one phrase, so we can see
# what the relay says now. Does NOT touch the product or the real gate.
import subprocess, sys, time, os, select
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = "8802"
BASE = f"http://127.0.0.1:{PORT}/pacman-scroll-maze.html"
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    try: return page.evaluate("() => window.__PAC.net.stat()")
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
            try: pr = p.evaluate("() => window.__PAC.net.probe()")
            except Exception: pr = None
            if pr and pr.get("hist"):
                for pair in pr["hist"]: h[k][pair[0]] = pair[1]
        time.sleep(0.3)
    return h

fails = []
env = dict(os.environ, PAC_PORT=PORT, PAC_HOT="1",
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
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True)
        try:
            ctx = b.new_context(); ctx.add_init_script(VIS)
            ts = str(int(time.time()) % 100000)
            R = "CHIPT-" + ts + "@3"
            code = R.split("@")[0]
            JOIN = 'button[data-x="join"][data-code="' + code + '"]'
            A = ctx.new_page(); B = ctx.new_page()
            A.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
            time.sleep(1.0)
            B.goto(BASE + f"?room={R}", wait_until="domcontentloaded")
            t0 = time.time()
            while time.time() - t0 < 35:
                drain()
                sts = [stat(p) for p in (A, B)]
                if all(s and s["state"] == "play" for s in sts): break
                time.sleep(0.3)
            if not all((stat(p) or {}).get("state") == "play" for p in (A, B)):
                fails.append("seed 2/3 did not start: " + str([stat(p) for p in (A, B)]))
            else:
                play_all([A, B], 5)
                E = ctx.new_page()
                E.goto(BASE, wait_until="domcontentloaded")
                E.wait_for_selector("#menu.show", timeout=8000)
                E.wait_for_selector(JOIN, state="visible", timeout=30000)
                before = len(log)
                print(">>> JOIN click")
                E.click(JOIN)
                time.sleep(8)
                drain()
                print("--- relay log since JOIN (last 25 lines):")
                for ln in log[before:][-25:]:
                    print("   " + ln)
                print("--- E stat after 8s:", stat(E))
                # hash cross-check for 6s
                play_all([A, B, E], 6)
                h = hists([A, B, E], 5)
                names = ["A", "B", "E"]
                bad = []
                for i in range(3):
                    for j in range(i + 1, 3):
                        common = set(h[i]) & set(h[j])
                        diff = sorted(t for t in common if h[i][t] != h[j][t])
                        print(f"   {names[i]}v{names[j]}: common={len(common)} diff={len(diff)}")
                        if diff: bad.append((names[i], names[j], diff[:5]))
                if bad: fails.append("hash divergence: " + str(bad))
                s = stat(E)
                if not (s and s.get("hero") == 2 and s.get("state") == "play"):
                    fails.append("E did not sit on seat 2: " + str(s))
        finally:
            b.close()
finally:
    relay.kill()
print()
if fails:
    print("PROBE RED:"); [print("  " + f) for f in fails]
else:
    print("PROBE GREEN: relay gave seat, E plays hero 2, hashes match.")
