// test-net.js — e2e през РЕАЛНИ сокети: истински сървър-релей (net-server.js)
// + N клинта (net-lockstep.js + pacman-core.js) über WebSocket на localhost.
// Това е прокси-вариант на ГАТЕЛ 4 (истинският ГАТЕЛ 4 е две машини по LAN).
// Критерий: 0 дивергенции (приложените рамки съвпадат prefix-но, завършените
// света имат равен tickHash); при загинали batches — общ чист стал, не divide.
"use strict";
const { WebSocket } = require("ws");
const LS = require("./net-lockstep.js");
const { createWorld } = require("./pacman-core.js");
const { startServer } = require("./net-server.js");
process.env.PAC_DEBUG_OPEN = "1";   // its own relay: /debug and /drop open (read at startServer)

const PORT = 8799;
const TICK_CAP = 2600;
const ROUND_CAP = 12000;
const D = 3;

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let SERVER = null;

async function e2e(label, seed, opts = {}) {
  const N = opts.N || 2;
  const lagMax = opts.lagMax == null ? 2 : opts.lagMax;
  const drops = new Set(opts.drops || []);   // "src@tick" — загубен batch
  const expectStall = !!opts.expectStall;
  const room = "e2e-" + label.replace(/\W+/g, "_").slice(0, 24) + "-" + seed;
  const rnd = prng(seed * 977 + N);

  // общ timeline на "решенията" — както в test-loopback (input layer)
  const irnd = prng(seed * 31 + N);
  const tl = [];
  for (let t = 0; t < TICK_CAP + 8; t++) {
    const row = [];
    for (let p = 0; p < N; p++) {
      const r = irnd();
      row.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
    }
    tl.push(row);
  }

  const players = [];
  // connection phase
  await new Promise((res, rej) => {
    let welcomed = 0;
    const tStart = Date.now();
    setInterval(() => {
      if (welcomed < N && Date.now() - tStart > 3000) {
        console.error("DBG handshake stuck: welcomed=" + welcomed);
        process.exit(3);
      }
    }, 3000).unref?.();
    for (let me = 0; me < N; me++) {
      const p = { me, inbox: [], applied: [], frameMap: new Map(),
                  paused: false, note: "" };
      players.push(p);
      p.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
      p.ws.on("error", rej);
      p.ws.on("open", () => p.ws.send(JSON.stringify({ t: "join", room, seed, N })));
      p.ws.on("message", (b) => {
        const m = JSON.parse(b.toString());
        if (m.t === "welcome") {
          p.seed = m.seed;
          p.w = createWorld({ seed: m.seed, nHeroes: m.N });
          p.w.start();
          p.ls = LS.createLock({
            me: m.role, N: m.N, delayMs: 300,
            now: () => rounds,               // виртуален часовник за timeout
            send: (msg) => {
              // transport с лаг + FIFO по канала (TCP подредява — тук тоже,
              // за да не лъже detector-ът за загуба от разред); drop за C
              if (msg.t === "I" && drops.has(m.role + "@" + msg.tick)) {
                p.drops = (p.drops || 0) + 1; p.swallowed = (p.swallowed||[]).concat(msg.tick);
                return;
              }
              const t = Date.now();
              const lag = 1 + Math.floor(rnd() * lagMax);
              const due = Math.max(t, p.nextFree || 0) + lag;
              p.nextFree = due;
              setTimeout(() => {
                if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
              }, due - t);
            },
          });
          // "броене": первите D входа комитнати + preload batch
          for (let t = 0; t < D; t++) p.ls.commitOwn(t, tl[t][me]);
          welcomed++;
          if (welcomed === N) {
            console.error("DBG handshake ok " + Date.now());
            for (const q of players) q.ls.preload();
            res();
          }
        } else p.inbox.push(m);
      });
    }
  });

  // rounds phase — виртуален часовник = rounds (timeout 300 "ticks" = rounds)
  let rounds = 0;
  let maxLead = 0;
  const tWall = Date.now();
  while (rounds++ < ROUND_CAP) {
    if (rounds % 400 === 0)
      console.error("r" + rounds + " t=" + players.map((p) => p.w.tick).join("/") +
        " lead=" + (Math.max(...players.map((p) => p.w.tick)) - Math.min(...players.map((p) => p.w.tick))) +
        " infl=" + (rounds % 4000 === 0 ? "" : ""));
    if (Date.now() - tWall > 75000) { console.log("  FAIL: wallcap 75s"); SERVER && SERVER.close(); process.exit(2); }
    // едностранна дупка през HTTP лоста на релето: клиент X за N съобщения
    // нищо не получава → после трябва да възпроизведе от V-потока
    if (opts.hole && rounds === opts.hole.rounds) {
      try {
        await fetch("http://127.0.0.1:" + PORT + "/drop?room=" +
          encodeURIComponent(room) + "&to=" + opts.hole.to +
          "&n=" + opts.hole.n);
      } catch (e) { console.log("  (hole trigger failed: " + e.message + ")"); }
    }
    let progressed = false;
    for (let k = 0; k < N; k++) {
      const p = players[(rounds + k) % N];
      // e2e дроп: затваряме сокета на седалката при фиксирани тикове —
      // релето + lockstep слойът ТРЯБВА да заздравят всички останали.
      if (opts.kill && !p.killed && p.me === opts.kill.seat &&
          p.w.tick >= opts.kill.tick) {
        p.killed = true; p.paused = true; p.ws.close();
        // чакаме resume-прозореца (15 s) да изтече без завръщане — после
        // сървърът прави дупка и играта продължава. Без това чакането
        // тестът се самоубива по wallcap, докато играта е на пауза
        // (правилното ново поведение). За resume-а в прозореца вж.
        // test-rejoin-page R3/R4.
        await sleep(16200);
        continue;
      }
      if (p.paused || p.w.state !== "play") continue;
      let steps = 0;
      while (!p.paused && p.w.state === "play" && steps < 6) {
while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
        const T = p.w.tick;
        if (T >= TICK_CAP) { p.paused = true; p.note = "cap"; break; }
        const st = p.ls.status(T);
        if (st !== "ok") {
          // v2: 'stall' = общата пауза (опитвай отново догодната обиколка),
          // само 'dead' (10 s мълчание) е крај на мача.
          if (st.startsWith("dead")) { p.paused = true; p.note = "ДЕД " + st; }
          break;
        }
        const f = p.ls.frame(T);
        p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
        // Мъртва седалка: героят слиза от сцената на ОБЩИЯ тик (обявен от
        // релето), не когато новината е дошла — духовете трябва да го
        // загубят едновременно и по всички светове.
        if (p.ls.retiring)
          for (const [seat, tk] of p.ls.retiring)
            if (tk === T) { const hh = p.w.heroes[seat];
                            if (hh) { hh.alive = false; hh.moving = false; } }
        p.w.stepTick(f);
        p.applied.push(T + ":" + f.join(","));
        p.frameMap.set(T, f.join(","));
        p.ls.advance();
        p.ls.batchAfterStep(T);
        steps++;
        progressed = true;
        const ticks = players.map((q) => q.w.tick);
        const lead = Math.max(...ticks) - Math.min(...ticks);
        if (lead > maxLead) maxLead = lead;
      }
    }
    if (!progressed) {
      let live = 0;
      for (const p of players) if (p.w.state === "play" && !p.paused) live++;
      if (!live) break;
      await sleep(1);           // изчакване = реално време → асинхронност
    } else {
      await sleep(0);
    }
  }

  // ---------- проверки ----------------------------------------------------
  let prefixBad = -1;
  const aliveP = players.filter((p) => !p.killed);
  const ref = aliveP[0];
  if (opts.kill && aliveP.length >= 2) {
    // ТАКЪВ-ПО-ТАКЪВ по тикове (не по индекс на масива): при замръзнала
    // игра frame-овете също са равни — проверката е и за съдържание,
    // и за прогрес след дропа.
    const lo = Math.min(...aliveP.map((p) => p.w.tick));
    outer: for (let t = 0; t < lo; t++) {
      const f0 = ref.frameMap.get(t);
      if (f0 === undefined) continue;
      for (const p of aliveP)
        if (p.frameMap.get(t) !== undefined && p.frameMap.get(t) !== f0) {
          prefixBad = t; break outer;
        }
    }
  } else {
    for (let i = 1; i < aliveP.length; i++) {
      const len = Math.min(ref.applied.length, aliveP[i].applied.length);
      for (let t = 0; t < len; t++)
        if (ref.applied[t] !== aliveP[i].applied[t]) { prefixBad = t; break; }
      if (prefixBad >= 0) break;
    }
  }
  // завършените свете трябва да са с ЕДИНКВЕН tickHash (доказателство, че
  // prefix-равенството не е случайност при different lead)
  let hashBad = false;
  for (const p of aliveP)
    if (p.w.state !== "play" && p.applied.length === ref.applied.length &&
        p.w.tickHash() !== ref.w.tickHash()) hashBad = true;

  const stalled = players.filter((p) => p.paused && p.note.startsWith("STALL"));
  const clean = players.every((p) => p.killed || p.w.state !== "play" ||
                                     p.note === "cap") &&
                stalled.length === 0;
  const allStalled = players.every((p) => p.w.state !== "play" ||
                      (p.paused && p.note.startsWith("STALL")));
  // анти-замръзване: след дропа светът трябва да е далеч напред (≥150
  // тика) и никой жив играч да не е умрял от заключване
  let contBad = false, minT = -1;
  if (opts.kill && aliveP.length) {
    minT = Math.min(...aliveP.map((p) => p.w.tick));
    contBad = aliveP.some((p) => p.note.startsWith("ДЕД")) ||
              minT <= opts.kill.tick + 150;
  }

  console.log(`${label}: N=${N} рундове=${rounds} tickове=` +
    players.map((p) => p.w.tick).join("/") +
    " swallowed=" + players.map((p) => "["+(p.swallowed||[]).join(" ")+"]").join("") +
    ` prefixBad=${prefixBad} hashBad=${hashBad} maxLead=${maxLead} ` +
    (stalled.length ? "СТАЛ@" + stalled.map((p) => p.note).join(",")
     : clean ? "ДОКРАЙ без дивергенция" : "НЕЗАВЪРШЕН"));

  let fail = false;
  if (prefixBad >= 0) { console.log("  FAIL: разминаване в рамките @" + prefixBad); fail = true; }
  if (hashBad) { console.log("  FAIL: различни tickHash при равни светове"); fail = true; }
  if (contBad) { console.log("  FAIL: светът НЕ продължи след дропа (замръзна или мъртъв)"); fail = true; }
  if (expectStall && !allStalled) { console.log("  FAIL: загубата не доведе до общ стал"); fail = true; }
  if (!expectStall && !clean) { console.log("  FAIL: не доигра / неочакван стал"); fail = true; }
  return !fail;
}

(async () => {
  console.log("=== test-net: реални сокети (WS релей) + Lockstep D=3 ===");
  SERVER = await startServer(PORT);
  await sleep(150);
  let fails = 0;
  if (!await e2e("A:2P чист лаг 1-2ms", 7)) fails++;
  if (!await e2e("B:2P висок лаг до 8ms", 7, { lagMax: 8 })) fails++;
  if (!await e2e("C:2P дупки 398-400 (3-те копия на tick 400) → заздравяват се", 7,
                 { lagMax: 2,
                   drops: ["0@398","0@399","0@400","1@898","1@899","1@900"] })) fails++;
  if (!await e2e("D:4P чист лаг до 6ms", 13, { N: 4, lagMax: 6 })) fails++;
  if (!await e2e("E:4P дроп на клиент 3 при тик 200 → продължава до край", 777,
                 { N: 4, lagMax: 4, kill: { seat: 3, tick: 200 } })) fails++;
  if (!await e2e("F:4P едностранна дупка към 1 + мъртва седалка 3 @300",
                 777, { N: 4, lagMax: 5,
                   hole: { rounds: 550, to: 1, n: 120 },
                   kill: { seat: 3, tick: 300 } })) fails++;
  SERVER.close();
  console.log(fails === 0
    ? "PASS:test-net 0 дивергенции през реални WS сокети (N=2/4, лаг, загуби)"
    : `FAIL:test-net ${fails} сценария с проблем`);
  process.exitCode = fails ? 1 : 0;
  process.exit(process.exitCode);   // сокетите държат event loop-а живи
})();
