# test-b0/test-probe-plugin.py — siege Task 11 (net §8.1): the encapsulation
# proof. A test plugin (test-b0/fixtures/probe-plugin: a layer `probe` {n}
# with a checksum, the command {k:"probeSet", n} for seat 1 only, the world
# option probeStart, an onSeatIn that puts the hero on the first free cell
# from the top-left) rides the real relay and the new page with no change
# to net-server.js, src/adapters/net-relay/* or src/app/loop.js.
#
# Own relay on a free port (PAC_TEST_PLUGINS names the probe; the page asks
# for it with ?plugins=probe), killed by its PID at the end. 3 tabs, each
# behind a WebSocket wrapper whose one-way delay (window.__LAG, ms) the gate
# sets; FIFO, so the order is kept as on TCP.
#   J1 A creates a room with worldOpts {probeStart: 7} and starts; B joins
#      (seat 1): probe n == 7 on both, hero 1 on the first free cell.
#   J2 probeSet from seat 1 (B) -> applied on A and B.
#   J3 C joins late (seat 2) and catches up: n is the set value, hero 2 on
#      the first free cell (as the rule finds it on C's world).
#   J4 probeSet from seat 2 (C) -> sent and delivered, ignored everywhere.
#   J5 C's link is delayed 1.5 s each way: the relay cuts C (LAG_CUT), the
#      delay goes, C comes back on the same socket (BACK) and plays on.
#   J6 wireHash equal on every pair of tabs at every common tick.
#   D1 a forced divergence in the probe layer only (the plugin's devSkew on
#      B's world): the H check kills the room (DESYNC) and layers.js
#      attribute() names `probe` at the first tick the tabs differ.
# Run (cwd = the repo):
#   PAC_PAGE=index.html <venv>/python3 -I _v9-work/pw.py test-b0/test-probe-plugin.py
import os, socket, subprocess, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.environ.get("PAC_PAGE", "index.html")
PROBE_MOD = "test-b0/fixtures/probe-plugin/index.js"
START, SET1, SET2 = 7, 42, 99

def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]; s.close()
    return p

PORT = free_port()
BASE = "http://127.0.0.1:%d/%s?plugins=probe" % (PORT, PAGE)

fails = []
def check(ok, what, info=None):
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else "  · " + str(info)[:600]))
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

VIS = ("Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});"
       "Object.defineProperty(document,'visibilityState',{get:()=>'visible',configurable:true});")

# the per-tab link: window.__LAG ms one way, both directions, FIFO (a
# message never overtakes an earlier one); 0 and nothing queued = at once
LAGWS = """(() => {
  window.__LAG = 0; window.__CUTFROM = null;
  const Nat = window.WebSocket;
  function LagWS(url, protocols){
    const w = this, so = protocols === undefined ? new Nat(url) : new Nat(url, protocols);
    const lane = () => { let last = 0, n = 0;
      return (f) => { const now = Date.now(), at = Math.max(now + (window.__LAG | 0), last);
        last = at;
        if (at <= now && n === 0){ f(); return; }
        n++; setTimeout(() => { n--; f(); }, at - now); }; };
    const out = lane(), inn = lane();
    Object.defineProperty(w, 'readyState', { get: () => so.readyState });
    Object.defineProperty(w, 'url', { get: () => so.url });
    w.send = (m) => out(() => { try { if (so.readyState === 1) so.send(m); } catch (e) {} });
    w.close = (c, r) => { try { so.close(c, r); } catch (e) {} };
    so.onopen = (e) => inn(() => { if (w.onopen) w.onopen(e); });
    so.onmessage = (e) => { const d = e.data;
      inn(() => { if (typeof d === 'string' && d.indexOf('"cut"') >= 0) {
                    try { const m = JSON.parse(d); if (m.t === 'cut') window.__CUTFROM = m.from; } catch (x) {} }
                  if (w.onmessage) w.onmessage({ data: d }); }); };
    so.onerror = (e) => inn(() => { if (w.onerror) w.onerror(e); });
    so.onclose = (e) => inn(() => { if (w.onclose) w.onclose(e); });
  }
  LagWS.CONNECTING = 0; LagWS.OPEN = 1; LagWS.CLOSING = 2; LagWS.CLOSED = 3;
  window.WebSocket = LagWS;
})();"""

# per tick of the room's world: its wireHash and layerSums (only once the
# room opened: a joiner's placeholder world is not the room's), tagged with
# the world's generation (a resume bundle builds a new world); latches a cut
SAMPLER = """() => { if (window.__REC) return true;
  const R = window.__REC = new Map(); window.__CUT = false; window.__GEN = 0; let lw = null, lt = -1;
  setInterval(() => { const a = window.__PAC_APP, l = a && a.loop();
    const n = a && a.net();
    if (n && n.cut) window.__CUT = true;
    if (!l || !l.opened() || !n || n.seat < 0) return;
    const w = l.world();
    if (w === lw && w.tick === lt) return;
    if (w !== lw && lw) window.__GEN++;
    lw = w; lt = w.tick;
    R.set(w.tick, { h: w.wireHash() >>> 0, s: w.layerSums(), g: window.__GEN });
    if (R.size > 6000) R.delete(R.keys().next().value);
  }, 5);
  return true; }"""

ST = """() => { const a = window.__PAC_APP, w = a && a.world(), n = a && a.net();
  if (!w || !n) return null;
  const S = w.SCALE;
  return { tick: w.tick, state: w.state, seat: a.seat(), dead: n.dead, msg: n.msg,
           cut: n.cut, n: w.layerState.probe ? w.layerState.probe.n : null,
           heroes: w.heroes.map(h => [Math.round(h.x / S), Math.round(h.y / S), h.alive ? 1 : 0]) }; }"""

# the onSeatIn rule, evaluated on the page's world for one seat: the first
# open cell from the top-left no OTHER live hero stands on
FIRST_FREE = """(seat) => { const w = window.__PAC_APP.world(), S = w.SCALE;
  for (let y = 0; y < w.ROWS; y++) for (let x = 0; x < w.COLS; x++){
    if (!w.cell(x, y)) continue;
    if (w.heroes.some((o, i) => i !== seat && o.alive &&
        Math.round(o.x / S) === x && Math.round(o.y / S) === y)) continue;
    return [x, y]; }
  return null; }"""

# the tab's history as the room knows it: a cut tab's old world ran its own
# codes past the cut tick `from`, which the relay voided (net §6.7: the code
# in the hole is 0 for everyone) — those ticks were replaced by the resume
# bundle's world, so the old generation counts only below `from`
HIST = """() => { const f = window.__CUTFROM, g = window.__GEN, o = {}, x = [];
  for (const [t, r] of window.__REC){
    if (f != null && r.g < g && t >= f){ x.push(t); continue; }
    o[t] = r.h; }
  return { h: o, voided: x, from: f, gen: g }; }"""

def st(p): return p.evaluate(ST)

def cmp_pair(ha, hb):
    common = sorted(set(ha) & set(hb), key=int)
    bad = [(t, ha[t], hb[t]) for t in common if ha[t] != hb[t]]
    return len(common), bad

def main():
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PAC_PORT=str(PORT), PAC_TEST_PLUGINS=PROBE_MOD,
               PAC_LAG_CUT="1000", PAC_AWAY_MS="20000")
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
    print("\nGREEN: the probe plugin rides the protocol (join, commands, catch-up, "
          "cut and return, one world) and its divergence is named by layer")

def tab(b, errs, name):
    ctx = b.new_context(viewport={"width": 480, "height": 640})
    ctx.add_init_script(VIS + LAGWS)
    p = ctx.new_page()
    p.on("pageerror", lambda e: errs.append(name + ": " + str(e)))
    p.goto(BASE)
    p.wait_for_function("() => !!window.__PAC_APP", timeout=10000)
    p.evaluate(SAMPLER)
    return p

def open_room(p, code, create):
    p.evaluate("""([code, create, start]) => { const a = window.__PAC_APP; a.lobby.close();
        a.play(create ? { kind: 'create', code, worldOpts: { probeStart: start } }
                      : { kind: 'join', code }); return true; }""", [code, create, START])

def run(b):
    errs = []
    code = "PROBE%d@4" % (int(time.time()) % 100000)
    A = tab(b, errs, "A"); B = tab(b, errs, "B"); C = tab(b, errs, "C")
    tabs = {"A": A, "B": B, "C": C}

    # ---- J1: create + start, B joins ----
    open_room(A, code, True)
    wait(lambda: A.evaluate("() => { const l = window.__PAC_APP.loop(); return l && l.opened(); }"), 8)
    A.evaluate("() => { window.__PAC_APP.loop().tap(1); return true; }")   # start the round
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["seat"] == 0 else None)(st(A)), 8)
    check(bool(s) and s["n"] == START, "J1a A creates the probe room and plays; probe n == probeStart",
          st(A))
    open_room(B, code, False)
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["seat"] == 1
                      and x["heroes"][1][2] else None)(st(B)), 10)
    sa = st(A)
    ff = B.evaluate(FIRST_FREE, 1)
    check(bool(s) and s["n"] == START and sa["n"] == START,
          "J1b B joins as seat 1; n == %d on A and B (worldOpts through the envelope)" % START, (s, sa))
    check(bool(s) and s["heroes"][1][:2] == ff and wait(lambda: st(A)["heroes"][1][:2] == ff, 3),
          "J1c onSeatIn put hero 1 on the first free cell %s (B and A)" % ff, (s, st(A), ff))

    # ---- J2: probeSet from seat 1 ----
    sent = B.evaluate("(n) => window.__PAC_APP.loop().cmd({ k: 'probeSet', n })", SET1)
    ok = wait(lambda: st(A)["n"] == SET1 and st(B)["n"] == SET1, 5)
    check(bool(sent) and bool(ok), "J2 probeSet from seat 1 is applied on A and B", (sent, st(A), st(B)))

    # ---- J3: a late joiner catches up ----
    time.sleep(1.0)
    open_room(C, code, False)
    s = wait(lambda: (lambda x: x if x and x["state"] == "play" and x["seat"] == 2
                      and x["heroes"][2][2] else None)(st(C)), 10)
    check(bool(s) and s["n"] == SET1, "J3a C joins late as seat 2 and catches up: n == %d" % SET1, st(C))
    ff2 = C.evaluate(FIRST_FREE, 2)
    check(bool(s) and s["heroes"][2][:2] == ff2,
          "J3b onSeatIn put hero 2 on the first free cell %s" % ff2, (s, ff2))

    # ---- J4: probeSet from seat 2 is ignored ----
    sent = C.evaluate("(n) => window.__PAC_APP.loop().cmd({ k: 'probeSet', n })", SET2)
    got = wait(lambda: A.evaluate("() => window.__PAC_APP.net().wire.some(e => e.d === 'rx' && "
                                  "e.t === 'X' && e.src === 2)"), 5)
    time.sleep(1.0)
    ns = [st(p)["n"] for p in (A, B, C)]
    check(bool(sent) and bool(got) and ns == [SET1] * 3,
          "J4 probeSet from seat 2 is delivered and ignored on every tab", (sent, got, ns))

    # ---- J5: C is cut by a delay and returns ----
    t_cut = st(C)["tick"]
    C.evaluate("() => { window.__LAG = 1500; }")
    cut = wait(lambda: C.evaluate("() => window.__CUT"), 12, 0.05)
    C.evaluate("() => { window.__LAG = 0; }")
    check(bool(cut), "J5a a 1.5 s delay gets C cut by the relay ({t:\"cut\"})", st(C))
    back = wait(lambda: (lambda x: x if x and not x["cut"] and not x["dead"] and x["seat"] == 2
                         and x["state"] == "play" and x["tick"] > st(A)["tick"] - 40 else None)(st(C)), 15)
    check(bool(back), "J5b C comes back on the same socket and plays on with A", (st(C), st(A)))
    t_back = st(C)["tick"]
    wait(lambda: st(C)["tick"] > t_back + 60, 8)
    check(bool(back) and st(C)["n"] == SET1 and not st(C)["dead"],
          "J5c after the return C holds n == %d and is alive on the net" % SET1, st(C))

    # ---- J6: one world ----
    hx = {k: p.evaluate(HIST) for k, p in tabs.items()}
    hs = {k: v["h"] for k, v in hx.items()}
    check(hx["C"]["from"] is not None and hx["C"]["gen"] >= 1 and not hx["A"]["voided"] and not hx["B"]["voided"],
          "J5d C's world was rebuilt from the resume bundle (cut from tick %s; %d own ticks past it replaced)"
          % (hx["C"]["from"], len(hx["C"]["voided"])), {k: (v["from"], v["gen"], v["voided"]) for k, v in hx.items()})
    for x, y in (("A", "B"), ("A", "C"), ("B", "C")):
        common, bad = cmp_pair(hs[x], hs[y])
        check(common >= 40 and not bad,
              "J6 %s/%s: wireHash equal at %d common ticks" % (x, y, common), (common, bad[:3]))
    after = [t for t in set(hs["A"]) & set(hs["C"]) if int(t) > t_back]
    check(len(after) >= 20, "J6d A/C share >= 20 ticks after C's return", len(after))

    # ---- D1: forced divergence in probe only ----
    t_skew = B.evaluate("""async () => {
        const m = await import('/%s'); const w = window.__PAC_APP.world();
        m.devSkew(w); return w.tick; }""" % PROBE_MOD)
    dead = wait(lambda: [k for k, p in tabs.items() if st(p)["dead"]], 10)
    check(bool(dead) and all("DESYNC" in (st(tabs[k])["msg"] or "") for k in dead),
          "D1a the H check catches the probe divergence (DESYNC)",
          {k: (st(p)["dead"], st(p)["msg"]) for k, p in tabs.items()})
    time.sleep(0.5)
    ra = A.evaluate("() => [...window.__REC].map(([t, r]) => [t, r.h, r.s])")
    rb = B.evaluate("() => [...window.__REC].map(([t, r]) => [t, r.h, r.s])")
    ma = {t: (h, s) for t, h, s in ra}
    first = None
    for t, h, s in sorted(rb, key=lambda e: e[0]):
        if t in ma and ma[t][0] != h:
            first = (t, ma[t][1], s); break
    check(bool(first) and first[0] >= t_skew,
          "D1b A and B differ first at a tick at or after the skew (%s)" % t_skew,
          first and first[0])
    if first:
        who = A.evaluate("""async ([mine, ref]) => {
            const Core = await import('/src/core/index.js');
            const { makeLayers } = await import('/src/adapters/net-relay/layers.js');
            return makeLayers(Core).attribute({ layerSums: () => mine }, ref); }""",
            [first[2], first[1]])
        diff = sorted(k for k in first[1] if first[1][k] != first[2].get(k))
        check(who == "probe" and diff == ["probe"],
              "D1c layers.js attributes the divergence to layer probe (only probe differs)",
              (who, diff))
    check(not errs, "E1 no page errors", errs)

main()
