// _repro-tabs.js — репро по НОВИЯ контракт (DESIGN-layers-v2, Етап 1).
// Няма localStorage изобщо — sandbox-ът го няма; самоличността е per-tab
// CID в паметта. Т1: връзка пада БЕЗ презареждане → страницата се прибира
// сама на седалката (resume с id) и играта продължава. Т2: чужд посетител
// кацва през прозорците на паузата като наблюдател — играта не умира.
"use strict";
const fs = require("fs");
const vm = require("vm");
const Core = require("./pacman-core.js");
const LSmod = require("./net-lockstep.js");
const CatchupMod = require("./net-catchup.js");
const { startServer } = require("./net-server.js");
process.env.PAC_DEBUG_OPEN = "1";   // its own relay: /debug and /drop open (read at startServer)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

function makePage(port, log) {
  const ctxShim = new Proxy({}, {
    get(t, k) { if (k === "fillRect") return () => {};
                if (k in t) return t[k]; return () => {}; },
    set(t, k, v) { t[k] = v; return true; }
  });
  const canvas = { getContext: () => ctxShim, width: 420, height: 740,
                   addEventListener: () => {} };
  const doc = { hidden: false, addEventListener: () => {},
                getElementById: (id) => (id === "cv" ? canvas : null) };
  class PageWS {
    constructor(url) {
      this.sock = new (require("ws").WebSocket)(url);
      this.onopen = null; this.onmessage = null; this.onclose = null;
      this.q = [];
      const me = this;
      this.sock.on("open", () => {
        for (const s2 of me.q) me.sock.send(s2);
        me.q = [];
        if (me.onopen) me.onopen();
      });
      this.sock.on("message", (b) => {
        let m; try { m = JSON.parse(b.toString()); } catch (e) { return; }
        if (log) log.push("rx " + (m.t || "?") +
                 (m.tick !== undefined ? "@" + m.tick : "") +
                 (m.seat !== undefined ? " seat=" + m.seat : "") +
                 (m.refused ? " REFUSED=" + m.refused : ""));
        if (me.onmessage) me.onmessage({ data: JSON.stringify(m) });
      });
      this.sock.on("close", () => me.onclose && me.onclose());
      this.sock.on("error", () => me.onclose && me.onclose());
    }
    get readyState() { return this.q.length ? 1 : this.sock.readyState; }
    send(s) {
      if (log) { try { const m = JSON.parse(s);
        log.push("tx " + m.t + (m.seat !== undefined ? " seat=" + m.seat : "") +
                 (m.id ? " id=" + String(m.id).slice(0, 6) : "")); } catch (e) {} }
      if (this.sock.readyState === 1) this.sock.send(s);
      else if (this.sock.readyState === 0) this.q.push(s);
    }
    close() { this.sock.close(); }
  }
  const sandbox = {
    console, Date, JSON, Math, Map, Set, Proxy, Array, Object, String,
    Number, setTimeout, clearTimeout, setInterval, clearInterval,
    document: doc,  // изрично БЕЗ localStorage — design decision 3 Nov 2026
    location: { protocol: "http:", host: "127.0.0.1:" + port },
    performance: { now: () => Date.now() },
    addEventListener: () => {}, WebSocket: PageWS,
    PacCore: Core, NetLS: LSmod, NetCatchup: CatchupMod
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(
    script + "\n;globalThis.__ns=(ms)=>{ if (NET && NET.ls && !NET.dead" +
    " && world.state === \"play\") return runNet(ms); return -1; };" +
    "\n;globalThis.__stat=()=>(typeof world!=='undefined'&&world)" +
    "?__PAC.net.stat(world):null;" +
    "\n;globalThis.__join=(c)=>netStart(c, \"ws://127.0.0.1:" + port +
    "/room\", {});" +
    "\n;globalThis.__drop=()=>{ if (NET && NET.ws) NET.ws.close(); };" +
    "\n;globalThis.__key=(t,c)=>{ if (NET && NET.ls) " +
    "{ NET.ls.own.set(t, c); return true; } return false; };",
    ctx, { filename: "page-in-vm.js" });
  return ctx;
}

// Празни играчи: без изкуствени ключове. Потокът от нули е валиден
// lockstep-запис („нищо не е натиснато" се отговаря по NACK); ключ,
// налян в миналото, НЕ храни lookahead-а и правеше фалшив фрийз.
function feedKeys(page, from, to, me) {}

// двамата живи се хранят заедно — strict-ът няма да чапразит
async function pumpPair(pages, untilTick, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const sts = pages.map((p) => p.__stat());
    let maxTick = 0, live = 0;
    for (const st of sts) if (st && !st.dead) {
      live++; if (st.tick > maxTick) maxTick = st.tick;
    }
    if (maxTick >= untilTick || live === 0) return maxTick;
    pages.forEach((p, i) => {
      const st = p.__stat();
      if (st && !st.dead) feedKeys(p, st.tick, st.tick + 8, i);
    });
    for (const p of pages) p.__ns(320);
    await sleep(5);
  }
  return -1;
}

async function run(PORT, ROOM, label) {
  const S = await startServer(PORT);
  await sleep(250);
  console.log("\n=== " + label + " ===");
  try {
    // — страница №1 влиза първа (релето създава стаята, седалка 0)
    const A = makePage(PORT, null);
    A.__join(ROOM + "@2");
    await sleep(300);
    // — страница №2: ВТОРИТ ИГРАЧ, не наблюдател
    const B = makePage(PORT, null);
    B.__join(ROOM + "@2");
    await sleep(3900);   // 3-сек авто-старт + bundle-ите
    const s1 = A.__stat(), s2 = B.__stat();
    console.log("след старт: A=" + JSON.stringify(s1) + " B=" +
                JSON.stringify(s2));
    if (!s1 || !s2 || s1.state !== "play") {
      console.log("  ЧЕРВНО: не тръгна игра с двама page-играчи");
      return false;
    }
    await pumpPair([A, B], 100, 20000);
    const tDrop = B.__stat().tick;
    A.__drop();                          // връзка пада, СТРАНИЦАТА Е ЖИВА
    await sleep(2500);                   // 600 ms recon + resume + bundle
    const sa = A.__stat() || {};
    const back = !sa.dead && sa.hero === 0 && sa.state === "play";
    await pumpPair([A, B], tDrop + 60, 20000);
    const saF = A.__stat() || {}, sbF = B.__stat() || {};
    const ok = back && !saF.dead && !sbF.dead && saF.tick > tDrop + 20 &&
               sbF.tick > tDrop + 20;
    console.log("  падна при тик " + tDrop + "; веднага след resume: " +
                JSON.stringify(sa));
    console.log("  край: A=" + JSON.stringify(saF) + " B=" +
                JSON.stringify(sbF));
    console.log(ok ? "  → ЗЕЛЕНО: прибра се на седалката, играта продължи"
                  : "  → ЧЕРВНО: не се прибра / играта умря");
    return ok;
  } finally { S.close(); }
}

(async () => {
  let fails = 0;
  const ok1 = await run(8911, "РЕПРО-А",
                        "Т1 паднала връзка без reload → авто-връщане");
  await sleep(400);
  // — Т2: чужд посетител (няма самоличност) кацва наблюдател през
  //       прозорците; играта на останалите трябва да доживее.
  const PORT = 8912;
  const S = await startServer(PORT);
  await sleep(250);
  console.log("\n=== Т2 чужд посетител насред рунда ===");
  try {
    const ROOM = "РЕПРО-Б";
    const A = makePage(PORT, null);
    A.__join(ROOM + "@2");
    await sleep(300);
    const B = makePage(PORT, null);
    B.__join(ROOM + "@2");
    await sleep(3900);
    await pumpPair([A, B], 100, 20000);
    const t0 = B.__stat().tick;
    A.__drop();
    await sleep(900);
    const logC = [];
    const C = makePage(PORT, logC);
    C.__join(ROOM + "@2");               // НЕznam си нищо = наблюдател
    await sleep(1500);
    // А се е прибрал сам (reconnect+resume) — той пак е играч и трябва
    // да се храни, иначе двамата реални заключват обща пауза и умират.
    await pumpPair([A, B, C], t0 + 60, 20000);
    const sb = B.__stat() || {}, sc = C.__stat() || {};
    const ok = !sb.dead && !sc.dead && sb.tick > t0 + 30 && sc.tick > t0 + 20;
    console.log("  C wire: " + logC.slice(0, 6).join(" | "));
    console.log("  край: B=" + JSON.stringify(sb) + " C=" + JSON.stringify(sc));
    console.log(ok ? "  → ЗЕЛЕНО: наблюдателят гледа, играта живее"
                  : "  → ЧЕРВНО: наблюдателят или играта умряха");
    if (!ok) fails++;
  } finally { S.close(); }
  if (!ok1) fails++;
  console.log("\n" + (fails ? fails + " ЧЕРвени сценария"
                            : "И ДВАТА ЗЕЛЕНИ"));
  process.exit(fails ? 1 : 0);
})();
