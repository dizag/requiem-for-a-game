"use strict";
/* pac-net.js — МРЕЖА (lockstep през WebSocket релей): транспортът и
   помпите на КЛИЕНТА. Сервърната половина е в net-server.js.
   Един прозорец = един играч. Хостът пуска: node net-server.js (собствен
   релей на 8766); гостът отваря http://<IP-on-hosta>:8766. Няма лоби-
   сървър в облака — само директен IP. Input delay 3 тика (150 ms);
   INPUT batch-ите покриват [T..T+2] (3 копия на tick — TCP не губи, но
   при лош wifi е безплатна застраховка). Липсващ вход = общ стал, не
   разминаване; tickHash на 5 тика = аларма за десинхрон. */
const LS = (typeof NetLS !== "undefined") ? NetLS : null;
let NET = null;                        // {ws, ls, dead, gone, ownH, send}
/* Самоличност per-tab, САМО в паметта (без диск): споделеният localStorage
   беше капан — два таба на един машинен профил си презаписваха ключа и
   връщащият играч сочеше чужда седалка (3 Nov 2026). Затова нулев диск:
   никъде в кода няма localStorage/sessionStorage. Пълно презареждане =
   нова сесия; само прекъсната връзка без reload пази самоличността. */
var CID = (typeof crypto !== "undefined" && crypto.randomUUID)
  ? crypto.randomUUID()
  : ("c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
let HERO = 0;                          // моят герой (за камерата/HUD)

const WIRE_MAX = 300;                  // броещи се кадри в optel-а на страницата
// -> true only when the message really went to the socket (open, no drop)
function netSend(m){
  if (!NET || !NET.ws || NET.ws.readyState !== 1) return false;
  const w = NET.wire;
  if (w.length >= WIRE_MAX) w.splice(0, 60);
  const n = w.length;
  if (NET.drop) { w.push({ d: "tx-", t: m.t, tk: m.tick, src: m.src, n: n });
                  NET.dropN++; return false; }
  w.push({ d: "tx", t: m.t, tk: m.tick, src: m.src, n: n });
  NET.ws.send(JSON.stringify(m));
  return true;
}
function netStatus(s){ const e = el("netstat"); if (e) e.textContent = s; }

/* ЧОВЕШКИ СТАРТ (8 ное 2026): натиснатото копче или клавиш по време на
   готовност не е нищожно действие — пращаме now:1 и мазето тръгва веднага,
   без да чака прозореца. От 9 ное 2026 прозорец по подразбиране няма —
   страницата поиска старт още при отварянето. Клавишът остава за случая,
   в който някой е вдигнал PAC_LOBBY. */
function netStartNow(){
  if (!NET || NET.dead || NET.watch || NET.ls) return;
  if (NET.jumpSent) return;
  if (!NET.ws || NET.ws.readyState !== 1) return;
  if (!world || world.state !== "ready") return;
  NET.jumpSent = true;
  netStatus("STARTING NOW · waiting for the maze from the server…");
  try { NET.ws.send(JSON.stringify({ t: "start", now: 1 })); } catch (e) {}
}

/* Conquest: after a failed attempt the core resets itself to "ready" at
   cq.coolUntil and the stream stops (runNet steps only play/cool, so no
   tick is spent while the world waits). The start key starts the next
   attempt LOCALLY, at the same tick — nothing goes on the wire. Every
   replay of the stream (relay bundle, watcher, resume below) does the same
   via NetCatchup.cqAutoStart (net-catchup.js — the ONE definition, shared
   with the relay): a conquest world found in "ready" is started before the
   next frame. Ticks do not advance in "ready", so the wait's length never
   enters the stream and all replays agree. Classic: w.cq is null, no-op. */
/* Conquest won: the creator's page (a seat, never a watcher) tells the
   relay ONCE — {t:"conquered", tick, hash}; the relay sets the owner.
   Called after every live step (runNet) AND after the resume replay: a
   drop just before the win can put the winning tick inside the resume
   bundle's tail, which runNet never steps.
   NET.cqSent is set only when the message really left (netSend -> true);
   the relay answers {t:"owned"} (NET.cqAck). A resume without that answer
   clears cqSent, so a win lost in a dying socket is sent again — the
   resume also runs in "win" now (ws.onclose live()). The relay takes a
   repeat as a no-op. */
function cqMaybeSendConquered(){
  if (!NET || !world || NET.watch || NET.cqSent) return;
  if (!(world.state === "win" && world.conquered)) return;
  if (!(NET.seat >= 0 && NET.ls && NET.ls.me === NET.seat)) return;
  if (netSend({ t: "conquered", tick: world.tick, hash: world.tickHash() }))
    NET.cqSent = true;
}
function netStartAttempt(){
  if (!NET || NET.dead || NET.watch || !NET.ls) return false;
  if (!world || !world.cq || world.state !== "ready") return false;
  world.start(); acc = 0;
  netStatus("ATTEMPT " + world.cq.attempt + " · go");
  return true;
}

/* OWNERSHIP in this tab's memory (spec §3.6 — nothing on disk): the relay
   said this tab's home maze is conquered ({t:"home",owned}, welcome.owned
   or {t:"owned"}). The relay keeps the truth per CID; this is the tab's
   copy so the menu can say so while no net is open. Read via
   netConquestInfo().owned. */
let CQ_OWNED = false;

/* Is there a live net (a socket this tab still plays or watches on)? */
function netLive(){ return !!NET && !NET.dead; }

/* Forget a room code in the URL: a reload must not auto-join a room this
   tab has left or was refused from (final review I2). */
function netForgetRoomUrl(){
  try {
    if (typeof location === "undefined" || typeof history === "undefined" ||
        !location.search) return;
    const q = new URLSearchParams(location.search);
    if (!q.has("room") && !q.has("seat")) return;
    q.delete("room"); q.delete("seat");
    const s = q.toString();
    history.replaceState(null, "", location.pathname + (s ? "?" + s : ""));
  } catch (e){}
}

/* Leave the old socket for good, then call then(). A NET marked dead does
   nothing on close (no resume), and the relay must have seen the close
   before a create on the same code arrives (or it answers CODE TAKEN) —
   hence the wait for the close event (at most 1.5 s). */
function netClose(then){
  const old = NET;
  if (!old || !old.ws || old.ws.readyState > 1){ if (old) old.dead = true; then(); return; }
  old.dead = true;
  let done = false;
  const go = () => { if (done) return; done = true; then(); };
  try { old.ws.addEventListener("close", go); } catch (e){}
  if (typeof setTimeout === "function") setTimeout(go, 1500);
  try { old.ws.close(); } catch (e){ go(); }
}

/* THE ONE WAY the menu moves this tab to another room (classic join/watch/
   create or MY MAZE), in place — no reload, so the click is not lost and
   no stale ?room= is re-joined (final review I2/I3). Drops the old net,
   resets this tab's hero and the death timer, forgets the room in the
   URL, and starts the new net. */
function netRestart(code, opts){
  netClose(() => {
    NET = null; HERO = 0;
    if (typeof DEATH_AT !== "undefined"){ DEATH_AT = 0; DEATH_TXT = null; }
    netForgetRoomUrl();
    netStart(code, null, opts);
  });
}

/* MY MAZE: open this tab's private maze (create, conquest). Already
   playing in it = nothing to do (-> false). */
function netOpenMyMaze(code, coolTicks){
  if (netLive() && NET.mode === "conquest") return false;
  netRestart(code, { create: true, conquest: true,
                     ...(coolTicks ? { coolTicks: coolTicks } : {}) });
  return true;
}

function netDead(msg){
  if (!NET || NET.dead) return;
  NET.dead = true;
  world.msg = msg;                       // централният банер го показва
  netStatus(msg);
  // Мъртва/изгубена връзка насред игра или веднага след нея: модалът със
  // списъка — СОЛО там = чист реейл, нов опит = друга стая без презареждане.
  if (typeof document !== "undefined" && el("menu") &&
      typeof location !== "undefined" && location.protocol !== "file:")
    openMenu();
}

/* НИКЪТ: САМО в паметта (без localStorage — правилото: нулев диск, zero
   disk). Пътува с join/create само за показване; автентикация няма. */
let NICK = "";
function myNick(){ return (NICK || "").trim().slice(0, 20); }
function netStart(code, url, opts){
  opts = opts || {};
  if (!LS){ netStatus("error: net-lockstep.js not loaded"); return; }
  if (typeof WebSocket === "undefined"){ netStatus("error: no WebSocket here"); return; }
  // Кодът на стаята носи и броя играчи: "ЛАБ@4" = четирима на една карта.
  // Без "@" остава двама. Броя задава първият, който влезе: той или напише
  // "@N" в полето, или пусне виртуалните клиенти с --n=.
  // Празно поле = общата площадка на този адрес: стига да знаеш IP-то.
  // "ЛАБ@4" = собствена маса на четирима. Таванът е 16 места — това е
  // транспортният таван на релето (PAC_N), НЕ препоръка: броят призраци
  // расте заедно с обявения брой герои, затова @N се избира за масата.
  let n = opts.create ? 4 : 2, room = String(code || "").trim().toUpperCase();
  if (!room) { room = "LAB"; }
  const at = room.indexOf("@");
  if (at > 0) {
    n = Math.max(2, Math.min(16, Math.round(+room.slice(at + 1) || (opts.create ? 4 : 2))));
    room = room.slice(0, at);
  } else if (opts.create) {
    n = 4;
  }
  const resumeSeat = opts.resumeSeat;
  NET = { ws: null, ls: null, dead: false, gone: false, ownH: new Map(),
          stalled: false, forceH: false, waiting: false, waitSince: 0,
          hiddenAt: 0, wire: [], drop: false, dropN: 0, room: room,
          rc: 0, seat: -1,
          // Фаза A: правилата, които ТОЗИ таб иска (спец §3.7), и какво
          // релето е казало за завладяването — четат се през netConquestInfo().
          mode: opts.conquest ? "conquest" : "classic",
          home: null, refused: "" };
  const ws = new WebSocket(url || "ws://" + location.host + "/room");
  NET.ws = ws;
  // This socket belongs to THIS net only: after netRestart a late message
  // or close of the old socket must not touch the new NET.
  const me = NET;
  ws.onopen = () => {
    if (resumeSeat != null){
      // P2 resume: първото съобщение е {t:"resume"} вместо join. Без
      // 3-секундния авто-старт (рундът си тече) и без чакане на още
      // играчи — релето връща седалката с bundle или отказ.
      netStatus("returning to seat " + resumeSeat + " · room " + room + "…");
      ws.send(JSON.stringify({ t: "resume", room: room, seat: resumeSeat,
                             id: CID }));
      return;
    }
    netStatus(opts.create
      ? "YOUR MAZE (" + room + ", " + n + " seats) — starts at once; "
        + "you play alone, others can join at any time"
      : "entering room " + room + " (" + n + " per map)…");
    // Завладяване: първо началното семе на таба (за Task 6 — показване),
    // после create с conquest; релето само слага семето на стаята.
    if (opts.conquest)
      ws.send(JSON.stringify({ t: "home", id: CID }));
    ws.send(JSON.stringify({ t: opts.create ? "create" : "join",
                             room: room, N: n, nick: myNick() || myId(),
                             id: CID,
                             ...(opts.watch ? { watch: true } : {}),
                             ...(opts.conquest && opts.create ? { conquest: true } : {}),
                             ...(opts.conquest && opts.coolTicks
                                 ? { coolTicks: opts.coolTicks } : {}),
                             ...(MAPDECL ? { map: MAPDECL } : {}) }));
    /* Веднага подир join-а, не след 3 s (от 9 ное 2026): масата НЕ чака
       непознати. Който закъснее, поема седалка насред рунда — затова тук
       няма какво да се изчаква, а старото чакане беше екран без игра.
       Релето решава дали да бави: PAC_LOBBY>0 възстановява прозореца. */
    try { ws.send(JSON.stringify({ t: "start" })); } catch (e) {}
  };
  ws.onmessage = e => {
    if (NET !== me) return;
    let m; try { m = JSON.parse(e.data); } catch (err){ return; }
    if (NET) { if (NET.wire.length >= WIRE_MAX) NET.wire.splice(0, 60);
               NET.wire.push({ d: "rx", t: m.t, tk: m.tick, src: m.src,
                               n: NET.wire.length }); }
    if (m.t === "welcome"){ if (m.owned) CQ_OWNED = true; return netInit(m); }
    if (m.t === "home"){ if (NET) NET.home = m.seed >>> 0;
                         if (m.owned) CQ_OWNED = true; return; }
    if (m.t === "owned"){ if (NET) NET.cqAck = true; CQ_OWNED = true; return; }
    if (m.t === "refused"){
      if (NET) NET.refused = String(m.why || "");
      netForgetRoomUrl();          // a refused code in the URL = a reload trap
      netDead("ENTRY REFUSED: " + (m.why || "") +
              " — pick another room or open your own maze");
      return;
    }
    if (m.t === "nick"){ netStatus("NAME \"" + m.taken + "\" IS TAKEN HERE — you play as \"" +
                  m.use + "\" (change it in the menu)"); return; }
    if (m.t === "roomGone"){ netDead("ROOM CLOSED (its owner opened a new one) — " +
                  "R or pick another room"); return; }
    if (m.t === "full"){ netDead("ROOM FULL OR THE ROUND RUNS WITH NO FREE SEATS — " +
                  "pick another room or open your own maze"); return; }
    if (m.t === "C"){
      if (m.refused){ netDead("ENTRY REFUSED: " + m.refused +
                  " — pick another room or open your own maze"); return; }
      if (netRulesDiffer(m)) return;   // режимът пътува със стаята (§3.7)
      /* P2 resume: C с маркер `seat` = завърнах се на СВОЯТА седалка.
         Светът идва от snapshot + реплей на опашката, lock-ът влиза ОТ
         СРЕДАТА на потока (resumeAt), HERO = моята седалка — клавишите
         работят веднага. Десинхронът се хваща по-нататък по H-хешовете
         (банер, не тиха фалшива игра). */
      if (m.seat !== undefined){
        try {
          newWorld(m.seed >>> 0, m.N, netRoomRules(m));
          // resume не минава през netInit — проверката за карта е тук,
          // ПРЕДИ restore: позициите от чужд лабиринт кацат в стени.
          if (m.mapId && world.mazeId() !== m.mapId){
            netDead("BROKEN RESUME: different map (room " + m.mapId +
                    " ≠ yours " + world.mazeId() + ") — use a shared link");
            return;
          }
          world.restore(m.snap);
          // Референдните хешове на бандела = реплеят на релето над СЪЩИЯ
          // поток. Сравнение само на еднакви тикове; разлика = стоп, не
          // тиха игра в отровен свят (преди тук нямаше нито една проверка).
          const refR = new Map((m.hs || []).map(r => [r[0], r]));
          /* ВРЕМЕВА ЛИНИЯ НА СЦЕНАТА [седалка, тик, жив?]. Единичното
             „мястото е свободно от тик N" описва само ПОСЛЕДНАТА вакантност:
             при стол, поет повторно след напуснал, то възкресява героя от
             тик 0 и репликата гледа фалшив свят — 178 от 420 тика се
             различават в _v9-work/probe-scope.js. Линията идва от стаята и е СЪЩАТА,
             по която е строен еталонът в hs — затова проверката долу най-
             сетне сравнява два еднакви свята, а не две еднакви грешки. */
          const tlR = new Map();
          for (const e of (m.tl || [])){
            let a = tlR.get(e[1]);
            if (!a) tlR.set(e[1], (a = []));
            a.push(e);
          }
          for (let t = m.T0; t < m.C; t++){
            const f = new Array(m.N).fill(0);
            for (let s = 0; s < m.N; s++){
              const row = (m.tail || [])[s] || [];
              const v = row[t - m.T0];
              if (v) f[s] = v | 0;
            }
            // герой на освободена седалка слиза точно на обявения тик —
            // същото правило, което помпата прилага надолу по веригата
            const evs = tlR.size ? tlR.get(t) : null;
            NetCatchup.cqAutoStart(world);  // conquest: next attempt (see above)
            // net §6.7: the line's kind (in/back on the scene, out/away
            // off it); an old line's 1/0 reads the same
            if (evs) for (const e of evs){ const hh = world.heroes[e[0]];
                              if (hh){ hh.alive = e[2] === 1 || e[2] === "in" || e[2] === "back";
                                       hh.moving = false; } }
            else for (const pr of (m.out || []))
              if (pr[1] === t){ const hh = world.heroes[pr[0]];
                                if (hh){ hh.alive = false; hh.moving = false; } }
            world.stepTick(f);
            if (refR.has(t) && refR.get(t)[1] !== world.tickHash()){
              netDead("BROKEN RESUME: stream difference @" + t +
                      " — pick another room");
              return;
            }
          }
          const R = (m.resumeAt != null) ? m.resumeAt : m.C;
          NET.ls = LS.createLock({ me: m.seat, N: m.N, send: netSend,
                                   startTick: m.C });
          for (const pr of (m.out || [])){
            if (pr[0] === m.seat) continue; // сидалката ми е ЖИВА от R
            NET.ls.out.set(pr[0], pr[1]);
            NET.ls.retiring.set(pr[0], pr[1]);
            // Тройката [seat, from, to] обявява затворена дупка: героят се
            // връща на `to` и оттам насетне входът се чака. Без края
            // таблицето чака вход от седалка, отдавна заета отново, а без
            // reviveAt героят остава махнат завинаги. BACK-ът за това
            // обявяване е изпратен веднъж при поемането и не се повтаря.
            if (pr.length > 2 && pr[2] != null){
              NET.ls.outTo.set(pr[0], pr[2]);
              if (pr[2] > m.C) NET.ls.reviveAt.set(pr[0], pr[2]);
            } else {
              // Двойка = отворена дупка: тя отменя предишен край (типично
              // при повторно поет стол) — все едно жив V обяви наново
              // отворена дупка, каквото vacant() вече прави по другия път.
              NET.ls.outTo.delete(pr[0]);
              NET.ls.reviveAt.delete(pr[0]);
            }
          }
          if (R > m.C) NET.ls.reviveAt.set(m.seat, R);
          // Нов поемател без поток: тикът идва с BACK; до тогава мястото
          // ми е дупка и кодът ми е 0 (net-lockstep.js frame/commitOwn).
          else if (m.backPending) NET.ls.reviveAt.set(m.seat, Infinity);
          NET.ls.resumeAt(m.C);
          HERO = m.seat; NET.seat = m.seat;
          if (!NET.cqAck) NET.cqSent = false;  // unconfirmed win: send it again
          cqMaybeSendConquered();   // the win may sit inside the replayed tail
          try { closeMenu(); } catch (e) {}
          netStatus("BACK · seat " + m.seat +
                    " · caught up to tick " + m.C);
        } catch (err){ netDead("BROKEN RESUME: " + err.message +
                               " — pick another room"); }
        return;
      }
      // late-join v1 (P3-lite): bundle-ът от архива става наблюдаване без
      // седалка. Святът се възстановява от snapshot, каскадата от опашката
      // минава наведнъж, после помпата продължава на живо. HERO=-1 и
      // празен press = само слушам; desync при догонване = банер, не тишина.
      try {
        newWorld(m.seed >>> 0, m.N, netRoomRules(m));
        const watch = window.NetCatchup.createWatcher({
          PacCore: CORE, world: world, seed: m.seed >>> 0, N: m.N,
          mapId: m.mapId, mode: m.mode, coolTicks: m.coolTicks,
          T0: m.T0, C: m.C, snap: m.snap, tail: m.tail, out: m.out,
          tl: m.tl, hs: m.hs, cap: 3000 });
        if (!watch.desync) watch.stepReady(3000);
        if (watch.desync){ netDead("DESYNC while catching up · " + watch.desync +
                                   " — pick another room"); return; }
        NET.ls = watch; NET.watch = true; HERO = -1;
        netStatus("WATCHER · caught up " + watch.steps +
                  " ticks · listening to the live stream");
      } catch (err){ netDead("CATCH-UP BROKEN: " + err.message +
                             " — pick another room"); }
      return;
    }
    if (m.t === "V" || m.t === "peer"){
      // Първо ПРАВИЛОТО, после бележката. От обявения тик свободното място
      // дава 0 по правило, а не на сляпо — и затова светът не спира.
      if (NET && NET.ls && m.t === "V"){
        NET.ls.onMsg(m);
        netStatus("seat " + m.seat + " is free from tick " + m.from +
                  " — continuing without it");
      }
      return;
    }
    if (NET && NET.ls){
      NET.ls.onMsg(m);
      if (m.t === "H" && NET.ownH.has(m.tick) && NET.ownH.get(m.tick) !== m.h)
        netDead("DESYNC @tick " + m.tick + " — R for a new game");
    }
  };
  ws.onerror = () => netStatus("connection to " + (url || "host") + " refused");
  // Затворен канал насред игра: ако страницата ОЩЕ Е ТАЗИ СЪЩАТ и знае
  // седалката си (памет, не диск), тя опитва до 2-ра связка и resume по
  // id. Презаредена страница не знае нищо и не Resume-ва — тя е нов
  // посетител. Няма връзка = банер, не тишина.
  ws.onclose = () => {
    if (!NET || NET !== me || NET.dead) return;
    // conquest: the room lives on through cool, the wait in "ready" between
    // attempts and the win (final review I1, minor 6) — resume there too
    const live = () => world.state === "play" ||
                       (world.cq && (world.state === "cool" ||
                                     world.state === "ready" || world.state === "win"));
    if (!NET.watch && NET.seat >= 0 && live() && NET.rc < 2){
      NET.rc++;
      netStatus("connection dropped — attempt " + NET.rc +
                " to return to seat " + NET.seat + "…");
      setTimeout(() => {
        if (!NET || NET !== me || NET.dead || !live()) return;
        let w2 = null;
        try { w2 = new (typeof WebSocket !== "undefined" ? WebSocket :
                       (typeof window !== "undefined" && window.WebSocket))
                     (url || "ws://" + location.host + "/room"); }
        catch (e) { w2 = null; }
        if (!w2){ netDead("no connection — R for a new game"); return; }
        NET.ws = w2;
        w2.onopen = () => {
          if (NET && !NET.dead && NET.ws === w2){
            try { w2.send(JSON.stringify({ t: "resume", room: NET.room,
                                           seat: NET.seat, id: CID })); }
            catch (e) {}
          }
        };
        w2.onmessage = ws.onmessage;
        w2.onerror = ws.onerror;
        w2.onclose = ws.onclose;
      }, 600);
      return;
    }
    netDead("the connection closed — R for a new game");
  };
}

/* Правилата на стаята от welcome/bundle -> опциите на newWorld. Стаята е
   авторитетът: светът се строи по НЕЙНИЯ coolTicks, не по местния. */
function netRoomRules(m){
  return { mode: m.mode || undefined, coolTicks: m.coolTicks || undefined };
}
/* Режимът се сверява като картата: стая с други правила = отказ с банер,
   не игра в чужд свят. Липсващ mode по жицата = "classic". */
function netRulesDiffer(m){
  const room = m.mode || "classic", mine = (NET && NET.mode) || "classic";
  if (room === mine) return false;
  netDead("DIFFERENT RULES: room plays \"" + room + "\", you have \"" + mine + "\"");
  return true;
}
/* Единственият вход към завладяването за останалите модули (Task 6):
   какво иска табът и какво е казало релето. Копие — не NET вътрешности. */
function netConquestInfo(){
  if (!NET) return { mode: "classic", home: null, refused: "", seat: -1, owned: CQ_OWNED };
  return { mode: NET.mode || "classic", home: NET.home, refused: NET.refused || "",
           seat: NET.seat, owned: CQ_OWNED };
}

function netInit(m){
  if (MAZE_ERR){      // без карта НЕ играем на генератор: у всеки би бил различен свят
    netDead("MAP NOT LOADED: " + MAZE_ERR + " — play over http via a shared link");
    return;
  }
  // Сензор за карта (Етап 2): чакалнята свършва, ако картите не съвпадат.
  // Стрингът е RESOLVE-нат (файл/dims) и от двете страни — директно сравним.
  if (String(m.map || "") !== MAPDECL){
    netDead("DIFFERENT MAP: the room plays \"" + (m.map || "generator") +
            "\", you have \"" + (MAPDECL || "generator") +
            "\" — share one link (one link = one world)");
    return;
  }
  if (netRulesDiffer(m)) return;
  newWorld(m.seed >>> 0, m.N, netRoomRules(m));
  HERO = m.role;
  NET.ls = LS.createLock({ me: m.role, N: m.N, send: netSend });
  NET.ls.preload();                      // първите 3 тика = без завои
  world.start();
  NET.seat = m.role;   // за reconnect без reload (в паметта, не на диск)
  netStatus("PLAYING · role " + m.role + " of " + m.N + " · seed " + (m.seed >>> 0));
}

/* Мрежови помпи: времето НЕ се трупа, докато няма пълен frame — строг
   lockstep без разминаване. Сталът е ОБЩА ПАУЗА (План 4.3), не край: при
   липсващ вход спираме, искаме кода по NACK (net-lockstep.js) и продължаваме
   на нормална скорост, ако дойде — acc се нулира, затова няма превъртане.
   Чак след deadMs (10 s) без нищо → прекъсване. Скрият ли табa, помпите
   спират и пращаме 'p' keepalive: фоновият режим не е мрежова грешка. */
let noteAt = 0;
function waitNote(st, T){
  const n = Date.now();
  if (n - noteAt < 200) return;
  noteAt = n;
  netStatus((NET.ls && NET.ls.held ? "OPPONENT IS PAUSED "
                                   : "WAITING FOR THE OPPONENT ")
            + ((n - NET.waitSince) / 1000).toFixed(1) + "s · tick " + T);
}

// conquest "cool": ticks run (nothing moves) until the core resets itself
const netSteps = () => world.state === "play" ||
                       (world.cq && world.state === "cool");
function runNet(ms){
  if (!NET || NET.dead || !netSteps()) return;
  const ls = NET.ls;
  if (!ls) return;
  if (typeof document !== "undefined" && document.hidden){ acc = 0; return; }
  acc += ms;
  if (acc > 4 * TICK) acc = 4 * TICK;     // засечка != натрупано sim време
  let guard = 0;
  while (acc >= TICK && netSteps() && guard++ < 8){
    const T = world.tick;
    const st = ls.status(T);
    if (ls.desync)
      return netDead("DESYNC · watching stops — R for a new game");
    if (st === "ok"){
      if (NET.stalled){                    // подновяване след общия стал
        NET.stalled = false; NET.waiting = false; NET.forceH = true;
        netStatus("RESUMING · tick " + T);
      }
    } else {
      if (st.indexOf("dead") === 0)
        netDead("CONNECTION LOST · " + st.slice(5) + " — R for a new game");
      else {
        NET.stalled = true;
        if (!NET.waiting){ NET.waiting = true; NET.waitSince = Date.now(); }
        waitNote(st, T);
      }
      acc = 0;
      break;
    }
    acc -= TICK;
    const f = ls.frame(T);
    // мъртва седалка: героят слиза от сцената на общия тик (обявен от
    // релето), не когато новината е дошла — духовете трябва да го
    // загубят едновременно и по двата края
    if (ls.retiring)
      for (const [seat, tk] of ls.retiring)
        if (tk === T) { const hh = world.heroes[seat];
                        if (hh) { hh.alive = false; hh.moving = false; } }
    if (ls.reviveAt)
      for (const [seat, tk] of ls.reviveAt)
        if (tk === T) { const hh = world.heroes[seat];
                        if (hh) { hh.alive = true; hh.moving = false; } }
    world.stepTick(f);
    ls.advance();
    ls.batchAfterStep(T);
    cqMaybeSendConquered();
    if (T % 5 === 4 || NET.forceH){        // десинхрон-аларма (5 тика + стал)
      NET.forceH = false;
      const h = world.tickHash();
      NET.ownH.set(T, h);

      if (NET.ownH.size > 1200){
        const ks = Array.from(NET.ownH.keys());
        for (let i = 0; i < 600; i++) NET.ownH.delete(ks[i]);
      }
      for (let p = 0; p < ls.N; p++){
        if (p === ls.me) continue;
        const ph = ls.hIn.get(T + "," + p);
        if (ph !== undefined && ph !== h)
          return netDead("DESYNC @tick " + T + " — R for a new game");
      }
      if (ls.me >= 0) netSend({ t: "H", tick: T, h: h, src: ls.me });
    }
  }
}
