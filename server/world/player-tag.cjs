"use strict";
/* server/world/player-tag.cjs — the three characters a player is known by on
   the ships and on the world map (owner 2027-01-01): the first three of the
   ID it sees itself. Only these leave the server, never the CID. */
const TAG_LEN = 3;

/** @param {string|null|undefined} cid  @returns {string|null} "9E1", or null with no (or too short a) CID */
function playerTag(cid) {
  const hex = String(cid ?? "").replace(/[^0-9a-f]/gi, "").toUpperCase();
  return hex.length < TAG_LEN ? null : hex.slice(0, TAG_LEN);
}

module.exports = { playerTag };
