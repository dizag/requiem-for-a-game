// tools/maps.cjs — the node side's map loader (maps-are-data): a map name
// (or an alias from src/config/maps.json; none = its default) -> the map's
// text from mazes/<name>.txt, to pass to createWorld as opts.layout.
// Node tools and tests use it; the browser app fetches the same file
// (src/app/shell.js) and the relay reads it (net-server.js). oldCoreText
// turns a map into the old core's symbols (no T).
"use strict";
const fs = require("fs");
const path = require("path");
const MAPS = require("../src/config/maps.json");
const DIR = path.join(__dirname, "..", "mazes");
// the one map-name rule (src/config/maps.json names; the page's
// src/app/shell.js readParams applies the same strings)
const N = MAPS.names;
const VALID = new RegExp(N.valid), GONE = new RegExp(N.gone), HAS_EXT = new RegExp(N.hasExt);
const BOM = "\uFEFF";

// an alias or an old name (maps.json renamed) -> the map's name now
const NAME_TO = { ...(MAPS.renamed || {}), ...MAPS.aliases };
// a name -> its name now: an alias or old name, with the extension too
// (a record keeps the name the page sent: "pacman-28x31-portals.txt")
function nameNow(mz) {
  if (Object.hasOwn(NAME_TO, mz)) return NAME_TO[mz];
  const stem = mz.endsWith(N.ext) ? mz.slice(0, -N.ext.length) : null;
  return (stem !== null && Object.hasOwn(NAME_TO, stem)) ? NAME_TO[stem] + N.ext : mz;
}
// a name or alias -> the map's name, alias resolved (no extension added);
// undefined = the default; a name the rule refuses throws
function mapName(name) {
  const mz = name === undefined ? MAPS.default : (typeof name === "string" ? name.trim().toLowerCase() : "");
  if (!VALID.test(mz) || GONE.test(mz)) throw new Error("map: bad name " + JSON.stringify(name));
  return nameNow(mz);
}

// a name or alias -> the map's file name (a .txt/.lay name keeps its own)
function mapFile(name) {
  const n = mapName(name);
  return HAS_EXT.test(n) ? n : n + N.ext;
}

// review M8: a leading UTF-8 BOM is dropped (the browser's r.text() drops
// it too; parseLayout would refuse it as an unknown symbol)
const stripBom = (text) => (text.startsWith(BOM) ? text.slice(BOM.length) : text);

// the map's text; an unknown name throws (the file is not there)
function loadMap(name) {
  const file = path.join(DIR, mapFile(name));
  if (!fs.existsSync(file)) throw new Error("map: no such map " + JSON.stringify(name));
  return stripBom(fs.readFileSync(file, "utf8"));
}

// The map's text for the OLD core (legacy-core.js, frozen): it knows no T
// (its parseLayout makes T a wall) and finds its own conquest towers, so a
// T goes to it as the energizer it was before maps are data (o). Only the
// map lines; a `;` line is a comment. Everything that feeds the old core a
// map file uses this: the relay's old rooms, the old core's gates and the
// golden/old list.
const COMMENT = ";";
const oldCoreText = (text) => text.split("\n")
  .map((r) => (r.startsWith(COMMENT) ? r : r.replaceAll("T", "o"))).join("\n");

module.exports = { loadMap, mapName, mapFile, stripBom, oldCoreText, MAPS };
