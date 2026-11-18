# test-b0/test-admin.py — admin page Task 8: the browser gate of the
# read-only admin page (admin.html) on a real relay.
#   AD1  tab A (index.html?maze=weave, nick "alpha") creates a 1-seat room
#        and plays it on the relay (the map weave-50x70)
#   AD2  tab B opens admin.html: a wrong password -> the refusal text shows
#        and the login screen stays
#   AD3  the right password -> the numbers table has the NEED_PCT row with
#        75, the relay section has 5 rows, the maps section 2 map cards
#   AD4  A's room is listed as running and can be watched (row class "can")
#   AD5  a click on that row -> within 5 s the watch canvas is drawn (its
#        pixels are not all one colour) and the seats' names hold A's nick.
#        The names are drawn on the canvas, not listed in the DOM, so the
#        check reads the relay's {t:"names"} frames on B's sockets (Playwright
#        websocket framereceived) — the frames the page draws the labels from
#   AD6  A leaves (EXIT, a real click): the room ran ticks (hot), so it
#        sleeps — still listed ("asleep") and still watched. A then makes a
#        new room: the relay kills the old one (killRoom closes its
#        watchers) -> B shows the room-gone note within 15 s and the list
#        drops the old room and shows the new one
#   AD7  no page errors on either tab
# Order: B logs in (AD2, AD3) before A creates its room (AD1), so A's room
# is fresh when B watches it.
# Own relay on a free port (PAC_ADMIN_PORT pins it) with PAC_ADMIN_PASS and
# PAC_DEBUG_OPEN=1, killed by its PID. The admin page is PAC_PAGE (default
# admin.html); the player page is index.html.
# Run (cwd = the repo):
#   PAC_PAGE=admin.html <venv>/python -I _v9-work/pw.py test-b0/test-admin.py
import json, os, socket, subprocess, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADMIN_PAGE = os.environ.get("PAC_PAGE", "admin.html")
PASS = "t3st"
NICK = "alpha"
CODE = "ADMQ8"
CODE2 = "ADMQ9"
WRONG = "Wrong password."                                          # en.js admin.why.bad
GONE = "Room gone: it ended or everyone left. Back to the list."   # en.js admin.roomGone

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]; s.close()
    return p

PORT = int(os.environ.get("PAC_ADMIN_PORT") or free_port())
ROOT = "http://127.0.0.1:%d/" % PORT

VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});"
       "Object.defineProperty(document,'visibilityState',{get:()=>'visible',configurable:true});")

fails = []
def check(ok, what, info=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else "  · " + str(info)[:600]))
    if not ok: fails.append(what)
    return ok

def note(s): print("     " + s)

def wait(fn, secs, step=0.1):
    t0 = time.time()
    while time.time() - t0 < secs:
        try:
            v = fn()
            if v: return v
        except Exception:
            pass
        time.sleep(step)
    return None

def frames_of(store, kind):
    out = []
    for p in list(store):
        try: m = json.loads(p)
        except Exception: continue
        if isinstance(m, dict) and m.get("t") == kind: out.append(m)
    return out

# the login form's refusal line and the password field
LOGIN_ERR = "() => { const e = document.querySelector('#login .err'); return e ? e.textContent : null; }"
def login(B, pw):
    B.wait_for_selector("#login input[name=pass]", timeout=8000)
    B.fill("#login input[name=pass]", pw)
    B.click("#login button[type=submit]")

# the numbers table row named NEED_PCT: its value cell
NEED = """() => { for (const tr of document.querySelectorAll('#numbers tbody tr')){
    const n = tr.querySelector('[data-f="name"]');
    if (n && n.textContent === 'NEED_PCT') return tr.querySelector('[data-f="value"]').textContent; }
  return null; }"""

# the rooms list row of a code: its fields and classes
ROW = """(code) => { for (const tr of document.querySelectorAll('#roomList tr')){
    const c = tr.querySelector('[data-f="code"]');
    if (c && c.textContent === code){ const f = {};
      for (const el of tr.querySelectorAll('[data-f]')) f[el.dataset.f] = el.textContent;
      return { f, cls: tr.className, x: tr.getAttribute('data-x') }; } }
  return null; }"""

# the watch canvas: how many sampled pixels are drawn, and their distinct
# colours (a canvas never drawn is all transparent; a drawn maze has walls,
# floor, dots: more than one colour)
CANVAS = """() => { const cv = document.getElementById('watchCv');
  if (!cv || cv.offsetParent === null) return null;
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const seen = new Set(); let drawn = 0;
  for (let y = 4; y < cv.height; y += 23) for (let x = 4; x < cv.width; x += 17){
    const i = (y * cv.width + x) * 4;
    if (d[i + 3] > 0) drawn++;
    seen.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2] + ',' + d[i + 3]); }
  return { drawn, colours: seen.size }; }"""

# A creates a room by code (the lobby's create pick). The seed is the
# relay's, so a ghost may reach A's still hero within seconds and end the
# run (classic.allCaught: A's menu opens) before B watches; the room's world
# options (pick.worldOpts, the test harness's envelope, net §6.8) keep each
# new ghost resting 60 s before it starts (spawn.ghostRest.min), so A plays
# on through the check
CREATE = """(c) => { window.__PAC_APP.lobby.close();
  window.__PAC_APP.play({kind: 'create', code: c + '@1', worldOpts: {numbers: {GHOST_REST_MIN: 60000}}}); }"""

ENDED = "() => { const e = document.querySelector('#rooms [data-f=\"ended\"]'); return e ? e.textContent : ''; }"
WATCH_SHOWN = "() => !document.getElementById('watch').hidden"

def main():
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_ADMIN_PASS=PASS)
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    try:
        time.sleep(1.2)
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            try:
                run(b)
            finally:
                b.close()
    finally:
        try: os.kill(relay.pid, 9)
        except Exception: pass
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nGREEN: the admin login, its numbers, relay rows and map cards, "
          "the live rooms list, watching one room and the room-gone note")

def run(b):
    errs = []
    # ---------------- AD2: B, a wrong password ----------------
    cB = b.new_context(viewport={"width": 1300, "height": 1100}); cB.add_init_script(VIS)
    B = cB.new_page()
    rx = []
    B.on("pageerror", lambda e: errs.append("B: " + str(e)))
    B.on("console", lambda m: m.type == "error" and errs.append("B console: " + m.text))
    B.on("websocket", lambda ws: ws.on("framereceived", lambda d: rx.append(d if isinstance(d, str) else "")))
    B.goto(ROOT + ADMIN_PAGE)
    login(B, "wrong-" + PASS)
    why = wait(lambda: (lambda e: e if e == WRONG else None)(B.evaluate(LOGIN_ERR)), 6)
    check(bool(why) and B.is_visible("#login input[name=pass]") and B.is_hidden("#main"),
          "AD2 a wrong password: \"%s\" shows, the login stays" % WRONG,
          (B.evaluate(LOGIN_ERR), B.is_hidden("#main")))
    time.sleep(2.3)                     # the relay's login pace (admin.why.wait: two seconds)

    # ---------------- AD3: the right password ----------------
    login(B, PASS)
    on = wait(lambda: B.is_visible("#main"), 8)
    check(bool(on), "AD3a the right password opens the page", B.evaluate(LOGIN_ERR))
    if not on: return
    need = wait(lambda: B.evaluate(NEED), 5)
    check(bool(need) and need.split()[0] == "75", "AD3b the numbers table: NEED_PCT is 75", need)
    nrel = B.evaluate("() => document.querySelectorAll('#relay tbody[data-f=\"rows\"] tr').length")
    check(nrel == 5, "AD3c the relay section has 5 rows", nrel)
    ncards = wait(lambda: (lambda n: n if n == 2 else None)(
        B.evaluate("() => document.querySelectorAll('#maps .card').length")), 10)
    check(ncards == 2, "AD3d the maps section has 2 map cards",
          B.evaluate("() => document.querySelectorAll('#maps .card').length"))

    # ---------------- AD1: A plays a room on weave ----------------
    cA = b.new_context(viewport={"width": 900, "height": 820}); cA.add_init_script(VIS)
    A = cA.new_page()
    A.on("pageerror", lambda e: errs.append("A: " + str(e)))
    A.goto(ROOT + "index.html?maze=weave")
    A.wait_for_selector("#lobbyNick", timeout=8000)
    A.fill("#lobbyNick", NICK)
    A.evaluate(CREATE, CODE)
    s = wait(lambda: (lambda n: n if n and n.get("exec", -1) > 20 else None)(
        A.evaluate("() => window.__PAC_APP.net()")), 15, 0.2)
    check(bool(s), "AD1 A creates %s@1 on weave and plays it on the relay" % CODE,
          A.evaluate("() => window.__PAC_APP.net()"))
    if not s: return
    w = A.evaluate("() => { const w = window.__PAC_APP.world(); return [w.state, w.numbers && w.numbers.GHOST_REST_MIN]; }")
    check(not A.evaluate("() => window.__PAC_APP.lobby.isOpen()") and w == ["play", 60000],
          "AD1b A plays in its room (no menu), its ghosts resting 60 s", w)

    # ---------------- AD4: A's room in the list ----------------
    row = wait(lambda: (lambda r: r if r and r["f"].get("state") == "running" and "can" in r["cls"].split()
                        else None)(B.evaluate(ROW, CODE)), 8, 0.2)
    check(bool(row) and row["x"] == "watch" and "weave" in row["f"].get("map", ""),
          "AD4 A's room is listed: weave, running, watchable", (row, B.inner_text("#roomList")))
    if not row: return

    # ---------------- AD5: watch it ----------------
    rx.clear()
    B.click("#roomList tr.can:has(td[data-f='code']:text-is('%s'))" % CODE)
    t0 = time.time()
    cv = wait(lambda: (lambda c: c if c and c["drawn"] > 0 and c["colours"] > 1 else None)(B.evaluate(CANVAS)), 5)
    check(bool(cv), "AD5a within 5 s the watch canvas is drawn (%.1f s)" % (time.time() - t0), B.evaluate(CANVAS))
    # B.evaluate pumps Playwright's events: the sync API delivers the
    # framereceived events only inside a call, not during time.sleep
    names = wait(lambda: B.evaluate("() => true") and
                 [m for m in frames_of(rx, "names") if NICK in (m.get("names") or [])], 5)
    check(bool(names), "AD5b the watch's names hold A's nick (the relay's {t:\"names\"} frame on B)",
          frames_of(rx, "names"))
    title = B.inner_text("#watch [data-f='title']")
    check(CODE in title and B.evaluate(WATCH_SHOWN), "AD5c the watch title names the room", title)

    # ---------------- AD6: A leaves -> the room sleeps, then is killed ----------------
    # A's room is hot (it ran ticks): the last player's leave puts it to sleep
    # (still listed and watched, "nobody (asleep)"), it does not end it. The
    # relay ends a hot room when its creator makes a new one (killRoom closes
    # its watchers); that is the leave this check makes the room gone with.
    A.click("#exit", timeout=5000)
    row = wait(lambda: (lambda r: r if r and r["f"].get("state") == "asleep" else None)(B.evaluate(ROW, CODE)), 8, 0.2)
    check(bool(row) and B.evaluate(WATCH_SHOWN) and B.evaluate(ENDED) == "",
          "AD6a A leaves: the room is asleep in the list and still watched", (B.evaluate(ROW, CODE), B.evaluate(ENDED)))
    A.evaluate(CREATE, CODE2)
    t0 = time.time()
    gone = wait(lambda: B.evaluate(ENDED) == GONE and not B.evaluate(WATCH_SHOWN), 15, 0.2)
    check(bool(gone), "AD6b A makes a new room, the relay kills %s: B shows the room-gone note within 15 s (%.1f s)"
          % (CODE, time.time() - t0), (B.evaluate(ENDED), B.evaluate(WATCH_SHOWN), B.evaluate(ROW, CODE)))
    nxt = wait(lambda: (lambda r: r if r and r["f"].get("state") == "running" else None)(B.evaluate(ROW, CODE2)), 8, 0.2)
    check(bool(nxt) and B.evaluate(ROW, CODE) is None,
          "AD6c the list drops %s and shows A's new room %s" % (CODE, CODE2), B.inner_text("#roomList"))
    check(not errs, "AD7 no page errors", errs)

if __name__ == "__main__":
    main()
