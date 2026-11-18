// test-rejoin-page.js — e2e на РЕАЛНАТА СТРАНИЦА при refresh/закъсняло
// качване (стъпка C на latejoin v1). Двама играчи с истински net-lockstep
// пускат мач; третият клиент е Скриптът на pacman-scroll-maze.html,
// пуснат в vm-пясъчник с canvas/document шейнове (като test-render-smoke)
// и обвит WebSocket, през който минават РЕАЛНИТЕ релейни съобщения.
// Червено = страницата не догонва, има дивергенция или СЛЕПА Canary
// (отровеният snapshot не е хванат).
"use strict";
const fs = require("fs");
const vm = require("vm");
const Core = require("./pacman-core.js");
const LSmod = require("./net-lockstep.js");
const CatchupMod = require("./net-catchup.js");
const { startServer } = require("./net-server.js");
process.env.PAC_DEBUG_OPEN = "1";   // its own relay: /debug and /drop open (read at startServer)
const WSm = require("ws");

const TICK_CAP = 2600, D = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- WebSocket с огледало на транспорта (за канарето) ----------
function makePageWS(tamper) {
  return class PageWS {
    constructor(url) {
      this.sock = new WSm.WebSocket(url);
      this.onopen = null; this.onmessage = null; this.onclose = null;
      const me = this;
      this.sock.on("open", () => { if (me.onopen) me.onopen(); });
      this.sock.on("message", (b) => {
        let m; try { m = JSON.parse(b.toString()); } catch (e) { return; }
        if (tamper && m.t === "C" && !m.refused) {
          const s = JSON.parse(m.snap);
          if (s.gh && s.gh.length) s.gh[0].x += 700;
          else if (s.he && s.he.length) s.he[0].x += 700;
          m.snap = JSON.stringify(s);
        }
        if (me.onmessage) me.onmessage({ data: JSON.stringify(m) });
      });
      this.sock.on("close", () => me.onclose && me.onclose());
      this.sock.on("error", () => me.onclose && me.onclose());
    }
    get readyState() { return this.sock.readyState; }
    send(s) { if (this.readyState === 1) this.sock.send(s); }
    close() { this.sock.close(); }
  };
}

// ---------- реалният скрипт на страницата, в изолиран контекст ----------
// Страничният скрипт е външен (pac-*. модули, 8 ное 2026): четем ги по
// <script src> в реда на зареждане, както браузъра. Трите библиотеки са в
// sandbox-а през require и НЕ влизат в конкатенацията. При останал плътен
// <script> (старата структура) падаме назад към старото теглене.
function pageScript(dir){
  const html = fs.readFileSync(dir + "/pacman-scroll-maze.html", "utf8");
  const LIBS = ["pacman-core.js", "net-lockstep.js", "net-catchup.js"];
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  const only = srcs.filter(f => !LIBS.includes(f));
  if (only.length)
    return only.map(f => fs.readFileSync(dir + "/" + f, "utf8")).join("\n");
  return html.match(/<script>([\s\S]*)<\/script>/)[1];
}
const script = pageScript(__dirname);

// boot = {room, host}: презареждане на играч — автентичният път на
// страницата. САМОЛИЧНОСТТА Е САМО В ПАМЕТТА: sandbox-ът НЯМА localStorage
// (договор 3 Nov 2026 — нулев диск); презаредената страница е нов
// посетител, възстановяването става само без reload (resume по седалка).
function makePage(tamper, boot) {
  const ctxShim = new Proxy({}, {
    get(t, k) {
      if (k === "fillRect") return () => {};
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  const canvas = { getContext: () => ctxShim, width: 420, height: 740,
                   addEventListener: () => {} };
  const doc = {
    hidden: false, addEventListener: () => {},
    getElementById: (id) => (id === "cv" ? canvas : null)
  };
  const sandbox = {
    console, Date, JSON, Math, Map, Set, Proxy, Array, Object, String,
    Number, Math2: null, setTimeout, clearTimeout, setInterval, clearInterval,
    document: doc,
    // изрично БЕЗ localStorage — нулев диск (вж. по-горе); vm sandbox-ът
    // сега оглежда реалния browser договор.
    location: boot ? { protocol: "http:", host: boot.host } : undefined,
    performance: { now: () => Date.now() },
    addEventListener: () => {},
    WebSocket: makePageWS(tamper),
    PacCore: Core, NetLS: LSmod, NetCatchup: CatchupMod
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(
    script + "\n;globalThis.__ns=(ms)=>{ if (NET && NET.ls && !NET.dead" +
    " && world.state === \"play\") return runNet(ms); return -1; };" +
    "\n;globalThis.__stat=()=>__PAC.net.stat();" +
    "\n;globalThis.__open=(c,u,o)=>__PAC.net.open(c,u,o);" +
    "\n;globalThis.__key=(t,c)=>{ if (NET && NET.ls) " +
    "{ NET.ls.own.set(t, c); return true; } return false; };" +
    "\n;globalThis.__st2=()=>(NET && NET.ls && world) " +
    "? NET.ls.status(world.tick) : \"нетен\";",
    ctx, { filename: "page-in-vm.js" });
  return ctx;
}

// ---------- един сценарий: мач + страница, влязла на тик 2250 ----------
async function scenario(label, seed, opts) {
  const PORT = opts.port;
  const S = await startServer(PORT);
  await sleep(200);
  try {
    const rnd = prng(seed * 31 + 2);
    const tl = [];
    for (let t = 0; t < TICK_CAP + 8; t++) {
      const row = [];
      for (let p = 0; p < 2; p++) {
        const r = rnd();
        row.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
      }
      tl.push(row);
    }
    // играчите — копие на протокола от test-hydrate-net (няма lag, за
    // бързина: редовете идват веднага, строгият lockstep се тества другаде)
    const players = [];
    await new Promise((res, rej) => {
      let welcomed = 0;
      const t0 = Date.now();
      const timer = setInterval(() => {
        if (welcomed < 2 && Date.now() - t0 > 8000)
          rej(new Error("handshake заседна"));
      }, 2000);
      for (let me = 0; me < 2; me++) {
        const p = { me, inbox: [], paused: false };
        players.push(p);
        p.ws = new WSm.WebSocket("ws://127.0.0.1:" + PORT + "/room");
        p.ws.on("error", rej);
        p.ws.on("open", () => p.ws.send(JSON.stringify(
          { t: "join", room: "REJO-" + seed, seed: seed, N: 2 })));
        p.ws.on("message", (b) => {
          const m = JSON.parse(b.toString());
          if (m.t === "welcome") {
            p.w = Core.createWorld({ seed: m.seed, nHeroes: m.N });
            p.w.start();
            p.ls = LSmod.createLock({
              me: p.me, N: 2, delayMs: 300, now: () => 0,
              send: (msg) => {
                if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
              }
            });
            for (let t = 0; t < D; t++) p.ls.commitOwn(t, tl[t][p.me]);
            welcomed++;
            if (welcomed === 2) {
              for (const q of players) q.ls.preload();
              clearInterval(timer); res();
            }
          } else p.inbox.push(m);
        });
      }
    });

    // страницата се качва, когато и двамата са минали 2250 (snapshot-бундъл)
    const page = makePage(opts.tamper);
    let joined = false, joinRound = 0;
    let rounds = 0, idle = 0;
    while (rounds++ < 6000) {
      if (!joined) {
        const minT = Math.min(...players.map((p) => p.w.tick));
        if (minT >= 2250) {
          page.__open("REJO-" + seed, "ws://127.0.0.1:" + PORT + "/room");
          joined = true; joinRound = rounds;
        }
      }
      for (const p of players) {
        if (p.paused || p.w.state !== "play") continue;
        let steps = 0;
        while (!p.paused && p.w.state === "play" && steps < 6) {
          while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
          const T = p.w.tick;
          if (T >= TICK_CAP) { p.paused = true; break; }
          if (p.ls.status(T) !== "ok") break;
          const f = p.ls.frame(T);
          if (p.ls.retiring)
            for (const [s, tk] of p.ls.retiring)
              if (tk === T) { const hh = p.w.heroes[s];
                              if (hh) { hh.alive = false; hh.moving = false; } }
          if (p.ls.reviveAt)
            for (const [s, tk] of p.ls.reviveAt)
              if (tk === T) { const hh = p.w.heroes[s];
                              if (hh) { hh.alive = true; hh.moving = false; } }
          p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
          p.w.stepTick(f); p.ls.advance(); p.ls.batchAfterStep(T);
          if (T % 5 === 4 && p.ws.readyState === 1)
            p.ws.send(JSON.stringify({ t: "H", tick: T, h: p.w.tickHash(),
                                       src: p.me }));
          steps++;
        }
      }
      if (joined) {
        await sleep(0);                      // изход за socket събития
        page.__ns(60);
      }
      const allPaused = players.every((p) => p.paused ||
                                             p.w.state !== "play");
      const st = joined ? page.__stat() : null;
      if (joined && st && st.dead) break;
      if (allPaused && st && (st.tick >= TICK_CAP ||
          rounds - joinRound > 1500)) break;
      if (allPaused && !joined) break;
      await sleep(0);
    }
    await sleep(200); page.__ns(60); await sleep(0);

    // ---------- присъда ----------
    const st = page.__stat();
    if (!st) { console.log(label + ": FAIL: страницата не влезе"); return false; }
    if (opts.expect === "caught") {
      if (!st.dead) { console.log(label + ": ЧЕРВЕНА КЛЮЧКА — отровният " +
        "snapshot НЕ беше хванат (страницата играе с грешен свят!)"); return false; }
      console.log(label + ": канарето хванато · банер при dead, tick=" +
                  st.tick + " (спряло, не дивергиращо)");
      return true;
    }
    if (st.dead) { console.log(label + ": FAIL: страницата е умряла: " +
                                st.tick); return false; }
    if (st.hero !== -1) { console.log(label + ": FAIL: наблюдателят не е " +
                                      "без седалка (hero=" + st.hero + ")"); return false; }
    const ref = players.find((p) => p.w.state === "play" ||
                                    p.w.tick === TICK_CAP);
    if (st.tick < TICK_CAP) {
      console.log(label + ": FAIL: не догони — страница на " + st.tick +
                  ", играчите на " + players.map((p) => p.w.tick).join("/"));
      return false;
    }
    for (const p of players) {
      if (p.w.tick !== st.tick) continue;
      if (p.w.tickHash() !== st.hash) {
        console.log(label + ": FAIL: дивергенция @тик " + st.tick +
                    " (" + p.w.tickHash() + " ≠ " + st.hash + ")");
        return false;
      }
    }
    console.log(label + ": догонване " + st.tick + " тика · hash съвпада" +
                " с играчите · hero=-1");
    return true;
  } finally {
    S.close();
  }
}

// ---------- R3/R4: ПЕНСИОНИРАНИ 3 Nov 2026 ----------
// Старите сценарии тестваха F5-resume през localStorage — договорът е
// ОТХВЪРЛЕН: самоличността е само в паметта на таблицата (per-tab CID),
// презаредената страница е нов посетител. Двете истински ситуации
// (паднала връзка без reload → авто-връщане на седалката; чужд посетител
// насред рунда → наблюдател, играта живее) се пазят от _repro-tabs.js
// Т1/Т2 с реални WS сокети и страница-играч. Ръчен resume от чужд клиент
// остава възможен по дизайн (лабораторен уред, не екран за играчи).
async function scenarioResume(label, seed, opts) {
  const PORT = opts.port;
  const S = await startServer(PORT);
  await sleep(200);
  try {
    const rnd = prng(seed * 31 + 7);
    const tl = [];
    for (let t = 0; t < TICK_CAP + 8; t++) {
      const row = [];
      for (let p = 0; p < 2; p++) {
        const r = rnd();
        row.push(r < 0.08 ? 1 : r < 0.16 ? 2 : r < 0.168 ? 3 : 0);
      }
      tl.push(row);
    }
    const ROOM = "RES-" + seed;
    const players = [];
    await new Promise((res, rej) => {
      let welcomed = 0;
      const t0 = Date.now();
      const timer = setInterval(() => {
        if (welcomed < 2 && Date.now() - t0 > 8000)
          rej(new Error("handshake заседна"));
      }, 2000);
      for (let me = 0; me < 2; me++) {
        const p = { me, inbox: [] };
        players.push(p);
        p.ws = new WSm.WebSocket("ws://127.0.0.1:" + PORT + "/room");
        p.ws.on("error", rej);
        p.ws.on("open", () => p.ws.send(JSON.stringify(
          { t: "join", room: ROOM, seed: seed, N: 2 })));
        p.ws.on("message", (b) => {
          const m = JSON.parse(b.toString());
          if (m.t === "welcome") {
            p.w = Core.createWorld({ seed: m.seed, nHeroes: m.N });
            p.w.start();
            p.ls = LSmod.createLock({
              me: p.me, N: 2, delayMs: 300, now: () => 0,
              send: (msg) => {
                if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
              }
            });
            for (let t = 0; t < D; t++) p.ls.commitOwn(t, tl[t][p.me]);
            welcomed++;
            if (welcomed === 2) {
              for (const q of players) q.ls.preload();
              clearInterval(timer); res();
            }
          } else p.inbox.push(m);
        });
      }
    });

    let page = null, reloaded = false, keyed = false;
    let rounds = 0, idle = 0;
    while (rounds++ < 6000) {
      const minT = Math.min(...players.map((p) => p.w.tick));
      if (!reloaded && minT >= 2250) {
        players[1].ws.close();                    // „F5" на седалка 1
        reloaded = true;
        if (opts.gapMs) await sleep(opts.gapMs);  // R4 чака прозореца
        page = makePage(false, { room: ROOM, seat: 1,
                                 host: "127.0.0.1:" + PORT });
        page.__open(ROOM, "ws://127.0.0.1:" + PORT + "/room",
                    { resumeSeat: 1 });
      }
      for (const p of players) {
        if (p.w.state !== "play") continue;
        if (p.me === 1 && reloaded) continue;     // призрачен сокет
        let steps = 0;
        while (p.w.state === "play" && steps < 6) {
          while (p.inbox.length) p.ls.onMsg(p.inbox.shift());
          const T = p.w.tick;
          if (T >= TICK_CAP) break;
          if (p.ls.status(T) !== "ok") break;     // пауза = спрян sim
          const f = p.ls.frame(T);
          if (p.ls.retiring)
            for (const [s, tk] of p.ls.retiring)
              if (tk === T) { const hh = p.w.heroes[s];
                              if (hh) { hh.alive = false; hh.moving = false; } }
          if (p.ls.reviveAt)
            for (const [s, tk] of p.ls.reviveAt)
              if (tk === T) { const hh = p.w.heroes[s];
                              if (hh) { hh.alive = true; hh.moving = false; } }
          p.ls.commitOwn(T + D, tl[T + D] ? tl[T + D][p.me] : 0);
          p.w.stepTick(f); p.ls.advance(); p.ls.batchAfterStep(T);
          if (T % 5 === 4 && p.ws.readyState === 1)
            p.ws.send(JSON.stringify({ t: "H", tick: T, h: p.w.tickHash(),
                                       src: p.me }));
          steps++;
        }
        if (steps === 0) idle++; else idle = 0;
      }
      if (page) { await sleep(0); page.__ns(60); }
      // ПЪРВИ KEYS: след приземяването. Пишат се след execTick+D, за да
      // не падат върху вече финализирани кодове.
      if (page && !keyed && (!opts.gapMs || (reloaded && page.__stat()))) {
        const st = page.__stat();
        if (st && !st.dead && st.hero === 1 && st.tick >= 2300) {
          for (let t = st.tick + 10; t < st.tick + 60; t++)
            if (t % 4 === 0) page.__key(t, (t / 4) % 3 + 1);
          keyed = true;
        }
      }
      if (idle > 400) {
        console.log(label + ": FAIL: ЗАКЛЮЧВАНЕ @тик " +
          Math.min(...players.map((p) => p.w.tick)) +
          " — никой не стъпва 400 рунда (паузата не е паднала?)");
        return false;
      }
      const live = players.filter((p) => !(p.me === 1 && reloaded));
      if (live.every((p) => p.w.tick >= TICK_CAP || p.w.state !== "play"))
        break;
      await sleep(0);
    }
    await sleep(250); if (page) { page.__ns(60); await sleep(0); }

    // ---------- присъда ----------
    const st = page.__stat();
    if (opts.expect === "refused") {
      if (!st || !st.dead) { console.log(label + ": FAIL: страница с " +
        "изтекъл прозорец влезе без отказ (опасен фалшив свят)"); return false; }
      const alive = players[0];
      if (alive.w.tick < TICK_CAP && alive.w.state === "play") {
        console.log(label + ": FAIL: играта не продължи след дупката " +
                    "(клиент 0 на тик " + alive.w.tick + ")"); return false; }
      console.log(label + ": отказ без фалшив свят · играта продължи " +
                  "(клиент 0: " + alive.w.tick + " тика)");
      return true;
    }
    if (!st) { console.log(label + ": FAIL: страницата не влезе"); return false; }
    if (st.dead) { console.log(label + ": FAIL: умряла страница @тик " +
                                st.tick + " (" + page.__st2() + ")"); return false; }
    if (st.hero !== 1) { console.log(label + ": FAIL: HERO=" + st.hero +
                                      " — resume не върна седалката"); return false; }
    if (!keyed) { console.log(label + ": FAIL: keys не бяха инжектирани " +
                              "(страницата не кацна като играч)"); return false; }
    // ЖИВ KEY-ТЕСТ: страницата е минала зоната с инжектирани натискания
    // без смърт = и трите свята са гледали едни и същи кодове (при
    // дивергенция alarm-ът на runNet я убива до десетки тикове).
    if (st.tick < 2500) {
      console.log(label + ": FAIL: не е доизиграла key-зоната — страница " +
                  st.tick + ", клиенти " +
                  players.map((p) => p.w.tick).join("/"));
      return false;
    }
    for (const p of players) {
      if (p.me === 1) continue;
      if (Math.abs(p.w.tick - st.tick) <= 4) {
        const ref = p.w.tick === st.tick ? p.w.tickHash() : null;
        if (ref !== null && ref !== st.hash) {
          console.log(label + ": FAIL: дивергенция @тик " + st.tick);
          return false;
        }
      }
    }
    console.log(label + ": resume като играч · hero=1 · keys след " +
                "кацането · без дивергенция до тик " + st.tick);
    return true;
  } finally {
    S.close();
  }
}

(async () => {
  console.log("=== test-rejoin-page: реалната страница при refresh ===");
  let fails = 0;
  const ok1 = await scenario("R1 чисто догонване (вход@2250 → до 2600)",
                             991, { port: 8899, expect: "follow" });
  console.log(ok1 ? "  → PASS" : "  → FAIL"); if (!ok1) fails++;
  await sleep(150);
  const ok2 = await scenario("R2 отровен snapshot (СЛЕП КАНАРЕЦ)", 992,
                             { port: 8900, tamper: true, expect: "caught" });
  console.log(ok2 ? "  → PASS" : "  → FAIL"); if (!ok2) fails++;
  await sleep(150);
  // R3/R4 pensionirani — виж бележката по-горе; гейтът е _repro-tabs.js.
  const ok3 = await scenarioResume("R3 BACK след изтекъл прозорец (дупка→ Играч)", 993, { port: 8901, gapMs: 1600 });
  console.log(ok3 ? "  → PASS" : "  → FAIL"); if (!ok3) fails++;
  console.log(fails === 0 ? "\nГАТЕЛ ЗЕЛЕН: 0 проблема." :
              "\nГАТЕЛ ЧЕРВЕН: " + fails + " сценария.");
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => {
  console.log("EXCEPTION: " + (e && e.stack ? e.stack : e));
  process.exit(2);
});
