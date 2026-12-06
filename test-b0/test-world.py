# test-b0/test-world.py — world-map Task 12: the browser gate of the world
# map on a real relay (its own port, PAC_DEBUG_OPEN=1, PAC_DATA=<tmp file>,
# PAC_RESUME_MS=2000, PAC_TRANSIT_FEE=10). Two tabs, each its own browser
# context (its own CID, nick set in the lobby): A "alpha", B "bravo".
#   W1  A opens MY MAZE first: square (0,0) (pacman-28x31-portals); B
#       second: (1,0) (classic too: new squares take the classic form,
#       world.json newForms, owner 2026-12-05). B wins its maze (the siege
#       gate's injected win: dots cleared, towers taken, one turn) and opens
#       MY MAZE again: its clean owned maze, B in it.
#   W2  A eats dots (score >= 2 fees: two transits), then wins its maze the
#       same way: the stay ends, `earned` reaches the wallet (a probe socket
#       with A's CID asks {t:"wallet"}). A wins because a grey square is
#       freed RESUME_MS after its player passes out of it (R13, spec "всички
#       излязат"); the gate's way home (own, no choice) and the map's "(0,0)
#       mine" need (0,0) to stay A's.
#   W3  refused join: A walks to its E portal; the panel names B's maze;
#       TRANSIT shows the fee and the balance; the join's via.fee is bent by
#       one on the wire -> refused.fee: A is sent home with the refusal
#       notice, its wallet unchanged.
#   W4  the transit: E portal again, the choice panel (B's label), TRANSIT,
#       the fee 10 and the balance, PAY. A's hero shows first just inside
#       B's W portal, in A's world and in B's (never at its start spot), B's
#       page shows the transit notice (A's label), the wallet drops by 10,
#       the relay's map reaches A's page (here = (1,0)).
#   W5  a ghost touches A: A lives (the truce). B presses GHOSTS ATTACK: the
#       truce ends (shield = the tick) on both tabs, B's notice goes. A
#       walks into a ghost and dies: no "YOU DIED" while parked earlier, and
#       A's page goes home: its own square (0,0), its map.
#   W6  TRANSIT again (wallet - 10); A eats one dot in B (its score grows);
#       A walks back to B's W portal: no panel, straight home, the hero just
#       inside A's E portal (an own entry: no fee).
#   W7  the world map on A's page (MAP): (0,0) mine, (1,0) foreign (B's
#       colour), `here` (0,0); the painted canvas has those colours.
#   W8  the relay is killed and started again on the same PAC_DATA: a fresh
#       {t:"home"} for A's CID is the same square (x, y, code); the wallet
#       and B's square survive too.
# Pass: exit 0 and the line WORLD OK.
# Own relay on a free port (PAC_WORLD_PORT pins it), killed by its PID.
# Run (cwd = the repo):
#   <venv>/python -I _v9-work/pw.py test-b0/test-world.py
import json, os, socket, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.environ.get("PAC_PAGE", "index.html")
FEE = 10                       # PAC_TRANSIT_FEE (the clamp's minimum, transit.feeMin)
RESUME_MS = 2000
SIEGE_SEATS = 8
# src/config/world.json: (0,0) is idx 0 -> forms[0], (1,0) idx 1 -> forms[1]
A_MAP = B_MAP = "pacman-28x31-portals"   # every new square is classic (newForms)
B_COLS = 28
A_E, A_E_IN = (27, 15), (26, 15)     # A's E portal and the floor cell inside it
B_W, B_W_IN = (0, 15), (1, 15)       # B's W portal and its inside (classic)

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]; s.close()
    return p

PORT = int(os.environ.get("PAC_WORLD_PORT") or free_port())
BASE = "http://127.0.0.1:%d/%s" % (PORT, PAGE)
TMP = tempfile.mkdtemp(prefix="pac-world-")
DATA = os.path.join(TMP, "world.json")
LOG = os.path.join(TMP, "relay.log")

fails = []
def check(ok, what, info=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else "  · " + str(info)[:900]))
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

INIT = ("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});"
        "Object.defineProperty(document,'visibilityState',{get:()=>'visible',configurable:true});"
        # the CID this tab says to the relay (the first id it sends) and the
        # relay's frames as the page reads them
        "Object.defineProperty(window,'__CID',{configurable:true,get:()=>{ try {"
        "  const me = JSON.parse(sessionStorage.getItem('pac.me') || 'null'); return (me && me.id) || null;"
        "  } catch (e) { return null; } }}); window.__RX = [];"
        "(() => { const s0 = WebSocket.prototype.send;"
        "  WebSocket.prototype.send = function(d){"
        "    if (typeof d === 'string'){ try { const m = JSON.parse(d);"
        # W3: bend one transit join's via.fee on the wire (window.__BEND)
        "      if (window.__BEND && m && m.via && m.via.how === 'transit' && typeof m.via.fee === 'number'){"
        "        m.via.fee += 1; window.__BEND = 0; window.__BENT = m.via.fee; d = JSON.stringify(m); }"
        "    } catch (e) {} }"
        "    return s0.call(this, d); };"
        "  const dsc = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');"
        "  Object.defineProperty(WebSocket.prototype, 'onmessage', { configurable: true, get: dsc.get,"
        "    set(f){ dsc.set.call(this, f && ((e) => { if (typeof e.data === 'string')"
        "      { try { const m = JSON.parse(e.data); if (m && ['refused','map','transit','transitEnd','beyond','home'].includes(m.t)) window.__RX.push(m); } catch (x) {} }"
        "      return f(e); })); } }); })();")

ST = """() => { const a = window.__PAC_APP, w = a && a.world(); if (!w) return null;
  const S = w.SCALE, L = w.layerState, me = a.seat(), g = a.siege(), n = a.net();
  return { tick: w.tick, state: w.state, mode: w.mode, cols: w.COLS, rows: w.ROWS, seat: me,
    heroes: w.heroes.map(h => ({ x: h.x / S, y: h.y / S, alive: h.alive, score: h.score | 0, pow: h.pow })),
    shield: L.siege ? L.siege.shield.map(v => v >= 9e15 ? -7 : v) : null,
    transit: L.portals ? L.portals.transit.slice() : null,
    parked: L.portals ? Object.assign({}, L.portals.parked) : null,
    opened: !!(a.loop() && a.loop().opened()), owner: w.ownerSeat,
    cur: g.cur, home: g.home, mine: g.mine, lobby: a.lobby.isOpen(),
    net: n ? { dead: n.dead, seat: n.seat, owned: n.owned, refused: n.refused } : null }; }"""
LOBBY = "() => window.__PAC_APP.lobby.isOpen()"
PANEL = """() => { const p = document.getElementById('portal');
  if (!p || p.hidden) return null;
  return { text: p.innerText, buttons: [...p.querySelectorAll('[data-x]')].filter(b => !b.hidden)
           .map(b => [b.dataset.x, b.disabled]) }; }"""
NOTES = """() => { const n = document.getElementById('transitNotes');
  return [...n.children].map(c => ({ text: c.innerText, code: c.dataset.code, seat: +c.dataset.seat,
                                     shown: !n.hidden })); }"""
BANNER = "() => document.getElementById('cv').dataset.msg || ''"
RX = "(t) => window.__RX.filter(m => m.t === t)"

WIN = """() => { const w = window.world; w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  return true; }"""
NUDGE = "() => { window.__PAC_APP.loop().tap(1); return true; }"

# a probe socket that is this tab's player (its ident ticket): one message, the first answer of kind
PROBE = """([msg, want]) => new Promise((res) => {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/room');
  const to = setTimeout(() => { try { ws.close(); } catch (e) {} res(null); }, 4000);
  // ident as the page does: this tab's ticket from its book (pac.ids +
  // pac.me), its own tab token, then the question once the relay answers
  let me = null, ids = {};
  try { me = JSON.parse(sessionStorage.getItem('pac.me') || 'null'); ids = JSON.parse(localStorage.getItem('pac.ids') || '{}'); } catch (x) {}
  const e0 = (me && me.id && ids[me.id]) || {};
  ws.onopen = () => ws.send(JSON.stringify({ t: 'ident', id: me && me.id, key: e0.key, tab: me && me.tab }));
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m && m.t === 'ident' && want !== 'ident'){ ws.send(JSON.stringify(msg)); return; }
    if (m && m.t === want){ clearTimeout(to); try { ws.close(); } catch (x) {} res(m); } };
  ws.onerror = () => {}; })"""

def wallet(p):
    m = p.evaluate(PROBE, [{"t": "wallet"}, "wallet"])
    return m["points"] if m else None

# walk my hero (this tab's seat) along shortest routes to the nearest goal
# (siege_walk.py's WALK, from test-siege.py: the turn buttons' path, loop.tap, armed early on a
# shortest route; a double tap = BACK). Goals: "cell:x,y", "ghost" (a live
# ghost), "dot" (any dot). A walk "safe" keeps off energizers and towers
# (not a goal): a powered hero would eat a ghost and end its truce (R1).
WALK = """([goalKind, safe]) => { const D = [[0,-1],[1,0],[0,1],[-1,0]];
  window.__WALK_STOP = false;
  const W = { t: -1e9, s: 0, want: -1 };
  const tap = (l, w, h, sd) => { l.tap(sd); W.s = sd; W.t = w.simMs; W.want = h.want; };
  const step = () => { const a = window.__PAC_APP, l = a.loop(), w = l && l.world();
    if (window.__WALK_STOP) return;
    if (!w || !l.opened()){ requestAnimationFrame(step); return; }
    const me = a.seat(), h = w.heroes[me];
    if (!h || !h.alive){ requestAnimationFrame(step); return; }
    const S = w.SCALE, C = w.COLS, R = w.ROWS, fx = h.x / S, fy = h.y / S;
    const atC = h.x % S === 0 && h.y % S === 0, hd = D[h.h];
    const sx = atC ? fx : hd[0] > 0 ? Math.ceil(fx) : hd[0] < 0 ? Math.floor(fx) : Math.round(fx);
    const sy = atC ? fy : hd[1] > 0 ? Math.ceil(fy) : hd[1] < 0 ? Math.floor(fy) : Math.round(fy);
    const kxy = k => [(k / 1000) | 0, k % 1000];
    let goals;
    if (goalKind === "ghost") goals = w.ghosts.filter(g => !g.eaten).map(g => [Math.round(g.x / S), Math.round(g.y / S)]);
    else if (goalKind === "dot") goals = [...w.dots].map(kxy);
    else goals = [goalKind.slice(5).split(",").map(Number)];
    // a hero placed standing on a dot (by a portal) does not eat it: not a goal
    if (goalKind === "dot" && atC && !h.moving) goals = goals.filter(([x, y]) => !(x === sx && y === sy));
    const gset = new Set(goals.map(([x, y]) => y * C + x));
    const avoid = new Set();
    if (safe){
      for (const k of w.energ){ const [x, y] = kxy(k); avoid.add(y * C + x); }
      const tw = w.layerState.towers;
      if (tw) for (const t of tw.list){ const [x, y] = kxy(t.key); avoid.add(y * C + x); } }
    const open = (x, y) => x >= 0 && y >= 0 && x < C && y < R && (w.cell(x, y) || gset.has(y * C + x));
    const ok = (x, y) => open(x, y) && (!avoid.has(y * C + x) || gset.has(y * C + x));
    const field = (block) => { const dist = new Int32Array(C * R).fill(-1), q = [];
      if (block) w.heroes.forEach((o, i) => { if (i === me || !o.alive) return;
        for (const ox of [Math.floor(o.x / S), Math.ceil(o.x / S)]) for (const oy of [Math.floor(o.y / S), Math.ceil(o.y / S)])
          if (ok(ox, oy) && !(ox === sx && oy === sy)) dist[oy * C + ox] = -2; });
      // the owner does not pass its own ghosts: go round them (not when a ghost is the goal)
      if (block && goalKind !== "ghost") for (const g of w.ghosts){ if (g.eaten) continue;
        for (const ox of [Math.floor(g.x / S), Math.ceil(g.x / S)]) for (const oy of [Math.floor(g.y / S), Math.ceil(g.y / S)])
          if (ok(ox, oy) && !(ox === sx && oy === sy) && !gset.has(oy * C + ox)) dist[oy * C + ox] = -2; }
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
      const armed = (t) => { let x = sx, y = sy;
        for (let n = 0; n < 400; n++){
          if (open(x + D[t][0], y + D[t][1])) return best(x, y, t);
          if (!best(x, y, h.h)) return false;
          x += hd[0]; y += hd[1]; }
        return false; };
      let want = -1;
      if (atC && !h.moving){ for (let d = 0; d < 4 && want < 0; d++) if (best(sx, sy, d)) want = d; }
      else {
        for (const t of [(h.h + 1) % 4, (h.h + 3) % 4]) if (want < 0 && armed(t)) want = t;
        if (want < 0 && best(sx, sy, h.h)) want = h.h;
        if (want < 0 && !atC) want = back;
      }
      const rel = want < 0 ? 0 : (want - h.want + 4) % 4;
      // a hero standing (placed by a portal) already facing the way: one
      // turn starts it, the next frame turns it back
      if (atC && !h.moving && want >= 0 && rel === 0 && gap >= 450){ tap(l, w, h, 1); requestAnimationFrame(step); return; }
      if (rel && !busy){
        if (want === back){ if (gap >= 450){ l.tap(1); tap(l, w, h, 1); } }
        else { const sd = rel === 3 ? -1 : 1;
          if (sd !== W.s || gap >= 450) tap(l, w, h, sd); } } }
    requestAnimationFrame(step); };
  requestAnimationFrame(step); return true; }"""
STOP = "() => { window.__WALK_STOP = true; return true; }"

# per frame: where hero `seat` is first seen alive in this tab's world
# (a new world starts the record again)
FIRST = """(seat) => { window.__FIRST = null; window.__FIRST_STOP = false; let lw = null;
  const f = () => { if (window.__FIRST_STOP) return;
    const a = window.__PAC_APP, w = a && a.world();
    if (w && w !== lw){ lw = w; window.__FIRST = null; }     // a new world: record again
    const h = w && w.heroes[seat];
    if (h && h.alive && !window.__FIRST) window.__FIRST = { x: h.x / w.SCALE, y: h.y / w.SCALE, tick: w.tick, cols: w.COLS };
    requestAnimationFrame(f); };
  requestAnimationFrame(f); return true; }"""
# a ghost on my hero's cell while my hero is alive (every 5 ms)
TOUCH = """() => { window.__TOUCH = []; clearInterval(window.__TOUCHI);
  window.__TOUCHI = setInterval(() => { const a = window.__PAC_APP, w = a && a.world(), me = a && a.seat();
    const h = w && me >= 0 && w.heroes[me]; if (!h || !h.alive) return;
    for (const g of w.ghosts) if (!g.eaten && Math.abs(g.x - h.x) + Math.abs(g.y - h.y) < w.SCALE / 2)
      window.__TOUCH.push({ tick: w.tick, pow: h.pow }); }, 5); return true; }"""
DIAG = """() => { const w = window.__PAC_APP.world(), S = w.SCALE, me = window.__PAC_APP.seat(), h = w.heroes[me];
  return { me: [h.x / S, h.y / S, h.h, h.want, h.moving, h.pow, h.alive], tick: w.tick, mode: w.mode,
           parked: w.layerState.portals && w.layerState.portals.parked,
           dotE: w.dots.has(27015), cellE: w.cell(27, 15), live: window.__PAC_APP.loop().live(),
           ghosts: w.ghosts.map(g => [g.x / S, g.y / S, g.eaten]) }; }"""

def tab(b, nick, tag):
    ctx = b.new_context(viewport={"width": 900, "height": 820}); ctx.add_init_script(INIT)
    p = ctx.new_page()
    p.__errs = []; p.__tag = tag
    p.on("pageerror", lambda e: p.__errs.append(str(e)))
    p.goto(BASE)
    p.wait_for_selector("#lobbyNick", timeout=8000)
    p.fill("#lobbyNick", nick)
    return ctx, p

def start_relay():
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_DATA=DATA,
               PAC_RESUME_MS=str(RESUME_MS), PAC_TRANSIT_FEE=str(FEE),
               PAC_ID_KEY="test-world-fixed-key")  # W8: tickets outlive the restart, as with deploy/dev.env
    lf = open(LOG, "a")
    r = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env, stdout=lf, stderr=subprocess.STDOUT)
    up = wait(lambda: socket.create_connection(("127.0.0.1", PORT), 0.3).close() or True, 8, 0.1)
    if not up: raise RuntimeError("the relay did not start, see " + LOG)
    return r

relay = None
def main():
    global relay
    relay = start_relay()
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            try:
                run(b)
            finally:
                b.close()
    finally:
        try: os.kill(relay.pid, 9)
        except Exception: pass
    print("\nrelay log: " + LOG)
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nWORLD OK")

def in_room(p, cols=None, mode=None, code=None):
    def f():
        s = p.evaluate(ST)
        if not s or not s["opened"] or s["seat"] is None or s["seat"] < 0: return None
        if s["lobby"]: return None
        if cols is not None and s["cols"] != cols: return None
        if mode is not None and s["mode"] != mode: return None
        if code is not None and s["cur"] != code: return None
        if not s["heroes"][s["seat"]]["alive"]: return None
        return s
    return f

def win_maze(p, tag):
    """The injected conquest win, then MY MAZE again: the clean owned maze."""
    p.evaluate(WIN); p.evaluate(NUDGE)
    s = wait(lambda: (lambda x: x if x and x["state"] == "win" else None)(p.evaluate(ST)), 15)
    check(bool(s) and bool(wait(lambda: p.evaluate(ST)["home"] in p.evaluate(ST)["mine"], 6)),
          "%s wins its maze: owned" % tag, p.evaluate(ST))
    p.evaluate("() => window.__PAC_APP.exit()")
    wait(lambda: p.evaluate(LOBBY), 5)
    time.sleep(0.5)
    p.click("button[data-x='maze']")
    s = wait(in_room(p, mode="owned"), 12)
    check(bool(s) and s["heroes"].__len__() == SIEGE_SEATS and s["seat"] == s["owner"],
          "%s's MY MAZE again: its owned maze, %s the owner" % (tag, tag), s or p.evaluate(ST))
    return s

TRACE = """() => { window.__TR = []; let lt = -1; const f = () => { const a = window.__PAC_APP, w = a && a.world();
  if (w && w.tick !== lt){ lt = w.tick; const h = w.heroes[a.seat()];
    if (h) window.__TR.push([w.tick, h.x / w.SCALE, h.y / w.SCALE, h.alive, JSON.stringify(w.layerState.portals.parked)]);
    if (window.__TR.length > 60) window.__TR.shift(); }
  requestAnimationFrame(f); }; requestAnimationFrame(f); return true; }"""
def walk_to_portal(p, cell, secs=120):
    """Walk onto a portal cell until parked; a ghost in the corridor may hold
    the hero (the owner does not pass its own ghosts), so a try that stalls
    goes for a dot a little and comes back."""
    p.evaluate(TRACE)
    is_pk = lambda x: x if x and x["parked"] and str(x["seat"]) in x["parked"] else None
    t0 = time.time(); pk = None
    while not pk and time.time() - t0 < secs:
        p.evaluate(WALK, ["cell:%d,%d" % cell, True])
        pk = wait(lambda: is_pk(p.evaluate(ST)), 15, 0.05)
        p.evaluate(STOP)
        if not pk:
            p.evaluate(WALK, ["dot", True]); time.sleep(2.5); p.evaluate(STOP)
            pk = is_pk(p.evaluate(ST))
    if not pk: print("\n".join(map(str, p.evaluate("() => window.__TR"))))
    return pk

def run(b):
    cA, A = tab(b, "alpha", "A")
    cB, B = tab(b, "bravo", "B")
    st = lambda p: p.evaluate(ST)

    # ---------------- W1: the squares; B wins its maze ----------------
    A.click("button[data-x='maze']")
    sA = wait(in_room(A, mode="conquest"), 12)
    check(bool(sA) and sA["cols"] == 28, "W1a A's MY MAZE: a conquest room on %s (28 cols)" % A_MAP, sA or st(A))
    hA = A.evaluate(RX, "home")
    check(bool(hA) and hA[-1]["x"] == 0 and hA[-1]["y"] == 0 and hA[-1]["map"] == A_MAP,
          "W1b A's home square is (0,0), %s" % A_MAP, hA)
    B.click("button[data-x='maze']")
    sB = wait(in_room(B, mode="conquest"), 12)
    hB = B.evaluate(RX, "home")
    check(bool(sB) and sB["cols"] == B_COLS and bool(hB) and hB[-1]["x"] == 1 and hB[-1]["y"] == 0
          and hB[-1]["map"] == B_MAP, "W1c B's home square is (1,0), %s" % B_MAP, (sB, hB))
    if not (sA and sB): return
    a_code, b_code = hA[-1]["code"], hB[-1]["code"]
    time.sleep(0.5)
    sB = win_maze(B, "W1d B")
    if not sB: return
    bseat = sB["seat"]

    # ---------------- W2: A earns points, then wins ----------------
    A.evaluate(WALK, ["dot", True])
    got = wait(lambda: (lambda x: x if x["heroes"][x["seat"]]["score"] >= 2 * FEE + 10 else None)(st(A)), 40, 0.1)
    A.evaluate(STOP)
    check(bool(got), "W2a A eats dots: score %s" % (got and got["heroes"][got["seat"]]["score"]), st(A))
    w0 = wallet(A)
    check(w0 == 0, "W2b before the stay ends the wallet is 0", w0)
    sA = win_maze(A, "W2c A")
    if not sA: return
    base = sA["heroes"][sA["seat"]]["score"]
    a_seat = sA["seat"]
    pts = wait(lambda: (lambda v: v if v and v >= 2 * FEE else None)(wallet(A)), 6, 0.3)
    check(bool(pts), "W2d the ended stay is earned: wallet %s >= %d" % (pts, 2 * FEE), wallet(A))
    if not pts: return

    # ---------------- W3: refused join (the fee bent on the wire) ----------------
    pk = walk_to_portal(A, A_E)
    check(bool(pk) and pk["parked"].get(str(pk["seat"])) == "E", "W3a A walks onto its E portal: parked E", pk or A.evaluate(DIAG))
    if not pk: return
    pn = wait(lambda: A.evaluate(PANEL), 5)
    check(bool(pn) and "bravo" in pn["text"] and [x[0] for x in pn["buttons"]] == ["attack", "transit", "cancel"],
          "W3b the choice panel names B's maze: ATTACK TRANSIT BACK", pn)
    check("DIED" not in A.evaluate(BANNER), "W3c no death banner while parked", A.evaluate(BANNER))
    A.click("#portal button[data-x='transit']")
    pn = wait(lambda: (lambda x: x if x and "pay" in [b[0] for b in x["buttons"]] else None)(A.evaluate(PANEL)), 5)
    check(bool(pn) and ("costs %d points" % FEE) in pn["text"] and ("have %d" % pts) in pn["text"]
          and ["pay", False] in pn["buttons"], "W3d the pay panel: fee %d, balance %d, PAY enabled" % (FEE, pts), pn)
    gain = pk["heroes"][pk["seat"]]["score"] - base     # this stay's points (sent before the join)
    A.evaluate("() => { window.__BEND = 1; window.__RX.length = 0; }")
    A.click("#portal button[data-x='pay']")
    rf = wait(lambda: A.evaluate(RX, "refused"), 8)
    check(bool(rf) and rf[-1].get("key") == "refused.fee" and A.evaluate("() => window.__BENT") == FEE + 1,
          "W3e a join with a bent fee is refused: refused.fee", rf)
    s = wait(in_room(A, cols=28, mode="owned", code=a_code), 12)
    check(bool(s), "W3f the refusal sends A home: its own owned maze", st(A))
    nt = wait(lambda: (lambda x: x if x and "fee has changed" in x["text"] else None)(A.evaluate(PANEL)), 5)
    check(bool(nt), "W3g the refusal notice shows", A.evaluate(PANEL))
    check(wallet(A) == pts + gain, "W3h no fee taken: the wallet is %s + the stay's %s" % (pts, gain), wallet(A))
    pts = wallet(A); base = s["heroes"][s["seat"]]["score"] if s else 0

    # ---------------- W4: the transit ----------------
    B.evaluate("() => { window.__RX.length = 0; }")
    pk = walk_to_portal(A, A_E)
    check(bool(pk), "W4a A on its E portal again", A.evaluate(DIAG))
    if not pk: return
    pn = wait(lambda: (lambda x: x if x and "bravo" in x["text"] else None)(A.evaluate(PANEL)), 5)
    check(bool(pn), "W4b the choice panel shows B's label", A.evaluate(PANEL))
    A.click("#portal button[data-x='transit']")
    pn = wait(lambda: (lambda x: x if x and "pay" in [b[0] for b in x["buttons"]] else None)(A.evaluate(PANEL)), 5)
    check(bool(pn) and ("costs %d points" % FEE) in pn["text"] and ("have %d" % pts) in pn["text"],
          "W4c the pay panel: fee %d, balance %d" % (FEE, pts), pn)
    pts += pk["heroes"][pk["seat"]]["score"] - base       # the stay ends before the join
    A.evaluate("() => { window.__RX.length = 0; }")
    A.click("#portal button[data-x='pay']")
    s = wait(in_room(A, cols=B_COLS, code=b_code), 12)
    check(bool(s), "W4d A plays in B's maze (B's code)", st(A))
    if not s: return
    aseat_b = s["seat"]
    for P in (A, B): P.evaluate(FIRST, aseat_b)
    fa = wait(lambda: A.evaluate("() => window.__FIRST"), 3)
    me = s["heroes"][aseat_b]
    b_base = me["score"]                                   # A's score as it enters B
    check(abs(me["x"] - B_W_IN[0]) < 0.6 and abs(me["y"] - B_W_IN[1]) < 0.6,
          "W4e A's hero just inside B's W portal %s in A's world" % (B_W_IN,), (me, fa))
    sb = wait(lambda: (lambda x: x if x["heroes"][aseat_b]["alive"] else None)(st(B)), 5)
    fb = B.evaluate("() => window.__FIRST")
    check(bool(sb) and bool(fb) and abs(fb["x"] - B_W_IN[0]) < 0.6 and abs(fb["y"] - B_W_IN[1]) < 0.6,
          "W4f B's world first shows A's hero just inside its W portal", (fb, sb and sb["heroes"][aseat_b]))
    check(bool(sb) and aseat_b in (sb["transit"] or []) and sb["shield"][aseat_b] == -7,
          "W4g B's world: A's seat is a transit, its truce held open", sb)
    nb = wait(lambda: (lambda n: n if n and "alpha" in n[0]["text"] and n[0]["shown"] else None)(B.evaluate(NOTES)), 5)
    check(bool(nb) and nb[0]["seat"] == aseat_b and "GHOSTS ATTACK" in nb[0]["text"],
          "W4h B sees the transit notice (alpha, GHOSTS ATTACK)", B.evaluate(NOTES))
    w1 = wait(lambda: (lambda v: v if v == pts - FEE else None)(wallet(A)), 4, 0.3)
    check(w1 == pts - FEE, "W4i A's wallet drops by the fee: %s -> %s" % (pts, wallet(A)), wallet(A))
    mp = wait(lambda: A.evaluate(RX, "map"), 5)
    # (the relay pushes to every socket of the CID; the room's has `here`)
    mh = wait(lambda: [m for m in A.evaluate(RX, "map") if m["here"] == {"x": 1, "y": 0}], 5)
    check(bool(mh) and any(q["x"] == 1 and q["y"] == 0 and q["whose"] == "foreign" and q["label"] == "bravo"
                           for q in mh[-1]["squares"]),
          "W4j the relay's map reaches A's page: here (1,0), foreign (bravo)", mp)

    # ---------------- W5: the truce, GHOSTS ATTACK, death, home ----------------
    A.evaluate(TOUCH)
    A.evaluate(WALK, ["ghost", True])
    tc = wait(lambda: A.evaluate("() => window.__TOUCH.length ? window.__TOUCH : null"), 60, 0.05)
    time.sleep(0.6)
    A.evaluate(STOP)
    s = st(A)
    check(bool(tc) and s["heroes"][aseat_b]["alive"] and s["cur"] == b_code,
          "W5a a ghost touches A in the truce: A lives", (tc and tc[:2], A.evaluate(DIAG)))
    sb = st(B)
    check(sb["shield"][aseat_b] == -7, "W5b the truce is still held (nobody ended it)", sb["shield"])
    B.click("#transitNotes button[data-x='unleash']")
    ended = wait(lambda: (lambda x: x if 0 <= x["shield"][aseat_b] <= x["tick"] else None)(st(A)), 6)
    endb = wait(lambda: (lambda x: x if 0 <= x["shield"][aseat_b] <= x["tick"] else None)(st(B)), 6)
    check(bool(ended) and bool(endb) and ended["shield"][aseat_b] == endb["shield"][aseat_b],
          "W5c GHOSTS ATTACK ends the truce on both tabs (shield = tick %s)" % (ended and ended["shield"][aseat_b]),
          (st(A)["shield"], st(B)["shield"]))
    check(not B.evaluate(NOTES), "W5d B's notice is gone", B.evaluate(NOTES))
    wait(lambda: st(A)["heroes"][aseat_b]["pow"] <= 0, 12, 0.2)
    A.evaluate(WALK, ["ghost", True])
    dead = wait(lambda: (lambda x: x if not x["heroes"][aseat_b]["alive"] and not x["parked"] else None)(st(A)), 60, 0.05)
    A.evaluate(STOP)
    check(bool(dead), "W5e a ghost kills A now", A.evaluate(DIAG))
    if not dead: return
    s = wait(in_room(A, cols=28, mode="owned", code=a_code), 20)
    check(bool(s) and s["seat"] == s["owner"], "W5f A's death sends it home: its own square (0,0)", st(A))
    if not s: return
    endn = wait(lambda: B.evaluate(RX, "transitEnd"), 5)
    check(bool(endn) and endn[-1]["seat"] == aseat_b, "W5g B hears transitEnd", endn)
    gain_b = dead["heroes"][aseat_b]["score"] - b_base     # the stay in B, as W3h/W6d count it
    w2 = wait(lambda: (lambda v: v if v == pts - FEE + gain_b else None)(wallet(A)), 4, 0.3)
    check(w2 == pts - FEE + gain_b,
          "W5h the fee stays spent: the wallet is %s - %d + the stay in B's %s" % (pts, FEE, gain_b), wallet(A))
    w2 = wallet(A)
    base = s["heroes"][s["seat"]]["score"]

    # ---------------- W6: in again, a dot, back home ----------------
    pk = walk_to_portal(A, A_E)
    check(bool(pk), "W6a A on its E portal a third time", A.evaluate(DIAG))
    if not pk: return
    pn = wait(lambda: (lambda x: x if x and "bravo" in x["text"] else None)(A.evaluate(PANEL)), 5)
    A.click("#portal button[data-x='transit']")
    pn = wait(lambda: (lambda x: x if x and "pay" in [b[0] for b in x["buttons"]] else None)(A.evaluate(PANEL)), 5)
    check(bool(pn) and ("have %d" % w2) in pn["text"], "W6b the pay panel shows the balance %s" % w2, pn)
    A.click("#portal button[data-x='pay']")
    s = wait(in_room(A, cols=B_COLS, code=b_code), 12)
    check(bool(s), "W6c A in B's maze by TRANSIT again", st(A))
    if not s: return
    aseat_b = s["seat"]
    w2 += pk["heroes"][pk["seat"]]["score"] - base
    check(wait(lambda: wallet(A) == w2 - FEE, 4, 0.3), "W6d the wallet drops by the fee again (%s - %d)" % (w2, FEE), wallet(A))
    sc0 = s["heroes"][aseat_b]["score"]
    A.evaluate(WALK, ["dot", True])
    gr = wait(lambda: (lambda x: x if x["heroes"][aseat_b]["score"] > sc0 else None)(st(A)), 30, 0.05)
    A.evaluate(STOP)
    check(bool(gr), "W6e a transit eats dots: score %d -> %s" % (sc0, gr and gr["heroes"][aseat_b]["score"]),
          A.evaluate("() => ({ dots: window.__PAC_APP.world().dots.size, d: (" + DIAG + ")() })"))
    A.evaluate("() => { window.__RX.length = 0; }")
    pk = walk_to_portal(A, B_W)
    check(bool(pk) and pk["parked"].get(str(pk["seat"])) == "W", "W6f A walks onto B's W portal", pk or A.evaluate(DIAG))
    if not pk: return
    A.evaluate(FIRST, a_seat)
    seen = []
    def home_again():
        pn = A.evaluate(PANEL)
        if pn: seen.append(pn)
        return in_room(A, cols=28, code=a_code)()
    s = wait(home_again, 12, 0.03)
    check(bool(s) and not seen, "W6g no choice: straight back to A's own square", (s, seen))
    # (the hero comes in a few frames after the room: wait for its first frame)
    fa = wait(lambda: A.evaluate("() => window.__FIRST"), 3, 0.03)
    check(bool(fa) and fa["cols"] == 28 and abs(fa["x"] - A_E_IN[0]) < 0.6 and abs(fa["y"] - A_E_IN[1]) < 0.6,
          "W6h A's hero appears just inside its own E portal %s" % (A_E_IN,), fa)
    check(not A.evaluate(RX, "refused"), "W6i the own entry is not refused", A.evaluate(RX, "refused"))

    # ---------------- W7: the world map ----------------
    A.evaluate("() => { window.__RX.length = 0; }")
    # (owner 2026-12-06: the map is open from the start; MAP closes it, and
    # opening it again asks the relay for a fresh one)
    if not A.evaluate("() => document.getElementById('worldMap').hidden"): A.click("#mapBtn")
    A.click("#mapBtn")
    mp = wait(lambda: [m for m in A.evaluate(RX, "map") if m["here"]], 5)
    m = mp[-1] if mp else None
    sq = {(q["x"], q["y"]): q for q in (m or {}).get("squares", [])}
    check(bool(m) and m["here"] == {"x": 0, "y": 0} and sq.get((0, 0), {}).get("whose") == "mine"
          and sq.get((1, 0), {}).get("whose") == "foreign" and sq[(1, 0)].get("label") == "bravo",
          "W7a A's map: (0,0) mine, (1,0) foreign (bravo), here (0,0)", m)
    check("cid" not in json.dumps(m or {}).lower() and A.evaluate("() => window.__CID") not in json.dumps(m or {}),
          "W7b the map carries no CID", m)
    px = A.evaluate("""async () => { const T = await import('/src/adapters/assets-pixelnight/theme.js');
      const root = document.getElementById('worldMap'), cv = root.querySelector('canvas');
      return { shown: !root.hidden, w: cv.width, pal: T.loadAssets().get('worldmap') }; }""")
    check(bool(px) and px["shown"], "W7c MAP opens the map panel", px)
    # the painted cells: the model's bounds put (0,0) and (1,0) on the canvas
    # where (x - x0, y - y0) * cell lands; read their fill a quarter cell in
    cells = A.evaluate("""() => { const root = document.getElementById('worldMap'), cv = root.querySelector('canvas');
      const cx = cv.getContext('2d'); return { w: cv.width, h: cv.height,
        data: Array.from(cx.getImageData(0, 0, cv.width, cv.height).data) }; }""")
    xs = [q["x"] for q in m["squares"]] + [f["x"] for f in m["fog"]]
    ys = [q["y"] for q in m["squares"]] + [f["y"] for f in m["fog"]]
    x0, y0 = min(xs), min(ys)
    N = cells["w"] // (max(xs) - x0 + 1)          # the canvas spans the model's bounds
    def pix(gx, gy):
        X = int((gx - x0) * N + N * 0.25); Y = int((gy - y0) * N + N * 0.25)
        i = (Y * cells["w"] + X) * 4
        return cells["data"][i:i + 3]
    def rgb(c):
        c = c.strip()
        if c.startswith("#"): return [int(c[i:i + 2], 16) for i in (1, 3, 5)]
        v = c[c.index("(") + 1:c.index(")")].split(",")
        return [int(float(t)) for t in v[:3]]
    near = lambda p, c: sum(abs(a - b) for a, b in zip(p, rgb(c))) <= 60
    pal = px["pal"]
    check(near(pix(0, 0), pal["mine"]), "W7d (0,0) painted in the mine colour %s" % pal["mine"], pix(0, 0))
    # B's home is (1,0): its colour is the tint x + 3y = 1 (app/worldmap/tint.js)
    check(near(pix(1, 0), pal["owners"][1]), "W7e (1,0) painted in B's home colour %s" % pal["owners"][1], pix(1, 0))
    A.click("#mapBtn")

    # ---------------- W8: the relay restarts on the same data ----------------
    home0 = A.evaluate(PROBE, [{"t": "home"}, "home"])
    wl0 = wallet(A)
    time.sleep(3.0)                     # world.flush (2 s): the store wrote it
    global relay
    os.kill(relay.pid, 9); relay.wait()
    relay = start_relay()
    home1 = A.evaluate(PROBE, [{"t": "home"}, "home"])
    check(bool(home0) and bool(home1) and all(home0[k] == home1[k] for k in ("x", "y", "code", "map", "seed"))
          and home1.get("owned") is True, "W8a after the restart A's home is the same square (0,0), owned",
          (home0, home1))
    check(wallet(A) == wl0, "W8b the wallet survives the restart (%s)" % wl0, wallet(A))
    hb = B.evaluate(PROBE, [{"t": "home"}, "home"])
    check(bool(hb) and hb["x"] == 1 and hb["y"] == 0 and hb["code"] == b_code and hb.get("owned") is True,
          "W8c B's square survives too", hb)

    for P in (A, B):
        check(not P.__errs, "W9 %s: no page errors" % P.__tag, P.__errs)
    for c_ in (cA, cB): c_.close()

main()
