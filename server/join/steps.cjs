// steps.cjs — the join/create chain (JoinFlow, join-flow.cjs): the ordered
// list of its steps. Each step is { name, kind, run(ctx, deps) }, deps being
// only what NEEDS_OF names for that step (each module's NEEDS; JoinFlow picks
// them once, at construction):
//   kind "check" — refuses with a reason or lets the request go on; it never
//                  changes a collaborator, the socket or a room (it may only
//                  note the request's own facts on ctx);
//   kind "act"   — changes something (raises a room from its record, takes
//                  the fee, closes a dead/old room, makes or seats) and goes on.
// run returns null (go on), { refuse, args?, c?, log? } (the first refusal:
// JoinFlow sends it — c = in the bundle's place — then logs `log`) or
// { done: true } (the request is answered; nothing more runs).
/* SOLID split Task 13. TODAY'S ORDER — read from net-server.js at ebc7d33
   (the `m.t === "join" || m.t === "create"` handler, one synchronous turn
   whose `finally` settles a paid transit). The chain repeats it exactly;
   it is NOT the spec's tidy list (the record's room is raised before the
   via, the fee is taken before private/proto/rules/map/worldOpts, an owned
   room may be dropped before the private check, the dead room is closed
   after the MAZE-code check, a moved record before the ended check):
     1. inRoom      check  a socket already in a room: nothing more
     2. entry       act    create?, rules, nick, code, the room on the code,
                           the square of the code; ws.how (the via's mode)
     3. revive      act    a conquered maze's record with no room: its
                           sleeping room is built and registered
     4. via         act    ws.viaJoin, ws.portal reset; the via is checked
                           (refused.via); a portal entry keeps ws.portal
     5. cool        check  an owned room: no id (refused.noId), ATTACK_COOL
                           (refused.cool)
     5b. mate       check  an attack on a clanmate's owned maze
                           (refused.clanmate; clans part 2)
     6. fee         act    ws.paid reset; a transit pays the maze's owner
                           (refused.fee, or the wallet's own refusal);
                           a clanmate of the owner pays nothing
     7. ownedCreate act    the owner's MY MAZE drops its empty/sleeping owned
                           room; another create on an owned or sleeping
                           room is an entry
     8. squareEntry check  a create on a square code that is another's or
                           played in is an entry; a cold square is noted
     9. private     check  a foreign CID to a private room (refused.private)
    10. proto       check  another proto; no proto with rules (refused.proto)
    11. rules       check  an envelope with no rules; the plugin set and its
                           hash (refused.rules)
    12. map         check  a map the relay has no file for (refused.noMap)
    13. worldOpts   check  a worldOpts createWorld refuses (refused.worldOpts)
    14. conquestId  check  a conquest create with no id (refused.noId)
    15. mazeCode    check  a MAZE- code that is not this CID's (refused.private)
    16. deadRoom    act    a create on a code with no live socket closes it
    17. roomRules   check  rules other than the room's (refused.rules)
    18. codeTaken   check  a conquest create on a taken code (refused.codeTaken)
    19. moveRecord  act    MY MAZE at another code: its record moves
                           (refused.codeTaken while the old room is played)
    20. ended       check  a join on a code closed ENDED_MS ago (refused.ended)
    21. newRoom     act    no room: the nick's old room closes, the room is made
    22. sleeping    act    a sleeping room: a watcher watches, a player wakes it
    23. running     act    a started room: a hot seat is taken, else a watcher
    24. seat        act    a lobby seat (full), the nick, the seat, the start */
"use strict";
const Entry = require("./steps-entry.cjs");
const Envelope = require("./steps-envelope.cjs");
const Room = require("./steps-room.cjs");
const { newRoom } = require("./steps-new-room.cjs");
const Seat = require("./steps-seat.cjs");

const STEPS = Object.freeze([
  Entry.inRoom, Entry.entry, Entry.revive, Entry.via, Entry.cool, Entry.mate, Entry.fee,
  Entry.ownedCreate, Entry.squareEntry,
  Envelope.private, Envelope.proto, Envelope.rules, Envelope.map, Envelope.worldOpts,
  Envelope.conquestId, Envelope.mazeCode,
  Room.deadRoom, Room.roomRules, Room.codeTaken, Room.moveRecord, Room.ended,
  newRoom,
  Seat.sleeping, Seat.running, Seat.seat,
]);

// step name -> the names of the deps that step gets (each module's NEEDS)
const NEEDS_OF = Object.freeze({ ...Entry.NEEDS, ...Envelope.NEEDS, ...Room.NEEDS,
                                 ...require("./steps-new-room.cjs").NEEDS, ...Seat.NEEDS });

module.exports = { STEPS, NEEDS_OF };
