// profile-stats.cjs — ProfileStats: an account's stats and history from the
// game's events on RelayEvents. The events are the only coupling: the game
// modules emit, this class listens; neither requires the other.
/* containers-login Task 6. Each handler of the table maps one event to
   [pid, change] pairs (change = ProfileBook.apply's {bumps, history}); a pid
   that is not an account (a guest) is skipped, and each pair is one store
   write, never awaited. The events are low-frequency (a seat out, a maze
   won or lost, a transit paid, a maze defended) — none is on the per-tick
   path. */
"use strict";

const at = ({ code, x, y }, kind) => ({ code, x, y, kind });

// event -> payload -> [[pid, {bumps, history}], ...]
const TABLE = {
  seatOut: ({ cid, dead }) => [[cid, { bumps: dead ? { games: 1, deaths: 1 } : { games: 1 } }]],
  mazeWon: (e) => [[e.cid, { bumps: e.from ? { conquests: 1 } : { wins: 1 }, history: at(e, "won") }]],
  mazeLost: (e) => [[e.cid, { history: at(e, "lost") }]],
  defended: ({ cid }) => [[cid, { bumps: { defended: 1 } }]],
  transitPaid: ({ cid, owner }) => [[cid, { bumps: { transitsPaid: 1 } }],
                                    [owner, { bumps: { transitsEarned: 1 } }]],
};

class ProfileStats {
  constructor({ events, profiles }) {
    this.profiles = profiles;       // ProfileBook (isAccount, apply)
    for (const [name, handler] of Object.entries(TABLE)) events.on(name, (e) => this.count(handler(e)));
  }
  count(pairs) {
    for (const [pid, change] of pairs) if (this.profiles.isAccount(pid)) this.profiles.apply(pid, change);
  }
}

module.exports = { ProfileStats };
