// src/app/shell.js — the page's identity and URL options (B0 T14), from the
// old pac-rooms.js / pac-world.js / pac-loop.js / pac-net.js:
//  * the per-tab CID (crypto.randomUUID, else a time + random string) and
//    the short ID cut from it; the nick lives in memory only — no storage,
//    a reload is a new visitor (the old zero-disk rule);
//  * MY MAZE's private code: "MAZE-" + fnv1a(CID) as 8 upper hex digits;
//  * MY ROOM's code: NICK (or GUEST) + "-" + 4 ID chars, a "-k" tail when
//    the list already holds it, "@4" seats;
//  * ?cool=<ticks> (1..9999999), ?room=CODE (direct entry; with ?seat=N,
//    0..15, the BACK link: resume that seat), ?maze= (WxH or
//    a mazes/ file) and ?dots= (0..1] — the map declaration that travels in
//    the join so a room with another map is refused, not desynced;
//  * ?dev=visit (B0 T16): a local owned-maze visit, no relay;
//  * the /rooms list (never cached).
const MAZE_FILES = { pacman: "pacman-28x31.txt", weave: "weave-50x70.txt" };

function makeCid(){
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return Date.now().toString(16) + "-" + String(Math.random()).slice(2, 12);
}

function readParams(search){
  const q = new URLSearchParams(search || "");
  const cool = q.get("cool") || "";
  const room = (q.get("room") || "").trim().toUpperCase();
  const mz = (q.get("maze") || "").trim().toLowerCase();
  let map = "", dims = null, file = "";
  const m = /^(\d{1,3})x(\d{1,3})$/i.exec(mz);
  if (m){ dims = { cols: +m[1], rows: +m[2] }; map = m[1] + "x" + m[2]; }
  else if (/^[a-z0-9][a-z0-9._-]{0,31}$/.test(mz)){
    file = MAZE_FILES[mz] || (/\.(txt|lay)$/.test(mz) ? mz : mz + ".txt");
    map = file;
  }
  const dv = parseFloat(q.get("dots"));
  const st = q.get("seat");                // a BACK link (pac-loop.js URL_NET)
  const seat = /^\d{1,2}$/.test(st || "") && +st < 16 ? +st : -1;
  return {
    cool: /^[1-9][0-9]{0,6}$/.test(cool) ? +cool : 0,
    room, seat: room ? seat : -1, map, dims, file,
    density: dv > 0 && dv <= 1 ? dv : 0,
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
    if (!P.file) return;
    try {
      const r = await fetchFn("mazes/" + P.file, { cache: "no-store" });
      if (r.ok) layout = await r.text();
      else mapErr = "\"" + P.file + "\" not loaded (" + r.status + ")";
    } catch (e){ mapErr = "\"" + P.file + "\" not loaded"; }
  }
  // the world options the URL asks for (the same link for everyone)
  function mapOpts(){
    const o = {};
    if (P.dims){ o.cols = P.dims.cols; o.rows = P.dims.rows; }
    if (layout) o.layout = layout;
    if (P.density) o.density = P.density;
    return o;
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

export { createShell, readParams };
