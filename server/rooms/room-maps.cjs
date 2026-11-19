// room-maps.cjs — RoomMaps: the map a room declares and what is built on it
// (its world options and its catch-up bundle). The maze folder is instance
// state; the map loader, the files, the catch-up and the core of a room come
// in through the constructor.
"use strict";
const PacCore = require("../../pacman-core.js");
const NewCore = require("../../src/core/index.js");

// the core of a room: a room with rules runs on the new core (src/core),
// one without is the old page's (pacman-core.js), as before (Task 14: was
// net-server.js's)
const coreOf = (r) => (r.rules ? NewCore : PacCore);

// Сензор за карта: стаята декларира картата при create/join. Bundle-ът
// строи референтния свят ВЪРХУ нея — без това snapshot-ите на фиксирани
// карти се смятаха срещу default генератор (грешен свят по жиците).
// Липсващ файл = отказ с причина, не гадане (фалшивият свят е по-лош
// от менюто). Празна декларация = генератор (старото поведение).
// maps-are-data: a room with rules (the new core) is always on a map — an
// empty declaration is the default map (src/config/maps.json), a WxH
// declaration (the generator, gone) is refused like a missing file.
class RoomMaps {
  constructor({ maps, mazesDir, fs, catchup, coreOf }) {
    this.maps = maps;           // tools/maps.cjs
    this.mazesDir = mazesDir;   // MAZES: the old page's maze files
    this.fs = fs;
    this.catchup = catchup;     // net-catchup.js
    this.coreOf = coreOf;       // the core of a room (new or old)
  }

  rulesMapOf(mp) {
    // review M7: the page's name rule (src/config/maps.json names) is
    // tools/maps.cjs's — a name the page loads, the relay loads
    try { return { layout: this.maps.loadMap(mp || this.maps.MAPS.default) }; }
    catch (e) { return null; }
  }
  geoOf(mp) { return this.rulesMapOf(mp) || {}; }
  oldMapOf(r) {
    const mp = r.map || "";
    if (!mp) return {};
    const d = /^(\d{1,3})x(\d{1,3})$/.exec(mp);
    if (d) return { cols: +d[1], rows: +d[2] };
    if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(mp)) return {};
    const file = (/\.(txt|lay)$/.test(mp)) ? mp : mp + ".txt";
    const Maps = this.maps;
    // the old core knows no T: the map's towers go to it as o (tools/maps.cjs)
    try { return { layout: Maps.oldCoreText(Maps.stripBom(this.fs.readFileSync(this.mazesDir + "/" + file, "utf8"))) }; }
    catch (e) { return null; }
  }
  mapOnlyOf(r) { return r.rules ? this.rulesMapOf(r.map) : this.oldMapOf(r); }
  // Фаза A (спец §3.7): режимът пътува със стаята като картата — и coolTicks
  // с него. Само когато са зададени: класическата стая дава СЪЩИТЕ опции.
  // Net §6.8: that is the old page's room only. A room with rules carries
  // worldOpts and plugin ids on r (buildBundle reads the envelope there);
  // here it adds only the plugin objects of its set (pluginSet).
  mapOptsOf(r) {
    const mo = this.mapOnlyOf(r);
    if (mo === null) return null;
    if (r.rules) { mo.pluginSet = r.pluginSet; return mo; }
    if (r.mode) mo.mode = r.mode;
    if (r.coolTicks) mo.coolTicks = r.coolTicks;
    return mo;
  }
  // the catch-up bundle; a rules room's bundle also carries the room kind
  // (mode, as its welcome does) next to the envelope
  bundleOf(r, mo) {
    const b = this.catchup.buildBundle(r, this.coreOf(r), mo);
    if (b.ok && r.rules && r.mode) b.msg.mode = r.mode;
    return b;
  }
}

module.exports = { RoomMaps, coreOf };
