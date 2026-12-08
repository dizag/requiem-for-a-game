// audio.js — the sound numbers, read from config.json "audio" (client-only
// like desktop.js: not in numbers-table.js, so they stay out of DEFAULTS and
// the rules id, which the relay compares; a volume is no game rule).
//   master / cue / music: volumes in % (the music is the quietest);
//   bpm, swing (% of a beat where the off-beat eighth lands: 50 straight,
//   67 triplet); fadeMs: the fade of the music in / out and of a mute;
//   cueGapMs: the same cue is not played again within this long;
//   aheadMs / tickMs: the music scheduler's look-ahead and its timer;
//   hatPct / fillPct / restPct: the chance of a brushed hat, of a piano fill
//   and of a missed bass beat; overlapMs: how long a pad outlasts its bar
//   (the crossfade into the next); root: the key's MIDI note (46 = B flat);
//   seed: the music's random seed, 0 = from the clock.
// Throws on a bad value, like checkConfig. Pure: no DOM, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };

const PCT = [0, 100];
const LIMITS = {
  master: PCT, cue: PCT, music: PCT, bpm: [40, 140], swing: [50, 75], fadeMs: [0, 10000],
  cueGapMs: [0, 2000], aheadMs: [100, 5000], tickMs: [20, 1000], hatPct: PCT, fillPct: PCT,
  restPct: PCT, overlapMs: [0, 4000], root: [30, 70], seed: [0, 4294967295],
};

// null when `a` is a good audio block, else a short reason.
export function checkAudio(a) {
  if (a === null || typeof a !== "object" || Array.isArray(a)) return "audio must be an object";
  const bad = Object.keys(LIMITS).find((k) => !Number.isInteger(a[k]) || a[k] < LIMITS[k][0] || a[k] > LIMITS[k][1]);
  if (bad !== undefined) return "audio." + bad + " must be an integer in [" + LIMITS[bad].join(", ") + "]";
  const extra = Object.keys(a).find((k) => !(k in LIMITS));
  if (extra !== undefined) return "unknown audio." + extra;
  return a.tickMs < a.aheadMs ? null : "audio.tickMs must be less than audio.aheadMs";
}

const why = checkAudio(CONFIG_FILE.audio);
if (why !== null) throw new Error("config.json: " + why);

export const AUDIO = Object.freeze({ ...CONFIG_FILE.audio });
