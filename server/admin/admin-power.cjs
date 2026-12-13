// admin-power.cjs — AdminPower: the admin page's two buttons that stop the
// relay (owner 2026-12-13: "restart the server", "zero the big map for tests").
//   restart(): the relay saves what it holds and exits; Docker starts it again
//              (compose: restart: unless-stopped).
//   wipe():    one all-or-nothing store commit (wipeOps) frees every square,
//              drops every maze record and empties every player's known
//              squares, then the same exit: the relay starts on an empty world
//              (world.json's market square comes back at load). Wallets,
//              accounts, kits, colours and clans stay.
// The world lives in many parts (grid, records, knowledge, sleeping rooms), so
// a wipe never edits them in place: the store is the truth, the restart
// rebuilds them all from it.
"use strict";

// the commit that empties the world in the store (pure): all = store.loadAll()
function wipeOps(all) {
  const sq = (all.squares || []).map((s) => ({ k: "dropSquare", x: s.x, y: s.y }));
  const rec = (all.records || []).map((r) => ({ k: "dropRecord", code: r.code }));
  const known = Object.keys(all.known || {}).map((pid) => ({ k: "known", pid, cells: [] }));
  return [...sq, ...rec, ...known];
}

class AdminPower {
  constructor({ store, exit, clock, downMs, log }) {
    this.store = store;             // the world's store (loadAll, commit, close)
    this.exit = exit;               // (code) -> process.exit
    this.clock = clock;             // { setTimeout }
    this.downMs = downMs;           // ADMIN_DOWN_MS: the answer leaves first
    this.log = log;                 // (line) -> console.log
    this.going = false;             // one stop at a time
  }

  // true when this call starts the stop (a second press while going: false)
  restart() {
    if (this.going) return false;
    this.going = true;
    this.log("[админ] рестарт на релето");
    this.clock.setTimeout(() => this.down(), this.downMs);
    return true;
  }

  // -> {squares, records} counted, or null when a stop is already going
  async wipe() {
    if (this.going) return null;
    this.going = true;
    let all;
    try { all = await this.store.loadAll(); await this.store.commit(wipeOps(all)); }
    catch (e) { this.going = false; throw e; }   // nothing changed: the relay stays up
    const n = { squares: (all.squares || []).length, records: (all.records || []).length };
    this.log("[админ] светът е изчистен: " + n.squares + " квадрата, " + n.records + " записа; рестарт");
    this.clock.setTimeout(() => this.down(), this.downMs);
    return n;
  }

  async down() {
    try { await this.store.close(); } catch (e) { this.log("[админ] записът преди рестарт: " + e.message); }
    this.exit(0);
  }
}

module.exports = { AdminPower, wipeOps };
