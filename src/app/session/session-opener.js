// src/app/session/session-opener.js — SOLID split Task 16: opening and
// closing a session, moved from main.js (play / leave / exitRoom / soloNow /
// devVisit / saveOwned) as they were. One session at a time: SOLO (a local
// world), MY MAZE (this tab's private conquest room), MY ROOM / JOIN /
// WATCH (classic rooms), or ?room=CODE straight from the link. Leaving a
// session closes its socket and its loop before the next one opens.
//   o.state: PageState; o.shell (shell.js); o.lobby: setRefused / open;
//   o.alertBar: code() / hide(); o.core: Core; o.render; o.huds;
//   o.inputs() -> a fresh [keys, touch, panel]; o.makeWorld(seed, n, r);
//   o.replay (catchup.js replayBundle); o.fetch;
//   o.relay: {url, rulesHex, plugins}; o.createRelayNet; o.createLoop;
//   o.createBot / o.createVisitPolicy (?dev=visit); o.hooksFor(net)
//   (SessionHooks.for); o.stayEnd() (the portal's, R12); o.onSignal(m) /
//   o.onTransit(m) / o.onMap(m): the room socket's pushes;
//   o.location / o.history (forgetRoomUrl).
import { byCode, roomMapOf } from "../shell.js";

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
  #o;

  constructor(o){
    this.#o = o;
  }

  // a session closing: the last seat's steward sends its exit and snap first
  saveOwned(c){
    if (c.loop.saveOwned()) this.#o.state.lastSnap = c.loop.snaps().last;
  }

  async leave(){
    const s = this.#o.state;
    if (s.cur) this.#o.stayEnd();    // R12: the stay's points before the close
    const c = s.cur; s.cur = null;
    if (!c) return;
    this.saveOwned(c);
    c.loop.stop();
    s.curCode = "";
    if (c.net){
      s.owned = s.owned || !!c.net.status().owned;
      // siege В4: dead after my hero died, so the relay's cool counts from it
      const dead = c.loop.deadMs();
      await c.net.close(dead === null ? undefined : { dead });
    }
  }

  exitRoom(){
    forgetRoomUrl(this.#o.location, this.#o.history);
    return this.leave().then(() => this.#o.lobby.open());
  }

  // a solo session at once (no await: the harness's init/start need the
  // world in the same call); a room still open is closed in the background
  soloNow(seed){
    const o = this.#o, s = o.state;
    if (s.cur){ const c = s.cur; s.cur = null; this.saveOwned(c); c.loop.stop(); if (c.net) c.net.close(); }
    const loop = o.createLoop({ core: o.core, net: null, render: o.render, hud: o.huds, inputs: o.inputs(),
                                seed: seed != null ? seed >>> 0 : soloSeed(),
                                makeWorld: o.makeWorld, hooks: o.hooksFor(null) });
    s.cur = { loop, net: null };
    return loop;
  }

  // pick: {kind: "solo"|"maze"|"create"|"join"|"watch", code?, seed? (solo),
  // map?/via? (a square through a portal, world-map Task 10),
  // url? (the relay; default this host), resumeSeat? (a BACK link),
  // mode?/coolTicks? (a conquest room by code), worldOpts? (test harness
  // only: extra world options of a room this page creates)}
  async play(pick){
    const o = this.#o, s = o.state, shell = o.shell;
    await this.leave();
    o.lobby.setRefused("");
    if (pick.kind === "solo"){
      await shell.loadMap(o.fetch);   // the URL's map (not a square's)
      await this.soloNow(pick.seed).start();
      return;
    }
    let room;
    let loop = null;
    const net = o.createRelayNet({
      url: pick.url || o.relay.url,
      id: shell.cid, rulesHex: o.relay.rulesHex, plugins: o.relay.plugins, warm: s.takeWarm(),
      isLive: () => !!(loop && loop.live()),
      onSignal: (m) => o.onSignal(m),
      onTransit: (m) => o.onTransit(m),
      onMap: (m) => o.onMap(m),   // world-map Task 11: my world map
    });
    /* world-map Task 6: MY MAZE is the home square — its code, and its form
       loaded before the world is built; any other room uses the URL's map */
    const sq = pick.kind === "maze" ? await net.home().catch(() => null) : null;
    // (a square reached through a portal: its form, pick.map; world-map Task
    // 12: by code — the lobby, the alert bar, EXIT's watch — the room's own
    // map from the relay by code — listed in /rooms or not, final fix 3 — so
    // a square's room is not built on the URL's map)
    const rows = byCode(pick) ? await shell.fetchRoomMap(o.fetch, pick.code) : null;
    await shell.loadMap(o.fetch, sq && sq.map ? sq.map : roomMapOf(pick, rows));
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
    if (o.alertBar.code() === s.curCode) o.alertBar.hide();
    if (shell.mapFile()) room.opts.map = shell.mapFile();

    loop = o.createLoop({ core: o.core, net, render: o.render, hud: o.huds, inputs: o.inputs(), room,
                          makeWorld: o.makeWorld, replay: o.replay, hooks: o.hooksFor(net) });
    s.cur = { loop, net };
    try { await loop.start(); }
    catch (e){
      if (s.cur && s.cur.net === net){ o.lobby.setRefused(String(e.message || e)); o.lobby.open(); }
    }
  }

  // ?dev=visit: my maze with a foreign visitor, all local. A conquest world
  // with 2 heroes (the win comes from play or a check); after own, hero 1 is
  // foreign and the visit bot walks it toward the patrols.
  devVisit(){
    const o = this.#o;
    const seed = soloSeed();
    const loop = o.createLoop({
      core: o.core, net: null, render: o.render, hud: o.huds, seed,
      inputs: [...o.inputs(), o.createBot({ policy: o.createVisitPolicy({ seed }) })],
      makeWorld: (sd) => o.makeWorld(sd, 2, { mode: "conquest" }),
      hooks: o.hooksFor(null),
    });
    o.state.cur = { loop, net: null };
    loop.start();
    loop.begin();
    return loop;
  }
}

export { forgetRoomUrl, soloSeed };
