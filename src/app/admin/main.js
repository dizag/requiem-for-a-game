// src/app/admin/main.js — admin page Task 5: the controller. Wires the
// model (numberGroups, relayRows), the view (admin.html's templates) and
// the admin socket (openAdmin). Commands: login({pass}) opens a socket and
// logs in (a refusal goes back to the login screen with admin.why.<why>);
// logout() closes it. Nothing goes to storage, the URL or the DOM.
// Task 6: after a login the maps section loads every map (maps.js
// loadMaps) and draws each one once at its start (a commander View of the
// card world, render-canvas2d/whole.js) with its facts.
// Task 7: the rooms list (model.js roomRow, on every adminRooms push) and
// watching one room live: watch({code}) closes the room watched now (loop
// stop + net close) and opens the new one on a socket of its own — the
// relay-net adapter with the admin option (it logs in, then joins as a
// watcher with no id) driving the game's loop (no inputs, the commander
// View = every ghost) on the whole-map renderer, the seats' names from
// {t:"names"}. The transitions are model.js watchStep (pick / gone / fail
// / stop). The password stays in this module's memory (`pass`) while
// logged in, for those watch sockets; logout drops it.
// Admin world map: the world map on top (world-map.js on the players' map
// view, every square, no fog; the relay pushes {t:"adminMap"}); a click on a
// taken or busy square watches its room as a rooms-row click does (no room
// or an unwatchable one: a note under the map); the watch carries the square
// card (watch-card.js, card-view.js): the square, the maze, live rows.
import { NUMBERS, CONFIG, DEFAULTS } from "../../config/numbers.js";
import { numberGroups, relayRows, WATCH0, watchStep, roomRow } from "./model.js";
import { createView } from "./view.js";
import { openAdmin } from "../../adapters/net-relay/admin-socket.js";
import * as Core from "../../core/index.js";
import { createRelayNet } from "../../adapters/net-relay/relay-net.js";
import { replayBundle } from "../../adapters/net-relay/catchup.js";
import { createLoop } from "../loop.js";
import { buildView } from "../../core/view.js";
import { CELL as TERRAIN } from "../../core/layers/terrain.js";
import { cardWorld, mapFacts, mapMarks, factRows, loadMaps } from "./maps.js";
import { createWholeMap } from "../../adapters/render-canvas2d/whole.js";
import { loadAssets } from "../../adapters/assets-pixelnight/theme.js";
import { DRAW } from "../../adapters/assets-pixelnight/artifacts.js";
import { t } from "../../lang/index.js";
import { createWorldMapView } from "../worldmap/view.js";
import { createAdminWorldMap } from "./world-map.js";
import { createWatchCard } from "./watch-card.js";
import { createCardView } from "./card-view.js";

const URL_ROOM = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room";

let admin = null;                 // the open admin socket {relay, close}
let pending = false;
let pass = "";                    // the admin password, in memory while logged in
let rows = [];                    // the relay's last room list (adminRows)
let watchSt = WATCH0;             // model.js watchStep state
let cur = null;                   // the watch now: {loop, net, render}
let mapsP = null;                 // this login's loadMaps (the watch reads its layouts)

// the rules id, as the game page and the relay compute it (net-server.js
// STD_RULES_HEX): a page with other numbers is refused.rules, not drifting
const STD_IDS = Core.STD_PLUGINS.map((p) => p.id);
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.pluginsFor(STD_IDS, Core.REGISTRY)), DEFAULTS) >>> 0)
  .toString(16).padStart(8, "0");

const assets = loadAssets();
// the plugins' view modules (bombs, towers…), as the game page loads them;
// one that fails to load is left out (its plugin draws nothing)
const views = {};
const viewsReady = Promise.all(Core.STD_PLUGINS.filter((p) => p.view).map((p) =>
  import(p.view).then((m) => { views[p.id] = m; }, (e) => { console.error("view " + p.id + ": " + e); })));

// ---- admin world map ----
const cardView = createCardView(document);
const watchCard = createWatchCard({ card: cardView, factsOf: (layout) => mapFacts(cardWorld(layout)) });
let pickNote = { key: "", params: undefined };     // the last square click's note
let world = null;
const worldView = createWorldMapView({ root: document.getElementById("worldMap") }, {
  cellPx: DEFAULTS.WORLDMAP_CELL_PX, palette: assets.get("worldmap"), onToggle(){},
  onClick: (x, y) => world.pick(x, y) });
const showWorldNote = () => cardView.worldNote(...(world.empty() ? ["admin.world.none"] : [pickNote.key, pickNote.params]));
function onWorld(m){ world.onMap(m); watchCard.map(m); showWorldNote(); }
const noteFor = (key, params) => { pickNote = { key, params }; showWorldNote(); };
// a picked square's room (the rooms list row): none, unwatchable, watchable
const PICK = [
  [(row) => !row, (sq) => noteFor("admin.world.noRoom", { code: sq.code })],
  [(row) => row.watchable !== true, (sq, row) => noteFor("admin.world.cantWatch",
                                                         { code: sq.code, why: roomRow(row, watchSt).note })],
  [() => true, (sq) => { noteFor(""); cmd.watch({ code: sq.code }); cardView.reveal(); }],
];
function pickSquare(sq){
  const row = rows.find((r) => r.code === sq.code);
  PICK.find(([hit]) => hit(row))[1](sq, row);
}
world = createAdminWorldMap({ view: worldView, cellPx: DEFAULTS.WORLDMAP_CELL_PX, onPick: pickSquare });
const stateOf = (code) => (rows.find((r) => r.code === code) || {}).state;

// a theme colour by its path ("palette.seat.1" = assets palette.seat[1])
function colourOf(path){
  const [name, ...rest] = path.split(".");
  return rest.reduce((o, k) => (o == null ? undefined : o[k]), assets.get(name));
}

// one map card: its facts and paint(canvas), or why there are none
function mapCard(m){
  const card = { name: m.name, file: m.file, aliases: m.aliases, isDefault: m.isDefault,
                 rows: null, why: "", paint: null };
  if (m.layout === null) return { ...card, why: t("admin.maps.missing") };
  try {
    const w = cardWorld(m.layout);
    const v = buildView(w, 0, { commander: true });
    const marks = mapMarks(w);
    const paint = (canvas) => {
      const r = createWholeMap({ canvas, assets, views, t, portal: TERRAIN.PORTAL, sprites: DRAW });
      r.setMarks(marks);
      r.frame(v, 0);
      r.dispose();
    };
    return { ...card, rows: factRows(mapFacts(w)), paint };
  } catch (e){
    return { ...card, why: t("admin.maps.bad", { why: e.message }) };
  }
}

function showMaps(a){
  view.mapsLoading();
  mapsP = loadMaps(fetch.bind(globalThis));
  Promise.all([mapsP, viewsReady]).then(([maps]) => {
    if (admin !== a) return;                 // logged out meanwhile
    view.maps(maps.map(mapCard), colourOf);
  });
}

// ---- Task 7: the rooms list and the watch ----

function showRooms(){ view.rooms(rows.map((r) => roomRow(r, watchSt))); }

// the map a room names: its file (the join's map is the file name), its name
// or a short name (case aside); "" = the default
function mapOf(maps, name){
  const n = String(name || "").toLowerCase();
  const BY = {
    true: (m) => m.isDefault,
    false: (m) => [m.name, m.file, ...m.aliases].some((a) => String(a).toLowerCase() === n),
  };
  return maps.find(BY[n === ""]) || null;
}

// the watch now stops: its loop first (no frame on a closing net), then
// its renderer, then its socket
function closeWatch(){
  const c = cur; cur = null;
  if (!c) return;
  watchCard.close();
  world.watched("");
  // a watch ended before its parts were made (no map) has only some
  if (c.loop) c.loop.stop();
  if (c.render) c.render.dispose();
  if (c.net) c.net.close();
}
// the watch `c` ended (ev: a watchStep event); a watch already replaced is not
function endWatch(c, ev){
  if (cur !== c) return;
  closeWatch();
  watchSt = watchStep(watchSt, ev);
  view.watchEnded(watchSt.note, watchSt.params);
  showRooms();
}

function makeWorldFor(layout){
  return (seed, n, r) => {
    const o = { ...(r || {}), seed: seed >>> 0, layout };
    if (n > 1) o.nHeroes = n;
    if (Array.isArray(o.plugins) && o.plugins.every((p) => typeof p === "string"))
      o.plugins = Core.pluginsFor(o.plugins, Core.REGISTRY);
    return Core.createWorld(o);
  };
}

async function openWatch(st, row){
  const c = { loop: null, net: null, render: null, names: [] };
  cur = c;
  view.watching(st.code, st.map);
  showRooms();
  const [maps] = await Promise.all([mapsP, viewsReady]);
  if (cur !== c) return;
  const m = mapOf(maps, st.map);
  if (!m || m.layout === null){ endWatch(c, { k: "fail", note: "admin.watch.noMap", params: { map: st.map } }); return; }
  watchCard.open(st.code, m.layout, world.last());
  world.watched(st.code);
  c.render = createWholeMap({ assets, views, t, portal: TERRAIN.PORTAL, sprites: DRAW });
  c.render.mount(view.watchCanvas());
  c.net = createRelayNet({ url: URL_ROOM, id: "", admin: pass, rulesHex: RULES_HEX, plugins: STD_IDS,
                           onNames: (names) => { c.names = names; c.render.setNames(names); } });
  const hud = { update: (v, info) => { view.watchStatus(info.net); watchCard.live(v, c.names, stateOf(st.code)); },
                dispose(){} };
  c.loop = createLoop({
    core: Core, net: c.net, render: c.render, hud, inputs: [],
    room: { code: st.code, opts: { watch: true, map: row.map || "", nick: "",
                                   ...(row.mode === "conquest" ? { mode: "conquest" } : {}) } },
    makeWorld: makeWorldFor(m.layout), replay: replayBundle,
    hooks: { commander: () => true, onDead: () => endWatch(c, { k: "gone", status: c.net.status() }) },
  });
  c.loop.start().catch((e) => {
    if (c.net.status().dead) { endWatch(c, { k: "gone", status: c.net.status() }); return; }
    console.error("admin watch " + st.code + ": " + ((e && e.stack) || e));
    endWatch(c, { k: "fail", note: "admin.watch.broken" });
  });
}

const cmd = {
  login({ pass: pass0 } = {}){
    if (pending || admin) return;
    pending = true;
    view.busy();
    openAdmin({
      url: URL_ROOM, pass: pass0,
      onRooms: (list) => { rows = list; showRooms(); },
      onMap: onWorld,
      onClose: (why) => { stopAll(); view.showLogin(downing ? "down" : why); downing = false; },
      onDown,
    }).then((a) => {
      pending = false;
      admin = a;
      pass = String(pass0 || "");
      view.showMain(numberGroups(CONFIG, NUMBERS), relayRows(a.relay),
                    { tickMs: Core.TICK_MS, listMs: a.relay && a.relay.listMs });
      showMaps(a);
      view.powerNote("");
    }, (why) => {
      pending = false;
      view.showLogin(why);
    });
  },
  logout(){
    stopAll();
    view.showLogin("");
  },
  // a rooms-list row clicked: watch that room (model.js watchStep pick)
  watch({ code } = {}){
    const row = rows.find((r) => r.code === code);
    if (!row || !admin) return;
    const next = watchStep(watchSt, { k: "pick", row });
    if (next === watchSt) return;
    closeWatch();
    watchSt = next;
    openWatch(next, row);
  },
  // owner 2026-12-13: the relay's stop buttons: ask first (the dialog), then send
  askRestart(){ asking = "restart"; view.confirm(asking); },
  askWipe(){ asking = "wipe"; view.confirm(asking); },
  no(){ asking = ""; view.confirmClose(); },
  yes(){
    const kind = asking;
    asking = "";
    view.confirmClose();
    if (!admin || !Object.hasOwn(POWER_MSG, kind)) return;
    view.powerNote("admin.power.going." + kind, { squares: "…", records: "…" }, true);
    admin.send(POWER_MSG[kind]);
  },
  stopWatch(){
    closeWatch();
    watchSt = watchStep(watchSt, { k: "stop" });
    view.watchEnded("");
    showRooms();
  },
};

// owner 2026-12-13: what each stop button sends, and the relay's answer
const POWER_MSG = Object.freeze({ restart: { t: "adminRestart" }, wipe: { t: "adminWipe", sure: true } });
let asking = "";                  // the dialog's question: "" | restart | wipe
let downing = false;              // the relay said it goes down: its drop reads "restarting"
function onDown(m){
  if (m.ok === true){
    downing = true;
    view.powerNote("admin.power.going." + m.what, { squares: m.squares, records: m.records }, true);
    return;
  }
  view.powerNote("admin.power.why." + (m.why || "store"), undefined, false);
}

// logged out (the page's logout or the list socket's drop): the watch, the
// list socket and the password go
function stopAll(){
  closeWatch();
  watchSt = WATCH0;
  rows = [];
  pass = "";
  mapsP = null;
  pickNote = { key: "", params: undefined };
  world.onMap({ t: "adminMap", squares: [] });       // the pulse stops with the map
  if (admin) admin.close();
  admin = null;
  view.watchEnded("");
}

const view = createView(document, cmd);
view.showLogin("");
