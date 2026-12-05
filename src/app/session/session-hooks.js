// src/app/session/session-hooks.js — SOLID split Task 15: the hooks a
// session's loop calls (createLoop o.hooks), moved from main.js hooks(net).
// for(net) builds one hooks object per session (net null: a local one).
//   o.state: PageState; o.portal: stayEnd() / died() / frame(r) / away();
//   o.lobby: setOwned / open / setRefused; o.panel: isOpen();
//   o.doc: {hidden}; o.play(pick); o.exitRoom(); o.exitPick (loop.js);
//   o.home(): my home-maze code (shell.conquestCode), optional
import { portalReadout } from "../portal/wiring.js";
import { winnerSeat } from "../../core/machine/util.js";
import { lostMyRoom } from "./lost-room.js";
export class SessionHooks {
  #state; #portal; #lobby; #panel; #doc; #play; #exitRoom; #exitPick; #home;

  constructor({ state, portal, lobby, panel, doc, play, exitRoom, exitPick, home }){
    this.#state = state;
    this.#portal = portal;
    this.#lobby = lobby;
    this.#panel = panel;
    this.#doc = doc;
    this.#play = play;
    this.#exitRoom = exitRoom;
    this.#exitPick = exitPick;
    this.#home = home || (() => "");
  }

  for(net){
    const s = this.#state, portal = this.#portal, lobby = this.#lobby;
    let reopened = false;   // my maze reopens once per session, no loop
    return {
      onEnd(){
        portal.stayEnd();         // R12: every outcome reports the stay
        // a live room keeps the tab (the old openEndMenu); a dead one, a
        // won maze or a solo round goes back to the list
        const st = net ? net.status() : null;
        const cur = s.cur;
        const w = cur && cur.loop.world();
        // my won maze stays on its win screen: COMMAND (the panel) is there
        if (w && w.cq && w.state === "win" && w.conquered && cur.loop.seat() === winnerSeat(w) &&
            (!net || (!st.dead && !st.watch))) return;
        if (net && !st.dead && !(w && w.cq && w.state === "win") && cur && cur.loop.live()) return;
        lobby.setOwned(s.owned || !!(st && st.owned));
        lobby.open();
      },
      onExit: () => {
        // the owner eaten in its maze: off the seat (the relay cools it),
        // on as the commander outside; anyone else back to the list
        const c = s.cur;
        const pick = c ? this.#exitPick(net, c.loop.world(), c.loop.seat(), s.curCode) : null;
        if (pick){ this.#play(pick); return; }
        // world-map Task 10 (spec "Смърт"): dead outside my home square -> home
        if (portal.died()) return;
        this.#exitRoom();
      },
      commander: () => !!net && !!s.curCode && s.isMine(s.curCode),
      // the relay restarted and lost the room: my own maze opens again by
      // itself (once); anything else shows the reason in the list
      onDead: (msg) => {
        const why = net && net.status().refused;
        if (!reopened && lostMyRoom(why, s.curCode, (c) => this.#myMaze(c))){
          reopened = true;
          this.#play({ kind: "maze" });
          return;
        }
        lobby.setRefused(msg); lobby.open();
      },
      owned: () => s.owned,
      panelOpen: () => this.#panel.isOpen(),
      hidden: () => this.#doc.hidden,
      // world-map Task 10: the portal controller's readout, once per frame
      frame: () => { if (net && s.cur && s.cur.net === net) portal.frame(this.readout(net)); },
      away: () => !!net && portal.away(),
    };
  }

  #myMaze(code){ return this.#state.isMine(code) || code === this.#home(); }

  // world-map Task 10: what the portal controller reads of the session
  // (portal/wiring.js portalReadout, SOLID split Task 16)
  readout(net){ return portalReadout(this.#state, net); }
}
