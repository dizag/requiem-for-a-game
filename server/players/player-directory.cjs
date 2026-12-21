// player-directory.cjs — PlayerDirectory: the player directory in memory,
// one row per pid (directory-record.cjs's row: nick, kind, first, last, ip,
// country, city, totalMs, visits). It owns the rows; a row changed here is
// written behind through the RecordQueue (the shared daily budget), and
// only when a value changed. A pid not fit for a doc id (safe) stays in
// memory only.
//   load()                     the record's rows (before the relay listens)
//   get(pid) / rows()          a copy of one row / of all, as {pid, ...row}
//   nickOf(pid)                the nick, "" for none
//   setNick(pid, nick, kind)   the player's own nick (already cleaned)
//   seedNick(pid, firstName)   an account's first nick, only when it has none
//   onMoved({from, to})        a guest logged in: its nick goes to the
//                              account only when the account has none; the
//                              guest row stays as it was (history)
//   visitEnded(visit)          a visit adds to the row (Task 9's tracker)
// Nothing here logs a nick.
/* players-admin Task 5. */
"use strict";
const { cleanNick } = require("./nick-rule.cjs");
const { docSafe } = require("./pid-safe.cjs");

const blankRow = (kind) => ({ nick: "", kind, first: 0, last: 0, ip: "", country: "", city: "",
                              totalMs: 0, visits: 0 });
const copy = (row) => ({ ...row });

class PlayerDirectory {
  constructor({ record, queue, clock, safe = docSafe }) {
    this.record = record;   // directory-record: readAll()
    this.queue = queue;     // RecordQueue: add(pid, row)
    this.clock = clock;     // { now } (Task 9's visits)
    this.safe = safe;       // pid -> may it be a doc id (pidGate)
    this.byPid = new Map();
  }

  async load() {
    const all = await this.record.readAll();
    for (const [pid, row] of all) this.byPid.set(pid, { ...blankRow(row.kind || "guest"), ...row });
  }

  get(pid) {
    const row = this.byPid.get(pid);
    return row ? copy(row) : null;
  }
  rows() { return [...this.byPid].map(([pid, row]) => ({ pid, ...row })); }
  nickOf(pid) {
    const row = this.byPid.get(pid);
    return row ? row.nick : "";
  }

  setNick(pid, nick, kind) { this.change(pid, kind, { nick }); }   // kind: a new row's only

  seedNick(pid, firstName) {
    const nick = cleanNick(firstName);
    if (!nick || this.nickOf(pid)) return;
    this.change(pid, "account", { nick });
  }

  onMoved({ from, to }) {
    const nick = this.nickOf(from);
    if (!nick || this.nickOf(to)) return;
    this.change(to, "account", { nick, kind: "account" });
  }

  visitEnded(v) {
    const row = this.byPid.get(v.pid) || blankRow(v.kind);
    this.change(v.pid, v.kind, {
      kind: v.kind, first: row.first || v.start, last: v.end, ip: v.ip, country: v.country,
      city: v.city, totalMs: row.totalMs + v.ms, visits: row.visits + 1,
    });
  }

  // patch onto the row (made with kind when new); queued only on a change
  change(pid, kind, patch) {
    const had = this.byPid.get(pid);
    const row = had || blankRow(kind);
    const changed = !had || Object.keys(patch).some((k) => row[k] !== patch[k]);
    if (!changed) return;
    Object.assign(row, patch);
    this.byPid.set(pid, row);
    if (this.safe(pid)) this.queue.add(pid, copy(row));
  }
}

module.exports = { PlayerDirectory };
