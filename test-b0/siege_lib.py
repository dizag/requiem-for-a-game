# test-b0/siege_lib.py — the siege gate's shared parts (split from
# test-siege.py, final review M10): the page's constants, the relay port and
# page URL, the shared `fails` list with check/note/wait, the page probes
# (INIT, ST, SG, ...), the tabs and their screenshots. Not a gate itself.
import json, os, socket, tempfile, time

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
        "    const sv = o.frequency.setValueAtTime.bind(o.frequency); let hz = null;"
        "    o.frequency.setValueAtTime = (v, t) => { if (hz === null) hz = v; return sv(v, t); };"
        "    o.start = (...a) => { window.__BEEPS.push([hz === null ? o.frequency.value : hz, o.type]); return st(...a); };"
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
           tpls: (w.tpl || []).map(t => t ? { kind: t.kind, center: t.center,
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
# The HUD's net and siege lines go to the event log (#eventLog, 1dea9da); a
# line fades after a few seconds, so LOGREC keeps every line's text it saw
# in window.__LOG and LOGTXT gives them joined (one per line).
LOGREC = """() => { if (window.__LOGREC) return true; window.__LOGREC = true; window.__LOG = [];
  const host = document.getElementById('eventLog');
  const take = () => host.querySelectorAll('[data-text]').forEach((e) => {
    if (!window.__LOG.includes(e.textContent)) window.__LOG.push(e.textContent); });
  take(); new MutationObserver(take).observe(host, { childList: true, subtree: true }); return true; }"""
LOGTXT = "() => (window.__LOG || []).join('\\n')"

def cmp_hashes(a, b):
    common = sorted(set(a) & set(b), key=int)
    bad = [(t, a[t], b[t]) for t in common if a[t] != b[t]]
    return len(common), bad

# a session by code through the page's play hook: the lobby offers only
# ENTER (2026-11-28), so WATCH and ATTACK on a code are no longer rows
PLAY = """([kind, code]) => { window.__PAC_APP.lobby.close();
  window.__PAC_APP.play({kind, code, mode: 'conquest'}); return true; }"""
ENTER_ROW = "() => !!document.querySelector(\"#menu button[data-x='maze']\")"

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

# Setup, world-map Task 12: MY MAZE is the player's square. New squares take
# the classic form only since 2026-12-05 (src/config/world.json newForms);
# older squares keep theirs. The gate's relay gets its own data file
# (PAC_DATA, in SHOTS) whose square (0,0) is already there, free, in the
# weave form: A, the first player placed, takes it, so A's maze is weave,
# the map this gate was written on (see BASE).
SEED = """const { squareCode } = require('./relay-world.cjs');
process.stdout.write(JSON.stringify({ v: 1, records: {}, known: {}, wallets: {}, squares: { '0,0': {
  x: 0, y: 0, code: squareCode(0, 0, 0), form: 'weave-50x70-portals', owner: null,
  seed: 1234567, gen: 0, idx: 0, placed: null } } }));"""
def seed_weave():
    """the relay's data file with square (0,0) free in the weave form; its path"""
    import subprocess
    out = subprocess.run(["node", "-e", SEED], cwd=HERE, capture_output=True, text=True, check=True).stdout
    path = os.path.join(SHOTS, "relay-data.json")
    with open(path, "w") as f: f.write(out)
    return path
