// terrain-upgrade.cjs — upgradeTerrain: the terrain stamp of a snap saved
// before its map file changed, brought to today's map.
/* The core refuses a snap whose terrain checksum is not its map's (walls
   and guard start cells). A map edit that keeps every wall and only moves a
   guard's start cell leaves the saved maze playable, so its old checksum
   has a row here: "COLSxROWS:old sum" -> today's sum. Only for such edits:
   a change of the walls gets no row. Any other stamp comes back as it is
   and restore refuses it as before. Pure. */
"use strict";

const MOVED = Object.freeze({
  // maze-28x31-portals, 2027-01-01: the centre portal took a guard's cell
  "28x31:3975092650": 1901868995,
});

const keyOf = (t) => t.cols + "x" + t.rows + ":" + t.sum;

function upgradeTerrain(t) {
  const sum = t ? MOVED[keyOf(t)] : undefined;
  return sum === undefined ? t : { ...t, sum };
}

module.exports = { upgradeTerrain };
