# test-b0/test-b0-owned.py — B0 Task 16: the command panel, the owned maze
# remembered by the relay, and the ?dev=visit check, on the new page.
#
# Own relay on :8834 (PAC_OWNED_PORT moves it), spawned like
# _v9-work/test-conquest-net.js and killed by its PID at the end. The page is
# served by that relay from this repo (PAC_PAGE, default index.html).
#   O1 MY MAZE (a real click on the lobby row) -> the page plays conquest;
#      a win injected through the world (dots cleared, towers taken) -> the
#      win screen shows COMMAND; the page sent the win as the result
#      {t:"O", r:{k:"conquered"}} (wire log; Task 8, net §6.5 — it replaced
#      {t:"conquered"}) and the relay answered owned.
#   O2 a click on COMMAND sends {k:"own"} -> mode "owned"; the panel opens.
#   O3 the panel: a click on a ghost on the canvas (the camera shows only
#      the ones near my hero: the first one in view), a drag over an area
#      around it, passive, range 5, APPLY -> it carries the patrol template.
#   O4 700 ticks later the page has sent a periodic ownedSnap.
#   O5 MY MAZE is closed (EXIT) and opened again: the restored world's dots
#      count, the ghosts' templates and its wireHash (net §6.3) before rebase equal the
#      values read at close (the world after the exit's tick: the close
#      runs exit cmd -> snap -> leave, net §6.8); the clock is rebased; the
#      owner's hero, out in the close snap, is alive after the reopen.
#   O6 snap mismatch: a page script corrupts snap.hash in the relay's home
#      answer before restore -> a clean owned maze (no templates, full dots) and the
#      message key "owned.snapMismatch" (shown via t()).
#   V1 ?dev=visit: no relay socket, a conquest world with 2 heroes; a win,
#      COMMAND -> owned; hero 1 is foreign and the bot walks it; an
#      aggressive patrol (the panel, a ghost in view) kills hero 1 within 600 ticks of the bot
#      walking into its range.
# Run (cwd = the repo):
#   <venv>/python3 -I _v9-work/pw.py test-b0/test-b0-owned.py
import json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = os.environ.get("PAC_OWNED_PORT", "8834")
PAGE = os.environ.get("PAC_PAGE", "index.html")
BASE = "http://127.0.0.1:%s/%s" % (PORT, PAGE)
MISMATCH = "owned.snapMismatch"
SIEGE_SEATS = 8                  # src/plugins/siege/index.js
VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,"
       "configurable:true});Object.defineProperty(document,"
       "'visibilityState',{get:()=>'visible',configurable:true});")

fails = []
def check(ok, what, info=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else "  · " + str(info)[:400]))
    if not ok: fails.append(what)
    return ok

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

ST = """() => { const w = window.world; if (!w) return null;
  const a = window.__PAC_APP, n = a.net();
  return { tick: w.tick, state: w.state, mode: w.mode, msg: w.msg,
           conquered: !!w.conquered, dots: w.dots.size, heroes: w.heroes.length,
           dfull: w.cq && w.cq.start ? w.cq.start.dots.length : -1,
           alive: w.heroes.map(h => h.alive), owner: w.ownerSeat,
           tpl0: w.tpl && w.tpl[0] ? { kind: w.tpl[0].kind, region: w.tpl[0].region,
                  onDetect: w.tpl[0].onDetect, range: w.tpl[0].range } : null,
           tpls: (w.tpl || []).map(t => t ? 1 : 0),
           tplx: (w.tpl || []).map(t => t ? { kind: t.kind, region: t.region,
                  onDetect: t.onDetect, range: t.range } : null),
           net: n ? { owned: n.owned, dead: n.dead, seat: n.seat } : null }; }"""

WIN = """() => { const w = window.world; w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  return true; }"""

# The win is judged when my hero reaches a cell centre (sim.js heroAtCenter).
# On the map (maps are data) the hero starts on its P cell facing a wall and
# stands still, so after WIN one turn (loop.tap, the turn buttons' path) walks
# it along its corridor to the next centre. The generated maze gave the hero a
# free corridor ahead, so the old gate needed no turn.
NUDGE = "() => { window.__PAC_APP.loop().tap(1); return true; }"


# screen point (client px) of a world point (cells), from the app's renderer
def screen(page, wx, wy):
    return page.evaluate("([x, y]) => window.__PAC_APP.screenOf(x, y)", [wx, wy])

def ghost_cell(page, i):
    return page.evaluate("""(i) => { const g = window.world.ghosts[i];
        return [g.x / 1000, g.y / 1000]; }""", i)

# the camera follows my hero: only the ghosts near it are on the canvas.
# The first ghost whose screen point is inside the canvas (a margin in):
# [index, client x, client y], or None.
VISIBLE = """() => { const a = window.__PAC_APP, w = window.world;
  const r = document.getElementById('cv').getBoundingClientRect(), M = 24;
  for (let i = 0; i < w.ghosts.length; i++){ const g = w.ghosts[i]; if (g.eaten) continue;
    const p = a.screenOf(g.x / w.SCALE, g.y / w.SCALE);
    if (p && p[0] > r.left + M && p[0] < r.right - M && p[1] > r.top + M && p[1] < r.bottom - M)
      return [i, p[0], p[1]]; }
  return null; }"""

# The camera shows only the ghosts near my hero. Until one is in view, walk
# my hero (seat 0) toward the nearest ghost, BFS over open cells: in solo
# (?dev=visit) the way the solo loop does it (setWant before a tick); on the
# relay through the turn buttons' path (loop.tap -> a turn code), at most
# one turn per 6 ticks so the stamped code lands first. __WALK_STOP ends it.
WALK = """() => { const D = [[0,-1],[1,0],[0,1],[-1,0]];
  const step = () => { const a = window.__PAC_APP, w = window.world;
    if (window.__WALK_STOP) return;
    const S = w.SCALE, h = w.heroes[0], C = w.COLS, R = w.ROWS;
    const sx = Math.round(h.x / S), sy = Math.round(h.y / S);
    const goal = new Set(w.ghosts.filter(g => !g.eaten)
      .map(g => Math.round(g.y / S) * C + Math.round(g.x / S)));
    const from = new Int8Array(C * R).fill(-1); from[sy * C + sx] = 4;
    const q = [sx, sy]; let hit = -1;
    for (let i = 0; i < q.length && hit < 0; i += 2) for (let d = 0; d < 4; d++){
      const nx = q[i] + D[d][0], ny = q[i + 1] + D[d][1], k = ny * C + nx;
      if (nx < 0 || ny < 0 || nx >= C || ny >= R || from[k] !== -1 || !w.cell(nx, ny)) continue;
      from[k] = d; if (goal.has(k)){ hit = k; break; } q.push(nx, ny); }
    if (hit >= 0){ let k = hit;
      for (;;){ const d = from[k], px = k % C - D[d][0], py = ((k / C) | 0) - D[d][1];
        if (px === sx && py === sy){
          if (!a.net()) w.setWant(0, d);
          else if (d !== h.want && w.tick >= (window.__WALK_T || 0)){
            window.__WALK_T = w.tick + 6;
            a.loop().tap((d - h.want + 4) % 4 === 3 ? -1 : 1); }
          break; }
        k = py * C + px; } }
    requestAnimationFrame(step); };
  window.__WALK_STOP = false; requestAnimationFrame(step); return true; }"""

# a point clamped into the canvas (the drag stays on the maze)
def clamp_in(page, p):
    r = page.evaluate("() => { const r = document.getElementById('cv').getBoundingClientRect();"
                      " return [r.left + 4, r.top + 4, r.right - 4, r.bottom - 4]; }")
    return [min(max(p[0], r[0]), r[2]), min(max(p[1], r[1]), r[3])]

def maze_size(page):
    return page.evaluate("() => [window.world.COLS, window.world.ROWS]")

def area(page, gx, gy, r):
    cols, rows = maze_size(page)
    x0, y0 = max(0, round(gx) - r), max(0, round(gy) - r)
    x1, y1 = min(cols - 1, round(gx) + r), min(rows - 1, round(gy) + r)
    return x0, y0, x1, y1

def panel_patrol(page, onDetect, rng):
    """The real panel: click a ghost on the canvas, drag an area around it,
    pick the mode and the range, APPLY. Returns (the region the panel
    reports, the ghost index)."""
    vis = wait(lambda: page.evaluate(VISIBLE), 40, 0.05)
    check(bool(vis), "O3- a ghost comes onto the canvas", vis)
    if not vis: return None, -1
    gi = vis[0]
    page.mouse.click(vis[1], vis[2])
    sel = wait(lambda: page.evaluate(
        "() => document.getElementById('cmdPanel').dataset.ghost"), 3)
    check(sel == str(gi), "O3a a click on a ghost selects it in the panel", (sel, gi))
    gx, gy = ghost_cell(page, gi)
    x0, y0, x1, y1 = area(page, gx, gy, 3)
    a, b = clamp_in(page, screen(page, x0, y0)), clamp_in(page, screen(page, x1, y1))
    page.mouse.move(a[0], a[1]); page.mouse.down()
    page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, steps=3)
    page.mouse.move(b[0], b[1], steps=3); page.mouse.up()
    reg = wait(lambda: page.evaluate(
        "() => document.getElementById('cmdPanel').dataset.region"), 3)
    page.click("#cmdPanel button[data-x='%s']" % onDetect)
    page.fill("#cmdPanel input[name='range']", str(rng))
    page.dispatch_event("#cmdPanel input[name='range']", "input")
    page.click("#cmdPanel button[data-x='apply']")
    return reg, gi

def main():
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT))
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    try:
        time.sleep(1.2)
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            try:
                run_owned(b)
                run_visit(b)
            finally:
                b.close()
    finally:
        try: os.kill(relay.pid, 9)
        except Exception: pass
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nGREEN: COMMAND, the panel, the owned maze remembered by the relay, "
          "the snap mismatch and the dev visit")

def run_owned(b):
    ctx = b.new_context(); ctx.add_init_script(VIS)
    A = ctx.new_page()
    errs = []
    A.on("pageerror", lambda e: errs.append(str(e)))
    A.goto(BASE + "?cool=20")
    A.wait_for_selector("button[data-x='maze']", timeout=8000)
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["mode"] == "conquest"
                      and x["net"] else None)(A.evaluate(ST)), 8)
    check(bool(s), "O1a MY MAZE plays conquest on the relay", A.evaluate(ST))
    if not s: return
    time.sleep(0.5)
    A.evaluate(WIN)
    A.evaluate(NUDGE)
    s = wait(lambda: (lambda x: x if x["state"] == "win" and x["conquered"] else None)(A.evaluate(ST)), 5)
    check(bool(s), "O1b the injected win is a conquest win", A.evaluate(ST))
    btn = wait(lambda: A.is_visible("#cmdBtn") and A.inner_text("#cmdBtn") == "COMMAND", 5)
    check(bool(btn), "O1c the win screen shows COMMAND",
          A.evaluate("() => document.getElementById('cmdBtn') && document.getElementById('cmdBtn').outerHTML"))
    sent = wait(lambda: A.evaluate("() => window.__PAC_APP.net().owned && "
                                   "window.__PAC_APP.net().wire.some((e) => e.d === 'tx' && "
                                   "e.t === 'O' && e.k === 'conquered')"), 5)
    check(bool(sent), "O1d the page sent O conquered and the relay answered owned",
          A.evaluate("() => window.__PAC_APP.net()"))
    time.sleep(3.0)    # past the 2.5 s win -> menu: the win screen stays
    check(not A.evaluate("() => window.__PAC_APP.lobby.isOpen()") and A.is_visible("#cmdBtn"),
          "O1e the win screen with COMMAND stays (no menu over it)")
    if not btn: return
    A.click("#cmdBtn")
    s = wait(lambda: (lambda x: x if x["mode"] == "owned" and x["state"] == "play" else None)(A.evaluate(ST)), 5)
    check(bool(s), "O2a COMMAND sends own -> the maze is owned", A.evaluate(ST))
    check(bool(wait(lambda: A.is_visible("#cmdPanel"), 3)), "O2b the command panel opens")
    if not s: return
    A.evaluate(WALK)
    wait(lambda: A.evaluate(VISIBLE), 60, 0.05)
    A.evaluate("() => { window.__WALK_STOP = true; }")
    reg, gi = panel_patrol(A, "passive", 5)
    s = wait(lambda: (lambda x: x if gi >= 0 and x["tplx"][gi] else None)(A.evaluate(ST)), 5)
    t = s and s["tplx"][gi]
    check(bool(t) and t["kind"] == "ghost.patrol" and t["onDetect"] == "passive"
          and t["range"] == 5 and ",".join(map(str, t["region"])) == reg,
          "O3b APPLY sets the ghost's patrol (passive, range 5, the dragged area)",
          (gi, t, reg))
    if not s: return
    t0 = A.evaluate("() => window.world.tick")
    snaps0 = A.evaluate("() => window.__PAC_APP.loop().snaps()")
    ok = wait(lambda: A.evaluate("() => window.world.tick") >= t0 + 700, 60, 0.5)
    snaps = A.evaluate("() => window.__PAC_APP.loop().snaps()")
    check(bool(ok) and snaps["sent"] > snaps0["sent"],
          "O4 700 ticks later a periodic ownedSnap was sent", (snaps0, snaps))
    # Task 9 follow-up (net §6.8: exit cmd -> snap -> leave): the close runs
    # the exit's tick first, so "at close" is the world after the exit,
    # read from the stopped loop
    saved = A.evaluate("""() => { const lp = window.__PAC_APP.loop();
        window.__PAC_APP.exit(); const w = lp.world();
        return { dots: w.dots.size, hash: w.wireHash() >>> 0,
                 tpl: JSON.stringify(w.tpl) }; }""")
    check(bool(wait(lambda: A.evaluate("() => window.__PAC_APP.lobby.isOpen()"), 5)),
          "O5a EXIT closes MY MAZE (the menu)")
    snapsC = A.evaluate("() => window.__PAC_APP.loop() ? null : window.__PAC_APP.lastSnap()")
    check(bool(snapsC) and snapsC["hash"] == saved["hash"],
          "O5b the close snap carries the hash read at close", (snapsC, saved))
    time.sleep(0.5)
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x["mode"] == "owned" and x["net"] else None)(A.evaluate(ST)), 8)
    r = A.evaluate("() => window.__PAC_APP.loop().restored()")
    check(bool(s) and r and r["ok"], "O5c MY MAZE opens again owned, from the snap", (s, r))
    if r:
        check(r["hash"] == saved["hash"], "O5d wireHash before rebase == the saved one", (r, saved))
        check(r["dots"] == saved["dots"], "O5e dots count == the saved one", (r, saved))
        check(r["tpl"] == saved["tpl"] and saved["tpl"] != "[]" and "ghost.patrol" in saved["tpl"],
              "O5f the ghosts' templates == the saved ones", (r, saved))
        check(r["tick"] == 0, "O5g the clock is rebased", r)
    check(bool(s) and s["msg"] != MISMATCH, "O5h no mismatch message", s)
    # Fix round 1 (I1, net §6.8): the close snap holds the exit, so the
    # reopen brings the owner's hero in at tick 0 (an "in" seat event, the
    # wake's entry path); a few ticks on it is alive and the world is owned
    t5 = A.evaluate("() => window.world.tick")
    wait(lambda: A.evaluate("() => window.world.tick") >= t5 + 10, 5, 0.2)
    s5 = A.evaluate(ST)
    # siege Task 12: the owned maze has SIEGE_SEATS (8) seats; the owner is
    # seat 0, the other seats are holes from tick 0 (no hero on the scene)
    check(bool(s5) and s5["mode"] == "owned" and s5["tick"] >= t5 + 10
          and s5["heroes"] == SIEGE_SEATS and s5["alive"] == [True] + [False] * (SIEGE_SEATS - 1),
          "O5i after the reopen the owner's hero is alive (in at tick 0), the other seats empty", s5)
    # O6: corrupt snap.hash in the relay's home answer, then reopen
    A.evaluate("""() => {
      const Base = window.WebSocket;
      class Bad extends Base {
        set onmessage(f){ super.onmessage = (e) => {
          let d = e.data;
          try { const m = JSON.parse(d);
                if (m.t === 'home' && m.snap){ m.snap.hash = (m.snap.hash + 1) >>> 0; d = JSON.stringify(m); } }
          catch (x) {}
          f({ data: d });
        }; }
        get onmessage(){ return super.onmessage; }
      }
      window.WebSocket = Bad; return true; }""")
    A.evaluate("() => window.__PAC_APP.exit()")
    wait(lambda: A.evaluate("() => window.__PAC_APP.lobby.isOpen()"), 5)
    time.sleep(0.5)
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x["mode"] == "owned" and x["net"] else None)(A.evaluate(ST)), 8)
    r = A.evaluate("() => window.__PAC_APP.loop() && window.__PAC_APP.loop().restored()")
    check(bool(s) and r is not None and r["ok"] is False and s["msg"] == MISMATCH
          and sum(s["tpls"]) == 0 and s["dots"] == s["dfull"] and s["dfull"] > 0,
          "O6 snap mismatch -> the clean owned maze and the Bulgarian message", (s, r))
    check(not errs, "O7 no page errors", errs)
    ctx.close()

def run_visit(b):
    ctx = b.new_context(); ctx.add_init_script(VIS)
    P = ctx.new_page()
    errs = []; socks = []
    P.on("pageerror", lambda e: errs.append(str(e)))
    P.on("websocket", lambda ws: socks.append(ws.url))
    P.goto(BASE + "?dev=visit")
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["heroes"] == 2
                      and x["mode"] == "conquest" else None)(P.evaluate(ST)), 8)
    check(bool(s) and s["net"] is None and not P.evaluate("() => window.__PAC_APP.lobby.isOpen()"),
          "V1a ?dev=visit plays a local conquest world with 2 heroes, no lobby", P.evaluate(ST))
    if not s: return
    P.evaluate(WIN)
    btn = wait(lambda: P.is_visible("#cmdBtn"), 5)
    check(bool(btn), "V1b the dev win shows COMMAND", P.evaluate(ST))
    if not btn: return
    P.click("#cmdBtn")
    s = wait(lambda: (lambda x: x if x["mode"] == "owned" else None)(P.evaluate(ST)), 5)
    check(bool(s) and s["alive"] == [True, True] and s["owner"] == 0,
          "V1c COMMAND -> owned, both heroes alive, hero 1 foreign", s)
    if not s: return
    P.evaluate(WALK)
    wait(lambda: P.evaluate(VISIBLE), 60, 0.05)
    P.evaluate("() => { window.__WALK_STOP = true; }")
    reg, gi = panel_patrol(P, "aggressive", 8)
    s = wait(lambda: (lambda x: x if gi >= 0 and x["tplx"][gi] else None)(P.evaluate(ST)), 5)
    t = s and s["tplx"][gi]
    check(bool(t) and t["onDetect"] == "aggressive" and t["range"] == 8,
          "V1d an aggressive patrol on the picked ghost (range 8)", (gi, t, reg))
    if not s: return
    # the brief: killed within 600 ticks once the bot walks into range. A
    # frame watcher in the page notes the first tick hero 1 is within 8
    # cells (Manhattan <= the BFS distance the patrol measures, so it starts
    # the count early, never late) and the tick hero 1 dies.
    P.evaluate("""(gi) => { const R = window.__VISIT = { tin: -1, tdead: -1 };
      const f = () => { const w = window.world, h = w.heroes[1], g = w.ghosts[gi];
        if (R.tin < 0 && h.alive && (Math.abs(h.x - g.x) + Math.abs(h.y - g.y)) / w.SCALE <= 8) R.tin = w.tick;
        if (R.tdead < 0 && !h.alive) R.tdead = w.tick;
        if (R.tdead < 0) requestAnimationFrame(f); };
      requestAnimationFrame(f); return true; }""", gi)
    V = lambda: P.evaluate("() => window.__VISIT")
    r = wait(lambda: (lambda x: x if x["tdead"] >= 0 or (x["tin"] >= 0 and P.evaluate(ST)["tick"] > x["tin"] + 600) else None)(V()), 150, 0.2)
    dead = P.evaluate(ST)
    check(bool(r) and r["tin"] >= 0 and r["tdead"] >= 0 and r["tdead"] - r["tin"] <= 600
          and not dead["alive"][1] and dead["alive"][0],
          "V1e the bot walks into range; the aggressive patrol kills hero 1 within 600 ticks (owner alive)", (r, dead))
    check(not socks, "V1f ?dev=visit opens no socket", socks)
    check(not errs, "V1g no page errors", errs)
    ctx.close()

main()
