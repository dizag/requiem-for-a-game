// desktop.js — the desktop view's numbers, read from config.json "desktop".
// View-only: not in numbers-table.js, so they stay out of DEFAULTS and the rules id.
// cellMin/cellMax: px bounds of one square; edgeCells: margin squares around the hero.
// Throws on a bad value, like checkConfig. Pure: no DOM, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };

const LIMITS = { cellMin: [4, 200], cellMax: [4, 200], edgeCells: [0, 20] };

// null when `d` is a good desktop block, else a short reason.
export function checkDesktop(d) {
  if (d === null || typeof d !== "object" || Array.isArray(d)) return "desktop must be an object";
  const keys = Object.keys(d);
  const bad = Object.keys(LIMITS).find((k) => !Number.isInteger(d[k]) || d[k] < LIMITS[k][0] || d[k] > LIMITS[k][1]);
  if (bad !== undefined) return "desktop." + bad + " must be an integer in [" + LIMITS[bad].join(", ") + "]";
  const extra = keys.find((k) => !(k in LIMITS));
  if (extra !== undefined) return "unknown desktop." + extra;
  return d.cellMin <= d.cellMax ? null : "desktop.cellMin must be at most desktop.cellMax";
}

const why = checkDesktop(CONFIG_FILE.desktop);
if (why !== null) throw new Error("config.json: " + why);

export const DESKTOP = Object.freeze({
  cellMin: CONFIG_FILE.desktop.cellMin, cellMax: CONFIG_FILE.desktop.cellMax, edgeCells: CONFIG_FILE.desktop.edgeCells,
});
