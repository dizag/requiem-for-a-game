// src/app/admin/main.js — admin page Task 5: the controller. Wires the
// model (numberGroups, relayRows), the view (admin.html's templates) and
// the admin socket (openAdmin). Commands: login({pass}) opens a socket and
// logs in (a refusal goes back to the login screen with admin.why.<why>);
// logout() closes it. The password is passed straight to openAdmin and not
// kept here; nothing goes to storage or the URL.
// Task 6: after a login the maps section loads every map (maps.js
// loadMaps) and draws each one once at its start (a commander View of the
// card world, render-canvas2d/whole.js) with its facts.
import { NUMBERS, CONFIG } from "../../config/numbers.js";
import { numberGroups, relayRows } from "./model.js";
import { createView } from "./view.js";
import { openAdmin } from "../../adapters/net-relay/admin-socket.js";
import { STD_PLUGINS, TICK_MS } from "../../core/index.js";
import { buildView } from "../../core/view.js";
import { CELL as TERRAIN } from "../../core/layers/terrain.js";
import { cardWorld, mapFacts, mapMarks, factRows, loadMaps } from "./maps.js";
import { createWholeMap } from "../../adapters/render-canvas2d/whole.js";
import { loadAssets } from "../../adapters/assets-pixelnight/theme.js";
import { t } from "../../lang/index.js";

const URL_ROOM = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room";

let admin = null;                 // the open admin socket {relay, close}
let pending = false;

const assets = loadAssets();
// the plugins' view modules (bombs, towers…), as the game page loads them;
// one that fails to load is left out (its plugin draws nothing)
const views = {};
const viewsReady = Promise.all(STD_PLUGINS.filter((p) => p.view).map((p) =>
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
      const r = createWholeMap({ canvas, assets, views, t, portal: TERRAIN.PORTAL });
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
  Promise.all([loadMaps(fetch.bind(globalThis)), viewsReady]).then(([maps]) => {
    if (admin !== a) return;                 // logged out meanwhile
    view.maps(maps.map(mapCard), colourOf);
  });
}

const cmd = {
  login({ pass } = {}){
    if (pending || admin) return;
    pending = true;
    view.busy();
    openAdmin({
      url: URL_ROOM, pass,
      onRooms: (rows) => view.rooms(rows),
      onClose: (why) => { admin = null; view.showLogin(why); },
    }).then((a) => {
      pending = false;
      admin = a;
      view.showMain(numberGroups(CONFIG, NUMBERS), relayRows(a.relay), { tickMs: TICK_MS });
      showMaps(a);
    }, (why) => {
      pending = false;
      view.showLogin(why);
    });
  },
  logout(){
    if (admin) admin.close();
    admin = null;
    view.showLogin("");
  },
};

const view = createView(document, cmd);
view.showLogin("");
