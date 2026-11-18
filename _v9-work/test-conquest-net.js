/* _v9-work/test-conquest-net.js — Фаза A, Task 5: релето и завладяването.
   Истинско реле като ОТДЕЛЕН процес (node net-server.js, PAC_PORT=8811),
   ws-клиенти като test-rooms.js; накрая релето се убива по PID.
   N1 {t:"home"}: един CID = едно и също семе; два CID = различни.
   N2 conquest create: няма го в /rooms; създателят е седалка 0, N===1,
      mode==="conquest", seed = неговото начално семе; coolTicks:40 стига
      до опциите на света на създателя (през pac-world.js + pac-net.js
      netInit във vm); невалиден coolTicks се пренебрегва.
   N3 чужд CID: join/watch/resume/create по кода -> {t:"refused",
      key:"refused.private"}; след победата — пак отказ и пак не е в списъка.
      (commit 8aefe6e: отказите са ключове от src/lang/en.js, не текст why.)
   N4 победа от създателя -> /debug показва owner/ownedAt; resume от
      същия CID работи и bundle-ът носи mode + coolTicks.
      Победата вече е изходът {t:"O", tick, r:{k:"conquered"}, h} (net §6.5,
      named contract change, net-server.js onOutcome): само седнал сокет,
      само в стая на новото ядро (r.rules — create с proto:1 + rules), само
      след старт и в рамките на фронта (вход до тика), единственото живо
      място се съгласява само със себе си. Старият {t:"conquered"} го няма.
   N5 обикновен create без conquest — както преди (в списъка, N>=2, без mode).
   N6 страницата: стая с друг режим -> банер DIFFERENT RULES.
   Пускане (cwd = проектната папка): node _v9-work/test-conquest-net.js */
"use strict";
const path = require("path");
const fs = require("fs");
const vm = require("vm");
const { spawn } = require("child_process");
const { WebSocket } = require("ws");
const Core = require("../pacman-core.js");
let RULES_HEX = "";   // правилата на новото ядро (sessionHash hex) — за стаи, в които O важи
const ROOT = path.join(__dirname, "..");
const PORT = 8811;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
function check(cond, label, detail) {
  console.log((cond ? "PASS  " : "FAIL  ") + label + (detail ? "  [" + String(detail).slice(0, 400) + "]" : ""));
  if (!cond) fails++;
}
const rooms = async () => (await fetch("http://127.0.0.1:" + PORT + "/rooms")).json();
const debug = async (code) =>
  (await fetch("http://127.0.0.1:" + PORT + "/debug?room=" + code + "&n=0")).json();

function client() {
  return new Promise((res, rej) => {
    const c = { msgs: [], ws: new WebSocket(URL) };
    c.ws.on("error", rej);
    c.ws.on("message", (b) => {
      try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {}
    });
    c.send = (m) => c.ws.send(JSON.stringify(m));
    c.ws.on("open", () => res(c));
  });
}
async function waitMsg(c, t, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 2000)) {
    const m = c.msgs.find((x) => x.t === t);
    if (m) return m;
    await sleep(20);
  }
  return null;
}
const ask = async (hello, t) => { const c = await client(); c.send(hello); await waitMsg(c, t); return c; };
const got = (c, t) => c.msgs.find((m) => m.t === t);

/* Страницата във vm: pac-world.js + pac-net.js с капан на createWorld —
   така тестът вижда ТОЧНО опциите, които страницата подава на ядрото. */
function pageSandbox() {
  const seen = [];
  const ctx = vm.createContext({
    console, URLSearchParams, Map, Set,
    NetLS: require("../net-lockstep.js"),
    CORE: { createWorld: (o) => { seen.push(Object.assign({}, o)); return Core.createWorld(o); } },
    el: () => null,
  });
  for (const f of ["pac-world.js", "pac-net.js"])
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, { filename: f });
  vm.runInContext("newWorld();", ctx);   // страницата винаги има свят преди мрежата
  return { ctx, seen, run: (s) => vm.runInContext(s, ctx) };
}

(async () => {
  console.log("=== test-conquest-net: начално семе, частна стая с 1 място, режимът по жицата ===");
  const relay = spawn(process.execPath, ["net-server.js"], {
    cwd: ROOT, env: Object.assign({}, process.env, { PAC_PORT: String(PORT) }),
    stdio: ["ignore", "pipe", "pipe"] });
  let rlog = "";
  relay.stdout.on("data", (d) => { rlog += d; });
  relay.stderr.on("data", (d) => { rlog += d; });
  const killRelay = () => { try { process.kill(relay.pid, "SIGKILL"); } catch (e) {} };
  process.on("exit", killRelay);
  const t0 = Date.now();
  while (Date.now() - t0 < 5000 && rlog.indexOf("HOST SERVER") < 0) await sleep(30);
  check(rlog.indexOf("HOST SERVER") >= 0, "N0 релето тръгна на :" + PORT + " (PID " + relay.pid + ")");

  try {
    {
      const NC = await import("../src/core/index.js");
      RULES_HEX = (NC.sessionHash(NC.loadPlugins(NC.STD_PLUGINS)) >>> 0).toString(16).padStart(8, "0");
    }
    /* Стая на новото ядро (create с proto + rules) — само в такава релето
       приема изхода O. Седалката комитва вход за тикове 0..n-1, за да е
       тикът на O в рамките на фронта (fix round 2/3, I2). */
    const RULED = { proto: 1, rules: RULES_HEX };
    const commit = (c, n) => c.send({ t: "I", tick: 0, codes: new Array(n || 10).fill(0) });
    const winO = (c, tick, h) => c.send({ t: "O", tick: tick, r: { k: "conquered" }, h: h });
    const isRef = (r, key) => !!r && r.key === key;
    const A = "cid-alpha-0001", B = "cid-bravo-0002", C = "cid-charlie-0003";

    /* ---- N1: начално семе per CID ---- */
    const h1 = got(await ask({ t: "home", id: A }, "home"), "home");
    const h2 = got(await ask({ t: "home", id: A }, "home"), "home");
    const h3 = got(await ask({ t: "home", id: B }, "home"), "home");
    check(!!h1 && Number.isInteger(h1.seed) && h1.seed >= 0 && h1.seed < 2 ** 31,
          "N11 {t:home} -> {t:home, seed} (цяло в [0, 2^31))", JSON.stringify(h1));
    check(!!h1 && !!h2 && h1.seed === h2.seed, "N12 един CID два пъти -> същото семе",
          (h1 && h1.seed) + "/" + (h2 && h2.seed));
    check(!!h1 && !!h3 && h1.seed !== h3.seed, "N13 два CID -> различни семена",
          (h1 && h1.seed) + "/" + (h3 && h3.seed));

    /* ---- N2: conquest create ---- */
    const a = await client();
    a.send({ t: "create", room: "CQA", nick: "ALICE", N: 4, id: A,
             conquest: true, coolTicks: 40 });
    a.send({ t: "start" });
    const wA = await waitMsg(a, "welcome");
    check(!!wA && wA.role === 0 && wA.N === 1 && wA.mode === "conquest",
          "N21 създателят играе веднага: седалка 0, N===1, mode conquest", JSON.stringify(wA));
    check(!!wA && !!h1 && wA.seed === h1.seed,
          "N22 лабиринтът е от началното семе на създателя", (wA && wA.seed) + "/" + (h1 && h1.seed));
    check(!!wA && wA.coolTicks === 40, "N23 coolTicks:40 пътува със стаята (welcome)",
          JSON.stringify(wA));
    let L = await rooms();
    check(!L.some((r) => r.code === "CQA"), "N24 стаята на завладяването я няма в /rooms",
          JSON.stringify(L.map((r) => r.code)));
    // страницата: welcome -> netInit -> createWorld получава mode + coolTicks
    {
      const P = pageSandbox();
      P.run("NET = { ws:null, ls:null, dead:false, ownH:new Map(), wire:[], mode:'conquest', seat:-1 };");
      P.seen.length = 0;
      P.ctx.__w = wA;
      P.run("netInit(__w);");
      const o = P.seen[P.seen.length - 1] || {};
      const st = P.run("({ dead: NET.dead, mode: world.mode, cool: world.cq && world.cq.coolTicks, seed: NET.seat })");
      check(o.mode === "conquest" && o.coolTicks === 40 && o.seed === h1.seed && !st.dead &&
            st.mode === "conquest" && st.cool === 40,
            "N25 страницата подава на createWorld mode conquest + coolTicks 40",
            JSON.stringify({ opts: { mode: o.mode, coolTicks: o.coolTicks, seed: o.seed }, st }));
    }
    // невалиден coolTicks се пренебрегва (ядрото пада по подразбиране 600)
    // всяка проба е в собствена стая: затворената остава в resume-прозореца
    // и вече е частна за предишния CID
    for (const [i, bad] of [-5, 2.5, "40", 0].entries()) {
      const x = await client();
      x.send({ t: "create", room: "CQBAD" + i, id: "cid-bad-" + String(bad), conquest: true, coolTicks: bad });
      const wx = await waitMsg(x, "welcome");
      check(!!wx && wx.N === 1 && wx.mode === "conquest" && wx.coolTicks === undefined,
            "N26 coolTicks " + JSON.stringify(bad) + " -> пренебрегнат", JSON.stringify(wx));
      x.ws.close();
      await sleep(60);
    }

    /* ---- N3: чужд CID -> PRIVATE MAZE ---- */
    const tries = (room) => [
      ["join", { t: "join", room: room, nick: "BOB", id: B }],
      ["watch", { t: "join", room: room, nick: "BOB", id: B, watch: true }],
      ["resume", { t: "resume", room: room, seat: 0, id: B }],
      ["create", { t: "create", room: room, nick: "BOB", id: B }],
      ["create conquest", { t: "create", room: room, nick: "BOB", id: B, conquest: true }],
    ];
    const refusedAll = async (tag, room) => {
      for (const [k, hello] of tries(room)) {
        const c = await client();
        c.send(hello);
        const r = await waitMsg(c, "refused", 1500);
        check(isRef(r, "refused.private") && !got(c, "welcome") && !got(c, "C"),
              tag + " чужд " + k + " -> {t:refused, key:refused.private}", JSON.stringify(c.msgs));
        c.ws.close();
      }
    };
    await refusedAll("N31", "CQA");
    check(!!(await waitMsg(a, "welcome")) && a.ws.readyState === 1 && !got(a, "roomGone"),
          "N32 създателят си играе необезпокояван");

    /* ---- N4: победа -> owner; resume от същия CID ---- */
    // малко вход от създателя, за да има поток за bundle-а при resume
    a.send({ t: "I", tick: 0, codes: new Array(24).fill(0), src: 0 });
    await sleep(80);
    /* CQA е стая на старото ядро (тя носи coolTicks за N23/N25/N45/N46) —
       в нея релето вече НЕ приема победа: onOutcome иска r.rules (net §6.5,
       Task 8; {t:"conquered"} го няма — net-server.js, „named contract
       change"). Затова същият създател печели в своя стая на новото ядро
       CQW, по сегашния начин: старт, вход до тик 9, O на тик 5. */
    const aw = await client();
    aw.send(Object.assign({ t: "create", room: "CQW", nick: "ALICE", id: A, conquest: true,
                            worldOpts: { mode: "conquest" } }, RULED));
    aw.send({ t: "start" });
    const wW = await waitMsg(aw, "welcome");
    check(!!wW && wW.role === 0 && wW.N === 1 && !wW.owned,
          "N40 създателят отваря стая на новото ядро (CQW): седалка 0, N===1, не е завладяна",
          JSON.stringify(wW || aw.msgs));
    commit(aw, 10);
    await sleep(80);
    winO(aw, 5, 456789);
    const ackW = await waitMsg(aw, "owned", 3000);
    const d = await debug("CQW");
    const dr = (d.стаи || [])[0] || {};
    const tagA = require("crypto").createHash("sha256").update(A).digest("hex").slice(0, 8);
    check(!!ackW && ackW.tick === 5 && dr.owner === tagA && dr.ownedAt === 5 && dr.ownerSeat === 0,
          "N41 /debug показва собственик (8-hex етикет на CID), ownedAt = тик",
          JSON.stringify({ ack: ackW, owner: dr.owner, ownedAt: dr.ownedAt, ownerSeat: dr.ownerSeat,
                           kind: dr.kind, mode: dr.mode }));
    // CID-ът е удостоверението: огледът не бива да го издава никъде
    const rawAll = await (await fetch("http://127.0.0.1:" + PORT + "/debug?n=0")).text();
    const rawOne = await (await fetch("http://127.0.0.1:" + PORT + "/debug?room=CQW&n=0")).text();
    check(rawAll.indexOf(A) < 0 && rawOne.indexOf(A) < 0,
          "N41b /debug (всички стаи и само CQW) не съдържа CID-а на създателя",
          "len=" + rawAll.length + "/" + rawOne.length);
    // релето записва и отчета O (h на седалката), и решението CONQUERED (hash)
    const oLog = (dr.последниКадри || []).find((e) => e.t === "O" && e.r === "conquered");
    const cqLog = (dr.последниКадри || []).find((e) => e.t === "CONQUERED");
    check(!!oLog && oLog.h === 456789 && !!cqLog && cqLog.hash === 456789 && cqLog.tick === 5,
          "N41c хешът на победата (O.h) е записан като число (O и CONQUERED)",
          JSON.stringify({ oLog: oLog || null, cqLog: cqLog || null }));
    await refusedAll("N42 (след победата)", "CQW");
    L = await rooms();
    check(!L.some((r) => r.code === "CQW") && !L.some((r) => r.code === "CQA"),
          "N43 завладяната стая и пак я няма в /rooms");
    /* победа (O conquered) от чужд CID в собствената му класическа стая не
       пипа нищо: стая на новото ядро (иначе O се пуска и без това), стартирана,
       с вход до тика — отпада само защото стаята не е conquest */
    const cl0 = await client();
    cl0.send(Object.assign({ t: "create", room: "CLS0", nick: "CARL", id: C, N: 1 }, RULED));
    cl0.send({ t: "start" });
    await waitMsg(cl0, "welcome");
    commit(cl0, 10);
    await sleep(80);
    winO(cl0, 5, 1);
    await sleep(400);
    const dc = ((await debug("CLS0")).стаи || [])[0] || {};
    check(!!dc.rules && dc.owner === undefined && !got(cl0, "owned") &&
          !(dc.последниКадри || []).some((e) => e.t === "CONQUERED"),
          "N44 победа в класическа стая не прави собственик",
          JSON.stringify({ rules: dc.rules, owner: dc.owner, msgs: cl0.msgs.map((m) => m.t) }));
    cl0.send({ t: "leave" });
    cl0.ws.close();
    await sleep(100);
    const cl = await client();
    cl.send({ t: "create", room: "CLS1", nick: "CARL", id: C });
    await waitMsg(cl, "welcome");
    // conquest create по кода на ЖИВА класическа стая -> CODE TAKEN, стаята
    // е непокътната (без чужда мълчаща седалка, същите N и бройка)
    const before = ((await rooms()).find((r) => r.code === "CLS1")) || null;
    const dbgBefore = ((await debug("CLS1")).стаи || [])[0] || {};
    const cx = await client();
    cx.send({ t: "create", room: "CLS1", nick: "DORA", id: "cid-dora-0007", conquest: true });
    const rx = await waitMsg(cx, "refused", 1500);
    check(isRef(rx, "refused.codeTaken") && !got(cx, "welcome") && !got(cx, "C"),
          "N47 conquest create по зает класически код -> {t:refused, key:refused.codeTaken}",
          JSON.stringify(cx.msgs));
    await sleep(120);
    const after = ((await rooms()).find((r) => r.code === "CLS1")) || null;
    const dbgAfter = ((await debug("CLS1")).стаи || [])[0] || {};
    check(!!before && !!after && before.N === after.N && before.players === after.players &&
          after.players === 1 && after.N === 2 &&
          (dbgAfter.играчи || []).length === (dbgBefore.играчи || []).length &&
          dbgAfter.seed === dbgBefore.seed && dbgAfter.mode === undefined,
          "N48 класическата стая е непокътната: същите N, места, seed, без mode",
          JSON.stringify({ before, after, pl: (dbgAfter.играчи || []).length }));
    // създателят: F5-подобно прекъсване и resume по същия CID
    a.ws.close();
    await sleep(250);
    const a2 = await client();
    a2.send({ t: "resume", room: "CQA", seat: 0, id: A });
    const cb = await waitMsg(a2, "C", 3000);
    check(!!cb && !cb.refused && cb.seat === 0 && cb.mode === "conquest" && cb.coolTicks === 40 &&
          !got(a2, "refused"),
          "N45 resume на създателя (същия CID) работи, bundle-ът носи mode + coolTicks",
          JSON.stringify(cb ? { seat: cb.seat, mode: cb.mode, coolTicks: cb.coolTicks,
                                refused: cb.refused, T0: cb.T0, C: cb.C } : a2.msgs));
    if (cb && cb.snap) {
      let ok = false, why = "";
      try {
        const w = Core.createWorld({ seed: cb.seed, nHeroes: cb.N, mode: cb.mode, coolTicks: cb.coolTicks });
        if (cb.T0 > 0) w.restore(cb.snap);
        ok = w.mode === "conquest" && w.cq && w.cq.coolTicks === 40 && w.mazeId() === cb.mapId;
      } catch (e) { why = e.message; }
      check(ok, "N46 bundle-ът се възстановява в conquest свят", why);
    }
    // създателят по кода на собствената си ЖИВА стая: нова не се прави отгоре
    const a3 = await client();
    a3.send({ t: "create", room: "CQA", id: A, conquest: true });
    const r3 = await waitMsg(a3, "refused", 1500);
    check(isRef(r3, "refused.codeTaken") && !got(a3, "C") && !got(a3, "welcome") &&
          !got(a2, "roomGone"),
          "N49 повторен conquest create на създателя по живия му код -> refused.codeTaken, стаята живее",
          JSON.stringify(a3.msgs));

    /* ---- N5: обикновен create — непроменен ---- */
    const n5 = await client();
    n5.send({ t: "create", room: "PLAIN", nick: "DAN", id: "cid-dan-0005" });
    await sleep(150);
    L = await rooms();
    const e5 = L.find((r) => r.code === "PLAIN");
    check(!!e5 && e5.N >= 2 && e5.players === 1, "N51 обикновената стая е в /rooms, N>=2",
          JSON.stringify(e5 || null));
    const j5 = await client();
    j5.send({ t: "join", room: "PLAIN", nick: "EVE", id: "cid-eve-0006" });
    const w5 = await waitMsg(j5, "welcome");
    check(!!w5 && w5.mode === undefined && w5.coolTicks === undefined && !got(j5, "refused"),
          "N52 чужд join в обикновена стая: welcome без mode/coolTicks (класика)",
          JSON.stringify(w5));

    /* ---- N6: страницата отказва чужд режим ---- */
    {
      const P = pageSandbox();
      P.run("NET = { ws:null, ls:null, dead:false, ownH:new Map(), wire:[], seat:-1 };");
      P.ctx.__w = wA;     // стаята играе conquest, страницата е класическа
      P.run("netInit(__w);");
      const msg = P.run("world.msg");
      check(P.run("NET.dead") === true &&
            msg === 'DIFFERENT RULES: room plays "conquest", you have "classic"',
            "N61 класическа страница в conquest стая -> банер DIFFERENT RULES", msg);
      const Q = pageSandbox();
      Q.run("NET = { ws:null, ls:null, dead:false, ownH:new Map(), wire:[], seat:-1, mode:'conquest' };");
      Q.ctx.__w = w5;     // обикновена стая, страницата иска conquest
      Q.run("netInit(__w);");
      check(Q.run("world.msg") === 'DIFFERENT RULES: room plays "classic", you have "conquest"',
            "N62 conquest страница в класическа стая -> банер DIFFERENT RULES", Q.run("world.msg"));
      check(typeof P.run("typeof netConquestInfo === 'function' ? netConquestInfo : null") === "function",
            "N63 страницата излага netConquestInfo() за Task 6");
    }

    /* ---- N7 (final review I1): собствеността живее по CID, не по стая ---- */
    const mazeCode = (cid) => "MAZE-" + Core.fnv1a(cid).toString(16).padStart(8, "0").toUpperCase();
    {
      const O = "cid-owner-0011", OC = mazeCode(O);
      const homeOf = async () => got(await ask({ t: "home", id: O }, "home"), "home");
      const h0 = await homeOf();
      check(!!h0 && !h0.owned, "N70 преди победа {t:home} не казва owned", JSON.stringify(h0));
      const o1 = await client();
      o1.send(Object.assign({ t: "create", room: OC, id: O, conquest: true,
                              worldOpts: { mode: "conquest" } }, RULED));
      o1.send({ t: "start" });
      const w1 = await waitMsg(o1, "welcome");
      check(!!w1 && !w1.owned && w1.seed === h0.seed, "N70b първо отваряне: не е завладян",
            JSON.stringify(w1));
      commit(o1, 10);
      await sleep(80);
      winO(o1, 7, 4242);
      const ack = await waitMsg(o1, "owned", 3000);
      check(!!ack && ack.tick === 7, "N71 релето потвърждава победата (O conquered) с {t:owned}",
            JSON.stringify(o1.msgs.map((m) => m.t)));
      /* (а) играчът напуска: leave + затваряне -> живата стая я няма.
         БЕЛЕЖКА (променен факт, по замисъл): преди стаята се изтриваше
         изцяло. Commit 4b3dbc7 (net-server.js restRoom/reviveOwned, „Siege
         Task 18 (spec §7.2): a conquered maze is never wiped when empty")
         — празната стая на завладян лабиринт се изтрива и веднага заспива
         наново, построена от записа си. Затова проверяваме: няма жива стая
         (тя спи, без нито един жив играч), а не „няма запис в /debug“. */
      o1.send({ t: "leave" });
      await sleep(200);
      const dl = (await debug(OC)).стаи || [];
      const gone = dl.length === 0 ||
        (dl.length === 1 && dl[0].sleeping === true && !(dl[0].играчи || []).some((p) => p.готов));
      const h1b = await homeOf();
      check(gone && !!h1b && h1b.owned === true && h1b.seed === h0.seed,
            "N72 живата стая я няма (спи на записа си), но {t:home} на същия CID казва owned (същото семе)",
            JSON.stringify({ rooms: dl.map((x) => ({ sleeping: x.sleeping, играчи: x.играчи })), home: h1b }));
      // (б) MY MAZE отново: нова стая, но завладяна — не опит 1 без собственик
      const o2 = await client();
      o2.send(Object.assign({ t: "create", room: OC, id: O, conquest: true,
                              worldOpts: { mode: "conquest" } }, RULED));
      o2.send({ t: "start" });
      const w2 = await waitMsg(o2, "welcome");
      const d2 = ((await debug(OC)).стаи || [])[0] || {};
      const tagO = require("crypto").createHash("sha256").update(O).digest("hex").slice(0, 8);
      check(!!w2 && w2.owned === true && w2.seed === h0.seed && d2.owner === tagO &&
            d2.ownedAt === 7,
            "N73 MY MAZE отново (след leave): welcome.owned, /debug owner + ownedAt",
            JSON.stringify({ w2, owner: d2.owner, ownedAt: d2.ownedAt }));
      // (в) прекъсване без leave, после MY MAZE по мъртвия код (resume-прозорец)
      o2.ws.close();
      await sleep(200);
      const o3 = await client();
      o3.send(Object.assign({ t: "create", room: OC, id: O, conquest: true,
                              worldOpts: { mode: "conquest" } }, RULED));
      o3.send({ t: "start" });
      const w3 = await waitMsg(o3, "welcome");
      check(!!w3 && w3.owned === true && !got(o3, "refused"),
            "N74 след прекъсване MY MAZE отново -> пак owned", JSON.stringify(o3.msgs));
      // повторна победа в притежаван лабиринт: пак потвърждение, собственикът не се сменя
      o3.msgs = o3.msgs.filter((m) => m.t !== "owned");
      commit(o3, 10);
      await sleep(80);
      winO(o3, 8, 1);
      const ack3 = await waitMsg(o3, "owned", 3000);
      const d3 = ((await debug(OC)).стаи || [])[0] || {};
      check(!!ack3 && ack3.tick === 7 && d3.ownedAt === 7 && d3.owner === tagO,
            "N75 повторна победа: ack, ownedAt остава първият",
            JSON.stringify({ ack3, ownedAt: d3.ownedAt, owner: d3.owner, msgs: o3.msgs.map((m) => m.t) }));
      o3.ws.close();
      await sleep(60);
    }
    /* ---- N8 (I1): MY MAZE не убива класическа стая на същия CID, и обратно ---- */
    {
      const H = "cid-host-0012";
      const host = await client();
      host.send({ t: "create", room: "HOSTR", nick: "HOST", id: H, N: 4 });
      host.send({ t: "start" });
      await waitMsg(host, "welcome");
      const fr = await client();
      fr.send({ t: "join", room: "HOSTR", nick: "FRIEND", id: "cid-friend-0013" });
      await waitMsg(fr, "C", 2000);
      const hc = await client();
      hc.send({ t: "create", room: mazeCode(H), id: H, conquest: true });
      hc.send({ t: "start" });
      const wh = await waitMsg(hc, "welcome");
      await sleep(150);
      const L8 = await rooms();
      check(!!wh && wh.mode === "conquest" && !got(fr, "roomGone") && !got(host, "roomGone") &&
            L8.some((r) => r.code === "HOSTR"),
            "N81 MY MAZE на хоста не закрива класическата му стая с приятел",
            JSON.stringify({ fr: fr.msgs.map((m) => m.t), host: host.msgs.map((m) => m.t) }));
      const h2c = await client();
      h2c.send({ t: "create", room: "HOSTR2", nick: "HOST", id: H, N: 4 });
      await waitMsg(h2c, "welcome", 1500);
      await sleep(150);
      check(!got(hc, "roomGone") && hc.ws.readyState === 1,
            "N82 нова класическа стая на същия CID не закрива MY MAZE",
            JSON.stringify(hc.msgs.map((m) => m.t)));
      for (const c of [host, fr, hc, h2c]) c.ws.close();
      await sleep(60);
    }
    /* ---- N9 (minor 1): coolTicks се затяга на релето ---- */
    for (const [i, [give, want]] of [[1e15, 6000], [1, 20], [600, 600]].entries()) {
      const x = await client();
      const cid = "cid-cool-" + i;
      x.send({ t: "create", room: mazeCode(cid), id: cid, conquest: true, coolTicks: give });
      const wx = await waitMsg(x, "welcome");
      check(!!wx && wx.coolTicks === want, "N91 coolTicks " + give + " -> " + want,
            JSON.stringify(wx));
      x.ws.close();
      await sleep(60);
    }
    /* ---- N10 (minor 2): чужд не може да заеме MAZE-код; /debug без семе ---- */
    {
      const V = "cid-victim-0014", VC = mazeCode(V);
      const v1 = await client();
      v1.send({ t: "create", room: VC, id: V, conquest: true });
      v1.send({ t: "start" });
      await waitMsg(v1, "welcome");
      const dv = ((await debug(VC)).стаи || [])[0] || {};
      check(dv.kind === "conquest" && dv.seed === undefined,
            "N101 /debug не показва семето на частната стая", JSON.stringify({ seed: dv.seed }));
      v1.send({ t: "leave" });
      await sleep(200);
      for (const [k, hello] of [
        ["create conquest", { t: "create", room: VC, id: "cid-squat-0015", conquest: true }],
        ["create", { t: "create", room: VC, nick: "SQ", id: "cid-squat-0015" }],
        ["join", { t: "join", room: VC, nick: "SQ", id: "cid-squat-0015" }]]) {
        const s = await client();
        s.send(hello);
        const r = await waitMsg(s, "refused", 1500);
        check(isRef(r, "refused.private") && !got(s, "welcome"),
              "N102 чужд " + k + " по освободен MAZE-код -> refused.private", JSON.stringify(s.msgs));
        s.ws.close();
      }
      const v2 = await client();
      v2.send({ t: "create", room: VC, id: V, conquest: true });
      v2.send({ t: "start" });
      check(!!(await waitMsg(v2, "welcome")) && !got(v2, "refused"),
            "N103 собственикът си отваря кода отново", JSON.stringify(v2.msgs));
      v2.ws.close();
    }
  } catch (e) {
    check(false, "изключение в теста", e && e.stack);
    console.log("--- реле (последни редове) ---\n" + rlog.split("\n").slice(-25).join("\n"));
  } finally {
    killRelay();
  }
  console.log(fails === 0
    ? "PASS:test-conquest-net — частната стая, семето и режимът по жицата са верни"
    : "FAIL:test-conquest-net " + fails + " проверки не минаха");
  process.exit(fails ? 1 : 0);
})();
