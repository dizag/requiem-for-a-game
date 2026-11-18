/* _v9-work/probe-seatpick.js — ГАТЕЛ за G2 (протоколен слой на вратата
   ?seat=N; от лоби v3 няма UI за избор на седалка — чиповете
   „ИГРАЙ · стол N" са пенсионирани, но ТРАНСПОРТЪТ долу живее: и BACK,
   и test-4p-leave минават през същите две ветвила, затова гейтът остава
   в checkall. Доказва веригата под тях:
   1) /rooms казва КОИ места са свободни (полето holes), не само че липсват
      играчи — без него чиповете „ИГРАЙ · стол N" нямат откъде да знаят;
   2) ЦЕЛЕНАСОЧЕНО поемане {t:"resume", seat:2} на NEVER-HELD седалка с
      реален трафик минава (поемане -> бундъл -> реплей -> общ тик) и
      трите света си остават бит-идентични до тик-тавана (кадри + tickHash);
   3) отрицателен: resume по зает стол отказва явно — без кърпа.
   PAC_HOT=0 връща старото поведение (N се свива до дошлите): тогава няма
   holes нито поемане — гейтът проверява и това, за да е студеният път
   недокоснат. Харнесът си вдига релето на :8792 (не си служи с DEV :8766).
   Пускане: NODE_PATH=$PWD/node_modules node _v9-work/probe-seatpick.js */
"use strict";
process.env.PAC_LOBBY = "1200";
const { WebSocket } = require("ws");
const LS = require("../net-lockstep.js");
const { createWorld } = require("../pacman-core.js");
const { startServer } = require("../net-server.js");
const PORT = 8792;
const HOT = process.env.PAC_HOT !== "0";
const TICK_CAP = 80;
const D = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ROOM = "SEATP";
const SEED = 555;
const clients = [];
const failures = [];
function mkLS(p, me, N, startTick) {
  return LS.createLock({ me, N, startTick: startTick || 0,
    send: (msg) => { if (p.ws && p.ws.readyState === 1)
      p.ws.send(JSON.stringify(msg)); } });
}
function buildFromBundle(p, m) {   // същият път като страницата/probe-take-seat
  if (m.refused) { p.note = "ОТКАЗ: " + m.refused; return false; }
  const w = createWorld({ seed: m.seed >>> 0, nHeroes: m.N });
  if (w.state !== "play") w.start();
  w.restore(m.snap);
  const tlR = new Map();
  for (const e of (m.tl || [])) { let a = tlR.get(e[1]);
    if (!a) tlR.set(e[1], (a = [])); a.push(e); }
  for (let t = m.T0; t < m.C; t++) {
    const f = new Array(m.N).fill(0);
    for (let s = 0; s < m.N; s++) {
      const row = (m.tail || [])[s] || [];
      const v = row[t - m.T0]; if (v) f[s] = v | 0;
    }
    const evs = tlR.size ? tlR.get(t) : null;
    if (evs) for (const e of evs) { const hh = w.heroes[e[0]];
      if (hh) { hh.alive = (e[2] === 1 || e[2] === "in" || e[2] === "back"); hh.moving = false; } }
    w.stepTick(f);
    p.hsh.set(t, w.tickHash());
  }
  p.w = w;
  p.ls = mkLS(p, m.seat, m.N, m.C);
  p.me = m.seat;
  const R = (m.resumeAt != null) ? m.resumeAt : m.C;
  if (R > m.C) p.ls.reviveAt.set(m.seat, R);
  else if (m.backPending) p.ls.reviveAt.set(m.seat, Infinity); // като страницата
  p.ls.resumeAt(m.C);
  for (let t = m.C; t < m.C + D; t++) p.ls.commitOwn(t, 0);
  p.joined = true;
  p.seatMsg = m;
  return true;
}
async function main() {
  const srv = await startServer(PORT);
  await sleep(250);
  const rnd = prng(7);
  const tl = [];
  for (let t = 0; t < TICK_CAP + 8; t++) {
    const row = [0, 0, 0];
    for (let p = 0; p < 3; p++) { const r = rnd();
      row[p] = r < 0.12 ? 1 : r < 0.22 ? 2 : 0; }
    tl.push(row);
  }
  for (const me of [0, 1]) {
    const p = { me, tag: "P" + me, inbox: [], frames: new Map(),
                hsh: new Map(), paused: false, joined: false };
    clients.push(p);
    p.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
    p.ws.on("error", (e) => console.error("sock: " + e.message));
    p.ws.on("message", (b) => {
      const m = JSON.parse(b.toString());
      if (m.t === "welcome" && !p.joined) {
        p.w = createWorld({ seed: m.seed, nHeroes: m.N });
        if (p.w.state !== "play") p.w.start();
        p.ls = mkLS(p, m.role, m.N);
        for (let t = 0; t < D; t++) p.ls.commitOwn(t, tl[t][me]);
        p.ls.preload();
        p.joined = true;
      } else p.inbox.push(m);
    });
    await new Promise((r) => p.ws.on("open", r));
    p.ws.send(JSON.stringify({ t: me === 0 ? "create" : "join",
                               room: ROOM, seed: SEED, N: 3 }));
    await sleep(150);
  }
  await sleep(300);
  clients[0].ws.send(JSON.stringify({ t: "start" }));
  await sleep(1900);
  for (const p of clients) while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
  if (HOT && !clients.every((p) => [...p.ls.out.keys()].sort().join(",") === "2"))
    failures.push("дупка 2 не стигна до LS (горещ режим?): " +
      clients.map((p) => [...p.ls.out.keys()].join(",")).join(" | "));

  // ===== S1: /rooms трябва да казва КОЙ са дупките, не само колко липсват =
  const L = await (await fetch("http://127.0.0.1:" + PORT + "/rooms")).json();
  const e = L.find((r) => r.code === "SEATP");
  console.log("/rooms за SEATP: " + JSON.stringify(e));
  if (HOT) {
    if (!e) failures.push("S1: няма SEATP в /rooms");
    else if (!Array.isArray(e.holes)) failures.push("S1: няма полето holes");
    else if (e.holes.join(",") !== "2") failures.push("S1: holes=[" +
      e.holes + "], очаквахме [2]");
    else console.log("S1 ПРАВ: holes=[2]");
  } else if (e && e.holes) failures.push("S1-cold: holes при студен режим");

  // стигаме тик ~45, за да има ИСТИНСКИ архив (без него buildBundle отказва
  // rightfully — мълчащите клиенти не са игра)
  let rounds = 0, landed = false, negDone = false;
  let wall = Date.now();
  while (rounds++ < 4000) {
    if (Date.now() - wall > 60000) { failures.push("wallcap 60 s"); break; }
    const live = clients.filter((p) => p.joined && !p.paused && p.ls &&
      p.w.state === "play" && p.w.tick < TICK_CAP);
    if (!live.length) break;
    if (!landed && clients[0].w.tick >= 45) {
      landed = true;
      // ==== S2: трети поема ЦЕЛЕНАСОЧЕНО стол 2 (горещ) ==================
      const p2 = { me: -1, tag: "Pкъс", inbox: [], frames: new Map(),
                   hsh: new Map(), paused: false, joined: false };
      clients.push(p2);
      p2.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
      p2.ws.on("message", (b) => {
        const m = JSON.parse(b.toString());
        if (m.t === "C" && !p2.joined) { p2.ok = buildFromBundle(p2, m);
          p2.done = true; }
        else p2.inbox.push(m);
      });
      await new Promise((r) => p2.ws.on("open", r));
      p2.ws.send(JSON.stringify({ t: "resume", room: ROOM, seat: 2 }));
      // и отрицателният: зает стол 0 — никога не е за вдигане
      const dws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
      await new Promise((r) => dws.on("open", r));
      dws.on("message", (b) => { const m = JSON.parse(b.toString());
        if (m.t === "C") { negDone = true;
          if (!m.refused) failures.push("S3: resume по зает стол 0 без отказ");
          else console.log("S3 ПРАВ: отказ за зает стол — „" + m.refused + "“");
        } });
      dws.send(JSON.stringify({ t: "resume", room: ROOM, seat: 0 }));
      await sleep(900);
      if (!negDone) failures.push("S3: заетият стол 0 не отговори нищо");
      if (HOT && !p2.joined) failures.push("S2: трети не поема седалка: " +
        (p2.note || "мълчание; " + JSON.stringify((p2.inbox || [])
          .map((m) => m.t))));
      else if (HOT) {
        console.log("S2: трети кацна на седалка " + p2.me + " (resumeAt=" +
          (p2.ls.reviveAt.get(p2.me) || "веднага") + ")");
        if (p2.me !== 2) failures.push("S2: не на стол 2, а " + p2.me);
      }
    }
    let progressed = false;
    for (let k = 0; k < clients.length; k++) {
      const p = clients[(rounds + k) % clients.length];
      if (!p.joined || p.paused || !p.ls || p.w.state !== "play") continue;
      let steps = 0;
      while (!p.paused && p.w.state === "play" && steps < 8) {
        while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
        const T = p.w.tick;
        if (T >= TICK_CAP) { p.paused = true; break; }
        if (p.ls.desync) { failures.push(p.tag + " DESYNC @" + T + ": " +
          p.ls.desync); p.paused = true; break; }
        const st = p.ls.status(T);
        if (st !== "ok") break;
        const f = p.ls.frame(T);
        p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
        if (p.ls.retiring) for (const [seat, tk] of p.ls.retiring)
          if (tk === T) { const hh = p.w.heroes[seat];
            if (hh) { hh.alive = false; hh.moving = false; } }
        if (p.ls.reviveAt) for (const [seat, tk] of p.ls.reviveAt)
          if (tk === T) { const hh = p.w.heroes[seat];
            if (hh) { hh.alive = true; hh.moving = false; } }
        p.w.stepTick(f);
        p.frames.set(T, f.join(","));
        p.hsh.set(T, p.w.tickHash());
        p.ls.advance();
        p.ls.batchAfterStep(T);
        steps++; progressed = true;
      }
    }
    if (progressed) { await sleep(0); }
    else { await sleep(2); if (rounds > 1200) break; }
  }
  // кръстоска: един и същ приложен кадър + tickHash на един и същ тик
  const wf = clients.filter((p) => p.frames.size);
  let mism = 0, hbad = 0, checked = 0;
  const ticks = new Set();
  for (const p of wf) for (const t of p.frames.keys()) ticks.add(t);
  for (const t of [...ticks].sort((a, b) => a - b)) {
    const have = wf.filter((p) => p.frames.has(t));
    if (have.length >= 2) { checked++;
      const ref = have[0].frames.get(t);
      if (have.slice(1).some((p) => p.frames.get(t) !== ref)) mism++; }
    const hhave = wf.filter((p) => p.hsh.has(t));
    if (hhave.length >= 2) { const ref = hhave[0].hsh.get(t);
      if (hhave.slice(1).some((p) => p.hsh.get(t) !== ref)) hbad++; }
  }
  console.log("кръстоска: " + checked + " общи тика, кадри: " + mism +
    ", tickHash: " + hbad + "; тикове: " + wf.map((p) => p.w.tick).join("/"));
  if (mism) failures.push(mism + " разминавания в кадрите");
  if (hbad) failures.push(hbad + " разминавания в tickHash");
  const dbg = await (await fetch("http://127.0.0.1:" + PORT + "/debug")).text();
  console.log("оглед: " + dbg.slice(0, 300));
  console.log("\n" + (failures.length ? "PROBE FAIL — " + failures.join(" · ")
    : "PROBE PASS — дупките се виждат, изборът на стол кацва без разминаване"));
  srv && srv.close();
  process.exit(failures.length ? 1 : 0);
}
main().catch((e) => { console.log("PROBE FAIL (изключение): " +
  (e && e.stack || e)); process.exit(2); });