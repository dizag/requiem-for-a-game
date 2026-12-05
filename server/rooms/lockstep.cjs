// lockstep.cjs — Lockstep: the round of a room and a seat's way in and
// out of it. The relay's own command (relayOnly, relayCmd), the start of
// the round (doStart, onStart), whether a running room can be joined
// (joinFeasible), a seat's return (onResume) and its leave (onLeave). The
// frames of the running round (X, I, N, F, H, p) are FrameRelay's
// (frame-relay.cjs), which takes this class.
/* SOLID split Task 10. Built after Seats/SnapJudge/Outcomes. refuse and
   refuseC come from server/protocol/wire.cjs, passed in; giveSeat is
   SeatHandover's, asked for through the "giveSeat" event (Task 13);
   deadOf comes in too (Task 14: the composition root passes this module's
   deadCut(DEAD_MAX_MS)). RELAY_ONLY is a constant of the relay's limits
   (server/config/relay-limits.cjs): it comes in as relayOnlyKinds, and
   isRelayOnly (below) is the stateless check that OwnerCommands (built
   before this class) uses too. */
"use strict";
const { NO_EVENTS, emitJoined } = require("../events.cjs");
const { seatOk } = require("./archive-dense.cjs");

// a command only the relay may stamp (its kind is in `kinds`)
const isRelayOnly = (kinds, c) => !!c && typeof c === "object" && kinds.has(c.k);
/* Siege answers В4: a page that leaves after its hero died says how long
   ago ({t:"leave", dead: ms}); the cool counts from that death. dead is
   cut to `max` (net-server.js DEAD_MAX_MS), so a page cannot shorten the
   wait by more than that. deadCut(max) -> dead -> ms since the death, or
   null when it is not a usable number (a finite number >= 0; a list of
   checks, each must hold). */
const DEAD_CHECKS = [(v) => typeof v === "number", Number.isFinite, (v) => v >= 0];
const deadCut = (max) => (v) => (DEAD_CHECKS.every((ok) => ok(v)) ? Math.min(v, max) : null);

class Lockstep {
  constructor({ registry, timeline, clock, queries, portal, records, cooldowns, transits, seats,
                snapJudge, giveSeat, refuse, refuseC, deadOf, relayOnlyKinds, lobbyMs, events = NO_EVENTS }) {
    this.registry = registry;       // RoomRegistry (get)
    this.timeline = timeline;       // RoomTimeline (pushLog, spanOpen, pauseSend)
    this.clock = clock;             // { now, setTimeout, clearTimeout, ... }
    this.queries = queries;         // SeatQueries (reserved)
    this.portal = portal;           // PortalEntry (foreign)
    this.records = records;         // MazeRecords (ownedRec)
    this.cooldowns = cooldowns;     // Cooldowns (coolLeft, coolSeat)
    this.transits = transits;       // Transits (endTransit)
    this.seats = seats;             // Seats (expireAway, releaseSeat, seatsChanged)
    this.snapJudge = snapJudge;     // SnapJudge (endSwap)
    this.giveSeat = giveSeat;       // (r, ws, seat, pd, back) -> the seat is the socket's
    this.refuse = refuse;           // (ws, key, args) -> {t:"refused"}
    this.refuseC = refuseC;         // (ws, key, args) -> {t:"C", refused}
    this.deadOf = deadOf;           // the page's `dead` ms, checked (null = none)
    this.relayOnlyKinds = relayOnlyKinds;   // RELAY_ONLY
    this.lobbyMs = lobbyMs;         // LOBBY_MS (PAC_LOBBY)
    this.events = events;           // RelayEvents (containers-login Task 6: "seatOut"; "joined")
  }
  // economy Task 7: a player's seat in the running round (the join chain's
  // hot seat, the start below) -> "joined"
  joined(r, seat, ws) { emitJoined(this.events, r, seat, ws); }

  /* World-map Task 8 (R3): the relay's own command for a seat — the
     entrant's portalIn (ws.portal, set at its join from the via the relay
     checked), archived at `tick` and taken off the socket: it goes in once.
     A client never sends one (RELAY_ONLY). */
  relayOnly(c) { return isRelayOnly(this.relayOnlyKinds, c); }

  relayCmd(r, tick, seat, ws) {
    const c = ws.portal;
    delete ws.portal;
    if (!c || !r.cmds) return null;
    let list = r.cmds.get(tick);
    if (!list) r.cmds.set(tick, (list = []));
    list.push([seat, c]);
    this.timeline.pushLog(r, { q: ++r.seq, t: "PORTAL", seat: seat, tk: tick, how: c.how });
    return c;
  }

  doStart(r) {
    if (r.lobbyTimer) { this.clock.clearTimeout(r.lobbyTimer); r.lobbyTimer = null; }
    if (r.started) return;
    const live = r.players.filter((p) => p && p.readyState === 1);
    if (live.length < 1) return;
    r.started = true;
    // Task 8 fix round 4 (I2): a lobby seat's stall clock starts with the
    // round — a wait in the lobby is not a stall
    const t0 = this.clock.now();
    for (const p of live) { p.topAt = t0; p.seatAt = t0; }   // net §6.7: LAG_CUT too
    if (!r.hot) {
      r.N = live.length;
      r.players = live;
      live.forEach((pl, i) => pl.__idx = i);
    }
    /* HOT (Model E): броят на картата НЕ се свива до дошлите. Непоеманите
       места са обявени дупки от тик 0 (V без поток = правило, не кърпа).
       welcome ПЪРВИ, после V-тата: без създаден LS към V-а правилото би се
       изгубило, а то е единният източник на истина за празните седалки. */
    r.free = r.free || new Set();
    const holes = [];
    for (let s = 0; s < r.N; s++) {
      const p = r.players[s];
      if (p && p.readyState === 1) continue;
      r.players[s] = null;
      r.free.add(s);
      this.timeline.spanOpen(r, s, 0);           // горещо объявена дупка: от самото начало
      holes.push(s);
    }
    const outs = r.players.filter(Boolean);
    /* World-map Task 8 (R3): an entrant that came by a portal is placed
       inside it by the relay's portalIn on its in tick — here tick 0 of a
       fresh room; the welcome carries the tick-0 cmds to every seat. */
    for (const pl of outs) if (pl.portal) this.relayCmd(r, 0, pl.__idx, pl);
    const cmds0 = (r.cmds && r.cmds.get(0)) ? r.cmds.get(0).map((e) => [0, e[0], e[1]]) : undefined;
    outs.forEach((pl) =>
      pl.send(JSON.stringify({ t: "welcome", role: pl.__idx, seed: r.seed,
                               N: r.N, map: r.map || undefined,
                               mode: r.mode || undefined,          // спец §3.7
                               coolTicks: r.coolTicks || undefined, // old page only
                               worldOpts: r.worldOpts,              // net §6.8
                               plugins: r.plugins,
                               owned: r.owner ? true : undefined,  // I1: CID-owned maze
                               nick: pl.nick || "",
                               cmds: cmds0 })));
    for (const s of holes) {
      const msg = JSON.stringify({ t: "V", seat: s, from: 0, codes: [] });
      for (const q of outs) q.send(msg);
      for (const wt of (r.watch || []))
        if (wt.readyState === 1) wt.send(msg);
      this.timeline.pushLog(r, { q: ++r.seq, t: "V+DECL", seat: s });
    }
    console.log("[staya " + r.code + "] starta s " + outs.length + "/" + r.N +
                (r.hot ? " na kartata (hot, dupki ot 0)" : " na kartata"));
    // Task 9: the first steward (a closure the server sets on the room)
    if (typeof r.afterStart === "function") r.afterStart();
    // economy Task 7 (F5): every seat of a lobby room joins the round now
    for (const pl of outs) this.joined(r, pl.__idx, pl);
  }

  /* ЧЕСТЕН СПИСЪК (8 Nov 2026): сталинг стая рекламираше столове и
     наблюдение, а всяко влизане получаваше отказ — дупка в архива
     (играта е на сталинг). Долното е евтино ОГЛЕДАЛО на
     buildBundle-отказите върху архивите на живите седалки: свободните
     места не спират влизането (там важи нулата по правило, не потокът).
     Живот на решението = презареждането на списъка (2 s): стая, излязла
     от сталинг, се завръща в менюто сама. */
  joinFeasible(r) {
    const free = r.free || new Set();
    for (let s = 0; s < r.N; s++)
      if (!free.has(s) && !seatOk(r, s)) return false;   // дупка = стал
    return true;
  }

  // 'start' = "пусни с каквито има". Без него стаята с 6 места чака
  // шестима и solos-ът никога не тръгва. Броят на картата става колкото
  // са на масата ВЕЧЕ; закъснелите влизат в следващия рунд.
  onStart(ws, m) {
    if (!ws.room) return;
    const r = ws.room;
    if (r.started) return;
    const live = r.players.filter((p) => p && p.readyState === 1);
    if (live.length < 1) return;
    // ЧОВЕШКИ СТАРТ (8 ное 2026): копчето/клавишът в готовността праща
    // now:1 — човек, който е натиснал, иска игра сега, не да гледа
    // празен екран до изтичане на прозореца. Закъснелите не се
    // заключват: в гореща стая стол се поема и насред рунда.
    if (m.now) { this.doStart(r); return; }
    // НЕПЪЛНА маса: бави се САМО ако някой е поискал прозорец
    // (PAC_LOBBY>0). По подразбиране той е 0 и играта тръгва с каквито
    // са дошли: самият създател не чака непознат, а закъснелият поема
    // седалка насред рунда — един и същи seed, един и същ свят.
    if (this.lobbyMs > 0 && live.length < r.N &&
        this.clock.now() - (r.born || 0) < this.lobbyMs) {
      if (!r.lobbyTimer) {
        r.lobbyTimer = this.clock.setTimeout(() => {
          r.lobbyTimer = null; this.doStart(r);
        }, this.lobbyMs - (this.clock.now() - (r.born || 0)));
      }
      return;
    }
    this.doStart(r);
  }

  /* P2 resume: връщащият се играч праща ПЪРВОТО съобщение на новия
     socket вместо join — ако седалката му все още виси (прозорец).
     Отговорът е bundle като на наблюдател (snapshot + опашка) + маркер
     seat; страницата влиза в ИГРА от средата на потока (resumeAt).
     Няма прозорец / жив окупатор / счупен архив = отказ — без кърпи:
     фалшивият свят е по-лош от менюто (урок 0.2516). */
  onResume(ws, m) {
    const code = String(m.room || "DEFAULT").toUpperCase();
    const r = this.registry.get(code);
    const seat = Math.round(Number(m.seat));
    if (r && this.portal.foreign(r, ws)) { this.refuse(ws, "refused.private"); return; }
    if (!r || !r.started || r.sleeping) {   // Task 9: no seat to resume
      this.refuseC(ws, "refused.noRound", { code: code }, { state: "none" });
      return;
    }
    // B0 T11 fix: симетрично с join — правилата на страницата и стаята
    if ((m.rules === null ? undefined : m.rules) !== r.rules) {
      this.refuseC(ws, "refused.rules", undefined, { state: "none" });
      return;
    }
    if (!(seat >= 0 && seat < r.N)) {
      this.refuseC(ws, "refused.badSeat", { seat: String(m.seat).slice(0, 16) }, { state: "none" });
      return;
    }
    // seat states (2026-12-05): one state, one answer (RESUME_BY_STATE)
    const state = this.queries.seatState(r, seat, ws, this.clock.now());
    RESUME_BY_STATE[state].call(this, ws, r, seat, state);
  }
  // ruling R1: the seat's own socket asks — it is told, nothing changes
  ownSeat(ws, r, seat, state) {
    if (r.players[seat] === ws) { ws.send(JSON.stringify({ t: "seat", state: state })); return; }
    this.refuseC(ws, "refused.seatGone", { seat: seat }, { state: state });
  }
  /* Final review I3: my identity's other socket still holds the seat (a
     phone that redialed before the server saw the old one die). The old
     socket's tab is told "elsewhere" as an account eviction would (unless
     it is this very tab's stale socket); a pause it held falls; giveSeat
     terminates it and sends the bundle to the new one. */
  handOver(ws, r, seat) {
    const old = r.players[seat];
    if (!(old.tab && old.tab === ws.tab)) try { old.send(ELSEWHERE); } catch (e) {}
    if ((old.pausedUntil || 0) > this.clock.now()) this.timeline.pauseSend(r, seat, 0);
    this.giveSeat(r, ws, seat, pendOf(r, seat), false);
  }
  /* Final review I2 (spec §2.2): a BACK onto a seat that went out of
     an owned maze is a new entry — ATTACK_COOL holds here as on
     join/create (an away seat has not gone out) */
  backFree(ws, r, seat) {
    if (this.records.ownedRec(r)) {
      if (!ws.cid) { this.refuse(ws, "refused.noId"); return; }   // final review m3
      const left = this.cooldowns.coolLeft(r, ws.cid);
      if (left > 0) {
        this.refuse(ws, "refused.cool", { ms: left });
        console.log("[stая " + r.code + "] resume в ATTACK_COOL — отказ (" +
                    Math.ceil(left / 1000) + " s)");
        return;
      }
    }
    this.giveSeat(r, ws, seat, undefined, true);
  }

  onLeave(ws, m) {
    if (!ws.room || !(ws.idx >= 0)) return;
    this.snapJudge.endSwap(ws);                    // final review m1
    const r = ws.room, seat = ws.idx;
    if (r.players[seat] !== ws) return;
    ws.left = true;
    this.transits.endTransit(r, seat); // world-map Task 9 (R14): it leaves
    if (r.takers && r.takers.get(seat) && r.takers.get(seat).ws === ws) {
      r.takers.delete(seat);
      r.players[seat] = null;
      if (r.free) r.free.add(seat);
    } else if (r.pending && r.pending.get(seat) && r.pending.get(seat).cut) {
      r.pending.get(seat).self = m.self === true;   // its own bomb: no siege death
      this.seats.expireAway(r, seat, r.pending.get(seat), this.deadOf(m.dead));   // §6.7: away -> out now
    } else {
      if (r.pending && r.pending.has(seat)) {
        const pd = r.pending.get(seat);
        r.pending.delete(seat);
        this.clock.clearInterval(pd.iv);
        this.clock.clearTimeout(pd.timer);
        if (!pd.quiet) this.timeline.pauseSend(r, seat, 0);
      }
      this.seats.releaseSeat(r, seat, "out");   // net §6.7: leave after exit = out
      // Siege Task 18: out of an owned maze; В4: from the death when
      // the page says it died (dead ms ago), else from now; a death by its
      // own bomb (m.self, owner 2026-11-29) is no siege death
      const dead = this.deadOf(m.dead);
      this.cooldowns.coolSeat(r, ws.cid, dead === null ? 0 : this.clock.now() - dead,
                              dead !== null && m.self !== true, seat);
      this.events.emit("seatOut", { r, seat, cid: ws.cid, dead: dead !== null });   // Task 6: stats
    }
    try { ws.close(); } catch (e) {}
    this.seats.seatsChanged(r);              // Task 9: the steward; the XC queue
  }
}

/* P2 resume by seat state (seat-queries.cjs seatState). Връщащият се
   играч праща resume вместо join; отговорът е bundle (giveSeat) или
   отказ, който носи state. none е отказан преди таблицата (noRound). */
const ELSEWHERE = JSON.stringify({ t: "ident", k: "elsewhere" });
const pendOf = (r, seat) => r.pending && r.pending.get(seat);
const RESUME_BY_STATE = {
  none(ws, r, seat, state) { this.refuseC(ws, "refused.noRound", { code: r.code }, { state: state }); },
  // net §6.7: BACK after away — the hole closes at a common tick
  away(ws, r, seat) { this.giveSeat(r, ws, seat, pendOf(r, seat), true); },
  taken(ws, r, seat, state) { this.refuseC(ws, "refused.seatTaken", { seat: seat }, { state: state }); },
  // final review I3: the same identity on a new socket — the seat moves to it
  handover(ws, r, seat) { this.handOver(ws, r, seat); },
  // the resume window is open: the seat comes back from mid-stream
  paused(ws, r, seat, state) {
    const pd = pendOf(r, seat);
    if (pd) { this.giveSeat(r, ws, seat, pd, false); return; }
    this.ownSeat(ws, r, seat, state);
  },
  // BACK (DESIGN-hotjoin-v1): a hole with a full archive; the zeros before
  // the common tick stay played — никой не кърпи минало
  free(ws, r, seat) { this.backFree(ws, r, seat); },
  play(ws, r, seat, state) { this.ownSeat(ws, r, seat, state); },
};

module.exports = { Lockstep, isRelayOnly, deadCut };
