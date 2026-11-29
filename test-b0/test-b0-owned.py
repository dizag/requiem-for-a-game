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
#   O3 the panel: the first live ghost's button, GUARD, passive, one tap on
#      the plan at the ghost's cell -> at once it carries the patrol template
#      (the +-3 square around the tap, the default range from config.json).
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
#      aggressive GUARD (the panel, the first live ghost) kills hero 1 within
#      600 ticks of the bot walking into its range.
# Run (cwd = the repo):
#   <venv>/python3 -I _v9-work/pw.py test-b0/test-b0-owned.py
import json, os, subprocess, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from panel_steps import RANGE_DEF, guard_ghost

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
    reg, want, gi = guard_ghost(A, "passive")
    check(gi >= 0 and reg == want, "O3a a ghost's button, GUARD, a tap: the +-3 area", (gi, reg, want))
    s = wait(lambda: (lambda x: x if gi >= 0 and x["tplx"][gi] else None)(A.evaluate(ST)), 5)
    t = s and s["tplx"][gi]
    check(bool(t) and t["kind"] == "ghost.patrol" and t["onDetect"] == "passive"
          and t["range"] == RANGE_DEF and ",".join(map(str, t["region"])) == reg,
          "O3b the tap sets the ghost's patrol (passive, range %d, the tapped area)" % RANGE_DEF,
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
    P.evaluate("() => { window.world.layerState.portals.finisher = 0; return true; }")
    P.evaluate(NUDGE)
    btn = wait(lambda: P.is_visible("#cmdBtn"), 5)
    check(bool(btn), "V1b the dev win shows COMMAND", P.evaluate(ST))
    if not btn: return
    P.click("#cmdBtn")
    s = wait(lambda: (lambda x: x if x["mode"] == "owned" else None)(P.evaluate(ST)), 5)
    check(bool(s) and s["alive"] == [True, True] and s["owner"] == 0,
          "V1c COMMAND -> owned, both heroes alive, hero 1 foreign", s)
    if not s: return
    reg, want, gi = guard_ghost(P, "aggressive")
    s = wait(lambda: (lambda x: x if gi >= 0 and x["tplx"][gi] else None)(P.evaluate(ST)), 5)
    t = s and s["tplx"][gi]
    check(bool(t) and t["onDetect"] == "aggressive" and t["range"] == RANGE_DEF and reg == want,
          "V1d an aggressive patrol on the picked ghost (range %d, the tapped area)" % RANGE_DEF,
          (gi, t, reg, want))
    if not s: return
    # the brief: killed within 600 ticks once the bot walks into range. A
    # frame watcher in the page notes the first tick hero 1 is within
    # RANGE_DEF cells (Manhattan <= the BFS distance the patrol measures, so it starts
    # the count early, never late) and the tick hero 1 dies.
    P.evaluate("""([gi, rng]) => { const R = window.__VISIT = { tin: -1, tdead: -1 };
      const f = () => { const w = window.world, h = w.heroes[1], g = w.ghosts[gi];
        if (R.tin < 0 && h.alive && (Math.abs(h.x - g.x) + Math.abs(h.y - g.y)) / w.SCALE <= rng) R.tin = w.tick;
        if (R.tdead < 0 && !h.alive) R.tdead = w.tick;
        if (R.tdead < 0) requestAnimationFrame(f); };
      requestAnimationFrame(f); return true; }""", [gi, RANGE_DEF])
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
