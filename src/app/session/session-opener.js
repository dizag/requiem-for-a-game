// src/app/session/session-opener.js — SOLID split Task 16: opening and
// closing a session, moved from main.js (play / leave / soloNow / saveOwned)
// as they were. One session at a time: MY MAZE (ENTER, the lobby's one
// button: this tab's home square on the world map), SOLO (a local world, the
// tests only), JOIN / WATCH / CREATE by code (a portal's square, the alert
// bar, EXIT's watch, the tests), or ?room=CODE straight from the link.
// Leaving a session closes its socket and its loop before the next one
// opens. (EXIT is RoomExit, ?dev=visit is
// DevVisitSession: final review I2.)
// Required deps, checked when it is built (final review I2), held as named
// collaborators, not one bag:
//   the page:  state (PageState), shell (shell.js), lobby (setRefused / open),
//              alertBar (code / hide), fetch, stayEnd() (the portal's, R12);
//   LoopMaker: core, render, huds, inputs(), makeWorld, replay, createLoop,
//              hooksFor(net) (SessionHooks.for);
//   RelayDialer: relay {url, rulesHex, plugins}, createRelayNet,
//              onSignal(m) / onTransit(m) / onMap(m) (the room socket's pushes).
// Optional: say(key) (a line over the page, the portal's notice); stale
//   (StalePage: a page older than the server's numbers reloads itself).
import { byCode, roomMapOf } from "../shell.js";
import { requireDeps } from "./require-deps.js";
import { LoopMaker } from "./loop-maker.js";
import { RelayDialer } from "./relay-dialer.js";
import { refusalOf, isMyRoom, sayOverMyMaze } from "./lost-room.js";

// leaving a room drops ?room= / ?seat= from the address (the old netExit's
// history.replaceState): a reload opens the list, not the room again
function forgetRoomUrl(loc, hist){
  try {
    const u = new URL(loc.href);
    if (!u.searchParams.has("room") && !u.searchParams.has("seat")) return;
    u.searchParams.delete("room"); u.searchParams.delete("seat");
    hist.replaceState(null, "", u.pathname + u.search + u.hash);
  } catch (e){}
}

function soloSeed(){
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

// the page's world options for a room it creates (net §6.8: an envelope
// the relay returns unchanged; createWorld checks and clamps them)
const conquestOpts = (cool) => ({ mode: "conquest", ...(cool ? { coolTicks: cool } : {}) });

export class SessionOpener {
  #state; #shell; #lobby; #alertBar; #fetch; #stayEnd; #loops; #dialer; #say; #stale;
  #gen = 0;   // owner 2026-12-12: the newest pick wins; an older one still on its way gives up

  constructor(deps){
    requireDeps("SessionOpener", deps, { fns: ["fetch", "stayEnd"],
                                         objs: ["state", "shell", "lobby", "alertBar"] });
    this.#state = deps.state; this.#shell = deps.shell; this.#lobby = deps.lobby;
    this.#alertBar = deps.alertBar; this.#fetch = deps.fetch; this.#stayEnd = deps.stayEnd;
    this.#loops = new LoopMaker(deps);
    this.#dialer = new RelayDialer(deps);
    this.#say = deps.say || (() => {});
    this.#stale = deps.stale || { refused: () => false, opened(){} };
  }

  // seat states Task 4: a refused return — a BACK link (?room=&seat=, a
  // reload) or my own room — opens my maze anew (reopen) or home from a
  // foreign room that is gone (lost-room.js afterRefusal); false: the list.
  // A plain join by code (the lobby, a portal) is no return: its refusal
  // stays its own. My maze's own pick never comes back here (no loop).
  async #afterRefusal(pick, net){
    const s = this.#state, home = this.#shell.conquestCode;
    if (pick.kind === "maze" || !(pick.resumeSeat != null || isMyRoom(s, s.curCode, home))) return false;
    const how = refusalOf(net, s, home);
    if (how === "list") return false;
    await this.play({ kind: "maze" });
    sayOverMyMaze(s, how, this.#say);
    return true;
  }

  // a session closing: the last seat's steward sends its exit and snap first
  saveOwned(c){
    if (c.loop.saveOwned()) this.#state.lastSnap = c.loop.snaps().last;
  }

  async leave(){
    const s = this.#state;
    if (s.cur) this.#stayEnd();    // R12: the stay's points before the close
    const c = s.cur; s.cur = null;
    if (!c) return;
    this.saveOwned(c);
    c.loop.stop();
    s.curCode = "";
    if (c.net){
      s.owned = s.owned || !!c.net.status().owned;
      // siege В4: dead after my hero died, so the relay's cool counts from it
      const dead = c.loop.deadMs();
      await c.net.close(dead === null ? undefined : { dead, self: c.loop.selfDeath() });
    }
  }

  // a solo session at once (no await: the harness's init/start need the
  // world in the same call); a room still open is closed in the background
  soloNow(seed){
    const s = this.#state;
    if (s.cur){ const c = s.cur; s.cur = null; this.saveOwned(c); c.loop.stop(); if (c.net) c.net.close(); }
    const loop = this.#loops.solo(() => (seed != null ? seed >>> 0 : soloSeed()));
    s.cur = { loop, net: null };
    return loop;
  }

  // pick: {kind, code?, seed? (solo), map?/via? (a square through a portal,
  // world-map Task 10), url? (the relay; default this host), resumeSeat? (a
  // BACK link), mode?/coolTicks? (a conquest room by code), worldOpts? (test
  // harness only: extra world options of a room this page creates)}.
  // kind: "maze" — ENTER (the lobby), DEFEND on my own code and the portal's
  // way home (portal/wiring.js home); "join" — a portal's square (with
  // via), DEFEND on another code, ?room=; "watch" — EXIT's watch, the alert
  // bar's WATCH; "solo" and "create" — the tests and harnesses only
  // Two picks can overlap (a slow phone: a win's own maze, a portal, a tap): each await below is a
  // point where a newer pick may have started. The older one then closes its own socket and stops,
  // so only one room is ever opened and nothing hangs on a session no one draws (owner 2026-12-12).
  async play(pick){
    const s = this.#state, shell = this.#shell, lobby = this.#lobby, fetch = this.#fetch;
    const gen = ++this.#gen, stale = () => gen !== this.#gen;
    await this.leave();
    if (stale()) return;
    lobby.setRefused("");
    if (pick.kind === "solo"){
      await shell.loadMap(fetch);   // the URL's map (not a square's)
      await this.soloNow(pick.seed).start();
      return;
    }
    let room;
    let loop = null;
    const net = this.#dialer.dial({ url: pick.url, id: shell.cid, warm: s.takeWarm(),
                                    isLive: () => !!(loop && loop.live()) });
    /* world-map Task 6: MY MAZE is the home square — its code, and its form
       loaded before the world is built; any other room uses the URL's map */
    const quit = () => { net.close(); };
    const sq = pick.kind === "maze" ? await net.home().catch(() => null) : null;
    if (stale()) return quit();
    // (a square reached through a portal: its form, pick.map; world-map Task
    // 12: by code — the lobby, the alert bar, EXIT's watch — the room's own
    // map from the relay by code — listed in /rooms or not, final fix 3 — so
    // a square's room is not built on the URL's map)
    const rows = byCode(pick) ? await shell.fetchRoomMap(fetch, pick.code) : null;
    if (stale()) return quit();
    await shell.loadMap(fetch, sq && sq.map ? sq.map : roomMapOf(pick, rows));
    if (stale()) return quit();
    if (pick.kind === "maze")
      room = { code: (sq && sq.code) || s.homeCode || shell.conquestCode(),
               opts: { create: true, mode: "conquest",
                       worldOpts: conquestOpts(shell.params.cool) } };
    else room = { code: pick.code, opts: { create: pick.kind === "create", watch: pick.kind === "watch",
                  ...(pick.mode === "conquest" ? { mode: "conquest" } : {}),
                  worldOpts: { ...(pick.worldOpts || {}),
                               ...(pick.mode === "conquest" ? conquestOpts(pick.coolTicks) : {}) },
                  ...(pick.resumeSeat != null ? { resumeSeat: pick.resumeSeat } : {}),
                  ...(pick.via ? { via: pick.via } : {}) } };
    room.opts.nick = shell.myNick();
    s.curCode = String(room.code).split("@")[0];
    if (this.#alertBar.code() === s.curCode) this.#alertBar.hide();
    if (shell.mapFile()) room.opts.map = shell.mapFile();

    loop = this.#loops.room(net, room);
    s.cur = { loop, net, myMaze: pick.kind === "maze" };   // lost-room.js
    try {
      await loop.start();
      if (s.cur && s.cur.loop === loop){ s.cur.started = true; this.#stale.opened(); }
    }
    catch (e){
      if (!(s.cur && s.cur.net === net)) return;
      if (this.#stale.refused(net.status().refused)) return;
      if (await this.#afterRefusal(pick, net)) return;
      lobby.setRefused(String(e.message || e)); lobby.open();
    }
  }
}

export { forgetRoomUrl, soloSeed };
