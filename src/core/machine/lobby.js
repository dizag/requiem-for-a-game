// lobby.js — the lobby layer's methods and checks (state machine Task 15;
// was the first-match table src/config/decisions/lobby.json).
//
// lobby[state][room][mine] (src/config/layers/lobby.json): the state of the
// lobby's MY ROOM row (src/app/lobby/model.js myRoomState). The subject is
// {S, r}: the lobby's state (S.mine is MY ROOM's code, "" = none) and my
// room's row on the relay's list (undefined = not listed); there is no
// world. The states myRoomNone / myRoomDone / myRoomLive (states.json) are
// exclusive and cover every subject (no code; a code with no open row; a
// code with an open row), so exactly one leaf runs by construction, no
// first-match, no list order. The loader refuses a lobby row other than room
// by mine (loader.js).
// Each method follows the machine's contract fn(acc, env) -> acc:
//   asRoomNone  "none" (no room of mine: offer a new one);
//   asRoomDone  "done" (my room is gone or stalled: offer a new one);
//   asRoomLive  "live" (my room is listed and open: draw it as a room).
// Pure: no DOM, no Math.random, no time.
"use strict";

import { at, isNode } from "./util.js";

// the one object a lobby row has, and its one prop (loader.js vets them)
export const LOBBY_OBJ = "room";
export const LOBBY_PROPS = Object.freeze(["mine"]);

const METHODS = {
  asRoomNone: () => "none",
  asRoomDone: () => "done",
  asRoomLive: () => "live",
};

// The checks the lobby states name (pure, the subject only; total: a
// subject that is not a lobby's, a hero or a ghost when every state is
// derived, has no S and no r and reads false):
//   lobbyHasMine   the tab opened a room (S.mine is a code);
//   lobbyRoomOpen  that room is on the list and not stalled (join !== false).
const CHECKS = {
  lobbyHasMine: (w, v) => Boolean(at(at(v, "S"), "mine")),
  lobbyRoomOpen: (w, v) => isNode(at(v, "r")) && v.r.join !== false,
};

// registered with the base ones (methods.js registerBaseMethods,
// states.js registerBaseChecks)
export { METHODS as LOBBY_METHODS, CHECKS as LOBBY_CHECKS };
