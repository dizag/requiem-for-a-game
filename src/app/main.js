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
// B0 T16: the owner's command panel (COMMAND on a won maze I own, then the
// patrol panel), the owned maze's snapshots (the loop) and ?dev=visit — a
// local 2-hero conquest world, no relay, hero 1 walked by a bot once owned.
// Siege Task 19 (spec §7.2/§7.3): the mazes this tab owns (`mine`, from
// the relay's home / owned / lost) and its MY MAZE code (home.code: a new
// one after a loss); a lobby socket (openPresence) once it owns one, so the
// relay's alert reaches the lobby too; the alert bar (DEFEND = enter with
// the hero, WATCH = the commander outside); the commander = a watcher of a
// maze in `mine` (hooks.commander); an owner eaten in its maze leaves the
// seat (the relay's ATTACK_COOL starts) and watches it as commander.
import * as Core from "../core/index.js";
import { TEST_PLUGINS, registryWith } from "../plugins/index.js";
import { DEFAULTS } from "../config/numbers.js";
import { loadAssets } from "../adapters/assets-pixelnight/theme.js";
import { createCanvas2D } from "../adapters/render-canvas2d/render.js";
import { createHud, createAlertBar } from "../adapters/hud-dom/hud.js";
import { createKeys } from "../adapters/input-keys/keys.js";
import { createTouch } from "../adapters/input-touch/touch.js";
import { createRelayNet, openPresence, TRANSIT_T } from "../adapters/net-relay/relay-net.js";
import { createCommandPanel } from "../adapters/hud-dom/command-panel.js";
import { createBot } from "../adapters/input-bot/bot.js";
import { createVisitPolicy } from "./dev-visit.js";
import { replayBundle } from "../adapters/net-relay/catchup.js";
import { createLoop, defendPick, exitPick } from "./loop.js";
import { bindPageClose } from "./page-close.js";
import { createLobby } from "./lobby.js";
import { createShell, byCode, roomMapOf } from "./shell.js";
import { setLang, t } from "../lang/index.js";
import { createPortalController } from "./portal/controller.js";
import { createPortalView } from "./portal/view.js";
import { createWorldMapController } from "./worldmap/controller.js";
import { createWorldMapView } from "./worldmap/view.js";
import WORLD from "../config/world.json" with { type: "json" };

// ?lang=bg picks the language of every on-screen text (English otherwise);
// set before any adapter builds its labels. Nothing is kept on disk.
setLang(new URLSearchParams(location.search).get("lang"));

const STD_IDS = Core.STD_PLUGINS.map((p) => p.id);
// Test config only (net §8.1): ?plugins=<id,...> adds test plugins (ids of
// TEST_PLUGINS, others ignored) after the standard set, for the rooms this
// page creates and joins. Without it the set is STD_PLUGINS, as before.
const TEST_IDS = (new URLSearchParams(location.search).get("plugins") || "").split(",")
  .filter((id, i, a) => Object.hasOwn(TEST_PLUGINS, id) && a.indexOf(id) === i);
const PLUGIN_REG = TEST_IDS.length
  ? registryWith(await Promise.all(TEST_IDS.map((id) =>
      import("../../" + TEST_PLUGINS[id]).then((m) => m.default))))
  : Core.REGISTRY;
const PLUGIN_IDS = [...STD_IDS, ...TEST_IDS];          // the set behind RULES_HEX
// state machine Task 17: the world's numbers are in the rules id; the page
// and the relay (net-server.js rulesHexOf) both hash config.json's DEFAULTS
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.pluginsFor(PLUGIN_IDS, PLUGIN_REG)), DEFAULTS) >>> 0)
  .toString(16).padStart(8, "0");
const $ = (id) => document.getElementById(id);

const shell = createShell({ fnv1a: Core.fnv1a, search: location.search });

// A ?room= link's relay socket is already connecting: index.html opened
// it (window.__PAC_WARM = {url, ws, open}) before the module graph ran, as
// the old page's classic scripts connected before load. Without it the
// seat landed ~10-20 ms later, and a gate polling on a 0.5 s grid saw a
// world 10 ticks further on. The first room open adopts it (relay-net
// opts.warm: same url only, its handshake starts once); a page with no
// room (or a blank one, or ?dev=visit) closes it.
const ROOM_URL = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room";
let warm = window.__PAC_WARM || null;
window.__PAC_WARM = null;
// (?dev=visit wins over ?room=: no room is opened, so the socket closes too)
if (warm && (!shell.params.room || shell.params.dev === "visit")){
  try { warm.ws.close(); } catch (e){}
  warm = null;
}
function takeWarm(){ const w = warm; warm = null; return w; }

// Maps are data (maps-are-data): the page waits for its map file (the
// ?maze= one, else the default of src/config/maps.json) before any world
// is built. The plugins' view modules load in the background: the
// renderer looks a view up per frame and skips one not loaded yet.
await shell.loadMap(fetch.bind(globalThis));

const views = {};
for (const p of Core.STD_PLUGINS)
  if (p.view) import(p.view).then((m) => { views[p.id] = m; },
                                  (e) => { console.error("view " + p.id + ": " + e); });
const render = createCanvas2D({ assets: loadAssets(), views, t });
render.mount($("cv"));
const hud = createHud($("stage"));

// client px -> canvas px (the canvas is scaled by CSS)
function canvasPx(cx, cy){
  const cv = $("cv"), r = cv.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return [(cx - r.left) * cv.width / r.width, (cy - r.top) * cv.height / r.height];
}
const panel = createCommandPanel({
  root: $("cmd"), surface: $("cv"),
  toWorld(cx, cy){
    const v = cur && cur.loop.view(), p = canvasPx(cx, cy);
    return v && p ? render.toWorld(v, p[0], p[1]) : null;
  },
});
// the HUD the loop sees: the text HUD and the panel, one View per frame
const huds = {
  update(v, info){ hud.update(v, info); panel.update(v, info); },
  dispose(){},
};

let lobby = null;
const keys = createKeys(window, { enabled: () => !(lobby && lobby.isOpen()) });
const touch = createTouch({ left: $("bl"), right: $("br"), surface: $("cv") },
                          { bothMs: DEFAULTS.BOTH_THUMBS_MS });

// world options: the room's rules (its worldOpts and plugin ids as they
// are, net §6.8), then the URL's map and the room's facts; a missing or
// broken map throws (maps-are-data: no generator to fall back to)
function makeWorld(seed, n, r){
  const opts = { ...(r || {}), seed: seed >>> 0, ...shell.mapOpts() };
  if (n > 1) opts.nHeroes = n;
  // the room's plugin ids, from this page's registry (a test plugin too)
  if (Array.isArray(opts.plugins) && opts.plugins.every((p) => typeof p === "string"))
    opts.plugins = Core.pluginsFor(opts.plugins, PLUGIN_REG);
  return Core.createWorld(opts);
}

let cur = null;            // {loop, net}
let owned = false;
let lastSnap = null;       // the last steward snap sent, {tick, hash} (for the checks)
// Siege Task 19: what the relay said this identity owns, its MY MAZE code,
// the room this session is in, the lobby socket
const mine = new Set();
let homeCode = "", curCode = "", presence = null;

function ensurePresence(){
  if (presence || !mine.size) return;
  presence = openPresence({ url: ROOM_URL, id: shell.cid, onMsg: onSignal });
}
// the relay's word on my mazes (any socket: a room's or the lobby's)
function onSignal(m){
  if (!m) return;
  if (m.t === "home"){
    if (typeof m.code === "string" && m.code) homeCode = m.code;
    if (m.owned && homeCode){ mine.add(homeCode); owned = true; }
  } else if (m.t === "owned" && m.code){
    mine.add(m.code);
    if (m.code === homeCode) owned = true;
  } else if (m.t === "lost" && m.code){
    mine.delete(m.code);
    if (alertBar.code() === m.code) alertBar.hide();
    // my MY MAZE went: the relay has a new starter code for me
    if (m.code === homeCode){ owned = false; homeCode = ""; if (presence) presence.home(); }
  } else if (TRANSIT_T.has(m.t)){
    portal.onTransit(m);        // world-map Task 10 (R14): the lobby's socket
    return;
  } else if (m.t === "alert" && m.code){
    mine.add(m.code);
    if (!(cur && cur.net && curCode === m.code)) alertBar.show(m.code, m.n | 0);
  } else return;
  ensurePresence();
  if (lobby){ lobby.setMine(mine, homeCode); lobby.setOwned(owned); }
}

// a session closing: the last seat's steward sends its exit and snap first
function saveOwned(c){
  if (c.loop.saveOwned()) lastSnap = c.loop.snaps().last;
}

async function leave(){
  if (cur) portal.stayEnd();    // R12: the stay's points before the close
  const c = cur; cur = null;
  if (!c) return;
  saveOwned(c);
  c.loop.stop();
  curCode = "";
  if (c.net){
    owned = owned || !!c.net.status().owned;
    // siege В4: dead after my hero died, so the relay's cool counts from it
    const dead = c.loop.deadMs();
    await c.net.close(dead === null ? undefined : { dead });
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
      portal.stayEnd();         // R12: every outcome reports the stay
      // a live room keeps the tab (the old openEndMenu); a dead one, a
      // won maze or a solo round goes back to the list
      const st = net ? net.status() : null;
      const w = cur && cur.loop.world();
      // my won maze stays on its win screen: COMMAND (the panel) is there
      if (w && w.cq && w.state === "win" && w.conquered && cur.loop.seat() === w.ownerSeat &&
          (!net || (!st.dead && !st.watch))) return;
      if (net && !st.dead && !(w && w.cq && w.state === "win") && cur && cur.loop.live()) return;
      lobby.setOwned(owned || !!(st && st.owned));
      lobby.open();
    },
    onExit(){
      // the owner eaten in its maze: off the seat (the relay cools it),
      // on as the commander outside; anyone else back to the list
      const c = cur;
      const pick = c ? exitPick(net, c.loop.world(), c.loop.seat(), curCode) : null;
      if (pick){ play(pick); return; }
      // world-map Task 10 (spec "Смърт"): dead outside my home square -> home
      if (portal.died()) return;
      exitRoom();
    },
    commander: () => !!net && !!curCode && mine.has(curCode),
    onDead(msg){ lobby.setRefused(msg); lobby.open(); },
    owned: () => owned,
    panelOpen: () => panel.isOpen(),
    hidden: () => document.hidden,
    // world-map Task 10: the portal controller's readout, once per frame
    frame: () => { if (net && cur && cur.net === net) portal.frame(portalReadout(net)); },
    away: () => !!net && portal.away(),
  };
}

// world-map Task 10: what the portal controller reads of the session
function portalReadout(net){
  const w = cur.loop.world(), seat = cur.loop.seat(), st = net.status();
  const ps = w && w.layerState && w.layerState.portals;
  const h = w && seat >= 0 ? w.heroes[seat] : null;
  return { net, code: curCode, home: homeCode, seat, opened: cur.loop.opened(),
           parked: (ps && ps.parked) || {}, score: h ? h.score | 0 : 0, dead: !!st.dead };
}

// a solo session at once (no await: the harness's init/start need the
// world in the same call); a room still open is closed in the background
function soloNow(seed){
  if (cur){ const c = cur; cur = null; saveOwned(c); c.loop.stop(); if (c.net) c.net.close(); }
  const loop = createLoop({ core: Core, net: null, render, hud: huds, inputs: [keys, touch, panel],
                            seed: seed != null ? seed >>> 0 : soloSeed(),
                            makeWorld, hooks: hooks(null) });
  cur = { loop, net: null };
  return loop;
}

// pick: {kind: "solo"|"maze"|"create"|"join"|"watch", code?, seed? (solo),
// map?/via? (a square through a portal, world-map Task 10),
// url? (the relay; default this host), resumeSeat? (a BACK link),
// mode?/coolTicks? (a conquest room by code), worldOpts? (test harness
// only: extra world options of a room this page creates)}
async function play(pick){
  await leave();
  lobby.setRefused("");
  if (pick.kind === "solo"){
    await shell.loadMap(fetch.bind(globalThis));   // the URL's map (not a square's)
    await soloNow(pick.seed).start();
    return;
  }
  let room;
  // the page's world options for a room it creates (net §6.8: an envelope
  // the relay returns unchanged; createWorld checks and clamps them)
  const conquestOpts = (cool) => ({ mode: "conquest", ...(cool ? { coolTicks: cool } : {}) });
  let loop = null;
  const net = createRelayNet({
    url: pick.url || ROOM_URL,
    id: shell.cid, rulesHex: RULES_HEX, plugins: PLUGIN_IDS, warm: takeWarm(),
    isLive: () => !!(loop && loop.live()),
    onSignal,
    onTransit: (m) => portal.onTransit(m),
    onMap: (m) => worldMap.onMap(m),   // world-map Task 11: my world map
  });
  /* world-map Task 6: MY MAZE is the home square — its code, and its form
     loaded before the world is built; any other room uses the URL's map */
  const sq = pick.kind === "maze" ? await net.home().catch(() => null) : null;
  // (a square reached through a portal: its form, pick.map; world-map Task
  // 12: by code — the lobby, the alert bar, EXIT's watch — the room's own
  // map from the relay by code — listed in /rooms or not, final fix 3 — so
  // a square's room is not built on the URL's map)
  const rows = byCode(pick) ? await shell.fetchRoomMap(fetch.bind(globalThis), pick.code) : null;
  await shell.loadMap(fetch.bind(globalThis), sq && sq.map ? sq.map : roomMapOf(pick, rows));
  if (pick.kind === "maze")
    room = { code: (sq && sq.code) || homeCode || shell.conquestCode(),
             opts: { create: true, mode: "conquest",
                     worldOpts: conquestOpts(shell.params.cool) } };
  else room = { code: pick.code, opts: { create: pick.kind === "create", watch: pick.kind === "watch",
                ...(pick.mode === "conquest" ? { mode: "conquest" } : {}),
                worldOpts: { ...(pick.worldOpts || {}),
                             ...(pick.mode === "conquest" ? conquestOpts(pick.coolTicks) : {}) },
                ...(pick.resumeSeat != null ? { resumeSeat: pick.resumeSeat } : {}),
                ...(pick.via ? { via: pick.via } : {}) } };
  room.opts.nick = shell.myNick();
  curCode = String(room.code).split("@")[0];
  if (alertBar.code() === curCode) alertBar.hide();
  if (shell.mapFile()) room.opts.map = shell.mapFile();

  loop = createLoop({ core: Core, net, render, hud: huds, inputs: [keys, touch, panel], room,
                      makeWorld, replay: replayBundle, hooks: hooks(net) });
  cur = { loop, net };
  try { await loop.start(); }
  catch (e){
    if (cur && cur.net === net){ lobby.setRefused(String(e.message || e)); lobby.open(); }
  }
}

// ?dev=visit: my maze with a foreign visitor, all local. A conquest world
// with 2 heroes (the win comes from play or a check); after own, hero 1 is
// foreign and the visit bot walks it toward the patrols.
function devVisit(){
  const seed = soloSeed();
  const loop = createLoop({
    core: Core, net: null, render, hud: huds, seed,
    inputs: [keys, touch, panel, createBot({ policy: createVisitPolicy({ seed }) })],
    makeWorld: (s) => makeWorld(s, 2, { mode: "conquest" }),
    hooks: hooks(null),
  });
  cur = { loop, net: null };
  loop.start();
  loop.begin();
  return loop;
}

// the alert bar (every screen, over the lobby too): DEFEND enters with the
// hero (my MY MAZE code: MY MAZE), WATCH watches as the commander
const alertBar = createAlertBar(document, {
  onDefend(code){ lobby.close(); play(defendPick(code, homeCode)); },
  onWatch(code){ lobby.close(); play({ kind: "watch", code, mode: "conquest" }); },
});
// world-map Task 10: the portal's panels and the owner's transit notices
const portalView = createPortalView({ panel: $("portal"), notes: $("transitNotes") },
  { pick: (id) => portal.pick(id), unleash: (code, seat) => portal.unleash(code, seat) });
const portal = createPortalController({
  view: portalView, world: WORLD,
  app: {
    cmd: (c) => !!cur && cur.loop.cmd(c),
    close: () => leave(),
    // the neighbour square through the portal (via: R2/R3); a refusal
    // comes back as its key. The old session dies with its seat out
    // (portalOut) and its onDead opens the list: the new room closes it,
    // as home does (Task 12's gate)
    async join(to, via){
      lobby.close();
      await play({ kind: "join", code: to.code, mode: "conquest", map: to.map, via });
      const st = cur && cur.net ? cur.net.status() : null;
      return { refused: st && st.dead ? st.refused : "" };
    },
    home: () => { lobby.close(); return play({ kind: "maze" }); },
    ownerNet: () => (cur && cur.net) || presence,
  },
});
// world-map Task 11: the world map (read-only) and its MAP button; the
// relay pushes {t:"map"} on an entry and an owner change, opening asks again
const worldMapView = createWorldMapView({ root: $("worldMap"), toggle: $("mapBtn") },
  { cellPx: DEFAULTS.WORLDMAP_CELL_PX, palette: loadAssets().get("worldmap"),
    onToggle: () => worldMap.toggle() });
const worldMap = createWorldMapController({
  view: worldMapView, ask: () => !!(cur && cur.net) && cur.net.map(),
});
lobby = createLobby({ root: $("menu"), shell, fetch: fetch.bind(globalThis), onPick: play,
  // the list says the alerted maze has no attackers left: the alert is over
  onRooms(l){
    const c = alertBar.code(), r = c && l.find((x) => x.code === c);
    if (r && r.kind === "owned" && !(r.attackers > 0)) alertBar.hide();
  } });
// a hidden tab is a pause, not a drop: the net keeps its peers on hold
// (keepalive) and the loop stops advancing (hooks.hidden)
document.addEventListener("visibilitychange", () => {
  if (cur && cur.net) cur.net.setHidden(document.hidden);
});
$("exit").addEventListener("click", () => { exitRoom(); });
// a tab close / reload / navigation: my owned maze sends its last snapshot
// on the still-open socket ("one send on close"; best effort)
bindPageClose(window, () => cur, (c) => { lastSnap = c.loop.snaps().last; });

// the hooks the browser checks read (no game state is kept outside cur);
// loop() / netApi() / exit() are for the test harness (src/harness/pac.js)
window.__PAC_APP = { world: () => cur && cur.loop.world(), seat: () => cur && cur.loop.seat(),
                     net: () => cur && cur.net && cur.net.status(), play, lobby,
                     loop: () => cur && cur.loop, netApi: () => cur && cur.net,
                     exit: exitRoom,
                     // a world point (cells) -> client px on the canvas
                     screenOf(wx, wy){
                       const v = cur && cur.loop.view(), cv = $("cv");
                       if (!v || !render.toScreen) return null;
                       const p = render.toScreen(v, wx, wy), r = cv.getBoundingClientRect();
                       if (!p) return null;
                       return [r.left + p[0] * r.width / cv.width, r.top + p[1] * r.height / cv.height];
                     },
                     lastSnap: () => lastSnap,
                     siege: () => ({ mine: [...mine], home: homeCode, cur: curCode,
                                     alert: alertBar.code(), presence: !!presence }),
                     solo: (seed) => { lobby.close(); const l = soloNow(seed); l.start(); return l; } };

if (shell.params.dev === "visit") devVisit();
else if (shell.params.room)
  play({ kind: "join", code: shell.params.room,
         ...(shell.params.seat >= 0 ? { resumeSeat: shell.params.seat } : {}) });
else lobby.open();
