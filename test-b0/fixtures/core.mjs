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
// The spawn shield (spawn.shield, owner 2026-11-29) is off by default here:
// the tests pin rules that start with a hero caught on its first ticks; the
// shield's own tests (spawn-shield.test.mjs) turn it on by numbers.
// The owned maze's fill to ghosts.owned (owner 2026-12-08) is off here too:
// the tests pin their own ghost counts; owned-ghosts.test.mjs turns it on.
// The portals (owner 2027-01-01) too: gates-*.test.mjs turn them on.
const SPAWN_OFF = { SPAWN_SHIELD: 0, GHOSTS_OWNED: 0, GATE_OPEN: 0 };
// only a plain object (or none) gets the default; a bad `numbers` (an
// array, a string) reaches the core as it is, so its refusal stays tested
const SPAWN_INTO = {
  object: (n) => (Array.isArray(n) ? n : { ...SPAWN_OFF, ...n }),
  undefined: () => ({ ...SPAWN_OFF }),
};
const spawnInto = (n) => (SPAWN_INTO[n === null ? "null" : typeof n] || ((x) => x))(n);
const withSpawn = (opts) => ({ ...opts, numbers: spawnInto(opts && opts.numbers) });
const mapFor = (text) => (opts = {}) => withSpawn(opts && opts.layout ? opts : { ...opts, layout: text });
export const withMap = mapFor(MAP);
export function createWorld(opts, ...rest) {
  return Core.createWorld(withMap(opts), ...rest);
}
// a page against a relay: the page's own numbers (spawn shield on), as the
// relay's reference replay (catchup-bundle.js) builds
export function createWorldLive(opts, ...rest) {
  return Core.createWorld(opts && opts.layout ? opts : { ...opts, layout: MAP }, ...rest);
}
// the core with `name`'s map as the default (a plain object, like the module)
export function onMap(name) {
  return coreOn(name, mapFor);
}
// as onMap, but the numbers stay the page's own (the spawn shield on): for a
// page that plays against a relay, whose reference replay (catchup-bundle.js)
// builds with the real numbers
export function onMapLive(name) {
  return coreOn(name, (text) => (opts = {}) => (opts && opts.layout ? opts : { ...opts, layout: text }));
}
function coreOn(name, wrap) {
  const text = layoutOf(name), put = wrap(text);
  return Object.freeze({ ...Core, layoutOf, MAP: text, withMap: put, onMap,
    createWorld: (opts, ...rest) => Core.createWorld(put(opts), ...rest) });
}
