# test-b0/test-siege.py — siege Task 21: the 3-tab browser gate on a real
# relay. Owner A, attackers B and C, each in its own browser context (its
# own CID, nick set in the lobby). Every tab loads ?plugins=siegewin and the
# relay gets PAC_TEST_PLUGINS for it: the test-only command {k:"siegeWin"}
# (test-b0/fixtures/siege-win-plugin) fills an attacker's eaten and flags
# through the lockstep command path, so B can win without eating 75% of the
# dots by hand.
#   S1  A takes its maze (MY MAZE, the injected conquest win), the relay
#       turns it into the 8-seat owned room (siegeNow); A leaves before
#       COMMAND, so the record has no owned snap. MY MAZE again: the relay's
#       welcome carries N:8 and owned:true (no snap in home): the clean
#       owned maze. A leaves: the close snap is owned, the room sleeps.
#   S2  A WATCHes its sleeping maze from the lobby row: the maze is drawn,
#       COMMAND opens the panel, the asleep line shows (net and the HUD's
#       net line on screen), no death banner, the clock stands, nothing hangs.
#   S3  B ATTACKs from the lobby (a real click): A, in the lobby, gets the
#       alert bar (shown, blinking, the 880 Hz beep), the row reads UNDER
#       ATTACK. B's own hero blinks while its entry shield is on (pixels
#       against the renderer's rule) and B's siege bar shows.
#   S4  A clicks WATCH on the alert bar: the commander. A sends tpl (the
#       real panel when a ghost is on its canvas, else the panel's command
#       shape); A and B apply it and their wireHash is equal at every
#       common tick.
#   S5  C ATTACKs; A (back in the lobby) gets the alert again and clicks
#       DEFEND: A's hero enters. C walks to a tower and takes its flag: the
#       tower is drawn in C's colour with a pennant and no energizer, the
#       owner's towers in A's colour with their energizer. C's power runs
#       out, C walks into a ghost and dies; its tower goes grey (no pennant;
#       its energizer drawn iff the tower is ready, as on every tower). C's page leaves 8 s later; ATTACK again is refused
#       (refused.cool, ~30 s) and the lobby shows the refusal.
#   S6  B sends siegeWin: every tab in the maze sees ownerSeat = B's seat.
#       A hears lost and gets a new starter code, B hears owned. In the
#       lobby the row is B's (A sees ATTACK, B sees ENTER and WATCH) and A's
#       MY MAZE is a 1-seat conquest again.
#   S7  after the cool C may ATTACK the maze again.
# Screenshots go to PAC_SHOTS (default: a new temp dir), printed at the end.
# Own relay on a free port (PAC_SIEGE_PORT pins it), killed by its PID.
# Run (cwd = the repo):
#   PAC_PAGE=index.html <venv>/python -I _v9-work/pw.py test-b0/test-siege.py
import json, os, socket, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.environ.get("PAC_PAGE", "index.html")
WIN_MOD = "test-b0/fixtures/siege-win-plugin/index.js"
SIEGE_SEATS = 8
COOL_MS = 30000
SEAT_COL = ["#ffd94a", "#4ad9ff", "#ff5ad9", "#7dff5a", "#ffd9c0", "#5affc8", "#ff8a3d", "#b48cff"]
NEUTRAL = "#8b93a3"
CORE = "#fff2b0"
ASLEEP = "THE MAZE IS EMPTY · it stands still until a player enters — commands wait for that entry"
COOL_TEXT = "Entry refused: wait before attacking again"

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]; s.close()
    return p

PORT = int(os.environ.get("PAC_SIEGE_PORT") or free_port())
# maps are data: the siege plays on the weave map (50x70), the size of the
# generated maze this gate was written on; 8 seats and the walks to the
# towers need the room the default 28x31 map lacks (as in the unit siege
# tests, test-b0/fixtures/core.mjs onMap("weave"))
BASE = "http://127.0.0.1:%d/%s?plugins=siegewin&maze=weave" % (PORT, PAGE)
SHOTS = os.environ.get("PAC_SHOTS") or tempfile.mkdtemp(prefix="pac-siege-")
os.makedirs(SHOTS, exist_ok=True)

fails = []
def check(ok, what, info=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else "  · " + str(info)[:700]))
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

def hexrgb(h): return [int(h[i:i + 2], 16) for i in (1, 3, 5)]
def near(px, col, tol=90): return px is not None and sum(abs(a - b) for a, b in zip(px, hexrgb(col))) <= tol

# the tab is always "visible"; the alert's beep is counted (every
# oscillator start: its frequency and type)
INIT = ("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});"
        "Object.defineProperty(document,'visibilityState',{get:()=>'visible',configurable:true});"
        "window.__BEEPS = [];"
        "(() => { const AC = window.AudioContext; if (!AC) return;"
        "  const mk = AC.prototype.createOscillator;"
        "  AC.prototype.createOscillator = function(){ const o = mk.call(this), st = o.start.bind(o);"
        "    o.start = (...a) => { window.__BEEPS.push([o.frequency.value, o.type]); return st(...a); };"
        "    return o; }; })();"
        # the relay's refusals as the page reads them (a socket the relay
        # closes right after may lose the frame in the driver's own log)
        "window.__REFUSED = [];"
        "(() => { const d = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');"
        "  Object.defineProperty(WebSocket.prototype, 'onmessage', { configurable: true, get: d.get,"
        "    set(f){ d.set.call(this, f && ((e) => { if (typeof e.data === 'string' && e.data.indexOf('\"refused\"') >= 0)"
        "      { try { window.__REFUSED.push(JSON.parse(e.data)); } catch (x) {} } return f(e); })); } }); })();")

ST = """() => { const a = window.__PAC_APP, w = a && a.world(), n = a && a.net();
  if (!w) return null;
  const s = w.layerState && w.layerState.siege;
  return { tick: w.tick, state: w.state, mode: w.mode, conquered: !!w.conquered,
           heroes: w.heroes.length, alive: w.heroes.map(h => h.alive), owner: w.ownerSeat,
           pow: w.heroes.map(h => h.pow), seat: a.seat(),
           flags: s ? s.flags.slice() : null, eaten: s ? s.eaten.slice() : null,
           need: s ? s.need : null, towerBack: s ? s.towerBack.slice() : null,
           shield: s ? s.shield.slice() : null,
           tpls: (w.tpl || []).map(t => t ? { kind: t.kind, region: t.region,
                  onDetect: t.onDetect, range: t.range } : null),
           opened: !!(a.loop() && a.loop().opened()),
           net: n ? { owned: n.owned, dead: n.dead, seat: n.seat, watch: n.watch, msg: n.msg,
                      steward: n.steward, live: n.stewardLive } : null }; }"""

def leave(p):
    """EXIT by a real click; a page whose lobby is already open (it died: the
    menu covers #exit) is left as it is: the next check reads the lobby."""
    if not p.evaluate("() => window.__PAC_APP.lobby.isOpen()"):
        p.click("#exit", timeout=5000)


SG = "() => window.__PAC_APP.siege()"
BANNER = "() => document.getElementById('cv').dataset.msg || ''"   # the canvas banner (render.js)
LOBBY = "() => window.__PAC_APP.lobby.isOpen()"

WIN = """() => { const w = window.world; w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  return true; }"""

# The win is judged when my hero reaches a cell centre (sim.js heroAtCenter).
# On the map (maps are data) the hero starts on its P cell facing a wall and
# stands still, so after WIN one turn (loop.tap, the turn buttons' path) walks
# it along its corridor to the next centre. The generated maze gave the hero a
# free corridor ahead, so the old gate needed no turn.
NUDGE = "() => { window.__PAC_APP.loop().tap(1); return true; }"


# per tick of the room's world (watchers too): its wireHash. A new world
# (a resume bundle, a new room) starts the record again.
HREC = """() => { if (window.__HREC) return true;
  window.__H = new Map(); let lw = null, lt = -1;
  window.__HREC = setInterval(() => { const a = window.__PAC_APP, l = a && a.loop();
    if (!l || !l.opened() || !a.net()) return;
    const w = l.world();
    if (w !== lw){ window.__H = new Map(); lw = w; lt = -1; }
    if (w.tick === lt) return;
    lt = w.tick; window.__H.set(w.tick, w.wireHash() >>> 0);
    if (window.__H.size > 8000) window.__H.delete(window.__H.keys().next().value);
  }, 5);
  return true; }"""
HGET = "() => Object.fromEntries(window.__H || [])"

def cmp_hashes(a, b):
    common = sorted(set(a) & set(b), key=int)
    bad = [(t, a[t], b[t]) for t in common if a[t] != b[t]]
    return len(common), bad

# walk my hero (this tab's seat) along shortest routes to the nearest goal
# cell: "ghost" (any live ghost), "tower" (a tower whose flag is not mine),
# "tower:i" (tower i) or "cell:x,y" (one cell). Through the turn buttons' path (loop.tap) on the
# relay, by the core's rules: a hero turns only on a cell centre, to h.want
# when that side is open, and keeps h.want until such a centre; BACK
# reverses at once. And by the page's tap rule (loop.js turn): two taps of
# one side within DBL_MS (350 sim ms) are a double tap = BACK. So, from a
# distance field to the goals (other live heroes block, heroBlocks; with no
# route around them, the plain field), the walk arms h.want for the next
# turn as early as the core's rule keeps the hero on a shortest route: a
# side t is armed when, going straight from the next centre, the first
# centre with t open is one where t is a shortest step (and every straight
# step before it is). A tap the relay applies some ticks later then still
# lands before the turn. A goal behind is a deliberate double tap (BACK);
# two single taps of one side are never closer than 450 sim ms; a tap in
# flight is waited for until h.want moves (1 s at most). __WALK_STOP ends it.
WALK = """(goalKind) => { const D = [[0,-1],[1,0],[0,1],[-1,0]];
  window.__WALK_STOP = false;
  const W = { t: -1e9, s: 0, want: -1 };      // the last tap: sim ms, side, h.want then
  const tap = (l, w, h, sd) => { l.tap(sd); W.s = sd; W.t = w.simMs; W.want = h.want; };
  const step = () => { const a = window.__PAC_APP, l = a.loop(), w = l && l.world();
    if (window.__WALK_STOP) return;
    if (!w || !l.opened()){ requestAnimationFrame(step); return; }
    const me = a.seat(), h = w.heroes[me];
    if (!h || !h.alive){ requestAnimationFrame(step); return; }
    const S = w.SCALE, C = w.COLS, R = w.ROWS, fx = h.x / S, fy = h.y / S;
    const atC = h.x % S === 0 && h.y % S === 0, hd = D[h.h];
    // the next centre: here, or the one ahead (where the core decides next)
    const sx = atC ? fx : hd[0] > 0 ? Math.ceil(fx) : hd[0] < 0 ? Math.floor(fx) : Math.round(fx);
    const sy = atC ? fy : hd[1] > 0 ? Math.ceil(fy) : hd[1] < 0 ? Math.floor(fy) : Math.round(fy);
    let goals;
    if (goalKind === "ghost") goals = w.ghosts.filter(g => !g.eaten).map(g => [Math.round(g.x / S), Math.round(g.y / S)]);
    else if (goalKind.indexOf("cell:") === 0) goals = [goalKind.slice(5).split(",").map(Number)];
    else { const s = w.layerState.siege, only = goalKind.indexOf("tower:") === 0 ? +goalKind.slice(6) : -1;
      goals = w.layerState.towers.list.map((t, i) => [t.key, i])
        .filter(([k, i]) => only >= 0 ? i === only : s.flags[i] !== me)
        .map(([k]) => [(k / 1000) | 0, k % 1000]); }
    const ok = (x, y) => x >= 0 && y >= 0 && x < C && y < R && w.cell(x, y);
    const field = (block) => { const dist = new Int32Array(C * R).fill(-1), q = [];
      if (block) w.heroes.forEach((o, i) => { if (i === me || !o.alive) return;
        for (const ox of [Math.floor(o.x / S), Math.ceil(o.x / S)]) for (const oy of [Math.floor(o.y / S), Math.ceil(o.y / S)])
          if (ok(ox, oy) && !(ox === sx && oy === sy)) dist[oy * C + ox] = -2; });
      for (const [x, y] of goals) if (ok(x, y)){ dist[y * C + x] = 0; q.push(x, y); }
      for (let i = 0; i < q.length; i += 2) for (let d = 0; d < 4; d++){
        const nx = q[i] + D[d][0], ny = q[i + 1] + D[d][1];
        if (!ok(nx, ny) || dist[ny * C + nx] !== -1) continue;
        dist[ny * C + nx] = dist[q[i + 1] * C + q[i]] + 1; q.push(nx, ny); }
      return dist; };
    let dist = field(true);
    if (dist[sy * C + sx] < 0) dist = field(false);
    const at = (x, y) => ok(x, y) ? dist[y * C + x] : -1;
    const d0 = at(sx, sy);
    if (d0 > 0){
      const back = (h.h + 2) % 4, gap = w.simMs - W.t;
      const busy = W.want === h.want && gap < 1000;
      const best = (x, y, d) => { const v = at(x + D[d][0], y + D[d][1]); return v >= 0 && v === at(x, y) - 1; };
      // armed with side t: straight on from the next centre until the first
      // centre with t open; t must be a shortest step there, and so must
      // every straight step before it
      const armed = (t) => { let x = sx, y = sy;
        for (let n = 0; n < 400; n++){
          if (ok(x + D[t][0], y + D[t][1])) return best(x, y, t);
          if (!best(x, y, h.h)) return false;
          x += hd[0]; y += hd[1]; }
        return false; };
      let want = -1;
      if (atC && !h.moving){ for (let d = 0; d < 4 && want < 0; d++) if (best(sx, sy, d)) want = d; }
      else {
        for (const t of [(h.h + 1) % 4, (h.h + 3) % 4]) if (want < 0 && armed(t)) want = t;
        if (want < 0 && best(sx, sy, h.h)) want = h.h;
        if (want < 0 && !atC) want = back;              // the goal is behind
      }
      const rel = want < 0 ? 0 : (want - h.want + 4) % 4;
      if (rel && !busy){
        if (want === back){ if (gap >= 450){ l.tap(1); tap(l, w, h, 1); } }   // a double tap = BACK
        else { const sd = rel === 3 ? -1 : 1;
          if (sd !== W.s || gap >= 450) tap(l, w, h, sd); } } }
    requestAnimationFrame(step); };
  requestAnimationFrame(step); return true; }"""
# my hero's route to tower i: its length in cells (the maze only) and the
# hero's cell time now (w.ct, ms per cell)
ROUTE = """(ti) => { const a = window.__PAC_APP, w = a.world(), S = w.SCALE, C = w.COLS, R = w.ROWS;
  const h = w.heroes[a.seat()], k = w.layerState.towers.list[ti].key, gx = (k / 1000) | 0, gy = k % 1000;
  const D = [[0,-1],[1,0],[0,1],[-1,0]], dist = new Int32Array(C * R).fill(-1), q = [gx, gy];
  dist[gy * C + gx] = 0;
  for (let i = 0; i < q.length; i += 2) for (const [dx, dy] of D){ const nx = q[i] + dx, ny = q[i + 1] + dy;
    if (nx < 0 || ny < 0 || nx >= C || ny >= R || !w.cell(nx, ny) || dist[ny * C + nx] !== -1) continue;
    dist[ny * C + nx] = dist[q[i + 1] * C + q[i]] + 1; q.push(nx, ny); }
  return { cells: dist[Math.round(h.y / S) * C + Math.round(h.x / S)], ct: w.ct }; }"""
STOP = "() => { window.__WALK_STOP = true; return true; }"
# where B waits (weave: on the bottom row, near the column under P (25,46));
# PARKED: my hero stands there, still. Setup, world-map Task 12: the square
# form weave-50x70-portals has its S portal on (25,69), the old waiting
# cell, and no hero stands in a portal (it would leave the maze), so B waits
# on the bottom row's (21,69): (21,68) is open above it, the border below
PARK = (21, 69)
# Setup, world-map Task 12: the owner A, left idle after DEFEND, runs from
# P (25,46) straight up column 25; on weave it stood at the top border, on
# weave-50x70-portals (25,0) is the N portal and A would leave its maze. So
# A waits on the top row's (21,0) instead: (21,1) open below, the border above
PARK_A = (21, 0)
PARKED = """() => { const a = window.__PAC_APP, w = a.world(), h = w && w.heroes[a.seat()], S = w && w.SCALE;
  return !!h && h.alive && !h.moving && h.x === %d * S && h.y === %d * S; }""" % PARK

# the shield blink on my own hero, read off the canvas right after each
# frame (this rAF runs after the loop's): the mean luminance of a 5x5 patch
# of the hero's body (below its centre: the mouth opens up) and the
# renderer's rule for that view (shielded and (simMs >> 6) & 1)
BLINK = """() => { if (window.__BL) return true; const B = window.__BL = [];
  const f = () => { const a = window.__PAC_APP, l = a.loop(), v = l && l.view();
    const cv = document.getElementById('cv');
    if (v && v.siege && v.heroes[v.me] && v.heroes[v.me].alive && v.net){
      const AX = cv.width / 2, AY = cv.height - 140;
      const d = cv.getContext('2d').getImageData(Math.round(AX) - 2, Math.round(AY) + 6, 5, 5).data;
      let lum = 0; for (let i = 0; i < d.length; i += 4) lum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const sh = v.tick < v.siege.shield[v.me];
      B.push({ t: v.tick, ms: v.simMs, sh, dim: sh && ((v.simMs >> 6) & 1) === 1, lum: lum / 25,
               pow: v.heroes[v.me].pow > 0 });
    }
    if (B.length < 900) requestAnimationFrame(f); };
  requestAnimationFrame(f); return true; }"""

# every tower on this tab's canvas, read right after a frame: the centre
# pixel (the energizer's core), 16 points of the ring (radius 13.5 world px)
# and the pennant's centroid (+13.3, -21.5 world px), in canvas px through
# the renderer's own mapping (screenOf); `near` = an actor within 1.6 cells
TPIX = """() => new Promise(res => requestAnimationFrame(() => {
  const a = window.__PAC_APP, l = a.loop(), v = l && l.view(), cv = document.getElementById('cv');
  if (!v || !v.siege) return res(null);
  const ctx = cv.getContext('2d'), r = cv.getBoundingClientRect(), S = 34;
  const toC = (x, y) => { const p = a.screenOf(x, y);
    return p && [(p[0] - r.left) * cv.width / r.width, (p[1] - r.top) * cv.height / r.height]; };
  const px = p => { const d = ctx.getImageData(Math.round(p[0]), Math.round(p[1]), 1, 1).data; return [d[0], d[1], d[2]]; };
  const out = [];
  v.siege.towers.forEach((t, i) => {
    const c = toC(t.x, t.y);
    if (!c || c[0] < 40 || c[1] < 150 || c[0] > cv.width - 40 || c[1] > cv.height - 40) return;   // the top band: minimap + HUD lines
    const nr = (o) => Math.hypot(o.x - t.x, o.y - t.y) < 1.6;
    const ring = [];
    for (let k = 0; k < 16; k++){ const an = k * Math.PI / 8;
      ring.push(px(toC(t.x + 13.5 / S * Math.cos(an), t.y + 13.5 / S * Math.sin(an)))); }
    out.push({ i, x: t.x, y: t.y, holder: t.holder, ready: t.ready,
               near: v.heroes.some(h => h.alive && nr(h)) || v.ghosts.some(nr),
               centre: px(c), ring, pen: px(toC(t.x + 13.33 / S, t.y - 21.5 / S)), cpx: c });
  });
  res({ me: v.me, tick: v.tick, towers: out });
}))"""

DIAG = """() => { const w = window.__PAC_APP.world(), S = w.SCALE, me = window.__PAC_APP.seat(), h = w.heroes[me];
  return { me: [h.x / S, h.y / S, h.dir, h.want, h.moving, h.pow],
           others: w.heroes.map(o => [o.x / S, o.y / S, o.alive]), ghosts: w.ghosts.map(g => [g.x / S, g.y / S, g.eaten, g.mode, g.fright]) }; }"""

def ring_hits(t, col):
    return sum(1 for p in t["ring"] if near(p, col))

def tower_checks(tag, pix, expect_holder=None):
    """Checks every uncovered tower on the canvas against view.siege:
    the ring in the holder's colour (grey if none), the pennant only on a
    held tower, the energizer core only on a ready one. Returns the towers
    it judged."""
    judged = [t for t in (pix or {}).get("towers", []) if not t["near"]]
    for t in judged:
        col = SEAT_COL[t["holder"] % 8] if t["holder"] >= 0 else NEUTRAL
        rh = ring_hits(t, col)
        check(rh >= 8, "%s tower %d (holder %d): ring in %s (%d/16 points)" % (tag, t["i"], t["holder"], col, rh), t)
        pen = near(t["pen"], col, 110)
        if t["holder"] >= 0:
            check(pen, "%s tower %d: the pennant in the holder's colour %s" % (tag, t["i"], col), t["pen"])
        else:
            check(not any(near(t["pen"], c, 110) for c in SEAT_COL),
                  "%s tower %d: no pennant on a neutral tower" % (tag, t["i"]), t["pen"])
        core = near(t["centre"], CORE, 120)
        check(core == t["ready"], "%s tower %d: the energizer drawn iff ready (ready=%s, centre %s)"
              % (tag, t["i"], t["ready"], t["centre"]), t)
    return judged

def lobby_row(page, code):
    return page.evaluate("""(code) => { const b = document.querySelector('#menu button[data-code="' + code + '"]');
      const row = b && b.closest('.row');
      return row ? { text: row.innerText, acts: [...row.querySelectorAll('button')].map(x => [x.dataset.x, x.innerText]) } : null; }""", code)

def frames_of(store, kind):
    out = []
    for p in list(store):
        try: m = json.loads(p)
        except Exception: continue
        if isinstance(m, dict) and m.get("t") == kind: out.append(m)
    return out

def tab(b, nick, tag):
    ctx = b.new_context(viewport={"width": 900, "height": 820}); ctx.add_init_script(INIT)
    p = ctx.new_page()
    p.__errs = []; p.__rx = []
    p.on("pageerror", lambda e: p.__errs.append(str(e)))
    p.on("websocket", lambda ws: ws.on("framereceived", lambda d: p.__rx.append(d if isinstance(d, str) else "")))
    p.goto(BASE)
    p.wait_for_selector("#lobbyNick", timeout=8000)
    p.fill("#lobbyNick", nick)
    p.__tag = tag
    return ctx, p

def shot(page, name):
    path = os.path.join(SHOTS, name + ".png")
    page.screenshot(path=path)
    return path

def main():
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_TEST_PLUGINS=WIN_MOD)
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
    print("\nshots: " + SHOTS)
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nGREEN: owner A, attackers B and C on one relay: alert, DEFEND/WATCH, "
          "the commander's tpl, death and cool, the win hands the maze over")

# Setup, world-map Task 12: MY MAZE is the player's square, whose form the
# world gives by order (src/config/world.json: square 0 pacman-28x31-portals,
# square 1 weave-50x70-portals). A filler CID takes square 0 before A, so
# A's maze is weave, the map this gate was written on (see BASE)
FILLER = """(url) => new Promise((res) => { const ws = new WebSocket(url);
  ws.onopen = () => ws.send(JSON.stringify({ id: "siege-filler", t: "home" }));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "home"){ ws.close(); res(m); } };
  setTimeout(() => res(null), 5000); })"""
def take_first_square(b):
    ctx = b.new_context(); p = ctx.new_page()
    m = p.evaluate(FILLER, "ws://127.0.0.1:%d/room" % PORT)
    ctx.close()
    if not m or [m.get("x"), m.get("y")] != [0, 0]:
        raise RuntimeError("setup: the filler did not take square (0,0): %s" % (m,))

def run(b):
    take_first_square(b)
    cA, A = tab(b, "alpha", "A")
    cB, B = tab(b, "bravo", "B")
    cC, C = tab(b, "charlie", "C")
    st = lambda p: p.evaluate(ST)

    # ---------------- S1: A takes its maze ----------------
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["mode"] == "conquest"
                      and x["net"] and x["opened"] else None)(st(A)), 10)
    check(bool(s), "S1a MY MAZE plays conquest on the relay", st(A))
    if not s: return
    time.sleep(0.5)
    A.evaluate(WIN)
    A.evaluate(NUDGE)
    s = wait(lambda: (lambda x: x if x["heroes"] == SIEGE_SEATS and x["state"] == "win" else None)(st(A)), 15)
    check(bool(s) and A.evaluate("() => window.__PAC_APP.net().owned"),
          "S1b the conquest win: owned, the room becomes the 8-seat owned room (siegeNow)", st(A))
    code = A.evaluate(SG)["home"]
    check(bool(code) and code in A.evaluate(SG)["mine"], "S1c A owns its home code", A.evaluate(SG))
    A.evaluate("() => window.__PAC_APP.exit()")      # before COMMAND: the record has no owned snap
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S1d EXIT before COMMAND: the lobby")
    time.sleep(0.6)
    A.__rx.clear()
    A.click("button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] else None)(st(A)), 10)
    homes, wels = frames_of(A.__rx, "home"), frames_of(A.__rx, "welcome")
    hm = homes[-1] if homes else None
    wl = wels[-1] if wels else None
    check(bool(hm) and hm.get("owned") is True and "snap" not in hm,
          "S1e home says owned, with no snap", hm)
    check(bool(wl) and wl.get("N") == SIEGE_SEATS and wl.get("owned") is True,
          "S1f the relay's welcome for MY MAZE without a snap: N:8, owned:true", wl)
    check(bool(s) and s["heroes"] == SIEGE_SEATS and s["owner"] == 0 and s["flags"] == [0, 0, 0, 0],
          "S1g the clean owned maze: 8 seats, A owner, every flag A's", s)
    wait(lambda: st(A)["tick"] > 20, 5)
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S1h EXIT: the lobby (the close snap is owned: the maze sleeps)")
    row = wait(lambda: lobby_row(A, code), 6, 0.3)
    check(bool(row) and "CONQUERED" in row["text"] and ["maze", "ENTER"] in row["acts"]
          and ["watch", "WATCH"] in row["acts"] and ("alpha" in row["text"]),
          "S1i A's row: code · alpha, CONQUERED, ENTER and WATCH", row)

    # ---------------- S2: WATCH the sleeping maze ----------------
    A.click("#menu button[data-x='watch'][data-code='%s']" % code)
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["net"] and x["net"]["watch"]
                      and x["net"]["msg"] == ASLEEP else None)(st(A)), 10)
    check(bool(s), "S2a WATCH the sleeping owned maze: an owned world, the asleep line", st(A))
    HUDNET = "() => { const e = document.querySelector('.hud-net'); return e && e.offsetParent ? e.textContent : ''; }"
    ba = wait(lambda: (lambda b: b if ASLEEP in b else None)(A.evaluate(HUDNET)), 4)
    check(bool(ba), "S2a' the asleep line is shown on screen (the HUD's net line)", A.evaluate(HUDNET))
    vb = wait(lambda: A.is_visible("#cmdBtn"), 4)
    if vb: A.click("#cmdBtn")                                      # the commander's COMMAND button
    check(bool(vb) and bool(wait(lambda: A.is_visible("#cmdPanel"), 4)),
          "S2b COMMAND shows for the commander; a click opens the panel")
    t0 = st(A)["tick"] if s else -1
    time.sleep(1.5)
    s2 = st(A)
    check(bool(s) and s2["tick"] == t0 and A.evaluate("() => !!window.__PAC_APP.loop().view()"),
          "S2c the maze is drawn and stands still (no hang)", (t0, s2 and s2["tick"]))
    bm = A.evaluate(BANNER)
    check("DIED" not in bm, "S2c' no death banner over the watcher's maze", bm)
    A.evaluate("() => 1")                                             # the page answers
    p = shot(A, "s2-watch-asleep"); note("shot " + p)
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S2d EXIT from watching: the lobby")
    check(not A.evaluate(SG)["alert"], "S2e no alert yet", A.evaluate(SG))

    # ---------------- S3: B attacks ----------------
    A.mouse.click(5, 300)                                         # a gesture: the beep may play
    beeps0 = len(A.evaluate("() => window.__BEEPS"))
    btn = "#menu button[data-x='join'][data-code='%s']" % code
    check(bool(wait(lambda: B.is_visible(btn), 6)), "S3a B's lobby offers ATTACK on A's maze",
          lobby_row(B, code))
    rowB = lobby_row(B, code)
    check(bool(rowB) and rowB["acts"] == [["join", "ATTACK"]], "S3b a foreign maze: only ATTACK", rowB)
    B.evaluate(BLINK)
    B.click(btn)
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] > 0
                      and x["alive"][x["seat"]] else None)(st(B)), 10)
    check(bool(s), "S3c B is in the owned maze with a live hero", st(B))
    if not s: return
    bseat = s["seat"]
    # B goes at once (still shielded) to the map's bottom edge, under its
    # P cell: far from the ghost (it keeps to the nest, above P, and chases
    # a hero within seeDistance) and off the routes the others take later.
    # Column 25 runs straight down from P; at the edge the hero faces the
    # border and stands still. Left idle on weave, B walks up column 25
    # through the nest and may meet the ghost: then the siege loses its
    # attacker before the win (S6b) and B's page leaves. The blink (S3j)
    # does not mind the walk: my hero stays on the screen's anchor.
    B.evaluate(WALK, "cell:%d,%d" % PARK)
    al = wait(lambda: A.is_visible("#siegeAlert"), 6)
    check(bool(al) and A.evaluate(SG)["alert"] == code, "S3d A (lobby) gets the alert bar for its maze",
          A.evaluate(SG))
    txt = A.inner_text("#siegeAlert")
    check("YOUR MAZE IS UNDER ATTACK" in txt and "DEFEND" in txt and "WATCH" in txt,
          "S3e the bar reads UNDER ATTACK with DEFEND and WATCH", txt)
    anim = A.evaluate("() => getComputedStyle(document.getElementById('siegeAlert')).animationName")
    bgs = set()
    for _ in range(14):
        bgs.add(A.evaluate("() => getComputedStyle(document.getElementById('siegeAlert')).backgroundColor"))
        time.sleep(0.1)
    check(anim == "siegeBlink" and len(bgs) >= 2, "S3f the bar blinks (siegeBlink, %d backgrounds)" % len(bgs),
          (anim, bgs))
    bp = wait(lambda: A.evaluate("() => window.__BEEPS").__len__() > beeps0 and A.evaluate("() => window.__BEEPS"), 3)
    check(bool(bp) and bp[-1] == [880, "square"], "S3g the beep (880 Hz square)", bp)
    row = wait(lambda: (lambda r: r if r and "UNDER ATTACK (1)" in r["text"] else None)(lobby_row(A, code)), 6, 0.3)
    check(bool(row), "S3h A's row reads UNDER ATTACK (1)", lobby_row(A, code))
    check(bool(wait(lambda: B.is_visible(".hud-siege") and "DOTS" in B.inner_text(".hud-siege"), 4)),
          "S3i B's siege bar shows (DOTS · TOWERS)", B.evaluate("() => document.querySelector('.hud-siege') && document.querySelector('.hud-siege').outerHTML"))
    time.sleep(3.5)
    bl = B.evaluate("() => window.__BL")
    shd = [x for x in bl if x["sh"] and not x["pow"]]
    dim = [x["lum"] for x in shd if x["dim"]]
    bright = [x["lum"] for x in shd if not x["dim"]]
    after = [x["lum"] for x in bl if not x["sh"] and not x["pow"]]
    md = sum(dim) / len(dim) if dim else 0
    mb = sum(bright) / len(bright) if bright else 0
    ok = len(dim) >= 3 and len(bright) >= 3 and md < 0.6 * mb
    cut = (md + mb) / 2
    agree = sum(1 for x in shd if (x["lum"] < cut) == x["dim"])
    check(ok and agree >= 0.85 * len(shd), "S3j B's shielded hero blinks: dim %.0f vs bright %.0f lum over %d frames (%d agree with the rule)"
          % (md, mb, len(shd), agree), (len(dim), len(bright), md, mb))
    check(len(after) >= 3 and min(after) > cut, "S3k after the shield: no dim frame (%d frames, min %.0f)"
          % (len(after), min(after) if after else -1), after[:10])

    # (B left for its waiting place at S3c, S3l: it stands there now)
    pk = wait(lambda: B.evaluate(PARKED), 25, 0.1)
    B.evaluate(STOP)
    check(bool(pk), "S3l B waits at the bottom edge %s, away from the ghost" % (PARK,), B.evaluate(DIAG))

    # ---------------- S4: A watches (the bar), tpl, one world ----------------
    A.click("#siegeAlert button[data-x='watch']")
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["net"] and x["net"]["watch"]
                      and x["opened"] and x["alive"][bseat] else None)(st(A)), 10)
    check(bool(s), "S4a WATCH on the alert bar: A watches the live maze", st(A))
    if not s: return
    vb = wait(lambda: A.is_visible("#cmdBtn"), 4)
    if vb and not A.is_visible("#cmdPanel"): A.click("#cmdBtn")
    check(bool(vb) and bool(wait(lambda: A.is_visible("#cmdPanel"), 4)),
          "S4b COMMAND opens the commander's panel")
    check(bool(wait(lambda: A.is_visible(".hud-siege"), 4)), "S4c A's siege bar shows",
          A.evaluate("() => document.querySelector('.hud-siege').outerHTML"))
    bm = A.evaluate(BANNER)
    check("DIED" not in bm, "S4c' no death banner over the commander's live maze", bm)
    for P in (A, B): P.evaluate(HREC)
    vis = A.evaluate("""() => { const a = window.__PAC_APP, v = a.loop().view(), cv = document.getElementById('cv');
        const r = cv.getBoundingClientRect();
        for (let i = 0; i < v.ghosts.length; i++){ const g = v.ghosts[i]; if (g.eaten) continue;
          const p = a.screenOf(g.x, g.y);
          if (p && p[0] > r.left + 30 && p[0] < r.right - 30 && p[1] > r.top + 30 && p[1] < r.bottom - 30)
            return [i, p[0], p[1], g.x, g.y]; }
        return null; }""")
    if vis:
        gi = vis[0]
        A.mouse.click(vis[1], vis[2])
        sel = wait(lambda: A.evaluate("() => document.getElementById('cmdPanel').dataset.ghost"), 3)
        a1 = A.evaluate("([x, y]) => window.__PAC_APP.screenOf(x, y)", [vis[3] - 3, vis[4] - 3])
        a2 = A.evaluate("([x, y]) => window.__PAC_APP.screenOf(x, y)", [vis[3] + 3, vis[4] + 3])
        A.mouse.move(a1[0], a1[1]); A.mouse.down(); A.mouse.move(a2[0], a2[1], steps=4); A.mouse.up()
        A.click("#cmdPanel button[data-x='passive']")
        A.fill("#cmdPanel input[name='range']", "4")
        A.dispatch_event("#cmdPanel input[name='range']", "input")
        A.click("#cmdPanel button[data-x='apply']")
        note("tpl through the real panel (ghost %d on A's canvas, selected %s)" % (gi, sel))
    else:
        gi = 0
        A.evaluate("""() => { const w = window.__PAC_APP.world(), g = w.ghosts[0], S = w.SCALE;
          const x = Math.round(g.x / S), y = Math.round(g.y / S);
          window.__PAC_APP.loop().cmd({ k: "tpl", ghost: 0, kind: "ghost.patrol",
            region: [Math.max(0, x - 3), Math.max(0, y - 3), Math.min(w.COLS - 1, x + 3), Math.min(w.ROWS - 1, y + 3)],
            onDetect: "passive", range: 4 }); return true; }""")
        note("no ghost on A's canvas: tpl through loop.cmd in the panel's shape")
    tA = wait(lambda: (lambda x: x["tpls"][gi] if x["tpls"][gi] else None)(st(A)), 6)
    tB = wait(lambda: (lambda x: x["tpls"][gi] if x["tpls"][gi] else None)(st(B)), 6)
    check(bool(tA) and tA == tB and tA["kind"] == "ghost.patrol" and tA["onDetect"] == "passive"
          and tA["range"] == 4, "S4d the commander's tpl lands on A and B alike", (tA, tB))
    time.sleep(3.0)
    hA, hB = A.evaluate(HGET), B.evaluate(HGET)
    n, bad = cmp_hashes(hA, hB)
    check(n >= 40 and not bad, "S4e wireHash A/B equal at %d common ticks" % n, bad[:3])
    p = shot(A, "s4-commander"); note("shot " + p)
    p = shot(B, "s4-attacker-B"); note("shot " + p)
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S4f the commander leaves to the lobby")

    # ---------------- S5: C attacks, A defends, C dies ----------------
    A.mouse.click(5, 300)
    beeps1 = len(A.evaluate("() => window.__BEEPS"))
    check(bool(wait(lambda: C.is_visible(btn), 6)), "S5a C's lobby offers ATTACK")
    C.click(btn)
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] > 0
                      and x["seat"] != bseat and x["alive"][x["seat"]] else None)(st(C)), 10)
    check(bool(s), "S5b C is in the owned maze with a live hero", st(C))
    if not s: return
    cseat = s["seat"]
    al = wait(lambda: A.is_visible("#siegeAlert") and "ATTACKERS 2" in A.inner_text("#siegeAlert"), 6)
    check(bool(al), "S5c A gets the alert again (ATTACKERS 2)", A.inner_text("#siegeAlert"))
    bp = wait(lambda: len(A.evaluate("() => window.__BEEPS")) > beeps1, 3)
    check(bool(bp), "S5d a new alert beeps again")
    A.click("#siegeAlert button[data-x='defend']")
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] == 0
                      and x["net"] and not x["net"]["watch"] and x["alive"][0] else None)(st(A)), 10)
    check(bool(s), "S5e DEFEND: A's hero is in its maze (seat 0)", st(A))
    A.evaluate(WALK, "cell:%d,%d" % PARK_A)      # setup: A waits off the N portal's column
    for P in (A, B, C): P.evaluate(HREC)
    # C to the nearest tower whose flag is not its own
    C.evaluate(WALK, "tower")
    took = wait(lambda: (lambda x: x if x["flags"] and cseat in x["flags"] else None)(st(C)), 60, 0.05)
    C.evaluate(STOP)
    check(bool(took), "S5f C takes a tower's flag", (st(C), C.evaluate(DIAG)))
    if not took: return
    ti = took["flags"].index(cseat)
    check(took["towerBack"][ti] != -1, "S5g its energizer is gone (towerBack set)", took)
    # away from the tower (C runs on), then the canvas
    wait(lambda: (lambda x, v: x if x["tick"] > took["tick"] + 6 else None)(st(C), 0), 3)
    # C walks on (it stands on the tower it took): judge once its hero is off
    def off_tower():
        px_ = C.evaluate(TPIX)
        return px_ if any(t["holder"] == cseat and not t["near"] for t in (px_ or {}).get("towers", [])) else None
    C.evaluate(WALK, "ghost")                                     # off the tower (powered: a ghost it meets goes to eyes)
    pix = wait(off_tower, 6, 0.08) or C.evaluate(TPIX)
    C.evaluate(STOP)
    p = shot(C, "s5-c-holds-tower"); note("shot " + p)
    judged = tower_checks("S5h", pix)
    mine = [t for t in judged if t["holder"] == cseat]
    check(len(mine) >= 1, "S5i C's tower judged on C's canvas (uncovered)",
          [(t["i"], t["holder"], t["near"]) for t in (pix or {}).get("towers", [])])
    # C's power runs out, then into a ghost
    wait(lambda: st(C)["pow"][cseat] <= 0, 12, 0.2)
    C.evaluate(WALK, "ghost")
    dead = wait(lambda: (lambda x: x if not x["alive"][cseat] else None)(st(C)), 90, 0.05)
    t_dead = time.time()
    C.evaluate(STOP)
    check(bool(dead), "S5j C walks into a ghost and dies", (st(C), C.evaluate(DIAG)))
    if not dead: return
    sB = wait(lambda: (lambda x: x if x["flags"][ti] == -1 and not x["alive"][cseat] else None)(st(B)), 5)
    check(bool(sB), "S5k on B too: C's flag is gone (-1)", st(B))
    # setup (world-map spec, line 147): C's page leaves the siege maze for its
    # own maze, a new world, and the hash recorder starts over there; so C's
    # siege-maze hashes are read now, while C's page still shows that maze
    # (before, C left to the lobby, which kept them until S6a)
    hC_siege = C.evaluate(HGET)
    # the grey tower (C's flag gone) on whichever canvas shows it: first C's
    # own (its camera stays where it died, often by the tower), before its
    # page leaves; later B's and A's
    def grey_on(P):
        px_ = P.evaluate(TPIX)
        hit = [t for t in (px_ or {}).get("towers", []) if t["i"] == ti and not t["near"] and t["holder"] == -1]
        return (P, px_) if hit else None
    grey = wait(lambda: not C.evaluate(LOBBY) and grey_on(C), 3, 0.1) or None
    # world-map spec (line 147, "Смърт → ... в своя лабиринт, на началното
    # място"): a death outside the home square opens the home square, so C's
    # page goes to its own maze, not to the lobby; C then opens the lobby the
    # way a player does, by EXIT (a real click on #exit)
    def at_home():
        g, x = C.evaluate(SG), st(C)
        return (g, x) if (g["cur"] and g["cur"] != code and g["cur"] == g["home"] and x and x["opened"]
                          and not C.evaluate(LOBBY)) else None
    back = wait(at_home, 14)
    check(bool(back), "S5m C's page leaves after the death: its own maze (the spec's death rule)",
          (C.evaluate(SG), st(C)))
    leave(C)
    check(bool(wait(lambda: C.evaluate(LOBBY), 5)), "S5m' C's EXIT from its own maze: the lobby")
    t_out = time.time()
    C.__rx.clear()
    C.evaluate("() => { window.__REFUSED.length = 0; }")
    t_click = time.time()
    C.click(btn)
    rf = wait(lambda: frames_of(C.__rx, "refused") or C.evaluate("() => window.__REFUSED.slice()"), 5)
    m = rf[-1] if rf else None
    # siege answers В4: the cool (30 s) runs from the death, not from the
    # auto-exit 8 s later (the leave says {dead}): what is left matches the
    # clock from the death
    want = COOL_MS - (t_click - t_dead) * 1000
    check(bool(m) and m.get("key") == "refused.cool" and 0 < m["args"]["ms"] <= COOL_MS
          and abs(m["args"]["ms"] - want) < 3000,
          "S5n ATTACK again: refused.cool (%s ms left, ~%d by the clock from the death)" % (m and m.get("args"), want), m)
    err = wait(lambda: C.evaluate(LOBBY) and C.inner_text("#menu .err"), 5)
    check(bool(err) and COOL_TEXT in err, "S5o the lobby shows the refusal", err)
    A.evaluate(STOP); time.sleep(0.1)            # (A's wait ends: it stands at PARK_A)
    for P in (B, A):
        if grey: break
        grey = grey_on(P)
    route = None
    if not grey:
        # none shows it: A (the defender) heads for it; its camera looks
        # ahead, so the tower comes on A's canvas before A is near it. The
        # wait is the route's own time: its length in cells at the hero's
        # cell time (w.ct), x1.5 for turns, stops and ghosts, +10 s
        route = A.evaluate(ROUTE, ti)
        A.evaluate(WALK, "tower:%d" % ti)
        tw = time.time()
        grey = wait(lambda: grey_on(A), route["cells"] * route["ct"] * 1.5 / 1000 + 10, 0.08)
        A.evaluate(STOP)
        note("A's walk to tower %d: %s, in view after %.1f s" % (ti, route, time.time() - tw))
    if grey:
        p = shot(grey[0], "s5-grey-tower-" + grey[0].__tag); note("shot " + p)
        tower_checks("S5l(" + grey[0].__tag + ")", grey[1])
    else:
        check(False, "S5l the neutral tower is on some tab's canvas",
              {"route": route, "A": A.evaluate(DIAG), "tower": A.evaluate("(i) => { const v = window.__PAC_APP.loop().view(); return v.siege.towers[i]; }", ti),
               "pix": A.evaluate(TPIX)})

    # ---------------- S6: B wins ----------------
    hA, hB, hC = A.evaluate(HGET), B.evaluate(HGET), hC_siege
    for x, y, hx, hy in (("A", "B", hA, hB), ("A", "C", hA, hC), ("B", "C", hB, hC)):
        n, bad = cmp_hashes(hx, hy)
        check(n >= 40 and not bad, "S6a wireHash %s/%s equal at %d common ticks" % (x, y, n), bad[:3])
    sb = st(B)
    check(sb["alive"][bseat], "S6b B's hero is still alive (the win needs it)", sb)
    B.evaluate("() => window.__PAC_APP.loop().cmd({ k: 'siegeWin' })")
    wB = wait(lambda: (lambda x: x if x["owner"] == bseat else None)(st(B)), 6)
    wA = wait(lambda: (lambda x: x if x["owner"] == bseat else None)(st(A)), 6)
    check(bool(wB) and bool(wA), "S6c siegeWin: B's seat owns the maze on B and A", (st(B)["owner"], st(A)["owner"]))
    check(bool(wait(lambda: code in B.evaluate(SG)["mine"], 6)), "S6d B hears owned", B.evaluate(SG))
    lost = wait(lambda: (lambda g: g if code not in g["mine"] and g["home"] and g["home"] != code else None)(A.evaluate(SG)), 8)
    check(bool(lost), "S6e A hears lost and gets a new starter code", A.evaluate(SG))
    p = shot(B, "s6-b-won"); note("shot " + p)
    hA, hB = A.evaluate(HGET), B.evaluate(HGET)
    n, bad = cmp_hashes(hA, hB)
    check(n >= 40 and not bad, "S6f wireHash A/B equal at %d common ticks through the win" % n, bad[:3])
    leave(A)
    check(bool(wait(lambda: A.evaluate(LOBBY), 5)), "S6g A leaves to the lobby")
    leave(B)
    check(bool(wait(lambda: B.evaluate(LOBBY), 5)), "S6h B leaves to the lobby")
    rA = wait(lambda: (lambda r: r if r and "bravo" in r["text"] else None)(lobby_row(A, code)), 8, 0.3)
    check(bool(rA) and rA["acts"] == [["join", "ATTACK"]], "S6i A's lobby: the maze is B's, ATTACK", rA or lobby_row(A, code))
    rB = wait(lambda: (lambda r: r if r and "bravo" in r["text"] else None)(lobby_row(B, code)), 8, 0.3)
    check(bool(rB) and ["join", "ENTER"] in rB["acts"] and ["watch", "WATCH"] in rB["acts"],
          "S6j B's lobby: its maze, ENTER and WATCH", rB or lobby_row(B, code))
    newhome = A.evaluate(SG)["home"]
    A.__rx.clear()
    A.click("#menu button[data-x='maze']")
    s = wait(lambda: (lambda x: x if x and x["mode"] == "conquest" and x["opened"] else None)(st(A)), 10)
    wels = frames_of(A.__rx, "welcome")
    wl = wels[-1] if wels else None
    # world-map plan R4 (Task 7): a starter room has SIEGE_SEATS seats from
    # creation (the free ones are holes from tick 0), its ghosts pinned to
    # the 1-seat count; S6k predates R4 and expected 1 seat
    check(bool(s) and s["heroes"] == SIEGE_SEATS and bool(wl) and wl.get("N") == SIEGE_SEATS and not wl.get("owned")
          and A.evaluate(SG)["cur"] == newhome and newhome != code,
          "S6k A's MY MAZE: a new SIEGE_SEATS-seat conquest (the starter, plan R4)", (s, wl, newhome))
    check(bool(wl) and (wl.get("worldOpts") or {}).get("ghosts") == 1,
          "S6k' the new starter's ghosts stay at the 1-seat count (worldOpts.ghosts 1)", wl and wl.get("worldOpts"))
    leave(A)
    wait(lambda: A.evaluate(LOBBY), 5)

    # ---------------- S7: the cool runs out ----------------
    left = COOL_MS - (time.time() - t_out) * 1000 + 1500
    if left > 0: time.sleep(left / 1000)
    C.click(btn)
    s = wait(lambda: (lambda x: x if x and x["mode"] == "owned" and x["opened"] and x["seat"] >= 0
                      and x["alive"][x["seat"]] else None)(st(C)), 10)
    check(bool(s), "S7a after the cool C may ATTACK again (now B's maze)", st(C))
    check(bool(wait(lambda: B.is_visible("#siegeAlert"), 6)), "S7b the new owner B gets the alert")

    for P in (A, B, C):
        check(not P.__errs, "S8 %s: no page errors" % P.__tag, P.__errs)
    for c_ in (cA, cB, cC): c_.close()

main()
