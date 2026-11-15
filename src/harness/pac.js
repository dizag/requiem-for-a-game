// src/harness/pac.js — window.__PAC on the new page (B0 T15): the old
// pac-harness.js test hook, with the same members and return shapes, over
// the app's hooks (window.__PAC_APP, src/app/main.js) instead of the old
// page globals. Two new members: cmd(c) sends a command intent, view()
// returns the last buildView View. Test-only: the core never sees it and
// the app runs the same without it.
//
// main.js loads with a top-level await (the map file, the view modules),
// so this module may run first: every member reads __PAC_APP at call time,
// and net.open() waits for it.
//
// The old page's own globals that the browser gates reach are mirrored
// here too: NET.ws (readyState, close() = a drop without leave), world
// (the live world object), netExit (the exit; a gate may wrap it) and
// DEATH_TXT (the death banner with the core's killer marker, or null).
const S = 1000;                        // core scale: 1000 mc = 1 cell
const CELL = 34, ANCHOR = { x: 230, y: 500 };

const app = () => window.__PAC_APP || null;
const loop = () => { const a = app(); return a ? a.loop() : null; };
const net = () => { const a = app(); return a ? a.netApi() : null; };
const world = () => { const l = loop(); return l ? l.world() : null; };
const ready = () => new Promise((res) => {
  const t = () => (app() ? res(app()) : setTimeout(t, 30));
  t();
});
function seat(){ const l = loop(); return l ? l.seat() : 0; }

// a solo session on demand (the old page always had a world): a new one
// when asked for a seed, when there is none, or when a room is open
function soloLoop(seed){
  const a = app();
  if (!a) return null;
  const l = a.loop();
  if (l && !net() && seed === undefined) return l;
  return a.solo(seed);
}

window.__PAC = {
  CELL, ANCHOR,
  init(seed){ const a = app(); if (a) a.solo(seed); },
  maze(){
    const w = world();
    let h = 2166136261 >>> 0;
    for (let i = 0; i < w.maze.length; i++){ h ^= w.maze[i]; h = Math.imul(h, 16777619) >>> 0; }
    return w.COLS + "x" + w.ROWS + ":" + (h >>> 0);
  },
  start(){
    const n = net();
    if (n){                             // the old startGame on a net
      const st = n.status();
      if (st.dead || st.watch) location.reload();
      return;
    }
    const w = world();
    const l = !w || w.state === "over" || w.state === "win" ? app() && app().solo() : soloLoop();
    if (l) l.begin();
  },
  turn(dir){
    const w = world(), l = loop();
    if (!w || w.state !== "play"){ window.__PAC.start(); return; }
    if (net()){ l.tap(dir); return; }
    const h = w.heroes[0];
    h.lastTurnDir = dir;
    h.want = (h.want + (dir < 0 ? 3 : 1)) % 4;
  },
  tapTurn(dir){ const l = loop(); if (l) l.tap(dir); },
  step(ms){ const l = loop(); return l ? l.step(ms) : ""; },
  cmd(c){ const l = loop(); return l ? l.cmd(c) : false; },
  view(){ const l = loop(); return l ? l.view() : null; },
  net: {
    open(code, url, opts){
      opts = opts || {};
      ready().then((a) => {
        a.lobby.close();
        a.play({
          kind: opts.watch ? "watch" : opts.create ? "create" : "join",
          code: code || "E2E",
          ...(url ? { url } : {}),
          ...(opts.conquest ? { mode: "conquest" } : {}),
          ...(opts.coolTicks ? { coolTicks: opts.coolTicks } : {}),
          ...(opts.resumeSeat != null ? { resumeSeat: opts.resumeSeat } : {}),
        });
      });
    },
    stat(){
      const n = net(), w = world(), l = loop();
      if (!n || !w) return null;
      const st = n.status();
      return { tick: w.tick, state: w.state, dead: st.dead, gone: false,
               hero: l.seat(), acc: l.acc(), stall: st.stalled, exec: st.exec,
               paused: st.paused, held: st.held, hash: w.tickHash() };
    },
    leave(){ const n = net(); if (n) n.leave(); },
    tap(dir){ const l = loop(); if (l) l.tap(dir); },
    wire(k){ const n = net(); return n ? n.status().wire.slice(-(k || 30)) : []; },
    drop(b){ const n = net(); if (n) n.setDrop(!!b); },
    probe(){
      const n = net(), w = world();
      const me = seat();
      const h = w && w.heroes && w.heroes[me];
      if (!n || !h) return { tick: w ? w.tick : -1, ready: false };
      const st = n.status();
      return { tick: w.tick, state: w.state, dead: st.dead, hero: me,
               hs: w.heroes.map((q) => [+(q.x / S).toFixed(2), +(q.y / S).toFixed(2), q.alive ? 1 : 0]),
               x: +(h.x / S).toFixed(2), y: +(h.y / S).toFixed(2), dir: h.h,
               hash: w.tickHash(), exec: st.exec,
               lead: st.exec >= 0 ? w.tick - st.exec : 0,
               paused: st.paused, held: st.held, stall: st.stalled, dropN: st.dropN,
               sent: st.wire.filter((e) => e.d === "tx").length,
               got: st.wire.filter((e) => e.d === "rx").length,
               hist: n.hist(60),
               tail: st.wire.slice(-20) };
    },
  },
  st: () => world().state,
  msg: () => world().msg,
  cell(x, y){ return world().cell(Math.round(x), Math.round(y)); },
  err: () => world().loopErr,
  snap(){
    const w = world(), h = w.heroes[0], l = loop();
    return { state: w.state, x: h.x / S, y: h.y / S, h: h.h,
             want: h.want, moving: h.moving, camA: l.cam(), camTarget: h.camTarget,
             score: h.score, dist: w.dots0 - w.dots.size };
  },
  ghostsRaw: () => world().ghosts.map((g) => ({ x: g.x / S, y: g.y / S, h: g.h,
                                                moving: g.moving, rest: g.rest })),
  ghostSet(i, x, y, h, rest){ world().ghostSet(i, x, y, h, rest); },
  setPos(x, y, h){ world().setPos(0, x, y, h); },
  traceOn(){
    const w = world();
    w.trace = [];
    const conv = () => w.trace.map(([x0, y0, x1, y1, side]) => [x0 / S, y0 / S, x1 / S, y1 / S, side]);
    return {
      get length(){ return w.trace.length; },
      filter(f){ return conv().filter(f); },
      map(f){ return conv().map(f); },
      find(f){ return conv().find(f); },
      some(f){ return conv().some(f); },
      slice(a, b){ return conv().slice(a, b); },
      forEach(f){ conv().forEach(f); },
      [Symbol.iterator](){ return conv()[Symbol.iterator](); },
    };
  },
};

// ---- the old page's globals the gates reach ----
Object.defineProperty(window, "NET", {
  configurable: true,
  get(){
    const n = net();
    if (!n) return null;
    return { ws: { get readyState(){ return n.socketState(); }, close(){ n.dropSocket(); } },
             get dead(){ return n.status().dead; } };
  },
});
Object.defineProperty(window, "world", { configurable: true, get: world });
Object.defineProperty(window, "DEATH_TXT", {
  configurable: true,
  get(){
    const l = loop(), d = l && l.deathNow();
    return d ? d.text + (d.by ? " · " + d.by : "") : null;
  },
});
window.netExit = () => { const a = app(); if (a) a.exit(); };
