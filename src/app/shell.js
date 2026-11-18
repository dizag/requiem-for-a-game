// src/app/shell.js — the page's identity and URL options (B0 T14), from the
// old pac-rooms.js / pac-world.js / pac-loop.js / pac-net.js:
//  * the per-tab CID (crypto.randomUUID, else a time + random string) and
//    the short ID cut from it; the nick lives in memory only — no storage,
//    a reload is a new visitor (the old zero-disk rule);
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

function readParams(search){
  const q = new URLSearchParams(search || "");
  const cool = q.get("cool") || "";
  const room = (q.get("room") || "").trim().toUpperCase();
  const mz = (q.get("maze") || "").trim().toLowerCase() || MAPS.default;
  let map = "", file = "";
  if (NAMES.valid.test(mz) && !NAMES.gone.test(mz)){
    const name = Object.hasOwn(MAPS.aliases, mz) ? MAPS.aliases[mz] : mz;
    file = NAMES.hasExt.test(name) ? name : name + MAPS.names.ext;
    map = file;
  }
  const st = q.get("seat");                // a BACK link (pac-loop.js URL_NET)
  const seat = /^\d{1,2}$/.test(st || "") && +st < 16 ? +st : -1;
  return {
    cool: /^[1-9][0-9]{0,6}$/.test(cool) ? +cool : 0,
    room, seat: room ? seat : -1, map, file,
    dev: q.get("dev") === "visit" ? "visit" : "",
  };
}

function createShell(opts){
  const fnv1a = opts.fnv1a;
  const P = readParams(opts.search);
  const CID = opts.cid || makeCid();
  let nick = "";
  let layout = null, mapErr = "";

  const myId = () => String(CID).replace(/[^0-9a-f]/gi, "").slice(0, 6).toUpperCase() || "GUEST";
  const myNick = () => (nick || "").trim().slice(0, 20);
  const setNick = (s) => { nick = String(s || "").slice(0, 20); };
  const conquestCode = () =>
    "MAZE-" + (fnv1a(String(CID)) >>> 0).toString(16).padStart(8, "0").toUpperCase();
  function createCode(list){
    let base = (myNick() || "GUEST").toUpperCase().replace(/[^0-9A-Z_-]/g, "") || "GUEST";
    base = base.slice(0, 9) + "-" + myId().slice(0, 4);
    let code = base, k = 2;
    while ((list || []).some((r) => r.code === code || r.code === code + "@4"))
      code = base + "-" + (k++);
    return code + "@4";
  }
  async function loadMap(fetchFn){
    if (!P.file){ mapErr = "no map"; return; }
    try {
      const r = await fetchFn("mazes/" + P.file, { cache: "no-store" });
      if (r.ok) layout = stripBom(await r.text());
      else mapErr = "\"" + P.file + "\" not loaded (" + r.status + ")";
    } catch (e){ mapErr = "\"" + P.file + "\" not loaded"; }
  }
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
  return { params: P, cid: CID, myId, myNick, setNick, conquestCode, createCode,
           loadMap, mapOpts, mapErr: () => mapErr, fetchRooms };
}

export { createShell, readParams, stripBom };
