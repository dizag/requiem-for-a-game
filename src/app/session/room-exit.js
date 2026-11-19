// src/app/session/room-exit.js — EXIT from a room (final review I2: split
// from SessionOpener, which only opens and closes sessions): the address
// forgets ?room= / ?seat=, the session closes, the lobby opens.
// deps: leave() (SessionOpener.leave), openLobby(), location, history.
import { requireDeps } from "./require-deps.js";
import { forgetRoomUrl } from "./session-opener.js";

export class RoomExit {
  #leave; #openLobby; #location; #history;

  constructor(deps){
    requireDeps("RoomExit", deps, { fns: ["leave", "openLobby"], objs: ["location", "history"] });
    this.#leave = deps.leave; this.#openLobby = deps.openLobby;
    this.#location = deps.location; this.#history = deps.history;
  }

  exitRoom(){
    forgetRoomUrl(this.#location, this.#history);
    return this.#leave().then(() => this.#openLobby());
  }
}
