// src/app/main.js — the new page's wiring (B0 T14). The only place that
// picks the adapters: Pixel Night assets, the Canvas2D renderer (with the
// plugins' view modules), the DOM HUD, keys + touch input, and the relay
// Net for rooms. One session at a time: SOLO (a local world), MY MAZE
// (this tab's private conquest room), MY ROOM / JOIN / WATCH (classic
// rooms), or ?room=CODE straight from the link. Leaving a session closes
// its socket and its loop before the next one opens.
//
// Kept in the net adapter (not here): reconnect, BACK, the held seat, the
// leave message on close and the hidden-tab keepalive (setHidden).
// Not yet: the owned-maze commands and snapshots (Task 16) — the hook is
// net.status().owned, shown by the HUD and the lobby.
import * as Core from "../core/index.js";
import { loadAssets } from "../adapters/assets-pixelnight/theme.js";
import { createCanvas2D } from "../adapters/render-canvas2d/render.js";
import { createHud } from "../adapters/hud-dom/hud.js";
import { createKeys } from "../adapters/input-keys/keys.js";
import { createTouch } from "../adapters/input-touch/touch.js";
import { createRelayNet } from "../adapters/net-relay/relay-net.js";
import { replayBundle } from "../adapters/net-relay/catchup.js";
import { createLoop } from "./loop.js";
import { createLobby } from "./lobby.js";
import { createShell } from "./shell.js";

const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const $ = (id) => document.getElementById(id);

const shell = createShell({ fnv1a: Core.fnv1a, search: location.search });

// A ?room= link's relay socket is already connecting: index.html opened
// it (window.__PAC_WARM) before the module graph ran, as the old page's
// classic scripts connected before load. Without it the seat landed
// ~10-20 ms later, and a gate polling on a 0.5 s grid saw a world 10
// ticks further on. The first room open to the same URL adopts the
// socket (WarmWS); any other URL closes it.
const ROOM_URL = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room";
let warm = window.__PAC_WARM || null;
window.__PAC_WARM = null;
if (!warm && shell.params.room){ try { warm = new WebSocket(ROOM_URL); } catch (e){ warm = null; } }
function WarmWS(u){
  const w = warm; warm = null;
  if (w && u === ROOM_URL && w.readyState <= 1){
    // already open: its open event is gone, so call the handler the net
    // attaches in the same synchronous step, right after construction
    if (w.readyState === 1) queueMicrotask(() => { if (w.onopen) w.onopen(); });
    return w;
  }
  if (w) w.close();
  return new WebSocket(u);
}

// Only a ?map= file link waits for its file. Otherwise this module runs to
// the end in one go, so the page's load event comes after a ?room= link
// has sent its join, as on the old page (its classic scripts connected
// before load). The plugins' view modules load in the background: the
// renderer looks a view up per frame and skips one not loaded yet.
if (shell.params.file) await shell.loadMap(fetch.bind(globalThis));

const views = {};
for (const p of Core.STD_PLUGINS)
  if (p.view) import(p.view).then((m) => { views[p.id] = m; },
                                  (e) => { console.error("view " + p.id + ": " + e); });
const render = createCanvas2D({ assets: loadAssets(), views });
render.mount($("cv"));
const hud = createHud($("stage"));

let lobby = null;
const keys = createKeys(window, { enabled: () => !(lobby && lobby.isOpen()) });
const touch = createTouch({ left: $("bl"), right: $("br"), surface: $("cv") });

// world options: the URL's map, then the room's rules; a broken layout
// falls back to the generator (the old newWorld) and says so
function makeWorld(seed, n, r){
  const opts = { seed: seed >>> 0, ...shell.mapOpts() };
  if (n > 1) opts.nHeroes = n;
  if (r && r.mode) opts.mode = r.mode;
  if (r && r.coolTicks) opts.coolTicks = r.coolTicks;
  try { return Core.createWorld(opts); }
  catch (e){ delete opts.layout; return Core.createWorld(opts); }
}

let cur = null;            // {loop, net}
let owned = false;

async function leave(){
  const c = cur; cur = null;
  if (!c) return;
  c.loop.stop();
  if (c.net){
    owned = owned || !!c.net.status().owned;
    await c.net.close();
  }
}

// leaving a room drops ?room= / ?seat= from the address (the old netExit's
// history.replaceState): a reload opens the list, not the room again
function forgetRoomUrl(){
  try {
    const u = new URL(location.href);
    if (!u.searchParams.has("room") && !u.searchParams.has("seat")) return;
    u.searchParams.delete("room"); u.searchParams.delete("seat");
    history.replaceState(null, "", u.pathname + u.search + u.hash);
  } catch (e){}
}
function exitRoom(){
  forgetRoomUrl();
  return leave().then(() => lobby.open());
}

function soloSeed(){
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

function hooks(net){
  return {
    onEnd(){
      // a live room keeps the tab (the old openEndMenu); a dead one, a
      // won maze or a solo round goes back to the list
      const st = net ? net.status() : null;
      const w = cur && cur.loop.world();
      if (net && !st.dead && !(w && w.cq && w.state === "win") && cur && cur.loop.live()) return;
      lobby.setOwned(owned || !!(st && st.owned));
      lobby.open();
    },
    onExit(){ exitRoom(); },
    onDead(msg){ lobby.setRefused(msg); lobby.open(); },
    owned: () => owned,
    hidden: () => document.hidden,
  };
}

// a solo session at once (no await: the harness's init/start need the
// world in the same call); a room still open is closed in the background
function soloNow(seed){
  if (cur){ const c = cur; cur = null; c.loop.stop(); if (c.net) c.net.close(); }
  const loop = createLoop({ core: Core, net: null, render, hud, inputs: [keys, touch],
                            seed: seed != null ? seed >>> 0 : soloSeed(),
                            makeWorld, hooks: hooks(null) });
  cur = { loop, net: null };
  return loop;
}

// pick: {kind: "solo"|"maze"|"create"|"join"|"watch", code?, seed? (solo),
// url? (the relay; default this host), resumeSeat? (a BACK link),
// mode?/coolTicks? (a conquest room by code)}
async function play(pick){
  await leave();
  lobby.setRefused("");
  if (pick.kind === "solo"){
    await soloNow(pick.seed).start();
    return;
  }
  let room;
  if (pick.kind === "maze")
    room = { code: shell.conquestCode(), opts: { create: true, mode: "conquest",
             ...(shell.params.cool ? { coolTicks: shell.params.cool } : {}) } };
  else room = { code: pick.code, opts: { create: pick.kind === "create", watch: pick.kind === "watch",
                ...(pick.mode === "conquest" ? { mode: "conquest" } : {}),
                ...(pick.coolTicks ? { coolTicks: pick.coolTicks } : {}),
                ...(pick.resumeSeat != null ? { resumeSeat: pick.resumeSeat } : {}) } };
  room.opts.nick = shell.myNick();
  if (shell.params.map) room.opts.map = shell.params.map;

  let loop = null;
  const net = createRelayNet({
    url: pick.url || ROOM_URL,
    id: shell.cid, rulesHex: RULES_HEX, WebSocket: WarmWS,
    isLive: () => !!(loop && loop.live()),
  });
  loop = createLoop({ core: Core, net, render, hud, inputs: [keys, touch], room,
                      makeWorld, replay: replayBundle, hooks: hooks(net) });
  cur = { loop, net };
  try { await loop.start(); }
  catch (e){
    if (cur && cur.net === net){ lobby.setRefused(String(e.message || e)); lobby.open(); }
  }
}

lobby = createLobby({ root: $("menu"), shell, fetch: fetch.bind(globalThis), onPick: play });
// a hidden tab is a pause, not a drop: the net keeps its peers on hold
// (keepalive) and the loop stops advancing (hooks.hidden)
document.addEventListener("visibilitychange", () => {
  if (cur && cur.net) cur.net.setHidden(document.hidden);
});
$("exit").addEventListener("click", () => { exitRoom(); });

// the hooks the browser checks read (no game state is kept outside cur);
// loop() / netApi() / exit() are for the test harness (src/harness/pac.js)
window.__PAC_APP = { world: () => cur && cur.loop.world(), seat: () => cur && cur.loop.seat(),
                     net: () => cur && cur.net && cur.net.status(), play, lobby,
                     loop: () => cur && cur.loop, netApi: () => cur && cur.net,
                     exit: exitRoom,
                     solo: (seed) => { lobby.close(); const l = soloNow(seed); l.start(); return l; } };

if (shell.params.room)
  play({ kind: "join", code: shell.params.room,
         ...(shell.params.seat >= 0 ? { resumeSeat: shell.params.seat } : {}) });
else lobby.open();
