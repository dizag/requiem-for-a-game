// test-rooms.js — ГАТЕЛ 5 (план 5.2): Лоби v1.
// Истински WS-клиенти + истински HTTP /rooms на собствен порт (8798, не 8799).
// Сценарии: 1) ALICE създава стая -> /rooms я показва като „чака“;
// 2) BOBO се включва -> 2/2 -> трети отказан („full“);
// 3) ALICE прави втора стая -> старата изчезва от /rooms, гостът чува roomGone;
// 4) стая с дублиран ник -> {t:"nick"} предупреждение + суфикс, играта продължава;
// 5) детерминизъм: два ПЪЛНОСТОЙНОСТНИ клиента (ядро + LS) минават през
//    новия handshake и след 200 тика имат равни frame-и и равен краен tickHash.
// Детерминизмът е със СЪЩИЯ критерий като test-net (PREFIX-равни кадри +
// равен tickHash), не само „свързва се“.
"use strict";
const { WebSocket } = require("ws");
const LS = require("./net-lockstep.js");
const { createWorld } = require("./pacman-core.js");
const { startServer } = require("./net-server.js");
process.env.PAC_DEBUG_OPEN = "1";   // its own relay: /debug and /drop open (read at startServer)

const PORT = Number(process.env.PAC_TEST_PORT || 8798);
const URL = "ws://127.0.0.1:" + PORT + "/room";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
function check(cond, label, detail) {
  console.log((cond ? "PASS  " : "FAIL  ") + label + (detail ? "  [" + detail + "]" : ""));
  if (!cond) fails++;
}
async function rooms() {
  const r = await fetch("http://127.0.0.1:" + PORT + "/rooms");
  return r.json();
}
const find = (L, code) => L.find((r) => r.code === code);

// лек клиент: само протокол (за S1..S4) — събира съобщенията
function client(hello) {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket(URL) };
    c.ws.on("error", rej);
    c.ws.on("message", (b) => {
      let m; try { m = JSON.parse(b.toString()); } catch (e) { return; }
      c.msgs.push(m);
    });
    c.ws.on("open", () => { c.ws.send(JSON.stringify(hello)); res(c); });
  });
}
const has = (c, t) => c.msgs.some((m) => m.t === t);
const msg = (c, t) => c.msgs.find((m) => m.t === t);

(async () => {
  console.log("=== test-rooms: лоби v1 (списък/създател/една стая/ници/детерминизъм) ===");
  const SERVER = await startServer(PORT);
  await sleep(150);

  /* ---- S1: ALICE създава -> /rooms я показва като „чака“ ---- */
  const alice = await client({ t: "create", room: "ALPH", nick: "ALICE" });
  await sleep(120);
  let L = await rooms();
  let e = find(L, "ALPH");
  check(!!e, "S11 ALPH се появява в /rooms", JSON.stringify(e || null));
  check(!!e && e.name === "ALICE maze" && e.host === "ALICE" &&
        e.hid === "GUEST" &&
        e.players === 1 && e.N === 2 && e.state === "чака" && typeof e.age === "number",
        "S12 име/стопанин/бройка/състояние/възраст — точни", JSON.stringify(e || null));
  check(!find(L, "DEFAULT"), "S13 в списъка няма фантоми (без празни стаи)");

  /* ---- S2: BOBO се включва -> 2/2 -> старт; трети отказан ---- */
  const bobo = await client({ t: "join", room: "ALPH", nick: "BOBO" });
  let t0 = Date.now();
  while (Date.now() - t0 < 4000 && !(has(alice, "welcome") && has(bobo, "welcome")))
    await sleep(30);
  const wA = msg(alice, "welcome"), wB = msg(bobo, "welcome");
  check(!!wA && !!wB, "S21 пълна стая тръгва веднага (двама welcome)");
  check(!!wA && !!wB && wA.seed === wB.seed && wA.role !== wB.role &&
        wA.nick === "ALICE" && wB.nick === "BOBO",
        "S22 общ seed, различни седалки, ниците стигат до welcome",
        JSON.stringify([wA, wB]));
  L = await rooms();
  e = find(L, "ALPH");
  check(!!e && e.state === "тече" && e.players === 2,
        "S23 течащата стая е маркурана „тече“ (не за клик)", JSON.stringify(e || null));
  const third = await client({ t: "join", room: "ALPH", nick: "GARIP" });
  await sleep(150);
  // latejoin v1 (2 ное 2026): закъснелият НЕ става играч — получава
  // наблюдателски bundle ("C") или отказ/пълна стая; 'welcome' е червено.
  check(!has(third, "welcome") && (has(third, "full") || has(third, "C")),
        "S24 трети към течаща стая: без 'welcome', само full или C", JSON.stringify(third.msgs));

  /* ---- S3: втора стая на ALICE изтрива първата (Adit: една стая на играч) ---- */
  const alice2 = await client({ t: "create", room: "ALPH2", nick: "ALICE" });
  await sleep(180);
  L = await rooms();
  check(!find(L, "ALPH"), "S31 старата стая изчезна от /rooms", JSON.stringify(L.map((r) => r.code)));
  const e2 = find(L, "ALPH2");
  check(!!e2 && e2.host === "ALICE" && e2.players === 1 && e2.state === "чака",
        "S32 новата стая на същия играч се появи", JSON.stringify(e2 || null));
  check(has(bobo, "roomGone"), "S33 гостът в старата стая чу 'roomGone'",
        JSON.stringify(bobo.msgs.map((m) => m.t)));
  check(!find(L, "DEFAULT") && L.every((r) => r.players > 0),
        "S34 списъкът си остава без фантоми");

  /* ---- S4: дублиран ник -> суфикс + предупреждение; играта продължава ---- */
  const d1 = await client({ t: "create", room: "DUPL", nick: "Sasha", N: 3 });
  await sleep(80);
  const d2 = await client({ t: "join", room: "DUPL", nick: "sasha", N: 3 });
  await sleep(80);
  const nk2 = msg(d2, "nick");
  check(!!nk2 && nk2.taken === "sasha" && nk2.use === "sasha#2",
        "S41 дублиран ник (главни/малки) -> {t:nick} + суфикс #2", JSON.stringify(nk2 || null));
  const d3 = await client({ t: "join", room: "DUPL", nick: "SASHA#2", N: 3 });
  await sleep(300);
  const nk3 = msg(d3, "nick");
  check(!!nk3 && nk3.use === "SASHA#2#2",
        "S42 вторият сблъсък си намира уникално име", JSON.stringify(nk3 || null));
  check(has(d1, "welcome") && has(d2, "welcome") && has(d3, "welcome"),
        "S43 стаята не се чупи — и тримата на игра (3/3 -> старт)",
        JSON.stringify(d3.msgs.map((m) => m.t)));
  // различен ник = БЕЗ предупреждение (да не плашим клиентите на test-net)
  const q1 = await client({ t: "join", room: "QUIET", N: 2 });
  await sleep(60);
  const q2 = await client({ t: "join", room: "QUIET", N: 2 });
  await sleep(200);
  check(!has(q1, "nick") && !has(q2, "nick") && has(q1, "welcome") && has(q2, "welcome"),
        "S44 анонимно join (без ник) = КАКТО ПРЕДИ: 2 клинета, 0 предупреждения",
        JSON.stringify(q2.msgs.map((m) => m.t)));

  /* ---- S5: детерминизъм — два пълностойностни клиента, 200 тика ---- */
  const TICKS = 200, D = 3;
  function prng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = prng(4242);
  const tl = [];
  for (let t = 0; t < TICKS + 8; t++) {
    const row = [];
    for (let p = 0; p < 2; p++) {
      const r = rnd();
      row.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
    }
    tl.push(row);
  }
  // пълен клиент = socket + own свят + own LS слой с РЕАЛЕН часовник
  // (както pensions virtual-client.js — сега в _quarantine-2026-11-08/,
  //  но в процеса на теста)
  function fullClient(hello) {
    return new Promise((res, rej) => {
      const c = { inbox: [], applied: [], frameMap: new Map(), ownH: new Map(),
                  ready: false, desync: -1, ws: new WebSocket(URL) };
      c.ws.on("error", rej);
      c.ws.on("message", (b) => {
        const m = JSON.parse(b.toString());
        if (m.t === "welcome") {
          c.w = createWorld({ seed: m.seed, nHeroes: m.N });
          c.w.start();
          c.ls = LS.createLock({ me: m.role, N: m.N,
            send: (mm) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(mm)); } });
          for (let t = 0; t < D; t++) c.ls.commitOwn(t, tl[t][c.me]);
          c.ls.preload();
          c.ready = true;
        } else c.inbox.push(m);
      });
      c.ws.on("open", () => { c.ws.send(JSON.stringify(hello)); res(c); });
    });
  }
  const pA = await fullClient({ t: "create", room: "DETERM", nick: "DETEKT1", N: 2, seed: 424242 });
  await sleep(80);
  const pB = await fullClient({ t: "join", room: "DETERM", nick: "DETEKT2", N: 2, seed: 424242 });
  const P = [pA, pB];
  const t1 = Date.now();
  while (Date.now() - t1 < 5000 && P.some((p) => !p.ready)) await sleep(20);
  check(P[0].ready && P[1].ready,
        "S51 create/join handshake мина през лобито-пътя (двамата на игра)",
        "ready=" + P.map((p) => p.ready).join("/"));
  if (P[0].ready && P[1].ready) {
    check(P[0].w.tickHash() !== undefined, "S51b и двата свята са създадени");
    // обходен ред като runNet: източване на inbox -> стъпка само при 'ok';
    // H на всеки 5 тика (алармата от браузъра), сравнение при наличен ownH
    let rounds = 0, desyncAt = -1, deadNote = "";
    const t2 = Date.now();
    while (rounds++ < 4000 && Date.now() - t2 < 30000) {
      let prog = false;
      for (let k = 0; k < 2; k++) {
        const p = P[(rounds + k) % 2];
        const drain = () => {
          while (p.inbox.length) {
            const m = p.inbox.shift();
            p.ls.onMsg(m);
            if (m.t === "H" && p.ownH.has(m.tick) && p.ownH.get(m.tick) !== m.h)
              desyncAt = m.tick;
          }
        };
        let steps = 0;
        while (p.w.state === "play" && p.w.tick < TICKS && steps < 6) {
          drain();
          const T = p.w.tick;
          const st = p.ls.status(T);
          if (st !== "ok") {
            if (st.indexOf("dead") === 0) deadNote = st;
            break;
          }
          const f = p.ls.frame(T);
          p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
          p.w.stepTick(f);
          p.applied.push(T + ":" + f.join(","));
          p.ls.advance();
          p.ls.batchAfterStep(T);
          if (T % 5 === 4) {
            const h = p.w.tickHash();
            p.ownH.set(T, h);
            p.ws.send(JSON.stringify({ t: "H", tick: T, h }));
          }
          steps++;
          prog = true;
        }
      }
      if (!prog) {
        if (P.every((p) => p.w.tick >= TICKS || p.w.state !== "play")) break;
        if (deadNote) break;
        await sleep(1);
      } else await sleep(0);
    }
    let prefixBad = -1;
    const len = Math.min(pA.applied.length, pB.applied.length);
    for (let i = 0; i < len; i++)
      if (pA.applied[i] !== pB.applied[i]) { prefixBad = i; break; }
    const finished = P.every((p) => p.w.tick >= TICKS);
    const hashSame = pA.w.tickHash() === pB.w.tickHash();
    check(finished && desyncAt < 0 && !deadNote && prefixBad < 0 && hashSame,
          "S52 200 тика: равни кадри (prefix) + равни H + равен краен tickHash",
          "tickове=" + P.map((p) => p.w.tick).join("/") + " prefixBad=" + prefixBad +
          " desync@" + desyncAt + " " + (deadNote || "без стал") +
          " hash=" + pA.w.tickHash() + "/" + pB.w.tickHash());
  }

  SERVER.close();
  console.log(fails === 0
    ? "PASS:test-rooms лоби v1 — списъкът е вярен, едната стая е вярна, " +
      "детерминизмът e непокътнат"
    : "FAIL:test-rooms " + fails + " проверките не минаха");
  process.exitCode = fails ? 1 : 0;
  process.exit(process.exitCode);   // сокетите държат event loop-а живи
})();
