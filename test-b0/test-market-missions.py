# test-b0/test-market-missions.py — Market part 2 (missions at the market,
# 98d3f2c): the browser gate on a real relay (its own free port,
# PAC_DEBUG_OPEN=1, PAC_DATA=<tmp file>, PAC_TRANSIT_FEE=10, a fixed
# PAC_ID_KEY). Three tabs, each its own browser context and its own ACCOUNT
# (postCourier refuses guests): the gate signs their tickets with the fixed
# key (server/identity/id-tickets.cjs) and puts them in pac.ids / pac.me.
#   A "alpha"   home (0,0): the courier's poster, later the package's buyer
#   B "bravo"   home (1,0) (the market (2,0)'s W neighbour): the courier's
#               target owner and the package's seller
#   C "charlie" home (1,1): the courier's taker and deliverer
# Seeded before the run (the relay is started once to make the grid, then
# again on the patched file): A's wallet 1600 and 3 bombs; C's wallet 60; one
# GAME mission in B's hand (where "hand", the record a carrier has after
# leaving a maze alive with a picked-up package; dest (0,1), reward 150).
# In play a player gets one only so: a package spawns (every 60 s) on a floor
# cell of a conquest room whose seated owner knows a square 2..4 away; the
# hero walks over it; it leaves that maze alive ("hand"); at a market the
# hand has no clock (MissionCarry.holdAtMarket).
# Ownership is played, not seeded: each wins its maze (test-world's WIN).
#   M1  A transits into B's maze (A's E portal) and walks onto B's E portal;
#       C transits in by its N portal and does the same; B walks there from
#       its own maze: each page is the market, with the missions list (empty
#       note), the sell box (hidden for A/C, shown for B with its package)
#       and the send-an-artifact form.
#   M2  A's courier form: (1,0) bravo, bombs, the min line 700 (dist 1);
#       a reward of 50 disables SEND with the reason (M4a) and a raw
#       postCourier of 50 is refused.courierReward on the page's alert (M4b);
#       reward 700 SEND: A's points -700, bombs 3 -> 2; the row on every
#       page; on A's own page TAKE is off (missionOwn); on B's off
#       (missionOwnDest) and B's raw takeCourier -> refused.missionOwnDest.
#   M3  B sells its package: the sell box's after-fee line (price - ceil(
#       price * feePct / 100)); LIST; the row on every page; C (points <
#       price) sees BUY off with missionFunds (M4c) and its raw buyMission is
#       refused.missionFunds (M4d); A buys: A -price, B +price-fee, A now
#       carries it (A's sell box shows).
#   M2' C takes the courier (free): C's sell box shows it (carrying); C
#       exits the market W (transit into B's maze), walks to the goal cell
#       the relay stamped: C's wallet +700, B's pack gets the bomb, A's page
#       says "Your delivery arrived."
# Screenshots: PAC_SHOTS (default <repo>/shots/market-live/).
# Pass: exit 0 and the line MARKET MISSIONS OK.
# Own relay on a free port (PAC_MM_PORT pins it), killed by its PID.
# Run (cwd = the repo):
#   <venv>/python -I tools/pw.py test-b0/test-market-missions.py
import base64, hashlib, hmac, json, math, os, socket, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.environ.get("PAC_PAGE", "index.html")
SHOTS = os.environ.get("PAC_SHOTS") or os.path.join(HERE, "shots", "market-live")
FEE = 10                       # PAC_TRANSIT_FEE (transit.feeMin)
RESUME_MS = 2000
SIEGE_SEATS = 8
ID_KEY = "test-market-missions-key"
COLS = 28                      # every new square is pacman-28x31-portals
E_PORT, N_PORT, S_PORT = (27, 15), (14, 0), (14, 30)
PER_SQUARE = 700               # config mission.perSquare: min reward = 700 * dist
A_ID, B_ID, C_ID = "acct-alpha", "acct-bravo", "acct-charlie"
A_PTS, C_PTS, A_BOMBS = 1600, 60, 3
GAME_REWARD = 150

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]; s.close()
    return p

PORT = int(os.environ.get("PAC_MM_PORT") or free_port())
BASE = "http://127.0.0.1:%d/%s" % (PORT, PAGE)
TMP = tempfile.mkdtemp(prefix="pac-mm-")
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
# (not a goal) while it has another way: a powered hero would eat a ghost
# and end its truce (R1).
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
    // a portal that is not the goal is a way OUT of this maze (a dot detour
    // over the entry portal took the hero back home): never a step
    const portals = new Set();
    for (let x = 0; x < C; x++) for (const y of [0, R - 1]) portals.add(y * C + x);
    for (let y = 0; y < R; y++) for (const x of [0, C - 1]) portals.add(y * C + x);
    // "safe" keeps off energizers and towers, but only as a preference: the
    // owned maze spawns energizers at random, and one in the only corridor
    // to the goal (25,15 in the E tunnel) left no route at all, so the hero
    // stood for good (d0 -1 every frame, no tap sent)
    const unsafe = new Set();
    if (safe){
      for (const k of w.energ){ const [x, y] = kxy(k); unsafe.add(y * C + x); }
      const tw = w.layerState.towers;
      if (tw) for (const t of tw.list){ const [x, y] = kxy(t.key); unsafe.add(y * C + x); } }
    const open = (x, y) => x >= 0 && y >= 0 && x < C && y < R && (w.cell(x, y) || gset.has(y * C + x));
    // the hero's own cell is never avoided: a hero that ran on past its turn
    // onto a tower (a dead end) would get no route at all and stand for good
    const okOff = (soft) => (x, y) => { const k = y * C + x;
      return open(x, y) && (gset.has(k) || (x === sx && y === sy) || (!portals.has(k) && !soft.has(k))); };
    let ok = okOff(unsafe);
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
    // the first route the hero has, most careful first: round the bodies
    // and off the unsafe cells; then through bodies; then over unsafe cells
    const TRIES = [[unsafe, true], [unsafe, false], [new Set(), true], [new Set(), false]];
    let dist = null;
    for (const [soft, block] of TRIES){ ok = okOff(soft); dist = field(block); if (dist[sy * C + sx] >= 0) break; }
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
        if not pk: note("walk_to_portal try stalled: %s" % (p.evaluate(DIAG),))
        if not pk:
            p.evaluate(WALK, ["dot", True]); time.sleep(2.5); p.evaluate(STOP)
            pk = is_pk(p.evaluate(ST))
    if not pk: print("\n".join(map(str, p.evaluate("() => window.__TR"))))
    return pk


# the relay's ticket of an account id (id-tickets.cjs): exp "." base64url(HMAC(key, id|exp))
def ticket(pid):
    exp = int(time.time() * 1000) + 24 * 3600 * 1000
    mac = hmac.new(ID_KEY.encode(), ("%s|%d" % (pid, exp)).encode(), hashlib.sha256).digest()
    return "%d.%s" % (exp, base64.urlsafe_b64encode(mac).decode().rstrip("="))

INIT = ("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});"
        "Object.defineProperty(document,'visibilityState',{get:()=>'visible',configurable:true});"
        "window.__RX = []; window.__TX = [];"
        "(() => { const s0 = WebSocket.prototype.send;"
        "  WebSocket.prototype.send = function(d){"
        "    if (typeof d === 'string'){ try { const m = JSON.parse(d);"
        # the lobby line: the socket marketIn goes out on (raw sends of M2/M4 use it)
        "      if (m && m.t === 'marketIn') window.__LOBBY = this;"
        "      if (m && /Mission|Courier|marketIn/.test(m.t)) window.__TX.push(m);"
        "    } catch (e) {} }"
        "    return s0.call(this, d); };"
        "  const dsc = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage');"
        "  Object.defineProperty(WebSocket.prototype, 'onmessage', { configurable: true, get: dsc.get,"
        "    set(f){ dsc.set.call(this, f && ((e) => { if (typeof e.data === 'string')"
        "      { try { const m = JSON.parse(e.data); if (m && ['refused','transit','home','market','mission','courier'].includes(m.t)) window.__RX.push(m); } catch (x) {} }"
        "      return f(e); })); } }); })();")
# this tab's account (pac.ids + pac.me), set once per tab before the page's scripts
SEAT_ID = ("(() => { if (!location.protocol.startsWith('http') || sessionStorage.getItem('pac.me')) return;"
           " localStorage.setItem('pac.ids', JSON.stringify({ %s: { key: %s, kind: 'account' } }));"
           " sessionStorage.setItem('pac.me', JSON.stringify({ id: %s, tab: %s })); })();")

# the market page as the player sees it (null: the page is not up)
MK = """() => { const h = document.getElementById('market'); if (!h || h.hidden) return null;
  const q = (s) => h.querySelector(s), tx = (s) => { const e = q(s); return e ? e.textContent.trim() : null; };
  const rows = [...h.querySelectorAll('li.market-mission')].map(li => { const b = li.querySelector('[data-market-x="mission"]'),
    g = (s) => li.querySelector(s).textContent.trim();
    return { id: b.dataset.id, to: g('[data-market-to]'), cargo: g('[data-market-cargo]'), reward: g('[data-market-reward]'),
             left: g('[data-market-left]'), cost: g('[data-market-cost]'), act: b.querySelector('[data-market-act]').textContent.trim(),
             off: b.disabled, why: g('[data-market-why]'), desc: b.getAttribute('aria-describedby') }; });
  const sell = q('form[data-market-form="sell"]'), cour = q('form[data-market-form="courier"]');
  const err = q('[data-market-err]'), note = q('[data-market-notice]');
  return { points: tx('[data-market-points]'), fee: tx('[data-market-fee]'),
    err: err.hidden ? '' : err.textContent.trim(), notice: note.hidden ? '' : note.textContent.trim(),
    list: !!q('[data-market-missions]'), empty: !q('[data-market-nomissions]').hidden, rows,
    sell: sell ? { hidden: sell.hidden, price: q('#market-sell-price').value, get: tx('[data-market-get]'),
                   off: q('#market-sell-go').disabled, why: tx('#market-why-sell') } : null,
    courier: cour ? { hidden: cour.hidden, to: [...q('#market-courier-to').options].map(o => [o.value, o.textContent]),
                      what: [...q('#market-courier-what').options].map(o => [o.value, o.textContent]),
                      n: q('#market-courier-n').value, reward: q('#market-courier-reward').value,
                      min: tx('#market-courier-min'), off: q('[data-market-key="courier-send"]').disabled,
                      why: tx('#market-why-courier'),
                      desc: q('[data-market-key="courier-send"]').getAttribute('aria-describedby') } : null }; }"""
DIAG = """() => { const w = window.__PAC_APP.world(), S = w.SCALE, me = window.__PAC_APP.seat(), h = w.heroes[me];
  return { me: [h.x / S, h.y / S, h.h, h.want, h.moving, h.pow, h.alive], tick: w.tick, mode: w.mode,
           parked: w.layerState.portals && w.layerState.portals.parked,
           dotE: w.dots.has(27015), cellE: w.cell(27, 15), live: window.__PAC_APP.loop().live(),
           ghosts: w.ghosts.map(g => [g.x / S, g.y / S, g.eaten]), energ: [...w.energ] }; }"""
RAW = "(m) => { window.__LOBBY.send(JSON.stringify(m)); return true; }"
CLEAR = "() => { window.__RX.length = 0; window.__TX.length = 0; return true; }"
GOAL = """() => { const a = window.__PAC_APP, w = a && a.world(), L = w && w.layerState.mission;
  const k = L && L.goal ? L.goal[a.seat()] : undefined; return k === undefined ? null : [(k / 1000) | 0, k % 1000]; }"""

def market(p):
    """The relay's market state for this tab's player (a probe socket)."""
    return p.evaluate(PROBE, [{"t": "market"}, "market"])

def mk(p): return p.evaluate(MK)

def shot(p, name):
    os.makedirs(SHOTS, exist_ok=True)
    path = os.path.join(SHOTS, name)
    try: p.screenshot(path=path, full_page=True)
    except Exception as e: note("screenshot %s failed: %s" % (name, e))
    return path

def tab(b, nick, tag, pid):
    ctx = b.new_context(viewport={"width": 900, "height": 1000}); ctx.add_init_script(INIT)
    ctx.add_init_script(SEAT_ID % (json.dumps(pid), json.dumps(ticket(pid)), json.dumps(pid), json.dumps("tab-" + pid)))
    p = ctx.new_page()
    p.__errs = []; p.__tag = tag
    p.on("pageerror", lambda e: p.__errs.append(str(e)))
    p.goto(BASE)
    p.wait_for_selector("#lobbyNick", timeout=8000)
    p.fill("#lobbyNick", nick)
    return ctx, p

def start_relay():
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_DATA=DATA,
               PAC_RESUME_MS=str(RESUME_MS), PAC_TRANSIT_FEE=str(FEE), PAC_ID_KEY=ID_KEY)
    lf = open(LOG, "a")
    r = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env, stdout=lf, stderr=subprocess.STDOUT)
    up = wait(lambda: socket.create_connection(("127.0.0.1", PORT), 0.3).close() or True, 8, 0.1)
    if not up: raise RuntimeError("the relay did not start, see " + LOG)
    return r

def stop_relay(r):
    try: os.kill(r.pid, 9); r.wait(5)
    except Exception: pass

def seed():
    """Start the relay once (it makes the grid and the market), then patch the
    file: wallets, A's bombs, the game mission in B's hand. Returns the grid."""
    r = start_relay()
    try:
        ok = wait(lambda: "2,0" in json.load(open(DATA))["squares"], 10, 0.2)
    finally:
        stop_relay(r)
    if not ok: raise RuntimeError("the relay wrote no grid, see " + LOG)
    d = json.load(open(DATA))
    now = int(time.time() * 1000)
    d["wallets"] = {A_ID: {"points": A_PTS, "ledger": []}, C_ID: {"points": C_PTS, "ledger": []}}
    d["kits"] = {A_ID: {"pack": [{"type": "bombs", "count": A_BOMBS, "left": None, "hp": None, "on": False}],
                        "hp": 5, "rescue": 0}}
    d["missions"] = {"gm-seed1": {"id": "gm-seed1", "from": {"x": 1, "y": 0}, "dest": {"x": 0, "y": 1}, "dist": 2,
                                  "reward": GAME_REWARD, "until": now + 2 * 3600 * 1000, "where": "hand",
                                  "code": d["squares"]["1,0"]["code"], "cell": None, "hint": None,
                                  "cid": B_ID, "seat": None, "handUntil": None}}
    json.dump(d, open(DATA, "w"))
    return d["squares"]

def walk_to_market(p, cell=E_PORT, secs=150):
    """Walk onto B's E portal (the market beyond it) until the market page is up."""
    t0 = time.time(); up = None
    while not up and time.time() - t0 < secs:
        p.evaluate(WALK, ["cell:%d,%d" % cell, True])
        up = wait(lambda: mk(p), 20, 0.1)
        p.evaluate(STOP)
        if not up: note("walk_to_market try stalled: %s" % (p.evaluate(DIAG),))
        if not up:
            p.evaluate(WALK, ["dot", True]); time.sleep(2.5); p.evaluate(STOP)
            up = mk(p)
    if not up:                                        # what held the hero: for the report
        note("walk_to_market stuck: %s" % (p.evaluate(DIAG),))
        note("layers: %s" % (p.evaluate("() => Object.keys(window.__PAC_APP.world().layerState)"),))
        shot(p, "stuck-%s.png" % p.__tag)
    return up

def transit(p, cell, label, code, tag):
    """From the own maze: onto `cell`, the choice panel names `label`, TRANSIT, PAY -> in `code`."""
    pk = walk_to_portal(p, cell)
    check(bool(pk), "%s on its portal %s" % (tag, cell), p.evaluate(ST))
    if not pk: return None
    pn = wait(lambda: (lambda x: x if x and label in x["text"] else None)(p.evaluate(PANEL)), 5)
    check(bool(pn), "%s's choice panel names %s" % (tag, label), p.evaluate(PANEL))
    if not pn: return None
    p.click("#portal button[data-x='transit']")
    wait(lambda: (lambda x: x if x and "pay" in [b[0] for b in x["buttons"]] else None)(p.evaluate(PANEL)), 5)
    p.click("#portal button[data-x='pay']")
    s = wait(in_room(p, cols=COLS, code=code), 12)
    check(bool(s), "%s plays in %s's maze by TRANSIT" % (tag, label), p.evaluate(ST))
    return s

def row(p, rid):
    m = mk(p)
    return next((r for r in (m or {}).get("rows", []) if r["id"] == rid), None)

def raw_refused(p, msg, key, text, what):
    """Send msg raw on the page's lobby line: the relay answers refused `key`
    and the page's alert says `text`."""
    p.evaluate(CLEAR); p.evaluate(RAW, msg)
    got = wait(lambda: [m for m in p.evaluate(RX, "market") if m.get("refused")], 6)
    shown = wait(lambda: (lambda m: m if m and text in m["err"] else None)(mk(p)), 4)
    check(bool(got) and got[-1]["refused"] == key and bool(shown),
          "%s: the relay sends %s, the page's alert says it" % (what, key), (got and got[-1].get("refused"), mk(p) and mk(p)["err"]))

def ledger(pid):
    try: return json.load(open(DATA))["wallets"].get(pid, {}).get("ledger", [])
    except Exception: return []

relay = None
def main():
    global relay
    grid = seed()
    relay = start_relay()
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            try:
                run(b, grid)
            finally:
                b.close()
    finally:
        stop_relay(relay)
    print("\nrelay log: " + LOG + "\nshots: " + SHOTS)
    if fails:
        print("\nRED: " + "; ".join(fails)); sys.exit(1)
    print("\nMARKET MISSIONS OK")

def run(b, grid):
    a_code, b_code, c_code = grid["0,0"]["code"], grid["1,0"]["code"], grid["1,1"]["code"]
    cA, A = tab(b, "alpha", "A", A_ID)
    cB, B = tab(b, "bravo", "B", B_ID)
    cC, C = tab(b, "charlie", "C", C_ID)
    st = lambda p: p.evaluate(ST)

    # ---------------- the homes, each owned (the injected win) ----------------
    for p, tag, code in ((A, "A", a_code), (B, "B", b_code), (C, "C", c_code)):
        p.click("button[data-x='maze']")
        s = wait(in_room(p, mode="conquest"), 12)
        check(bool(s) and s["cur"] == code, "%s's MY MAZE is its home square %s" % (tag, code), s or st(p))
        if not s: return
        time.sleep(0.4)
    for p, tag in ((B, "B"), (A, "A"), (C, "C")):
        if not win_maze(p, tag): return

    # ---------------- M1: three players reach the market ----------------
    if not transit(A, E_PORT, "bravo", b_code, "M1a A"): return
    up = walk_to_market(A)
    check(bool(up), "M1b A walks onto B's E portal: the market page", st(A))
    if not transit(C, N_PORT, "bravo", b_code, "M1c C"): return
    up = walk_to_market(C)
    check(bool(up), "M1d C walks onto B's E portal: the market page", st(C))
    B.evaluate(CLEAR)
    up = walk_to_market(B)
    check(bool(up), "M1e B walks onto its own E portal: the market page", st(B))
    if not all(mk(p) for p in (A, B, C)): return
    for p, tag in ((A, "A"), (C, "C")):
        m = mk(p)
        check(m["list"] and m["empty"] and not m["rows"] and m["sell"]["hidden"] and m["courier"] and not m["courier"]["hidden"],
              "M1f %s's page: the missions list (empty note), no sell box, the courier form" % tag, m)
    m = mk(B)
    check(m["list"] and m["empty"] and not m["sell"]["hidden"] and m["sell"]["price"] == str(GAME_REWARD)
          and m["courier"] and not m["courier"]["hidden"],
          "M1g B's page: the list, the sell box for its package (price %d), the courier form" % GAME_REWARD, m)
    for p, tag in ((A, "A"), (B, "B"), (C, "C")): shot(p, "m1-%s-market.png" % tag)

    # ---------------- M2 / M4: A's courier form ----------------
    sA = market(A)
    pts0 = sA["points"]
    bombs0 = next((s_["count"] for s_ in sA["kit"]["pack"] if s_["type"] == "bombs"), 0)
    tg = [t for t in sA["targets"] if (t["x"], t["y"]) == (1, 0)]
    check(bool(tg) and tg[0]["dist"] == 1 and tg[0]["min"] == PER_SQUARE,
          "M2a the relay's targets for A: (1,0) bravo, dist 1, min %d" % PER_SQUARE, sA["targets"])
    # (the seeded 3 plus what the won mazes gave: read, not assumed)
    check(bombs0 >= A_BOMBS, "M2b A carries %d bombs (>= the seeded %d), points %s" % (bombs0, A_BOMBS, pts0), sA["kit"])
    co = mk(A)["courier"]
    to = dict(co["to"])
    check("1,0" in to and "bravo" in to["1,0"] and "1 square" in to["1,0"] and "bombs" in [v for v, _ in co["what"]],
          "M2c A's form offers bravo (1,0), 1 square away, and bombs (%s)" % co["what"], co)
    A.select_option("#market-courier-to", "1,0"); A.select_option("#market-courier-what", "bombs")
    co = wait(lambda: (lambda c: c if str(PER_SQUARE) in c["min"] else None)(mk(A)["courier"]), 3)
    check(bool(co) and co["reward"] == str(PER_SQUARE) and not co["off"],
          "M2c' bravo picked: the min line, the reward follows the min, SEND on", mk(A)["courier"])
    A.fill("#market-courier-n", "1")
    A.fill("#market-courier-reward", "50")
    A.locator("#market-courier-n").focus()            # the view writes no field that has focus
    co = wait(lambda: (lambda c: c if c["off"] else None)(mk(A)["courier"]), 3)
    check(bool(co) and "too low" in co["why"] and co["desc"] == "market-why-courier",
          "M4a a reward of 50 < min: SEND off, the reason named (aria-describedby)", mk(A)["courier"])
    shot(A, "m4-A-courier-low.png")
    raw_refused(A, {"t": "postCourier", "dest": {"x": 1, "y": 0}, "type": "bombs", "n": 1, "reward": 50},
                "refused.courierReward", "too low", "M4b a raw postCourier with reward 50")
    check(market(A)["points"] == pts0, "M4c the refused post took no points", market(A)["points"])
    A.fill("#market-courier-reward", str(PER_SQUARE))
    A.locator("#market-courier-n").focus()
    wait(lambda: not mk(A)["courier"]["off"], 3)
    A.evaluate(CLEAR)
    A.click("[data-market-key='courier-send']")
    ack = wait(lambda: [x for x in A.evaluate(RX, "market") if x.get("ack") == "postCourier"], 6)
    check(bool(ack), "M2d SEND: the relay acks postCourier", A.evaluate(RX, "market"))
    sA = market(A)
    bombs1 = next((s_["count"] for s_ in sA["kit"]["pack"] if s_["type"] == "bombs"), 0)
    check(sA["points"] == pts0 - PER_SQUARE and bombs1 == bombs0 - 1,
          "M2e A's points %s -> %s (-%d), bombs %d -> %d" % (pts0, sA["points"], PER_SQUARE, bombs0, bombs1), sA)
    crs = [x for x in sA["missions"] if x["kind"] == "courier"]
    if not check(len(crs) == 1, "M2f one courier row at the market", sA["missions"]): return
    cid_ = crs[0]["id"]
    ra = wait(lambda: row(A, cid_), 4)
    check(bool(ra) and ra["off"] and ra["act"] == "TAKE" and "yours" in ra["why"] and "bravo" in ra["to"]
          and "bombs" in ra["cargo"].lower() and str(PER_SQUARE) in ra["reward"],
          "M2g A's own row: to bravo, 1 bomb, reward 700, TAKE off (That one is yours)", ra)
    rb = wait(lambda: row(B, cid_), 6)
    check(bool(rb) and rb["off"] and "own maze" in rb["why"],
          "M2h B (the target's owner) sees the row, TAKE off: addressed to your own maze", rb)
    rc = wait(lambda: row(C, cid_), 6)
    check(bool(rc) and not rc["off"] and rc["act"] == "TAKE", "M2i C sees the row, TAKE on (free)", rc)
    raw_refused(B, {"t": "takeCourier", "id": cid_}, "refused.missionOwnDest", "own maze",
                "M2j B's raw takeCourier")
    for p, tag in ((A, "A"), (B, "B"), (C, "C")): shot(p, "m2-%s-courier-row.png" % tag)

    # ---------------- M3 / M4: B sells its game package ----------------
    sB, sC = market(B), market(C)
    check(bool(sB["carrying"]) and sB["carrying"]["id"] == "gm-seed1" and not sB["carrying"]["listed"],
          "M3a the relay: B carries the game package, not listed", sB["carrying"])
    price = sC["points"] + 50                     # above C's points, within A's
    fee = int(math.ceil(price * sB["feePct"] / 100.0))
    B.fill("#market-sell-price", str(price))
    sb = wait(lambda: (lambda s_: s_ if ("%d" % (price - fee)) in (s_["get"] or "") else None)(mk(B)["sell"]), 3)
    check(bool(sb) and not sb["off"],
          "M3b B's sell box at %d: 'You get %d points after the fee' (fee %s%%)" % (price, price - fee, sB["feePct"]),
          mk(B)["sell"])
    shot(B, "m3-B-sell-box.png")
    B.evaluate(CLEAR)
    B.click("#market-sell-go")
    ack = wait(lambda: [x for x in B.evaluate(RX, "market") if x.get("ack") == "sellMission"], 6)
    check(bool(ack), "M3c LIST: the relay acks sellMission", B.evaluate(RX, "market"))
    rb = wait(lambda: row(B, "gm-seed1"), 4)
    check(bool(rb) and rb["act"] == "TAKE BACK" and not rb["off"] and str(price) in rb["cost"] and mk(B)["sell"]["hidden"],
          "M3d B's own row: TAKE BACK, the price %d; the sell box is gone" % price, (rb, mk(B)["sell"]))
    rc = wait(lambda: row(C, "gm-seed1"), 6)
    check(bool(rc) and rc["off"] and rc["act"] == "BUY" and "Not enough points" in rc["why"]
          and rc["desc"] == "market-why-m-gm-seed1",
          "M4d C (points %s < %d) sees BUY off: Not enough points (aria-describedby)" % (sC["points"], price), rc)
    shot(C, "m4-C-buy-funds.png")
    raw_refused(C, {"t": "buyMission", "id": "gm-seed1", "price": price}, "refused.missionFunds",
                "Not enough points", "M4e C's raw buyMission")
    ra = wait(lambda: row(A, "gm-seed1"), 6)
    check(bool(ra) and not ra["off"] and ra["act"] == "BUY", "M3e A sees the listing, BUY on", ra)
    pa0, pb0 = market(A)["points"], market(B)["points"]
    A.evaluate(CLEAR)
    A.click("[data-market-x='mission'][data-id='gm-seed1']")
    ack = wait(lambda: [x for x in A.evaluate(RX, "market") if x.get("ack") == "buyMission"], 6)
    check(bool(ack), "M3f BUY: the relay acks buyMission", A.evaluate(RX, "market"))
    sA, sB = market(A), market(B)
    check(sA["points"] == pa0 - price and sB["points"] == pb0 + price - fee,
          "M3g A pays %d (%s -> %s); B gets %d (%s -> %s)" % (price, pa0, sA["points"], price - fee, pb0, sB["points"]),
          (sA["points"], sB["points"]))
    check(bool(sA["carrying"]) and sA["carrying"]["id"] == "gm-seed1" and not sB["carrying"],
          "M3h A now carries the package; B does not", (sA["carrying"], sB["carrying"]))
    sa = wait(lambda: (lambda s_: s_ if not s_["hidden"] else None)(mk(A)["sell"]), 4)
    check(bool(sa) and not row(A, "gm-seed1") and not row(C, "gm-seed1"),
          "M3i A's page: its sell box shows the package; the row is gone everywhere", (mk(A)["sell"], mk(C)["rows"]))
    check(bool(wait(lambda: A.evaluate(RX, "mission"), 3)), "M3j A's page gets the mission window", A.evaluate(RX, "mission"))
    for p, tag in ((A, "A"), (B, "B")): shot(p, "m3-%s-after-sale.png" % tag)

    # ---------------- M2': C takes the courier and delivers it ----------------
    C.evaluate(CLEAR)
    C.click("[data-market-x='mission'][data-id='%s']" % cid_)
    ack = wait(lambda: [x for x in C.evaluate(RX, "market") if x.get("ack") == "takeCourier"], 6)
    check(bool(ack), "M2k TAKE: the relay acks takeCourier", C.evaluate(RX, "market"))
    sC = market(C)
    check(bool(sC["carrying"]) and sC["carrying"]["id"] == cid_ and sC["carrying"]["reward"] == PER_SQUARE,
          "M2l the relay: C carries the courier package (reward %d)" % PER_SQUARE, sC["carrying"])
    sc = wait(lambda: (lambda s_: s_ if not s_["hidden"] else None)(mk(C)["sell"]), 4)
    check(bool(sc) and sc["price"] == str(PER_SQUARE) and not row(C, cid_) and not row(A, cid_),
          "M2m C's sell box shows the package (price %d); the row is gone" % PER_SQUARE, (mk(C)["sell"], mk(C)["rows"]))
    shot(C, "m2-C-carrying.png")
    kb0 = market(B)["kit"]
    bb0 = next((s_["count"] for s_ in kb0["pack"] if s_["type"] == "bombs"), 0)
    C.click("#market [data-market-x='exit'][data-side='W'][data-how='transit']")
    s = wait(in_room(C, cols=COLS, code=b_code), 12)
    check(bool(s), "M2n C leaves the market W by TRANSIT: in B's maze", st(C))
    if not s: return
    goal = wait(lambda: C.evaluate(GOAL), 8)
    check(bool(goal), "M2o the relay stamped C's goal cell %s" % (goal,), C.evaluate(RX, "mission"))
    if not goal: return
    w0 = wallet(C)
    C.evaluate(WALK, ["cell:%d,%d" % tuple(goal), True])
    paid = wait(lambda: [x for x in C.evaluate(RX, "mission") if x.get("paid")], 90, 0.2)
    C.evaluate(STOP)
    check(bool(paid), "M2p C walks onto the goal: the relay pays (mission paid)", (C.evaluate(RX, "mission"), C.evaluate(DIAG)))
    w1 = wait(lambda: (lambda v: v if v == w0 + PER_SQUARE else None)(wallet(C)), 5, 0.3)
    check(w1 == w0 + PER_SQUARE, "M2q C's wallet %s -> %s (+%d)" % (w0, wallet(C), PER_SQUARE), wallet(C))
    kb1 = wait(lambda: (lambda k: k if next((s_["count"] for s_ in k["pack"] if s_["type"] == "bombs"), 0) == bb0 + 1 else None)(market(B)["kit"]), 5, 0.3)
    check(bool(kb1), "M2r B (the target's owner) gets the bomb: %d -> %d" % (bb0, bb0 + 1), market(B)["kit"])
    nt = wait(lambda: (lambda m: m if m and "delivery arrived" in m["notice"] else None)(mk(A)), 5)
    check(bool(nt), "M2s A's market page: 'Your delivery arrived.'", mk(A))
    shot(C, "m2-C-delivered.png"); shot(A, "m2-A-delivered-notice.png")
    time.sleep(3.0)                                   # the store writes the file
    lg = [e for e in ledger(C_ID) if e.get("ref") == cid_]
    check(any(e["delta"] == PER_SQUARE for e in lg), "M2t C's ledger: +%d for %s" % (PER_SQUARE, cid_), ledger(C_ID))

    for P in (A, B, C):
        check(not P.__errs, "M9 %s: no page errors" % P.__tag, P.__errs)
    for c_ in (cA, cB, cC): c_.close()

main()
