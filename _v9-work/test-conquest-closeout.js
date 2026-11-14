/* _v9-work/test-conquest-closeout.js — Phase A, Task 7: the review's
   carried-over items, one section each. No relay, no browser.

   A  parity: in conquest, net-layers.js project() = the core's
      layerChecksums() at EVERY tick through towers taken, a failed
      attempt, the cooldown, the reset and a win (and a classic control).
      The gate has teeth: a projection that ignores the |Q suffix differs.
   B  `conquered` after a resume: a win that falls inside the resume
      replay (pac-net.js, {t:"C", seat}) is still sent — once, from the
      seat; a second call and a watcher send nothing.
   C  room code: MAZE- + 8 uppercase hex from a hash of the FULL CID;
      plain-http CIDs (timestamp + random) that share a prefix get
      different codes; same CID = same code.
   D  view-only reads: pac-rooms.js reads conquest only through the view
      file (no NET.room, no netConquestInfo()); pac-render.js does not
      test world.state === "cool"; conquestLobby() gives inMyRoom/refused.
   E  cqAutoStart has ONE definition (net-catchup.js, exported); pac-net.js
      uses it and does not define its own.
   Run (cwd = project): node _v9-work/test-conquest-closeout.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const Core = require("../pacman-core.js");
const Layers = require("../net-layers.js");
const Catchup = require("../net-catchup.js");
const ROOT = path.join(__dirname, "..");
const src = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
let fails = 0;
function check(ok, label, detail) {
  console.log((ok ? "PASS  " : "FAIL  ") + label +
              (detail !== undefined ? "  [" + String(detail).slice(0, 300) + "]" : ""));
  if (!ok) fails++;
}

// ---- helpers (as in test-conquest.js) ----
function freezeGhosts(w) { for (const g of w.ghosts) g.rest = 1e9; w.spawnQueue = []; }
function placeOn(w, key) {
  const x = (key / 1000) | 0, y = key % 1000;
  w.setPos(0, x, y, w.DIRS.findIndex((v) => w.cell(x + v[0], y + v[1])));
}
function killHero(w) {
  const h = w.heroes[0];
  h.pow = 0; h.moving = true;
  w.ghostSet(0, h.x / 1000, h.y / 1000, 0, 1e9);
  w.stepTick([0]);
}

// ---------------- A: parity ----------------
function paritySweep(mode) {
  const opts = { seed: 7 };
  if (mode) opts.mode = mode;
  const w = Core.createWorld(opts);
  const r = { n: 0, bad: [], naiveDiff: 0, states: new Set() };
  const naive = () => {             // a dots projection that forgets the |Q suffix
    const sp = Layers.splitSnapshot(w.snapshot().replace(/\|Q.*$/, ""));
    let d = ""; for (const k of w.dots) d += "," + k;
    return Core.fnv1a((sp[0] || "") + d);
  };
  const probe = () => {
    const p = Layers.project(w), c = w.layerChecksums();
    r.n++; r.states.add(w.state);
    if (p.live !== c.live || p.dots !== c.dots)
      r.bad.push(w.tick + ":" + w.state);
    if (naive() !== c.dots) r.naiveDiff++;
  };
  const step = w.stepTick.bind(w);
  w.stepTick = (f) => { step(f); probe(); };
  probe();
  w.start(); probe();
  for (let t = 0; t < 200 && w.state === "play"; t++)        // natural play
    w.stepTick([t % 23 === 0 ? 1 + (t % 2) : 0]);
  if (!w.cq) return { r, w };
  freezeGhosts(w);
  const T = w.cq.towers.map((t) => t.key);
  placeOn(w, T[0]); w.stepTick([0]);                           // tower 1
  placeOn(w, T[1]); w.stepTick([0]);                           // tower 2
  r.towersBefore = w.cq.towers.filter((t) => t.taken).length;
  killHero(w);                                                 // failed attempt
  r.cool = w.state;
  let g = 0;
  while (w.state === "cool" && g++ < 2000) w.stepTick([0]);    // cooldown
  r.reset = w.state + "/" + w.cq.attempt;
  probe();
  w.start(); probe();                                          // attempt 2
  freezeGhosts(w);
  const T2 = w.cq.towers.map((t) => t.key);
  for (let i = 0; i < 3; i++) { placeOn(w, T2[i]); w.stepTick([0]); }
  const last = [...w.dots].find((k) => Math.abs(((k / 1000) | 0) - ((T2[3] / 1000) | 0)) +
                                        Math.abs(k % 1000 - T2[3] % 1000) > 4);
  w.dots = new Set([last]);
  placeOn(w, last); w.stepTick([0]);
  placeOn(w, T2[3]); w.stepTick([0]);                          // win
  r.end = w.state + "/" + w.conquered;
  return { r, w };
}
{
  const { r } = paritySweep("conquest");
  check(r.towersBefore === 2 && r.cool === "cool" && r.reset === "ready/2" && r.end === "win/true",
        "A1 conquest sweep: 2 towers -> cool -> reset (attempt 2) -> win",
        r.towersBefore + " " + r.cool + " " + r.reset + " " + r.end);
  check(r.n > 800 && r.bad.length === 0,
        "A2 conquest: project() = layerChecksums() at every tick (" + r.n + " probes, states " +
        [...r.states].join(",") + ")", r.bad.slice(0, 5).join(" "));
  check(r.naiveDiff === r.n, "A3 the gate has teeth: a projection without |Q differs every tick",
        r.naiveDiff + "/" + r.n);
  const k = paritySweep(null).r;
  check(k.n > 100 && k.bad.length === 0 && k.naiveDiff === 0,
        "A4 classic control: project() = layerChecksums(), no |Q suffix", k.n + "/" + k.bad.length);
}

// ---------------- B: conquered after a resume ----------------
function pageSandbox(extra) {
  const socks = [];
  class FakeWS {
    constructor(url) { this.url = url; this.readyState = 1; this.sent = []; this.ls = [];
                       socks.push(this); }
    send(s) { this.sent.push(JSON.parse(s)); }
    addEventListener(ev, f) { if (ev === "close") this.ls.push(f); }
    close() { this.readyState = 3; for (const f of this.ls) f(); }
  }
  const ctx = vm.createContext(Object.assign({
    console, URLSearchParams, Map, Set, JSON, Math, Date,
    NetLS: require("../net-lockstep.js"), NetCatchup: Catchup,
    CORE: Core, WebSocket: FakeWS, el: () => null,
  }, extra || {}));
  for (const f of ["pac-world.js", "pac-net.js"])
    vm.runInContext(src(f), ctx, { filename: f });
  vm.runInContext("newWorld();", ctx);
  return { ctx, socks, run: (s) => vm.runInContext(s, ctx) };
}
// a conquest world one step from the win: 3 towers, no dots left, the hero
// standing on the 4th tower — the next tick takes it
function nearWin(seed) {
  const w = Core.createWorld({ seed, mode: "conquest" });
  w.start(); freezeGhosts(w);
  const T = w.cq.towers.map((t) => t.key);
  for (let i = 0; i < 3; i++) { placeOn(w, T[i]); w.stepTick([0]); }
  const last = [...w.dots].find((k) => Math.abs(((k / 1000) | 0) - ((T[3] / 1000) | 0)) +
                                        Math.abs(k % 1000 - T[3] % 1000) > 4);
  w.dots = new Set([last]);
  placeOn(w, last); w.stepTick([0]);
  placeOn(w, T[3]);
  return w;
}
function resumeWin(opts) {
  const P = pageSandbox(opts && opts.extra);
  P.run("netStart('MAZE-TEST', 'ws://fake/room', { create: true, conquest: true });");
  if (opts && opts.watch) P.run("NET.watch = true;");
  const ws = P.socks[0];
  const SEED = 3;
  const w = nearWin(SEED);
  const T0 = w.tick, C = T0 + 6;
  const m = { t: "C", seat: 0, seed: SEED, N: 1, mode: "conquest", snap: w.serialize(),
              T0, C, tail: [new Array(C - T0).fill(0)], out: [], tl: [], hs: [] };
  if (opts && opts.closed) ws.readyState = 3;   // the socket is closing at the win
  ws.onmessage({ data: JSON.stringify(m) });
  const st = P.run("({ state: world.state, won: !!world.conquered, tick: world.tick, " +
                   "dead: NET.dead, seat: NET.seat, msg: world.msg })");
  const sent = () => ws.sent.filter((x) => x.t === "conquered");
  return { P, ws, st, sent, m };
}
{
  const R = resumeWin();
  check(R.st.state === "win" && R.st.won && !R.st.dead && R.st.seat === 0,
        "B1 the resume replay itself reaches the win (seat 0, NET live)", JSON.stringify(R.st));
  const s1 = R.sent();
  check(s1.length === 1 && s1[0].tick === R.st.tick && typeof s1[0].hash === "number",
        "B2 {t:conquered} sent once after the resume replay", JSON.stringify(s1));
  if (R.P.run("typeof cqMaybeSendConquered") === "function") R.P.run("cqMaybeSendConquered();");
  R.P.run("try { runNet(200); } catch (e) {}");
  check(R.sent().length === 1, "B3 a second call / a runNet frame does not send it again",
        R.sent().length);
  const Wt = resumeWin({ watch: true });
  check(Wt.sent().length === 0, "B4 a watcher never sends conquered", Wt.sent().length);
  const pn = src("pac-net.js").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  check((pn.match(/t:\s*"conquered"/g) || []).length === 1 &&
        (pn.match(/cqMaybeSendConquered\(\);/g) || []).length === 2,
        "B5 one send site (cqMaybeSendConquered), called after the step and after the resume");
}
// B6–B8 (final review, Task 7 minor): cqSent only when the message really
// left, and an unconfirmed win is sent again after a resume — which now
// also happens in the conquest "win" state (I1 / pac-net.js live()).
{
  const R = resumeWin({ closed: true });
  check(R.st.state === "win" && R.sent().length === 0 &&
        R.P.run("NET.cqSent") !== true,
        "B6 socket not open at the win: nothing sent and cqSent stays false",
        JSON.stringify({ st: R.st.state, sent: R.sent().length, flag: R.P.run("NET.cqSent") }));
  R.ws.readyState = 1;
  R.P.run("cqMaybeSendConquered();");
  check(R.sent().length === 1, "B6b once the socket is open the next call sends it", R.sent().length);

  const runNow = (f) => { f(); return 0; };
  const resumeAgain = (R) => {
    R.ws.readyState = 3;
    R.ws.onclose();                               // drop while in "win"
    const w2 = R.P.socks[1];
    if (!w2) return null;
    w2.onopen();
    w2.onmessage({ data: JSON.stringify(R.m) });  // the relay's resume bundle
    return w2;
  };
  const U = resumeWin({ extra: { setTimeout: runNow } });
  const u2 = resumeAgain(U);
  check(!!u2 && u2.sent.some((x) => x.t === "resume") &&
        u2.sent.filter((x) => x.t === "conquered").length === 1,
        "B7 drop in \"win\" -> resume; an unconfirmed conquered is sent again",
        u2 ? JSON.stringify(u2.sent.map((x) => x.t)) : "no reconnect");
  const K = resumeWin({ extra: { setTimeout: runNow } });
  K.ws.onmessage({ data: JSON.stringify({ t: "owned", tick: K.st.tick }) });
  const k2 = resumeAgain(K);
  check(!!k2 && k2.sent.filter((x) => x.t === "conquered").length === 0 &&
        K.P.run("netConquestInfo().owned") === true,
        "B8 after the relay's {t:owned} the resume does not resend; owned is known",
        k2 ? JSON.stringify(k2.sent.map((x) => x.t)) : "no reconnect");
}

// ---------------- C: room code ----------------
{
  const rooms = src("pac-rooms.js");
  const fn = /function conquestCode\(\)\{[\s\S]*?\n\}/.exec(rooms);
  check(!!fn, "C0 conquestCode() found in pac-rooms.js");
  const codeOf = (cid) => vm.runInContext(fn[0] + "; conquestCode()",
                                          vm.createContext({ CID: cid, CORE: Core, String }));
  const ts = "c" + Date.UTC(2026, 10, 14).toString(36);
  const a = codeOf(ts + "k3j9x2pq"), b = codeOf(ts + "z81mw0aa");
  const u = codeOf("3f2a9c1e-77aa-4b1c-9d2e-0123456789ab");
  const fmt = /^MAZE-[0-9A-F]{8}$/;
  check(fmt.test(a) && fmt.test(b) && fmt.test(u), "C1 format MAZE- + 8 uppercase hex",
        a + " " + b + " " + u);
  check(a !== b && a.slice(5, 9) !== b.slice(5, 9),
        "C2 plain-http CIDs with the same timestamp get unrelated codes", a + " / " + b);
  check(codeOf(ts + "k3j9x2pq") === a, "C3 the same CID gives the same code");
  const want = "MAZE-" + Core.fnv1a(ts + "k3j9x2pq").toString(16).padStart(8, "0").toUpperCase();
  check(a === want, "C4 the code is fnv1a of the full CID", a + " vs " + want);
}

// ---------------- D: view-only reads ----------------
{
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const rooms = strip(src("pac-rooms.js")), render = strip(src("pac-render.js"));
  check(!/NET\.room/.test(rooms), "D1 pac-rooms.js does not read NET.room");
  check(!/netConquestInfo\s*\(/.test(rooms), "D2 pac-rooms.js does not call netConquestInfo()");
  check(!/world\.state\s*===\s*"cool"/.test(render), "D3 pac-render.js does not test world.state === \"cool\"");
  check(!/world\.cq\b/.test(rooms) && !/world\.cq\b/.test(render),
        "D4 neither file reads world.cq (conquest only through the view)");
  const ctx = vm.createContext({ CORE: Core, Math, String });
  vm.runInContext(src("pac-conquest-view.js"), ctx, { filename: "pac-conquest-view.js" });
  const L0 = vm.runInContext("typeof conquestLobby === 'function' ? conquestLobby() : null", ctx);
  check(!!L0 && L0.inMyRoom === false && L0.refused === "",
        "D5 conquestLobby() without a net: not in my room, nothing refused", JSON.stringify(L0));
  vm.runInContext("function netConquestInfo(){ return { mode: 'conquest', home: 1, refused: 'PRIVATE MAZE', seat: 0 }; }", ctx);
  const L1 = vm.runInContext("typeof conquestLobby === 'function' ? conquestLobby() : null", ctx);
  check(!!L1 && L1.inMyRoom === true && L1.refused === "PRIVATE MAZE",
        "D6 conquestLobby() in MY MAZE: inMyRoom, refused passed through", JSON.stringify(L1));
}
// D7–D9 (final review I3): the menu module does not drive the network; one
// named pac-net.js function (netRestart) leaves the old net and opens the
// new one, and a stale socket can no longer reach the new NET.
{
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const rooms = strip(src("pac-rooms.js"));
  const bad = [/NET\./, /\bNET\s*=[^=]/, /\.ws\b/, /readyState/, /\bHERO\s*=[^=]/,
               /DEATH_/, /location\.reload/, /history\./, /\bnetStart\s*\(/]
    .filter((re) => re.test(rooms)).map(String);
  check(bad.length === 0,
        "D7 pac-rooms.js: no NET./NET =, socket, HERO/DEATH_ resets, reload, URL writes or netStart", bad.join(" "));
  check(/function\s+netRestart\s*\(/.test(strip(src("pac-net.js"))) &&
        /netRestart\s*\(/.test(rooms),
        "D8 pac-net.js defines netRestart(); the menu calls it");
  // the 1.5 s fallback never fires here: the close event must drive it
  const P = pageSandbox({ setTimeout: () => 0, location: { host: "fake", search: "" },
                         myId: () => "TEST" });
  P.run("netStart('OLD@2', 'ws://fake/room', {}); HERO = 3;");
  const old = P.socks[0];
  const r = P.run("typeof netRestart === 'function'") ?
    (P.run("netRestart('NEW@4', { create: true });"), true) : false;
  const nw = P.socks[1];
  if (nw) nw.onopen && nw.onopen();
  // a late message on the OLD socket must not land on the new NET
  if (r && old.onmessage) old.onmessage({ data: JSON.stringify({ t: "roomGone" }) });
  const st = r ? P.run("({ room: NET.room, dead: NET.dead, hero: HERO })") : null;
  check(r && old.readyState === 3 && !!nw && st.room === "NEW" && !st.dead && st.hero === 0 &&
        nw.sent.some((x) => x.t === "create" && x.room === "NEW"),
        "D9 netRestart closes the old socket, resets HERO, opens the new room; a stale socket is ignored",
        JSON.stringify({ st, oldRS: old.readyState, nw: nw ? nw.sent.map((x) => x.t) : null }));
}

// ---------------- E: one cqAutoStart ----------------
{
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  check(typeof Catchup.cqAutoStart === "function", "E1 NetCatchup exports cqAutoStart");
  check(!/function\s+cqAutoStart/.test(strip(src("pac-net.js"))),
        "E2 pac-net.js has no own cqAutoStart definition");
  const w = Core.createWorld({ seed: 1, mode: "conquest" });
  const k = Core.createWorld({ seed: 1 });
  Catchup.cqAutoStart(w); Catchup.cqAutoStart(k);
  check(w.state === "play" && k.state === "ready", "E3 shared cqAutoStart: conquest starts, classic untouched",
        w.state + "/" + k.state);
}

console.log("=".repeat(60));
console.log(fails ? "RED: " + fails : "ALL GREEN: phase A closeout (parity, resume win, code, view, autostart)");
process.exit(fails ? 1 : 0);
