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
// The distortion-guitar riffs (a short sting over the music):
//   riff: their volume in %; riffDuckPct: the music's level while one plays
//   (% of its own); riffDrive: the overdrive, 1 clean-ish .. 100 fuzz;
//   riffToneHz: the cabinet's low-pass; riffDangerBpm / riffLogBpm: the
//   tempo of the danger riff (bluesy hard rock) and of the log riff (thrash
//   gallop); riffDangerGapMs / riffLogGapMs: a riff kind is not played
//   again within this long; dangerCells: a hunting ghost this near my hero
//   (in cells) is danger; dangerClearCells: the danger ends only when every
//   such ghost is farther than this (so the edge does not flicker).
// Throws on a bad value, like checkConfig. Pure: no DOM, no time, no fs.
"use strict";

import CONFIG_FILE from "./config.json" with { type: "json" };

const PCT = [0, 100];
const LIMITS = {
  master: PCT, cue: PCT, music: PCT, bpm: [40, 140], swing: [50, 75], fadeMs: [0, 10000],
  cueGapMs: [0, 2000], aheadMs: [100, 5000], tickMs: [20, 1000], hatPct: PCT, fillPct: PCT,
  restPct: PCT, overlapMs: [0, 4000], root: [30, 70], seed: [0, 4294967295],
  riff: PCT, riffDuckPct: PCT, riffDrive: [1, 100], riffToneHz: [800, 10000],
  riffDangerBpm: [60, 200], riffLogBpm: [60, 260], riffDangerGapMs: [0, 120000], riffLogGapMs: [0, 120000],
  dangerCells: [1, 20], dangerClearCells: [1, 30],
};

// null when `a` is a good audio block, else a short reason.
export function checkAudio(a) {
  if (a === null || typeof a !== "object" || Array.isArray(a)) return "audio must be an object";
  const bad = Object.keys(LIMITS).find((k) => !Number.isInteger(a[k]) || a[k] < LIMITS[k][0] || a[k] > LIMITS[k][1]);
  if (bad !== undefined) return "audio." + bad + " must be an integer in [" + LIMITS[bad].join(", ") + "]";
  const extra = Object.keys(a).find((k) => !(k in LIMITS));
  if (extra !== undefined) return "unknown audio." + extra;
  if (a.dangerClearCells < a.dangerCells) return "audio.dangerClearCells must not be less than audio.dangerCells";
  return a.tickMs < a.aheadMs ? null : "audio.tickMs must be less than audio.aheadMs";
}

const why = checkAudio(CONFIG_FILE.audio);
if (why !== null) throw new Error("config.json: " + why);

export const AUDIO = Object.freeze({ ...CONFIG_FILE.audio });

// The player's volumes (Settings panel, src/app/settings): one slider per
// sound group, 0..100 %, on top of the mix above (master / cue / music / riff).
//   master: everything; music: the blues bed; riffDanger / riffLog: the
//   guitar sting on danger / on a new event-log line; sfx: the maze's cues
//   (dots, energizer, ghosts, death, a maze taken or lost); ui: the command
//   panel's order tick and a delivery's coins.
// VOLUME_CURVE: gain = (pct / 100) ^ curve (2: the slider feels even to the ear).
export const SOUND_GROUPS = Object.freeze(["master", "music", "riffDanger", "riffLog", "sfx", "ui"]);
export const VOLUME_DEFAULTS = Object.freeze({ master: 100, music: 100, riffDanger: 100, riffLog: 100, sfx: 100, ui: 100 });
export const VOLUME_CURVE = 2;
