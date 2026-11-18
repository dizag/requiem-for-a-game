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
const NAME = /^[A-Za-z0-9_-]+$/;

// a name or alias -> the map's file name (no extension); undefined = the default
function mapName(name) {
  const n = name === undefined ? MAPS.default : (MAPS.aliases[name] ?? name);
  if (typeof n !== "string" || !NAME.test(n)) throw new Error("map: bad name " + JSON.stringify(name));
  return n;
}

// the map's text; an unknown name throws (the file is not there)
function loadMap(name) {
  const file = path.join(DIR, mapName(name) + ".txt");
  if (!fs.existsSync(file)) throw new Error("map: no such map " + JSON.stringify(name));
  return fs.readFileSync(file, "utf8");
}

// The map's text for the OLD core (pacman-core.js, frozen): it knows no T
// (its parseLayout makes T a wall) and finds its own conquest towers, so a
// T goes to it as the energizer it was before maps are data (o). Only the
// map lines; a `;` line is a comment. Everything that feeds the old core a
// map file uses this: the relay's old rooms, the old core's gates and the
// golden/old list.
const COMMENT = ";";
const oldCoreText = (text) => text.split("\n")
  .map((r) => (r.startsWith(COMMENT) ? r : r.replaceAll("T", "o"))).join("\n");

module.exports = { loadMap, mapName, oldCoreText, MAPS };
