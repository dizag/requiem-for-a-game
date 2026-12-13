// game-tune.cjs — GameTune: the admin page's edit of the game numbers
// (owner 2026-12-13). The admin types the owner's values (config.json
// units: %, cells, seconds…); they are checked, saved in PAC_GAME_NUMBERS
// and, converted to the flat internal numbers, put into every new maze's
// worldOpts.numbers (steps-new-room.cjs), so no restart is needed and a
// running maze keeps its numbers. Only the numbers numbers-scope.js lets
// through (the maze's own rules); a null value drops a saved one.
"use strict";
const S = require("../config/relay-settings.cjs");

const own = Object.prototype.hasOwnProperty;
const isPlain = (o) => o !== null && typeof o === "object" && !Array.isArray(o);

// the owner's value a converter takes: a flag is a boolean, others a number >= 0
const RAW_OK = { flag: (v) => typeof v === "boolean" };
const numOk = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const rawOk = (e, v) => (RAW_OK[e.conv] || numOk)(v);

// an edit's checks, in order: (edit, tune) -> why | null
const EDIT_CHECKS = [
  (e) => (isPlain(e) ? null : "shape"),
  (e) => (Object.keys(e).length ? null : "empty"),
  (e, t) => (Object.keys(e).every((k) => own.call(t.numbers, k) && t.allowed.has(k)) ? null : "field"),
  (e, t) => (Object.entries(e).every(([k, v]) => v === null || t.fits(k, v)) ? null : "range"),
];

class GameTune {
  /* numbers: numbers.js NUMBERS ({NAME: {at, conv, min, max}}); conv:
     numbers.js CONV; base: config.json's base section; inMaze: (at) -> may
     it change; saved: what the file held at start (read with readFile) */
  constructor({ fs, path, numbers, conv, base, inMaze, saved = {} }) {
    this.fs = fs;
    this.path = path;               // PAC_GAME_NUMBERS ("" = off)
    this.numbers = numbers;
    this.conv = conv;
    this.base = base;
    this.editable = Object.keys(numbers).filter((k) => inMaze(numbers[k].at));
    this.allowed = new Set(this.editable);
    this.saved = this.clean(saved);
  }

  // the file's object, or {} (no path, missing or broken: logged)
  static readFile(fs, path, log) {
    if (!path || !fs.existsSync(path)) return {};
    try { const o = JSON.parse(fs.readFileSync(path, "utf8")); return isPlain(o) ? o : {}; }
    catch (e) { log("[admin] game numbers file unreadable, ignored: " + e.message); return {}; }
  }

  // the internal value of an owner's value, or NaN
  internal(name, v) {
    const e = this.numbers[name];
    return rawOk(e, v) ? this.conv[e.conv](v, this.base) : NaN;
  }
  fits(name, v) {
    const e = this.numbers[name], d = this.internal(name, v);
    return Number.isInteger(d) && d >= e.min && d <= e.max;
  }
  // only the allowed names whose value fits
  clean(o) {
    const out = {};
    for (const k of Object.keys(isPlain(o) ? o : {}))
      if (this.allowed.has(k) && this.fits(k, o[k])) out[k] = o[k];
    return out;
  }

  // what the login answer carries
  info() { return { on: !!this.path, editable: this.editable.slice(), saved: { ...this.saved } }; }

  // the saved edits as flat internal numbers (a new maze's worldOpts.numbers)
  current() {
    const out = {};
    for (const k of Object.keys(this.saved)) out[k] = this.internal(k, this.saved[k]);
    return out;
  }

  // edit {NAME: owner value | null} -> null (saved) | why (the first check's)
  why(edit) {
    for (const c of EDIT_CHECKS) { const why = c(edit, this); if (why) return why; }
    return null;
  }
  save(edit) {
    if (!this.path) return "off";
    const why = this.why(edit);
    if (why) return why;
    const next = S.merged(this.saved, edit);
    try { S.writeSaved(this.fs, this.path, next); } catch { return "disk"; }
    this.saved = next;
    return null;
  }
}

module.exports = { GameTune };
