// test-hydrate-net.js — e2e ГАТЕЛ на late-join (P3-lite). Истински WS-релей
// (net-server.js) + играчи (net-lockstep.js) + наблюдател (net-catchup.js)
// през РЕАЛНИ сокети. Мярката е тъмна: слепият наблюдател (cmp=0) е ЧЕРВЕН,
// не зелен. Отравен bundle ТРЯБВА да бъде хванат, при непълен архив — отказ,
// никога кърпа с нули (ПРАВИЛО P6).
// Проверката е на ЕДНАКВИ тикове: H-и тръгват след 5-тия стъпка и се
// сравняват към миналото (снимка от 100+ тика назад — сценария с дупка).
"use strict";
const { WebSocket } = require("ws");
const fs = require("fs");
const LS = require("./net-lockstep.js");
const Catchup = require("./net-catchup.js");
const { createWorld } = require("./pacman-core.js");
const { startServer } = require("./net-server.js");
process.env.PAC_DEBUG_OPEN = "1";   // its own relay: /debug and /drop open (read at startServer)

const PORT = Number(process.env.PAC_TEST_PORT || 8798);
const MAZES = __dirname + "/mazes";
// the old core knows no T: the map's towers come as o (tools/maps.cjs)
const { oldCoreText } = require("./tools/maps.cjs");
const readMaze = (f) => oldCoreText(fs.readFileSync(MAZES + "/" + f, "utf8"));
// Светове по декларация: "pacman-28x31.txt" -> layout; "50x34" -> dims;
// празно -> генератор. Еднакви стринги = единствен източник на истина.
const worldOpts = (decl) => {
  if (!decl) return {};
  const m = /^(\d{1,3})x(\d{1,3})$/i.exec(decl);
  if (m) return { cols: +m[1], rows: +m[2] };
  return { layout: readMaze(decl) };
};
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
  const expect = opts.expect;                      // follow|caught|honest
  const room = "hyd-" + label.replace(/\W+/g, "_").slice(0, 24) + "-" + seed;
  const rnd = prng(seed * 977 + N);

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

  let rounds = 0;                                  // виртуален часовник
  const players = [];

  // ---------- наблюдателят -------------------
  let watch = null, watchSock = null, refused = null;
  const watchInbox = [];
  let bundleKB = 0, cascadeMs = 0;

  function pumpWatch() {
    while (watchInbox.length) {
      const m = watchInbox.shift();
      if (!watch) {
        if (m.t !== "C") continue;                 // всичко преди bundle-а
        if (m.refused) { refused = m.refused; return; }
        let snap = m.snap;
        if (opts.tamper === "snap") {         // КАНАДЕЦ: отровен снап (се хваща
        //   в каскадата — банделният референд е чист, а gift-ът не е)
          const s = JSON.parse(snap);
          if (s.gh && s.gh.length) s.gh[0].x += 700;
          else if (s.he && s.he.length) s.he[0].x += 700;
          snap = JSON.stringify(s);
        }
        let tail = m.tail;
        if (opts.tamper === "tail") {         // КАНАДЕЦ: променен код (отровата е
        //   СЛЕД релето; се хваща в каскадата за до 25 тика)
          tail = m.tail.map((r) => r.slice());
          const ti = tail.findIndex((r) => r && r.length > 20);
          if (ti < 0) { refused = "няма дълга опашка за канала"; return; }
          tail[ti][10] = (tail[ti][10] ^ 1) | 0;   // 0<->1, 2<->3
        }
        bundleKB = (JSON.stringify(m).length / 1024).toFixed(1);
        const t0 = Date.now();
        watch = Catchup.createWatcher(Object.assign({
          seed: m.seed, N: m.N, T0: m.T0, C: m.C, snap: snap,
          tail: tail, out: m.out, cap: TICK_CAP, mapId: m.mapId,
          // референдът идва НЕотровен (от оригиналния м), после се отрова
          // само локалният snap/tail — така се тества каналът, не паметта.
          // При guest layout референд отпада: записът важи за стандартната
          // карта, строена от seed; тук наблюдателят е с чужда карта.
          hs: opts.guestMap ? null : m.hs },
          opts.guestMap ? { world: createWorld(Object.assign(
            { seed: m.seed, nHeroes: m.N }, worldOpts(opts.guestMap))) }
                        : {}));
        watch.stepReady(TICK_CAP);                  // каскадата — наведнъж
        cascadeMs = Date.now() - t0;
      } else if (!watch.desync) {
        watch.feed(m);
      }
    }
  }

  // ---------- играчите: handshake като test-net ---------
  await new Promise((res, rej) => {
    let welcomed = 0;
    const tStart = Date.now();
    setInterval(() => {
      if (welcomed < N && Date.now() - tStart > 5000) {
        console.log("  FAIL: handshake заседна (welcomed=" + welcomed + ")");
        SERVER && SERVER.close(); process.exit(1);
      }
    }, 3000).unref?.();
    for (let me = 0; me < N; me++) {
      const p = { me, inbox: [], paused: false, note: "", killed: false };
      players.push(p);
      p.ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
      p.ws.on("error", rej);
      p.ws.on("open", () => p.ws.send(JSON.stringify(
        { t: "join", room: room, seed: seed, N: N,
          ...(opts.hostMap ? { map: opts.hostMap } : {}) })));
      p.ws.on("message", (b) => {
        const m = JSON.parse(b.toString());
        if (m.t === "welcome") {
          p.w = createWorld(Object.assign({ seed: m.seed, nHeroes: m.N },
                                          worldOpts(opts.hostMap)));
          p.w.start();
          p.ls = LS.createLock({
            me: m.role, N: m.N, delayMs: 300,
            now: () => rounds,
            send: (msg) => {
              const t = Date.now();
              const lag = 1 + Math.floor(rnd() * lagMax);
              const due = Math.max(t, p.nextFree || 0) + lag;
              p.nextFree = due;
              setTimeout(() => {
                if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
              }, due - t);
            },
          });
          for (let t = 0; t < D; t++) p.ls.commitOwn(t, tl[t][me]);
          welcomed++;
          if (welcomed === N) {
            for (const q of players) q.ls.preload();
            res();
          }
        } else p.inbox.push(m);
      });
    }
  });

  // закъснелият се качва СРЕД играта: по тик (watchAt) или по рунд
  // (watchRounds — за сценария със стал).
  function maybeJoin() {
    if (watchSock) return;
    let go = false;
    if (opts.watchAt != null) {
      const minT = Math.min(...players.map((p) => p.w.tick));
      go = minT >= opts.watchAt;
    } else if (opts.watchRounds != null) go = rounds === opts.watchRounds;
    if (!go) return;
    watchSock = new WebSocket("ws://127.0.0.1:" + PORT + "/room");
    watchSock.on("error", (e) => console.log("  (watch sock: " + e.message + ")"));
    watchSock.on("open", () => watchSock.send(JSON.stringify({ t: "join", room: room })));
    watchSock.on("message", (b) => watchInbox.push(JSON.parse(b.toString())));
  }

  // ---------- рундове -------------------------
  const tWall = Date.now();
  let idle = 0;
  while (rounds++ < ROUND_CAP) {
    if (Date.now() - tWall > (opts.wall || 90000)) {
      console.log("  FAIL: wallcap " + (opts.wall || 90000) + "ms"); return false;
    }
    if (opts.hole && rounds === opts.hole.rounds) {
      try {
        await fetch("http://127.0.0.1:" + PORT + "/drop?room=" +
          encodeURIComponent(room) + "&to=" + opts.hole.to +
          "&n=" + opts.hole.n);
      } catch (e) { console.log("  (hole trigger: " + e.message + ")"); }
    }
    let progressed = false;
    for (let k = 0; k < N; k++) {
      const p = players[(rounds + k) % N];
      if (opts.kill && !p.killed && p.me === opts.kill.seat &&
          p.w.tick >= opts.kill.tick) {
        p.killed = true; p.paused = true; p.ws.close();
        // чакаме resume-прозореца (15 s) да ИЗТЕЧЕ без завръщане —
        // после сървърът прави дупка и играта продължава. Това тества
        // целия път: дроп -> обща пауза -> изтичане -> дупка -> доиграване.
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
          if (st.startsWith("dead")) { p.paused = true; p.note = "ДЕД " + st; }
          break;
        }
        const f = p.ls.frame(T);
        p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
        if (p.ls.retiring)
          for (const [seat, tk] of p.ls.retiring)
            if (tk === T) { const hh = p.w.heroes[seat];
                            if (hh) { hh.alive = false; hh.moving = false; } }
        p.w.stepTick(f);
        p.ls.advance();
        p.ls.batchAfterStep(T);
        if (T % 5 === 4 && p.ws.readyState === 1)   // H-и за сравнението
          p.ws.send(JSON.stringify({ t: "H", tick: T, h: p.w.tickHash(),
                                     src: p.me }));
        steps++;
        progressed = true;
      }
    }
    maybeJoin();
    const hadWatch = !!watch;
    pumpWatch();
    let watchStepped = !hadWatch;
    if (watch && !watch.desync) {
      const n = watch.stepReady(200);
      watchStepped = n > 0;
      if (n || !hadWatch) progressed = true;
    }
    // край: всички спрени и наблюдателят е нави (домъкнат, хванат или
    // без работа — претрупаните редове свършиха).
    const stopped = players.every((p) => p.paused || p.w.state !== "play");
    const wDone = !watch || watch.desync || !watchStepped ||
                  watch.cursor >= Math.min(TICK_CAP,
                    Math.max(...players.map((q) => q.w.tick)));
    if (stopped && wDone) { idle++; if (idle > 40) break; }
    else idle = 0;
    await sleep(0);                                // изход за socket събития
  }
  pumpWatch();                                     // дупки след стрина

  // ---------- проверки ------------------------
  const aliveP = players.filter((p) => !p.killed);
  const ref = aliveP[0];
  let out = "N=" + N + " рундове=" + rounds +
            " tickове=" + players.map((p) => p.w.tick).join("/") +
            (refused ? " ОТКАЗ(" + refused + ")" :
             watch ? " cmp=" + watch.cmp + " bad=" + watch.bad +
                     " курсор=" + watch.cursor +
                     " дърво=" + bundleKB + "KB каскада=" + cascadeMs + "ms" +
                     (watch.desync ? " DESYNC@" + watch.cursor + ": " +
                      watch.desync : "")
                   : " без bundle");
  console.log(label + ": " + out);

  if (expect === "follow") {
    if (refused) { console.log("  FAIL: неочакван отказ — " + refused); return false; }
    if (!watch) { console.log("  FAIL: наблюдателят не получи bundle"); return false; }
    if (watch.desync) { console.log("  FAIL: чиста игра, а имаше разминаване"); return false; }
    if (watch.cmp < 100) { console.log("  FAIL: СЛЯП наблюдател (cmp=" +
      watch.cmp + " < 100) — Червен по правилото"); return false; }
    if (watch.cursor < TICK_CAP - 1) {
      console.log("  FAIL: не догони (курсор " + watch.cursor + " < " + TICK_CAP + ")");
      return false;
    }
    const doneP = aliveP.filter((p) => p.w.tick === watch.cursor);
    if (doneP.length < Math.min(N, aliveP.length)) {
      console.log("  FAIL: наблюдателят нямаше равни тикове с играчите");
      return false;
    }
    for (const p of doneP)
      if (p.w.tickHash() !== watch.w.tickHash()) {
        console.log("  FAIL: tickHash на наблюдателя ≠ играч " + p.me +
                    " @равен тик " + watch.cursor); return false;
      }
    if (aliveP.some((p) => (p.note || "").startsWith("ДЕД"))) {
      console.log("  FAIL: игра умря от мълчание в чист режим"); return false;
    }
    if (opts.kill) {
      const hero = watch.w.heroes[opts.kill.seat];
      if (hero && hero.alive) {
        console.log("  FAIL: героят на загинал играч се ВЪРНА при наблюдателя");
        return false;
      }
      const minT = Math.min(...aliveP.map((p) => p.w.tick));
      if (minT <= opts.kill.tick + 150) {
        console.log("  FAIL: играта не продължи след дропа"); return false;
      }
    }
    return true;
  }
  if (expect === "rejectmap") {
    // Различна карта = отказ или хванато, никога мълчалива игра.
    if (refused) return true;
    if (!watch) { console.log("  FAIL: няма bundle — отказът не стигна"); return false; }
    if (!watch.desync) {
      console.log("  FAIL: сляпа игра на чужда карта (cmp=" + watch.cmp + ")");
      return false;
    }
    return true;
  }
  if (expect === "caught") {
    if (!watch) { console.log("  FAIL: bundle не дойде — канал счупен"); return false; }
    if (!watch.desync) {
      console.log("  FAIL: ЧЕРВЕНА — отровният bundle НЕ беше хванат " +
                  "(cmp=" + watch.cmp + ")");
      return false;
    }
    if (watch.cmp < 1) {
      console.log("  FAIL: хванато без нито една проверка (сляпо случайно)");
      return false;
    }
    return true;
  }
  if (expect === "honest") {
    // сталнала игра: наблюдателят или отказ, или без фалшива тревога.
    if (watch && watch.desync) {
      console.log("  FAIL: фалшив(desync) при сталнала игра"); return false;
    }
    const stopped = players.every((p) => p.paused || p.w.state !== "play");
    if (!stopped) { console.log("  FAIL: играта не завърши (стал или cap)"); return false; }
    return true;
  }
  return false;
}

(async () => {
  console.log("=== test-hydrate-net: e2e ГАТЕЛ на late-join " +
              "(релей + bundle + каскада + еднакви тикове) ===");
  SERVER = await startServer(PORT);
  await sleep(200);
  let fails = 0;
  const run = async (label, seed, opts) => {
    const ok = await e2e(label, seed, opts);
    console.log(ok ? "  → PASS" : "  → FAIL");
    if (!ok) fails++;
    await sleep(120);
  };
  await run("S1 чисто догонване (2P, joins@1500, run to 2600)", 771,
            { watchAt: 1500, expect: "follow" });
  await run("S2 отровен snapshot при T0>0 (канарец) — ТРЯБВА да се хване", 771,
            { watchAt: 2250, tamper: "snap", expect: "caught" });
  await run("S2b отровен tail по канала (отровата е СЛЕД релето) — ТРЯБВА да се хване", 771,
            { watchAt: 2250, tamper: "tail", expect: "caught" });
  await run("S3 дроп на седалка 2 при 2200 с жив наблюдател", 4242,
            { N: 3, watchAt: 1500, kill: { seat: 2, tick: 2200 },
              expect: "follow" });
  await run("S4 едностранна дупка → стал; наблюдателят без фалшива тревога",
            771, { hole: { rounds: 500, to: 1, n: 40 }, watchRounds: 640,
                   expect: "honest" });
  await run("S5 реална каскада: joins@2250 → snapshot+tail (не цяла история)",
            991, { watchAt: 2250, expect: "follow" });
  // --- Сензор за карта (Етап 2): фиксирани карти по жиците. ---
  await run("S6 обща фиксирана карта (pacman-28x31) — догонването работи",
            550, { watchAt: 1500, hostMap: "pacman-28x31.txt",
                   guestMap: "pacman-28x31.txt", expect: "follow" });
  await run("S7 смесени линкове: host pacman, observer генератор — отказ",
            550, { watchAt: 1500, hostMap: "pacman-28x31.txt",
                   expect: "rejectmap" });
  await run("S8 огледало: host генератор, observer pacman — отказ",
            771, { watchAt: 1500, guestMap: "pacman-28x31.txt",
                   expect: "rejectmap" });
  SERVER.close();
  console.log(fails === 0 ? "\nГАТЕЛ ЗЕЛЕН: 0 проблема." :
              "\nГАТЕЛ ЧЕРВЕН: " + fails + " сценария на червено.");
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => {
  console.log("EXCEPTION: " + (e && e.stack ? e.stack : e));
  SERVER && SERVER.close();
  process.exit(2);
});
