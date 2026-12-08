// src/app/settings/sanitize.js — a saved settings object (anything JSON.parse
// gave) -> a whole, valid one: every known action with KEY_SLOTS lower-case
// key strings, every known group with {pct 0..100, muted}; what is missing or
// bad takes the default, what is unknown is dropped. Pure.
import { clampPct } from "./volume.js";

const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);

function keysOf(saved, defaults, slots){
  const out = {};
  for (const [action, def] of Object.entries(defaults)){
    const got = isObj(saved) && Array.isArray(saved[action]) ? saved[action] : null;
    out[action] = Object.freeze(Array.from({ length: slots }, (_, i) =>
      got ? (typeof got[i] === "string" ? got[i].toLowerCase() : "") : (def[i] || "")));
  }
  return Object.freeze(out);
}

function volumesOf(saved, defaults){
  const out = {};
  for (const [group, pct] of Object.entries(defaults)){
    const got = isObj(saved) && isObj(saved[group]) ? saved[group] : null;
    out[group] = Object.freeze({ pct: got && Number.isFinite(got.pct) ? clampPct(got.pct) : pct,
                                 muted: !!(got && got.muted === true) });
  }
  return Object.freeze(out);
}

export function sanitize(saved, { keys, volumes, slots }){
  const s = isObj(saved) ? saved : {};
  return Object.freeze({ keys: keysOf(s.keys, keys, slots), volumes: volumesOf(s.volumes, volumes) });
}
