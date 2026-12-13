// relay-tune.cjs — RelayTune: the admin page's edit of the relay numbers
// (owner 2026-12-13). save(edit) checks it, writes the settings file and
// says ok; the caller then restarts the relay (AdminPower), which reads the
// file at start. Without a file path (PAC_SETTINGS unset) the edit is off.
"use strict";
const S = require("../config/relay-settings.cjs");

class RelayTune {
  constructor({ fs, path, table, saved }) {
    this.fs = fs;
    this.path = path;               // PAC_SETTINGS ("" = off)
    this.table = table;             // numbers-table TABLE (the bounds)
    this.saved = saved;             // what the file held at start
  }
  // what the login answer carries: on, the bounds and the saved values
  info() { return { on: !!this.path, bounds: S.boundsOf(this.table), saved: { ...this.saved } }; }
  // edit -> null (written) | why: off | shape | empty | field | range | disk
  save(edit) {
    if (!this.path) return "off";
    const why = S.checkEdit(edit, this.table);
    if (why) return why;
    const next = S.merged(this.saved, edit);
    try { S.writeSaved(this.fs, this.path, next); } catch { return "disk"; }
    this.saved = next;
    return null;
  }
}

module.exports = { RelayTune };
