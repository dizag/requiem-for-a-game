// src/app/session/session-hooks.js — SOLID split Task 15: the hooks a
// session's loop calls (createLoop o.hooks), moved from main.js hooks(net).
// for(net) builds one hooks object per session (net null: a local one).
//   o.state: PageState; o.portal: stayEnd() / died() / frame(r) / away();
//   o.lobby: setOwned / open / setRefused; o.panel: isOpen();
//   o.logCover(): the event log's share of the maze's bottom (0..1);
//   o.doc: {hidden}; o.play(pick); o.exitRoom(); o.exitPick (loop.js);
//   o.home(): my home-maze code (shell.conquestCode), optional
//   o.say(key): a line over the page (the portal's notice), optional;
//   o.now(): ms clock for the reopen guard (relay.reopenGap), optional;
//   o.won(): my seat conquered the maze (the page's fading line), optional
import { portalReadout } from "../portal/wiring.js";
import { winnerSeat } from "../../core/machine/util.js";
import { DEFAULTS } from "../../config/numbers.js";
import { refusalOf, sayOverMyMaze } from "./lost-room.js";
export class SessionHooks {
  #state; #portal; #lobby; #panel; #doc; #play; #exitRoom; #exitPick; #home; #say; #now; #won; #logCover;
  #reopenAt = -Infinity;   // the last reopen / home (ms): one per relay.reopenGap

  constructor({ state, portal, lobby, panel, doc, play, exitRoom, exitPick, home, say, now, won, logCover }){
    this.#state = state;
    this.#portal = portal;
    this.#lobby = lobby;
    this.#panel = panel;
    this.#doc = doc;
    this.#play = play;
    this.#exitRoom = exitRoom;
    this.#exitPick = exitPick;
    this.#home = home || (() => "");
    this.#say = say || (() => {});
    this.#now = now || (() => Date.now());
    this.#won = won || (() => {});
    this.#logCover = logCover || (() => 0);
  }

  // seat states Task 4: after a refusal my maze opens (reopen, or home from
  // a foreign room that is gone — the same play, another line); a final
  // refusal, a stale session or a second try within relay.reopenGap: false
  #backHome(net){
    const s = this.#state;
    if (!net || !s.cur || s.cur.net !== net) return false;
    const how = refusalOf(net, s, this.#home);
    const t = this.#now();
    if (how === "list" || t - this.#reopenAt < DEFAULTS.REOPEN_GAP) return false;
    this.#reopenAt = t;
    Promise.resolve(this.#play({ kind: "maze" })).then(() => sayOverMyMaze(s, how, this.#say));
    return true;
  }

  for(net){
    const s = this.#state, portal = this.#portal, lobby = this.#lobby;
    return {
      onEnd(){
        portal.stayEnd();         // R12: every outcome reports the stay
        // a live room keeps the tab (the old openEndMenu); a dead one, a
        // won maze or a solo round goes back to the list
        const st = net ? net.status() : null;
        const cur = s.cur;
        const w = cur && cur.loop.world();
        // my won maze is not an end: the loop turns it into the owned maze
        // (loop-win.js) and play goes on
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
      // a refused return (lost-room.js afterRefusal): my maze anew or home;
      // a final refusal shows the reason in the list
      onDead: (msg) => {
        if (this.#backHome(net)) return;
        lobby.setRefused(msg); lobby.open();
      },
      owned: () => s.owned,
      onConquered: () => this.#won(),
      panelOpen: () => this.#panel.isOpen(),
      logCover: () => this.#logCover(),   // the event log's share of the maze's bottom (the hints go above it)
      hidden: () => this.#doc.hidden,
      // world-map Task 10: the portal controller's readout, once per frame
      frame: () => { if (net && s.cur && s.cur.net === net) portal.frame(this.readout(net)); },
      away: () => !!net && portal.away(),
    };
  }

  // world-map Task 10: what the portal controller reads of the session
  // (portal/wiring.js portalReadout, SOLID split Task 16)
  readout(net){ return portalReadout(this.#state, net); }
}
