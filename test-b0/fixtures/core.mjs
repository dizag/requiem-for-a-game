// core.mjs — the new core as tests use it (maps are data). Re-exports
// src/core/index.js; createWorld adds the default map (src/config/maps.json
// "default", read by tools/maps.cjs) when a test passes no opts.layout, the
// way every adapter loads a map and passes it. MAP is that text; layoutOf(name)
// loads any map by name or alias (e.g. "weave"); onMap(name) is this same
// module with that map as the default (the tests where size matters use
// onMap("weave"): the owned / siege setups need room the 28x31 map lacks).
// A name "test:<file>" is a test map from test-b0/fixtures/mazes/ (gen9-50x70:
// the generated maze the siege tests were written on, dumped as a map).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import * as Core from "../../src/core/index.js";

const require = createRequire(import.meta.url);
const { loadMap } = require("../../tools/maps.cjs");

export * from "../../src/core/index.js";
const TEST = "test:";
const testMap = (name) => readFileSync(new URL("./mazes/" + name.slice(TEST.length) + ".txt", import.meta.url), "utf8");
export const layoutOf = (name) => (name.startsWith(TEST) ? testMap(name) : loadMap(name));
export const MAP = loadMap();
const mapFor = (text) => (opts = {}) => (opts && opts.layout ? opts : { ...opts, layout: text });
export const withMap = mapFor(MAP);
export function createWorld(opts, ...rest) {
  return Core.createWorld(withMap(opts), ...rest);
}
// the core with `name`'s map as the default (a plain object, like the module)
export function onMap(name) {
  const text = layoutOf(name), put = mapFor(text);
  return Object.freeze({ ...Core, layoutOf, MAP: text, withMap: put, onMap,
    createWorld: (opts, ...rest) => Core.createWorld(put(opts), ...rest) });
}
