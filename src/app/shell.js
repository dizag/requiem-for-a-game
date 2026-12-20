// src/app/shell.js — the page's identity and URL options (B0 T14), from the
// old pac-rooms.js / pac-world.js / pac-loop.js / pac-net.js:
//  * the per-tab CID (crypto.randomUUID, else a time + random string; with
//    containers-login Task 10 the id book's id, set by useId) and the short
//    ID cut from it; the nick lives in memory only;
//  * MY MAZE's private code: "MAZE-" + fnv1a(CID) as 8 upper hex digits;
//  * MY ROOM's code: NICK (or GUEST) + "-" + 4 ID chars, a "-k" tail when
//    the list already holds it, "@4" seats;
//  * ?cool=<ticks> (1..9999999), ?room=CODE (direct entry; with ?seat=N,
//    0..15, the BACK link: resume that seat), ?maze= (a mazes/ file or an
//    alias from src/config/maps.json; none = its default map) — the map
//    declaration that travels in the join so a room with another map is
//    refused, not desynced. Maps are data (maps-are-data): every world is
//    built from a map file; the generator's ?maze=WxH and ?dots= are gone
//    (a WxH link loads no map and the world is not built);
//  * ?dev=visit (B0 T16): a local owned-maze visit, no relay;
//  * the /rooms list (never cached).
import MAPS from "../config/maps.json" with { type: "json" };

// the one map-name rule (src/config/maps.json names; tools/maps.cjs, the
// node loader the relay uses, applies the same strings)
const NAMES = Object.freeze({
  valid: new RegExp(MAPS.names.valid),
  gone: new RegExp(MAPS.names.gone),
  hasExt: new RegExp(MAPS.names.hasExt),
});
// review M8: a leading UTF-8 BOM is dropped (r.text() drops it already;
// kept here so the page and node load the same text by rule, not by luck)
const BOM = "\uFEFF";
const stripBom = (text) => (text.startsWith(BOM) ? text.slice(BOM.length) : text);

function makeCid(){
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return Date.now().toString(16) + "-" + String(Math.random()).slice(2, 12);
}

// an alias or an old name (maps.json renamed) -> the map's name now
const NAME_TO = { ...(MAPS.renamed || {}), ...MAPS.aliases };
// a name -> its name now: an alias or old name, with the extension too
// (tools/maps.cjs nameNow: the same rule)
function nameNow(mz){
  if (Object.hasOwn(NAME_TO, mz)) return NAME_TO[mz];
  const ext = MAPS.names.ext;
  const stem = mz.endsWith(ext) ? mz.slice(0, -ext.length) : null;
  return (stem !== null && Object.hasOwn(NAME_TO, stem)) ? NAME_TO[stem] + ext : mz;
}

// a map name -> its file under mazes/ ("" = not a valid map name)
function mapFileOf(raw){
  const mz = String(raw || "").trim().toLowerCase();
  if (!NAMES.valid.test(mz) || NAMES.gone.test(mz)) return "";
  const name = nameNow(mz);
  return NAMES.hasExt.test(name) ? name : name + MAPS.names.ext;
}

function readParams(search){
  const q = new URLSearchParams(search || "");
  const cool = q.get("cool") || "";
  const room = (q.get("room") || "").trim().toUpperCase();
  const mz = (q.get("maze") || "").trim().toLowerCase() || MAPS.default;
  const file = mapFileOf(mz), map = file;
  const st = q.get("seat");                // a BACK link (pac-loop.js URL_NET)
  const seat = /^\d{1,2}$/.test(st || "") && +st < 16 ? +st : -1;
  return {
    cool: /^[1-9][0-9]{0,6}$/.test(cool) ? +cool : 0,
    room, seat: room ? seat : -1, map, file,
    dev: q.get("dev") === "visit" ? "visit" : "",
  };
}

// world-map Task 12: an entry by code (join / watch: the lobby's rows, the
// alert bar, EXIT's watch, a BACK link) is built on the room's own map, which
// the relay names by code (/room-map, fetchRoomMap: a square's room has the
// square's form, listed in /rooms or not); a pick that brings
// its map (a portal's square) or is not by code keeps today's path
const BY_CODE = Object.freeze({ join: true, watch: true });
const byCode = (pick) => !!pick && pick.map === undefined && Object.hasOwn(BY_CODE, pick.kind);
const roomCode = (code) => String(code || "").split("@")[0];
/** The map a pick is built on: its own, the listed room's, or undefined (the URL's). */
function roomMapOf(pick, rows){
  if (!byCode(pick)) return pick ? pick.map : undefined;
  const code = roomCode(pick.code);
  const r = Array.isArray(rows) ? rows.find((x) => x && x.code === code) : null;
  return r && r.map ? r.map : undefined;
}

function createShell(opts){
  const fnv1a = opts.fnv1a;
  const P = readParams(opts.search);
  let CID = opts.cid || makeCid();
  let nick = "";
  let layout = null, mapErr = "";
  // world-map Task 6: the map in use (the URL's, or the home square's
  // form) and the texts already fetched, by file
  let curFile = P.file;
  const layouts = new Map();

  const myId = () => String(CID).replace(/[^0-9a-f]/gi, "").slice(0, 6).toUpperCase() || "GUEST";
  const myNick = () => (nick || "").trim().slice(0, 20);
  const setNick = (s) => { nick = String(s || "").slice(0, 20); };
  const conquestCode = () =>
    "MAZE-" + (fnv1a(String(CID)) >>> 0).toString(16).padStart(8, "0").toUpperCase();
  // the URL's map, or (world-map Task 6) the map named `name`: the home
  // square's form
  async function loadMap(fetchFn, name){
    const file = name === undefined ? P.file : mapFileOf(name);
    curFile = file;
    if (!file){ layout = null; mapErr = "no map"; return; }
    layout = null; mapErr = "";
    const got = await readFile(fetchFn, file);
    layout = got.text; mapErr = got.err;
  }
  // a map file's text through the cache: {text, err} (text null = not loaded)
  async function readFile(fetchFn, file){
    if (layouts.has(file)) return { text: layouts.get(file), err: "" };
    try {
      const r = await fetchFn("mazes/" + file, { cache: "no-store" });
      if (!r.ok) return { text: null, err: "\"" + file + "\" not loaded (" + r.status + ")" };
      const text = stripBom(await r.text());
      layouts.set(file, text);
      return { text, err: "" };
    } catch (e){ return { text: null, err: "\"" + file + "\" not loaded" }; }
  }
  const mapFile = () => curFile;
  // the map's name, as world.json and the numbers know it (no extension)
  const mapName = () => curFile.replace(NAMES.hasExt, "");
  // the world options the URL asks for (the same link for everyone): the
  // map's text (none loaded = none: createWorld then refuses the world)
  function mapOpts(){
    return layout ? { layout } : {};
  }
  async function fetchRooms(fetchFn){
    try {
      const r = await fetchFn("/rooms", { cache: "no-store" });
      const l = r.ok ? await r.json() : [];
      return Array.isArray(l) ? l : null;
    } catch (e){ return null; }
  }
  // final fix 3: one code's map from the relay (/room-map) — a starter or a
  // grey square's room is not in /rooms; the answer is a one-row list for
  // roomMapOf, or null (no answer: the URL's map)
  async function fetchRoomMap(fetchFn, code){
    try {
      const r = await fetchFn("/room-map?code=" + encodeURIComponent(roomCode(code)), { cache: "no-store" });
      const row = r.ok ? await r.json() : null;
      return row && typeof row === "object" ? [row] : null;
    } catch (e){ return null; }
  }
  // remote-command Task 4: a room's map text by code (the side commander's
  // maze: fetchRoomMap, then the file through the cache) — the shell's own
  // layout and map file stay as they are; null = no map
  async function layoutOf(fetchFn, code){
    const rows = await fetchRoomMap(fetchFn, code);
    const name = roomMapOf({ kind: "watch", code }, rows);
    const file = name === undefined ? P.file : mapFileOf(name);
    return file ? (await readFile(fetchFn, file)).text : null;
  }
  // containers-login Task 10: the id this tab plays as (the id book's
  // entry, or a new one the relay gave); cid / myId / conquestCode follow
  const useId = (id) => { if (typeof id === "string" && id) CID = id; };
  return { params: P, get cid(){ return CID; }, useId, myId, myNick, setNick, conquestCode,
           loadMap, mapFile, mapName, mapOpts, mapErr: () => mapErr, fetchRooms, fetchRoomMap, layoutOf };
}

export { createShell, readParams, stripBom, byCode, roomMapOf };
