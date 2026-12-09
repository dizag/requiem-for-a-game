// clan-mates.cjs — ClanMates: who is whose clanmate, for the relay's ways in
// (clans part 2, owner 2026-12-10). ClanSide tells "clanTeams" (cid -> clan
// id, members of a full clan only: clan.fullMin or more); two CIDs of the
// same full clan are mates. A mate passes in transit for no fee and never
// attacks the mate's maze (PortalEntry, steps-entry.cjs).
"use strict";

class ClanMates {
  constructor({ events }) {
    this.teams = new Map();     // cid -> its full clan's id
    events.on("clanTeams", (m) => { this.teams = m; });
  }

  mates(a, b) {
    if (!a || !b || a === b) return false;
    const t = this.teams.get(a);
    return !!t && t === this.teams.get(b);
  }
}

module.exports = { ClanMates };
