/* _v9-work/probe-take-seat.js — ГАТЕЛ за G2 (влизане насред рунда) + чист изход.
   Гореща маса на 4 места, но само двама тръгват от тик 0. Трети идва КЪМ
   СРЕДАТА на потока като играч (не наблюдател) и слиза след 150 тика.
   Критерий: ЕДНАКЪВ приложен кадър на ЕДНАКЪВ тик във всичките три света +
   нито един ls.desync + игравете не замръзват нито при кацането, нито при
   изхода. „Няма грешка“ не е доказателство: ако новият прилага свои входове
   в тикове, които другите са изиграли с нули, кадрите му ще саDifferentни.
   Харнесът си вдига релето на :8796 (не си служи с DEV :8766). */
"use strict";
process.env.PAC_LOBBY = "1200";        // празната маса не чака 25 s
const { WebSocket } = require("ws");
const LS = require("../net-lockstep.js");
const { createWorld } = require("../pacman-core.js");
const { startServer } = require("../net-server.js");

const PORT = 8796;
const TICK_CAP = 400;
const ROUND_CAP = 3000;
const D = 3;
const TAKE_AT = 150;                   // тик на кацане на третия
const LEAVE_AT = 300;                  // и слиза 150 тика по-късно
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
const rnd = prng(7);

const ROOM = "V9-TAKE";
const SEED = 4242;
const clients = [];
const failures = [];
let rounds = 0;

function mkClient(me, tag) {
  const p = { me, tag, inbox: [], frames: new Map(), hsh: new Map(),
              paused: false, joined: false, note: "" };
  clients.push(p);
  return p;
}
function mkLS(p, me, N, startTick) {
  // БЕЗ own `now`: now() в lockstep-та е МИЛИСЕКУНДИ (waitSince/nackAt/
  // peerPause). Counter на.rounds-овете би ги скапал. delayMs не е опция —
  // вика се pauseMs. Остават подразбиращите се.
  return LS.createLock({ me, N, startTick: startTick || 0,
    send: (msg) => { if (p.ws && p.ws.readyState === 1)
      p.ws.send(JSON.stringify(msg)); } });
}

/* Клиентът на новия играч — СЪЩИят път, който страницата минава при C със
   `seat`: restore от snapshot, реплей на опашката, общ тик на възкресение. */
function buildFromBundle(p, m) {
  if (m.refused) { p.note = "ОТКАЗ: " + m.refused; return false; }
  const w = createWorld({ seed: m.seed >>> 0, nHeroes: m.N });
  if (w.state !== "play") w.start();
  w.restore(m.snap);
  // СЪЩИят път като страницата: времева линия на сцената ПЪРВО, после опашка.
  const tlR = new Map();
  for (const e of (m.tl || [])) {
    let a = tlR.get(e[1]);
    if (!a) tlR.set(e[1], (a = []));
    a.push(e);
  }
  for (let t = m.T0; t < m.C; t++) {
    const f = new Array(m.N).fill(0);
    for (let s = 0; s < m.N; s++) {
      const row = (m.tail || [])[s] || [];
      const v = row[t - m.T0];
      if (v) f[s] = v | 0;
    }
    const evs = tlR.size ? tlR.get(t) : null;
    if (evs) for (const e of evs) { const hh = w.heroes[e[0]];
                         if (hh) { hh.alive = (e[2] === 1 || e[2] === "in" || e[2] === "back"); hh.moving = false; } }
    else for (const pr of (m.out || []))
      if (pr[1] === t) { const hh = w.heroes[pr[0]];
                         if (hh) { hh.alive = false; hh.moving = false; } }
    w.stepTick(f);
    p.hsh.set(t, w.tickHash());     // за пер-тик кръстоската на гърба
  }
  p.w = w;
  p.ls = mkLS(p, m.seat, m.N, m.C);
  p.me = m.seat;
  const R = (m.resumeAt != null) ? m.resumeAt : m.C;
  if (R > m.C) p.ls.reviveAt.set(m.seat, R);
  else if (m.backPending) p.ls.reviveAt.set(m.seat, Infinity); // като страницата
  p.ls.resumeAt(m.C);                 // изтласква первия batch (preload)
  for (let t = m.C; t < m.C + D; t++) p.ls.commitOwn(t, 0);
  p.joined = true;
  return true;
}

async function main() {
  const srv = await startServer(PORT);
  await sleep(300);

  // общ timeline на входовете (4 колони: местата, не само дошналите).
  // ПРАВИ СЕ ПРЕДИ сокетите: welcome handler-ът чете tl, а пада по време на
  // await-ите — вдигнато по-надолу би хвърляло ReferenceError (TDZ).
  const tl = [];
  const irnd = prng(SEED * 31 + 3);
  for (let t = 0; t < TICK_CAP + 8; t++) {
    const row = [];
    for (let p = 0; p < 4; p++) {
      const r = irnd();
      row.push(r < 0.1 ? 1 : r < 0.2 ? 2 : r < 0.21 ? 3 : 0);
    }
    tl.push(row);
  }

  // ------- двама по местата; масата е обявена на 4 места (гореща) -------
  for (const me of [0, 1]) {
    const p = mkClient(me, "P" + me);
    p.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
    p.ws.on("error", (e) => console.error("sock greška " + me + ": " + e.message));
    p.ws.on("message", (b) => {
      const m = JSON.parse(b.toString());
      if (m.t === "welcome" && !p.joined) {
        p.w = createWorld({ seed: m.seed, nHeroes: m.N });
        if (p.w.state !== "play") p.w.start();
        p.ls = mkLS(p, m.role, m.N);
        for (let t = 0; t < D; t++) p.ls.commitOwn(t, tl[t] ? tl[t][me] : 0);
        p.ls.preload();          // без този извикване никой не изпраща
                                 // первия batch → и двамата чакат нищо
        p.joined = true;
      } else p.inbox.push(m);
    });
    await new Promise((r) => p.ws.on("open", r));
    p.ws.send(JSON.stringify({ t: "create", room: ROOM, seed: SEED, N: 4 }));
    await sleep(150);
  }

  // пускане на масата с каквито са дошли (двама от четири)
  await sleep(300);
  clients[0].ws.send(JSON.stringify({ t: "start" }));
  await sleep(1900);                               // лобито изтича (1.2 s)
  for (const p of clients) { while (p.inbox.length) p.ls.onMsg(p.inbox.shift()); }
  console.log("след старта: " + clients.map((p) => "P" + p.me + " N=" + p.ls.N +
    " дупки=[" + [...p.ls.out.keys()].join(",") + "] тик=" + p.w.tick +
    " състояние=" + p.w.state).join(" | "));
  if (!clients.every((p) => [...p.ls.out.keys()].sort().join(",") === "2,3"))
    failures.push("дупките 2,3 не стигнаха до клиентите (горещ режим?)");

  // ------- третият: идва насред рунда и ИСКА да играе -------
  const p2 = mkClient(-1, "Pкъсен");
  p2.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
  p2.ws.on("error", (e) => console.error("sock greška късен: " + e.message));
  p2.ws.on("message", (b) => {
    const m = JSON.parse(b.toString());
    if (m.t === "C" && !p2.joined) { p2.ok = buildFromBundle(p2, m); p2.done = true; }
    else p2.inbox.push(m);
  });
  await new Promise((r) => p2.ws.on("open", r));

  let wall = Date.now(), stagn = 0;
  while (rounds++ < ROUND_CAP) {
    if (Date.now() - wall > 60000) { failures.push("wallcap 60 s"); break; }
    // „Сцената приключи" ≠ „залещи се": свят, приключил наистина (героят е
    // хванат) или дошъл до TICK_CAP, излиза чисто. Залещяване е само липса
    // на движение при ЖИВИ среди — него го лови stagn-отдолу. Без тази
    // разлика един чест край се брои за червен.
    const live = clients.filter((p) => p.joined && !p.paused && p.ls &&
      p.w.state === "play" && p.w.tick < TICK_CAP);
    if (!live.length) {
      console.log("край на сцената: " + (clients.filter((p) => p.ls &&
        p.w.state !== "play").map((p) => p.tag + " " + p.w.state +
        " @тик" + p.w.tick).join(", ") || "всички стигнаха тик-тавана"));
      break;
    }

    if (!p2.done && clients[0].w.tick >= TAKE_AT) {
      const at = clients[0].w.tick;
      p2.ws.send(JSON.stringify({ t: "join", room: ROOM, nick: "късияТрети" }));
      await sleep(900);                            // bundle-ът пътува
      if (!p2.joined) {
        failures.push("трити не получи седалка: " + (p2.note ||
         ("мълчание; видях " + JSON.stringify((p2.inbox || []).map((m) => m.t)))));
        break;
      }
      console.log("трити кацна на седалка " + p2.me + " от тик " + at +
        " (героят му жив: " + p2.w.heroes[p2.me].alive + ", общ тик на " +
        "възкресение: " + (p2.ls.reviveAt.get(p2.me) || "веднага") + ")");
    }
    if (p2.joined && !p2.left && p2.w.tick >= LEAVE_AT) {
      p2.left = true;
      p2.ws.send(JSON.stringify({ t: "leave" }));
      p2.paused = true;
      await sleep(600);
      console.log("трити излезе на тик " + LEAVE_AT + " — гледаме дали другите продължават");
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
        if (p.ls.desync) {
          failures.push(p.tag + " DESYNC @" + T + ": " + p.ls.desync);
          p.paused = true; break;
        }
        const st = p.ls.status(T);
        if (st !== "ok") break;
        const f = p.ls.frame(T);
        p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
        if (p.ls.retiring)
          for (const [seat, tk] of p.ls.retiring)
            if (tk === T) { const hh = p.w.heroes[seat];
                            if (hh) { hh.alive = false; hh.moving = false; } }
        if (p.ls.reviveAt)
          for (const [seat, tk] of p.ls.reviveAt)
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
    // БЕЗ yield тук целият round loop е синхронен → събития по сокетите НИКОГА
    // не се доставят и заключването е гаранция, независимо от протокола.
    // (test-net прави същото: await sleep(1) при изчакване.)
    if (progressed) { stagn = 0; await sleep(0); }
    else { stagn++; await sleep(2); }
    if (stagn > 500) {
      failures.push("заклещи без нито един приложен тик (тик=" +
        clients.map((p) => (p.w ? p.w.tick : "-")).join("/") + " · " +
        clients.filter((p) => p.ls).map((p) => p.tag + " " +
          p.ls.status(p.w.tick)).join(" | ") + ")");
      break;
    }
    if (rounds % 500 === 0)
      console.error("r" + rounds + " t=" + clients.map((p) =>
        (p.w ? p.w.tick : "-") + (p.paused ? "·стоп" : "")).join("/"));
  }

  // -------- превода: един и същ кадър на един и същ тик във всички среди --------
  const withFrames = clients.filter((p) => p.frames.size);
  let mism = 0, checked = 0, firstBad = "";
  const ticks = new Set();
  for (const p of withFrames) for (const t of p.frames.keys()) ticks.add(t);
  for (const t of [...ticks].sort((a, b) => a - b)) {
    const have = withFrames.filter((p) => p.frames.has(t));
    if (have.length < 2) continue;
    checked++;
    const ref = have[0].frames.get(t);
    const bad = have.slice(1).filter((p) => p.frames.get(t) !== ref);
    if (bad.length) { mism++;
      if (!firstBad) firstBad = "тик " + t + ": " +
        have.map((q) => q.tag + "=" + q.frames.get(t)).join(" ≠ "); }
  }
  // Втори превод, пер-тик: tickHash на всички среди. Кадрите са входове —
  // едни и същи входове върху различно състояние дават РАЗЛИЧЕН свят;
  // само тук различието значи, че светът Е различен.
  let hbad = 0, firstH = "";
  for (const t of [...ticks].sort((a, b) => a - b)) {
    const have = withFrames.filter((p) => p.hsh.has(t));
    if (have.length < 2) continue;
    const ref = have[0].hsh.get(t);
    if (have.slice(1).some((p) => p.hsh.get(t) !== ref)) {
      hbad++;
      if (!firstH) firstH = "тик " + t + ": " + have.map((q) =>
        q.tag + "=" + q.hsh.get(t)).join(" ≠ ");
    }
  }
  console.log("разминавания в tickHash (само тук светът Е различен): " + hbad +
    (firstH ? " (първо: " + firstH + ")" : ""));
  if (hbad) failures.push(hbad + " разминавания в СЪСТОЯНИЕТО (tickHash)");
  const lastHash = withFrames.map((p) => p.tag + "=" + p.w.tickHash()).join(" ");
  console.log("\nприложени кадри: " + checked + " общи тика, разминавания: " +
    mism + (firstBad ? " (първо: " + firstBad + ")" : ""));
  console.log("крайни hash-ове: " + lastHash +
    " | тикове: " + withFrames.map((p) => p.w.tick).join("/"));
  if (mism) failures.push(mism + " разминавания в приложените кадри");
  const newHerosLive = withFrames.map((p) => p.w.heroes.filter((h) => h.alive).length);
  console.log("живи герои по среди: " + newHerosLive.join(", "));
  const dbg = await (await fetch("http://127.0.0.1:" + PORT + "/debug")).text();
  console.log("оглед на релето: " + dbg.slice(0, 420));
  console.log("\n" + (failures.length ? "PROBE FAIL — " + failures.join(" · ")
    : "PROBE PASS — кацането насред рунда и изходът минават без разминаване"));
  srv && srv.close();
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => { console.log("PROBE FAIL (изключение): " + (e && e.stack || e));
  process.exit(2); });