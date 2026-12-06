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
  const c = { loop: null, net: null, render: null };
  cur = c;
  view.watching(st.code, st.map);
  showRooms();
  const [maps] = await Promise.all([mapsP, viewsReady]);
  if (cur !== c) return;
  const m = mapOf(maps, st.map);
  if (!m || m.layout === null){ endWatch(c, { k: "fail", note: "admin.watch.noMap", params: { map: st.map } }); return; }
  c.render = createWholeMap({ assets, views, t, portal: TERRAIN.PORTAL, sprites: DRAW });
  c.render.mount(view.watchCanvas());
  c.net = createRelayNet({ url: URL_ROOM, id: "", admin: pass, rulesHex: RULES_HEX, plugins: STD_IDS,
                           onNames: (names) => c.render.setNames(names) });
  const hud = { update: (v, info) => view.watchStatus(info.net), dispose(){} };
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
      onClose: (why) => { stopAll(); view.showLogin(why); },
    }).then((a) => {
      pending = false;
      admin = a;
      pass = String(pass0 || "");
      view.showMain(numberGroups(CONFIG, NUMBERS), relayRows(a.relay),
                    { tickMs: Core.TICK_MS, listMs: a.relay && a.relay.listMs });
      showMaps(a);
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
  stopWatch(){
    closeWatch();
    watchSt = watchStep(watchSt, { k: "stop" });
    view.watchEnded("");
    showRooms();
  },
};

// logged out (the page's logout or the list socket's drop): the watch, the
// list socket and the password go
function stopAll(){
  closeWatch();
  watchSt = WATCH0;
  rows = [];
  pass = "";
  mapsP = null;
  if (admin) admin.close();
  admin = null;
  view.watchEnded("");
}

const view = createView(document, cmd);
view.showLogin("");
