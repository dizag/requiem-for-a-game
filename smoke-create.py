# smoke-create.py — димният път на createCode след изтриването на ЛОБИ v1.
# Доказва, че бутонът «СЪЗДАЙ СТАЯ» в MENU v2 (menuClick -> createCode ->
# netStart create) работи с новия източник на дедуп-списъка (MENU.data):
# 1) чист старт -> МРЕЖА -> СЪЗДАЙ СТАЯ -> играта тръгва (hero жив);
# 2) втора страница минава същия път и ражда ДРУГ код (при сблъсък createCode
#    добавя -2, -3); трета — пак друг. Това е единственият начин дедуп-ът
#    да се упражни на живо: без него проверката е само «не гръмна».
# Собствен релей :8803. Пускане (cwd = проектната директория):
#   <playwright-venv>/bin/python3 smoke-create.py
import subprocess, sys, time, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = os.environ.get("PAC_TEST_PORT", "8803")
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")  # за LAN: <IP на хоста>
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

def stat(page):
    try: return page.evaluate("() => window.__PAC.net.stat()")
    except Exception: return None

def main():
    fails = []
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_HOT="1",
               PAC_RESUME_MS="2000", PAC_LOBBY="6000")
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True)
    time.sleep(1.5)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            try:
                ctx = b.new_context(); ctx.add_init_script(VIS)
                codes = []
                for k in range(3):
                    P = ctx.new_page()
                    P.goto(BASE, wait_until="domcontentloaded")
                    P.wait_for_selector("#menu.show", timeout=8000)
                    P.click('button[data-x="rooms"]')
                    P.wait_for_selector('button[data-x="create"]',
                                        timeout=15000)
                    P.click('button[data-x="create"]')
                    t0 = time.time(); s = None
                    while time.time() - t0 < 30:
                        s = stat(P)
                        if s and s["state"] == "play": break
                        time.sleep(0.4)
                    if not (s and s["state"] == "play"):
                        fails.append(f"C{k}: create-ът не пусна игра: "
                                     + str(s)[:200])
                        break
                    # кодът на собствения рунд на играча: от /debug на релето
                    time.sleep(1.0)
                    import json, urllib.request
                    with urllib.request.urlopen(
                            f"http://127.0.0.1:{PORT}/debug", timeout=5) as r:
                        d = json.load(r)
                    live = [x["стая"] for x in d.get("стаи", [])]
                    mine = [c for c in live if "МАЗЕ" in c]
                    codes.append(mine[-1] if mine else "?")
                    print(f"C{k}: игра ✓ · живи МАЗЕ-стаи: {mine}")
                if len(set(codes)) != len([c for c in codes if c != "?"]) \
                        and any(c == "?" for c in codes):
                    fails.append("C: не може да се преброят кодовете: "
                                 + str(codes))
                elif len(codes) == 3 and len(set(codes)) < 3:
                    fails.append("C: два create-а дадоха ЕДНАКЪВ код — "
                                 "дедуп-ът по MENU.data не мърда: "
                                 + str(codes))
                elif len(codes) == 3:
                    print("C: три create-а = три различни кода:", codes)
                ctx.close()
            finally:
                b.close()
    finally:
        relay.kill()
    if fails:
        print("\nГАТЕЛ ЧЕРВЕН:")
        for f in fails: print("  " + f)
        sys.exit(1)
    print("\nГАТЕЛ ЗЕЛЕН: СЪЗДАЙ СТАЯ ражда игра, а createCode по MENU.data "
          "държи отделни кодове при повтарящ се ник.")

main()
