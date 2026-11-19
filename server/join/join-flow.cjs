// join-flow.cjs — JoinFlow: a socket's {t:"join"} and {t:"create"} as an
// ordered chain of steps (chain of responsibility, steps.cjs): each step is
// a check (refuses or lets go on, changes nothing) or an act (changes
// something and goes on). The first refusal is sent, as before, and ends
// the request; so does a step that answers it (a seat, a watch, full).
/* SOLID split Task 13. The whole join is one synchronous turn; a transit
   paid in it (ws.paid, the fee step) is settled on every way out — seated,
   or the fee goes back (Transits.settleTransit). Built after RoomWake and
   SeatHandover (giveSeat); nothing lower calls it. */
"use strict";

class JoinFlow {
  constructor({ steps, registry, records, homes, portal, cooldowns, wallets, transits, roomSleep,
                roomWake, vacancy, conquests, seats, queries, handover, ownerCommands, outcomes,
                lockstep, timeline, clock, refuse, refuseC, feeOf, viaHows, notAttack, proto,
                stdIds, pluginsOf, rulesHexOf, createWorld, roomMaps, maps, worldOptsMax,
                siegeSeats, maxN, hotDefault, randomSeed }) {
    this.steps = steps;             // the ordered chain (steps.cjs STEPS)
    this.registry = registry;       // RoomRegistry (get, set, ended marks, nick rooms)
    this.records = records;         // MazeRecords
    this.homes = homes;             // HomeSquares (grid, placeHome)
    this.portal = portal;           // PortalEntry (viaCheck, foreign)
    this.cooldowns = cooldowns;     // Cooldowns (coolLeft, coolTicksOf)
    this.wallets = wallets;         // relay-wallet.cjs createWallets (pay)
    this.transits = transits;       // Transits (entered, settleTransit)
    this.roomSleep = roomSleep;     // RoomSleep (buildOwnedRoom, dropRoom, killRoom)
    this.roomWake = roomWake;       // RoomWake (wakeRoom, watchAsleep, watchRunning)
    this.vacancy = vacancy;         // Vacancy (roomLive, markRoom)
    this.conquests = conquests;     // Conquest (pinGhosts)
    this.seats = seats;             // Seats (seatsChanged)
    this.queries = queries;         // SeatQueries (reserved)
    this.handover = handover;       // SeatHandover (giveSeat)
    this.ownerCommands = ownerCommands; // OwnerCommands (noteSeatCid)
    this.outcomes = outcomes;       // Outcomes (noteFrom, oFrontier)
    this.lockstep = lockstep;       // Lockstep (doStart)
    this.timeline = timeline;       // RoomTimeline (pushLog)
    this.clock = clock;             // { now, ... }
    this.refuse = refuse;           // (ws, key, args) -> {t:"refused"}
    this.refuseC = refuseC;         // (ws, key, args) -> {t:"C", refused}
    this.feeOf = feeOf;             // sq -> the transit fee of that square
    this.viaHows = viaHows;         // VIA_HOWS: the modes a via may name
    this.notAttack = notAttack;     // NOT_ATTACK: the modes that are no attack
    this.proto = proto;             // PROTO
    this.stdIds = stdIds;           // STD_IDS: the standard plugin set
    this.pluginsOf = pluginsOf;     // ids -> the plugin set (throws on an unknown id)
    this.rulesHexOf = rulesHexOf;   // set -> its rules hex
    this.createWorld = createWorld; // NewCore.createWorld (the worldOpts check)
    this.roomMaps = roomMaps;       // RoomMaps (rulesMapOf, geoOf)
    this.maps = maps;               // tools/maps.cjs (MAPS.default)
    this.worldOptsMax = worldOptsMax; // WORLD_OPTS_MAX
    this.siegeSeats = siegeSeats;   // SIEGE_SEATS
    this.maxN = maxN;               // MAXN (PAC_N)
    this.hotDefault = hotDefault;   // () -> a room is hot unless the page says (PAC_HOT)
    this.randomSeed = randomSeed;   // () -> a new room's random seed
  }

  onJoin(ws, m) { this.run(ws, m); }
  onCreate(ws, m) { this.run(ws, m); }

  // the steps in order, up to the first that refuses or answers
  run(ws, m) {
    try {
      const ctx = { ws: ws, m: m, r: null };
      for (const step of this.steps) {
        const out = step.run(ctx, this);
        if (out === null) continue;
        if (out.refuse !== undefined) this.sendRefusal(ws, out);
        return;
      }
    } finally { this.transits.settleTransit(ws); }
  }

  // {t:"refused"} or, with c, {t:"C", refused:true}; then its log line
  sendRefusal(ws, out) {
    (out.c ? this.refuseC : this.refuse)(ws, out.refuse, out.args);
    if (out.log !== undefined) console.log(out.log);
  }
}

module.exports = { JoinFlow };
