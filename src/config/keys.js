// keys.js — the keys the owner can change, read from config.json "keys".
// alertJump: the key that jumps to the maze attacked last (default "f").
// Pure: no DOM, no Math.random, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };

const FILE = CONFIG_FILE.keys || {};
const pick = (name, def) => (typeof FILE[name] === "string" && FILE[name] !== "" ? FILE[name].toLowerCase() : def);

export const KEYS = Object.freeze({ alertJump: pick("alertJump", "f") });
