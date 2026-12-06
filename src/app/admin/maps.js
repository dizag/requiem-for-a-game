// src/app/admin/maps.js — admin page Task 6: what the maps section shows,
// as plain data. Maps are data: every count and every marked cell comes from
// the world the core builds from the map text (src/config/maps.json legend,
// src/core/sim.js parseLayout); nothing here computes geometry of its own.
//
// loadMaps(fetchFn): every map maps.json names (its default and its aliases'
// targets) and every world-square form of world.json, fetched from mazes/<file>: [{name, file, aliases, isDefault,
// layout}] (layout = the text without a BOM, or null when it did not load).
// cardWorld(layout): the world a map card draws — conquest, so the towers
// are towers, with every siege seat (the seats' start spots are the core's).
// mapFacts(world): the card's counts (factRows: as labelled rows). mapMarks(world): the cells the card
// marks ([x, y] pairs) — the ghost nest, the seats' start cells, the cells
// that start with an energizer, the towers.
import MAPS from "../../config/maps.json" with { type: "json" };
import WORLD from "../../config/world.json" with { type: "json" };
import { createWorld } from "../../core/index.js";
import { CELL as TERRAIN } from "../../core/layers/terrain.js";
import { keyXY } from "../../core/machine/util.js";
import { SIEGE_SEATS } from "../../plugins/siege/index.js";
import { readParams, stripBom } from "../shell.js";
import { t } from "../../lang/index.js";

const CARD_SEED = 1;            // a card is the map at tick 0; any seed draws it

const count = (arr, v) => arr.reduce((n, c) => n + (c === v ? 1 : 0), 0);

/** @param {string} layout  the map's text */
function cardWorld(layout){
  return createWorld({ seed: CARD_SEED, layout, mode: "conquest", nHeroes: SIEGE_SEATS });
}

/**
 * @param {Object} w  a world from createWorld, at tick 0
 * @returns {{cols:number, rows:number, towers:number, portals:number, dots:number,
 *            energizerCells:number, heroSeats:number, ghosts:number}}
 * ghosts: the maze's ghosts at the start (a conquest's start count, else the
 * world's ghosts now); the map cards do not list it (factRows), the admin
 * square card does (square-card.js mazeRows)
 */
function mapFacts(w){
  return {
    cols: w.COLS, rows: w.ROWS,
    towers: w.towerCells.length,
    portals: count(w.maze, TERRAIN.PORTAL),
    dots: w.dots.size,
    energizerCells: w.energ.size,          // a tower cell holds one too
    heroSeats: w.heroes.length,
    ghosts: w.cq && w.cq.start ? w.cq.start.n0 : w.ghosts.length,
  };
}

/**
 * @param {Object} w  a world from createWorld, at tick 0
 * @returns {{house:number[][], starts:number[][], energ:number[][], towers:number[][]}}
 */
function mapMarks(w){
  return {
    house: w.gsawns.map(([x, y]) => [x, y]),
    starts: w.heroes.map((h) => [Math.round(h.x / w.SCALE), Math.round(h.y / w.SCALE)]),
    energ: [...w.energ].map(keyXY),
    towers: w.towerCells.map(keyXY),
  };
}

// a card's facts as rows {key, value} (key = the label's text key), in
// the order the card lists them
const FACT_ROWS = ["towers", "portals", "dots", "energizerCells", "heroSeats"];
function factRows(f){
  return [{ key: "admin.maps.fact.size", value: t("admin.maps.fact.sizeValue", { cols: f.cols, rows: f.rows }) },
          ...FACT_ROWS.map((k) => ({ key: "admin.maps.fact." + k, value: f[k] }))];
}

// the map names maps.json gives (the default, then every alias target),
// then every world-square form (world.json): a square's room is on one
function mapNames(){
  return [...new Set([MAPS.default, ...Object.values(MAPS.aliases), ...WORLD.forms.map((f) => f.map)])];
}
// the page's one map-name rule (src/app/shell.js readParams) gives the file
const fileOf = (name) => readParams("?maze=" + encodeURIComponent(name)).file;
const aliasesOf = (name) => Object.keys(MAPS.aliases).filter((a) => MAPS.aliases[a] === name);

async function fetchText(fetchFn, file){
  try {
    const r = await fetchFn("mazes/" + file, { cache: "no-store" });
    return r.ok ? stripBom(await r.text()) : null;
  } catch (e){ return null; }
}

/**
 * @param {function(string, Object=): Promise<{ok:boolean, text:function(): Promise<string>}>} fetchFn
 * @returns {Promise<{name:string, file:string, aliases:string[], isDefault:boolean, layout:(string|null)}[]>}
 */
function loadMaps(fetchFn){
  return Promise.all(mapNames().map(async (name) => {
    const file = fileOf(name);
    return { name, file, aliases: aliasesOf(name), isDefault: name === MAPS.default,
             layout: await fetchText(fetchFn, file) };
  }));
}

export { cardWorld, mapFacts, mapMarks, factRows, loadMaps };
